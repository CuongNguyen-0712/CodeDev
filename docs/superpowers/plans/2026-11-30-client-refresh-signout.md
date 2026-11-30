# Client refresh must not sign out a live session — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A refresh key older than the recovery window restarts the refresh instead of signing out, and every client-forced sign-out stores its cause in `revoke_reason`.

**Architecture:** Client-only fix in `lib/authRefresh.js`; the cause travels as an `X-Logout-Reason` header on the existing `POST /api/auth/logout`, validated against an allowlist, and is stored as `logout:<code>` while the outbox event keeps `reason: "logout"`.

**Tech Stack:** Next.js route handlers, next-auth, PostgreSQL (`pg`), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-client-refresh-signout-design.md`

## Global Constraints

- `identity.sessions.revoke_reason` is `varchar(50)`: stored value is `logout` or `logout:<code>`, max 50 chars.
- Outbox `session.revoked` payload `reason` stays exactly `"logout"` for every logout (realtime target + Beams rely on it).
- Do not commit; the user commits on request.

## Review Focus

- Header with an unknown or overlong value (`X-Logout-Reason: <script>…`) → ignored, `revoke_reason = 'logout'`. Test in Task 2.
- User's own sign-out (no header) → `revoke_reason = 'logout'`, unchanged behaviour. Test in Task 2.
- Stale pending key for a different session id → ignored as today (not reused, not treated as stale). Covered by existing session check; no new test.
- Stale key whose old rotation actually committed (cookie advanced) → existing "Set-Cookie reached the browser" branch still wins before the staleness rule. Test in Task 1.
- Retry-After pauses overrunning the window mid-operation → non-terminal error, pending kept. Test in Task 1.

---

### Task 1: Stale pending key restarts the refresh

**Files:**
- Modify: `lib/authRefresh.js:173-205` (`performRefresh`)
- Test: `__tests__/auth/units.test.js:175-180` (replace), add two tests in the same `describe`

**Interfaces:**
- Produces: no new exports. `refreshSession()` no longer rejects with `code: "REFRESH_RECOVERY_EXPIRED"`.

- [ ] **Step 1: Replace the test "does not send a new rotation after recovery expires" with:**

```js
it("starts over with a new key after recovery expires", async () => {
    localStorage.setItem("cd:pending-refresh", JSON.stringify({ sessionId: "s1", idempotencyKey: "old-pending-key-001",
        startedAt: Date.now() - 121000, accessExpiresAt: 1 }));
    fetchMock.mockResolvedValue(ok(Date.now() + 900000));
    await expect(mod.refreshSession()).resolves.toMatchObject({ refreshed: true });
    const key = fetchMock.mock.calls[0][1].headers["Idempotency-Key"];
    expect(key).not.toBe("old-pending-key-001");
    expect(localStorage.getItem("cd:pending-refresh")).toBeNull();
});

it("keeps the advanced-cookie recovery ahead of the staleness rule", async () => {
    // /api/auth/status in beforeEach reports accessExpiresAt: 1; stale pending recorded 0.
    localStorage.setItem("cd:pending-refresh", JSON.stringify({ sessionId: "s1", idempotencyKey: "old-pending-key-002",
        startedAt: Date.now() - 121000, accessExpiresAt: 0 }));
    fetchMock.mockResolvedValue(ok(Date.now() + 900000));
    await mod.refreshSession();
    expect(localStorage.getItem("cd:pending-refresh")).toBeNull();
});

