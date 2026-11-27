import { sql } from "@/lib/db";
import { adminOpsDb } from "@/db/adminOps.db";

const count = async (text) => (await sql(text)).rows[0].n;

/** One cheap count per sidebar badge. blog = pending first posts + appeals (both status 'pending') + published posts with an open report. */
export const adminCountsDb = {
    /** The Blog tab numbers; the sidebar badge below is their sum, so the two never disagree. */
    blogTabs: async () => (await sql(
        `SELECT count(*) FILTER (WHERE p.status = 'pending' AND p.appealed_at IS NULL)::int AS pending,
                count(*) FILTER (WHERE p.status = 'pending' AND p.appealed_at IS NOT NULL)::int AS appeal,
                count(*) FILTER (WHERE p.status = 'published' AND EXISTS (SELECT 1 FROM community.post_report r WHERE r.post_id = p.id AND r.resolved_at IS NULL))::int AS reported
         FROM community.post p WHERE p.deleted_at IS NULL AND p.status IN ('pending', 'published')`
    )).rows[0],
    blog: async () => { const { pending, appeal, reported } = await adminCountsDb.blogTabs(); return pending + appeal + reported; },
    "chat-reports": () => count(`SELECT count(DISTINCT message_id)::int AS n FROM community.chat_report WHERE resolved_at IS NULL`),
    feedback: () => count(`SELECT count(*)::int AS n FROM community.feedback WHERE handled_at IS NULL`),
    runs: () => count(`SELECT count(*)::int AS n FROM challenge.code_runs WHERE status IN ('queued', 'running')`),
    system: () => adminOpsDb.countOpenDeadLetters(),
};
