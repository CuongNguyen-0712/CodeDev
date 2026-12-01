import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EncryptJWT } from "jose";
import crypto from "crypto";
import { encode as nextAuthEncode } from "next-auth/jwt";

import { hashRefreshToken, hashIdempotencyKey, sealRecovery, openRecovery, recoveryContext, generateRefreshToken } from "@/lib/auth.util";
import { encodeAuthJwt, decodeAuthJwt } from "@/lib/authJwt";
import { assertSameOrigin } from "@/lib/requestGuard";
import { refreshCookieOptions } from "@/lib/authCookies";
import { refreshCookieName, sessionCookieName } from "@/lib/authConfig";
import { logoutReason } from "@/constants/auth";

const secret = process.env.NEXTAUTH_SECRET;

describe("refresh token crypto", () => {
    it("generates >= 256-bit random tokens and stores only a keyed hash", () => {
        const token = generateRefreshToken();
        expect(token).toMatch(/^[0-9a-f]{80}$/); // 40 bytes = 320 bits
        const hash = hashRefreshToken(token);
        expect(hash).toMatch(/^[0-9a-f]{64}$/);
        expect(hash).not.toContain(token);
        expect(hashIdempotencyKey("key-1")).not.toBe(hashIdempotencyKey("key-2"));
    });

    it("recovery blob opens only for the exact session / token / idempotency key", () => {
        const ctx = recoveryContext({ sessionId: "1", tokenId: "2", keyHash: "abc" });
        const sealed = sealRecovery("new-token", ctx);
        expect(sealed).not.toContain("new-token");
        expect(openRecovery(sealed, ctx)).toBe("new-token");
        expect(openRecovery(sealed, recoveryContext({ sessionId: "1", tokenId: "2", keyHash: "other" }))).toBeNull();
        expect(openRecovery(sealed, recoveryContext({ sessionId: "9", tokenId: "2", keyHash: "abc" }))).toBeNull();
        const tampered = sealed.slice(0, -2) + (sealed.endsWith("A") ? "BB" : "AA");
        expect(openRecovery(tampered, ctx)).toBeNull();
    });
});

describe("session JWT", () => {
    it("round-trips with iss / aud / iat / exp / jti and sid", async () => {
        const jwt = await encodeAuthJwt({ token: { id: "u1", sid: "s1", accessExpiresAt: 123 }, secret, maxAge: 60 });
        const payload = await decodeAuthJwt({ token: jwt, secret });
        expect(payload).toMatchObject({ id: "u1", sid: "s1", iss: "codedev", aud: "codedev-web" });
        expect(payload.jti).toBeTruthy();
        expect(payload.exp - payload.iat).toBe(60);
    });

    it("rejects a wrong secret, issuer, audience or algorithm", async () => {
        const jwt = await encodeAuthJwt({ token: { id: "u1" }, secret, maxAge: 60 });
        await expect(decodeAuthJwt({ token: jwt, secret: "another-secret" })).rejects.toThrow();

        const key = new Uint8Array(crypto.hkdfSync("sha256", secret, "", "NextAuth.js Generated Encryption Key", 32));
        const forged = await new EncryptJWT({ id: "u1" })
            .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
            .setIssuer("evil").setAudience("codedev-web").setIssuedAt().setExpirationTime("1m")
            .encrypt(key);
        await expect(decodeAuthJwt({ token: forged, secret })).rejects.toThrow(/issuer/);

        const wrongAlg = await new EncryptJWT({ id: "u1" })
            .setProtectedHeader({ alg: "A256KW", enc: "A256GCM" })
            .setIssuer("codedev").setAudience("codedev-web").setIssuedAt().setExpirationTime("1m")
            .encrypt(key);
        await expect(decodeAuthJwt({ token: wrongAlg, secret })).rejects.toThrow();
    });

    it("rejects an expired JWT", async () => {
        const jwt = await encodeAuthJwt({ token: { id: "u1" }, secret, maxAge: -60 });
        await expect(decodeAuthJwt({ token: jwt, secret })).rejects.toThrow();
    });

    it("still reads cookies minted by next-auth before iss/aud existed", async () => {
        const legacy = await nextAuthEncode({ token: { id: "u1", sessionId: "s1", refreshToken: "x" }, secret, maxAge: 60 });
        const payload = await decodeAuthJwt({ token: legacy, secret });
        expect(payload).toMatchObject({ id: "u1", sessionId: "s1" });
    });
});

