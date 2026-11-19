import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { localeAlternates } from "@/lib/localization/alternates";

const saved = process.env.NEXTAUTH_URL;
beforeEach(() => { process.env.NEXTAUTH_URL = "https://codedev.example"; });
afterEach(() => { if (saved === undefined) delete process.env.NEXTAUTH_URL; else process.env.NEXTAUTH_URL = saved; });

describe("localeAlternates", () => {
    it("links a static page to its languages", () => {
        expect(localeAlternates("/course")).toEqual({
            canonical: "https://codedev.example/course",
            languages: {
                en: "https://codedev.example/course",
                vi: "https://codedev.example/vi/course",
                "x-default": "https://codedev.example/course",
            },
        });
    });

    it("gives the home page a bare vi prefix", () => {
        expect(localeAlternates("/").languages.vi).toBe("https://codedev.example/vi");
    });
});
