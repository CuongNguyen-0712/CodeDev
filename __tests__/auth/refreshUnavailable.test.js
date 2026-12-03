import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A 503 from POST /api/auth/refresh (role re-read failed, audit L4) is transient: the client keeps the session,
 * broadcasts no sign-out, and the next refresh retries with the same Idempotency-Key.
 */
describe("refreshSession on 503 (lib/authRefresh)", () => {
    let mod;
    let refresh;
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

    beforeEach(async () => {
        vi.resetModules();
        globalThis.window = globalThis;
        refresh = vi.fn();
        const store = new Map();
        vi.stubGlobal("localStorage", { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) });
        vi.stubGlobal("navigator", { locks: { request: (_name, _options, run) => run() } });
        vi.stubGlobal("fetch", (url, init) => {
            if (url === "/api/auth/status") return Promise.resolve(json(200, { sessionId: "s1", accessExpiresAt: 1, recoveryWindowMs: 120000 }));
            return refresh(url, init);
        });
        mod = await import("@/lib/authRefresh");
    });

    afterEach(() => {
        delete globalThis.window;
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("keeps the session and retries later with the same key", async () => {
        const events = [];
        mod.onAuthEvent((message) => events.push(message.type));
        refresh.mockImplementation(() => Promise.resolve(json(503, { success: false, code: "AUTH_UNAVAILABLE", message: "Authentication temporarily unavailable." })));

        const error = await mod.refreshSession({ force: true }).catch((e) => e);
        expect(error).toMatchObject({ status: 503, code: "AUTH_UNAVAILABLE", terminal: false });
        expect(events).not.toContain("signed-out");
        expect(refresh).toHaveBeenCalledTimes(3);
        const key = refresh.mock.calls[0][1].headers["Idempotency-Key"];

        refresh.mockReset();
        refresh.mockImplementation(() => Promise.resolve(json(200, { success: true, data: { sessionId: "s1", accessExpiresAt: Date.now() + 900_000 } })));
        await expect(mod.refreshSession({ force: true })).resolves.toMatchObject({ refreshed: true });
        expect(refresh.mock.calls[0][1].headers["Idempotency-Key"]).toBe(key);
        expect(events).toEqual(["refreshed"]);
    });
});
