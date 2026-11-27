import { describe, expect, it } from "vitest";

import { runBatch } from "@/lib/adminBatch";
import { ApiError } from "@/lib/error/apiError";

describe("runBatch", () => {
    it("maps ok, changed:false, 409, 404 and unexpected errors, in order, without throwing", async () => {
        const outcome = {
            a: { changed: true },
            b: { changed: false, status: "approved" },
            c: new ApiError("No open reports", 409),
            d: new ApiError("Post not found", 404),
            e: new Error("db password leaked here"),
            f: undefined,
        };
        const seen = [];
        const results = await runBatch(Object.keys(outcome), async (id) => {
            seen.push(id);
            if (outcome[id] instanceof Error) throw outcome[id];
            return outcome[id];
        });
        expect(seen).toEqual(["a", "b", "c", "d", "e", "f"]);
        expect(results).toEqual([
            { id: "a", result: "ok" },
            { id: "b", result: "skipped" },
            { id: "c", result: "skipped" },
            { id: "d", result: "failed", error: "Post not found" },
            { id: "e", result: "failed", error: "Could not be processed" },
            { id: "f", result: "ok" },
        ]);
    });

    it("returns an empty list for no ids", async () => {
        expect(await runBatch([], async () => ({}))).toEqual([]);
    });
});
