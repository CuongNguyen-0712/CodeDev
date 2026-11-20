import crypto from "node:crypto";

/**
 * Computes a deterministic SHA-256 hash of translatable source content.
 * Normalizes Unicode (NFKC) and trims inputs so trivial whitespace does not trigger re-translation.
 *
 * @param  {...any} parts Variadic list of strings or stringifiable fields
 * @returns {string} 64-character hex hash
 */
export function computeSourceHash(...parts) {
    const normalized = parts
        .map((p) => {
            if (p === null || p === undefined) return "";
            return String(p).normalize("NFKC").trim();
        })
        .join("|");

    return crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
}

/**
 * Postgres expression equal to computeSourceHash(...columns): NFKC + trim per column, NULL as '', joined with '|', sha256 hex.
 * Single definition: the seed stores it and the "outdated" check recomputes it from the same English columns.
 *
 * @param {...string} columnExprs SQL expressions (trusted, not user input)
 * @returns {string} SQL expression
 */
export function sourceHashSql(...columnExprs) {
    const parts = columnExprs.map((c) => `coalesce(btrim(normalize(${c}, NFKC), E' \\t\\r\\n'), '')`);
    return `encode(sha256(convert_to(concat_ws('|', ${parts.join(", ")}), 'UTF8')), 'hex')`;
}
