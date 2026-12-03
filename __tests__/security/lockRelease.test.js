import { describe, expect, it } from "vitest";

// In-memory fallback by default (vitest.config.mjs clears REDIS_URL). REDIS_TEST_URL=redis://127.0.0.1:<port>
// runs the same checks against a throwaway Redis (the Lua compare-and-delete path).
if (process.env.REDIS_TEST_URL) process.env.REDIS_URL = process.env.REDIS_TEST_URL;
const { redis } = await import("@/lib/cache");

const key = (name) => `test:lock:${name}:${Date.now()}:${Math.random().toString(36).slice(2)}`;

describe("redis.acquireLock release (compare-and-delete)", () => {
    it.runIf(process.env.REDIS_TEST_URL)("uses the Redis backend when REDIS_TEST_URL is set", async () => {
        await redis.acquireLock(key("probe"), 5);
        expect(redis.health()).toMatchObject({ backend: "ioredis", status: "healthy" });
    });

    it("frees the lock it holds", async () => {
        const k = key("own");
        const release = await redis.acquireLock(k, 30);
        expect(release).toBeTypeOf("function");
        expect(await redis.acquireLock(k, 30)).toBeNull();
        await release();
        const again = await redis.acquireLock(k, 30);
        expect(again).toBeTypeOf("function");
        await again();
    });

    it("leaves a lock another holder took after it expired", async () => {
        const k = key("taken");
        const release = await redis.acquireLock(k, 30);
        // As if the lease lapsed and another caller took it.
        await redis.del(k);
        const other = await redis.acquireLock(k, 30);
        await release();
        expect(await redis.acquireLock(k, 30)).toBeNull();
        await other();
    });
});
