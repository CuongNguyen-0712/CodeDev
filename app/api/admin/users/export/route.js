import { requirePermission } from "@/lib/authz";
import { csvResponse, toCsv } from "@/lib/csv";
import { RateLimiter, rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { adminUserListSchema } from "@/lib/validation/admin";
import { parseOrThrow } from "@/lib/validation/premium";
import { adminUserService } from "@/services/adminUser.service";

const COLUMNS = [
    { key: "id", header: "id" }, { key: "username", header: "username" }, { key: "email", header: "email" },
    { key: "state", header: "state" }, { key: "roles", header: "roles" },
    { key: "created_at", header: "created_at" }, { key: "last_active_at", header: "last_active_at" },
];

// GET ?tab=&q=&role=&sort=&joinedFrom=&joinedTo=: the filtered users as CSV (max 10 000 rows, emails masked without user.pii).
export const GET = apiRoute(
    async ({ req, userId }) => {
        const actor = await requirePermission(userId, ["admin.read", "user.read"]);
        const { cursor: _cursor, q, ...input } = parseOrThrow(adminUserListSchema, Object.fromEntries(new URL(req.url).searchParams));
        const { rows, truncated } = await adminUserService.exportRows({ actor, search: q, ...input, ip: RateLimiter.getClientIp(req) });
        return csvResponse("users", toCsv(COLUMNS, rows), { truncated });
    },
    { context: "api/admin/users/export", limiter: rateLimiters.adminExport }
);
