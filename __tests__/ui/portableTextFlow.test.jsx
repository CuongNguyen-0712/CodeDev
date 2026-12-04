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
