// POST /api/auth/refresh re-reads role and permissions from PostgreSQL, so a demoted admin loses them at the next refresh (audit L4).
import { beforeEach, describe, expect, it, vi } from "vitest";

const authService = { rotateRefreshToken: vi.fn(), getVerifyLockAt: vi.fn() };
const loadActor = vi.fn();
const writeSessionCookie = vi.fn();
const readAuthToken = vi.fn();
vi.mock("@/services/auth.service", () => ({ authService }));
vi.mock("@/lib/authz", () => ({ loadActor }));
vi.mock("@/lib/session", () => ({ readAuthToken }));
vi.mock("@/lib/requestGuard", () => ({ assertSameOrigin: vi.fn() }));
const setRefreshCookie = vi.fn();
const clearRefreshCookie = vi.fn();
vi.mock("@/lib/authCookies", () => ({
    readRefreshCookie: vi.fn(async () => "refresh-token"),
    setRefreshCookie,
    clearRefreshCookie,
    writeSessionCookie,
}));

const { POST } = await import("@/app/api/auth/refresh/route");

const request = () => new Request("http://localhost/api/auth/refresh", {
    method: "POST",
    headers: { "idempotency-key": "k".repeat(20) },
});

describe("refresh re-reads the role", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        readAuthToken.mockResolvedValue({ id: "u1", sid: "s1", role: "admin", permissions: ["admin.access", "user.ban"] });
        authService.rotateRefreshToken.mockResolvedValue({ ok: true, status: "refresh", sessionId: "s1", refreshToken: "r2", refreshExpiresAt: 1, absoluteExpiresAt: 2 });
        authService.getVerifyLockAt.mockResolvedValue(null);
    });

    it("a demoted admin gets the database role and permissions in the renewed cookie", async () => {
        loadActor.mockResolvedValue({ roles: ["user"], permissions: new Set(["course.read"]) });

        const res = await POST(request());

        expect(res.status).toBe(200);
        expect(loadActor).toHaveBeenCalledWith("u1");
        expect(writeSessionCookie.mock.calls[0][0]).toMatchObject({ role: "user", permissions: ["course.read"] });
    });

    it("keeps the current role when the user still has it among several", async () => {
        loadActor.mockResolvedValue({ roles: ["course_manager", "admin"], permissions: new Set(["admin.access"]) });

        await POST(request());

        expect(writeSessionCookie.mock.calls[0][0]).toMatchObject({ role: "admin", permissions: ["admin.access"] });
    });

    it("an account that is no longer active keeps no privileges", async () => {
        loadActor.mockResolvedValue(null);

        await POST(request());

        expect(writeSessionCookie.mock.calls[0][0]).toMatchObject({ role: "user", permissions: [] });
    });

    it("one failed role read is retried: 200, rotated exactly once", async () => {
        loadActor.mockRejectedValueOnce(new Error("connection terminated")).mockResolvedValueOnce({ roles: ["user"], permissions: new Set() });
        const log = vi.spyOn(console, "error").mockImplementation(() => {});

        const res = await POST(request());

        expect(log).toHaveBeenCalledWith("[auth] unavailable", expect.objectContaining({ stage: "actor", message: "connection terminated" }));
        log.mockRestore();
        expect(res.status).toBe(200);
        expect(loadActor).toHaveBeenCalledTimes(2);
        expect(authService.rotateRefreshToken).toHaveBeenCalledTimes(1);
    });

    it("fails closed on a database error: 503 AUTH_UNAVAILABLE, nothing rotated or minted, the session kept", async () => {
        loadActor.mockRejectedValue(Object.assign(new Error("connection terminated"), { code: "57P01" }));
        const log = vi.spyOn(console, "error").mockImplementation(() => {});

        const res = await POST(request());

        expect(loadActor).toHaveBeenCalledTimes(2);
        expect(log).toHaveBeenCalledWith("[auth] unavailable", expect.objectContaining({ stage: "actor", code: "57P01" }));
        log.mockRestore();
        expect(res.status).toBe(503);
        expect(await res.json()).toMatchObject({ success: false, code: "AUTH_UNAVAILABLE" });
        expect(res.headers.get("retry-after")).toBe("1");
        expect(authService.rotateRefreshToken).not.toHaveBeenCalled();
        expect(setRefreshCookie).not.toHaveBeenCalled();
        expect(writeSessionCookie).not.toHaveBeenCalled();
        expect(clearRefreshCookie).not.toHaveBeenCalled();
    });
});