describe("Origin / CSRF guard", () => {
    const req = (headers, url = "http://localhost:3000/api/auth/refresh") => ({ url, headers: new Headers(headers) });

    it("accepts same-origin requests", () => {
        expect(() => assertSameOrigin(req({ origin: "http://localhost:3000" }))).not.toThrow();
        expect(() => assertSameOrigin(req({ "sec-fetch-site": "same-origin" }))).not.toThrow();
    });

    it("rejects cross-site and origin-less requests with 403 ORIGIN_REJECTED", () => {
        for (const headers of [{ origin: "https://evil.example" }, { origin: "null" }, {}, { "sec-fetch-site": "cross-site" }]) {
            try {
                assertSameOrigin(req(headers));
                throw new Error("should have thrown");
            } catch (error) {
                expect(error.status).toBe(403);
                expect(error.errorCode).toBe("ORIGIN_REJECTED");
            }
        }
    });
});

describe("logoutReason", () => {
    it("keeps known sign-out causes and drops anything else", () => {
        expect(logoutReason("REFRESH_RECOVERY_EXPIRED")).toBe("REFRESH_RECOVERY_EXPIRED");
        expect(logoutReason("REFRESH_TOKEN_REUSED")).toBe("REFRESH_TOKEN_REUSED");
        expect(logoutReason("SessionRevoked")).toBe("SessionRevoked");
        expect(logoutReason("<script>")).toBeNull();
        expect(logoutReason(null)).toBeNull();
    });
});

describe("refresh cookie", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("is HttpOnly, SameSite=Strict, Path=/ and expires with the session", () => {
        const expires = Date.now() + 1000;
        const options = refreshCookieOptions(expires);
        expect(options).toMatchObject({ httpOnly: true, sameSite: "strict", path: "/", secure: false });
        expect(options.expires.getTime()).toBe(expires);
        expect(options).not.toHaveProperty("domain");
    });

    it("uses the __Host- prefix and Secure on https deployments", () => {
        vi.stubEnv("NEXTAUTH_URL", "https://codedev.example");
        expect(refreshCookieName()).toBe("__Host-cd_refresh");
        expect(sessionCookieName()).toBe("__Secure-next-auth.session-token");
        expect(refreshCookieOptions(Date.now()).secure).toBe(true);
    });
});

