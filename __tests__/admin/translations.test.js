// Admin translation status (spec 6.6): /api/admin/translations lists each locale's status, counts and
// "outdated" (a stored source_hash that no longer matches the English rows), and publishes / unpublishes
// a course translation; the catalog PATCH stores category names per locale. Permission and
// validation run without a database; the reads and writes run against PostgreSQL on throwaway rows.
import crypto from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let allowed = true;
const del = vi.fn(async () => 1);
const revalidateCoursePage = vi.fn();
const revalidateCatalogStats = vi.fn();

vi.mock("@/lib/session", () => ({ requireAuthSession: async () => ({ user: { id: "admin1" } }) }));
vi.mock("@/lib/requestGuard", () => ({ assertSameOrigin: () => {} }));
vi.mock("@/lib/rateLimit", () => ({
    RateLimiter: { getClientIp: () => "127.0.0.1" },
    rateLimiters: { admin: { limitRequest: async () => ({ allowed: true, headers: {} }) } },
}));
vi.mock("@/lib/authz", async () => {
    const { ApiError } = await import("@/lib/error/apiError");
    return {
        requirePermission: async (_id, needed) => {
            if (!allowed && needed.includes("catalog.update")) throw new ApiError("You do not have permission to do this.", 403);
            return { id: null, needed };
        },
    };
});
vi.mock("@/lib/cache", () => ({ redis: { del: (...keys) => del(...keys) } }));
vi.mock("@/lib/pageCache", () => ({
    revalidateCoursePage: (...a) => revalidateCoursePage(...a),
    revalidateCatalogStats: (...a) => revalidateCatalogStats(...a),
}));

const { GET, POST } = await import("@/app/api/admin/translations/route");
const { PATCH } = await import("@/app/api/admin/catalog/[kind]/[id]/route");
const { cacheKeys } = await import("@/lib/cacheKeys");

