import { requirePermission } from "@/lib/authz";
import { runBatch } from "@/lib/adminBatch";
import { RateLimiter, rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { adminBlogBulkSchema } from "@/lib/validation/blog";
import { parseOrThrow, readJson } from "@/lib/validation/premium";
import { adminBlogService } from "@/services/adminBlog.service";

// POST { ids (max 50), action, reason }: each post on its own -> { results: [{ id, result: ok|skipped|failed, error? }] }.
export const POST = apiRoute(
    async ({ req, userId }) => {
        const actor = await requirePermission(userId, ["admin.read", "blog.moderate"]);
        const { ids, action, reason } = parseOrThrow(adminBlogBulkSchema, await readJson(req));
        const ip = RateLimiter.getClientIp(req);
        return { results: await runBatch(ids, (postId) => adminBlogService.act({ actor, postId, action, reason, ip })) };
    },
    { context: "api/admin/blog/bulk", csrf: true, limiter: rateLimiters.admin }
);
