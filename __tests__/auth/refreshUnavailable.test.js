import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A 503 from POST /api/auth/refresh (role re-read failed, audit L4) is transient: the client keeps the session,
 * broadcasts no sign-out, and the next refresh retries with the same Idempotency-Key.
 */
describe("refreshSession on 503 (lib/authRefresh)", () => {
    let mod;
    let refresh;
    let status;
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

    beforeEach(async () => {
        vi.resetModules();
        globalThis.window = globalThis;
        refresh = vi.fn();
        status = vi.fn(() => Promise.resolve(json(200, { sessionId: "s1", accessExpiresAt: 1, recoveryWindowMs: 120000 })));
        const store = new Map();
        vi.stubGlobal("localStorage", { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) });
        vi.stubGlobal("navigator", { locks: { request: (_name, _options, run) => run() } });
        vi.stubGlobal("fetch", (url, init) => {
            if (url === "/api/auth/status") return status(url, init);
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

    it("a 503 from /status is retried once, then the refresh proceeds", async () => {
        status.mockResolvedValueOnce(json(503, { code: "AUTH_UNAVAILABLE" }));
        refresh.mockResolvedValue(json(200, { success: true, data: { sessionId: "s1", accessExpiresAt: Date.now() + 900_000 } }));
        await expect(mod.refreshSession({ force: true })).resolves.toMatchObject({ refreshed: true });
        expect(status).toHaveBeenCalledTimes(2);
    });

    it("a signed-out /status is not retried", async () => {
        status.mockResolvedValue(json(401, { code: "UNAUTHENTICATED" }));
        await expect(mod.refreshSession({ force: true })).rejects.toMatchObject({ terminal: true });
        expect(status).toHaveBeenCalledTimes(1);
        expect(refresh).not.toHaveBeenCalled();
    });

    it("an invalid /status body is not retried", async () => {
        status.mockResolvedValue(json(200, { sessionId: "s1" }));
        await expect(mod.refreshSession({ force: true })).rejects.toMatchObject({ message: "Invalid session response." });
        expect(status).toHaveBeenCalledTimes(1);
        expect(refresh).not.toHaveBeenCalled();
    });

    it("a logout started in another tab stops the refresh during the status retry pause", async () => {
        mod.setKnownAccessExpiry(1, "s1");
        mod.onAuthEvent(() => {}); // SessionWatcher subscribes, which opens the channel
        status.mockResolvedValueOnce(json(503, {}));
        const pending = mod.refreshSession({ force: true });
        pending.catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 50));
        const otherTab = new BroadcastChannel("cd-auth");
        otherTab.postMessage({ type: "logout-started", sessionId: "s1" });
        await expect(pending).rejects.toMatchObject({ name: "AbortError" });
        otherTab.close();
        expect(status).toHaveBeenCalledTimes(1);
        expect(refresh).not.toHaveBeenCalled();
    });

    it("an interrupt during the retry pause stops the refresh", async () => {
        status.mockResolvedValueOnce(json(503, {}));
        const pending = mod.refreshSession({ force: true });
        pending.catch(() => {});
        // Let the 503 be read so the refresh is inside its 300 ms pause before interrupting.
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(status).toHaveBeenCalledTimes(1);
        mod.interruptRefresh("s1");
        await expect(pending).rejects.toMatchObject({ name: "AbortError" });
        expect(status).toHaveBeenCalledTimes(1);
        expect(refresh).not.toHaveBeenCalled();
    });
});
