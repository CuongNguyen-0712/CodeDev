# Flow Diagrams Round 2 (Cells and Timelines) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lesson flow diagrams can show cell rows (queues, buffers, tables) in the same scene as system blocks, and can be isometric timelines, with round 1's player, look and motion.

**Architecture:** Pure modules in `lib/flow/` gain row geometry, beats, a cell schedule and a timeline ("lanes") engine; `engineFor(flow)` picks the flow or lanes engine behind one interface (`build`, `stepAt`, `restTime`, `sceneAt`). The React side extracts round 1's block drawing into one shared component used by nodes, cell items and timeline events, adds a cells layer to `FlowScene` and a new `LaneScene`, and the player picks the scene by `flow.type`.

**Tech Stack:** Next 16, React 19, `motion` 14 (`motion/react`), Vitest + jsdom + Testing Library, ESLint, Tailwind 4 CSS layers.

**Spec:** `docs/superpowers/specs/2026-12-04-flow-cells-timeline-design.md` (round 2), building on `docs/superpowers/specs/2026-12-04-lesson-flow-diagrams-design.md` (round 1).

## Global Constraints

- Round 1 flows (`content/courses/nodejs-high-performance/06-transactional-outbox/flows/outbox.mjs`) render and time exactly as before; existing tests in `__tests__/learning/flow*.test.*` stay green **without edits**, except where a task below says to add cases.
- Pure modules (`lib/flow/*.mjs`): no DOM, no clock; `sceneAt` / `lanesAt` are functions of time only.
- Colours only through theme tokens and the `--flow-*` variables in `styles/learning/flow.css`; the two variable blocks stay the first `.flow_figure {` and `.dark .flow_figure {` rules.
- Width budget: `viewBox` width ≤ 870 units (`MAX_WIDTH`), now including trays and lanes.
- Cell geometry: item half width 26, half height 13, depth 20, corner radius 8; slot pitch 0.62 grid units; ≤ 8 slots along a row, ≤ 4 grid rows; item label ≤ 6 characters; `at` of a row in half grid units.
- Timeline geometry: lane every 0.75 grid units, strip 0.48 wide, tone at 7%; spans at 18%, timers at 22%; event block half width 15, half height 7.5, depth 16; 1–5 lanes; playback ≈ 280 ms per 100 ms of diagram, clamped to 1200–4000 ms per step unless `ms` is set.
- Cell timing: landing 650 ms, shift 500 ms, arc move 900 ms; timer fade-out 120 ms.
- Item labels and floor tick labels use the 13-unit code font (≈ 10.6 px at the 702 px column).
- No new JavaScript for lessons without a flow (the flow chunk stays lazy).
- Lesson content is pushed to local Payload only (`--target payload`, `push-lesson-payload.mjs`), never to Sanity. Clear Redis keys `cache:lesson:<sourceId>` after a push.
- Commits end with a blank line and `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Checks per task: `npx vitest run <the task's test files>`; at the end `npx vitest run __tests__/learning __tests__/ui __tests__/i18n __tests__/content` and `npx eslint lib/flow components/learning/flow __tests__/learning __tests__/content` (no new problems).

## Review Focus

1. A jump (Previous, Next, a progress segment) into a cell step lands with every item on a whole slot, never mid-shift or mid-arc — pinned in Task 3 (`restTime` scene test).
2. A Vietnamese text map that makes an item label longer than 6 characters, or a lane label too wide, fails the build after translation — pinned in Task 4 (`buildLessonFlow` vi case).
3. Reduced motion on a timeline shows every event, span and timer up to the step's `until` with the playhead at `until` — pinned in Task 7.
4. Dark theme: an item label on an `err`-tinted item top keeps 4.5:1 — pinned in Task 6 (contrast test).
5. The outbox flow (no rows, no beats) keeps its step starts and durations — pinned in Task 2 (timing fixture test).

---

### Task 1: Row geometry and shape-agnostic links

**Files:**
- Modify: `lib/flow/geometry.mjs`
- Test: `__tests__/learning/flowGeometry.test.js` (add cases)

