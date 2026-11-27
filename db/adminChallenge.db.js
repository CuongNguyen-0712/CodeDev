import { sql } from "@/lib/db";
import { escapeLike } from "@/db/adminAudit.db";

/** Challenges for the admin (docs/admin-panel-plan.md 04), published or not, one course or all. */
export const adminChallengeDb = {
    // shortcut: ILIKE title scan over all challenges (~700 rows); add an index when the table passes ~100k.
    // One course: curriculum order, no paging (a course has tens of challenges). All courses: keyset on (course_id, id).
    list: async ({ coursePublicId, type, status, difficulty, q, cursor, limit }) => sql(
        `SELECT ch.public_id AS id, ch.title, ch.type, ch.difficulty::text AS difficulty, ch.status::text AS status,
                ch.is_published, ch.points, l.title AS lesson_title, m.title AS module_title,
                c.public_id AS course_id, c.title AS course_title, ch.course_id::text AS cursor_course, ch.id::text AS cursor_id
         FROM challenge.challenges ch
         JOIN catalog.course c ON c.id = ch.course_id
         LEFT JOIN course.lesson l ON l.id = ch.lesson_id
         LEFT JOIN course.module m ON m.id = l.module_id
         WHERE ch.is_deleted IS NOT TRUE
           AND ($1::text IS NULL OR c.public_id = $1)
           AND ($2::text IS NULL OR ch.type = $2)
           AND ($3::text IS NULL OR ch.status::text = $3)
           AND ($4::text IS NULL OR ch.difficulty::text = $4)
           AND ($5::text IS NULL OR ch.title ILIKE '%' || $5 || '%' ESCAPE '\' OR ch.public_id = $9)
           AND ($6::bigint IS NULL OR (ch.course_id, ch.id) > ($6::bigint, $7::bigint))
         ORDER BY ${coursePublicId ? "m.order_index NULLS LAST, l.order_index NULLS LAST, ch.id" : "ch.course_id, ch.id"}
         LIMIT $8`,
        [coursePublicId ?? null, type ?? null, status ?? null, difficulty ?? null, q ? escapeLike(q) : null, cursor?.course ?? null, cursor?.id ?? null, coursePublicId ? null : limit, q || null]
    ),

    testCases: async ({ challengePublicId }) => (await sql(
        `SELECT t.id::text AS id, t.name, t.input_data AS input, t.expected_output AS expected, t.score::float AS score,
                t.is_sample AS sample, t.is_hidden AS hidden
         FROM challenge.challenge_test_cases t JOIN challenge.challenges ch ON ch.id = t.challenge_id
         WHERE ch.public_id = $1 AND ch.is_deleted IS NOT TRUE ORDER BY t.sort_order, t.id`,
        [challengePublicId]
    )).rows,

    exists: async ({ challengePublicId }) => (await sql(
        `SELECT 1 FROM challenge.challenges WHERE public_id = $1 AND is_deleted IS NOT TRUE`, [challengePublicId]
    )).rowCount > 0,

    lock: async (client, challengeId) => (await client.query(
        `SELECT id, public_id, title, status::text AS status, is_published, points
         FROM challenge.challenges WHERE public_id = $1 AND is_deleted IS NOT TRUE FOR UPDATE`,
        [challengeId]
    )).rows[0] || null,

    update: async (client, { id, status, isPublished, points }) => client.query(
        `UPDATE challenge.challenges
         SET status = COALESCE($2::public.status_challenge, status),
             is_published = COALESCE($3, is_published),
             points = COALESCE($4, points),
             updated_at = now()
         WHERE id = $1`,
        [id, status ?? null, isPublished ?? null, points ?? null]
    ),
};
