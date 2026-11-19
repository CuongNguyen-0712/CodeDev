import { describe, it, expect } from "vitest";
import { splitLocale, withLocale, isSupportedLocale } from "@/lib/localization/locale.config";

describe("locale.config path helpers", () => {
    it("splitLocale reads the locale prefix", () => {
        expect(splitLocale("/vi/course/x")).toEqual({ locale: "vi", path: "/course/x", prefixed: true });
        expect(splitLocale("/vi")).toEqual({ locale: "vi", path: "/", prefixed: true });
        expect(splitLocale("/en/course")).toEqual({ locale: "en", path: "/course", prefixed: true });
        expect(splitLocale("/course/x")).toEqual({ locale: "en", path: "/course/x", prefixed: false });
        expect(splitLocale("/")).toEqual({ locale: "en", path: "/", prefixed: false });
        expect(splitLocale("/vietnam")).toEqual({ locale: "en", path: "/vietnam", prefixed: false });
        expect(splitLocale("/en//evil.com").path).toBe("/evil.com");
        expect(splitLocale("/vi//evil.com").path).toBe("/evil.com");
        expect(splitLocale("/vi/")).toEqual({ locale: "vi", path: "/", prefixed: true });
        expect(splitLocale("/VI/x")).toEqual({ locale: "en", path: "/VI/x", prefixed: false });
    });

    it("withLocale prefixes non-default locales only", () => {
        expect(withLocale("/home", "en")).toBe("/home");
        expect(withLocale("/home", "vi")).toBe("/vi/home");
        expect(withLocale("/", "en")).toBe("/");
        expect(withLocale("/?a=1", "vi")).toBe("/vi?a=1");
        expect(withLocale("/#x", "vi")).toBe("/vi#x");
        expect(withLocale("/", "vi")).toBe("/vi");
        expect(withLocale("/auth?next=%2Fx", "vi")).toBe("/vi/auth?next=%2Fx");
    });

    it("isSupportedLocale matches exactly", () => {
        expect(isSupportedLocale("vi")).toBe(true);
        expect(isSupportedLocale("VI")).toBe(false);
        expect(isSupportedLocale(" vi")).toBe(false);
        expect(isSupportedLocale(null)).toBe(false);
    });
});
