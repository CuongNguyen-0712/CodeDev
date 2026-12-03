// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import Toolbar from "@/components/admin/ui/toolbar";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const narrow = (width) => vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
const mount = (props) => render(<Toolbar search={<input aria-label="Search" />} filters={<button type="button">Role</button>} {...props} />);

describe("Toolbar", () => {
    it("keeps the filters in the row when wide or not measured", () => {
        mount({});
        expect(screen.getByRole("button", { name: "Role" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: /^Filters/ })).toBeNull();
    });

    it("folds them into a sheet when narrow: Filters button with the active count, rendered once", () => {
        narrow(390);
        mount({ active: 2 });
        expect(screen.queryByRole("button", { name: "Role" })).toBeNull();
        const toggle = screen.getByRole("button", { name: /^Filters/ });
        expect(toggle.textContent).toContain("2");
        fireEvent.click(toggle);
        expect(screen.getByRole("dialog", { name: "Filters" })).toBeTruthy();
        expect(screen.getAllByRole("button", { name: "Role" })).toHaveLength(1);
    });

    it("closes on Done, on Escape and on a tap on the dimmed list", () => {
        narrow(390);
        mount({});
        const open = () => fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
        open();
        fireEvent.click(screen.getByRole("button", { name: "Done" }));
        expect(screen.queryByRole("dialog")).toBeNull();
        open();
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("dialog")).toBeNull();
        open();
        fireEvent.click(document.querySelector("body > div[aria-hidden=true]"));
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});
