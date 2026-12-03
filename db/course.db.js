import { sql } from "@/lib/db";
import { escapeLike } from "@/lib/listFilters";
import { isSourceLocale, translatedCategory, translatedCourse, translatedLesson, translatedModule } from "@/db/localization.db";

// Catalog orders (lib/listFilters LIST_SORTS.course). `key` takes the table alias so the same
// expression reads the cursor row. Unrated courses (rating NULL) sort as 0, after rated ones.
const COURSE_SORTS = {
    rating: { key: (t) => `COALESCE(${t}.rating, 0)`, dir: "DESC" },
    lessons: { key: (t) => `${t}.lessons`, dir: "DESC" },
    title: { key: (t) => `${t}.title`, dir: "ASC" },
};

export const courseDb = {
    /** The viewer's own columns of a course page (merged into the cached public details). */
    getCourseViewerState: async ({ userId, courseId }) => {
        return sql(
            `SELECT f.id AS is_favorite, r.status, COALESCE(r.progress, 0) AS progress,
                    public.has_course_access(u.id, c.id) AS owned
             FROM catalog.course c
             CROSS JOIN (SELECT id FROM identity.users WHERE public_id = $1) u
             LEFT JOIN learning.favorite f ON f.course_id = c.id AND f.user_id = u.id
             LEFT JOIN learning.register r ON r.course_id = c.id AND r.user_id = u.id AND r.is_deleted = false
             WHERE c.public_id = $2`,
            [userId, courseId]
        );
    },

    /** `locale` other than English reads the published translation (`is_translated` says whether one exists). */
    getCourseDetails: async (data) => {
        const { userId, courseId, locale } = data;

        const conditions = []
        const params = []

        if (userId) {
            params.push(userId)
        }

        params.push(courseId)
        conditions.push(`c.id = (select id from catalog.course where public_id = $${params.length})`)
        // Published courses for everyone; an unpublished (not archived) course only for its owners.
        // Keep in sync with getVisibleCommentCourse below.
        conditions.push(`c.is_deleted = false`)
        conditions.push(userId
            ? `(c.publish_status = 'published' OR (c.publish_status = 'unpublished'
                    AND public.has_course_access((SELECT id FROM identity.users WHERE public_id = $1), c.id)))`
            : `c.publish_status = 'published'`)

        const whereSQL = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        let tr = null;
        if (!isSourceLocale(locale)) {
            params.push(locale);
            const localeParam = params.length;
            const course = translatedCourse({ alias: "c", localeParam });
            tr = {
                course,
                category: translatedCategory({ alias: "cat", localeParam }),
                module: translatedModule({ alias: "m", courseTranslationAlias: course.translationAlias, localeParam }),
                lesson: translatedLesson({ alias: "lesson", courseTranslationAlias: course.translationAlias, localeParam }),
                prerequisite: translatedCourse({ alias: "pc", localeParam }),
            };
        }

        // Lesson content ids (Sanity) are not returned: lesson bodies are served only through the
        // access-checked /api/course/learning.
        const query = `
        SELECT
            c.*,${tr ? `
            -- Same names as c.* columns: the row object keeps the later (translated) value.
            ${tr.course.field("title")} AS title,
            ${tr.course.field("concept")} AS concept,
            ${tr.course.field("description")} AS description,
            ${tr.course.isTranslated} AS is_translated,` : ""}
            lang.name  AS language_name,
            lang.logo  AS language_logo,
            lang.color AS language_color,
            ${tr ? tr.category.field("name") : "cat.name"}   AS category_name,
            COALESCE(f.id, null) AS is_favorite,
            ${userId ? `COALESCE(r.status, null) AS status,` : ''}
            ${userId ? `COALESCE(r.progress, 0) AS progress,` : ''}
            ${userId ? `public.has_course_access((SELECT id FROM identity.users WHERE public_id = $1), c.id) AS owned,` : ''}
            json_build_object(
                'money', (SELECT json_build_object('amountMinor', o.amount, 'currency', o.currency)
                          FROM commerce.offer o WHERE o.course_id = c.id AND o.price_type = 'money' AND o.is_active),
                'points', (SELECT json_build_object('amount', o.amount)
                           FROM commerce.offer o WHERE o.course_id = c.id AND o.price_type = 'points' AND o.is_active)
            ) AS offers,
            COALESCE((SELECT json_agg(json_build_object('code', s.code, 'name', s.name) ORDER BY cs.weight DESC, s.name)
                      FROM catalog.course_skill cs JOIN catalog.skill s ON s.id = cs.skill_id
                      WHERE cs.course_id = c.id), '[]') AS skills,
            COALESCE((SELECT json_agg(json_build_object('code', cr.code, 'name', cr.name) ORDER BY cr.sort_order)
                      FROM catalog.course_career_role ccr JOIN catalog.career_role cr ON cr.id = ccr.career_role_id
                      WHERE ccr.course_id = c.id), '[]') AS career_roles,
            COALESCE((SELECT json_agg(json_build_object('id', pc.public_id, 'title', ${tr ? tr.prerequisite.field("title") : "pc.title"}))
                      FROM catalog.course_prerequisite cp JOIN catalog.course pc ON pc.id = cp.prerequisite_course_id${tr ? ` ${tr.prerequisite.join}` : ""}
                      WHERE cp.course_id = c.id AND pc.publish_status = 'published'), '[]') AS prerequisites,
            (
                SELECT json_agg(
                    json_build_object(
                        'title', ${tr ? tr.module.field("title") : "m.title"},
                        'order_index', m.order_index,
                        'lessons',
                            (
                                SELECT json_agg(
                                    json_build_object(
                                        'title', ${tr ? tr.lesson.field("title") : "lesson.title"},
                                        'order_index', lesson.order_index,
                                        'content_type', lesson.content_type
                                    )
                                    ORDER BY lesson.order_index
                                )
                                FROM course.lesson lesson${tr ? ` ${tr.lesson.join}` : ""}
                                WHERE lesson.module_id = m.id
                                AND lesson.is_deleted = false
                                AND lesson.is_hidden = false
                            )
                    )
                    ORDER BY m.order_index
                )
                FROM course.module m${tr ? ` ${tr.module.join}` : ""}
                WHERE m.course_id = c.id
                AND m.is_deleted = false
                AND m.is_hidden = false
            ) AS modules
        FROM catalog.course c
        JOIN catalog.language lang
            ON lang.id = c.language_id
        JOIN catalog.category cat
            ON cat.id = c.category_id${tr ? `
        ${tr.course.join}
        ${tr.category.join}` : ""}
        LEFT JOIN learning.favorite f
            ON f.course_id = c.id
            AND f.user_id = (SELECT id FROM identity.users WHERE public_id = $1)
        ${userId ? `LEFT JOIN learning.register r ON r.course_id = c.id AND r.user_id = (SELECT id FROM identity.users WHERE public_id = $1) AND r.is_deleted = false` : ''}
        ${whereSQL}
        LIMIT 1;
    `

        const result = await sql(query, params)
        if (!tr) for (const row of result.rows) row.is_translated = false;
        return result
    },

    /**
     * Catalog page. Every filter arrives validated by lib/listFilters (enum values, integer ids),
     * so the casts below never see user-controlled strings. Keyset pagination on (sort key, c.id).
     */
    getCourseList: async (data) => {
        const {
            userId = null,
            search = "",
            sort = "",
            levels = [],
            price = null,
            minRating = null,
            languageIds = [],
            categoryIds = [],
            roleCodes = [],
            industryCodes = [],
            skillCodes = [],
            lastId = null,
            limit = 20,
            hideEnrolled = false,
            locale,
        } = data;

        const params = [userId];
        const conditions = [`c.publish_status = 'published'`, `c.is_deleted = false`];

        // Translated title and category name ($2) for a locale other than English.
        let tr = null;
        if (!isSourceLocale(locale)) {
            params.push(locale);
            tr = { course: (alias) => translatedCourse({ alias, localeParam: 2 }), category: translatedCategory({ alias: "cat", localeParam: 2 }) };
        }

        if (search && tr) {
            // shortcut: unaccent() on both sides rules out an index (sequential scan), fine for a catalog of tens of courses; add an unaccent expression index when it reaches thousands
            params.push(`%${escapeLike(search)}%`);
            const pattern = `unaccent($${params.length})`;
            conditions.push(`(unaccent(${tr.course("c").field("title")}) ILIKE ${pattern} ESCAPE '\\' OR unaccent(c.instructor) ILIKE ${pattern} ESCAPE '\\')`);
        } else if (search) {
            params.push(`%${escapeLike(search)}%`);
            conditions.push(`(c.title ILIKE $${params.length} ESCAPE '\\' OR c.instructor ILIKE $${params.length} ESCAPE '\\')`);
        }

        if (levels.length > 0) {
            params.push(levels);
            conditions.push(`c.level = ANY($${params.length}::level_enum[])`);
        }

        // Access model / offers (catalog.course.cost is deprecated).
        if (price === "free") conditions.push(`c.access_model = 'free'`);
        if (price === "paid") conditions.push(`c.access_model = 'premium'`);
        if (price === "points" || price === "money") {
            params.push(price);
            conditions.push(`c.access_model = 'premium' AND EXISTS (
                SELECT 1 FROM commerce.offer ofr WHERE ofr.course_id = c.id AND ofr.is_active AND ofr.price_type = $${params.length}
            )`);
        }

        if (roleCodes.length > 0) {
            params.push(roleCodes);
            conditions.push(`EXISTS (
                SELECT 1 FROM catalog.course_career_role ccr JOIN catalog.career_role cr ON cr.id = ccr.career_role_id
                WHERE ccr.course_id = c.id AND cr.code = ANY($${params.length}::varchar[])
            )`);
        }

        if (industryCodes.length > 0) {
            params.push(industryCodes);
            conditions.push(`EXISTS (
                SELECT 1 FROM catalog.course_industry ci JOIN catalog.industry i ON i.id = ci.industry_id
                WHERE ci.course_id = c.id AND i.code = ANY($${params.length}::varchar[])
            )`);
        }

        if (skillCodes.length > 0) {
            params.push(skillCodes);
            conditions.push(`EXISTS (
                SELECT 1 FROM catalog.course_skill cs JOIN catalog.skill s ON s.id = cs.skill_id
                WHERE cs.course_id = c.id AND s.code = ANY($${params.length}::varchar[])
            )`);
        }

        if (minRating) {
            params.push(minRating);
            conditions.push(`c.rating >= $${params.length}::int`);
        }

        if (languageIds.length > 0) {
            params.push(languageIds);
            conditions.push(`c.language_id = ANY($${params.length}::int[])`);
        }

        if (categoryIds.length > 0) {
            params.push(categoryIds);
            conditions.push(`c.category_id = ANY($${params.length}::int[])`);
        }

        // Sort key (newest first when none) and its direction; ties fall back to c.id DESC, so the
        // order is total and a page boundary never repeats or skips a course. Keys come from
        // LIST_SORTS (lib/listFilters), never from the request.
        const order = COURSE_SORTS[sort] || null;
        // Translated title order: the cursor row is read through the same expression (and JOIN) as
        // the ORDER BY, or a page boundary repeats / skips courses.
        const byTranslatedTitle = Boolean(tr) && sort === "title";
        const sortKey = (t) => (byTranslatedTitle ? tr.course(t).field("title") : order.key(t));
        const orderBy = order ? `${sortKey("c")} ${order.dir}, c.id DESC` : "c.id DESC";

        if (lastId) {
            params.push(lastId);
            const fromCursor = (expr, join = "") => `(SELECT ${expr} FROM catalog.course cur${join} WHERE cur.public_id = $${params.length})`;
            if (order) {
                const key = sortKey("c");
                const cursorKey = fromCursor(sortKey("cur"), byTranslatedTitle ? ` ${tr.course("cur").join}` : "");
                const after = order.dir === "DESC" ? "<" : ">";
                conditions.push(`(${key} ${after} ${cursorKey} OR (${key} = ${cursorKey} AND c.id < ${fromCursor("cur.id")}))`);
            } else {
                conditions.push(`c.id < ${fromCursor("cur.id")}`);
            }
        }

        if (hideEnrolled && userId) {
            conditions.push(`NOT EXISTS (
                SELECT 1 FROM learning.register er
                WHERE er.course_id = c.id AND er.user_id = (SELECT id FROM me) AND er.is_deleted = false
            )`);
        }

        params.push(Number(limit) + 1);
        const limitParam = `$${params.length}`;

        const query = `
            WITH me AS (SELECT id FROM identity.users WHERE public_id = $1)
            SELECT
                c.public_id AS id,
                ${tr ? `${tr.course("c").field("title")} AS title` : "c.title"},
                c.image,
                c.rating,
                c.modules,
                c.lessons,
                c.cost,
                c.level,
                c.recommended_min_level,
                c.recommended_max_level,
                c.duration,
                c.instructor,
                c.point_price,
                c.access_model,
                c.course_type,
                (SELECT json_build_object('amountMinor', o.amount, 'currency', o.currency)
                 FROM commerce.offer o WHERE o.course_id = c.id AND o.price_type = 'money' AND o.is_active) AS money_price,
                (SELECT o.amount FROM commerce.offer o WHERE o.course_id = c.id AND o.price_type = 'points' AND o.is_active) AS points_price,
                -- Maximum EXP of the course: lessons + first pass of every published challenge + completion bonus.
                (
                    (SELECT COALESCE(SUM(r.amount), 0) FROM course.module m JOIN course.lesson ls ON ls.module_id = m.id AND ls.is_deleted = false AND ls.is_hidden = false
                     JOIN profile.exp_rule r ON r.rule_key = 'lesson' AND r.is_active
                     WHERE m.course_id = c.id AND m.is_deleted = false AND m.is_hidden = false)
                  + (SELECT COALESCE(SUM(r.amount), 0) FROM challenge.challenges ch
                     JOIN profile.exp_rule r ON r.is_active AND r.rule_key = CASE WHEN ch.type = 'quiz' THEN 'quiz.' || ch.difficulty
                                                                               ELSE 'coding.' || ch.type || '.' || ch.difficulty END
                     WHERE ch.course_id = c.id AND ch.is_published AND ch.is_deleted = false)
                  + COALESCE((SELECT r.amount FROM profile.exp_rule r WHERE r.rule_key = 'course.' || c.level AND r.is_active), 0)
                )::int AS estimated_exp,
                l.id AS language_id,
                l.name AS language_name,
                l.logo AS language_logo,
                l.color AS language_color,
                cat.id AS category_id,
                ${tr ? tr.category.field("name") : "cat.name"} AS category_name,
                r.status AS is_registered
            FROM catalog.course c
            JOIN catalog.language l ON c.language_id = l.id
            JOIN catalog.category cat ON c.category_id = cat.id${tr ? `
            ${tr.course("c").join}
            ${tr.category.join}` : ""}
            LEFT JOIN learning.register r ON r.course_id = c.id
                AND r.user_id = (SELECT id FROM me)
                AND r.is_deleted = false
            WHERE ${conditions.join(" AND ")}
            ORDER BY ${orderBy}
            LIMIT ${limitParam};
        `;

        return await sql(query, params);
    },

    /** Visible courses with a published translation in `locale`, newest first. */
    getTranslatedCourseIds: async (locale) => await sql(
        `SELECT c.public_id AS id FROM catalog.course c
         JOIN catalog.course_translations ct ON ct.course_id = c.id AND ct.locale = $1 AND ct.status = 'published'
         WHERE c.publish_status = 'published' AND c.is_deleted = false AND c.is_hidden = false
         ORDER BY c.id DESC`,
        [locale]
    ),

    /** Languages and categories that have at least one visible course (filter options). */
    /** Live figures for the landing and About pages: what the published catalog really holds. */
    getCatalogStats: async () => {
        const query = `
            WITH visible AS (
                SELECT id, language_id, access_model, lessons FROM catalog.course
                WHERE publish_status = 'published' AND is_deleted = false AND is_hidden = false
            )
            SELECT
                (SELECT COUNT(*) FROM visible)::int AS courses,
                (SELECT COUNT(*) FROM visible WHERE access_model = 'free')::int AS free_courses,
                (SELECT COALESCE(SUM(lessons), 0) FROM visible)::int AS lessons,
                (SELECT COUNT(DISTINCT language_id) FROM visible)::int AS languages,
                (SELECT COUNT(*) FROM roadmap.roadmaps)::int AS roadmaps,
                (SELECT COUNT(*) FROM challenge.challenges ch JOIN visible v ON v.id = ch.course_id
                    WHERE ch.is_published AND NOT ch.is_deleted AND ch.type <> 'quiz')::int AS coding_challenges,
                (SELECT COUNT(*) FROM challenge.challenges ch JOIN visible v ON v.id = ch.course_id
                    WHERE ch.is_published AND NOT ch.is_deleted AND ch.type = 'quiz')::int AS quizzes;
        `;
        return await sql(query);
    },

    /** `locale` other than English translates the category names. */
    getCourseFilterOptions: async (locale) => {
        const category = isSourceLocale(locale) ? null : translatedCategory({ alias: "cat", localeParam: 1 });
        const categoryName = category ? category.field("name") : "cat.name";
        const query = `
            WITH visible AS (
                SELECT id, language_id, category_id FROM catalog.course
                WHERE publish_status = 'published' AND is_deleted = false
            )
            SELECT 'language' AS kind, l.id::text AS id, l.name, COUNT(*)::int AS courses
            FROM visible c
            JOIN catalog.language l ON l.id = c.language_id
            GROUP BY l.id, l.name
            UNION ALL
            SELECT 'category' AS kind, cat.id::text, ${categoryName}, COUNT(*)::int AS courses
            FROM visible c
            JOIN catalog.category cat ON cat.id = c.category_id${category ? ` ${category.join}` : ""}
            GROUP BY cat.id, ${categoryName}
            UNION ALL
            SELECT 'role' AS kind, cr.code, cr.name, COUNT(*)::int AS courses
            FROM visible c
            JOIN catalog.course_career_role ccr ON ccr.course_id = c.id
            JOIN catalog.career_role cr ON cr.id = ccr.career_role_id AND cr.is_active
            GROUP BY cr.code, cr.name
            UNION ALL
            SELECT 'industry' AS kind, i.code, i.name, COUNT(*)::int AS courses
            FROM visible c
            JOIN catalog.course_industry ci ON ci.course_id = c.id
            JOIN catalog.industry i ON i.id = ci.industry_id AND i.is_active
            GROUP BY i.code, i.name
            UNION ALL
            SELECT 'skill' AS kind, s.code, s.name, COUNT(*)::int AS courses
            FROM visible c
            JOIN catalog.course_skill cs ON cs.course_id = c.id
            JOIN catalog.skill s ON s.id = cs.skill_id AND s.is_active
            GROUP BY s.code, s.name
            ORDER BY kind, courses DESC, name;
        `;

        return category ? await sql(query, [locale]) : await sql(query);
    },

    postRegister: async (data) => {
        const { userId, courseId } = data;

        const params = [];

        params.push(userId, courseId);

        const query = `
            SELECT * FROM register_course($${params.length - 1}, $${params.length})
        `;

        return await sql(query, params);
    },

    postWithdraw: async (data) => {
        const { userId, courseId } = data;

        const conditions = [];
        const params = [];

        params.push(userId);
        conditions.push(`user_id = (select id from identity.users where public_id = $${params.length})`);

        params.push(courseId);
        conditions.push(`course_id = (select id from catalog.course where public_id = $${params.length})`);

        // An active enrolment with no completed lesson can be withdrawn. Not `status`: opening the
        // course page already makes it in_progress (learning_progress_content).
        conditions.push(`COALESCE(progress, 0) = 0`, `status <> 'completed'`, `is_deleted = false`);

        const whereSQL = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const query = `      
            UPDATE learning.register 
            SET is_deleted = true,
                deleted_at = now()
            ${whereSQL};
        `;

        return await sql(query, params);
    },

    getLearning: async (data) => {
        const { userId, lessonId, locale } = data;

        const params = [];

        params.push(userId, lessonId);

        if (!isSourceLocale(locale)) {
            params.push(locale);
            const lesson = translatedLesson({ alias: "lesson", localeParam: params.length });
            // learning_lesson()'s columns, with the translated body id when a published translation has one.
            return await sql(
                `SELECT ll.lesson_id, ll.module_id, ll.type, ${lesson.field("content_source")} AS source, ll.status
                 FROM learning_lesson($1, $2) ll
                 JOIN course.lesson lesson ON lesson.id = ll.lesson_id
                 ${lesson.join};`,
                params
            );
        }

        const query = `select * from learning_lesson($${params.length - 1}, $${params.length});`;

        return await sql(query, params);
    },

    // Records that the learner opened a lesson (resume point) and touched the course.
    // Locked lessons are ignored. At most once a minute per lesson: a reload or a quick
    // back-and-forth neither rewrites the rows nor drops the user's caches again.
    touchLesson: async ({ userId, courseId, lessonId }) => {
        const query = `
            WITH u AS (SELECT id FROM identity.users WHERE public_id = $1),
                 c AS (SELECT id FROM catalog.course WHERE public_id = $2),
                 lesson AS (
                     UPDATE learning.history h
                     SET last_seen = now()
                     WHERE h.user_id = (SELECT id FROM u)
                       AND h.course_id = (SELECT id FROM c)
                       AND h.lesson_id = $3::bigint
                       AND h.status <> 'enrolled'
                       AND (h.last_seen IS NULL OR h.last_seen < now() - interval '1 minute')
                     RETURNING h.lesson_id
                 ),
                 course AS (
                     UPDATE learning.register r
                     SET last_seen = now()
                     WHERE r.user_id = (SELECT id FROM u)
                       AND r.course_id = (SELECT id FROM c)
                       AND r.is_deleted = false
                       AND EXISTS (SELECT 1 FROM lesson)
                     RETURNING r.course_id
                 )
            SELECT (SELECT COUNT(*) FROM lesson)::int AS lessons, (SELECT COUNT(*) FROM course)::int AS courses;
        `;

        return await sql(query, [userId, courseId, lessonId]);
    },

    getLessonStatus: async (data) => {
        const { userId, courseId, lessonId } = data;

        const query = `
            SELECT h.status
            FROM learning.history h
            WHERE h.user_id = (SELECT id FROM identity.users WHERE public_id = $1)
              AND h.course_id = (SELECT id FROM catalog.course WHERE public_id = $2)
              AND h.lesson_id = $3::bigint
            LIMIT 1;
        `;

        return await sql(query, [userId, courseId, lessonId]);
    },

    postSubmitLesson: async (data) => {
        const { userId, courseId, lessonId } = data;

        const params = [];

        params.push(userId, courseId, lessonId);

        const query = `select * from submit_lesson($${params.length - 2}, $${params.length - 1}, $${params.length}::bigint);`;

        return await sql(query, params);
    },

    postFavorite: async (data) => {
        const { userId, courseId } = data;

        const params = [];
        params.push(userId, courseId);

        const query = `
            INSERT INTO learning.favorite (user_id, course_id)
            SELECT
                u.id,
                c.id
            FROM identity.users u
            CROSS JOIN catalog.course c
            WHERE u.public_id = $1
            AND c.public_id = $2
            ON CONFLICT (user_id, course_id) DO NOTHING
            RETURNING *;
        `;

        return await sql(query, params);
    },

    getComments: async (data) => {
        const { userId, courseId, cursor } = data;

        const conditions = [];
        const params = [];

        if (userId) {
            params.push(userId);
        }

        params.push(courseId);
        conditions.push(`m.reference_id = (select id from catalog.course where public_id = $${params.length})`);
        // Matches idx_comment_course_created (partial on is_deleted = false).
        conditions.push(`m.is_deleted = false`, `m.is_hidden = false`);

        if (cursor) {
            params.push(cursor.createdAt, cursor.id);
            conditions.push(`(m.created_at, m.id) < ($${params.length - 1}::timestamp, $${params.length}::bigint)`);
        }

        const whereSQL = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const query = `
            SELECT 
                u.public_id as user_id,
                u.username as username,
                i.image as avatar,
                i.show_profile as "showProfile",
                m.public_id as id,
                m.content as comment,
                m.upvotes as upvotes,
                m.downvotes as downvotes,
                ${userId ? `coalesce(v.voting, null) as vote,` : 'null as vote,'}
                (SELECT r.stars FROM community.course_rating r
                 WHERE r.user_id = m.user_id AND r.course_id = m.reference_id AND NOT r.is_hidden
                 ORDER BY r.milestone DESC LIMIT 1) as rating,
                m.created_at as created_at,
                m.id::text as cursor_id,
                m.created_at::text as cursor_at
            FROM community.comment m
            JOIN profile.info i ON m.user_id = i.user_id
            JOIN identity.users u on m.user_id = u.id
            ${userId ?
                `LEFT JOIN community.voting v on v.reference_id = m.id
                    AND v.user_id = (select id from identity.users where public_id = $1)`
                :
                ''
            }
            ${whereSQL}
            ORDER BY m.created_at DESC, m.id DESC
            LIMIT 21
        `

        return await sql(query, params);
    },

    postComment: async (data) => {
        const { userId, courseId, content } = data;

        const params = [];

        params.push(userId, courseId, content);

        const query = `
            WITH inserted AS (
                INSERT INTO community.comment (user_id, reference_id, content)
                VALUES (
                    (SELECT id FROM identity.users WHERE public_id = $1),
                    (SELECT id FROM catalog.course WHERE public_id = $2),
                    $3
                )
                RETURNING *
            )
            SELECT 
                u.public_id as user_id,
                u.username as username,
                i.image as avatar,
                i.show_profile as "showProfile",
                m.public_id as id,
                m.content as comment,
                m.upvotes as upvotes,
                m.downvotes as downvotes,
                m.created_at as created_at
            FROM inserted m
            JOIN identity.users u ON m.user_id = u.id
            LEFT JOIN profile.info i ON m.user_id = i.user_id;
        `;

        return await sql(query, params);
    },

    /** Public id of the comment's course, only when the viewer may see that course (published, or unpublished with access).
     *  Keep the visibility predicate in sync with the course list query near the top of this file. */
    getVisibleCommentCourse: async ({ userId, commentId }) => {
        const { rows } = await sql(
            `SELECT c.public_id
             FROM community.comment m
             JOIN catalog.course c ON c.id = m.reference_id
             WHERE m.public_id = $2::uuid AND NOT m.is_deleted AND NOT m.is_hidden AND c.is_deleted = false
               AND (c.publish_status = 'published'
                    OR (c.publish_status = 'unpublished'
                        AND public.has_course_access((SELECT id FROM identity.users WHERE public_id = $1), c.id)))`,
            [userId, commentId]
        );
        return rows[0]?.public_id ?? null;
    },

    postVotingComment: async (data) => {
        const { userId, commentId, vote } = data;

        const params = [];

        params.push(userId, commentId, vote);

        const query = `select * from voting_comment($${params.length - 2}, $${params.length - 1}, $${params.length});`;

        return await sql(query, params);
    },

    deleteFavorite: async (data) => {
        const { userId, courseId } = data;

        const params = [];

        params.push(userId, courseId);

        const query = `
            DELETE FROM learning.favorite
            WHERE user_id = (SELECT id FROM identity.users WHERE public_id = $1)
            AND course_id = (SELECT id FROM catalog.course WHERE public_id = $2)
            RETURNING *;
        `;

        return await sql(query, params);
    },
}