# Animated flow diagrams in lessons

Date: 2026-12-04. Status: draft, waiting for approval.

## Intent

A learner reading a lesson about a system (an outbox, a cache stampede, a lock) today gets
prose, code and one static PNG. The request is to let them **watch the system run**: blocks
for services, stores and queues, a request travelling along the arrows, blocks reacting as
it arrives, and the architecture changing in front of them when the lesson fixes it.

Who it is for: learners of the courses in `content/courses/`, in English and Vietnamese,
in light and dark theme, on desktop and phone.

## Goals

- A new lesson block, `flow(...)`, that renders an animated isometric diagram in place of
  a static `image(...)`.
- One engine draws every flow from data. Authors write data, not animation code.
- The diagram follows the lesson's story: it can show the broken design first, then remove
  and add parts to reach the fix.
- Playback the learner controls: pause, replay, step back and forward.
- Reads correctly in dark theme. Contrast is measured, not eyeballed, and a test keeps it measured.

## Non-goals

- Timeline diagrams (about 16 lessons). They need their own look and a separate design. See "Later".
- Before/after data tables (most of `sql-data-modeling`, `python-rag-from-scratch`) and the
  3 charts. They stay static images.
- A visual editor for authors. Flows are written by hand in a `.mjs` file.
- Pan, zoom or dragging blocks.
- Changing any lesson's prose, challenges or progress rules.

## Anti-goals

- A diagram that is decoration. Every step must have a caption that says what just
  happened; a learner who only reads the captions must still get the story.
- A lesson page that gets slower for lessons with no flow.
- Motion a learner cannot stop, or content that is only reachable through motion.

## What exists today

- 388 lessons in 36 courses. Each is `content/courses/<course>/<lesson>/lesson.source.mjs`,
  a function of helpers (`h2`, `p`, `code`, `callout`, `image`, `challenge`) that
  `content/tools/build-lesson.mjs` turns into a Portable Text document
  (`lesson.sanity.json` for Sanity, `lesson.payload.json` for local Payload).
- `lesson.vi.mjs` is a full Vietnamese rewrite of the same structure, built with `--locale vi`.
- `components/ui/portableTextRenderer.jsx` maps block `_type` to a component. Unknown types
  are skipped (`onMissingComponent={false}`). `components/learning/[id]/lessons.jsx`
  passes extra types (`challengeEmbed`).
- No block type has a schema file in this repo. `cloudinaryImage` is produced by the build
  tool, drawn by the renderer and read by `lib/media/cloudinaryReferences.mjs` (finds
  referenced assets); `challengeEmbed` is also read by `challengeSection.jsx`. Local Payload
  stores `content` as plain JSON. A new block type needs the build tool and the renderer.
- 46 lessons have 48 static diagrams. 14 of them are system flows (list below).
- No animation library is installed. React 19, Next 16, Tailwind 4, `react-icons` are.
- The theme (`app/globals.css`) has `--primary`, `--success`, `--warning`, `--info`,
  `--destructive`, `--card`, `--border`, `--foreground`, `--muted-foreground` for light and
  `.dark`.

## Approaches considered

| | What | Trade-off |
|---|---|---|
| A | One diagram kind, "system flow", for the ~14 flow lessons. Other diagrams stay PNG. | Small engine, early result. Covers about 30% of diagrams. |
| B | Three kinds: flow, timeline, state machine, for ~32 lessons. | Covers about 67%. Roughly 2.5 times the work; timeline is a different drawing. |
| C | A hand-written animation per diagram, all 48. | Best per lesson. 48 one-offs, hard to translate and to keep in step with the text. |

**Picked: A now, built so B can follow.** The user agreed to one design delivered in two
rounds. While designing the look, the flow kind became isometric 3D blocks, which timelines
cannot reuse, so this document specifies round 1 completely and leaves timelines to their
own design. State machines can reuse this engine (see "Later").

## Decisions the user made

