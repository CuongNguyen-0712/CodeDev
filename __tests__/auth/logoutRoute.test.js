// POST /api/auth/logout: a PostgreSQL failure answers 503 AUTH_UNAVAILABLE, logs its cause, and is not retried (a write).
import { describe, expect, it, vi } from "vitest";

const authService = { logout: vi.fn() };
vi.mock("@/services/auth.service", () => ({ authService }));
vi.mock("@/lib/session", () => ({ getAuthSession: vi.fn(async () => ({ user: { id: "u1", sessionId: "s1" } })) }));
vi.mock("@/lib/requestGuard", () => ({ assertSameOrigin: vi.fn() }));
vi.mock("@/lib/authCookies", () => ({ clearRefreshCookie: vi.fn(), clearSessionCookie: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal()), after: vi.fn() }));

const { POST } = await import("@/app/api/auth/logout/route");

describe("logout route on a database error", () => {
    it("answers 503 AUTH_UNAVAILABLE, logs the cause, and does not retry", async () => {
        authService.logout.mockRejectedValue(Object.assign(new Error("down"), { code: "ECONNRESET" }));
        const log = vi.spyOn(console, "error").mockImplementation(() => {});

        const res = await POST(new Request("http://localhost/api/auth/logout", { method: "POST" }));

        expect(res.status).toBe(503);
        expect(await res.json()).toMatchObject({ success: false, code: "AUTH_UNAVAILABLE" });
        expect(log).toHaveBeenCalledWith("[auth] unavailable", expect.objectContaining({ stage: "postgres", code: "ECONNRESET" }));
        expect(authService.logout).toHaveBeenCalledTimes(1);
        log.mockRestore();
    });
});
