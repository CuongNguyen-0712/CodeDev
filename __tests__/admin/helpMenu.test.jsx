// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const HelpMenu = (await import("@/components/admin/shell/helpMenu")).default;

afterEach(cleanup);

describe("HelpMenu", () => {
    it("is a button named Help", () => {
        render(<HelpMenu />);
        expect(screen.getByRole("button", { name: "Help" })).toBeTruthy();
    });

    it("opens with the shortcuts and the Admin guide link", () => {
        render(<HelpMenu />);
        fireEvent.click(screen.getByRole("button", { name: "Help" }));
        expect(screen.getByText("Command palette")).toBeTruthy();
        expect(screen.getByText("Toggle the sidebar")).toBeTruthy();
        expect(screen.getByRole("link", { name: "Admin guide" }).getAttribute("href")).toBe("/admin/help");
    });
});