1. Scope: the lessons that already have a diagram, not all 388.
2. Install one animation library: `motion`. Not React Flow, not GSAP, no auto-layout library, no chart library.
3. The reference image is a layout reference only. The design uses the site's own theme.
4. Blocks are 3D (isometric), with smooth rounded corners.
5. Blocks drop in from above when added, lift away when removed, and all lift and drop again on replay.
6. Arrows are drawn inside the picture and never hidden under a block. The gap between an
   arrow end and the block outline is the same at both ends.
7. Arrows animate when they appear.
8. A block shows an effect when a request reaches it, by state.
9. Tags are colour-coded by type, and placed so they do not cover a line.
10. Dark theme must not swallow lines, outlines and colours. Contrast ratios must be measured.
11. There is no Sanity Studio or schema outside this repo that validates lesson block
    types, so `flowDiagram` needs no schema work.

## The design

Reference mockup (throwaway, not product code):
`.superpowers/brainstorm/1844-1796346306/content/flow-3d-v5.html`. It shows the look and
every motion below. Where this text and the mockup differ, this text wins.

### Scene

- Isometric 2:1 grid drawn faintly behind everything.
- A node sits on a grid cell `at: [gx, gy]`. Screen position:
  `x = ox + (gx - gy) * U`, `y = oy + (gx + gy) * U / 2`.
- Draw order: grid, ground shadows and rings, arrows, blocks (back to front by `gx + gy`),
  then the travelling dot, tags above blocks and status badges on top.
- The `viewBox` is computed from the nodes' extent plus padding, so a flow of any size fits.

### Node kinds

| Kind | Shape | Colour token | Label |
|---|---|---|---|
| `service` | rounded box, icon on the top face | `--primary` | on the front |
| `store` | cylinder | `--success` | on the top |
| `queue` | rounded box with three bars | `--warning` | on the front |
| `actor` | low slab with a phone on it | `--muted-foreground` | in a tag under it |

Each box has three faces mixed from its colour and `--card`: top lightest, left, right darkest.

### Arrows

- An arrow joins two nodes. It runs along the straight line between their ground points
  but starts and ends **14 px outside each block's real outline** (ray against the outline
  polygon; the cylinder has its own outline). Equal gap at both ends.
- `both: true` draws a head at each end (request and response on one link).
- Appearing: a one-way arrow shoots out from its source with the head leading; a two-way
  arrow grows from its middle to both ends; its tag drops in after the line is drawn.
- Removing: the line turns `--destructive` and dashed, then retracts.
- While a dot travels an arrow, dashes in the dot's colour run along it in the travel direction.

### Travelling dot

One dot per step, from arrow start to arrow end. Colour by kind: `req` `--primary`,
`res` `--success`, `evt` `--warning`. A step marked `lost` stops the dot mid-arrow, where
it turns `--destructive`, swells and fades.

### Block states

Triggered by a step's `effect` on one node. Each has a short text label in a badge above the block.

| State | Motion | Colour |
|---|---|---|
| `recv` | block presses down, a ring spreads on the ground | `--primary` |
| `work` | arc spins around the icon, block lifts slightly | `--primary` |
| `ok` | top face flashes, ring, badge with a check | `--success` |
| `err` | block shakes, top face flashes, badge with a cross | `--destructive` |

State is never shown by colour alone: the badge always carries a mark and words.

### Tags

| Tag | Shape | Colour | Example |
|---|---|---|---|
| link, `http` | round | `--primary` | `HTTPS` |
| link, `sql` | round | `--success` | `SQL` |
| link, `event` | round | `--warning` | `publish`, `consume` |
| link, `job` | round | `--info` | `poll` |
| resource, `table` | square | `--success` | `topups + outbox` |
| resource, `topic` | square | `--warning` | `wallet-events` |
| actor name | round | `--muted-foreground` | `Customer` |

A tag has a tinted fill, a border and a marker in its colour, and text in `--foreground`.
Tables share the colour of `sql` links, topics the colour of `event` links.

