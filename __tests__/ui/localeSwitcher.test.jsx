// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const assign = vi.fn();
vi.mock("next-intl", async (importOriginal) => ({ ...(await importOriginal()), useLocale: () => "en", useTranslations: () => (key) => key }));
// Real getPathname (prefix rules of i18n/routing); only the current path is fixed.
vi.mock("@/i18n/navigation", async () => ({ ...(await vi.importActual("@/i18n/navigation")), usePathname: () => "/course" }));

const { default: LocaleSwitcher } = await import("@/components/ui/localeSwitcher");

const open = async () => {
    fireEvent.pointerDown(await screen.findByRole("button", { name: "language" }), { button: 0, ctrlKey: false });
};

describe("LocaleSwitcher", () => {
    beforeEach(() => {
        assign.mockClear();
        vi.stubGlobal("location", { ...window.location, search: "?level=beginner", hash: "#syllabus", assign });
    });
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it("shows the current language on the trigger", async () => {
        render(<LocaleSwitcher />);
        expect((await screen.findByRole("button", { name: "language" })).textContent).toContain("English");
    });

    it("loads the page in the other locale, keeping path, query and hash", async () => {
        render(<LocaleSwitcher />);
        await open();
        fireEvent.click(await screen.findByRole("menuitem", { name: /Tiếng Việt/ }));
        expect(assign).toHaveBeenCalledWith("/vi/course?level=beginner#syllabus");
    });

    it("does nothing when choosing the current locale", async () => {
        render(<LocaleSwitcher />);
        await open();
        fireEvent.click(await screen.findByRole("menuitem", { name: /English/ }));
        expect(assign).not.toHaveBeenCalled();
    });
});
