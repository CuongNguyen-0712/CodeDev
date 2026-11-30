// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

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

    // The cookie goes first, so the bare /course is not detected back to vi and needs no /en redirect.
    it("switches to English on the bare URL after rewriting NEXT_LOCALE", async () => {
        currentLocale = "vi";
        document.cookie = "NEXT_LOCALE=vi; path=/";
        render(<LocaleSwitcher />);
        await open();
        fireEvent.click(await screen.findByRole("menuitemradio", { name: /English/ }));
        expect(document.cookie).toContain("NEXT_LOCALE=en");
        expect(assign).toHaveBeenCalledWith("/course?level=beginner#syllabus");
    });

    it("disables the trigger while the other locale loads, until the page comes back from the bfcache", async () => {
        render(<LocaleSwitcher />);
        await open();
        fireEvent.click(await screen.findByRole("menuitemradio", { name: /Tiếng Việt/ }));
        const trigger = await screen.findByRole("button", { name: /^language:/ });
        expect(trigger.disabled).toBe(true);
        expect(trigger.getAttribute("aria-busy")).toBe("true");
        await act(async () => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
        expect(trigger.disabled).toBe(false);
    });

    // Narrow screens show a one-tap toggle (CSS hides it from sm up; jsdom renders both).
    it("flips to the other locale from the compact toggle without opening a menu", async () => {
        render(<LocaleSwitcher />);
        fireEvent.click(await screen.findByRole("button", { name: "Tiếng Việt" }));
        expect(assign).toHaveBeenCalledWith("/vi/course?level=beginner#syllabus");
    });

    it("does nothing when choosing the current locale", async () => {
        render(<LocaleSwitcher />);
        await open();
        fireEvent.click(await screen.findByRole("menuitemradio", { name: /English/ }));
        expect(assign).not.toHaveBeenCalled();
    });
});
