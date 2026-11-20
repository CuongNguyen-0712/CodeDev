import { describe, expect, it } from "vitest";

import { MAJORS, MAJOR_SLUGS, majorClass, majorDot, majorTopics, toggleMajor } from "@/lib/blog/majors.mjs";

const ORDER = ["frontend", "backend", "mobile", "devops", "cloud", "database", "ai-ml", "data", "security", "testing", "algorithms", "career"];

describe("MAJORS", () => {
    it("are the 12 slugs in display order", () => {
        expect(MAJOR_SLUGS).toEqual(ORDER);
        expect(MAJORS.map((major) => major.slug)).toEqual(ORDER);
    });

    it("each has a tinted badge with a dark pair, in its own hue, never red", () => {
        const hues = MAJORS.map(({ slug }) => {
            const badge = majorClass(slug);
            const hue = badge.match(/^bg-([a-z]+)-100 /)?.[1];
            expect(badge).toBe(`bg-${hue}-100 text-${hue}-800 dark:bg-${hue}-950 dark:text-${hue}-300`);
            expect(majorDot(slug)).toBe(`bg-${hue}-500`);
            return hue;
        });
        expect(new Set(hues).size).toBe(12);
        expect(hues).not.toContain("red");
    });

    it("an unknown slug gets the neutral badge", () => {
        expect(majorClass("js")).toBe("bg-muted text-muted-foreground");
        expect(majorDot("js")).toBe("bg-muted-foreground");
    });
});

describe("majorTopics", () => {
    it("lists every major in order with its count, 0 when it has none; other tags drop", () => {
        const topics = majorTopics([{ tag: "database", posts: 4 }, { tag: "js", posts: 9 }, { tag: "frontend", posts: 1 }]);
        expect(topics.map((topic) => topic.name)).toEqual(ORDER);
        expect(topics[0]).toEqual({ name: "frontend", posts: 1 });
        expect(topics[5]).toEqual({ name: "database", posts: 4 });
        expect(topics[11]).toEqual({ name: "career", posts: 0 });
    });
});

describe("toggleMajor", () => {
    // The first pick stays first: it is the post's main topic.
    it("adds in the order picked and removes a selected major", () => {
        expect(toggleMajor(["database"], "frontend", 3)).toEqual(["database", "frontend"]);
        expect(toggleMajor(["frontend", "database"], "frontend", 3)).toEqual(["database"]);
    });
    it("does not add past the maximum, but still removes", () => {
        const full = ["frontend", "backend", "mobile"];
        expect(toggleMajor(full, "cloud", 3)).toBe(full);
        expect(toggleMajor(full, "backend", 3)).toEqual(["frontend", "mobile"]);
    });
    it("ignores a slug that is not a major", () => expect(toggleMajor([], "js", 3)).toEqual([]));
});
