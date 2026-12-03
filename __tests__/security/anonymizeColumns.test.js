import { describe, expect, it } from "vitest";

import { REWRITES, rewriteSql } from "@/scripts/anonymizeColumns.mjs";

/**
 * B5-5: every personal-data column named by audit B5 (and the columns D1's erasure scrubs) must be
 * rewritten by db:anonymize. Add a column to PII_COLUMNS when a new one holds personal data.
 */
const PII_COLUMNS = [
    "community.chat_attachment.file_name", "community.chat_attachment.storage_key",
    "storage.assets.original_name", "storage.assets.external_url",
    "community.comment.content",
    "community.post.title", "community.post.excerpt", "community.post.body_md",
    "community.post_comment.body", "community.post_draft.title", "community.post_draft.body_md",
    "community.post_revision.title", "community.post_revision.body_md", "community.post_report.reason",
    "community.feedback.title", "community.feedback.feedback",
    "community.team.name", "community.team.description", "community.team.image_url",
    "community.event.content",
    "profile.notification.message", "profile.notification.title",
    "identity.users.status_reason",
    "identity.audit_log.before", "identity.audit_log.after", "identity.audit_log.reason", "identity.audit_log.ip_address",
    "profile.point_transaction.reason", "profile.exp_transaction.reason",
    "challenge.code_submissions.source_snapshot", "challenge.code_runs.source_snapshot", "challenge.code_runs.stdin",
];

const covered = new Set(REWRITES.flatMap((r) => r.set.map((s) => `${r.table}.${s.col}`)));

describe("db:anonymize column coverage", () => {
    it.each(PII_COLUMNS)("rewrites %s", (column) => expect(covered.has(column)).toBe(true));

    it("builds an UPDATE per table, NULL-safe where the column is optional", () => {
        const sql = rewriteSql(REWRITES.find((r) => r.table === "community.chat_attachment"));
        expect(sql).toBe(
            "UPDATE community.chat_attachment SET file_name = CASE WHEN file_name IS NULL THEN NULL ELSE 'file-' || id END, storage_key = 'removed/' || id"
        );
    });

    it("only the audit log is marked append-only", () => {
        expect(REWRITES.filter((r) => r.appendOnly).map((r) => r.table)).toEqual(["identity.audit_log"]);
    });
});
