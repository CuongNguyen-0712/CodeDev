# Admin UI Update Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every admin screen one skeleton, one panel component, keyboard- and touch-reachable hints instead of native `title`, and the contrast fixes from the audit, on the existing visual language.

**Architecture:** Primitives first. Tasks 1-4 change tokens, CSS and the shared admin primitives without moving screens. Tasks 5-8 migrate the shell, list screens and detail screens onto them. Task 9 deletes the selector-based CSS the migration made dead. Task 10 verifies in a browser.

**Tech Stack:** Next.js 16 App Router, JSX (no TypeScript), Tailwind v4 tokens in `app/globals.css`, shadcn/ui (`components/shadcn/*`, Radix), `react-icons/lu`, Vitest + `@testing-library/react` (component tests opt into jsdom with `// @vitest-environment jsdom`).

**Spec:** `docs/superpowers/specs/2026-11-29-admin-ui-update-design.md`

## Global Constraints

- Scope: `app/admin/**`, `components/admin/**`, admin rules in `app/globals.css`. A change in `components/shadcn/*` must leave learner pages rendering the same (default props unchanged).
- No new palette, font, radius, accent or dependency.
- House rules (`.agents/CLAUDE.md`): no emoji, no native `<select>`, no one-sided coloured border, eight interactive states, token by intent, no hardcoded hex, px or timing.
- Copy: admin hard-codes English; files already using `useTranslations` (announcements) keep using `messages/`.
- Type: h1 `text-2xl font-semibold`; h2 `text-base font-semibold`; h3 `text-sm font-medium`; body `text-sm`; nothing under `text-xs` (12 px). No `text-[10px]`, `text-[11px]`, `text-[0.6875rem]`.
- Violet only on: primary button, active nav row, links, focus ring.
- Native `title` is not used on a control or on a data span in `components/admin`. A `title` prop of `PageHeader`, `Panel`, a dialog or `ConfirmDialog` is a heading and is fine.
- Motion: durations and curves from `--duration-*` / `--curve-*`; everything off under `prefers-reduced-motion`.
- Verification per task: the task's Vitest files, then `npm run lint` with no problems beyond the known baseline of 42. Run single test files with `npx vitest run <path>`; the full suite takes 5-10 min and is only for Task 10.
- The dev server is started through the preview tool (`.claude/launch.json`), never from a shell.

## Review Focus

1. A hint on a row action shown on desktop, where the word is already visible: must stay closed (Task 4 test `rowAction does not open its hint while the word is visible`).
2. Keyboard user tabbing to a relative time or a truncated id: must reach it and see the absolute value (Task 2 test `RelTime is focusable and shows the absolute time on focus`).
3. Filtering or switching tabs on a list: rows must not replay their entrance (Task 1 test `useSettled stays settled when only the filter changes`).
4. A learner table (course pages, orders) after the shadcn `Table` change: renders the same classes as before (Task 3 test `Table without variant keeps the default classes`).
5. A long list on a phone at 375 px: no nested vertical scroller and no sideways page scroll (Task 3 test `stickyHead only applies at md` plus the Task 10 browser check).

---

### Task 1: Tokens, motion and first-load rows

**Files:**
- Modify: `app/globals.css` (dark comment near line 189; admin motion block near lines 690-721)
- Create: `components/admin/ui/useSettled.js`
- Modify: `components/admin/ui/statusDot.jsx:10`
- Modify: `components/admin/ui/finding.jsx:14`
- Test: `__tests__/admin/useSettled.test.jsx`, `__tests__/admin/statusDot.test.jsx`

**Interfaces:**
- Produces: `useSettled(key: string, ms?: number = 500): boolean` (default export). Returns `false` on mount and after `key` changes, `true` once `ms` has passed. Task 6 wires it to the view wrapper as `data-settled`.

- [ ] **Step 1: Write the failing tests**

