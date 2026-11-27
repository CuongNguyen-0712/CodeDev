import { sql } from "@/lib/db";

export const PAYMENT_STATUSES = ["pending", "succeeded", "failed", "cancelled", "refunded", "disputed"];

// shortcut: commerce.payment / payment_event have no index on (created_at, id) / (received_at, id) or on
// status, so each page is a scan + sort; fine at current volume, add the indexes past ~100k rows.
const range = (column, { from, to }, params, where) => {
    if (from) { params.push(from); where.push(`${column} >= $${params.length}::date`); }
    if (to) { params.push(to); where.push(`${column} < $${params.length}::date + 1`); }
};
const keyset = (column, idColumn, cursor, params, where) => {
    if (!cursor) return;
    params.push(cursor.createdAt, cursor.id);
    where.push(`(${column}, ${idColumn}) < ($${params.length - 1}::timestamptz, $${params.length}::bigint)`);
};

export const adminPaymentDb = {
    /** Never selects `checkout_url`. */
    listPayments: async ({ status, provider, from, to, cursor, limit }) => {
        const params = [];
        const where = [];
        if (status) { params.push(status); where.push(`p.status = $${params.length}`); }
        if (provider) { params.push(provider); where.push(`p.provider = $${params.length}`); }
        range("p.created_at", { from, to }, params, where);
        keyset("p.created_at", "p.id", cursor, params, where);
        params.push(limit);
        return (await sql(
            `SELECT p.public_id, o.public_id AS order_public_id, p.provider, p.status, p.amount_minor, p.currency, p.failure_code,
                    p.created_at, p.succeeded_at, p.refunded_at, u.username,
                    p.created_at::text AS cursor_at, p.id::text AS cursor_id
             FROM commerce.payment p
             JOIN commerce.orders o ON o.id = p.order_id
             JOIN identity.users u ON u.id = o.user_id
             ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
             ORDER BY p.created_at DESC, p.id DESC
             LIMIT $${params.length}`,
            params
        )).rows;
    },

    /** LEFT JOIN: a webhook that matched no payment still shows (payment_public_id null). */
    listEvents: async ({ unprocessed, provider, from, to, cursor, limit }) => {
        const params = [];
        const where = [];
        if (unprocessed) where.push("e.processed_at IS NULL");
        if (provider) { params.push(provider); where.push(`e.provider = $${params.length}`); }
        range("e.received_at", { from, to }, params, where);
        keyset("e.received_at", "e.id", cursor, params, where);
        params.push(limit);
        return (await sql(
            `SELECT e.id::text AS id, e.provider, e.event_type, e.result, e.received_at, e.processed_at, p.public_id AS payment_public_id,
                    o.public_id AS order_public_id, e.received_at::text AS cursor_at, e.id::text AS cursor_id
             FROM commerce.payment_event e
             LEFT JOIN commerce.payment p ON p.id = e.payment_id
             LEFT JOIN commerce.orders o ON o.id = p.order_id
             ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
             ORDER BY e.received_at DESC, e.id DESC
             LIMIT $${params.length}`,
            params
        )).rows;
    },
};
