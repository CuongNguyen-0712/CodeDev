import { requirePermission } from "@/lib/authz";
import { RateLimiter, rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { adminTranslationQuerySchema, adminTranslationStatusSchema } from "@/lib/validation/admin";
import { parseOrThrow, readJson } from "@/lib/validation/premium";
import { adminTranslationService } from "@/services/adminTranslation.service";

// GET ?courseId=: status, translated module / lesson counts and "outdated" per locale.
export const GET = apiRoute(
    async ({ req, userId }) => {
        await requirePermission(userId, ["admin.read", "catalog.update"]);
        const { courseId } = parseOrThrow(adminTranslationQuerySchema, Object.fromEntries(new URL(req.url).searchParams));
        return adminTranslationService.list({ courseId });
    },
    { context: "api/admin/translations" }
);

// POST { courseId, locale, status: "draft" | "published", reason? }: publish / unpublish one course translation (audited).
export const POST = apiRoute(
    async ({ req, userId }) => {
        const actor = await requirePermission(userId, ["admin.read", "catalog.update"]);
        const input = parseOrThrow(adminTranslationStatusSchema, await readJson(req));
        return adminTranslationService.setStatus({ actor, ...input, ip: RateLimiter.getClientIp(req) });
    },
    { context: "api/admin/translations", csrf: true, limiter: rateLimiters.admin }
);
