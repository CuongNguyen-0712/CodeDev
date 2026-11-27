import { isProductionEnv } from "@/lib/appEnv.mjs";
import { ApiError } from "@/lib/error/apiError";
import { ORDER_TTL_MINUTES, orderUrl } from "@/services/payments/config";
import { verifySignatureHeader } from "@/services/payments/signature";

const BASE_URL = "https://api.stripe.com/v1";
const TIMEOUT_MS = 10_000;

/** Stripe's minimum charge is about 0.50 USD; this is the VND floor the checkout flow enforces. */
export const STRIPE_MIN_AMOUNT_VND = 15000;

/** Nested objects and arrays as `a[b][0][c]=v`; `undefined` and `null` are skipped. */
export function toStripeForm(obj) {
    const pairs = [];
    const walk = (value, path) => {
        if (value === undefined || value === null) return;
        if (typeof value === "object") {
            for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}[${encodeURIComponent(k)}]` : encodeURIComponent(k));
        } else {
            pairs.push(`${path}=${encodeURIComponent(String(value))}`);
        }
    };
    walk(obj, "");
    return pairs.join("&");
}

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isId = (value) => typeof value === "string" && value.length > 0;
const secretKey = () => process.env.STRIPE_SECRET_KEY || "";
const webhookSecret = () => process.env.STRIPE_WEBHOOK_SECRET || "";

async function call(path, { form, idempotencyKey } = {}) {
    const headers = { Authorization: `Bearer ${secretKey()}` };
    const init = { headers, signal: AbortSignal.timeout(TIMEOUT_MS) };
    if (form) {
        init.method = "POST";
        init.body = toStripeForm(form);
        headers["Content-Type"] = "application/x-www-form-urlencoded";
        headers["Idempotency-Key"] = idempotencyKey;
    }
    const response = await fetch(`${BASE_URL}${path}`, init);
    if (!response.ok) throw new Error(`Stripe HTTP ${response.status}`);
    const body = await response.json();
    if (!isPlainObject(body)) throw new Error("Stripe answer is not an object");
    return body;
}

/** PaymentIntent behind a charge or dispute event -> our payment id, or null when it is not ours. */
async function paymentIdOf(event, object) {
    if (!isId(object.payment_intent)) throw new ApiError("Invalid event", 400);
    let intent;
    try {
        intent = await call(`/payment_intents/${encodeURIComponent(object.payment_intent)}`);
    } catch {
        // 5xx on purpose: Stripe retries the delivery.
        throw new ApiError("Stripe lookup failed", 503);
    }
    const paymentId = intent.metadata?.paymentId;
    if (!isId(paymentId)) {
        console.warn(`[stripe] event ${event.id} payment_intent ${object.payment_intent} has no paymentId, ignored`);
        return null;
    }
    return paymentId;
}

const SESSION_TYPES = {
    "checkout.session.completed": "payment.succeeded",
    "checkout.session.async_payment_succeeded": "payment.succeeded",
    "checkout.session.async_payment_failed": "payment.failed",
    "checkout.session.expired": "payment.cancelled",
};

export const stripeProvider = {
    name: "stripe",
    isEnabled() {
        const prefixes = isProductionEnv() ? ["sk_live_", "rk_live_"] : ["sk_test_", "rk_test_"];
        return Boolean(webhookSecret() && prefixes.some((prefix) => secretKey().startsWith(prefix)));
    },
    async createCheckout({ orderId, paymentId, amountMinor, currency, courseTitle }) {
        const session = await call("/checkout/sessions", {
            idempotencyKey: `checkout:${paymentId}`,
            form: {
                mode: "payment",
                line_items: [{
                    price_data: { currency: currency.toLowerCase(), unit_amount: amountMinor, product_data: { name: courseTitle || "CodeDev course" } },
                    quantity: 1,
                }],
                client_reference_id: paymentId,
                metadata: { orderId, paymentId },
                payment_intent_data: { metadata: { paymentId } },
                payment_method_types: ["card"],
                success_url: orderUrl(orderId),
                cancel_url: orderUrl(orderId),
                // Stripe requires at least 30 minutes; one extra minute covers the clock gap.
                expires_at: Math.floor(Date.now() / 1000) + (ORDER_TTL_MINUTES + 1) * 60,
            },
        });
        if (!isId(session.id) || !isId(session.url)) throw new Error("Stripe answer has no checkout link");
        return { providerRef: session.id, checkoutUrl: session.url };
    },
    async parseWebhook(rawBody, headers) {
        // The signature check never touches parsed data.
        if (!verifySignatureHeader(webhookSecret(), rawBody, headers.get("stripe-signature"))) {
            throw new ApiError("Invalid signature", 401, { code: "INVALID_SIGNATURE" });
        }
        let event;
        try {
            event = JSON.parse(rawBody);
        } catch {
            throw new ApiError("Invalid payload", 400);
        }
        const object = event?.data?.object;
        if (!isPlainObject(event) || typeof event.type !== "string" || !isPlainObject(object)) throw new ApiError("Invalid payload", 400);
        if (typeof event.id !== "string" || !/^[A-Za-z0-9_.:-]{1,200}$/.test(event.id)) throw new ApiError("Invalid event", 400);

        const sessionType = SESSION_TYPES[event.type];
        if (sessionType) {
            if (!isId(object.id)) throw new ApiError("Invalid event", 400);
            if (object.client_reference_id == null) {
                console.warn(`[stripe] event ${event.id} session ${object.id} has no client_reference_id, ignored`);
                return null;
            }
            if (!isId(object.client_reference_id)) throw new ApiError("Invalid event", 400);
            if (event.type === "checkout.session.completed" && object.payment_status !== "paid") return null; // wait for the async event
            const succeeded = sessionType === "payment.succeeded";
            if (succeeded && (!Number.isSafeInteger(object.amount_total) || typeof object.currency !== "string")) throw new ApiError("Invalid event", 400);
            return {
                eventId: event.id,
                type: sessionType,
                providerRef: object.id,
                paymentId: object.client_reference_id,
                amountMinor: Number.isSafeInteger(object.amount_total) ? object.amount_total : null,
                currency: typeof object.currency === "string" ? object.currency.toUpperCase() : null,
            };
        }

        if (event.type === "charge.refunded" || event.type === "charge.dispute.created") {
            if (object.payment_intent == null) {
                console.warn(`[stripe] event ${event.id} ${event.type} has no payment_intent, ignored`);
                return null;
            }
            if (!isId(object.payment_intent)) throw new ApiError("Invalid event", 400);
            if (event.type === "charge.refunded" && object.refunded !== true) {
                console.warn(`[stripe] event ${event.id} is a partial refund, ignored`);
                return null;
            }
            const paymentId = await paymentIdOf(event, object);
            if (!paymentId) return null;
            const type = event.type === "charge.refunded" ? "payment.refunded" : "payment.disputed";
            return { eventId: event.id, type, providerRef: null, paymentId, amountMinor: null, currency: null };
        }
        if (event.type === "refund.failed") {
            if (!isId(object.id) || !isId(object.payment_intent)) throw new ApiError("Invalid event", 400);
            console.warn(`[payments] stripe refund.failed ${object.id} pi ${object.payment_intent}`);
        }
        return null;
    },
    async fetchStatus(sessionId) {
        const session = await call(`/checkout/sessions/${encodeURIComponent(sessionId)}`);
        if (session.status === "complete" && session.payment_status === "paid") {
            return { state: "paid", amountPaid: Number.isSafeInteger(session.amount_total) ? session.amount_total : 0 };
        }
        return { state: session.status === "expired" ? "closed" : "pending", amountPaid: 0 };
    },
    async refund({ providerRef, orderId }) {
        const session = await call(`/checkout/sessions/${encodeURIComponent(providerRef)}`);
        if (!isId(session.payment_intent)) throw new Error("Stripe session has no payment_intent");
        const refund = await call("/refunds", {
            idempotencyKey: `refund:${orderId}`,
            form: { payment_intent: session.payment_intent, reason: "requested_by_customer", metadata: { orderId } },
        });
        return { id: refund.id, status: refund.status, amount: refund.amount };
    },
};
