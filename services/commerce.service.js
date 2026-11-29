import { commerceDb } from "@/db/commerce.db";
import { ApiError } from "@/lib/error/apiError";
import { invalidateUserCache } from "@/lib/cacheKeys";
import { publishToUser } from "@/lib/pusher";
import { events, progressReasons } from "@/lib/realtime";
import { getAvailableMethods, getCheckoutProvider, getSyncProviders, getWebhookProvider, ORDER_TTL_MINUTES } from "@/services/payments";
import { sha256Hex } from "@/services/payments/signature";
import { emailVerificationService } from "@/services/emailVerification.service";
import { notificationService } from "@/services/notification.service";

/**
 * Buying (money) and redeeming (points) courses. Prices always come from commerce.offer inside
 * the SQL functions; the client only names the course and an idempotency key.
 * Nothing about balances, payments or entitlements is cached in Redis.
 */

const toNumber = (value) => (value === null || value === undefined ? null : Number(value));

/** Drops the user's versioned Redis views (course lists show enrolment) and pings their tabs. */
async function afterOwnershipChange(userId, courseId) {
    await invalidateUserCache(userId);
    await publishToUser(userId, events.PROGRESS_UPDATED, { courseId: courseId || null, reason: progressReasons.OWNERSHIP_CHANGED });
}

function mapOrder(row) {
    if (!row) return null;
    return {
        id: row.id,
        status: row.status,
        method: row.payment_method,
        currency: row.currency,
        amountMinor: toNumber(row.amount_minor),
        points: toNumber(row.points_total),
        createdAt: row.created_at,
        paidAt: row.paid_at,
        failedAt: row.failed_at,
        cancelledAt: row.cancelled_at,
        refundedAt: row.refunded_at,
        expiresAt: row.expires_at,
        failureReason: row.failure_reason,
        course: { id: row.course_id, title: row.course_title, image: row.course_image },
        payment: row.payment_status ? { id: row.payment_id || null, status: row.payment_status, provider: row.provider } : null,
        accessGranted: row.access_granted ?? undefined,
        checkoutUrl: row.status === "pending" ? row.checkout_url || null : null,
    };
}

const orderChanged = () =>
    new ApiError("The price changed while an earlier payment was open. Try again in a moment.", 409, { code: "ORDER_CHANGED", expose: true });

