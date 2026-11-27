// CSV export services (admin P10): masking, the export audit row, the row cap.
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `ex${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

describe.skipIf(!hasDb)("admin CSV export (PostgreSQL)", () => {
    let sql, adminUserService, adminAuditService, actorId;
    const actor = (...permissions) => ({ id: actorId, permissions: new Set(permissions) });

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ adminUserService } = await import("@/services/adminUser.service"));
        ({ adminAuditService } = await import("@/services/adminAudit.service"));
        actorId = String(970000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $2, $3)`, [actorId, `${TAG}_a`, `${TAG}-a@test.invalid`]);
        for (const n of [1, 2, 3]) {
            await sql(`INSERT INTO identity.users (public_id, username, email) VALUES ($1, $1, $2)`, [`${TAG}_u${n}`, `${TAG}-u${n}@test.invalid`]);
        }
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM identity.audit_log WHERE actor_id = $1`, [actorId]).catch(() => {});
        await sql(`DELETE FROM identity.users WHERE username LIKE $1`, [`${TAG}%`]);
    });

    it("masks emails without user.pii and shows them with it", async () => {
        const masked = await adminUserService.exportRows({ actor: actor("user.read"), search: TAG });
        expect(masked).toHaveLength(4);
        expect(masked.every((row) => row.email.includes("***@"))).toBe(true);
        const plain = await adminUserService.exportRows({ actor: actor("user.read", "user.pii"), search: TAG });
        expect(plain.map((row) => row.email)).toContain(`${TAG}-u1@test.invalid`);
    });

    it("writes one export audit row with the row count", async () => {
        const count = async () => (await sql(`SELECT COUNT(*)::int AS n FROM identity.audit_log WHERE actor_id = $1 AND action = 'export'`, [actorId])).rows[0].n;
        const before = await count();
        await adminUserService.exportRows({ actor: actor("user.read"), search: TAG });
        expect(await count()).toBe(before + 1);
        const { rows } = await sql(`SELECT target_type, target_id, after FROM identity.audit_log WHERE actor_id = $1 AND action = 'export' ORDER BY id DESC LIMIT 1`, [actorId]);
        expect(rows[0]).toMatchObject({ target_type: "users", target_id: "csv" });
        expect(rows[0].after.rows).toBe(4);
        expect(rows[0].after.filters.search).toBe(TAG);
    });

    it("stops at the row cap", async () => {
        expect(await adminUserService.exportRows({ actor: actor("user.read"), search: TAG, cap: 3 })).toHaveLength(3);
        expect(await adminUserService.exportRows({ actor: actor("user.read"), search: TAG, cap: 1 })).toHaveLength(1);
    });

    it("exports audit rows with the IP hidden without user.pii", async () => {
        await sql(`INSERT INTO identity.audit_log (actor_id, action, target_type, target_id, ip_address) VALUES ($1, 'test.export', $2, $2, '10.0.0.1')`, [actorId, TAG]);
        const filters = { targetType: TAG, range: "1h" };
        const rows = await adminAuditService.exportRows({ actor: actor("audit.read"), filters });
        expect(rows).toHaveLength(1);
        expect(rows[0].ip_address).toBe("hidden");
        expect((await adminAuditService.exportRows({ actor: actor("audit.read", "user.pii"), filters }))[0].ip_address).toBe("10.0.0.1");
    });
});
