import { ApiError } from "@/lib/error/apiError";
import { rateLimiters } from "@/lib/rateLimit";
import { apiRoute } from "@/lib/routeHandler";
import { chatService } from "@/services/chat.service";
import { notificationService } from "@/services/notification.service";

const BADGES = {
    chat: (userId) => chatService.unreadCounts({ userId }),
    notifications: (userId) => notificationService.unreadCount({ userId }),
};

/** GET /api/user/badges?include=chat,notifications: the header counts in one request; only `include` is computed. */
export const GET = apiRoute(async ({ req, userId }) => {
    const names = [...new Set(new URL(req.url).searchParams.get("include")?.split(","))];
    if (!names.length || !names.every((n) => Object.hasOwn(BADGES, n))) throw new ApiError("Invalid include", 400);
    const values = await Promise.all(names.map((n) => BADGES[n](userId)));
    return Object.fromEntries(names.map((n, i) => [n, values[i]]));
}, { context: "api/user/badges", auth: "required", limiter: rateLimiters.api });
