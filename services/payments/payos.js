import crypto from "crypto";
import { ApiError } from "@/lib/error/apiError";
import { ORDER_TTL_MINUTES, orderUrl } from "@/services/payments/config";
import { sha256Hex } from "@/services/payments/signature";

const BASE_URL = "https://api-merchant.payos.vn";
const TIMEOUT_MS = 10_000;

const hmacHex = (key, text) => crypto.createHmac("sha256", key).update(text, "utf8").digest("hex");

/** Create-request signature: five fields, alphabetical, no URL encoding. */
export function payosRequestSignature({ amount, cancelUrl, description, orderCode, returnUrl }, checksumKey) {
    return hmacHex(checksumKey, `amount=${amount}&cancelUrl=${cancelUrl}&description=${description}&orderCode=${orderCode}&returnUrl=${returnUrl}`);
}

// Sorts keys recursively; matches the payOS SDK for the flat / array-of-flat-object data payOS sends.
const sortKeys = (value) => {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortKeys(value[k])]));
    return value;
};

function dataValue(value) {
    if (value === null || value === "null" || value === "undefined") return "";
    if (Array.isArray(value)) return JSON.stringify(sortKeys(value));
    // Never call a toString that came from the request body.
    return typeof value === "object" ? Object.prototype.toString.call(value) : String(value);
}

/** Webhook `data` signature: sorted keys joined as key=value with &; undefined keys dropped. */
export function payosDataSignature(data, checksumKey) {
    const text = Object.keys(data).sort()
        .filter((key) => data[key] !== undefined)
        .map((key) => `${key}=${dataValue(data[key])}`)
        .join("&");
    return hmacHex(checksumKey, text);
}

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const keys = () => ({
    clientId: process.env.PAYOS_CLIENT_ID || "",
    apiKey: process.env.PAYOS_API_KEY || "",
    checksumKey: process.env.PAYOS_CHECKSUM_KEY || "",
});

async function call(path, init = {}) {
    const { clientId, apiKey } = keys();
    const response = await fetch(`${BASE_URL}${path}`, {
        ...init,
        headers: { "x-client-id": clientId, "x-api-key": apiKey, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`payOS HTTP ${response.status}`);
    const body = await response.json();
    // payOS answers 200 with an error code in the body.
    if (body?.code !== "00" || !isPlainObject(body.data)) throw new Error(`payOS error code ${String(body?.code)}`);
    return body.data;
}

const STATE = { PAID: "paid", CANCELLED: "closed", EXPIRED: "closed", FAILED: "failed" };

export const payosProvider = {
    name: "payos",
    isEnabled() {
        const { clientId, apiKey, checksumKey } = keys();
        return Boolean(clientId && apiKey && checksumKey);
    },
    async createCheckout({ orderId, paymentId, amountMinor, currency }) {
        if (currency !== "VND") throw new Error("payOS only supports VND");
        const fields = {
            amount: amountMinor,
            cancelUrl: orderUrl(orderId),
            description: "CD" + paymentId.slice(4, 11),
            orderCode: Date.now() * 1000 + crypto.randomInt(1000),
            returnUrl: orderUrl(orderId),
        };
        const data = await call("/v2/payment-requests", {
            method: "POST",
            body: JSON.stringify({
                ...fields,
                expiredAt: Math.floor(Date.now() / 1000) + ORDER_TTL_MINUTES * 60,
                signature: payosRequestSignature(fields, keys().checksumKey),
            }),
        });
        if (typeof data.paymentLinkId !== "string" || typeof data.checkoutUrl !== "string" || !data.paymentLinkId || !data.checkoutUrl) {
            throw new Error("payOS answer has no checkout link");
        }
        if (typeof data.qrCode !== "string" || !data.qrCode) throw new Error("payOS answer has no QR code");
        return { providerRef: data.paymentLinkId, checkoutUrl: data.checkoutUrl, qrCode: data.qrCode, description: typeof data.description === "string" && data.description ? data.description : fields.description };
    },
    parseWebhook(rawBody) {
        let body;
        try {
            body = JSON.parse(rawBody);
        } catch {
            throw new ApiError("Invalid payload", 400);
        }
        if (!isPlainObject(body) || !isPlainObject(body.data)) throw new ApiError("Invalid payload", 400);

        const { data } = body;
        const given = body.signature;
        let expected;
        try {
            expected = Buffer.from(payosDataSignature(data, keys().checksumKey), "hex");
        } catch {
            throw new ApiError("Invalid signature", 401, { code: "INVALID_SIGNATURE" });
        }
        const actual = typeof given === "string" && /^[a-f0-9]{64}$/.test(given) ? Buffer.from(given, "hex") : null;
        if (!keys().checksumKey || !actual || !crypto.timingSafeEqual(expected, actual)) {
            throw new ApiError("Invalid signature", 401, { code: "INVALID_SIGNATURE" });
        }

        if (data.code !== "00") return null;

        const { paymentLinkId, reference, amount } = data;
        if (typeof paymentLinkId !== "string" || !paymentLinkId || typeof reference !== "string" || !reference || !Number.isSafeInteger(amount)) {
            throw new ApiError("Invalid event", 400);
        }
        const ref = /^[A-Za-z0-9_.-]{1,100}$/.test(reference) ? reference : sha256Hex(reference);
        const eventId = `${paymentLinkId}:${ref}`;
        if (!/^[A-Za-z0-9_.:-]{1,200}$/.test(eventId)) throw new ApiError("Invalid event", 400);

        return { eventId, type: "payment.succeeded", providerRef: paymentLinkId, paymentId: null, amountMinor: amount, currency: "VND" };
    },
    async fetchStatus(providerRef) {
        const data = await call(`/v2/payment-requests/${encodeURIComponent(providerRef)}`);
        return {
            state: STATE[data.status] || "pending",
            amountPaid: Number.isSafeInteger(data.amountPaid) ? data.amountPaid : 0,
        };
    },
    /** Throws on any failure, including a link that is already paid. */
    async cancel(paymentLinkId) {
        const { clientId, apiKey } = keys();
        const response = await fetch(`${BASE_URL}/v2/payment-requests/${encodeURIComponent(paymentLinkId)}/cancel`, {
            method: "POST",
            headers: { "x-client-id": clientId, "x-api-key": apiKey, "Content-Type": "application/json" },
            body: JSON.stringify({ cancellationReason: "Customer switched payment method" }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const body = await response.json().catch(() => null);
        if (!response.ok || body?.code !== "00") throw new Error(`payOS cancel ${response.status} ${String(body?.code ?? "unknown")}`);
    },
};
