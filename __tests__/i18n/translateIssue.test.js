import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";

import { translateIssue } from "@/lib/localization/translateIssue";

/** Form issues carry a `validation.*` key when the UI has a translation for them; anything else passes through. */
const t = createTranslator({
    locale: "vi",
    messages: { validation: { emailRequired: "Vui lòng nhập email" } },
    onError: () => {},
});

describe("translateIssue", () => {
    it("translates a known validation key", () => {
        expect(translateIssue(t, "validation.emailRequired")).toBe("Vui lòng nhập email");
    });

    it("returns a plain message unchanged", () => {
        expect(translateIssue(t, "Something")).toBe("Something");
    });

    it("returns an unknown validation key unchanged", () => {
        expect(translateIssue(t, "validation.unknownKey")).toBe("validation.unknownKey");
    });
});
