import { requirePermission, requireRecentAuth } from "@/lib/authz";
import { runBatch } from "@/lib/adminBatch";
import { RateLimiter, rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { adminRunBulkCancelSchema } from "@/lib/validation/admin";
import { parseOrThrow, readJson } from "@/lib/validation/premium";
import { adminRunService } from "@/services/adminRun.service";

// POST { ids (max 50 run ids), reason }: mass action, so recent auth like runs/expire -> { results: [{ id, result, error? }] }.
export const POST = apiRoute(
    async ({ req, userId }) => {
        const actor = await requirePermission(userId, ["admin.read", "coderun.cancel"]);
        await requireRecentAuth(actor);
        const { ids, reason } = parseOrThrow(adminRunBulkCancelSchema, await readJson(req));
        const ip = RateLimiter.getClientIp(req);
        return { results: await runBatch(ids, (runId) => adminRunService.cancel({ actor, runId, reason, ip })) };
    },
    { context: "api/admin/runs/bulk-cancel", csrf: true, limiter: rateLimiters.admin }
);
