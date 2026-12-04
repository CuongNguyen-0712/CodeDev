// @vitest-environment jsdom
import fs from "node:fs";
import { afterEach, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import FlowScene from "@/components/learning/flow/flowScene";
import outbox from "@/content/courses/nodejs-high-performance/06-transactional-outbox/flows/outbox.mjs";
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

// Round 1 guard: the markup of the outbox scene, recorded before the block drawing moved to flowBlock3d.jsx.
const uidless = (html) => html.replace(/_r_\d+_/g, "U");
it("the outbox scene markup is unchanged by the shared block", () => {
    const want = JSON.parse(fs.readFileSync("__tests__/learning/fixtures/flowSceneOutbox.json", "utf8"));
    const tl = buildTimeline(outbox), tags = placeTags(outbox), draw = (scene, fade) => uidless(render(<svg><FlowScene flow={outbox} scene={scene} tags={tags} fade={fade} /></svg>).container.innerHTML);
    const at = { early: 900, work: restTime(tl, 2), err: restTime(tl, 4) };
    for (const [name, t] of Object.entries(at)) expect(draw(sceneAt(tl, t))).toBe(want[name]);
    expect(draw(sceneAt(tl, at.early), { from: sceneAt(tl, at.err), p: 0.4, k: 0.5 })).toBe(want.fade);
});

// A producer feeds a tray of three slots: step 1 pushes m1 and m2, step 2 marks m1 as failed.
const cells = { _type: "flowDiagram", name: "c", alt: "A", title: "T",
    nodes: [{ id: "p", kind: "service", label: "Producer", at: [0, 1] }],
    rows: [{ id: "jobs", label: "jobs", tone: "event", at: [3, 1], dir: "-x", size: 3 }],
    items: [{ id: "m1", label: "m1" }, { id: "m2", label: "m2" }],
    links: [{ from: "p", to: "jobs", kind: "event", label: "publish" }],
    steps: [
        { caption: "Setup", add: ["p"], connect: ["p-jobs"] },
        { caption: "Push", beats: [{ push: { row: "jobs", item: "m1", from: "p" } }, { push: { row: "jobs", item: "m2", from: "p" } }] },
        { caption: "Fail", mark: { item: "m1", state: "err", label: "failed" } },
    ] };
const drawCells = (t, props = {}) => {
    const tl = buildTimeline(cells);
    return render(<svg><FlowScene flow={cells} scene={sceneAt(tl, typeof t === "function" ? t(tl) : t)} tags={placeTags(cells)} {...props} /></svg>).container;
};

it("a cells flow draws a tray per row, an item per item on stage with its label, and the row tag", () => {
    const c = drawCells((tl) => restTime(tl, 1));
    expect(c.querySelectorAll(".flow_tray")).toHaveLength(1);
    const items = [...c.querySelectorAll(".flow_item")];
    expect(items).toHaveLength(2);
    expect(items.map((g) => g.querySelector(".flow_item_label").textContent).sort()).toEqual(["m1", "m2"]);
    expect(items.every((g) => g.classList.contains("flow_tone_event"))).toBe(true);
    expect([...c.querySelectorAll(".flow_stag text")].map((t) => t.textContent)).toContain("jobs");
});

it("an item is not drawn before it lands, and items sort back to front with the blocks", () => {
    expect(drawCells(0).querySelectorAll(".flow_item")).toHaveLength(0);
    const groups = [...drawCells((tl) => restTime(tl, 1)).querySelectorAll(".flow_kind_service, .flow_item")];
    // the head (m1, slot 0) is nearest the viewer: drawn last
    expect(groups.map((g) => g.querySelector("text").textContent)).toEqual(["Producer", "m2", "m1"]);
});

it("an err mark tints the item's top with the destructive colour and shows its badge", () => {
    const c = drawCells((tl) => restTime(tl, 2));
    const m1 = [...c.querySelectorAll(".flow_item")].find((g) => g.querySelector(".flow_item_label").textContent === "m1");
    expect(m1.querySelector('path[fill="var(--destructive)"]')).not.toBeNull();
    expect(c.textContent).toContain("failed");
});

it("an item mid-move follows its arc: lifted off the ground, its shadow stays down", () => {
    const flow = { ...cells, rows: [...cells.rows, { id: "dlq", label: "dlq", tone: "muted", at: [3, 3], dir: "-x", size: 2 }],
        steps: [...cells.steps, { caption: "Move", move: { item: "m1", row: "dlq" } }] };
    const tl = buildTimeline(flow), ms = tl.steps[3].start + 450, tags = placeTags(flow);
    const c = render(<svg><FlowScene flow={flow} scene={sceneAt(tl, ms)} tags={tags} /></svg>).container;
    const m1 = [...c.querySelectorAll(".flow_item")].find((g) => g.querySelector(".flow_item_label").textContent === "m1");
    const dy = Number(/translate\([^,]+,([^)]+)\)/.exec(m1.getAttribute("transform"))[1]);
    expect(dy).toBeLessThan(-20);   // raised by the arc's lift
});
