// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const replace = vi.fn();
vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (key) => key }));
vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/course", useRouter: () => ({ replace }) }));

const { default: LocaleSwitcher } = await import("@/components/ui/localeSwitcher");

const open = async () => {
    fireEvent.pointerDown(await screen.findByRole("button", { name: "language" }), { button: 0, ctrlKey: false });
};

describe("LocaleSwitcher", () => {
    beforeEach(() => {
        replace.mockClear();
        window.history.replaceState({}, "", "/course?level=beginner");
    });
    afterEach(cleanup);

    it("shows the current language on the trigger", async () => {
        render(<LocaleSwitcher />);
        expect((await screen.findByRole("button", { name: "language" })).textContent).toContain("English");
    });

    it("switches locale keeping path and query", async () => {
        render(<LocaleSwitcher />);
        await open();
        fireEvent.click(await screen.findByRole("menuitem", { name: /Tiếng Việt/ }));
        expect(replace).toHaveBeenCalledWith("/course?level=beginner", { locale: "vi" });
    });

    it("does nothing when choosing the current locale", async () => {
        render(<LocaleSwitcher />);
        await open();
        fireEvent.click(await screen.findByRole("menuitem", { name: /English/ }));
        expect(replace).not.toHaveBeenCalled();
    });
});
