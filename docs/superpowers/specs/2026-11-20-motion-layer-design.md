# Motion layer

Status: BUILT (2026-11-20) on `feat/motion-layer`, tests green; "Done means" item 8 (the browser walk) is open for the signed-in flows: coding run and submit, quiz, rewards, like. Approved by the user 2026-11-20. Written at the user's request ("update plan") from their pasted "Master plan: complete UI/UX redesign and motion experience optimization". The user chose the scope (motion layer only) and the approach (CSS-only). Choices marked *my call* were made for them and can be corrected.

## Why

CodeDev answers a learner's actions correctly but flatly. A failed test and a passed test arrive the same way, a quiz question replaces the last one with no sense of direction, EXP jumps to its new value, and loading blocks pulse instead of moving. Each page that does animate picks its own duration and curve, so the product does not feel like one thing.

The pasted master plan asked for a full redesign. Checked against the code on 2026-11-20, about half of its audit was already built (ranking podium, quiz key hints, Ctrl/Cmd+Enter, Output/Tests tabs, the next-action card, stagger entrance, the reduced-motion rule, every colour and shadow token). `docs/ui-ux/UI_UX_MASTER_PLAN.md` also says to keep the current visual language. What is really missing is motion: shared tokens, and feedback at the moments that matter to a learner.

## Goals

1. One set of motion tokens (durations, easing curves, named animations) that every new animation uses.
2. Shared primitives feel physical: a button gives under a press, a skeleton shimmers, dialogs and sheets arrive and leave on the same curves.
3. The learning workspace answers a result: a pass pops, a failure shakes, a quiz question arrives from the side the learner moved to.
4. A reward is visible where it lands: the EXP bar sweeps and the numbers count up.
5. Small rewards elsewhere: a like bounces, a course or blog card lifts under the pointer.

## Non-goals

- Layout or visual redesign of any page: ranking podium restage, catalog quick-filter bar, workspace header, mobile bottom action bar, home streak widget.
- Touch target sizes, the blog tag-row fade mask, the typography scale. Real findings, but not motion; they belong in `docs/ui-ux/IMPLEMENTATION_ROADMAP.md`.
- Confetti, a spinning ring on empty states, hover scale on buttons, a "wind-up" rotation on the Run icon, a press animation on `Kbd`. *(my call: decoration that carries no state)*
- A sliding tab indicator. It needs measured positions in JS; the current fade stays.
- Exit animations for elements that unmount outside Radix (a removed filter chip just disappears).
- `backdrop-blur` on dialog and sheet overlays. *(my call: a full-viewport blur is a paint cost, not motion)*
- Retiming motion that already exists: `.animate-enter`, `.page-enter`, the chat typing dots, the admin keyframes, the theme-switch view transition.
- Any change to reward logic, the order of toast and level-up dialog, auth, routing, i18n keys, queries or server actions.

## Anti-goals

- A new dependency. `package.json` gains nothing.
- `transition-all` anywhere new (`docs/ui-ux/DESIGN_SYSTEM_SPEC.md` section 5).
- Motion that moves layout. Only `opacity`, `translate`, `scale`, `transform` and `box-shadow` animate.
- Motion that still plays for a learner who asked for reduced motion.
- An animation that replays when nothing happened (a tab switch, a re-render, a page revisit).

## Constraints

- Next.js 16 App Router, React 19, Tailwind CSS v4 with `tw-animate-css`, shadcn/ui copies in `components/shadcn/`.
- `app/globals.css` keeps its cascade: `@layer theme, base, components, utilities`. Cross-cutting motion rules live in the `components` layer, next to `.animate-enter`.
- The reduced-motion rule at `app/globals.css:543` sets every animation and transition to `0.01ms` and one iteration. Every new animation must be correct under it: its end state must be the element's normal state.
- That rule only shortens time. A state change that moves an element (the hover lift, the press scale) would still jump into place, so those classes carry `motion-safe:`, as the like button's press already does (`components/blog/postActions.jsx:101`).
- Tailwind v4 writes `scale-*` and `translate-*` as the `scale` and `translate` CSS properties, so a transition list must name those, not only `transform`. The plain `transition` utility already covers them.
- Tailwind v4 applies `hover:` only where the device can hover, so hover lifts need no extra media query.
- Editor surfaces use the `editor-*` tokens; nothing in the workspace takes page tokens.
- Baseline: the full test suite takes 5 to 10 minutes on local Postgres, and `eslint .` reports 42 problems before this work.

