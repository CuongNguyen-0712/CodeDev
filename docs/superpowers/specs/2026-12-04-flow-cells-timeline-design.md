# Flow diagrams, round 2: cells and timelines

Date: 2026-12-04. Status: Implemented (round 2): cells and timelines, pilots in poison-message and debounce-throttle.
Builds on: `docs/superpowers/specs/2026-12-04-lesson-flow-diagrams-design.md` (round 1, shipped on
`feat/lesson-flow-diagrams`). Everything round 1 says still holds unless this file changes it.

## Intent

Round 1 lets a lesson show a **system** running: services, stores and queues as isometric
blocks, a request travelling along arrows. Many lessons teach mechanisms that are not a system
diagram: a queue whose head is blocked, a context window that drops old turns, a debounce timer
that restarts on every key, a lock queue behind `ALTER TABLE`. The request is to make those
visible too, in the same look, so a learner **watches the mechanism move** instead of reading
about it.

Who it is for: the same learners as round 1, in English and Vietnamese, light and dark theme,
desktop and phone.

## Survey (what is worth drawing)

All 388 lessons in `content/courses/` were surveyed (titles, headings and image alt text, not
full bodies). For each lesson the one moment most worth animating got a shape and a value
(H = hard to grasp from text, M = helps). Full table: `2026-12-04-flow-shapes-survey.md`.

| Shape | H | M |
|---|---|---|
| timeline (lanes over time) | 42 | 39 |
| row of cells (array, log, buffer, list) | 23 | 17 |
| grid of cells (table rows, matrix) | 9 | 26 |
| system (round 1 engine) | 11 | 37 |
| pipeline | 8 | 17 |
| state machine | 8 | 11 |
| tree | 5 | 6 |
| stack | 2 | 0 |

## Decisions the user made

- Extend the engine in a limited way: add **two** shapes, chosen after the survey.
- The two shapes: **timeline** and **cells** (one kind for both a row and a grid).
- Both are drawn **isometric 3D**, in the same look as the outbox flow.
- **Cells share a scene with system blocks** (a queue of cells between a producer and a worker).
  A timeline is its own diagram, with its own time axis.
- The blocks and motion of the new shapes **inherit round 1's effects**: same block drawing,
  drop-in, rings, tints, shake, spinner, badges, arrow draw-in, flow dashes, tag drop. The look
  was approved on mockup v4 (`.superpowers/brainstorm/…/new-kinds-hifi-v4.html`, not committed).

## Goals

- A flow can hold **cell rows** next to its blocks: trays of small blocks on the same grid,
  linked to blocks by arrows, with items that enter, leave, shift, move between rows and change
  state step by step.
- A flow can be a **timeline**: lanes as floor strips, a time axis flat on the floor, events as
  small blocks dropping onto lanes, spans (waits, locks, windows) as strips, a glass playhead.
- One player for all three: same header controls, caption, progress, legend, page full screen,
  jump transition, reduced motion, translation, poster fallback.
- Dark theme keeps measured contrast, with a test, as in round 1.

## Non-goals

- Trees, stacks, charts, curves. They stay static images.
- State machines and pipelines as new shapes: they are drawn with round 1 blocks and arrows
  (a state or a stage is a block; the dot shows where the work is).
- Free placement of items inside a cell (an item is always one whole cell).
- Mixing a timeline and blocks in one diagram.
- Writing flows for every surveyed lesson. This round ships the engine and two pilot lessons.

## Anti-goals

- A cell row that is unreadable: a label that does not fit its cell, or text below round 1's
  measured sizes at the 702 px column.
- A timeline whose times cannot be read: a learner must be able to tell 300 ms from 400 ms.
- A second look. A new shape that does not look like it came from the same engine has failed
  even if it works.
