import { sessionDb } from "@/db/session.db";
import { inngest, outboxViaInngest } from "@/lib/inngest";
import { publishAuthOutbox } from "@/services/authOutbox.service";
import { adminUserService } from "@/services/adminUser.service";
import { announcementService } from "@/services/announcement.service";
import { challengeService } from "@/services/challenge.service";
import { commerceService } from "@/services/commerce.service";

/**
 * Every hour, recover announcements independently of other maintenance:
 *   - code runs stuck long past their deadline end as cancelled / timeout;
 *   - outbox rows whose Inngest event never went out are sent again (a code run whose event fails
 *     ends as failed at once, see publishCodeRun);
 *   - suspensions that ended are lifted (identity.users.status_until);
 *   - scheduled announcements that are overdue (their event never went out) are queued again;
 *   - open payments are checked against the provider, so a lost webhook resolves within an hour.
 * On the hour like ranking-refresh, so the database wakes once: every query keeps a Neon Free
 * compute awake for 5 minutes, and a 5-10 minute cron would use the monthly CU-hours in days.
 */
export const sweeper = inngest.createFunction(
    { id: "sweeper", triggers: [{ cron: "0 * * * *" }], concurrency: 1, retries: 1 },
    async ({ step }) => {
        const [announcements, payments, maintenance] = await Promise.all([
            step.run("announcement-recovery", () => announcementService.sweepOverdue()),
            step.run("payment-reconcile", () => commerceService.reconcilePayments()),
            step.run("sweep", async () => {
                const codeRuns = await challengeService.sweepCodeRuns();
                let outbox = 0;
                if (outboxViaInngest()) {
                    const ids = await sessionDb.listStaleOutbox();
                    await publishAuthOutbox(ids);
                    outbox = ids.length;
                }
                const suspensionsLifted = await adminUserService.liftEndedSuspensions();
                return { ...codeRuns, outbox, suspensionsLifted };
            }),
        ]);
        return { ...maintenance, announcements, payments };
    }
);
