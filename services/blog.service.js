import { ulid } from "ulid";

import { blogDb } from "@/db/blog.db";
import { userDb } from "@/db/user.db";
import { BLOG_LIMITS, coverImage, extractImageUrls, makeExcerpt, postSlug, readingMinutes } from "@/lib/blog/text.mjs";
import { MAJOR_SLUGS, majorTopics } from "@/lib/blog/majors.mjs";
import { mediaOrigins } from "@/lib/media/mediaOrigins.mjs";
import { scheduleBlogPublish } from "@/lib/blog/publishEvent";
import { checkScheduleAt } from "@/lib/blog/scheduleCheck.mjs";
import { nextStatus } from "@/lib/blog/status.mjs";
import { withTransaction } from "@/lib/dbTransaction";
import { ApiError } from "@/lib/error/apiError";
import { decodeCursor, encodeCursor, pageOf } from "@/lib/keysetCursor";
import { revalidateBlog } from "@/lib/pageCache";
import { commitInputSchema, postInputSchema } from "@/lib/validation/blog";
import { parseOrThrow } from "@/lib/validation/premium";
import { dispatchAuthOutbox } from "@/services/authOutbox.service";
import { assertEditable, draftConflict, snapshot } from "@/services/blogDraft.service";
import { notificationService } from "@/services/notification.service";

const PAGE = 12;
const DAY = 86400000;

const purgeDays = Number(process.env.BLOG_HIDDEN_PURGE_DAYS);
/** Days a hidden post is kept before the purge job deletes it. */
export const BLOG_HIDDEN_PURGE_DAYS = Number.isInteger(purgeDays) && purgeDays > 0 ? purgeDays : 30;

/** When a hidden post is deleted: hidden_at plus the grace period. */
export const purgeAtOf = (status, hiddenAt) => (status === "hidden" && hiddenAt ? new Date(new Date(hiddenAt).getTime() + BLOG_HIDDEN_PURGE_DAYS * DAY) : null);

const POST_ID = /^pst_[0-9a-z]{26}$/;
const encodeTopCursor = (last) => Buffer.from(JSON.stringify([last.like_count, last.cursor_at, last.cursor_id])).toString("base64url");
function decodeTopCursor(raw) {
    if (!raw) return null;
    try {
        const [likeCount, createdAt, id] = JSON.parse(Buffer.from(String(raw), "base64url").toString("utf-8"));
        if (Number.isInteger(likeCount) && likeCount >= 0 && /^\d{4}-\d{2}-\d{2}[ T][\d:.+-]{8,22}$/.test(createdAt) && POST_ID.test(id)) return { likeCount, createdAt, id };
    } catch {
        // fall through
    }
    throw new ApiError("Invalid cursor", 400);
}

const notFound = () => new ApiError("Post not found", 404);
const author = (row) => ({ id: row.author_id, username: row.author_username, image: row.author_image, ...(row.author_posts !== undefined && { posts: row.author_posts }) });
const publicPost = (row) => ({
    id: row.id, slug: row.slug, title: row.title, excerpt: row.excerpt, tags: row.tags, publishedAt: row.published_at,
    likeCount: row.like_count, commentCount: row.comment_count, readingMinutes: readingMinutes(row.body), cover: row.cover_url ?? coverImage(row.body, mediaOrigins()), author: author(row),
});

function checkImages(body) {
    const urls = extractImageUrls(body);
    if (urls.length > BLOG_LIMITS.images) throw new ApiError(`At most ${BLOG_LIMITS.images} images per post`, 400);
    return urls;
}

// Ruling R: every image must be one of the author's own live blog uploads; throwing rolls the write back.
async function linkImages(client, { postDbId, authorDbId, urls }) {
    const matched = new Set(await blogDb.replaceAssets(client, { postDbId, authorDbId, urls }));
    if (urls.some((url) => !matched.has(url))) throw new ApiError("Images must be uploaded to CodeDev", 400);
}

async function requireVerified(userId) {
    if (!(await userDb.isEmailVerified({ userId }))) throw new ApiError("Verify your email to write on the blog", 403);
}

/**
 * The write core shared by create/update and commit, inside the caller's transaction: status, content, images, cover,
 * publish reward. current null means create. regenSlug: rebuild the slug from the title while the post was never published.
 */
