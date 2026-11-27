import { describe, expect, it } from "vitest";

import { formatDateTime } from "@/components/admin/ui/format";

describe("formatDateTime", () => {
    it("adds seconds only when asked", () => {
        const at = "2026-03-04T10:20:34Z";
        expect(formatDateTime(at).split(":")).toHaveLength(2);
        expect(formatDateTime(at, { seconds: true }).split(":")).toHaveLength(3);
        expect(formatDateTime(at, { seconds: true })).toMatch(/:34$/);
    });
});
