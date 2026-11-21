import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { categoryTranslationSql, isExistingLesson, lessonDocFiles, loadCategoryTranslations, loadTranslations, translationSql } from "../../content/tools/translations.mjs";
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

    describe("translated lesson bodies", () => {
        const withFolder = { ...course, modules: [{ ...course.modules[0], lessons: [{ ...course.modules[0].lessons[0], folder: "01-one" }] }] };
        const dir = make("bodies", {});
        fs.mkdirSync(path.join(dir, "01-one"));
        fs.writeFileSync(path.join(dir, "01-one", "lesson.vi.mjs"), "export default () => ({});");
        const lessonSql = (d) => translationSql(withFolder, [{ locale: "vi", data: vi }], d).find((q) => q.includes("lesson_translations"));

        it("writes content_source in INSERT and DO UPDATE when lesson.vi.mjs exists, never status", () => {
            const q = lessonSql(dir);
            expect(q).toMatch(/lesson_translations \(lesson_id, locale, title, content_source, source_hash\)/);
            expect(q).toContain("'les-1-vi'");
            expect(q.split("DO UPDATE SET")[1]).toContain("content_source = EXCLUDED.content_source");
            expect(q).not.toMatch(/status/);
        });

        it("throws when lesson.vi.mjs exists but the lesson is not in course.vi.json", () => {
            const noEntry = { ...vi, modules: [{ orderIndex: 1, title: "Chương một", lessons: [] }] };
            expect(() => translationSql(withFolder, [{ locale: "vi", data: noEntry }], dir)).toThrow(/01-one\/lesson\.vi\.mjs.*les-1.*course\.vi\.json/);
        });

        it("existing lesson: content_source for its translation, nothing touching course.lesson", () => {
            const exCourse = { ...withFolder, modules: [{ ...withFolder.modules[0], lessons: [{ ...withFolder.modules[0].lessons[0], existing: true }] }] };
            const all = translationSql(exCourse, [{ locale: "vi", data: vi }], dir).join("\n");
            expect(all).toContain("'les-1-vi'");
            expect(all).not.toMatch(/(INSERT INTO|UPDATE|DELETE FROM) course.lesson(?!_)/);
        });

        it("omits content_source for a lesson without the file", () => {
            const bare = make("bare", {});
            fs.mkdirSync(path.join(bare, "01-one"));
            expect(lessonSql(bare)).not.toContain("content_source,");
            expect(lessonSql(bare)).not.toContain("EXCLUDED.content_source");
        });
    });
});

describe("lessonDocFiles", () => {
    it("lists the base file first, then locale files, only those present", () => {
        const d = fs.mkdtempSync(path.join(root, "docs-"));
        fs.writeFileSync(path.join(d, "lesson.vi.mjs"), "");
        for (const f of ["lesson.payload.vi.json", "lesson.payload.json", "lesson.sanity.json", "lesson.sanity.vi.json", "lesson.source.mjs"]) fs.writeFileSync(path.join(d, f), "{}");
        expect(lessonDocFiles(d, "payload")).toEqual(["lesson.payload.json", "lesson.payload.vi.json"]);
        expect(lessonDocFiles(d, "sanity")).toEqual(["lesson.sanity.json", "lesson.sanity.vi.json"]);
        expect(lessonDocFiles(fs.mkdtempSync(path.join(root, "empty-")), "sanity")).toEqual([]);
        fs.rmSync(path.join(d, "lesson.vi.mjs"));
        expect(lessonDocFiles(d, "sanity")).toEqual(["lesson.sanity.json"]);
    });
});

describe("existing lessons push only translated documents", () => {
    it("lessonDocFiles translatedOnly drops the English document; isExistingLesson reads the parent course.json", () => {
        const c = path.join(root, "ex-course");
        fs.mkdirSync(path.join(c, "01-a"), { recursive: true });
        fs.mkdirSync(path.join(c, "02-b"));
        fs.writeFileSync(path.join(c, "course.json"), JSON.stringify({ modules: [{ lessons: [{ folder: "01-a", existing: true }, { folder: "02-b" }] }] }));
        for (const d of ["01-a", "02-b"]) {
            fs.writeFileSync(path.join(c, d, "lesson.vi.mjs"), "");
            for (const f of ["lesson.payload.json", "lesson.payload.vi.json"]) fs.writeFileSync(path.join(c, d, f), "{}");
        }
        expect(isExistingLesson(path.join(c, "01-a"))).toBe(true);
        expect(isExistingLesson(path.join(c, "02-b"))).toBe(false);
        expect(lessonDocFiles(path.join(c, "01-a"), "payload", { translatedOnly: true })).toEqual(["lesson.payload.vi.json"]);
        expect(lessonDocFiles(path.join(c, "02-b"), "payload")).toEqual(["lesson.payload.json", "lesson.payload.vi.json"]);
    });
});

describe("category translations", () => {
    const cats = [{ locale: "vi", data: { "Backend Development": { name: "Phát triển backend", description: "Máy chủ 'và' API" }, DevOps: { name: "DevOps" } } }];
    const inCourse = { publicId: "a", category: "Backend Development" };

    it("loadCategoryTranslations reads content/categories.<locale>.json, skipping en and missing files", () => {
        const dir = path.join(root, "cats");
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, "categories.vi.json"), JSON.stringify(cats[0].data));
        fs.writeFileSync(path.join(dir, "categories.en.json"), "{}");
        expect(loadCategoryTranslations(dir)).toEqual(cats.slice(0, 1));
        expect(loadCategoryTranslations(path.join(root, "nope"))).toEqual([]);
    });

    it("emits exactly one upsert with the file values, escaped", () => {
        const sql = categoryTranslationSql(inCourse, cats);
        expect(sql).toHaveLength(1);
        expect(sql[0]).toContain("INSERT INTO catalog.category_translations (category_id, locale, name, description)");
        expect(sql[0]).toContain("SELECT id, 'vi', 'Phát triển backend', 'Máy chủ ''và'' API'");
        expect(sql[0]).toContain("FROM catalog.category WHERE name = 'Backend Development'");
        expect(sql[0]).toContain("ON CONFLICT (category_id, locale) DO UPDATE SET name = COALESCE(EXCLUDED.name, catalog.category_translations.name), description = COALESCE(EXCLUDED.description, catalog.category_translations.description), updated_at = now();");
    });

    it("a missing description is NULL", () => {
        expect(categoryTranslationSql({ category: "DevOps" }, cats)[0]).toContain("'vi', 'DevOps', NULL");
    });

    it("two courses of one category get identical statements", () => {
        expect(categoryTranslationSql({ publicId: "b", category: "Backend Development" }, cats)).toEqual(categoryTranslationSql(inCourse, cats));
    });

    it("every category used by a course has a vi entry", () => {
        const coursesDir = path.resolve(__dirname, "../../content/courses");
        const file = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../content/categories.vi.json"), "utf8"));
        const used = fs.readdirSync(coursesDir).map((d) => path.join(coursesDir, d, "course.json")).filter((f) => fs.existsSync(f)).map((f) => JSON.parse(fs.readFileSync(f, "utf8")).category).filter(Boolean);
        expect(used.filter((c) => !Object.hasOwn(file, c))).toEqual([]);
    });

    it("a category not in the file emits nothing", () => {
        expect(categoryTranslationSql({ category: "Unknown" }, cats)).toEqual([]);
        expect(categoryTranslationSql({}, cats)).toEqual([]);
    });
});
