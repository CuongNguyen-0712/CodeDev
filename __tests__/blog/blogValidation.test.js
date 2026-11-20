import { describe, expect, it } from "vitest";

import { adminBlogActionSchema, commitInputSchema, draftInputSchema, postInputSchema, postPatchSchema } from "@/lib/validation/blog";

const base = { title: "Hello", tags: ["frontend"], body: "text" };

describe("adminBlogActionSchema", () => {
    it.each(["reject", "hide"])("requires a reason for %s", (action) => {
        expect(adminBlogActionSchema.safeParse({ action }).success).toBe(false);
        expect(adminBlogActionSchema.safeParse({ action, reason: "spam content" }).success).toBe(true);
    });
    it.each(["approve", "show"])("allows %s without a reason", (action) => {
        expect(adminBlogActionSchema.safeParse({ action }).success).toBe(true);
    });
});

describe("postPatchSchema", () => {
    it("bounds appealReason to 10..500", () => {
        expect(postPatchSchema.safeParse({ ...base, appealReason: "x".repeat(9) }).success).toBe(false);
        expect(postPatchSchema.safeParse({ ...base, appealReason: "x".repeat(10) }).success).toBe(true);
        expect(postPatchSchema.safeParse({ ...base, appealReason: "x".repeat(500) }).success).toBe(true);
        expect(postPatchSchema.safeParse({ ...base, appealReason: "x".repeat(501) }).success).toBe(false);
    });
});

describe("postInputSchema", () => {
    it("normalizes and dedupes tags before validating", () => {
        expect(postInputSchema.parse({ ...base, tags: [" Frontend ", "frontend", "AI-ML"] }).tags).toEqual(["frontend", "ai-ml"]);
    });
    it("accepts only the 12 majors", () => {
        for (const tag of ["js", "react", "c#", "a".repeat(31), "-"]) expect(postInputSchema.safeParse({ ...base, tags: [tag] }).success).toBe(false);
        expect(postInputSchema.safeParse({ ...base, tags: ["frontend", "career"] }).success).toBe(true);
    });
    it("rejects no tags, also after normalizing", () => {
        expect(postInputSchema.safeParse({ ...base, tags: [] }).error?.issues[0].message).toBe("Add at least one tag");
        expect(postInputSchema.safeParse({ ...base, tags: ["  "] }).success).toBe(false);
    });
    it("accepts 3 majors, rejects 4", () => {
        expect(postInputSchema.safeParse({ ...base, tags: ["frontend", "backend", "mobile"] }).success).toBe(true);
        expect(postInputSchema.safeParse({ ...base, tags: ["frontend", "backend", "mobile", "devops"] }).success).toBe(false);
    });
    it("rejects a 2-character title", () => expect(postInputSchema.safeParse({ ...base, title: "ab" }).success).toBe(false));
    it("accepts a cover URL or null, rejects other strings, defaults to null", () => {
        expect(postInputSchema.parse({ ...base, coverUrl: "https://res.cloudinary.com/x/a.png" }).coverUrl).toBe("https://res.cloudinary.com/x/a.png");
        expect(postInputSchema.parse({ ...base, coverUrl: null }).coverUrl).toBeNull();
        expect(postInputSchema.safeParse({ ...base, coverUrl: "not a url" }).success).toBe(false);
        expect(postInputSchema.parse(base).coverUrl).toBeNull();
    });
    it("defaults submit to false", () => expect(postInputSchema.parse(base).submit).toBe(false));
});

describe("draftInputSchema", () => {
    it("accepts an empty draft", () => expect(draftInputSchema.parse({ title: "", body: "", tags: [] })).toMatchObject({ title: "", body: "", tags: [], coverUrl: null }));
    it("rejects 4 tags", () => expect(draftInputSchema.safeParse({ title: "", body: "", tags: ["frontend", "backend", "devops", "mobile"] }).success).toBe(false));
    it("rejects an unknown tag", () => expect(draftInputSchema.safeParse({ title: "", body: "", tags: ["nope"] }).success).toBe(false));
});

describe("commitInputSchema", () => {
    it("accepts submit with scheduleAt", () => expect(commitInputSchema.safeParse({ submit: true, scheduleAt: "2026-12-01T10:00:00Z" }).success).toBe(true));
    it("rejects a short appealReason", () => expect(commitInputSchema.safeParse({ submit: true, appealReason: "short" }).success).toBe(false));
    it("rejects a bad scheduleAt", () => expect(commitInputSchema.safeParse({ submit: true, scheduleAt: "tomorrow" }).success).toBe(false));
});