- Any lesson page getting slower (round 1's lazy chunk rule still holds).

## Approaches considered

1. **Extend the round 1 engine (picked).** The flow file gains a `rows` list and cell step
   actions; a flow with `type: "timeline"` has lanes and events instead of nodes. Same
   `flowDiagram` block, same player, same `block()` drawing at a smaller size. One look, one
   player, one set of tests to extend. Cost: `sceneAt`, validation and tag placement grow.
2. **Separate block types** (`cellsDiagram`, `timelineDiagram`) with their own players.
   Simpler files, but the player, controls, jump transition, reduced motion and full screen
   would be copied or refactored out first, and cells could not share a scene with blocks,
   which the user asked for.
3. **A general scene-graph rewrite** (any shape anywhere). Most flexible, but rewrites the
   shipped engine for two shapes. Out of proportion.

## The design

### Cells

**Where they live.** A flow gets an optional `rows` list. A row is a tray of slots on the
isometric floor:

```js
rows: [
  { id: "jobs", label: "jobs", tone: "event", at: [3.5, 1], dir: "-x", size: 5 },   // head next to the worker
  { id: "dlq", label: "jobs.dlq", tone: "muted", at: [4, 2.5], dir: "-x", size: 3 },
  { id: "orders", label: "orders", tone: "sql", at: [1, 3], dir: "+x", size: [4, 3] }, // a grid: 4 columns, 3 rows
],
items: [{ id: "m1", label: "m1" }, { id: "m2", label: "m2" }],
```

- `at` is the grid point of slot 0 (the head), in **half grid units** (0.5 steps allowed),
  so a row can sit between two blocks.
- `dir` is the signed axis the slots run along from the head: `"+x"`, `"-x"`, `"+y"` or `"-y"`.
  The head is at `at`; slot k is k pitches along `dir`. A queue's head faces its consumer.
  For a grid, `size: [cols, rows]`; rows run along the other axis, in its + direction.
- Slot pitch is 0.62 grid units (mockup v4). At most 8 slots along a row and 4 rows in a grid.
- `tone` colours the tray and the items: one of round 1's link kinds (`http`, `sql`, `event`,
  `job`) or `muted`. The tray is a dashed rounded outline filled with the tone at 8%.
- The row's `label` is a square resource tag under the tray, placed by the same collision-free
  tag placer as round 1.

**Items.** An item is a small block: the round 1 block drawing at half width 26, half height
13, depth 20, corner radius 8, with its label (at most 6 characters) on the top face in the
13-unit code font. It takes its row's tone, or a state colour (below).

**Links.** A link may join a node and a row, or two rows (`from: "producer", to: "jobs"`,
`from: "jobs", to: "dlq"`). The arrow ends at the tray outline with round 1's 14-unit gap.
A `send` may start or end at a row. A send that starts at a row leaves from its head item and
does **not** remove it (a worker that receives and fails leaves the message in place); only
`pop` and `move` take an item out.

