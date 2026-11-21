// Daily orphan-image cleanup against real PostgreSQL. Runs are scoped to the test author (ownerId),
// so local assets of other users are never touched.
import crypto from "node:crypto";
import { ulid } from "ulid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `bo${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

describe.skipIf(!hasDb)("blog orphan images (PostgreSQL)", () => {
    let sql, blogService, author, n = 0;
    const outboxIds = new Set();
    const post = async (body = "Hello") => (await sql(
        `INSERT INTO community.post (public_id, author_id, slug, title, excerpt, body_md, tags, status) VALUES ($1, $2, $3, 'A fine post title', 'x', $4, ARRAY['js'], 'draft') RETURNING id::text AS id`,
        [`pst_${ulid().toLowerCase()}`, author.id, `${TAG}-${n++}`, body]
    )).rows[0].id;
    const asset = async (name, days = 10) => {
        const url = `https://media.test.invalid/${TAG}/${name}.png`;
        const id = (await sql(
            `INSERT INTO storage.assets (public_id, provider, external_url, resource_type, owner_id, purpose, object_key, created_at)
             VALUES ($1, 'payload', $2, 'image', $3, 'blog', $4, now() - make_interval(days => $5::int)) RETURNING id::text AS id`,
            [`${TAG}_${name}`, url, author.id, `${TAG}/${name}.png`, days]
        )).rows[0].id;
        return { id, url };
    };
    const deleted = async (a) => (await sql(`SELECT deleted_at FROM storage.assets WHERE id = $1`, [a.id])).rows[0].deleted_at !== null;
    const run = async () => {
        const result = await blogService.retireOrphanImages({ limit: 100, ownerId: author.id });
        (result.outboxIds ?? []).forEach((id) => outboxIds.add(id));
        return result;
    };

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ blogService } = await import("@/services/blog.service"));
        const publicId = `${TAG}_author`;
        const id = String(940000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email, email_verified) VALUES ($1, $2, $2, $3, true)`, [id, publicId, `${publicId}@test.invalid`]);
        await sql(`INSERT INTO profile.info (user_id, surname, name) VALUES ($1, 'T', 'T')`, [id]);
        author = { id, publicId };
    });

    afterAll(async () => {
        if (!sql) return;
        if (outboxIds.size) await sql(`DELETE FROM identity.auth_outbox WHERE id = ANY($1::bigint[])`, [[...outboxIds]]);
        await sql(`DELETE FROM identity.auth_outbox WHERE event_type = 'storage.purge' AND payload::text LIKE $1`, [`%${TAG}%`]);
        await sql(`DELETE FROM storage.assets WHERE public_id LIKE $1`, [`${TAG}%`]);
        await sql(`DELETE FROM identity.users WHERE public_id LIKE $1`, [`${TAG}%`]);
    });

    it("keeps referenced and recent assets, retires old unreferenced ones", async () => {
        const inDraft = await asset("indraft"), inRevision = await asset("inrevision"), inPost = await asset("inpost");
        const draftCover = await asset("draftcover"), orphan = await asset("orphan"), fresh = await asset("fresh", 1);
        const p = await post(`see ${inPost.url}`);
        await sql(`INSERT INTO community.post_draft (post_id, body_md, cover_asset_id) VALUES ($1, $2, $3)`, [p, `see ${inDraft.url}`, draftCover.id]);
        await sql(`INSERT INTO community.post_revision (post_id, draft_version, reason, body_md) VALUES ($1, 1, 'manual', $2)`, [p, `see ${inRevision.url}`]);

        const result = await run();
        expect(result).toMatchObject({ retired: 1, files: 1 });
        expect(await deleted(orphan)).toBe(true);
        for (const a of [inDraft, inRevision, inPost, draftCover, fresh]) expect(await deleted(a)).toBe(false);
        expect(await run()).toMatchObject({ retired: 0, files: 0 });
    });
});
