import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const holders = async (key) => (await (await import("@/lib/db")).sql(
    `SELECT r.code FROM identity.role_permissions rp
     JOIN identity.roles r ON r.id = rp.role_id
     JOIN identity.permissions p ON p.id = rp.permission_id
     WHERE p.resource || '.' || p.action = $1 ORDER BY r.code`,
    [key]
)).rows.map((r) => r.code);

const hasDb = Boolean(process.env.DATABASE_URL);

describe("L10: EXP adjustment has its own permission", () => {
    it("the route requires experience.adjust, not points.adjust", () => {
        const src = readFileSync("app/api/admin/experience/adjust/route.js", "utf8");
        expect(src).toContain('"experience.adjust"');
        expect(src).not.toContain("points.adjust");
    });

    it.skipIf(!hasDb)("experience.adjust is granted to exactly the roles that hold points.adjust", async () => {
        const points = await holders("points.adjust");
        expect(points.length).toBeGreaterThan(0);
        expect(await holders("experience.adjust")).toEqual(points);
    });
});