export const commerceService = {
    redeem: async ({ userId, courseId, idempotencyKey }) => {
        await emailVerificationService.assertVerified(userId);
        const { rows } = await commerceDb.redeem({ userId, courseId, idempotencyKey });
        const row = rows[0];
        if (!row) throw new Error("Redeem returned no result");

        if (!row.replayed) {
            await afterOwnershipChange(userId, courseId);
            await notificationService.notifyCourse(userId, "access_granted", courseId, row.order_id);
        }

        return {
            orderId: row.order_id,
            courseId: row.course_id,
            pointsSpent: toNumber(row.points_spent),
            balanceAfter: toNumber(row.balance_after),
            replayed: row.replayed,
        };
    },

    /** Whether a reused order's amount differs from the course's current money offer. */
    isOutdated: async (order, courseId) => {
        const offer = (await commerceDb.getOffers({ courseId })).rows.find((o) => o.price_type === "money");
        return Boolean(offer) && (Number(offer.amount) !== Number(order.amount_minor) || offer.currency !== order.currency);
    },

    /**
     * Closes a stale order at its provider and in the database (same path as a method switch). If the provider
     * cannot cancel it (already paid, or down) it reconciles instead: a grant makes the next create raise
     * ALREADY_OWNED; anything else is ORDER_CHANGED.
     */
    closeOutdated: async (order, providerName) => {
        const adapter = getWebhookProvider(providerName);
        const row = { provider: providerName, provider_ref: order.provider_ref, payment_id: order.payment_id, amount_minor: order.amount_minor, currency: order.currency };
        try {
            if (adapter?.cancel && order.provider_ref) await adapter.cancel(order.provider_ref);
            else if (adapter?.cancel) throw new Error("no provider ref");
        } catch (error) {
            console.warn(`[payments] reprice cancel failed ${order.payment_id} ${providerName} ${error?.name}`);
            const synced = await commerceService.syncPayment(row).catch(() => null);
            if (synced?.result === "granted") return;
            throw orderChanged();
        }
        await commerceService.applyPaymentEvent({
            provider: providerName,
            event: {
                eventId: `${order.provider_ref || order.payment_id}:reprice:cancelled`,
                type: "payment.cancelled",
                providerRef: order.provider_ref,
                paymentId: order.payment_id,
                amountMinor: null,
                currency: null,
            },
            rawBody: JSON.stringify({ source: "reprice", providerRef: order.provider_ref, paymentId: order.payment_id }),
        });
    },

    /** Creates (or reuses) a pending order and its provider checkout. Never grants access. */
    checkout: async ({ userId, courseId, idempotencyKey, method = "vietqr" }) => {
        await emailVerificationService.assertVerified(userId);
        const provider = getCheckoutProvider(method);
        if (!provider) {
            throw new ApiError("Online payment is not available yet.", 503, { code: "PAYMENTS_DISABLED", expose: true });
        }

        await commerceService.cancelOtherMethodOrders({ userId, courseId, provider: provider.name });

        const create = async () => {
            const { rows } = await commerceDb.createMoneyOrder({ userId, courseId, idempotencyKey, provider: provider.name, ttlMinutes: ORDER_TTL_MINUTES });
            if (!rows[0]) throw new Error("Order creation returned no result");
            return rows[0];
        };
        let order = await create();

        // The price changed while an earlier order was open: that order still carries the old amount, so close it and start over.
        if (order.reused && (await commerceService.isOutdated(order, courseId))) {
            await commerceService.closeOutdated(order, provider.name);
            order = await create();
            // Same key: the database replays the closed order. The client then takes a new key.
            if (order.reused && (await commerceService.isOutdated(order, courseId))) throw orderChanged();
        }

        const base = { orderId: order.order_id, amountMinor: toNumber(order.amount_minor), currency: order.currency };
        if (order.checkout_url) return { ...base, kind: "redirect", checkoutUrl: order.checkout_url };

        const unavailable = () => new ApiError("The payment provider is unavailable, please try again.", 502, { code: "PROVIDER_UNAVAILABLE", expose: true });

        // A reused card order already has its PaymentIntent: read it back, never create a second one.
        if (order.reused && order.provider_ref && provider.retrieve) {
            let intent;
            try {
                intent = await provider.retrieve(order.provider_ref);
            } catch (error) {
                console.error("[commerce] provider retrieve failed:", provider.name, error?.message);
                throw unavailable();
            }
            return ["succeeded", "canceled", "processing"].includes(intent.status)
                ? { orderId: order.order_id, kind: "order" }
                : { ...base, kind: "card", clientSecret: intent.clientSecret };
        }

        const orderRow = (await commerceDb.getOrder({ userId, orderId: order.order_id })).rows[0];
        let checkout;
        try {
            checkout = await provider.createCheckout({
                orderId: order.order_id,
                paymentId: order.payment_id,
                amountMinor: base.amountMinor,
                currency: order.currency,
                courseTitle: orderRow?.course_title,
            });
        } catch (error) {
            console.error("[commerce] provider checkout failed:", provider.name, error?.message);
            await commerceDb.failCheckout({ paymentId: order.payment_id, reason: "checkout_failed" });
            throw unavailable();
        }

        const attached = await commerceDb.attachCheckout({
            paymentId: order.payment_id,
            providerRef: checkout.providerRef,
            checkoutUrl: checkout.checkoutUrl,
        });

        if (checkout.clientSecret) {
            return ["succeeded", "canceled", "processing"].includes(checkout.status)
                ? { orderId: order.order_id, kind: "order" }
                : { ...base, kind: "card", clientSecret: checkout.clientSecret };
        }
        const checkoutUrl = attached.rows[0]?.checkout_url || checkout.checkoutUrl;
        if (!checkout.qrCode) return { ...base, kind: "redirect", checkoutUrl };
        return {
            ...base,
            kind: "qr",
            qrCode: checkout.qrCode,
            checkoutUrl,
            description: checkout.description,
            expiresAt: new Date(orderRow.expires_at).toISOString(),
        };
    },

    /**
     * Method switch: closes the user's open gateway orders for this course that belong to another
     * provider. Cancels at the provider first; if that fails (already paid, or provider down) it
     * reconciles instead. Never throws: a failure leaves the old order for the sweep to settle.
     */
    cancelOtherMethodOrders: async ({ userId, courseId, provider }) => {
        const result = { cancelled: 0, synced: 0, failed: 0 };
        let rows;
        try {
            rows = (await commerceDb.listOpenOrdersForSwitch({ userId, courseId, excludeProvider: provider })).rows;
        } catch (error) {
            console.warn(`[payments] switch lookup failed ${error?.name} ${error?.code}`);
            return { ...result, failed: 1 };
        }

        for (const row of rows) {
            try {
                result[await commerceService.closeOpenPayment(row, "switch")]++;
            } catch (error) {
                result.failed++;
                console.warn(`[payments] switch failed ${row.payment_id} ${row.provider} ${error?.name}`);
            }
        }
        return result;
    },

    /**
     * Closes one pending payment: cancels at the provider, then records `payment.cancelled`. If the provider
     * refuses (already paid, or down) it syncs instead, so money that arrived is never closed away.
     * Answers "cancelled" | "synced" | "failed" (no ref yet: a createCheckout may still attach a live link).
     */
    closeOpenPayment: async (row, source) => {
        const adapter = getWebhookProvider(row.provider);
        if (!adapter) throw new Error("provider disabled");
        if (adapter.cancel && !row.provider_ref) return "failed";

        let closed = true;
        if (adapter.cancel) {
            try {
                await adapter.cancel(row.provider_ref);
            } catch (error) {
                closed = false;
                console.warn(`[payments] ${source} cancel failed ${row.payment_id} ${row.provider} ${error?.name}`);
            }
        }

        if (!closed) {
            await commerceService.syncPayment(row);
            return "synced";
        }
        await commerceService.applyPaymentEvent({
            provider: row.provider,
            event: {
                eventId: `${row.provider_ref || row.payment_id}:${source}:cancelled`,
                type: "payment.cancelled",
                providerRef: row.provider_ref,
                paymentId: row.payment_id,
                amountMinor: null,
                currency: null,
            },
            rawBody: JSON.stringify({ source, providerRef: row.provider_ref, paymentId: row.payment_id }),
        });
        return "cancelled";
    },

    /**
     * The buyer abandons their own pending gateway order. Answers the order as it now stands; when the
     * provider refused because money already arrived, that is the synced (completed) order, never a 409.
     */
    cancelOrder: async ({ userId, orderId }) => {
        const row = (await commerceDb.getPaymentForSync({ userId, orderId })).rows[0];
        if (!row) return commerceService.getOrder({ userId, orderId }); // 404, or a points order (not cancellable)
        // Already settled (another tab, a retried request): answer it as it stands, so the call is idempotent.
        if (row.order_status !== "pending") return commerceService.getOrder({ userId, orderId });
        if (row.payment_status !== "pending") {
            throw new ApiError("This order can no longer be cancelled.", 409, { code: "ORDER_NOT_CANCELLABLE", expose: true });
        }
        let outcome;
        try {
            outcome = await commerceService.closeOpenPayment(row, "user");
        } catch (error) {
            console.warn(`[payments] user cancel failed ${row.payment_id} ${row.provider} ${error?.name}`);
            outcome = "failed";
        }
        const order = outcome === "failed" ? null : await commerceService.getOrder({ userId, orderId });
        // Provider refused the cancel yet still reports the payment open: nothing changed, let the buyer retry.
        if (!order || order.status === "pending") {
            throw new ApiError("The payment provider is unavailable, please try again.", 502, { code: "PROVIDER_UNAVAILABLE", expose: true });
        }
        return order;
    },

    /**
     * Applies a webhook event whose signature the route already verified. Idempotent: the same
     * event id is a no-op. Logs only ids and the outcome, never the payload.
     */
    applyPaymentEvent: async ({ provider, event, rawBody }) => {
        const { rows } = await commerceDb.applyPaymentEvent({
            provider,
            eventId: event.eventId,
            type: event.type,
            providerRef: event.providerRef,
            paymentId: event.paymentId,
            amountMinor: event.amountMinor,
            currency: event.currency,
            payloadSha256: sha256Hex(rawBody),
        });
        const result = rows[0] || { result: "unknown" };

        if (["amount_mismatch", "unknown_payment", "already_owned"].includes(result.result)) {
            console.warn(`[payments] ${provider} event ${event.eventId} (${event.type}): ${result.result}`);
        }

        // Clear the flag first: a throw in the cache/notify steps below must not leave a completed order flagged.
        if (result.order_id && result.result === "granted") {
            await commerceDb.clearStaleFailure({ orderId: result.order_id });
        }
        if (result.user_id && ["granted", "revoked", "closed"].includes(result.result)) {
            await afterOwnershipChange(result.user_id, null);
        }
        if (result.user_id && result.result === "granted") {
            const order = (await commerceDb.getOrder({ userId: result.user_id, orderId: result.order_id })).rows[0];
            if (order) await notificationService.notifyCourse(result.user_id, "access_granted", order.course_id, result.order_id);
        } else if (result.user_id && result.result === "revoked") {
            await notificationService.notify(result.user_id, {
                kind: "access_revoked",
                title: "Order refunded",
                message: "Your course access was removed and the order refunded.",
                link: `/orders/${result.order_id}`,
                dedupeKey: result.order_id,
            });
        }

        return { result: result.result, orderId: result.order_id || null };
    },

    /**
     * Asks the provider for the payment's state and feeds a synthetic event through
     * applyPaymentEvent (same path as the webhook). Provider errors propagate.
     */
    syncPayment: async (row) => {
        const provider = getWebhookProvider(row.provider);
        if (!provider?.fetchStatus || !row.provider_ref) return { result: "unchanged" };

        const { state, amountPaid } = await provider.fetchStatus(row.provider_ref);
        if (state === "pending") return { result: "unchanged" };

        const price = Number(row.amount_minor);
        if (state === "paid" && amountPaid <= 0) {
            console.warn(`[payments] paid with no amount ${row.payment_id} ${row.provider}`);
            return { result: "unchanged" };
        }
        if (((state === "closed" || state === "failed") && amountPaid > 0) || (state === "paid" && amountPaid < price)) {
            const { rows } = await commerceDb.flagUnderpaid({ paymentId: row.payment_id });
            if (rows[0]) await afterOwnershipChange(rows[0].user_id, null);
            return { result: "underpaid", orderId: rows[0]?.order_id || null };
        }
        if (state === "paid" && amountPaid > price) {
            console.warn(`[payments] overpaid ${row.payment_id}: paid ${amountPaid}, price ${price}`);
        }

        const ref = row.provider_ref;
        const kind = { paid: "succeeded", closed: "cancelled", failed: "failed" }[state];
        if (!kind) return { result: "unchanged" };

        return commerceService.applyPaymentEvent({
            provider: row.provider,
            event: {
                eventId: `${ref}:sync:${state === "closed" ? "cancelled" : state}`,
                type: `payment.${kind}`,
                providerRef: ref,
                paymentId: row.payment_id,
                amountMinor: state === "paid" ? price : null,
                currency: state === "paid" ? row.currency : null,
            },
            rawBody: JSON.stringify({ source: "sync", state, providerRef: ref }),
        });
    },

    /** Reconciles one of the user's open orders with the provider, then returns it. A provider outage just returns the order as it is. */
    syncOrder: async ({ userId, orderId }) => {
        const row = (await commerceDb.getPaymentForSync({ userId, orderId })).rows[0];
        if (row && ["pending", "expired", "failed"].includes(row.order_status)) {
            try {
                await commerceService.syncPayment(row);
            } catch (error) {
                console.warn(`[payments] sync failed ${row.payment_id} ${error?.name} ${error?.code ?? error?.status ?? ""}`.trim());
            }
        }
        return commerceService.getOrder({ userId, orderId });
    },

    /**
     * Hourly sweep: asks each sync-capable provider about payments that are still open (or failed at
     * checkout moments ago). Sequential to spare Neon and provider rate limits; one failure does not stop the rest.
     */
    reconcilePayments: async ({ limit = 200 } = {}) => {
        const providers = getSyncProviders().map((provider) => provider.name);
        if (!providers.length) return { checked: 0, changed: 0, failed: 0 };

        const { rows } = await commerceDb.listReconcilablePayments({ providers, limit });
        let changed = 0;
        let failed = 0;
        for (const row of rows) {
            try {
                const { result } = await commerceService.syncPayment(row);
                if (result !== "unchanged" && result !== "duplicate") changed++;
            } catch (error) {
                failed++;
                console.warn(`[payments] reconcile failed ${row.payment_id} ${row.provider} ${error?.name} ${error?.code ?? error?.status ?? ""}`.trim());
            }
        }
        if (rows.length === limit) console.warn(`[payments] reconcile hit the limit of ${limit}; the rest waits for the next run`);
        return { checked: rows.length, changed, failed };
    },

    getWallet: async ({ userId, before = null, limit = 20 }) => {
        const [balance, ledger] = await Promise.all([
            commerceDb.getPointBalance({ userId }),
            commerceDb.getPointTransactions({ userId, before, limit }),
        ]);
        const hasMore = ledger.rowCount > limit;
        const transactions = ledger.rows.slice(0, limit).map((row) => ({
            id: row.id,
            direction: row.action,
            type: row.entry_type,
            amount: toNumber(row.amount),
            balanceAfter: toNumber(row.balance_after),
            source: row.source_type,
            reason: row.reason,
            createdAt: row.created_at,
            orderId: row.order_id,
            course: row.course_id ? { id: row.course_id, title: row.course_title } : null,
        }));
        const last = transactions[transactions.length - 1];

        return {
            balance,
            transactions,
            next: hasMore && last ? { createdAt: last.createdAt, id: last.id } : null,
        };
    },

    getEntitlements: async ({ userId }) => {
        const { rows } = await commerceDb.getEntitlements({ userId });
        const items = rows.map((row) => ({
            id: row.id,
            courseId: row.course_id,
            courseTitle: row.course_title,
            source: row.source,
            status: row.status,
            hasAccess: row.has_access,
            grantedAt: row.granted_at,
            expiresAt: row.expires_at,
            revokedAt: row.revoked_at,
            revokeReason: row.revoke_reason,
        }));
        return { courseIds: items.filter((item) => item.hasAccess).map((item) => item.courseId), items };
    },

    getOrders: async ({ userId, before = null, limit = 20 }) => {
        const { rows, rowCount } = await commerceDb.getOrders({ userId, before, limit });
        const hasMore = rowCount > limit;
        const orders = rows.slice(0, limit).map(mapOrder);
        return { orders, next: hasMore ? orders[orders.length - 1]?.id : null };
    },

    getOrder: async ({ userId, orderId }) => {
        const { rows } = await commerceDb.getOrder({ userId, orderId });
        if (!rows[0]) throw new ApiError("Order not found", 404);
        return mapOrder(rows[0]);
    },

    getOffers: async ({ courseId }) => {
        const { rows } = await commerceDb.getOffers({ courseId });
        const money = rows.find((row) => row.price_type === "money");
        const points = rows.find((row) => row.price_type === "points");
        const amountMinor = money ? toNumber(money.amount) : null;
        return {
            money: money ? { amountMinor, currency: money.currency, methods: getAvailableMethods({ amountMinor, currency: money.currency }) } : null,
            points: points ? { amount: toNumber(points.amount) } : null,
        };
    },
};
