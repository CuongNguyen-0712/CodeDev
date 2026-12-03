import { describe, expect, it } from "vitest";

import { inviteSchema } from "@/lib/validation/team";

const TEAM = `team_${"a".repeat(26)}`;
const id = (n) => `usr_${String(n).padStart(26, "a")}`;

describe("inviteSchema userIds bound (B4-L2)", () => {
    it("rejects more than 50 ids", () => {
        const many = Array.from({ length: 51 }, (_, i) => id(i));
        expect(inviteSchema.safeParse({ teamId: TEAM, userIds: many }).success).toBe(false);
    });
    it("rejects malformed ids", () => {
        expect(inviteSchema.safeParse({ teamId: TEAM, userIds: ["not an id"] }).success).toBe(false);
    });
});
