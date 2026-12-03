import { apiRoute } from "@/lib/routeHandler";
import { rateLimiters } from "@/lib/rateLimit";
import { accountLinkService } from "@/services/accountLink.service";

/**
 * GET /api/user/accounts: Settings > Sign-in methods, `{ password, providers[] }`. Read-only and open to a locked account:
 * the verify-required page asks for the current password only when the account has one (audit L6).
 */
export const GET = apiRoute(({ userId }) => accountLinkService.listMethods(userId), {
    context: "api/user/accounts",
    limiter: rateLimiters.session,
    allowLocked: true,
});
