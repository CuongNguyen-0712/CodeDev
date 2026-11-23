"use client";

import { markSigningOut } from "@/lib/authSignal";
import { useChatOutboxStore } from "@/stores/chatOutboxStore";
import { useChatTypingStore } from "@/stores/chatTypingStore";
import { useLessonProgressStore } from "@/stores/lessonProgressStore";
import { useRewardsStore } from "@/stores/rewardsStore";
import { measureLogout, resetLogout } from "./logoutState";
import { resetAuthRefreshState } from "@/lib/authRefresh";
import { splitLocale, withLocale } from "@/lib/localization/locale.config";

/**
 * Leaving or entering a signed-in state always ends with a full page load (location.replace):
 *   - the Next.js client Router Cache still holds pages and redirects resolved for the previous
 *     user (e.g. `/` -> `/home` prefetched while signed in), so a client-side navigation can land
 *     back on a cached /home;
 *   - React Query, Pusher and the refresh scheduler hold the previous user's data and timers.
 * A document load drops all of it and lets the proxy decide the route with the new cookies.
 * `replace` also removes the signed-in page from history, so Back does not return to it.
 */

export const LANDING_PATH = "/";
export const HOME_PATH = "/home";

// A target without a locale prefix gets the locale of the page we are on; a prefixed one is kept.
// /admin, /studio and /api are not localized routes: they stay as they are.
const UNLOCALIZED = /^\/(admin|studio|api)(\/|$)/;
export const localizeTarget = (target) => {
    const [pathname] = target.split(/[?#]/, 1);
    return splitLocale(pathname).prefixed || UNLOCALIZED.test(pathname) ? target : withLocale(target, splitLocale(window.location.pathname).locale);
};

const NOTICE_KEY = "cd:auth-notice";

// lib/pusherClient registers its disconnect here once a socket exists, so this module (on every
// page) does not pull pusher-js into pages that never open one.
let disconnectRealtime = null;
export function setRealtimeDisconnect(fn) {
    disconnectRealtime = fn;
}

// lib/beamsClient registers its stop here once the Beams SDK is loaded, for the same reason.
let stopWebPush = null;
export function setWebPushStop(fn) {
    stopWebPush = fn;
}

let cleanedSession;
let cleanupPending;
let navigationStarted = false;

export function cleanupSession(queryClient, { sessionId, userId } = {}) {
    if (sessionId && cleanedSession === sessionId) return cleanupPending;
    cleanedSession = sessionId;
    markSigningOut();
    queryClient?.cancelQueries().catch(() => {});
    queryClient?.clear();
    disconnectRealtime?.();
    resetAuthRefreshState(sessionId);
    for (const store of [useChatOutboxStore, useChatTypingStore, useLessonProgressStore, useRewardsStore]) {
        store.setState(store.getInitialState(), true);
    }
    const stop = stopWebPush?.({ sessionId, userId });
    cleanupPending = stop && new Promise(resolve => {
        const timer = setTimeout(resolve, 1500);
        Promise.resolve(stop).catch(() => {}).finally(() => { clearTimeout(timer); resolve(); });
    });
    return cleanupPending;
}

/** Signed out (this tab, another tab, or the server): forget the user and load `target`. */
export function leaveSignedOut(queryClient, { target = LANDING_PATH, notice = null, sessionId, userId } = {}) {
    if (navigationStarted) return;
    navigationStarted = true;
    const pending = cleanupSession(queryClient, { sessionId, userId });
    if (notice) {
        try {
            sessionStorage.setItem(NOTICE_KEY, JSON.stringify(notice));
        } catch {
            // Storage unavailable (private mode): the notice is optional.
        }
    }
    const go = () => {
        measureLogout("navigation");
        window.location.replace(localizeTarget(target));
    };
    if (pending) pending.then(() => { if (navigationStarted) go(); });
    else go();
}

/** Signed in: drop guest-state caches and load `target` with the new session cookies. */
export function enterSignedIn(queryClient, target = HOME_PATH) {
    queryClient?.clear();
    resetAuthRefreshState();
    navigationStarted = false;
    resetLogout();
    window.location.replace(localizeTarget(target));
}

/** One-shot message left by leaveSignedOut for the next page (e.g. "server not reachable"). */
export function takeAuthNotice() {
    try {
        const raw = sessionStorage.getItem(NOTICE_KEY);
        if (!raw) return null;
        sessionStorage.removeItem(NOTICE_KEY);
        return JSON.parse(raw);
    } catch {
        return null;
    }
}
