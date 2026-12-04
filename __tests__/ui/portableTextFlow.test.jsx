// @vitest-environment jsdom
import fs from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";

window.matchMedia = (q) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };

vi.stubEnv("NEXT_PUBLIC_MEDIA_ORIGINS", "https://res.cloudinary.com");
const { default: PortableTextRenderer } = await import("@/components/ui/portableTextRenderer");

afterEach(cleanup);

const poster = { url: "https://res.cloudinary.com/x/d.png", width: 1200, height: 610 };
it("shows the poster for a block with no nodes", () => {
    const { container } = render(<PortableTextRenderer value={[{ _type: "flowDiagram", _key: "k", alt: "A", poster, nodes: [], steps: [] }]} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(poster.url);
});
it("shows nothing, and does not throw, for a broken block with no poster", () => {
    const { container } = render(<PortableTextRenderer value={[{ _type: "flowDiagram", _key: "k", alt: "A" }]} />);
    expect(container.querySelector("img, svg")).toBeNull();
});
it("shows the poster when the flow throws while drawing", async () => {
    // a step naming a node that does not exist
    const broken = { _type: "flowDiagram", _key: "k", alt: "A", poster, nodes: [{ id: "a", kind: "service", label: "A", at: [0, 0] }], links: [], steps: [{ caption: "c", add: ["zz"] }] };
    const { container } = render(<PortableTextRenderer value={[broken]} />);
    await waitFor(() => expect(container.querySelector("img")?.getAttribute("src")).toBe(poster.url));
});
it("skips a poster from a foreign origin", () => {
    const { container } = render(<PortableTextRenderer value={[{ _type: "flowDiagram", _key: "k", alt: "A", poster: { ...poster, url: "https://evil.example/d.png" }, nodes: [], steps: [] }]} />);
    expect(container.querySelector("img")).toBeNull();
});
it("holds 20rem while the flow chunk loads when there is no poster", () => {
    const value = { _type: "flowDiagram", _key: "k", alt: "A", nodes: [{ id: "a", kind: "service", label: "A", at: [0, 0] }], links: [], steps: [{ caption: "c", add: ["a"] }] };
    const { container } = render(<PortableTextRenderer value={[value]} />);
    expect(container.querySelector('[style*="min-height"]')?.style.minHeight).toBe("20rem");
});
it("loads no flow engine with the lesson: flowBlock imports nothing from lib/flow", () => {
    expect(fs.readFileSync("components/learning/flow/flowBlock.jsx", "utf8")).not.toMatch(/from\s+["'][^"']*lib\/flow/);
});

// A parent re-render (a resize, a refetch) must not remount lesson blocks: a remount resets a flow and drops full screen.
it("keeps the same image and flow nodes when re-rendered with the same content", async () => {
    const flow = { _type: "flowDiagram", _key: "f", alt: "A", title: "T", nodes: [{ id: "a", kind: "service", label: "A", at: [0, 0] }], links: [], steps: [{ caption: "c", add: ["a"] }] };
    const image = { _type: "cloudinaryImage", _key: "i", url: "https://res.cloudinary.com/x/i.png", alt: "I" };
    const content = () => [JSON.parse(JSON.stringify(image)), JSON.parse(JSON.stringify(flow))];
    const { container, rerender } = render(<PortableTextRenderer value={content()} />);
    const figure = await waitFor(() => {
        const el = container.querySelector(".flow_figure");
        if (!el) throw new Error("flow not loaded");
        return el;
    }, { timeout: 5000 });
    const img = container.querySelector('img[alt="I"]');
    expect(img).toBeTruthy();
    rerender(<PortableTextRenderer value={content()} />);
    expect(img.isConnected).toBe(true);
    expect(figure.isConnected).toBe(true);
});

// Timeline flows have lanes, not nodes; cells flows have rows on top of nodes. Both must reach the flow chunk.
it("renders a timeline flow (lanes, no nodes) through the lesson renderer", async () => {
    const { default: debounce } = await import("@/content/courses/frontend-web-performance/03-debounce-throttle/flows/debounce.mjs");
    const { container } = render(<PortableTextRenderer value={[{ _type: "flowDiagram", _key: "t", alt: "A", ...JSON.parse(JSON.stringify(debounce)) }]} />);
    await waitFor(() => { if (!container.querySelector(".flow_figure")) throw new Error("flow not loaded"); }, { timeout: 5000 });
});
it("renders a cells flow (rows and items) through the lesson renderer", async () => {
    const { default: poison } = await import("@/content/courses/background-jobs-messaging/07-poison-message/flows/poison.mjs");
    const { container } = render(<PortableTextRenderer value={[{ _type: "flowDiagram", _key: "c", alt: "A", ...JSON.parse(JSON.stringify(poison)) }]} />);
    await waitFor(() => { if (!container.querySelector(".flow_figure")) throw new Error("flow not loaded"); }, { timeout: 5000 });
});
