import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listSitemap = vi.fn();
vi.mock("@/lib/cachedData", () => ({ getSitemapPosts: (...a) => listSitemap(...a), getPrerenderedCourseIds: async () => ["crs_1", "crs_2"], getTranslatedCourseIds: async () => ["crs_2"] }));

import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
import { siteOrigin } from "@/lib/siteUrl";

const saved = process.env.NEXTAUTH_URL;
beforeEach(() => { process.env.NEXTAUTH_URL = "https://codedev.example/some/path"; });
afterEach(() => { if (saved === undefined) delete process.env.NEXTAUTH_URL; else process.env.NEXTAUTH_URL = saved; });

describe("sitemap", () => {
    it("lists absolute urls with posts and courses", async () => {
        const updatedAt = new Date("2026-02-03T00:00:00Z");
        listSitemap.mockResolvedValue([{ slug: "hello-abc", updatedAt }]);
        const out = await sitemap();
        expect(out.every((e) => e.url.startsWith("https://codedev.example/"))).toBe(true);
        expect(out.find((e) => e.url === "https://codedev.example/blog/hello-abc").lastModified).toBe(updatedAt);
        expect(out.some((e) => e.url === "https://codedev.example/course/crs_1")).toBe(true);
        expect(out.some((e) => e.url === "https://codedev.example/blog")).toBe(true);
    });

    it("keeps static and course entries when the post read fails", async () => {
        listSitemap.mockRejectedValue(new Error("db down"));
        const out = await sitemap();
        expect(out.some((e) => e.url === "https://codedev.example/about")).toBe(true);
        expect(out.some((e) => e.url === "https://codedev.example/course/crs_1")).toBe(true);
        expect(out.some((e) => e.url.includes("/blog/"))).toBe(false);
    });
});

describe("sitemap languages", () => {
    it("gives the static pages a vi alternate and blog none", async () => {
        listSitemap.mockResolvedValue([{ slug: "hello-abc", updatedAt: new Date() }]);
        const out = await sitemap();
        const statics = { "/": "/vi", "/course": "/vi/course", "/roadmap": "/vi/roadmap", "/about": "/vi/about", "/help": "/vi/help" };
        for (const [path, vi] of Object.entries(statics)) {
            const entry = out.find((e) => e.url === `https://codedev.example${path === "/" ? "/" : path}`);
            expect(entry?.alternates?.languages?.vi, path).toBe(`https://codedev.example${vi}`);
        }
        expect(out.some((e) => /\/vi\/blog\//.test(e.url) || Object.values(e.alternates?.languages ?? {}).some((u) => /\/vi\/blog\//.test(u)))).toBe(false);
    });
});

describe("robots", () => {
    it("disallows private areas without blocking post slugs", () => {
        const r = robots();
        expect(r.rules.disallow).toEqual(["/admin", "/studio", "/api", "/learning", "/settings", "/blog/new$", "/blog/me$", "/blog/edit/"]);
        const blocks = (rule, path) => (rule.endsWith("$") ? path === rule.slice(0, -1) : path.startsWith(rule));
        for (const path of ["/blog/news-x", "/blog/memory-x"]) expect(r.rules.disallow.some((d) => blocks(d, path))).toBe(false);
        for (const path of ["/blog/new", "/blog/me", "/blog/edit/pst_1"]) expect(r.rules.disallow.some((d) => blocks(d, path))).toBe(true);
        expect(r.sitemap).toBe("https://codedev.example/sitemap.xml");
    });

    it("falls back to localhost on a bad NEXTAUTH_URL", () => {
        process.env.NEXTAUTH_URL = "not a url";
        expect(siteOrigin()).toBe("http://localhost:3000");
    });
});

describe("sitemap translated courses", () => {
    it("adds /vi/course/<id> with hreflang only for translated courses", async () => {
        listSitemap.mockResolvedValue([]);
        const out = await sitemap();
        const vi = out.filter((e) => e.url.includes("/vi/course/"));
        expect(vi.map((e) => e.url)).toEqual(["https://codedev.example/vi/course/crs_2"]);
        expect(vi[0].alternates.languages.en).toBe("https://codedev.example/course/crs_2");
        const en = out.find((e) => e.url === "https://codedev.example/course/crs_2");
        expect(en.alternates.languages.vi).toBe("https://codedev.example/vi/course/crs_2");
        expect(out.find((e) => e.url === "https://codedev.example/course/crs_1").alternates).toBeUndefined();
    });
});
