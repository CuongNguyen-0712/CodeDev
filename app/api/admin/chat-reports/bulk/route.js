import { requirePermission } from "@/lib/authz";
import { runBatch } from "@/lib/adminBatch";
import { RateLimiter, rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { adminChatReportBulkSchema } from "@/lib/validation/admin";
import { parseOrThrow, readJson } from "@/lib/validation/premium";
import { adminChatService } from "@/services/adminChat.service";

// POST { ids (max 50 message ids), action: hide|dismiss, reason } -> { results: [{ id, result: ok|skipped|failed, error? }] }.
export const POST = apiRoute(
    async ({ req, userId }) => {
        const actor = await requirePermission(userId, ["admin.read", "chat.moderate"]);
        const { ids, action, reason } = parseOrThrow(adminChatReportBulkSchema, await readJson(req));
        const ip = RateLimiter.getClientIp(req);
        return { results: await runBatch(ids, (messageId) => adminChatService.act({ actor, messageId, action, reason, ip })) };
    },
    { context: "api/admin/chat-reports/bulk", csrf: true, limiter: rateLimiters.admin }
);
