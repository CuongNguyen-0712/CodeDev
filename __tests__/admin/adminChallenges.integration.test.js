import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Admin challenges across courses and read-only test cases, against a real PostgreSQL. */
const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `ac${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

describe.skipIf(!hasDb)("admin challenges (PostgreSQL)", () => {
    let sql, loadActor, adminChallengeService, userId, actor, courses, target;

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ loadActor } = await import("@/lib/authz"));
        ({ adminChallengeService } = await import("@/services/adminChallenge.service"));
        userId = String(960000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $2, $3)`, [userId, `${TAG}_u`, `${TAG}@test.invalid`]);
        await sql(`INSERT INTO identity.user_roles (user_id, role_id) SELECT $1, id FROM identity.roles WHERE code = 'admin'`, [userId]);
        actor = await loadActor(`${TAG}_u`);
        courses = (await sql(
            `SELECT c.public_id FROM catalog.course c JOIN challenge.challenges ch ON ch.course_id = c.id AND ch.is_deleted IS NOT TRUE
             WHERE c.is_deleted IS NOT TRUE GROUP BY c.id, c.public_id ORDER BY c.id LIMIT 2`
        )).rows.map((row) => row.public_id);
        target = (await sql(`SELECT id, public_id FROM challenge.challenges WHERE is_deleted IS NOT TRUE ORDER BY id LIMIT 1`)).rows[0];
        await sql(
            `INSERT INTO challenge.challenge_test_cases (challenge_id, name, input_data, expected_output, is_hidden, sort_order) VALUES ($1, $2, 'in', 'out', true, 9999)`,
            [target.id, `${TAG}_hidden`]
        );
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM challenge.challenge_test_cases WHERE name LIKE $1`, [`${TAG}%`]);
        await sql(`DELETE FROM identity.users WHERE id = $1`, [userId]);
    });

    it("lists challenges of several courses without a course filter, and pages by keyset", async () => {
        const all = [];
        let cursor = null;
        do {
            const page = await adminChallengeService.list({ cursor, limit: 100 });
            all.push(...page.items);
            cursor = page.nextCursor;
        } while (cursor);
        expect(new Set(all.map((row) => row.course_id)).size).toBeGreaterThanOrEqual(2);
        expect(new Set(all.map((row) => row.id)).size).toBe(all.length);
        const first = await adminChallengeService.list({ course: courses[0] });
        expect(first.items.length).toBeGreaterThan(0);
        expect(new Set(first.items.map((row) => row.course_id)).size).toBe(1);
    });

    it("pages the cross-course list by keyset with no duplicates and no gaps", async () => {
        const seen = [];
        let cursor = null;
        let pages = 0;
        do {
            const page = await adminChallengeService.list({ cursor, limit: 2 });
            expect(page.items.length).toBeLessThanOrEqual(2);
            expect(page.items[0]).not.toHaveProperty("cursor_course");
            seen.push(...page.items.map((row) => row.id));
            cursor = page.nextCursor;
            pages += 1;
        } while (cursor && pages < 400);
        const total = Number((await sql(`SELECT COUNT(*) FROM challenge.challenges WHERE is_deleted IS NOT TRUE`)).rows[0].count);
        expect(seen).toHaveLength(total);
        expect(new Set(seen).size).toBe(total);
    });

    it("finds a challenge by its public id even when the id contains an underscore", async () => {
        expect(target.public_id).toContain("_");
        const page = await adminChallengeService.list({ q: target.public_id });
        expect(page.items.map((row) => row.id)).toContain(target.public_id);
    });

    it("returns one course in curriculum order without a cursor", async () => {
        const page = await adminChallengeService.list({ course: courses[0], limit: 2 });
        expect(page.nextCursor).toBeNull();
        const expected = (await sql(
            `SELECT ch.public_id FROM challenge.challenges ch JOIN catalog.course c ON c.id = ch.course_id
             LEFT JOIN course.lesson l ON l.id = ch.lesson_id LEFT JOIN course.module m ON m.id = l.module_id
             WHERE c.public_id = $1 AND ch.is_deleted IS NOT TRUE
             ORDER BY m.order_index NULLS LAST, l.order_index NULLS LAST, ch.id`, [courses[0]]
        )).rows.map((row) => row.public_id);
        expect(page.items.map((row) => row.id)).toEqual(expected);
    });

    it("rejects an invalid cursor", async () => {
        await expect(adminChallengeService.list({ cursor: "not-a-cursor" })).rejects.toMatchObject({ status: 400 });
    });

    it("answers 404 for an unknown challenge and writes no audit row", async () => {
        const count = async () => Number((await sql(`SELECT COUNT(*) FROM identity.audit_log WHERE actor_id = $1 AND action = 'testcase.view'`, [userId])).rows[0].count);
        const before = await count();
        await expect(adminChallengeService.testCases({ actor, challengeId: `${TAG}_missing` })).rejects.toMatchObject({ status: 404 });
        expect(await count()).toBe(before);
    });

    it("filters by type and q", async () => {
        const page = await adminChallengeService.list({ type: "quiz", limit: 100 });
        expect(page.items.length).toBeGreaterThan(0);
        expect(page.items.every((row) => row.type === "quiz")).toBe(true);
        const one = await adminChallengeService.list({ q: page.items[0].title, limit: 100 });
        expect(one.items.map((row) => row.id)).toContain(page.items[0].id);
    });

    it("returns hidden test cases and writes one audit row", async () => {
        const before = Number((await sql(`SELECT COUNT(*) FROM identity.audit_log WHERE actor_id = $1 AND action = 'testcase.view'`, [userId])).rows[0].count);
        const tests = await adminChallengeService.testCases({ actor, challengeId: target.public_id });
        expect(tests.find((t) => t.name === `${TAG}_hidden`)).toMatchObject({ hidden: true, input: "in", expected: "out" });
        const rows = (await sql(`SELECT target_type, target_id, reason FROM identity.audit_log WHERE actor_id = $1 AND action = 'testcase.view'`, [userId])).rows;
        expect(rows).toHaveLength(before + 1);
        expect(rows[0]).toMatchObject({ target_type: "challenge", target_id: target.public_id, reason: null });
    });
});
