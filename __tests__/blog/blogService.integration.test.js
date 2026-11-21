// Author writes and public reads against real PostgreSQL; test users are deleted afterwards (posts cascade).
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `bs${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
const img = (n) => `https://res.cloudinary.com/demo/image/upload/${TAG}-${n}.png`;
const input = (over = {}) => ({ title: "A fine post title", tags: ["js"], body: "Hello world", submit: false, ...over });

describe.skipIf(!hasDb)("blog service (PostgreSQL)", () => {
    let sql, blogService;
    const ids = {};
    const newUser = async (name, verified = true) => {
        const publicId = `${TAG}_${name}`;
        const id = String(970000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email, email_verified) VALUES ($1, $2, $2, $3, $4)`, [id, publicId, `${publicId}@test.invalid`, verified]);
        await sql(`INSERT INTO profile.info (user_id, surname, name) VALUES ($1, 'T', 'T')`, [id]);
        ids[name] = id;
        return publicId;
    };
    const setStatus = (postId, status) => sql(`UPDATE community.post SET status = $2, hidden_at = now() WHERE public_id = $1`, [postId, status]);
    const approve = (postId) => sql(`UPDATE community.post SET approved_at = now() WHERE public_id = $1`, [postId]);
    let a, b;

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ blogService } = await import("@/services/blog.service"));
        a = await newUser("a");
        b = await newUser("b");
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM storage.assets WHERE public_id LIKE $1`, [`${TAG}%`]);
        await sql(`DELETE FROM identity.users WHERE public_id LIKE $1`, [`${TAG}%`]);
    });

    it("first submitted post waits for review", async () => {
        const post = await blogService.create({ userId: a, input: input({ submit: true }) });
        expect(post).toMatchObject({ status: "pending" });
        expect(post.id).toMatch(/^pst_[0-9a-z]{26}$/);
    });

    it("a trusted author publishes at once", async () => {
        const c = await newUser("c");
        const first = await blogService.create({ userId: c, input: input({ submit: true }) });
        await approve(first.id);
        const second = await blogService.create({ userId: c, input: input({ submit: true, title: "Second post here" }) });
        expect(second.status).toBe("published");
        expect((await sql(`SELECT published_at FROM community.post WHERE public_id = $1`, [second.id])).rows[0].published_at).not.toBeNull();
        expect((await blogService.listMine({ userId: c })).trusted).toBe(true);
        // My posts shows each post's first line.
        expect((await blogService.listMine({ userId: c })).items[0].excerpt).toBeTruthy();
    });

    it("draft stays draft", async () => {
        expect(await blogService.create({ userId: a, input: input() })).toMatchObject({ status: "draft" });
    });

    it("unverified email cannot write", async () => {
        const u = await newUser("u", false);
        await expect(blogService.create({ userId: u, input: input() })).rejects.toMatchObject({ status: 403, message: "Verify your email to write on the blog" });
    });

    it("another user's post is 404", async () => {
        const post = await blogService.create({ userId: a, input: input() });
        await expect(blogService.update({ userId: b, postId: post.id, input: input() })).rejects.toMatchObject({ status: 404 });
        await expect(blogService.remove({ userId: b, postId: post.id })).rejects.toMatchObject({ status: 404 });
        await expect(blogService.getOwn({ userId: b, postId: post.id })).rejects.toMatchObject({ status: 404 });
    });

    it("images from other origins are refused", async () => {
        await expect(blogService.create({ userId: a, input: input({ body: "![a](https://evil.example/a.png)" }) })).rejects.toMatchObject({ status: 400 });
    });

    it("twenty-one images are refused", async () => {
        const body = Array.from({ length: 21 }, (_, n) => `![i](${img(n)})`).join("\n\n");
        await expect(blogService.create({ userId: a, input: input({ body }) })).rejects.toMatchObject({ status: 400 });
    });

    it("links own blog assets", async () => {
        const asset = (owner, n) => sql(
            `INSERT INTO storage.assets (public_id, provider, external_url, resource_type, owner_id, purpose) VALUES ($1, 'cloudinary', $2, 'image', $3, 'blog')`,
            [`${TAG}_ast${n}`, img(n), ids[owner]]
        );
        await asset("a", 1);
        // Same URL pattern but owned by B: A may not use it, and nothing is written.
        await asset("b", 2);
        const count = async (id) => (await sql(`SELECT count(*)::int AS n FROM community.post_asset pa JOIN community.post p ON p.id = pa.post_id WHERE p.public_id = $1`, [id])).rows[0].n;
        await expect(blogService.create({ userId: a, input: input({ title: "Borrowed image", body: `![x](${img(1)})\n\n![y](${img(2)})` }) }))
            .rejects.toMatchObject({ status: 400, message: "Images must be uploaded to CodeDev" });
        expect((await sql(`SELECT count(*)::int AS n FROM community.post WHERE author_id = $1 AND title = 'Borrowed image'`, [ids.a])).rows[0].n).toBe(0);
        // A Cloudinary URL that is no one's asset is refused too, although its origin is allowed.
        await expect(blogService.create({ userId: a, input: input({ body: `![z](${img(99)})` }) }))
            .rejects.toMatchObject({ status: 400, message: "Images must be uploaded to CodeDev" });
        const post = await blogService.create({ userId: a, input: input({ body: `![x](${img(1)})` }) });
        expect(await count(post.id)).toBe(1);
        await blogService.update({ userId: a, postId: post.id, input: input({ body: "no images" }) });
        expect(await count(post.id)).toBe(0);
    });

    describe("chosen cover", () => {
        const asset = (owner, n) => sql(
            `INSERT INTO storage.assets (public_id, provider, external_url, resource_type, owner_id, purpose) VALUES ($1, 'cloudinary', $2, 'image', $3, 'blog')`,
            [`${TAG}_cv${n}`, img(n), ids[owner]]
        );
        const publish = (id) => sql(`UPDATE community.post SET status = 'published', published_at = now() WHERE public_id = $1`, [id]);
        const linked = async (id) => (await sql(`SELECT a.external_url FROM community.post_asset pa JOIN community.post p ON p.id = pa.post_id JOIN storage.assets a ON a.id = pa.asset_id WHERE p.public_id = $1`, [id])).rows.map((r) => r.external_url);

        it("stores a chosen cover and reads it back", async () => {
            await asset("a", 7);
            const post = await blogService.create({ userId: a, input: input({ coverUrl: img(7) }) });
            expect((await blogService.getOwn({ userId: a, postId: post.id })).coverUrl).toBe(img(7));
            await publish(post.id);
            expect((await blogService.getPublishedBySlug(post.slug)).cover).toBe(img(7));
            expect(await linked(post.id)).toContain(img(7));
        });

        it("refuses a cover owned by another user", async () => {
            await asset("b", 8);
            await expect(blogService.create({ userId: a, input: input({ coverUrl: img(8) }) })).rejects.toMatchObject({ status: 400 });
        });

        it("clears the cover with null and falls back to the first body image", async () => {
            await asset("a", 9);
            await asset("a", 10);
            const post = await blogService.create({ userId: a, input: input({ body: `![x](${img(10)})`, coverUrl: img(9) }) });
            await publish(post.id);
            await blogService.update({ userId: a, postId: post.id, input: input({ body: `![x](${img(10)})`, coverUrl: null }) });
            expect((await blogService.getOwn({ userId: a, postId: post.id })).coverUrl).toBeNull();
            expect((await blogService.getPublishedBySlug(post.slug)).cover).toBe(img(10));
            expect((await blogService.listMine({ userId: a })).items.find((i) => i.id === post.id).cover).toBe(img(10));
        });

        it("falls back to the first body image when the cover asset is deleted", async () => {
            await asset("a", 11);
            await asset("a", 12);
            const post = await blogService.create({ userId: a, input: input({ body: `![x](${img(12)})`, coverUrl: img(11) }) });
            await publish(post.id);
            await sql(`UPDATE storage.assets SET deleted_at = now() WHERE public_id = $1`, [`${TAG}_cv11`]);
            expect((await blogService.getPublishedBySlug(post.slug)).cover).toBe(img(12));
        });

        it("keeps the cover when the same image is removed from the body", async () => {
            await asset("a", 13);
            const post = await blogService.create({ userId: a, input: input({ body: `![x](${img(13)})`, coverUrl: img(13) }) });
            await blogService.update({ userId: a, postId: post.id, input: input({ body: "no images", coverUrl: img(13) }) });
            expect((await blogService.getOwn({ userId: a, postId: post.id })).coverUrl).toBe(img(13));
            expect(await linked(post.id)).toEqual([img(13)]);
        });
    });

    it("hidden post can be appealed once", async () => {
        const post = await blogService.create({ userId: a, input: input() });
        await setStatus(post.id, "hidden");
        await sql(`UPDATE community.post SET hidden_at = '2026-01-01T00:00:00Z' WHERE public_id = $1`, [post.id]);
        const appeal = { ...input(), appealReason: "Please look again, thanks" };
        await expect(blogService.update({ userId: a, postId: post.id, input: appeal })).resolves.toMatchObject({ status: "pending" });
        expect((await sql(`SELECT hidden_at = '2026-01-01T00:00:00Z' AS same FROM community.post WHERE public_id = $1`, [post.id])).rows[0].same).toBe(true);
        expect((await sql(`SELECT appealed_at FROM community.post WHERE public_id = $1`, [post.id])).rows[0].appealed_at).not.toBeNull();
        await expect(blogService.update({ userId: a, postId: post.id, input: appeal })).rejects.toMatchObject({ status: 409 });
        await setStatus(post.id, "hidden");
        await expect(blogService.update({ userId: a, postId: post.id, input: appeal })).rejects.toMatchObject({ status: 403 });
        const mine = (await blogService.listMine({ userId: a })).items.find((item) => item.id === post.id);
        expect(mine.purgeAt).toBeInstanceOf(Date);
    });

    it("public reads show only published", async () => {
        const d = await newUser("d");
        const pending = await blogService.create({ userId: d, input: input({ submit: true, tags: [`${TAG}x`] }) });
        expect(await blogService.getPublishedBySlug(pending.slug)).toBeNull();
        await approve(pending.id);
        const made = [];
        for (let n = 0; n < 13; n++) made.push(await blogService.create({ userId: d, input: input({ submit: true, title: `Public post ${n}`, tags: [`${TAG}t`] }) }));
        expect(made.every((post) => post.status === "published")).toBe(true);
        const first = await blogService.listPublished({ tag: `${TAG}t` });
        expect(first.items).toHaveLength(12);
        expect(first.nextCursor).toBeTruthy();
        const second = await blogService.listPublished({ tag: `${TAG}t`, cursor: first.nextCursor });
        expect(second.items).toHaveLength(1);
        expect(second.nextCursor).toBeNull();
        expect(first.items[0]).toMatchObject({ readingMinutes: 1, cover: null, author: { id: d, username: d } });
        expect(await blogService.listPublished({ tag: `${TAG}x` })).toMatchObject({ items: [] });
        expect(await blogService.getPublishedBySlug(made[0].slug)).toMatchObject({ id: made[0].id, body: "Hello world" });
    });

    it("sorts by likes, then newest, then id, with a stable cursor", async () => {
        const g = await newUser("g");
        const topTag = `${TAG}top`;
        const made = [];
        for (let n = 0; n < 4; n++) made.push(await blogService.create({ userId: g, input: input({ submit: false, title: `Tie post ${n}`, tags: [topTag] }) }));
        const [pa, pb, pc, pd] = made.map((p) => p.id);
        const publish = (id, likes, at) => sql(`UPDATE community.post SET status = 'published', published_at = $3::timestamptz, like_count = $2 WHERE public_id = $1`, [id, likes, at]);
        await publish(pa, 9, "2026-01-01T00:00:00Z");
        await publish(pb, 5, "2026-01-03T00:00:00Z");
        await publish(pc, 5, "2026-01-02T00:00:00Z");
        await publish(pd, 5, "2026-01-02T00:00:00Z");
        const { blogDb } = await import("@/db/blog.db");
        const seen = [];
        let cursor = null;
        for (let n = 0; n < 4; n++) {
            const [row] = await blogDb.listPublished({ tag: topTag, sort: "top", cursor, limit: 1 });
            seen.push(row.id);
            cursor = { likeCount: row.like_count, createdAt: row.cursor_at, id: row.cursor_id };
        }
        expect(seen).toEqual([pa, pb, ...[pc, pd].sort().reverse()]);
        expect(await blogDb.listPublished({ tag: topTag, sort: "top", cursor, limit: 1 })).toEqual([]);
    });

    it("pages the top sort through a real nextCursor and rejects a 2-part cursor", async () => {
        const i = await newUser("i");
        const pagedTag = `${TAG}pg`;
        const made = [];
        for (let n = 0; n < 14; n++) made.push(await blogService.create({ userId: i, input: input({ submit: false, title: `Paged post ${n}`, tags: [pagedTag] }) }));
        for (const [n, post] of made.entries()) {
            await sql(`UPDATE community.post SET status = 'published', like_count = $2, published_at = now() - ($3 || ' minutes')::interval WHERE public_id = $1`, [post.id, n % 3, String(n)]);
        }
        const first = await blogService.listPublished({ tag: pagedTag, sort: "top" });
        expect(first.items).toHaveLength(12);
        expect(first.nextCursor).toBeTruthy();
        const second = await blogService.listPublished({ tag: pagedTag, sort: "top", cursor: first.nextCursor });
        expect(second.nextCursor).toBeNull();
        const items = [...first.items, ...second.items];
        expect(new Set(items.map((p) => p.id)).size).toBe(14);
        const likes = items.map((p) => p.likeCount);
        expect(likes).toEqual([...likes].sort((x, y) => y - x));
        const { encodeCursor } = await import("@/lib/keysetCursor");
        const last = first.items[11];
        await expect(blogService.listPublished({ tag: pagedTag, sort: "top", cursor: encodeCursor(new Date().toISOString(), last.id) })).rejects.toMatchObject({ status: 400 });
        await expect(blogService.listPublished({ tag: pagedTag, sort: "top", cursor: "bad" })).rejects.toMatchObject({ status: 400 });
    });

    it("searches title and excerpt literally", async () => {
        const h = await newUser("h");
        const searchTag = `${TAG}srch`;
        const one = await blogService.create({ userId: h, input: input({ title: "100% coverage", tags: [searchTag] }) });
        const two = await blogService.create({ userId: h, input: input({ title: "1000 coverage", tags: [searchTag] }) });
        await sql(`UPDATE community.post SET status = 'published', published_at = now() WHERE public_id = ANY($1)`, [[one.id, two.id]]);
        expect((await blogService.listPublished({ tag: searchTag, q: "100%" })).items.map((p) => p.id)).toEqual([one.id]);
        expect((await blogService.listPublished({ tag: searchTag, q: "COVERAGE" })).items).toHaveLength(2);
        const snake = await blogService.create({ userId: h, input: input({ title: "snake_case", tags: [searchTag] }) });
        const snakeX = await blogService.create({ userId: h, input: input({ title: "snakeXcase", tags: [searchTag] }) });
        await sql(`UPDATE community.post SET status = 'published', published_at = now() WHERE public_id = ANY($1)`, [[snake.id, snakeX.id]]);
        expect((await blogService.listPublished({ tag: searchTag, q: "snake_case" })).items.map((p) => p.id)).toEqual([snake.id]);
    });

    describe("featured post and author count", () => {
        const publishWith = async (userId, title, { image, at = "now()" } = {}) => {
            const post = await blogService.create({ userId, input: input({ title }) });
            await sql(`UPDATE community.post SET status = 'published', published_at = ${at}, body_md = $2 WHERE public_id = $1`, [post.id, image ? `![x](${img(image)})` : "plain"]);
            return post;
        };
        const likeAll = (postId, voters, ago = "0 days") => sql(
            `INSERT INTO community.post_like (post_id, user_id, created_at) SELECT p.id, v, now() - $3::interval FROM community.post p, unnest($2::bigint[]) v WHERE p.public_id = $1`,
            [postId, voters, ago]);

        // The dev DB is shared: rank only this file's own posts, never the global top one.
        const ownOrder = async (posts) => {
            const { blogDb } = await import("@/db/blog.db");
            const own = new Set(posts.map((post) => post.id));
            return (await blogDb.featuredCandidates(100000)).map((row) => row.id).filter((id) => own.has(id));
        };

        it("ranks posts with an image by this week's likes and skips imageless ones in SQL", async () => {
            const w = await newUser("feat");
            const voters = [];
            for (let n = 0; n < 3; n++) { await newUser(`v${n}`); voters.push(ids[`v${n}`]); }
            const plain = await publishWith(w, "Liked but imageless");
            const pic = await publishWith(w, "Liked with an image", { image: 40 });
            const old = await publishWith(w, "Liked long ago", { image: 41 });
            await likeAll(plain.id, voters);
            await likeAll(pic.id, voters.slice(0, 1));
            await likeAll(old.id, voters, "8 days");
            expect(await ownOrder([plain, pic, old])).toEqual([pic.id, old.id]);
            expect((await blogService.getFeatured()).cover).toBeTruthy();
        });

        it("ranks newest first without likes, and getFeatured skips a candidate whose image is not allowed", async () => {
            const w = await newUser("fall");
            const plain = await publishWith(w, "Newest imageless", { at: "'2100-01-02T00:00:00Z'" });
            const older = await publishWith(w, "Older with image", { image: 43, at: "'2099-01-01T00:00:00Z'" });
            const pic = await publishWith(w, "Newest with image", { image: 42, at: "'2100-01-01T00:00:00Z'" });
            expect(await ownOrder([plain, older, pic])).toEqual([pic.id, older.id]);

            const { blogDb } = await import("@/db/blog.db");
            const [row] = (await blogDb.featuredCandidates(100000)).filter((r) => r.id === pic.id);
            const foreign = { ...row, id: "pst_foreign", cover_url: null, body: "![x](https://evil.test/a.png)" };
            const spy = vi.spyOn(blogDb, "featuredCandidates");
            try {
                spy.mockResolvedValueOnce([foreign, row]);
                expect((await blogService.getFeatured()).id).toBe(pic.id);
                spy.mockResolvedValueOnce([]);
                expect(await blogService.getFeatured()).toBeNull();
            } finally { spy.mockRestore(); }
        });

        it("counts only the author's published posts", async () => {
            const w = await newUser("cnt");
            const live = await publishWith(w, "Published one");
            await blogService.create({ userId: w, input: input({ title: "Still a draft" }) });
            const hidden = await publishWith(w, "Hidden one");
            await setStatus(hidden.id, "hidden");
            expect((await blogService.getPublishedBySlug(live.slug)).author.posts).toBe(1);
        });
    });

    it("remove hides it from public reads", async () => {
        const e = await newUser("e");
        const first = await blogService.create({ userId: e, input: input({ submit: true }) });
        await approve(first.id);
        const post = await blogService.create({ userId: e, input: input({ submit: true, title: "To be removed" }) });
        expect(await blogService.getPublishedBySlug(post.slug)).not.toBeNull();
        const { revalidateTag } = await import("next/cache");
        revalidateTag.mockClear();
        await blogService.update({ userId: e, postId: post.id, input: input({ submit: true, title: "To be removed, edited" }) });
        // An edit of a live post may be served stale once; a removal expires at once.
        expect(revalidateTag).toHaveBeenLastCalledWith(`post:${post.id}`, "max");
        await expect(blogService.remove({ userId: e, postId: post.id })).resolves.toEqual({ deleted: true });
        expect(revalidateTag).toHaveBeenLastCalledWith(`post:${post.id}`, { expire: 0 });
        expect(await blogService.getPublishedBySlug(post.slug)).toBeNull();
        expect((await blogService.listMine({ userId: e })).items.some((item) => item.id === post.id)).toBe(false);
    });

    it("listMine reads the draft title, flags unpublished changes of published posts only, carries the schedule, and hides empty drafts", async () => {
        const { blogDraftService } = await import("@/services/blogDraft.service");
        const f = await newUser("f");
        const content = (over) => ({ title: "", body: "", tags: [], coverUrl: null, ...over });
        const empty = await blogDraftService.createDraft({ userId: f });
        const titled = await blogDraftService.createDraft({ userId: f });
        await blogDraftService.saveDraft({ userId: f, postId: titled.id, expectedVersion: 1, input: content({ title: "Only a draft title" }) });
        // Committed once, then edited again: the draft is ahead of the committed copy.
        const edited = await blogDraftService.createDraft({ userId: f });
        const { version } = await blogDraftService.saveDraft({ userId: f, postId: edited.id, expectedVersion: 1, input: content({ title: "Committed title", body: "Body", tags: ["frontend"] }) });
        await blogService.commit({ userId: f, postId: edited.id, expectedVersion: version, input: { submit: false } });
        await blogDraftService.saveDraft({ userId: f, postId: edited.id, expectedVersion: version, input: content({ title: "Newer draft title", body: "Body", tags: ["frontend"] }) });
        // The same on a post that was published once: only that one flags unpublished changes.
        const live = await blogDraftService.createDraft({ userId: f });
        const liveSaved = await blogDraftService.saveDraft({ userId: f, postId: live.id, expectedVersion: 1, input: content({ title: "Live title", body: "Body", tags: ["frontend"] }) });
        await blogService.commit({ userId: f, postId: live.id, expectedVersion: liveSaved.version, input: { submit: false } });
        await sql(`UPDATE community.post SET status = 'published', published_at = now() WHERE public_id = $1`, [live.id]);
        await blogDraftService.saveDraft({ userId: f, postId: live.id, expectedVersion: liveSaved.version, input: content({ title: "Live title, edited", body: "Body", tags: ["frontend"] }) });
        // An untrusted author's schedule waits for review with its time.
        const timed = await blogDraftService.createDraft({ userId: f });
        const saved = await blogDraftService.saveDraft({ userId: f, postId: timed.id, expectedVersion: 1, input: content({ title: "Timed post", body: "Body", tags: ["frontend"] }) });
        const at = new Date(Date.now() + 86400000).toISOString();
        await blogService.commit({ userId: f, postId: timed.id, expectedVersion: saved.version, input: { submit: true, scheduleAt: at } });

        const items = (await blogService.listMine({ userId: f })).items;
        expect(items.some((item) => item.id === empty.id)).toBe(false);
        expect(items.find((item) => item.id === titled.id)).toMatchObject({ title: "Only a draft title", hasUnpublishedChanges: false });
        expect(items.find((item) => item.id === edited.id)).toMatchObject({ title: "Newer draft title", hasUnpublishedChanges: false, scheduledAt: null, archivedAt: null });
        expect(items.find((item) => item.id === live.id)).toMatchObject({ title: "Live title, edited", hasUnpublishedChanges: true });
        const timedItem = items.find((item) => item.id === timed.id);
        expect(timedItem).toMatchObject({ status: "pending", hasUnpublishedChanges: false });
        expect(new Date(timedItem.scheduledAt).toISOString()).toBe(at);

        // A committed post stays listed (under its committed title) after its draft is blanked; never published, so no badge.
        await blogDraftService.saveDraft({ userId: f, postId: timed.id, expectedVersion: saved.version, input: content() });
        const blanked = (await blogService.listMine({ userId: f })).items.find((item) => item.id === timed.id);
        expect(blanked).toMatchObject({ title: "Timed post", status: "pending", hasUnpublishedChanges: false });
    });
});
