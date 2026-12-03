import { inngest, inngestEnabled } from "@/lib/inngest";

// shortcut: step.sleepUntil is capped by the Inngest plan (7 days on Free); a later post is left to
// the hourly cron. Upgrade when the Production plan allows a longer sleep.
const MAX_SLEEP_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Wakes blog-scheduled-publish at `at`, so a scheduled post goes live on time without a cron every
 * minute. Never throws: a lost event only delays the post until the hourly cron.
 */
export async function scheduleBlogPublish(at) {
    const time = new Date(at);
    if (!inngestEnabled() || Number.isNaN(time.getTime()) || time.getTime() - Date.now() > MAX_SLEEP_MS) return;
    try {
        await inngest.send({ name: "blog/post.scheduled", data: { at: time.toISOString() } });
    } catch (error) {
        console.error("[blog] schedule event not sent", error?.message);
    }
}
