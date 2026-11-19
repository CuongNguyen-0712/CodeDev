import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** getBadge batches calls made in one macrotask into a single GET /user/badges. */
const get = vi.hoisted(() => vi.fn());
vi.mock("@/clients/api.client", () => ({ apiClient: { get } }));

const { getBadge } = await import("@/clients/badges.client");

describe("getBadge", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        get.mockReset();
    });
    afterEach(() => vi.useRealTimers());

    it("two calls in the same tick share one request", async () => {
        get.mockResolvedValue({ data: { chat: { unread: 1, requests: 0 }, notifications: 4 } });
        const a = getBadge("notifications"); const b = getBadge("chat");
        await vi.runAllTimersAsync();
        expect(get).toHaveBeenCalledTimes(1);
        expect(get).toHaveBeenCalledWith("/user/badges", { params: { include: "chat,notifications" } });
        expect(await a).toBe(4); expect(await b).toEqual({ unread: 1, requests: 0 });
    });

    it("the same name twice in a tick is sent once", async () => {
        get.mockResolvedValue({ data: { chat: { unread: 1, requests: 0 } } });
        const a = getBadge("chat"); const b = getBadge("chat");
        await vi.runAllTimersAsync();
        expect(get).toHaveBeenCalledTimes(1);
        expect(get).toHaveBeenCalledWith("/user/badges", { params: { include: "chat" } });
        expect(await a).toEqual({ unread: 1, requests: 0 });
        expect(await b).toEqual({ unread: 1, requests: 0 });
    });

    it("calls in different ticks are separate requests", async () => {
        get.mockResolvedValue({ data: { chat: { unread: 1, requests: 0 } } });
        const a = getBadge("chat"); await vi.runAllTimersAsync();
        const b = getBadge("chat"); await vi.runAllTimersAsync();
        expect(get).toHaveBeenCalledTimes(2);
        await a; await b;
    });

    it("a failed batch rejects every caller and the next call starts fresh", async () => {
        get.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ data: { chat: { unread: 0, requests: 0 } } });
        const a = getBadge("chat"); const b = getBadge("notifications");
        const settled = Promise.allSettled([a, b]);
        await vi.runAllTimersAsync();
        await settled;
        await expect(a).rejects.toThrow("down"); await expect(b).rejects.toThrow("down");
        const c = getBadge("chat"); await vi.runAllTimersAsync();
        expect(await c).toEqual({ unread: 0, requests: 0 });
    });
});
