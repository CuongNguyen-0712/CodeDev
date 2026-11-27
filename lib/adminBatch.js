/**
 * Runs `fn(id)` for each id in order, each on its own, and never throws.
 * `{ changed: false }` or an ApiError 409 means already handled -> "skipped"; any other error -> "failed".
 */
export async function runBatch(ids, fn) {
    const results = [];
    for (const id of ids) {
        try {
            const out = await fn(id);
            results.push({ id, result: out?.changed === false ? "skipped" : "ok" });
        } catch (error) {
            if (error?.status === 409) results.push({ id, result: "skipped" });
            else results.push({ id, result: "failed", error: error?.status < 500 && error.message ? error.message : "Could not be processed" });
        }
    }
    return results;
}
