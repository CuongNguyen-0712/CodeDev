# Motion Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give CodeDev one set of motion tokens and use them for press, loading, overlay, result, quiz, reward, like and card-hover feedback.

**Architecture:** CSS-only. Raw durations and curves live in `:root`; `@theme inline` maps them to `ease-*` and `animate-*` utilities; components change class strings. The only new JS is `hooks/useCountUp.js` and small "play once" state in four components.

**Tech Stack:** Next.js 16, React 19, Tailwind v4, `tw-animate-css` 1.4, vitest + Testing Library (jsdom via `// @vitest-environment jsdom`).

**Spec:** `docs/superpowers/specs/2026-11-20-motion-layer-design.md`
**UI checklist:** `docs/superpowers/plans/2026-11-20-motion-layer.ui-checklist.md` (walk it in Task 9)

## Global Constraints

- `package.json` dependencies do not change.
- Motion added here uses tokens only: `duration-(--duration-*)`, `ease-standard|enter|exit|spring|bounce`, `animate-shake|pop|shimmer|sheen|slide-in`. No raw millisecond or bezier value in a component.
- No `transition-all` in any file a task touches.
- Only `opacity`, `translate`, `scale`, `transform` and `box-shadow` animate. Tailwind v4 writes `scale-*` and `translate-*` as the `scale` and `translate` properties.
- Every keyframe ends in the element's normal state (no `to` block that leaves a value behind, no `forwards`).
- A move driven by state (hover lift, press scale) carries `motion-safe:`.
- Workspace surfaces use `editor-*` tokens only. Icons come from `react-icons/lu`.
- No new or changed i18n keys. No edit to `announceRewards`, `stores/rewardsStore.js`, queries, mutations or server actions.
- Tests: iterate with `npx vitest run <file>`; lint only changed files with `npx eslint <files>`. The full suite takes 5 to 10 minutes on local Postgres and `eslint .` has 42 problems before this work.
- Commits: one per task, message style `feat(ui): ...`. Stage only the files the task names.

## Before Task 1

`main` is 91 commits behind `feat/i18n-content` and lacks the code this plan edits, so the base is `feat/i18n-content` at `831e17ba`, not `main` (the user chose a worktree, 2026-11-20). The work runs in `.claude/worktrees/motion-layer` on `feat/motion-layer`; the main checkout and its uncommitted files are not touched. Where a later step says `main`, read `831e17ba`. Commit the three documents first:

```bash
git worktree add .claude/worktrees/motion-layer -b feat/motion-layer 831e17ba
git add docs/superpowers/specs/2026-11-20-motion-layer-design.md docs/superpowers/plans/2026-11-20-motion-layer.md docs/superpowers/plans/2026-11-20-motion-layer.ui-checklist.md
git commit -m "docs: motion layer spec, plan and UI checklist"
```

## Two choices this plan makes beyond the spec

- **Raw curves in `:root`.** The spec puts curve values straight into `@theme inline`. This plan puts them in `:root` as `--curve-*` and maps `--ease-*: var(--curve-*)` in the theme, the way every colour is mapped. Reason: `--animate-*` values must reference a curve at run time, and a variable in `:root` always exists.
- **One keyframe for shimmer and sheen.** Both move the same band, so `animate-shimmer` and `animate-sheen` share `cd-shimmer`.

## Review Focus

1. **Tab switch after a result** (Output to Tests and back): nothing replays. Pinned in Task 4, step 6.
2. **`/me` arrives after mount** (value goes from nothing to a number): the figure shows at once and does not count from 0. Pinned in Task 6, test "shows the first real value at once".
3. **Background tab during a count** (one frame arrives seconds late): the figure lands exactly on the target, with no overshoot. Pinned in Task 6, test "a late frame lands on the target".
4. **A `Skeleton` caller that passes `absolute`, `rounded-full` or children:** the caller's position wins, the band is clipped to the shape and never blocks a click. Pinned in Task 3, step 1.
5. **Quiz step that does not change** (retake lands on the same question, first load): no slide. Pinned in Task 5, step 4.

---

### Task 1: Motion tokens, keyframes, design system doc

**Files:**
- Modify: `app/globals.css` (`:root` block at line 42, `@theme inline` at line 259, keyframes after `cd-enter` at line 556)
- Modify: `docs/ui-ux/DESIGN_SYSTEM_SPEC.md:112` (row "Motion")
- Create: `__tests__/ui/motionLayer.test.js`

**Interfaces:**
- Produces: CSS variables `--duration-instant|fast|normal|slow|count`, `--curve-standard|enter|exit|spring|bounce`; utilities `ease-standard|enter|exit|spring|bounce` and `animate-shake|pop|shimmer|sheen|slide-in`; the `--slide-from` custom property read by `cd-slide-in` (default `16px`).
- Produces: in `__tests__/ui/motionLayer.test.js`, the arrays `TOUCHED` (files that must not contain `transition-all`) and `RAW_FREE` (files that must not contain a raw `duration-<digits>`), both empty after this task. Later tasks append to them.

