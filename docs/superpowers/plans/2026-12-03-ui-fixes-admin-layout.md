# UI Fixes and Admin Layout Pass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make course cards, long strings, lists, the session-check screen, the admin MFA code entry and the admin screens hold up at 375px and 1280px with content of any length.

**Architecture:** Two base-layer CSS rules fix wrapping and stray list markers app-wide. Small component changes fix the course card and the session screen. A new `PinInput` replaces the raw MFA inputs. The admin pass adds a `LoadMore` footer, a `DetailSheet` wrapper and a scrolling body in `ConfirmDialog`, without touching the shared shadcn primitives.

**Tech Stack:** Next 16, React 19, Tailwind v4 (CSS-first, no preflight), shadcn (`components/shadcn`), vitest + @testing-library/react (jsdom).

**Spec:** `docs/superpowers/specs/2026-12-03-ui-fixes-admin-layout-design.md`

## Global Constraints

- No API, service, DB or MFA-logic change. Pagination stays cursor-based.
- No new dependency.
- Do not edit `components/shadcn/sheet.jsx` or `components/shadcn/dialog.jsx`.
- Learner copy goes through `messages/*`; admin copy stays English literals.
- Keep `list-disc` / `list-decimal` classes at `blogQueue.jsx:268`, `chatReports.jsx:131`, `contentKpiAdmin.jsx:144,157`, `mfaGate.jsx:157`, `recommendationCard.jsx:184`, `shadcn/field.jsx:223`.
- Class names asserted by `__tests__/admin/{adminTable,panel,sharedPieces,statusDot,ordersAdmin}.test.jsx` must still pass.
- Lint: no new problems beyond the 42 known. Full suite takes 5–10 minutes; run `__tests__/admin` and new tests per task.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A 6-digit code pasted as "123 456" or "123-456" lands as `123456` and submits once — Task 4 test.
2. A rejected auto-submitted code shows the error with the digits still visible; typing clears and starts over; no second request while one is pending — Task 4 test.
3. A stored time on a non-5-minute step (09:21) is shown and kept, never rounded — Task 5 test.
4. A 120-character unbroken string in lesson brief, lesson title, course title, blog title/author, profile username and bio does not scroll the page sideways at 375px — Task 1 browser check.
5. Courses or catalog filtered down below 50 rows hide the Load more button; filtered above 50 show the first 50 — Task 7 test.

---

### Task 1: Wrapping and list markers, app-wide

**Files:**
- Modify: `app/globals.css` (base layer, after the `:where(p,dd,li)` rule near `:436-443`)
- Modify: `styles/learning/[id]/lesson.css` (`.lesson_inline_code`, `.lesson_link`)
- Modify: `components/learning/[id]/lessonBrief.jsx:57-59`
- Modify (only where the browser check shows overflow): blog author links (`postPage.jsx:75`, `postMeta.jsx:28,31`, `postComments.jsx:58-59`, `postGridCard.jsx:71`), `profilePage.jsx:398`, `publicProfilePage.jsx:71`, `roadmapPage.jsx:309-310`, `studyingPage.jsx:266-267`

- [ ] **Step 1: Add the base rules to `app/globals.css` inside `@layer base`**

```css
:where(h1, h2, h3, h4, h5, h6, p, li, dd, dt, blockquote, figcaption, label) { overflow-wrap: break-word; }
:where(td, th) { overflow-wrap: anywhere; }
:where(ul, ol)[class] { list-style: none; }
```

- [ ] **Step 2: Add `overflow-wrap: anywhere;` to `.lesson_inline_code` and `.lesson_link` in `lesson.css`**
- [ ] **Step 3: In `lessonBrief.jsx:57-59`, give the docker-image `code` `min-w-0 break-all`**
- [ ] **Step 4: Browser check at 375px** with a 120-char unbroken string typed into devtools on each page in Review Focus 4. `document.documentElement.scrollWidth === innerWidth` on each. Where a flex child still overflows, add `min-w-0` plus `truncate` (single-line labels: usernames, module titles) or `break-words` (titles, bio) to that element only.
- [ ] **Step 5: Check markers** — settings "Purchases / Points" list, admin order sheet "Payments", help menu, command palette, MFA recovery codes: no bullets. `grep -rn "list-disc\|list-decimal" components` lists still render markers.
- [ ] **Step 6: Commit** `fix(ui): wrap long strings and drop stray list markers app-wide`

