# Auth "temporarily unavailable" Resilience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A single failed PostgreSQL read no longer shows "Authentication temporarily unavailable" to a returning learner, and every such 503 logs its real cause.

**Architecture:** One small server helper retries an idempotent read once and reports the swallowed first failure. Two reads use it (`getSessionState`, `loadActor`). The three `AUTH_UNAVAILABLE` catch sites log the cause. The browser retries `GET /api/auth/status` once. The pg pool gets an `error` listener.

**Tech Stack:** Next.js route handlers, `pg` / `@neondatabase/serverless`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-auth-unavailable-resilience-design.md`

## Global Constraints

- Never treat "PostgreSQL did not answer" as "session valid". A failure after the retry still answers `503 AUTH_UNAVAILABLE`.
- Retry reads only. Never retry `rotateRefreshToken`, `logout`, `revokeSessions` or any write.
- Server retry: exactly one extra attempt, default delay `150` ms, never for an `ApiError`.
- Client status retry: at most 2 attempts total, `pause(300, signal)` between them.
- Cause log line: `console.error("[auth] unavailable", { stage, name, code, message })`. No `detail`, `where`, parameters or stack.
- `auditAuth` and its `ALLOWED_FIELDS` stay unchanged.
- Existing 503 behaviour stays: `retryAfter: 1` on the refresh and logout routes, `retryAfter: 5` in `getSessionStatus`.
- Lint: compare against the baseline (42 pre-existing problems), not zero.

## Review Focus

1. **The first failure is swallowed by a successful retry.** Expect a log line anyway, or the root cause is never seen. Owned by Task 1 (`onRetry` test) and Task 2 (stage `session_check` log).
2. **`loadActor` fails once, then succeeds.** Expect 200 with exactly one rotation; a retry must never rotate twice. Owned by Task 3.
3. **The logout interrupt aborts during the status retry pause.** Expect no second status fetch and no refresh POST. Owned by Task 4.
4. **`/api/auth/status` answers 401 `UNAUTHENTICATED`, or an invalid body.** Expect no retry: signed-out is signed-out, and a bad body is not transient. Owned by Task 4.
5. **PostgreSQL stays down for both attempts.** Expect the existing 503 path unchanged: nothing rotated, cookies untouched. Owned by Tasks 2 and 3.

Known gap, not in scope: a `dbPool.connect()` failure inside rotation also reaches the refresh catch-all. It is not retried server-side; the client already retries it three times with the same Idempotency-Key. Task 3's cause log will show whether this stage (`rotation`) is the one that fires.

---

### Task 1: `retryRead` helper and cause logger

**Files:**
- Create: `lib/retryRead.js`
- Modify: `lib/authAudit.js` (add one export)
- Test: `__tests__/auth/retryRead.test.js`

**Interfaces:**
- Produces: `retryRead(run: () => Promise<T>, { delayMs = 150, onRetry?: (error) => void } = {}) => Promise<T>`.
- Produces: `logAuthCause(stage: string, error: unknown) => void` in `lib/authAudit.js`. It logs `console.error("[auth] unavailable", { stage, name: error?.name, code: error?.code, message: error?.message })`.

- [ ] **Step 1: Write the failing tests**

```js
import { describe, expect, it, vi } from "vitest";
import { retryRead } from "@/lib/retryRead";
import { ApiError } from "@/lib/error/apiError";
import { logAuthCause } from "@/lib/authAudit";

describe("retryRead", () => {
    it("returns the second attempt's value and reports the first failure", async () => {
        const first = new Error("socket closed");
        const run = vi.fn().mockRejectedValueOnce(first).mockResolvedValueOnce("row");
        const onRetry = vi.fn();
        await expect(retryRead(run, { delayMs: 0, onRetry })).resolves.toBe("row");
        expect(run).toHaveBeenCalledTimes(2);
        expect(onRetry).toHaveBeenCalledWith(first);
    });

    it("throws the second error after two failures", async () => {
        const run = vi.fn().mockRejectedValueOnce(new Error("a")).mockRejectedValueOnce(new Error("b"));
        await expect(retryRead(run, { delayMs: 0 })).rejects.toThrow("b");
        expect(run).toHaveBeenCalledTimes(2);
    });

    it("does not retry an ApiError", async () => {
        const run = vi.fn().mockRejectedValue(new ApiError("nope", 404));
        await expect(retryRead(run, { delayMs: 0 })).rejects.toMatchObject({ status: 404 });
        expect(run).toHaveBeenCalledTimes(1);
    });
});

