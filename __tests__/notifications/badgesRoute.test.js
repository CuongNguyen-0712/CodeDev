import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /api/user/badges GET: only the requested parts are computed, unknown or missing include is 400,
 * signed out is 401.
 */
let session = null;
const unreadCounts = vi.fn(async () => ({ unread: 2, requests: 1 }));
const unreadCount = vi.fn(async () => 3);

vi.mock("@/lib/session", () => ({
    requireAuthSession: async () => {
        if (!session) {
            const { ApiError } = await import("@/lib/error/apiError");
            throw new ApiError("Unauthorized", 401);
        }
        return session;
    },
}));
vi.mock("@/lib/rateLimit", () => ({
    RateLimiter: { getClientIp: () => "127.0.0.1" },
    rateLimiters: { api: { limitRequest: async () => ({ allowed: true, headers: {} }) } },
}));
vi.mock("@/services/chat.service", () => ({ chatService: { unreadCounts: (...a) => unreadCounts(...a) } }));
vi.mock("@/services/notification.service", () => ({ notificationService: { unreadCount: (...a) => unreadCount(...a) } }));

const { GET } = await import("@/app/api/user/badges/route");
const get = (qs = "") => GET(new Request(`http://localhost/api/user/badges${qs}`));

describe("/api/user/badges", () => {
    beforeEach(() => {
        session = { user: { id: "u1" } };
        vi.clearAllMocks();
    });

    it("returns only what include asks for", async () => {
        const res = await get("?include=chat");
        expect(res.status).toBe(200);
        expect((await res.json()).data).toEqual({ chat: { unread: 2, requests: 1 } });
        expect(unreadCounts).toHaveBeenCalledWith({ userId: "u1" });
        expect(unreadCount).not.toHaveBeenCalled();
    });

    it("returns both, each computed once for a repeated name", async () => {
        const res = await get("?include=chat,notifications,chat");
        expect((await res.json()).data).toEqual({ chat: { unread: 2, requests: 1 }, notifications: 3 });
        expect(unreadCounts).toHaveBeenCalledTimes(1);
        expect(unreadCount).toHaveBeenCalledWith({ userId: "u1" });
    });

    it("rejects an unknown or empty include with 400", async () => {
        for (const qs of ["?include=chat,admin", "", "?include="]) {
            expect((await get(qs)).status).toBe(400);
        }
        expect(unreadCounts).not.toHaveBeenCalled();
    });

    it("is 401 when signed out", async () => {
        session = null;
        expect((await get("?include=chat")).status).toBe(401);
    });
});
