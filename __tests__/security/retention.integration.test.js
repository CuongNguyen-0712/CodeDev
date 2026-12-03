import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Retention (audit B5-3, B5-4): audit-log IPs are cleared after 180 days, dead letters and dead outbox
 * rows are deleted after 30 days, in bounded batches. Fixtures are tagged and removed in afterAll,
 * except audit rows (append-only): those only carry the tag and lose their IP in the test.
 * The drain loops run the real jobs, so on a dev database they also clear old IPs and old dead letters /
 * dead outbox rows that are not fixtures (the same thing the nightly job would do there).
 */
const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `ret${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

let sql, dbPool, adminDb, deadLetterDb, sessionDb;
const day = (n) => `now() - interval '${n} days'`;

describe.skipIf(!hasDb)("retention jobs (PostgreSQL)", () => {
    beforeAll(async () => {
        ({ sql, dbPool } = await import("@/lib/db"));
        ({ adminDb } = await import("@/db/admin.db"));
        ({ deadLetterDb } = await import("@/db/deadLetter.db"));
        ({ sessionDb } = await import("@/db/session.db"));
    });

    afterAll(async () => {
        await sql(`DELETE FROM ops.dead_letters WHERE source = $1`, [TAG]);
        await sql(`DELETE FROM identity.auth_outbox WHERE event_type = $1`, [TAG]);
        await dbPool?.end?.();
    });

    it("clears the IP of audit rows older than 180 days in batches, keeps the rest of the row", async () => {
        for (const [n, ip] of [[200, "10.0.0.1"], [190, "10.0.0.2"], [10, "10.0.0.3"]]) {
            await sql(
                `INSERT INTO identity.audit_log (action, target_type, target_id, reason, ip_address, created_at) VALUES ('t', $1, $2, 'r', $3, ${day(n)})`,
                [TAG, String(n), ip]
            );
        }
        expect(await adminDb.scrubAuditIps({ days: 180, limit: 1 })).toBe(1); // a batch is bounded by limit
        while ((await adminDb.scrubAuditIps({ days: 180, limit: 100 })) === 100); // the dev database may hold older rows too
        const rows = (await sql(`SELECT target_id, ip_address, reason FROM identity.audit_log WHERE target_type = $1 ORDER BY target_id`, [TAG])).rows;
        expect(rows).toEqual([
            { target_id: "10", ip_address: "10.0.0.3", reason: "r" },
            { target_id: "190", ip_address: null, reason: "r" },
            { target_id: "200", ip_address: null, reason: "r" },
        ]);
    });

    it("stays append-only for everything except nulling the IP", async () => {
        const id = (await sql(`SELECT id FROM identity.audit_log WHERE target_type = $1 AND target_id = '10'`, [TAG])).rows[0].id;
        await expect(sql(`UPDATE identity.audit_log SET reason = 'x' WHERE id = $1`, [id])).rejects.toThrow(/append-only/);
        await expect(sql(`UPDATE identity.audit_log SET ip_address = '9.9.9.9' WHERE id = $1`, [id])).rejects.toThrow(/append-only/);
        await expect(sql(`UPDATE identity.audit_log SET ip_address = NULL, reason = 'x' WHERE id = $1`, [id])).rejects.toThrow(/append-only/);
        await expect(sql(`DELETE FROM identity.audit_log WHERE id = $1`, [id])).rejects.toThrow(/append-only/);
        // A recent row keeps its IP: only rows past the 180-day retention may lose it.
        await expect(sql(`UPDATE identity.audit_log SET ip_address = NULL WHERE id = $1`, [id])).rejects.toThrow(/append-only/);
    });

    it("deletes dead letters older than 30 days, open or resolved, in batches", async () => {
        for (const [n, resolved] of [[40, false], [35, true], [5, false]]) {
            await sql(
                `INSERT INTO ops.dead_letters (source, kind, ref, created_at, resolved_at) VALUES ($1, 'k', $2, ${day(n)}, ${resolved ? "now()" : "NULL"})`,
                [TAG, String(n)]
            );
        }
        expect(await deadLetterDb.purgeOld({ days: 30, limit: 1 })).toBe(1);
        while ((await deadLetterDb.purgeOld({ days: 30, limit: 100 })) === 100);
        const left = (await sql(`SELECT ref FROM ops.dead_letters WHERE source = $1`, [TAG])).rows.map((r) => r.ref);
        expect(left).toEqual(["5"]);
    });

    it("deletes dead outbox rows older than 30 days, never pending or recently dead ones", async () => {
        await sql(
            `INSERT INTO identity.auth_outbox (event_type, payload, dead_at) VALUES
               ($1, '{"n":"old-dead"}', ${day(40)}), ($1, '{"n":"new-dead"}', ${day(5)}), ($1, '{"n":"pending"}', NULL)`,
            [TAG]
        );
        expect(await sessionDb.purgeDeadOutbox({ days: 30, limit: 10 })).toBeGreaterThanOrEqual(1);
        const left = (await sql(`SELECT payload->>'n' AS n FROM identity.auth_outbox WHERE event_type = $1 ORDER BY 1`, [TAG])).rows.map((r) => r.n);
        expect(left).toEqual(["new-dead", "pending"]);
    });
});
