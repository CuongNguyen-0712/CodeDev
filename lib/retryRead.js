import { ApiError } from "@/lib/error/apiError";

/**
 * Runs an idempotent read, and once more after `delayMs` if it threw something other than an
 * ApiError (a dropped socket or a cold database after an idle period). Reads only, never writes:
 * a retried write could apply twice. `onRetry` receives the first error, which would otherwise be lost.
 * A first attempt that failed after `maxFirstMs` is not retried: a hung connect (10 s pool timeout)
 * would only double the wait, past the point where the browser has given up.
 */
export async function retryRead(run, { delayMs = 150, maxFirstMs = 1500, onRetry } = {}) {
    const startedAt = Date.now();
    try {
        return await run();
    } catch (error) {
        if (error instanceof ApiError || Date.now() - startedAt > maxFirstMs) throw error;
        onRetry?.(error);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        return run();
    }
}