describe("logAuthCause", () => {
    it("logs stage, name, code and message only", () => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => {});
        logAuthCause("actor", Object.assign(new Error("terminated"), { code: "57P01", detail: "secret row" }));
        expect(spy).toHaveBeenCalledWith("[auth] unavailable", { stage: "actor", name: "Error", code: "57P01", message: "terminated" });
        spy.mockRestore();
    });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run __tests__/auth/retryRead.test.js`
Expected: FAIL. `@/lib/retryRead` cannot be resolved.

- [ ] **Step 3: Implement `retryRead` in `lib/retryRead.js` and `logAuthCause` in `lib/authAudit.js`**

`retryRead`: on a thrown error that is not `instanceof ApiError`, call `onRetry?.(error)`, wait `delayMs` (`setTimeout` promise), then return `run()` once more. Add a one-line doc comment: reads only, never writes.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run __tests__/auth/retryRead.test.js __tests__/auth/authAudit.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/retryRead.js lib/authAudit.js __tests__/auth/retryRead.test.js
git commit -m "feat(auth): retryRead helper and cause logger for AUTH_UNAVAILABLE"
```

---

### Task 2: `getSessionStatus` retries its PostgreSQL read

**Files:**
- Modify: `services/auth.service.js:303-313`
- Test: `__tests__/auth/session.integration.test.js:242-251`

**Interfaces:**
- Consumes: `retryRead`, `logAuthCause` (Task 1).
- Produces: unchanged `authService.getSessionStatus(sessionId)` contract.

- [ ] **Step 1: Update the existing test and add the recovery case**

The existing test uses `mockRejectedValueOnce`. With a retry, that call would succeed, so change it to a persistent rejection. Then add:

```js
it("one failed PostgreSQL read is retried: the session stays active", async () => {
    const { sessionId } = await newSession();
    await redis.del(`session:${sessionId}`);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const spy = vi.spyOn(sessionDb, "getSessionState").mockRejectedValueOnce(new Error("connection terminated"));
    expect(await authService.getSessionStatus(sessionId)).toMatchObject({ status: "active", userId });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith("[auth] unavailable", expect.objectContaining({ stage: "session_check", message: "connection terminated" }));
    spy.mockRestore();
    log.mockRestore();
});
```

In the existing 503 case, replace `mockRejectedValueOnce(...)` with `mockRejectedValue(...)`.

- [ ] **Step 2: Run the tests and confirm the new one fails**

Run: `npx vitest run __tests__/auth/session.integration.test.js -t "PostgreSQL"`
Expected: the new test FAILS (503 thrown); the updated 503 test passes.

- [ ] **Step 3: Wrap the read**

In `getSessionStatus`, replace `sessionDb.getSessionState({ sessionId })` with `retryRead(() => sessionDb.getSessionState({ sessionId }), { onRetry: (e) => logAuthCause("session_check", e) })`. In the catch, bind the error and call `logAuthCause("session_check", error)` before the existing `auditAuth` line.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run __tests__/auth/session.integration.test.js`
Expected: PASS (needs local PostgreSQL).

- [ ] **Step 5: Commit**

```bash
git add services/auth.service.js __tests__/auth/session.integration.test.js
git commit -m "fix(auth): retry the session read once before answering AUTH_UNAVAILABLE"
```

---

### Task 3: Refresh and logout routes: retry `loadActor`, log the cause

**Files:**
- Modify: `app/api/auth/refresh/route.js:70` and `:118-122`
- Modify: `app/api/auth/logout/route.js:43-47`
- Test: `__tests__/auth/refreshRole.test.js`
- Test: `__tests__/auth/logoutRoute.test.js` (create)

**Interfaces:**
- Consumes: `retryRead`, `logAuthCause` (Task 1).

- [ ] **Step 1: Write the failing tests**

Add to `refreshRole.test.js`:

```js
it("one failed role read is retried: 200, rotated exactly once", async () => {
    loadActor.mockRejectedValueOnce(new Error("connection terminated")).mockResolvedValueOnce({ roles: ["user"], permissions: new Set() });
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect(loadActor).toHaveBeenCalledTimes(2);
    expect(authService.rotateRefreshToken).toHaveBeenCalledTimes(1);
});
```

In the existing "fails closed" test, add a `console.error` spy. Assert `toHaveBeenCalledWith("[auth] unavailable", expect.objectContaining({ stage: "actor", code: "57P01" }))`. Assert `loadActor` was called twice.

Create `logoutRoute.test.js`. Mock it the way `refreshRole.test.js` does:
- `@/lib/session`: `getAuthSession` resolves `{ user: { id: "u1", sessionId: "s1" } }`.
- `@/lib/requestGuard`, `@/lib/authCookies`: `clearRefreshCookie`, `clearSessionCookie`.
- `@/services/auth.service`: `logout` rejects `Object.assign(new Error("down"), { code: "ECONNRESET" })`.

Assert: status 503, body `code: "AUTH_UNAVAILABLE"`, `console.error` called with `"[auth] unavailable"` and `stage: "postgres"`, `authService.logout` called once (not retried).

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npx vitest run __tests__/auth/refreshRole.test.js __tests__/auth/logoutRoute.test.js`
Expected: FAIL. The new refresh test gets 503; the log assertions fail.

