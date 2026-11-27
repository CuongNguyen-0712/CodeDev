import crypto from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

/** Audit custom date range (list and facets) against a real PostgreSQL. The log is append-only, so the row stays. */
const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `au${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

describe.skipIf(!hasDb)("admin audit from / to (PostgreSQL)", () => {
    let adminAuditDb, today, yesterday;

    beforeAll(async () => {
        const { sql } = await import("@/lib/db");
        ({ adminAuditDb } = await import("@/db/adminAudit.db"));
        ({ today, yesterday } = (await sql(`SELECT current_date::text AS today, (current_date - 1)::text AS yesterday`)).rows[0]);
        await sql(`INSERT INTO identity.audit_log (actor_id, action, target_type, target_id) VALUES (NULL, 'test.range', $1, $1)`, [TAG]);
    });

    const ids = async (from, to) => (await adminAuditDb.list({ targetType: TAG, range: "1h", from, to })).rows.map((row) => row.target_id);
    const facetCount = async (from, to) => (await adminAuditDb.facets("1h", from, to)).targets.find((item) => item.value === TAG)?.count;

    it("bounds the list by from / to and ignores range when they are set", async () => {
        expect(await ids(today, today)).toEqual([TAG]);
        expect(await ids(yesterday, today)).toEqual([TAG]);
        expect(await ids(yesterday, yesterday)).toEqual([]);
        expect(await ids(today, undefined)).toEqual([TAG]);
    });

    it("applies the same bounds to the facets", async () => {
        expect(await facetCount(today, today)).toBe(1);
        expect(await facetCount(yesterday, yesterday)).toBeUndefined();
    });
});
