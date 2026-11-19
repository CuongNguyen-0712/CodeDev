import { describe, expect, it } from "vitest";
import { useLocale, useTranslations } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";

import { getTestLocale, messagesFor, setTestLocale } from "@/__tests__/helpers/intl";

/** __tests__/setup/intl.js: next-intl reads the real dictionaries in the locale a test picks (en by default). */
describe("test intl setup", () => {
    it("defaults to en", () => {
        expect(getTestLocale()).toBe("en");
        expect(useLocale()).toBe("en");
        expect(useTranslations("navigation")("courses")).toBe("Courses");
    });

    it("follows setTestLocale on the client and the server", async () => {
        setTestLocale("vi");
        expect(useTranslations("navigation")("courses")).toBe("Khóa học");
        expect(useTranslations()("navigation.courses")).toBe("Khóa học");
        expect(await getLocale()).toBe("vi");
        expect((await getTranslations("navigation"))("courses")).toBe("Khóa học");
        expect(await getMessages()).toBe(messagesFor("vi"));
    });

    it("is back to en in the next test", () => {
        expect(getTestLocale()).toBe("en");
    });

    it("takes an explicit locale on the server, as \"use cache\" scopes pass it", async () => {
        const t = await getTranslations({ locale: "vi", namespace: "navigation" });
        expect(t("courses")).toBe("Khóa học");
        expect(t.rich).toBeTypeOf("function");
    });

    it("formats ICU plurals", () => {
        expect(useTranslations("course")("lessons", { count: 3 })).toBe("3 Lessons");
    });
});
