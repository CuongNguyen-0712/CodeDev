/**
 * Free-text and URL columns that db:anonymize rewrites besides the account rows it handles inline
 * (audit B5-5). Table-driven so __tests__/security/anonymizeColumns.test.js can check that every
 * personal-data column is covered. `to` is a SQL expression of the row; `null: true` keeps a NULL as NULL
 * (the column is optional, or its CHECK needs a value only when one exists).
 */
const GONE = `'[removed on staging]'`;

/** @type {{ table: string, appendOnly?: boolean, set: { col: string, to: string, keepNull?: boolean }[] }[]} */
export const REWRITES = [
    { table: "community.chat_attachment", set: [
        { col: "file_name", to: `'file-' || id`, keepNull: true },
        { col: "storage_key", to: `'removed/' || id` }, // UNIQUE and NOT NULL; the blob stays in the production bucket
    ] },
    { table: "storage.assets", set: [
        { col: "original_name", to: `'asset-' || id`, keepNull: true },
        { col: "external_url", to: "NULL" },
    ] },
    { table: "community.comment", set: [{ col: "content", to: GONE }] },
    { table: "community.post", set: [
        { col: "title", to: `'Post ' || id` },
        { col: "excerpt", to: GONE },
        { col: "body_md", to: GONE },
        { col: "reject_reason", to: GONE, keepNull: true },
        { col: "hidden_reason", to: GONE, keepNull: true },
        { col: "appeal_reason", to: GONE, keepNull: true },
    ] },
    { table: "community.post_comment", set: [{ col: "body", to: GONE }, { col: "hidden_reason", to: GONE, keepNull: true }] },
    { table: "community.post_draft", set: [{ col: "title", to: GONE }, { col: "body_md", to: GONE }] },
    { table: "community.post_revision", set: [{ col: "title", to: GONE }, { col: "body_md", to: GONE }] },
    { table: "community.post_report", set: [{ col: "reason", to: GONE }] }, // CHECK: 5+ characters
    { table: "community.feedback", set: [{ col: "title", to: GONE }, { col: "feedback", to: GONE }] },
    { table: "community.team", set: [
        { col: "name", to: `'Team ' || id` },
        { col: "description", to: GONE, keepNull: true },
        { col: "image_url", to: "NULL" },
    ] },
    { table: "community.event", set: [{ col: "subject", to: GONE }, { col: "content", to: GONE }] },
    { table: "profile.notification", set: [{ col: "message", to: GONE }, { col: "title", to: GONE, keepNull: true }] },
    { table: "identity.users", set: [{ col: "status_reason", to: "NULL" }] },
    { table: "profile.point_transaction", set: [{ col: "reason", to: GONE, keepNull: true }] },
    { table: "profile.exp_transaction", set: [{ col: "reason", to: GONE, keepNull: true }] },
    { table: "challenge.code_submissions", set: [{ col: "source_snapshot", to: `'{}'::jsonb` }] },
    { table: "challenge.code_runs", set: [
        { col: "source_snapshot", to: `'{}'::jsonb` },
        { col: "stdin", to: "NULL" },
        { col: "result", to: "NULL" }, // program output
        { col: "error", to: "NULL" },
    ] },
    // Append-only table: db-anonymize lifts its trigger around this update.
    { table: "identity.audit_log", appendOnly: true, set: [
        { col: "before", to: "NULL" },
        { col: "after", to: "NULL" },
        { col: "reason", to: "NULL" },
        { col: "ip_address", to: "NULL" },
    ] },
];

/** SQL of one entry. */
export function rewriteSql({ table, set }) {
    const assigns = set.map(({ col, to, keepNull }) => `${col} = ${keepNull ? `CASE WHEN ${col} IS NULL THEN NULL ELSE ${to} END` : to}`);
    return `UPDATE ${table} SET ${assigns.join(", ")}`;
}
