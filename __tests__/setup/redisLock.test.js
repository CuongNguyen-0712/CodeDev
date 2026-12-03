import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { redis } = await import("@/lib/cache");

// The lock value is stored JSON-serialised by redis.set, so the script compares against that form.
const stored = (token) => JSON.stringify(token);

let client;

beforeEach(() => {
    client = { eval: vi.fn(async () => 1) };
    vi.spyOn(redis, "set").mockResolvedValue("OK");
    vi.spyOn(redis, "exec").mockImplementation((command) => command(client));
});

afterEach(() => vi.restoreAllMocks());

describe("acquireLock release", () => {
    it("releases with one compare-and-delete eval (ioredis)", async () => {
        redis.clientType = "ioredis";
        const release = await redis.acquireLock("k", 10);
        await release();

        expect(client.eval).toHaveBeenCalledTimes(1);
        const [script, numKeys, key, arg] = client.eval.mock.calls[0];
        expect(script).toContain('redis.call("get", KEYS[1]) == ARGV[1]');
        expect([numKeys, key]).toEqual([1, "k"]);
        expect(arg).toBe(stored(redis.set.mock.calls[0][1]));
    });

    it("uses the Upstash argument shape", async () => {
        redis.clientType = "upstash";
        await (await redis.acquireLock("k", 10))();

        expect(client.eval.mock.calls[0].slice(1)).toEqual([["k"], [stored(redis.set.mock.calls[0][1])]]);
    });

    it("does not throw when Redis is down", async () => {
        redis.exec.mockImplementation((_command, fallback) => fallback());
        const release = await redis.acquireLock("k", 10);
        await expect(release()).resolves.not.toThrow();
    });
});