- [ ] **Step 3: Implement**

- Refresh route: `loadActor(token.id)` becomes `retryRead(() => loadActor(token.id), { onRetry: (e) => logAuthCause("actor", e) })`.
- Refresh catch-all: `logAuthCause(stage, error)` before `auditAuth`.
- Logout catch-all: `logAuthCause(stage, error)` before `auditAuth`. No retry.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run __tests__/auth/refreshRole.test.js __tests__/auth/logoutRoute.test.js __tests__/auth/logout.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/api/auth/refresh/route.js app/api/auth/logout/route.js __tests__/auth/refreshRole.test.js __tests__/auth/logoutRoute.test.js
git commit -m "fix(auth): retry the role read on refresh and log the cause of every AUTH_UNAVAILABLE"
```

---

### Task 4: Client retries `GET /api/auth/status` once

**Files:**
- Modify: `lib/authRefresh.js:183-186` (`performRefresh`)
- Test: `__tests__/auth/refreshUnavailable.test.js`

**Interfaces:**
- Consumes: existing `readSessionStatus(signal)`, `pause(ms, signal)`, `AuthRefreshError`.
- `readSessionStatus` itself is unchanged; `SessionWatcher`'s pageshow loop has its own retry.

**Retry when:** `AuthRefreshError` with `status >= 500`, or a `TypeError` from `fetch` (network).
**Do not retry when:** `signal.aborted`, the result is `null` (signed out), or the error is "Invalid session response." (`status` 0, not a `TypeError`).

- [ ] **Step 1: Write the failing tests**

The `fetch` stub needs a per-test `status` mock. Make `/api/auth/status` call `status()`, which defaults to the current 200 body. Add:

```js
it("a 503 from /status is retried once, then the refresh proceeds", async () => {
    status.mockResolvedValueOnce(json(503, { code: "AUTH_UNAVAILABLE" }));
    refresh.mockResolvedValue(json(200, { success: true, data: { sessionId: "s1", accessExpiresAt: Date.now() + 900_000 } }));
    await expect(mod.refreshSession({ force: true })).resolves.toMatchObject({ refreshed: true });
    expect(status).toHaveBeenCalledTimes(2);
});

it("a signed-out /status is not retried", async () => {
    status.mockResolvedValue(json(401, { code: "UNAUTHENTICATED" }));
    await expect(mod.refreshSession({ force: true })).rejects.toMatchObject({ terminal: true });
    expect(status).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
});

it("an interrupt during the retry pause stops the refresh", async () => {
    status.mockResolvedValueOnce(json(503, {}));
    const pending = mod.refreshSession({ force: true });
    mod.interruptRefresh("s1");
    await expect(pending).rejects.toBeDefined();
    expect(status).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run the tests and confirm the first one fails**

Run: `npx vitest run __tests__/auth/refreshUnavailable.test.js`
Expected: the first new test FAILS (rejects with status 503).

- [ ] **Step 3: Implement**

In `performRefresh`, replace the single `readSessionStatus(signal)` call with a two-attempt loop following the retry rules above. Between attempts, call `await pause(300, signal)`, then `signal.throwIfAborted()`.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npx vitest run __tests__/auth/refreshUnavailable.test.js __tests__/auth/fetchWithAuthRetry.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/authRefresh.js __tests__/auth/refreshUnavailable.test.js
git commit -m "fix(auth): retry the session status read once before giving up a refresh"
```

---

### Task 5: Pool `error` listener

**Files:**
- Modify: `lib/db.js:85-94`

No unit test: the `dbPool` wrapper does not expose the raw pool, and a fake TDD cycle would test the mock.

- [ ] **Step 1: Add the listener**

After `state = { ... }`, before `attachDatabasePool`, add:

```js
// An idle client whose socket died (sleep, network change) emits here; without a listener Node crashes.
state.pool.on("error", (error) => console.error("[db] idle client error:", error?.message));
```

- [ ] **Step 2: Verify**

Run: `node -e "import('pg').then(({Pool})=>{const p=new Pool();console.log(typeof p.on)})"`
Expected: `function`. Both `pg.Pool` and Neon's `Pool` are EventEmitters, so `on` exists.

Then run: `npx vitest run __tests__/auth`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add lib/db.js
git commit -m "fix(db): listen for idle client errors on the pool"
```

---

### Final verification

- [ ] Full suite in the background (5–10 min): `npx vitest run`. Expected: all pass.
- [ ] `npx eslint .`. Expected: no new problems beyond the 42-problem baseline.
- [ ] Commit the spec and this plan if they are not committed yet:
  `git add docs/superpowers/specs/2026-12-03-auth-unavailable-resilience-design.md docs/superpowers/plans/2026-12-03-auth-unavailable-resilience.md`
