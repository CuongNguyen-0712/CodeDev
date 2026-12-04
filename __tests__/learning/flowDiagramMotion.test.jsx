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

// motion's animate, wrapped so a test can check that every animation the player started was stopped.
const started = [];
vi.mock("motion/react", async (importOriginal) => {
    const motion = await importOriginal();
    return { ...motion, animate: (...args) => { const controls = motion.animate(...args); started.push(vi.spyOn(controls, "stop")); return controls; } };
});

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
it("unmounting during a jump stops its animation", () => {
    const { unmount } = render(<FlowDiagram value={four} />);
    started.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(started).toHaveLength(1);                           // the jump's fade and hold
    expect(started[0]).not.toHaveBeenCalled();
    unmount();
    expect(started[0]).toHaveBeenCalled();
});

// Steps 2 to 5 last 3 s each, so a playing clock stays inside the step it jumped to.
const five = { ...value, steps: [value.steps[0], ...[2, 3, 4, 5].map((n) => ({ caption: `S${n}`, ms: 3000, send: { from: "a", to: "b", kind: "req" } }))] };

it("in view, a second jump after the first has started playing lands on its step", async () => {
    visible = true;
    render(<FlowDiagram value={five} />);
    fireEvent.click(screen.getByRole("button", { name: "Go to step 5" }));
    await wait(900);                                           // past the hold: the clock plays from step 5
    expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    // A browser paints a frame between the click and React's effects; the old clock animation ticks in it.
    await act(async () => {
        screen.getByRole("button", { name: "Go to step 2" }).click();
        await new Promise((r) => requestAnimationFrame(r));
    });
    expect(screen.getByText("Step 2 of 5")).toBeTruthy();
    await wait(900);
    expect(screen.getByText("Step 2 of 5")).toBeTruthy();
});
it("in view, Previous after Next has started playing goes back a step", async () => {
    visible = true;
    render(<FlowDiagram value={five} />);
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    await wait(900);
    await act(async () => {
        screen.getByRole("button", { name: "Previous step" }).click();
        await new Promise((r) => requestAnimationFrame(r));
    });
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    await wait(900);
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
});

it("Next pressed three times in one tick moves three steps on a timeline too", () => {
    const tl = { _type: "flowDiagram", name: "tl", alt: "Lanes", title: "TL", type: "timeline", span: 2000, tick: 500,
        lanes: [{ id: "keys", label: "keys", tone: "http" }], events: [{ lane: "keys", at: 100 }, { lane: "keys", at: 900 }],
        steps: [{ caption: "a", until: 450 }, { caption: "b", until: 900 }, { caption: "c", until: 1550 }, { caption: "d", until: 2000 }] };
    render(<FlowDiagram value={tl} />);
    const next = screen.getByRole("button", { name: "Next step" });
    act(() => { next.click(); next.click(); next.click(); });
    expect(screen.getByText("Step 4 of 4")).toBeTruthy();
});

it("a labelled event keeps its label at a step's rest time, once its ring is over", async () => {
    const { default: LaneScene } = await import("@/components/learning/flow/flowLanes");
    const { buildLanes, lanesAt, lanesRestTime } = await import("@/lib/flow/lanes.mjs");
    const flow = { type: "timeline", title: "t", span: 2000, tick: 500, lanes: [{ id: "k", label: "k", tone: "http" }, { id: "d", label: "d", tone: "sql" }],
        events: [{ lane: "k", at: 100 }, { lane: "d", at: 400, state: "ok", label: "API call" }], steps: [{ caption: "a", until: 1000 }, { caption: "b", until: 2000 }] };
    const tl = buildLanes(flow);
    const { container } = render(<svg><LaneScene flow={flow} scene={lanesAt(tl, lanesRestTime(tl, 1))} /></svg>);
    expect(container.textContent).toContain("API call");
});

it("a labelled event's ring badge does not fade out before the persistent badge takes over", async () => {
    const { default: LaneScene } = await import("@/components/learning/flow/flowLanes");
    const { buildLanes, lanesAt } = await import("@/lib/flow/lanes.mjs");
    const flow = { type: "timeline", title: "t", span: 2000, tick: 500, lanes: [{ id: "k", label: "k", tone: "http" }],
        events: [{ lane: "k", at: 400, state: "ok", label: "API call" }], steps: [{ caption: "a", until: 2000 }] };
    const tl = buildLanes(flow);
    let scene = null;
    for (let t = 0; t < tl.total && !scene; t += 5) { const s = lanesAt(tl, t); if (s.events[0]?.state && s.events[0].stateT > 0.9) scene = s; }
    expect(scene).not.toBeNull();
    const { container } = render(<svg><LaneScene flow={flow} scene={scene} /></svg>);
    const badge = [...container.querySelectorAll("text.flow_badge_text")].find((x) => x.textContent.includes("API call"));
    expect(+badge.parentNode.getAttribute("opacity")).toBeGreaterThanOrEqual(0.99);
});

it("once the intro is over, every tick label and lane tag is fully drawn", async () => {
    const { default: LaneScene } = await import("@/components/learning/flow/flowLanes");
    const { buildLanes, lanesAt, lanesRestTime } = await import("@/lib/flow/lanes.mjs");
    const flow = { type: "timeline", title: "t", span: 2000, tick: 500,
        lanes: Array.from({ length: 5 }, (_, i) => ({ id: `l${i}`, label: `lane${i}`, tone: "http" })),
        events: [{ lane: "l0", at: 100 }], steps: [{ caption: "a", until: 2000 }] };
    const tl = buildLanes(flow);
    const { container } = render(<svg><LaneScene flow={flow} scene={lanesAt(tl, lanesRestTime(tl, 0))} /></svg>);
    const ticks = [...container.querySelectorAll("text.flow_floor")].filter((t) => / ms$/.test(t.textContent));
    expect(ticks.map((t) => t.textContent)).toEqual(["0 ms", "500 ms", "1000 ms", "1500 ms", "2000 ms"]);
    for (const t of ticks) expect(+t.parentNode.getAttribute("opacity")).toBeGreaterThanOrEqual(0.99);
    const tags = [...container.querySelectorAll("g.flow_stag")];
    expect(tags).toHaveLength(5);
    for (const g of tags) expect(+g.getAttribute("opacity")).toBeGreaterThanOrEqual(0.99);
    for (const p of container.querySelectorAll("path.flow_strip")) expect(+p.getAttribute("opacity")).toBeGreaterThanOrEqual(0.99);
});

it("a timeline with unit min labels ticks and the playhead badge in min", async () => {
    const { default: LaneScene } = await import("@/components/learning/flow/flowLanes");
    const { buildLanes, lanesAt, lanesRestTime } = await import("@/lib/flow/lanes.mjs");
    const flow = { type: "timeline", unit: "min", title: "t", span: 10, tick: 5, lanes: [{ id: "k", label: "k", tone: "http" }],
        events: [{ lane: "k", at: 1 }], steps: [{ caption: "a", until: 10 }] };
    const tl = buildLanes(flow);
    const { container } = render(<svg><LaneScene flow={flow} scene={lanesAt(tl, lanesRestTime(tl, 0))} /></svg>);
    expect([...container.querySelectorAll("text.flow_floor")].map((t) => t.textContent)).toContain("5 min");
    expect(container.querySelector("text.flow_playhead_badge").textContent).toBe("10 min");
});