### Task 2: Course card alignment

**Files:**
- Modify: `components/course/courseItem.jsx:144-245`
- Modify: `components/course/coursePage.jsx:51-73` (skeleton), `:231` (grid `li`)

- [ ] **Step 1:** `li` at `coursePage.jsx:231` gets `flex`. Title `h3` gets `min-h-[2lh]` (two `leading-snug` lines).
- [ ] **Step 2:** Wrap the stats `dl` (`:196`) and the button row (`:205`) in one `<div className="mt-auto flex flex-col gap-3.5">`; remove `mt-auto` from the button row.
- [ ] **Step 3:** Mirror the structure in `CourseItemSkeleton`.
- [ ] **Step 4: Browser check** at 1280px (3 columns) and 640px (2 columns): in every row, stats boxes and buttons share one top edge (`getBoundingClientRect().top` equal per row).
- [ ] **Step 5: Commit** `fix(course): align card stats and actions across a row`

### Task 3: Session-check screen

**Files:**
- Create: `components/auth/statusMark.jsx`
- Modify: `components/auth/logoutStatus.jsx:35-38`
- Modify: `components/auth/authRecoveryDialog.jsx`

**Interfaces:**
- Produces: `export function StatusMark({ size = "lg" | "sm", spinning = true })` — the soft-primary circle with `LogoMark` (36px for `lg` in `size-16`, 18px for `sm` in `size-8`) and, when `spinning`, the `motion-safe:animate-spin` ring. `aria-hidden`.

- [ ] **Step 1:** Create `StatusMark` from `logoutStatus.jsx:35-38`; `LogoutStatus` uses it (`size={centered ? "lg" : "sm"} spinning={!failed}`). No visual change there.
- [ ] **Step 2:** `AuthRecoveryDialog` body becomes the `LogoutStatus centered` layout: `StatusMark size="lg" spinning={state === "checking"}`, `<p role="status" className="text-sm font-medium">`, and for non-checking states the shadcn `Button` with `LuRotateCw` and `t("retry")`. Dialog behaviour unchanged.
- [ ] **Step 3: Browser check:** call the recovery store's `beginRecovery("checking")` then the unavailable state from devtools; screenshot both at 375px, light and dark.
- [ ] **Step 4: Commit** `feat(auth): session check screen shows the logo and a progress ring`

### Task 4: PIN input for admin MFA

**Files:**
- Create: `components/admin/ui/pinInput.jsx`
- Test: `__tests__/admin/pinInput.test.jsx`
- Modify: `components/admin/mfa/mfaGate.jsx:17,41-87`
- Modify: `components/admin/mfa/stepUpDialog.jsx`

**Interfaces:**
- Produces: `export default function PinInput({ id, value, onChange, onComplete, length = 6, disabled, invalid, describedBy, autoFocus })`.
  - One `<input>` (`inputMode="numeric"`, `autoComplete="one-time-code"`, `maxLength={length}`, `aria-invalid`, `aria-describedby`) laid transparently over `length` slots, grouped 3 + 3, `size-11 sm:size-12`.
  - `onChange(digits)` gets the value with every non-digit removed, cut to `length`.
  - `onComplete(digits)` fires once when the value reaches `length`, never while `disabled`.
  - `invalid`: slots take the destructive border.
- Produces: `export function digitsOnly(text, length)` from the same file.

- [ ] **Step 1: Write the failing tests**

```jsx
it("keeps digits only", () => expect(digitsOnly("12a 3-456", 6)).toBe("123456"));
it("cuts to length", () => expect(digitsOnly("1234567", 6)).toBe("123456"));
it("pasting '123 456' completes once", () => {
    // controlled wrapper; fireEvent.change(input, { target: { value: "123 456" } })
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("123456");
});
it("does not complete while disabled", () => { /* disabled + 6 digits → onComplete not called */ });
it("labels the real input", () => { /* <label htmlFor="c">Code</label> → getByLabelText("Code") has autocomplete one-time-code */ });
```

