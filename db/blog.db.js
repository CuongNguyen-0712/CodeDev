import { sql } from "@/lib/db";
import { likePattern } from "@/lib/blog/filters.mjs";
import { BLOG_PUBLISH_EXP_RULE } from "@/lib/blog/rewards.mjs";

const AUTHOR = `JOIN identity.users u ON u.id = p.author_id LEFT JOIN profile.info i ON i.user_id = u.id`;
const COVER = `LEFT JOIN storage.assets ca ON ca.id = p.cover_asset_id AND ca.deleted_at IS NULL`;
const PUBLIC_COLS = `p.public_id AS id, p.slug, p.title, p.excerpt, p.tags, p.published_at, p.like_count, p.comment_count, u.public_id AS author_id, u.username AS author_username, i.image AS author_image, ca.external_url AS cover_url`;

/** SQL for community.post and post_asset; ids that leave this file are public ids. */
export const blogDb = {
    isTrusted: async (authorDbId, client = null) => (await (client ? client.query.bind(client) : sql)(
        `SELECT EXISTS (SELECT 1 FROM community.post WHERE author_id = $1 AND approved_at IS NOT NULL) AS trusted`, [authorDbId]
    )).rows[0].trusted,

    userByPublicId: async (client, publicId) => (await client.query(
        `SELECT id::text AS id FROM identity.users WHERE public_id = $1`, [publicId]
    )).rows[0] || null,

    lockOwn: async (client, { authorDbId, publicId }) => (await client.query(
        `SELECT id::text AS id, public_id, slug, status, appealed_at, published_at, scheduled_at, deleted_at
         FROM community.post WHERE public_id = $1 AND author_id = $2 FOR UPDATE`, [publicId, authorDbId]
    )).rows[0] || null,

    insert: async (client, { publicId, authorDbId, slug, title, excerpt, body, tags, status }) => (await client.query(
        `INSERT INTO community.post (public_id, author_id, slug, title, excerpt, body_md, tags, status, published_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text, CASE WHEN $8::text = 'published' THEN now() END)
         RETURNING id::text AS id`,
        [publicId, authorDbId, slug, title, excerpt, body, tags, status]
    )).rows[0],

    /**
     * slug null keeps the slug. scheduled_at: a new time is written; with none it is kept while the status stays
     * the same (a plain save of a scheduled or scheduled-pending post) and cleared on any other move.
     */
    update: async (client, { id, title, excerpt, body, tags, status, appeal, appealReason, slug = null, scheduledAt = null }) => client.query(
        `UPDATE community.post SET title = $2, excerpt = $3, body_md = $4, tags = $5, status = $6::text,
                published_at = CASE WHEN $6::text = 'published' THEN COALESCE(published_at, now()) ELSE published_at END,
                appealed_at = CASE WHEN $7::boolean THEN now() ELSE appealed_at END,
                appeal_reason = CASE WHEN $7::boolean THEN $8 ELSE appeal_reason END,
                slug = COALESCE($9::text, slug),
                scheduled_at = CASE WHEN $10::timestamptz IS NOT NULL THEN $10::timestamptz WHEN status = $6::text THEN scheduled_at END,
                updated_at = now()
         WHERE id = $1`,
        [id, title, excerpt, body, tags, status, appeal, appealReason, slug, scheduledAt]
    ),

    /** Status moves without content: cancel (draft), archive, unarchive. scheduled_at survives only on scheduled; archived_at only on archived. */
    setStatus: async (client, { id, status }) => client.query(
        `UPDATE community.post SET status = $2::text,
                scheduled_at = CASE WHEN $2::text = 'scheduled' THEN scheduled_at END,
                archived_at = CASE WHEN $2::text = 'archived' THEN now() END, updated_at = now()
         WHERE id = $1`, [id, status]
    ),

    /** Scheduled posts that are due, locked (other runners skip them), with their authors. */
    lockDue: async (client, limit) => (await client.query(
        `SELECT p.id::text AS id, p.public_id, p.slug, p.author_id::text AS author_id, u.public_id AS author_public_id
         FROM community.post p JOIN identity.users u ON u.id = p.author_id
         WHERE p.status = 'scheduled' AND p.scheduled_at <= now() AND p.deleted_at IS NULL
         ORDER BY p.scheduled_at LIMIT $1 FOR UPDATE OF p SKIP LOCKED`, [limit]
    )).rows,

    /** Goes live at the scheduled time. */
    publishScheduled: async (client, ids) => client.query(
        `UPDATE community.post SET status = 'published', published_at = scheduled_at, scheduled_at = NULL, updated_at = now()
         WHERE id = ANY($1::bigint[])`, [ids]
    ),

    /** Creates the working copy from the live content when the post has none (posts made before drafts existed). */
    ensureDraft: async (client, { authorDbId, publicId }) => (client ? client.query.bind(client) : sql)(
        `INSERT INTO community.post_draft (post_id, title, body_md, tags, cover_asset_id, version, committed_version)
         SELECT id, title, body_md, tags[1:3], cover_asset_id, 1, 1 FROM community.post
         WHERE public_id = $1 AND author_id = $2 AND deleted_at IS NULL
         ON CONFLICT (post_id) DO NOTHING`, [publicId, authorDbId]
    ),

    markCommitted: async (client, { postDbId, version }) => client.query(
        `UPDATE community.post_draft SET committed_version = $2 WHERE post_id = $1`, [postDbId, version]
    ),

    /** Links the author's own live blog assets whose delivery URL the post uses (replacing earlier links); returns the matched URLs. */
    replaceAssets: async (client, { postDbId, authorDbId, urls }) => {
        await client.query(`DELETE FROM community.post_asset WHERE post_id = $1`, [postDbId]);
        if (!urls.length) return [];
        const { rows } = await client.query(
            `WITH matched AS (
                 SELECT a.id, a.external_url FROM storage.assets a
                 WHERE a.owner_id = $2 AND a.purpose = 'blog' AND a.deleted_at IS NULL AND a.external_url = ANY($3)
             ), linked AS (
                 INSERT INTO community.post_asset (post_id, asset_id) SELECT $1, id FROM matched
             )
             SELECT DISTINCT external_url FROM matched`,
            [postDbId, authorDbId, urls]
        );
        return rows.map((row) => row.external_url);
    },

    /** Sets the cover to the author's live blog asset with this delivery URL, or clears it for null; false when a URL matched no asset. */
    setCover: async (client, { postDbId, authorDbId, url }) => {
        const { rows } = await client.query(
            `UPDATE community.post SET cover_asset_id = (
                 SELECT a.id FROM storage.assets a
                 WHERE a.owner_id = $2 AND a.purpose = 'blog' AND a.deleted_at IS NULL AND a.external_url = $3::text LIMIT 1)
             WHERE id = $1 RETURNING cover_asset_id`,
            [postDbId, authorDbId, url]
        );
        return url === null || rows[0].cover_asset_id !== null;
    },

    /** A new empty draft post plus its working copy, in the caller's transaction. */
    insertDraftPost: async (client, { publicId, authorDbId, slug }) => (await client.query(
        `WITH p AS (
             INSERT INTO community.post (public_id, author_id, slug, title, excerpt, body_md, tags, status)
             VALUES ($1, $2, $3, '', '', '', '{}', 'draft') RETURNING id
         )
         INSERT INTO community.post_draft (post_id) SELECT id FROM p RETURNING post_id::text AS id, version`,
        [publicId, authorDbId, slug]
    )).rows[0],

    /** The author's post with its draft timing, without locking; revision_due is true when the last revision is 10 minutes old (or none). */
    ownPostState: async (client, { authorDbId, publicId }) => (await (client ? client.query.bind(client) : sql)(
        `SELECT p.id::text AS id, p.status, p.appealed_at, p.deleted_at,
                COALESCE(d.last_revision_at <= now() - interval '10 minutes', true) AS revision_due
         FROM community.post p LEFT JOIN community.post_draft d ON d.post_id = p.id
         WHERE p.public_id = $1 AND p.author_id = $2`, [publicId, authorDbId]
    )).rows[0] || null,

    /** Key-share lock on the post: taken before post_draft whenever a revision row (FK to post) may be written, keeping the post-then-draft lock order. */
    sharePost: async (client, postDbId) => client.query(`SELECT 1 FROM community.post WHERE id = $1 FOR KEY SHARE`, [postDbId]),

    /** The working copy, locked; null when the post has none. */
    lockDraft: async (client, postDbId) => (await client.query(
        `SELECT d.title, d.body_md AS body, d.tags, ca.external_url AS cover_url, d.version, d.committed_version, d.saved_at
         FROM community.post_draft d LEFT JOIN storage.assets ca ON ca.id = d.cover_asset_id AND ca.deleted_at IS NULL
         WHERE d.post_id = $1 FOR UPDATE OF d`, [postDbId]
    )).rows[0] || null,

    /**
     * Writes the working copy when its version still matches; the cover resolves like setCover.
     * Returns null on a version mismatch, else { version, saved_at, cover_ok, last_revision_at }.
     */
    updateDraft: async (client, { postDbId, authorDbId, expectedVersion, title, body, tags, coverUrl }) => (await client.query(
        `UPDATE community.post_draft SET title = $3, body_md = $4, tags = $5, cover_asset_id = (
                 SELECT a.id FROM storage.assets a
                 WHERE a.owner_id = $6 AND a.purpose = 'blog' AND a.deleted_at IS NULL AND a.external_url = $7::text LIMIT 1),
                version = version + 1, saved_at = now()
         WHERE post_id = $1 AND version = $2
         RETURNING version, saved_at, ($7::text IS NULL OR cover_asset_id IS NOT NULL) AS cover_ok`,
        [postDbId, expectedVersion, title, body, tags, authorDbId, coverUrl]
    )).rows[0] || null,

    /**
     * Writes a revision's content (already read, so trimming cannot lose it) into the working copy when the version matches; null otherwise.
     * The cover is kept only while it is still the author's live blog asset.
     */
    copyRevision: async (client, { postDbId, authorDbId, expectedVersion, revision }) => (await client.query(
        `UPDATE community.post_draft SET title = $3, body_md = $4, tags = $5, cover_asset_id = (
                 SELECT a.id FROM storage.assets a WHERE a.id = $6 AND a.owner_id = $7 AND a.purpose = 'blog' AND a.deleted_at IS NULL),
                version = version + 1, saved_at = now()
         WHERE post_id = $1 AND version = $2 RETURNING version, saved_at, cover_asset_id IS NOT NULL AS has_cover`,
        [postDbId, expectedVersion, revision.title, revision.body, revision.tags, revision.cover_asset_id, authorDbId]
    )).rows[0] || null,

    /** The newest revision, and whether its content equals the current working copy. */
    latestRevision: async (client, postDbId) => (await client.query(
        `SELECT r.id::text AS id, r.reason,
                (r.title = d.title AND r.body_md = d.body_md AND r.tags = d.tags AND r.cover_asset_id IS NOT DISTINCT FROM d.cover_asset_id) AS same
         FROM community.post_revision r JOIN community.post_draft d ON d.post_id = r.post_id
         WHERE r.post_id = $1 ORDER BY r.id DESC LIMIT 1`, [postDbId]
    )).rows[0] || null,

    setRevisionReason: async (client, { id, reason }) => client.query(`UPDATE community.post_revision SET reason = $2 WHERE id = $1`, [id, reason]),

    /** Restarts the periodic clock when a due snapshot was skipped as a duplicate. */
    stampRevisionAt: async (client, postDbId) => client.query(`UPDATE community.post_draft SET last_revision_at = now() WHERE post_id = $1`, [postDbId]),

    /** Snapshots the working copy and stamps last_revision_at. */
    insertRevision: async (client, { postDbId, reason, authorDbId }) => client.query(
        `WITH d AS (UPDATE community.post_draft SET last_revision_at = now() WHERE post_id = $1
                    RETURNING post_id, version, title, body_md, tags, cover_asset_id)
         INSERT INTO community.post_revision (post_id, draft_version, reason, title, body_md, tags, cover_asset_id, created_by)
         SELECT post_id, version, $2, title, body_md, tags, cover_asset_id, $3 FROM d`,
        [postDbId, reason, authorDbId]
    ),

    /** Keeps the newest `keep` revisions plus the newest commit. */
    trimRevisions: async (client, { postDbId, keep = 50 }) => client.query(
        `DELETE FROM community.post_revision WHERE post_id = $1
           AND id NOT IN (SELECT id FROM community.post_revision WHERE post_id = $1 ORDER BY id DESC LIMIT $2)
           AND id IS DISTINCT FROM (SELECT id FROM community.post_revision WHERE post_id = $1 AND reason = 'commit' ORDER BY id DESC LIMIT 1)`,
        [postDbId, keep]
    ),

    /** At most 50 revisions newest first, without bodies; live marks the newest commit, which replaces the 50th when it is older. */
    listRevisions: async (postDbId) => (await sql(
        `WITH live AS (SELECT id FROM community.post_revision WHERE post_id = $1 AND reason = 'commit' ORDER BY id DESC LIMIT 1),
              ranked AS (SELECT r.*, row_number() OVER (ORDER BY r.id DESC) AS rn FROM community.post_revision r WHERE r.post_id = $1)
         SELECT r.id::text AS id, r.reason, r.draft_version, r.created_at, r.title,
                CASE WHEN btrim(r.body_md) = '' THEN 0 ELSE cardinality(regexp_split_to_array(btrim(r.body_md), '\\s+')) END AS words,
                COALESCE(r.id = (SELECT id FROM live), false) AS live
         FROM ranked r
         WHERE r.rn < 50 OR r.id = (SELECT id FROM live)
            OR (r.rn = 50 AND COALESCE((SELECT x.rn FROM ranked x WHERE x.id = (SELECT id FROM live)), 0) <= 50)
         ORDER BY r.id DESC`, [postDbId]
    )).rows,

    getRevision: async (client, { postDbId, revisionId }) => (await (client ? client.query.bind(client) : sql)(
        `SELECT r.id::text AS id, r.reason, r.title, r.body_md AS body, r.tags, r.cover_asset_id, ca.external_url AS cover_url, r.created_at
         FROM community.post_revision r LEFT JOIN storage.assets ca ON ca.id = r.cover_asset_id AND ca.deleted_at IS NULL
         WHERE r.id = $2 AND r.post_id = $1`, [postDbId, revisionId]
    )).rows[0] || null,

    softDelete: async (client, { id }) => client.query(`UPDATE community.post SET deleted_at = now(), updated_at = now() WHERE id = $1`, [id]),

    // The row's title is the working draft's. Only a never-committed draft with nothing written (post and draft blank) is left out.
    listMine: async (authorDbId) => (await sql(
        `SELECT p.public_id AS id, p.slug, COALESCE(NULLIF(btrim(d.title), ''), p.title) AS title, p.excerpt, p.tags, p.body_md AS body, p.status, p.reject_reason,
                p.hidden_reason, p.hidden_at, p.appealed_at, p.updated_at, p.scheduled_at, p.archived_at, p.like_count, p.comment_count, ca.external_url AS cover_url,
                COALESCE(p.published_at IS NOT NULL AND d.committed_version > 0 AND d.version > d.committed_version, false) AS has_unpublished_changes
         FROM community.post p ${COVER} LEFT JOIN community.post_draft d ON d.post_id = p.id
         WHERE p.author_id = $1 AND p.deleted_at IS NULL
           AND NOT (p.status = 'draft' AND p.published_at IS NULL AND COALESCE(d.committed_version, 0) = 0
                    AND btrim(p.title) = '' AND btrim(p.body_md) = '' AND btrim(COALESCE(d.title, '')) = '' AND btrim(COALESCE(d.body_md, '')) = '')
         ORDER BY p.updated_at DESC, p.id DESC`, [authorDbId]
    )).rows,

    getOwn: async (authorDbId, publicId) => (await sql(
        `SELECT p.public_id AS id, p.slug, p.title, p.tags, p.body_md AS body, p.status, p.reject_reason, p.hidden_reason, p.appealed_at, ca.external_url AS cover_url,
                p.scheduled_at, p.archived_at, p.published_at, d.post_id IS NOT NULL AS has_draft, d.title AS draft_title, d.body_md AS draft_body, d.tags AS draft_tags,
                da.external_url AS draft_cover_url, d.version AS draft_version, d.committed_version AS draft_committed_version, d.saved_at AS draft_saved_at
         FROM community.post p ${COVER}
              LEFT JOIN community.post_draft d ON d.post_id = p.id
              LEFT JOIN storage.assets da ON da.id = d.cover_asset_id AND da.deleted_at IS NULL
         WHERE p.public_id = $1 AND p.author_id = $2 AND p.deleted_at IS NULL`, [publicId, authorDbId]
    )).rows[0] || null,

    userDbId: async (publicId) => (await sql(`SELECT id::text AS id FROM identity.users WHERE public_id = $1`, [publicId])).rows[0]?.id ?? null,

    listPublished: async ({ tag, sort = "new", q = null, cursor, limit }) => {
        const top = sort === "top";
        // top: (like_count, published_at, public_id) keyset; new: (published_at, public_id).
        const after = top
            ? `($6::int IS NULL OR (p.like_count, p.published_at, p.public_id) < ($6::int, $2::timestamptz, $3::text))`
            : `($2::timestamptz IS NULL OR (p.published_at <= $2::timestamptz AND (p.published_at, p.public_id) < ($2::timestamptz, $3::text)))`;
        const params = [tag, cursor?.createdAt ?? null, cursor?.id ?? null, limit, q ? likePattern(q) : null];
        if (top) params.push(cursor?.likeCount ?? null);   // $6 exists only in the top query; an unused parameter has no type
        return (await sql(
            `SELECT ${PUBLIC_COLS}, p.body_md AS body, p.published_at::text AS cursor_at, p.public_id AS cursor_id
             FROM community.post p ${AUTHOR} ${COVER}
             WHERE p.status = 'published' AND p.deleted_at IS NULL
               AND ($1::text IS NULL OR p.tags @> ARRAY[$1]::text[])
               AND ($5::text IS NULL OR p.title ILIKE $5::text OR p.excerpt ILIKE $5::text)
               AND ${after}
             ORDER BY ${top ? "p.like_count DESC, " : ""}p.published_at DESC, p.public_id DESC LIMIT $4`,
            params
        )).rows;
    },

    /** Published post counts of `tags` (tags with none are left out), most posts first (ties by name). */
    tagCounts: async (tags) => (await sql(
        `SELECT t.tag, COUNT(*)::int AS posts
         FROM community.post p CROSS JOIN LATERAL unnest(p.tags) AS t(tag)
         WHERE p.status = 'published' AND p.deleted_at IS NULL AND t.tag = ANY($1::text[])
         GROUP BY t.tag ORDER BY posts DESC, t.tag`,
        [tags]
    )).rows,

    /** Published posts that may have an image (a live cover, or Markdown image syntax), ranked by likes of the last 7 days, then newest. */
    featuredCandidates: async (limit = 5) => (await sql(
        `SELECT ${PUBLIC_COLS}, p.body_md AS body
         FROM community.post p ${AUTHOR} ${COVER}
         LEFT JOIN (SELECT post_id, count(*)::int AS likes FROM community.post_like WHERE created_at >= now() - interval '7 days' GROUP BY post_id) w ON w.post_id = p.id
         WHERE p.status = 'published' AND p.deleted_at IS NULL AND (ca.id IS NOT NULL OR p.body_md LIKE '%![%')
         ORDER BY COALESCE(w.likes, 0) DESC, p.published_at DESC, p.public_id DESC LIMIT $1`, [limit]
    )).rows,

    getPublishedBySlug: async (slug) => (await sql(
        `SELECT ${PUBLIC_COLS}, p.body_md AS body, p.updated_at,
                (SELECT count(*)::int FROM community.post o WHERE o.author_id = p.author_id AND o.status = 'published' AND o.deleted_at IS NULL) AS author_posts
         FROM community.post p ${AUTHOR} ${COVER}
         WHERE p.slug = $1 AND p.status = 'published' AND p.deleted_at IS NULL`, [slug]
    )).rows[0] || null,

    /** Locks a live published post so concurrent counter changes serialize. */
    lockLive: async (client, publicId) => (await client.query(
        `SELECT p.id::text AS id, p.author_id::text AS author_id, p.slug, p.title, u.public_id AS author_public_id
         FROM community.post p JOIN identity.users u ON u.id = p.author_id
         WHERE p.public_id = $1 AND p.status = 'published' AND p.deleted_at IS NULL FOR UPDATE OF p`, [publicId]
    )).rows[0] || null,

    insertLike: async (client, { postId, userId }) => (await client.query(
        `INSERT INTO community.post_like (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [postId, userId]
    )).rowCount,

    deleteLike: async (client, { postId, userId }) => (await client.query(
        `DELETE FROM community.post_like WHERE post_id = $1 AND user_id = $2`, [postId, userId]
    )).rowCount,

    bumpLikes: async (client, { postId, delta }) => (await client.query(
        `UPDATE community.post SET like_count = GREATEST(like_count + $2::int, 0) WHERE id = $1 RETURNING like_count`, [postId, delta]
    )).rows[0].like_count,

    /** 1 when the report was stored, 0 when this user already reported the post (resolved or not). */
    insertReport: async (client, { postId, userId, reason }) => (await client.query(
        `INSERT INTO community.post_report (post_id, reporter_id, reason) VALUES ($1, $2, $3) ON CONFLICT (post_id, reporter_id) DO NOTHING`, [postId, userId, reason]
    )).rowCount,

    /** Closes the post's open reports; returns how many there were. */
    resolveReports: async (client, { postId }) => (await client.query(
        `UPDATE community.post_report SET resolved_at = now() WHERE post_id = $1 AND resolved_at IS NULL`, [postId]
    )).rowCount,

    insertComment: async (client, { publicId, postId, userId, body }) => (await client.query(
        `WITH c AS (INSERT INTO community.post_comment (public_id, post_id, user_id, body) VALUES ($1, $2, $3, $4) RETURNING created_at)
         SELECT c.created_at, u.username, i.image FROM c, identity.users u LEFT JOIN profile.info i ON i.user_id = u.id WHERE u.id = $3`,
        [publicId, postId, userId, body]
    )).rows[0],

    bumpComments: async (client, { postId, delta }) => client.query(
        `UPDATE community.post SET comment_count = GREATEST(comment_count + $2::int, 0) WHERE id = $1`, [postId, delta]
    ),

    /**
     * Locks one comment with its author's public id; deleted comments are not found.
     * The post is locked first, as every other path and the purge do, so they cannot deadlock (40P01).
     */
    lockComment: async (client, publicId) => {
        const post = (await client.query(
            `SELECT p.id FROM community.post p WHERE p.id = (SELECT post_id FROM community.post_comment WHERE public_id = $1) FOR UPDATE`, [publicId]
        )).rows[0];
        if (!post) return null;
        return (await client.query(
            `SELECT c.id::text AS id, c.post_id::text AS post_id, c.is_hidden, u.public_id AS author_public_id
             FROM community.post_comment c JOIN identity.users u ON u.id = c.user_id
             WHERE c.public_id = $1 AND NOT c.is_deleted FOR UPDATE OF c`, [publicId]
        )).rows[0] || null;
    },

    markCommentDeleted: async (client, { id }) => client.query(`UPDATE community.post_comment SET is_deleted = true, updated_at = now() WHERE id = $1`, [id]),

    setCommentHidden: async (client, { id, hidden, reason }) => (await client.query(
        `UPDATE community.post_comment SET is_hidden = $2, hidden_reason = $3, updated_at = now() WHERE id = $1 RETURNING updated_at`, [id, hidden, reason]
    )).rows[0].updated_at,

    /** Visible comments of a post, newest first. */
    listComments: async ({ postId, cursor, limit }) => (await sql(
        `SELECT c.public_id AS id, c.body, c.created_at, u.public_id AS author_id, u.username AS author_username, i.image AS author_image,
                c.created_at::text AS cursor_at, c.public_id AS cursor_id
         FROM community.post_comment c JOIN community.post p ON p.id = c.post_id
              JOIN identity.users u ON u.id = c.user_id LEFT JOIN profile.info i ON i.user_id = u.id
         WHERE p.public_id = $1 AND NOT c.is_deleted AND NOT c.is_hidden
           AND ($2::timestamptz IS NULL OR (c.created_at <= $2::timestamptz AND (c.created_at, c.public_id) < ($2::timestamptz, $3::text)))
         ORDER BY c.created_at DESC, c.public_id DESC LIMIT $4`,
        [postId, cursor?.createdAt ?? null, cursor?.id ?? null, limit]
    )).rows,

    /** Moderation list: every non-deleted comment, newest first, with its post. */
    listCommentsAdmin: async ({ cursor, limit }) => (await sql(
        `SELECT c.public_id AS id, c.body, c.created_at, c.is_hidden, u.public_id AS author_id, u.username AS author_username, i.image AS author_image,
                p.public_id AS post_id, p.slug AS post_slug, p.title AS post_title, p.status AS post_status,
                p.deleted_at IS NOT NULL AS post_deleted, c.created_at::text AS cursor_at, c.public_id AS cursor_id
         FROM community.post_comment c JOIN community.post p ON p.id = c.post_id
              JOIN identity.users u ON u.id = c.user_id LEFT JOIN profile.info i ON i.user_id = u.id
         WHERE NOT c.is_deleted
           AND ($1::timestamptz IS NULL OR (c.created_at <= $1::timestamptz AND (c.created_at, c.public_id) < ($1::timestamptz, $2::text)))
         ORDER BY c.created_at DESC, c.public_id DESC LIMIT $3`,
        [cursor?.createdAt ?? null, cursor?.id ?? null, limit]
    )).rows,

    /** Counters plus the viewer's flags; userDbId null (signed out) gives all false. Any report counts, dismissed ones too. */
    viewerState: async (publicId, userDbId) => (await sql(
        `SELECT p.like_count, p.comment_count,
                EXISTS (SELECT 1 FROM community.post_like l WHERE l.post_id = p.id AND l.user_id = $2::bigint) AS liked,
                EXISTS (SELECT 1 FROM community.post_report r WHERE r.post_id = p.id AND r.reporter_id = $2::bigint) AS reported,
                COALESCE(p.author_id = $2::bigint, false) AS own
         FROM community.post p WHERE p.public_id = $1 AND p.status = 'published' AND p.deleted_at IS NULL`, [publicId, userDbId]
    )).rows[0] || null,

    /** Live counters of the published posts among `publicIds`, and whether the viewer liked each; userDbId null gives liked false. */
    feedState: async (userDbId, publicIds) => (await sql(
        `SELECT p.public_id AS id, p.like_count, p.comment_count,
                EXISTS (SELECT 1 FROM community.post_like l WHERE l.post_id = p.id AND l.user_id = $1::bigint) AS liked
         FROM community.post p WHERE p.public_id = ANY($2::text[]) AND p.status = 'published' AND p.deleted_at IS NULL`, [userDbId, publicIds]
    )).rows,

    listSitemap: async () => (await sql(
        `SELECT slug, updated_at FROM community.post
         WHERE status = 'published' AND deleted_at IS NULL ORDER BY published_at DESC, id DESC LIMIT 5000`
    )).rows,

    /** Review queues: oldest first on updated_at, published newest first on published_at. */
    listAdmin: async ({ status, cursor, limit, q }) => {
        const published = status === "published";
        const at = published ? "p.published_at" : "p.updated_at";
        const dir = published ? "DESC" : "ASC";
        return (await sql(
            `SELECT p.public_id AS id, p.slug, p.title, p.excerpt, p.status, p.reject_reason, p.hidden_reason, p.hidden_at, p.appealed_at, p.appeal_reason, p.updated_at,
                    u.public_id AS author_id, u.username AS author_username, i.image AS author_image, ${at}::text AS cursor_at, p.public_id AS cursor_id
             FROM community.post p ${AUTHOR}
             WHERE (CASE $4::text
                      WHEN 'pending' THEN p.status = 'pending' AND p.appealed_at IS NULL
                      WHEN 'appeal' THEN p.status = 'pending' AND p.appealed_at IS NOT NULL
                      ELSE p.status = $4::text END) AND p.deleted_at IS NULL
               AND ($1::timestamptz IS NULL OR (${at}, p.public_id) ${published ? "<" : ">"} ($1::timestamptz, $2::text))
               AND ($5::text IS NULL OR p.title ILIKE $5 OR u.username ILIKE $5)
             ORDER BY ${at} ${dir}, p.public_id ${dir} LIMIT $3`,
            [cursor?.createdAt ?? null, cursor?.id ?? null, limit, status, q ? likePattern(q) : null]
        )).rows;
    },

    /** Published posts with open reports: most reports first, then newest report. */
    // shortcut: the cursor is (report_count, last_report_at, id), so a static queue pages completely, but a report landing mid-paging can still move a row.
    listReported: async ({ cursor, limit, q }) => (await sql(
        `SELECT p.public_id AS id, p.slug, p.title, p.excerpt, p.status, p.reject_reason, p.hidden_reason, p.hidden_at, p.appealed_at, p.appeal_reason, p.updated_at,
                u.public_id AS author_id, u.username AS author_username, i.image AS author_image, g.report_count,
                (SELECT COALESCE(json_agg(json_build_object('reason', r.reason, 'createdAt', r.created_at) ORDER BY r.created_at DESC), '[]'::json)
                 FROM (SELECT reason, created_at FROM community.post_report WHERE post_id = p.id AND resolved_at IS NULL ORDER BY created_at DESC LIMIT 5) r) AS reports,
                g.last_report_at::text AS cursor_at, p.public_id AS cursor_id
         FROM community.post p ${AUTHOR}
              JOIN (SELECT post_id, count(*)::int AS report_count, max(created_at) AS last_report_at
                    FROM community.post_report WHERE resolved_at IS NULL GROUP BY post_id) g ON g.post_id = p.id
         WHERE p.status = 'published' AND p.deleted_at IS NULL
           AND ($1::int IS NULL OR (g.report_count, g.last_report_at, p.public_id) < ($1::int, $2::timestamptz, $3::text))
           AND ($5::text IS NULL OR p.title ILIKE $5 OR u.username ILIKE $5)
         ORDER BY g.report_count DESC, g.last_report_at DESC, p.public_id DESC LIMIT $4`,
        [cursor?.count ?? null, cursor?.createdAt ?? null, cursor?.id ?? null, limit, q ? likePattern(q) : null]
    )).rows,

    getAdmin: async (publicId) => (await sql(
        `SELECT p.public_id AS id, p.slug, p.title, p.excerpt, p.status, p.body_md AS body, p.reject_reason, p.hidden_reason, p.hidden_at, p.appealed_at, p.appeal_reason, p.updated_at,
                u.public_id AS author_id, u.username AS author_username, i.image AS author_image
         FROM community.post p ${AUTHOR} WHERE p.public_id = $1 AND p.deleted_at IS NULL`, [publicId]
    )).rows[0] || null,

    lockForModeration: async (client, publicId) => (await client.query(
        `SELECT p.id::text AS id, p.author_id::text AS author_id, p.slug, p.status, p.appealed_at, p.hidden_at, p.scheduled_at, u.public_id AS author_public_id
         FROM community.post p JOIN identity.users u ON u.id = p.author_id
         WHERE p.public_id = $1 AND p.deleted_at IS NULL FOR UPDATE OF p`, [publicId]
    )).rows[0] || null,

    // One post-publish reward per rolling 24 hours (D2). The profile lock serialises concurrent publishes; award_exp is idempotent per post.
    awardPublishExp: async (client, { authorDbId, postDbId }) => {
        await client.query(`SELECT 1 FROM profile.info WHERE user_id = $1::bigint FOR UPDATE`, [authorDbId]);
        const recent = await client.query(
            `SELECT 1 FROM profile.exp_transaction WHERE user_id = $1::bigint AND source_type = 'blog_post' AND created_at > now() - interval '24 hours' LIMIT 1`, [authorDbId]
        );
        if (recent.rowCount) return null;
        const { rows } = await client.query(
            `SELECT created, awarded, previous_level, new_level FROM public.award_exp($1::bigint, $2, 'blog_post', $3::bigint)`, [authorDbId, BLOG_PUBLISH_EXP_RULE, postDbId]
        );
        const r = rows[0];
        return r?.created ? { awarded: r.awarded, level: r.new_level, previousLevel: r.previous_level } : null;
    },

    // Once per (post, milestone): post_points dedupes on (user, source_type, source_id, action), the type carries the like count (D1).
    awardLikeMilestone: async (client, { authorDbId, postDbId, postPublicId, title, likes, points }) => (await client.query(
        `SELECT created FROM public.post_points($1::bigint, 'credit', 'earned', $2::bigint, $3::text, $4::bigint, $5::text, NULL, NULL, $6::text)`,
        [authorDbId, points, `blog_likes_${likes}`, postDbId, `blog-likes:${postPublicId}:${likes}`, `${likes} likes on "${title}"`]
    )).rows[0]?.created === true,

    // status 'scheduled' (an approved submit whose time is still ahead) keeps scheduled_at and waits for publishDue.
    approve: async (client, { id, actorDbId, appeal, status = "published" }) => (await client.query(
        `UPDATE community.post SET status = $4::text, updated_at = now(),
                approved_by = CASE WHEN $3::boolean THEN approved_by ELSE $2::bigint END,
                approved_at = CASE WHEN $3::boolean THEN approved_at ELSE now() END,
                published_at = CASE WHEN $4::text = 'published' THEN COALESCE(published_at, now()) ELSE published_at END,
                scheduled_at = CASE WHEN $4::text = 'scheduled' THEN scheduled_at END,
                hidden_at = NULL, hidden_reason = NULL
         WHERE id = $1 RETURNING updated_at`, [id, actorDbId, appeal, status]
    )).rows[0].updated_at,

    // An appeal that is rejected goes back to hidden and keeps hidden_at, so the purge clock never restarts.
    reject: async (client, { id, reason, appeal }) => (await client.query(
        `UPDATE community.post SET status = CASE WHEN $3::boolean THEN 'hidden' ELSE 'rejected' END,
                reject_reason = CASE WHEN $3::boolean THEN reject_reason ELSE $2::text END,
                scheduled_at = CASE WHEN $3::boolean THEN scheduled_at END, updated_at = now()
         WHERE id = $1 RETURNING updated_at`, [id, reason, appeal]
    )).rows[0].updated_at,

    hide: async (client, { id, reason }) => (await client.query(
        `UPDATE community.post SET status = 'hidden', hidden_at = now(), hidden_reason = $2, archived_at = NULL, updated_at = now() WHERE id = $1 RETURNING updated_at`, [id, reason]
    )).rows[0].updated_at,

    show: async (client, { id }) => (await client.query(
        `UPDATE community.post SET status = 'published', hidden_at = NULL, hidden_reason = NULL, updated_at = now() WHERE id = $1 RETURNING updated_at`, [id]
    )).rows[0].updated_at,

    // status = 'hidden' only: a pending appeal keeps its hidden_at but must survive the purge.
    lockExpiredHidden: async (client, { days, limit }) => (await client.query(
        `SELECT id::text AS id, public_id FROM community.post
         WHERE status = 'hidden' AND hidden_at < now() - make_interval(days => $1::int)
         ORDER BY hidden_at LIMIT $2 FOR UPDATE SKIP LOCKED`, [days, limit]
    )).rows,

    /**
     * Soft-deletes the batch's assets that no post, draft or revision outside the batch uses (as cover, or by URL in a body of the
     * same author, as retireOrphanImages); returns their storage rows.
     */
    retireOrphanAssets: async (client, { postIds }) => (await client.query(
        `UPDATE storage.assets a SET deleted_at = now()
         WHERE a.deleted_at IS NULL
           AND a.id IN (SELECT asset_id FROM community.post_asset WHERE post_id = ANY($1::bigint[])
                        UNION SELECT cover_asset_id FROM community.post WHERE id = ANY($1::bigint[]) AND cover_asset_id IS NOT NULL)
           AND NOT EXISTS (SELECT 1 FROM community.post_asset o WHERE o.asset_id = a.id AND o.post_id <> ALL($1::bigint[]))
           AND NOT EXISTS (SELECT 1 FROM community.post c WHERE c.cover_asset_id = a.id AND c.id <> ALL($1::bigint[]))
           AND NOT EXISTS (SELECT 1 FROM community.post_draft x WHERE x.cover_asset_id = a.id AND x.post_id <> ALL($1::bigint[]))
           AND NOT EXISTS (SELECT 1 FROM community.post_revision x WHERE x.cover_asset_id = a.id AND x.post_id <> ALL($1::bigint[]))
           AND NOT EXISTS (SELECT 1 FROM community.post x WHERE x.author_id = a.owner_id AND x.id <> ALL($1::bigint[])
                           AND position(a.external_url IN x.body_md) > 0)
           AND NOT EXISTS (SELECT 1 FROM community.post_draft x JOIN community.post q ON q.id = x.post_id
                           WHERE q.author_id = a.owner_id AND x.post_id <> ALL($1::bigint[]) AND position(a.external_url IN x.body_md) > 0)
           AND NOT EXISTS (SELECT 1 FROM community.post_revision x JOIN community.post q ON q.id = x.post_id
                           WHERE q.author_id = a.owner_id AND x.post_id <> ALL($1::bigint[]) AND position(a.external_url IN x.body_md) > 0)
         RETURNING a.provider, a.object_key AS key`, [postIds]
    )).rows,

    /**
     * Soft-deletes blog assets older than 7 days that no post, draft or revision uses (as cover, or by URL in a body of the same
     * author); returns their storage rows. shortcut: position() scans the owner's bodies, fine at nightly batch size.
     */
    retireOrphanImages: async (client, { limit, ownerId = null }) => (await client.query(
        `UPDATE storage.assets a SET deleted_at = now()
         WHERE a.id IN (
             SELECT c.id FROM storage.assets c
             WHERE c.purpose = 'blog' AND c.deleted_at IS NULL AND c.created_at < now() - interval '7 days'
               AND ($2::bigint IS NULL OR c.owner_id = $2::bigint)
               AND NOT EXISTS (SELECT 1 FROM community.post_asset x WHERE x.asset_id = c.id)
               AND NOT EXISTS (SELECT 1 FROM community.post x WHERE x.cover_asset_id = c.id)
               AND NOT EXISTS (SELECT 1 FROM community.post_draft x WHERE x.cover_asset_id = c.id)
               AND NOT EXISTS (SELECT 1 FROM community.post_revision x WHERE x.cover_asset_id = c.id)
               AND NOT EXISTS (SELECT 1 FROM community.post x WHERE x.author_id = c.owner_id AND position(c.external_url IN x.body_md) > 0)
               AND NOT EXISTS (SELECT 1 FROM community.post_draft x JOIN community.post q ON q.id = x.post_id
                               WHERE q.author_id = c.owner_id AND position(c.external_url IN x.body_md) > 0)
               AND NOT EXISTS (SELECT 1 FROM community.post_revision x JOIN community.post q ON q.id = x.post_id
                               WHERE q.author_id = c.owner_id AND position(c.external_url IN x.body_md) > 0)
             ORDER BY c.created_at LIMIT $1 FOR UPDATE OF c SKIP LOCKED)
         RETURNING a.provider, a.object_key AS key`, [limit, ownerId]
    )).rows,

    deletePosts: async (client, { ids }) => client.query(`DELETE FROM community.post WHERE id = ANY($1::bigint[])`, [ids]),

    queueStoragePurge: async (client, { files }) => (await client.query(
        `INSERT INTO identity.auth_outbox (event_type, payload) VALUES ('storage.purge', $1::jsonb) RETURNING id::text`, [JSON.stringify({ files })]
    )).rows[0].id,
};
