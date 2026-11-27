import { sql } from "@/lib/db";

// shortcut: the key UNION scans learning.register / commerce.entitlement by course (the entitlement index covers it,
// register has none) and sorts the joined rows each page; fine at current volume, index register(course_id) past ~100k rows.
export const adminEnrollmentDb = {
    /**
     * One row per (user, course) that has a register row, an entitlement, or both: a paid course never opened has no
     * register row, a free one has no entitlement. Shows the latest entitlement per pair. `course` / `user` are public ids.
     */
    list: async ({ course, user, cursor, limit }) => {
        const params = [];
        const filter = () => {
            const where = [];
            if (user) { params.push(user); where.push(`user_id = (SELECT id FROM identity.users WHERE public_id = $${params.length})`); }
            if (course) { params.push(course); where.push(`course_id = (SELECT id FROM catalog.course WHERE public_id = $${params.length})`); }
            return where.length ? ` AND ${where.join(" AND ")}` : "";
        };
        const registerFilter = filter();
        const entitlementFilter = filter();
        let keyset = "";
        if (cursor) {
            const [userId, courseId] = cursor.id.split(":");
            params.push(cursor.createdAt, userId, courseId);
            keyset = `WHERE (s.at, k.user_id, k.course_id) < ($${params.length - 2}::timestamptz, $${params.length - 1}::bigint, $${params.length}::bigint)`;
        }
        params.push(limit);
        return (await sql(
            `WITH keys AS (
                 SELECT user_id, course_id FROM learning.register WHERE is_deleted IS NOT TRUE${registerFilter}
                 UNION
                 SELECT user_id, course_id FROM commerce.entitlement WHERE true${entitlementFilter}
             )
             SELECT u.public_id AS user_public_id, u.username, u.email, c.public_id AS course_public_id, c.title AS course_title,
                    r.user_id IS NOT NULL AS has_register, r.status::text AS register_status, r.progress, r.created_at AS register_created_at, r.last_seen,
                    e.public_id AS entitlement_id, e.source, e.status::text AS entitlement_status, e.expires_at,
                    s.at::text AS cursor_at, k.user_id::text || ':' || k.course_id::text AS cursor_id
             FROM keys k
             JOIN identity.users u ON u.id = k.user_id
             JOIN catalog.course c ON c.id = k.course_id
             LEFT JOIN learning.register r ON r.user_id = k.user_id AND r.course_id = k.course_id AND r.is_deleted IS NOT TRUE
             LEFT JOIN LATERAL (
                 SELECT public_id, source, status, expires_at, granted_at FROM commerce.entitlement
                 WHERE user_id = k.user_id AND course_id = k.course_id
                 ORDER BY granted_at DESC, id DESC LIMIT 1
             ) e ON true
             CROSS JOIN LATERAL (SELECT coalesce(r.created_at, e.granted_at, 'epoch'::timestamptz) AS at) s
             ${keyset}
             ORDER BY s.at DESC, k.user_id DESC, k.course_id DESC
             LIMIT $${params.length}`,
            params
        )).rows;
    },
};
