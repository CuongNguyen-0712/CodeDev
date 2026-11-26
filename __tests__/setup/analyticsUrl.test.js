import { describe, expect, it } from "vitest";

import { scrubAnalyticsUrl } from "@/lib/analyticsUrl";

/** URLs sent to Vercel Web Analytics / Speed Insights never carry secrets (spec 2026-11-26). */

const O = "https://codedev.example";

describe("scrubAnalyticsUrl", () => {
    it("removes secret query params and keeps the rest in order", () => {
        expect(scrubAnalyticsUrl(`${O}/auth/link/confirm?token=t&mode=claim&provider=github`))
            .toBe(`${O}/auth/link/confirm?mode=claim&provider=github`);
        expect(scrubAnalyticsUrl(`${O}/vi/auth/verify-email?token=t`)).toBe(`${O}/vi/auth/verify-email`);
        expect(scrubAnalyticsUrl(`${O}/x?secret=s&code=c&email=a%40b.c&page=2`)).toBe(`${O}/x?page=2`);
    });

    it("matches param names case-insensitively and removes repeats", () => {
        expect(scrubAnalyticsUrl(`${O}/x?Token=a&EMAIL=b&token=c`)).toBe(`${O}/x`);
    });

    it("drops the hash", () => {
        expect(scrubAnalyticsUrl(`${O}/x?page=1#token=t`)).toBe(`${O}/x?page=1`);
    });

    it("leaves URLs without query or hash unchanged", () => {
        expect(scrubAnalyticsUrl(`${O}/course/abc`)).toBe(`${O}/course/abc`);
    });

    it("returns null for an unparsable URL", () => {
        expect(scrubAnalyticsUrl("not a url")).toBeNull();
    });
});