**Legend.** The figure has a translated legend (`shell.portableText` keys `flowLegendDots`,
`flowLegendReq`, `flowLegendRes`, `flowLegendEvt`, `flowLegendLost`, `flowLegendLinks`,
`flowLegendHttp`, `flowLegendSql`, `flowLegendEvent`, `flowLegendJob`,
`flowLegendResources`, `flowLegendTable`, `flowLegendTopic`). It lists only the kinds the
flow uses (`lost` only if a step is lost).

**Placement.** Resource tags are placed first, under their block; then link tags. Each tag
tries a list of candidate spots in order and takes the first whose box clears every arrow
by 8 px and overlaps no block and no earlier tag. Link candidates: above then below the
line, at 50%, 40%, 60% of its length, then 10 px further out. If no candidate is free the
first one is used **and the build fails** with the tag's name, so an author fixes the
layout instead of shipping an overlap.

### Colours and contrast

The flow uses theme tokens only. In `.dark` the accent for `--primary` uses the value of
`--ring` (`#A78BFA`), because dark `--primary` (`#7C3AED`) is 3.00:1 on `--card`.

| Setting | Light | Dark |
|---|---|---|
| Lines, outlines, arrowheads, icons | `#2A2536` | `#DCD6EA` |
| Face mix of colour into `--card` (top / left / right) | 16 / 30 / 44% | 28 / 36 / 44% |
| Tag fill mix | 13% | 24% |
| Text on a status badge | `#FFFFFF` | `#100E15` |
| Ground shadow | `#2A2536` | `#000000` |

Measured WCAG ratios with those values (script: relative luminance, sRGB mix):

| Pair | Minimum | Lowest in light | Lowest in dark |
|---|---|---|---|
| Label on any block face | 4.5 | 8.95 | 4.83 (queue, right face) |
| Tag text on tag fill | 4.5 | 14.96 | 8.26 |
| Badge text on state colour | 4.5 | 5.02 | 6.93 |
| Line and outline on `--card` | 3 | 14.83 | 12.09 |
| Tag border on `--card` | 3 | 5.02 | 6.28 |
| Dot on `--card` | 3 | 5.02 | 6.18 |

The mockup's dark right face was 58% and failed (3.40 on queue). 44% is the fix above.

The state tint over a block's top face is capped at `TINT_MAX = 0.35` (`lib/flow/tags.mjs`),
so a store label under the strongest tint keeps 4.5:1.

A unit test recomputes these ratios from the same colour values the component uses and
fails below the minimum. It covers light and dark, and a store label under the tint.

### Playback

- A flow is an ordered list of steps. Each step has a duration and a caption.
- One clock drives everything. The picture at time `t` is a pure function of `t`, so pause,
  replay and jumping to a step need no extra state.
- Controls in the figure header: Play/Pause, Replay, Previous step, Next step, Full screen.
- Under the picture: the current step number and caption, and one progress segment per step.
  Each segment is a button that jumps to its step.
- A jump (Previous, Next, a progress segment) does not snap. The step counter changes at once.
  The travelling dot, flow dashes, state badge, ring and spinner fade out within 180 ms.
  Blocks, arrows and tags that are on one side of the jump only fade over 250 ms. The picture
  then holds still for 250 ms, and the clock plays from the start of the target step.
- Jumps coalesce: each one counts from the last requested step, so N presses of Next move N
  steps. Only the latest jump's fade and hold run. A press for the step already being jumped to
  does nothing. Play and Replay cancel a running jump. Pause lets it finish and keeps the clock
  stopped at the target step; Play resumes from there.
- Full screen covers the browser page, not the device screen (no Fullscreen API): the figure
  becomes a fixed layer over the viewport on the card surface and the page stops scrolling. The
  picture grows to the height left by the header, caption, progress and legend rows, and its
  text grows with it. Esc or the button leaves it.
- Starts playing once when at least half of it scrolls into view. Ends on the last step and
  stays there. It does not loop.
- Replay: every block lifts away, the clock returns to 0, the first step drops them in again.
- Pauses when the tab is hidden or the figure leaves the viewport.

