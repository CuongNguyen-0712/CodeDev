import { requirePermission } from "@/lib/authz";
import { apiRoute } from "@/lib/routeHandler";
import { adminCountsService } from "@/services/adminCounts.service";

// GET: waiting-work counts for the sidebar badges, only the kinds the caller may open.
export const GET = apiRoute(
    async ({ userId }) => {
        const actor = await requirePermission(userId, ["admin.read"]);
        return adminCountsService.get({ actor });
    },
    { context: "api/admin/counts" }
);
