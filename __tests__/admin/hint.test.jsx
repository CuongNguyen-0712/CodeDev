// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/shadcn/tooltip";
import Hint from "@/components/admin/ui/hint";
import RelTime from "@/components/admin/ui/relTime";
import { formatDateTime } from "@/components/admin/ui/format";

window.ResizeObserver ??= class { observe() { } unobserve() { } disconnect() { } };

afterEach(cleanup);

const wrap = (ui) => render(<TooltipProvider delayDuration={0}>{ui}</TooltipProvider>);

describe("Hint", () => {
    it("makes a plain span focusable and opens on focus", async () => {
        wrap(<Hint content="Full id 9f2c"><span>9f2c…</span></Hint>);
        const trigger = screen.getByText("9f2c…");
        expect(trigger.getAttribute("tabindex")).toBe("0");
        fireEvent.focus(trigger);
        expect((await screen.findByRole("tooltip")).textContent).toContain("Full id 9f2c");
    });

    it("keeps a button's own focus order", () => {
        wrap(<Hint content="Delete"><button type="button">x</button></Hint>);
        expect(screen.getByRole("button").hasAttribute("tabindex")).toBe(false);
    });

    it("stays closed when `when` returns false", () => {
        wrap(<Hint content="Nope" when={() => false}><span>label</span></Hint>);
        fireEvent.focus(screen.getByText("label"));
        expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("opens when `when` returns true", async () => {
        wrap(<Hint content="Yes" when={() => true}><span>label</span></Hint>);
        fireEvent.focus(screen.getByText("label"));
        expect((await screen.findByRole("tooltip")).textContent).toContain("Yes");
    });
});

describe("RelTime", () => {
    it("is focusable and shows the absolute time on focus", async () => {
        wrap(<RelTime value="2026-11-29T08:00:00Z" />);
        const time = document.querySelector("time");
        expect(time.getAttribute("datetime")).toBe("2026-11-29T08:00:00.000Z");
        fireEvent.focus(time);
        expect((await screen.findByRole("tooltip")).textContent).toContain(formatDateTime("2026-11-29T08:00:00Z"));
    });

    it("plain renders a bare time with no tab stop", () => {
        const { container } = wrap(<RelTime plain value="2026-11-29T08:00:00Z" />);
        const time = container.querySelector("time");
        expect(time).toBeTruthy();
        expect(time.hasAttribute("tabindex")).toBe(false);
    });
});
