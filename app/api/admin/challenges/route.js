import { requirePermission } from "@/lib/authz";
import { apiRoute } from "@/lib/routeHandler";
import { adminChallengeListSchema } from "@/lib/validation/admin";
import { parseOrThrow } from "@/lib/validation/premium";
import { adminChallengeService } from "@/services/adminChallenge.service";

// GET ?course&type&status&difficulty&q&cursor: challenges of one course or all, published or not (keyset on course, id).
export const GET = apiRoute(
    async ({ req, userId }) => {
        await requirePermission(userId, ["admin.read"]);
        const input = parseOrThrow(adminChallengeListSchema, Object.fromEntries(new URL(req.url).searchParams));
        return adminChallengeService.list(input);
    },
    { context: "api/admin/challenges" }
);
