import { describe, it, expect } from "vitest";
import { computeSourceHash } from "@/lib/localization/hash.utils";

describe("Source Content Hash Utility", () => {
    it("produces deterministic 64-character SHA-256 hex string", () => {
        const hash1 = computeSourceHash("Intro to Python", "Python fundamentals");
        const hash2 = computeSourceHash("Intro to Python", "Python fundamentals");

        expect(hash1).toHaveLength(64);
        expect(hash1).toBe(hash2);
    });

    it("changes when any translatable field changes", () => {
        const original = computeSourceHash("JavaScript Basics", "Intro", "A great course");
        const changedTitle = computeSourceHash("JavaScript Fundamentals", "Intro", "A great course");
        const changedDesc = computeSourceHash("JavaScript Basics", "Intro", "An updated course");

        expect(changedTitle).not.toBe(original);
        expect(changedDesc).not.toBe(original);
    });

    it("normalizes whitespace and Unicode so minor formatting does not trigger hash difference", () => {
        const hashNormal = computeSourceHash("Hello World", "Description");
        const hashPadded = computeSourceHash("  Hello World  ", "  Description  ");

        expect(hashPadded).toBe(hashNormal);
    });

    it("safely handles null and undefined values", () => {
        const hashWithNull = computeSourceHash("Title", null, undefined);
        expect(hashWithNull).toHaveLength(64);
    });
});
