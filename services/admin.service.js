import { adminDb } from "@/db/admin.db";
import { withTransaction } from "@/lib/dbTransaction";
import { ApiError } from "@/lib/error/apiError";
import { actorCan } from "@/lib/authz";
import { collectRows, EXPORT_MAX_ROWS } from "@/lib/csv";
import { pageOf } from "@/lib/keysetCursor";
import { redis } from "@/lib/cache";
import { cacheKeys, invalidateUserCache } from "@/lib/cacheKeys";
import { revalidateCatalogStats, revalidateCoursePage } from "@/lib/pageCache";
import { publishToUser } from "@/lib/pusher";
import { events, progressReasons } from "@/lib/realtime";
import { maskEmail } from "@/services/adminUser.service";
import { notificationService } from "@/services/notification.service";
import { getWebhookProvider } from "@/services/payments";

/**
 * Admin / course manager operations. The caller has already passed `requirePermission`
 * (permissions read from the database). Every write and its identity.audit_log row commit in one
 * transaction; catalog caches are dropped afterwards (prices / visibility are catalog data).
 */

const toNumber = (value) => (value === null || value === undefined ? null : Number(value));

// The adjustment reason is an internal note (audit log): the learner sees the amount only.
function notifyAdjustment(input, unit, link) {
    const amount = Math.abs(input.amount).toLocaleString("en-US");
    return notificationService.notify(input.userId, {
        kind: "balance_adjusted",
        title: unit === "points" ? "Points adjusted" : "EXP adjusted",
        message: input.amount > 0
            ? `The CodeDev team added ${amount} ${unit} to your account.`
            : `The CodeDev team removed ${amount} ${unit} from your account.`,
        link,
        dedupeKey: `${unit}:${input.idempotencyKey}`,
    });
}

const REFUND_REQUIRED_REASONS = ["already_owned_refund_required", "underpaid_refund_required"];
const STRIPE_REFUND_STATUSES = ["pending", "requires_action", "succeeded", "failed", "canceled"];

const isRefundable = (order) =>
    order.status === "completed" || (order.status !== "refunded" && REFUND_REQUIRED_REASONS.includes(order.failure_reason));

const providerDown = () => new ApiError("The payment provider is unavailable, please try again.", 502, { code: "PROVIDER_UNAVAILABLE" });

function mapCourse(row) {
    return {
        id: row.id,
        title: row.title,
        level: row.level,
        publishStatus: row.publish_status,
        publishedAt: row.published_at,
        accessModel: row.access_model,
        courseType: row.course_type,
        students: row.students,
        lessons: row.lessons,
        modules: row.modules,
        languageName: row.language_name,
        categoryName: row.category_name,
        skills: row.skills,
        roleCodes: row.role_codes,
        industryCodes: row.industry_codes,
        goalCodes: row.goal_codes,
        prerequisiteIds: row.prerequisite_ids,
        offers: (row.offers || []).map((o) => ({ ...o, amount: toNumber(o.amount) })),
        updatedAt: row.updated_at,
    };
}

export async function dropCatalogCaches(courseId) {
    revalidateCoursePage(courseId);
    revalidateCatalogStats();
    try {
        // Public course lists are keyed per query and expire within TTL.COURSE_LIST_PUBLIC.
        await redis.del(
            cacheKeys.courseDetailsAllLocales(courseId),
            cacheKeys.courseFilterOptionsAllLocales(),
            cacheKeys.catalogStats(),
            cacheKeys.recommendationCandidatesAllLocales(),
        );
    } catch (error) {
        console.error("[admin] cache invalidation failed:", error?.message);
    }
}

async function withCourse(actor, courseId, work) {
    const result = await withTransaction(async (client) => {
        const before = await adminDb.lockCourse(client, courseId);
        if (!before) throw new ApiError("Course not found", 404);
        const audit = await work(client, before);
        const after = await adminDb.lockCourse(client, courseId);
        await adminDb.audit(client, {
            actorId: actor.id,
            targetType: "course",
            targetId: courseId,
            before: mapCourse(before),
            after: mapCourse(after),
            ...audit,
        });
        return mapCourse(after);
    });
    await dropCatalogCaches(courseId);
    return result;
}