**Interfaces:**
- Produces:
  - `CELL = { w: 26, h: 13, d: 20, r: 8, pitch: 0.62 }`
  - `rowSlot(row, k: number | [col, r]) -> [gx, gy]` grid point of a slot (fractional `k` allowed, for shifts).
  - `trayOutline(row) -> [[x, y], …]` screen polygon of the tray (rounded later by the renderer), covering all slots plus half a pitch of margin.
  - `shapeOutline(end) -> [[x, y], …]` where `end` is a node or a row (rows carry `size`; nodes carry `kind`).
  - `linkSegment(from, to)` and `viewBox(nodes, rows = [])` accept rows as ends / extra shapes.

- [ ] **Step 1: Write failing tests** in `flowGeometry.test.js`:
  - `rowSlot({ at: [3.5, 1], dir: "-x", size: 5 }, 2)` equals `[3.5 - 2 * 0.62, 1]`; `dir: "+y"` moves `gy`; a grid `size: [4, 3]` with `[1, 2]` moves 1 pitch along `dir` and 2 pitches along the other axis's `+` direction.
  - `trayOutline` of a 5-slot row contains `project(rowSlot(row, 0))` and `project(rowSlot(row, 4))` (point-in-polygon helper in the test).
  - `linkSegment(node, row)` ends outside the tray outline by about `GAP` (14) along the line, like the node-to-node case.
  - `viewBox([], [row])` is wider than the tray's projected width and `viewBox(outboxNodes)` is unchanged from today's value (compute it before editing and paste the number).
- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowGeometry.test.js` — expect the new cases to FAIL.
- [ ] **Step 3: Implement** in `geometry.mjs`. `exitT` uses `shapeOutline(end)`; `project` stays integer-agnostic (it already is).
- [ ] **Step 4: Run** the same command — PASS, old cases untouched.
- [ ] **Step 5: Commit** `feat(flow): row geometry and links that end at a tray`.

### Task 2: Beats in the step schedule

**Files:**
- Modify: `lib/flow/timeline.mjs`
- Test: `__tests__/learning/flowTimeline.test.js` (add cases)

**Interfaces:**
- Consumes: Task 1 (send links may end at a row id).
- Produces:
  - `beatsOf(step) -> step.beats ?? [step]`; `tl.steps[i] = { start, ms, beats: [{ start, ms }] }`.
  - `sceneAt` applies `send` / `effect` of the **current beat**, with round 1's fractions inside the beat (dot over the first 60%, effect after; lost-dot rules unchanged).
  - `restTime(tl, i)` uses the step's **last** beat's effect window.
  - A beat's default `ms` is round 1's `baseMs(beat)`; a step's `ms` (if set) is split evenly over its beats.
  - Links in `sceneAt` / `buildTimeline` may join rows (ids `"<from>-<to>"` over node and row ids).

- [ ] **Step 1: Write failing tests:**
  - Timing fixture: `buildTimeline(outbox).steps.map(({ start, ms }) => [start, ms])` equals today's array (record it from the current code before editing and paste it into the test).
  - A step with 3 beats, each `{ send, effect }`, lasts `3 * 1900`; at `start + 1900 * 1 + 0.3 * 1900` the dot is on the beat-2 link at `at ≈ 0.5`; at `start + 1900 * 2 + 0.8 * 1900` the effect node has the beat-3 label.
  - `restTime` of that step falls inside beat 3.
  - A `send: { from: "jobs", to: "worker" }` over link `jobs-worker` produces a dot on that link.
- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowTimeline.test.js` — new cases FAIL.
- [ ] **Step 3: Implement** in `timeline.mjs`.
- [ ] **Step 4: Run** — PASS, including the outbox fixture and every old case.
- [ ] **Step 5: Commit** `feat(flow): beats let one step hold several sends and effects`.

### Task 3: Cell schedule and cell state in the scene

**Files:**
- Create: `lib/flow/cells.mjs`
- Modify: `lib/flow/timeline.mjs` (call into cells)
- Test: `__tests__/learning/flowCells.test.js` (new)

**Interfaces:**
- Consumes: `rowSlot` (Task 1), beats and `tl.steps[i].beats` (Task 2).
- Produces:
  - `buildCells(flow, steps) -> cellsTl` where `steps` is `tl.steps` (beat starts known). Walks actions in step/beat order and records, per item, time segments for `enter`, `pos` (row id + fractional slot), `arc` (0..1 while moving, with from/to points and whether it follows a link), `tone`, and state windows; per row, `hold` windows.
  - `cellsAt(cellsTl, t) -> { items: { [id]: { row, slot, enter, leave, arc, tone, state, stateT, stateLabel } }, hold: { [rowId]: label | null } }`.
  - `sceneAt` returns `{ …round1, items, hold }` (empty objects when the flow has no rows).
