# Search input: one shared component

Date: 2026-11-26. Size: small change (short design).

## Intent

Search boxes look and behave differently across the app. The help page shows two clear buttons: the app's own `LuX` plus the browser's native `type="search"` cancel button. The goal is one consistent search box everywhere, learner side and admin, with no redundant controls.

## Goals

- Exactly one clear button on every search box, drawn by the app, shown only when the box has text.
- Same frame, height, search icon placement and clear behaviour on every page.
- Esc clears the box; after clearing, focus stays in the box.

## Non-goals

- No change to the labelled form field `InputGroup` in `components/ui/input.jsx` (login, signup, settings). Its clear and password toggle stay as they are.
- No new search features (suggestions, history, keyboard shortcut to focus).
- No change to filter, debounce or submit logic of the existing search bars.

## Anti-goals

- A page that still shows two × buttons in Chrome/Edge/Safari.
- Losing behaviour a page has today: the blog GET form without JS, the `SearchBar` spinner and filter button, admin debounce in `listSearch`.

## Approaches

- **A. Shared `SearchInput` component (picked).** One component in `components/ui/searchInput.jsx`, every search box uses it. One place to fix, no drift. Costs a larger diff (about 8 files) and one test update.
- **B. Patch each site.** Global CSS hides the native button, each site copies the `InputGroupButton` + `LuX` block. Smaller per-file change, but repeats the clear button in 7 places: the drift that caused the bug.

Picked A because the request is lasting consistency, not only the double-× fix.

## Design

`components/ui/searchInput.jsx` ('use client'), built on shadcn `InputGroup`, `InputGroupAddon`, `InputGroupInput`, `InputGroupButton`:

- Props: `value`, `onChange`, `onClear`, `label` (aria-label, and placeholder fallback), `placeholder`, `className` (on the group), `children` (extra inline-end addons, rendered after the clear button), `ref` (forwarded to the input), rest spread onto the input (`id`, `name`, `maxLength`, `minLength`, `autoComplete="off"` default, `readOnly`, `spellCheck`…).
- Leading addon: `LuSearch`, `aria-hidden`.
- Input: `type="search"`.
- Clear: `InputGroupButton size="icon-xs"` with `LuX`, `aria-label` = `shell.search.clearSearch`; shown when `value` is non-empty and the input is not `readOnly`/`disabled`. Click calls `onClear()` then focuses the input.
- Esc while the box has text: same as clicking clear (and stops propagation so a surrounding dialog does not close).
- Native cancel button hidden once, globally, in `app/globals.css`: `input[type="search"]::-webkit-search-cancel-button { appearance: none; display: none; }` (plus `-webkit-search-decoration`). The per-site classes in `searchBar.jsx` and `blogFilters.jsx` are removed.

Call sites moved to `SearchInput`:

| File | Notes |
|------|-------|
| `components/ui/searchBar.jsx` | spinner and filter trigger go in `children`; spinner replaces the clear button while `pending` (keep today's rule) |
| `components/blog/blogFilters.jsx` | keeps `rounded-full`, `id`, `name="q"`, `ref`, min/max length; `onClear` = existing `clear` |
| `components/help/helpPage.jsx` | visible label kept as a `<label htmlFor>` above the box; fixes the double × |
| `components/chat/inbox.jsx` | gains a clear button |
| `components/contact/contactPage.jsx` | skeleton search, `readOnly`, no clear |
| `components/admin/ui/listSearch.jsx` | replaces `Input` + absolute icon; clear sets draft to `''` |
| `components/admin/accessAdmin.jsx` | same; keeps `id` and the sr-only `Label` |
| `components/admin/settings/settingsPage.jsx` | same; keeps `max-w-sm` |

Tests: update `__tests__/blog/blogFeed.test.jsx:105` (class assertion on the removed per-site class). Add one small test for `SearchInput`: clear button appears only with text, click and Esc call `onClear`.

## Left to the builder

- Confirm the admin layout's intl provider includes the `shell` namespace; if not, add it or pass the label in.
- Exact heights: keep each page's current height (`h-10` where set today).
