// Working drafts: create, versioned autosave, revisions and restore against real PostgreSQL; test users are deleted afterwards (posts cascade).
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `bdr${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
const img = (n) => `https://res.cloudinary.com/demo/image/upload/${TAG}-${n}.png`;
const content = (over = {}) => ({ title: "Draft title", body: "Some body", tags: ["frontend"], coverUrl: null, ...over });

describe.skipIf(!hasDb)("blog drafts (PostgreSQL)", () => {
    let sql, blogService, blogDraftService;
    const ids = {};
    const newUser = async (name, verified = true) => {
        const publicId = `${TAG}_${name}`;
        const id = String(970000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email, email_verified) VALUES ($1, $2, $2, $3, $4)`, [id, publicId, `${publicId}@test.invalid`, verified]);
        await sql(`INSERT INTO profile.info (user_id, surname, name) VALUES ($1, 'T', 'T')`, [id]);
        ids[name] = id;
        return publicId;
    };
    const dbId = async (postId) => (await sql(`SELECT id FROM community.post WHERE public_id = $1`, [postId])).rows[0].id;
    const revisions = async (postId) => (await sql(
        `SELECT r.reason, r.title FROM community.post_revision r JOIN community.post p ON p.id = r.post_id WHERE p.public_id = $1 ORDER BY r.id`, [postId]
    )).rows;
    let a, b;

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ blogService } = await import("@/services/blog.service"));
        ({ blogDraftService } = await import("@/services/blogDraft.service"));
        a = await newUser("a");
        b = await newUser("b");
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM storage.assets WHERE public_id LIKE $1`, [`${TAG}%`]);
        await sql(`DELETE FROM identity.users WHERE public_id LIKE $1`, [`${TAG}%`]);
    });

    it("creates an empty draft post and a draft row", async () => {
        const draft = await blogDraftService.createDraft({ userId: a });
        expect(draft).toEqual({ id: expect.stringMatching(/^pst_[0-9a-z]{26}$/), version: 1 });
        const { rows: [post] } = await sql(`SELECT status, title, body_md, tags, slug FROM community.post WHERE public_id = $1`, [draft.id]);
        expect(post).toMatchObject({ status: "draft", title: "", body_md: "", tags: [], slug: `post-${draft.id.slice(-6)}` });
        const { rows } = await sql(`SELECT version, committed_version FROM community.post_draft WHERE post_id = $1`, [await dbId(draft.id)]);
        expect(rows).toEqual([{ version: 1, committed_version: 0 }]);
        const own = await blogService.getOwn({ userId: a, postId: draft.id });
        expect(own.draft).toMatchObject({ title: "", body: "", tags: [], coverUrl: null, version: 1, committedVersion: 0 });
        expect(own).toMatchObject({ scheduledAt: null, archivedAt: null });
    });

    it("requires a verified email to create or save", async () => {
        const u = await newUser("unverified", false);
        await expect(blogDraftService.createDraft({ userId: u })).rejects.toMatchObject({ status: 403 });
        const { id } = await blogDraftService.createDraft({ userId: a });
        await expect(blogDraftService.saveDraft({ userId: u, postId: id, expectedVersion: 1, input: content() })).rejects.toMatchObject({ status: 403 });
    });

    it("requires a verified email to restore a revision", async () => {
        const u = await newUser("lapsed");
        const { id } = await blogDraftService.createDraft({ userId: u });
        await blogDraftService.saveDraft({ userId: u, postId: id, expectedVersion: 1, input: content({ title: "Kept" }), checkpoint: true });
        const [revision] = await blogDraftService.listRevisions({ userId: u, postId: id });
        await sql(`UPDATE identity.users SET email_verified = false WHERE public_id = $1`, [u]);
        await expect(blogDraftService.restoreRevision({ userId: u, postId: id, revisionId: revision.id, expectedVersion: 2 })).rejects.toMatchObject({ status: 403 });
    });

    it("saves with the expected version and bumps it", async () => {
        const { id } = await blogDraftService.createDraft({ userId: a });
        const versions = [];
        for (let v = 1; v <= 3; v++) {
            const saved = await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: v, input: content({ title: `T${v}` }) });
            expect(saved.savedAt).toBeTruthy();
            versions.push(saved.version);
        }
        expect(versions).toEqual([2, 3, 4]);
        const { rows } = await sql(`SELECT title FROM community.post_draft WHERE post_id = $1`, [await dbId(id)]);
        expect(rows).toEqual([{ title: "T3" }]);
        expect((await blogService.getOwn({ userId: a, postId: id })).draft).toMatchObject({ title: "T3", version: 4 });
    });

    it("rejects a stale version with 409 and the server copy", async () => {
        const { id } = await blogDraftService.createDraft({ userId: a });
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ title: "Newest" }) });
        const error = await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ title: "Stale" }) }).catch((e) => e);
        expect(error).toMatchObject({ status: 409 });
        expect(error.details.draft).toMatchObject({ title: "Newest", version: 2, body: "Some body", tags: ["frontend"], coverUrl: null });
        expect(error.details.draft.savedAt).toBeTruthy();
    });

    it("carries the 409 details through runAction to the client", async () => {
        const { ApiError } = await import("@/lib/error/apiError");
        vi.doMock("@/lib/session", () => ({ requireAuthSession: async () => ({ user: { id: "u" } }), getAuthSession: async () => null, getRequestMeta: async () => ({ headers: new Headers() }) }));
        vi.doMock("@/lib/authRefresh", () => ({ refreshSession: vi.fn() }));
        vi.doMock("@/lib/verifyLock", () => ({ goToVerifyRequired: vi.fn() }));
        const { runAction } = await import("@/lib/serverAction");
        const { unwrapActionResult } = await import("@/lib/actionResult");
        const result = await runAction(async () => { throw new ApiError("Draft changed", 409, { details: { draft: { title: "Server" } } }); });
        expect(result).toMatchObject({ success: false, status: 409, details: { draft: { title: "Server" } } });
        expect(() => unwrapActionResult(result)).toThrow(expect.objectContaining({ status: 409, details: { draft: { title: "Server" } } }));
    });

    it("never changes the public post while autosaving", async () => {
        const post = await blogService.create({ userId: a, input: { title: "Live title", tags: ["js"], body: "Live body", submit: false } });
        await sql(`UPDATE community.post SET status = 'published', published_at = now(), updated_at = now() - interval '1 day' WHERE public_id = $1`, [post.id]);
        await sql(`INSERT INTO community.post_draft (post_id, title, body_md, tags, version, committed_version) SELECT id, title, body_md, tags, 1, 1 FROM community.post WHERE public_id = $1 ON CONFLICT DO NOTHING`, [post.id]);
        const before = (await sql(`SELECT title, body_md, updated_at FROM community.post WHERE public_id = $1`, [post.id])).rows[0];
        await blogDraftService.saveDraft({ userId: a, postId: post.id, expectedVersion: 1, input: content({ title: "Changed", body: "Changed body" }) });
        expect((await sql(`SELECT title, body_md, updated_at FROM community.post WHERE public_id = $1`, [post.id])).rows[0]).toEqual(before);
    });

    it("rejects bad input with 400", async () => {
        const { id } = await blogDraftService.createDraft({ userId: a });
        await expect(blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ tags: ["not-a-major"] }) })).rejects.toMatchObject({ status: 400 });
        await expect(blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ title: "x".repeat(151) }) })).rejects.toMatchObject({ status: 400 });
        await expect(blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: { title: 5 } })).rejects.toMatchObject({ status: 400 });
    });

    it("returns 404 for another user's post, saves a hidden post until its appeal is used, then 403, and 409 without a draft while under appeal", async () => {
        const { id } = await blogDraftService.createDraft({ userId: a });
        await expect(blogDraftService.saveDraft({ userId: b, postId: id, expectedVersion: 1, input: content() })).rejects.toMatchObject({ status: 404 });
        await expect(blogDraftService.listRevisions({ userId: b, postId: id })).rejects.toMatchObject({ status: 404 });
        await sql(`UPDATE community.post SET status = 'hidden', hidden_at = now(), title = 'x', body_md = 'x', tags = '{js}' WHERE public_id = $1`, [id]);
        // The appeal is not used yet: the author edits the draft the appeal will send.
        expect(await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content() })).toMatchObject({ version: 2 });
        await sql(`UPDATE community.post SET appealed_at = now() WHERE public_id = $1`, [id]);
        await expect(blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 2, input: content() })).rejects.toMatchObject({ status: 403 });
        await sql(`UPDATE community.post SET status = 'pending' WHERE public_id = $1`, [id]);
        const appeal = await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 2, input: content() }).catch((e) => e);
        expect(appeal).toMatchObject({ status: 409, errorCode: "APPEAL_PENDING" });
        expect(appeal.details).toBeUndefined();
        await sql(`UPDATE community.post SET deleted_at = now() WHERE public_id = $1`, [id]);
        await expect(blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 2, input: content() })).rejects.toMatchObject({ status: 404 });
    });

    it("resolves the cover to the author's own live asset", async () => {
        const asset = (owner, n) => sql(
            `INSERT INTO storage.assets (public_id, provider, external_url, resource_type, owner_id, purpose) VALUES ($1, 'cloudinary', $2, 'image', $3, 'blog')`,
            [`${TAG}_ast${n}`, img(n), ids[owner]]
        );
        await asset("a", 1);
        await asset("b", 2);
        const { id } = await blogDraftService.createDraft({ userId: a });
        await expect(blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ coverUrl: img(2) }) })).rejects.toMatchObject({ status: 400 });
        const saved = await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ coverUrl: img(1) }) });
        expect(saved.version).toBe(2);
        expect((await blogService.getOwn({ userId: a, postId: id })).draft.coverUrl).toBe(img(1));
    });

    it("creates a manual revision on checkpoint and skips identical content", async () => {
        const { id } = await blogDraftService.createDraft({ userId: a });
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ title: "One" }), checkpoint: true });
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 2, input: content({ title: "One" }), checkpoint: true });
        expect(await revisions(id)).toEqual([{ reason: "manual", title: "One" }]);
        // A plain autosave right after a revision makes none.
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 3, input: content({ title: "Two" }) });
        expect(await revisions(id)).toHaveLength(1);
        const list = await blogDraftService.listRevisions({ userId: a, postId: id });
        expect(list).toEqual([expect.objectContaining({ reason: "manual", draftVersion: 2, title: "One", words: 2, live: false })]);
    });

    it("creates a periodic revision only after 10 minutes", async () => {
        const { id } = await blogDraftService.createDraft({ userId: a });
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ title: "Base" }), checkpoint: true });
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 2, input: content({ title: "Soon" }) });
        expect(await revisions(id)).toHaveLength(1);
        await sql(`UPDATE community.post_draft SET last_revision_at = now() - interval '9 minutes' WHERE post_id = $1`, [await dbId(id)]);
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 3, input: content({ title: "Still soon" }) });
        expect(await revisions(id)).toHaveLength(1);
        await sql(`UPDATE community.post_draft SET last_revision_at = now() - interval '11 minutes' WHERE post_id = $1`, [await dbId(id)]);
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 4, input: content({ title: "Later" }) });
        expect(await revisions(id)).toEqual([{ reason: "manual", title: "Base" }, { reason: "periodic", title: "Later" }]);
    });

    it("stamps the periodic clock when a due revision is a duplicate", async () => {
        const { id } = await blogDraftService.createDraft({ userId: a });
        const pk = await dbId(id);
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ title: "Dup" }), checkpoint: true });
        await sql(`UPDATE community.post_draft SET last_revision_at = now() - interval '11 minutes' WHERE post_id = $1`, [pk]);
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 2, input: content({ title: "Dup" }) });
        expect(await revisions(id)).toHaveLength(1);
        const { rows: [d] } = await sql(`SELECT last_revision_at > now() - interval '1 minute' AS fresh FROM community.post_draft WHERE post_id = $1`, [pk]);
        expect(d.fresh).toBe(true);
    });

    it("keeps 50 revisions but always the newest commit", async () => {
        const { id } = await blogDraftService.createDraft({ userId: a });
        const pk = await dbId(id);
        await sql(`INSERT INTO community.post_revision (post_id, draft_version, reason, title, created_at) VALUES ($1, 1, 'commit', 'Old commit', now() - interval '2 days')`, [pk]);
        await sql(
            `INSERT INTO community.post_revision (post_id, draft_version, reason, title, created_at)
             SELECT $1, 1, 'periodic', 'p' || g, now() - interval '1 day' + g * interval '1 minute' FROM generate_series(1, 55) g`, [pk]
        );
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ title: "Fresh" }), checkpoint: true });
        const rows = await revisions(id);
        expect(rows).toHaveLength(51);
        expect(rows.map((r) => r.title)).toContain("Old commit");
        expect(rows.at(-1)).toEqual({ reason: "manual", title: "Fresh" });
        expect(rows.map((r) => r.title)).not.toContain("p6");
        expect(rows.map((r) => r.title)).toContain("p7");
        // The list is capped at 50: the live commit replaces the oldest of the newest 50 (p7).
        const list = await blogDraftService.listRevisions({ userId: a, postId: id });
        expect(list).toHaveLength(50);
        expect(list[0].title).toBe("Fresh");
        expect(list.at(-1)).toMatchObject({ title: "Old commit", live: true });
        expect(list.map((r) => r.title)).not.toContain("p7");
        expect(list.filter((r) => r.live)).toHaveLength(1);
    });

    it("upgrades an identical newest revision to commit", async () => {
        const { id } = await blogDraftService.createDraft({ userId: a });
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ title: "Same" }), checkpoint: true });
        const { withTransaction } = await import("@/lib/dbTransaction");
        const { snapshot } = await import("@/services/blogDraft.service");
        const pk = await dbId(id);
        expect(await withTransaction((client) => snapshot(client, { postDbId: pk, reason: "commit", authorDbId: ids.a }))).toBe(false);
        expect(await revisions(id)).toEqual([{ reason: "commit", title: "Same" }]);
    });

    it("restores a revision into the draft after snapshotting the current one", async () => {
        const asset = await sql(
            `INSERT INTO storage.assets (public_id, provider, external_url, resource_type, owner_id, purpose) VALUES ($1, 'cloudinary', $2, 'image', $3, 'blog')`,
            [`${TAG}_ast9`, img(9), ids.a]
        );
        expect(asset.rowCount).toBe(1);
        const { id } = await blogDraftService.createDraft({ userId: a });
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 1, input: content({ title: "Old", body: "Old body", coverUrl: img(9) }), checkpoint: true });
        await blogDraftService.saveDraft({ userId: a, postId: id, expectedVersion: 2, input: content({ title: "Current", body: "Current body" }) });
        const [old] = await blogDraftService.listRevisions({ userId: a, postId: id });
        const full = await blogDraftService.getRevision({ userId: a, postId: id, revisionId: old.id });
        expect(full).toMatchObject({ id: old.id, reason: "manual", title: "Old", body: "Old body", tags: ["frontend"], coverUrl: img(9) });
        await expect(blogDraftService.getRevision({ userId: b, postId: id, revisionId: old.id })).rejects.toMatchObject({ status: 404 });
        await expect(blogDraftService.restoreRevision({ userId: a, postId: id, revisionId: old.id, expectedVersion: 1 })).rejects.toMatchObject({ status: 409 });
        const restored = await blogDraftService.restoreRevision({ userId: a, postId: id, revisionId: old.id, expectedVersion: 3 });
        expect(restored).toMatchObject({ version: 4, title: "Old", body: "Old body", tags: ["frontend"], coverUrl: img(9) });
        expect(restored.savedAt).toBeTruthy();
        expect(await revisions(id)).toEqual([{ reason: "manual", title: "Old" }, { reason: "restore", title: "Current" }]);
        expect((await blogService.getOwn({ userId: a, postId: id })).draft).toMatchObject({ title: "Old", version: 4, coverUrl: img(9) });
        // The cover asset is soft-deleted later: restoring the same revision again drops it instead of copying a dead id.
        await sql(`UPDATE storage.assets SET deleted_at = now() WHERE public_id = $1`, [`${TAG}_ast9`]);
        const again = await blogDraftService.restoreRevision({ userId: a, postId: id, revisionId: old.id, expectedVersion: 4 });
        expect(again).toMatchObject({ version: 5, coverUrl: null });
        const { rows: [d] } = await sql(`SELECT cover_asset_id FROM community.post_draft WHERE post_id = $1`, [await dbId(id)]);
        expect(d.cover_asset_id).toBeNull();
    });
});