async function applyWrite(client, { user, current, input, scheduleAt = null, regenSlug = false }) {
    const { status, appeal, scheduledAt } = nextStatus({
        current: current?.status ?? null, submit: input.submit, trusted: await blogDb.isTrusted(user.id, client),
        appealing: Boolean(input.appealReason), appealedAt: current?.appealed_at ?? null, scheduleAt,
    });
    const urls = checkImages(input.body);
    const fields = { title: input.title, excerpt: makeExcerpt(input.body), body: input.body, tags: input.tags, status };
    let publicId = current?.public_id, dbId = current?.id, slug = current?.slug;
    if (current) {
        if (regenSlug && !current.published_at) slug = postSlug(input.title, publicId);
        await blogDb.update(client, { id: dbId, ...fields, appeal, appealReason: input.appealReason ?? null, slug, scheduledAt });
    } else {
        publicId = `pst_${ulid().toLowerCase()}`;
        slug = postSlug(input.title, publicId);
        ({ id: dbId } = await blogDb.insert(client, { publicId, authorDbId: user.id, slug, ...fields }));
    }
    const coverUrl = input.coverUrl ?? null;
    await linkImages(client, { postDbId: dbId, authorDbId: user.id, urls: [...new Set([...urls, coverUrl].filter(Boolean))] });
    if (!(await blogDb.setCover(client, { postDbId: dbId, authorDbId: user.id, url: coverUrl }))) throw new ApiError("Cover must be uploaded to CodeDev", 400);
    const reward = status === "published" && current?.status !== "published"
        ? await blogDb.awardPublishExp(client, { authorDbId: user.id, postDbId: dbId }) : null;
    // Mirrors blogDb.update: a plain save keeps the time while the status stays.
    const keptAt = scheduledAt ?? (current?.status === status ? current.scheduled_at : null);
    return { id: publicId, slug, status, scheduledAt: keptAt ?? null, wasPublished: current?.status === "published", reward };
}

// After the transaction: revalidate, tell the author about rewards, shape the reply (extra: fields only commit returns).
async function finishWrite(userId, result, extra = {}) {
    revalidateAfter(result);
    if (result.status === "scheduled" && result.scheduledAt) await scheduleBlogPublish(result.scheduledAt);
    const { id, slug, status, reward } = result;
    const out = { id, slug, status, ...extra };
    if (!reward) return out;
    await notificationService.notifyRewards(userId, { level: reward.level, previousLevel: reward.previousLevel });
    return { ...out, rewards: { awardedExp: reward.awarded, level: reward.level, previousLevel: reward.previousLevel } };
}

// One transaction for create and update; postId null means create.
async function write({ userId, postId = null, input }) {
    await requireVerified(userId);
    const result = await withTransaction(async (client) => {
        const user = await blogDb.userByPublicId(client, userId);
        if (!user) throw notFound();
        const current = postId ? await blogDb.lockOwn(client, { authorDbId: user.id, publicId: postId }) : null;
        if (postId && (!current || current.deleted_at)) throw notFound();
        return applyWrite(client, { user, current, input });
    });
    return finishWrite(userId, result);
}

/** Copies the working draft into the public post (lock order: post, then post_draft), then snapshots it as the `commit` revision. */
async function commit({ userId, postId, expectedVersion, input }) {
    const opts = parseOrThrow(commitInputSchema, input);
    const scheduleAt = opts.scheduleAt ? checkScheduleAt(opts.scheduleAt) : null;
    await requireVerified(userId);
    const result = await withTransaction(async (client) => {
        const user = await blogDb.userByPublicId(client, userId);
        const current = user && await blogDb.lockOwn(client, { authorDbId: user.id, publicId: postId });
        if (!current || current.deleted_at) throw notFound();
        // A hidden post may still be appealed; nextStatus answers 403 to anything else.
        if (current.status !== "hidden") assertEditable(current);
        await blogDb.ensureDraft(client, { authorDbId: user.id, publicId: postId });
        const draft = await blogDb.lockDraft(client, current.id);
        if (draft.version !== expectedVersion) throw draftConflict(draft);
        const content = parseOrThrow(postInputSchema, { title: draft.title, tags: draft.tags, body: draft.body, coverUrl: draft.cover_url, submit: opts.submit });
        const out = await applyWrite(client, { user, current, input: { ...content, appealReason: opts.appealReason }, scheduleAt, regenSlug: true });
        await snapshot(client, { postDbId: current.id, reason: "commit", authorDbId: user.id });
        await blogDb.markCommitted(client, { postDbId: current.id, version: draft.version });
        return { ...out, version: draft.version };
    });
    return finishWrite(userId, result, { version: result.version, ...(result.scheduledAt && { scheduledAt: result.scheduledAt }) });
}