- [ ] **Step 1: Write the failing test**

```js
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path) => readFileSync(join(process.cwd(), path), "utf8");
const css = read("app/globals.css");

// Files this work touched: none may use transition-all (docs/ui-ux/DESIGN_SYSTEM_SPEC.md section 5).
const TOUCHED = [];
// Files whose motion is fully on tokens: no raw duration-<n>.
const RAW_FREE = [];

describe("motion tokens", () => {
    it.each([
        ["--duration-instant", "100ms"],
        ["--duration-fast", "160ms"],
        ["--duration-normal", "240ms"],
        ["--duration-slow", "360ms"],
        ["--duration-count", "600ms"],
        ["--curve-standard", "cubic-bezier(0.2, 0, 0, 1)"],
        ["--curve-enter", "cubic-bezier(0, 0, 0.2, 1)"],
        ["--curve-exit", "cubic-bezier(0.4, 0, 1, 1)"],
        ["--curve-spring", "cubic-bezier(0.16, 1, 0.3, 1)"],
        ["--curve-bounce", "cubic-bezier(0.34, 1.56, 0.64, 1)"],
    ])("%s is %s", (name, value) => {
        expect(css).toContain(`${name}: ${value};`);
    });

    it.each(["standard", "enter", "exit", "spring", "bounce"])("maps ease-%s to its curve", (name) => {
        expect(css).toContain(`--ease-${name}: var(--curve-${name});`);
    });

    it.each([
        ["shake", "cd-shake"],
        ["pop", "cd-pop"],
        ["shimmer", "cd-shimmer"],
        ["sheen", "cd-shimmer"],
        ["slide-in", "cd-slide-in"],
    ])("animate-%s runs %s, which exists", (name, keyframes) => {
        expect(css).toMatch(new RegExp(`--animate-${name}:\\s*${keyframes}\\s`));
        expect(css).toContain(`@keyframes ${keyframes} {`);
    });

    it("no keyframe leaves a value behind", () => {
        for (const name of ["cd-shake", "cd-pop", "cd-shimmer", "cd-slide-in"]) {
            const body = css.slice(css.indexOf(`@keyframes ${name} {`)).split("\n}\n")[0];
            expect(body).not.toMatch(/animation-fill-mode|forwards/);
        }
    });
});

describe("files this work touched", () => {
    it("have no transition-all", () => {
        for (const file of TOUCHED) expect(read(file), file).not.toContain("transition-all");
    });
    it("have no raw duration where motion is fully on tokens", () => {
        for (const file of RAW_FREE) expect(read(file), file).not.toMatch(/\bduration-\d+\b/);
    });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run __tests__/ui/motionLayer.test.js`
Expected: FAIL, first on `--duration-instant is 100ms`.

- [ ] **Step 3: Add the tokens to `app/globals.css`**

In `:root`, a "Motion" group with the ten variables and values from the test.

In `@theme inline`, after the shadows:

```css
    --ease-standard: var(--curve-standard);
    --ease-enter: var(--curve-enter);
    --ease-exit: var(--curve-exit);
    --ease-spring: var(--curve-spring);
    --ease-bounce: var(--curve-bounce);

    --animate-shake: cd-shake var(--duration-normal) var(--curve-standard) 1;
    --animate-pop: cd-pop var(--duration-slow) var(--curve-bounce) 1;
    --animate-shimmer: cd-shimmer 1.6s linear infinite;
    --animate-sheen: cd-shimmer var(--duration-count) var(--curve-standard) 1;
    --animate-slide-in: cd-slide-in var(--duration-normal) var(--curve-spring) 1;
```

After `@keyframes cd-enter`:

```css
@keyframes cd-shake {
    20%, 60% { translate: -4px 0; }
    40%, 80% { translate: 4px 0; }
}

@keyframes cd-pop {
    0% { scale: 0.8; }
    60% { scale: 1.2; }
}

/* A band parked off the left edge crosses to the right; its box clips it. */
@keyframes cd-shimmer {
    from { translate: -100% 0; }
    to { translate: 100% 0; }
}

@keyframes cd-slide-in {
    from {
        opacity: 0;
        translate: var(--slide-from, 16px) 0;
    }
}
```

`cd-shimmer` has a `to`, which is allowed: the band's own resting class parks it off the left edge, so it is hidden before and after.

- [ ] **Step 4: Run the test to see it pass**

Run: `npx vitest run __tests__/ui/motionLayer.test.js`
Expected: PASS.

- [ ] **Step 5: Replace the Motion row in `docs/ui-ux/DESIGN_SYSTEM_SPEC.md:112`**

The row's "Current" cell names the tokens (five durations, five curves, five animations, with the values from Step 1). The "Rule" cell carries three rules: tokens only; animate only `opacity`, `translate`, `scale`, `transform`, `box-shadow`; every animation ends in the element's normal state. Keep the existing warning about `transition-all`.

- [ ] **Step 6: Commit**

```bash
git add app/globals.css docs/ui-ux/DESIGN_SYSTEM_SPEC.md __tests__/ui/motionLayer.test.js
git commit -m "feat(ui): motion tokens and keyframes"
```

---

### Task 2: Button press, dialog, alert dialog, sheet timing

**Files:**
- Modify: `components/shadcn/button.jsx:7,21`
- Modify: `components/shadcn/dialog.jsx:43,64`
- Modify: `components/shadcn/alert-dialog.jsx:39,59`
- Modify: `components/shadcn/sheet.jsx:41,63`
- Test: `__tests__/ui/motionLayer.test.js`

**Interfaces:**
- Consumes: Task 1 utilities.
- Produces: nothing new; props and exports of the four files are unchanged.

- [ ] **Step 1: Extend the guard test**

Add the four files to both `TOUCHED` and `RAW_FREE`, and add:

```js
describe("button press", () => {
    const button = read("components/shadcn/button.jsx");
    it("scales under a press, only when motion is allowed", () => {
        expect(button).toContain("motion-safe:active:scale-[0.98]");
        expect(button).toContain("active:duration-(--duration-instant)");
    });
    it("the link variant cancels the press", () => {
        expect(button).toMatch(/link:.*motion-safe:active:scale-100/);
    });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run __tests__/ui/motionLayer.test.js`
Expected: FAIL: `transition-all` in `components/shadcn/button.jsx`, a raw duration in the other three.

- [ ] **Step 3: Edit the class strings**

`button.jsx` base (line 7): replace `transition-all` with `transition duration-(--duration-fast) active:duration-(--duration-instant) motion-safe:active:scale-[0.98]`. Link variant (line 21): add `motion-safe:active:scale-100` after `active:translate-y-0`. The variants pass through `cn`, so the link's class replaces the base one.

`dialog.jsx:64` and `alert-dialog.jsx:59` (content): replace `duration-200` with
`data-[state=open]:duration-(--duration-normal) data-[state=open]:ease-spring data-[state=closed]:duration-(--duration-fast) data-[state=closed]:ease-exit`.
`dialog.jsx:43` and `alert-dialog.jsx:39` (overlay): add the two duration classes only, so the overlay and the content finish together.

`sheet.jsx:63` (content): replace `transition ease-in-out data-[state=closed]:animate-out data-[state=closed]:duration-300 data-[state=open]:animate-in data-[state=open]:duration-500` with
`transition data-[state=closed]:animate-out data-[state=closed]:duration-(--duration-normal) data-[state=closed]:ease-exit data-[state=open]:animate-in data-[state=open]:duration-(--duration-slow) data-[state=open]:ease-spring`.
`sheet.jsx:41` (overlay): add `data-[state=open]:duration-(--duration-slow) data-[state=closed]:duration-(--duration-normal)`.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run __tests__/ui __tests__/auth/navbarSignOut.test.jsx`
Expected: PASS.

- [ ] **Step 5: Check in the browser that the tokens resolve**

On the dev server (`npm run dev`, usually already running on `localhost:3000`), open a page with a dialog and a mobile sheet, and read computed styles:
- a button: `transition-duration` is `0.16s`;
- an open dialog's content: `animation-duration` `0.24s`, `animation-timing-function` `cubic-bezier(0.16, 1, 0.3, 1)`;
- an opening sheet: `animation-duration` `0.36s`.

If a duration reads as the `tw-animate-css` default instead, the `duration-(--duration-*)` class is not reaching `--tw-duration`: read `node_modules/tw-animate-css` for the variable it takes and set that one. Also check for a `Button` caller that relied on `transition-all` for a size change (`grep -rn "Button" components | grep -E "w-|h-|size-" ` is a start; a visible snap on hover or toggle is the symptom) and give that caller its own `transition-[width]` or similar.

- [ ] **Step 6: Commit**

```bash
git add components/shadcn/button.jsx components/shadcn/dialog.jsx components/shadcn/alert-dialog.jsx components/shadcn/sheet.jsx __tests__/ui/motionLayer.test.js
git commit -m "feat(ui): button press, dialog and sheet timing on motion tokens"
```

---

### Task 3: Skeleton shimmer

**Files:**
- Modify: `components/shadcn/skeleton.jsx`
- Modify: `components/ui/loading.jsx:14-23`
- Create: `__tests__/ui/skeleton.test.jsx`
- Test: `__tests__/ui/motionLayer.test.js`

**Interfaces:**
- Consumes: `animate-shimmer`.
- Produces: `Skeleton({ className, ...props })`, unchanged signature.

- [ ] **Step 1: Write the failing tests**

`__tests__/ui/skeleton.test.jsx`:

```jsx
// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Skeleton } from "@/components/shadcn/skeleton";

const classes = (ui) => render(ui).container.firstChild.className.split(/\s+/);

describe("Skeleton", () => {
    it("shimmers with a clipped band instead of pulsing", () => {
        const list = classes(<Skeleton />);
        expect(list).not.toContain("animate-pulse");
        expect(list).toEqual(expect.arrayContaining(["relative", "overflow-hidden", "after:animate-shimmer", "after:pointer-events-none"]));
    });
    it("lets the caller's position and shape win", () => {
        const list = classes(<Skeleton className="absolute rounded-full" />);
        expect(list).toContain("absolute");
        expect(list).not.toContain("relative");
        expect(list).toContain("rounded-full");
        expect(list).not.toContain("rounded-md");
    });
});
```

In `motionLayer.test.js`: add `components/shadcn/skeleton.jsx` and `components/ui/loading.jsx` to `TOUCHED`, `components/shadcn/skeleton.jsx` to `RAW_FREE`, and add

```js
it("no hand-written pulse placeholder is left", () => {
    expect(read("components/shadcn/skeleton.jsx")).not.toContain("animate-pulse");
    expect(read("components/ui/loading.jsx")).not.toContain("animate-pulse");
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run __tests__/ui/skeleton.test.jsx __tests__/ui/motionLayer.test.js`
Expected: FAIL on `animate-pulse`.

- [ ] **Step 3: Edit `skeleton.jsx`**

The base class string becomes:

```
relative overflow-hidden rounded-md bg-muted-foreground/20 after:pointer-events-none after:absolute after:inset-0 after:-translate-x-full after:animate-shimmer after:bg-linear-to-r after:from-transparent after:via-background/60 after:to-transparent dark:after:via-foreground/10
```

Keep the comment about the base colour. The band colours are a starting point: tune `via-*` in both themes until the band is visible but quiet.

- [ ] **Step 4: Edit `loading.jsx`**

Import `Skeleton` and replace each of the six `div ... bg-muted-foreground/20 animate-pulse` with `<Skeleton className="..."/>` carrying the same size classes (`h-8 w-56`, `h-4 w-96 max-w-full`, `h-10 w-full`, `aspect-video w-full`, `h-4 w-3/4`, `h-3 w-1/2`). Leave the wrapper's `[&>*]:![animation:none]`: it stops `.page-enter` on the direct children, and the band is a pseudo-element, so it still moves.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run __tests__/ui`
Expected: PASS.

- [ ] **Step 6: Check in the browser**

Throttle the network and load `/course` and `/home` in light and dark: blocks shimmer, round skeletons (avatars) clip the band, nothing overflows. With `prefers-reduced-motion: reduce` emulated, blocks are still and plain.

- [ ] **Step 7: Commit**

```bash
git add components/shadcn/skeleton.jsx components/ui/loading.jsx __tests__/ui/skeleton.test.jsx __tests__/ui/motionLayer.test.js
git commit -m "feat(ui): skeleton shimmer"
```

---

### Task 4: Coding challenge result feedback

**Files:**
- Modify: `components/learning/[id]/challenges/codingChallenge.jsx` (`StatusIcon` at 86, `handleRun` at 310, `handleSubmit` at 340, `renderTest` at 454, `Tabs` at 638, summary line at 683, result card at 769)
- Test: `__tests__/ui/motionLayer.test.js`

**Interfaces:**
- Consumes: `animate-pop`, `animate-shake`.
- Produces: `StatusIcon({ status, className })` (adds `className`, merged with `cn`); component state `pulse: "run" | "submit" | null`.

**How "once per result" works here:** `pulse` is set when a result arrives and cleared when the animation ends or the panel changes. An element carries its animation class only while `pulse` names it, so a later mount of the same element (a tab switch, a revisit) has no class.

- [ ] **Step 1: Extend the guard test**

Add the file to `TOUCHED`, and:

```js
it("coding results pop and shake", () => {
    const file = read("components/learning/[id]/challenges/codingChallenge.jsx");
    expect(file).toContain("animate-pop");
    expect(file).toContain("animate-shake");
});
```

Run: `npx vitest run __tests__/ui/motionLayer.test.js`. Expected: FAIL on `animate-pop`.

- [ ] **Step 2: Add the state and set it**

- `const [pulse, setPulse] = useState(null);`
- `handleRun`: `setPulse("run")` on the line after `setLastRun({...})`. Not in the `catch`.
- `handleSubmit`: `setPulse("submit")` on the line after `setSubmission(res)`.
- `Tabs onValueChange`: also `setPulse(null)`.

- [ ] **Step 3: Run feedback on the Output summary line (683)**

With `const allPass = passedVisible === ranVisible.length`:
- the `<p>` becomes a flex row (`flex items-center gap-2`) with its existing colour class, plus `animate-shake` when `pulse === "run" && !allPass`, and `onAnimationEnd={() => setPulse(null)}`;
- its first child is `<StatusIcon status={allPass ? "passed" : "failed"} className={pulse === "run" && allPass ? "animate-pop" : undefined} />`;
- the text is unchanged.

- [ ] **Step 4: Submit feedback**

- `renderTest`: `<StatusIcon status={status} className={test.isHidden && phase === "submitting" && status === "passed" ? "animate-pop" : undefined} />`. A hidden test's icon is a new element when its status turns `passed`, so it pops as it arrives. Sample tests are not hidden, so their icons, already on screen, never pop at submit.
- Result card (769): add `animate-shake` when `pulse === "submit" && !submission.passed`, and `onAnimationEnd={() => setPulse(null)}`; `LuCircleCheck` gets `animate-pop` when `pulse === "submit"`.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run __tests__/ui/motionLayer.test.js __tests__/learning __tests__/i18n/challenge.test.jsx`
Expected: PASS.

- [ ] **Step 6: Check in the browser**

In a coding lesson, as a seeded test learner:
- Run with a wrong answer: Output opens, the summary line shakes once.
- Run with a right answer: the summary icon pops once.
- Switch Output, Tests, Output: nothing replays. Reload the lesson: nothing plays.
- Submit a right answer: hidden-test icons pop as they pass, then the card's icon pops. Submit a wrong one (if attempts allow): the card shakes once.
- In the expanded workspace the card is covered; the Tests panel icons still pop.
- The editor never moves and the code is untouched.
- With reduced motion emulated: no movement in any of the above.

Known limit, accepted: a tab switch while a submit is still grading can replay a hidden test's pop.

- [ ] **Step 7: Commit**

```bash
git add "components/learning/[id]/challenges/codingChallenge.jsx" __tests__/ui/motionLayer.test.js
git commit -m "feat(learning): run and submit results pop or shake once"
```

---

### Task 5: Quiz question slide

**Files:**
- Modify: `components/learning/[id]/challenges/quizChallenge.jsx` (`currentStep` at 91, `handleNext`/`handleBack` at 200-210, the step dots at 313, the question block at 342, and the other `setCurrentStep` calls at 218, 254, 268, 277)
- Test: `__tests__/ui/motionLayer.test.js`

**Interfaces:**
- Consumes: `animate-slide-in`, `--slide-from`.
- Produces: inside the component, `goToStep(next: number): void` and state `slideFrom: "left" | "right" | null`.

- [ ] **Step 1: Extend the guard test**

Add the file to `TOUCHED`, and assert it contains `animate-slide-in` and `--slide-from`. Run; expected FAIL.

- [ ] **Step 2: Route every step change through `goToStep`**

`goToStep(next)` does nothing when `next === currentStep`; otherwise it sets `slideFrom` to `"right"` when `next > currentStep`, `"left"` when lower, then sets the step. Replace every `setCurrentStep(...)` call with it: Next, Back, a step dot, the jump to the first missing question, the reset after submit, and retake. `slideFrom` starts as `null`.

- [ ] **Step 3: Wrap the moving part**

Inside `div.space-y-4.p-4.sm:p-5` (342), wrap the three children that belong to the question (the heading group, the options group, the explanation) in one element:

```jsx
<div
    key={currentQuestion.id}
    className={cn("space-y-4", slideFrom && "animate-slide-in")}
    style={{ "--slide-from": slideFrom === "left" ? "-16px" : "16px" }}
>
```

The step header, the progress bar, the error line and the footer (Back, Continue, Next, Try again, Submit) stay outside it, so they are never re-mounted and keep focus.

- [ ] **Step 4: Check in the browser**

- First question on load: no slide.
- Continue and Next: the block comes from the right. Back: from the left. Step dots: by direction.
- Submit with a missing answer: the jump to that question slides.
- Try again when the first open question is the one on screen: no slide.
- Keyboard only: Tab to an option, press a number key, Tab to Continue, Enter. Focus is where it was before this change at each step (compare with `main`).
- A one-question quiz: nothing slides.
- Reduced motion emulated: questions swap with no movement.

- [ ] **Step 5: Run the tests and commit**

Run: `npx vitest run __tests__/ui/motionLayer.test.js __tests__/learning __tests__/i18n/challenge.test.jsx`
Expected: PASS.

```bash
git add "components/learning/[id]/challenges/quizChallenge.jsx" __tests__/ui/motionLayer.test.js
git commit -m "feat(learning): quiz question slides in from the side it came from"
```

---

### Task 6: `useCountUp`

**Files:**
- Create: `hooks/useCountUp.js`
- Create: `__tests__/ui/useCountUp.test.jsx`

**Interfaces:**
- Produces: `useCountUp(value: number | null | undefined): number | null`. Returns `null` while `value` is not a finite number. The first finite value is returned at once. Each later finite value is approached over 600 ms (`--duration-count`) with an ease-out curve, in integers, from the number currently shown.

- [ ] **Step 1: Write the failing tests**

```jsx
// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCountUp } from "@/hooks/useCountUp";

const setReducedMotion = (reduce) => {
    window.matchMedia = (query) => ({
        matches: reduce && query === "(prefers-reduced-motion: reduce)",
        addEventListener() { },
        removeEventListener() { },
    });
};
const advance = (ms) => act(() => { vi.advanceTimersByTime(ms); });
const mount = (v) => renderHook(({ value }) => useCountUp(value), { initialProps: { value: v } });

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    setReducedMotion(false);
});
afterEach(() => vi.useRealTimers());

describe("useCountUp", () => {
    it("shows the value on first render", () => {
        expect(mount(120).result.current).toBe(120);
    });

    it("shows the first real value at once", () => {
        const { result, rerender } = mount(null);
        expect(result.current).toBeNull();
        rerender({ value: 500 });
        expect(result.current).toBe(500);
    });

    it("counts up in integers and lands on the target", () => {
        const { result, rerender } = mount(100);
        rerender({ value: 200 });
        advance(300);
        expect(result.current).toBeGreaterThan(100);
        expect(result.current).toBeLessThan(200);
        expect(Number.isInteger(result.current)).toBe(true);
        advance(400);
        expect(result.current).toBe(200);
    });

    it("counts down", () => {
        const { result, rerender } = mount(200);
        rerender({ value: 150 });
        advance(300);
        expect(result.current).toBeLessThan(200);
        expect(result.current).toBeGreaterThan(150);
        advance(400);
        expect(result.current).toBe(150);
    });

    it("restarts from the number on screen when the target changes", () => {
        const { result, rerender } = mount(0);
        rerender({ value: 100 });
        advance(300);
        const shown = result.current;
        rerender({ value: 1000 });
        advance(16);
        expect(result.current).toBeGreaterThanOrEqual(shown);
        expect(result.current).toBeLessThan(1000);
        advance(700);
        expect(result.current).toBe(1000);
    });

    it("a late frame lands on the target", () => {
        const { result, rerender } = mount(0);
        rerender({ value: 100 });
        advance(5000);
        expect(result.current).toBe(100);
    });

    it("jumps when reduced motion is on, read at the time of the change", () => {
        const { result, rerender } = mount(0);
        setReducedMotion(true);
        rerender({ value: 100 });
        expect(result.current).toBe(100);
    });

    it("stops on unmount", () => {
        const cancel = vi.spyOn(window, "cancelAnimationFrame");
        const { rerender, unmount } = mount(0);
        rerender({ value: 100 });
        advance(100);
        unmount();
        expect(cancel).toHaveBeenCalled();
        expect(() => advance(1000)).not.toThrow();
    });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run __tests__/ui/useCountUp.test.jsx`
Expected: FAIL, the module does not exist.

- [ ] **Step 3: Implement `useCountUp` in `hooks/useCountUp.js`**

Measure elapsed time with `performance.now()` (not a frame count), so a late frame lands on the target. Read `matchMedia("(prefers-reduced-motion: reduce)")` each time the value changes. Keep `600` as one named constant with a comment that it equals `--duration-count` in `app/globals.css`. Follow the style of the neighbouring `hooks/useHydrated.js`.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run __tests__/ui/useCountUp.test.jsx`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add hooks/useCountUp.js __tests__/ui/useCountUp.test.jsx
git commit -m "feat(ui): useCountUp hook"
```

---

### Task 7: Reward figures and bar sweep

**Files:**
- Modify: `components/ui/level.jsx` (`ExpProgress` at 69, `LevelPointsChip` at 162)
- Modify: `components/ui/navbar.jsx` (`AccountMenu` at 156: `points` at 197, the bar at 291-303, the figures at 306-308)
- Create: `__tests__/ui/expBar.test.jsx`
- Test: `__tests__/ui/motionLayer.test.js`

**Interfaces:**
- Consumes: `useCountUp(value)` from Task 6; `animate-sheen`.
- Produces: `export function ExpBar({ percent, isMax, label, className })` in `components/ui/level.jsx`. It renders the `role="progressbar"` element (default height `h-1.5`, overridable by `className`) and the fill, and shows one sweep when `percent` rises after the first render and `isMax` is false. The sweep element has `data-slot="exp-sheen"`.

- [ ] **Step 1: Write the failing test**

`__tests__/ui/expBar.test.jsx` (use the same module mocks as `__tests__/experience/levels.test.js` if importing `level.jsx` needs them):

```jsx
// @vitest-environment jsdom
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ExpBar } from "@/components/ui/level";

const sheen = (c) => c.querySelector('[data-slot="exp-sheen"]');

describe("ExpBar", () => {
    it("keeps the progressbar contract", () => {
        const { getByRole } = render(<ExpBar percent={40} label="Level 3, 40%" />);
        const bar = getByRole("progressbar");
        expect(bar.getAttribute("aria-valuenow")).toBe("40");
        expect(bar.getAttribute("aria-label")).toBe("Level 3, 40%");
    });
    it("does not sweep on first render", () => {
        expect(sheen(render(<ExpBar percent={40} label="x" />).container)).toBeNull();
    });
    it("sweeps once when the percent rises, then clears", () => {
        const { container, rerender } = render(<ExpBar percent={40} label="x" />);
        rerender(<ExpBar percent={60} label="x" />);
        expect(sheen(container)).not.toBeNull();
        fireEvent.animationEnd(sheen(container));
        expect(sheen(container)).toBeNull();
    });
    it("does not sweep on a fall or at max level", () => {
        const { container, rerender } = render(<ExpBar percent={60} label="x" />);
        rerender(<ExpBar percent={10} label="x" />);
        expect(sheen(container)).toBeNull();
        rerender(<ExpBar percent={100} isMax label="x" />);
        expect(sheen(container)).toBeNull();
    });
});
```

In `motionLayer.test.js`: add `components/ui/level.jsx` and `components/ui/navbar.jsx` to `TOUCHED`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run __tests__/ui/expBar.test.jsx __tests__/ui/motionLayer.test.js`
Expected: FAIL, `ExpBar` is not exported; `navbar.jsx` has `transition-all`.

- [ ] **Step 3: Add `ExpBar` and use it in `ExpProgress`**

Move the bar markup out of `ExpProgress` into `ExpBar`. The fill keeps `transition-[width] duration-500 motion-reduce:transition-none` and gains `relative overflow-hidden`. Track the previous percent with state adjusted during render (the pattern `components/blog/postActions.jsx:60-67` uses). The sweep is

```jsx
<span
    data-slot="exp-sheen"
    aria-hidden="true"
    className="absolute inset-0 -translate-x-full animate-sheen bg-linear-to-r from-transparent via-white/50 to-transparent"
    onAnimationEnd={() => setSweeping(false)}
/>
```

`ExpProgress` renders `<ExpBar percent={p.percent} isMax={p.isMax} label={label} className={compact ? "h-1" : undefined} />`. Its output is otherwise unchanged.

- [ ] **Step 4: Count the chip's points**

In `LevelPointsChip`, before the early return: `const shownPoints = useCountUp(data ? Number(data.points) || 0 : null);`. The visible figure becomes `(shownPoints ?? 0).toLocaleString(locale)`. The `aria-label` keeps `data.points`.

- [ ] **Step 5: Navbar block**

In `AccountMenu`:
- three hooks, each given `null` until `data` exists: points (`Number(data.points) || 0`), `progress.exp`, `progress.toNext`;
- `points` (197) is built with `formatPoints` from the counted points; lines 306-308 use the counted `exp` and `toNext` through `toLocaleString(locale)`;
- lines 291-303 become `<ExpBar percent={progress.percent} isMax={progress.isMax} label={t('shell.navbar.stats.progress', { level: progress.level, percent: progress.percent })} className="my-2" />`;
- any `aria-label` or `title` in the block that carries one of these numbers takes the real value.

- [ ] **Step 6: Run the tests**

Run: `npx vitest run __tests__/ui __tests__/auth/navbarSignOut.test.jsx __tests__/experience`
Expected: PASS.

- [ ] **Step 7: Check in the browser**

As a seeded test learner: reload any page, open the account menu: figures are correct at once, with no count from 0. Complete a lesson or pass a challenge with the menu open, then again watching the workspace chip: points count up, the EXP figure counts up, "to next level" counts down, the bar grows and one band crosses it. At 375 px the chip shows only the moving points figure. With reduced motion emulated: figures jump, no band.

- [ ] **Step 8: Commit**

```bash
git add components/ui/level.jsx components/ui/navbar.jsx __tests__/ui/expBar.test.jsx __tests__/ui/motionLayer.test.js
git commit -m "feat(ui): reward figures count and the EXP bar sweeps"
```

---

### Task 8: Like pop and card lift

**Files:**
- Modify: `components/blog/postActions.jsx` (`toggle` at 69, the heart at 108)
- Modify: `components/course/courseItem.jsx:115`
- Modify: `components/blog/postCard.jsx:64`
- Test: `__tests__/blog/likeButton.test.jsx`, `__tests__/ui/motionLayer.test.js`

**Interfaces:**
- Consumes: `animate-pop`, `ease-spring`, `--duration-fast`.
- Produces: nothing new; `LikeButton` props are unchanged.

- [ ] **Step 1: Write the failing tests**

In `__tests__/blog/likeButton.test.jsx`, with the file's own render setup, add:
- "pops the heart when the press turns the like on": click the button, the `svg` has class `animate-pop`; `fireEvent.animationEnd(svg)`, it no longer has it;
- "does not pop on unlike": start liked, click, the `svg` never has `animate-pop`;
- "does not pop on load or on the owner's count": render liked, and render with `own`, no `animate-pop`.

In `motionLayer.test.js`: add the two card files to `TOUCHED`, and:

```js
it.each(["components/course/courseItem.jsx", "components/blog/postCard.jsx"])("%s lifts on hover", (file) => {
    const source = read(file);
    expect(source).toContain("motion-safe:hover:-translate-y-0.5");
    expect(source).toContain("hover:shadow-sm");
    expect(source).toContain("transition-[border-color,box-shadow,translate]");
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run __tests__/blog/likeButton.test.jsx __tests__/ui/motionLayer.test.js`
Expected: FAIL on `animate-pop` and on the lift classes.

- [ ] **Step 3: Like**

`const [pop, setPop] = useState(false);`. In `toggle`, when the new `liked` is true, `setPop(true)`. The heart: `className={cn(state.liked && "fill-current text-destructive", pop && "animate-pop")}` and `onAnimationEnd={() => setPop(false)}`. The owner's read-only branch and the button's existing press classes (line 101) are not edited.

- [ ] **Step 4: Cards**

`courseItem.jsx:115`: replace `transition-colors duration-200 hover:border-primary/50` with
`transition-[border-color,box-shadow,translate] duration-(--duration-fast) ease-spring hover:border-primary/50 hover:shadow-sm motion-safe:hover:-translate-y-0.5`. The cover image's own zoom (line 129) is not edited.

`postCard.jsx:64`: replace `transition-colors hover:border-primary-border` with
`transition-[border-color,box-shadow,translate] duration-(--duration-fast) ease-spring hover:border-primary-border hover:shadow-sm motion-safe:hover:-translate-y-0.5`. The focus ring classes stay.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run __tests__/blog/likeButton.test.jsx __tests__/blog/feedActions.test.jsx __tests__/ui`
Expected: PASS.

- [ ] **Step 6: Check in the browser**

`/blog`: like a post, the heart pops once; unlike, nothing; reload, nothing. Hover a post card and, on `/course`, a course card: 2px up with a soft shadow, in both themes; keyboard focus on a post card still shows its ring. On a touch viewport: no lift sticks after a tap. Reduced motion emulated: no lift, no pop.

- [ ] **Step 7: Commit**

```bash
git add components/blog/postActions.jsx components/course/courseItem.jsx components/blog/postCard.jsx __tests__/blog/likeButton.test.jsx __tests__/ui/motionLayer.test.js
git commit -m "feat(ui): like pops, course and post cards lift on hover"
```

---

### Task 9: Final checks

**Files:**
- Modify: `docs/superpowers/specs/2026-11-20-motion-layer-design.md:3` (status line)

- [ ] **Step 1: Dependencies unchanged**

Run: `git diff main -- package.json package-lock.json`
Expected: no output.

- [ ] **Step 2: Lint the changed files**

Run: `npx eslint $(git diff --name-only main -- '*.js' '*.jsx')`
Expected: no problems.

- [ ] **Step 3: Full suite, once**

Run: `npm test`
Expected: PASS (5 to 10 minutes).

- [ ] **Step 4: Walk the UI checklist**

Open `docs/superpowers/plans/2026-11-20-motion-layer.ui-checklist.md` and tick each line against the code, not from memory.

- [ ] **Step 5: Walk "Done means" item 8 of the spec**

Both themes, 375 and 1440 px: a button press, a loading list, a dialog, a sheet, a passing run, a failing run, a quiz forward and back, a like, a card hover, one completed lesson. Then once more with reduced motion emulated. Record anything that could not be checked.

- [ ] **Step 6: Mark the spec done and commit**

Set the spec's status line to `DONE (<date>)`.

```bash
git add docs/superpowers/specs/2026-11-20-motion-layer-design.md
git commit -m "docs: motion layer done"
```
