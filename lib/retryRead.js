import { ApiError } from "@/lib/error/apiError";

/**
 * Runs an idempotent read, and once more after `delayMs` if it threw something other than an
 * ApiError (a dropped socket or a cold database after an idle period). Reads only, never writes:
 * a retried write could apply twice. `onRetry` receives the first error, which would otherwise be lost.
 */
export async function retryRead(run, { delayMs = 150, onRetry } = {}) {
    try {
        return await run();
    } catch (error) {
        if (error instanceof ApiError) throw error;
        onRetry?.(error);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        return run();
    }
}
