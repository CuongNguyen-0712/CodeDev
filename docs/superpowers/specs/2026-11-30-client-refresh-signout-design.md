# Client refresh must not sign out a live session — design

Date: 2026-11-30. Size: small change.

## Why

On production a signed-in user leaves the site for a while, comes back, reloads and lands on
"Your session has expired". Evidence (Neon, 14 days): no session ended by `refresh_token_reuse`
or idle expiry; every revocation is `logout`, i.e. the browser itself called
`POST /api/auth/logout`. The "expired" page comes only from `SessionWatcher` handling a
`signed-out` broadcast of `lib/authRefresh.js`, so a client-side refresh failure is ending
sessions the server still considered valid. Which branch fired cannot be told from the DB,
because a forced sign-out and a user's own sign-out both store `logout`.

Most likely branch: `cd:pending-refresh` left in localStorage by a refresh that died (tab
backgrounded on iOS, network, reload). The next refresh more than `recoveryWindowMs` (120 s)
later ends with `REFRESH_RECOVERY_EXPIRED`, a terminal error, without asking the server.

## Goals

- A pending key older than the recovery window no longer signs the user out: the refresh
  starts over with a new key.
- Every sign-out the client forces is recorded with its cause in `identity.sessions.revoke_reason`
  (`logout:<code>`), so the next occurrence is identified by one query.

## Non-goals

- Changing how `/api/auth/session` rewrites the session cookie (direction B): no evidence yet.
- The `REFRESH_COORDINATION_UNAVAILABLE` (no Web Locks) and `REFRESH_STORAGE_UNAVAILABLE`
  branches keep refusing: refreshing without cross-tab coordination lets two tabs rotate the
  same token, which the server treats as theft. They only get the reason tag.
- No change to server rotation, replay detection or cookie handling.

## Anti-goals

- A user's own sign-out must keep `revoke_reason = 'logout'` and its current behaviour
  (realtime `session-revoked` with reason `logout`, landing page in other tabs, Beams kept).

## Approaches

- **A (chosen): fix the stale key in the client, tag the reason through the logout call.**
  Smallest change at the cause; the tag reuses the existing logout endpoint.
- B: A plus stop `/api/auth/session` from rewriting the cookie. Larger, touches next-auth, not
  supported by the evidence.
- C: tag the reason only and wait for a repro. Safe but users keep being signed out meanwhile.

## Design

1. `lib/authRefresh.js` `performRefresh`:
   - A stored pending key whose `startedAt` is older than `status.recoveryWindowMs` is dropped
     and replaced by a new one (same as no pending). Worst case, the old rotation had committed
     and its Set-Cookie was lost: the server answers `REFRESH_TOKEN_REUSED` — the same end the
     user gets today, no worse.
   - Inside one operation, running past the recovery window (long `Retry-After` pauses) throws
     a non-terminal error instead of signing out; the next refresh starts over per the rule above.
2. Reason tag:
   - `SessionWatcher` passes the `signed-out` message's `code` (or the `session.error` value) to
     `authClient.clearEndedSession(sessionId, reason)`, which sends `X-Logout-Reason: <code>`.
   - `POST /api/auth/logout` accepts the header only when it is one of a fixed allowlist
     (terminal refresh codes, the client-side refresh codes, the session error values); anything
     else is ignored.
   - `authService.logout` → `sessionDb.revokeSessions` stores `revoke_reason = 'logout:<code>'`
     (fits `varchar(50)`); the outbox event keeps `reason: 'logout'`, so realtime and Beams
     behave as today.
3. Tests: `__tests__/auth/units.test.js` "does not send a new rotation after recovery expires"
   becomes "starts over with a new key after recovery expires"; add a test that the in-loop
   window overrun is not terminal; logout tests cover the tag, the allowlist and the untagged
   default.

## Left to the builder

Exact allowlist constant location (`constants/auth.js` suggested) and test wording.
