/**
 * Unverified accounts are locked once their 7-day grace period ends (docs/email-verification-plan.md
 * 12.3). The session JWT carries `verifyLockAt` (epoch ms, null once verified), set at sign-in and
 * re-read from PostgreSQL on refresh and on useSession().update(), so proxy.js needs no database.
 */
import { splitLocale, withLocale } from "@/lib/localization/locale.config";

export const VERIFY_REQUIRED_PATH = "/auth/verify-required";

export const isVerifyLocked = (token, now = Date.now()) => Number(token?.verifyLockAt) > 0 && now >= Number(token.verifyLockAt);

/**
 * `next` for the lock page: same-origin paths only, so it cannot become an open redirect. /auth
 * pages (sign-in, this page) are where a 403 lands right after signing in: go home instead.
 */
// No control characters or backslashes anywhere: the URL parser drops tab/CR/LF, so "/\t/evil" is "//evil".
// The /auth check ignores a locale prefix (/vi/auth) and the query; the checks above run on the raw value.
const isAuthPath = (value) => {
    const { path } = splitLocale(value.replace(/[?#].*$/s, ""));
    return path === "/auth" || path.startsWith("/auth/");
};
export function safeNextPath(value) {
    if (typeof value !== "string" || !/^\/(?![/\\])/.test(value) || /[\x00-\x1f\x7f\\]/.test(value)) return "/home";
    const { pathname } = new URL(value, "https://localhost");
    if (pathname.startsWith("//") || isAuthPath(pathname)) return "/home";
    return value;
}

export const signInHref = (next) => `/auth?next=${encodeURIComponent(safeNextPath(next))}`;

export function currentPagePath() {
    const { pathname, search, hash } = window.location;
    return pathname + (search || "") + (hash || "");
}

// Redirects from protected pages can leave the original fragment on the sign-in URL.
export function loginReturnPath(location) {
    const params = new URLSearchParams(location.search);
    let next = params.get("next");
    if (!next && params.has("callbackUrl")) {
        try {
            const url = new URL(params.get("callbackUrl"), location.origin);
            if (url.origin === location.origin) next = url.pathname + url.search + url.hash;
        } catch {
            return "/home";
        }
    }
    return safeNextPath(next && !next.includes("#") ? next + (location.hash || "") : next);
}

export function pageWithQuery(path, params) {
    const query = new URLSearchParams();
    for (const [key, values] of Object.entries(params || {})) {
        for (const value of [values].flat()) query.append(key, value);
    }
    return query.size ? `${path}?${query}` : path;
}

/** `next` without its locale prefix (query and hash kept), for the locale-aware router, which adds the prefix back. */
export function stripLocale(next) {
    const [pathname] = next.split(/[?#]/, 1);
    return splitLocale(pathname).path + next.slice(pathname.length);
}

/**
 * Client: an API answered 403 EMAIL_VERIFICATION_REQUIRED. Never from /auth pages: the lock page
 * itself, and /auth/verify-email must finish verifying (proxy.js handles the rest of them).
 */
export function goToVerifyRequired() {
    if (typeof window === "undefined") return;
    const { locale, path } = splitLocale(window.location.pathname);
    if (path === "/auth" || path.startsWith("/auth/")) return;
    const next = currentPagePath();
    // Called from the API clients, outside React: a full load also drops stale React Query data.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`${withLocale(VERIFY_REQUIRED_PATH, locale)}?next=${encodeURIComponent(next)}`);
}
