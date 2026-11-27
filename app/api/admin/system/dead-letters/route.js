import { requirePermission } from "@/lib/authz";
import { apiRoute } from "@/lib/routeHandler";
import { adminDeadLetterListSchema } from "@/lib/validation/admin";
import { parseOrThrow } from "@/lib/validation/premium";
import { adminOpsService } from "@/services/adminOps.service";

// GET ?state=open|resolved&source=inngest|outbox&cursor=: dead letters, newest first (no payload).
export const GET = apiRoute(
    async ({ req, userId }) => {
        await requirePermission(userId, ["admin.read", "ops.read"]);
        const input = parseOrThrow(adminDeadLetterListSchema, Object.fromEntries(new URL(req.url).searchParams));
        return adminOpsService.deadLetters(input);
    },
    { context: "api/admin/system/dead-letters" }
);
