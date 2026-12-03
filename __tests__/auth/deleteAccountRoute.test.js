import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * POST /api/user/delete-account (audit B5-1): same-origin only, rate limited, the username typed to confirm;
 * the password check itself is accountLinkService.deleteAccount's (deleteAccount.test.js).
 */
const session = { user: { id: "a1", username: "alice", sessionId: "s1" } };
const deleteAccount = vi.fn(async () => {});
let allowed = true;
let signedIn = true;

vi.mock("@/lib/session", async () => {
    const { ApiError } = await import("@/lib/error/apiError");
    return { requireAuthSession: async () => { if (!signedIn) throw new ApiError("Unauthorized", 401); return session; } };
});
vi.mock("@/lib/rateLimit", () => ({
    RateLimiter: { getClientIp: () => "127.0.0.1" },
    rateLimiters: {
        profile: {
            limitRequest: async () => (allowed
                ? { allowed: true, headers: {} }
                : { allowed: false, response: new Response(JSON.stringify({ success: false }), { status: 429 }) }),
        },
    },
}));
vi.mock("@/lib/authCookies", () => ({ clearRefreshCookie: vi.fn(async () => {}) }));
vi.mock("@/services/accountLink.service", () => ({ accountLinkService: { deleteAccount: (...args) => deleteAccount(...args) } }));

const { POST } = await import("@/app/api/user/delete-account/route");
const post = (body, headers = { origin: "http://localhost" }) =>
    POST(new Request("http://localhost/api/user/delete-account", { method: "POST", headers, body: JSON.stringify(body) }));

describe("delete-account route", () => {
    beforeEach(() => { allowed = true; signedIn = true; deleteAccount.mockClear(); });

    it("is 401 when signed out", async () => {
        signedIn = false;
        expect((await post({ confirm: "alice", password: "pw" })).status).toBe(401);
        expect(deleteAccount).not.toHaveBeenCalled();
    });

    it("refuses a cross-site request", async () => {
        expect((await post({ confirm: "alice", password: "pw" }, { origin: "https://evil.example" })).status).toBe(403);
        expect((await post({ confirm: "alice", password: "pw" }, {})).status).toBe(403);
        expect(deleteAccount).not.toHaveBeenCalled();
    });

    it("is rate limited", async () => {
        allowed = false;
        expect((await post({ confirm: "alice", password: "pw" })).status).toBe(429);
        expect(deleteAccount).not.toHaveBeenCalled();
    });

    it("needs the username typed, then deletes with the password and this session", async () => {
        expect((await post({ confirm: "bob", password: "pw" })).status).toBe(422);
        expect(deleteAccount).not.toHaveBeenCalled();

        expect((await post({ confirm: " alice ", password: "pw" })).status).toBe(200);
        expect(deleteAccount).toHaveBeenCalledWith({ userId: "a1", username: "alice", sessionId: "s1", password: "pw", ip: "127.0.0.1" });
    });

    it("passes the service's error through (wrong password)", async () => {
        const { ApiError } = await import("@/lib/error/apiError");
        deleteAccount.mockRejectedValueOnce(new ApiError("Invalid credentials, try again", 403, { code: "INVALID_CREDENTIALS", expose: true }));
        const res = await post({ confirm: "alice", password: "nope" });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ code: "INVALID_CREDENTIALS" });
    });
});