/** Points, EXP and course access never go to the actor or to someone of the same or a higher role. */
function assertOtherLowerRank(actor, user) {
    if (user.public_id === actor.publicId) throw new ApiError("You cannot change your own points, EXP or course access.", 403, { code: "FORBIDDEN" });
    if (Number(user.rank) >= Number(actor.rank)) throw new ApiError("This account has the same or a higher role than yours.", 403, { code: "FORBIDDEN" });
}

export const adminService = {
    listCourses: async () => {
        const [courses, taxonomy] = await Promise.all([adminDb.listCourses(), adminDb.getTaxonomy()]);
        const pick = (kind) => taxonomy.rows.filter((row) => row.kind === kind).map(({ code, name }) => ({ code, name }));
        return {
            courses: courses.rows.map(mapCourse),
            taxonomy: { skills: pick("skill"), roles: pick("role"), industries: pick("industry"), goals: pick("goal") },
        };
    },

    updateCourse: async ({ actor, courseId, input }) => {
        return withCourse(actor, courseId, async (client, course) => {
            if (input.accessModel === "free" && (course.offers || []).length > 0) {
                throw new ApiError("Remove the course prices before making it free.", 409, { code: "HAS_OFFERS" });
            }
            await adminDb.updateCourseColumns(client, course.db_id, input);
            if (input.skills) {
                await adminDb.replaceCourseSet(client, course.db_id, "skill", input.skills.map((s) => s.code),
                    new Map(input.skills.map((s) => [s.code, s.weight])));
            }
            if (input.roleCodes) await adminDb.replaceCourseSet(client, course.db_id, "role", input.roleCodes);
            if (input.industryCodes) await adminDb.replaceCourseSet(client, course.db_id, "industry", input.industryCodes);
            if (input.goalCodes) await adminDb.replaceCourseSet(client, course.db_id, "goal", input.goalCodes);
            if (input.prerequisiteIds) await adminDb.replacePrerequisites(client, course.db_id, input.prerequisiteIds);
            return { action: "course.update", reason: input.reason || null };
        });
    },

    setPublishStatus: async ({ actor, courseId, status, reason }) => {
        return withCourse(actor, courseId, async (client, course) => {
            if (status === "published" && course.access_model === "premium" && (course.offers || []).length === 0) {
                throw new ApiError("A premium course needs a price before it is published.", 409, { code: "NO_OFFER" });
            }
            await adminDb.setPublishStatus(client, course.db_id, status);
            return { action: `course.${status}`, reason: reason || null };
        });
    },

    setOffer: async ({ actor, courseId, input }) => {
        return withCourse(actor, courseId, async (client, course) => {
            if (course.access_model !== "premium") {
                throw new ApiError("Only premium courses have prices.", 409, { code: "NOT_PREMIUM" });
            }
            await adminDb.deactivateOffer(client, course.db_id, input.priceType);
            await adminDb.insertOffer(client, {
                courseDbId: course.db_id,
                priceType: input.priceType,
                amount: input.amount,
                currency: input.priceType === "money" ? input.currency : null,
                actorId: actor.id,
            });
            return { action: "offer.set", reason: input.reason || null };
        });
    },

    removeOffer: async ({ actor, courseId, priceType, reason }) => {
        return withCourse(actor, courseId, async (client, course) => {
            const removed = await adminDb.deactivateOffer(client, course.db_id, priceType);
            if (removed.rowCount === 0) throw new ApiError("This course has no such price.", 404);
            return { action: "offer.remove", reason: reason || null };
        });
    },

    /** Credit (amount > 0) or debit (amount < 0) a user's points, with a reason, exactly once per key. */
    adjustPoints: async ({ actor, input, ip }) => {
        const result = await withTransaction(async (client) => {
            const user = await adminDb.findUserForUpdate(client, input.userId);
            if (!user) throw new ApiError("User not found", 404);
            assertOtherLowerRank(actor, user);

            const entry = await adminDb.postPoints(client, {
                userDbId: user.id,
                action: input.amount > 0 ? "credit" : "debit",
                entryType: "adjusted",
                amount: Math.abs(input.amount),
                sourceType: "admin_adjustment",
                // Unique per adjustment: the ledger row id is not known yet, so use a time-based id.
                sourceId: Date.now() * 1000 + Math.floor(Math.random() * 1000),
                idempotencyKey: `adjust:${input.idempotencyKey}`,
                actorId: actor.id,
                reason: input.reason,
            });

            if (entry.created) {
                await adminDb.audit(client, {
                    actorId: actor.id,
                    action: "points.adjust",
                    targetType: "user",
                    targetId: input.userId,
                    reason: input.reason,
                    before: { points: toNumber(user.points) },
                    after: { points: toNumber(entry.balance_after), amount: input.amount },
                    ip,
                });
            }

            return { userId: input.userId, balanceAfter: toNumber(entry.balance_after), replayed: !entry.created };
        });

        await invalidateUserCache(input.userId);
        if (!result.replayed) await notifyAdjustment(input, "points", "/orders?tab=points");
        return result;
    },

    /** Add (amount > 0) or remove (amount < 0, floored at 0) a user's EXP, with a reason, exactly once per key. */
    adjustExperience: async ({ actor, input, ip }) => {
        const result = await withTransaction(async (client) => {
            const user = await adminDb.findUserForUpdate(client, input.userId);
            if (!user) throw new ApiError("User not found", 404);
            assertOtherLowerRank(actor, user);

            const entry = await adminDb.postExp(client, {
                userDbId: user.id,
                amount: input.amount,
                idempotencyKey: `adjust-exp:${input.idempotencyKey}`,
                actorId: actor.id,
                reason: input.reason,
            });

            if (entry.created) {
                await adminDb.audit(client, {
                    actorId: actor.id,
                    action: "experience.adjust",
                    targetType: "user",
                    targetId: input.userId,
                    reason: input.reason,
                    before: { exp: toNumber(user.exp), level: user.exp_level },
                    after: { exp: toNumber(entry.exp_after), level: entry.new_level, amount: entry.awarded },
                    ip,
                });
            }

            return {
                userId: input.userId,
                expAfter: toNumber(entry.exp_after),
                level: entry.new_level,
                replayed: !entry.created,
            };
        });

        await invalidateUserCache(input.userId);
        if (!result.replayed) await notifyAdjustment(input, "EXP", "/profile");
        return result;
    },

    /** Points orders go to refundPointsOrder, money orders (they have a payment) to refundMoneyOrder. */
    refundOrder: async (args) => {
        const payment = await adminDb.getOrderPayment(args.orderId);
        return payment ? adminService.refundMoneyOrder({ ...args, payment }) : adminService.refundPointsOrder(args);
    },

    /** What the admin must hand back (manual: the money the provider received, read before any transfer) or what Stripe will refund. */
    getRefundQuote: async ({ orderId }) => {
        const payment = await adminDb.getOrderPayment(orderId);
        if (!payment) {
            if (!(await adminDb.getOrder({ orderId }))) throw new ApiError("Order not found", 404);
            return { provider: "points", method: "points", amountReceived: null, currency: null };
        }
        const base = { provider: payment.provider, method: payment.provider === "stripe" ? "stripe" : "manual", currency: payment.currency };
        if (payment.provider !== "payos") return { ...base, amountReceived: toNumber(payment.amount_minor) };
        const provider = getWebhookProvider("payos");
        if (!provider) throw providerDown();
        try {
            return { ...base, amountReceived: (await provider.fetchStatus(payment.provider_ref)).amountPaid };
        } catch (error) {
            console.error("[admin] payos status failed:", orderId, error?.message);
            throw providerDown();
        }
    },

    /**
     * Refunds a money order. payOS and mock: the admin already transferred the money and records the
     * bank transfer reference. Stripe: the Refunds API. Provider calls happen before the transaction.
     * Access is revoked here (Stripe 'pending': when charge.refunded arrives).
     */
    refundMoneyOrder: async ({ actor, orderId, reason, transferReference, ip, payment }) => {
        const first = await withTransaction((client) => adminDb.lockOrder(client, orderId));
        if (!first) throw new ApiError("Order not found", 404);
        if (!isRefundable(first)) {
            throw new ApiError(`This order cannot be refunded (it is ${first.status}).`, 409, { code: "ORDER_NOT_REFUNDABLE" });
        }

        const isStripe = payment.provider === "stripe";
        let amountRefunded;
        let evidence; // what the audit row records about the money going back
        if (isStripe) {
            const provider = getWebhookProvider("stripe");
            if (!provider) throw providerDown();
            let refund;
            try {
                refund = await provider.refund({ providerRef: payment.provider_ref, orderId });
            } catch (error) {
                console.error("[admin] stripe refund failed:", orderId, error?.message);
                throw providerDown();
            }
            if (!STRIPE_REFUND_STATUSES.includes(refund?.status) || !Number.isSafeInteger(refund?.amount) || typeof refund?.id !== "string") {
                console.error("[admin] stripe refund answered an unexpected body:", orderId);
                throw new ApiError("The refund could not be completed, try again or use the Stripe Dashboard.", 502, { code: "REFUND_FAILED" });
            }
            if (refund.status === "failed" || refund.status === "canceled") {
                throw new ApiError("Stripe did not complete the refund, try again or use the Stripe Dashboard.", 502, { code: "REFUND_FAILED" });
            }
            if (refund.status !== "succeeded") {
                await withTransaction(async (client) => {
                    const order = await adminDb.lockOrder(client, orderId);
                    await adminDb.audit(client, {
                        actorId: actor.id,
                        action: "order.refund_requested",
                        targetType: "order",
                        targetId: orderId,
                        reason,
                        before: { status: order.status },
                        after: { stripeRefundId: refund.id, amountRequested: refund.amount, currency: order.currency },
                        ip,
                    });
                });
                return { orderId, status: "pending", amountRefunded: null };
            }
            amountRefunded = refund.amount;
            evidence = { stripeRefundId: refund.id };
        } else {
            if (!transferReference) {
                throw new ApiError("Enter the bank transfer reference.", 422, { code: "TRANSFER_REFERENCE_REQUIRED" });
            }
            if (payment.provider === "payos") {
                const provider = getWebhookProvider("payos");
                if (!provider) throw providerDown();
                let status;
                try {
                    status = await provider.fetchStatus(payment.provider_ref);
                } catch (error) {
                    console.error("[admin] payos status failed:", orderId, error?.message);
                    throw providerDown();
                }
                amountRefunded = status.amountPaid;
                if (!(amountRefunded > 0)) {
                    throw new ApiError("The provider has no money received for this order.", 409, { code: "NOTHING_RECEIVED" });
                }
            } else {
                amountRefunded = toNumber(first.amount_minor);
            }
            evidence = { transferReference };
        }

        const result = await withTransaction(async (client) => {
            const order = await adminDb.lockOrder(client, orderId);
            if (order.status === "refunded" && evidence.stripeRefundId) {
                // Stripe moved the money and its charge.refunded webhook committed first: record who asked.
                await adminDb.audit(client, {
                    actorId: actor.id,
                    action: "order.refund",
                    targetType: "order",
                    targetId: order.public_id,
                    reason,
                    before: { status: order.status },
                    after: { status: "refunded", amountRefunded, currency: order.currency, ...evidence, revoked: 0, via: "webhook" },
                    ip,
                });
                return { userId: order.user_public_id, revoked: 0 };
            }
            if (!isRefundable(order)) {
                throw new ApiError(`This order cannot be refunded (it is ${order.status}).`, 409, { code: "ORDER_NOT_REFUNDABLE" });
            }
            // The amount was read for the order as it was; a late payment or sync may have changed it since.
            if (order.status !== first.status || order.failure_reason !== first.failure_reason) {
                throw new ApiError("The order changed while the refund was running. Reload and try again.", 409, { code: "ORDER_CHANGED" });
            }
            await adminDb.markPaymentRefunded(client, payment.id);
            await adminDb.markOrderRefunded(client, order.id);
            const revoked = await adminDb.revokeEntitlementsOfOrder(client, order.id, "refund");
            await adminDb.audit(client, {
                actorId: actor.id,
                action: "order.refund",
                targetType: "order",
                targetId: order.public_id,
                reason,
                before: { status: order.status },
                after: { status: "refunded", amountRefunded, currency: order.currency, ...evidence, revoked: revoked.rowCount },
                ip,
            });
            return { userId: order.user_public_id, revoked: revoked.rowCount };
        });

        if (result.revoked > 0) {
            await invalidateUserCache(result.userId);
            await publishToUser(result.userId, events.PROGRESS_UPDATED, { courseId: null, reason: progressReasons.OWNERSHIP_CHANGED });
            await notificationService.notify(result.userId, {
                kind: "access_revoked",
                title: "Order refunded",
                message: "Your course access was removed and the order refunded.",
                link: `/orders/${orderId}`,
                dedupeKey: orderId,
            });
        }
        return { orderId, status: "refunded", amountRefunded };
    },

    /**
     * Refunds a points order: points back (ledger 'refunded'), order refunded, entitlement
     * revoked. Money orders go through refundOrder / refundMoneyOrder.
     */
    refundPointsOrder: async ({ actor, orderId, reason, ip }) => {
        const result = await withTransaction(async (client) => {
            const order = await adminDb.lockOrder(client, orderId);
            if (!order) throw new ApiError("Order not found", 404);
            if (order.method !== "points") {
                throw new ApiError("Money orders are refunded through the payment provider.", 409, { code: "PROVIDER_REFUND_REQUIRED" });
            }
            if (order.status !== "completed") {
                throw new ApiError(`Only completed orders can be refunded (this one is ${order.status}).`, 409, { code: "ORDER_NOT_REFUNDABLE" });
            }

            const entry = await adminDb.postPoints(client, {
                userDbId: order.user_id,
                action: "credit",
                entryType: "refunded",
                amount: toNumber(order.points_total),
                sourceType: "order",
                sourceId: order.id,
                idempotencyKey: `refund:${order.public_id}`,
                orderId: order.id,
                actorId: actor.id,
                reason,
            });
            await adminDb.markOrderRefunded(client, order.id);
            const revoked = await adminDb.revokeEntitlementsOfOrder(client, order.id, "refund");
            await adminDb.audit(client, {
                actorId: actor.id,
                action: "order.refund",
                targetType: "order",
                targetId: order.public_id,
                reason,
                before: { status: order.status },
                after: { status: "refunded", pointsReturned: toNumber(order.points_total), revoked: revoked.rowCount },
                ip,
            });

            return { orderId: order.public_id, userId: order.user_public_id, balanceAfter: toNumber(entry.balance_after) };
        });

        await invalidateUserCache(result.userId);
        await publishToUser(result.userId, events.PROGRESS_UPDATED, { courseId: null, reason: progressReasons.OWNERSHIP_CHANGED });
        await notificationService.notify(result.userId, {
            kind: "access_revoked",
            title: "Order refunded",
            message: "Your points were returned and course access removed.",
            link: `/orders/${result.orderId}`,
            dedupeKey: result.orderId,
        });
        return { orderId: result.orderId, balanceAfter: result.balanceAfter };
    },

    grantEntitlement: async ({ actor, input, ip }) => {
        const result = await withTransaction(async (client) => {
            const user = await adminDb.findUserForUpdate(client, input.userId);
            if (!user) throw new ApiError("User not found", 404);
            assertOtherLowerRank(actor, user);
            const course = await adminDb.lockCourse(client, input.courseId);
            if (!course || course.publish_status === "archived") throw new ApiError("Course not found", 404);

            const granted = await adminDb.grantEntitlement(client, {
                userDbId: user.id,
                courseDbId: course.db_id,
                expiresAt: input.expiresAt || null,
                actorId: actor.id,
            });
            if (granted.rowCount === 0) throw new ApiError("The user already has access to this course.", 409, { code: "ALREADY_OWNED" });

            await adminDb.audit(client, {
                actorId: actor.id,
                action: "entitlement.grant",
                targetType: "user",
                targetId: input.userId,
                reason: input.reason,
                after: { courseId: input.courseId, entitlementId: granted.rows[0].public_id, expiresAt: input.expiresAt || null },
                ip,
            });
            return { entitlementId: granted.rows[0].public_id };
        });

        await invalidateUserCache(input.userId);
        await publishToUser(input.userId, events.PROGRESS_UPDATED, { courseId: input.courseId, reason: progressReasons.OWNERSHIP_CHANGED });
        await notificationService.notifyCourse(input.userId, "access_granted", input.courseId, result.entitlementId);
        return result;
    },

    revokeEntitlement: async ({ actor, input, ip }) => {
        const result = await withTransaction(async (client) => {
            const revoked = await adminDb.revokeEntitlement(client, input.entitlementId, "admin");
            if (revoked.rowCount === 0) throw new ApiError("Active entitlement not found", 404);
            const row = revoked.rows[0];
            // Same rule as granting: never the actor's own access or someone of the same or a higher role (rolls back).
            assertOtherLowerRank(actor, await adminDb.userRank(client, row.user_public_id));
            await adminDb.audit(client, {
                actorId: actor.id,
                action: "entitlement.revoke",
                targetType: "user",
                targetId: row.user_public_id,
                reason: input.reason,
                before: { entitlementId: row.public_id, courseId: row.course_public_id, source: row.source, status: "active" },
                after: { status: "revoked" },
                ip,
            });
            return { userId: row.user_public_id, courseId: row.course_public_id };
        });

        await invalidateUserCache(result.userId);
        await publishToUser(result.userId, events.PROGRESS_UPDATED, { courseId: result.courseId, reason: progressReasons.OWNERSHIP_CHANGED });
        await notificationService.notifyCourse(result.userId, "access_revoked", result.courseId, input.entitlementId);
        return { revoked: true };
    },

    findUsers: async ({ query, pii = false }) => {
        const { rows } = await adminDb.findUsers({ query, matchEmail: pii });
        return rows.map((row) => ({ ...row, email: pii ? row.email : maskEmail(row.email), points: toNumber(row.points) }));
    },

    getUserEntitlements: async ({ userId }) => {
        const { rows } = await adminDb.getUserEntitlements({ userId });
        return rows;
    },

    listOrders: async ({ cursor, limit = 50, ...filters } = {}) => {
        if (cursor && !/^\d{1,18}$/.test(cursor)) throw new ApiError("Invalid cursor", 400);
        const { rows, total } = await adminDb.listOrders({ ...filters, cursor: cursor || null, limit: limit + 1, withTotal: !cursor });
        const { items, nextCursor } = pageOf(rows, limit, (row) => row.cursor_id);
        return {
            items: items.map(({ cursor_id: _cursor, ...row }) => ({ ...row, amount_minor: toNumber(row.amount_minor), points_total: toNumber(row.points_total) })),
            nextCursor,
            total,
        };
    },

    /** Rows for the CSV export: what the orders list shows (no email), same filters. Audited. */
    exportOrders: async ({ actor, ip = null, cap = EXPORT_MAX_ROWS, pageSize = 500, ...filters }) => {
        const { rows, truncated } = await collectRows(async (cursor, limit) => {
            const { rows: found } = await adminDb.listOrders({ ...filters, cursor, limit: limit + 1 });
            const page = found.slice(0, limit);
            return { rows: page, next: found.length > limit ? page[page.length - 1].cursor_id : null };
        }, cap, pageSize);
        await withTransaction((client) => adminDb.audit(client, {
            actorId: actor.id, action: "export", targetType: "orders", targetId: "csv", ip, after: { filters: { ...filters, q: Boolean(filters.q) }, rows: rows.length, ...(truncated && { truncated }) },
        }));
        return { rows: rows.map(({ cursor_id: _cursor, ...row }) => ({ ...row, amount_minor: toNumber(row.amount_minor), points_total: toNumber(row.points_total) })), truncated };
    },

    getOrder: async ({ actor, orderId }) => {
        const detail = await adminDb.getOrder({ orderId });
        if (!detail) throw new ApiError("Order not found", 404);
        const { order, items, payments, events } = detail;
        return {
            order: {
                ...order,
                email: actorCan(actor, "user.pii") ? order.email : maskEmail(order.email),
                amount_minor: toNumber(order.amount_minor),
                points_total: toNumber(order.points_total),
            },
            items: items.map((item) => ({ ...item, amount_minor: toNumber(item.amount_minor), points: toNumber(item.points) })),
            payments: payments.map((payment) => ({ ...payment, amount_minor: toNumber(payment.amount_minor) })),
            events,
        };
    },

};
