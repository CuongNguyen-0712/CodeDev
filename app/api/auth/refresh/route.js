import { withAuthAudit, auditAuth, logAuthCause } from "@/lib/authAudit";
import { retryRead } from "@/lib/retryRead";
import { NextResponse } from "next/server";

import { ApiError, errorResponse } from "@/lib/error/apiError";
import { assertSameOrigin } from "@/lib/requestGuard";
import { RateLimiter, rateLimiters } from "@/lib/rateLimit";
import { readAuthToken } from "@/lib/session";
import { readRefreshCookie, setRefreshCookie, clearRefreshCookie, writeSessionCookie } from "@/lib/authCookies";
import { tokenSessionId } from "@/lib/authJwt";
import { AUTH } from "@/lib/authConfig";
import { loadActor } from "@/lib/authz";
import { AUTH_ERROR, TOKEN, isFatalSessionError } from "@/constants/auth";

import { authService } from "@/services/auth.service";

// Client-generated, reused for every retry of the same refresh (see lib/authRefresh.js).
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,128}$/;

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * POST /api/auth/refresh — the only place a refresh token is rotated.
 *
 * Request: refresh cookie + session JWT cookie, `Idempotency-Key` header, same-origin.
 * 200: `{ success, data: { sessionId, accessExpiresAt, refreshExpiresAt, sessionExpiresAt, recovered } }`
 *      + Set-Cookie for the rotated refresh token and the renewed session JWT. The refresh token
 *      is never in the body.
 * 401: `{ success: false, code, message }` (code in TERMINAL_REFRESH_ERRORS) — sign in again.
 * 503: rotation outcome unknown (commit not acknowledged) — retry with the SAME key; if it did
 *      commit, the retry gets the same token back instead of tripping replay detection. Also when
 *      role and permissions cannot be re-read (AUTH_UNAVAILABLE, audit L4): nothing is rotated or minted,
 *      the client keeps its session and retries later.
 */
async function handlePOST(req) {
    let stage = "request";
    try {
        assertSameOrigin(req);

        const idempotencyKey = req.headers.get("idempotency-key") || "";
        if (!IDEMPOTENCY_KEY.test(idempotencyKey)) {
            throw new ApiError("An Idempotency-Key header is required.", 400, { code: AUTH_ERROR.IDEMPOTENCY_KEY_REQUIRED });
        }

        const ip = RateLimiter.getClientIp(req);
        const limit = await rateLimiters.refresh.limitRequest(req, ip);
        if (!limit.allowed) return limit.response;

        const token = await readAuthToken();
        const sessionId = tokenSessionId(token);

        const expected = req.headers.get("x-session-id");
        if (expected && sessionId && expected !== String(sessionId)) {
            return NextResponse.json({ code: "SESSION_CHANGED" }, { status: 409, headers: NO_STORE });
        }

        if (!token?.id || !sessionId || isFatalSessionError(token.error)) {
            await clearRefreshCookie();
            throw new ApiError("Please sign in again.", 401, { code: AUTH_ERROR.UNAUTHENTICATED });
        }

        // Legacy session JWTs still carry the refresh token until their first upgrade.
        const refreshToken = (await readRefreshCookie()) || token.refreshToken || null;
        if (!refreshToken) {
            throw new ApiError("Please sign in again.", 401, { code: AUTH_ERROR.REFRESH_TOKEN_MISSING });
        }

        // Role and permissions follow PostgreSQL, so a demoted user loses them here. Read before the rotation:
        // a failed read must not mint a token with the old privileges (audit L4), and leaves nothing to undo.
        stage = "actor";
        const actor = await retryRead(() => loadActor(token.id), { onRetry: (e) => logAuthCause("actor", e) });
        const access = {
            role: actor?.roles.includes(token.role) ? token.role : (actor?.roles[0] ?? "user"),
            permissions: actor ? [...actor.permissions] : [],
        };

        stage = "rotation";
        let result;
        try {
            result = await authService.rotateRefreshToken({ refreshToken, idempotencyKey, expectedSessionId: sessionId, ip });
        } catch (error) {
            if (error?.commitUncertain) {
                auditAuth("refresh.failed", { stage, reason: "commit_uncertain", retryable: true });
                throw new ApiError("The session refresh could not be confirmed. Please retry.", 503, { expose: true, retryAfter: 1 });
            }
            throw error;
        }

        if (!result.ok) {
            await clearRefreshCookie();
            return NextResponse.json(
                { success: false, message: result.message, code: result.code },
                { status: 401, headers: NO_STORE }
            );
        }

        stage = "cookies";
        // PostgreSQL has committed: from here on the response must succeed.
        await setRefreshCookie(result.refreshToken, result.refreshExpiresAt);

        const now = Date.now();
        const accessExpiresAt = now + AUTH.ACCESS_TTL_SEC * 1000;
        // The lock claim (plan 12.3) follows PostgreSQL at each refresh; a failed read keeps the old one.
        const verifyLockAt = await authService.getVerifyLockAt(token.id).catch(() => token.verifyLockAt ?? null);
        const renewed = { ...token, ...access, sid: result.sessionId, accessExpiresAt, checkedAt: now, verifyLockAt };
        for (const legacy of ["refreshToken", "tokenId", "sessionId", "expiresAt", "error"]) delete renewed[legacy];
        await writeSessionCookie(renewed);

        return NextResponse.json({
            success: true,
            data: {
                sessionId: result.sessionId,
                accessExpiresAt,
                refreshExpiresAt: result.refreshExpiresAt,
                sessionExpiresAt: result.absoluteExpiresAt,
                recovered: result.status === TOKEN.RECOVERED,
            },
        }, { status: 200, headers: { ...NO_STORE, ...limit.headers } });
    } catch (error) {
        if (!(error instanceof ApiError)) {
            logAuthCause(stage, error);
            auditAuth("refresh.failed", { stage, reason: "unavailable", retryable: true });
            error = new ApiError("Authentication temporarily unavailable.", 503, { code: "AUTH_UNAVAILABLE", expose: true, retryAfter: 1 });
        }
        return errorResponse(error, "api/auth/refresh");
    }
}

export const POST = withAuthAudit(handlePOST);
