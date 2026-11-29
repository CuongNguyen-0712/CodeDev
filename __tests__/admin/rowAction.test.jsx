// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LuPencil } from "react-icons/lu";
import { TooltipProvider } from "@/components/shadcn/tooltip";
import RowAction from "@/components/admin/ui/rowAction";

window.ResizeObserver ??= class { observe() { } unobserve() { } disconnect() { } };

const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
const width = (value) => Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => value });

afterEach(() => {
    cleanup();
    if (original) Object.defineProperty(HTMLElement.prototype, "offsetWidth", original);
    else delete HTMLElement.prototype.offsetWidth;
});

const wrap = () => render(<TooltipProvider delayDuration={0}><RowAction icon={LuPencil} label="Rename" target="Angular" /></TooltipProvider>);

describe("RowAction", () => {
    it("has no native title", () => {
        wrap();
        expect(screen.getByRole("button").hasAttribute("title")).toBe(false);
    });

    it("does not open its hint while the word is visible", () => {
        width(60);
        wrap();
        fireEvent.focus(screen.getByRole("button"));
        expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("opens its hint with the target when icon-only", async () => {
        width(1);
        wrap();
        fireEvent.focus(screen.getByRole("button"));
        expect((await screen.findByRole("tooltip")).textContent).toContain("Rename Angular");
    });
});