**Step actions** (added to round 1's `add`, `connect`, `send`, `effect`, …):

| action | meaning |
|---|---|
| `push: { row, item, from? }` | item drops into the first free slot at the tail. With `from` (a node), a dot travels the link first and the item drops when it lands. |
| `pop: { row, to? }` | the head item leaves: lifts and fades, or with `to` (a node) a dot travels to that node. The others shift one slot toward the head. |
| `put: { row, slot, item }` | item drops into a given slot (`slot` is `n` or `[col, row]`), for arrays and tables. |
| `clear: { row, slot }` | the item in that slot lifts and fades; nothing shifts. |
| `move: { item, row, slot?, tone? }` | item travels to another row (tail, or `slot`): along the link between the two rows when one is connected, otherwise in a free arc. The rows it leaves and joins shift as with `pop` and `push`. |
| `mark: { item, state, label?, tone? }` | a round 1 state effect on one item (`recv`, `work`, `ok`, `err`): ring, tint, bounce, shake or spinner, and a badge when `label` is given. `tone` changes its colour (`err` red, `muted` grey, or a link kind). |
| `hold: { row, label }` | every item but the head shows `work` with a "waiting" badge on the first of them, until a step without `hold`. |

**Colour of an item.** Its row's tone, until a `mark` gives it a `tone`; that tone holds until
it moves. After a `move` it takes the new row's tone, or the `move`'s own `tone`.

**Automatic rings.** An item that lands (`push`, `put`, `move`) shows a `recv` ring without a
badge. Anything more (a badge, `ok`, `err`, `work`) is written with `mark`.

**Several things in one step: beats.** A step may hold `beats: [ … ]`, each beat a set of the
round 1 and cell actions above (at most one `send`, one `effect` and one cell action of each
name per beat). Beats run in order, each with its own duration (`ms`, or the default that
round 1's `baseMs` gives for its contents); the step lasts the sum. A step without `beats` is
one beat, so round 1 flows are unchanged. Validation walks beats in order, so "push into a full
row" is judged beat by beat. Example, the retry step of the pilot:

```js
{ caption: "Retry 3 times. m3 and m4 wait behind it although nothing is wrong with them.",
  hold: { row: "jobs", label: "waiting" },
  beats: [1, 2, 3].map((n) => ({ send: { from: "jobs", to: "worker", kind: "req" },
                                 effect: { node: "worker", state: "err", label: `retry ${n}/3` },
                                 mark: { item: "m2", state: "err" } })) }
```

The poison-message pilot needs `push`, `pop`, `mark`, `hold`, `move`, sends from a row and beats.

**Timing.** Cell actions use round 1's step clock: an item lands 650 ms after its drop starts,
a shift takes 500 ms, an arc move 900 ms. A step's default duration grows to fit its actions,
as `baseMs` does today.

**Drawing order.** Trays on the ground layer with shadows and rings; items with blocks, sorted
back to front by their ground point; tags and badges on top, as in round 1.

### Timelines

A flow file with `type: "timeline"`:

```js
export default {
  type: "timeline",
  title: "Debounce and throttle",
  span: 2000, tick: 500,                     // on the axis, a mark every tick; optional unit: "ms" (default) | "s" | "min" | "h"
  lanes: [
    { id: "keys", label: "keys", tone: "http" },
    { id: "debounce", label: "debounce", tone: "sql" },
    { id: "throttle", label: "throttle", tone: "event" },
  ],
  events: [
    { lane: "keys", at: 100 }, { lane: "keys", at: 220 }, /* … */
    { lane: "debounce", at: 750, state: "ok", label: "API call" },
  ],
  timers: [{ lane: "debounce", ms: 300, resetBy: "keys", label: "wait" }],
  spans: [{ lane: "throttle", from: 100, to: 500, label: "locked" }],
  skips: [{ lane: "throttle", at: 220 }],    // drawn as × on the lane
  steps: [
    { caption: "The user types four keys in a row.", until: 450 },
    { caption: "Debounce restarts its timer on every key; 300 ms of quiet, then one call.", until: 900 },
    /* … */
  ],
};
```

- **Lanes** run along the grid x axis, one lane every 0.75 grid units, each a rounded floor
  strip 0.48 units wide, tinted with its tone at 7%. The lane label is a square tag at the
  lane's left end.
- **Axis.** A dashed line across all lanes every `tick` ms, with its label lying flat on the
  floor under the last lane (an isometric text transform). Lane length is chosen so the flow
  stays within round 1's 870-unit width budget.
- **Events** are small blocks (half width 15, half height 7.5, depth 16) that drop onto their
  lane at their time, with a ring on landing: `recv` for plain events, the event's `state`
  otherwise, and a badge when it has a `label`.
- **Spans** are strips on the lane with a dashed outline, tinted with the lane tone at 18%.
  A span grows with the playhead from `from` to `to` and stays drawn after `to` (a lock window
  stays on the floor as a record).
- **Timers** are derived, not listed: every event on the `resetBy` lane starts a strip of at
  most `ms` on the timer's lane, tinted at 22%. The next event on `resetBy` before it runs out
  ends it and starts a new one from zero. A timer that runs out shows its event (the author
  still lists that event, so the build checks it falls exactly `ms` after the last reset) and
  fades out over 120 ms. That restart is what makes debounce visible.
- **Skips** are a × on the lane at that time: an event that was ignored.
- **Playhead**: a translucent plane across all lanes in the accent colour, with a solid top
  edge and a badge showing the current time in ms.
- **Steps** each end at a time (`until`). A step plays the playhead from the previous `until`
  to its own; its duration is `ms` or, by default, the time span scaled so 100 ms of diagram
  takes about 280 ms of playback, clamped to 1.2–4 s. The first step also drops the lanes,
  tags and axis in (as `add` does for blocks).

### Shared player, look and access

- Same block type (`flowDiagram`), same lazy chunk, same player: header controls, caption with
  step number, progress buttons, legend, page full screen, jump transition with coalescing,
  Replay lift, pause when hidden, reduced motion (finished scene of the step, no motion).
- **Legend**: for cells, a "Cells" group with each tone used; for a timeline, a "Lanes" group
  and a "Spans" group. Same chip style as round 1.
- **Colours**: only theme tokens through the existing `--flow-*` variables. The contrast test
  gains the item label on a tinted item top (light and dark, at `TINT_MAX`) and the floor tick
  label on the card.
- **Text sizes**: item labels and tick labels use the 13-unit code font, so they render at
  about 10.6 px at the 702 px column, the same as round 1 tags.
- **Translation**: the `text` map and `keep` list cover row labels, item labels, lane labels,
  span labels, event labels and captions, as they do for nodes today.

### Authoring and build checks

`validateFlow` (and a timeline branch of it) adds:

- `rows`: unique ids (same id rules as nodes, not shared with nodes), known tone, `size` within
  8 slots and 4 rows, `at` in half units, trays that do not overlap each other or a block's
  outline.
- `items`: unique ids, label present and at most 6 characters.
- Cell actions: known row and item; `push` into a full row, `pop` from an empty row, `put` into
  an occupied slot, `move` of an item that is not on stage — each fails the build with the
  step number.
- Links to a row: the row exists and the arrow has room (round 1's minimum arrow length).
- Timeline: lanes 1–5, unique ids, known tone; every event, span and skip on a known lane and
  inside `span`; a timer's `resetBy` names a lane and every event on the timer's lane sits
  exactly `ms` after the last `resetBy` event before it; `until` strictly increasing and the last one equals `span`; tick divides
  `span`; width within the budget.
- Tag placement includes trays and lane tags as obstacles.

### Rollout

1. The engine changes, checks and tests above.
2. Two pilot lessons, English and Vietnamese, pushed to local Payload only (not Sanity):
   - `background-jobs-messaging/07-poison-message`: cells shared with blocks (producer, `jobs`
     row, worker, `jobs.dlq` row), as in mockup v4.
   - `frontend-web-performance/03-debounce-throttle`: a timeline, as in mockup v4.
3. Browser check of both pilots in light and dark, at the 702 px column and at 375 px, and with
   reduced motion.

Further lessons from the survey come in later batches, each reviewed on its own.

## Calls made by the designer (correct any of them)

- Cell geometry (half width 26, depth 20, pitch 0.62), event block size, lane spacing 0.75 and
  width 0.48: taken from mockup v4.
- Item label limit 6 characters, 8 slots, 4 grid rows, 5 lanes: so text fits and the width
  budget holds.
- Half-unit `at` for rows only; nodes keep integer `at`.
- The action names (`push`, `pop`, `put`, `clear`, `move`, `mark`, `hold`), `beats`, `timers`
  and the timeline file shape.
- Signed `dir`; sends from a row leave the item in place; `move` follows a row-to-row link when
  there is one; colour = row tone unless marked, reset on move; automatic `recv` ring on landing.
  All read from mockup v4, which the user approved.
- Playback pace of timelines (100 ms of diagram ≈ 280 ms of playback, 1.2–4 s per step).
- The two pilot lessons: the highest-value survey rows that exercise each new shape.

## Left to the builder

- How `sceneAt` represents item positions and shifts (it must stay a pure function of time).
- How tray outlines are approximated for collision and tag placement.
- File split inside `lib/flow/` and `components/learning/flow/`.
- The exact wording of build errors.

## Constraints

- Round 1's constraints still hold: synchronous build helpers, flow files as ES modules, no new
  JavaScript for lessons without a flow, Vitest + jsdom, ESLint with no new problems.
- The shipped outbox flow must render exactly as before (its tests stay green, unchanged).
- Deploy order stays: app release first, then content.

## Later

- Batches of lessons from the survey, starting with the H rows.
- Trees and stacks, if later lessons need them.
- Round 1's open items (loading box height, badge over tag, browser-side validation,
  payload-sync staleness test, real-time test, outbox poster, autoplay tests) are unchanged.

## Changes made during the build

- `mark` and `move` accept `tone: "err"` (ruling R8b, restored after the final review); `state: "err"` tints the item.
- Labelled timeline events keep a persistent badge once landed, in both motion modes.
- The step-0 drop-in lead (700 ms) sits outside the step's `ms`.
- An explicit timeline step `ms` must be at least 600.
- Poison layout (grid units): producer at [-1, 1], worker at [5, 1], `jobs` row at [3.5, 1] (dir `-x`, size 5), `jobs.dlq` row at [3.5, 3] (dir `-x`, size 3).