```jsx
// __tests__/admin/useSettled.test.jsx  (// @vitest-environment jsdom)
it("is false on mount and true after the delay", () => {
  vi.useFakeTimers();
  const { result } = renderHook(({ k }) => useSettled(k, 500), { initialProps: { k: "/admin/users|a" } });
  expect(result.current).toBe(false);
  act(() => vi.advanceTimersByTime(500));
  expect(result.current).toBe(true);
});
it("resets when the key changes", () => { /* rerender with k "/admin/runs|a" -> false, then true after 500 */ });
it("useSettled stays settled when only the filter changes", () => { /* same key, rerender -> stays true */ });

// __tests__/admin/statusDot.test.jsx
it("neutral uses the solid muted-foreground dot", () => {
  const { container } = render(<StatusDot status="queued" />);
  expect(container.querySelector("[aria-hidden]").className).toContain("bg-muted-foreground");
  expect(container.querySelector("[aria-hidden]").className).not.toContain("/60");
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run __tests__/admin/useSettled.test.jsx __tests__/admin/statusDot.test.jsx`
Expected: FAIL (module not found; class contains `/60`).

- [ ] **Step 3: Implement**

- `useSettled`: `useState(false)` + `useEffect` keyed on `key` that resets to `false` and sets a `setTimeout(ms)`; clear the timer on cleanup.
- `statusDot.jsx`: `neutral: "bg-muted-foreground"`.
- `finding.jsx:14`: remove the `animate-ping` span; keep the static dot.
- `globals.css`:
  - Row rule becomes `[data-admin-view]:not([data-settled]) :is(tbody > tr, ul.divide-y > li)` (and the six `nth-child` delay rules likewise), so rows animate only before the wrapper settles.
  - Replace hard-coded timings: `admin-fade` `var(--duration-fast) var(--curve-enter)`; `admin-row` `var(--duration-normal) var(--curve-enter)`; `[data-bar]` `var(--duration-slow) var(--curve-enter)`; the `#admin-main :is(a, button, tr)` transition `var(--duration-fast)`.
  - Correct the dark comment for `--input`: "input on background 4.27, on card 3.81, on popover 3.54".

- [ ] **Step 4: Run the tests**

Run: `npx vitest run __tests__/admin/useSettled.test.jsx __tests__/admin/statusDot.test.jsx`
Expected: PASS.

- [ ] **Step 5: Lint and commit**

Run: `npm run lint` (no new problems), then:
```bash
git add app/globals.css components/admin/ui/useSettled.js components/admin/ui/statusDot.jsx components/admin/ui/finding.jsx __tests__/admin/useSettled.test.jsx __tests__/admin/statusDot.test.jsx
git commit -m "feat(admin): motion tokens, first-load row arrival, solid neutral status dot"
```

---

### Task 2: Hint and RelTime

**Files:**
- Create: `components/admin/ui/hint.jsx`, `components/admin/ui/relTime.jsx`
- Test: `__tests__/admin/hint.test.jsx`

**Interfaces:**
- Consumes: `Tooltip`, `TooltipTrigger`, `TooltipContent` from `@/components/shadcn/tooltip`. `TooltipProvider` is already mounted in `contexts/providers.jsx:37` (300 ms); tests wrap in their own `TooltipProvider delayDuration={0}`.
- Consumes: `formatRelative`, `formatDateTime` from `@/components/admin/ui/format`.
- Produces: `Hint({ content: ReactNode, children: ReactElement, side?: "top"|"bottom"|"left"|"right" = "top", when?: () => boolean })` (default export). Renders `TooltipTrigger asChild`; if the child is not a focusable element (no `button`, `a`, `input`, or existing `tabIndex`), clones it with `tabIndex={0}`. `TooltipContent sideOffset={6}`. When `when` is given and returns `false` at open time, the tooltip stays closed (controlled `open` + `onOpenChange`).
- Produces: `RelTime({ value: string|Date, className?: string })` (default export). Renders `<time dateTime={iso}>{formatRelative(value)}</time>` inside `Hint` with `content={formatDateTime(value)}`.

- [ ] **Step 1: Write the failing tests**

```jsx
it("Hint makes a plain span focusable and opens on focus", async () => {
  render(<TooltipProvider delayDuration={0}><Hint content="Full id 9f2c"><span>9f2c…</span></Hint></TooltipProvider>);
  const trigger = screen.getByText("9f2c…");
  expect(trigger.getAttribute("tabindex")).toBe("0");
  fireEvent.focus(trigger);
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Full id 9f2c");
});
it("Hint keeps a button's own focus order", () => { /* child <button> -> no tabindex attribute added */ });
it("Hint stays closed when `when` returns false", () => { /* when={() => false}, focus -> queryByRole("tooltip") null */ });
it("RelTime is focusable and shows the absolute time on focus", async () => {
  render(<TooltipProvider delayDuration={0}><RelTime value="2026-11-29T08:00:00Z" /></TooltipProvider>);
  const time = document.querySelector("time");
  expect(time.getAttribute("datetime")).toBe("2026-11-29T08:00:00.000Z");
  fireEvent.focus(time);
  expect(await screen.findByRole("tooltip")).toHaveTextContent(formatDateTime("2026-11-29T08:00:00Z"));
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run __tests__/admin/hint.test.jsx` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement `hint.jsx` and `relTime.jsx`** per the Interfaces block.