describe("client refresh (lib/authRefresh)", () => {
    let mod;
    let fetchMock;

    const ok = (accessExpiresAt) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ success: true, data: { accessExpiresAt, sessionId: "s1" } }) });
    const fail = (status, code) => ({ ok: false, status, headers: new Headers(), json: async () => ({ success: false, code, message: code }) });

    beforeEach(async () => {
        vi.resetModules();
        globalThis.window = globalThis;
        fetchMock = vi.fn();
        const values = new Map();
        vi.stubGlobal("navigator", { locks: { request: (_name, _options, run) => run() } });
        vi.stubGlobal("localStorage", {
            getItem: (key) => values.get(key) ?? null,
            setItem: (key, value) => values.set(key, value),
            removeItem: (key) => values.delete(key),
        });
        vi.stubGlobal("fetch", (url, init) => url === "/api/auth/status"
            ? Promise.resolve({ ok: true, json: async () => ({ sessionId: "s1", recoveryWindowMs: 120000, accessExpiresAt: 1 }) })
            : fetchMock(url, init));
        mod = await import("@/lib/authRefresh");
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        delete globalThis.window;
    });

    it("shares one refresh between concurrent callers (single-flight)", async () => {
        fetchMock.mockImplementation(async () => {
            await new Promise((r) => setTimeout(r, 20));
            return ok(Date.now() + 900_000);
        });
        const results = await Promise.all([mod.refreshSession(), mod.refreshSession(), mod.refreshSession()]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(new Set(results.map((r) => r.accessExpiresAt)).size).toBe(1);
    });

    it("refreshes where AbortSignal.any does not exist (Safari before 17.4)", async () => {
        const any = AbortSignal.any;
        AbortSignal.any = undefined;
        try {
            fetchMock.mockResolvedValue(ok(Date.now() + 900_000));
            await expect(mod.refreshSession({ force: true })).resolves.toMatchObject({ refreshed: true });
        } finally {
            AbortSignal.any = any;
        }
    });

    it("retries a lost response with the same Idempotency-Key", async () => {
        fetchMock
            .mockRejectedValueOnce(new TypeError("network down"))
            .mockResolvedValueOnce(fail(503))
            .mockResolvedValueOnce(ok(Date.now() + 900_000));
        await mod.refreshSession({ force: true });
        const keys = fetchMock.mock.calls.map(([, init]) => init.headers["Idempotency-Key"]);
        expect(keys).toHaveLength(3);
        expect(new Set(keys).size).toBe(1);
    });

    it("retains an uncertain rotation across exhausted attempts and a reload", async () => {
        fetchMock.mockRejectedValue(new Error("offline"));
        await expect(mod.refreshSession({ force: true })).rejects.toThrow();
        vi.resetModules();
        mod = await import("@/lib/authRefresh");
        fetchMock.mockResolvedValue(ok(Date.now() + 900000));
        await mod.refreshSession({ force: true });
        expect(new Set(fetchMock.mock.calls.map(([, init]) => init.headers["Idempotency-Key"])).size).toBe(1);
    });

    it("starts over with a new key after recovery expires", async () => {
        localStorage.setItem("cd:pending-refresh", JSON.stringify({ sessionId: "s1", idempotencyKey: "old-pending-key-001",
            startedAt: Date.now() - 121000, accessExpiresAt: 1 }));
        fetchMock.mockResolvedValue(ok(Date.now() + 900000));
        await expect(mod.refreshSession()).resolves.toMatchObject({ refreshed: true });
        expect(fetchMock.mock.calls[0][1].headers["Idempotency-Key"]).not.toBe("old-pending-key-001");
        expect(localStorage.getItem("cd:pending-refresh")).toBeNull();
    });

    it("keeps the advanced-cookie recovery ahead of the staleness rule", async () => {
        // The status stub reports accessExpiresAt: 1, later than the pending's 0: the old rotation landed.
        localStorage.setItem("cd:pending-refresh", JSON.stringify({ sessionId: "s1", idempotencyKey: "old-pending-key-002",
            startedAt: Date.now() - 121000, accessExpiresAt: 0 }));
        fetchMock.mockResolvedValue(ok(Date.now() + 900000));
        await mod.refreshSession();
        expect(fetchMock.mock.calls[0][1].headers["Idempotency-Key"]).not.toBe("old-pending-key-002");
        expect(localStorage.getItem("cd:pending-refresh")).toBeNull();
    });

    it("treats overrunning the window mid-operation as transient", async () => {
        let now = Date.now();
        const realNow = Date.now;
        Date.now = () => now;
        try {
            fetchMock.mockImplementation(async () => {
                now += 121000;
                throw new TypeError("network down");
            });
            const error = await mod.refreshSession({ force: true }).catch((e) => e);
            expect(error.terminal).toBe(false);
            expect(JSON.parse(localStorage.getItem("cd:pending-refresh"))).toMatchObject({ sessionId: "s1" });
        } finally {
            Date.now = realNow;
        }
    });

    it("refuses uncoordinated rotation when storage is unavailable", async () => {
        vi.stubGlobal("localStorage", { getItem() { throw new Error("storage blocked"); } });
        await expect(mod.refreshSession()).rejects.toMatchObject({ code: "REFRESH_STORAGE_UNAVAILABLE" });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("drains a sent refresh before releasing the lock for logout", async () => {
        let respond;
        fetchMock.mockImplementation(() => new Promise(resolve => { respond = resolve; }));
        const inflight = mod.refreshSession({ force: true });
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        mod.interruptRefresh("s1");
        expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
        respond(ok(Date.now() + 900000));
        await expect(inflight).rejects.toMatchObject({ name: "AbortError" });
        expect(mod.getKnownAccessExpiry()).toBe(0);
    });

    it("releases the refresh lock during backoff when logout starts", async () => {
        const throttled = fail(429);
        throttled.headers.set("retry-after", "60");
        fetchMock.mockResolvedValue(throttled);
        const inflight = mod.refreshSession({ force: true });
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        mod.interruptRefresh("s1");
        await expect(inflight).rejects.toMatchObject({ name: "AbortError" });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("skips the network when a refresh already happened after the failed request", async () => {
        fetchMock.mockResolvedValue(ok(Date.now() + 900_000));
        const startedAt = Date.now() - 1000;
        await mod.refreshSession({ force: true });
        await mod.refreshSession({ ifOlderThan: startedAt });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("broadcasts signed-out on a terminal 401 and does not retry it", async () => {
        fetchMock.mockResolvedValue(fail(401, "REFRESH_TOKEN_REUSED"));
        const events = [];
        mod.onAuthEvent((message) => events.push(message.type));
        await expect(mod.refreshSession({ force: true })).rejects.toMatchObject({ terminal: true, code: "REFRESH_TOKEN_REUSED" });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(events).toContain("signed-out");
    });
});
