import { requirePermission, requireRecentAuth } from "@/lib/authz";
import { ApiError } from "@/lib/error/apiError";
import { RateLimiter, rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { adminRefundSchema, parseOrThrow, readJson } from "@/lib/validation/premium";
import { adminService } from "@/services/admin.service";

const ORDER_ID = /^ord_[0-9a-f]{32}$/;

// GET: what a refund involves (payOS: the amount the provider received, to transfer back before recording it).
export const GET = apiRoute(
    async ({ userId, params }) => {
        const actor = await requirePermission(userId, ["admin.read", "order.refund"]);
        if (!ORDER_ID.test(params.id || "")) throw new ApiError("Order not found", 404);
        return adminService.getRefundQuote({ actor, orderId: params.id });
    },
    { context: "api/admin/orders/[id]/refund", limiter: rateLimiters.admin }
);

// POST: Refunds an order: points back, or money (payOS/mock: the admin records the bank transfer; Stripe: Refunds API). Access revoked, audit log. Idempotent per order.
export const POST = apiRoute(
    async ({ req, userId, params }) => {
        const actor = await requirePermission(userId, ["admin.read", "order.refund"]);
        await requireRecentAuth(actor);
        if (!ORDER_ID.test(params.id || "")) throw new ApiError("Order not found", 404);
        const { reason, transferReference } = parseOrThrow(adminRefundSchema, await readJson(req));
        return adminService.refundOrder({ actor, orderId: params.id, reason, transferReference, ip: RateLimiter.getClientIp(req) });
    },
    { context: "api/admin/orders/[id]/refund", csrf: true, limiter: rateLimiters.admin }
);
