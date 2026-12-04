// @vitest-environment jsdom
// Every flow file in the courses, so each batch of the rollout is covered without new test code.
// The lesson build already validates each flow in both locales; this checks what it cannot: the width budget,
// and that a timeline at every step's rest time draws all its ground labels and tags at full strength.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import LaneScene from "@/components/learning/flow/flowLanes";
import { MAX_WIDTH, viewBox } from "@/lib/flow/geometry.mjs";
import { buildLanes, laneLayout, lanesAt, lanesRestTime } from "@/lib/flow/lanes.mjs";
import { validateFlow } from "@/lib/flow/validate.mjs";

const courses = path.resolve(__dirname, "../../content/courses");
const files = fs.readdirSync(courses).flatMap((c) => fs.readdirSync(path.join(courses, c), { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(courses, c, d.name, "flows")))
    .flatMap((d) => fs.readdirSync(path.join(courses, c, d.name, "flows")).filter((f) => f.endsWith(".mjs")).map((f) => path.join(c, d.name, "flows", f))));

it("finds the flow files", () => { expect(files.length).toBeGreaterThanOrEqual(3); });

describe.each(files)("%s", (file) => {
    it("validates and fits the width budget", async () => {
        const flow = validateFlow((await import(path.join(courses, file))).default, file);
        const vb = flow.type === "timeline" ? laneLayout(flow).viewBox : viewBox(flow.nodes, flow.rows);
        expect(vb.width).toBeLessThanOrEqual(MAX_WIDTH);
    });

    it("draws every lane, tick label and lane tag in full at each step's rest time", async () => {
        const flow = (await import(path.join(courses, file))).default;
        if (flow.type !== "timeline") return;
        const tl = buildLanes(flow);
        flow.steps.forEach((_, i) => {
            const { container, unmount } = render(<svg><LaneScene flow={flow} scene={lanesAt(tl, lanesRestTime(tl, i))} /></svg>);
            const drawn = [...container.querySelectorAll("path.flow_strip, g.flow_stag")]
                .concat([...container.querySelectorAll("text.flow_floor")].filter((t) => / ms$/.test(t.textContent)).map((t) => t.parentNode));
            expect(drawn.length).toBe(flow.lanes.length * 2 + flow.span / flow.tick + 1);
            for (const el of drawn) expect(+el.getAttribute("opacity"), `step ${i + 1}`).toBeGreaterThanOrEqual(0.99);
            unmount();
        });
    });
});
