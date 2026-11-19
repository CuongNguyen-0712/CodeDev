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
