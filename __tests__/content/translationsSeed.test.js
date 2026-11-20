import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { loadTranslations, translationSql } from "../../content/tools/translations.mjs";
import { sourceHashSql } from "../../lib/localization/hash.utils.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "translations-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const course = {
    publicId: "demo",
    title: "Demo",
    concept: "Concept",
    description: "Description",
    modules: [{ orderIndex: 1, title: "Mod one", lessons: [{ sanityId: "les-1", orderIndex: 1, title: "Lesson one" }] }],
};
const make = (name, files) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "course.json"), JSON.stringify(course));
    for (const [file, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
    return dir;
};
const vi = {
    title: "Bản demo",
    concept: "Khái niệm 'quan trọng'",
    modules: [{ orderIndex: 1, title: "Chương một", lessons: [{ sanityId: "les-1", title: "Bài một" }] }],
};

describe("loadTranslations", () => {
    it("reads course.<locale>.json and ignores course.local.json and en", () => {
        const dir = make("ok", { "course.vi.json": vi, "course.local.json": { image: "x" }, "course.en.json": vi });
        expect(loadTranslations(dir)).toEqual([{ locale: "vi", data: vi }]);
    });

    it("returns nothing without a translation file", () => {
        expect(loadTranslations(make("none", { "course.local.json": { image: "x" } }))).toEqual([]);
    });

    it("rejects an unknown orderIndex", () => {
        const dir = make("badmod", { "course.vi.json": { modules: [{ orderIndex: 9, title: "x" }] } });
        expect(() => loadTranslations(dir)).toThrow(/course\.vi\.json.*orderIndex 9/);
    });

    it("rejects modules without orderIndex and lessons without sanityId", () => {
        expect(() => loadTranslations(make("noidx", { "course.vi.json": { modules: [{ title: "x" }] } }))).toThrow(/orderIndex/);
        expect(() => loadTranslations(make("nosid", { "course.vi.json": { modules: [{ orderIndex: 1, lessons: [{ title: "x" }] }] } }))).toThrow(/sanityId/);
    });

    it("rejects an unknown sanityId", () => {
        const dir = make("badles", { "course.vi.json": { modules: [{ orderIndex: 1, lessons: [{ sanityId: "nope", title: "x" }] }] } });
        expect(() => loadTranslations(dir)).toThrow(/course\.vi\.json.*sanityId nope/);
    });
});

describe("translationSql", () => {
    it("emits nothing without translations", () => {
        expect(translationSql(course, [])).toEqual([]);
    });

    const sql = translationSql(course, [{ locale: "vi", data: vi }]).join("\n");

    it("upserts the course row: draft only on insert, status untouched on conflict", () => {
        expect(sql).toContain("INSERT INTO catalog.course_translations");
        expect(sql).toContain("'draft'");
        expect(sql).toContain(sourceHashSql("c.title", "c.concept", "c.description"));
        expect(sql).toContain("'Khái niệm ''quan trọng'''");
        const update = sql.split("ON CONFLICT (course_id, locale) DO UPDATE SET")[1].split(";")[0];
        expect(update).not.toMatch(/status/);
        expect(update).not.toMatch(/translated_by/);
        expect(sql).toMatch(/description[^;]*NULL/s);
    });

    it("matches modules by order_index and lessons by content_source; skips content_source column", () => {
        expect(sql).toContain("INSERT INTO course.module_translations");
        expect(sql).toContain("order_index = 1");
        expect(sql).toContain(sourceHashSql("m.title"));
        expect(sql).toContain("INSERT INTO course.lesson_translations");
        expect(sql).toContain("content_source = 'les-1'");
        expect(sql).toContain(sourceHashSql("l.title"));
        expect(sql).toMatch(/module_id IN \(SELECT id FROM course\.module WHERE course_id/);
        expect(sql).not.toMatch(/lesson_translations \([^)]*content_source/);
    });
});
