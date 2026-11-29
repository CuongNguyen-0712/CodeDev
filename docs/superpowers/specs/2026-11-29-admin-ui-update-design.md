# Admin UI update: design

Date: 2026-11-29. Status: for review. Scope: the admin panel only.

## 1. Intent

Update the admin panel's layout, shared components, tooltips and contrast on the visual language it
already has. The owner asked for an update, not a new direction, and limited it to admin.

The input is six static code audits, one per design skill (`ui-ux-pro-max:design`,
`ui-ux-pro-max:ui-styling`, `ui-ux-pro-max:ui-ux-pro-max`, `hallmark`, `taste-skill:design-taste-frontend`,
`impeccable`). None of them rendered a page. Every visual claim below is from reading code and is
confirmed or dropped in the verification phase (section 9).

## 2. Scope

In: `app/admin/**`, `components/admin/**` (59 files), the admin rules in `app/globals.css`
(`[data-admin-view]`, `#admin-main`, `.admin-shell`), and admin-only wrappers around
`components/shadcn/*`.

Out: learner and public pages. A change to a shared shadcn primitive is allowed only if learner pages
render the same before and after; otherwise the change goes in an admin wrapper.

## 3. Goals, non-goals, anti-goals

Goals:

1. One page skeleton on every admin screen.
2. One panel component in place of the hand-written frames.
3. No information that only a mouse hover can reach.
4. Fix the measured contrast gaps (section 7).
5. Remove the house-rule violations found in admin (section 8).

Non-goals (backlog, not this work):

- Sortable column headers with `aria-sort`.
- "Showing 40 of 212" counts on Load more.
- Copy buttons for ids and SQL.
- A density toggle.
- A `--disabled-foreground` token to replace `opacity-50`.
- `PRODUCT.md` / `DESIGN.md` through impeccable `init`.

Anti-goals: a new palette, new fonts, new radius or a new brand accent; any visible change on learner
pages; a new dependency.

## 4. Approaches

| Approach | What it is | Trade-off |
|---|---|---|
| A. Primitives first (chosen) | Fix tokens and CSS, build the shared admin primitives, then migrate screens onto them | Two early phases show little on screen; after that every screen converges and the diff per screen is small |
| B. Screen by screen | Polish each screen in turn, extract primitives when a pattern repeats | Visible progress early; this is how the four local Panel variants came to exist |
| C. CSS only | Keep the markup, tighten the `#admin-main` selector rules | Smallest diff; keeps styling by selector accident, which two audits rated high |

A is chosen: the audits agree the main defect is drift between hand-written copies, and only shared
primitives remove it.

## 5. Decisions

Made by the owner (the skills disagreed):

| Topic | Decision |
|---|---|
| Page title | h1 stays `text-2xl` (24 px) semibold |
| Panel separation | Admin content ground uses `--canvas`; panels are `bg-card` with a border and no resting shadow, in both themes |
| Table header | Sticky while scrolling |
| Row arrival animation | Plays on the first load of a screen only; not on filter, page change or refetch |

Made by the orchestrator (majority of the audits; change them if wrong):

| Topic | Call | Basis |
|---|---|---|
| Section heading | h2 `text-base font-semibold`, h3 `text-sm font-medium` | 5 of 6 |
| Native `title` | Not used in admin for a control name or for data | 5 of 6 |
| Table row | 40 px header (`h-10`), `p-2` cells, `text-sm` | current values; 4 of 6 |
| Smallest text | 12 px (`text-xs`); no `text-[10px]` / `text-[11px]` | 6 of 6 |
| Brand violet | Primary button, active nav row, links, focus ring only | 6 of 6 |
| Production env chip | Neutral (muted chip, solid dot); staging and development keep colour | 2 of 6, none against |
| Active tab | Stays `border-foreground`; tabs are neutral chrome | 1 for violet, 1 against |
| Critical finding dot | Static; the endless `animate-ping` is removed | 2 of 6, none against |
| Radius | Unchanged: `rounded-lg` panels, `rounded-md` controls | 6 of 6 |
| Where the canvas goes | On `#admin-main` (the content scroller, `adminShell.jsx:273`) only. The sidebar stays `--card` and the top bar (`adminShell.jsx:237`) stays `bg-background`, each with its existing border | Orchestrator's call after the builder check; nothing uses `bg-canvas` in admin today |
| TabBar keyboard model | Drop `role="tablist"` / `role="tab"`; render a `<nav aria-label>` of buttons with `aria-current`. Same props for all eleven callers | Every caller is URL-driven (`update` / `updateUrl`) and none renders a tabpanel |
| "First load" for row arrival | Each mount of the `data-admin-view` wrapper, which is keyed on `pathname|zone`. A tab or filter change on the same route does not replay it | Orchestrator's call |
| Sticky fallback | If page-level sticky fails the spike, the container fallback is taken, at 768 px and wider only. Phones get the restyled header without sticky | Avoids a nested scroll box at 375 px |

