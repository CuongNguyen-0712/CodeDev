# Admin P10: Năng suất vận hành — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins see what is waiting without opening each screen, act on many items at once, and take a filtered list out as CSV.

**Architecture:** Same stack as P9 (`db` → `services` → `app/api/admin/**/route.js` → `adminClient` → components). New shared pieces: `db/adminCounts.db.js` + `services/adminCounts.service.js` (cached with `redis.remember`), `lib/adminBatch.js` (`runBatch`), `lib/csv.js` (`toCsv`, `csvResponse`).

**Tech Stack:** Next.js App Router (JSX), PostgreSQL, Redis via `@/lib/cache`, zod, TanStack Query, shadcn, vitest.

**Spec:** `docs/superpowers/specs/2026-11-26-admin-functional-gaps-design.md` §4.3, §4.5.

## Global Constraints

- Every route: `requirePermission(userId, ["admin.read", <perm>])`, `"admin.read"` first (static test `__tests__/admin/adminAccess.test.js`).
- Batch: one request, each item handled on its own (its own transaction via the existing per-item service), response `[{ id, result: "ok" | "skipped" | "failed", error? }]`; `skipped` = already handled (`changed: false` or ApiError 409); max **50** items; one shared reason (`adminReason`) where the single action needs one; audit one row per item (the per-item services already do).
- CSV: max **10 000** rows; columns with personal data masked exactly as the list masks them without `user.pii`; every export writes audit `{ action: "export", targetType: "users"|"orders"|"audit", targetId: "csv", after: { filters, rows } }`; response `text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="<kind>-<YYYY-MM-DD>.csv"`, `Cache-Control: private, no-store`; cells starting with `= + - @` or tab/CR are prefixed with `'` (formula injection).
- Counts: cached server-side **30 s** per kind (`TTL.ADMIN_COUNTS = 30`, `cacheKeys.adminCount(kind)`), each admin gets only the kinds their permissions allow, client polls **60 s** only while the tab is visible (`refetchInterval: 60_000, refetchIntervalInBackground: false`), a count of 0 shows no badge.
- No migration, no new dependency, lists keep their current look (UI unification is P11). New lint problems: none.

## Rulings

- **Blog badge** = posts waiting for a decision: pending first posts + appeals + posts with open reports. The Blog tabs show each number separately.
- **Feedback badge** needs `feedback.read` (comment-only moderators see no number).
- **Runs badge** = active (queued + running) runs, `submission.read`. Bulk cancel needs `coderun.cancel` and `requireRecentAuth` (mass action, like `runs/expire`).
- **Blog/chat bulk** reuse the single-item permissions and need no recent auth, as their single routes do.
- **Orders CSV** has no email column (the list has none); it exports what the list shows.

## Review Focus

1. A batch with one already-handled item and one bad id returns `skipped` and `failed` for those and `ok` for the rest; the good items are applied — Task 2 test.
2. A CSV cell `=HYPERLINK(...)` comes out as `'=HYPERLINK(...)` — Task 4 test.
3. Without `user.pii` the Users CSV email column is masked — Task 4 test.
4. A moderator without `ops.read` gets no `system` count key at all (not 0) — Task 1 test.
5. A 51-item batch is rejected with 400 before anything is applied — Task 2 test.

---

### Task 1: Counts endpoint and sidebar badges

**Files:** Create `db/adminCounts.db.js`, `services/adminCounts.service.js`, `app/api/admin/counts/route.js`; modify `lib/cacheKeys.js` (`TTL.ADMIN_COUNTS`, `cacheKeys.adminCount(kind)`), `clients/premium.client.js` (`getCounts`), `keys/admin.keys.js` (`counts`), `components/admin/shell/adminShell.jsx` (query + `SidebarMenuBadge` inside `SidebarMenuItem`, keyed by nav `key`). Test `__tests__/admin/adminCounts.integration.test.js`.

**Interfaces:** Produces `adminCountsService.get({ actor }) -> { blog?, "chat-reports"?, feedback?, runs?, system? }` (keys = ADMIN_NAV keys; numbers). Kinds and permissions: blog → `blog.moderate`; chat-reports → `chat.moderate`; feedback → `feedback.read`; runs → `submission.read`; system → `ops.read`.

- [ ] Failing tests: an actor with only `blog.moderate` gets `{ blog: n }` and no other key; a pending post, an appeal and a reported post each raise `blog` by 1; an open chat report raises `chat-reports`; a queued run raises `runs`; an open dead letter raises `system`.
- [ ] Run → FAIL. Implement one SQL per kind (counts from the code map: blog pending/appeal/reported as in `blogDb.listAdmin` / `listReported`; `community.chat_report WHERE resolved_at IS NULL` distinct message; `community.feedback WHERE handled_at IS NULL`; `challenge.code_runs status IN ('queued','running')`; `ops.dead_letters WHERE resolved_at IS NULL`), each through `redis.remember(cacheKeys.adminCount(kind), TTL.ADMIN_COUNTS, ...)`. Route: `requirePermission(userId, ["admin.read"])` then filter by `actor.permissions.has`. Shell: `useQuery` with the polling rule; counts key under `adminKeys.all` so mutations refresh it.
- [ ] Run → PASS; `npx vitest run __tests__/admin`. Commit `feat(admin): waiting-work counts on the sidebar`.

### Task 2: Batch routes (blog, chat reports, runs)

