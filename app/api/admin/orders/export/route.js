import { requirePermission } from "@/lib/authz";
import { csvResponse, toCsv } from "@/lib/csv";
import { RateLimiter, rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { adminOrderListSchema } from "@/lib/validation/admin";
import { parseOrThrow } from "@/lib/validation/premium";
import { adminService } from "@/services/admin.service";

const COLUMNS = [
    { key: "id", header: "id" }, { key: "created_at", header: "created_at" }, { key: "username", header: "username" },
    { key: "user_public_id", header: "user_id" }, { key: "course_title", header: "courses" }, { key: "status", header: "status" },
    { key: "payment_method", header: "payment_method" }, { key: "currency", header: "currency" },
    { key: "amount_minor", header: "amount_minor" }, { key: "points_total", header: "points_total" },
];

// GET ?q=&status=&from=&to=&user=: the filtered orders as CSV (max 10 000 rows; the list shows no email, neither does this).
export const GET = apiRoute(
    async ({ req, userId }) => {
        const actor = await requirePermission(userId, ["admin.read", "order.list"]);
        const { cursor: _cursor, ...input } = parseOrThrow(adminOrderListSchema, Object.fromEntries(new URL(req.url).searchParams));
        const { rows, truncated } = await adminService.exportOrders({ actor, ...input, ip: RateLimiter.getClientIp(req) });
        return csvResponse("orders", toCsv(COLUMNS, rows), { truncated });
    },
    { context: "api/admin/orders/export", limiter: rateLimiters.adminExport }
);
