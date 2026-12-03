import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// SET NX EX semantics of lib/cache acquireLock, in memory.
const held = new Map();
vi.mock("@/lib/cache", () => ({
    redis: {
        acquireLock: vi.fn(async (key, ttlSeconds) => {
            if (held.has(key)) return null;
            held.set(key, ttlSeconds);
            return async () => { held.delete(key); };
        }),
    },
}));

const { executeTests } = await import("@/lib/challenges/codeRunner");

const job = (userId) => ({ userId, code: "x", tests: [{ id: "1", input: null }], timeLimitMs: 1000, memoryLimitMb: 64 });
const ok = () => new Response(JSON.stringify({ results: { 1: { ok: true, output: 1 } } }), { status: 200 });

describe("per-learner concurrent code run cap (M6)", () => {
    let pending;
    beforeEach(() => {
        held.clear();
        pending = [];
        process.env.CODE_RUNNER_URL = "http://runner.test";
        delete process.env.CODE_RUNNER_PROVIDER;
        delete process.env.CODE_RUN_USER_CAP;
        vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve, reject) => pending.push({ resolve, reject }))));
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        delete process.env.CODE_RUNNER_URL;
    });

    it("refuses a third concurrent run of one learner with 429, before reaching the runner", async () => {
        const a = executeTests(job("u1"));
        const b = executeTests(job("u1"));
        await vi.waitFor(() => expect(pending).toHaveLength(2));
        await expect(executeTests(job("u1"))).rejects.toMatchObject({ status: 429 });
        expect(fetch).toHaveBeenCalledTimes(2);

        // Another learner is not affected.
        const other = executeTests(job("u2"));
        await vi.waitFor(() => expect(pending).toHaveLength(3));

        pending.forEach((p) => p.resolve(ok()));
        await Promise.all([a, b, other]);
        expect(held.size).toBe(0);
    });

    it("releases the slot when the run fails or times out", async () => {
        process.env.CODE_RUN_USER_CAP = "1";
        const first = executeTests(job("u1"));
        await vi.waitFor(() => expect(pending).toHaveLength(1));
        await expect(executeTests(job("u1"))).rejects.toMatchObject({ status: 429 });

        pending[0].reject(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
        await expect(first).rejects.toMatchObject({ status: 503 });
        expect(held.size).toBe(0);

        const again = executeTests(job("u1"));
        await vi.waitFor(() => expect(pending).toHaveLength(2));
        pending[1].resolve(ok());
        await expect(again).resolves.toMatchObject({ 1: { output: 1 } });
    });

    it("holds each slot at most the job budget plus a margin (TTL safety net)", async () => {
        const run = executeTests(job("u1"));
        await vi.waitFor(() => expect(pending).toHaveLength(1));
        const [ttl] = [...held.values()];
        // jobBudgetMs(1 test, 1000 ms) = 68 s; Vercel may run it twice with 15 s each on top.
        expect(ttl).toBeGreaterThanOrEqual(2 * (68 + 15));
        expect(ttl).toBeLessThanOrEqual(400);
        pending[0].resolve(ok());
        await run;
    });
});
