import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Admin dead letters (state filter, paging, detail masking) against a real PostgreSQL. Throwaway rows only. */
const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `ao${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;

describe.skipIf(!hasDb)("admin dead letters (PostgreSQL)", () => {
    let sql, adminOpsService, openId, resolvedId;
    const withPii = { id: "1", permissions: new Set(["user.pii"]) };
    const withoutPii = { id: "1", permissions: new Set() };

    beforeAll(async () => {
        ({ sql } = await import("@/lib/db"));
        ({ adminOpsService } = await import("@/services/adminOps.service"));
        const insert = async (ref, resolved) => (await sql(
            `INSERT INTO ops.dead_letters (source, kind, ref, payload, error, attempts, resolved_at, resolution)
             VALUES ('inngest', $1, $2, $3, 'boom: a very long error', 3, ${resolved ? "now()" : "NULL"}, ${resolved ? "'done'" : "NULL"}) RETURNING id::text`,
            [`${TAG}-kind`, `${TAG}-${ref}`, JSON.stringify({ email: "a@b.c", nested: { n: 1, list: [true] } })]
        )).rows[0].id;
        openId = await insert("open", false);
        resolvedId = await insert("resolved", true);
    });

    afterAll(async () => {
        if (sql) await sql(`DELETE FROM ops.dead_letters WHERE kind = $1`, [`${TAG}-kind`]);
    });

    // Follows nextCursor so membership checks see every row, however many the local DB holds (bounded).
    const ids = async (input) => {
        const found = [];
        let cursor;
        for (let page = 0; page < 50; page++) {
            const result = await adminOpsService.deadLetters({ ...input, cursor });
            found.push(...result.items.map((row) => row.id));
            if (!result.nextCursor) break;
            cursor = result.nextCursor;
        }
        return found;
    };

    it("filters by state and source", async () => {
        expect(await ids({ state: "resolved" })).toContain(resolvedId);
        expect(await ids({ state: "resolved" })).not.toContain(openId);
        expect(await ids({ state: "open" })).toContain(openId);
        expect(await ids({ state: "open" })).not.toContain(resolvedId);
        expect(await ids({ state: "open", source: "outbox" })).not.toContain(openId);
    });

    it("pages with a cursor", async () => {
        const first = await adminOpsService.deadLetters({ state: "resolved", limit: 1 });
        expect(first.items).toHaveLength(1);
        if (first.nextCursor) {
            const second = await adminOpsService.deadLetters({ state: "resolved", limit: 1, cursor: first.nextCursor });
            expect(second.items[0].id).not.toBe(first.items[0].id);
        }
        await expect(adminOpsService.deadLetters({ cursor: "x" })).rejects.toThrow("Invalid cursor");
    });

    it("masks the payload without user.pii", async () => {
        const masked = await adminOpsService.deadLetter({ actor: withoutPii, id: openId });
        expect(masked.payload).toEqual({ email: "string", nested: { n: "number", list: ["boolean"] } });
        expect(masked.error).toBe("boom: a very long error");
        const full = await adminOpsService.deadLetter({ actor: withPii, id: openId });
        expect(full.payload.email).toBe("a@b.c");
    });

    it("404s an unknown id", async () => {
        await expect(adminOpsService.deadLetter({ actor: withPii, id: "999999999999999" })).rejects.toThrow();
    });
});