- [ ] **Step 2:** `npx vitest run __tests__/admin/pinInput.test.jsx` → FAIL (module missing).
- [ ] **Step 3:** Implement `pinInput.jsx`.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5: Wire `CodeForm` in `mfaGate.jsx`.** App-code mode renders `PinInput` with `onComplete` calling the submit path (guarded by `busy`). On a rejected code: keep the digits, show `FieldError`, set `invalid`; the next change replaces the value with the newly typed digit. Recovery mode renders the shadcn `Input` (`maxLength={20}`, text). Delete `inputClass`. The recovery toggle becomes a `Button variant="link"`.
- [ ] **Step 6: Same in `stepUpDialog.jsx`**, adding the "Use a recovery code" / "Use the app code" toggle; hint text per mode ("6 digits from your authenticator app." / "One of the codes you saved when you set this up. Each works once.").
- [ ] **Step 7:** Add to the test file: `"a rejected code stays visible until the next key"` using `CodeForm` exported for test, `onSubmit` rejecting → input value still `123456`, error text shown; change to `"7"` → value `"7"`.
- [ ] **Step 8:** `npx vitest run __tests__/admin/pinInput.test.jsx __tests__/admin/adminMfa.test.js` → PASS. Browser check of the verify gate at 375px.
- [ ] **Step 9: Commit** `feat(admin): six-slot PIN entry for the authenticator code`

### Task 5: 24-hour time picker in DateField

**Files:**
- Modify: `components/admin/ui/dateField.jsx:112-126`
- Test: `__tests__/admin/dateField.test.jsx`

**Interfaces:**
- Produces: `export function minuteOptions(current)` → numbers `0,5,…,55`, plus `current` inserted in order when it is not a multiple of 5.

- [ ] **Step 1: Failing tests**

