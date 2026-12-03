import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Owner-requested erasure of a verified account (audit B5-1, B5-2, B5-6, B5-8) against the PostgreSQL in
 * DATABASE_URL: the user row stays as a tombstone so orders, ledgers and audit rows keep their keys; the
 * personal data goes, and every file is queued for deletion after commit.
 */
const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `vt-erase-${Date.now().toString(36)}`;
const ulid26 = () => crypto.randomBytes(13).toString("hex").toUpperCase();

describe.skipIf(!hasDb)("account erasure (PostgreSQL)", () => {
    let sql;
    let purgeDb;
    let authService;
    let generateSonyflake;
    let n = 0;

    const makeUser = async () => {
        n += 1;
        const publicId = `${TAG}-${n}`;
        const id = String(generateSonyflake());
        await sql(
            `INSERT INTO identity.users (id, public_id, username, email, email_verified) VALUES ($1, $2, $2, $3, true)`,
            [id, publicId, `${publicId}@test.invalid`]
        );
        await sql(`INSERT INTO profile.info (user_id, surname, name, nickname, phone, bio, image) VALUES ($1, 'Real', 'Person', 'nick', '0900000000', 'my bio', 'https://img.invalid/a.png')`, [id]);
        await sql(`INSERT INTO identity.user_roles (user_id, role_id) VALUES ($1, public.default_role_id())`, [id]);
        return { publicId, id, username: publicId, email: `${publicId}@test.invalid` };
    };
    const one = async (query, params) => (await sql(query, params)).rows[0];
    const count = async (query, params) => (await sql(query, params)).rows[0].n;
    const outbox = async (ids, type) => (await one(`SELECT payload FROM identity.auth_outbox WHERE id = ANY($1::bigint[]) AND event_type = $2`, [ids, type]))?.payload;
    const asset = async (key, purpose) => (await one(
        `INSERT INTO storage.assets (public_id, provider, resource_type, object_key, owner_id, purpose) VALUES ($1, 's3', 'image', $2, $3, $4) RETURNING id`,
        [key, key, ...purpose])).id;

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ accountPurgeDb: purgeDb } = await import("@/db/accountPurge.db"));
        ({ authService } = await import("@/services/auth.service"));
        ({ generateSonyflake } = await import("@/lib/sonyflake"));
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM commerce.payment WHERE public_id LIKE $1`, [`${TAG}-%`]);
        await sql(`DELETE FROM commerce.orders WHERE public_id LIKE $1`, [`${TAG}-%`]);
        await sql(`DELETE FROM community.conversation WHERE direct_key LIKE $1`, [`${TAG}%`]);
        await sql(`DELETE FROM community.team WHERE name LIKE $1`, [`${TAG}%`]);
        await sql(`DELETE FROM challenge.coding_files WHERE file_path LIKE $1`, [`${TAG}%`]);
        await sql(`DELETE FROM storage.assets WHERE public_id LIKE $1`, [`${TAG}-%`]);
        await sql(`DELETE FROM identity.auth_outbox WHERE payload->>'userId' LIKE $1 OR payload::text LIKE $2`, [`${TAG}-%`, `%${TAG}%`]);
        await sql(`DELETE FROM identity.users WHERE public_id LIKE $1`, [`${TAG}-%`]);
    });

    it("anonymizes a verified account in place: tombstone, personal data gone, records kept, files queued", async () => {
        const user = await makeUser();
        const friend = await makeUser();
        const password = "Correct-horse-1";
        await sql(`INSERT INTO identity.accounts (user_id, provider, password_hash) VALUES ($1, 'credentials', $2)`, [user.id, await bcrypt.hash(password, 4)]);
        expect(await authService.checkPassword({ username: user.username, password })).toMatchObject({ id: user.publicId });
        await sql(`INSERT INTO identity.accounts (user_id, provider, provider_account_id, provider_email) VALUES ($1, 'google', $2, $3)`, [user.id, `g-${user.publicId}`, user.email]);
        const session = await authService.createSession({ userId: user.publicId, userAgent: "UA", ip: "10.1.2.3" });

        // Direct chat with one message and one attachment from the user, one message from the friend.
        const cnv = (await one(`INSERT INTO community.conversation (public_id, kind, direct_key) VALUES ($1, 'direct', $2) RETURNING id`, [`cnv_${ulid26()}`, `${TAG}:${n}`])).id;
        await sql(`INSERT INTO community.conversation_member (conversation_id, user_id, state) VALUES ($1, $2, 'accepted'), ($1, $3, 'accepted')`, [cnv, user.id, friend.id]);
        const msg = (await one(`INSERT INTO community.chat_message (public_id, conversation_id, sender_id, client_id, body) VALUES ($1, $2, $3, $4, 'secret text') RETURNING id`,
            [`msg_${ulid26()}`, cnv, user.id, crypto.randomUUID()])).id;
        await sql(`INSERT INTO community.chat_message (public_id, conversation_id, sender_id, client_id, body) VALUES ($1, $2, $3, $4, 'reply')`, [`msg_${ulid26()}`, cnv, friend.id, crypto.randomUUID()]);
        const chatKey = `${TAG}/chat/${ulid26()}.png`;
        await sql(`INSERT INTO community.chat_attachment (public_id, conversation_id, uploader_id, message_id, storage_key, content_type, size_bytes, kind, provider)
                   VALUES ($1, $2, $3, $4, $5, 'image/png', 10, 'image', 's3')`, [`att_${ulid26()}`, cnv, user.id, msg, chatKey]);

        // Avatar on storage, an order with a payment, an audit row, feedback, a notification, a draft and a published post.
        const avatarKey = `${TAG}/avatar/${ulid26()}`;
        const avatar = (await one(`INSERT INTO storage.assets (public_id, provider, resource_type, object_key, owner_id, purpose) VALUES ($1, 's3', 'image', $2, $3, 'avatar') RETURNING id`,
            [`${TAG}-avatar`, avatarKey, user.id])).id;
        await sql(`UPDATE profile.info SET avatar_asset_id = $2 WHERE user_id = $1`, [user.id, avatar]);
        const order = (await one(`INSERT INTO commerce.orders (public_id, user_id, status, total) VALUES ($1, $2, 'completed', 5) RETURNING id`, [`${TAG}-order`, user.id])).id;
        await sql(`INSERT INTO commerce.payment (public_id, order_id, provider, checkout_url, status, amount_minor, currency)
                   VALUES ($1, $2, 'stripe', 'https://pay.invalid/c?email=real@person', 'succeeded', 500, 'USD')`, [`${TAG}-pay`, order]);
        await sql(`INSERT INTO identity.audit_log (actor_id, action, target_type, target_id) VALUES ($1, 'test.erase', 'user', $2)`, [user.id, TAG]);
        await sql(`INSERT INTO community.feedback (user_id, title, feedback) VALUES ($1, 'my title', 'call me at 0900000000')`, [user.id]);
        await sql(`INSERT INTO profile.notification (user_id, message) VALUES ($1, 'hello')`, [user.id]);
        await sql(`INSERT INTO community.post (public_id, author_id, slug, title, excerpt, body_md, tags, status) VALUES
                   ($1, $3, $1, 'Draft', 'x', 'draft body', ARRAY['js'], 'draft'), ($2, $3, $2, 'Live', 'x', 'live body', ARRAY['js'], 'published')`,
        [`${TAG}-draft`, `${TAG}-live`, user.id]);
        await sql(`INSERT INTO community.friend (sender_id, receiver_id, status) VALUES ($1, $2, 'accepted')`, [user.id, friend.id]);

        // A blog image (a kept post may show it), a challenge file the user happens to own, a code submission on S3.
        const blogImage = await asset(`${TAG}-blog`, [user.id, "blog"]);
        const challengeId = (await one(`SELECT id FROM challenge.challenges ORDER BY id LIMIT 1`)).id;
        const challengeAsset = await asset(`${TAG}-challenge`, [user.id, null]);
        await sql(`INSERT INTO challenge.coding_files (challenge_id, file_path, asset_id) VALUES ($1, $2, $3)`, [challengeId, `${TAG}/main.js`, challengeAsset]);
        const snapshotKey = `${TAG}/snap/${ulid26()}`;
        await sql(`INSERT INTO challenge.code_submissions (public_id, user_id, challenge_id, language, source_snapshot) VALUES ($1, $2, $3, 'javascript', $4)`,
            [`${TAG}-sub`, user.id, challengeId, { s3_key: snapshotKey, s3_bucket: "code" }]);

        // A team that survives the user (friend stays approved) with a file of theirs in its chat, and a pending invite elsewhere.
        const teamId = `team_${ulid26()}`;
        const otherTeam = `team_${ulid26()}`;
        await sql(`INSERT INTO community.team (id, name, size, host_id) VALUES ($1, $3, 5, $4), ($2, $5, 5, $6)`, [teamId, otherTeam, `${TAG} t1`, user.id, `${TAG} t2`, friend.id]);
        await sql(`INSERT INTO community.team_members (team_id, user_id, status, joined_at) VALUES ($1, $3, 'approved', now() - interval '1 hour'), ($1, $4, 'approved', now()), ($2, $3, 'pending', NULL)`,
            [teamId, otherTeam, user.id, friend.id]);
        const teamCnv = (await one(`INSERT INTO community.conversation (public_id, kind, team_id) VALUES ($1, 'team', $2) RETURNING id`, [`cnv_${ulid26()}`, teamId])).id;
        const teamKey = `${TAG}/chat/${ulid26()}.webp`;
        await sql(`INSERT INTO community.chat_attachment (public_id, conversation_id, uploader_id, storage_key, content_type, size_bytes, kind, provider)
                   VALUES ($1, $2, $3, $4, 'image/webp', 10, 'image', 'cloudinary')`, [`att_${ulid26()}`, teamCnv, user.id, teamKey]);

        // Someone registered the names a public-id-derived tombstone would take: the erasure must not depend on them.
        await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $3, $4)`,
            [String(generateSonyflake()), `${TAG}-squat`, `deleted_${user.publicId}`, `deleted-${user.publicId}@invalid`]);

        const result = await purgeDb.anonymizeUser({ userPublicId: user.publicId });
        expect(result.status).toBe("deleted");

        // Tombstone: same keys, nothing identifying, free username/email, flagged deleted.
        const row = await one(`SELECT id::text, public_id, username, email, status::text, deleted_at FROM identity.users WHERE id = $1`, [user.id]);
        expect(row).toMatchObject({ id: user.id, public_id: user.publicId, status: "inactive" });
        // Random, not derived from the public id (which other users see), and the same suffix in both.
        const suffix = row.username.match(/^deleted_([0-9a-f]{32})$/)?.[1];
        expect(suffix).toBeTruthy();
        expect(row.email).toBe(`deleted-${suffix}@invalid`);
        expect(row.deleted_at).not.toBeNull();
        expect(await one(`SELECT surname, name, nickname, phone, bio, image, avatar_asset_id FROM profile.info WHERE user_id = $1`, [user.id]))
            .toEqual({ surname: "", name: "", nickname: null, phone: null, bio: null, image: null, avatar_asset_id: null });

        // Sign-in methods, sessions, chat, notifications, social links, unpublished posts: gone.
        expect(await count(`SELECT count(*)::int n FROM identity.accounts WHERE user_id = $1`, [user.id])).toBe(0);
        expect(await authService.getSessionStatus(session.sessionId)).toBeNull();
        expect(await one(`SELECT ip_address, user_agent, revoked_at IS NOT NULL AS revoked FROM identity.sessions WHERE id = $1`, [session.sessionId]))
            .toEqual({ ip_address: null, user_agent: null, revoked: true });
        expect(await one(`SELECT body, deleted_at IS NOT NULL AS deleted FROM community.chat_message WHERE id = $1`, [msg])).toEqual({ body: "", deleted: true });
        expect(await count(`SELECT count(*)::int n FROM community.chat_message WHERE conversation_id = $1 AND body = 'reply'`, [cnv])).toBe(1);
        expect(await count(`SELECT count(*)::int n FROM community.chat_attachment WHERE uploader_id = $1`, [user.id])).toBe(0);
        expect(await count(`SELECT count(*)::int n FROM profile.notification WHERE user_id = $1`, [user.id])).toBe(0);
        expect(await count(`SELECT count(*)::int n FROM community.friend WHERE sender_id = $1 OR receiver_id = $1`, [user.id])).toBe(0);
        expect(await count(`SELECT count(*)::int n FROM community.post WHERE public_id = $1`, [`${TAG}-draft`])).toBe(0);
        expect(await count(`SELECT count(*)::int n FROM community.post WHERE public_id = $1`, [`${TAG}-live`])).toBe(1);
        expect(await count(`SELECT count(*)::int n FROM storage.assets WHERE id = $1`, [avatar])).toBe(0);
        expect(await count(`SELECT count(*)::int n FROM storage.assets WHERE id = ANY($1::bigint[])`, [[blogImage, challengeAsset]])).toBe(2);
        expect(await one(`SELECT asset_id::text FROM challenge.coding_files WHERE file_path = $1`, [`${TAG}/main.js`])).toEqual({ asset_id: String(challengeAsset) });
        expect(await count(`SELECT count(*)::int n FROM challenge.code_submissions WHERE user_id = $1`, [user.id])).toBe(0);
        expect(await one(`SELECT host_id::text FROM community.team WHERE id = $1`, [teamId])).toEqual({ host_id: friend.id });
        expect(await count(`SELECT count(*)::int n FROM community.team_members WHERE user_id = $1 AND status = 'pending'`, [user.id])).toBe(0);

        // Kept records: feedback row without its text (B5-8), order + payment without personal data (B5-6), audit row.
        expect(await one(`SELECT title, feedback FROM community.feedback WHERE user_id = $1`, [user.id])).toEqual({ title: "", feedback: "" });
        expect(await one(`SELECT o.status::text, o.total::int, p.amount_minor::int, p.checkout_url FROM commerce.orders o JOIN commerce.payment p ON p.order_id = o.id WHERE o.id = $1`, [order]))
            .toEqual({ status: "completed", total: 5, amount_minor: 500, checkout_url: null });
        expect(await count(`SELECT count(*)::int n FROM identity.audit_log WHERE actor_id = $1 AND target_id = $2`, [user.id, TAG])).toBe(1);

        // Files, all in the durable outbox of the same transaction: storage and code snapshots (storage.purge), chat (chat.purge, B5-2).
        // Not the blog image nor the challenge file.
        expect((await outbox(result.outboxIds, "storage.purge")).files).toEqual(expect.arrayContaining([
            { provider: "s3", key: avatarKey, bucket: null },
            { provider: "s3", key: snapshotKey, bucket: "code" },
        ]));
        expect((await outbox(result.outboxIds, "storage.purge")).files).toHaveLength(2);
        expect((await outbox(result.outboxIds, "chat.purge")).items).toEqual([
            { kind: "image", provider: "s3", storageKey: chatKey },
            { kind: "image", provider: "cloudinary", storageKey: teamKey },
        ]);

        // The same password that worked before no longer signs in; the username and email can be registered again.
        await expect(authService.login({ username: user.username, password })).rejects.toMatchObject({ status: 401 });
        expect(await authService.checkPassword({ username: user.username, password })).toBeNull();
        const again = String(generateSonyflake());
        await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $3, $4)`, [again, `${user.publicId}-again`, user.username, user.email]);

        // Twice: nothing left to delete.
        expect((await purgeDb.anonymizeUser({ userPublicId: user.publicId })).status).toBe("gone");
    });

    it("the never-verified purge also returns the chat files the account uploaded (B5-2)", async () => {
        const user = await makeUser();
        await sql(`UPDATE identity.users SET email_verified = false, purge_after = now() WHERE id = $1`, [user.id]);
        const cnv = (await one(`INSERT INTO community.conversation (public_id, kind, direct_key) VALUES ($1, 'direct', $2) RETURNING id`, [`cnv_${ulid26()}`, `${TAG}:p${n}`])).id;
        const chatKey = `${TAG}/chat/${ulid26()}.txt`;
        await sql(`INSERT INTO community.chat_attachment (public_id, conversation_id, uploader_id, storage_key, content_type, size_bytes, kind, provider, file_name)
                   VALUES ($1, $2, $3, $4, 'text/plain', 10, 'file', 'upstash', 'notes.txt')`, [`att_${ulid26()}`, cnv, user.id, chatKey]);

        const result = await purgeDb.purgeUser({ userPublicId: user.publicId, requested: true });
        expect(result.status).toBe("purged");
        expect(result.chatFiles).toEqual([{ kind: "file", provider: "upstash", storageKey: chatKey }]);
        expect((await outbox(result.outboxIds, "chat.purge")).items).toEqual([{ kind: "file", provider: "upstash", storageKey: chatKey }]);
    });

    it("refuses the last active super admin and changes nothing; another super admin may go", async () => {
        const { adminUserDb } = await import("@/db/adminUser.db");
        const user = await makeUser();
        await sql(`INSERT INTO identity.user_roles (user_id, role_id) SELECT $1, id FROM identity.roles WHERE code = 'super_admin'`, [user.id]);

        // The shared database has its own super admins: make this one the last.
        const spy = vi.spyOn(adminUserDb, "lockActiveSuperAdmins").mockResolvedValueOnce([user.publicId]);
        expect(await purgeDb.anonymizeUser({ userPublicId: user.publicId })).toEqual({ status: "blocked" });
        expect(await one(`SELECT username, deleted_at FROM identity.users WHERE id = $1`, [user.id])).toEqual({ username: user.username, deleted_at: null });
        spy.mockRestore();

        const supers = await sql(`SELECT 1 FROM identity.users u JOIN identity.user_roles ur ON ur.user_id = u.id JOIN identity.roles r ON r.id = ur.role_id
                                  WHERE r.code = 'super_admin' AND u.status = 'active'`);
        expect(supers.rowCount).toBeGreaterThan(1);
        expect((await purgeDb.anonymizeUser({ userPublicId: user.publicId })).status).toBe("deleted");
        expect(await count(`SELECT count(*)::int n FROM identity.user_roles WHERE user_id = $1`, [user.id])).toBe(0);
    });

    it("a code submission racing the erasure is refused, so its uploaded snapshot is deleted by the caller", async () => {
        const { challengeDb } = await import("@/db/challenge.db");
        const user = await makeUser();
        expect((await purgeDb.anonymizeUser({ userPublicId: user.publicId })).status).toBe("deleted");
        const challengeId = (await one(`SELECT id FROM challenge.challenges ORDER BY id LIMIT 1`)).id;
        await expect(challengeDb.createPendingCodingSubmission({
            userDbId: user.id, challengeId, language: "javascript", maxAttempts: 99,
            asset: { publicId: `${TAG}-race`, objectKey: `${TAG}/race.js`, mimeType: "text/javascript", size: 1, originalName: "a.js" },
            submission: { publicId: `${TAG}-race-sub`, snapshot: { s3_key: `${TAG}/race.js` } },
            workspace: { publicId: `${TAG}-race-ws`, filePath: "a.js" },
        })).rejects.toMatchObject({ status: 401 });
        expect(await count(`SELECT count(*)::int n FROM storage.assets WHERE public_id = $1`, [`${TAG}-race`])).toBe(0);
    });

    it("an admin status change never re-activates a tombstone", async () => {
        const { adminUserService } = await import("@/services/adminUser.service");
        const user = await makeUser();
        expect((await purgeDb.anonymizeUser({ userPublicId: user.publicId })).status).toBe("deleted");

        const admin = await one(`SELECT u.id::text AS id, u.public_id FROM identity.users u JOIN identity.user_roles ur ON ur.user_id = u.id JOIN identity.roles r ON r.id = ur.role_id
                                 WHERE r.code = 'super_admin' AND u.status = 'active' AND u.deleted_at IS NULL LIMIT 1`);
        const actor = { id: admin.id, publicId: admin.public_id, rank: 1_000_000 };
        await expect(adminUserService.setStatus({ actor, userId: user.publicId, status: "active", reason: "test" }))
            .rejects.toMatchObject({ status: 409, errorCode: "ACCOUNT_DELETED" });
        expect(await one(`SELECT status::text FROM identity.users WHERE id = $1`, [user.id])).toEqual({ status: "inactive" });
    });
});
