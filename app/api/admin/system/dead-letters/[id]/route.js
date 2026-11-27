import { requirePermission } from "@/lib/authz";
import { ApiError } from "@/lib/error/apiError";
import { apiRoute } from "@/lib/routeHandler";
import { adminOpsService } from "@/services/adminOps.service";

// GET: one dead letter with its full error and payload (values only with user.pii).
export const GET = apiRoute(
    async ({ userId, params }) => {
        const actor = await requirePermission(userId, ["admin.read", "ops.read"]);
        if (!/^\d{1,19}$/.test(String(params.id))) throw new ApiError("Invalid id", 400);
        return adminOpsService.deadLetter({ actor, id: params.id });
    },
    { context: "api/admin/system/dead-letters/[id]" }
);
