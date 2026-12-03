import { ApiError } from "@/lib/error/apiError";
import { RateLimiter, rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { readJson } from "@/lib/validation/premium";
import { clearRefreshCookie } from "@/lib/authCookies";

import { accountLinkService } from "@/services/accountLink.service";

/**
 * POST /api/user/delete-account `{ confirm: <own username>, password? }` — Settings > Delete account (audit B5-1):
 * the account is anonymized in place and every session ends. The password is required when the account has one;
 * an OAuth-only account must have signed in within the last 10 minutes. The client then signs out.
 */
export const POST = apiRoute(async ({ req, userId, session }) => {
    const body = await readJson(req);
    if (typeof body?.confirm !== "string" || body.confirm.trim() !== session.user.username) {
        throw new ApiError("Type your username to confirm.", 422, { code: "CONFIRMATION_REQUIRED", expose: true });
    }

    await accountLinkService.deleteAccount({
        userId,
        username: session.user.username,
        sessionId: session.user.sessionId,
        password: body.password,
        ip: RateLimiter.getClientIp(req.headers),
    });
    await clearRefreshCookie();
    return null;
}, { context: "api/user/delete-account", csrf: true, limiter: rateLimiters.profile });