const get = (courseId) => GET(new Request(`http://localhost/api/admin/translations?courseId=${encodeURIComponent(courseId)}`));
const post = (body) => POST(new Request("http://localhost/api/admin/translations", { method: "POST", body: JSON.stringify(body) }));
const patch = (kind, id, body) => PATCH(
    new Request(`http://localhost/api/admin/catalog/${kind}/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    { params: Promise.resolve({ kind, id }) }
);
const reason = "integration test";

beforeEach(() => {
    allowed = true;
    del.mockClear();
    revalidateCoursePage.mockClear();
    revalidateCatalogStats.mockClear();
});

describe("/api/admin/translations: permission and input", () => {
    it("is 403 without catalog.update", async () => {
        allowed = false;
        expect((await get("abc")).status).toBe(403);
        expect((await post({ courseId: "abc", locale: "vi", status: "published", reason })).status).toBe(403);
    });

    it("refuses the default locale, an unknown locale and an unknown status (400)", async () => {
        for (const locale of ["en", "xx", "", "VI"]) {
            expect((await post({ courseId: "abc", locale, status: "published", reason })).status).toBe(400);
        }
        expect((await post({ courseId: "abc", locale: "vi", status: "live", reason })).status).toBe(400);
        expect((await post({ courseId: "abc", locale: "vi", status: "published" })).status).toBe(400);
        expect((await get("bad id!")).status).toBe(400);
    });

    it("refuses category translations for an unsupported locale (400)", async () => {
        expect((await patch("category", "1", { translations: { en: { name: "x", description: "" } }, reason })).status).toBe(400);
        expect((await patch("category", "1", { translations: { xx: { name: "x", description: "" } }, reason })).status).toBe(400);
        expect((await patch("category", "1", { translations: {}, reason })).status).toBe(400);
    });

    it("refuses translations on a list other than categories (422, before any read)", async () => {
        expect((await patch("language", "1", { translations: { vi: { name: "x", description: "" } }, reason })).status).toBe(422);
    });
});

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `tr${crypto.randomBytes(4).toString("hex")}`;

describe.skipIf(!hasDb)("translation status (PostgreSQL)", () => {
    let sql, sourceHashSql, course, categoryId, lessonId;
    const one = async (text, params) => (await sql(text, params)).rows[0];

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ sourceHashSql } = await import("@/lib/localization/hash.utils"));
        categoryId = String((await one(`INSERT INTO catalog.category (name) VALUES ($1) RETURNING id`, [`Category ${TAG}`])).id);
        course = await one(
            `INSERT INTO catalog.course (title, concept, description, instructor, public_id, category_id, publish_status)
             VALUES ($1::text, 'Concept EN', 'Description EN', 'Test Instructor', $1::text, $2, 'published') RETURNING id::text AS id, public_id`,
            [TAG, categoryId]
        );
        const moduleId = (await one(`INSERT INTO course.module (course_id, title, order_index) VALUES ($1, 'Module One', 1) RETURNING id::text AS id`, [course.id])).id;
        await sql(`INSERT INTO course.module (course_id, title, order_index) VALUES ($1, 'Module Two', 2)`, [course.id]);
        lessonId = (await one(`INSERT INTO course.lesson (module_id, title, order_index) VALUES ($1, 'Lesson One', 1) RETURNING id::text AS id`, [moduleId])).id;
        await sql(`INSERT INTO course.lesson (module_id, title, order_index) VALUES ($1, 'Lesson Two', 2)`, [moduleId]);

        // Same hash the seed stores (content/tools/translations.mjs).
        await sql(
            `INSERT INTO catalog.course_translations (course_id, locale, title, status, source_hash)
             SELECT c.id, 'vi', 'Khóa học', 'draft', ${sourceHashSql("c.title", "c.concept", "c.description")} FROM catalog.course c WHERE c.id = $1`,
            [course.id]
        );
        await sql(`INSERT INTO course.module_translations (module_id, locale, title, source_hash) SELECT m.id, 'vi', 'Chương một', ${sourceHashSql("m.title")} FROM course.module m WHERE m.id = $1`, [moduleId]);
        await sql(`INSERT INTO course.lesson_translations (lesson_id, locale, title, source_hash) SELECT l.id, 'vi', 'Bài một', ${sourceHashSql("l.title")} FROM course.lesson l WHERE l.id = $1`, [lessonId]);
    });

    afterAll(async () => {
        if (!course) return;
        await sql(`DELETE FROM catalog.course WHERE id = $1`, [course.id]);
        await sql(`DELETE FROM catalog.category WHERE id = $1`, [categoryId]);
    });

    const status = async () => {
        const res = await get(course.public_id);
        expect(res.status).toBe(200);
        return (await res.json()).data.find((row) => row.locale === "vi");
    };

    it("lists counts per locale and is not outdated while the English text is unchanged", async () => {
        expect(await status()).toMatchObject({
            locale: "vi", status: "draft", modules: { translated: 1, total: 2 }, lessons: { translated: 1, total: 2 }, outdated: false,
        });
        expect((await get("no-such-course-xyz")).status).toBe(404);
    });

    it("is outdated once an English lesson title changes, and again fine when it is restored", async () => {
        await sql(`UPDATE course.lesson SET title = 'Lesson One (edited)' WHERE id = $1`, [lessonId]);
        expect((await status()).outdated).toBe(true);
        await sql(`UPDATE course.lesson SET title = 'Lesson One' WHERE id = $1`, [lessonId]);
        expect((await status()).outdated).toBe(false);
        await sql(`UPDATE catalog.course SET description = 'Description EN 2' WHERE id = $1`, [course.id]);
        expect((await status()).outdated).toBe(true);
        await sql(`UPDATE catalog.course SET description = 'Description EN' WHERE id = $1`, [course.id]);
    });

    it("publishes and unpublishes: row updated, every locale's caches dropped, page revalidated, audited", async () => {
        const res = await post({ courseId: course.public_id, locale: "vi", status: "published", reason });
        expect(res.status).toBe(200);
        expect((await res.json()).data).toMatchObject({ locale: "vi", status: "published" });
        expect((await status()).status).toBe("published");

        const keys = del.mock.calls.flat(Infinity);
        for (const key of [...cacheKeys.courseDetailsAllLocales(course.public_id), ...cacheKeys.courseFilterOptionsAllLocales(), ...cacheKeys.recommendationCandidatesAllLocales()]) {
            expect(keys).toContain(key);
        }
        expect(revalidateCoursePage).toHaveBeenCalledWith(course.public_id);
        expect(revalidateCatalogStats).toHaveBeenCalled();

        const audit = await one(
            `SELECT action, reason, before, after FROM identity.audit_log WHERE target_type = 'course' AND target_id = $1 ORDER BY id DESC LIMIT 1`,
            [course.public_id]
        );
        expect(audit).toMatchObject({ action: "course.translation_status", reason, before: { locale: "vi", status: "draft" }, after: { locale: "vi", status: "published" } });

        expect((await post({ courseId: course.public_id, locale: "vi", status: "draft", reason })).status).toBe(200);
        expect((await status()).status).toBe("draft");
    });

    it("is 404 for a course without a translation in that locale", async () => {
        await sql(`DELETE FROM catalog.course_translations WHERE course_id = $1`, [course.id]);
        expect((await post({ courseId: course.public_id, locale: "vi", status: "published", reason })).status).toBe(404);
        expect(await status()).toMatchObject({ locale: "vi", status: null, outdated: false });
    });

    it("stores a category's Vietnamese name and description, blank as NULL, and drops every locale's filter cache", async () => {
        const res = await patch("category", categoryId, { translations: { vi: { name: "  Danh mục  ", description: "Mô tả" } }, reason });
        expect(res.status).toBe(200);
        expect(await one(`SELECT name, description FROM catalog.category_translations WHERE category_id = $1 AND locale = 'vi'`, [categoryId]))
            .toEqual({ name: "Danh mục", description: "Mô tả" });
        const keys = del.mock.calls.flat(Infinity);
        for (const key of [...cacheKeys.courseFilterOptionsAllLocales(), ...cacheKeys.courseDetailsAllLocales(course.public_id)]) expect(keys).toContain(key);

        const { adminCatalogService } = await import("@/services/adminCatalog.service");
        const listed = (await adminCatalogService.list({ kind: "category" })).items.find((item) => item.id === categoryId);
        expect(listed.translations).toEqual({ vi: { name: "Danh mục", description: "Mô tả" } });

        expect((await patch("category", categoryId, { translations: { vi: { name: "", description: " " } }, reason })).status).toBe(200);
        expect(await one(`SELECT name, description FROM catalog.category_translations WHERE category_id = $1 AND locale = 'vi'`, [categoryId]))
            .toEqual({ name: null, description: null });
        expect((await one(`SELECT name FROM catalog.category WHERE id = $1`, [categoryId])).name).toBe(`Category ${TAG}`);
    });
});
