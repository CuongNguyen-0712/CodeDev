// Blog queue tab counts (same definitions as the sidebar badge) and search by title / author, against real PostgreSQL.
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `bq${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
const ulid26 = () => crypto.randomBytes(16).toString("hex").slice(0, 26);

describe.skipIf(!hasDb)("admin blog queue (PostgreSQL)", () => {
    let sql, adminBlogService, adminCountsDb, userId, n = 0;
    const post = async (status, { title = "A fine post title", extra = "" } = {}) => {
        const publicId = `pst_${ulid26()}`;
        await sql(`INSERT INTO community.post (public_id, author_id, slug, title, excerpt, body_md, tags, status) VALUES ($1, $2, $3, $4, 'x', 'Hello', ARRAY['js'], $5)`,
            [publicId, userId, `${TAG}-${n++}`, title, status]);
        if (extra) await sql(`UPDATE community.post SET ${extra} WHERE public_id = $1`, [publicId]);
        return publicId;
    };
    const report = (postPublicId) => sql(`INSERT INTO community.post_report (post_id, reporter_id, reason) SELECT id, $2, 'Spam or abuse' FROM community.post WHERE public_id = $1`, [postPublicId, userId]);
    const counts = async () => (await adminBlogService.list({ status: "pending" })).counts;

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ adminBlogService } = await import("@/services/adminBlog.service"));
        ({ adminCountsDb } = await import("@/db/adminCounts.db"));
        userId = String(961000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $2, $3)`, [userId, `${TAG}_u`, `${TAG}@test.invalid`]);
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM community.post_report WHERE reporter_id = $1`, [userId]);
        await sql(`DELETE FROM community.post WHERE author_id = $1`, [userId]);
        await sql(`DELETE FROM identity.users WHERE id = $1`, [userId]);
    });

    it("counts pending, appeals and reported posts on the first page only, and they add up to the sidebar badge", async () => {
        const before = await counts();
        await post("pending");
        await post("pending", { extra: "appealed_at = now()" });
        const reportedPost = await post("published");
        await report(reportedPost);
        await post("published");
        await post("hidden");
        const after = await counts();
        expect(after.pending - before.pending).toBe(1);
        expect(after.appeal - before.appeal).toBe(1);
        expect(after.reported - before.reported).toBe(1);
        expect(after.pending + after.appeal + after.reported).toBe(await adminCountsDb.blog());
        const page = await adminBlogService.list({ status: "pending", pageSize: 1 });
        expect(page.counts).toBeTruthy();
        if (page.nextCursor) expect((await adminBlogService.list({ status: "pending", pageSize: 1, cursor: page.nextCursor })).counts).toBeNull();
    });

    it("q matches the title or the author username, in every list, and treats % literally", async () => {
        const byTitle = await post("pending", { title: `${TAG} Unique Heading` });
        const reported = await post("published", { title: "Plain title" });
        await report(reported);
        const ids = async (status, q) => (await adminBlogService.list({ status, q, pageSize: 100 })).items.map((i) => i.id);
        expect(await ids("pending", `${TAG.toUpperCase()} unique`)).toEqual([byTitle]);
        expect(await ids("pending", `${TAG}_u`)).toContain(byTitle);
        expect(await ids("reported", `${TAG}_u`)).toContain(reported);
        expect(await ids("reported", "Plain title")).toContain(reported);
        expect(await ids("pending", "no such thing zzz")).toEqual([]);
        expect(await ids("pending", "%")).toEqual([]);
    });
});
