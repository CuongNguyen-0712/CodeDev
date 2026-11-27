import { adminAuditDb } from "@/db/adminAudit.db";
import { adminDb } from "@/db/admin.db";
import { actorCan } from "@/lib/authz";
import { collectRows, EXPORT_MAX_ROWS } from "@/lib/csv";
import { withTransaction } from "@/lib/dbTransaction";

/** Audit screen (docs/admin-panel-plan.md 06): filters, keyset paging, IP addresses only with user.pii. */
export const adminAuditService = {
    list: async ({ actor, filters, beforeId }) => {
        const [{ rows }, facets] = await Promise.all([
            adminAuditDb.list({ ...filters, beforeId, limit: 51 }),
            beforeId ? Promise.resolve(null) : adminAuditDb.facets(filters.range, filters.from, filters.to),
        ]);
        const pii = actorCan(actor, "user.pii");
        const page = rows.slice(0, 50);
        return {
            items: page.map((row) => ({ ...row, ip_address: pii ? row.ip_address : row.ip_address ? "hidden" : null })),
            nextBefore: rows.length > 50 ? page[page.length - 1].id : null,
            facets,
        };
    },

    /** Rows for the CSV export: same filters and IP masking as list, no facets. Audited (the export entry is written after the read). */
    exportRows: async ({ actor, filters, ip = null, cap = EXPORT_MAX_ROWS, pageSize = 500 }) => {
        const pii = actorCan(actor, "user.pii");
        const { rows, truncated } = await collectRows(async (beforeId, limit) => {
            const { rows: found } = await adminAuditDb.list({ ...filters, beforeId, limit: limit + 1 });
            const page = found.slice(0, limit);
            return { rows: page, next: found.length > limit ? page[page.length - 1].id : null };
        }, cap, pageSize);
        await withTransaction((client) => adminDb.audit(client, {
            actorId: actor.id, action: "export", targetType: "audit", targetId: "csv", ip, after: { filters: { ...filters, q: Boolean(filters.q) }, rows: rows.length, ...(truncated && { truncated }) },
        }));
        return { rows: rows.map((row) => ({ ...row, ip_address: pii ? row.ip_address : row.ip_address ? "hidden" : null })), truncated };
    },
};