## Approaches

1. **CSS-only (chosen by the user).** Tokens in `app/globals.css`, class-string edits in the shared primitives, `tw-animate-css` keeps driving Radix enter and exit, and one small `requestAnimationFrame` hook for the count-up. No dependency; the existing reduced-motion rule covers the animations, and `motion-safe:` covers the two state-driven moves. Limits: no exit animation for non-Radix unmounts, and "spring" means a bezier curve, not physics.
2. **The `motion` library.** Real springs, exit and layout animation. Rejected: a new client dependency against the plan's own rule, and two motion systems side by side.
3. **View Transitions API plus tokens.** Would carry a lesson row into the workspace. Rejected: uneven browser support, a clash with the theme-switch rule that turns off root view-transition animation (`app/globals.css:532`), and it is hard to test.

## Design

### 1. Tokens (`app/globals.css`)

Durations in `:root`, shared by both themes:

| Token | Value | Used for |
|---|---|---|
| `--duration-instant` | 100ms | press, release |
| `--duration-fast` | 160ms | hover, colour, small controls |
| `--duration-normal` | 240ms | dialog open, slide, shake, sheet close |
| `--duration-slow` | 360ms | sheet open, pop |
| `--duration-count` | 600ms | count-up and bar sweep |

Easing curves, so Tailwind generates `ease-standard`, `ease-enter`, `ease-exit`, `ease-spring`, `ease-bounce`. The raw values sit in `:root` as `--curve-*` and `@theme inline` maps `--ease-*: var(--curve-*)`, the way every colour is mapped *(plan's call, 2026-11-20: a named animation must reach its curve at run time)*:

| Token | Value |
|---|---|
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` |
| `--ease-enter` | `cubic-bezier(0, 0, 0.2, 1)` |
| `--ease-exit` | `cubic-bezier(0.4, 0, 1, 1)` |
| `--ease-spring` | `cubic-bezier(0.16, 1, 0.3, 1)` |
| `--ease-bounce` | `cubic-bezier(0.34, 1.56, 0.64, 1)` |

Named animations in `@theme inline` as `--animate-*`, with their keyframes beside the existing `cd-enter`:

| Utility | Keyframes | Motion |
|---|---|---|
| `animate-shake` | `cd-shake` | `translate` x: 0, -4px, 4px, -4px, 4px, 0 over `--duration-normal`, once |
| `animate-pop` | `cd-pop` | `scale` 0.8, 1.2, 1 over `--duration-slow` with `--ease-bounce`, once |
| `animate-shimmer` | `cd-shimmer` | a light band crosses left to right, 1.6s, linear, infinite |
| `animate-sheen` | `cd-shimmer` (shared) | the same band, once, over `--duration-count` |
| `animate-slide-in` | `cd-slide-in` | `opacity` 0 to 1 and `translate` x from `var(--slide-from, 16px)` to 0 over `--duration-normal` with `--ease-spring` |

Components use the tokens and utilities; no raw millisecond or bezier value appears in a component. Durations are used as `duration-(--duration-fast)`. *(my call: the plan's `--duration-stagger` is dropped, since `.animate-enter` already staggers at 45ms and is not retimed.)*

### 2. Shared primitives (`components/shadcn/`)

- **`button.jsx`.** The base string swaps `transition-all` for `transition` and adds `motion-safe:active:scale-[0.98]` beside the existing `active:translate-y-px`, at `--duration-instant`. The `link` variant, which already cancels the translate, also cancels the scale. Every button in the product, admin included, gets the press.
- **`skeleton.jsx`.** `animate-pulse` goes. The block keeps its base colour (`bg-muted-foreground/20`, about 2:1 on every surface) and a lighter band crosses it. The band is a pseudo-element moved with `translate`, clipped by `overflow-hidden`, so the 319 uses in 67 files cost no repaint. Under reduced motion the block is a still, plain rectangle. Callers that pass their own `className` must keep working. The 6 hand-written `animate-pulse` blocks in `components/ui/loading.jsx:14-23` (the only ones outside this file) become `Skeleton`; that file's `[&>*]:![animation:none]` on the wrapper is there to stop `.page-enter`, and must not stop the shimmer.
- **`dialog.jsx` and `alert-dialog.jsx`.** Same fade and zoom as today. Open: `--duration-normal` with `--ease-spring`. Close: `--duration-fast` with `--ease-exit`. *(my call: 160ms close instead of the plan's 180ms, to stay on tokens.)*
- **`sheet.jsx`.** Same slide directions. Open drops from 500ms to `--duration-slow` with `--ease-spring`; close drops from 300ms to `--duration-normal` with `--ease-exit`. *(my call: on tokens, not the plan's 260ms.)*
- Popover, dropdown menu, tooltip, select and tabs are unchanged.

### 3. Learning workspace (`components/learning/[id]/challenges/`)

- **`codingChallenge.jsx`, test results.**
  - **Run** opens the Output panel (`:313`), so its feedback lands there, on the summary line (`:683`). The line gains a leading `StatusIcon`. When every sample passed, the icon pops once. When any sample failed, errored or timed out, the line shakes once. *(my call: the Tests panel is hidden during a run, so a pop on its icons would never be seen.)*
  - **Submit** opens the Tests panel (`:352`). When the verdict arrives, every passed `StatusIcon` there pops once on a pass, and the test list shakes once otherwise. *(final review, 2026-11-20: with a code runner the hidden rows get no result of their own, so a pop "as each hidden test passes" never showed in production; the verdict now drives the panel.)*
  - The submission result card (`:769`) pops its icon on `passed` and shakes once on not passed. In the expanded workspace the card is covered (`fixed inset-0 z-50`, `:571`); the Tests panel icons carry the feedback there, and the card is not moved. *(my call)*
  - These play when a result arrives, and only then: not on a switch between the Output and Tests tabs (Radix unmounts the hidden panel), not on a re-render, not when a stored result is shown on a later visit.
  - The `aria-live` regions already announce results; motion adds nothing a screen reader needs.
  - The editor itself never shakes, and the typed code is never touched.
- **`quizChallenge.jsx`, question change.**
  - When `currentStep` changes, the question block arrives with `animate-slide-in`: from the right when the new step is higher, from the left when lower. This holds for Next, Back, the step dots, and the jump to the first unanswered question.
  - The first question on load does not slide.
  - Keyboard focus ends where it ends today after each of those actions. The Next and Back buttons are not re-mounted by the slide.

### 4. Rewards (`components/ui/level.jsx`, `components/ui/navbar.jsx`, new `hooks/useCountUp.js`)

A reward lands while the learner is in the workspace or on a shell page, so the motion goes on the two surfaces visible there: the navbar stats block (`navbar.jsx:285-308`, which draws its own bar and figures) and `LevelPointsChip` (`level.jsx:162`, shown in the workspace and course detail). *(my call: the profile pages and the home overview are left alone. No reward lands on the profile, and home is one more file for a rare case.)*

- **Bar sweep.** When `percent` rises after the first render, one `animate-sheen` band crosses the filled part of the bar: in `ExpProgress` (the chip's compact bar) and in the navbar's bar. The width transition that exists stays; the navbar's `transition-all` becomes a width transition. No sweep on first render, on a fall, or at max level. Whether the navbar reuses `ExpProgress` is the builder's choice.
- **Count-up.** `useCountUp(value)` returns a number that moves from the previous value to the new one, up or down, over `--duration-count` with an ease-out curve, using `requestAnimationFrame`.
  - The first render shows the value at once.
  - A new value mid-count restarts from the number on screen.
  - It returns integers only.
  - When `prefers-reduced-motion: reduce` matches, it returns the new value at once. The CSS rule does not reach JS, so the hook checks `matchMedia` itself.
  - It cancels its frame on unmount.
- **Where it counts.** The points figure in `LevelPointsChip`; in the navbar block, the points, the EXP total and the "to next level" figure (which falls on a reward and rises on a level-up). Below `sm` the chip hides its bar, so only its points figure moves. Numbers still go through `toLocaleString(locale)` and keep `tabular`. The `aria-label` values stay the final numbers, never the moving ones.
- `announceRewards`, `rewardsStore` and the level-up dialog are not edited. The count-up follows whatever the `userQueries.me` data does.

### 5. Like and cards

- **`components/blog/postActions.jsx`.** The heart pops once when the learner's own press turns the like on. Not on unlike, not on load, not when the server confirms a state the button already shows, and not on the read-only count shown on the learner's own post. The press scale the button already has (`:101`) stays as it is.
- **`components/course/courseItem.jsx` and `components/blog/postCard.jsx`.** On hover the card rises 2px (`motion-safe:hover:-translate-y-0.5`) and takes `shadow-sm`, over `--duration-fast` with `--ease-spring`. The transition names its properties. What each card does on hover today stays (the course card's border colour and cover zoom; the post card has no zoom and gains none). *(my call: `shadow-sm`, not the plan's `shadow-md`, because section 5 of the design system spec keeps larger shadows for overlays.)*
- `components/home/nextActionCard.jsx` does not lift; it is a panel, not a grid card.

### 6. Documentation

`docs/ui-ux/DESIGN_SYSTEM_SPEC.md` section 5, row "Motion", is replaced by the token tables above and three rules: use tokens only; animate only `opacity`, `translate`, `scale`, `transform`, `box-shadow`; every animation must end in the element's normal state.

## Done means

1. `package.json` dependencies are unchanged.
2. No component file contains a raw duration or bezier for the motion added here, and `transition-all` appears in no file this work touched.
3. With reduced motion emulated in the browser: no shimmer, shake, pop, slide, sweep or lift is visible, and the reward numbers jump straight to their value.
4. Each animation in sections 3 to 5 plays once per event and does not replay on a tab switch, a re-render or a revisit.
5. Keyboard path through a quiz (number keys, Next, Back, step dots) leaves focus where it is today.
6. `useCountUp` has a unit test covering: first render, a rise, a fall, a change mid-count, reduced motion, unmount.
7. The existing test suite passes, and `eslint .` reports no problem beyond the 42 that exist.
8. Checked in the browser in both themes at 375 and 1440 px: a button press, a loading list, a dialog, a sheet, a passing run, a failing run, a quiz forward and back, a like, a card hover, and one completed lesson for the reward numbers.

## Order of work

1. Tokens, keyframes and the design system doc.
2. Primitives: button, skeleton, dialog, alert dialog, sheet.
3. Workspace: coding results, quiz slide.
4. Rewards: `useCountUp` with its test, bar sweep.
5. Like and card lift.
6. The checks in "Done means".

Each step is its own commit and leaves the app working.

## Left to the builder

- How an animation is limited to "when a result arrives" (a key on a run id, a flag set by the handler, or another way).
- How the quiz slide is triggered without moving focus.
- The exact keyframe percentages, and the band's colour and width, as long as both themes read well.
- Whether any `Button` caller leans on `transition-all` for a size change; if one does, it names that property itself.
- Confirming in a build that the `@theme inline` tokens produce the `ease-*` and `animate-*` utilities.
- Before the first task that changes what a learner sees, write the UI checklist beside the plan, as earlier plans did (`docs/superpowers/plans/*.ui-checklist.md`).

## My calls to check

- Branch: `feat/motion-layer` from `main`, started after the uncommitted work on `feat/i18n-content` (`.env.example`, `docs/environments.md`, `lib/db.js`) is committed or stashed.
- The pasted master plan is not saved in the repo; this document replaces it. Its out-of-scope findings are listed under Non-goals so they are not lost.
- Sheet and dialog timings sit on tokens instead of the plan's 260ms and 180ms.
- Card hover uses `shadow-sm`.
- Run feedback lands on the Output summary line, which gains a leading status icon.
- Reward motion goes on the navbar block and the workspace chip, not on the profile or home.
- The reward sequence (toast, then dialog) is unchanged; the plan wanted the count-up to finish before the level-up dialog opens.
