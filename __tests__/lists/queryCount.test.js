import { afterEach, describe, expect, it, vi } from "vitest";

const { countQueries, recordDb, recordRedis, queryWarnThreshold } = await import("@/lib/queryCount");

describe("queryCount", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("counts inside a scope", async () => {
        const r = await countQueries(async () => { recordDb(5); recordDb(7); recordRedis(); return "x"; });
        expect(r).toEqual({ result: "x", db: 2, redis: 1, dbMs: 12 });
    });

    it("does nothing outside a scope", () => {
        expect(() => { recordDb(1); recordRedis(); }).not.toThrow();
    });

    it("keeps concurrent scopes apart", async () => {
        const tick = () => new Promise((r) => setTimeout(r, 5));
        const [a, b] = await Promise.all([
            countQueries(async () => { recordDb(1); await tick(); recordDb(1); }),
            countQueries(async () => { await tick(); recordDb(1); }),
        ]);
        expect([a.db, b.db]).toEqual([2, 1]);
    });

    it("a nested call reports its own share and adds to the outer scope", async () => {
        let inner;
        const outer = await countQueries(async () => {
            recordDb(1);
            inner = await countQueries(async () => { recordDb(1); recordDb(1); });
        });
        expect(inner.db).toBe(2);
        expect(outer.db).toBe(3);
    });

    it("warn threshold: env wins, default 10 outside production, 0 in production", () => {
        vi.stubEnv("DB_QUERY_WARN", "3");
        vi.stubEnv("NODE_ENV", "production");
        expect(queryWarnThreshold()).toBe(3);

        vi.stubEnv("DB_QUERY_WARN", "");
        expect(queryWarnThreshold()).toBe(0);

        vi.stubEnv("NODE_ENV", "development");
        expect(queryWarnThreshold()).toBe(10);
    });
});
