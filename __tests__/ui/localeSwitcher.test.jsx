// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const assign = vi.fn();
let currentLocale = "en";
vi.mock("next-intl", async (importOriginal) => ({ ...(await importOriginal()), useLocale: () => currentLocale, useTranslations: () => (key) => key }));
// Real getPathname (prefix rules of i18n/routing); only the current path is fixed.
vi.mock("@/i18n/navigation", async () => ({ ...(await vi.importActual("@/i18n/navigation")), usePathname: () => "/course" }));

const { default: LocaleSwitcher } = await import("@/components/ui/localeSwitcher");

const open = async () => {
    fireEvent.pointerDown(await screen.findByRole("button", { name: /^language:/ }), { button: 0, ctrlKey: false });
};

describe("LocaleSwitcher", () => {
    beforeEach(() => {
        assign.mockClear();
        currentLocale = "en";
        vi.stubGlobal("location", { ...window.location, search: "?level=beginner", hash: "#syllabus", assign });
    });
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it("names the trigger with the visible language", async () => {
        render(<LocaleSwitcher />);
        expect(await screen.findByRole("button", { name: "language: English" })).toBeTruthy();
    });

    it("marks the current locale as the checked radio item", async () => {
        render(<LocaleSwitcher />);
        await open();
        expect((await screen.findByRole("menuitemradio", { name: /English/ })).getAttribute("aria-checked")).toBe("true");
        expect((await screen.findByRole("menuitemradio", { name: /Tiếng Việt/ })).getAttribute("aria-checked")).toBe("false");
    });

    it("loads the page in the other locale, keeping path, query and hash", async () => {
        render(<LocaleSwitcher />);
        await open();
        fireEvent.click(await screen.findByRole("menuitemradio", { name: /Tiếng Việt/ }));
        expect(assign).toHaveBeenCalledWith("/vi/course?level=beginner#syllabus");
    });

    // A bare /course would be detected back to vi by the NEXT_LOCALE cookie; /en/course redirects and resets it.
    it("switches to English through the /en prefix", async () => {
        currentLocale = "vi";
        render(<LocaleSwitcher />);
        await open();
        fireEvent.click(await screen.findByRole("menuitemradio", { name: /English/ }));
        expect(assign).toHaveBeenCalledWith("/en/course?level=beginner#syllabus");
    });

    it("does nothing when choosing the current locale", async () => {
        render(<LocaleSwitcher />);
        await open();
        fireEvent.click(await screen.findByRole("menuitemradio", { name: /English/ }));
        expect(assign).not.toHaveBeenCalled();
    });
});