it("treats overrunning the window mid-operation as transient", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fetchMock.mockImplementation(async () => {
        vi.setSystemTime(Date.now() + 121000);
        return fail(503);
    });
    const error = await mod.refreshSession({ force: true }).catch((e) => e);
    expect(error.terminal).toBe(false);
    expect(JSON.parse(localStorage.getItem("cd:pending-refresh"))).toMatchObject({ sessionId: "s1" });
    vi.useRealTimers();
});
```

- [ ] **Step 2: Run** `npx vitest run __tests__/auth/units.test.js` — Expected: the first and third new tests FAIL (`REFRESH_RECOVERY_EXPIRED`, terminal).

- [ ] **Step 3: Change `performRefresh`:**
  - After the existing "Set-Cookie reached the browser" block, drop `pending` when `Date.now() - pending.startedAt >= status.recoveryWindowMs` (falls into the existing `if (!pending)` that creates a new key).
  - In the attempt loop, replace `return endRefresh("REFRESH_RECOVERY_EXPIRED")` with `throw lastError || new AuthRefreshError("Session refresh timed out.")` (non-terminal; pending stays in storage).

- [ ] **Step 4: Run** `npx vitest run __tests__/auth/units.test.js __tests__/auth/fetchWithAuthRetry.test.js` — Expected: PASS.

---

### Task 2: Tag client-forced sign-outs in `revoke_reason`

**Files:**
- Modify: `constants/auth.js` (add allowlist + helper)
- Modify: `db/session.db.js:301-325` (`revokeSessionsTx`)
- Modify: `services/auth.service.js:245-255` (`logout`)
- Modify: `app/api/auth/logout/route.js:18-35`
- Modify: `clients/auth.client.js:61-71`
- Modify: `components/auth/sessionWatcher.jsx:64-71,82,103`
- Test: `__tests__/auth/logout.test.js`, `__tests__/auth/units.test.js` (helper)

**Interfaces:**
- Produces:
  - `constants/auth.js`: `export function logoutReason(value: string|null): string|null` — returns `value` when it is in `[...TERMINAL_REFRESH_ERRORS, "REFRESH_RECOVERY_EXPIRED", "REFRESH_STORAGE_UNAVAILABLE", "REFRESH_COORDINATION_UNAVAILABLE", ...FATAL_SESSION_ERRORS]`, else `null`.
  - `sessionDb.revokeSessionsTx(client, { userPublicId, sessionIds, exceptSessionId, reason, detail = null })` — column gets `detail ? \`${reason}:${detail}\` : reason`; outbox payload `reason` unchanged.
  - `authService.logout({ userId, sessionId, detail = null }, afterResponse)` — forwards `detail`.
  - `authClient.clearEndedSession(sessionId, reason?)` / `authClient.logout(sessionId, reason?)` — `reason` sent as header `X-Logout-Reason`.

- [ ] **Step 1: Write failing tests.**

In `__tests__/auth/logout.test.js`:

```js
it("stores the cause of a client-forced sign-out and keeps a plain logout untagged", async () => {
    sessionDb.revokeSessions.mockResolvedValue({ sessionIds: ["session"], outboxId: null });
    await authService.logout({ userId: "user", sessionId: "session", detail: "REFRESH_RECOVERY_EXPIRED" });
    expect(sessionDb.revokeSessions).toHaveBeenLastCalledWith(expect.objectContaining({ reason: "logout", detail: "REFRESH_RECOVERY_EXPIRED" }));
    await authService.logout({ userId: "user", sessionId: "session" });
    expect(sessionDb.revokeSessions).toHaveBeenLastCalledWith(expect.objectContaining({ reason: "logout", detail: null }));
});
```

In `__tests__/auth/units.test.js` (new `describe("logoutReason")`):

```js
expect(logoutReason("REFRESH_RECOVERY_EXPIRED")).toBe("REFRESH_RECOVERY_EXPIRED");
expect(logoutReason("SessionRevoked")).toBe("SessionRevoked");
expect(logoutReason("<script>")).toBeNull();
expect(logoutReason(null)).toBeNull();
```

- [ ] **Step 2: Run** `npx vitest run __tests__/auth/logout.test.js __tests__/auth/units.test.js` — Expected: FAIL (`logoutReason` not exported; `detail` not forwarded).

- [ ] **Step 3: Implement** the Interfaces above. In the logout route, `detail = logoutReason(req.headers.get("x-logout-reason"))` and pass it to `authService.logout`. In `SessionWatcher`: `endSession(error, code = error)` passes `code` to `clearEndedSession`; the `signed-out` listener calls `endSession(SESSION_ERROR.EXPIRED, message.code)`; the `session.error` effect passes `session.error`.

- [ ] **Step 4: Run** `npx vitest run __tests__/auth` — Expected: PASS. Then `npx eslint lib/authRefresh.js constants/auth.js db/session.db.js services/auth.service.js app/api/auth/logout/route.js clients/auth.client.js components/auth/sessionWatcher.jsx` — Expected: no new problems.

- [ ] **Step 5: Run the DB-backed auth suite** `npx vitest run __tests__/auth/session.integration.test.js` (needs local PG) — Expected: PASS; confirms `revokeSessionsTx` SQL still matches.