- [ ] **Step 4: Run to see them pass**

Run: `npx vitest run __tests__/admin/hint.test.jsx` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/admin/ui/hint.jsx components/admin/ui/relTime.jsx __tests__/admin/hint.test.jsx
git commit -m "feat(admin): Hint and RelTime, keyboard-reachable tooltips"
```

---

### Task 3: Admin table variant with sticky header

**Files:**
- Modify: `components/shadcn/table.jsx` (`Table`, `TableHead`, `TableRow`)
- Test: `__tests__/admin/adminTable.test.jsx`

**Interfaces:**
- Produces: `Table({ variant?: "default"|"admin" = "default", stickyHead?: boolean = false, className, ...props })`. With `variant="admin"` the container gets `data-variant="admin"` and the `group/table` class; `TableHead` adds, via `group-data-[variant=admin]/table:`, `text-xs font-medium text-muted-foreground bg-muted`; `TableRow` adds `group-data-[variant=admin]/table:hover:bg-accent` and the same for `has-aria-expanded`. With `stickyHead` the container adds `md:max-h-[70dvh] md:overflow-y-auto` and `TableHead` adds `md:sticky md:top-0 md:z-10`. Defaults leave every class string unchanged.

- [ ] **Step 1: Spike the sticky header (throwaway, not committed)**

Start the dev server with the preview tool, sign in to admin, open `/admin/catalog`. In devtools, give one table container `max-height: 70dvh; overflow-y: auto` and its `th` cells `position: sticky; top: 0`. Check at 1440 and 768 px: the header stays while scrolling the box, the box still scrolls sideways, the focus ring on the container is visible. Record the result in the task report. If sticky fails here, stop and report `ESCALATE: sticky header` instead of continuing.

- [ ] **Step 2: Write the failing tests**

```jsx
it("Table without variant keeps the default classes", () => {
  const { container } = render(<Table><TableHeader><TableRow><TableHead>Name</TableHead></TableRow></TableHeader></Table>);
  expect(container.firstChild.className).toBe("relative w-full overflow-x-auto rounded-[inherit] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none");
  expect(container.firstChild.getAttribute("data-variant")).toBeNull();
});
it("admin variant marks the container", () => { /* data-variant="admin", className contains "group/table" */ });
it("stickyHead only applies at md", () => {
  /* container className contains "md:max-h-[70dvh]" and "md:overflow-y-auto" and no unprefixed "overflow-y-auto";
     th className contains "md:sticky" and no unprefixed "sticky" */
});
```

- [ ] **Step 3: Run to see them fail** — `npx vitest run __tests__/admin/adminTable.test.jsx`, Expected: FAIL.

- [ ] **Step 4: Implement** per the Interfaces block. `stickyHead` reaches `TableHead` through the `group-data-[sticky=true]/table:` variant on a `data-sticky` attribute, so no React context is needed.

- [ ] **Step 5: Run the new test and the existing table users**

Run: `npx vitest run __tests__/admin/adminTable.test.jsx __tests__/admin/ordersAdmin.test.jsx __tests__/admin/deadLetterList.test.jsx`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add components/shadcn/table.jsx __tests__/admin/adminTable.test.jsx
git commit -m "feat(ui): admin table variant with muted header, accent hover and sticky head at md"
```

---

### Task 4: Panel, Toolbar, TabBar, RowAction

