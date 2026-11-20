import { describe, expect, it } from "vitest";

import { readiness } from "@/lib/blog/readiness.mjs";

const words = (n) => Array(n).fill("word").join(" ");
const full = {
    title: "A title of exactly 25 ch.",
    tags: ["js"],
    coverUrl: "https://x.test/c.png",
    body: `## One\n\n## Two\n\n\`\`\`js\nlet a = 1;\n\`\`\`\n\n${words(300)}`,
};
const check = (r, id) => r.checks.find((c) => c.id === id);

describe("readiness", () => {
    it("scores 10 for empty input: only codeLang passes", () => {
        const r = readiness({ title: "", tags: [], body: "", coverUrl: null });
        expect(r.score).toBe(10);
        expect(r.checks.filter((c) => c.passed).map((c) => c.id)).toEqual(["codeLang"]);
    });

    it("scores 100 for a full post", () => {
        expect(readiness(full).score).toBe(100);
    });

    it("counts a body image as the cover", () => {
        const r = readiness({ ...full, coverUrl: null, body: `${full.body}\n\n![a](https://x.test/i.png)` });
        expect(check(r, "image").passed).toBe(true);
    });

    it("flags fences without a language", () => {
        const r = readiness({ ...full, body: `${full.body}\n\n\`\`\`\nx\n\`\`\`` });
        expect(check(r, "codeLang")).toMatchObject({ passed: false, missing: 1 });
    });

    it("needs a 20-100 char title", () => {
        expect(check(readiness({ ...full, title: "x".repeat(19) }), "title").passed).toBe(false);
        expect(check(readiness({ ...full, title: "x".repeat(20) }), "title").passed).toBe(true);
        expect(check(readiness({ ...full, title: "x".repeat(100) }), "title").passed).toBe(true);
        expect(check(readiness({ ...full, title: "x".repeat(101) }), "title").passed).toBe(false);
    });
});
