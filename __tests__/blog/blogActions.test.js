// Server actions for blog posts (like, create, edit, delete): validation, routing and limiters (runAction itself: __tests__/lists/serverAction.test.js).
import { beforeEach, describe, expect, it, vi } from "vitest";

const svc = { like: vi.fn(), unlike: vi.fn(), addComment: vi.fn(), deleteComment: vi.fn(), report: vi.fn() };
const post = { create: vi.fn(), update: vi.fn(), remove: vi.fn(), commit: vi.fn(), cancelSchedule: vi.fn(), archive: vi.fn(), unarchive: vi.fn() };
const drafts = { createDraft: vi.fn(), saveDraft: vi.fn(), listRevisions: vi.fn(), getRevision: vi.fn(), restoreRevision: vi.fn() };
vi.mock("@/services/blogDraft.service", () => ({ blogDraftService: drafts }));
vi.mock("@/services/blog.service", () => ({ blogService: post }));
vi.mock("@/services/blogInteraction.service", () => ({ blogInteractionService: svc }));
const media = { uploadBlogImage: vi.fn(async () => ({ url: "https://img/x.png", width: 10, height: 10 })) };
vi.mock("@/services/media.service", () => ({ mediaService: media }));
vi.mock("@/lib/serverAction", () => ({
    runAction: async (handler, options) => {
        try {
            return { success: true, data: await handler({ userId: "u1" }), options };
        } catch (error) {
            return { success: false, status: error.status, message: error.message };
        }
    },
}));

const { setPostLikeAction, createPostAction, updatePostAction, deletePostAction, addCommentAction, deleteCommentAction, reportPostAction } = await import("@/actions/blog.actions");
const A = await import("@/actions/blog.actions");
const { uploadBlogImageAction } = await import("@/actions/upload.actions");
const { rateLimiters } = await import("@/lib/rateLimit");
const POST = `pst_${"a".repeat(26)}`;
const draft = { title: "A long post", tags: ["frontend"], body: "Hello", coverUrl: null, submit: false };

describe("setPostLikeAction", () => {
    beforeEach(() => {
        svc.like.mockReset().mockResolvedValue({ liked: true, likeCount: 1 });
        svc.unlike.mockReset().mockResolvedValue({ liked: false, likeCount: 0 });
    });

    it("likes when liked is true, with the vote limiter", async () => {
        const result = await setPostLikeAction({ postId: POST, liked: true });
        expect(result).toMatchObject({ success: true, data: { liked: true, likeCount: 1 } });
        expect(svc.like).toHaveBeenCalledWith({ userId: "u1", postId: POST });
        expect(result.options.limiter).toBeDefined();
        expect(svc.unlike).not.toHaveBeenCalled();
    });

    it("unlikes otherwise", async () => {
        await setPostLikeAction({ postId: POST, liked: false });
        expect(svc.unlike).toHaveBeenCalledWith({ userId: "u1", postId: POST });
        expect(svc.like).not.toHaveBeenCalled();
    });

    it("returns 400 instead of rejecting when called with null", async () => {
        expect(await setPostLikeAction(null)).toMatchObject({ success: false, status: 400 });
    });

    it("rejects a malformed post id before any write", async () => {
        expect(await setPostLikeAction({ postId: "pst_../x", liked: true })).toMatchObject({ success: false, status: 400 });
        expect(svc.like).not.toHaveBeenCalled();
    });
});