**Files:**
- Create: `components/admin/ui/panel.jsx`, `components/admin/ui/toolbar.jsx`
- Modify: `components/admin/ui/tabBar.jsx`, `components/admin/ui/rowAction.jsx`, `components/admin/ui/listSearch.jsx` (drop the wrapper's `mb-3` default), `components/admin/shell/pageHeader.jsx:9` (`mb-6` stays: it is the 24 px skeleton gap)
- Test: `__tests__/admin/panel.test.jsx`, `__tests__/admin/tabBar.test.jsx`, `__tests__/admin/rowAction.test.jsx`, existing `__tests__/admin/listSearch.test.jsx`

**Interfaces:**
- Consumes: `Hint` (Task 2).
- Produces: `Panel({ title?: string, description?: ReactNode, badge?: ReactNode, action?: ReactNode, footer?: ReactNode, bare?: boolean, busy?: boolean, className?: string, children })`. Start from `Panel` in `components/admin/overview/adminOverview.jsx:42`: `<section aria-label={title}>` with `flex flex-col rounded-lg border border-border bg-card`; header `px-4 py-3 border-b` with `<h2 className="text-base font-semibold">`; body `p-4` (no padding and no header rule when `bare`, used to hold a table); footer `border-t px-4 py-3 text-sm`; `aria-busy` when `busy`. No header is rendered without `title`, `badge` and `action`.
- Produces: `Toolbar({ search?: ReactNode, filters?: ReactNode, count?: ReactNode, actions?: ReactNode })`: one row, `mb-3 flex flex-wrap items-center gap-2`; `actions` pushed right with `ml-auto`.
- Produces: `TabBar` keeps its props `{ tabs, value, onChange, counts, label }`. Renders `<nav aria-label={label}>` with buttons carrying `aria-current={value === key ? "page" : undefined}`; no `role="tablist"`/`role="tab"`/`aria-selected`. `mb-4`. Focus ring `focus-visible:ring-inset`. Active stays `border-foreground font-medium`. Each button `min-h-10`.
- Produces: `RowAction` keeps its props. No `title`. Wrapped in `Hint content={target ? \`${label} ${target}\` : label}` with `when` returning `true` only when the visible word is hidden (`labelRef.current.offsetWidth <= 1`, the `sr-only` box).

- [ ] **Step 1: Write the failing tests**

```jsx
// panel.test.jsx
it("renders a labelled section with a text-base h2", () => { /* getByRole("region",{name:"Queues"}); h2 class contains "text-base" */ });
it("bare drops the body padding", () => { /* body element has no "p-4" */ });
it("busy sets aria-busy", () => {});
// tabBar.test.jsx
it("is a nav of buttons with aria-current on the active one", () => {
  render(<TabBar label="Run state" tabs={[{key:"all",label:"All"},{key:"failed",label:"Failed"}]} value="failed" onChange={vi.fn()} />);
  expect(screen.getByRole("navigation", { name: "Run state" })).toBeTruthy();
  expect(screen.queryByRole("tablist")).toBeNull();
  expect(screen.getByRole("button", { name: "Failed" }).getAttribute("aria-current")).toBe("page");
});
// rowAction.test.jsx
it("has no native title", () => { /* button has no title attribute */ });
it("rowAction does not open its hint while the word is visible", () => {
  /* mock HTMLElement.prototype.offsetWidth -> 60; focus button; queryByRole("tooltip") is null */
});
it("opens its hint with the target when icon-only", async () => { /* offsetWidth -> 1; focus; tooltip text "Rename Angular" */ });
```

- [ ] **Step 2: Run to see them fail**

Run: `npx vitest run __tests__/admin/panel.test.jsx __tests__/admin/tabBar.test.jsx __tests__/admin/rowAction.test.jsx` — Expected: FAIL.

- [ ] **Step 3: Implement** per the Interfaces block. Update `__tests__/admin/courseDetailTabs.test.jsx` if it queries `role="tab"` (switch to `button` + `aria-current`).

- [ ] **Step 4: Run these and the dependants**

Run: `npx vitest run __tests__/admin/panel.test.jsx __tests__/admin/tabBar.test.jsx __tests__/admin/rowAction.test.jsx __tests__/admin/listSearch.test.jsx __tests__/admin/courseDetailTabs.test.jsx`
Expected: PASS.

- [ ] **Step 5: Lint and commit**

```bash
git add components/admin/ui/panel.jsx components/admin/ui/toolbar.jsx components/admin/ui/tabBar.jsx components/admin/ui/rowAction.jsx components/admin/ui/listSearch.jsx __tests__/admin/
git commit -m "feat(admin): Panel and Toolbar primitives, TabBar as nav, RowAction hint when icon-only"
```

---

### Task 5: Shell

**Files:**
- Modify: `components/admin/shell/adminShell.jsx`, `components/admin/shell/bottomBar.jsx`, `components/admin/shell/helpMenu.jsx`, `components/admin/ui/barChart.jsx:127,161`
- Test: `__tests__/admin/bottomBar.test.jsx`, `__tests__/admin/helpMenu.test.jsx`

**Interfaces:**
- Consumes: `useSettled` (Task 1), `Hint` (Task 2), `Button` from `@/components/shadcn/button`, `Kbd` from `@/components/shadcn/kbd`.

- [ ] **Step 1: Write the failing test**

```jsx
it("More shows a dot when a hidden section has a pending count", () => {
  render(<BottomBar permissions={["admin.read","user.read","submission.read","blog.moderate","order.list"]} activeKey="overview" counts={{ orders: 2 }} />);
  expect(screen.getByRole("button", { name: /More/ }).textContent).toMatch(/2 waiting in other sections/);
});
```

- [ ] **Step 2: Run to see it fail** — `npx vitest run __tests__/admin/bottomBar.test.jsx`, Expected: FAIL.

- [ ] **Step 3: Implement**

- `adminShell.jsx:41`: delete the `before:` line from `NAV_BUTTON`; update the comment above it ("a violet pill", no bar).
- `adminShell.jsx:120`: group label `h-7 px-2.5 text-xs font-medium text-muted-foreground` (no `uppercase`, no tracking).
- Log out (`:150-160`), theme toggle (`:240-247`): `Button variant="ghost" size="icon"` inside `Hint` (content: the current aria-label text). Log out keeps its destructive hover via `className`. Remove `title`.
- Sidebar trigger and the phone-width Search button: inside `Hint`.
- Search kbd (`:264`): `<Kbd className="max-sm:hidden">Ctrl K</Kbd>`.
- "Admin" tag (`:217`) and env chip: 12 px. `ENVIRONMENTS.production` becomes `{ label: "Production", chip: "border-border bg-muted text-foreground", dot: "bg-foreground" }`.
- `#admin-main` (`:273`): background unchanged (white; no `bg-canvas`). View wrapper (`:274`): `max-w-7xl` instead of `max-w-[1280px]`; `data-settled={settled ? "" : undefined}` where `const settled = useSettled(\`${pathname}|${zone}\`)`.
- `bottomBar.jsx`: `ITEM` `text-xs`; count pill `text-xs`; "More" shows a dot and sr-only text `{n} waiting in other sections` when the sum of `counts` for sections not in `items` is above 0.
- `helpMenu.jsx:16`, `barChart.jsx:127,161`: `text-[10px]`/`text-[11px]` become `text-xs`.

- [ ] **Step 4: Run the shell tests**

Run: `npx vitest run __tests__/admin/bottomBar.test.jsx __tests__/admin/helpMenu.test.jsx __tests__/admin/barChartHover.test.jsx __tests__/admin/crumbName.test.jsx`
Expected: PASS.

- [ ] **Step 5: Grep and commit**

Run: `grep -rnE 'title=|text-\[(10px|11px|0\.6875rem)\]|before:w-' components/admin/shell` — Expected: only `BreadcrumbPage ... title={label}` on truncated crumb text, which moves into `Hint` in this step too, so: no output.
```bash
git add components/admin/shell components/admin/ui/barChart.jsx __tests__/admin/bottomBar.test.jsx
git commit -m "feat(admin): shell hints, neutral production chip, 12px floor"
```

---

### Task 6: List screens, group A

**Files (modify):** `components/admin/users/userList.jsx`, `components/admin/runs/runList.jsx`, `components/admin/enrollments/enrollmentsPage.jsx`, `components/admin/ordersAdmin.jsx`, `components/admin/payments/paymentsPage.jsx`, `components/admin/audit/auditPage.jsx`, the matching `app/admin/*/page.jsx` only if they render frames themselves.

**Interfaces:** Consumes `Panel`, `Toolbar` (Task 4), `Table variant="admin"` (Task 3), `Hint`, `RelTime` (Task 2).

Per screen, the same recipe:
1. Skeleton: `PageHeader` → `TabBar` (if any) → `Toolbar` (move `ListSearch` into `search`, filter `Select`s into `filters`, row count into `count`, batch/export into `actions`) → `Panel bare` holding the table → Load more.
2. `<Table variant="admin">`; add `stickyHead` on `auditPage` only.
3. Raw `<table>/<th>` in `auditPage.jsx` become shadcn `Table` parts.
4. Every `title=` on a span, time, td or Badge becomes `RelTime` (relative dates) or `Hint` (truncated text, labels). Known sites: `ordersAdmin.jsx:213`.
5. Remove hand-written `rounded-lg border border-border bg-card` frames the Panel now draws.
6. Section headings inside these screens use `text-base font-semibold` (h2) / `text-sm font-medium` (h3).

- [ ] **Step 1: Migrate the six screens** per the recipe.
- [ ] **Step 2: Run their tests**

Run: `npx vitest run __tests__/admin/ordersAdmin.test.jsx __tests__/admin/listSearch.test.jsx __tests__/admin/batchBar.test.jsx`
Expected: PASS (update queries that relied on removed markup, never the asserted behaviour).
- [ ] **Step 3: Grep**

Run: `grep -nE 'title=\{|title="|<th[ >]|rounded-lg border border-border bg-card' components/admin/users/userList.jsx components/admin/runs/runList.jsx components/admin/enrollments/enrollmentsPage.jsx components/admin/ordersAdmin.jsx components/admin/payments/paymentsPage.jsx components/admin/audit/auditPage.jsx`
Expected: only `PageHeader`/`Panel`/dialog `title` props.
- [ ] **Step 4: Lint and commit**

```bash
git add components/admin __tests__/admin
git commit -m "feat(admin): list skeleton on users, runs, enrollments, orders, payments, audit"
```

---

### Task 7: List screens, group B

**Files (modify):** `components/admin/blog/blogQueue.jsx`, `components/admin/catalog/catalogPage.jsx`, `components/admin/chat/chatReports.jsx`, `components/admin/feedback/feedbackPage.jsx`, `components/admin/feedback/commentList.jsx`, `components/admin/announcements/announcementsPage.jsx`, `components/admin/accessAdmin.jsx`, `components/admin/challenges/challengeManager.jsx`, `components/admin/courseAdmin.jsx` (course list).

Same recipe and interfaces as Task 6. Specifics:
- `stickyHead` on `catalogPage` and the Roles table in `accessAdmin`.
- Raw `<th>` in `catalogPage.jsx` become shadcn `Table` parts.
- Known `title` sites: `blogQueue.jsx:125,253`, `chatReports.jsx:83,84,99`, `commentList.jsx:92`.

- [ ] **Step 1: Migrate the nine screens.**
- [ ] **Step 2: Run their tests**

Run: `npx vitest run __tests__/admin/chatReports.test.jsx __tests__/admin/challengeManager.test.jsx __tests__/admin/courseAdmin.test.jsx __tests__/admin/accessPicker.test.jsx __tests__/admin/announcementComposer.test.jsx`
Expected: PASS.
- [ ] **Step 3: Grep** the nine files with the Task 6 pattern. Expected: only heading `title` props.
- [ ] **Step 4: Lint and commit**

```bash
git add components/admin __tests__/admin
git commit -m "feat(admin): list skeleton on blog, catalog, chat, feedback, announcements, access, challenges, courses"
```

---

### Task 8: Detail screens and overview

**Files (modify):** `components/admin/users/userDetail.jsx`, `components/admin/runs/runDetail.jsx`, `components/admin/courses/courseDetail.jsx`, `courseSettings.jsx`, `courseRatings.jsx`, `coursePricing.jsx`, `components/admin/system/systemPage.jsx`, `components/admin/settings/settingsPage.jsx`, `components/admin/contentKpiAdmin.jsx`, `components/admin/overview/adminOverview.jsx`
**Test:** `__tests__/admin/overviewLinks.test.jsx`

**Interfaces:** Consumes `Panel` (Task 4). Deletes the local `Panel` (`adminOverview.jsx:42`), `Card` (`systemPage.jsx:37`), the local panel in `settingsPage.jsx:25`, `Section` (`contentKpiAdmin.jsx:32`).

- [ ] **Step 1: Write the failing test**

```jsx
it("panel links carry their target in the accessible name", () => {
  /* render the overview queue panel with one row { label: "Blog posts" };
     getByRole("link", { name: "Review Blog posts" }) */
});
```
- [ ] **Step 2: Run to see it fail** — `npx vitest run __tests__/admin/overviewLinks.test.jsx`, Expected: FAIL.
- [ ] **Step 3: Migrate**
  - Detail screens: `PageHeader` → `TabBar` → `Panel`s in `grid gap-4 @3xl:grid-cols-2`. Replace the four local panel components and the hand-written frames with `Panel`. Raw `<th>` in `runDetail`, `userDetail`, `courseRatings`, `settingsPage` become `Table variant="admin"`. `title` sites: `systemPage.jsx:167,293`, `runDetail.jsx:146`, `userDetail.jsx:106`, `courseRatings.jsx:117` (rating: visible "4 of 5" text instead of a hint).
  - Overview: order is Finding, then "Needs attention" with the KPI strip, then the chart, then the queue panels. The open-work count is the lead figure (`text-4xl font-semibold tabular-nums`); the other KPIs stay `text-2xl` in a quieter strip. "Catalog and people" rows become links to their filtered lists. "Review" / "View all" links get `aria-label` with their target (`adminOverview.jsx:147,338,355`). `title` at `:243` becomes `Hint`.
- [ ] **Step 4: Run the tests**

Run: `npx vitest run __tests__/admin/overviewLinks.test.jsx __tests__/admin/courseDetailTabs.test.jsx __tests__/admin/courseStatus.test.jsx __tests__/admin/deadLetterList.test.jsx __tests__/admin/barChartHover.test.jsx`
Expected: PASS.
- [ ] **Step 5: Grep and commit**

Run: `grep -rnE 'function (Panel|Card|Section)\(' components/admin | grep -v ui/panel.jsx` — Expected: no output.
```bash
git add components/admin __tests__/admin
git commit -m "feat(admin): Panel on detail screens and overview, overview leads with open work"
```

---

### Task 9: Remove selector-based admin CSS

**Files:** Modify `app/globals.css` (rules near lines 713-720 and 743-753).

- [ ] **Step 1: Confirm nothing still needs them**

Run: `grep -rn 'data-slot="table-container"' components/admin; grep -rnE '<Table(\s|>)' components/admin | grep -v 'variant="admin"'`
Expected: no output (every admin table is a variant inside a Panel).
- [ ] **Step 2: Edit**
  - Delete `#admin-main :not(.bg-card) > [data-slot="table-container"] { ... }`.
  - `components/admin/ui/panel.jsx`: add `shadow-sm dark:shadow-none` to the section class (the page stays white, so panels keep their lift).
  - Shadow rule: change `:is(#admin-main, #overview)` to `#overview` only. `#overview` is the learner home (`components/home/homePage.jsx:10,81`) and must keep its shadow.
  - Narrow the blanket transition to `#admin-main tr`; shadcn `Button` and links already transition. Keep the `button:not(:disabled):active` 1 px press.
- [ ] **Step 3: Check the learner home is unchanged**

With the preview server, open `/home` signed in, light theme; in devtools the cards under `#overview` still compute `box-shadow` equal to `--shadow-sm`.
- [ ] **Step 4: Lint and commit**

```bash
git add app/globals.css
git commit -m "refactor(admin): move the admin panel shadow into Panel, drop selector-based table frame"
```

---

### Task 10: Verify

No code unless a check fails; a failure goes back to the task that owns the file.

- [ ] **Step 1: Full test suite** — `npm test` in the background. Expected: all pass, or only failures that also fail on `develop` (report both lists).
- [ ] **Step 2: Lint** — `npm run lint`. Expected: 42 problems, none in files this plan touched.
- [ ] **Step 3: Greps over `components/admin`**
  - `grep -rnE 'text-\[(10px|11px|0\.6875rem)\]' components/admin` — no output.
  - `grep -rnE '<(span|time|td|button|Badge|Button)[^>]*\stitle=' components/admin` — no output.
  - `grep -rn 'animate-ping\|before:w-\[3px\]' components/admin` — no output.
- [ ] **Step 4: Browser** (preview tool, signed in with an admin account and MFA by the user)

For Overview, Users, User detail, Runs, Catalog, Audit, Access, System, Settings: at 1440, 768 and 375 px, light and dark:
  - no sideways page scroll (`document.documentElement.scrollWidth <= innerWidth`);
  - axe WCAG 2.2 AA via the browser, 0 violations;
  - Tab reaches every `Hint` trigger and shows its text;
  - Catalog and Audit header stays while scrolling at 768 and 1440, and is not sticky at 375;
  - filter a list: rows do not replay their entrance; navigate to another screen: they do;
  - computed contrast of the neutral dot and row hover matches spec section 7.
  Screenshot one list and one detail screen per theme.
- [ ] **Step 5: Report** each check with its real output; anything not run is named as not run.
