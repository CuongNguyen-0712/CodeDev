import { ApiError } from "@/lib/error/apiError";
import { rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { commerceService } from "@/services/commerce.service";

const ORDER_ID = /^ord_[0-9a-f]{32}$/;

/**
 * The signed-in user cancels their own pending gateway order (cancelled at the provider first).
 * Answers the order as it now stands: `cancelled`, or `completed` when the money had already arrived.
 */
export const POST = apiRoute(
    ({ userId, params }) => {
        if (!ORDER_ID.test(params.id || "")) throw new ApiError("Order not found", 404);
        return commerceService.cancelOrder({ userId, orderId: params.id });
    },
    { context: "api/commerce/orders/cancel", csrf: true, limiter: rateLimiters.commerce }
);
