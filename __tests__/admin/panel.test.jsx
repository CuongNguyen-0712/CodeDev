// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import Panel from "@/components/admin/ui/panel";
import Toolbar from "@/components/admin/ui/toolbar";

afterEach(cleanup);

describe("Panel", () => {
    it("renders a labelled section with a text-base h2", () => {
        render(<Panel title="Queues">body</Panel>);
        expect(screen.getByRole("region", { name: "Queues" })).toBeTruthy();
        expect(screen.getByRole("heading", { level: 2 }).className).toContain("text-base");
    });

    it("lifts with a light-mode shadow only", () => {
        render(<Panel title="Queues">body</Panel>);
        const cls = screen.getByRole("region", { name: "Queues" }).className;
        expect(cls).toContain("shadow-sm");
        expect(cls).toContain("dark:shadow-none");
    });

    it("pads the body, and bare drops the padding", () => {
        const { rerender } = render(<Panel title="Queues">body</Panel>);
        expect(screen.getByText("body").className).toContain("p-4");
        rerender(<Panel title="Queues" bare>body</Panel>);
        expect(screen.getByText("body").className).not.toContain("p-4");
    });

    it("keeps the header rule when bare, and rounds the body to the card", () => {
        render(<Panel title="Queues" bare>body</Panel>);
        expect(document.querySelector("header").className).toContain("border-b");
        expect(screen.getByText("body").className).toContain("rounded-b-[inherit]");
        cleanup();
        render(<Panel label="Users" bare>body</Panel>);
        expect(screen.getByText("body").className).toContain("rounded-[inherit]");
    });

    it("renders no header without title, badge or action", () => {
        render(<Panel>body</Panel>);
        expect(document.querySelector("header")).toBeNull();
    });

    it("busy sets aria-busy", () => {
        render(<Panel title="Queues" busy>body</Panel>);
        expect(screen.getByRole("region").getAttribute("aria-busy")).toBe("true");
    });

    it("label names the region when there is no title", () => {
        render(<Panel label="Users" bare>body</Panel>);
        expect(screen.getByRole("region", { name: "Users" })).toBeTruthy();
    });

    it("renders the footer", () => {
        render(<Panel title="Queues" footer="See all">body</Panel>);
        expect(screen.getByText("See all")).toBeTruthy();
    });
});

describe("Toolbar", () => {
    it("renders its slots and pushes actions right", () => {
        render(<Toolbar search={<i>S</i>} filters={<i>F</i>} count={<i>C</i>} actions={<i>A</i>} />);
        for (const text of ["S", "F", "C"]) expect(screen.getByText(text)).toBeTruthy();
        expect(screen.getByText("A").parentElement.className).toContain("ml-auto");
    });
});
