// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";

window.matchMedia = (q) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
const { default: FlowBlock } = await import("@/components/learning/flow/flowBlock");

afterEach(cleanup);

const cellsOnly = { _type: "flowDiagram", name: "c", alt: "A queue", title: "Q", nodes: [], links: [],
    rows: [{ id: "q", label: "queue", tone: "event", at: [0, 0], dir: "-x", size: 4 }],
    items: [{ id: "m1", label: "m1" }],
    steps: [{ caption: "empty" }, { caption: "push", push: { row: "q", item: "m1" } }] };

it("a flow with no nodes but a row draws instead of falling back", async () => {
    const { container } = render(<FlowBlock value={cellsOnly} fallback={<p data-testid="poster" />} />);
    await waitFor(() => { if (!container.querySelector("svg.flow_svg")) throw new Error("not drawn"); });
    expect(container.querySelector('[data-testid="poster"]')).toBeNull();
});
it("a flow with neither nodes nor rows still falls back", () => {
    const { container } = render(<FlowBlock value={{ ...cellsOnly, rows: [] }} fallback={<p data-testid="poster" />} />);
    expect(container.querySelector('[data-testid="poster"]')).toBeTruthy();
});
