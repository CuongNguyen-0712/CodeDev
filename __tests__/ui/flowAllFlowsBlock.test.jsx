// @vitest-environment jsdom
// Every flow file in the courses drawn through the lesson renderer (FlowBlock, its error boundary, FlowDiagram),
// at every step: a flow that throws while drawing falls back to its poster, which a unit test of the engine never sees.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";

// Reduced motion: each step is drawn at its rest scene, still.
window.matchMedia = (q) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
vi.stubEnv("NEXT_PUBLIC_MEDIA_ORIGINS", "https://res.cloudinary.com");
const { default: PortableTextRenderer } = await import("@/components/ui/portableTextRenderer");

afterEach(cleanup);

const courses = path.resolve(__dirname, "../../content/courses");
const files = fs.readdirSync(courses).flatMap((c) => fs.readdirSync(path.join(courses, c), { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(courses, c, d.name, "flows")))
    .flatMap((d) => fs.readdirSync(path.join(courses, c, d.name, "flows")).filter((f) => f.endsWith(".mjs")).map((f) => path.join(c, d.name, "flows", f))));

describe.each(files)("%s", (file) => {
    it("draws a non-empty picture at every step", async () => {
        const flow = (await import(path.join(courses, file))).default;
        const { container } = render(<PortableTextRenderer value={[{ _type: "flowDiagram", _key: "k", alt: "A", ...flow }]} />);
        const figure = await waitFor(() => {
            const el = container.querySelector(".flow_figure");
            if (!el) throw new Error("flow not loaded");
            return el;
        }, { timeout: 5000 });
        const segments = figure.querySelectorAll(".flow_steps > button");
        expect(segments.length).toBe(flow.steps.length);
        for (let i = 0; i < segments.length; i++) {
            await act(async () => { fireEvent.click(segments[i]); await new Promise((r) => setTimeout(r, 0)); });
            const svg = container.querySelector(".flow_figure svg.flow_svg");
            expect(svg, `step ${i + 1}: fell back`).toBeTruthy();
            expect(svg.querySelectorAll("path, rect, text").length, `step ${i + 1}: empty`).toBeGreaterThan(0);
        }
    });
});
