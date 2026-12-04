// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

// Reduced motion on, and no IntersectionObserver in jsdom. Set before motion is imported.
window.matchMedia = (q) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };

// next-intl is translated by the global stand-in in __tests__/setup/intl.js (real en dictionaries), as the neighbouring tests do.
const { default: FlowDiagram } = await import("@/components/learning/flow/flowDiagram");

afterEach(cleanup);

const renderFlow = (value) => render(<FlowDiagram value={value} />);

const value = { _type: "flowDiagram", name: "f", alt: "Two blocks", title: "T",
    nodes: [{ id: "a", kind: "service", label: "API", at: [0, 2] }, { id: "b", kind: "store", label: "DB", at: [2, 2], resource: { kind: "table", label: "rows" } }],
    links: [{ from: "a", to: "b", kind: "sql", label: "SQL", both: true }],
    steps: [{ caption: "First", add: ["a", "b"], connect: ["a-b"] }, { caption: "Second", send: { from: "a", to: "b", kind: "req" }, effect: { node: "b", state: "ok", label: "saved" } }] };

it("draws an image named by alt, with every caption in a list", () => {
    renderFlow(value);
    expect(screen.getByRole("img", { name: "Two blocks" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "T" })).toBeTruthy();     // the scroller is named by the title, not alt again
    expect(within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["First", "Second"]);
});
it("with reduced motion shows no Play or Replay, and Next moves one step", async () => {
    renderFlow(value);
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Replay" })).toBeNull();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Steps" }).querySelector('[aria-current="step"]').textContent).toBe("Second");
    expect(screen.getByText(/saved/)).toBeTruthy();          // the state badge is words, not colour
});
it("Previous is aria-disabled on the first step and Next on the last, and keeps focus", async () => {
    renderFlow(value);
    const prev = screen.getByRole("button", { name: "Previous step" }), next = screen.getByRole("button", { name: "Next step" });
    expect(prev.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(prev);                                    // ignored: still step 1
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    next.focus();
    fireEvent.click(next);
    expect(next.getAttribute("aria-disabled")).toBe("true");
    expect(next.disabled).toBe(false);                        // a disabled button would drop focus
    expect(document.activeElement).toBe(next);
    fireEvent.click(next);
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
});
it("labels the legend in words, never with raw kind ids", () => {
    const flow = { ...value, links: [{ ...value.links[0], kind: "http", label: "HTTPS" }] };
    const { container } = renderFlow(flow);
    const legend = container.querySelector(".flow_legend").textContent;
    expect(legend).toContain("HTTP");
    expect(legend).toContain("table");
    expect(legend).toContain("request");
    for (const id of ["req", "res", "evt", "sql", "event", "job", "topic"]) expect(legend).not.toMatch(new RegExp(`\\b${id}\\b`));
    expect(legend).not.toContain("lost");
});
it("draws a single node with no links", () => {
    renderFlow({ ...value, nodes: [value.nodes[0]], links: [], steps: [{ caption: "Only", add: ["a"] }] });
    expect(screen.getByRole("img").getAttribute("viewBox")).not.toMatch(/NaN|Infinity/);
});

const three = { ...value, steps: [...value.steps, { caption: "Third", send: { from: "b", to: "a", kind: "res" } }] };
const segments = () => within(screen.getByRole("group", { name: "Step progress" })).getAllByRole("button");

it("the progress segments are buttons that jump, with one tab stop on the current step", () => {
    renderFlow(value);
    const seg = segments();
    expect(seg.map((b) => b.getAttribute("aria-label"))).toEqual(["Go to step 1", "Go to step 2"]);
    expect(seg[0].getAttribute("aria-current")).toBe("step");
    expect([seg[0].tabIndex, seg[1].tabIndex]).toEqual([0, -1]);
    fireEvent.click(seg[1]);
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    expect(seg[1].getAttribute("aria-current")).toBe("step");
    expect(seg[0].getAttribute("aria-current")).toBeNull();
    expect([seg[0].tabIndex, seg[1].tabIndex]).toEqual([-1, 0]);
});
it("arrow keys, Home and End on the progress move the step, and focus follows", () => {
    renderFlow(three);
    const seg = segments();
    seg[0].focus();
    fireEvent.keyDown(seg[0], { key: "ArrowRight" });
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    expect(document.activeElement).toBe(seg[1]);
    fireEvent.keyDown(seg[1], { key: "End" });
    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
    expect(document.activeElement).toBe(seg[2]);
    fireEvent.keyDown(seg[2], { key: "ArrowRight" });             // already last: stays
    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
    fireEvent.keyDown(seg[2], { key: "ArrowLeft" });
    expect(document.activeElement).toBe(seg[1]);
    fireEvent.keyDown(seg[1], { key: "Home" });
    expect(screen.getByText("Step 1 of 3")).toBeTruthy();
    expect(document.activeElement).toBe(seg[0]);
});

it("Full screen covers the page, not the device, and Esc or the button leaves it", () => {
    const request = vi.fn(() => Promise.resolve());
    HTMLElement.prototype.requestFullscreen = request;
    try {
        const { container } = renderFlow(value);
        const figure = container.querySelector("figure");
        fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
        expect(request).not.toHaveBeenCalled();
        expect(figure.classList.contains("flow_full")).toBe(true);
        expect(document.body.style.overflow).toBe("hidden");
        fireEvent.keyDown(document, { key: "Escape" });
        expect(figure.classList.contains("flow_full")).toBe(false);
        expect(document.body.style.overflow).toBe("");
        fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
        fireEvent.click(screen.getByRole("button", { name: "Exit full screen" }));
        expect(figure.classList.contains("flow_full")).toBe(false);
        expect(screen.getByRole("button", { name: "Full screen" })).toBeTruthy();
    } finally {
        delete HTMLElement.prototype.requestFullscreen;
    }
});

const timeline = { _type: "flowDiagram", name: "tl", alt: "Lanes", title: "TL", type: "timeline", span: 2000, tick: 500,
    lanes: [{ id: "keys", label: "keys", tone: "http" }, { id: "debounce", label: "debounce", tone: "sql" }, { id: "throttle", label: "throttle", tone: "event" }],
    events: [...[100, 220, 330, 450, 900, 1000, 1100, 1550].map((at) => ({ lane: "keys", at })),
        { lane: "debounce", at: 750, state: "ok", label: "API call" }, { lane: "debounce", at: 1400, state: "ok", label: "API call" }, { lane: "debounce", at: 1850, state: "ok", label: "API call" }],
    timers: [{ lane: "debounce", ms: 300, resetBy: "keys", label: "wait" }],
    spans: [{ lane: "throttle", from: 100, to: 500, label: "locked" }, { lane: "throttle", from: 900, to: 1300, label: "locked" }, { lane: "throttle", from: 1550, to: 1950, label: "locked" }],
    skips: [{ lane: "throttle", at: 220 }, { lane: "throttle", at: 330 }],
    steps: [{ caption: "keys", until: 450 }, { caption: "debounce", until: 900 }, { caption: "again", until: 1550 }, { caption: "end", until: 2000 }] };

it("a timeline flow with reduced motion: Next shows step 2, the playhead at its until, every event up to it, no rings", () => {
    const { container } = renderFlow(timeline);
    expect(screen.getByText("Step 1 of 4")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 2 of 4")).toBeTruthy();
    expect(container.querySelector(".flow_playhead_badge").textContent).toBe("900 ms");
    const drawn = [...container.querySelectorAll(".flow_event")].map((g) => +g.getAttribute("data-at")).sort((a, b) => a - b);
    expect(drawn).toEqual(timeline.events.map((e) => e.at).filter((at) => at <= 900).sort((a, b) => a - b));
    expect(container.querySelectorAll(".flow_event").length).toBe(6);
    expect(screen.getByText(/API call/)).toBeTruthy();                        // the label stays: reduced motion drops motion, not content
    expect(container.querySelector('path[stroke-width="2"][fill="none"][transform*="scale"]')).toBeNull();   // no ring on the ground
    expect(container.querySelector(".flow_event .flow_state_ok")).not.toBeNull();   // the API call stands in its final state colour
});
it("the legend of a timeline has Lanes with each label and Windows with the span and timer labels", () => {
    const { container } = renderFlow(timeline);
    const legend = container.querySelector(".flow_legend").textContent;
    expect(legend).toContain("Lanes");
    for (const l of ["keys", "debounce", "throttle"]) expect(legend).toContain(l);
    expect(legend).toContain("Windows");
    expect(legend).toContain("locked");
    expect(legend).toContain("wait");
    expect(legend).not.toContain("Cells");
});
it("a cells flow lists its tones under Cells", () => {
    const cells = { ...value, rows: [{ id: "jobs", label: "jobs", tone: "event", at: [1, 4], dir: "-x", size: 3 }], items: [{ id: "m1", label: "m1" }],
        links: [{ from: "a", to: "jobs", kind: "event", label: "enqueue" }],
        steps: [{ caption: "First", add: ["a", "b"], connect: ["a-jobs"] }, { caption: "Second", push: { row: "jobs", item: "m1", from: "a" } }] };
    const { container } = renderFlow(cells);
    const legend = container.querySelector(".flow_legend").textContent;
    expect(legend).toContain("Cells");
    expect(legend).toContain("message");
    expect(legend).not.toContain("Lanes");
});
it("the legend lists dots sent inside beats and implied by push.from / pop.to", async () => {
    const { default: poison } = await import("@/content/courses/background-jobs-messaging/07-poison-message/flows/poison.mjs");
    // only step 3's beats carry a req and only push.from / pop.to carry evt; a step-level send would hide the gap
    const beatsOnly = { ...poison, steps: poison.steps.map(({ send, ...s }) => s) };
    const { container } = renderFlow({ _type: "flowDiagram", name: "p", alt: "A", ...JSON.parse(JSON.stringify(beatsOnly)) });
    const legend = container.querySelector(".flow_legend");
    expect(legend.querySelector(".flow_dot_evt")).not.toBeNull();
    expect(legend.querySelector(".flow_dot_req")).not.toBeNull();
});
it("a timeline flow with reduced motion keeps spans and ended timers drawn at step 2", () => {
    const { container } = renderFlow(timeline);
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(container.querySelectorAll(".flow_span").length).toBe(1);          // throttle locked 100-500
    expect(container.querySelectorAll(".flow_timer").length).toBe(4);         // resets at 100, 220, 330 cut short, 450 ran out; the one at 900 has no length yet
});
