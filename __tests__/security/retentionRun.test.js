import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
    scrubAuditIps: vi.fn(async () => 0),
    deadPurge: vi.fn(async () => 0),
    outboxPurge: vi.fn(async () => 0),
}));
vi.mock("@/db/admin.db", () => ({ adminDb: { scrubAuditIps: m.scrubAuditIps } }));
vi.mock("@/db/deadLetter.db", () => ({ deadLetterDb: { purgeOld: m.deadPurge } }));
vi.mock("@/db/session.db", () => ({ sessionDb: { purgeEnded: async () => 0, purgeDeadOutbox: m.outboxPurge } }));
vi.mock("@/db/codeRun.db", () => ({ codeRunDb: { purgeOld: async () => 0 } }));
vi.mock("@/db/notification.db", () => ({ notificationDb: { purgeOld: async () => 0 } }));
vi.mock("@/services/authOutbox.service", () => ({ cleanupAuthState: async () => ({}) }));

import { runRetention } from "@/services/retention.service";

/** B5-3 / B5-4: the daily retention run drains the three new purges in batches. */
describe("runRetention", () => {
    it("runs the audit IP, dead letter and dead outbox purges and reports counts", async () => {
        m.scrubAuditIps.mockResolvedValueOnce(1000).mockResolvedValueOnce(3);
        m.deadPurge.mockResolvedValueOnce(2);
        m.outboxPurge.mockResolvedValueOnce(4);
        const report = await runRetention();
        expect(m.scrubAuditIps).toHaveBeenCalledTimes(2); // batch was full, so it went again
        expect(report).toMatchObject({ auditIpsCleared: 1003, deadLettersDeleted: 2, deadOutboxDeleted: 4 });
    });

    /** D2-a: one failing purge no longer skips the ones after it. */
    it("runs the remaining steps when one throws, logs the step name, then rejects so the cron retries", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        m.scrubAuditIps.mockRejectedValueOnce(new Error("boom"));
        m.deadPurge.mockResolvedValueOnce(2);
        m.outboxPurge.mockResolvedValueOnce(4);
        await expect(runRetention()).rejects.toThrow("retention steps failed: auditIpsCleared");
        expect(m.deadPurge).toHaveBeenCalled();
        expect(m.outboxPurge).toHaveBeenCalled();
        expect(log).toHaveBeenCalledWith(expect.stringContaining("auditIpsCleared"), "boom");
        log.mockRestore();
    });
});
