import { beforeAll, describe, expect, it } from "vitest";

/** Round-trip counting against the real PostgreSQL in DATABASE_URL. Read-only. */
const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("query counter (PostgreSQL)", () => {
    let sql, dbPool, withTransaction, countQueries;

    beforeAll(async () => {
        ({ sql, dbPool } = await import("@/lib/db"));
        ({ withTransaction } = await import("@/lib/dbTransaction"));
        ({ countQueries } = await import("@/lib/queryCount"));
    });

    it("sql() is one round trip", async () => {
        expect((await countQueries(() => sql("SELECT 1"))).db).toBe(1);
    });

    it("a transaction counts BEGIN and COMMIT", async () => {
        expect((await countQueries(() => withTransaction((c) => c.query("SELECT 1")))).db).toBe(3);
    });

    it("dbPool.query is one round trip", async () => {
        expect((await countQueries(() => dbPool.query("SELECT 1"))).db).toBe(1);
    });

    it("a failed query still counts", async () => {
        const r = await countQueries(() => sql("SELECT nope").catch(() => null));
        expect(r.db).toBe(1);
    });
});
