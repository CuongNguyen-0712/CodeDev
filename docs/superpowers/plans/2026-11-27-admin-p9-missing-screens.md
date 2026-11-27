# Admin P9: Màn và API còn thiếu — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every routine admin job (support a learner, look up who is in a course, trace a payment, find a run, inspect a failed job) can be done fully inside /admin.

**Architecture:** Each screen follows the existing admin stack: `db/*.db.js` (SQL) → `services/*.service.js` (permissions on data, PII masking) → `app/api/admin/**/route.js` (`apiRoute`, `requirePermission(userId, ["admin.read", ...])`, zod schema in `lib/validation/admin.js`) → `adminClient` in `clients/premium.client.js` → component with `useInfiniteQuery` + `useUrlFilters` + "Load more" (copy `components/admin/users/userList.jsx`).

**Tech Stack:** Next.js App Router (JSX), PostgreSQL via `@/lib/db`, zod, TanStack Query, shadcn, vitest.

**Spec:** `docs/superpowers/specs/2026-11-26-admin-functional-gaps-design.md` §4.0, §4.2, §4.5.

## Global Constraints

- Lists: `ul` + `divide-y`, 2-line rows, keyset "Load more", filters via `useUrlFilters`, search via `ListSearch`, dates via `components/admin/ui/format`.
- Every route: `requirePermission(userId, ["admin.read", <perm>])` with `"admin.read"` first (the static test `__tests__/admin/adminAccess.test.js` counts it). Writes: `requireRecentAuth(actor)` + `adminReason`.
- PII: username always shown; email, IP, user agent masked without `user.pii` (`maskEmail` from `services/adminUser.service.js`).
- Keyset: `lib/keysetCursor.js` (`encodeCursor`, `decodeCursor`, `pageOf`); page size 50, fetch `limit + 1`.
- No new dependency, no migration (all permissions exist: `user.read`, `entitlement.grant`, `order.list`, `payment.read`, `submission.read`, `ops.read`, `audit.read`, `announcement.send`).
- New lint problems: none. Full suite green.

## Rulings on spec vs code (from the code map, 2026-11-27)

- **Run output:** `challenge.code_runs` has no stdout/stderr; `code_run_results.stdout` is always NULL. The run detail "Output" shows `code_runs.error`, `result.rejected`, and per-test `error`/`actual` from `result.graded`. Capturing raw stdout in the runner is out of scope.
- **Jobs:** no last-run store exists. The Jobs block lists `functions` from `jobs/index.js` (`f.opts.id`, `f.opts.triggers`) and links to `process.env.INNGEST_DASHBOARD_URL` when set.
- **Dead letter payload:** shown per spec §4.5 (full with `user.pii`, else keys and value types), behind `ops.read`. Update the "payloads never leave the server" comment in `services/adminOps.service.js`.
- **Cross-course challenge KPIs:** the KPI CTE is per course and heavy. The cross-course list shows editor columns for all courses; pass rate / attempts columns fill in only when one course is selected (same table).
- **Indexes:** payment / payment_event / register-by-course scans are accepted at current volume. `shortcut:` comments mark each query; add indexes when a table passes ~100k rows.
- **Audit links:** no detail pages exist for orders or announcements; links go to the list with a filter (`/admin/orders?q=<id>`, `/admin/announcements`, `/admin/blog?q=<id>` only if blog supports `q`, else `/admin/blog`).

## Review Focus

1. A user with an entitlement but no `learning.register` row (and the reverse, a free-course learner with no entitlement) must both appear in Enrollments — Task 3 test.
2. Orders with several items must count once in the total and appear once per page — Task 1 test.
3. Without `user.pii`, no email appears in Enrollments, Payments, order detail or dead letter payloads — tests in Tasks 1, 2, 3, 8.
4. An admin holding `announcement.send` but not `user.read` still gets a usable user picker (falls back to typed usernames) — Task 9 test.
5. "Load more" after a filter change starts from the first page (cursor reset) — covered by query keys including filters; checked in the browser pass (Task 11).

---

### Task 1: Orders — keyset, total, user filter, user link, detail sheet

