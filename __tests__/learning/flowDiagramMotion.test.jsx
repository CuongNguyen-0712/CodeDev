// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

// Motion allowed (motion reads the flag once, hence a file of its own). The observer never fires: the figure stays out of view.
window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };

const { default: FlowDiagram } = await import("@/components/learning/flow/flowDiagram");

afterEach(cleanup);

const value = { _type: "flowDiagram", name: "f", alt: "Two blocks", title: "T",
    nodes: [{ id: "a", kind: "service", label: "API", at: [0, 2] }, { id: "b", kind: "store", label: "DB", at: [2, 2] }],
    links: [{ from: "a", to: "b", kind: "sql", label: "SQL" }],
    steps: [{ caption: "First", add: ["a", "b"], connect: ["a-b"] }, { caption: "Second", send: { from: "a", to: "b", kind: "req" } }] };

it("offers Play and Replay; Next jumps a step and plays; Pause brings Play back", () => {
    render(<FlowDiagram value={value} />);
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Replay" })).toBeTruthy();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
});
it("a step chosen during the Replay lift wins over the replay", async () => {
    render(<FlowDiagram value={value} />);
    fireEvent.click(screen.getByRole("button", { name: "Replay" }));
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    await act(() => new Promise((r) => setTimeout(r, 800)));   // longer than the 0.45 s lift
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
});
