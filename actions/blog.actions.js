'use server';

import { ApiError } from "@/lib/error/apiError";
import { rateLimiters } from "@/lib/rateLimit";
import { runAction } from "@/lib/serverAction";
import { commentInputSchema, commitInputSchema, postInputSchema, postPatchSchema, reportSchema } from "@/lib/validation/blog";
import { parseOrThrow } from "@/lib/validation/premium";
import { blogDraftService } from "@/services/blogDraft.service";
import { blogService } from "@/services/blog.service";
import { blogInteractionService } from "@/services/blogInteraction.service";

const POST_ID = /^pst_[0-9a-z]{26}$/;
const postIdOf = (value) => {
    if (!POST_ID.test(String(value ?? ""))) throw new ApiError("Invalid post id", 400);
    return value;
};
const COMMENT_ID = /^pcm_[0-9a-z]{26}$/;

// Create a draft, or submit it for review. Returns { id, slug, status, rewards? }.
export async function createPostAction(input) {
    return runAction(
        async ({ userId }) => blogService.create({ userId, input: parseOrThrow(postInputSchema, input) }),
        { limiter: rateLimiters.blogCreate, context: "createPostAction" }
    );
}

// Edit or resubmit an own post: { id, title, tags, body, submit, appealReason? }.
export async function updatePostAction(arg) {
    return runAction(
        async ({ userId }) => {
            const { id, ...input } = arg ?? {};
            const postId = postIdOf(id);
            return blogService.update({ userId, postId, input: parseOrThrow(postPatchSchema, input) });
        },
        { limiter: rateLimiters.blogWrite, context: "updatePostAction" }
    );
}

// A positive integer (numeric strings accepted), or 400.
const positiveInt = (value, label) => {
    const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
    if (!Number.isSafeInteger(n) || n < 1) throw new ApiError(`Invalid ${label}`, 400);
    return n;
};

// Start an empty working draft. Returns { id, version }.
export async function createDraftAction() {
    return runAction(
        async ({ userId }) => blogDraftService.createDraft({ userId }),
        { limiter: rateLimiters.blogCreate, context: "createDraftAction" }
    );
}

// Autosave: { id, expectedVersion, title, body, tags, coverUrl, checkpoint? }. A 409 carries details.draft.
export async function saveDraftAction(arg) {
    return runAction(async ({ userId }) => {
        const { id, expectedVersion, checkpoint, ...input } = arg ?? {};
        const postId = postIdOf(id);
        return blogDraftService.saveDraft({ userId, postId, expectedVersion: positiveInt(expectedVersion, "version"), input, checkpoint: checkpoint === true });
    }, { limiter: rateLimiters.blogAutosave, context: "saveDraftAction" });
}

// Publish, schedule or submit the working draft: { id, expectedVersion, submit, appealReason?, scheduleAt? }.
export async function commitPostAction(arg) {
    return runAction(async ({ userId }) => {
        const { id, expectedVersion, ...input } = arg ?? {};
        const postId = postIdOf(id);
        return blogService.commit({ userId, postId, expectedVersion: positiveInt(expectedVersion, "version"), input: parseOrThrow(commitInputSchema, input) });
    }, { limiter: rateLimiters.blogWrite, context: "commitPostAction" });
}

export async function listRevisionsAction(arg) {
    return runAction(
        async ({ userId }) => blogDraftService.listRevisions({ userId, postId: postIdOf(arg?.id) }),
        { limiter: rateLimiters.blogWrite, context: "listRevisionsAction" }
    );
}

export async function getRevisionAction(arg) {
    return runAction(async ({ userId }) => {
        const postId = postIdOf(arg?.id);
        return blogDraftService.getRevision({ userId, postId, revisionId: positiveInt(arg?.revisionId, "revision id") });
    }, { limiter: rateLimiters.blogWrite, context: "getRevisionAction" });
}

export async function restoreRevisionAction(arg) {
    return runAction(async ({ userId }) => {
        const postId = postIdOf(arg?.id);
        return blogDraftService.restoreRevision({
            userId, postId,
            revisionId: positiveInt(arg?.revisionId, "revision id"),
            expectedVersion: positiveInt(arg?.expectedVersion, "version"),
        });
    }, { limiter: rateLimiters.blogWrite, context: "restoreRevisionAction" });
}

// Owner status moves; the service answers 409 from the wrong status.
const statusMove = (context, method, id) => runAction(
    async ({ userId }) => blogService[method]({ userId, postId: postIdOf(id) }),
    { limiter: rateLimiters.blogWrite, context }
);
export async function cancelScheduleAction(id) { return statusMove("cancelScheduleAction", "cancelSchedule", id); }
export async function archivePostAction(id) { return statusMove("archivePostAction", "archive", id); }
export async function unarchivePostAction(id) { return statusMove("unarchivePostAction", "unarchive", id); }

// Remove an own post.
export async function deletePostAction(id) {
    return runAction(
        async ({ userId }) => blogService.remove({ userId, postId: postIdOf(id) }),
        { limiter: rateLimiters.blogWrite, context: "deletePostAction" }
    );
}

// Like or unlike a published post; both are idempotent and return { liked, likeCount }.
export async function setPostLikeAction(arg) {
    return runAction(async ({ userId }) => {
        const { postId, liked } = arg ?? {};
        postIdOf(postId);
        return liked === true
            ? blogInteractionService.like({ userId, postId })
            : blogInteractionService.unlike({ userId, postId });
    }, { limiter: rateLimiters.vote, context: "setPostLikeAction" });
}

// Comment on a published post: { postId, body }. Returns the new comment { id, body, createdAt, author, own }.
export async function addCommentAction(arg) {
    return runAction(async ({ userId }) => {
        const { postId, body } = arg ?? {};
        postIdOf(postId);
        return blogInteractionService.addComment({ userId, postId, input: parseOrThrow(commentInputSchema, { body }) });
    }, { limiter: rateLimiters.comment, context: "addCommentAction" });
}

// The author removes their own comment.
export async function deleteCommentAction(commentId) {
    return runAction(async ({ userId }) => {
        if (!COMMENT_ID.test(String(commentId ?? ""))) throw new ApiError("Invalid comment id", 400);
        return blogInteractionService.deleteComment({ userId, commentId });
    }, { limiter: rateLimiters.comment, context: "deleteCommentAction" });
}

// Report a published post for moderators: { postId, reason }.
export async function reportPostAction(arg) {
    return runAction(async ({ userId }) => {
        const { postId, reason } = arg ?? {};
        postIdOf(postId);
        return blogInteractionService.report({ userId, postId, input: parseOrThrow(reportSchema, { reason }) });
    }, { limiter: rateLimiters.feedback, context: "reportPostAction" });
}
