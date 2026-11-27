import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Admin payments + webhook events screen against a real PostgreSQL. Throwaway rows only. */
const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `ap${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

describe.skipIf(!hasDb)("admin payments (PostgreSQL)", () => {
    let sql, adminPaymentService, userId, orderId;
    const paymentIds = [];

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ adminPaymentService } = await import("@/services/adminPayment.service"));
        userId = String(960000000000000 + Math.floor(Math.random() * 1e9));
        await sql(`INSERT INTO identity.users (id, public_id, username, email) VALUES ($1, $2, $2, $3)`, [userId, `${TAG}_u`, `${TAG}@test.invalid`]);
        orderId = (await sql(
            `INSERT INTO commerce.orders (public_id, user_id, status, payment_method, currency, amount_minor)
             VALUES ($1, $2, 'pending', 'gateway', 'USD', 1000) RETURNING id`,
            [`${TAG}_o`, userId]
        )).rows[0].id;
        // Three payments with distinct statuses; the first has a checkout_url that must never surface.
        for (const [i, status] of ["succeeded", "failed", "pending"].entries()) {
            const publicId = `${TAG}_p${i}`;
            await sql(
                `INSERT INTO commerce.payment (public_id, order_id, provider, status, amount_minor, currency, checkout_url, created_at)
                 VALUES ($1, $2, $3, $4, 1000, 'USD', 'https://secret.example/checkout', now() - ($5 || ' minutes')::interval)`,
                [publicId, orderId, `${TAG}prov`, status, String(i)]
            );
            paymentIds.push(publicId);
        }
        const paymentDbId = (await sql(`SELECT id FROM commerce.payment WHERE public_id = $1`, [paymentIds[0]])).rows[0].id;
        await sql(
            `INSERT INTO commerce.payment_event (provider, event_id, event_type, payload_sha256, payment_id, result, processed_at)
             VALUES ($1, $2, 'payment.succeeded', repeat('a', 64), $3, 'ok', now())`,
            [`${TAG}prov`, `${TAG}_e1`, paymentDbId]
        );
        // Unmatched webhook, never processed.
        await sql(
            `INSERT INTO commerce.payment_event (provider, event_id, event_type, payload_sha256) VALUES ($1, $2, 'payment.unknown', repeat('b', 64))`,
            [`${TAG}prov`, `${TAG}_e2`]
        );
    });

    afterAll(async () => {
        if (!sql) return;
        await sql(`DELETE FROM commerce.payment_event WHERE provider = $1`, [`${TAG}prov`]);
        await sql(`DELETE FROM commerce.payment WHERE public_id LIKE $1`, [`${TAG}%`]);
        await sql(`DELETE FROM commerce.orders WHERE public_id = $1`, [`${TAG}_o`]);
        await sql(`DELETE FROM identity.users WHERE id = $1`, [userId]);
    });

    it("filters the payments tab by status and never exposes checkout_url", async () => {
        const page = await adminPaymentService.list({ tab: "payments", provider: `${TAG}prov`, status: "failed" });
        expect(page.items.map((row) => row.public_id)).toEqual([`${TAG}_p1`]);
        const [row] = page.items;
        expect(row).toMatchObject({ order_public_id: `${TAG}_o`, username: `${TAG}_u`, status: "failed", currency: "USD" });
        const all = await adminPaymentService.list({ tab: "payments", provider: `${TAG}prov` });
        expect(all.items).toHaveLength(3);
        for (const item of all.items) expect(item).not.toHaveProperty("checkout_url");
        await expect(adminPaymentService.list({ tab: "payments", status: "nope" })).rejects.toMatchObject({ status: 400 });
    });

    it("webhooks tab lists unmatched, unprocessed events with the unprocessed filter", async () => {
        const page = await adminPaymentService.list({ tab: "webhooks", provider: `${TAG}prov`, status: "unprocessed" });
        expect(page.items).toHaveLength(1);
        expect(page.items[0]).toMatchObject({ event_type: "payment.unknown", processed_at: null, payment_public_id: null });
        const all = await adminPaymentService.list({ tab: "webhooks", provider: `${TAG}prov` });
        expect(all.items).toHaveLength(2);
        expect(all.items.find((e) => e.event_type === "payment.succeeded").payment_public_id).toBe(`${TAG}_p0`);
    });

    it("keyset pages do not overlap", async () => {
        const first = await sqlPage(null);
        expect(first.items).toHaveLength(2);
        expect(first.nextCursor).toBeTruthy();
        const second = await sqlPage(first.nextCursor);
        expect(second.items).toHaveLength(1);
        expect(second.nextCursor).toBeNull();
        const ids = [...first.items, ...second.items].map((row) => row.public_id);
        expect(new Set(ids).size).toBe(3);
    });

    // Page size is 50, so shrink the result with a tiny limit through the db layer.
    async function sqlPage(cursor) {
        const { adminPaymentDb } = await import("@/db/adminPayment.db");
        const { decodeCursor, encodeCursor, pageOf } = await import("@/lib/keysetCursor");
        const rows = await adminPaymentDb.listPayments({ provider: `${TAG}prov`, cursor: decodeCursor(cursor, /^\d{1,19}$/), limit: 3 });
        return pageOf(rows, 2, (last) => encodeCursor(last.cursor_at, last.cursor_id));
    }
});
