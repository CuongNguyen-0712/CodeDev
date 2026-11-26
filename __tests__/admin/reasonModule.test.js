// lib/validation/blog.js is imported by client components (components/chat/reportDialog.jsx), so it must not
// reach lib/validation/premium.js, which pulls ApiError and next/server into the browser bundle.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("adminReason module", () => {
    it("lives in a zod-only module that blog.js imports instead of premium.js", () => {
        const blog = readFileSync("lib/validation/blog.js", "utf8");
        expect(blog).not.toMatch(/@\/lib\/validation\/premium/);
        const reason = readFileSync("lib/validation/reason.js", "utf8");
        expect(reason.match(/^import .+$/gm)).toEqual(['import { z } from "zod";']);
    });
});
