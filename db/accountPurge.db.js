import { sql } from "@/lib/db";
import { withTransaction } from "@/lib/dbTransaction";
import { sessionDb } from "@/db/session.db";
import { teamDb } from "@/db/team.db";
import { adminUserDb } from "@/db/adminUser.db";

// Code-submission snapshots on S3 (a run's snapshot shares its submission's key).
const SNAPSHOTS = `SELECT 's3' AS provider, source_snapshot->>'s3_key' AS key, source_snapshot->>'s3_bucket' AS bucket
                   FROM challenge.code_submissions WHERE user_id = $1 AND source_snapshot ? 's3_key'`;

// Files of the user outside the database: storage assets and code snapshots.
async function ownedFiles(client, id) {
    const res = await client.query(
        `SELECT provider, object_key AS key, NULL AS bucket
         FROM storage.assets WHERE owner_id = $1 AND object_key IS NOT NULL
         UNION
         ${SNAPSHOTS};`,
        [id]
    );
    return res.rows;
}

// Blobs are deleted by the outbox worker after commit, with retries (never inline in the transaction):
// "storage.purge" `{ files: [{ provider, key, bucket }] }`, "chat.purge" `{ items: [{ kind, provider, storageKey }] }`.
async function queueOutbox(client, eventType, payload, list) {
    if (list.length === 0) return null;
    const queued = await client.query(
        `INSERT INTO identity.auth_outbox (event_type, payload) VALUES ($1, $2::jsonb) RETURNING id::text;`,
        [eventType, JSON.stringify(payload)]
    );
    return queued.rows[0].id;
}
const queueStoragePurge = (client, files) => queueOutbox(client, "storage.purge", { files }, files);
const queueChatPurge = (client, items) => queueOutbox(client, "chat.purge", { items }, items);

// Chat files the user uploaded, in any conversation (audit B5-2), in the shape chat's remove() takes.
async function uploadedChatFiles(client, id) {
    const res = await client.query(
        `SELECT kind, provider, storage_key AS "storageKey" FROM community.chat_attachment WHERE uploader_id = $1 ORDER BY id;`,
        [id]
    );
    return res.rows;
}

const uniqueFiles = (files) => [...new Map(files.map((file) => [file.storageKey, file])).values()];

/**
 * Never-verified accounts (docs/email-verification-plan.md 11.2): identity.users.purge_after is
 * set on sign-up (trigger, migrations 20261024_001, 20261026_003) and cleared for good once the
 * email is verified. verify_lock_at (plan 12) is the end of the 7-day grace period.
 */
