import { beforeEach, describe, expect, it, vi } from "vitest";

// React's cache() only memoises during a server render; stand in a memoiser to prove the calls go through the wrapped functions.
vi.mock("react", async (orig) => ({
    ...(await orig()),
    cache: (fn) => {
        const seen = new Map();
        return (...a) => {
            const k = JSON.stringify(a);
            if (!seen.has(k)) seen.set(k, fn(...a));
            return seen.get(k);
        };
    },
}));
vi.mock("next/headers", () => ({
    cookies: vi.fn(async () => ({})),
    headers: vi.fn(async () => new Headers()),
}));
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("next-auth/jwt", () => ({ getToken: vi.fn() }));
vi.mock("@/services/auth.service", () => ({ authService: { getSessionStatus: vi.fn() } }));

const { getToken } = await import("next-auth/jwt");
const { authService } = await import("@/services/auth.service");
const { getAuthSession } = await import("@/lib/session");

describe("getAuthSession within one render", () => {
    beforeEach(() => {
        getToken.mockReset();
        authService.getSessionStatus.mockReset();
        getToken.mockResolvedValue({ id: "u1", sid: "s1", accessExpiresAt: Date.now() + 60_000 });
        authService.getSessionStatus.mockResolvedValue({ userId: "u1" });
    });

    it("two reads in one render check the session once", async () => {
        const first = await getAuthSession();
        const second = await getAuthSession({ soft: true });

        expect(first?.user.id).toBe("u1");
        expect(second?.user.id).toBe("u1");
        expect(getToken).toHaveBeenCalledTimes(1);
        expect(authService.getSessionStatus).toHaveBeenCalledTimes(1);
        expect(authService.getSessionStatus).toHaveBeenCalledWith("s1");
    });
});
