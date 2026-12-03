import { beforeEach, describe, expect, it, vi } from "vitest";

const sql = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ sql }));

import { adminUserDb } from "@/db/adminUser.db.js";
import { adminDb } from "@/db/admin.db.js";

describe("B4-N1: request values never reach inherited object keys", () => {
    beforeEach(() => sql.mockReset().mockResolvedValue({ rows: [] }));

    it("activity ignores ?kinds=constructor and falls back to every kind", async () => {
        await adminUserDb.activity({ userId: "u1", kinds: ["constructor", "__proto__", "toString"] });
        const [text] = sql.mock.calls[0];
        expect(text).not.toContain("function");
        expect(text).toContain("identity.audit_log");
        expect(text).toContain("commerce.orders");
    });

    it("activity keeps the valid kinds when mixed with an inherited key", async () => {
        await adminUserDb.activity({ userId: "u1", kinds: ["constructor", "order"] });
        const [text] = sql.mock.calls[0];
        expect(text).toContain("commerce.orders");
        expect(text).not.toContain("identity.audit_log");
    });

    it("replaceCourseSet refuses an inherited kind with CD400, not a TypeError", async () => {
        const client = { query: vi.fn() };
        await expect(adminDb.replaceCourseSet(client, 1, "constructor", [])).rejects.toMatchObject({ code: "CD400" });
        expect(client.query).not.toHaveBeenCalled();
    });
});
