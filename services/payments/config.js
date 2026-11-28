/** Shared by the provider adapters; lives here so adapters and index.js do not import each other. */
export const ORDER_TTL_MINUTES = 30;

/** Absolute order page URL. "as-needed" locale prefixing (i18n/routing) serves the default locale unprefixed. */
export function orderUrl(orderId) {
    const base = String(process.env.NEXTAUTH_URL || "").replace(/\/+$/, "");
    if (!base) throw new Error("NEXTAUTH_URL is not set");
    return `${base}/orders/${orderId}`;
}
