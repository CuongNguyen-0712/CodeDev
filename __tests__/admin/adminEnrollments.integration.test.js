import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Admin enrollments screen against a real PostgreSQL. Throwaway rows only. */
const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `ae${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

describe.skipIf(!hasDb)("admin enrollments (PostgreSQL)", () => {
    let sql, adminEnrollmentService, courses, ids;
    const piiActor = { permissions: new Set(["user.pii"]) };
    const plainActor = { permissions: new Set() };
    const base = 980000000000000 + Math.floor(Math.random() * 1e8) * 10;

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ adminEnrollmentService } = await import("@/services/adminEnrollment.service"));
        courses = (await sql(`SELECT id, public_id FROM catalog.course WHERE is_deleted IS NOT TRUE ORDER BY id LIMIT 3`)).rows;
        ids = [0, 1, 2, 3].map((n) => String(base + n));
        for (const [n, id] of ids.entries()) {
            await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $2, $3)`, [id, `${TAG}_u${n}`, `${TAG}${n}@test.invalid`]);
        }
        // u0: entitlement only (paid course, never opened). u1: register only (free course). u2: both, on course 1.
        await sql(`INSERT INTO commerce.entitlement (public_id, user_id, course_id, source) VALUES ($1, $2, $3, 'admin_grant')`, [`${TAG}_e0`, ids[0], courses[0].id]);
        await sql(`INSERT INTO learning.register (user_id, course_id, progress) VALUES ($1, $2, 40)`, [ids[1], courses[0].id]);
        await sql(`INSERT INTO commerce.entitlement (public_id, user_id, course_id, source) VALUES ($1, $2, $3, 'free')`, [`${TAG}_e2`, ids[2], courses[1].id]);
        await sql(`INSERT INTO learning.register (user_id, course_id) VALUES ($1, $2)`, [ids[2], courses[1].id]);
        // u3, three courses at known times: register only (-1h), entitlement only (-2h, sort key falls back to granted_at), both (-3h).
        if (courses.length === 3) {
            await sql(`INSERT INTO learning.register (user_id, course_id, created_at) VALUES ($1, $2, now() - interval '1 hour')`, [ids[3], courses[0].id]);
            await sql(`INSERT INTO commerce.entitlement (public_id, user_id, course_id, source, granted_at) VALUES ($1, $2, $3, 'admin_grant', now() - interval '2 hours')`, [`${TAG}_e3`, ids[3], courses[1].id]);
            await sql(`INSERT INTO commerce.entitlement (public_id, user_id, course_id, source, granted_at) VALUES ($1, $2, $3, 'admin_grant', now() - interval '3 hours')`, [`${TAG}_e3b`, ids[3], courses[2].id]);
            await sql(`INSERT INTO learning.register (user_id, course_id, created_at) VALUES ($1, $2, now() - interval '3 hours')`, [ids[3], courses[2].id]);
        }
    });

    afterAll(async () => {
        if (!sql || !ids) return;
        await sql(`DELETE FROM commerce.entitlement WHERE user_id = ANY($1::bigint[])`, [ids]);
        await sql(`DELETE FROM learning.register WHERE user_id = ANY($1::bigint[])`, [ids]);
        await sql(`DELETE FROM identity.users WHERE id = ANY($1::bigint[])`, [ids]);
    });

    it("shows an entitlement without a register row and a register row without an entitlement", async () => {
        const { items } = await adminEnrollmentService.list({ actor: piiActor, course: courses[0].public_id });
        const mine = items.filter((row) => row.user.username.startsWith(TAG) && !row.user.username.endsWith("_u3"));
        const u0 = mine.find((row) => row.user.username === `${TAG}_u0`);
        const u1 = mine.find((row) => row.user.username === `${TAG}_u1`);
        expect(u0).toMatchObject({ register: null, entitlement: { id: `${TAG}_e0`, source: "admin_grant", status: "active" } });
        expect(u1).toMatchObject({ entitlement: null, register: { progress: 40 } });
        expect(mine).toHaveLength(2);
        expect(u0.course).toMatchObject({ id: courses[0].public_id });
    });

    it("filters by user across courses and by course", async () => {
        const byUser = await adminEnrollmentService.list({ actor: piiActor, user: `${TAG}_u2` });
        expect(byUser.items).toHaveLength(1);
        expect(byUser.items[0]).toMatchObject({ course: { id: courses[1].public_id }, entitlement: { source: "free" }, register: { progress: 0 } });
        const course1 = await adminEnrollmentService.list({ actor: piiActor, course: courses[1].public_id });
        expect(course1.items.filter((r) => r.user.username.startsWith(TAG) && !r.user.username.endsWith("_u3")).map((r) => r.user.username)).toEqual([`${TAG}_u2`]);
    });

    it("masks the email without user.pii", async () => {
        const masked = await adminEnrollmentService.list({ actor: plainActor, user: `${TAG}_u0` });
        expect(masked.items[0].user.email).toBe(`${TAG[0]}***@test.invalid`);
        const full = await adminEnrollmentService.list({ actor: piiActor, user: `${TAG}_u0` });
        expect(full.items[0].user.email).toBe(`${TAG}0@test.invalid`);
    });

    it("follows nextCursor page by page with no duplicate and no gap", async (ctx) => {
        if (courses.length < 3) return ctx.skip();
        const seen = [];
        let cursor;
        let pages = 0;
        do {
            const page = await adminEnrollmentService.list({ actor: plainActor, user: `${TAG}_u3`, cursor, pageSize: 1 });
            seen.push(...page.items.map((row) => row.course.id));
            cursor = page.nextCursor;
            pages += 1;
        } while (cursor && pages < 10);
        expect(seen).toEqual(courses.map((c) => c.public_id));
        expect(pages).toBe(3);
    });

    it("rejects a missing filter or a bad cursor", async () => {
        await expect(adminEnrollmentService.list({ actor: plainActor })).rejects.toMatchObject({ status: 400 });
        await expect(adminEnrollmentService.list({ actor: plainActor, user: `${TAG}_u0`, cursor: "nope" })).rejects.toMatchObject({ status: 400 });
    });
});

describe("admin enrollment list schema", () => {
    it("needs a course or a user", async () => {
        const { adminEnrollmentListSchema } = await import("@/lib/validation/admin");
        expect(adminEnrollmentListSchema.safeParse({}).success).toBe(false);
        expect(adminEnrollmentListSchema.safeParse({ user: "abc_1" }).success).toBe(true);
        expect(adminEnrollmentListSchema.safeParse({ course: "bad id!" }).success).toBe(false);
    });
});
