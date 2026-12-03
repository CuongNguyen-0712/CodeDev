import { isSigningOut } from "./authSignal";
import { AUTH_ERROR, TERMINAL_REFRESH_ERRORS } from "@/constants/auth";

/**
 * Browser-side session refresh (POST /api/auth/refresh).
 *
 *   - single-flight: concurrent callers in a tab share one refresh promise;
 *   - cross-tab: a Web Lock serialises refreshes between tabs and every tab hears the result on a
 *     BroadcastChannel, so a tab that waited for the lock skips its own refresh when another tab
 *     already did it (the refresh cookie is shared, so a second rotation would only replay);
 *   - one Idempotency-Key per refresh operation, reused for its retries (timeouts, network
 *     errors, 5xx): if the server committed but the response was lost, the retry gets the same
 *     token back instead of being treated as a replay;
 *   - terminal failures (revoked / expired / reused session) are broadcast as `signed-out`.
 * Tokens never pass through JavaScript: both cookies are HttpOnly.
 */

const CHANNEL_NAME = "cd-auth";
const LOCK_NAME = "cd-auth-refresh";
// Refresh proactively this long before the access state ends.
export const REFRESH_MARGIN_MS = 60_000;
const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 10_000;

const state = {
    accessExpiresAt: 0,
    lastRefreshAt: 0,
    inflight: null,
    channel: null,
    listeners: new Set(),
};

export class AuthRefreshError extends Error {
    constructor(message, { status = 0, code = null, terminal = false } = {}) {
        super(message);
        this.name = "AuthRefreshError";
        this.status = status;
        this.code = code;
        this.terminal = terminal;
    }
}

