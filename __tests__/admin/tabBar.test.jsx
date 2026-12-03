// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import TabBar from "@/components/admin/ui/tabBar";

afterEach(cleanup);

const tabs = [{ key: "all", label: "All" }, { key: "failed", label: "Failed" }];

describe("TabBar", () => {
    it("is a nav of buttons with aria-current on the active one", () => {
        render(<TabBar label="Run state" tabs={tabs} value="failed" onChange={vi.fn()} />);
        expect(screen.getByRole("navigation", { name: "Run state" })).toBeTruthy();
        expect(screen.queryByRole("tablist")).toBeNull();
        expect(screen.getByRole("button", { name: "Failed" }).getAttribute("aria-current")).toBe("page");
        expect(screen.getByRole("button", { name: "All" }).hasAttribute("aria-current")).toBe(false);
    });

    it("calls onChange with the key", () => {
        const onChange = vi.fn();
        render(<TabBar label="Run state" tabs={tabs} value="all" onChange={onChange} />);
        fireEvent.click(screen.getByRole("button", { name: "Failed" }));
        expect(onChange).toHaveBeenCalledWith("failed");
    });

    it("brings the active tab into view without scrolling the page", () => {
        const page = vi.fn();
        const original = Element.prototype.scrollIntoView;
        Element.prototype.scrollIntoView = page;
        render(<TabBar label="Run state" tabs={tabs} value="failed" onChange={vi.fn()} />);
        Element.prototype.scrollIntoView = original;
        expect(page).not.toHaveBeenCalled();
    });
});
