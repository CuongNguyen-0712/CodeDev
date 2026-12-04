// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import FlowScene from "@/components/learning/flow/flowScene";
import { placeTags } from "@/lib/flow/tags.mjs";
import { buildTimeline, restTime, sceneAt } from "@/lib/flow/timeline.mjs";

afterEach(cleanup);

// Step 1 has the API alone; step 2 adds the DB and the arrow between them.
const flow = { _type: "flowDiagram", name: "f", alt: "A", title: "T",
    nodes: [{ id: "a", kind: "service", label: "API", at: [0, 2] }, { id: "b", kind: "store", label: "DB", at: [2, 2] }],
    links: [{ from: "a", to: "b", kind: "sql", label: "SQL" }],
    steps: [{ caption: "One", add: ["a"] }, { caption: "Two", add: ["b"], connect: ["a-b"] }] };

it("half way through a jump, a block and an arrow on one side only are half faded", () => {
    const tl = buildTimeline(flow), from = sceneAt(tl, restTime(tl, 1)), scene = sceneAt(tl, restTime(tl, 0));
    const { container } = render(<svg><FlowScene flow={flow} scene={scene} tags={placeTags(flow)} fade={{ from, p: 0.5, k: 0 }} /></svg>);
    const opacity = (el) => Number(el.getAttribute("opacity"));
    const block = container.querySelector(".flow_kind_store"), arrow = container.querySelector(".flow_edge").parentElement;
    for (const el of [block, arrow]) {
        expect(opacity(el)).toBeGreaterThan(0);
        expect(opacity(el)).toBeLessThan(1);
    }
    expect(opacity(container.querySelector(".flow_kind_service"))).toBe(1);   // on both sides: no fade
});
