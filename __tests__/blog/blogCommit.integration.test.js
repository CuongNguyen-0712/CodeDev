// Commit a working draft into the public post, schedule / cancel / archive, and publishDue, against real PostgreSQL.
import crypto from "node:crypto";
import { ulid } from "ulid";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `bcm${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
const content = (over = {}) => ({ title: `${TAG} Draft title`, body: "Some body", tags: ["frontend"], coverUrl: null, ...over });
const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();

describe.skipIf(!hasDb)("blog commit, schedule, archive (PostgreSQL)", () => {
    let sql, blogService, blogDraftService;
    let trusted, untrusted;
    const newUser = async (name) => {
        const publicId = `${TAG}_${name}`;
        const id = String(950000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email, email_verified) VALUES ($1, $2, $2, $3, true)`, [id, publicId, `${publicId}@test.invalid`]);
        await sql(`INSERT INTO profile.info (user_id, surname, name) VALUES ($1, 'T', 'T')`, [id]);
        return { id, publicId };
    };
    const row = async (postId) => (await sql(`SELECT * FROM community.post WHERE public_id = $1`, [postId])).rows[0];
    const draftRow = async (postId) => (await sql(
        `SELECT d.* FROM community.post_draft d JOIN community.post p ON p.id = d.post_id WHERE p.public_id = $1`, [postId]
    )).rows[0];
    // A fresh draft with saved content; returns { id, version }.
    const drafted = async (user, over) => {
        const { id } = await blogDraftService.createDraft({ userId: user.publicId });
        const { version } = await blogDraftService.saveDraft({ userId: user.publicId, postId: id, expectedVersion: 1, input: content(over) });
        return { id, version };
    };
    const commit = (user, id, version, input = { submit: true }) => blogService.commit({ userId: user.publicId, postId: id, expectedVersion: version, input });

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ blogService } = await import("@/services/blog.service"));
        ({ blogDraftService } = await import("@/services/blogDraft.service"));
        trusted = await newUser("trusted");
        untrusted = await newUser("untrusted");
        // An approved post makes an author trusted.
        await sql(
            `INSERT INTO community.post (public_id, author_id, slug, title, excerpt, body_md, tags, status, approved_at, published_at)
             VALUES ($1, $2, $3, 'Old approved', 'x', 'x', '{js}', 'published', now(), now())`,
            [`pst_${ulid().toLowerCase()}`, trusted.id, `${TAG}-old`]
        );
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM identity.users WHERE public_id LIKE $1`, [`${TAG}%`]);
    });

    it("copies the draft into the post and records the committed version", async () => {
        const { id, version } = await drafted(trusted, { title: `${TAG} Copied title`, body: "Copied body", tags: ["backend"] });
        const out = await commit(trusted, id, version);
        expect(out).toMatchObject({ id, status: "published", version });
        expect(await row(id)).toMatchObject({ title: `${TAG} Copied title`, body_md: "Copied body", tags: ["backend"], status: "published" });
        expect((await draftRow(id)).committed_version).toBe(version);
        const revisions = (await sql(`SELECT r.reason FROM community.post_revision r JOIN community.post p ON p.id = r.post_id WHERE p.public_id = $1`, [id])).rows;
        expect(revisions.at(-1)).toEqual({ reason: "commit" });
    });

    it("rejects a stale version with 409", async () => {
        const { id, version } = await drafted(trusted);
        await expect(commit(trusted, id, version - 1)).rejects.toMatchObject({ status: 409 });
    });

    it("rejects an empty-title draft with 400", async () => {
        const { id, version } = await drafted(trusted, { title: "" });
        await expect(commit(trusted, id, version)).rejects.toMatchObject({ status: 400 });
        expect((await row(id)).status).toBe("draft");
    });

    it("regenerates the slug on the first publish and keeps it afterwards", async () => {
        const { id, version } = await drafted(trusted, { title: "Hello Slug World" });
        const first = await commit(trusted, id, version);
        expect(first.slug).toBe(`hello-slug-world-${id.slice(-6)}`);
        const { version: v2 } = await blogDraftService.saveDraft({ userId: trusted.publicId, postId: id, expectedVersion: version, input: content({ title: "Another Title Now" }) });
        const second = await commit(trusted, id, v2, { submit: false });
        expect(second.slug).toBe(first.slug);
        expect(await row(id)).toMatchObject({ title: "Another Title Now", slug: first.slug });
    });

    it("schedules for a trusted author, hides the post, reschedules, keeps the time on a plain save, and cancels", async () => {
        const { id, version } = await drafted(trusted);
        const at = inDays(1);
        const out = await commit(trusted, id, version, { submit: true, scheduleAt: at });
        expect(out).toMatchObject({ status: "scheduled" });
        expect(new Date(out.scheduledAt).toISOString()).toBe(at);
        expect(await blogService.getPublishedBySlug(out.slug)).toBeNull();
        const later = inDays(2);
        await commit(trusted, id, version, { submit: true, scheduleAt: later });
        expect((await row(id)).scheduled_at.toISOString()).toBe(later);
        await commit(trusted, id, version, { submit: false });
        expect(await row(id)).toMatchObject({ status: "scheduled", scheduled_at: new Date(later) });
        await expect(blogService.cancelSchedule({ userId: trusted.publicId, postId: id })).resolves.toEqual({ status: "draft" });
        expect(await row(id)).toMatchObject({ status: "draft", scheduled_at: null });
        await expect(blogService.cancelSchedule({ userId: trusted.publicId, postId: id })).rejects.toMatchObject({ status: 409 });
    });

    it("rejects a schedule closer than 5 minutes with 400", async () => {
        const { id, version } = await drafted(trusted);
        await expect(commit(trusted, id, version, { submit: true, scheduleAt: new Date(Date.now() + 60000).toISOString() })).rejects.toMatchObject({ status: 400 });
    });

    it("sends an untrusted schedule to review as pending with its time", async () => {
        const { id, version } = await drafted(untrusted);
        const at = inDays(1);
        expect(await commit(untrusted, id, version, { submit: true, scheduleAt: at })).toMatchObject({ status: "pending" });
        expect((await row(id)).scheduled_at.toISOString()).toBe(at);
    });

    it("publishDue publishes due posts at their scheduled time, once", async () => {
        const { id, version } = await drafted(trusted);
        await commit(trusted, id, version, { submit: true, scheduleAt: inDays(1) });
        await sql(`UPDATE community.post SET scheduled_at = now() - interval '1 minute' WHERE public_id = $1`, [id]);
        const due = (await row(id)).scheduled_at;
        const first = await blogService.publishDue({});
        expect(first.published).toBeGreaterThanOrEqual(1);
        expect(await row(id)).toMatchObject({ status: "published", published_at: due, scheduled_at: null });
        expect(await blogService.getPublishedBySlug((await row(id)).slug)).not.toBeNull();
        expect(await blogService.publishDue({})).toEqual({ published: 0 });
    });

    it("archive hides a published post and unarchive restores it with the same published_at", async () => {
        const { id, version } = await drafted(trusted, { title: `${TAG} Archive me` });
        const { slug } = await commit(trusted, id, version);
        const publishedAt = (await row(id)).published_at;
        const listed = async () => (await blogService.listPublished({ q: `${TAG} Archive` })).items.map((p) => p.id);
        expect(await listed()).toContain(id);
        await expect(blogService.archive({ userId: trusted.publicId, postId: id })).resolves.toEqual({ status: "archived" });
        expect(await listed()).not.toContain(id);
        expect(await blogService.getPublishedBySlug(slug)).toBeNull();
        await expect(blogService.archive({ userId: trusted.publicId, postId: id })).rejects.toMatchObject({ status: 409 });
        await expect(blogService.unarchive({ userId: trusted.publicId, postId: id })).resolves.toEqual({ status: "published" });
        expect(await listed()).toContain(id);
        expect(await row(id)).toMatchObject({ status: "published", published_at: publishedAt, archived_at: null });
    });

    it("commits a post made by the old write path, which has no draft row", async () => {
        const post = await blogService.create({ userId: trusted.publicId, input: { title: `${TAG} Legacy`, tags: ["frontend"], body: "Legacy body", submit: false } });
        await sql(`DELETE FROM community.post_draft WHERE post_id = (SELECT id FROM community.post WHERE public_id = $1)`, [post.id]);
        expect((await blogService.getOwn({ userId: trusted.publicId, postId: post.id })).draft).toMatchObject({ title: `${TAG} Legacy`, version: 1 });
        await sql(`DELETE FROM community.post_draft WHERE post_id = (SELECT id FROM community.post WHERE public_id = $1)`, [post.id]);
        await expect(commit(trusted, post.id, 1)).resolves.toMatchObject({ status: "published", version: 1 });
        expect(await draftRow(post.id)).toMatchObject({ version: 1, committed_version: 1 });
    });

    it("answers 409 APPEAL_PENDING under appeal and 403 for a hidden post", async () => {
        const { id, version } = await drafted(untrusted);
        await sql(`UPDATE community.post SET status = 'hidden', hidden_at = now(), title = 'x', body_md = 'x', tags = '{js}' WHERE public_id = $1`, [id]);
        await expect(commit(untrusted, id, version, { submit: false })).rejects.toMatchObject({ status: 403 });
        await sql(`UPDATE community.post SET status = 'pending', appealed_at = now() WHERE public_id = $1`, [id]);
        await expect(commit(untrusted, id, version, { submit: true })).rejects.toMatchObject({ status: 409, errorCode: "APPEAL_PENDING" });
    });
});