```js
it("steps by five", () => expect(minuteOptions(10)).toEqual([0,5,10,15,20,25,30,35,40,45,50,55]));
it("keeps an off-step minute", () => expect(minuteOptions(21)).toContain(21));
it("does not round a stored 09:21", () => { /* render withTime value "2026-12-03T09:21"; hour select shows 09, minute select shows 21 */ });
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Replace the `Input type="time"` with two shadcn `Select`s (hour `00`–`23`, minute from `minuteOptions`), `w-[4.5rem]` each, joined by ":", both calling the existing `setTime("HH:mm")`. Visible label "Time" stays tied to the hour select; minute select gets `aria-label="Minute"`.
- [ ] **Step 4:** Run → PASS. Browser: user suspend dialog and announcement send-at show 24h values.
- [ ] **Step 5: Commit** `fix(admin): 24-hour time selects in the date field`

### Task 6: Admin drawers, dialogs, forms, headers

**Files:**
- Create: `components/admin/ui/detailSheet.jsx`
- Modify: `components/admin/confirmDialog.jsx:69-112`
- Modify: `components/admin/ordersAdmin.jsx:58-130`, `components/admin/audit/auditPage.jsx:209-233`
- Modify: `components/admin/enrollments/enrollmentsPage.jsx:100-141`, `components/admin/accessAdmin.jsx` (labels)
- Modify: `components/admin/users/userDetail.jsx:340`, `components/admin/courses/courseDetail.jsx:176`, `components/admin/runs/runDetail.jsx:202`
- Modify: `components/admin/shell/adminShell.jsx:283` (environment chip)

**Interfaces:**
- Produces: `export default function DetailSheet({ open, onOpenChange, title, description, footer, children })` — `SheetContent` `w-full sm:max-w-xl flex flex-col p-0`; header `border-b px-5 py-4`; body `@container min-h-0 flex-1 overflow-y-auto px-5 py-4`; optional footer `border-t px-5 py-3`.

- [ ] **Step 1:** `ConfirmDialog`: `AlertDialogContent` gets `max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto]`; children, reason and phrase fields go in `<div className="@container -mx-1 min-h-0 overflow-y-auto px-1 space-y-4">`. Phrase input becomes shadcn `Input` (`font-mono`).
- [ ] **Step 2:** `DetailSheet`; order and audit sheets use it. Order sheet title becomes `Order` with the id as description (unchanged text). Audit `Diff` table loses its own `md:max-h-[70dvh]` when inside the sheet (one scroll area).
- [ ] **Step 3:** Grant-access form and `accessAdmin` move to `Field` / `FieldLabel` / `FieldDescription` (Expires hint: "Leave empty for no end date."). Grid keeps `@xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end`.
- [ ] **Step 4:** The three detail screens render `PageHeader` while loading with `title={<Skeleton className="h-7 w-48" />}`.
- [ ] **Step 5:** Environment chip: label visible on phones as a short form (`Prod` / `Dev` / `Stg`, from the existing value), full label from `sm`.
- [ ] **Step 6:** `npx vitest run __tests__/admin` → PASS. Browser 375px: rename dialog (two columns at 1280px, one at 375px, buttons visible with a long description), order sheet (no bullet, header fixed), audit sheet (one scroll), grant form labels aligned.
- [ ] **Step 7: Commit** `fix(admin): scrolling dialogs and sheets, consistent fields and headers`

### Task 7: Admin lists — Load more, rows, tabs

**Files:**
- Create: `components/admin/ui/loadMore.jsx`
- Test: `__tests__/admin/loadMore.test.jsx`
- Modify: `components/admin/ordersAdmin.jsx:198-240`, `components/admin/enrollments/enrollmentsPage.jsx:67-97,155-163,198-205`, `components/admin/runs/runList.jsx:55,72-101,188-211`, `components/admin/audit/auditPage.jsx` (footer), `components/admin/courseAdmin.jsx:23-55`, `components/admin/catalog/catalogPage.jsx:96-123`, `components/admin/system/systemPage.jsx:228`, `components/admin/ui/tabBar.jsx`

**Interfaces:**
- Produces: `export default function LoadMore({ shown, total, hasMore, loading, onMore, label = "Load more" })` — renders `"{shown} of {total}"` when `total` is a number, else `"{shown} shown"`; the button only when `hasMore`; `loading` disables it and shows "Loading…".
- Produces: `export function useClientPage(rows, size = 50)` → `{ visible, shown, total, hasMore, more }`; resets to the first page when `rows` changes identity.

- [ ] **Step 1: Failing tests**

```jsx
it("shows a total when given", () => { render(<LoadMore shown={50} total={120} hasMore onMore={fn} />); expect(screen.getByText("50 of 120")).toBeTruthy(); });
it("falls back to shown", () => { /* total undefined → "50 shown" */ });
it("hides the button at the end", () => { /* hasMore false → queryByRole("button") null */ });
it("pages client rows", () => { /* renderHook(useClientPage, 120 rows) → visible 50; act(more) → 100; rerender with 30 rows → visible 30, hasMore false */ });
```

- [ ] **Step 2:** `npx vitest run __tests__/admin/loadMore.test.jsx` → FAIL.
- [ ] **Step 3:** Implement `loadMore.jsx`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Replace the hand-written footers in orders (total from the API), enrollments, runs and audit with `LoadMore` in the Panel footer. Keep the "Load more" label (asserted by `ordersAdmin.test.jsx`).
- [ ] **Step 6:** Courses and catalog: `useClientPage` over the filtered rows + `LoadMore`.
- [ ] **Step 7:** Rows below `@xl` for orders, courses, enrollments, runs: line one title (`truncate`, full width), line two meta + status + amount (`flex flex-wrap gap-x-2 text-xs text-muted-foreground`). QueueStrip rows and catalog name cell use `px-4`.
- [ ] **Step 8:** `TabBar`: `useEffect` on the active key calls `scrollIntoView({ block: "nearest", inline: "nearest" })` on the `aria-current` link. Runs and system use `ListErrorLine` / `EmptyLine`.
- [ ] **Step 9:** `npx vitest run __tests__/admin` → PASS. Browser 375px: each list readable, Load more works on orders and audit, Runs tabs show the active tab.
- [ ] **Step 10: Commit** `fix(admin): shared Load more footer, two-line rows on phones`

### Task 8: Whole-branch check

- [ ] **Step 1:** `npx eslint` on every changed file → no new problems.
- [ ] **Step 2:** `npx vitest run __tests__/admin __tests__/sandbox` and the new tests → PASS. Run the full suite in the background; report its result.
- [ ] **Step 3:** Browser pass, 375px and 1280px, light and dark: course grid, lesson with a long string, settings, session screen, MFA gate, every admin screen touched. Look for the stray "5" (spec: Open); fix at the source if found, otherwise report.
- [ ] **Step 4:** Report what was verified and what was not.