- Rules (from the spec; tests pin each):
  - `push` lands at the first free tail slot; with `from`, the dot runs first (beat's send window) and the drop starts when the dot lands.
  - `pop` lifts/fades the head over 500 ms (or, with `to`, the dot carries it); the others shift one slot over 500 ms.
  - `put` / `clear` touch one slot, no shift.
  - `move` arcs 900 ms; follows the row-to-row link points when that link is connected, else a free arc; source row shifts, destination receives at tail or `slot`.
  - A `send` whose `from` is a row does not change any item.
  - Colour: row tone; a `mark` with `tone` overrides until the next `move`; a `move` sets the new row's tone or its own `tone`.
  - Every landing (`push`, `put`, `move`) adds a `recv` window (no label) of 500 ms starting at the landing.
  - `hold: { row, label }` puts every item but the head in `work` for the whole step, with `stateLabel = label` only on the item in slot 1.

- [ ] **Step 1: Write failing tests** (`flowCells.test.js`, using a small flow: producer, `jobs` row size 5 `dir "-x"`, worker, `dlq` row, link `jobs-dlq`):
  - After 4 pushes, `items.m1..m4.slot` are 0..3 at each push's rest time.
  - After `pop`, at the step's `restTime`, `m2..m4` slots are exactly `0,1,2` (Review Focus 1: no fractional slot at any `restTime`).
  - Mid-shift (`t = popStart + 250`) `m3.slot` is strictly between 1 and 2.
  - A `send` from `jobs` to `worker` leaves `m2.slot === 0` and `m2.enter === 1`.
  - `mark m2 err tone "err"` then `move m2 → dlq`: tone is `"err"` before the move and `"muted"` after landing; during the move `arc` is in (0, 1) and its path follows the `jobs-dlq` link points.
  - Landing produces `state: "recv", stateLabel: null` for 500 ms.
  - `hold` puts m3 and m4 in `work`; only the slot-1 item has the label.
- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowCells.test.js` — FAIL (module missing).
- [ ] **Step 3: Implement** `cells.mjs` and wire it into `buildTimeline` / `sceneAt`.
- [ ] **Step 4: Run** `npx vitest run __tests__/learning/flowCells.test.js __tests__/learning/flowTimeline.test.js` — PASS.
- [ ] **Step 5: Commit** `feat(flow): cell rows with push, pop, put, clear, move, mark and hold`.

### Task 4: Validation, translation and tag placement for cells and beats

**Files:**
- Modify: `lib/flow/validate.mjs`, `lib/flow/tags.mjs`
- Test: `__tests__/learning/flowValidate.test.js`, `__tests__/learning/flowTags.test.js`, `__tests__/content/buildLessonFlow.test.js` (add cases)

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `TONES = ["http", "sql", "event", "job", "muted"]`, `DIRS = ["+x", "-x", "+y", "-y"]`, `MAX_SLOTS = 8`, `MAX_GRID_ROWS = 4`, `MAX_ITEM = 6`.
  - `validateFlow` accepts `rows`, `items`, beats and the cell actions; walks beats in order with a simulated row state.
  - `placeTags(flow)` returns `{ resource, link, row, unplaced }`; trays are obstacles; each row's square tag is placed below its tray (candidate spots like `RESOURCE_SPOTS`).
  - `translateFlow` keys: `rows.<id>`, `items.<id>`, `steps.<i>.beats.<j>.effect`, `steps.<i>.beats.<j>.mark`, `steps.<i>.hold` (labels), plus round 1 keys.

- [ ] **Step 1: Write failing tests** — each of these throws with the given fragment in the message:
  - row id equal to a node id → `duplicate id`; unknown tone → `unknown tone`; `size: 9` → `at most 8 slots`; grid `size: [3, 5]` → `at most 4 rows`; `at: [1.25, 1]` → `half grid units`; item label `"message"` → `longer than 6`;
  - `push` into a full row → `step 3: row "jobs" is full`; `pop` of an empty row → `is empty`; `put` into an occupied slot → `is taken`; `move` of an item not on stage → `not on stage`; two `send`s in one beat → `one send per beat`;
  - trays overlapping each other or a block → `overlap`; a row tag with no free spot → `no free spot for row jobs`;
  - an arrow node→row with no room → `no room for an arrow`.
  - `translateFlow` with `items.m1` missing and not in `keep` → `no translation for "items.m1"`.
  - `buildLessonFlow` vi case: a text map giving an item label of 7 characters fails the build (Review Focus 2).
  - A valid cells flow passes; the outbox flow still passes unchanged.
- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowValidate.test.js __tests__/learning/flowTags.test.js __tests__/content/buildLessonFlow.test.js` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same — PASS (`flowTagsOutbox.test.js` too, unchanged).
- [ ] **Step 5: Commit** `feat(flow): build checks and translation for cell rows and beats`.

### Task 5: Timeline ("lanes") engine

**Files:**
- Create: `lib/flow/lanes.mjs`, `lib/flow/engine.mjs`
- Modify: `lib/flow/validate.mjs` (dispatch on `type`)
- Test: `__tests__/learning/flowLanes.test.js` (new)

**Interfaces:**
- Produces:
  - `LANE_GAP = 0.75`, `LANE_W = 0.48`, `EVENT = { w: 15, h: 7.5, d: 16, r: 5 }`, `MAX_LANES = 5`.
  - `laneLayout(flow) -> { len, gx(ms), laneY(i), viewBox }` — lane length chosen so `viewBox.width ≤ 870`.
  - `buildLanes(flow) -> tl` with `tl.steps[i] = { start, ms, from, until }` (diagram ms window), `tl.total`.
  - `lanesAt(tl, t) -> { step, ms, enter (0..1, first step's lane/tag/axis drop-in), events: [{ lane, at, enter, state, stateT, stateLabel }], spans: [{ lane, from, to }], timers: [{ lane, from, to, fade }], skips: [{ lane, at }] }` — `to` clipped to the current `ms`.
  - `lanesRestTime(tl, i)` = the time where `ms === until` of step i.
  - `validateTimeline(flow, name)` and `translateTimeline(flow, text, locale, name)`; `validateFlow` / `translateFlow` call them when `flow.type === "timeline"`.
  - `engineFor(flow) -> { build, stepAt, restTime, sceneAt }` in `engine.mjs` (flow engine from `timeline.mjs`, lanes engine from `lanes.mjs`).
- Rules: step duration = `ms` or `clamp(2.8 * (until - from), 1200, 4000)`; the first step also runs a 700 ms drop-in before the playhead moves; an event drops when the playhead passes it and rings `recv` (or its `state`) 220 ms later for 600 ms; a timer starts at each `resetBy` event, ends at the next one or after `ms`, and fades over 120 ms once it ends; spans grow with the playhead and stay.

- [ ] **Step 1: Write failing tests** with the pilot's numbers (keys 100, 220, 330, 450, 900, 1000, 1100, 1550; timer 300 ms on `keys`; throttle spans 100–500, 900–1300, 1550–1950):
  - `lanesAt` at the playhead `ms = 400`: one timer `{ from: 330, to: 400 }`; at `ms = 760`: the timer from 450 has ended (`to: 750`) and `fade` ∈ (0, 1); at `ms = 900`: a new timer from 900.
  - Spans at `ms = 1200`: throttle `[100–500]` and `[900–1200]`.
  - `lanesRestTime(tl, 1)` gives `ms === until[1]`; the scene at that time lists every event with `at ≤ until[1]` and `enter === 1` (Review Focus 3, engine half).
  - Default step duration for a 450 ms window is `1260`; for a 100 ms window `1200`; for 2000 ms `4000`.
  - `validateTimeline` throws: 6 lanes → `at most 5 lanes`; event outside `span` → `outside the span`; `until` not increasing → `until`; last `until !== span` → `last step`; `tick` not dividing `span` → `tick`; a debounce event not exactly 300 ms after the last key → `timer`.
  - `engineFor(outbox).build === buildTimeline`; `engineFor(timelineFlow).sceneAt === lanesAt`.
- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowLanes.test.js` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(flow): timeline engine with lanes, events, spans and timers`.

### Task 6: Shared block drawing and the cells layer

**Files:**
- Create: `components/learning/flow/flowBlock3d.jsx` (the shared block), `components/learning/flow/flowCells.jsx`
- Modify: `components/learning/flow/flowScene.jsx`, `styles/learning/flow.css`
- Test: `__tests__/learning/flowScene.test.jsx`, `__tests__/learning/flowContrast.test.js` (add cases)

**Interfaces:**
- Consumes: `CELL`, `rowSlot`, `trayOutline` (Task 1); `scene.items`, `scene.hold` (Task 3); `placeTags().row` (Task 4).
- Produces:
  - `<Block3d x y w h d r tone kind label small enter state e badge dx dy opacity drop uid parts />` — round 1's block drawing moved out of `FlowScene` unchanged (silhouette left face, clipped right face, rounded top, tint, outline, shadow, ring, drop with `back`, recv/ok bounce, work spinner, err shake, badge); `parts` selects which layer it renders (`"ground" | "body" | "badge"`) so callers keep round 1's layer order.
  - `<CellsLayer flow scene tags fade parts />` draws trays (dashed rounded outline, tone at 8%), items and row tags.
  - CSS: `.flow_tone_http|sql|event|job|muted` set `--flow-c`; `.flow_tray`; `.flow_item_label` (13-unit code font, bold); `.flow_floor` (tick labels, 13-unit code font, `--muted-foreground`).
- Rules: items sort back to front with blocks by ground point; during a jump, items cross-fade like blocks (`mixed` on `enter`), their rings/badges fade with `fade.k`.

- [ ] **Step 1: Write failing tests:**
  - `flowScene.test.jsx`: the outbox scene's SVG markup at three times (record now, before editing) is identical after the refactor (string equality).
  - A cells flow at a push's rest time renders one `.flow_tray` per row, one item group per item on stage with its label text, and the row tag text.
  - At an `err` mark, the item's top tint path has `fill` `var(--destructive)`.
  - `flowContrast.test.js`: item label (`--foreground`) on an item top tinted by `--destructive` at `TINT_MAX` over each tone's face mix keeps ≥ 4.5:1 in light and dark (Review Focus 4); `.flow_floor` text on `--card` keeps ≥ 4.5:1.
- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowScene.test.jsx __tests__/learning/flowContrast.test.js` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS; also `npx vitest run __tests__/learning` green.
- [ ] **Step 5: Commit** `feat(flow): shared 3D block and cell rows in the scene`.

### Task 7: Timeline scene and player dispatch

**Files:**
- Create: `components/learning/flow/flowLanes.jsx`
- Modify: `components/learning/flow/flowDiagram.jsx`, `messages/en/shell.json`, `messages/vi/shell.json`
- Test: `__tests__/learning/flowDiagram.test.jsx`, `__tests__/learning/flowDiagramMotion.test.jsx` (add cases)

**Interfaces:**
- Consumes: `engineFor` (Task 5), `Block3d` (Task 6), `laneLayout`, `lanesAt`.
- Produces:
  - `<LaneScene flow scene lift fade />`: lane strips, square lane tags at the left ends, dashed tick lines and flat tick labels (`matrix(0.894,0.447,-0.894,0.447,x,y)`), spans, timers, `×` skips, event blocks via `Block3d`, playhead plane (accent at 12%, solid top edge) with an ms badge.
  - `FlowDiagram` uses `engineFor(value)` for build / stepAt / restTime / sceneAt and renders `LaneScene` when `value.type === "timeline"`, `FlowScene` otherwise; `placeTags` only for non-timeline flows.
  - Legend: cells flows add a group `t("flowLegendCells")` with each used tone; timelines show `t("flowLegendLanes")` (one chip per lane) and `t("flowLegendSpans")` (span and timer chips, when present).
  - New keys in `shell.portableText`: `flowLegendCells` ("Cells" / "Ô"), `flowLegendLanes` ("Lanes" / "Làn"), `flowLegendSpans` ("Windows" / "Khoảng"), `flowLegendMuted` ("parked" / "tạm gác").
- [ ] **Step 1: Write failing tests:**
  - Reduced motion (`flowDiagram.test.jsx`): a timeline flow shows "Step 1 of N"; Next goes to step 2 and the playhead badge reads `${until[1]} ms`; every event with `at ≤ until[1]` is drawn (Review Focus 3, UI half).
  - Legend shows "Lanes" with each lane label for a timeline and "Cells" for a cells flow.
  - Default motion (`flowDiagramMotion.test.jsx`): three Next clicks in one tick land on step 4 for a timeline flow too.
  - i18n parity stays green (new en/vi keys differ, so nothing goes into `messages/untranslated.json`).
- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowDiagram.test.jsx __tests__/learning/flowDiagramMotion.test.jsx __tests__/i18n` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(flow): timeline scene and one player for both engines`.

### Task 8: Pilot — poison message (cells with blocks)

**Files:**
- Create: `content/courses/background-jobs-messaging/07-poison-message/flows/poison.mjs`
- Modify: that lesson's `lesson.source.mjs` and `lesson.vi.mjs` (add `flow` to the helper list and one `flow("poison", { alt, caption, text })` call where the lesson first explains a poison message)
- Test: `__tests__/learning/flowPilots.test.js` (new)

**Interfaces:**
- Consumes: everything above. Flow content follows mockup v4: producer `[0,1]`, row `jobs` (tone `event`, `dir "-x"`, size 5, head next to the worker), worker `[4,1]` (`service`, icon `cpu`), row `dlq` label `jobs.dlq` (tone `muted`), links `producer-jobs`, `jobs-worker`, `jobs-dlq`.
- Steps (5, from the mockup captions in the spec's rollout): four pushes with dots from the producer (beats); worker takes and finishes m1 (`pop` to worker, effects recv → work → ok); m2 fails (send from `jobs`, `err` on worker, `mark m2 err tone "err"`); three retries in beats with `hold: { row: "jobs", label: "waiting" }`; `move m2 → dlq` and the queue continues.

- [ ] **Step 1: Write the failing test** — `validateFlow(poison, "poison")` and `validateFlow(translateFlow(poison, viText, "vi", "poison"), "poison")` pass; `viewBox` width ≤ 870; the scene at each step's `restTime` has items where the captions say (m1 gone after step 2; m2 in `dlq` after step 5).
- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowPilots.test.js` — FAIL.
- [ ] **Step 3: Write the flow and both lesson calls** (vi `text` map covers every caption and label not in `keep`).
- [ ] **Step 4: Run** the test, then `node content/tools/build-lesson.mjs <lesson dir> --target payload` and with `--locale vi`, then `node content/tools/push-lesson-payload.mjs <lesson dir>`; delete Redis keys `cache:lesson:*` for that lesson.
- [ ] **Step 5: Commit** `content(flow): poison message lesson shows its queue as cells`.

### Task 9: Pilot — debounce and throttle (timeline)

**Files:**
- Create: `content/courses/frontend-web-performance/03-debounce-throttle/flows/debounce.mjs`
- Modify: that lesson's `lesson.source.mjs` and `lesson.vi.mjs`
- Test: `__tests__/learning/flowPilots.test.js` (add case)

**Interfaces:**
- Consumes: Tasks 5 and 7. Data: `span 2000`, `tick 500`, lanes `keys` (tone `http`), `debounce` (`sql`), `throttle` (`event`); keys as in Task 5; debounce events at 750, 1400, 1850 with `state "ok"` and label "API call"; throttle events at 100, 900, 1550 with `state "ok"`; throttle spans 100–500, 900–1300, 1550–1950 labelled "locked"; skips on `throttle` at every key not in the throttle events; steps `until` 450, 900, 1300, 2000 with the spec's captions.

- [ ] **Step 1: Write the failing test** — the flow and its vi translation validate; width ≤ 870; at `lanesRestTime(tl, 3)` there are 3 debounce and 3 throttle events.
- [ ] **Step 2: Run** `npx vitest run __tests__/learning/flowPilots.test.js` — FAIL.
- [ ] **Step 3: Write the flow and both lesson calls.**
- [ ] **Step 4: Run** the test; build en and vi with `--target payload`, push, clear the lesson's Redis keys.
- [ ] **Step 5: Commit** `content(flow): debounce lesson shows a timeline`.

### Task 10: Docs and browser check

**Files:**
- Modify: `content/README.md` (flow authoring: rows, items, cell actions, beats, timeline file shape, limits), `docs/superpowers/specs/2026-12-04-flow-cells-timeline-design.md` (status line and anything the build changed)

- [ ] **Step 1:** Update `content/README.md` with the authoring rules and both pilot files as examples.
- [ ] **Step 2:** Run the full checks from Global Constraints — all green, lint with no new problems.
- [ ] **Step 3:** Browser check (the user signs in and enrolls; never enter a password): both pilot lessons, en and vi, light and dark, at the 702 px column and at 375 px, with reduced motion emulated; Play, Pause, Replay, Previous, Next, a progress segment, page full screen. Note any text below 10.5 px or overlapping tags.
- [ ] **Step 4: Commit** `docs(flow): authoring rules for cells and timelines`.