describe("post write actions", () => {
    beforeEach(() => {
        post.create.mockReset().mockResolvedValue({ id: POST, slug: "a-post", status: "draft" });
        post.update.mockReset().mockResolvedValue({ id: POST, slug: "a-post", status: "draft" });
        post.remove.mockReset().mockResolvedValue({ deleted: true });
    });

    it("createPostAction parses the post and uses the blogCreate limiter", async () => {
        const result = await createPostAction(draft);
        expect(result).toMatchObject({ success: true, data: { id: POST, status: "draft" } });
        expect(post.create).toHaveBeenCalledWith({ userId: "u1", input: draft });
        expect(result.options.limiter).toBe(rateLimiters.blogCreate);
    });

    it("createPostAction accepts a 50,000-character multi-byte body", async () => {
        await createPostAction({ ...draft, body: "ả".repeat(50000) });
        expect(post.create.mock.calls[0][0].input.body).toHaveLength(50000);
    });

    it("createPostAction ignores a userId sent in the input", async () => {
        await createPostAction({ ...draft, userId: "usr_attacker" });
        expect(post.create.mock.calls[0][0].userId).toBe("u1");
        expect(post.create.mock.calls[0][0].input).not.toHaveProperty("userId");
    });

    it.each([undefined, null, {}, { title: "x" }])("createPostAction(%j) is a 400 before any write", async (input) => {
        expect(await createPostAction(input)).toMatchObject({ success: false, status: 400 });
        expect(post.create).not.toHaveBeenCalled();
    });

    it("updatePostAction checks the id first, then the patch, with the blogWrite limiter", async () => {
        expect(await updatePostAction({ id: "pst_../x", ...draft })).toMatchObject({ success: false, status: 400, message: "Invalid post id" });
        for (const bad of [undefined, null]) expect(await updatePostAction(bad)).toMatchObject({ success: false, status: 400, message: "Invalid post id" });
        expect(post.update).not.toHaveBeenCalled();
        const result = await updatePostAction({ id: POST, ...draft, appealReason: "Please look again at this" });
        expect(post.update).toHaveBeenCalledWith({ userId: "u1", postId: POST, input: { ...draft, appealReason: "Please look again at this" } });
        expect(result.options.limiter).toBe(rateLimiters.blogWrite);
    });

    it("deletePostAction removes only a well-formed id, with the blogWrite limiter", async () => {
        for (const bad of [undefined, "", "pst_x"]) expect(await deletePostAction(bad)).toMatchObject({ success: false, status: 400 });
        expect(post.remove).not.toHaveBeenCalled();
        const result = await deletePostAction(POST);
        expect(post.remove).toHaveBeenCalledWith({ userId: "u1", postId: POST });
        expect(result.options.limiter).toBe(rateLimiters.blogWrite);
    });

    it("the post routes keep only their reads", async () => {
        expect((await import("@/app/api/blog/posts/route")).POST).toBeUndefined();
        const byId = await import("@/app/api/blog/posts/[id]/route");
        expect([byId.PATCH, byId.DELETE]).toEqual([undefined, undefined]);
        expect(byId.GET).toBeTypeOf("function");
    });
});

describe("comment and report actions", () => {
    beforeEach(() => {
        svc.addComment.mockReset().mockResolvedValue({ id: "c1" });
        svc.deleteComment.mockReset().mockResolvedValue({ deleted: true });
        svc.report.mockReset().mockResolvedValue({ reported: true });
    });

    it("addCommentAction checks the post id and body, with the comment limiter", async () => {
        expect(await addCommentAction({ postId: "bad", body: "Hi" })).toMatchObject({ success: false, status: 400, message: "Invalid post id" });
        expect(await addCommentAction({ postId: POST, body: "   " })).toMatchObject({ success: false, status: 400 });
        for (const bad of [undefined, null]) expect(await addCommentAction(bad)).toMatchObject({ success: false, status: 400 });
        expect(svc.addComment).not.toHaveBeenCalled();
        const result = await addCommentAction({ postId: POST, body: "Hi", userId: "usr_attacker" });
        expect(svc.addComment).toHaveBeenCalledWith({ userId: "u1", postId: POST, input: { body: "Hi" } });
        expect(result.options.limiter).toBe(rateLimiters.comment);
    });

    it("deleteCommentAction needs a comment id, with the comment limiter", async () => {
        for (const bad of [undefined, null, "pst_x", POST]) expect(await deleteCommentAction(bad)).toMatchObject({ success: false, status: 400, message: "Invalid comment id" });
        expect(svc.deleteComment).not.toHaveBeenCalled();
        const COMMENT = `pcm_${"b".repeat(26)}`;
        const result = await deleteCommentAction(COMMENT);
        expect(svc.deleteComment).toHaveBeenCalledWith({ userId: "u1", commentId: COMMENT });
        expect(result.options.limiter).toBe(rateLimiters.comment);
    });

    it("reportPostAction needs a reason of at least 5 characters, with the feedback limiter", async () => {
        expect(await reportPostAction({ postId: POST, reason: "spam" })).toMatchObject({ success: false, status: 400 });
        for (const bad of [undefined, null]) expect(await reportPostAction(bad)).toMatchObject({ success: false, status: 400 });
        expect(svc.report).not.toHaveBeenCalled();
        const result = await reportPostAction({ postId: POST, reason: "Spam links everywhere" });
        expect(svc.report).toHaveBeenCalledWith({ userId: "u1", postId: POST, input: { reason: "Spam links everywhere" } });
        expect(result.options.limiter).toBe(rateLimiters.feedback);
    });

    it("the comments route keeps only its read", async () => {
        const mod = await import("@/app/api/blog/posts/[id]/comments/route");
        expect(mod.POST).toBeUndefined();
        expect(mod.GET).toBeTypeOf("function");
    });
});

describe("uploadBlogImageAction", () => {
    it("hands the file and the session user to mediaService, with the upload limiter", async () => {
        const file = new File(["x"], "x.png", { type: "image/png" });
        const form = new FormData();
        form.append("file", file);
        const result = await uploadBlogImageAction(form);
        expect(result).toMatchObject({ success: true, data: { url: "https://img/x.png" } });
        expect(media.uploadBlogImage).toHaveBeenCalledWith({ userId: "u1", file: expect.any(File) });
        expect(result.options.limiter).toBe(rateLimiters.upload);
    });
});

