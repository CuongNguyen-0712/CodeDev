/** Production guard of scripts/db-anonymize.mjs (audit B5-7). Pure, so a test can drive it. */
export const NOT_PRODUCTION_FLAG = "--i-know-this-is-not-production";
const LOCAL = new Set(["localhost", "127.0.0.1", "::1"]);

/** Host of a database URL without Neon's `-pooler`, or null when it does not parse. */
export function hostOf(url) {
    try {
        return new URL(url).hostname.replace(/^\[|\]$/g, "").replace(/-pooler(?=\.)/, "");
    } catch {
        return null;
    }
}

/** Local, or a docker compose service name (a single label such as `postgres`). */
export const isLocalHost = (host) => LOCAL.has(host) || /^[a-z0-9_-]+$/i.test(host);

/** Returns the reason to refuse, or null when the run may go on. Does not read `.env.production`. */
export function anonymizeRefusal({ targetUrl, productionUrl, args }) {
    const host = hostOf(targetUrl);
    if (!host) return "DATABASE_URL is not set or not a URL";
    if (productionUrl && hostOf(productionUrl) === host) return "this is the production database (same host as .env.production)";
    if (!isLocalHost(host) && !args.includes(NOT_PRODUCTION_FLAG)) {
        return `${host} is not local; add ${NOT_PRODUCTION_FLAG} once you are sure it is the staging copy`;
    }
    return null;
}
