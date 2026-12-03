import { inngest } from "@/lib/inngest";
import { blogService } from "@/services/blog.service";
import { runAccountMaintenance } from "@/services/accountMaintenance.service";
import { auditSummary, runExpAudit } from "@/services/expAudit.service";
import { runRetention } from "@/services/retention.service";
import { refreshRankingSnapshot } from "@/services/ranking.service";

const MAX_BATCHES = 20; // 50 accounts each: 1,000 a night is far above today's volume

/**
 * Unverified-account reminders and purges, then retention of auth state, sessions and code runs
 * (was vercel.json at 03:00).
 * One step per batch of 50, so the work is never cut by a function's maxDuration.
 */
export const accountMaintenance = inngest.createFunction(
    { id: "account-maintenance", triggers: [{ cron: "0 3 * * *" }], concurrency: 1, retries: 2 },
    async ({ step }) => {
        const totals = { reminded: 0, purged: 0, failed: 0 };
        for (let batch = 0; batch < MAX_BATCHES; batch++) {
            const report = await step.run(`batch-${batch}`, () => runAccountMaintenance({ limit: 50 }));
            totals.reminded += report.reminded;
            totals.purged += report.purged;
            totals.failed += report.failed;
            if (report.reminded + report.purged === 0) break;
        }
        await step.run("cleanup", () => runRetention());
        return totals;
    }
);

/** Daily EXP reconciliation report (was vercel.json at 03:30). Reports and logs only. */
export const expAudit = inngest.createFunction(
    { id: "exp-audit", triggers: [{ cron: "30 3 * * *" }], concurrency: 1, retries: 2 },
    async ({ step }) => step.run("audit", async () => {
        const data = await runExpAudit();
        const summary = auditSummary(data);
        if (summary.startsWith("flagged")) console.warn(`[exp-audit] ${summary}`, JSON.stringify(data));
        else console.info(`[exp-audit] ${summary}`);
        return { summary };
    })
);

/**
 * Leaderboard snapshot (profile.ranking_snapshot). Hourly, on the hour with the sweeper, so an
 * idle Neon compute can sleep; between runs the first reader refreshes it (ensureRankingSnapshot).
 */
export const rankingRefresh = inngest.createFunction(
    { id: "ranking-refresh", triggers: [{ cron: "0 * * * *" }], concurrency: 1, retries: 1 },
    async ({ step }) => step.run("refresh", () => refreshRankingSnapshot())
);

/** Deletes blog posts hidden for more than BLOG_HIDDEN_PURGE_DAYS, with the files only they used. */
export const blogPurge = inngest.createFunction(
    { id: "blog-purge", triggers: [{ cron: "15 3 * * *" }], concurrency: 1, retries: 2 },
    async ({ step }) => {
        const totals = { purged: 0, files: 0 };
        for (let batch = 0; batch < MAX_BATCHES; batch++) {
            const report = await step.run(`batch-${batch}`, () => blogService.runHiddenPurge({ limit: 50 }));
            totals.purged += report.purged;
            totals.files += report.files;
            if (report.purged === 0) break;
        }
        return totals;
    }
);

/**
 * Publishes scheduled blog posts at their time: scheduling a post sends `blog/post.scheduled`
 * (lib/blog/publishEvent.js) and this function sleeps until then. The hourly cron, on the hour
 * with the sweeper so Neon can sleep, catches posts whose event was lost or scheduled more than
 * 7 days ahead. concurrency 1 plus SKIP LOCKED keeps runs from overlapping.
 */
export const blogScheduledPublish = inngest.createFunction(
    { id: "blog-scheduled-publish", triggers: [{ cron: "0 * * * *" }, { event: "blog/post.scheduled" }], concurrency: 1, retries: 2 },
    async ({ event, step }) => {
        const at = event?.data?.at;
        // 5s past the time, as announcement.db.js allows: a clock a little ahead of the database
        // would otherwise wake up before the post is due and leave it to the hourly cron.
        if (at && new Date(at).getTime() > Date.now()) await step.sleepUntil("wait-until-due", new Date(new Date(at).getTime() + 5000).toISOString());

        let published = 0;
        for (let batch = 0; batch < MAX_BATCHES; batch++) {
            const report = await step.run(`batch-${batch}`, () => blogService.publishDue({ limit: 50 }));
            published += report.published;
            if (report.published === 0) break;
        }
        return { published };
    }
);

/** Retires blog images older than 7 days that no post, draft or revision uses. */
export const blogOrphanImages = inngest.createFunction(
    { id: "blog-orphan-images", triggers: [{ cron: "45 3 * * *" }], concurrency: 1, retries: 2 },
    async ({ step }) => {
        const totals = { retired: 0, files: 0 };
        for (let batch = 0; batch < MAX_BATCHES; batch++) {
            const report = await step.run(`batch-${batch}`, () => blogService.retireOrphanImages({ limit: 100 }));
            totals.retired += report.retired;
            totals.files += report.files;
            if (report.retired === 0) break;
        }
        return totals;
    }
);
