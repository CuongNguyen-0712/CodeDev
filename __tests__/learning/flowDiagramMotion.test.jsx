// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

// Motion allowed (motion reads the flag once, hence a file of its own). The observer never fires: the figure stays out of view.
window.matchMedia = (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
// Tests that need playback set `visible`, and the observer then reports the figure in view.
let visible = false;
window.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; }
    observe(target) { if (visible) this.cb([{ isIntersecting: true, intersectionRatio: 1, target }], this); }
    unobserve() {}
    disconnect() {}
};

const { default: FlowDiagram } = await import("@/components/learning/flow/flowDiagram");

afterEach(() => { cleanup(); visible = false; });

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

const four = { ...value, steps: [value.steps[0], { ...value.steps[1], ms: 300 }, { caption: "Third", send: { from: "b", to: "a", kind: "res" } }, { caption: "Fourth", send: { from: "a", to: "b", kind: "req" } }] };
// In 100 ms slices: React renders what a slice scheduled before the next one, as it would between frames.
const wait = async (ms) => { for (let t = 0; t < ms; t += 100) await act(() => new Promise((r) => setTimeout(r, 100))); };

it("Next pressed three times in one tick moves three steps", () => {
    render(<FlowDiagram value={four} />);
    const next = screen.getByRole("button", { name: "Next step" });
    act(() => { next.click(); next.click(); next.click(); });
    expect(screen.getByText("Step 4 of 4")).toBeTruthy();
});
it("a jump keeps its step after the fade and hold", async () => {
    render(<FlowDiagram value={four} />);
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 2 of 4")).toBeTruthy();
    await wait(700);                                           // longer than the 250 ms fade + 250 ms hold
    expect(screen.getByText("Step 2 of 4")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Go to step 2" }).getAttribute("aria-current")).toBe("step");
});
it("in view, a jump plays on from its step after the fade and hold", async () => {
    visible = true;
    render(<FlowDiagram value={four} />);
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 2 of 4")).toBeTruthy();
    await wait(1200);                                          // 500 ms jump + the 300 ms step 2
    expect(screen.getByText("Step 3 of 4")).toBeTruthy();
});
it("in view, Pause during a jump leaves the clock stopped at the step", async () => {
    visible = true;
    render(<FlowDiagram value={four} />);
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await wait(1200);
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    expect(screen.getByText("Step 2 of 4")).toBeTruthy();
});
it("no timer fires after unmount", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { unmount } = render(<FlowDiagram value={four} />);
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    unmount();
    await wait(700);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
});
