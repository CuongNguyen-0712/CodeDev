import { describe, expect, it } from "vitest";

import { capName, splitDisplayName } from "@/lib/username";

// profile.info surname and name are varchar(30): names from GitHub or Google are cut to 30 characters (code points).
describe("OAuth names fit profile.info", () => {
    it("a 39-character GitHub login with no display name", () => {
        const login = "a".repeat(39);
        expect(splitDisplayName("", login)).toEqual({ surname: "a".repeat(30), name: "a".repeat(30) });
    });

    it("a long display name", () => {
        const { surname, name } = splitDisplayName(`${"Nguyen ".repeat(6)}${"B".repeat(40)}`, "x");
        expect([...surname].length).toBeLessThanOrEqual(30);
        expect([...name].length).toBe(30);
    });

    it("cuts by code point, never inside a surrogate pair", () => {
        expect(capName("😀".repeat(31))).toBe("😀".repeat(30));
        expect(capName("Anh")).toBe("Anh");
    });
});
