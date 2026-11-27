import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Admin orders against a real PostgreSQL: keyset pages, distinct total, user filter, detail. */
const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `ao${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

vi.mock("@/services/auth.service", () => ({ authService: { revokeAllSessions: vi.fn(async () => 0) } }));

let sql, loadActor, adminService;
const userIds = [];
const courseIds = [];
let next = 1;

async function makeUser(name, roles = ["user"]) {
    const id = String(960000000000000 + Math.floor(Math.random() * 1e9) + next++);
    const publicId = `${TAG}_${name}`;
    await sql(`INSERT INTO identity.users (id, public_id, username, email, email_verified) VALUES ($1, $2, $2, $3, true)`, [id, publicId, `${publicId}@test.invalid`]);
    for (const role of roles) await sql(`INSERT INTO identity.user_roles (user_id, role_id) SELECT $1, id FROM identity.roles WHERE code = $2`, [id, role]);
    userIds.push(id);
    return { id, publicId };
}

async function makeCourse(suffix) {
    const { rows } = await sql(
        `INSERT INTO catalog.course (title, concept, description, instructor, public_id, language_id, category_id, level, access_model, publish_status)
         VALUES ($1, 'test', 'test', 'Test', $2, (SELECT MIN(id) FROM catalog.language), (SELECT MIN(id) FROM catalog.category), 'beginner', 'free', 'draft') RETURNING id`,
        [`Orders ${TAG} ${suffix}`, `${TAG}-c${suffix}`]
    );
    courseIds.push(rows[0].id);
    return rows[0].id;
}

async function makeOrder(user, suffix, courses) {
    const { rows } = await sql(`INSERT INTO commerce.orders (public_id, user_id, status) VALUES ($1, $2, 'completed') RETURNING id`, [`${TAG}-${suffix}`, user.id]);
    for (const courseId of courses) await sql(`INSERT INTO commerce.order_items (order_id, course_id) VALUES ($1, $2)`, [rows[0].id, courseId]);
    return { id: rows[0].id, publicId: `${TAG}-${suffix}` };
}

describe.skipIf(!hasDb)("admin orders (PostgreSQL)", () => {
    let admin, support, buyer, other, multi;

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ loadActor } = await import("@/lib/authz"));
        ({ adminService } = await import("@/services/admin.service"));
        admin = await makeUser("admin", ["user", "admin"]);
        support = await makeUser("support", ["user", "course_manager"]);
        buyer = await makeUser("buyer");
        other = await makeUser("other");
        const [c1, c2] = [await makeCourse("1"), await makeCourse("2")];
        multi = await makeOrder(buyer, "o1", [c1, c2]);
        await makeOrder(buyer, "o2", [c1]);
        await makeOrder(buyer, "o3", [c2]);
        await makeOrder(other, "o4", [c1]);
        await sql(
            `INSERT INTO commerce.payment (public_id, order_id, provider, checkout_url, status, amount_minor, currency) VALUES ($1, $2, 'stripe', 'https://pay.invalid/secret', 'succeeded', 500, 'USD')`,
            [`${TAG}-p1`, multi.id]
        );
        await sql(
            `INSERT INTO commerce.payment_event (provider, event_id, event_type, payment_id, payload_sha256, result)
             SELECT 'stripe', $1, 'payment.succeeded', id, $2, 'applied' FROM commerce.payment WHERE public_id = $3`,
            [`${TAG}-e1`, "0".repeat(64), `${TAG}-p1`]
        );
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM commerce.payment_event WHERE event_id LIKE $1`, [`${TAG}%`]);
        await sql(`DELETE FROM commerce.payment WHERE public_id LIKE $1`, [`${TAG}%`]);
        await sql(`DELETE FROM commerce.orders WHERE user_id = ANY($1::bigint[])`, [userIds]);
        await sql(`DELETE FROM identity.users WHERE id = ANY($1::bigint[])`, [userIds]);
        if (courseIds.length) await sql(`DELETE FROM catalog.course WHERE id = ANY($1::bigint[])`, [courseIds]);
    });

    it("lists {items,nextCursor,total}; a 2-item order appears once and counts once", async () => {
        const result = await adminService.listOrders({ user: buyer.publicId });
        expect(Object.keys(result).sort()).toEqual(["items", "nextCursor", "total"]);
        expect(result.items.map((order) => order.id)).toEqual([`${TAG}-o3`, `${TAG}-o2`, `${TAG}-o1`]);
        expect(result.total).toBe(3);
        expect(result.items[0]).toMatchObject({ user_public_id: buyer.publicId, username: buyer.publicId });
    });

    it("filters by user", async () => {
        const result = await adminService.listOrders({ user: other.publicId });
        expect(result.items.map((order) => order.id)).toEqual([`${TAG}-o4`]);
        expect(result.total).toBe(1);
    });

    it("pages by cursor without overlap and counts the total on the first page only", async () => {
        const first = await adminService.listOrders({ user: buyer.publicId, limit: 2 });
        expect(first.items).toHaveLength(2);
        expect(first.nextCursor).toBeTruthy();
        expect(first.total).toBe(3);
        const second = await adminService.listOrders({ user: buyer.publicId, limit: 2, cursor: first.nextCursor });
        expect(second.items.map((order) => order.id)).toEqual([`${TAG}-o1`]);
        expect(second.nextCursor).toBeNull();
        expect(second.total).toBeNull();
    });

    it("rejects a malformed cursor", async () => {
        await expect(adminService.listOrders({ cursor: "abc" })).rejects.toMatchObject({ status: 400 });
    });

    it("getOrder masks the email without user.pii and never returns checkout_url", async () => {
        const detail = await adminService.getOrder({ actor: await loadActor(support.publicId), orderId: multi.publicId });
        expect(detail.order.email).not.toContain(buyer.publicId);
        expect(detail.items).toHaveLength(2);
        expect(detail.payments).toHaveLength(1);
        expect(detail.events.map((event) => event.event_type)).toEqual(["payment.succeeded"]);
        expect(JSON.stringify(detail)).not.toContain("checkout_url");
        expect(JSON.stringify(detail)).not.toContain("pay.invalid");
    });

    it("getOrder shows the full email with user.pii and 404s an unknown order", async () => {
        const actor = await loadActor(admin.publicId);
        const detail = await adminService.getOrder({ actor, orderId: multi.publicId });
        expect(detail.order.email).toBe(`${buyer.publicId}@test.invalid`);
        await expect(adminService.getOrder({ actor, orderId: `${TAG}-none` })).rejects.toMatchObject({ status: 404 });
    });
});
