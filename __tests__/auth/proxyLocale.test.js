import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * proxy.js hands learner pages to the next-intl middleware (docs/superpowers/specs/2026-11-19-multilingual-design.md 6.1):
 * `/vi/...` is served, unprefixed paths are rewritten to `/en/...`, admin / studio / files stay outside the locale.
 */
const getToken = vi.fn();
vi.mock("next-auth/jwt", () => ({ getToken: (...args) => getToken(...args) }));
const pageExists = vi.fn();
vi.mock("@/lib/pageExistence", () => ({ pageExists: (...args) => pageExists(...args) }));
const adminEnabled = vi.fn();
vi.mock("@/lib/adminMode", async (importOriginal) => ({ ...(await importOriginal()), adminEnabled: () => adminEnabled() }));
vi.mock("@/lib/adminCsp", async (importOriginal) => ({ ...(await importOriginal()), adminCsp: async () => ({ value: "csp" }) }));

const { default: proxy } = await import("@/proxy");

const HOUR = 3600_000;
const token = { id: "u1", sid: "s1", accessExpiresAt: Date.now() + HOUR, verifyLockAt: null };
const call = (path, headers) => proxy(new NextRequest("http://localhost" + path, { headers }));
const locationOf = (res) => new URL(res.headers.get("location"));

