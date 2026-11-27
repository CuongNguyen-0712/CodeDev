import { requirePermission } from "@/lib/authz";
import { csvResponse, toCsv } from "@/lib/csv";
import { RateLimiter, rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { adminAuditListSchema } from "@/lib/validation/admin";
import { parseOrThrow } from "@/lib/validation/premium";
import { adminAuditService } from "@/services/adminAudit.service";

const COLUMNS = [
    { key: "id", header: "id" }, { key: "created_at", header: "created_at" }, { key: "actor", header: "actor" },
    { key: "action", header: "action" }, { key: "target_type", header: "target_type" }, { key: "target_id", header: "target_id" },
    { key: "reason", header: "reason" }, { key: "ip_address", header: "ip_address" },
];

// GET same filters as the audit list: the entries as CSV (max 10 000 rows, IP only with user.pii).
export const GET = apiRoute(
    async ({ req, userId }) => {
        const actor = await requirePermission(userId, ["admin.read", "audit.read"]);
        const { before: _before, target, ...rest } = parseOrThrow(adminAuditListSchema, Object.fromEntries(new URL(req.url).searchParams));
        const { rows, truncated } = await adminAuditService.exportRows({ actor, filters: { ...rest, targetType: target }, ip: RateLimiter.getClientIp(req) });
        return csvResponse("audit", toCsv(COLUMNS, rows), { truncated });
    },
    { context: "api/admin/audit/export", limiter: rateLimiters.adminExport }
);