## 6. Design

### 6.1 Page skeleton

Every list screen, top to bottom:

```
PageHeader   h1 (noun) + one finding line + at most one primary action
TabBar       only where the screen has tabs
Toolbar      search | filters | count            bulk actions on the right
Panel        the table or list, sticky header
Pagination / Load more
```

Detail screens: PageHeader, TabBar, then a stack of Panels in a one or two column container-query
grid. Gaps are fixed: 24 px under the header, 16 px under the TabBar, 12 px under the Toolbar. No
screen sets its own margins between these parts.

### 6.2 New and changed primitives (`components/admin/ui/`)

| Primitive | Replaces | Notes |
|---|---|---|
| `panel.jsx` | `Panel` in `overview/adminOverview.jsx:42`, `Card` in `system/systemPage.jsx:37`, the one in `settings/settingsPage.jsx:25`, `Section` in `contentKpiAdmin.jsx:32`, and the hand-written `rounded-lg border border-border bg-card` blocks | Props: `title`, `description`, `badge`, `action`, `footer`, `bare`, `busy`. One header padding. Start from the overview version |
| `toolbar.jsx` | Per-page rows around `ListSearch` and filters | Slots: search, filters, count, right side. `ListSearch` loses its own `mb-3` |
| `hint.jsx` | Native `title` | A wrapper on shadcn `Tooltip`. Trigger is focusable (`tabIndex={0}` when it is not already a control) |
| `relTime.jsx` | `title` on `formatRelative` spans | `<time dateTime>` inside `Hint`, showing the absolute time |
| Admin table header | `TableHead` look in admin | `text-xs font-medium text-muted-foreground`, tinted ground, sticky. Admin only |
| `tabBar.jsx` (changed) | Current `role="tablist"` without keyboard support | A `<nav>` of buttons with `aria-current` (section 5). Focus ring must not be clipped by the scroller (`ring-inset`) |
| `rowAction.jsx` (changed) | `title={label}` | No `title`. The hint shows `label target` only while the word is hidden (`@max-2xl`). Tooltip content is portalled, so a container-query class on it does not work; the builder picks the mechanism. A hint that repeats a visible word on desktop is not acceptable |

`PageHeader` already exists at `components/admin/shell/pageHeader.jsx` and is the base. It keeps its
props; only its bottom gap moves into the skeleton.
| `statusDot.jsx` (changed) | `bg-muted-foreground/60` | Solid `bg-muted-foreground` |

`TooltipProvider` is already mounted app-wide in `contexts/providers.jsx:37` with a 300 ms delay. No
new provider. `sideOffset` for admin hints is 6.

### 6.3 Shell (`components/admin/shell/`)

- Active nav row: the tinted row and weight only. The 3 px `::before` bar at `adminShell.jsx:41` goes.
- Icon-only buttons (theme, log out, sidebar trigger, phone Search): shadcn `Button` with an icon
  size, each inside `Hint`. No hand-written focus ring.
- Sidebar group labels: sentence case, `text-xs font-medium`, no tracking.
- "Admin" tag, kbd chip, bottom-bar count, chart ticks: 12 px. Reuse `components/shadcn/kbd.jsx` and
  `badge.jsx`.
- `max-w-[1280px]` becomes `max-w-7xl`.
- Bottom bar: "More" carries a dot when a hidden section has a pending count.

### 6.4 Overview

