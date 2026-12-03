# UI fixes and admin layout pass — design

Date: 2026-12-03. Branch: `develop`.

## Intent

The owner reviewed the app on a phone and a desktop and found pages that break
with real content: course cards that do not line up, long strings that push a
lesson page sideways, browser list bullets leaking into settings and admin
drawers, a bare "checking session" screen, a plain text box for the admin MFA
code, and admin screens whose forms, lists and drawers are inconsistent.
The goal is that every one of these looks deliberate at 375px and at 1280px,
with content of any length.

## Goals

1. Course cards in one grid row have their stats box and buttons at the same height.
2. No string without spaces (URL, file name, id, username) widens a page or a card, anywhere.
3. No list shows a browser bullet or number unless the design draws one.
4. The session-check screen shows the logo, a progress mark and the project's Button.
5. The admin MFA code is entered in a six-box PIN field, in both the gate and the step-up dialog.
6. Admin screens share one header behaviour, one scroll model, one form-field pattern, one "Load more" footer, and readable rows on phones.

## Non-goals

- No API changes. Pagination stays cursor-based (owner's choice, see Approaches).
- No new dependency.
- No change to MFA logic, audit actions, or any service or DB code.
- No redesign of learner pages beyond the four named fixes.
- No change to admin navigation or information architecture.

## Anti-goals

- A fix that only patches the file in the screenshot and leaves the same bug in its siblings.
- A PIN field that breaks paste, SMS/password-manager autofill, or screen readers.
- Restyling that breaks the admin tests asserting class names (`adminTable`, `panel`, `sharedPieces`, `statusDot`, `ordersAdmin`).

## Constraints

- Tailwind v4, CSS-first; preflight is deliberately not imported (`app/globals.css:11-17`).
- shadcn primitives live in `components/shadcn`; admin pieces in `components/admin/ui` and `components/admin/shell`.
- Sheets, Dialogs, AlertDialogs and Popovers render in a portal on `<body>`, outside `.admin-shell` and outside the only `@container` (`adminShell.jsx:291`).
- UI text goes through the translation files for learner pages; admin is English literals, as it is today.
- Full test suite takes 5–10 minutes; lint has 42 known problems before this work.

## Approaches

**Wrapping and bullets**

| Option | Trade-off |
|---|---|
| A. Fix at the root: one base-layer rule each (picked) | Two CSS rules cover every current and future page. Risk: a list that wants bullets must opt in — today only prose lists do, and they have their own classes. |
| B. Add `break-words` / `list-none` to each offending element | About 30 files, and the next new page repeats the bug. |

**MFA PIN field**

| Option | Trade-off |
|---|---|
| A. One real `<input>` laid transparently over six drawn slots (picked) | Paste, autofill (`one-time-code`), IME and screen readers work as for a normal input, about 60 lines, no dependency. |
| B. Six separate inputs with focus hopping | Familiar, but paste, autofill and backspace need hand-written handling and screen readers hear six fields. |
| C. Add `input-otp` | Same technique as A, but a new dependency for one field. |

**Admin pagination** — owner picked A.

| Option | Trade-off |
|---|---|
| A. One shared "Load more" footer; client-side paging for courses and catalog (picked) | No API change. Orders, enrollments, runs and audit keep their cursors. |
| B. Numbered pages | Four endpoints move to offset + count, slower on a large audit log, tests rewritten. |

## Design

### 1. Course card — `components/course/courseItem.jsx`

- Title block reserves two lines (`min-h` of two `leading-snug` lines) so one- and two-line titles take the same room.
- Stats `dl` and the button row are wrapped in one block with `mt-auto`, so both sit at the card's bottom whatever the badge row and the optional "Đề xuất" line do.
- `CourseItemSkeleton` (`coursePage.jsx:51-73`) gets the same structure.
- Grid `li` (`coursePage.jsx:231`) gets `flex` so the card's `h-full` is guaranteed.

### 2. Long strings

- `app/globals.css` base layer: `:where(h1,h2,h3,h4,h5,h6,p,li,dd,dt,blockquote,figcaption,label,td,th) { overflow-wrap: break-word; }`. `:where` keeps specificity at zero, so `truncate` and `whitespace-pre` code blocks are unaffected.
- `styles/learning/[id]/lesson.css`: `.lesson_inline_code, .lesson_link { overflow-wrap: anywhere; }`.
- `lessonBrief.jsx:57-59` (docker image in a flex row): add `min-w-0` and `break-all` on the `code`.
- Inline text in flex rows that the base rule cannot reach (a `span` or `a` that is a flex child) gets `min-w-0` plus `truncate` or `break-words`, checked from the candidate list: blog author names, profile `@username`, roadmap titles, studying-page module titles.
- Verified in the browser with a 120-character unbroken string on: lesson brief, lesson title, course detail title, blog post title and author, profile bio and username, roadmap title.

### 3. Bullets

- `app/globals.css` base layer: `:where(ul, ol)[class] { list-style: none; }`. A list that carries any class is a styled component list; bare lists inside prose keep their markers, and prose lists with their own classes (`lesson_ul`, `lesson_ol`) set `list-style` themselves and win on specificity.
- The existing `.admin-shell :is(ul, ol)` rule stays.
- This fixes `settingsPage.jsx:664` (the reported one), `signInMethodsSection.jsx:136`, the four other learner lists, and every admin Sheet, Dialog and Popover list, including the "• payos · cancelled" line and the MFA recovery-codes `ol`.
- Check before shipping: grep `list-disc|list-decimal` to confirm lists that want markers set them with a class (a utility beats `:where`).

### 4. Session-check screen — `components/auth/authRecoveryDialog.jsx`

Same look as its sibling `LogoutStatus centered` (`components/auth/logoutStatus.jsx:32-46`):

```
            ( spinning ring )
               [ logo ]

        Đang kiểm tra phiên…
   (unavailable) short line + [ Thử lại ] Button
```

- Logo mark 36px in a `size-16` soft-primary circle; ring spins only under `motion-safe` and only while `checking`.
- Status text `text-sm font-medium`, `role="status"` kept.
- Retry uses the shadcn `Button`, not a raw underlined button.
- The shared visual block is extracted from `LogoutStatus` and used by both, so the two screens cannot drift. Dialog behaviour (modal, Esc blocked, retry on `online`) is unchanged.

### 5. MFA PIN field — new `components/admin/ui/pinInput.jsx`

```
  Code from the app
  ┌──┐┌──┐┌──┐  ┌──┐┌──┐┌──┐
  │4 ││2 ││▍ │  │  ││  ││  │
  └──┘└──┘└──┘  └──┘└──┘└──┘
  Six digits, changes every 30 seconds.
```

- Six slots, `size-11` on phones and `size-12` from `sm`, grouped 3 + 3, mono digits, the active slot shows the focus ring and a caret.
- One real input on top: `inputMode="numeric"`, `autoComplete="one-time-code"`, `maxLength={6}`, digits only (non-digits stripped, so "123 456" pastes correctly), labelled by the existing `FieldLabel`, `aria-invalid` and `aria-describedby` kept.
- Error state: slots take the destructive border, the value clears, focus stays.
- Submits automatically when the sixth digit lands (my call: one fewer tap; the button stays for keyboard and screen-reader users).
- Used in `mfaGate.jsx` `CodeForm` (enrol and verify) and `stepUpDialog.jsx`.
- Recovery codes are not six digits: both places show a "Use a recovery code" switch that swaps the PIN field for the project's `Input` (text, `maxLength={20}`). `stepUpDialog` gains this switch; today it takes both in one numeric box.
- `mfaGate` layout: card centred on the page with the logo, title, one-line explanation, the field, the button, then the recovery link. Enrolment keeps its steps (QR, setup key, code, recovery codes) with the codes in a two-column mono grid drawing its own index.
- One small test for `PinInput`: typing, paste with a space, non-digit rejection, `onComplete` fires once at six digits.

### 6. Admin pass

**Shell and page frame**
- Detail screens (user, course, run) render `PageHeader` while loading, with a skeleton title, so the page does not jump.
- Environment chip on phones shows its short label instead of a bare dot.
- The stray "5" at a page corner: not found in code; reproduce in the browser first, then fix at its source.

**Drawers and dialogs** — fixed in the shared primitives' admin usage, not per screen
- `SheetContent` and dialog bodies used by admin get `@container`, so `@xl:` grids work inside them (rename dialog goes two columns on wide screens).
- Sheets: header fixed, body scrolls, actions in a fixed footer. The audit `Diff` table drops its own max-height inside a sheet so there is one scroll area.
- Dialogs: `max-h-[85dvh]`, body scrolls, buttons always visible.

**Forms**
- Every admin form uses `Field` / `FieldLabel` / `FieldDescription`. Enrollments "Grant access" and `accessAdmin` move off `Label` + `space-y-1.5`; this also aligns the two labels in the grant form.
- `ConfirmDialog` phrase input and the MFA recovery input use the project's `Input`.
- `DateField` with `withTime`: the native `type="time"` (shown as "09:21 CH" on a Vietnamese system) is replaced by two shadcn `Select`s, hour 00–23 and minute in steps of 5, matching the 24h text on the trigger.

**Lists**
- New `components/admin/ui/loadMore.jsx`: "N of total" (or "N shown" when the API gives no total) and a Load more button, in the Panel footer. Used by orders, enrollments, runs, audit.
- Courses and catalog load everything as today and show 50 rows at a time through the same footer, after the client filter.
- Rows below `@xl` become two lines: title on line one at full width; meta, status and amount on line two. Applies to orders, courses, enrollments, runs. Row padding is `px-4` everywhere.
- `TabBar`: the active tab scrolls into view on mount and change, so it is not cut at the edge on phones.
- Runs and system use `ListErrorLine` / `EmptyLine` like the other screens.

## Calls made after review (builder's questions, settled by the author)

- **Auto-submit and failed codes.** Auto-submit stays: a wrong code costs one attempt whether the user or the field submits it. The field ignores `onComplete` while a request is pending (no double submit). On rejection the digits stay visible with the error and the destructive border; the next keypress clears them. This replaces "the value clears" in section 5.
- **Table cells.** `td, th` get `overflow-wrap: anywhere` (not `break-word`), because `break-word` does not shrink a column's minimum width. Flex and grid children holding a long string still need `min-w-0`.
- **Markers that must stay.** Lists using `list-disc` / `list-decimal` keep them (utilities beat the base layer): `blogQueue.jsx:268`, `chatReports.jsx:131`, `contentKpiAdmin.jsx:144,157`, `mfaGate.jsx:157`, `recommendationCard.jsx:184`, `shadcn/field.jsx:223`. Do not remove those classes.
- **Scoping drawer and dialog changes to admin.** The shared `shadcn/sheet.jsx` and `dialog.jsx` are not edited. `@container`, the scrolling body and the fixed footer go on a body wrapper inside admin's own pieces: `components/admin/confirmDialog.jsx` (covers every admin confirm and edit dialog) and a new small `components/admin/ui/detailSheet.jsx` used by the order and audit drawers.
- **Courses and catalog size.** Both are hand-curated lists of tens of rows; loading all and showing 50 at a time is enough. No cap added.
- **Totals in the footer.** Use the total where the endpoint already returns one (orders does); otherwise "N shown". No endpoint is changed to add one.
- **Time not on a 5-minute step.** A stored time such as 09:21 is kept and shown as an extra option in the minute list. Nothing is rounded silently.

## Open

- The stray "5" at a page corner: waiting on the owner to say which admin page shows it. If it cannot be reproduced, it is left out and reported.

## Verification

- Browser, 375px and 1280px, light and dark: course grid, a lesson with a long string, settings, the session-check screen (forced state), MFA gate and step-up, and each admin screen with its drawer or dialog.
- `eslint` on changed files; no new problems beyond the 42 known.
- Admin tests (`__tests__/admin`) and the new `PinInput` test pass.

## Left to the builder

- Exact slot radius and spacing of the PIN field, from the theme tokens.
- Which of the wrap candidates need a per-element class after the base rule lands (decided by the browser check).
- Whether the shared logo-and-ring block lives in `components/ui` or `components/auth`.
