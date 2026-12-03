import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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
        return { publicId, id, username: publicId, email: `${publicId}@test.invalid` };
    };
    const one = async (query, params) => (await sql(query, params)).rows[0];
    const count = async (query, params) => (await sql(query, params)).rows[0].n;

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
        await sql(`DELETE FROM storage.assets WHERE public_id LIKE $1`, [`${TAG}-%`]);
        await sql(`DELETE FROM identity.auth_outbox WHERE payload->>'userId' LIKE $1 OR payload::text LIKE $2`, [`${TAG}-%`, `%${TAG}%`]);
        await sql(`DELETE FROM identity.users WHERE public_id LIKE $1`, [`${TAG}-%`]);
    });

    it("anonymizes a verified account in place: tombstone, personal data gone, records kept, files queued", async () => {
        const user = await makeUser();
        const friend = await makeUser();
        const hash = "$2b$04$abcdefghijklmnopqrstuuJxGpI5yIHrT6pS0nQ0sRZb8u4o9vR5y"; // never compared here
        await sql(`INSERT INTO identity.accounts (user_id, provider, password_hash) VALUES ($1, 'credentials', $2)`, [user.id, hash]);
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

        const result = await purgeDb.anonymizeUser({ userPublicId: user.publicId });
        expect(result.status).toBe("deleted");

        // Tombstone: same keys, nothing identifying, free username/email, flagged deleted.
        const row = await one(`SELECT id::text, public_id, username, email, status::text, deleted_at FROM identity.users WHERE id = $1`, [user.id]);
        expect(row).toMatchObject({ id: user.id, public_id: user.publicId, email: `deleted-${user.publicId}@invalid`, username: `deleted_${user.publicId}`, status: "inactive" });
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

        // Kept records: feedback row without its text (B5-8), order + payment without personal data (B5-6), audit row.
        expect(await one(`SELECT title, feedback FROM community.feedback WHERE user_id = $1`, [user.id])).toEqual({ title: "", feedback: "" });
        expect(await one(`SELECT o.status::text, o.total::int, p.amount_minor::int, p.checkout_url FROM commerce.orders o JOIN commerce.payment p ON p.order_id = o.id WHERE o.id = $1`, [order]))
            .toEqual({ status: "completed", total: 5, amount_minor: 500, checkout_url: null });
        expect(await count(`SELECT count(*)::int n FROM identity.audit_log WHERE actor_id = $1 AND target_id = $2`, [user.id, TAG])).toBe(1);

        // Files: storage blobs through the outbox (storage.purge), chat blobs for queueAttachmentDelete after commit (B5-2).
        const purge = await one(`SELECT payload FROM identity.auth_outbox WHERE id = ANY($1::bigint[]) AND event_type = 'storage.purge'`, [result.outboxIds]);
        expect(purge.payload.files).toEqual([{ provider: "s3", key: avatarKey, bucket: null }]);
        expect(result.chatFiles).toEqual([{ kind: "image", provider: "s3", storageKey: chatKey }]);

        // Cannot sign in; the username and email can be registered again.
        await expect(authService.login({ username: user.username, password: "anything" })).rejects.toMatchObject({ status: 401 });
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
    });
});