### Reduced motion and access

- With `prefers-reduced-motion: reduce` nothing moves on its own. The figure shows the
  finished scene of the current step. Previous, Next and the progress segments change steps
  at once, with no fade, hold or play.
- The SVG has `role="img"` and the block's `alt` as its accessible name.
- All step captions are in the DOM as an ordered list; the current one is marked and
  announced politely when the learner changes step by hand (not during autoplay).
- Controls are real buttons, reachable and operable by keyboard, with translated labels
  (`shell.portableText` namespace, where the renderer's other strings live).
- The progress segments are a group named "Step progress", one button per step ("Go to step
  n"), with `aria-current="step"` on the current one. Only the current segment is in the tab
  order. Left and Right jump to the previous and next step, Home and End to the first and
  last, and the focus moves with the jump. Each button is at least 1.5rem tall around the
  4px bar.

### Small screens

The SVG has an inline `min-width` of 0.8 x its viewBox width, inside a horizontally
scrollable wrapper, so text never shrinks below 0.8 scale. A flow is at most 870 units
wide (build check), so a 702 px lesson column (702 / 870 = 0.81) never scrolls; phones
scroll sideways at scale 0.8. Controls and captions sit outside the scroller at full width.

**Measured text sizes.** At the 702 px column the outbox flow renders block labels at
about 11.4 px, tag text at about 10.6 px and badges at about 10.6 px (font sizes 14 / 13 /
13 units). Tag width is `tagWidth = 7.8 x chars + 32` with `TAG_H = 24`; badge height is
`BADGE_H = 26`.

### Authoring

A flow lives in its own file so the English and Vietnamese lessons share one structure.

`content/courses/<course>/<lesson>/flows/<name>.mjs`:

```js
export default {
    title: "From dual write to outbox",
    nodes: [
        { id: "client", kind: "actor", label: "Customer", at: [0, 3] },
        { id: "api", kind: "service", label: "Top-up API", icon: "globe", at: [2, 3] },
        { id: "db1", kind: "store", label: "PostgreSQL", at: [2, 1], resource: { kind: "table", label: "topups" } },
        { id: "kafka", kind: "queue", label: "Kafka", at: [4, 3], resource: { kind: "topic", label: "wallet-events" } },
        { id: "relay", kind: "service", label: "Relay", icon: "repeat", at: [4, 1] },
    ],
    links: [
        { from: "client", to: "api", kind: "http", label: "HTTPS", both: true },
        { from: "api", to: "db1", kind: "sql", label: "SQL", both: true },
        { from: "api", to: "kafka", kind: "event", label: "publish" },
        { from: "db1", to: "relay", kind: "job", label: "poll" },
    ],
    steps: [
        { caption: "The API writes to PostgreSQL, then publishes to Kafka itself.",
          add: ["client", "api", "db1", "kafka"], connect: ["client-api", "api-db1", "api-kafka"] },
        { caption: "A customer tops up 200,000 VND.",
          send: { from: "client", to: "api", kind: "req" }, effect: { node: "api", state: "recv", label: "request in" } },
        { caption: "A deploy restarts the service between COMMIT and publish. The event is gone.",
          send: { from: "api", to: "kafka", kind: "evt", lost: true }, effect: { node: "api", state: "err", label: "service restarted" } },
        { caption: "Fix: the API no longer writes to Kafka.", disconnect: ["api-kafka"] },
        { caption: "Add an outbox table in the same database and a relay that reads it.",
          add: ["relay"], connect: ["db1-relay"], resource: { db1: "topups + outbox" } },
    ],
};
```

- A link's id is `<from>-<to>`.
- A step may combine `add`, `connect`, `disconnect`, `remove`, `send`, `effect`, `resource`.
- In the lesson: `flow("outbox", { alt, caption })`, where `alt` describes the whole
  diagram in words (the existing image `alt` texts are a starting point).
- Vietnamese: `flow("outbox", { alt, caption, text: { ... } })` in `lesson.vi.mjs`, where
  `text` replaces every learner-visible string by path: `title`, `nodes.<id>`,
  `resources.<id>`, `links.<id>`, `steps.<n>.caption`, `steps.<n>.effect`,
  `steps.<n>.resource`. Protocol words an engineer reads in English (`HTTPS`, `SQL`,
  `publish`) may be left out of `text` only if listed in the flow file as `keep: [...]`.

**Build checks** (`build-lesson.mjs` throws, as it does today for a missing image).
`validateFlow` (`lib/flow/validate.mjs`) enforces, in this order:

- Shape: flow, nodes, links and steps are the right types; node `at` is two integers.
- Node id matches `^[A-Za-z]\w*$` (ids build link ids and `url(#...)` references).
- `kind` is required on every node, link and send; unknown node, link, send or resource
  kind, state or icon is refused; an actor has no resource.
- Duplicate node id; two nodes on one cell; no steps; a step `ms` that is not a positive number.
- Every node has a label; the flow is at most 870 units wide.
- Node label at most 15 characters; effect label at most 24; every link, resource and
  effect has a label.
- Link ends exist, link id is unique, and the link has room for an arrow (at least 40 units).
- Every step has a caption; every id a step names exists.
- Step walk, per step in this order: `add`; `connect` (both ends on stage); `send`
  (both nodes on stage, a connected link either way, a one-way link not sent backwards);
  `effect` (node on stage); then `disconnect`; then `remove` (refused while a link of the
  node is still connected).
- Every tag has a free spot.

In a translation (`translateFlow`): a string with no entry in `text` and not in `keep`,
and a `text` key that matches nothing, both throw. The flow is validated again after translation.

The block stored in the lesson document is `{ _type: "flowDiagram", _key, name, alt,
caption, title, nodes, links, steps }` with the translated strings already merged in.

### Rendering

- `portableTextRenderer.jsx` gets a `flowDiagram` type. The component is loaded with
  `next/dynamic` so `motion` and the engine are downloaded only by lessons that contain a
  flow. `flowBlock.jsx` imports no engine code (no `motion`, no `lib/flow`, no `flow.css`);
  those load with `flowDiagram.jsx`. While the chunk loads, the poster holds the space; a
  flow with no poster shows a plain box 20rem high (`minHeight`), not the final height, so
  the page shifts when the chunk lands (see "Later").
- `motion` supplies the clock (one animated value with pause, play and seek), in-view
  detection and the reduced-motion flag. Geometry, tag placement and the scene-at-time
  function are plain modules with no React, so they are unit-tested directly and the
  placement module is shared by the build check and the browser.
- Icons come from `react-icons/lu` through a fixed name-to-icon table.
- The component is client-only (`ssr: false`); the lesson body is already rendered on the client.
- **Fallback image.** When the flow replaces an existing `image(...)`, the block also
  carries that image as `poster: { url, width, height }` (from the same media manifest,
  via `flow("outbox", { alt, caption, poster: "outbox-relay-consumer" })`). The poster is
  what the learner sees while the chunk loads, if it fails to load, and inside the
  renderer's error boundary if the flow data cannot be drawn. A flow with no poster shows
  the 20rem empty box in those cases.
- **Deploy order.** The app release that knows `flowDiagram` ships before any lesson
  content that uses it is pushed. An older app skips the unknown block and shows no
  diagram, as it does for any unknown block today.

### Rollout

1. Engine, block type, build checks, tests, and one lesson:
   `nodejs-high-performance/06-transactional-outbox` (`outbox-relay-consumer`), English and Vietnamese.
   To fit the 870-unit width budget its layout moved `db2` to `[6, 5]`.
2. The other 13 flows, each replacing its `image(...)`:

| Course | Lesson | Image replaced |
|---|---|---|
| nodejs-high-performance | 01-race-condition-distributed-lock | `redis-lock-flow` (the two other images stay) |
| | 02-event-loop-async-pitfalls | `event-loop-phases` |
| | 04-idempotency-keys | `idempotency-key-flow` |
| | 08-cache-stampede-single-flight | `stampede-vs-single-flight` |
| | 09-streams-backpressure | `backpressure-pipeline` |
| javascript-async-architecture_2026100901 | 01-event-loop-execution-order | `event-loop-queues` |
| | 03-cancellable-sleep | `cancellable-sleep-paths` |
| | 05-unhandled-rejections | `promise-rejection-lifecycle` |
| | 10-async-generators-pagination | `lazy-pagination-pull` |
| | 11-web-streams-ndjson | `ndjson-stream-pipeline` |
| | 12-async-queue-producer-consumer | `bounded-queue-states` |
| | 15-event-listener-leaks | `listener-leak-retainers` |
| | 18-capstone-sync-client | `sync-client-architecture` |

`02`, `03` and `05` are a cycle and two decision flows. If one does not read well as
blocks and arrows once written, it keeps its image; that is the author's call per lesson.

The PNGs stay in `assets.json`; nothing is deleted from Cloudinary.

## Calls made by the designer (not decided by the user; correct any of them)

- Step captions are kept and are required.
- Autoplay once on scroll into view, no loop.
- Previous and Next buttons are added (the user asked for pause and replay). They are what
  makes reduced motion usable.
- With motion off the figure shows the same SVG, still, not the PNG. The PNG is kept as a
  loading and failure fallback only (`poster`).
- The implementation plan written from this document covers rollout step 1 only. Step 2
  (13 lessons of content) gets its own plan after the first lesson is reviewed in the app.
- Colours come from CSS variables and `color-mix`, not a JS palette. The values this
  design adds (line colour, face and tag mix percentages, badge text, shadow, dark accent)
  are new CSS variables for `:root` and `.dark` in the flow's stylesheet. The contrast test
  parses that stylesheet and `app/globals.css`, so it reads what the browser reads.
- The story style "broken design first, then fix" is allowed, not required. A flow may
  just show the correct path.
- Flow definition in a separate `flows/<name>.mjs` file with a `text` map for translation.
- A tag that cannot be placed fails the build.
- SVG minimum width 0.8 x viewBox width with horizontal scroll on phones; flows at most 870 units wide.
- Dark accent uses `--ring`; dark face mixes are 28 / 36 / 44%.
- `job` links use `--info` (blue), not the cyan of the mockup, to stay inside the theme.
- `.superpowers/` is added to `.gitignore`.

## Left to the builder

- Exact timings and easing; the mockup's values are a starting point.
- How `motion` is imported to keep the lesson bundle small, and its exact version. Confirm
  React 19 support and measure the added size before merging.
- File layout under `components/` and `lib/`.
- Whether tag placement runs only at build time (positions stored in the block) or also in
  the browser. Stored positions are simpler if text width can be estimated reliably for
  both languages; otherwise place in the browser.
- The set of icon names.

## Constraints

- `build-lesson.mjs` helpers are synchronous and a flow file is an ES module: the build
  must load the lesson's `flows/*.mjs` before it calls the lesson source.
- Project test and lint rules apply: Vitest with jsdom, ESLint. The lint baseline has
  known existing problems; add none.
- No change to challenge, progress or submit behaviour.
- A lesson without a flow must download no new JavaScript.

## Later

- **State machines** (2 lessons: circuit breaker, async state machine): a `state` node kind
  and curved self-links on this engine. Small follow-up.
- **Timelines** (about 16 lessons): separate design and mockup round.

Open items from round 1:

- The loading box (20rem) is not the final height: the page shifts when the chunk lands.
- State badges can briefly cover link tags: check each new flow by eye with reduced motion.
- The browser does not re-validate a CMS block: a hand-edited block with a bad `kind` draws wrongly instead of falling back to the poster.
- The `payload-sync.mjs` staleness rule (rebuild when `flows/*.mjs` changes) has no test.
- The replay-race test waits 800 ms of real time.
- The poster PNG of the outbox lesson still shows the old layout.
- Tests are missing for autoplay, clock advance and pausing.
