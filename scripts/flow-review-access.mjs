#!/usr/bin/env node
/**
 * Local review access for the flow diagram rollout (docs/superpowers/plans/2026-12-05-flow-rollout-batches.md):
 * gives one account every lesson of the named courses, so each new flow can be checked in the browser.
 *
 *   node scripts/flow-review-access.mjs <user public_id> <course public_id>...
 *
 * Per course, in one transaction: an active admin_grant entitlement (unless one is active already),
 * enrolment through public.register_course, and every lesson still 'enrolled' set to 'in_progress'
 * (the sequential lock opens a lesson that is completed or in progress).
 * Refuses any database that is not on this machine.
 */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "package.json"));
require("dotenv").config({ path: path.resolve(root, ".env.local"), quiet: true });
const { Client } = require("pg");

const [userPublicId, ...courses] = process.argv.slice(2);
if (!userPublicId || courses.length === 0) {
    console.error("usage: node scripts/flow-review-access.mjs <user public_id> <course public_id>...");
    process.exit(1);
}
const host = (() => { try { return new URL(process.env.DATABASE_URL).hostname; } catch { return ""; } })();
if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    console.error(`refusing: DATABASE_URL host "${host || "(none)"}" is not local`);
    process.exit(1);
}

const db = new Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
    const user = (await db.query("SELECT id FROM identity.users WHERE public_id = $1", [userPublicId])).rows[0];
    if (!user) throw new Error(`no user ${userPublicId}`);
    for (const slug of courses) {
        await db.query("BEGIN");
        try {
            const course = (await db.query("SELECT id FROM catalog.course WHERE public_id = $1 AND is_deleted = false", [slug])).rows[0];
            if (!course) throw new Error(`no course ${slug}`);
            const granted = await db.query(
                `INSERT INTO commerce.entitlement (public_id, user_id, course_id, source)
                 SELECT 'ent_' || replace(gen_random_uuid()::text, '-', ''), $1, $2, 'admin_grant'
                 WHERE NOT public.has_course_access($1, $2)`,
                [user.id, course.id]
            );
            await db.query("SELECT public.register_course($1, $2)", [userPublicId, slug]);
            const opened = await db.query(
                "UPDATE learning.history SET status = 'in_progress', updated_at = now() WHERE user_id = $1 AND course_id = $2 AND status = 'enrolled'",
                [user.id, course.id]
            );
            await db.query("COMMIT");
            console.log(`${slug}: ${granted.rowCount ? "granted" : "access already active"}, ${opened.rowCount} lessons opened`);
        } catch (error) {
            await db.query("ROLLBACK");
            console.error(`${slug}: ${error.message}`);
            process.exitCode = 1;
        }
    }
} finally {
    await db.end();
}
