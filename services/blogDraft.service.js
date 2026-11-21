import { ulid } from "ulid";

import { blogDb } from "@/db/blog.db";
import { userDb } from "@/db/user.db";
import { postSlug } from "@/lib/blog/text.mjs";
import { withTransaction } from "@/lib/dbTransaction";
import { ApiError } from "@/lib/error/apiError";
import { draftInputSchema } from "@/lib/validation/blog";
import { parseOrThrow } from "@/lib/validation/premium";

const notFound = () => new ApiError("Post not found", 404);

const draftOut = (row) => ({ version: row.version, savedAt: row.saved_at, title: row.title, body: row.body, tags: row.tags, coverUrl: row.cover_url });

async function requireVerified(userId) {
    if (!(await userDb.isEmailVerified({ userId }))) throw new ApiError("Verify your email to write on the blog", 403);
}

/** The author's live post (404 otherwise). */
async function ownPost(client, { userId, postId }) {
    const user = client ? await blogDb.userByPublicId(client, userId) : { id: await blogDb.userDbId(userId) };
    const post = user?.id && await blogDb.ownPostState(client, { authorDbId: user.id, publicId: postId });
    if (!post || post.deleted_at) throw notFound();
    return { user, post };
}

/** 409 carrying the server copy, so the editor can merge. */
export const draftConflict = (draft) => new ApiError("The draft was changed elsewhere", 409, { code: "DRAFT_CONFLICT", details: { draft: draftOut(draft) } });

// Hidden: 403 once its one appeal is used; before that the author may edit the draft the appeal sends.
// Under appeal: 409 without details.draft, so it never reads as a version conflict.
export function assertEditable(post) {
    if (post.status === "hidden" && post.appealed_at) throw new ApiError("This post cannot be edited right now", 403);
    if (post.status === "pending" && post.appealed_at) throw new ApiError("This post is waiting for its appeal review", 409, { code: "APPEAL_PENDING" });
}

/**
 * Snapshots the working copy as a revision. Content equal to the newest revision is not stored again,
 * but a commit upgrades that revision's reason. Keeps the newest 50 plus the newest commit. Returns true when a row was added.
 */
export async function snapshot(client, { postDbId, reason, authorDbId }) {
    const last = await blogDb.latestRevision(client, postDbId);
    if (last?.same) {
        if (reason === "commit" && last.reason !== "commit") await blogDb.setRevisionReason(client, { id: last.id, reason });
        await blogDb.stampRevisionAt(client, postDbId);
        return false;
    }
    await blogDb.insertRevision(client, { postDbId, reason, authorDbId });
    await blogDb.trimRevisions(client, { postDbId });
    return true;
}

export const blogDraftService = {
    createDraft: async ({ userId }) => {
        await requireVerified(userId);
        return withTransaction(async (client) => {
            const user = await blogDb.userByPublicId(client, userId);
            if (!user) throw notFound();
            const publicId = `pst_${ulid().toLowerCase()}`;
            const { version } = await blogDb.insertDraftPost(client, { publicId, authorDbId: user.id, slug: postSlug("", publicId) });
            return { id: publicId, version };
        });
    },

    /** Autosave: writes only post_draft (never the public post, no revalidation); a revision only on checkpoint or when one is due. */
    saveDraft: async ({ userId, postId, expectedVersion, input, checkpoint = false }) => {
        const data = parseOrThrow(draftInputSchema, input);
        await requireVerified(userId);
        return withTransaction(async (client) => {
            const { user, post } = await ownPost(client, { userId, postId });
            assertEditable(post);
            const revise = checkpoint || post.revision_due;
            if (revise) await blogDb.sharePost(client, post.id);
            const saved = await blogDb.updateDraft(client, {
                postDbId: post.id, authorDbId: user.id, expectedVersion,
                title: data.title, body: data.body, tags: data.tags, coverUrl: data.coverUrl,
            });
            if (!saved) {
                const draft = await blogDb.lockDraft(client, post.id);
                if (!draft) throw notFound();
                throw draftConflict(draft);
            }
            if (!saved.cover_ok) throw new ApiError("Cover must be uploaded to CodeDev", 400);
            if (revise) await snapshot(client, { postDbId: post.id, reason: checkpoint ? "manual" : "periodic", authorDbId: user.id });
            return { version: saved.version, savedAt: saved.saved_at };
        });
    },

    listRevisions: async ({ userId, postId }) => {
        const { post } = await ownPost(null, { userId, postId });
        return (await blogDb.listRevisions(post.id)).map((r) => ({
            id: r.id, reason: r.reason, draftVersion: r.draft_version, createdAt: r.created_at, title: r.title, words: r.words, live: r.live,
        }));
    },

    getRevision: async ({ userId, postId, revisionId }) => {
        const { post } = await ownPost(null, { userId, postId });
        const r = await blogDb.getRevision(null, { postDbId: post.id, revisionId });
        if (!r) throw new ApiError("Revision not found", 404);
        return { id: r.id, reason: r.reason, title: r.title, body: r.body, tags: r.tags, coverUrl: r.cover_url, createdAt: r.created_at };
    },

    /** Snapshots the current draft as a `restore` revision, then copies the chosen revision in; the public post is untouched. */
    restoreRevision: async ({ userId, postId, revisionId, expectedVersion }) => {
        await requireVerified(userId);
        return withTransaction(async (client) => {
            const user = await blogDb.userByPublicId(client, userId);
            const post = user && await blogDb.lockOwn(client, { authorDbId: user.id, publicId: postId });
            if (!post || post.deleted_at) throw notFound();
            assertEditable(post);
            const draft = await blogDb.lockDraft(client, post.id);
            if (!draft) throw notFound();
            if (draft.version !== expectedVersion) throw draftConflict(draft);
            const revision = await blogDb.getRevision(client, { postDbId: post.id, revisionId });
            if (!revision) throw new ApiError("Revision not found", 404);
            await snapshot(client, { postDbId: post.id, reason: "restore", authorDbId: user.id });
            const saved = await blogDb.copyRevision(client, { postDbId: post.id, authorDbId: user.id, expectedVersion, revision });
            return { ...draftOut(revision), version: saved.version, savedAt: saved.saved_at, coverUrl: saved.has_cover ? revision.cover_url : null };
        });
    },
};
