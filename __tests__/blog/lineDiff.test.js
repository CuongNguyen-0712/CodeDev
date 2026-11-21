import { describe, expect, it } from "vitest";

import { lineDiff } from "@/lib/blog/lineDiff.mjs";

describe("lineDiff", () => {
    it("marks a changed middle line", () => {
        expect(lineDiff("a\nb\nc", "a\nx\nc")).toEqual([
            { type: "same", text: "a" },
            { type: "del", text: "b" },
            { type: "add", text: "x" },
            { type: "same", text: "c" },
        ]);
    });

    it("handles identical input and pure additions", () => {
        expect(lineDiff("a", "a")).toEqual([{ type: "same", text: "a" }]);
        expect(lineDiff("a", "a\nb")).toEqual([
            { type: "same", text: "a" },
            { type: "add", text: "b" },
        ]);
    });

    it("returns too-large over maxLines on either side", () => {
        const big = Array.from({ length: 3001 }, (_, i) => `l${i}`).join("\n");
        expect(lineDiff(big, "a")).toEqual([{ type: "too-large" }]);
        expect(lineDiff("a", big)).toEqual([{ type: "too-large" }]);
        expect(lineDiff("a\nb", "a\nc", { maxLines: 1 })).toEqual([{ type: "too-large" }]);
    });

    it("keeps shared prefix and suffix around a changed block", () => {
        expect(lineDiff("a\nb\nc\nd", "a\nc\nd\ne")).toEqual([
            { type: "same", text: "a" },
            { type: "del", text: "b" },
            { type: "same", text: "c" },
            { type: "same", text: "d" },
            { type: "add", text: "e" },
        ]);
        expect(lineDiff("x\nx", "x\nx\nx").filter((l) => l.type !== "same")).toEqual([{ type: "add", text: "x" }]);
    });
});