One thing leads: the finding and "Needs attention" come first, then the chart, then the queues. One
KPI figure is larger than the others. "Catalog and people" rows link to their filtered lists. Links
named only "Review" or "View all" get the target in their accessible name.

### 6.5 Motion and CSS

- Row arrival runs once per screen load. Suggested mechanism: scope the rule to
  `[data-admin-view]:not([data-settled])` and set `data-settled` after the first animation.
- Durations and curves come from `--duration-*` and `--curve-*`.
- The table frame rule (`globals.css:743`) and the light-mode shadow rule (`:751`) are deleted once
  every table sits in a `Panel`.
- The blanket `#admin-main :is(a, button, tr)` transition is removed where the control already has one.
  The 1 px press stays.
- Reduced motion keeps turning all of it off.

## 7. Contrast

No text pair fails in either theme (computed from the hex values by two audits). Fixes:

| Item | Now | Change |
|---|---|---|
| Neutral status dot on card, light | `#A09DA8` on `#FFFFFF`, 2.66:1 | Solid `--muted-foreground`, `#605B6E`, 6.52:1 |
| Table row hover and expanded | `bg-muted/50`: 1.07:1 light, 1.03:1 dark | `bg-accent` in admin tables |
| Dark panel edge | `--border` on card, 1.88:1, no ground step | Solved by the `--canvas` ground |
| Comment at `globals.css:189` | Records 3.35 for dark `--input` | Correct to the measured 4.27 / 3.81 / 3.54 |

To re-measure, not yet a finding: light status text on its soft surface sits at 4.60 to 4.65, so it is
re-checked after any tint change. One audit reported `--primary-ink` on `--sidebar-accent` at 4.30:1,
but `.admin-shell` overrides `--sidebar-accent` to `--muted`, so it likely does not apply in admin.

## 8. Constraints

- House rules in `.agents/CLAUDE.md`: no emoji, no native `<select>`, no one-sided coloured border,
  eight interactive states, token by intent, no hardcoded hex, px or timing.
- JSX, not TypeScript. Tailwind v4, tokens only. Icons from lucide through the existing import style.
- Copy follows the file's existing convention: admin screens hard-code English, except the files that
  already call `useTranslations` (the announcements screens), which keep using `messages/`.
- Sticky header: the shadcn table container scrolls sideways, and a sticky header inside a sideways
  scroller sticks to that container, not to the page (the 2026-11-03 note records this for Roles). If
  page-level sticky is not possible on a table that scrolls sideways, the container becomes the
  vertical scroller with a maximum block size on the long lists (Catalog, Audit, Roles). Spike this
  before migrating tables.
- No number is reported that was not measured.

## 9. Phases and verification

| Phase | Content | Done when |
|---|---|---|
| 1. Tokens and CSS | Canvas ground, hover, dot, motion tokens, first-load rows, comment fix | Admin renders with no shadow rule in use |
| 2. Primitives | Section 6.2, with the sticky-header spike first | Each primitive has its states; `Hint` is reachable by keyboard |
| 3. Shell | Section 6.3 | No `title` and no 11 px text in `shell/` |
| 4. Lists | Skeleton on every list screen | No hand-written panel frame or raw `<th>` in list screens |
| 5. Details and overview | Section 6.4, detail screens | Same checks on detail screens |
| 6. Verify | See below | All checks reported with their real output |

Verification, every phase: `npm run lint` (42 known problems are the baseline; no new ones) and the
affected Vitest files. Phase 6: the admin screens in a browser at 1440, 768 and 375 px in light and
dark; axe on each; keyboard reach of every `Hint`; no sideways scroll; `grep` shows no `title=` on a
native element (button, span, time, td, `Badge`, `Button`) in `components/admin`, and no
`text-[10px]`, `text-[11px]`. A `title` prop on `PageHeader`, `Panel`, a dialog or `ConfirmDialog`
is a heading, not a tooltip, and is not a violation.

## 10. Left to the builder

- Whether admin table styling is a wrapper file or a variant prop, as long as learner tables do not change.
- The mechanism for first-load-only rows.
- Order of screens inside phases 4 and 5.
- Which KPI leads on the overview, from the data that exists.
- Exact props of `Panel` and `Toolbar` beyond those listed.
