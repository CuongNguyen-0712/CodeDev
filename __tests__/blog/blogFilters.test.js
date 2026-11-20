import { describe, expect, it } from "vitest";

import { blogFilters, blogHref, likePattern } from "@/lib/blog/filters.mjs";

describe("blogFilters", () => {
    it("reads valid params", () => {
        expect(blogFilters({ sort: "top", tag: "ai-ml", q: " react " })).toEqual({ tag: "ai-ml", sort: "top", q: "react" });
    });
    it("drops invalid params", () => {
        expect(blogFilters({ sort: "hot", tag: "Bad Tag!", q: "a" })).toEqual({ tag: null, sort: "new", q: null });
        // A well-formed tag that is not a major is dropped too.
        expect(blogFilters({ tag: "js" }).tag).toBeNull();
        expect(blogFilters({ q: "x".repeat(101) }).q).toBeNull();
        expect(blogFilters({}).q).toBeNull();
    });
    it("uses the first value of an array param", () => {
        expect(blogFilters({ sort: ["top", "new"], tag: ["frontend", "backend"], q: ["react", "vue"] })).toEqual({ tag: "frontend", sort: "top", q: "react" });
    });
});

describe("blogHref", () => {
    it("keeps only non-default params in order q, tag, sort", () => {
        expect(blogHref({ tag: "js", sort: "new", q: null })).toBe("/blog?tag=js");
        expect(blogHref({ tag: "js", sort: "top", q: "a b" })).toBe("/blog?q=a+b&tag=js&sort=top");
        expect(blogHref({})).toBe("/blog");
    });
});

describe("likePattern", () => {
    it("escapes LIKE wildcards", () => {
        expect(likePattern("100%_a\\")).toBe("%100\\%\\_a\\\\%");
    });
});
