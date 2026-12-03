import { appEnv, isProductionEnv } from "@/lib/appEnv.mjs";
import { ApiError } from "@/lib/error/apiError";
import { ORDER_TTL_MINUTES, orderUrl } from "@/services/payments/config";
import { payosProvider } from "@/services/payments/payos";
import { STRIPE_MIN_AMOUNT_VND, stripeProvider } from "@/services/payments/stripe";
import { signatureHeader, verifySignatureHeader } from "@/services/payments/signature";

export { ORDER_TTL_MINUTES, orderUrl };

/**
 * Payment provider adapters. A provider implements:
 *   name                         lower-case id stored in commerce.payment.provider
 *   isEnabled()                  configured for this environment
 *   createCheckout(payment)      -> { providerRef, checkoutUrl, ... }  (card: clientSecret; vietqr: qrCode)
 *   parseWebhook(rawBody, headers) -> normalised event, or throws ApiError 401 on a bad signature
 *
 * Normalised event: { eventId, type: payment.succeeded|failed|cancelled|refunded|disputed,
 *                     providerRef, paymentId, amountMinor, currency }
 *
 * No real provider is wired yet (choice pending: see docs/premium-onboarding-design.md). The
 * `mock` provider exercises the whole flow (signed webhooks included) outside production only.
 */

const EVENT_TYPES = new Set(["payment.succeeded", "payment.failed", "payment.cancelled", "payment.refunded", "payment.disputed"]);

function parseSignedEvent(secret, rawBody, headers) {
    if (!verifySignatureHeader(secret, rawBody, headers.get("x-codedev-signature"))) {
        throw new ApiError("Invalid signature", 401, { code: "INVALID_SIGNATURE" });
    }

    let body;
    try {
        body = JSON.parse(rawBody);
    } catch {
        throw new ApiError("Invalid payload", 400);
    }

    const event = {
        eventId: String(body?.id || ""),
        type: String(body?.type || ""),
        providerRef: body?.data?.providerRef ? String(body.data.providerRef) : null,
        paymentId: body?.data?.paymentId ? String(body.data.paymentId) : null,
        amountMinor: Number.isSafeInteger(body?.data?.amountMinor) ? body.data.amountMinor : null,
        currency: typeof body?.data?.currency === "string" ? body.data.currency.toUpperCase() : null,
    };

    if (!/^[A-Za-z0-9_.:-]{1,200}$/.test(event.eventId) || !EVENT_TYPES.has(event.type)) {
        throw new ApiError("Invalid event", 400);
    }

    return event;
}

const mockProvider = {
    name: "mock",
    secret: () => process.env.PAYMENT_MOCK_WEBHOOK_SECRET || "",
    isEnabled() {
        // Off on Vercel production and on previews, except the preview that is staging (docs/environments.md).
        // shortcut: Vercel applies Preview env vars to every preview deployment, so APP_ENV=staging there
        // enables mock on PR previews too; scope APP_ENV to the staging branch in Vercel to narrow it.
        const vercel = process.env.VERCEL_ENV;
        const vercelOk = vercel !== "production" && (vercel !== "preview" || appEnv() === "staging");
        return !isProductionEnv() && vercelOk && this.secret().length >= 16;
    },
    async createCheckout({ orderId, paymentId }) {
        return {
            providerRef: `mock_${paymentId}`,
            // Relative URL: the mock checkout page of this app (never used in production).
            checkoutUrl: `/checkout/mock/${encodeURIComponent(orderId)}`,
        };
    },
    parseWebhook(rawBody, headers) {
        return parseSignedEvent(this.secret(), rawBody, headers);
    },
    /** Builds a signed delivery as the provider would send it (mock checkout page, tests). */
    signEvent(event) {
        const rawBody = JSON.stringify(event);
        return { rawBody, headers: new Headers({ "x-codedev-signature": signatureHeader(this.secret(), rawBody) }) };
    },
};

const PROVIDERS = { [mockProvider.name]: mockProvider, [payosProvider.name]: payosProvider, [stripeProvider.name]: stripeProvider };

const METHODS = ["vietqr", "card"];

/** PAYMENT_METHODS: the methods that accept new orders (default vietqr, unknown values dropped). */
export function enabledMethods() {
    const raw = String(process.env.PAYMENT_METHODS || "").trim();
    if (!raw) return ["vietqr"];
    return [...new Set(raw.split(",").map((m) => m.trim().toLowerCase()).filter((m) => METHODS.includes(m)))];
}

/** The provider for a new checkout by `method`, or null when that method is off or has no enabled provider. */
export function getCheckoutProvider(method = "vietqr") {
    if (!enabledMethods().includes(method)) return null;
    const provider = method === "card" ? stripeProvider : PROVIDERS[String(process.env.PAYMENT_PROVIDER || "").trim().toLowerCase()];
    return provider?.isEnabled() ? provider : null;
}

/** Methods a buyer can pick for this price. Card needs the Stripe minimum for VND. */
export function getAvailableMethods({ amountMinor, currency }) {
    return enabledMethods().filter((method) => {
        if (!getCheckoutProvider(method)) return false;
        if (method === "vietqr") return currency === "VND";
        return method !== "card" || currency !== "VND" || amountMinor >= STRIPE_MIN_AMOUNT_VND;
    });
}

/** Enabled providers that can report a payment's status (hourly reconcile). */
export function getSyncProviders() {
    return Object.values(PROVIDERS).filter((provider) => provider.isEnabled() && typeof provider.fetchStatus === "function");
}

/** Provider addressed by a webhook URL; disabled providers do not exist from the outside. */
export function getWebhookProvider(name) {
    const provider = PROVIDERS[String(name || "").toLowerCase()];
    return provider?.isEnabled() ? provider : null;
}
