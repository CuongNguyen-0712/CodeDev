import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const publish = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/pusher", () => ({ publish, publishToUser: vi.fn() }));

/**
 * L8: a comment vote is broadcast to the channel of the comment's own course, never to a
 * client-supplied courseId, and a comment of a course the voter cannot see answers like a missing one.
 */
const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `cv${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

let sql, dbPool, courseService, generateSonyflake;
let voter, pub, draft, pubComment, draftComment, hiddenComment, deletedComment;
const courseIds = [];

const one = async (text, params) => (await sql(text, params)).rows[0];
const makeCourse = (publicId, status) => one(
    `INSERT INTO catalog.course (title, concept, description, instructor, public_id, language_id, category_id, level, access_model, publish_status)
     VALUES ($1::text, 'test', 'test', 'Test', $1::text, (SELECT MIN(id) FROM catalog.language), (SELECT MIN(id) FROM catalog.category), 'beginner', 'free', $2)
     RETURNING id, public_id`,
    [publicId, status]
);
const makeComment = async (course) => (await one(
    `INSERT INTO community.comment (user_id, reference_id, content) VALUES ($1, $2, 'hi') RETURNING public_id`,
    [voter.id, course.id]
)).public_id;

describe.skipIf(!hasDb)("comment vote channel and visibility (PostgreSQL)", () => {
    beforeAll(async () => {
        ({ sql, dbPool } = await import("@/lib/db"));
        ({ courseService } = await import("@/services/course.service"));
        ({ generateSonyflake } = await import("@/lib/sonyflake"));
        voter = { id: String(generateSonyflake()), publicId: `${TAG}_voter` };
        await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $2, $3)`, [voter.id, voter.publicId, `${voter.publicId}@test.invalid`]);
        pub = await makeCourse(`${TAG}-pub`, "published");
        draft = await makeCourse(`${TAG}-draft`, "unpublished");
        courseIds.push(pub.id, draft.id);
        pubComment = await makeComment(pub);
        draftComment = await makeComment(draft);
        hiddenComment = await makeComment(pub);
        deletedComment = await makeComment(pub);
        await sql(`UPDATE community.comment SET is_hidden = true WHERE public_id = $1`, [hiddenComment]);
        await sql(`UPDATE community.comment SET is_deleted = true WHERE public_id = $1`, [deletedComment]);
    });

    afterAll(async () => {
        if (!dbPool) return;
        await sql(`DELETE FROM community.voting WHERE user_id = $1`, [voter.id]);
        await sql(`DELETE FROM community.comment WHERE reference_id = ANY($1::bigint[])`, [courseIds]);
        await sql(`DELETE FROM catalog.course WHERE id = ANY($1::bigint[])`, [courseIds]);
        await sql(`DELETE FROM identity.users WHERE id = $1`, [voter.id]);
    });

    it("publishes to the comment's own course, whatever courseId the client sends", async () => {
        publish.mockClear();
        await courseService.postVotingComment({ userId: voter.publicId, commentId: pubComment, courseId: "someone-elses-course", vote: "upvote" });
        expect(publish).toHaveBeenCalledTimes(1);
        expect(publish.mock.calls[0][0]).toBe(`course-${pub.public_id}`);
    });

    it("refuses a comment of an unpublished course like a missing comment, without publishing", async () => {
        publish.mockClear();
        await expect(courseService.postVotingComment({ userId: voter.publicId, commentId: draftComment, courseId: draft.public_id, vote: "upvote" }))
            .rejects.toMatchObject({ status: 404, message: "Comment not found" });
        await expect(courseService.postVotingComment({ userId: voter.publicId, commentId: crypto.randomUUID(), vote: "upvote" }))
            .rejects.toMatchObject({ status: 404, message: "Comment not found" });
        expect(publish).not.toHaveBeenCalled();
    });

    it("refuses a hidden or deleted comment like a missing one", async () => {
        publish.mockClear();
        for (const commentId of [hiddenComment, deletedComment]) {
            await expect(courseService.postVotingComment({ userId: voter.publicId, commentId, vote: "upvote" }))
                .rejects.toMatchObject({ status: 404, message: "Comment not found" });
        }
        expect(publish).not.toHaveBeenCalled();
    });
});