**Files:**
- Modify: `db/admin.db.js` (`listOrders`), `services/admin.service.js` (`listOrders`), `lib/validation/admin.js` (`adminOrderListSchema` + `user`, `cursor`), `app/api/admin/orders/route.js`
- Create: `app/api/admin/orders/[id]/route.js` (GET detail)
- Modify: `clients/premium.client.js` (`getOrders`, add `getOrder`), `components/admin/ordersAdmin.jsx` (infinite list, username link to `/admin/users/<publicId>`, row opens a `Sheet`), `components/admin/ui/pageFindings.jsx:25` (`OrdersFinding` reads `data.items`/`data.total`)
- Test: `__tests__/admin/adminOrders.integration.test.js`; update `__tests__/admin/adminSearch.integration.test.js:120`

**Interfaces:**
- Produces: `adminService.listOrders({ q, status, from, to, user, cursor, limit = 50 }) -> { items, nextCursor, total }`; item adds `user_public_id`, `public_id`. `adminService.getOrder({ actor, orderId }) -> { order, items, payments, events }` (email masked per actor; `checkout_url` never returned). `adminClient.getOrders(filters)` and `adminClient.getOrder(id)`.

- [ ] **Step 1: Write failing tests**: `listOrders` returns `{items,nextCursor,total}`; an order with 2 items appears once and `total` counts it once; `user` filter returns only that user's orders; second page via `nextCursor` has no overlap; `getOrder` without `user.pii` masks the email and has no `checkout_url` key.
- [ ] **Step 2: Run** `npx vitest run __tests__/admin/adminOrders.integration.test.js` → FAIL (shape).
- [ ] **Step 3: Implement.** Select `DISTINCT ON (o.id)` (or aggregate item titles with `string_agg`) and order by `o.id DESC`; cursor = `o.id < $n` (plain bigint string, like audit). `total` = `COUNT(DISTINCT o.id)` with the same filters, run only on the first page.
- [ ] **Step 4: Run** the test file and `__tests__/admin` → PASS.
- [ ] **Step 5: Commit** `feat(admin): orders paginate, link to the user and open a detail sheet`

### Task 2: Payments screen

**Files:**
- Create: `db/adminPayment.db.js` (`listPayments`, `listEvents`), `services/adminPayment.service.js`, `app/api/admin/payments/route.js` (GET `?tab=payments|webhooks&status&provider&from&to&cursor`), `app/admin/payments/page.jsx` (gate `payment.read`), `components/admin/payments/paymentsPage.jsx`
- Modify: `lib/validation/admin.js` (`adminPaymentListSchema`), `lib/adminPermissions.js` (`{ key: "payments", href: "/admin/payments", label: "Payments", permission: "payment.read", group: "Operations" }`), `clients/premium.client.js` (`listPayments`)
- Test: `__tests__/admin/adminPayments.integration.test.js`

**Interfaces:**
- Produces: `adminPaymentService.list({ tab, status, provider, from, to, cursor }) -> { items, nextCursor }`. Payment item: `public_id, order_public_id, provider, status, amount_minor, currency, failure_code, created_at, succeeded_at, refunded_at, username` (never `checkout_url`). Event item: `id, provider, event_type, result, received_at, processed_at, payment_public_id`.

- [ ] **Step 1: Failing tests**: payments tab filters by status; webhooks tab lists an event with `processed_at IS NULL` first-class (`unprocessed` filter); no item has `checkout_url`; keyset page 2 has no overlap.
- [ ] **Step 2: Run** → FAIL (module missing).
- [ ] **Step 3: Implement** keyset on `(created_at, id)` / `(received_at, id)` with `encodeCursor`/`decodeCursor`; rows link to `/admin/orders?q=<order public id>`. `shortcut:` comment on the unindexed scans.
- [ ] **Step 4: Run** → PASS; `npx vitest run __tests__/admin/adminAccess.test.js` → PASS.
- [ ] **Step 5: Commit** `feat(admin): payments and webhook events screen`

### Task 3: Enrollments screen (and Access opens one user)

**Files:**
- Create: `db/adminEnrollment.db.js` (`list`), `services/adminEnrollment.service.js`, `app/api/admin/enrollments/route.js` (GET `?course=&user=&cursor=`, perms `["admin.read","user.read"]`), `app/admin/enrollments/page.jsx` (gate `user.read`), `components/admin/enrollments/enrollmentsPage.jsx`
- Modify: `lib/validation/admin.js` (`adminEnrollmentListSchema`: `course`/`user` publicId, at least one), `lib/adminPermissions.js` (`{ key: "enrollments", href: "/admin/enrollments", label: "Enrollments", permission: "user.read", group: "People" }`), `components/admin/accessAdmin.jsx` (remove `Entitlements`; read `?user=` via `useSearchParams` and preselect; link "Course access → Enrollments"), `clients/premium.client.js` (`listEnrollments`)
- Test: `__tests__/admin/adminEnrollments.integration.test.js`

