# Search Input Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One shared `SearchInput` so every search box (learner and admin) has the same frame and exactly one clear button.

**Architecture:** New client component `components/ui/searchInput.jsx` on shadcn `InputGroup`. Native `::-webkit-search-cancel-button` hidden once in `app/globals.css`. Eight call sites switch to it; their own submit, debounce and filter logic stays.

**Tech Stack:** Next.js (App Router), React 19, next-intl, Tailwind, shadcn `input-group`, react-icons `lu`, Vitest + Testing Library (jsdom).

**Spec:** `docs/superpowers/specs/2026-11-26-search-input-design.md`

## Global Constraints

- Clear label: `shell.search.clearSearch` ("Clear search" / "Xóa tìm kiếm"). `shell` is in `ADMIN_NAMESPACES`, so admin can use it.
- Clear shows only when `value` is non-empty and input is not `readOnly` / `disabled`.
- Do not touch `components/ui/input.jsx` (`InputGroup` labelled field).
- Keep each page's current height and shape (`h-10`, `rounded-full`, `max-w-sm`).
- Tests live in `__tests__/`, files start with `// @vitest-environment jsdom`; next-intl is mocked globally with real dictionaries (`__tests__/setup/intl.js`).

## Review Focus

1. Esc inside a dialog/sheet (admin command palette, filter sheet): clearing must not close the dialog — `stopPropagation` only when there was text to clear. Test in Task 1.
2. Esc on an empty box must do nothing and let Esc bubble (dialogs still close). Test in Task 1.
3. Blog search without JS: still a GET form with `name="q"`; the hidden native × must not break submit. Covered by existing blog tests (Task 2).
4. `SearchBar` while `pending`: spinner replaces the clear button, filter button stays. Test in Task 2.
5. Admin `listSearch` clear: draft `''` must still debounce through to `onChange('')`. Test in Task 3.

---

### Task 1: `SearchInput` component + global CSS

**Files:**
- Create: `components/ui/searchInput.jsx`
- Modify: `app/globals.css` (base layer)
- Test: `__tests__/ui/searchInput.test.jsx`

**Interfaces:**
- Produces: `export default function SearchInput({ value, onChange, onClear, label, placeholder, className, children, ref, readOnly, disabled, autoComplete = "off", ...inputProps })`. Renders `InputGroup(className)` > `InputGroupAddon aria-hidden` (`LuSearch`) > `InputGroupInput type="search" aria-label={label} placeholder={placeholder ?? label}` > `InputGroupAddon align="inline-end"` containing the clear `InputGroupButton size="icon-xs"` (when clearable) then `children`. Clearable = `typeof onClear === "function" && Boolean(value) && !readOnly && !disabled`. The inline-end addon renders only if clearable or `children`.

- [ ] **Step 1: Write failing tests** in `__tests__/ui/searchInput.test.jsx`:
  - `"shows no clear button when empty"`: render with `value=""` → `queryByRole("button", { name: "Clear search" })` is null.
  - `"clear button calls onClear and refocuses the box"`: `value="abc"`, click button → `onClear` called once, `document.activeElement === getByRole("searchbox")`.
  - `"Esc with text clears and does not bubble"`: wrap in `<div onKeyDown={parentSpy}>`, keyDown Escape on searchbox → `onClear` called, `parentSpy` not called.
  - `"Esc on empty box bubbles and does not clear"`: `value=""` → `onClear` not called, `parentSpy` called.
  - `"readOnly hides clear"`: `value="abc" readOnly` → no clear button.
  - `"renders children after clear"`: children `<button>Filters</button>` present.
- [ ] **Step 2: Run** `npx vitest run __tests__/ui/searchInput.test.jsx` — expect FAIL (module not found).
- [ ] **Step 3: Implement** the component. Internal `useRef` merged with the `ref` prop (callback ref setting both). `onKeyDown`: if `Escape` and clearable → `preventDefault`, `stopPropagation`, `onClear()`; then call `inputProps.onKeyDown` if given.
- [ ] **Step 4: Add to `app/globals.css`** in `@layer base`: `input[type="search"]::-webkit-search-cancel-button, input[type="search"]::-webkit-search-decoration { -webkit-appearance: none; appearance: none; display: none; }` with a one-line comment: app draws its own clear.
- [ ] **Step 5: Run** the test file — expect PASS.
- [ ] **Step 6: Commit** `feat(ui): shared SearchInput with single clear button`.

### Task 2: Learner-side call sites

**Files:**
- Modify: `components/ui/searchBar.jsx:323-422`, `components/blog/blogFilters.jsx:72-94`, `components/help/helpPage.jsx:53-62`, `components/chat/inbox.jsx:142-152`, `components/contact/contactPage.jsx:213-223`
- Test: `__tests__/blog/blogFeed.test.jsx:103-107`, add one case to the existing `SearchBar` test file if present (grep `searchBar` in `__tests__`), else `__tests__/ui/searchBar.test.jsx`