**Files:** Create `lib/adminBatch.js`, `app/api/admin/blog/bulk/route.js` (POST `{ ids, action: approve|reject|hide|show|dismiss, reason? }`), `app/api/admin/chat-reports/bulk/route.js` (POST `{ ids, action: hide|dismiss, reason }`), `app/api/admin/runs/bulk-cancel/route.js` (POST `{ ids, reason }`, `["admin.read","coderun.cancel"]` + `requireRecentAuth`); schemas in `lib/validation/admin.js` / `lib/validation/blog.js` (ids: array of 1–50 ids, same id format as the single routes; reason rules as the single schemas); `clients/premium.client.js` (`bulkBlog`, `bulkChatReports`, `bulkCancelRuns`). Test `__tests__/admin/adminBatch.test.js` (unit, fake fn) and `__tests__/admin/adminBulk.integration.test.js`.

**Interfaces:** Produces `runBatch(ids, fn) -> Promise<Array<{ id, result: "ok"|"skipped"|"failed", error?: string }>>` — sequential, `fn(id)` resolves to the service result; `{ changed: false }` or an ApiError with status 409 → `skipped`; other errors → `failed` with the message (never throws).

- [ ] Failing tests: `runBatch` maps ok / changed:false / 409 / 404 correctly and keeps order; bulk chat dismiss over [open, already-dismissed, unknown] → ok/skipped/failed and one audit row; bulk run cancel over [queued, finished] → ok/skipped; 51 ids → 400 and nothing changed.
- [ ] Run → FAIL. Implement (routes loop the existing services: `adminBlogService.act`, `adminChatService.act`, `adminRunService.cancel`). Run → PASS. Commit `feat(admin): batch moderation and run cancel`.

### Task 3: Selection and batch bar in Blog, Chat reports, Runs

**Files:** `components/admin/blog/blogQueue.jsx`, `components/admin/chat/chatReports.jsx`, `components/admin/runs/runList.jsx`; create `components/admin/ui/batchBar.jsx` (sticky bar: "N selected", action buttons, Clear; opens `ConfirmDialog` with `reasonLabel` when the action needs a reason; after the call shows a summary toast "X done, Y skipped, Z failed" and keeps failed rows selected). Checkbox per row (`components/shadcn/checkbox`, label "Select <title>"), "Select all on this page". Test `__tests__/admin/batchBar.test.jsx`.

- [ ] Failing test: selecting 2 rows and confirming "Dismiss" with a reason calls the bulk client once with both ids and the reason; a failed id stays selected.
- [ ] FAIL → implement (selection cleared on filter/tab change; max 50 enforced in the UI) → PASS. Commit `feat(admin): select rows and act on them together`.

### Task 4: CSV export for Users, Orders, Audit

**Files:** Create `lib/csv.js` (`toCsv(columns, rows)`, `csvResponse(kind, csv)`), `app/api/admin/users/export/route.js` (`["admin.read","user.read"]`), `app/api/admin/orders/export/route.js` (`["admin.read","order.list"]`), `app/api/admin/audit/export/route.js` (`["admin.read","audit.read"]`); service functions `adminUserService.exportRows`, `adminService.exportOrders`, `adminAuditService.exportRows` that walk the existing keyset lists (page size up to 500) until 10 000 rows; audit `export`. UI: "Export CSV" link button on Users, Orders, Audit carrying the current filters (`<a href download>`). Tests `__tests__/admin/csv.test.js`, `__tests__/admin/adminExport.integration.test.js`.

- [ ] Failing tests: `toCsv` quotes commas/quotes/newlines and prefixes `= + - @` cells with `'`; Users export without `user.pii` masks emails; export writes one `export` audit row with `rows`; the row cap stops at 10 000 (use a small cap override in the test).
- [ ] FAIL → implement → PASS. Commit `feat(admin): export users, orders and audit as CSV`.

### Task 5: Overview links and auto-refresh

**Files:** `components/admin/overview/adminOverview.jsx` (Needs attention: draft → `/admin/courses?status=draft`, purge → `/admin/users?tab=unverified` (keep), expired → `/admin/runs?tab=active` (keep); dashboard query gets the 60 s visible-only polling at the call site). Test: extend an overview test or create `__tests__/admin/overviewLinks.test.jsx` asserting the draft link href.

- [ ] FAIL → implement → PASS. Commit `feat(admin): overview links carry filters and refresh every minute`.

### Task 6: Moderation queues

**Files:** `db/blog.db.js` (`adminCounts()` one FILTER query; `listAdmin` gains `q` on title / author username), `services/adminBlog.service.js` (first page returns `counts`), `lib/validation/blog.js` (`adminBlogListSchema` + `q`), `components/admin/blog/blogQueue.jsx` (TabBar `counts`, `ListSearch` → `q` in URL); `db/chat.db.js` + `services/adminChat.service.js` + chat-reports GET route (`state=open|handled`, handled rows show who/when, no actions), `components/admin/chat/chatReports.jsx` (TabBar Open/Handled in URL); `components/admin/feedback/feedbackInbox.jsx`, `commentList.jsx` (state selects → `useUrlFilters`, param names `fstate` and `cstate` to avoid clashes). Tests: extend `__tests__/admin/chatReports.integration.test.js` (handled listing) and a blog admin test (counts + q).

- [ ] FAIL → implement → PASS. Commit `feat(admin): queue counts, blog search, handled chat reports, feedback filters in the URL`.

### Task 7: Docs, full checks, browser review

- [ ] `docs/admin-panel-plan.md` §0 P10 line. `npm test` green; lint baseline. Chrome pass: badges, batch on Blog/Chat/Runs, CSV downloads (open one), Overview links, queue tabs. Commit `docs(admin): status after P10`.
