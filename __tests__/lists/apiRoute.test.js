import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getAuthSession = vi.fn();
const requireAuthSession = vi.fn();
vi.mock("@/lib/session", () => ({ getAuthSession, requireAuthSession }));

const { apiRoute, requirePublicId } = await import("@/lib/routeHandler");
const { recordDb } = await import("@/lib/queryCount");

const req = () => new Request("http://localhost/api/x");

describe("apiRoute", () => {
    beforeEach(() => {
        getAuthSession.mockReset();
        requireAuthSession.mockReset();
    });

    it("auth none: never reads the session and sends the given Cache-Control", async () => {
        const res = await apiRoute(({ userId }) => ({ userId }), { auth: "none", cacheControl: "public, s-maxage=600" })(req());
        expect(getAuthSession).not.toHaveBeenCalled();
        expect(requireAuthSession).not.toHaveBeenCalled();
        expect(res.headers.get("Cache-Control")).toBe("public, s-maxage=600");
        expect(await res.json()).toEqual({ success: true, data: { userId: null } });
    });

    it("auth optional: guests get userId null, signed-in users their id, private by default", async () => {
        getAuthSession.mockResolvedValueOnce(null).mockResolvedValueOnce({ user: { id: "u1" } });
        const route = apiRoute(({ userId }) => userId, { auth: "optional", allowLocked: true });

        expect((await (await route(req())).json()).data).toBeNull();
        const res = await route(req());
        expect((await res.json()).data).toBe("u1");
        expect(res.headers.get("Cache-Control")).toBe("private, no-store");
        expect(getAuthSession).toHaveBeenCalledWith({ allowLocked: true });
    });

    it("auth required (default): errors become the standard error body", async () => {
        requireAuthSession.mockRejectedValueOnce(Object.assign(new Error("Unauthorized"), { status: 401 }));
        const res = await apiRoute(() => "never")(req());
        expect(res.status).toBe(401);
        expect(await res.json()).toMatchObject({ success: false, message: "Unauthorized" });
    });
});

describe("apiRoute query counting", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it("reports query counts in Server-Timing outside production", async () => {
        const res = await apiRoute(async () => ({ ok: true }), { auth: "none" })(new Request("http://localhost/api/x"));
        expect(res.headers.get("Server-Timing")).toMatch(/^db;dur=[\d.]+;desc="\d+ queries", redis;desc="\d+ commands"$/);
    });

    it("sends no Server-Timing in production, nor on a Response the handler returns", async () => {
        vi.stubEnv("NODE_ENV", "production");
        const res = await apiRoute(async () => ({ ok: true }), { auth: "none" })(req());
        expect(res.headers.get("Server-Timing")).toBeNull();

        vi.stubEnv("NODE_ENV", "test");
        const own = await apiRoute(async () => new Response("x"), { auth: "none" })(req());
        expect(own.headers.get("Server-Timing")).toBeNull();
    });

    it("warns when a request passes the threshold", async () => {
        vi.stubEnv("DB_QUERY_WARN", "1");
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        await apiRoute(async () => { recordDb(1); recordDb(1); return null; }, { auth: "none" })(req());
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("[queries] api/x: 2 db"));
    });

    it("stays quiet at or under the threshold", async () => {
        vi.stubEnv("DB_QUERY_WARN", "2");
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        await apiRoute(async () => { recordDb(1); recordDb(1); return null; }, { auth: "none" })(req());
        expect(warn).not.toHaveBeenCalled();
    });
});

describe("requirePublicId", () => {
    it("accepts slugs and ULIDs, rejects anything else with 400", () => {
        expect(requirePublicId("intro-to-python")).toBe("intro-to-python");
        expect(() => requirePublicId("a%2Fb")).toThrow(expect.objectContaining({ status: 400 }));
        expect(() => requirePublicId(null)).toThrow(expect.objectContaining({ status: 400 }));
    });
});