// Owner status moves without content (cancel schedule, archive, unarchive); 409 unless the post is in `from`.
async function move({ userId, postId, from, to }) {
    await withTransaction(async (client) => {
        const user = await blogDb.userByPublicId(client, userId);
        const post = user && await blogDb.lockOwn(client, { authorDbId: user.id, publicId: postId });
        if (!post || post.deleted_at) throw notFound();
        if (post.status !== from) throw new ApiError(`Not allowed from ${post.status}`, 409);
        await blogDb.setStatus(client, { id: post.id, status: to });
    });
    if (from === "published" || to === "published") revalidateBlog(postId, { immediate: true });
    return { status: to };
}

// Only an edit of a live post may be served stale once; a post that appears or disappears expires at once.
function revalidateAfter({ id, status, wasPublished }) {
    if (status === "published" || wasPublished) revalidateBlog(id, { immediate: !(wasPublished && status === "published") });
}

export const blogService = {
    create: ({ userId, input }) => write({ userId, input }),

    update: ({ userId, postId, input }) => write({ userId, postId, input }),

    commit,

    cancelSchedule: ({ userId, postId }) => move({ userId, postId, from: "scheduled", to: "draft" }),

    archive: ({ userId, postId }) => move({ userId, postId, from: "published", to: "archived" }),

    unarchive: ({ userId, postId }) => move({ userId, postId, from: "archived", to: "published" }),

    /** Publishes scheduled posts that are due, at their scheduled time; locked rows are skipped, so runs never overlap. */
    publishDue: async ({ limit = 50 } = {}) => {
        const posts = await withTransaction(async (client) => {
            const due = await blogDb.lockDue(client, limit);
            if (!due.length) return due;
            await blogDb.publishScheduled(client, due.map((post) => post.id));
            // Author order: overlapping runs take the profile.info locks in the same order, so they cannot deadlock.
            due.sort((x, y) => (BigInt(x.author_id) < BigInt(y.author_id) ? -1 : BigInt(x.author_id) > BigInt(y.author_id) ? 1 : 0));
            for (const post of due) post.reward = await blogDb.awardPublishExp(client, { authorDbId: post.author_id, postDbId: post.id });
            return due;
        });
        for (const post of posts) {
            try {
                revalidateBlog(post.public_id, { immediate: true });
                await notificationService.notify(post.author_public_id, {
                    kind: "system", title: "Post published", message: "Your scheduled post is now live on the blog.",
                    link: `/blog/${post.slug}`, dedupeKey: `blog:${post.public_id}:scheduled-publish`,
                });
                if (post.reward) await notificationService.notifyRewards(post.author_public_id, { level: post.reward.level, previousLevel: post.reward.previousLevel });
            } catch (error) {
                console.error(`[blog-publish-due] after-commit step failed for ${post.public_id}`, error);
            }
        }
        return { published: posts.length };
    },

    remove: async ({ userId, postId }) => {
        const result = await withTransaction(async (client) => {
            const user = await blogDb.userByPublicId(client, userId);
            const current = user && await blogDb.lockOwn(client, { authorDbId: user.id, publicId: postId });
            if (!current || current.deleted_at) throw notFound();
            await blogDb.softDelete(client, { id: current.id });
            return { id: postId, status: "deleted", wasPublished: current.status === "published" };
        });
        revalidateAfter(result);
        return { deleted: true };
    },

    listMine: async ({ userId }) => {
        const authorDbId = await blogDb.userDbId(userId);
        if (!authorDbId) return { trusted: false, items: [] };
        const [trusted, rows] = await Promise.all([blogDb.isTrusted(authorDbId), blogDb.listMine(authorDbId)]);
        return {
            trusted,
            items: rows.map((row) => ({
                id: row.id, slug: row.slug, title: row.title, excerpt: row.excerpt, status: row.status, rejectReason: row.reject_reason,
                hiddenReason: row.hidden_reason, hiddenAt: row.hidden_at, appealedAt: row.appealed_at,
                purgeAt: purgeAtOf(row.status, row.hidden_at),
                tags: row.tags, cover: row.cover_url ?? coverImage(row.body, mediaOrigins()),
                updatedAt: row.updated_at, likeCount: row.like_count, commentCount: row.comment_count,
                scheduledAt: row.scheduled_at, archivedAt: row.archived_at, hasUnpublishedChanges: row.has_unpublished_changes,
            })),
        };
    },

    getOwn: async ({ userId, postId }) => {
        const authorDbId = await blogDb.userDbId(userId);
        let row = authorDbId && await blogDb.getOwn(authorDbId, postId);
        if (!row) throw notFound();
        if (!row.has_draft) {
            await blogDb.ensureDraft(null, { authorDbId, publicId: postId });
            row = await blogDb.getOwn(authorDbId, postId);
            if (!row) throw notFound();
        }
        return {
            id: row.id, slug: row.slug, title: row.title, tags: row.tags, body: row.body, status: row.status,
            rejectReason: row.reject_reason, hiddenReason: row.hidden_reason, appealedAt: row.appealed_at, coverUrl: row.cover_url,
            scheduledAt: row.scheduled_at, archivedAt: row.archived_at, publishedAt: row.published_at,
            draft: row.has_draft ? {
                title: row.draft_title, body: row.draft_body, tags: row.draft_tags, coverUrl: row.draft_cover_url,
                version: row.draft_version, committedVersion: row.draft_committed_version, savedAt: row.draft_saved_at,
            } : null,
        };
    },

    listPublished: async ({ tag = null, sort = "new", q = null, cursor = null } = {}) => {
        const top = sort === "top";
        const rows = await blogDb.listPublished({ tag, sort, q, cursor: top ? decodeTopCursor(cursor) : decodeCursor(cursor, POST_ID), limit: PAGE + 1 });
        const { items, nextCursor } = pageOf(rows, PAGE, top ? encodeTopCursor : (last) => encodeCursor(last.cursor_at, last.cursor_id));
        return { items: items.map(publicPost), nextCursor };
    },

    /** Topics for the feed's filter: every major in display order with its published post count, { name, posts }. */
    listTopics: async () => majorTopics(await blogDb.tagCounts(MAJOR_SLUGS)),

    /** The post with an image that has the most likes this week (newest first on ties); null when no post has one. */
    // SQL keeps only posts that may have an image; publicPost decides (a body image must come from an allowed origin).
    getFeatured: async () => (await blogDb.featuredCandidates(5)).map(publicPost).find((post) => post.cover) ?? null,

    getPublishedBySlug: async (slug) => {
        const row = await blogDb.getPublishedBySlug(slug);
        return row && { ...publicPost(row), body: row.body, updatedAt: row.updated_at };
    },

    listSitemap: async () => (await blogDb.listSitemap()).map((r) => ({ slug: r.slug, updatedAt: r.updated_at })),

    /** Deletes posts hidden for more than `days`, with the assets only they used; storage files go through the outbox. */
    runHiddenPurge: async ({ limit = 50, days = BLOG_HIDDEN_PURGE_DAYS } = {}) => {
        const result = await withTransaction(async (client) => {
            const posts = await blogDb.lockExpiredHidden(client, { days, limit });
            if (!posts.length) return { posts, files: [], outboxIds: [] };
            const ids = posts.map((post) => post.id);
            const files = (await blogDb.retireOrphanAssets(client, { postIds: ids })).filter((f) => f.key).map((f) => ({ provider: f.provider, key: f.key, bucket: null }));
            await blogDb.deletePosts(client, { ids });
            return { posts, files, outboxIds: files.length ? [await blogDb.queueStoragePurge(client, { files })] : [] };
        });
        if (result.outboxIds.length) {
            // The rows are committed; the outbox worker retries anything undelivered.
            await dispatchAuthOutbox(result.outboxIds).catch((error) => console.error("[blog-purge] outbox dispatch failed", error));
        }
        result.posts.forEach((post) => revalidateBlog(post.public_id, { immediate: true }));
        return { purged: result.posts.length, files: result.files.length, outboxIds: result.outboxIds };
    },

    /** Soft-deletes orphaned blog images (blogDb.retireOrphanImages); storage files go through the outbox. ownerId scopes a run (tests). */
    retireOrphanImages: async ({ limit = 100, ownerId = null } = {}) => {
        const result = await withTransaction(async (client) => {
            const rows = await blogDb.retireOrphanImages(client, { limit, ownerId });
            const files = rows.filter((f) => f.key).map((f) => ({ provider: f.provider, key: f.key, bucket: null }));
            return { retired: rows.length, files, outboxIds: files.length ? [await blogDb.queueStoragePurge(client, { files })] : [] };
        });
        if (result.outboxIds.length) await dispatchAuthOutbox(result.outboxIds).catch((error) => console.error("[blog-orphans] outbox dispatch failed", error));
        return { retired: result.retired, files: result.files.length, outboxIds: result.outboxIds };
    },
};