**Interfaces:**
- Produces: `adminEnrollmentService.list({ actor, course, user, cursor }) -> { items, nextCursor }`, item `{ user: { publicId, username, email }, course: { id, title }, register: { status, progress, created_at, last_seen } | null, entitlement: { id, source, status, expires_at } | null }`. Grant/revoke reuse `useAdminGrant`/`useAdminRevoke` (shown only with `entitlement.grant`).

- [ ] **Step 1: Failing tests**: user with entitlement and no register row appears (register null); free-course learner with register and no entitlement appears (entitlement null); `course` filter scopes to one course; without `user.pii` email is masked; neither filter → 400.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with a `UNION` of keys `(user_id, course_id)` from both tables, then LEFT JOIN each side (latest entitlement per pair by `granted_at DESC`); keyset on `(coalesce(register.created_at, entitlement.granted_at), user_id, course_id)` encoded via `encodeCursor(at, "<user>:<course>")`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(admin): enrollments screen; Access keeps points and EXP`

### Task 4: User detail — Runs, Access and Orders tabs; course links

**Files:**
- Modify: `components/admin/users/userDetail.jsx` (`TABS` + `"runs"`, `"access"`, `"orders"`; course titles link to `/admin/courses/<id>`)
- Test: `__tests__/admin/userDetailTabs.test.jsx` (mock `adminClient`, check each tab calls its source with the user id)

**Interfaces:**
- Consumes: `adminClient.listRuns({ user, tab: "all" })` (exists), `adminClient.listEnrollments({ user })` (Task 3), `adminClient.getOrders({ user })` (Task 1). Each tab shows only when the viewer holds `submission.read` / `user.read` / `order.list`.

- [ ] **Step 1: Failing test**: clicking "Runs" requests `listRuns` with `user: <publicId>`; "Orders" requests `getOrders` with `user`; "Access" requests `listEnrollments` with `user`; a tab is absent without its permission.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (each tab: first page + "Load more", rows link to the full screen). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(admin): user detail shows runs, access and orders`

### Task 5: Runs — user, challenge, date range, run id search

**Files:**
- Modify: `lib/validation/admin.js` (`adminRunListSchema` + `challenge` publicId, `from`, `to` days, `q` run id), `db/adminRun.db.js` (`list`, `tabCounts`: when `from`/`to` set they replace the 7-day window), `services/adminRun.service.js`, `components/admin/runs/runList.jsx` (`useUrlFilters` + `user`, `challenge`, `from`, `to`, `q`; `DateRange`; `ListSearch` for run id)
- Test: extend `__tests__/admin/adminRun.integration.test.js`

- [ ] **Step 1: Failing tests**: `challenge` filter; `from`/`to` returns a run older than 7 days; `q` with a full public id returns exactly that run.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (exact match on `public_id`; suffix match only when `q.length >= 8`, as `adminSearchDb.runs`). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(admin): filter runs by learner, challenge, dates and id`

### Task 6: Run detail — output

**Files:**
- Modify: `services/adminRun.service.js` (`source` also returns `{ error, rejected, outputs: [{ name, actual, error }] }` from `code_runs.error` and `result`), `db/adminRun.db.js` (`source` selects `cr.error`, `cr.result`), `components/admin/runs/runDetail.jsx` ("Source and output" renders the outputs under the code)
- Test: extend `__tests__/admin/adminRun.integration.test.js`

- [ ] **Step 1: Failing test**: a run with `error = 'boom'` and one graded test `{ actual: '1', error: null }` returns `error: 'boom'` and `outputs[0].actual === '1'` from `source`, and writes one `submission.view` audit row.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(admin): run detail shows the run's error and per-test output`

### Task 7: Challenges — cross-course list and test cases

