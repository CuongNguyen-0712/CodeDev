import { AsyncLocalStorage } from "node:async_hooks";

// Per-request round-trip counter. lib/db.js and lib/cache.js report into it; it imports neither.
const storage = new AsyncLocalStorage();

/** Runs `fn` in a counting scope; a nested call shares the outer scope and reports only its own share. */
export async function countQueries(fn) {
    const outer = storage.getStore();
    const scope = outer || { db: 0, redis: 0, dbMs: 0 };
    const start = { ...scope };
    const result = await (outer ? fn() : storage.run(scope, fn));
    return { result, db: scope.db - start.db, redis: scope.redis - start.redis, dbMs: scope.dbMs - start.dbMs };
}

/** One SQL round trip took `ms`. No-op outside a scope (cron, jobs, proxy). */
export function recordDb(ms) {
    const scope = storage.getStore();
    if (!scope) return;
    scope.db += 1;
    scope.dbMs += ms;
}

/** One Redis command is about to be sent. No-op outside a scope. */
export function recordRedis() {
    const scope = storage.getStore();
    if (scope) scope.redis += 1;
}

/** Statements per request above which a warning is logged; 0 = off. */
export function queryWarnThreshold() {
    const raw = process.env.DB_QUERY_WARN;
    const value = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
    if (Number.isFinite(value) && value >= 0) return value;
    return process.env.NODE_ENV === "production" ? 0 : 10;
}
