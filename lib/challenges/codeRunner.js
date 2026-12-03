import { redis } from "@/lib/cache";
import { ApiError } from "@/lib/error/apiError";
import { assertJobSize, jobBudgetMs } from "@/lib/challenges/limits";
import { runOnVercel, vercelPoolSize, vercelRunnerEnabled, vercelSandboxFor, vercelSlots } from "@/lib/challenges/vercelRunner";

/**
 * Server-only client of the code runner (codedev_sandbox, sandbox/server.mjs).
 *
 * When CODE_RUNNER_URL is set, coding submissions are graded from outputs produced by the runner
 * instead of outputs reported by the browser (which a learner can forge). The runner only sees
 * code and inputs; expected outputs never leave the app.
 *
 *   CODE_RUNNER_URL    e.g. http://sandbox-gateway:4100 (compose app) or http://127.0.0.1:4100 (next dev)
 *   CODE_RUNNER_TOKEN  shared secret, 16+ characters, also given to the sandbox service
 *
 * CODE_RUNNER_PROVIDER=vercel runs the same jobs on Vercel Sandbox instead (vercelRunner.js).
 */

const MAX_MEMORY_MB = 256;

export function serverExecutionEnabled() {
    return Boolean(process.env.CODE_RUNNER_URL) || vercelRunnerEnabled();
}

/** Which sandbox runs this job: the queue's concurrency key (one Docker runner, or a Vercel microVM). */
export function sandboxKey(language, seed) {
    return vercelRunnerEnabled() ? vercelSandboxFor(language, seed) : "docker";
}

/** Jobs one sandbox runs at a time: the Vercel microVM's vCPUs, or the Docker runner's MAX_CONCURRENCY. */
export function sandboxSlots() {
    return vercelRunnerEnabled() ? vercelSlots() : Math.max(1, Number.parseInt(process.env.CODE_RUNNER_CONCURRENCY || "2", 10) || 2);
}

/** Jobs every sandbox together runs at a time (the pool's microVMs, or the one Docker runner). */
export function totalSlots() {
    return sandboxSlots() * (vercelRunnerEnabled() ? vercelPoolSize() : 1);
}

/** Code runs one learner may have in a sandbox at once (M6). CODE_RUN_USER_CAP, default 2. */
const userRunCap = () => Math.max(1, Number.parseInt(process.env.CODE_RUN_USER_CAP || "2", 10) || 2);

/**
 * Leases one of the learner's run slots in Redis (same SET NX EX lease as the sandbox slots), or
 * throws 429. The TTL covers the longest run (Vercel: sandbox start plus two attempts of the budget
 * + 15 s each), so a lease never lapses while its job runs, and a crashed caller frees it on its own.
 */
async function leaseUserRun(userId, budgetMs) {
    const ttlSeconds = Math.ceil((2 * (budgetMs + 15_000)) / 1000) + 90;
    for (let i = 1; i <= userRunCap(); i++) {
        const release = await redis.acquireLock(`code-run:user:${userId}:${i}`, ttlSeconds);
        if (release) return release;
    }
    throw new ApiError("You already have code running. Wait for it to finish, then try again; no attempt was used.", 429, { retryAfter: 5 });
}

/**
 * Runs every test once. Limits come from the challenge config (never from the client).
 * With `userId`, the job holds one of that learner's run slots while it runs (429 when none is free).
 * @returns {Promise<Record<string, { output: any, error: string|null, timeMs: number, timedOut: boolean }>>}
 *   the same shape the browser reports, so grading stays in one place (gradeTests).
 */
export async function executeTests({ userId = null, ...job }) {
    if (!job.tests.length) return {};
    assertJobSize(job.tests);
    if (!userId) return runJob(job);
    const release = await leaseUserRun(userId, jobBudgetMs(job.tests.length, Math.max(100, Number(job.timeLimitMs) || 2000)));
    try {
        return await runJob(job);
    } finally {
        await release().catch(() => {});
    }
}

async function runJob({ language = "javascript", sandbox = null, code, harness, entry, tests, timeLimitMs, memoryLimitMb }) {
    const limitMs = Math.max(100, Number(timeLimitMs) || 2000);
    if (vercelRunnerEnabled()) {
        const results = await runOnVercel({
            language,
            sandbox,
            code,
            harness,
            entry,
            tests: tests.map((t) => ({ id: String(t.id), input: t.input ?? null })),
            timeLimitMs: Math.min(10_000, limitMs),
            memoryLimitMb: Math.min(MAX_MEMORY_MB, Number(memoryLimitMb) || 128),
        });
        return toReport(tests, results);
    }

    const url = new URL("/v1/execute", process.env.CODE_RUNNER_URL);
    // A little over the sandbox's own budget, so its answer (even a timeout) arrives first.
    const budget = jobBudgetMs(tests.length, limitMs) + 5000;

    let response;
    try {
        response = await fetch(url, {
            method: "POST",
            headers: {
                authorization: `Bearer ${process.env.CODE_RUNNER_TOKEN || ""}`,
                "content-type": "application/json",
            },
            body: JSON.stringify({
                language,
                code,
                harness: harness || null,
                entry: entry || null,
                tests: tests.map((t) => ({ id: String(t.id), input: t.input ?? null })),
                timeLimitMs: limitMs,
                memoryLimitMb: Math.min(MAX_MEMORY_MB, Number(memoryLimitMb) || 128),
            }),
            signal: AbortSignal.timeout(budget),
            cache: "no-store",
        });
    } catch (error) {
        console.error("[codeRunner] unreachable:", error?.name, error?.message);
        throw new ApiError("The code runner is unavailable right now. Try again shortly; no attempt was used.", 503);
    }

    if (response.status === 503) {
        throw new ApiError("The code runner is busy. Try again in a few seconds; no attempt was used.", 503);
    }
    if (response.status === 413) {
        throw new ApiError("This submission is too large to run. Shorten the code and try again; no attempt was used.", 413);
    }
    if (!response.ok) {
        const reason = (await response.text().catch(() => "")).slice(0, 200);
        console.error("[codeRunner] rejected:", response.status, reason);
        // The runner's status and reason reach the dead letter (ops.dead_letters) so a failed run can be diagnosed.
        const error = new ApiError(`The code runner could not run this submission (HTTP ${response.status}: ${reason})`, 502);
        // A 4xx (wrong CODE_RUNNER_TOKEN, a request the runner refuses) fails the same way on every retry.
        if (response.status < 500) error.permanent = true;
        throw error;
    }

    const { results = {} } = await response.json();
    return toReport(tests, results);
}

// Runner results -> the browser report shape graded by challenge.service gradeTests().
function toReport(tests, results) {
    return Object.fromEntries(tests.map((t) => {
        const r = results[String(t.id)];
        if (!r) return [String(t.id), { output: null, error: "No result from the code runner", timeMs: 0, timedOut: false }];
        return [String(t.id), {
            output: r.ok ? (r.output ?? null) : null,
            error: r.ok ? null : String(r.error || "Error"),
            timeMs: Number(r.timeMs) || 0,
            timedOut: Boolean(r.timedOut),
        }];
    }));
}
