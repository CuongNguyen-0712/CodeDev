import { ApiError } from "@/lib/error/apiError";
import { rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { commerceService } from "@/services/commerce.service";

const ORDER_ID = /^ord_[0-9a-f]{32}$/;

/**
 * Asks the payment provider about the signed-in user's own open order and applies what it says
 * (same path as the webhook). Takes no body; return-URL parameters are never read.
 */
export const POST = apiRoute(
    ({ userId, params }) => {
        if (!ORDER_ID.test(params.id || "")) throw new ApiError("Order not found", 404);
        return commerceService.syncOrder({ userId, orderId: params.id });
    },
    { context: "api/commerce/orders/sync", csrf: true, limiter: rateLimiters.commerce }
);