describe("draft, commit, revision, schedule and archive actions", () => {
    beforeEach(() => { for (const f of [...Object.values(drafts), ...Object.values(post)]) f.mockReset().mockResolvedValue({ ok: true }); });

    it("createDraftAction uses blogCreate", async () => {
        const r = await A.createDraftAction();
        expect(drafts.createDraft).toHaveBeenCalledWith({ userId: "u1" });
        expect(r.options.limiter).toBe(rateLimiters.blogCreate);
    });

    it("saveDraftAction passes the content, coerces expectedVersion and uses blogAutosave", async () => {
        const r = await A.saveDraftAction({ id: POST, expectedVersion: "3", title: "T", body: "b", tags: ["x"], coverUrl: null, checkpoint: true });
        expect(drafts.saveDraft).toHaveBeenCalledWith({ userId: "u1", postId: POST, expectedVersion: 3, input: { title: "T", body: "b", tags: ["x"], coverUrl: null }, checkpoint: true });
        expect(r.options.limiter).toBe(rateLimiters.blogAutosave);
        expect(rateLimiters.blogAutosave).not.toBe(rateLimiters.blogWrite);
    });

    it.each([0, -1, 1.5, "abc", null, undefined])("rejects expectedVersion %s with 400", async (v) => {
        expect(await A.saveDraftAction({ id: POST, expectedVersion: v, title: "", body: "", tags: [] })).toMatchObject({ success: false, status: 400 });
        expect(await A.restoreRevisionAction({ id: POST, revisionId: 1, expectedVersion: v })).toMatchObject({ success: false, status: 400 });
        expect(drafts.saveDraft).not.toHaveBeenCalled();
    });

    it("rejects an invalid id with 400 on every action", async () => {
        const bad = "pst_x";
        const calls = [
            A.saveDraftAction({ id: bad, expectedVersion: 1 }), A.commitPostAction({ id: bad, expectedVersion: 1, submit: false }),
            A.listRevisionsAction({ id: bad }), A.getRevisionAction({ id: bad, revisionId: 1 }),
            A.restoreRevisionAction({ id: bad, revisionId: 1, expectedVersion: 1 }),
            A.cancelScheduleAction(bad), A.archivePostAction(bad), A.unarchivePostAction(bad),
        ];
        for (const r of await Promise.all(calls)) expect(r).toMatchObject({ success: false, status: 400 });
    });

    it("commitPostAction parses the options and uses blogWrite", async () => {
        const r = await A.commitPostAction({ id: POST, expectedVersion: 2, submit: true, scheduleAt: "2030-01-01T00:00:00Z" });
        expect(post.commit).toHaveBeenCalledWith({ userId: "u1", postId: POST, expectedVersion: 2, input: { submit: true, scheduleAt: "2030-01-01T00:00:00Z" } });
        expect(r.options.limiter).toBe(rateLimiters.blogWrite);
        expect(await A.commitPostAction({ id: POST, expectedVersion: 2, submit: "yes" })).toMatchObject({ success: false, status: 400 });
    });

    it("revision actions pass a numeric revisionId and reject others before the service", async () => {
        await A.getRevisionAction({ id: POST, revisionId: "7" });
        expect(drafts.getRevision).toHaveBeenCalledWith({ userId: "u1", postId: POST, revisionId: 7 });
        await A.restoreRevisionAction({ id: POST, revisionId: 7, expectedVersion: 4 });
        expect(drafts.restoreRevision).toHaveBeenCalledWith({ userId: "u1", postId: POST, revisionId: 7, expectedVersion: 4 });
        await A.listRevisionsAction({ id: POST });
        expect(drafts.listRevisions).toHaveBeenCalledWith({ userId: "u1", postId: POST });
        for (const revisionId of ["1; DROP", 0, -2, 1.2, undefined]) {
            expect(await A.getRevisionAction({ id: POST, revisionId })).toMatchObject({ success: false, status: 400 });
        }
        expect(drafts.getRevision).toHaveBeenCalledTimes(1);
    });

    it("cancel, archive and unarchive call the service with blogWrite", async () => {
        for (const [action, fn] of [[A.cancelScheduleAction, post.cancelSchedule], [A.archivePostAction, post.archive], [A.unarchivePostAction, post.unarchive]]) {
            const r = await action(POST);
            expect(fn).toHaveBeenCalledWith({ userId: "u1", postId: POST });
            expect(r.options.limiter).toBe(rateLimiters.blogWrite);
        }
    });

    it("passes a service 409 through unchanged", async () => {
        const { ApiError } = await import("@/lib/error/apiError");
        post.archive.mockRejectedValue(new ApiError("Not allowed from draft", 409));
        expect(await A.archivePostAction(POST)).toMatchObject({ success: false, status: 409 });
    });
});
