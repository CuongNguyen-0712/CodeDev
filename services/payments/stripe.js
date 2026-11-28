import { isProductionEnv } from "@/lib/appEnv.mjs";
import { ApiError } from "@/lib/error/apiError";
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

const INTENT_TYPES = { "payment_intent.succeeded": "payment.succeeded", "payment_intent.canceled": "payment.cancelled" };

export const stripeProvider = {
    name: "stripe",
    isEnabled() {
        const prefixes = isProductionEnv() ? ["sk_live_", "rk_live_"] : ["sk_test_", "rk_test_"];
        return Boolean(webhookSecret() && prefixes.some((prefix) => secretKey().startsWith(prefix)));
    },
    async createCheckout({ orderId, paymentId, amountMinor, currency, courseTitle }) {
        const intent = await call("/payment_intents", {
            idempotencyKey: `checkout:${paymentId}`,
            form: {
                amount: amountMinor,
                currency: currency.toLowerCase(),
                automatic_payment_methods: { enabled: true, allow_redirects: "never" },
                description: courseTitle || "CodeDev course",
                metadata: { orderId, paymentId },
            },
        });
        if (!isId(intent.id) || !isId(intent.client_secret) || !isId(intent.status)) throw new Error("Stripe answer has no PaymentIntent");
        return { providerRef: intent.id, checkoutUrl: null, clientSecret: intent.client_secret, status: intent.status };
    },
    /** Reads an existing PaymentIntent back (a reused order must not create a second one). */
    async retrieve(piId) {
        const intent = await call(`/payment_intents/${encodeURIComponent(piId)}`);
        if (!isId(intent.client_secret) || !isId(intent.status)) throw new Error("Stripe answer has no PaymentIntent");
        return { clientSecret: intent.client_secret, status: intent.status };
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

        const intentType = INTENT_TYPES[event.type];
        if (intentType || event.type === "payment_intent.payment_failed") {
            if (!isId(object.id)) throw new ApiError("Invalid event", 400);
            const paymentId = object.metadata?.paymentId;
            if (!isId(paymentId)) {
                console.warn(`[stripe] event ${event.id} payment_intent ${object.id} has no paymentId, ignored`);
                return null;
            }
            if (!intentType) {
                // The buyer may retry another card on the same PaymentIntent.
                console.warn(`[stripe] event ${event.id} payment_intent ${object.id} payment failed`);
                return null;
            }
            const succeeded = intentType === "payment.succeeded";
            if (succeeded && (!Number.isSafeInteger(object.amount_received) || typeof object.currency !== "string")) throw new ApiError("Invalid event", 400);
            return {
                eventId: event.id,
                type: intentType,
                providerRef: object.id,
                paymentId,
                amountMinor: succeeded ? object.amount_received : null,
                currency: succeeded ? object.currency.toUpperCase() : null,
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
    async fetchStatus(piId) {
        const intent = await call(`/payment_intents/${encodeURIComponent(piId)}`);
        if (intent.status === "succeeded") {
            return { state: "paid", amountPaid: Number.isSafeInteger(intent.amount_received) ? intent.amount_received : 0 };
        }
        return { state: intent.status === "canceled" ? "closed" : "pending", amountPaid: 0 };
    },
    async refund({ providerRef, orderId }) {
        const refund = await call("/refunds", {
            idempotencyKey: `refund:${orderId}`,
            form: { payment_intent: providerRef, reason: "requested_by_customer", metadata: { orderId } },
        });
        return { id: refund.id, status: refund.status, amount: refund.amount };
    },
    /** Throws on any failure, including a PaymentIntent that already succeeded. */
    async cancel(piId) {
        const response = await fetch(`${BASE_URL}/payment_intents/${encodeURIComponent(piId)}/cancel`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${secretKey()}`,
                "Content-Type": "application/x-www-form-urlencoded",
                "Idempotency-Key": `cancel:${piId}`,
            },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!response.ok) {
            const body = await response.json().catch(() => null);
            throw new Error(`Stripe cancel ${response.status} ${String(body?.error?.code ?? "unknown")}`);
        }
    },
};
