// Migration 034: draft/revision tables and relaxed post constraints against real PostgreSQL.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL);
// The file's backfill statement, run again inside a rolled-back transaction.
const backfill = fs.readFileSync(path.resolve(__dirname, "../../db/migrations/20261120_034_blog_drafts.sql"), "utf8")
    .match(/INSERT INTO community\.post_draft[\s\S]*?DO NOTHING;/)[0];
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

    it("indexes the draft and revision cover columns", async () => {
        const r = await sql(`SELECT indexname FROM pg_indexes WHERE schemaname = 'community' AND indexname IN ('idx_post_draft_cover', 'idx_post_revision_cover') ORDER BY 1`);
        expect(r.rows.map((x) => x.indexname)).toEqual(["idx_post_draft_cover", "idx_post_revision_cover"]);
    });

    it("the backfill keeps the first 3 of a post's 5 tags, as ensureDraft does", async () => {
        const { Client } = await import("pg");
        const client = new Client({ connectionString: process.env.DATABASE_URL });
        await client.connect();
        try {
            await client.query("BEGIN");
            const id = (await client.query(
                `INSERT INTO community.post (public_id, author_id, slug, title, excerpt, body_md, tags, status)
                 VALUES ($1, $2, $1, 'T', '', 'B', '{a,b,c,d,e}', 'published') RETURNING id`, [`${TAG}_five`, userId]
            )).rows[0].id;
            await client.query(backfill);
            expect((await client.query(`SELECT tags FROM community.post_draft WHERE post_id = $1`, [id])).rows[0].tags).toEqual(["a", "b", "c"]);
        } finally {
            await client.query("ROLLBACK");
            await client.end();
        }
    });
});
