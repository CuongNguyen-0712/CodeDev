# Lesson Flow Diagrams Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `flow(...)` lesson block that renders an animated isometric system diagram, and ship it in one lesson (Transactional outbox, English and Vietnamese).

**Architecture:** Flow data lives in `<lesson>/flows/<name>.mjs`. `build-lesson.mjs` validates it, merges translations and emits a `flowDiagram` Portable Text block. In the browser a lazily loaded client component draws SVG from three pure modules (geometry, tag placement, scene-at-time); `motion` supplies the clock, in-view detection and the reduced-motion flag. The same pure modules run in the build check.

**Tech Stack:** Next 16, React 19, Tailwind 4, `@portabletext/react`, `react-icons/lu`, `motion` (new), Vitest + jsdom + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-04-lesson-flow-diagrams-design.md`. Read it first. Look reference (throwaway, do not copy code wholesale): `.superpowers/brainstorm/1844-1796346306/content/flow-3d-v5.html`.

**Scope:** rollout step 1 of the spec only. The other 13 lessons, state machines and timelines are not in this plan. No production content push: the app release must ship first.

## Global Constraints

- A lesson without a flow downloads no new JavaScript: `motion` and the engine are reached only through `next/dynamic`.
- Colours come from CSS variables and `color-mix`, never a JS palette.
- Contrast minimums: text 4.5:1, lines / borders / dots 3:1, in light and `.dark`.
- Motion never runs with `prefers-reduced-motion: reduce`.
- State is never shown by colour alone: a status badge always has a mark and words.
- Every step has a caption. All captions are in the DOM.
- Do not remove any entry from a lesson's `assets.json`.
- No change to challenge, progress or submit behaviour.
- Add no new ESLint problems (the baseline has 42 existing ones). Tests: `npx vitest run <file>`.
- Shared modules used by Node tools are `.mjs` (as `lib/media/mediaOrigins.mjs`).
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Modules in `lib/flow/` import each other with relative paths (`./geometry.mjs`), never `@/`: plain Node loads them through `build-lesson.mjs`.
- Before Task 7 (first task that changes what a learner sees) run the `ui-consistency:finding-patterns` skill; after Task 8 run `ui-consistency:verifying`.

## Review Focus

1. A flow with one node and no links: the figure must draw with a finite `viewBox` (Task 1 test).
2. A CMS block missing `nodes` or `steps`, or with a node id a step does not know: the lesson must show the poster (or nothing), never crash the lesson page (Task 7 test).
3. A `send` against the direction of a one-way link: the build must reject it (Task 4 test).
4. A translated label longer than the block face: the build must reject node labels over 18 characters (Task 4 test).
5. Time outside `[0, total]` (fast Replay / Next clicks, tab hidden mid-run): `sceneAt` clamps and returns a valid scene (Task 2 test).

## File Structure

| File | Responsibility |
|---|---|
| `lib/flow/geometry.mjs` | Grid to screen, block outlines, arrow segments, view box. Pure. |
| `lib/flow/timeline.mjs` | Step schedule and the scene at time `t`. Pure. |
| `lib/flow/tags.mjs` | Tag sizes and collision-free placement. Pure. |
| `lib/flow/validate.mjs` | `validateFlow`, `translateFlow`. Pure, throws. |
| `content/tools/build-lesson.mjs` | `flow` helper, preloads `flows/*.mjs`. |
| `styles/learning/flow.css` | Flow variables for `:root` scope and `.dark`, all flow styles. |
| `components/learning/flow/flowBlock.jsx` | Dynamic import, error boundary, poster fallback. Tiny, in the lesson bundle. |
| `components/learning/flow/flowDiagram.jsx` | Player: clock, controls, captions, in-view, reduced motion. |
| `components/learning/flow/flowScene.jsx` | SVG for one scene. No timing logic. |
| `components/ui/portableTextRenderer.jsx` | Registers `flowDiagram`. |
| `messages/en/shell.json`, `messages/vi/shell.json` | Control labels. |
| `content/courses/nodejs-high-performance/06-transactional-outbox/flows/outbox.mjs` | The first flow. |

---

### Task 1: Geometry

**Files:**
- Create: `lib/flow/geometry.mjs`
- Test: `__tests__/learning/flowGeometry.test.js`

**Interfaces:**
- Produces:
  - `U = 104`, `W = 60`, `H = 30`, `GAP = 14`, `DEPTH = { service: 50, queue: 50, store: 46, actor: 14 }`, `STORE_R = 0.82`
  - `project([gx, gy]) -> { x, y }` with origin 0: `x = (gx - gy) * U`, `y = (gx + gy) * U / 2`
  - `outline(node) -> [x, y][]` screen polygon of the block. Box kinds: 6 points `top, right-top, right-bottom, bottom, left-bottom, left-top` using `W`, `H`, `DEPTH[kind]`. `store`: left side, lower half-ellipse (13 samples), right side, upper half-ellipse (13 samples), radii `W*STORE_R`, `H*STORE_R`.
  - `linkSegment(from, to) -> { x1, y1, x2, y2 }` on the line between the two ground points, each end `GAP` px outside that node's outline (largest positive ray/edge intersection + `GAP`).
  - `viewBox(nodes) -> { x, y, width, height }`: node extents plus 60 px left/right, 70 px above the tallest outline (badge room), 90 px below the lowest ground point (tag room).
  - Every function takes nodes shaped `{ id, kind, at: [gx, gy] }`.

- [ ] **Step 1: Write the failing tests**

```js
import { describe, expect, it } from "vitest";
import { GAP, linkSegment, outline, project, viewBox } from "@/lib/flow/geometry.mjs";

const node = (id, kind, at) => ({ id, kind, at });
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
// Distance from a point to the nearest outline edge.
function toOutline(poly, px, py) {
    let best = Infinity;
    for (let i = 0; i < poly.length; i++) {
        const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
        const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        best = Math.min(best, dist(px, py, ax + t * (bx - ax), ay + t * (by - ay)));
    }
    return best;
}

describe("flow geometry", () => {
    it("projects grid cells on a 2:1 isometric grid", () => {
        expect(project([0, 0])).toEqual({ x: 0, y: 0 });
        expect(project([2, 1])).toEqual({ x: 104, y: 156 });
    });

    it.each([["service", "store"], ["store", "service"], ["actor", "queue"], ["queue", "store"]])(
        "arrow %s -> %s ends GAP px along its own line from each outline", (a, b) => {
            const A = node("a", a, [2, 3]), B = node("b", b, [2, 1]);
            const s = linkSegment(A, B), pa = project(A.at), pb = project(B.at);
            const len = dist(pa.x, pa.y, pb.x, pb.y), ux = (pb.x - pa.x) / len, uy = (pb.y - pa.y) / len;
            // Step back GAP along the line: that point must sit on the outline.
            expect(toOutline(outline(A), s.x1 - ux * GAP, s.y1 - uy * GAP)).toBeLessThan(0.01);
            expect(toOutline(outline(B), s.x2 + ux * GAP, s.y2 + uy * GAP)).toBeLessThan(0.01);
        });

    it("arrow never starts inside a block", () => {
        const A = node("a", "service", [2, 3]), B = node("b", "store", [2, 1]);
        const s = linkSegment(A, B);
        expect(toOutline(outline(B), s.x2, s.y2)).toBeGreaterThan(GAP * 0.4);
    });

    it("view box of a single node is finite and contains its outline", () => {
        const n = node("a", "service", [0, 0]), vb = viewBox([n]);
        expect(Object.values(vb).every(Number.isFinite)).toBe(true);
        for (const [x, y] of outline(n)) {
            expect(x).toBeGreaterThan(vb.x); expect(x).toBeLessThan(vb.x + vb.width);
            expect(y).toBeGreaterThan(vb.y); expect(y).toBeLessThan(vb.y + vb.height);
        }
    });
});
```

- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowGeometry.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `lib/flow/geometry.mjs`** with the Produces signatures. The ray/outline intersection in the mockup (`sil`, `exitT`, `seg`) is the algorithm.
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(flow): isometric geometry for lesson flow diagrams`

---

### Task 2: Timeline and scene

**Files:**
- Create: `lib/flow/timeline.mjs`
- Test: `__tests__/learning/flowTimeline.test.js`

**Interfaces:**
- Consumes: a flow `{ nodes, links, steps }` as in the spec's Authoring section; link id is `` `${from}-${to}` ``.
- Produces:
  - `buildTimeline(flow) -> { total, steps: [{ start, ms }], flow }`. Step length: `step.ms` if given, else `2300` when `send.lost`, `1900` when `send` and `effect`, `1700` when `send` only, `1800` when `add` or `connect`, `1500` otherwise. A step with `add` or `connect` is lengthened so it ends at least 300 ms after its last node has landed and its last arrow is drawn (the outbox flow's first step needs this). `buildTimeline` throws `unknown node "<id>"` / `unknown link "<id>"` for an id a step names that the flow does not have.
  - `stepAt(tl, t) -> index` (clamped).
  - `restTime(tl, i) -> ms`: the instant to show step `i` as a still. With an `effect`: the time its effect progress is `0.5`. Otherwise the step's end.
  - `sceneAt(tl, t) -> scene`, `t` clamped to `[0, tl.total]`:

```js
{
  step,                       // index
  nodes: { [id]: { enter, state, stateT, stateLabel } },   // enter 0..1 (0 = not there); state null|"recv"|"work"|"ok"|"err"; stateT 0..1
  links: { [id]: { drawn, removing, flow } },              // drawn 0..1; removing bool; flow null|{ kind, reverse }
  dot: null | { link, reverse, at, kind, lost },           // at 0..1 along the arrow
  resources: { [nodeId]: label },                          // label current at t
}
```

  - Rules: nodes in a step's `add` enter staggered 150 ms apart over 650 ms each; its `connect` links start after the nodes' stagger plus 300 ms, 90 ms apart, 650 ms each. `disconnect`: `removing` from step start, `drawn` falls to 0 between 600 and 1300 ms. `remove`: `enter` falls to 0 over 450 ms. `send`: `at` runs 0 to 1 over the first 60% of the step (40% when `lost`, and stops at `0.55`); `effect` runs over the rest (from 38% when `lost`). An `effect` with no `send` runs over the whole step. `resource` labels switch 300 ms into the step.

- [ ] **Step 1: Write the failing tests**

```js
import { describe, expect, it } from "vitest";
import { buildTimeline, restTime, sceneAt, stepAt } from "@/lib/flow/timeline.mjs";

const flow = {
    nodes: [{ id: "a", kind: "service", at: [0, 0] }, { id: "b", kind: "store", at: [2, 0], resource: { kind: "table", label: "t1" } }],
    links: [{ from: "a", to: "b", kind: "sql", label: "SQL", both: true }],
    steps: [
        { caption: "c0", add: ["a", "b"], connect: ["a-b"] },
        { caption: "c1", send: { from: "a", to: "b", kind: "req" }, effect: { node: "b", state: "ok", label: "COMMIT" } },
        { caption: "c2", send: { from: "b", to: "a", kind: "res" } },
        { caption: "c3", send: { from: "a", to: "b", kind: "evt", lost: true }, effect: { node: "a", state: "err", label: "down" } },
        { caption: "c4", disconnect: ["a-b"], resource: { b: "t1 + t2" } },
        { caption: "c5", remove: ["b"] },
    ],
};
const tl = buildTimeline(flow);
const start = (i) => tl.steps[i].start;

describe("flow timeline", () => {
    it("schedules steps by content", () => {
        expect(tl.steps.map((s) => s.ms)).toEqual([1800, 1900, 1700, 2300, 1500, 1500]);
        expect(tl.total).toBe(10700);
        expect(stepAt(tl, start(2) + 1)).toBe(2);
    });

    it("clamps time outside the run", () => {
        expect(sceneAt(tl, -500).step).toBe(0);
        expect(sceneAt(tl, 1e9).step).toBe(5);
        expect(stepAt(tl, 1e9)).toBe(5);
    });

    it("nothing is on stage at t = 0, everything added is by the end of step 0", () => {
        expect(sceneAt(tl, 0).nodes.a.enter).toBe(0);
        const s = sceneAt(tl, start(1));
        expect(s.nodes.a.enter).toBe(1); expect(s.nodes.b.enter).toBe(1); expect(s.links["a-b"].drawn).toBe(1);
    });

    it("a send moves the dot, then the target reacts", () => {
        const mid = sceneAt(tl, start(1) + 1900 * 0.3);
        expect(mid.dot).toMatchObject({ link: "a-b", reverse: false, kind: "req" });
        expect(mid.dot.at).toBeGreaterThan(0); expect(mid.dot.at).toBeLessThan(1);
        expect(mid.nodes.b.state).toBe(null);
        const late = sceneAt(tl, restTime(tl, 1));
        expect(late.nodes.b).toMatchObject({ state: "ok", stateLabel: "COMMIT" });
        expect(late.nodes.b.stateT).toBeCloseTo(0.5, 1);
    });

    it("a reverse send over a two-way link reports reverse", () => {
        expect(sceneAt(tl, start(2) + 300).dot).toMatchObject({ link: "a-b", reverse: true, kind: "res" });
    });

    it("a lost send stops before the target", () => {
        const s = sceneAt(tl, start(3) + 2300 * 0.39);
        expect(s.dot.lost).toBe(true); expect(s.dot.at).toBeLessThanOrEqual(0.55);
    });

    it("disconnect, resource change and remove", () => {
        expect(sceneAt(tl, start(4) + 100).links["a-b"]).toMatchObject({ removing: true });
        expect(sceneAt(tl, start(4) + 100).resources.b).toBe("t1");
        expect(sceneAt(tl, start(5)).links["a-b"].drawn).toBe(0);
        expect(sceneAt(tl, start(5)).resources.b).toBe("t1 + t2");
        expect(sceneAt(tl, tl.total).nodes.b.enter).toBe(0);
    });

    it("lengthens a step that adds more than fits in 1800 ms", () => {
        const many = { nodes: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: `n${i}`, kind: "service", at: [i * 2, 0] })), links: [], steps: [{ caption: "c", add: ["n0", "n1", "n2", "n3", "n4", "n5", "n6", "n7"] }] };
        // last node starts at 7 * 150, lands 650 later, plus 300 of rest
        expect(buildTimeline(many).total).toBe(7 * 150 + 650 + 300);
    });

    it("throws on an id the flow does not have", () => {
        expect(() => buildTimeline({ ...flow, steps: [{ caption: "c", add: ["zz"] }] })).toThrow('unknown node "zz"');
    });

    it("a caption-only step is valid", () => {
        const t2 = buildTimeline({ ...flow, steps: [{ caption: "only" }] });
        expect(t2.total).toBe(1500); expect(sceneAt(t2, 700).dot).toBe(null);
    });
});
```

- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowTimeline.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement `lib/flow/timeline.mjs`.** Precompute per node and link the times of enter / leave in `buildTimeline`; `sceneAt` is then arithmetic on `t` only (no accumulated state).
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(flow): step schedule and scene-at-time for flow diagrams`

---

### Task 3: Tag placement

**Files:**
- Create: `lib/flow/tags.mjs`
- Test: `__tests__/learning/flowTags.test.js` (synthetic fixtures only; the outbox checks live in `flowTagsOutbox.test.js`, created by Task 8)

**Interfaces:**
- Consumes: `project`, `outline`, `linkSegment` from Task 1.
- Produces:
  - `TAG_H = 20`, `MARGIN = 8`
  - `tagWidth(text) -> number`: `text.length * 6.5 + 30`.
  - `placeTags(flow) -> { resource: { [nodeId]: [cx, cy] }, link: { [linkId]: [cx, cy] }, unplaced: string[] }`
  - Resource tags (a node's `resource`, and an `actor`'s name) are placed first, sized for the **longest** label that node's resource ever has (its own label and every `steps[].resource[nodeId]`). Candidates: `y + H + 24, + 38, + 52, + 66` under the ground point.
  - Link tags next. Candidates, in order: for extra `0` then `10`; for position `0.5, 0.4, 0.6` of the segment; above the line then below. Offset from the line along its normal: `|nx| * w/2 + |ny| * TAG_H/2 + MARGIN + 3 + extra`.
  - A candidate is free when its box, grown by `MARGIN`, contains no sampled point of any link segment (25 samples each), and does not come within 4 px of any block's bounding box or any earlier tag. No free candidate: use the first, and push the tag's name (`link a-b` / `resource b`) to `unplaced`.

- [ ] **Step 1: Write the failing tests**

```js
import { describe, expect, it } from "vitest";
import { linkSegment } from "@/lib/flow/geometry.mjs";
import { MARGIN, TAG_H, placeTags, tagWidth } from "@/lib/flow/tags.mjs";

const box = ([cx, cy], w) => [cx - w / 2, cy - TAG_H / 2, cx + w / 2, cy + TAG_H / 2];
const byId = (flow) => Object.fromEntries(flow.nodes.map((n) => [n.id, n]));

function clearOfLines(flow, placed) {
    const nodes = byId(flow);
    const segs = flow.links.map((l) => linkSegment(nodes[l.from], nodes[l.to]));
    const boxes = [
        ...flow.links.map((l) => box(placed.link[`${l.from}-${l.to}`], tagWidth(l.label))),
        ...Object.entries(placed.resource).map(([id, c]) => box(c, tagWidth(nodes[id].resource?.label ?? nodes[id].label))),
    ];
    for (const [x1, y1, x2, y2] of boxes) for (const s of segs) for (let i = 0; i <= 100; i++) {
        const x = s.x1 + (s.x2 - s.x1) * i / 100, y = s.y1 + (s.y2 - s.y1) * i / 100;
        if (x > x1 - MARGIN + 1 && x < x2 + MARGIN - 1 && y > y1 - MARGIN + 1 && y < y2 + MARGIN - 1) return false;
    }
    return true;
}

describe("flow tag placement", () => {
    it("places every tag of the outbox flow clear of every arrow", () => {
        const placed = placeTags(outbox);
        expect(placed.unplaced).toEqual([]);
        expect(clearOfLines(outbox, placed)).toBe(true);
    });

    it("no two tags overlap", () => {
        const placed = placeTags(outbox), nodes = byId(outbox);
        const boxes = [
            ...outbox.links.map((l) => box(placed.link[`${l.from}-${l.to}`], tagWidth(l.label))),
            ...Object.entries(placed.resource).map(([id, c]) => box(c, tagWidth(nodes[id].resource?.label ?? nodes[id].label))),
        ];
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
            const [a, b] = [boxes[i], boxes[j]];
            expect(a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]).toBe(false);
        }
    });

    it("reports a tag that has no free spot", () => {
        // A 5 x 5 block of cells, every second one filled, and a 40-character tag on the middle link:
        // every candidate spot overlaps a block. If this fixture ever places, tighten the fixture, not the algorithm.
        const nodes = [];
        for (let gx = 0; gx <= 4; gx += 2) for (let gy = 0; gy <= 4; gy += 2) nodes.push({ id: `n${gx}${gy}`, kind: "service", label: "N", at: [gx, gy] });
        const flow = { nodes, links: [{ from: "n22", to: "n42", kind: "http", label: "x".repeat(40) }], steps: [{ caption: "c", add: nodes.map((n) => n.id), connect: ["n22-n42"] }] };
        expect(placeTags(flow).unplaced).toEqual(["link n22-n42"]);
    });
});
```

  The two tests that use `outbox` are written out here for Task 8, which creates the flow file and puts them in `__tests__/learning/flowTagsOutbox.test.js` with `import outbox from "@/content/courses/nodejs-high-performance/06-transactional-outbox/flows/outbox.mjs";` and the same helpers. In this task, `flowTags.test.js` holds the third test plus the same two checks ("clear of every arrow", "no two tags overlap") run on a synthetic flow: three nodes in a row at `[0, 2]`, `[2, 2]`, `[4, 2]` (`service`, `store` with a `table` resource, `queue` with a `topic` resource), links `a-b` (`sql`, both) and `b-c` (`event`). The file must not import `outbox.mjs`.

- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowTags.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement `lib/flow/tags.mjs`.**
- [ ] **Step 4: Run the same command.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(flow): collision-free tag placement`

---

### Task 4: Validation and translation

**Files:**
- Create: `lib/flow/validate.mjs`
- Test: `__tests__/learning/flowValidate.test.js`

**Interfaces:**
- Consumes: `placeTags` from Task 3.
- Produces:
  - `NODE_KINDS = ["service", "store", "queue", "actor"]`, `LINK_KINDS = ["http", "sql", "event", "job"]`, `RESOURCE_KINDS = ["table", "topic"]`, `SEND_KINDS = ["req", "res", "evt"]`, `STATES = ["recv", "work", "ok", "err"]`, `ICONS = ["globe", "repeat", "wallet", "server", "cpu", "mail", "lock", "clock", "search"]`
  - `validateFlow(flow, name) -> flow`. Throws `Error` whose message starts with `` `flow "${name}": ` ``. Checks, in this order, each with the message fragment shown:
    1. unknown node / link / resource / send kind, state or icon: `unknown <what> "<value>"`
    2. duplicate node id; two nodes on one cell: `nodes "a" and "b" share cell 2,1`
    3. node label longer than 18 characters: `label "<label>" is longer than 18 characters`
    4. link endpoint not a node; duplicate link id; an arrow shorter than 40 px between its two ends (`link "a-b" has no room for an arrow`, measured with `linkSegment` along the from-to direction, so blocks in adjacent cells are rejected)
    5. step with no caption: `step 3 has no caption`
    6. step references an unknown node or link id: `step 3: unknown link "a-c"`
    7. walking the steps in order with the set of present nodes and connected links: `send` or `effect` on a node not yet added (`step 2: node "b" is not on stage`); `send` between nodes with no connected link (`step 2: no connected link between "a" and "b"`); `send` against a link that is not `both` (`step 2: link "a-b" is one-way`)
    8. `placeTags(flow).unplaced` not empty: `no free spot for link a-b`
  - `translateFlow(flow, text, locale, name) -> flow`: deep copy with strings replaced. Keys of `text`: `title`, `` `nodes.${id}` ``, `` `resources.${nodeId}` ``, `` `links.${linkId}` ``, `` `steps.${i}.caption` ``, `` `steps.${i}.effect` ``, `` `steps.${i}.resource.${nodeId}` ``. A learner-visible string with no key throws `` `flow "${name}" (${locale}): no translation for "${key}"` `` unless its **English value** is listed in `flow.keep`. A key in `text` that matches nothing throws `unknown key "<key>"`.

- [ ] **Step 1: Write the failing tests**

```js
import { describe, expect, it } from "vitest";
import { translateFlow, validateFlow } from "@/lib/flow/validate.mjs";

const base = () => ({
    title: "T", keep: ["SQL"],
    nodes: [{ id: "a", kind: "service", label: "API", icon: "globe", at: [0, 2] }, { id: "b", kind: "store", label: "DB", at: [2, 2], resource: { kind: "table", label: "rows" } }, { id: "c", kind: "queue", label: "Q", at: [4, 2] }],
    links: [{ from: "a", to: "b", kind: "sql", label: "SQL", both: true }, { from: "b", to: "c", kind: "event", label: "publish" }],
    steps: [
        { caption: "start", add: ["a", "b", "c"], connect: ["a-b", "b-c"] },
        { caption: "write", send: { from: "a", to: "b", kind: "req" }, effect: { node: "b", state: "ok", label: "saved" } },
    ],
});
const bad = (edit) => { const f = base(); edit(f); return () => validateFlow(f, "x"); };

describe("validateFlow", () => {
    it("accepts a valid flow", () => expect(validateFlow(base(), "x").nodes).toHaveLength(3));
    it("rejects an unknown kind", () => expect(bad((f) => { f.nodes[0].kind = "blob"; })).toThrow('flow "x": unknown node kind "blob"'));
    it("rejects an unknown icon", () => expect(bad((f) => { f.nodes[0].icon = "nope"; })).toThrow('unknown icon "nope"'));
    it("rejects two nodes on one cell", () => expect(bad((f) => { f.nodes[1].at = [0, 2]; })).toThrow('nodes "a" and "b" share cell 0,2'));
    it("rejects a label that will not fit the block", () => expect(bad((f) => { f.nodes[0].label = "x".repeat(19); })).toThrow("is longer than 18 characters"));
    it("rejects blocks too close for an arrow", () => expect(bad((f) => { f.nodes[1].at = [1, 2]; })).toThrow('link "a-b" has no room for an arrow'));
    it("rejects a step without a caption", () => expect(bad((f) => { f.steps[1].caption = ""; })).toThrow("step 1 has no caption"));
    it("rejects an unknown link id", () => expect(bad((f) => { f.steps[0].connect = ["a-c"]; })).toThrow('step 0: unknown link "a-c"'));
    it("rejects a send to a node not on stage", () => expect(bad((f) => { f.steps[0].add = ["a", "c"]; f.steps[0].connect = []; })).toThrow('step 1: node "b" is not on stage'));
    it("rejects a send with no connected link", () => expect(bad((f) => { f.steps[0].connect = ["b-c"]; })).toThrow('step 1: no connected link between "a" and "b"'));
    it("rejects a send against a one-way link", () => expect(bad((f) => { f.steps[1].send = { from: "c", to: "b", kind: "res" }; })).toThrow('step 1: link "b-c" is one-way'));
    it("allows a reverse send over a two-way link", () => expect(bad((f) => { f.steps[1].send = { from: "b", to: "a", kind: "res" }; f.steps[1].effect = undefined; })).not.toThrow());
});

describe("translateFlow", () => {
    const text = { title: "Tiêu đề", "nodes.a": "API", "nodes.b": "CSDL", "nodes.c": "Hàng đợi", "resources.b": "dòng", "links.b-c": "phát", "steps.0.caption": "bắt đầu", "steps.1.caption": "ghi", "steps.1.effect": "đã lưu" };
    it("replaces every learner-visible string and leaves structure alone", () => {
        const vi = translateFlow(base(), text, "vi", "x");
        expect(vi.nodes[1]).toMatchObject({ id: "b", label: "CSDL", at: [2, 2], resource: { kind: "table", label: "dòng" } });
        expect(vi.links[0].label).toBe("SQL"); // kept
        expect(vi.steps[1]).toMatchObject({ caption: "ghi", effect: { node: "b", state: "ok", label: "đã lưu" } });
    });
    it("does not mutate the source flow", () => { const f = base(); translateFlow(f, text, "vi", "x"); expect(f.nodes[1].label).toBe("DB"); });
    it("throws on a missing translation", () => { const { "steps.1.effect": _, ...rest } = text; expect(() => translateFlow(base(), rest, "vi", "x")).toThrow('no translation for "steps.1.effect"'); });
    it("throws on a key that matches nothing", () => expect(() => translateFlow(base(), { ...text, "nodes.zz": "?" }, "vi", "x")).toThrow('unknown key "nodes.zz"'));
});
```

- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowValidate.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement `lib/flow/validate.mjs`.**
- [ ] **Step 4: Run the test.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(flow): validate and translate flow definitions`

---

### Task 5: `flow` helper in the lesson build

**Files:**
- Modify: `content/tools/build-lesson.mjs` (helpers object around line 62; `render` around line 87; header comment)
- Test: `__tests__/content/buildLessonFlow.test.js`

**Interfaces:**
- Consumes: `validateFlow(flow, name)`, `translateFlow(flow, text, locale, name)` from Task 4.
- Produces:
  - Lesson helper `flow(name, { alt, caption, poster, text })`.
  - Block: `{ _type: "flowDiagram", _key, name, alt, caption?, poster?: { url, width, height }, title, nodes, links, steps }`. `keep` is not emitted.
  - `poster` is an image name looked up in the same manifest as `image(...)`; unknown name throws the same error `image(...)` throws.
  - `alt` is required: `flow "<name>": alt is required`.
  - Missing file: `flow "<name>": flows/<name>.mjs not found in <lessonDir>`.
  - `text` given without `--locale` throws; `--locale` build of a flow without `text` throws `flow "<name>" (vi): text is required`.
  - Before importing the lesson source, the build imports every `flows/*.mjs` in the lesson folder into a `Map` (helpers stay synchronous).

- [ ] **Step 1: Write the failing tests** (same temp-folder style as `__tests__/content/buildLessonTarget.test.js`: `execFileSync(process.execPath, [script, dir, ...flags])`)

```js
// lesson({ flows, source, vi, assets }) writes lesson.source.mjs, optional lesson.vi.mjs, challenges.json, flows/<name>.mjs
const FLOW = `export default { title: "T", keep: ["SQL"],
  nodes: [{ id: "a", kind: "service", label: "API", at: [0, 2] }, { id: "b", kind: "store", label: "DB", at: [2, 2] }],
  links: [{ from: "a", to: "b", kind: "sql", label: "SQL", both: true }],
  steps: [{ caption: "start", add: ["a", "b"], connect: ["a-b"] }, { caption: "write", send: { from: "a", to: "b", kind: "req" } }] };`;

it("emits a flowDiagram block with the flow data and the poster", () => {
    const dir = lesson({ flows: { f: FLOW }, assets: { images: { d: entry("https://res.cloudinary.com/d.png") } },
        source: `export default ({ flow }) => ({ _id: "l1", title: "T", content: [flow("f", { alt: "A", caption: "C", poster: "d" })] });` });
    build(dir);
    const block = read(dir, "lesson.sanity.json").content[0];
    expect(block).toMatchObject({ _type: "flowDiagram", name: "f", alt: "A", caption: "C", title: "T", poster: { url: "https://res.cloudinary.com/d.png", width: 10, height: 20 } });
    expect(block.nodes).toHaveLength(2); expect(block.steps[1].send.kind).toBe("req"); expect(block.keep).toBeUndefined();
    expect(block._key).toMatch(/^[0-9a-f]{12}$/);
});
it("fails on a missing flow file", () => expect(() => build(lesson({ flows: {}, source: SRC("nope") }))).toThrow(/flows\/nope\.mjs not found/));
it("fails when alt is missing", () => expect(() => build(lesson({ flows: { f: FLOW }, source: `export default ({ flow }) => ({ _id: "l1", title: "T", content: [flow("f", {})] });` }))).toThrow(/alt is required/));
it("fails on an invalid flow", () => expect(() => build(lesson({ flows: { f: FLOW.replace('kind: "store"', 'kind: "blob"') }, source: SRC("f") }))).toThrow(/unknown node kind "blob"/));
it("--locale vi merges the text map", () => {
    const dir = lesson({ flows: { f: FLOW }, source: SRC("f"),
        vi: `export default ({ flow }) => ({ title: "T", content: [flow("f", { alt: "A", text: { title: "Tiêu đề", "nodes.a": "API", "nodes.b": "CSDL", "steps.0.caption": "bắt đầu", "steps.1.caption": "ghi" } })] });` });
    build(dir, "--locale", "vi");
    const block = read(dir, "lesson.sanity.vi.json").content[0];
    expect(block.title).toBe("Tiêu đề"); expect(block.nodes[1].label).toBe("CSDL"); expect(block.links[0].label).toBe("SQL");
});
it("--locale vi fails without a text map", () => {
    const dir = lesson({ flows: { f: FLOW }, source: SRC("f"), vi: `export default ({ flow }) => ({ title: "T", content: [flow("f", { alt: "A" })] });` });
    expect(() => build(dir, "--locale", "vi")).toThrow(/text is required/);
});
```

  `SRC(name)` is `` `export default ({ flow }) => ({ _id: "l1", title: "T", content: [flow("${name}", { alt: "A" })] });` ``.

- [ ] **Step 2: Run** `npx vitest run __tests__/content/buildLessonFlow.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** Note the locale build renders `lesson.source.mjs` too (line 100): the helper must know which file it is rendering, so pass the active locale into `render` rather than reading the CLI flag inside the helper.
- [ ] **Step 4: Run** `npx vitest run __tests__/content`. Expected: PASS, including the existing build-lesson tests.
- [ ] **Step 5: Commit** `feat(content): flow() lesson helper builds flowDiagram blocks`

---

### Task 6: Styles and the contrast test

**Files:**
- Create: `styles/learning/flow.css`
- Test: `__tests__/learning/flowContrast.test.js`

**Interfaces:**
- Produces CSS variables, declared on `.flow_figure` and overridden under `.dark .flow_figure`. These two variable blocks are the first `.flow_figure {` and the first `.dark .flow_figure {` rules in the file (the contrast test reads the first match):

| Variable | Light | Dark |
|---|---|---|
| `--flow-ink` | `#2A2536` | `#DCD6EA` |
| `--flow-accent` | `var(--primary)` | `var(--ring)` |
| `--flow-face-top` / `-left` / `-right` | `16%` / `30%` / `44%` | `28%` / `36%` / `44%` |
| `--flow-tag-mix` | `13%` | `24%` |
| `--flow-on-state` | `#FFFFFF` | `#100E15` |
| `--flow-shadow` | `#2A2536` | `#000000` |

- Produces class names used by Task 7: `flow_figure`, `flow_bar`, `flow_scroller`, `flow_svg`, `flow_caption`, `flow_steps`, `flow_legend`, `flow_face_top|left|right`, `flow_kind_service|store|queue|actor`, `flow_tag`, `flow_tag_http|sql|event|job|actor`, `flow_tag_sq`, `flow_edge`, `flow_edge_removing`, `flow_badge`.
- Kind colours: service `var(--flow-accent)`, store `var(--success)`, queue `var(--warning)`, actor `var(--muted-foreground)`. Tag colours: http accent, sql `--success`, event `--warning`, job `--info`, actor `--muted-foreground`. Faces: `color-mix(in srgb, <kind colour> var(--flow-face-*), var(--card))`. Tag fill: `color-mix(in srgb, <tag colour> var(--flow-tag-mix), var(--card))`, border and marker the tag colour, text `var(--foreground)`.
- `.flow_scroller { overflow-x: auto }`, `.flow_svg { min-width: 640px }`.

- [ ] **Step 1: Write the failing test.** It parses the two CSS files, so it measures what the browser uses.

```js
import fs from "node:fs";
import { describe, expect, it } from "vitest";

// First `selector { ... }` block's custom properties. Values that are var(--x) are resolved in the same theme.
function vars(css, selector) {
    const at = css.indexOf(`${selector} {`), body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
    return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}
const globals = fs.readFileSync("app/globals.css", "utf8"), flow = fs.readFileSync("styles/learning/flow.css", "utf8");
const themes = {
    light: { ...vars(globals, ":root"), ...vars(flow, ".flow_figure") },
    dark: { ...vars(globals, ":root"), ...vars(globals, ".dark"), ...vars(flow, ".flow_figure"), ...vars(flow, ".dark .flow_figure") },
};
const resolve = (t, v) => { while (/^var\(/.test(v)) v = t[v.slice(4, -1).trim()]; return v; };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (c, pct, base) => c.map((v, i) => v * pct + base[i] * (1 - pct));

describe.each(Object.entries(themes))("flow contrast, %s", (_, t) => {
    const c = (name) => rgb(resolve(t, t[name])), pct = (name) => parseFloat(t[name]) / 100;
    const card = c("--card"), fg = c("--foreground");
    it.each(["--flow-accent", "--success", "--warning", "--muted-foreground"])("label on every face of a %s block is at least 4.5", (kind) => {
        for (const face of ["--flow-face-top", "--flow-face-left", "--flow-face-right"]) expect(ratio(fg, mix(c(kind), pct(face), card))).toBeGreaterThanOrEqual(4.5);
    });
    it.each(["--flow-accent", "--success", "--warning", "--info", "--muted-foreground"])("%s tag: text at least 4.5, border at least 3", (tag) => {
        expect(ratio(fg, mix(c(tag), pct("--flow-tag-mix"), card))).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c(tag), card)).toBeGreaterThanOrEqual(3);
    });
    it.each(["--flow-accent", "--success", "--destructive"])("badge text on %s is at least 4.5", (state) => expect(ratio(c("--flow-on-state"), c(state))).toBeGreaterThanOrEqual(4.5));
    it("lines and outlines are at least 3 on the card", () => expect(ratio(c("--flow-ink"), card)).toBeGreaterThanOrEqual(3));
    it.each(["--flow-accent", "--success", "--warning", "--destructive"])("%s dot is at least 3 on the card", (dot) => expect(ratio(c(dot), card)).toBeGreaterThanOrEqual(3));
});
```

- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowContrast.test.js`. Expected: FAIL, `flow.css` not found.
- [ ] **Step 3: Write `styles/learning/flow.css`** with the variables and classes above. If `app/globals.css` declares `:root` or `.dark` in a form the parser misses (`:root,` lists, nested layers), fix the test's `vars`, not the theme file.
- [ ] **Step 4: Run the test.** Expected: PASS in both themes. The lowest dark ratio should be about 4.83 (queue, right face). If any pair fails, change the flow variable, not the minimum.
- [ ] **Step 5: Commit** `feat(flow): flow diagram styles with measured contrast`

---

### Task 7: Component, renderer and labels

**Files:**
- Modify: `package.json` (add `motion`)
- Create: `components/learning/flow/flowBlock.jsx`, `components/learning/flow/flowDiagram.jsx`, `components/learning/flow/flowScene.jsx`
- Modify: `components/ui/portableTextRenderer.jsx` (types map near line 209)
- Modify: `messages/en/shell.json`, `messages/vi/shell.json` (`portableText`)
- Test: `__tests__/learning/flowDiagram.test.jsx`, `__tests__/ui/portableTextFlow.test.jsx`

**Interfaces:**
- Consumes: Tasks 1 to 3 modules, Task 6 classes, a `flowDiagram` block (Task 5 shape).
- Produces:
  - `FlowBlock({ value, fallback })`: default export of `flowBlock.jsx`. While the chunk loads it shows `fallback`, or with no poster an empty box whose `aspect-ratio` is `viewBox(value.nodes)` width / height (`lib/flow/geometry.mjs` is small and may be imported here). Loads `flowDiagram.jsx` with `next/dynamic` (`ssr: false`, `loading: () => fallback`). Wraps it in an error boundary that renders `fallback`. Renders `fallback` straight away when `value.nodes` or `value.steps` is not a non-empty array.
  - `FlowDiagram({ value })`: default export of `flowDiagram.jsx`.
  - `FlowScene({ flow, scene, tags, lift })`: default export of `flowScene.jsx`; `lift` 0..1 is the replay lift-off.
  - Renderer: `flowDiagram: ({ value }) => <FlowBlock value={value} fallback={value?.poster ? <MediaImage value={{ ...value.poster, alt: value.alt, caption: value.caption }} /> : null} />`.
  - Message keys in `shell.portableText`:

| Key | en | vi |
|---|---|---|
| `flowPlay` | Play | Phát |
| `flowPause` | Pause | Tạm dừng |
| `flowReplay` | Replay | Phát lại |
| `flowPrev` | Previous step | Bước trước |
| `flowNext` | Next step | Bước sau |
| `flowStep` | Step {n} of {total} | Bước {n} / {total} |
| `flowSteps` | Steps | Các bước |

**Behaviour to build** (spec sections Playback, Reduced motion and access, Small screens):
- Figure: header (`value.title`, four buttons), scroller with `<svg role="img" aria-label={value.alt}>`, current step number and caption, one progress segment per step, legend, `<figcaption>` when `value.caption`. All captions also sit in an `<ol aria-label={t("flowSteps")}>` with `aria-current="step"` on the current one; the current caption's container is `aria-live="polite"` only after the learner pressed Previous or Next.
- Clock: one `motion` value in ms. Play animates it linearly to `tl.total`. The scene is `sceneAt(tl, value)`.
- Starts once when half the figure is in view (`useInView`, `amount: 0.5`, `once: true`). Pauses when out of view or when `document.hidden`. Never loops.
- Replay: lift from 0 to 1 over 450 ms, then time 0, lift 0, play.
- Previous / Next: jump to that step's `start` and play. With reduced motion: jump to `restTime(tl, i)`, no play, and Play / Replay are not rendered.
- With reduced motion the first render shows `restTime(tl, 0)`.
- Icons: `react-icons/lu` through a table keyed by the `ICONS` names of Task 4; a node without `icon` gets none.

- [ ] **Step 1: Read the UI checklist below** (written by the controller with `ui-consistency:finding-patterns`), then `components/ui/codeBlock.jsx` and the Media / Code blocks sections of `styles/learning/[id]/lesson.css`. Build against the checklist.

**UI checklist (lesson-body blocks).** Family: the four blocks the lesson renderer draws — `CodeBlock`, `MediaImage`, `Callout`, `VideoEmbed`; reference: `CodeBlock`, the only one with a header and buttons (level 7, chosen: most recently changed block with controls). Every line says what settled it.

1. **Holder** — `<figure className="flow_figure">`, inside `.lesson-prose`. Outer frame like `.code_block` / `.lesson_video_container`: `1px solid var(--border)`, `border-radius: var(--radius)`, `overflow: hidden`; surface `var(--card)` (not the editor's dark surface: the diagram uses the site theme). *Settled: family, 3 of 4 framed blocks use border + `--radius` + `overflow: hidden`.*
2. **Header bar** — same box as `.code_block_header`: flex, `justify-content: space-between`, `gap: 0.75rem`, `min-height: 2.25rem`, `padding: 0 0.5rem 0 0.75rem`, `border-bottom: 1px solid var(--border)`, background `var(--muted)`. Title: `0.75rem`, `font-weight: 600`, `var(--foreground)`, ellipsis on overflow; a `<span>`, not a heading (the code block's file name is a span; a figure title is not a document section). *Settled: reference, level 3-equivalent for the role.*
3. **Controls** — native `<button type="button">`, icon only, `1.75rem` square, `border-radius: calc(var(--radius) - 0.125rem)`, `cursor: pointer`, hover background `var(--accent)`; `aria-label` and `title` both from `shell.portableText`; icons from `react-icons/lu` at `fontSize={14}` (`LuPlay`, `LuPause`, `LuRotateCcw`, `LuChevronLeft`, `LuChevronRight`). Disabled: `opacity: 0.4; cursor: default`, no hover. *Settled: reference `.copy_code_button`; the lesson blocks use no shared Button component (0 of 4).*
4. **Focus** — every button and the scroller show `outline: 0.125rem solid var(--ring); outline-offset: -0.125rem` on `:focus-visible`. *Settled: reference `.code_content_wrapper:focus-visible`, with the theme ring instead of the editor accent.*
5. **Scroller** — `<div className="flow_scroller" tabIndex={0} role="group" aria-label={alt}>` with `overflow-x: auto`; the SVG inside has `min-width: 640px`. `role="group"`, not `region`, as the code block's comment explains. *Settled: reference.*
6. **Picture** — `<svg role="img" aria-label={alt}>` with the `viewBox` from `lib/flow/geometry.mjs`, `width: 100%`, `height: auto`. *Settled: spec.*
7. **Caption row** — under the picture, `padding: 0.625rem 0.75rem`, `border-top: 1px solid var(--border)`: step number in a `1.625rem` circle (`var(--flow-accent)` fill, `var(--flow-on-state)` text, `0.8125rem`), caption text at the lesson's body size. The ordered list of all captions is visually hidden (`sr-only`, Tailwind's class, already used in the project) except the current item, which is the visible caption. *Settled: spec, with the project's `sr-only`.*
8. **Progress** — one segment per step, `height: 4px`, `border-radius: 2px`, `gap: 4px`, `var(--border)` off / `var(--flow-accent)` on, `aria-hidden="true"` (the "Step n of total" text carries it). *Settled: spec.*
9. **Legend and figcaption** — legend `0.75rem`, `var(--muted-foreground)`. `<figcaption>` reuses `.lesson_image_caption` (muted, `0.8125rem`, centred), placed outside the frame, below it, as `MediaImage` does. *Settled: family, `MediaImage`.*
10. **Words** — every visible string and label through `useTranslations("shell.portableText")`, keys in the plan's table. New copy for a person to read: "Previous step", "Next step", "Step {n} of {total}", "Steps", and the Vietnamese ones. *Settled: family (all blocks use `shell.portableText` / `shell.codeBlock`).*
11. **Motion** — the global rule in `app/globals.css` (`@media (prefers-reduced-motion: reduce)`) cuts CSS animation and transition to 0.01 ms but does not stop JS-driven motion: the component must check `useReducedMotion()` itself. CSS transitions in `flow.css` are fine; the global rule covers them. *Settled: project.*
12. **Stylesheet place** — `styles/learning/flow.css`, imported by `flowDiagram.jsx`, snake_case class names like `lesson.css`, rules scoped under `.flow_figure`. Disagrees with the family (block styles live in `lesson.css` under `.lesson-prose`): settled by the spec's constraint that a lesson without a flow downloads nothing new — level 2 (spec) over level 5 (family convention).

Values: colours only through the theme tokens and the `--flow-*` variables of Task 6; spacing in rem on the 0.125rem steps `lesson.css` uses; no literal hex in the component.
- [ ] **Step 2: Install** `npm install motion`. Check its `peerDependencies` accept React 19; if they do not, stop and report.
- [ ] **Step 3: Write the failing tests**

`__tests__/learning/flowDiagram.test.jsx` (jsdom; wrap in `NextIntlClientProvider` with `messages/en/shell.json`, the way `__tests__/i18n/*.test.jsx` do):

```jsx
// @vitest-environment jsdom
// before importing the component:
window.matchMedia = (q) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };

const value = { _type: "flowDiagram", name: "f", alt: "Two blocks", title: "T",
    nodes: [{ id: "a", kind: "service", label: "API", at: [0, 2] }, { id: "b", kind: "store", label: "DB", at: [2, 2], resource: { kind: "table", label: "rows" } }],
    links: [{ from: "a", to: "b", kind: "sql", label: "SQL", both: true }],
    steps: [{ caption: "First", add: ["a", "b"], connect: ["a-b"] }, { caption: "Second", send: { from: "a", to: "b", kind: "req" }, effect: { node: "b", state: "ok", label: "saved" } }] };

it("draws an image named by alt, with every caption in a list", () => {
    renderFlow(value);
    expect(screen.getByRole("img", { name: "Two blocks" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["First", "Second"]);
});
it("with reduced motion shows no Play or Replay, and Next moves one step", async () => {
    renderFlow(value);
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Replay" })).toBeNull();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Steps" }).querySelector('[aria-current="step"]').textContent).toBe("Second");
    expect(screen.getByText(/saved/)).toBeTruthy();          // the state badge is words, not colour
});
it("Previous is disabled on the first step and Next on the last", async () => {
    renderFlow(value);
    expect(screen.getByRole("button", { name: "Previous step" }).disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByRole("button", { name: "Next step" }).disabled).toBe(true);
});
it("draws a single node with no links", () => {
    renderFlow({ ...value, nodes: [value.nodes[0]], links: [], steps: [{ caption: "Only", add: ["a"] }] });
    expect(screen.getByRole("img").getAttribute("viewBox")).not.toMatch(/NaN|Infinity/);
});
```

`__tests__/ui/portableTextFlow.test.jsx` (jsdom, same stubs; `vi.stubEnv("NEXT_PUBLIC_MEDIA_ORIGINS", "https://res.cloudinary.com")` before importing the renderer, as `portableTextMedia.test.jsx` does):

```jsx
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
```

- [ ] **Step 4: Run** `npx vitest run __tests__/learning/flowDiagram.test.jsx __tests__/ui/portableTextFlow.test.jsx`. Expected: FAIL.
- [ ] **Step 5: Implement the three components, the renderer entry and the message keys.** `flowDiagram.jsx` imports `@/styles/learning/flow.css`. The mockup's drawing code (`rpoly`, block faces, `head`, `drawEdge`, tag markup, status badge) is the reference for `flowScene.jsx`; timing comes from `sceneAt`, not from the mockup's `tick`.
- [ ] **Step 6: Run** `npx vitest run __tests__/learning __tests__/ui __tests__/i18n`. Expected: PASS (the i18n suites check that en and vi have the same keys).
- [ ] **Step 7: Run** `npx eslint components/learning/flow lib/flow components/ui/portableTextRenderer.jsx`. Expected: no problems.
- [ ] **Step 8: Check the lesson bundle.** `npm run build`, then confirm `motion` is in a chunk separate from the lesson page's own chunk (search `.next/static/chunks` for a string unique to `motion`, and for `flow_figure`). Record the added gzip size of the flow chunk in the commit message.
- [ ] **Step 9: Commit** `feat(learning): animated flow diagram block in lessons`

---

### Task 8: The outbox flow, in English and Vietnamese

**Files:**
- Create: `content/courses/nodejs-high-performance/06-transactional-outbox/flows/outbox.mjs`
- Create: `__tests__/learning/flowTagsOutbox.test.js` (the two outbox tests written out in Task 3, with that file's helpers)
- Modify: `content/courses/nodejs-high-performance/06-transactional-outbox/lesson.source.mjs` (line 80, the `image("outbox-relay-consumer", ...)` call, and the helper list on line 3)
- Modify: `content/courses/nodejs-high-performance/06-transactional-outbox/lesson.vi.mjs` (line 77, and line 3)
- Modify: `content/README.md` (Layout block and the helper list: `flows/*.mjs`, `flow`)

**Interfaces:**
- Consumes: `flow(name, { alt, caption, poster, text })` from Task 5.

- [ ] **Step 1: Write `flows/outbox.mjs`**

```js
export default {
    title: "From dual write to outbox",
    keep: ["HTTPS", "SQL", "publish", "poll", "consume", "PostgreSQL", "Kafka", "Relay", "Top-up API", "Wallet consumer", "topups", "wallets", "wallet-events", "topups + outbox", "COMMIT", "200 OK"],
    nodes: [
        { id: "client", kind: "actor", label: "Customer", at: [0, 3] },
        { id: "db1", kind: "store", label: "PostgreSQL", at: [2, 1], resource: { kind: "table", label: "topups" } },
        { id: "api", kind: "service", label: "Top-up API", icon: "globe", at: [2, 3] },
        { id: "relay", kind: "service", label: "Relay", icon: "repeat", at: [4, 1] },
        { id: "kafka", kind: "queue", label: "Kafka", at: [4, 3], resource: { kind: "topic", label: "wallet-events" } },
        { id: "db2", kind: "store", label: "PostgreSQL", at: [6, 1], resource: { kind: "table", label: "wallets" } },
        { id: "consumer", kind: "service", label: "Wallet consumer", icon: "wallet", at: [6, 3] },
    ],
    links: [
        { from: "client", to: "api", kind: "http", label: "HTTPS", both: true },
        { from: "api", to: "db1", kind: "sql", label: "SQL", both: true },
        { from: "api", to: "kafka", kind: "event", label: "publish" },
        { from: "db1", to: "relay", kind: "job", label: "poll" },
        { from: "relay", to: "kafka", kind: "event", label: "publish" },
        { from: "kafka", to: "consumer", kind: "event", label: "consume" },
        { from: "consumer", to: "db2", kind: "sql", label: "SQL", both: true },
    ],
    steps: [
        { caption: "The first design: the API writes to PostgreSQL, then publishes the event to Kafka itself.",
          add: ["client", "api", "db1", "kafka", "consumer", "db2"], connect: ["client-api", "api-db1", "api-kafka", "kafka-consumer", "consumer-db2"] },
        { caption: "A customer tops up 200,000 VND.", send: { from: "client", to: "api", kind: "req" }, effect: { node: "api", state: "recv", label: "request in" } },
        { caption: "The API validates the top-up.", effect: { node: "api", state: "work", label: "working" } },
        { caption: "The API inserts the top-up and commits.", send: { from: "api", to: "db1", kind: "req" }, effect: { node: "db1", state: "ok", label: "COMMIT" } },
        { caption: "A deploy restarts the service between COMMIT and publish. The event is lost: the customer paid and the wallet is never credited.",
          send: { from: "api", to: "kafka", kind: "evt", lost: true }, effect: { node: "api", state: "err", label: "service restarted" } },
        { caption: "The fix: the API no longer writes to Kafka.", disconnect: ["api-kafka"] },
        { caption: "Add an outbox table in the same database, and a relay that reads it.",
          add: ["relay"], connect: ["db1-relay", "relay-kafka"], resource: { db1: "topups + outbox" } },
        { caption: "The customer tops up again.", send: { from: "client", to: "api", kind: "req" }, effect: { node: "api", state: "recv", label: "request in" } },
        { caption: "One transaction: INSERT into topups and INSERT into outbox. Both rows commit or neither does.",
          send: { from: "api", to: "db1", kind: "req" }, effect: { node: "db1", state: "ok", label: "both rows committed" } },
        { caption: "The API answers the customer. Kafka is not involved yet.", send: { from: "api", to: "client", kind: "res" }, effect: { node: "client", state: "ok", label: "200 OK" } },
        { caption: "The relay runs on a timer and asks the database for unpublished rows.", effect: { node: "relay", state: "work", label: "polling outbox" } },
        { caption: "The relay receives the outbox row.", send: { from: "db1", to: "relay", kind: "evt" }, effect: { node: "relay", state: "recv", label: "1 outbox row" } },
        { caption: "The relay publishes WalletCredited, keyed by walletId.", send: { from: "relay", to: "kafka", kind: "evt" }, effect: { node: "kafka", state: "ok", label: "queued" } },
        { caption: "The wallet consumer receives the event.", send: { from: "kafka", to: "consumer", kind: "evt" }, effect: { node: "consumer", state: "work", label: "working" } },
        { caption: "The consumer credits the wallet. Whenever a service dies, the event is still in the outbox.",
          send: { from: "consumer", to: "db2", kind: "req" }, effect: { node: "db2", state: "ok", label: "wallet +200,000" } },
    ],
};
```

- [ ] **Step 2: Replace the image in `lesson.source.mjs`** with `flow("outbox", { alt: <the existing alt>, caption: <the existing caption>, poster: "outbox-relay-consumer" })`, and add `flow` to the destructured helpers.
- [ ] **Step 3: Replace the image in `lesson.vi.mjs`** the same way, keeping its Vietnamese `alt` and `caption`, with this `text`:

```js
text: {
    title: "Từ dual write tới outbox",
    "nodes.client": "Khách hàng",
    "steps.0.caption": "Thiết kế ban đầu: API ghi vào PostgreSQL, rồi tự publish event sang Kafka.",
    "steps.1.caption": "Một khách hàng nạp 200.000đ.", "steps.1.effect": "nhận request",
    "steps.2.caption": "API kiểm tra lần nạp tiền.", "steps.2.effect": "đang xử lý",
    "steps.3.caption": "API insert lần nạp tiền và commit.",
    "steps.4.caption": "Một lần deploy khởi động lại service giữa COMMIT và publish. Event bị mất: khách đã trả tiền mà ví không bao giờ được cộng.", "steps.4.effect": "service bị restart",
    "steps.5.caption": "Cách sửa: API không còn ghi vào Kafka.",
    "steps.6.caption": "Thêm bảng outbox trong cùng database, và một relay đọc bảng đó.",
    "steps.7.caption": "Khách hàng nạp tiền lần nữa.", "steps.7.effect": "nhận request",
    "steps.8.caption": "Một transaction: INSERT vào topups và INSERT vào outbox. Cả hai hàng cùng commit hoặc cùng không.", "steps.8.effect": "commit cả hai hàng",
    "steps.9.caption": "API trả lời khách hàng. Kafka chưa tham gia.",
    "steps.10.caption": "Relay chạy theo timer và hỏi database các hàng chưa publish.", "steps.10.effect": "đang poll outbox",
    "steps.11.caption": "Relay nhận hàng outbox.", "steps.11.effect": "1 hàng outbox",
    "steps.12.caption": "Relay publish WalletCredited, key là walletId.", "steps.12.effect": "đã vào hàng đợi",
    "steps.13.caption": "Wallet consumer nhận event.", "steps.13.effect": "đang xử lý",
    "steps.14.caption": "Consumer cộng tiền vào ví. Service chết lúc nào thì event vẫn còn trong outbox.", "steps.14.effect": "ví +200.000",
},
```

  Terms follow `messages/GLOSSARY.md` and the wording already used in this `lesson.vi.mjs` (`hàng`, `publish`, `commit` stay as the lesson has them).

- [ ] **Step 4: Build both languages and both targets**

```bash
node content/tools/build-lesson.mjs content/courses/nodejs-high-performance/06-transactional-outbox
node content/tools/build-lesson.mjs content/courses/nodejs-high-performance/06-transactional-outbox --locale vi
node content/tools/build-lesson.mjs content/courses/nodejs-high-performance/06-transactional-outbox --target payload
node content/tools/build-lesson.mjs content/courses/nodejs-high-performance/06-transactional-outbox --target payload --locale vi
```

  Expected: four `wrote ...` lines, no error. A `no free spot for ...` or `no translation for ...` error means fixing the flow file or the `text` map, not the check. If the payload build fails on the poster because `assets.local.json` has no `outbox-relay-consumer`, run `upload-media.mjs` for the lesson as `content/README.md` describes.

- [ ] **Step 5: Write `__tests__/learning/flowTagsOutbox.test.js`, then run every flow test and the content tests** `npx vitest run __tests__/learning __tests__/content __tests__/ui`. Expected: PASS, including the two outbox tag tests.
- [ ] **Step 6: Update `content/README.md`**: `flows/<name>.mjs` in the Layout block, `flow` in the helper list, three lines on `text` and `keep`.
- [ ] **Step 7: See it in the app.** Push the payload documents to local Payload (`content/tools/push-lesson-payload.mjs`, see `docs/payload-cms.md`), start the dev server (only one `next dev` per folder: reuse one already on port 3000), open the lesson in English and Vietnamese. Check, in light and dark: blocks drop in; arrows end the same distance from both blocks; no tag touches a line; the lost event and the removed link read clearly; Pause, Replay, Previous, Next work by mouse and by keyboard; at 375 px width the picture scrolls sideways and the caption does not; with reduced motion emulated nothing moves and Previous / Next still change the step. Take a screenshot of each theme.
- [ ] **Step 8: Run `ui-consistency:verifying`** on the lesson page and fix what it reports.
- [ ] **Step 9: Commit** `feat(content): animated outbox flow in the transactional outbox lesson`

---

## After this plan

- The production push of this lesson waits for the app release (spec, Deploy order).
- The other 13 flows get their own plan once this lesson has been reviewed in the app.
