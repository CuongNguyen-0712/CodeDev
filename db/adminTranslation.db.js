import { sql } from "@/lib/db";
import { sourceHashSql } from "@/lib/localization/hash.utils";

// The English hash each translation row was seeded from (content/tools/translations.mjs: same columns, same order).
const COURSE_HASH = sourceHashSql("c.title", "c.concept", "c.description");
const MODULE_HASH = sourceHashSql("m.title");
const LESSON_HASH = sourceHashSql("l.title");

/** Course translation status for the admin (spec 6.6). Translation text comes from the content seed only. */
export const adminTranslationDb = {
    /**
     * One row per locale in `locales` (status NULL when the course has no translation there), or none
     * when the course does not exist. `outdated`: a course / module / lesson row whose source_hash
     * differs from the hash of the English text in the database now.
     */
    status: async ({ courseId, locales }) => (await sql(
        `WITH c AS (SELECT id, title, concept, description FROM catalog.course WHERE public_id = $1 AND is_deleted IS NOT TRUE),
              m AS (SELECT m.id, m.title FROM course.module m JOIN c ON m.course_id = c.id WHERE m.is_deleted IS NOT TRUE),
              l AS (SELECT l.id, l.title FROM course.lesson l JOIN m ON l.module_id = m.id WHERE l.is_deleted IS NOT TRUE)
         SELECT loc.locale, ct.status, ct.updated_at,
                (SELECT COUNT(*) FROM m JOIN course.module_translations mt ON mt.module_id = m.id AND mt.locale = loc.locale
                  WHERE NULLIF(mt.title, '') IS NOT NULL)::int AS modules_translated,
                (SELECT COUNT(*) FROM m)::int AS modules_total,
                (SELECT COUNT(*) FROM l JOIN course.lesson_translations lt ON lt.lesson_id = l.id AND lt.locale = loc.locale
                  WHERE NULLIF(lt.title, '') IS NOT NULL)::int AS lessons_translated,
                (SELECT COUNT(*) FROM l)::int AS lessons_total,
                ((ct.course_id IS NOT NULL AND ct.source_hash IS DISTINCT FROM ${COURSE_HASH})
                 OR EXISTS (SELECT 1 FROM m JOIN course.module_translations mt ON mt.module_id = m.id AND mt.locale = loc.locale
                             WHERE mt.source_hash IS DISTINCT FROM ${MODULE_HASH})
                 OR EXISTS (SELECT 1 FROM l JOIN course.lesson_translations lt ON lt.lesson_id = l.id AND lt.locale = loc.locale
                             WHERE lt.source_hash IS DISTINCT FROM ${LESSON_HASH})) AS outdated
         FROM c CROSS JOIN unnest($2::text[]) AS loc(locale)
         LEFT JOIN catalog.course_translations ct ON ct.course_id = c.id AND ct.locale = loc.locale
         ORDER BY loc.locale`,
        [courseId, locales]
    )).rows,

    lock: async (client, { courseId, locale }) => (await client.query(
        `SELECT ct.locale, ct.status, ct.updated_at
         FROM catalog.course_translations ct JOIN catalog.course c ON c.id = ct.course_id
         WHERE c.public_id = $1 AND c.is_deleted IS NOT TRUE AND ct.locale = $2 FOR UPDATE OF ct`,
        [courseId, locale]
    )).rows[0] || null,

    setStatus: async (client, { courseId, locale, status }) => (await client.query(
        `UPDATE catalog.course_translations ct SET status = $3, updated_at = now()
         FROM catalog.course c WHERE c.id = ct.course_id AND c.public_id = $1 AND ct.locale = $2
         RETURNING ct.locale, ct.status, ct.updated_at`,
        [courseId, locale, status]
    )).rows[0],
};