**Files:**
- Modify: `lib/validation/admin.js` (`adminChallengeListSchema`: `course` optional + `type`, `status`, `difficulty`, `q`, `cursor`), `db/adminChallenge.db.js` (`list` across courses, keyset on `(course_id, id)`), `services/adminChallenge.service.js`, `app/api/admin/challenges/route.js`, `components/admin/contentKpiAdmin.jsx` (course picker in URL `?course=`; one table: editor columns + KPI columns filled when a course is set), `app/admin/challenges/page.jsx` (gate `admin.read` like the nav)
- Create: `app/api/admin/challenges/[id]/tests/route.js` (GET, `["admin.read","submission.read"]`, audit `testcase.view` target `challenge`), `adminChallengeDb.testCases`, `adminChallengeService.testCases`
- Test: `__tests__/admin/adminChallenges.integration.test.js`

- [ ] **Step 1: Failing tests**: list without `course` returns challenges of 2 courses; `type=quiz` filters; `testCases` returns hidden cases and writes one audit row.
- [ ] **Step 2–4:** FAIL → implement → PASS (the existing `ChallengeManager` in course detail keeps passing `course`).
- [ ] **Step 5: Commit** `feat(admin): challenges across courses, read-only test cases`

### Task 8: System — dead letters and jobs

**Files:**
- Create: `app/api/admin/system/dead-letters/route.js` (GET `?state=open|resolved&source&cursor`), `app/api/admin/system/dead-letters/[id]/route.js` (GET detail), `lib/adminJobs.js` (`jobList() -> [{ id, kind: "cron"|"event", trigger }]` from `jobs/index.js`)
- Modify: `db/adminOps.db.js` (`deadLetters` with state/source/keyset; `deadLetter(id)` with payload and full error), `services/adminOps.service.js` (`deadLetters`, `deadLetter({ actor, id })` masks payload without `user.pii`: keys and `typeof` only; `overview` adds `jobs`, `inngestUrl`), `components/admin/system/systemPage.jsx` (filters, "Load more", row opens a `Sheet`; Jobs panel)
- Test: `__tests__/admin/adminOps.integration.test.js` (create if absent) and `__tests__/admin/adminJobs.test.js`

- [ ] **Step 1: Failing tests**: `state=resolved` returns only resolved; detail without `user.pii` returns `{ email: "string" }` for payload `{ email: "a@b.c" }`; with it returns the value; `jobList()` contains `{ id: "sweeper", kind: "cron", trigger: "0 * * * *" }`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(admin): dead letter filters and detail, jobs list`

### Task 9: Announcements — course and user pickers

**Files:**
- Modify: `components/admin/announcements/announcementComposer.jsx` (course: combobox over `adminQueries.courses()` showing titles; users: chips added from `adminQueries.search(q, "user")`, typed usernames still accepted), `components/admin/announcements/announcementsPage.jsx` (`describeAudience` shows the course title from `adminQueries.courses()`)
- Test: `__tests__/admin/announcementComposer.test.jsx`

- [ ] **Step 1: Failing tests**: picking a course sends `audience.courseId` = its id while showing its title; when search returns no `user` group (no `user.read`), typing `audit_l0` + Enter still adds it.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5: Commit** `feat(admin): pick courses and users when composing an announcement`

### Task 10: Audit — more target links, custom dates

**Files:**
- Modify: `components/admin/audit/auditPage.jsx` (`TARGET_LINKS` + `order: id => /admin/orders?q=${id}`, `announcement: () => /admin/announcements`, `post: () => /admin/blog`, `challenge: id => /admin/challenges?q=${id}`; `DateRange` beside the presets, choosing one clears the other), `lib/validation/admin.js` (`adminAuditListSchema` + `from`, `to`), `db/adminAudit.db.js` (list and facets use `from`/`to` when set)
- Test: extend `__tests__/admin` audit test (create `adminAudit.integration.test.js` if none): `from`/`to` bounds a row written today.

- [ ] **Steps 1–5:** failing test → FAIL → implement → PASS → commit `feat(admin): audit links to orders and posts, custom date range`

### Task 11: Docs, full checks, browser review

- [ ] Update `docs/admin-panel-plan.md` §0 (P9 line) and the spec's §4.2 checkboxes.
- [ ] `npm test` → all pass; `npm run lint` → no new problems.
- [ ] Browser (Claude in Chrome, worktree server): Enrollments by course and by user, Payments both tabs, Orders "Load more" + sheet, User detail tabs, Runs filters, Challenges without a course, dead letter sheet, announcement pickers (schedule then cancel), audit links.
- [ ] Commit `docs(admin): status after P9`
