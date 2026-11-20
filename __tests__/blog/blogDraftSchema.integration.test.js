// Migration 034: draft/revision tables and relaxed post constraints against real PostgreSQL.
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `bd${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

describe.skipIf(!hasDb)("blog draft schema (PostgreSQL)", () => {
    let sql, userId;
    let n = 0;
    const insertPost = async (status, { title = "", body = "", tags = "{}" } = {}) => {
        const pid = `${TAG}_${n++}`;
        const r = await sql(
            `INSERT INTO community.post (public_id, author_id, slug, title, excerpt, body_md, tags, status)
             VALUES ($1, $2, $1, $3, '', $4, $5, $6) RETURNING id`,
            [pid, userId, title, body, tags, status]
        );
        return r.rows[0].id;
    };

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        userId = String(970000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email, email_verified) VALUES ($1, $2, $2, $3, true)`, [userId, `${TAG}_u`, `${TAG}_u@test.invalid`]);
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM identity.users WHERE public_id LIKE $1`, [`${TAG}%`]);
    });

    it("allows an empty draft post", async () => {
        await expect(insertPost("draft")).resolves.toBeTruthy();
    });

    it("rejects an empty published post", async () => {
        await expect(insertPost("published")).rejects.toMatchObject({ code: "23514" });
    });

    it("accepts scheduled and archived statuses", async () => {
        const full = { title: "T", body: "B", tags: "{js}" };
        await expect(insertPost("scheduled", full)).resolves.toBeTruthy();
        await expect(insertPost("archived", full)).resolves.toBeTruthy();
    });

    it("cascades drafts and revisions when a post is deleted", async () => {
        const id = await insertPost("draft");
        await sql(`INSERT INTO community.post_draft (post_id) VALUES ($1)`, [id]);
        await sql(`INSERT INTO community.post_revision (post_id, draft_version, reason) VALUES ($1, 1, 'manual')`, [id]);
        await sql(`DELETE FROM community.post WHERE id = $1`, [id]);
        expect((await sql(`SELECT count(*)::int c FROM community.post_draft WHERE post_id = $1`, [id])).rows[0].c).toBe(0);
        expect((await sql(`SELECT count(*)::int c FROM community.post_revision WHERE post_id = $1`, [id])).rows[0].c).toBe(0);
    });

    it("backfilled a draft for every existing post", async () => {
        const r = await sql(`SELECT count(*)::int c FROM community.post p LEFT JOIN community.post_draft d ON d.post_id = p.id WHERE p.deleted_at IS NULL AND d.post_id IS NULL AND p.public_id NOT LIKE $1`, [`${TAG}%`]);
        expect(r.rows[0].c).toBe(0);
    });
});
