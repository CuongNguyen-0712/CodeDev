// CSV export services (admin P10): masking, the export audit row, the row cap.
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `ex${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

describe.skipIf(!hasDb)("admin CSV export (PostgreSQL)", () => {
    let sql, adminUserService, adminAuditService, adminService, actorId;
    const actor = (...permissions) => ({ id: actorId, permissions: new Set(permissions) });

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ adminUserService } = await import("@/services/adminUser.service"));
        ({ adminService } = await import("@/services/admin.service"));
        ({ adminAuditService } = await import("@/services/adminAudit.service"));
        actorId = String(970000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $2, $3)`, [actorId, `${TAG}_a`, `${TAG}-a@test.invalid`]);
        for (const n of [1, 2, 3]) {
            await sql(`INSERT INTO identity.users (public_id, username, email) VALUES ($1, $1, $2)`, [`${TAG}_u${n}`, `${TAG}-u${n}@test.invalid`]);
        }
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM commerce.orders WHERE public_id LIKE $1 OR public_id LIKE $2`, [`${TAG}-o%`, `${TAG}-c%`]);
        await sql(`DELETE FROM identity.audit_log WHERE actor_id = $1`, [actorId]).catch(() => {});
        await sql(`DELETE FROM identity.users WHERE username LIKE $1`, [`${TAG}%`]);
    });

    it("masks emails without user.pii and shows them with it", async () => {
        const { rows: masked } = await adminUserService.exportRows({ actor: actor("user.read"), search: TAG });
        expect(masked).toHaveLength(4);
        expect(masked.every((row) => row.email.includes("***@"))).toBe(true);
        const { rows: plain } = await adminUserService.exportRows({ actor: actor("user.read", "user.pii"), search: TAG });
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
        expect(rows[0].after.filters.search).toBe(true);
    });

    it("stops at the row cap", async () => {
        const capped = await adminUserService.exportRows({ actor: actor("user.read"), search: TAG, cap: 3 });
        expect(capped.rows).toHaveLength(3);
        expect(capped.truncated).toBe(true);
        expect((await adminUserService.exportRows({ actor: actor("user.read"), search: TAG, cap: 4 })).truncated).toBe(false);
    });

    it("marks a capped export in its audit row, and only a capped one", async () => {
        const last = async () => (await sql(`SELECT after FROM identity.audit_log WHERE actor_id = $1 AND action = 'export' ORDER BY id DESC LIMIT 1`, [actorId])).rows[0].after;
        await adminUserService.exportRows({ actor: actor("user.read"), search: TAG, cap: 4 });
        expect((await last()).truncated).toBeUndefined();
        await adminUserService.exportRows({ actor: actor("user.read"), search: TAG, cap: 2 });
        expect((await last()).truncated).toBe(true);
        await sql(`INSERT INTO commerce.orders (public_id, user_id, status) SELECT $1, id, 'completed' FROM identity.users WHERE username = $2`, [`${TAG}-c6`, `${TAG}_u1`]);
        await sql(`INSERT INTO commerce.orders (public_id, user_id, status) SELECT $1, id, 'completed' FROM identity.users WHERE username = $2`, [`${TAG}-c7`, `${TAG}_u1`]);
        await adminService.exportOrders({ actor: actor("order.list"), user: `${TAG}_u1`, cap: 1 });
        expect((await last()).truncated).toBe(true);
        for (let n = 0; n < 3; n++) await sql(`INSERT INTO identity.audit_log (actor_id, action, target_type, target_id) VALUES ($1, 'test.cap', $2, $2)`, [actorId, `${TAG}c`]);
        const filters = { targetType: `${TAG}c`, range: "1h" };
        await adminAuditService.exportRows({ actor: actor("audit.read"), filters, cap: 2 });
        expect((await last()).truncated).toBe(true);
        await adminAuditService.exportRows({ actor: actor("audit.read"), filters, cap: 5 });
        expect((await last()).truncated).toBeUndefined();
    });

    it("exports audit rows with the IP hidden without user.pii", async () => {
        await sql(`INSERT INTO identity.audit_log (actor_id, action, target_type, target_id, ip_address) VALUES ($1, 'test.export', $2, $2, '10.0.0.1')`, [actorId, TAG]);
        const filters = { targetType: TAG, range: "1h" };
        const { rows } = await adminAuditService.exportRows({ actor: actor("audit.read"), filters });
        expect(rows).toHaveLength(1);
        expect(rows[0].ip_address).toBe("hidden");
        expect((await adminAuditService.exportRows({ actor: actor("audit.read", "user.pii"), filters })).rows[0].ip_address).toBe("10.0.0.1");
    });

    // Every row exactly once, in list order, across several keyset pages.
    const sameAsList = (rows, expected) => expect(rows.map((row) => row.id)).toEqual(expected);

    it("walks users across pages without gaps or duplicates", async () => {
        const all = await adminUserService.exportRows({ actor: actor("user.read"), search: TAG });
        const paged = await adminUserService.exportRows({ actor: actor("user.read"), search: TAG, pageSize: 2 });
        expect(paged.rows).toHaveLength(4);
        sameAsList(paged.rows, all.rows.map((row) => row.id));
        expect(new Set(paged.rows.map((row) => row.id)).size).toBe(4);
    });

    it("walks orders across pages without gaps or duplicates", async () => {
        const { rows: users } = await sql(`SELECT id FROM identity.users WHERE username = $1`, [`${TAG}_u1`]);
        for (const n of [1, 2, 3, 4, 5]) await sql(`INSERT INTO commerce.orders (public_id, user_id, status) VALUES ($1, $2, 'completed')`, [`${TAG}-o${n}`, users[0].id]);
        const paged = await adminService.exportOrders({ actor: actor("order.list"), user: `${TAG}_u1`, pageSize: 2 });
        const expected = [5, 4, 3, 2, 1].map((n) => `${TAG}-o${n}`);
        expect(paged.rows.map((row) => row.id).filter((id) => id.startsWith(`${TAG}-o`))).toEqual(expected);
        expect(new Set(paged.rows.map((row) => row.id)).size).toBe(paged.rows.length);
    });

    it("walks audit rows across pages without gaps or duplicates", async () => {
        for (let n = 0; n < 4; n++) await sql(`INSERT INTO identity.audit_log (actor_id, action, target_type, target_id) VALUES ($1, 'test.page', $2, $2)`, [actorId, `${TAG}p`]);
        const filters = { targetType: `${TAG}p`, range: "1h" };
        const all = await adminAuditService.exportRows({ actor: actor("audit.read"), filters });
        const paged = await adminAuditService.exportRows({ actor: actor("audit.read"), filters, pageSize: 2 });
        expect(paged.rows).toHaveLength(4);
        sameAsList(paged.rows, all.rows.map((row) => row.id));
        expect(new Set(paged.rows.map((row) => row.id)).size).toBe(4);
    });
});
