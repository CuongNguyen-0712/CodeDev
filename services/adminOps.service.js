import { adminDb } from "@/db/admin.db";
import { adminOpsDb } from "@/db/adminOps.db";
import { adminRunDb } from "@/db/adminRun.db";
import { withTransaction } from "@/lib/dbTransaction";
import { ApiError } from "@/lib/error/apiError";
import { actorCan } from "@/lib/authz";
import { jobList } from "@/lib/adminJobs";
import { inngest, inngestEnabled } from "@/lib/inngest";
import { adminCountsService } from "@/services/adminCounts.service";
import { healthReport } from "@/services/health.service";

/** Keeps the shape, replaces every value by its type. */
const maskValues = (value) => Array.isArray(value) ? value.map(maskValues)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, v]) => [key, maskValues(v)]))
    : value === null ? "null" : typeof value;

/**
 * System page (docs/admin-panel-plan.md 05): health, the code-run queue, the outbox, dead letters
 * and the database, plus resolve / retry for dead letters (what `npm run dlq` does).
 * Dead letter payloads are shown behind ops.read: values only with user.pii (they can hold personal data),
 * otherwise the keys and the type of each value.
 */
export const adminOpsService = {
    overview: async () => {
        const [health, queue, outbox, deadLettersOpen, database] = await Promise.all([
            healthReport(),
            adminRunDb.queue(),
            adminOpsDb.outbox(),
            adminOpsDb.countOpenDeadLetters(),
            adminOpsDb.database(),
        ]);
        return {
            health,
            queue,
            outbox,
            deadLettersOpen,
            database: { ...database, tables: database.tables.map((row) => ({ ...row, bytes: Number(row.bytes), rows: Number(row.rows) })) },
            grafanaUrl: process.env.GRAFANA_URL || null,
            jobs: jobList(),
            inngestUrl: process.env.INNGEST_DASHBOARD_URL || null,
        };
    },

    deadLetters: async ({ state = "open", source, cursor, limit = 50 }) => {
        if (cursor && !/^\d{1,19}$/.test(String(cursor))) throw new ApiError("Invalid cursor", 400);
        const rows = await adminOpsDb.deadLetters({ state, source: source || null, cursor: cursor || null, limit: limit + 1 });
        const items = rows.slice(0, limit);
        return { items, nextCursor: rows.length > limit ? items[items.length - 1].id : null };
    },

    deadLetter: async ({ actor, id }) => {
        const letter = await adminOpsDb.deadLetter(id);
        if (!letter) throw new ApiError("Dead letter not found", 404);
        return { ...letter, payload: actorCan(actor, "user.pii") ? letter.payload : maskValues(letter.payload) };
    },

    resolve: async ({ actor, id, reason, ip = null }) => {
        const result = await withTransaction(async (client) => {
            const letter = await adminOpsDb.lockDeadLetter(client, id);
            if (!letter) throw new ApiError("This dead letter is already resolved", 409);
            await adminOpsDb.resolveDeadLetter(client, { id, resolution: reason });
            await adminDb.audit(client, { actorId: actor.id, action: "dead_letter.resolve", targetType: "dead_letter", targetId: id, reason, ip });
            return { id, resolved: true };
        });
        await adminCountsService.invalidate("system");
        return result;
    },

    retry: async ({ actor, id, reason, ip = null }) => {
        let event = null;
        const result = await withTransaction(async (client) => {
            const letter = await adminOpsDb.lockDeadLetter(client, id);
            if (!letter) throw new ApiError("This dead letter is already resolved", 409);

            if (letter.source === "outbox") {
                await adminOpsDb.requeueOutbox(client, { outboxId: letter.ref });
            } else if (String(letter.kind).includes("code-run")) {
                throw new ApiError("A code run is not retried: the learner runs it again (no attempt was used). Resolve it instead.", 422);
            } else if (letter.payload?.name) {
                if (!inngestEnabled()) throw new ApiError("Inngest is not configured here, so the event cannot be sent again", 422);
                // A new id: Inngest deduplicates the original one for 24 hours.
                const { id: _oldId, ts: _ts, ...original } = letter.payload;
                event = original;
            } else {
                throw new ApiError("This dead letter has no event to send again", 422);
            }

            await adminOpsDb.resolveDeadLetter(client, { id, resolution: `retried: ${reason}` });
            await adminDb.audit(client, { actorId: actor.id, action: "dead_letter.retry", targetType: "dead_letter", targetId: id, reason, ip });
            return { id, retried: true };
        });
        await adminCountsService.invalidate("system");
        // After commit: if sending fails again, Inngest reports it as a new dead letter.
        if (event) await inngest.send(event);
        return result;
    },
};
