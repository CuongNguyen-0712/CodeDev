import { adminDb } from "@/db/admin.db";
import { codeRunDb } from "@/db/codeRun.db";
import { deadLetterDb } from "@/db/deadLetter.db";
import { notificationDb } from "@/db/notification.db";
import { sessionDb } from "@/db/session.db";
import { cleanupAuthState } from "@/services/authOutbox.service";

const BATCH = 1000;
const MAX_BATCHES = 20;

async function drain(purge) {
    let total = 0;
    for (let i = 0; i < MAX_BATCHES; i++) {
        const changed = await purge({ limit: BATCH });
        total += changed;
        if (changed < BATCH) break;
    }
    return total;
}

/**
 * Daily housekeeping of tables that only grow: auth state (recovery blobs, outbox, email tokens),
 * ended sessions with their refresh tokens, old code runs, notifications older than 90 days, audit-log IP
 * addresses older than 180 days and dead letters / dead outbox rows older than 30 days (audit B5-3, B5-4).
 * Batched so no statement holds locks for long; whatever is left goes in the next run.
 */
export async function runRetention() {
    const report = { auth: {}, sessionsDeleted: 0, codeRunsCleaned: 0, notificationsDeleted: 0, auditIpsCleared: 0, deadLettersDeleted: 0, deadOutboxDeleted: 0 };
    const steps = {
        auth: () => cleanupAuthState(),
        sessionsDeleted: () => drain(sessionDb.purgeEnded),
        codeRunsCleaned: () => drain(codeRunDb.purgeOld),
        notificationsDeleted: () => drain(notificationDb.purgeOld),
        auditIpsCleared: () => drain(adminDb.scrubAuditIps),
        deadLettersDeleted: () => drain(deadLetterDb.purgeOld),
        deadOutboxDeleted: () => drain(sessionDb.purgeDeadOutbox),
    };
    // Each step on its own: one failing purge must not skip the others that night. Failures are rethrown
    // together at the end so the cron retries (every step is idempotent).
    const failed = [];
    for (const [name, run] of Object.entries(steps)) {
        try {
            report[name] = await run();
        } catch (error) {
            failed.push(name);
            console.error(`[retention] step ${name} failed:`, error?.message);
        }
    }
    if (failed.length) throw new Error(`retention steps failed: ${failed.join(", ")}`);
    return report;
}
