const cell = (value) => {
    let text = value == null ? "" : value instanceof Date ? value.toISOString() : Array.isArray(value) ? value.join("; ") : String(value);
    // Formula injection: a spreadsheet runs a cell that starts with one of these.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** columns: [{ key, header }]; rows: plain objects. */
export const toCsv = (columns, rows) =>
    [columns.map((column) => cell(column.header)), ...rows.map((row) => columns.map((column) => cell(row[column.key])))]
        .map((line) => line.join(","))
        .join("\r\n");

/** The BOM lets Excel read UTF-8 (Vietnamese names). */
export const csvResponse = (kind, csv) =>
    new Response(`\uFEFF${csv}`, {
        headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${kind}-${new Date().toISOString().slice(0, 10)}.csv"`,
            "Cache-Control": "private, no-store",
        },
    });

export const EXPORT_MAX_ROWS = 10_000;

/** Walks a keyset list: fetchPage(cursor, limit) -> { rows, next }; stops at cap rows. */
export async function collectRows(fetchPage, cap = EXPORT_MAX_ROWS) {
    const rows = [];
    let cursor = null;
    while (rows.length < cap) {
        const page = await fetchPage(cursor, Math.min(500, cap - rows.length));
        rows.push(...page.rows);
        if (!page.next || !page.rows.length) break;
        cursor = page.next;
    }
    return rows;
}
