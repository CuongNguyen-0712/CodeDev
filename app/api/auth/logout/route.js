import { withAuthAudit, auditAuth, logAuthCause } from "@/lib/authAudit";
import { after, NextResponse } from "next/server";
import { getAuthSession } from "@/lib/session";

import { ApiError, errorResponse } from "@/lib/error/apiError";
import { assertSameOrigin } from "@/lib/requestGuard";
import { clearRefreshCookie, clearSessionCookie } from "@/lib/authCookies";
import { logoutReason } from "@/constants/auth";

import { authService } from "@/services/auth.service";

/**
 * POST /api/auth/logout: ends the current session. Revokes it in PostgreSQL (+ outbox for Redis),
 * then expires the refresh and session cookies with the attributes they were set with.
 * Own handler, not apiRoute: it must accept an expired or already revoked session.
 * Idempotent: signing out of a session that is already gone (revoked elsewhere, expired, access
 * token expired) still succeeds so the client can always finish.
 */
async function handlePOST(req) {
    let stage = "request";
    try {
        assertSameOrigin(req);

        const session = await getAuthSession({ validate: false, allowExpiredAccess: true, allowLocked: true });

        const userId = session?.user?.id;
        const sessionId = session?.user?.sessionId;

        const expected = req.headers.get("x-session-id");
        if (expected && sessionId && expected !== String(sessionId)) {
            throw new ApiError("Session changed.", 409, { code: "SESSION_CHANGED" });
        }
        if (userId && sessionId) {
            stage = "postgres";
            await authService.logout({ userId, sessionId, detail: logoutReason(req.headers.get("x-logout-reason")) }, after);
        }

        stage = "cookies";
        await clearRefreshCookie();
        await clearSessionCookie();

        return NextResponse.json({ success: true }, { status: 200, headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        if (!(error instanceof ApiError)) {
            logAuthCause(stage, error);
            auditAuth("logout.failed", { stage, reason: "unavailable", retryable: true });
            error = new ApiError("Authentication temporarily unavailable.", 503, { code: "AUTH_UNAVAILABLE", expose: true, retryAfter: 1 });
        }
        return errorResponse(error, "api/auth/logout");
    }
}

export const POST = withAuthAudit(handlePOST);
