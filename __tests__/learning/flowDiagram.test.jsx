// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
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
