// Sidebar waiting-work counts (admin P10): one number per kind, only the kinds the admin may open.
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/pageCache", () => ({ revalidateBlog: vi.fn() }));

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `ac${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
const ulid26 = () => crypto.randomBytes(16).toString("hex").slice(0, 26);

describe.skipIf(!hasDb)("admin counts (PostgreSQL)", () => {
    let sql, adminCountsService, adminBlogService, adminChatService, adminRunService, adminFeedbackService, adminOpsService, userId, challengeId, conversationId, n = 0;
    const all = { id: "1", permissions: new Set(["blog.moderate", "chat.moderate", "feedback.read", "submission.read", "ops.read"]) };
    const get = (actor = all) => adminCountsService.get({ actor, fresh: true });

    const post = async (status, extra = "") => {
        const publicId = `pst_${ulid26()}`;
        await sql(
            `INSERT INTO community.post (public_id, author_id, slug, title, excerpt, body_md, tags, status) VALUES ($1, $2, $3, 'A fine post title', 'x', 'Hello', ARRAY['js'], $4)`,
            [publicId, userId, `${TAG}-${n++}`, status]
        );
        if (extra) await sql(`UPDATE community.post SET ${extra} WHERE public_id = $1`, [publicId]);
        return publicId;
    };
    const report = (postPublicId) => sql(
        `INSERT INTO community.post_report (post_id, reporter_id, reason) SELECT id, $2, 'Spam or abuse' FROM community.post WHERE public_id = $1`, [postPublicId, userId]
    );

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ adminCountsService } = await import("@/services/adminCounts.service"));
        ({ adminBlogService } = await import("@/services/adminBlog.service"));
        ({ adminChatService } = await import("@/services/adminChat.service"));
        ({ adminRunService } = await import("@/services/adminRun.service"));
        ({ adminFeedbackService } = await import("@/services/adminFeedback.service"));
        ({ adminOpsService } = await import("@/services/adminOps.service"));
        userId = String(960000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $2, $3)`, [userId, `${TAG}_u`, `${TAG}@test.invalid`]);
        await sql(`INSERT INTO profile.info (user_id, surname, name) VALUES ($1, 'T', 'T')`, [userId]);
        challengeId = (await sql(`SELECT id FROM challenge.challenges ORDER BY id LIMIT 1`)).rows[0]?.id;
        conversationId = (await sql(`INSERT INTO community.conversation (public_id, kind, direct_key) VALUES ($1, 'direct', $2) RETURNING id`, [`cnv_${ulid26()}`, `${TAG}:x`])).rows[0].id;
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM community.post_report WHERE reporter_id = $1`, [userId]);
        await sql(`DELETE FROM community.post WHERE author_id = $1`, [userId]);
        await sql(`DELETE FROM community.chat_report WHERE reporter_id = $1`, [userId]);
        await sql(`DELETE FROM community.chat_message WHERE conversation_id = $1`, [conversationId]);
        await sql(`DELETE FROM community.conversation WHERE id = $1`, [conversationId]);
        await sql(`DELETE FROM challenge.code_runs WHERE public_id LIKE $1`, [`${TAG}%`]);
        await sql(`DELETE FROM ops.dead_letters WHERE kind = $1`, [`${TAG}-kind`]);
        await sql(`DELETE FROM identity.users WHERE id = $1`, [userId]);
    });

    it("returns only the kinds the actor may open (no key at all, not 0)", async () => {
        const only = await get({ id: "1", permissions: new Set(["blog.moderate"]) });
        expect(Object.keys(only)).toEqual(["blog"]);
        expect(typeof only.blog).toBe("number");
        expect(Object.keys(await get({ id: "1", permissions: new Set() }))).toEqual([]);
    });

    it("blog counts a pending post, an appeal and a reported post once each", async () => {
        const base = (await get()).blog;
        await post("pending");
        expect((await get()).blog).toBe(base + 1);
        await post("pending", "appealed_at = now()");
        expect((await get()).blog).toBe(base + 2);
        const published = await post("published");
        await report(published);
        expect((await get()).blog).toBe(base + 3);
        // pending AND reported would count once: a second report on the same post adds nothing
        await report(published).catch(() => {});
        expect((await get()).blog).toBe(base + 3);
    });

    it("chat-reports counts an open reported message", async () => {
        const base = (await get())["chat-reports"];
        const message = (await sql(`INSERT INTO community.chat_message (public_id, conversation_id, sender_id, client_id, body) VALUES ($1, $2, $3, $4, 'b') RETURNING id`,
            [`msg_${ulid26()}`, conversationId, userId, crypto.randomUUID()])).rows[0];
        await sql(`INSERT INTO community.chat_report (message_id, reporter_id, reason) VALUES ($1, $2, 'Spam or abuse')`, [message.id, userId]);
        expect((await get())["chat-reports"]).toBe(base + 1);
    });

    it("runs counts a queued run", async () => {
        if (!challengeId) return;
        const base = (await get()).runs;
        await sql(
            `INSERT INTO challenge.code_runs (public_id, user_id, challenge_id, run_type, language, source_snapshot, status, deadline_at, queued_at)
             VALUES ($1, $2, $3, 'manual', 'python', '{"code":"1"}', 'queued', now() + interval '2 minutes', now())`, [`${TAG}q`, userId, challengeId]
        );
        expect((await get()).runs).toBe(base + 1);
    });

    it("system counts an open dead letter and feedback an unhandled item", async () => {
        const base = await get();
        await sql(`INSERT INTO ops.dead_letters (source, kind, ref, payload, error, attempts) VALUES ('inngest', $1, 'r', '{}', 'boom', 3)`, [`${TAG}-kind`]);
        await sql(`INSERT INTO community.feedback (user_id, title, feedback) VALUES ($1, $2, 'x')`, [userId, `${TAG} fb`]);
        const next = await get();
        expect(next.system).toBe(base.system + 1);
        expect(next.feedback).toBe(base.feedback + 1);
        await sql(`DELETE FROM community.feedback WHERE title = $1`, [`${TAG} fb`]);
    });

    describe("an admin action clears the cached count, so the next plain call shows it", () => {
        const actor = () => ({ id: userId, publicId: `${TAG}_u`, permissions: all.permissions });
        const ip = "127.0.0.1";
        const reason = "count cache test";
        const cached = () => adminCountsService.get({ actor: all });

        it("blog", async () => {
            const id = await post("pending");
            const before = (await get()).blog;
            await adminBlogService.act({ actor: actor(), postId: id, action: "approve", reason, ip });
            expect((await cached()).blog).toBe(before - 1);
        });

        it("chat-reports", async () => {
            const publicId = `msg_${ulid26()}`;
            const message = (await sql(`INSERT INTO community.chat_message (public_id, conversation_id, sender_id, client_id, body) VALUES ($1, $2, $3, $4, 'b') RETURNING id`,
                [publicId, conversationId, userId, crypto.randomUUID()])).rows[0];
            await sql(`INSERT INTO community.chat_report (message_id, reporter_id, reason) VALUES ($1, $2, 'Spam or abuse')`, [message.id, userId]);
            const before = (await get())["chat-reports"];
            await adminChatService.act({ actor: actor(), messageId: publicId, action: "dismiss", reason, ip });
            expect((await cached())["chat-reports"]).toBe(before - 1);
        });

        it("runs", async () => {
            if (!challengeId) return;
            const runId = `${TAG}q`; // queued by the runs test above (one active run per user)
            const before = (await get()).runs;
            await adminRunService.cancel({ actor: actor(), runId, reason, ip });
            expect((await cached()).runs).toBe(before - 1);
        });

        it("runs (expire all)", async () => {
            if (!challengeId) return;
            await sql(
                `INSERT INTO challenge.code_runs (public_id, user_id, challenge_id, run_type, language, source_snapshot, status, deadline_at, queued_at)
                 VALUES ($1, $2, $3, 'manual', 'python', '{"code":"1"}', 'queued', now() - interval '1 hour', now() - interval '2 hours')`, [`${TAG}x`, userId, challengeId]
            );
            const before = (await get()).runs;
            const { closed } = await adminRunService.expireAll({ actor: actor(), reason, ip });
            expect(closed).toBeGreaterThan(0);
            expect((await cached()).runs).toBeLessThan(before);
        });

        it("feedback", async () => {
            const row = (await sql(`INSERT INTO community.feedback (user_id, title, feedback) VALUES ($1, $2, 'x') RETURNING id`, [userId, `${TAG} fb2`])).rows[0];
            const before = (await get()).feedback;
            await adminFeedbackService.setFeedbackHandled({ actor: actor(), feedbackId: row.id, handled: true, ip });
            expect((await cached()).feedback).toBe(before - 1);
            await sql(`DELETE FROM community.feedback WHERE title = $1`, [`${TAG} fb2`]);
        });

        it("system", async () => {
            const row = (await sql(`INSERT INTO ops.dead_letters (source, kind, ref, payload, error, attempts) VALUES ('inngest', $1, $2, '{}', 'boom', 3) RETURNING id`, [`${TAG}-kind`, `${TAG}-r2`])).rows[0];
            const before = (await get()).system;
            await adminOpsService.resolve({ actor: actor(), id: row.id, reason, ip });
            expect((await cached()).system).toBe(before - 1);
        });
    });
});