const isBrowser = () => typeof window !== "undefined";
let refreshController;
function pause(ms, signal) {
    signal.throwIfAborted();
    return new Promise(resolve => {
        const done = () => {
            clearTimeout(timer);
            signal.removeEventListener("abort", done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        signal.addEventListener("abort", done, { once: true });
    });
}

export function interruptRefresh(sessionId) {
    refreshController?.abort();
    try { getChannel()?.postMessage({ type: "logout-started", sessionId }); } catch {}
}

function deliver(message, local) {
    if (message?.sessionId && state.knownSessionId && message.sessionId !== state.knownSessionId) return;
    if (message?.type === "logout-started" && message.sessionId === state.refreshSessionId) {
        refreshController?.abort();
    }
    if (message?.type === "refreshed") {
        state.accessExpiresAt = Math.max(state.accessExpiresAt, Number(message.accessExpiresAt) || 0);
        state.lastRefreshAt = Math.max(state.lastRefreshAt, Number(message.at) || 0);
    }
    if (message?.type === "signed-out") {
        state.accessExpiresAt = 0;
    }
    state.listeners.forEach((listener) => {
        try {
            listener(message, { local });
        } catch (error) {
            console.error("[auth] listener failed:", error);
        }
    });
}

function getChannel() {
    if (!isBrowser() || typeof BroadcastChannel === "undefined") return null;
    if (!state.channel) {
        state.channel = new BroadcastChannel(CHANNEL_NAME);
        state.channel.onmessage = (event) => deliver(event.data, false);
    }
    return state.channel;
}

function broadcast(message) {
    deliver(message, true);
    try { getChannel()?.postMessage(message); } catch { /* channel unavailable */ }
}

/** The user signed out on purpose in this tab: other tabs leave for the landing page too. */
export function announceLoggedOut(sessionId) {
    const message = { type: "logged-out", sessionId, at: Date.now() };
    try { localStorage.setItem("cd:logout", JSON.stringify(message)); } catch {}
    broadcast(message);
}

/** Subscribe to `{ type: "refreshed" | "signed-out" | "logged-out", ... }` from this and other tabs. */
export function onAuthEvent(listener) {
    try { getChannel(); } catch { /* storage events can still deliver logout */ }
    const storageListener = (event) => {
        if (event.key !== "cd:logout" || !event.newValue) return;
        try {
            const message = JSON.parse(event.newValue);
            if (message?.type === "logged-out") listener(message, { local: false });
        } catch {}
    };
    window.addEventListener?.("storage", storageListener);
    state.listeners.add(listener);
    return () => {
        state.listeners.delete(listener);
        window.removeEventListener?.("storage", storageListener);
    };
}

/** Expiry reported by the server (useSession). Never lowers a value another tab already raised. */
export function setKnownAccessExpiry(accessExpiresAt, sessionId) {
    if (sessionId && state.knownSessionId !== sessionId) {
        state.knownSessionId = sessionId;
        state.accessExpiresAt = 0;
        state.lastRefreshAt = 0;
    }
    const value = Number(accessExpiresAt) || 0;
    if (value > state.accessExpiresAt) state.accessExpiresAt = value;
}

export const getKnownAccessExpiry = () => state.accessExpiresAt;

export function resetAuthRefreshState(sessionId) {
    try {
        if (sessionId && JSON.parse(localStorage.getItem("cd:pending-refresh"))?.sessionId === sessionId) {
            localStorage.removeItem("cd:pending-refresh");
        }
    } catch {}
    state.accessExpiresAt = 0;
    state.lastRefreshAt = 0;
}

function newIdempotencyKey() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function endRefresh(code, sessionId = state.knownSessionId) {
    const message = { type: "signed-out", code, sessionId, at: Date.now() };
    if (sessionId) broadcast(message);
    else deliver(message, true);
    throw new AuthRefreshError("Please sign in again.", { code, terminal: true });
}

export async function readSessionStatus(signal) {
    // Not AbortSignal.any: it is missing before Safari 17.4, where it made every refresh throw.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const onAbort = () => controller.abort(signal.reason);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
    let response;
    try {
        response = await fetch("/api/auth/status", { cache: "no-store", credentials: "same-origin", signal: controller.signal });
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
    }
    if (response.status === 401 && (await response.clone().json().catch(() => null))?.code === AUTH_ERROR.UNAUTHENTICATED) return null;
    if (!response.ok) throw new AuthRefreshError("Session check unavailable.", { status: response.status });
    const status = await response.json();
    if (!status?.sessionId || !(status.accessExpiresAt > 0) || !(status.recoveryWindowMs > 0)) {
        throw new AuthRefreshError("Invalid session response.");
    }
    return status;
}

// A server error or a dropped network is worth one more try (a database waking up after an idle
// period); a signed-out answer, an invalid body or an interrupt is not.
const isTransientStatusError = (error) => error instanceof TypeError || (error instanceof AuthRefreshError && error.status >= 500);

async function readSessionStatusWithRetry(signal) {
    try {
        return await readSessionStatus(signal);
    } catch (error) {
        if (signal.aborted || !isTransientStatusError(error)) throw error;
        await pause(300, signal);
        signal.throwIfAborted();
        return readSessionStatus(signal);
    }
}

async function performRefresh(signal) {
    // Known before /status answers, so a logout started in another tab can stop the status retry too.
    state.refreshSessionId = state.knownSessionId;
    const status = await readSessionStatusWithRetry(signal);
    signal.throwIfAborted();
    state.refreshSessionId = status?.sessionId;
    if (!status) return endRefresh(AUTH_ERROR.UNAUTHENTICATED);
    const storageKey = "cd:pending-refresh";
    let pending;
    try {
        pending = JSON.parse(localStorage.getItem(storageKey));
        if (pending?.sessionId !== status.sessionId || !pending?.idempotencyKey) pending = null;
        if (pending && status.accessExpiresAt > pending.accessExpiresAt) {
            // Set-Cookie reached the browser before the response body was interrupted.
            localStorage.removeItem(storageKey);
            if (status.accessExpiresAt - Date.now() > REFRESH_MARGIN_MS) {
                broadcast({ type: "refreshed", sessionId: status.sessionId, accessExpiresAt: status.accessExpiresAt, at: Date.now() });
                return { refreshed: true, accessExpiresAt: status.accessExpiresAt };
            }
            pending = null;
        }
        // A key whose recovery window passed can no longer be replayed (a refresh that died with the
        // tab, the network, a reload). Start over: at worst the old rotation committed and the server
        // answers REFRESH_TOKEN_REUSED, which ends the session as signing out here would.
        if (pending && Date.now() - pending.startedAt >= status.recoveryWindowMs) pending = null;
        if (!pending) {
            pending = { sessionId: status.sessionId, accessExpiresAt: status.accessExpiresAt,
                idempotencyKey: newIdempotencyKey(), startedAt: Date.now() };
            localStorage.setItem(storageKey, JSON.stringify(pending));
        }
    } catch {
        return endRefresh("REFRESH_STORAGE_UNAVAILABLE");
    }
    const { idempotencyKey, startedAt } = pending;
    let lastError = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        signal.throwIfAborted();
        // Out of the recovery window: stop retrying this key. Not terminal: the next refresh starts over.
        if (Date.now() - startedAt >= status.recoveryWindowMs) throw lastError || new AuthRefreshError("Session refresh timed out.");
        let response;
        try {
            response = await fetch("/api/auth/refresh", {
                method: "POST",
                credentials: "same-origin",
                cache: "no-store",
                headers: { "Idempotency-Key": idempotencyKey, "X-Session-Id": String(status.sessionId) },
                // Drain a sent rotation under the lock so its Set-Cookie precedes logout.
                // An interrupt skips the result and every remaining retry.
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });
        } catch (error) {
            // Network error or timeout: the server may still have committed — retry, same key.
            lastError = new AuthRefreshError("Could not reach the server to refresh the session.", { status: 0 });
            if (attempt < MAX_ATTEMPTS) await pause(300 * 2 ** (attempt - 1), signal);
            continue;
        }

        const body = await response.json().catch(() => ({}));

        signal.throwIfAborted();
        if (response.ok) {
            const accessExpiresAt = Number(body?.data?.accessExpiresAt) || 0;
            if (body?.success !== true || body?.data?.sessionId !== status.sessionId || accessExpiresAt <= Date.now()) {
                lastError = new AuthRefreshError("Incomplete refresh response.");
                continue;
            }
            localStorage.removeItem(storageKey);
            const at = Date.now();
            state.accessExpiresAt = accessExpiresAt;
            state.lastRefreshAt = at;
            broadcast({ type: "refreshed", sessionId: status.sessionId, accessExpiresAt, at });
            return { refreshed: true, accessExpiresAt };
        }

        const code = body?.code || null;

        if (response.status >= 500 || response.status === 429 || response.status === 408) {
            lastError = new AuthRefreshError(body?.message || "Session refresh failed.", { status: response.status, code });
            const retryAfter = Number(response.headers.get("retry-after")) || 0;
            if (retryAfter * 1000 >= status.recoveryWindowMs - (Date.now() - startedAt)) throw lastError;
            if (attempt < MAX_ATTEMPTS) await pause(retryAfter ? retryAfter * 1000 : 300 * 2 ** (attempt - 1), signal);
            continue;
        }

        const terminal = response.status === 401 && TERMINAL_REFRESH_ERRORS.includes(code);
        const error = new AuthRefreshError(body?.message || "Session refresh failed.", { status: response.status, code, terminal });
        if (terminal) localStorage.removeItem(storageKey);
        if (terminal) broadcast({ type: "signed-out", sessionId: status.sessionId, code, at: Date.now() });
        throw error;
    }

    throw lastError || new AuthRefreshError("Session refresh failed.");
}

/**
 * Refreshes the access state unless it is not needed:
 *   - `ifOlderThan` (ms, e.g. when a request that got 401 ACCESS_TOKEN_EXPIRED started): skip
 *     when a refresh completed after that moment — the cookie the retry will send is already new;
 *   - otherwise skip while the known access expiry is more than REFRESH_MARGIN_MS away.
 * `force` always refreshes.
 */
export function refreshSession({ ifOlderThan = 0, force = false } = {}) {
    if (!isBrowser()) {
        return Promise.reject(new AuthRefreshError("Session refresh only runs in the browser."));
    }

    if (isSigningOut()) return Promise.reject(new AuthRefreshError("Signing out."));
    if (state.inflight) return state.inflight;

    if (!navigator.locks?.request) {
        return Promise.resolve().then(() => endRefresh("REFRESH_COORDINATION_UNAVAILABLE"));
    }
    refreshController = new AbortController();
    const { signal } = refreshController;
    state.inflight = navigator.locks.request(LOCK_NAME, { mode: "exclusive" }, async () => {
        const upToDate = ifOlderThan
            ? state.lastRefreshAt > ifOlderThan
            : state.accessExpiresAt - Date.now() > REFRESH_MARGIN_MS;

        if (!force && upToDate) {
            return { refreshed: false, accessExpiresAt: state.accessExpiresAt };
        }

        signal.throwIfAborted();
        return performRefresh(signal);
    }).finally(() => {
        state.inflight = null;
        refreshController = null;
        state.refreshSessionId = null;
    });

    return state.inflight;
}

/**
 * fetch for calls made outside axios (pusher-js channel auth, the Beams token): same rule as
 * lib/axios.js — on 401 ACCESS_TOKEN_EXPIRED, refresh (shared across callers and tabs) and send
 * the request once more. Any other answer, a second 401 or a failed refresh is returned as is.
 * A tab reopened after idling past the access window needs this on its first realtime subscribe.
 */
export async function fetchWithAuthRetry(input, init = {}) {
    if (isSigningOut()) throw new AuthRefreshError("Signing out.");
    // A hung auth request would leave a Pusher channel pending for good: each attempt gets its
    // own timeout unless the caller brought a signal.
    const attempt = () => fetch(input, {
        credentials: "same-origin",
        cache: "no-store",
        ...init,
        signal: init.signal ?? (AbortSignal.timeout ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined),
    });
    const startedAt = Date.now();
    const response = await attempt();
    if (response.status !== 401) return response;

    const body = await response.clone().json().catch(() => null);
    if (body?.code !== AUTH_ERROR.ACCESS_TOKEN_EXPIRED) return response;

    try {
        await refreshSession({ ifOlderThan: startedAt });
    } catch {
        // A terminal failure is already broadcast as `signed-out` (SessionWatcher signs out).
        return response;
    }
    return attempt();
}
