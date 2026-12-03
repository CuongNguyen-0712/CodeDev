import { afterEach, describe, expect, it, vi } from "vitest";

import { toSafeError } from "@/lib/error/apiError";

/** B5-9: a pg error is logged without `detail` (it carries the duplicate key value, e.g. an email). */
describe("pg error logging", () => {
    afterEach(() => vi.restoreAllMocks());

    const pgError = () =>
        Object.assign(new Error('duplicate key value violates unique constraint "uq_users_email"'), {
            code: "23505",
            constraint: "uq_users_email",
            table: "users",
            detail: "Key (lower(email))=(a@b.c) already exists.",
            where: "SQL statement with a@b.c",
            parameters: ["a@b.c"],
        });

    it.each([
        ["unexpected pg error (non-5xx path)", pgError],
        ["pg error on the 500 path", () => Object.assign(pgError(), { status: 500 })],
    ])("keeps code, constraint, table, drops detail: %s", (_name, make) => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => {});
        toSafeError(make(), "test");
        const logged = spy.mock.calls.map((c) => c.map((x) => (typeof x === "string" ? x : JSON.stringify(x, Object.getOwnPropertyNames(x ?? {})))).join(" ")).join("\n");
        expect(logged).not.toContain("a@b.c");
        expect(logged).toContain("23505");
        expect(logged).toContain("uq_users_email");
    });
});
