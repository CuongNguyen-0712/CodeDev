# Auth "temporarily unavailable" on returning to the app — design

Date: 2026-12-03. Size: small change.

## Intent

A signed-in learner who comes back to the app after a long idle period sees
"Authentication is temporarily unavailable…". Their session is fine; the first
PostgreSQL read after the idle period failed once and the server gave up
immediately. The message should stop appearing for a failure that a second
attempt would have survived, and when it does appear, the server log must say why.

## What happens today

1. The page renders with `getAuthSession({ soft: true })`: no error.
2. In the browser the access state (15 min) has expired. Requests get
   `401 ACCESS_TOKEN_EXPIRED`, call `GET /api/auth/status`, then
   `POST /api/auth/refresh`, then run again.
3. Each of those reads PostgreSQL once:
   - `authService.getSessionStatus` -> `sessionDb.getSessionState`
     (`services/auth.service.js:296`). On any error: `catch {}`, then
     `503 AUTH_UNAVAILABLE`. The cause is discarded.
   - `loadActor` in `app/api/auth/refresh/route.js:70`. On any error the route's
     catch-all answers `503 AUTH_UNAVAILABLE`; `auditAuth` records only
     `stage` and `reason: "unavailable"`, and `expose: true` makes
     `toSafeError` skip its own logging.
4. Client side, `readSessionStatus` (`lib/authRefresh.js:184`) is called once per
   refresh; one failure aborts the refresh before any retry loop starts.
5. `lib/db.js` creates the pool without an `error` listener.
   `attachDatabasePool` only adds a `release` listener (checked in
   `node_modules/@vercel/functions/db-connections/index.js`). `pg` emits `error`
   on the pool when an idle client's socket dies; with no listener Node treats
   it as an uncaught exception.

The root cause of the first failed read is unknown: nothing logs it. A cold
database or a dead pooled socket after the idle period is the likely one in
every environment.

## Goals

- One transient read failure no longer reaches the user.
- Every `AUTH_UNAVAILABLE` leaves a server log line with the underlying error.
- A dead idle socket cannot take the process down.

## Non-goals

- Translating the message (`AUTH_UNAVAILABLE` text stays as is).
- Unifying the two message texts and `retryAfter` values.
- The refresh route still rotating tokens for a user `loadActor` reports as
  missing (separate security question; not touched here).
- Pool size or timeout tuning.

## Anti-goal

Never treat "PostgreSQL did not answer" as "session is valid". A revoked
session must stay revoked when the database is unreachable (audit L4, the
security hardening merged on 2026-12-03).

## Approaches

- **A. Logging only.** Log the cause at the three catch sites. Smallest, but
  the learner keeps seeing the error until a second change.
- **B. Logging + one retry + pool listener (chosen).** Fixes the likely cause
  now and still records the real one. Chosen by the user on 2026-12-03.
- **C. Trust the JWT when PostgreSQL is unreachable.** Rejected: breaks the
  anti-goal.

## Design

1. **Server retry, reads only.** New `lib/retryRead.js`:
   `retryRead(run, { delayMs = 150 })` runs `run()`, and on a thrown error that
   is not an `ApiError` waits `delayMs` and runs it once more. Second failure
   propagates. Used for exactly two idempotent reads:
   - `sessionDb.getSessionState` inside `authService.getSessionStatus`;
   - `loadActor` inside the refresh route.
   Not used for `rotateRefreshToken`, `logout`, or any write: their retry
   semantics are the client's idempotency key.
   (My call: retry any non-`ApiError` rather than classify connection errors.
   The reads are idempotent, the cost is one extra query, and a classifier
   would need a list per driver, `pg` and Neon HTTP.)
2. **Log the cause.** New optional `error` argument handling at the three
   sites, as one `console.error("[auth] unavailable", { stage, name, code, message })`
   next to the existing `auditAuth` call: `getSessionStatus`, the refresh
   route catch-all, the logout route catch-all. `auditAuth` itself is
   unchanged (its field allow-list stays identifiers only). No `detail`,
   parameters or stack values that could hold row data; `message` of a driver
   error is already logged elsewhere by `logError`.
3. **Client: retry the status read.** In `performRefresh`, `readSessionStatus`
   gets up to 2 attempts with the existing `pause(300, signal)` between them,
   only for a thrown `AuthRefreshError` with `status >= 500` or a network
   error. A `null` (signed out) answer is not retried.
4. **Pool error listener.** In `lib/db.js` after the pool is created:
   `state.pool.on("error", (error) => console.error("[db] idle client error:", error.message))`.
   The pool already discards the broken client.

## Tests

- `retryRead`: succeeds on the second attempt; propagates after two failures;
  does not retry an `ApiError`.
- `getSessionStatus`: one failed read then a row -> active session, no 503;
  two failed reads -> `503 AUTH_UNAVAILABLE` (existing test at
  `__tests__/auth/session.integration.test.js:249` keeps passing with the read
  failing twice).
- Refresh route: `loadActor` failing twice still answers 503 and rotates
  nothing (`__tests__/auth/refreshRole.test.js:62`).
- `performRefresh`: status 503 then 200 -> refresh proceeds.

## Left to the builder

File placement of the log helper (inline vs. a two-line function), exact test
file names, and whether `retryRead` tests live with the auth tests.

## Not verified

Which environment shows the error, and the actual first failure. The log
added in step 2 answers both on the next occurrence.
