// Bulk chat dismiss and run cancel against real PostgreSQL; throwaway rows are deleted afterwards.
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/chatMedia", () => ({ remove: vi.fn(async () => { }) }));
vi.mock("@/lib/pageCache", () => ({ revalidateBlog: vi.fn() }));

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `ab${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
const ulid26 = () => crypto.randomBytes(16).toString("hex").slice(0, 26);

describe.skipIf(!hasDb)("admin bulk actions (PostgreSQL)", () => {
    let sql, runBatch, adminChatService, adminRunService, adminBlogService, loadActor, schemas;
    let actor, adminId, senderId, challengeId, cnv;
    const newUser = async (suffix, roles = []) => {
        const id = String(978000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email, email_verified) VALUES ($1, $2, $2, $3, true)`, [id, `${TAG}_${suffix}`, `${TAG}_${suffix}@test.invalid`]);
        await sql(`INSERT INTO profile.info (user_id, surname, name) VALUES ($1, 'T', 'T')`, [id]);
        for (const role of roles) await sql(`INSERT INTO identity.user_roles (user_id, role_id) SELECT $1, id FROM identity.roles WHERE code = $2`, [id, role]);
        return id;
    };
    const message = async (reported) => {
        const publicId = `msg_${ulid26()}`;
        const id = (await sql(`INSERT INTO community.chat_message (public_id, conversation_id, sender_id, client_id, body) VALUES ($1, $2, $3, $4, 'bulk test') RETURNING id`, [publicId, cnv, senderId, crypto.randomUUID()])).rows[0].id;
        if (reported) await sql(`INSERT INTO community.chat_report (message_id, reporter_id, reason) VALUES ($1, $2, 'Spam or abuse')`, [id, senderId]);
        return publicId;
    };
    const run = async (suffix, status) => {
        const publicId = `${TAG}${suffix}`;
        await sql(`INSERT INTO challenge.code_runs (public_id, user_id, challenge_id, run_type, language, source_snapshot, status, deadline_at, queued_at) VALUES ($1, $2, $3, 'manual', 'python', '{"code":"print(1)"}', $4, now() + interval '2 minutes', now())`, [publicId, senderId, challengeId, status]);
        return publicId;
    };
    const post = async (status) => {
        const publicId = `pst_${ulid26()}`;
        await sql(`INSERT INTO community.post (public_id, author_id, slug, title, excerpt, body_md, tags, status) VALUES ($1, $2, $3, 'A fine post title', 'x', 'Hello', ARRAY['js'], $4)`, [publicId, senderId, `${TAG}-${publicId}`, status]);
        return publicId;
    };
    const auditCount = async () => Number((await sql(`SELECT count(*) FROM identity.audit_log WHERE actor_id = $1`, [adminId])).rows[0].count);

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ runBatch } = await import("@/lib/adminBatch"));
        ({ adminChatService } = await import("@/services/adminChat.service"));
        ({ adminRunService } = await import("@/services/adminRun.service"));
        ({ adminBlogService } = await import("@/services/adminBlog.service"));
        ({ loadActor } = await import("@/lib/authz"));
        schemas = await import("@/lib/validation/admin");
        adminId = await newUser("admin", ["admin"]);
        senderId = await newUser("sender");
        actor = await loadActor(`${TAG}_admin`);
        challengeId = (await sql(`SELECT id FROM challenge.challenges ORDER BY id LIMIT 1`)).rows[0]?.id;
        cnv = (await sql(`INSERT INTO community.conversation (public_id, kind, direct_key) VALUES ($1, 'direct', $2) RETURNING id`, [`cnv_${ulid26()}`, `${TAG}:${ulid26()}`])).rows[0].id;
        await sql(`INSERT INTO community.conversation_member (conversation_id, user_id, state) VALUES ($1, $2, 'accepted')`, [cnv, senderId]);
    });

    afterAll(async () => {
        if (!sql) return;
        const log = (error) => console.error("[bulk test cleanup]", error);
        await sql(`DELETE FROM community.post WHERE author_id = $1`, [senderId]).catch(log);
        await sql(`DELETE FROM challenge.code_runs WHERE public_id LIKE $1`, [`${TAG}%`]).catch(log);
        await sql(`DELETE FROM community.conversation WHERE id = $1`, [cnv]).catch(log);
        await sql(`DELETE FROM identity.audit_log WHERE actor_id = $1`, [adminId]).catch(log);
        await sql(`DELETE FROM identity.users WHERE public_id LIKE $1`, [`${TAG}%`]).catch(log);
    });

    it("chat dismiss over [open, already dismissed, unknown] -> ok / skipped / failed, one audit row", async () => {
        const open = await message(true);
        const done = await message(true);
        await adminChatService.act({ actor, messageId: done, action: "dismiss", reason: "not abusive at all", ip: "127.0.0.1" });
        const unknown = `msg_${ulid26()}`;
        const before = await auditCount();
        const results = await runBatch([open, done, unknown], (messageId) => adminChatService.act({ actor, messageId, action: "dismiss", reason: "bulk dismissed", ip: "127.0.0.1" }));
        expect(results.map((r) => r.result)).toEqual(["ok", "skipped", "failed"]);
        expect(results.map((r) => r.id)).toEqual([open, done, unknown]);
        expect(await auditCount()).toBe(before + 1);
    });

    it("blog approve over [pending, already published, unknown] -> ok / skipped / failed, one blog.approve audit row", async () => {
        const pending = await post("pending");
        const published = await post("published");
        const unknown = `pst_${ulid26()}`;
        const approvals = async () => Number((await sql(`SELECT count(*) FROM identity.audit_log WHERE actor_id = $1 AND action = 'blog.approve'`, [adminId])).rows[0].count);
        const before = await approvals();
        const results = await runBatch([pending, published, unknown], (postId) => adminBlogService.act({ actor, postId, action: "approve", reason: "bulk approved", ip: "127.0.0.1" }));
        expect(results.map((r) => r.result)).toEqual(["ok", "skipped", "failed"]);
        expect(results.map((r) => r.id)).toEqual([pending, published, unknown]);
        expect(await approvals()).toBe(before + 1);
        expect((await sql(`SELECT status FROM community.post WHERE public_id = $1`, [pending])).rows[0].status).toBe("published");
    });

    it("run cancel over [queued, finished] -> ok / skipped", async () => {
        if (!challengeId) return;
        const queued = await run("q", "queued");
        const finished = await run("f", "completed");
        const results = await runBatch([queued, finished], (runId) => adminRunService.cancel({ actor, runId, reason: "bulk cancelled", ip: "127.0.0.1" }));
        expect(results.map((r) => r.result)).toEqual(["ok", "skipped"]);
        expect((await sql(`SELECT status FROM challenge.code_runs WHERE public_id = $1`, [queued])).rows[0].status).toBe("cancelled");
    });

    it("51 ids are rejected by the schema, so nothing is applied", async () => {
        const many = Array.from({ length: 51 }, () => `msg_${ulid26()}`);
        expect(schemas.adminChatReportBulkSchema.safeParse({ ids: many, action: "dismiss", reason: "bulk dismissed" }).success).toBe(false);
        expect(schemas.adminRunBulkCancelSchema.safeParse({ ids: Array.from({ length: 51 }, (_, i) => `r${i}`), reason: "bulk cancelled" }).success).toBe(false);
        expect(schemas.adminChatReportBulkSchema.safeParse({ ids: many.slice(0, 50), action: "dismiss", reason: "bulk dismissed" }).success).toBe(true);
    });
});
