// Locale-aware course reads (spec 6.3): published translations only, per-field fallback to English,
// keyset pages ordered by the translated title, accent-insensitive search, and an untouched
// English path (no translation JOIN at all).
import crypto from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Pass-through spy: every query still runs, the test reads the SQL text that was sent.
vi.mock("@/lib/db", async (importOriginal) => {
    const real = await importOriginal();
    return { ...real, sql: vi.fn(real.sql) };
});

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `cr${crypto.randomBytes(4).toString("hex")}`;

describe.skipIf(!hasDb)("locale-aware course reads (PostgreSQL)", () => {
    let sql, courseDb, userDb, onboardingDb, generateSonyflake, categoryId, user;
    const courses = {};
    const lessons = {};
    const userIds = [];
    const one = async (text, params) => (await sql(text, params)).rows[0];
    const sentSql = () => sql.mock.calls.map(([text]) => text);

    async function makeCourse(key, title, translation) {
        const course = await one(
            `INSERT INTO catalog.course (title, concept, description, instructor, public_id, language_id, category_id, level, access_model, publish_status)
             VALUES ($1, 'Concept EN', 'Description EN', 'Test Instructor', $2, (SELECT MIN(id) FROM catalog.language), $3, 'beginner', 'free', 'published')
             RETURNING id::text AS id, public_id`,
            [title, `${TAG}-${key}`, categoryId]
        );
        if (translation) {
            await sql(
                `INSERT INTO catalog.course_translations (course_id, locale, title, concept, description, status, source_hash)
                 VALUES ($1, 'vi', $2, $3, $4, $5, 'h')`,
                [course.id, translation.title, translation.concept ?? null, translation.description ?? null, translation.status]
            );
        }
        courses[key] = course;
        return course;
    }

    async function addModule(course, { title, viTitle }, lessonRows) {
        const moduleId = (await one(`INSERT INTO course.module (course_id, title, order_index) VALUES ($1, $2, 1) RETURNING id::text AS id`, [course.id, title])).id;
        await sql(`INSERT INTO course.module_translations (module_id, locale, title, source_hash) VALUES ($1, 'vi', $2, 'h')`, [moduleId, viTitle]);
        for (const [index, lesson] of lessonRows.entries()) {
            const lessonId = (await one(
                `INSERT INTO course.lesson (module_id, title, order_index, content_type, content_source) VALUES ($1, $2, $3, 'sanity', $4) RETURNING id::text AS id`,
                [moduleId, lesson.title, index + 1, lesson.source]
            )).id;
            await sql(
                `INSERT INTO course.lesson_translations (lesson_id, locale, title, content_source, source_hash) VALUES ($1, 'vi', $2, $3, 'h')`,
                [lessonId, lesson.viTitle, lesson.viSource]
            );
            lessons[lesson.key] = lessonId;
        }
    }

    const list = (options) => courseDb.getCourseList({ categoryIds: [Number(categoryId)], ...options });

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ courseDb } = await import("@/db/course.db"));
        ({ userDb } = await import("@/db/user.db"));
        ({ onboardingDb } = await import("@/db/onboarding.db"));
        ({ generateSonyflake } = await import("@/lib/sonyflake"));

        categoryId = String((await one(`INSERT INTO catalog.category (name) VALUES ($1) RETURNING id`, [`Category ${TAG}`])).id);
        await sql(`INSERT INTO catalog.category_translations (category_id, locale, name) VALUES ($1, 'vi', $2)`, [categoryId, `Danh mục ${TAG}`]);

        // Translated course: title translated, concept empty and description NULL (fall back to English).
        const published = await makeCourse("published", `${TAG} programming`, { title: `Lập trình ${TAG}`, concept: "", description: null, status: "published" });
        await addModule(published, { title: "Module One", viTitle: "Chương một" }, [
            { key: "p1", title: "Lesson One", viTitle: "Bài một", source: `${TAG}-en-1`, viSource: `${TAG}-vi-1` },
            { key: "p2", title: "Lesson Two", viTitle: "", source: `${TAG}-en-2`, viSource: null },
        ]);
        // Draft course translation: its module / lesson rows must not leak either.
        const draft = await makeCourse("draft", `${TAG} f`, { title: `${TAG} 0`, status: "draft" });
        await addModule(draft, { title: "Draft Module", viTitle: "Chương nháp" }, [
            { key: "d1", title: "Draft Lesson", viTitle: "Bài nháp", source: `${TAG}-en-d`, viSource: `${TAG}-vi-d` },
        ]);
        await makeCourse("none", `${TAG} cc`);
        // English order a < b < c; translated order d (b, c tie) < e: the cursor must use the translated title.
        await makeCourse("a", `${TAG} a`, { title: `${TAG} e`, status: "published" });
        await makeCourse("b", `${TAG} b`, { title: `${TAG} d`, status: "published" });
        await makeCourse("c", `${TAG} c`, { title: `${TAG} d`, status: "published" });
        await makeCourse("empty", `${TAG} g`, { title: "", status: "published" });
        // Prerequisites of the translated course: one with a published translation, one with a draft.
        await sql(`INSERT INTO catalog.course_prerequisite (course_id, prerequisite_course_id) VALUES ($1, $2), ($1, $3)`,
            [published.id, courses.a.id, draft.id]);

        const id = String(generateSonyflake());
        user = { id, publicId: `${TAG}_learner` };
        await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $2, $3)`, [id, user.publicId, `${user.publicId}@test.invalid`]);
        await sql(`INSERT INTO profile.info (user_id, surname, name) VALUES ($1, 'Test', 'Learner')`, [id]);
        userIds.push(id);
        await courseDb.postRegister({ userId: user.publicId, courseId: published.public_id });
        await courseDb.postRegister({ userId: user.publicId, courseId: draft.public_id });
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM identity.users WHERE id = ANY($1::bigint[])`, [userIds]);
        await sql(`DELETE FROM catalog.course WHERE public_id LIKE $1`, [`${TAG}-%`]);
        if (categoryId) await sql(`DELETE FROM catalog.category WHERE id = $1`, [categoryId]);
    });

    beforeEach(() => {
        sql.mockClear();
    });

    describe("course details", () => {
        const details = async (key, locale) => (await courseDb.getCourseDetails({ courseId: courses[key].public_id, locale })).rows[0];
        const syllabus = (row) => row.modules.map((m) => `${m.title}: ${m.lessons.map((l) => l.title).join(", ")}`);

        it("reads a published translation, falling back to English per empty or NULL field", async () => {
            const row = await details("published", "vi");
            expect(row).toMatchObject({
                title: `Lập trình ${TAG}`,
                concept: "Concept EN",
                description: "Description EN",
                category_name: `Danh mục ${TAG}`,
                is_translated: true,
            });
            expect(syllabus(row)).toEqual(["Chương một: Bài một, Lesson Two"]);
            expect(row.prerequisites.map((p) => p.title).sort()).toEqual([`${TAG} e`, `${TAG} f`]);
        });

        it("never leaks a draft translation (course, module or lesson)", async () => {
            const row = await details("draft", "vi");
            expect(row).toMatchObject({ title: `${TAG} f`, is_translated: false });
            expect(syllabus(row)).toEqual(["Draft Module: Draft Lesson"]);
        });

        it("flags a course without a translation", async () => {
            expect(await details("none", "vi")).toMatchObject({ title: `${TAG} cc`, is_translated: false });
        });

        it("serves English with no translation JOIN by default", async () => {
            const row = await details("published");
            expect(row).toMatchObject({ title: `${TAG} programming`, category_name: `Category ${TAG}`, is_translated: false });
            expect(syllabus(row)).toEqual(["Module One: Lesson One, Lesson Two"]);
            expect(row.prerequisites.map((p) => p.title).sort()).toEqual([`${TAG} a`, `${TAG} f`]);
            expect(sentSql().join("\n")).not.toContain("_translations");
        });
    });

    describe("course list", () => {
        const titles = (rows) => rows.map((r) => r.title);

        it("shows translated titles and category names, English for draft and empty translations", async () => {
            const rows = (await list({ locale: "vi", limit: 50 })).rows;
            const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
            expect(byId[courses.published.public_id]).toMatchObject({ title: `Lập trình ${TAG}`, category_name: `Danh mục ${TAG}` });
            expect(byId[courses.draft.public_id].title).toBe(`${TAG} f`);
            expect(byId[courses.empty.public_id].title).toBe(`${TAG} g`);
        });

        it("walks pages sorted by translated title with no duplicates and no gaps", async () => {
            const all = (await list({ locale: "vi", sort: "title", limit: 50 })).rows;
            expect(all).toHaveLength(7);
            expect(titles(all).filter((t) => t.startsWith(TAG))).toEqual([
                `${TAG} cc`, `${TAG} d`, `${TAG} d`, `${TAG} e`, `${TAG} f`, `${TAG} g`,
            ]);

            const seen = [];
            let lastId = null;
            for (let page = 0; page < 10; page++) {
                const rows = (await list({ locale: "vi", sort: "title", limit: 2, lastId })).rows;
                seen.push(...rows.slice(0, 2).map((r) => r.id));
                if (rows.length <= 2) break;
                lastId = rows[1].id;
            }
            expect(seen).toEqual(all.map((r) => r.id));
        });

        it("finds a translated title typed without accents", async () => {
            const ids = async (locale) => (await list({ locale, search: "lap trinh" })).rows.map((r) => r.id);
            expect(await ids("vi")).toEqual([courses.published.public_id]);
            expect(await ids("en")).toEqual([]);
        });

        it("keeps the English list query free of translation JOINs", async () => {
            const rows = (await list({ sort: "title", search: TAG, limit: 2, lastId: courses.a.public_id })).rows;
            expect(titles(rows)).toEqual([`${TAG} b`, `${TAG} c`, `${TAG} cc`]);
            expect(sentSql().join("\n")).not.toContain("_translations");
        });
    });

    it("translates category names in the filter options", async () => {
        const category = async (locale) => (await courseDb.getCourseFilterOptions(locale)).rows
            .find((r) => r.kind === "category" && r.id === categoryId);
        expect(await category("vi")).toMatchObject({ name: `Danh mục ${TAG}`, courses: 7 });
        sql.mockClear();
        expect(await category()).toMatchObject({ name: `Category ${TAG}`, courses: 7 });
        expect(sentSql().join("\n")).not.toContain("_translations");
    });

    it("translates recommendation candidates", async () => {
        const find = async (locale, key) => (await onboardingDb.getRecommendationCandidates(locale)).rows.find((r) => r.id === courses[key].public_id);
        expect(await find("vi", "published")).toMatchObject({ title: `Lập trình ${TAG}`, category_name: `Danh mục ${TAG}` });
        expect((await find("vi", "draft")).title).toBe(`${TAG} f`);
        sql.mockClear();
        expect((await find(undefined, "published")).title).toBe(`${TAG} programming`);
        expect(sentSql().join("\n")).not.toContain("_translations");
    });

    it("translates the learner's course progress list", async () => {
        const progress = async (locale, search = "") => (await userDb.getCourseProgress({
            userId: user.publicId, search, levels: [], statuses: [], nextCursor: null, locale,
        })).rows;
        const byId = Object.fromEntries((await progress("vi")).map((r) => [r.id, r]));
        expect(byId[courses.published.public_id]).toMatchObject({ title: `Lập trình ${TAG}`, concept: "Concept EN", category_name: `Danh mục ${TAG}` });
        expect(byId[courses.draft.public_id].title).toBe(`${TAG} f`);
        expect((await progress("vi", "lap trinh")).map((r) => r.id)).toEqual([courses.published.public_id]);

        sql.mockClear();
        expect((await progress(undefined)).find((r) => r.id === courses.published.public_id).title).toBe(`${TAG} programming`);
        expect(sentSql().join("\n")).not.toContain("_translations");
    });

    it("translates the home overview's course titles and category names", async () => {
        const overview = async (locale) => {
            const data = (await userDb.getOverview(user.publicId, locale)).rows[0].data;
            return Object.fromEntries(Object.values(data.courses).flat().map((c) => [c.id, c]));
        };
        const vi = await overview("vi");
        expect(vi[courses.published.public_id]).toMatchObject({ title: `Lập trình ${TAG}`, category_name: `Danh mục ${TAG}` });
        expect(vi[courses.draft.public_id]).toMatchObject({ title: `${TAG} f`, category_name: `Danh mục ${TAG}` });

        sql.mockClear();
        expect((await overview(undefined))[courses.published.public_id]).toMatchObject({ title: `${TAG} programming`, category_name: `Category ${TAG}` });
        expect(sentSql().join("\n")).not.toContain("_translations");
    });

    describe("learning page", () => {
        const player = async (key, locale) => (await userDb.getLearningProgress({ userId: user.publicId, courseId: courses[key].public_id, locale })).rows[0].learning_progress;
        const outline = (progress) => progress.modules.map((m) => `${m.title}: ${m.lessons.map((l) => `${l.title} [${l.content_source}]`).join(", ")}`);

        it("translates module and lesson titles and the lesson body id of a published translation", async () => {
            const progress = await player("published", "vi");
            expect(progress.title).toBe(`Lập trình ${TAG}`);
            expect(outline(progress)).toEqual([`Chương một: Bài một [${TAG}-vi-1], Lesson Two [${TAG}-en-2]`]);
            expect((await courseDb.getLearning({ userId: user.publicId, lessonId: lessons.p1, locale: "vi" })).rows[0])
                .toMatchObject({ lesson_id: lessons.p1, source: `${TAG}-vi-1`, status: "in_progress" });
        });

        it("keeps a draft translation's modules, lessons and body in English", async () => {
            expect(outline(await player("draft", "vi"))).toEqual([`Draft Module: Draft Lesson [${TAG}-en-d]`]);
            expect((await courseDb.getLearning({ userId: user.publicId, lessonId: lessons.d1, locale: "vi" })).rows[0].source).toBe(`${TAG}-en-d`);
        });

        it("keeps the English body of a lesson with no translated content_source", async () => {
            // Lesson two is still locked, so blank the first lesson's translated body for this read.
            await sql(`UPDATE course.lesson_translations SET content_source = NULL WHERE lesson_id = $1 AND locale = 'vi'`, [lessons.p1]);
            try {
                expect((await courseDb.getLearning({ userId: user.publicId, lessonId: lessons.p1, locale: "vi" })).rows[0].source).toBe(`${TAG}-en-1`);
            } finally {
                await sql(`UPDATE course.lesson_translations SET content_source = $2 WHERE lesson_id = $1 AND locale = 'vi'`, [lessons.p1, `${TAG}-vi-1`]);
            }
        });

        it("serves English with no translation JOIN by default", async () => {
            expect(outline(await player("published"))).toEqual([`Module One: Lesson One [${TAG}-en-1], Lesson Two [${TAG}-en-2]`]);
            expect((await courseDb.getLearning({ userId: user.publicId, lessonId: lessons.p1 })).rows[0].source).toBe(`${TAG}-en-1`);
            expect(sentSql().join("\n")).not.toContain("_translations");
        });
    });
});
