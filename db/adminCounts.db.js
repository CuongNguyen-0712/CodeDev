import { sql } from "@/lib/db";
import { adminOpsDb } from "@/db/adminOps.db";

const count = async (text) => (await sql(text)).rows[0].n;

/** One cheap count per sidebar badge. blog = pending first posts + appeals (both status 'pending') + published posts with an open report. */
export const adminCountsDb = {
    blog: () => count(
        `SELECT count(*)::int AS n FROM community.post p
         WHERE p.deleted_at IS NULL
           AND (p.status = 'pending'
                OR (p.status = 'published' AND EXISTS (SELECT 1 FROM community.post_report r WHERE r.post_id = p.id AND r.resolved_at IS NULL)))`
    ),
    "chat-reports": () => count(`SELECT count(DISTINCT message_id)::int AS n FROM community.chat_report WHERE resolved_at IS NULL`),
    feedback: () => count(`SELECT count(*)::int AS n FROM community.feedback WHERE handled_at IS NULL`),
    runs: () => count(`SELECT count(*)::int AS n FROM challenge.code_runs WHERE status IN ('queued', 'running')`),
    system: () => adminOpsDb.countOpenDeadLetters(),
};
