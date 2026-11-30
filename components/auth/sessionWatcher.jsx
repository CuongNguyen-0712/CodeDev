"use client";

import { currentPagePath, safeNextPath } from "@/lib/verifyLock";
import { useCallback, useEffect, useRef, useState } from "react";
import { authClient } from "@/clients/auth.client";
import { useSession } from "next-auth/react";

import { useQueryClient } from "@tanstack/react-query";

import { useApp } from "@/contexts/appContext";
import { SESSION_ERROR, isFatalSessionError } from "@/constants/auth";
import { isSigningOut, markSigningOut } from "@/lib/authSignal";
import { LANDING_PATH, leaveSignedOut, takeAuthNotice } from "@/lib/authNavigation";
import {
    REFRESH_MARGIN_MS,
    getKnownAccessExpiry,
    onAuthEvent,
    refreshSession,
    setKnownAccessExpiry,
} from "@/lib/authRefresh";

import { AuthRecoveryDialog } from "./authRecoveryDialog";
import { retryLogout, resetLogout, logoutState } from "@/lib/logoutState";
import { useLogoutState } from "./logoutStatus";
import { beginRecovery } from "@/lib/authRecovery";
import { readSessionStatus } from "@/lib/authRefresh";
import dynamic from "next/dynamic";

// The private channel exists only for a signed-in user, so pusher-js loads only then.
const UserRealtimeBridge = dynamic(
    () => import("@/components/realtime/userRealtimeBridge").then((m) => m.UserRealtimeBridge),
    { ssr: false },
);
import { devLog } from "@/lib/userMessage";

/**
 * Client side of the session lifecycle:
 *   - refreshes the access state shortly before it expires, only while the tab is visible
 *     (hidden tabs refresh on demand when a request gets 401 ACCESS_TOKEN_EXPIRED);
 *   - signs the browser out when the server reports the session as revoked / expired / invalid
 *     (`session.error`) or when any tab's refresh failed for good;
 *   - follows a logout made in another tab, a session that disappeared (cookie cleared,
 *     next-auth broadcast) and pages restored from the back/forward cache after signing out.
 * Every exit goes through leaveSignedOut: caches dropped, full page load.
 */
