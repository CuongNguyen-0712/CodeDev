import { requirePermission } from "@/lib/authz";
import { RateLimiter } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { parseOrThrow, publicId } from "@/lib/validation/premium";
import { adminChallengeService } from "@/services/adminChallenge.service";

// GET: the challenge's test cases, hidden ones included. Every read is written to the audit log.
export const GET = apiRoute(
    async ({ req, userId, params }) => {
        const actor = await requirePermission(userId, ["admin.read", "submission.read"]);
        return adminChallengeService.testCases({ actor, challengeId: parseOrThrow(publicId, params.id), ip: RateLimiter.getClientIp(req) });
    },
    { context: "api/admin/challenges/[id]/tests" }
);
