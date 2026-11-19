import { describe, expect, it, vi } from "vitest";

/**
 * Component tests replace @/i18n/navigation with a next/navigation stand-in (__tests__/setup/i18nNavigation.js);
 * this runs the real createNavigation(routing) once, so the prefix rules are checked against next-intl itself.
 */
const { getPathname } = await vi.importActual("@/i18n/navigation");

describe("@/i18n/navigation (real next-intl)", () => {
    it("prefixes only the non-default locale", () => {
        expect(getPathname({ href: "/course", locale: "en" })).toBe("/course");
        expect(getPathname({ href: "/course", locale: "vi" })).toBe("/vi/course");
    });

    it("leaves a query-only href relative, as useQueryParams pushes it", () => {
        expect(getPathname({ href: "?page=2", locale: "vi" })).toBe("?page=2");
    });
});
