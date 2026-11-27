import { requirePermission } from "@/lib/authz";
import { ApiError } from "@/lib/error/apiError";
import { apiRoute } from "@/lib/routeHandler";
import { adminService } from "@/services/admin.service";

const ORDER_ID = /^ord_[0-9a-f]{32}$/;

// GET: one order with its items, payments (no checkout link) and webhook events; email masked without user.pii.
export const GET = apiRoute(
    async ({ userId, params }) => {
        const actor = await requirePermission(userId, ["admin.read", "order.list"]);
        if (!ORDER_ID.test(params.id || "")) throw new ApiError("Order not found", 404);
        return adminService.getOrder({ actor, orderId: params.id });
    },
    { context: "api/admin/orders/[id]" }
);