export function SessionWatcher() {
    const handlingRef = useRef(false);

    const { data: session, status } = useSession();
    const queryClient = useQueryClient();
    const { showAlert } = useApp();
    // Bumped when a refresh (this or another tab) raised the known access expiry.
    const [refreshCount, setRefreshCount] = useState(0);
    const statusRef = useRef(status);
    const previousSessionId = useRef(session?.user?.sessionId);

    const leave = useCallback((target) => {
        if (handlingRef.current) return;
        handlingRef.current = true;
        leaveSignedOut(queryClient, { target, sessionId: previousSessionId.current, userId: session?.user?.id });
    }, [queryClient, session?.user?.id]);

    // The server ended the session: clear the cookies, then leave for the error page.
    // `cause`: the refresh code (or session error) recorded server-side with the sign-out.
    const endSession = useCallback((error, cause = error) => {
        if (handlingRef.current || isSigningOut()) return;

        markSigningOut();
        const target = `/auth/error?error=${encodeURIComponent(error)}&next=${encodeURIComponent(safeNextPath(currentPagePath()))}`;
        authClient.clearEndedSession(previousSessionId.current, cause)
            .then(result => result === "changed" ? window.location.reload() : leave(target));
    }, [leave]);

    // Message left by the previous page's sign out (e.g. the server could not be reached).
    useEffect(() => {
        const notice = takeAuthNotice();
        if (notice?.message) showAlert(notice.status || 200, notice.message);
    }, [showAlert]);

    // Revoked / expired / invalid session reported by /api/auth/session.
    useEffect(() => {
        if (status !== "authenticated") return;
        if (isFatalSessionError(session?.error)) endSession(session.error);
    }, [session?.error, status, endSession]);

    // Signed in -> signed out without this tab asking (another tab used next-auth signOut, the
    // cookie expired): whatever is on screen belongs to a user who is gone.
    useEffect(() => {
        const previous = statusRef.current;
        statusRef.current = status;
        if (status === "authenticated") {
            const id = session?.user?.sessionId;
            if (logoutState()?.sessionId && id && logoutState().sessionId !== id) resetLogout();
            previousSessionId.current = id;
        }
        if (previous === "authenticated" && status === "unauthenticated" && !isSigningOut()) {
            // NextAuth also reports unauthenticated when its session fetch fails.
            window.dispatchEvent(new Event("cd:verify-session"));
        }
    }, [status, session?.user?.sessionId]);

    useEffect(() => onAuthEvent((message, { local } = {}) => {
        if (message?.type === "refreshed") setRefreshCount((n) => n + 1);
        if (message?.type === "signed-out") endSession(SESSION_ERROR.EXPIRED, message.code);
        // The user logged out in another tab: this tab follows to the landing page.
        if (message?.type === "logged-out" && !local && message.sessionId && message.sessionId === previousSessionId.current) {
            if (logoutState()?.sessionId === message.sessionId) retryLogout();
            else leave(LANDING_PATH);
        }
    }), [endSession, leave]);

    // Back / forward cache: a page frozen while signed in can be restored after the user signed
    // out (in this or another tab). Ask the server before showing it again.
    useEffect(() => {
        let checking = false;
        const onPageShow = async (event) => {
            const lostSession = event.type === "cd:verify-session";
            if (!lostSession && (!event.persisted || statusRef.current !== "authenticated")) return;
            if (checking || isSigningOut()) return;
            checking = true;
            const gate = beginRecovery("checking");
            try {
                for (;;) {
                    try {
                        const current = await readSessionStatus();
                        if (!current || String(current.sessionId) !== String(previousSessionId.current)) {
                            leave(LANDING_PATH);
                            return;
                        }
                        if (lostSession) window.location.reload();
                        break;
                    } catch {
                        await gate.wait("unavailable");
                    }
                }
            } finally {
                if (!handlingRef.current) gate.finish();
                checking = false;
            }
        };
        window.addEventListener("pageshow", onPageShow);
        window.addEventListener("cd:verify-session", onPageShow);
        return () => {
            window.removeEventListener("pageshow", onPageShow);
            window.removeEventListener("cd:verify-session", onPageShow);
        };
    }, [leave]);


    // Proactive refresh: REFRESH_MARGIN_MS before expiry, or as soon as the tab becomes visible.
    useEffect(() => {
        if (status !== "authenticated") return;
        // Known access expiry: from the session, raised by refreshes in this or another tab.
        setKnownAccessExpiry(session?.accessExpiresAt, session?.user?.sessionId);
        const accessExpiresAt = getKnownAccessExpiry();
        if (!accessExpiresAt) return;

        const refreshIfDue = () => {
            if (isSigningOut()) return;
            if (document.visibilityState !== "visible") return;
            if (getKnownAccessExpiry() - Date.now() > REFRESH_MARGIN_MS) return;
            refreshSession().catch((error) => {
                // Terminal failures are broadcast as `signed-out`; transient ones retry on demand.
                if (!error?.terminal) devLog("[auth] Session refresh failed:", error?.message);
            });
        };

        const timer = setTimeout(refreshIfDue, Math.max(0, accessExpiresAt - Date.now() - REFRESH_MARGIN_MS));
        document.addEventListener("visibilitychange", refreshIfDue);

        return () => {
            clearTimeout(timer);
            document.removeEventListener("visibilitychange", refreshIfDue);
        };
    }, [session?.accessExpiresAt, session?.user?.sessionId, status, refreshCount]);

    return null;
}

export function AuthSessionWatcher() {
    const { data: session, status } = useSession();
    const logout = useLogoutState();
    useEffect(() => {
        window.addEventListener("online", retryLogout);
        return () => window.removeEventListener("online", retryLogout);
    }, []);
    const pushUserId = status === "authenticated" && !session?.error ? session?.user?.id ?? null : null;

    // Web push: bind this device again for a user who turned it on here, or unbind a device left
    // bound to someone else / to nobody. lib/beamsClient loads the Beams SDK only when needed.
    useEffect(() => {
        if (status === "loading" || logout) return;
        import("@/lib/beamsClient").then((m) => m.resumeWebPush(pushUserId, session?.user?.sessionId)).catch(() => { });
    }, [status, pushUserId, session?.user?.sessionId, logout]);

    return (
        <>
            <AuthRecoveryDialog />
            <SessionWatcher />
            {!logout && status === "authenticated" && <UserRealtimeBridge />}
        </>
    );
}
