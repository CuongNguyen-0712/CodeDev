// Translation tables from migration 032 (spec 6.3): composite keys, locale / status checks,
// cascade from the source rows, and the unaccent extension used by localized search.
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `tr${crypto.randomBytes(4).toString("hex")}`;

describe.skipIf(!hasDb)("translation tables (PostgreSQL)", () => {
    let sql, courseId, moduleId, lessonId, categoryId;
    const count = async (table, where, id) => Number((await sql(`SELECT count(*) AS n FROM ${table} WHERE ${where} = $1`, [id])).rows[0].n);

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        courseId = (await sql(
            `INSERT INTO catalog.course (title, concept, description, instructor, public_id, publish_status)
             VALUES ($1::text, 'c', 'd', 'i', $1::text, 'draft') RETURNING id::text AS id`, [TAG]
        )).rows[0].id;
        moduleId = (await sql(`INSERT INTO course.module (course_id, title, order_index) VALUES ($1, 'm', 1) RETURNING id::text AS id`, [courseId])).rows[0].id;
        lessonId = (await sql(`INSERT INTO course.lesson (module_id, title, order_index) VALUES ($1, 'l', 1) RETURNING id::text AS id`, [moduleId])).rows[0].id;
        categoryId = (await sql(`INSERT INTO catalog.category (name) VALUES ($1) RETURNING id`, [TAG])).rows[0].id;
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM catalog.course WHERE id = $1`, [courseId]);
        await sql(`DELETE FROM catalog.category WHERE id = $1`, [categoryId]);
    });

    it("has the four tables with composite primary keys", async () => {
        const rows = (await sql(
            `SELECT tc.table_schema || '.' || tc.table_name AS t, array_agg(k.column_name::text ORDER BY k.ordinal_position) AS cols
             FROM information_schema.table_constraints tc
             JOIN information_schema.key_column_usage k USING (constraint_schema, constraint_name)
             WHERE tc.constraint_type = 'PRIMARY KEY'
               AND tc.table_schema || '.' || tc.table_name IN ('catalog.course_translations', 'course.module_translations', 'course.lesson_translations', 'catalog.category_translations')
             GROUP BY 1 ORDER BY 1`
        )).rows;
        expect(rows).toEqual([
            { t: "catalog.category_translations", cols: ["category_id", "locale"] },
            { t: "catalog.course_translations", cols: ["course_id", "locale"] },
            { t: "course.lesson_translations", cols: ["lesson_id", "locale"] },
            { t: "course.module_translations", cols: ["module_id", "locale"] },
        ]);
    });

    it("rejects locale en and malformed locales", async () => {
        const insert = (locale) => sql(`INSERT INTO catalog.course_translations (course_id, locale, source_hash) VALUES ($1, $2, 'h')`, [courseId, locale]);
        await expect(insert("en")).rejects.toThrow();
        await expect(insert("VI")).rejects.toThrow();
        await expect(sql(`INSERT INTO course.module_translations (module_id, locale, source_hash) VALUES ($1, 'en', 'h')`, [moduleId])).rejects.toThrow();
        await expect(sql(`INSERT INTO course.lesson_translations (lesson_id, locale, source_hash) VALUES ($1, 'en', 'h')`, [lessonId])).rejects.toThrow();
        await expect(sql(`INSERT INTO catalog.category_translations (category_id, locale) VALUES ($1, 'en')`, [categoryId])).rejects.toThrow();
    });

    it("defaults status to draft and rejects other statuses", async () => {
        await sql(`INSERT INTO catalog.course_translations (course_id, locale, source_hash) VALUES ($1, 'vi', 'h')`, [courseId]);
        expect((await sql(`SELECT status FROM catalog.course_translations WHERE course_id = $1`, [courseId])).rows[0].status).toBe("draft");
        for (const status of ["outdated", "reviewed", "archived"]) {
            await expect(sql(`UPDATE catalog.course_translations SET status = $2 WHERE course_id = $1`, [courseId, status])).rejects.toThrow();
        }
        await sql(`UPDATE catalog.course_translations SET status = 'published' WHERE course_id = $1`, [courseId]);
    });

    it("cascades from course (module, lesson) and category", async () => {
        await sql(`INSERT INTO course.module_translations (module_id, locale, title, source_hash) VALUES ($1, 'vi', 'Chương', 'h')`, [moduleId]);
        await sql(`INSERT INTO course.lesson_translations (lesson_id, locale, title, source_hash) VALUES ($1, 'vi', 'Bài', 'h')`, [lessonId]);
        await sql(`INSERT INTO catalog.category_translations (category_id, locale, name) VALUES ($1, 'vi', 'Lập trình')`, [categoryId]);

        await sql(`DELETE FROM catalog.course WHERE id = $1`, [courseId]);
        expect(await count("catalog.course_translations", "course_id", courseId)).toBe(0);
        expect(await count("course.module_translations", "module_id", moduleId)).toBe(0);
        expect(await count("course.lesson_translations", "lesson_id", lessonId)).toBe(0);

        await sql(`DELETE FROM catalog.category WHERE id = $1`, [categoryId]);
        expect(await count("catalog.category_translations", "category_id", categoryId)).toBe(0);
    });

    it("has unaccent", async () => {
        expect((await sql(`SELECT unaccent('Lập trình') AS v`)).rows[0].v).toBe("Lap trinh");
    });
});