describe("proxy locale routing", () => {
    beforeEach(() => {
        getToken.mockReset().mockResolvedValue(null);
        pageExists.mockReset().mockResolvedValue(true);
        adminEnabled.mockReset().mockReturnValue(true);
        vi.unstubAllEnvs();
    });

    it("rewrites unprefixed paths to the default locale", async () => {
        const res = await call("/course/x");
        expect(res.headers.get("x-middleware-rewrite")).toMatch(/\/en\/course\/x$/);
        expect(res.headers.get("location")).toBeNull();
    });

    it("serves prefixed vi paths", async () => {
        const res = await call("/vi/course/x");
        expect(res.headers.get("location")).toBeNull();
        expect(res.status).not.toBe(404);
    });

    it("redirects the default-locale prefix away", async () => {
        const res = await call("/en/course/x");
        expect([307, 308]).toContain(res.status);
        expect(locationOf(res).pathname).toBe("/course/x");
    });

    it("answers the 404 page for localized admin, studio and files", async () => {
        for (const path of ["/vi/admin", "/vi/admin/users", "/vi/studio/x", "/vi/sitemap.xml"]) {
            const res = await call(path);
            expect(res.status, path).toBe(404);
            expect(res.headers.get("x-middleware-rewrite"), path).toMatch(/\/vi\/__not-found$/);
        }
    });

    it("leaves admin outside the locale", async () => {
        const res = await call("/admin");
        const location = locationOf(res);
        expect(location.pathname).toBe("/auth");
        expect(location.searchParams.get("next")).toBe("/admin");
        expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    });

    describe("hidden admin area", () => {
        const expectNotFoundPage = (res) => {
            expect(res.status).toBe(404);
            expect(res.headers.get("x-middleware-rewrite")).toMatch(/\/en\/__not-found$/);
        };

        it("answers the 404 page when admin is switched off", async () => {
            adminEnabled.mockReturnValue(false);
            for (const path of ["/admin", "/admin/users", "/studio/x"]) expectNotFoundPage(await call(path));
        });

        it("answers the 404 page to an address outside the allowlist", async () => {
            vi.stubEnv("ADMIN_IP_ALLOWLIST", "203.0.113.9");
            vi.stubEnv("CLIENT_IP_HEADER", "x-real-ip");
            expectNotFoundPage(await call("/admin", { "x-real-ip": "198.51.100.7" }));
            // No trusted client-IP header: the address is unknown and refused.
            vi.stubEnv("CLIENT_IP_HEADER", "");
            expectNotFoundPage(await call("/admin", { "x-real-ip": "203.0.113.9" }));
        });

        it("does not apply the allowlist to studio", async () => {
            vi.stubEnv("ADMIN_IP_ALLOWLIST", "203.0.113.9");
            vi.stubEnv("CLIENT_IP_HEADER", "x-real-ip");
            expect((await call("/studio/x", { "x-real-ip": "198.51.100.7" })).status).not.toBe(404);
        });

        it("sends a hidden admin through detection like an unknown URL", async () => {
            adminEnabled.mockReturnValue(false);
            for (const headers of [{ "Accept-Language": "vi" }, { cookie: "NEXT_LOCALE=vi" }]) {
                for (const path of ["/admin", "/studio/x", "/no-such-page"]) {
                    const res = await call(path, headers);
                    expect([307, 308], path).toContain(res.status);
                    expect(locationOf(res).pathname, path).toBe(`/vi${path}`);
                }
            }
            expect((await call("/vi/admin")).status).toBe(404);
        });

        it("lets an allowed address through", async () => {
            vi.stubEnv("ADMIN_IP_ALLOWLIST", "203.0.113.9");
            vi.stubEnv("CLIENT_IP_HEADER", "x-real-ip");
            const res = await call("/admin", { "x-real-ip": "203.0.113.9" });
            expect(res.headers.get("x-middleware-rewrite")).toBeNull();
            expect(locationOf(res).pathname).toBe("/auth");
        });
    });

    it("leaves public files alone", async () => {
        for (const path of ["/sitemap.xml", "/robots.txt", "/service-worker.js"]) {
            const res = await call(path);
            expect(res.headers.get("x-middleware-rewrite")).toBeNull();
            expect(res.headers.get("location")).toBeNull();
        }
    });

    it("still localizes dotted ids", async () => {
        const res = await call("/profile/john.doe");
        expect(res.headers.get("x-middleware-rewrite")).toMatch(/\/en\/profile\/john\.doe$/);
    });

    it("checks existence on the unprefixed path", async () => {
        pageExists.mockResolvedValue(false);
        const res = await call("/vi/course/missing");
        expect(res.status).toBe(404);
        expect(pageExists).toHaveBeenCalledWith("/course/missing");
        expect(res.headers.get("x-middleware-rewrite")).toMatch(/\/vi\/__not-found$/);
    });

    it("keeps the locale on sign-in redirects", async () => {
        const location = locationOf(await call("/vi/settings"));
        expect(location.pathname).toBe("/vi/auth");
        expect(location.searchParams.get("next")).toBe("/vi/settings");
    });

    it("keeps english sign-in redirects", async () => {
        const location = locationOf(await call("/settings"));
        expect(location.pathname).toBe("/auth");
        expect(location.searchParams.get("next")).toBe("/settings");
    });

    it("keeps the locale on guest redirects", async () => {
        getToken.mockResolvedValue(token);
        expect(locationOf(await call("/vi/auth")).pathname).toBe("/vi/home");
        const target = locationOf(await call("/vi/auth?next=%2Fcourse%3Ftab%3D1"));
        expect(target.pathname + target.search).toBe("/vi/course?tab=1");
        expect(locationOf(await call("/vi/auth?next=%2Fadmin%2Fusers")).pathname).toBe("/admin/users");
    });

    it("redirects to the browser language on a first visit", async () => {
        const res = await call("/course/x", { "Accept-Language": "vi-VN,vi;q=0.9" });
        expect([307, 308]).toContain(res.status);
        expect(locationOf(res).pathname).toBe("/vi/course/x");
    });

    it("lets the NEXT_LOCALE cookie outrank the browser language", async () => {
        const res = await call("/course/x", { "Accept-Language": "vi-VN,vi;q=0.9", cookie: "NEXT_LOCALE=en" });
        expect(res.headers.get("location")).toBeNull();
        expect(res.headers.get("x-middleware-rewrite")).toMatch(/\/en\/course\/x$/);
    });

    it("stays on the default locale without Accept-Language", async () => {
        const res = await call("/course/x");
        expect(res.headers.get("location")).toBeNull();
    });

    it("keeps admin, studio and files out of locale detection", async () => {
        for (const headers of [{ "Accept-Language": "vi-VN,vi;q=0.9" }, { cookie: "NEXT_LOCALE=vi" }]) {
            for (const path of ["/service-worker.js", "/robots.txt", "/sitemap.xml", "/studio/x", "/_next/webpack-hmr"]) {
                const res = await call(path, headers);
                expect(res.headers.get("location"), path).toBeNull();
                expect(res.headers.get("x-middleware-rewrite"), path).toBeNull();
            }
            const location = locationOf(await call("/admin/users", headers));
            expect(location.pathname).toBe("/auth");
            expect(location.searchParams.get("next")).toBe("/admin/users");
        }
    });

    it("switches back to English through the /en prefix", async () => {
        const res = await call("/en/course/x", { cookie: "NEXT_LOCALE=vi", "Accept-Language": "vi" });
        expect([307, 308]).toContain(res.status);
        expect(locationOf(res).pathname).toBe("/course/x");
        expect(res.headers.get("set-cookie") ?? "").toContain("NEXT_LOCALE=en");
        const next = await call("/course/x", { cookie: "NEXT_LOCALE=en", "Accept-Language": "vi" });
        expect(next.headers.get("location")).toBeNull();
        expect(next.headers.get("x-middleware-rewrite")).toMatch(/\/en\/course\/x$/);
    });

    it("remembers the served locale for a year", async () => {
        const cookie = (await call("/vi/course/x")).headers.get("set-cookie") ?? "";
        expect(cookie).toContain("NEXT_LOCALE=vi");
        expect(cookie).toMatch(/Max-Age=31536000/i);
    });

    it("checks a percent-encoded locale prefix like next-intl decodes it", async () => {
        const location = locationOf(await call("/%76i/settings"));
        expect(location.pathname).toBe("/vi/auth");
        expect((await call("/%76i/admin")).status).toBe(404);
    });

    it("checks the pathname next-intl serves (decoded, control characters and spaces dropped, slashes collapsed)", async () => {
        const signIn = {
            "/%09settings": "/auth",
            "/settings%0A": "/auth",
            "/settings//": "/auth",
            "/messages//5": "/auth",
            "/%09admin": "/auth",
            "/settings%20": "/auth",
            "/settings%00": "/auth",
            "/settings%0B": "/auth",
            "/settings%1F": "/auth",
            "/settings%09%20": "/auth",
            "/settings%20%09": "/auth",
            "/settings%20/": "/auth",
            "/settings/%20": "/auth",
            "/admin%20": "/auth",
            "/%76i/settings": "/vi/auth",
            "/vi%09/settings": "/vi/auth",
            "/%09vi/settings": "/vi/auth",
            "/vi/%09settings": "/vi/auth",
            "/vi/messages//5": "/vi/auth",
            "/vi/settings%20": "/vi/auth",
            "/vi/settings%0B": "/vi/auth",
        };
        for (const [path, auth] of Object.entries(signIn)) {
            const res = await call(path);
            expect(res.headers.get("location"), path).not.toBeNull();
            expect(locationOf(res).pathname, path).toBe(auth);
        }
        for (const path of ["/vi/%0Dadmin", "/vi//admin", "/%76i/admin", "/vi/admin%20"]) {
            expect((await call(path)).status, path).toBe(404);
        }
    });

    it("keeps signed-in pages out of caches whatever the spelling", async () => {
        getToken.mockResolvedValue(token);
        const res = await call("/settings%20");
        expect(res.headers.get("location")).toBeNull();
        expect(res.headers.get("cache-control")).toContain("private, no-store");
    });

    it("leaves a malformed path unlocalized", async () => {
        const res = await call("/%76i/settings/%E0%A4%A");
        expect(res.headers.get("x-middleware-rewrite")).toBeNull();
        expect(res.headers.get("location")).toBeNull();
    });

    it("leaves Next.js internals alone", async () => {
        const res = await call("/_next/webpack-hmr");
        expect(res.headers.get("x-middleware-rewrite")).toBeNull();
        expect(res.headers.get("location")).toBeNull();
    });

    it("sends no hreflang Link header", async () => {
        expect((await call("/course/x")).headers.get("link")).toBeNull();
    });
});