**Interfaces:**
- Consumes: `SearchInput` from Task 1 (default import `@/components/ui/searchInput`).

- [ ] **Step 1: Update blog test** at `blogFeed.test.jsx:103`: rename to `"shows exactly one clear button"`; drop the class assertion; assert `getAllByRole("button", { name: "Clear search" }).length === 1`.
- [ ] **Step 2: Add SearchBar test** `"pending shows the spinner instead of clear"`: render `<SearchBar value="x" pending isFilter={false} />` → no "Clear search" button, `getByLabelText("Loading results")` present.
- [ ] **Step 3: Switch call sites:**
  - `searchBar.jsx`: `SearchInput` with `className="h-10 bg-background"`, `name="search"`, `maxLength={SEARCH_MAX_LENGTH}`, `label={effectivePlaceholder}`, `onClear={pending ? undefined : handleClearSearch}` (no clear while pending), spinner (when `pending`) and filter trigger as `children`. Remove the webkit class.
  - `blogFilters.jsx`: keep `id="blog-search"`, `ref={inputRef}`, `name="q"`, `minLength={2}`, `maxLength={100}`, `className="rounded-full max-lg:h-10"`, `label={t("search")}`, `placeholder={t("searchPlaceholder")}`, `onClear={clear}`. Drop the old clear addon, the webkit class and its comment.
  - `helpPage.jsx`: replace `InputGroup` with a `<label htmlFor="help-search" className="text-xs font-semibold">{t("searchLabel")}</label>` + `SearchInput id="help-search" name="help-search"` `onClear={() => setSearchQuery("")}`. Remove unused imports.
  - `inbox.jsx`: `SearchInput label={t("filter")} onClear={() => setFilter("")}`.
  - `contactPage.jsx` skeleton: `SearchInput readOnly className="h-10 bg-background" label={t("find.placeholder")}` with `value=""` and no `onClear`.
- [ ] **Step 4: Run** `npx vitest run __tests__/blog __tests__/ui __tests__/help __tests__/chat __tests__/contact` — expect PASS.
- [ ] **Step 5: Commit** `refactor(ui): learner search boxes use SearchInput`.

### Task 3: Admin call sites

**Files:**
- Modify: `components/admin/ui/listSearch.jsx:36-40`, `components/admin/accessAdmin.jsx:45-58`, `components/admin/settings/settingsPage.jsx:66-74`
- Test: existing admin tests touching these (grep `listSearch|accessAdmin|Filter permissions` in `__tests__/admin`); add `"clear empties the box and reports ''"` to the `listSearch` test (create `__tests__/admin/listSearch.test.jsx` if none): type "ab", wait for `onChange("ab")`, click "Clear search", expect searchbox value `""` and `onChange` last called with `""` (fake timers, advance `delay`).

**Interfaces:**
- Consumes: `SearchInput` from Task 1.

- [ ] **Step 1: Write the listSearch clear test** — expect FAIL (no clear button).
- [ ] **Step 2: Switch call sites** (drop `relative` wrapper + absolute `LuSearch`, keep widths):
  - `listSearch.jsx`: `SearchInput className="w-full max-w-sm" label={label} maxLength={100} value={draft} onChange={(e) => setDraft(e.target.value)} onClear={() => setDraft("")}`.
  - `accessAdmin.jsx`: keep sr-only `Label htmlFor`; `SearchInput id="admin-user-search" label="Username, email or user id" spellCheck={false} onClear={() => onQuery("")}`.
  - `settingsPage.jsx`: `SearchInput className="max-w-sm" label="Filter permissions" placeholder="Filter by permission, resource or description" onClear={() => setQuery("")}`.
  - Remove now-unused `Input` / `LuSearch` imports.
- [ ] **Step 3: Run** `npx vitest run __tests__/admin __tests__/ui` — expect PASS.
- [ ] **Step 4: Commit** `refactor(admin): admin search boxes use SearchInput`.

### Task 4: Verify

- [ ] **Step 1:** `npx eslint components/ui/searchInput.jsx components/ui/searchBar.jsx components/blog components/help components/chat/inbox.jsx components/contact/contactPage.jsx components/admin` — no new problems (baseline: 42 pre-existing repo-wide).
- [ ] **Step 2:** Browser: `/help`, `/blog`, `/chat`, a `SearchBar` page, `/admin/users`, `/admin/settings` — type text, confirm exactly one ×, click × and Esc clear, light + dark, mobile width 375.
- [ ] **Step 3:** `grep -rn "search-cancel-button" components` returns nothing.