export const accountPurgeDb = {
    /**
     * Marks up to `limit` accounts 2 days before their deadline as reminded; returns their public
     * ids. `userIds` narrows it (tests must not touch other accounts of a shared database).
     */
    claimReminders: async ({ limit = 50, userIds = null } = {}) => {
        const res = await sql(
            `UPDATE identity.users u SET purge_reminded_at = now()
             WHERE u.id IN (
                 SELECT id FROM identity.users
                 WHERE purge_after IS NOT NULL AND email_verified IS NOT TRUE AND status = 'active'
                   AND purge_reminded_at IS NULL AND purge_after - interval '2 days' <= now()
                   AND ($2::text[] IS NULL OR public_id = ANY($2::text[]))
                 ORDER BY purge_after
                 LIMIT $1
                 FOR UPDATE SKIP LOCKED
             )
             RETURNING u.public_id;`,
            [limit, userIds]
        );
        return res.rows.map((r) => r.public_id);
    },

    /**
     * Same as claimReminders for the lock deadline (plan 12): accounts locking within 48 hours,
     * not yet locked. Covers accounts that were verified once and changed their email.
     */
    claimLockReminders: async ({ limit = 50, userIds = null } = {}) => {
        const res = await sql(
            `UPDATE identity.users u SET lock_reminded_at = now()
             WHERE u.id IN (
                 SELECT id FROM identity.users
                 WHERE verify_lock_at > now() AND email_verified IS NOT TRUE AND status = 'active'
                   AND lock_reminded_at IS NULL AND verify_lock_at - interval '48 hours' <= now()
                   AND ($2::text[] IS NULL OR public_id = ANY($2::text[]))
                 ORDER BY verify_lock_at
                 LIMIT $1
                 FOR UPDATE SKIP LOCKED
             )
             RETURNING u.public_id;`,
            [limit, userIds]
        );
        return res.rows.map((r) => r.public_id);
    },

    /** Public ids of accounts past their deadline. */
    listDue: async ({ limit = 50 } = {}) => {
        const res = await sql(
            `SELECT public_id FROM identity.users
             WHERE purge_after <= now() AND email_verified IS NOT TRUE
             ORDER BY purge_after
             LIMIT $1;`,
            [limit]
        );
        return res.rows.map((r) => r.public_id);
    },

    /**
     * Deletes one never-verified account (past its deadline, or any time when `requested` by its
     * owner) and everything that cascades from it (profile, ledgers,
     * enrolments, submissions, comments, messages, tokens, sign-in methods), in one transaction.
     * The email is free again afterwards. Files outside the database are queued for deletion
     * (outbox "storage.purge") and sessions for cache invalidation ("session.revoked").
     * @returns {Promise<{ status: "purged" | "would_purge" | "skipped" | "gone", reason?: string,
     *                     files?: number, outboxIds?: string[], chatFiles?: object[] }>}
     * `chatFiles`: the account's own chat uploads and the files of the team conversations that ended with it, queued
     * in the same transaction (outbox "chat.purge").
     */
    purgeUser: async ({ userPublicId, dryRun = false, requested = false }) => {
        return withTransaction(async (client) => {
            // `requested`: the owner deletes it now (plan 12.4); still only a never-verified account.
            const userRes = await client.query(
                `SELECT id FROM identity.users
                 WHERE public_id = $1 AND email_verified IS NOT TRUE
                   AND purge_after IS NOT NULL AND ($2 OR purge_after <= now())
                 FOR UPDATE;`,
                [userPublicId, requested]
            );
            const id = userRes.rows[0]?.id;
            if (!id) return { status: "gone" }; // verified or deleted meanwhile

            // Never delete payment history; an actor of ledger / audit rows is an admin, not a
            // throwaway sign-up (those rows are append-only and would block the delete anyway).
            const blockers = await client.query(
                `SELECT
                     EXISTS (SELECT 1 FROM commerce.orders WHERE user_id = $1) AS orders,
                     EXISTS (SELECT 1 FROM profile.point_transaction WHERE actor_id = $1)
                       OR EXISTS (SELECT 1 FROM profile.exp_transaction WHERE actor_id = $1)
                       OR EXISTS (SELECT 1 FROM identity.audit_log WHERE actor_id = $1) AS actor;`,
                [id]
            );
            if (blockers.rows[0].orders) return { status: "skipped", reason: "orders" };
            if (blockers.rows[0].actor) return { status: "skipped", reason: "actor" };

            const files = await ownedFiles(client, id);
            if (dryRun) return { status: "would_purge", files: files.length };

            const revoked = await sessionDb.revokeSessionsTx(client, { userPublicId, reason: "account_purged" });

            // Tables whose foreign key to identity.users does not cascade.
            await client.query(`DELETE FROM roadmap.user_progress WHERE user_id = $1;`, [id]);
            await client.query(`DELETE FROM roadmap.roadmap_users WHERE user_id = $1;`, [id]);
            await client.query(`DELETE FROM storage.assets WHERE owner_id = $1;`, [id]);

            const outboxIds = [revoked.outboxId, await queueStoragePurge(client, files)];

            const uploaded = await uploadedChatFiles(client, id);
            const chatFiles = uniqueFiles([...uploaded, ...await teamDb.handOverAll(client, id)]);
            outboxIds.push(await queueChatPurge(client, chatFiles));
            await client.query(`DELETE FROM identity.users WHERE id = $1;`, [id]);
            return { status: "purged", files: files.length, outboxIds: outboxIds.filter(Boolean), chatFiles };
        });
    },

    /**
     * Owner-requested deletion of any account (audit B5-1), in one transaction. The user row stays as a
     * tombstone (`deleted-<public id>@invalid`, `deleted_<public id>`, deleted_at) so orders, payments,
     * point/exp ledgers and audit rows keep their keys and now name nobody; the old username and email are free.
     * Removed: sign-in methods, MFA, email tokens, roles, profile details, notifications, friends and blocks,
     * the account's chat messages (unsent, as a recall does) and uploads, unpublished blog posts, code
     * submissions, runs and workspaces, storage assets (not blog images, which kept published posts show and
     * the nightly orphan sweep takes later; never a challenge's files). Feedback keeps its row without text
     * (B5-8), payments lose their checkout URL (B5-6). Sessions are revoked and lose their IP and device.
     * The last active super admin is refused ("blocked"), as a role change would be (LAST_SUPER_ADMIN).
     * @returns {Promise<{ status: "deleted" | "gone" | "blocked", files?: number, outboxIds?: string[], chatFiles?: object[] }>}
     * `outboxIds` (session.revoked, storage.purge, chat.purge) for dispatchAuthOutbox after commit.
     */
    anonymizeUser: async ({ userPublicId }) => {
        return withTransaction(async (client) => {
            // Super admins first, then the user (maybe one of them, already locked): the order a role removal takes.
            const supers = await adminUserDb.lockActiveSuperAdmins(client);
            const userRes = await client.query(
                `SELECT id FROM identity.users WHERE public_id = $1 AND deleted_at IS NULL FOR UPDATE;`,
                [userPublicId]
            );
            const id = userRes.rows[0]?.id;
            if (!id) return { status: "gone" };
            if (supers.length <= 1 && supers.includes(userPublicId)) return { status: "blocked" };

            const revoked = await sessionDb.revokeSessionsTx(client, { userPublicId, reason: "account_deleted" });
            const q = (text) => client.query(text, [id]);
            await q(`UPDATE identity.sessions SET ip_address = NULL, user_agent = NULL WHERE user_id = $1;`);
            await q(`DELETE FROM identity.accounts WHERE user_id = $1;`);
            await q(`DELETE FROM identity.admin_mfa_recovery WHERE user_id = $1;`);
            await q(`DELETE FROM identity.admin_mfa WHERE user_id = $1;`);
            await q(`DELETE FROM identity.email_tokens WHERE user_id = $1;`);
            await q(`DELETE FROM identity.user_roles WHERE user_id = $1;`);

            await q(`UPDATE profile.info SET surname = '', name = '', nickname = NULL, phone = NULL, bio = NULL, image = NULL,
                         avatar_asset_id = NULL, show_profile = false, show_learning = false, show_on_leaderboard = false, updated_at = now()
                     WHERE user_id = $1;`);
            await q(`DELETE FROM profile.notification WHERE user_id = $1;`);
            await q(`DELETE FROM community.friend WHERE sender_id = $1 OR receiver_id = $1;`);
            await q(`DELETE FROM community.user_block WHERE blocker_id = $1 OR blocked_id = $1;`);
            await q(`UPDATE community.feedback SET title = '', feedback = '' WHERE user_id = $1;`);
            await q(`UPDATE commerce.payment SET checkout_url = NULL, updated_at = now()
                     WHERE checkout_url IS NOT NULL AND order_id IN (SELECT id FROM commerce.orders WHERE user_id = $1);`);

            // Chat: every message of the account is unsent (the conversation keeps its order), its files go.
            const uploaded = await uploadedChatFiles(client, id);
            await q(`DELETE FROM community.chat_reaction
                     WHERE user_id = $1 OR message_id IN (SELECT id FROM community.chat_message WHERE sender_id = $1);`);
            await q(`DELETE FROM community.chat_attachment WHERE uploader_id = $1;`);
            await q(`UPDATE community.chat_message SET body = '', deleted_at = COALESCE(deleted_at, now()) WHERE sender_id = $1;`);
            const chatFiles = uniqueFiles([...uploaded, ...await teamDb.handOverAll(client, id)]);
            await q(`DELETE FROM community.team_members WHERE user_id = $1 AND status = 'pending';`);

            // Published posts stay (content public already); everything else of the blog goes with its drafts.
            await q(`DELETE FROM community.post WHERE author_id = $1 AND (status <> 'published' OR deleted_at IS NOT NULL);`);

            const snapshots = (await q(`${SNAPSHOTS};`)).rows;
            await q(`DELETE FROM challenge.code_runs
                     WHERE user_id = $1 OR submission_id IN (SELECT id FROM challenge.code_submissions WHERE user_id = $1);`);
            await q(`DELETE FROM challenge.code_submissions WHERE user_id = $1;`);
            await q(`DELETE FROM challenge.coding_workspaces WHERE user_id = $1;`);
            const assets = (await q(
                `DELETE FROM storage.assets a
                 WHERE owner_id = $1 AND purpose IS DISTINCT FROM 'blog'
                   AND NOT EXISTS (SELECT 1 FROM challenge.coding_files f WHERE f.asset_id = a.id)
                 RETURNING provider, object_key AS key, NULL AS bucket;`
            )).rows.filter((file) => file.key);
            const files = [...assets, ...snapshots];

            // A random suffix: a name derived from the public id could be registered first and block the erasure.
            await q(`UPDATE identity.users
                     SET email = 'deleted-' || r.suffix || '@invalid', username = 'deleted_' || r.suffix,
                         status = 'inactive', status_reason = NULL, status_until = NULL,
                         purge_after = NULL, purge_reminded_at = NULL, verify_lock_at = NULL, lock_reminded_at = NULL,
                         deleted_at = now(), updated_at = now()
                     FROM (SELECT replace(gen_random_uuid()::text, '-', '') AS suffix) r
                     WHERE id = $1;`);

            const outboxIds = [revoked.outboxId, await queueStoragePurge(client, files), await queueChatPurge(client, chatFiles)].filter(Boolean);
            return { status: "deleted", files: files.length, outboxIds, chatFiles };
        });
    },
};

export default accountPurgeDb;
