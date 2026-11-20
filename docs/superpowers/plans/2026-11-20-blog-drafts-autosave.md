# Blog Drafts, Autosave, Revisions, Scheduling, Undo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Learners never lose writing. The editor autosaves into a private working draft with optimistic versioning, recovers from IndexedDB, keeps a revision history with diff/restore, and supports scheduling, archiving and undo/redo. Published posts stay untouched until a commit.

**Architecture:** There are two new tables:
- `community.post_draft` is a one-row-per-post working copy with a `version` counter.
- `community.post_revision` holds snapshots.

Autosave writes only `post_draft`. A commit (publish / save changes / submit / appeal) copies the draft into `community.post` inside one transaction, reusing today's `write()` logic. Scheduling adds `scheduled` / `archived` statuses and an Inngest minute cron. The pure client logic (undo history, autosave queue, recovery decision, line diff) lives in `lib/blog/*.mjs` and has unit tests.

**Tech Stack:** Next.js 16 App Router, server actions (`runAction`), PostgreSQL (`pg`, `db/tools/migrate.mjs`), Inngest, TanStack Query, next-intl, shadcn/ui, Tailwind v4, vitest.

**Spec:** `docs/superpowers/specs/2026-11-20-blog-drafts-autosave-design.md`. Read it together with this plan.

## Global Constraints

- **Out of scope:** multi-author/collaborator/CMS features, categories/tags tables, a new editor library, JSONB content, REST write endpoints. Writes stay server actions in `actions/blog.actions.js` through `runAction`.
- **Content:** stays Markdown in `body_md`, max 50000 chars. Title max 150. Majors are 1–3 from `lib/blog/majors.mjs` at commit, and 0–3 in a draft.
- **Autosave:**
  - debounce 1.5 s, max wait 10 s;
  - one request in flight;
  - retries at 2 s, 4 s, 8 s, … capped at 30 s;
  - limiter `blogAutosave` 60/min;
  - never touches `community.post`, never revalidates, never creates a revision except a manual checkpoint or a periodic one (≥ 10 min since the last revision and the content differs).
- **Revisions:** reasons `manual | commit | restore | periodic`. Keep the newest 50 per post, and always keep the newest `commit`. Do not insert content identical to the newest revision; a commit upgrades that identical row's reason to `commit`.
- **Schedule window:** ≥ 5 min and ≤ 1 year ahead. Only posts never published (`draft` / `rejected`) can be scheduled.
- **Lock order:** `community.post` first, then `community.post_draft`, everywhere. Autosave locks only `post_draft`. The scheduler locks only `post`.
- **Email:** `createDraftAction` / `saveDraftAction` require a verified email, as `write()` does.
- **Public pages:** `archived` and `scheduled` posts return 404 and appear in no list, sitemap, related or featured query.
- **Local recovery:** IndexedDB DB `codedev-blog`, store `drafts`, raw API wrapped in try/catch, no new dependency, never localStorage for content.
- **UI:** theme tokens only, no box-shadows, `components/shadcn/*`, `react-icons/lu`, strings in `messages/en|vi/blog.json`. Must work at 375px, at desktop width, and in light and dark. Motion respects `prefers-reduced-motion`.
- **Migrations:** run on the local DB only (`npm run db:migrate`). Production is a separate, approved step.

## Review Focus

1. A late autosave response arriving after a newer one must not roll back the client's `version` or content. Test in Task 7 (`autosaveQueue`).
2. Two tabs editing one post: the second save gets 409 with the server copy. "Keep mine" overwrites only through an explicit save with the server's version. Test in Task 3 (service) and Task 8 (hook).
3. A post deleted (soft) or hidden by a moderator while the author has the editor open: autosave returns 404 / 403, and the editor stops autosaving and shows the error. It does not retry forever. Test in Task 3 and Task 7.
4. An IndexedDB entry from an older server version (`baseVersion < draft.version`) is never auto-restored. Test in Task 7 (`localRecovery`).
5. The orphan-asset job must not delete an image referenced only by a draft or a revision. Test in Task 5.

---

### Task 0: UI checklist for the new editor surfaces

**Files:**
- Modify: `docs/superpowers/plans/2026-11-20-blog-redesign.ui-checklist.md`. Append section "C. Drafts/history/schedule".

- [ ] **Step 1:** Run `ui-consistency:finding-patterns` for these new surfaces:
  - save-status indicator in the editor top bar;
  - conflict dialog;
  - recovery banner;
  - history Sheet with diff;
  - schedule split button and date-time dialog;
  - publish confirm dialog;
  - undo/redo toolbar buttons;
  - `/blog/me` new statuses and archive actions.

  Append the rules to the checklist.
- [ ] **Step 2:** Commit: `docs(blog): checklist for drafts, history and schedule UI`.

### Task 1: Migration 034, drafts, revisions and statuses

**Files:**
- Create: `db/migrations/20261120_034_blog_drafts.sql`
- Test: `__tests__/blog/blogDraftSchema.integration.test.js`

**Interfaces:**
- Produces, on `community.post`:
  - `scheduled_at timestamptz`, `archived_at timestamptz`;
  - `status` CHECK adds `'scheduled'`, `'archived'`;
  - conditional CHECKs: when `status <> 'draft'`, then `char_length(body_md) BETWEEN 1 AND 50000`, `cardinality(tags) BETWEEN 1 AND 5`, `char_length(title) >= 1`. When `status = 'draft'`, empty values are allowed (`body_md` ≤ 50000, tags ≤ 5);
  - index `idx_post_scheduled ON (scheduled_at) WHERE status = 'scheduled'`.
- Produces tables `community.post_draft` and `community.post_revision`, exactly as the spec's column tables, with:
  - `post_draft.tags` CHECK `cardinality(tags) <= 3`;
  - `post_revision.reason` CHECK in `('manual','commit','restore','periodic')`;
  - index `idx_post_revision_post ON (post_id, created_at DESC)`.
- Produces a backfill: one `post_draft` per non-deleted post with its current content, `version = 1`, `committed_version = 1`.

- [ ] **Step 1: Write the failing tests** (`describe.skipIf(!hasDb)`, the same helpers as `blogService.integration.test.js`):
  - `it("allows an empty draft post")`: insert a post with `status 'draft'`, `title ''`, `body_md ''`, `tags '{}'`. Succeeds.
  - `it("rejects an empty published post")`: the same values with `'published'` reject (check violation).
  - `it("accepts scheduled and archived statuses")`.
  - `it("cascades drafts and revisions when a post is deleted")`.
  - `it("backfilled a draft for every existing post")`:
    `SELECT count(*) FROM community.post p LEFT JOIN community.post_draft d ON d.post_id = p.id WHERE p.deleted_at IS NULL AND d.post_id IS NULL` = 0.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/blogDraftSchema.integration.test.js`. Expected: FAIL (relation does not exist).
- [ ] **Step 3:** Write the migration. It must be idempotent: `IF NOT EXISTS`, drop and recreate the named constraints, and an `INSERT … ON CONFLICT DO NOTHING` backfill. Run `npm run db:migrate`.
- [ ] **Step 4:** Run the same test file. Expected: PASS. Then run `npx vitest run __tests__/blog`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(db): blog drafts, revisions, scheduled and archived statuses`.

### Task 2: Pure rules (validation, status, schedule)

**Files:**
- Modify: `lib/validation/blog.js`, `lib/blog/status.mjs`
- Create: `lib/blog/schedule.mjs`
- Test: `__tests__/blog/blogValidation.test.js`, `__tests__/blog/blogStatus.test.js`, `__tests__/blog/schedule.test.js`

**Interfaces:**
- Produces in `lib/validation/blog.js`:
  - `draftInputSchema = { title: string ≤150 (trim, may be ""), body: string ≤50000 (may be ""), tags: array of major slugs ≤3, coverUrl: url ≤500 | null, default null }`;
  - `commitInputSchema = { submit: boolean, appealReason?: string 10..500, scheduleAt?: ISO string }`.
- Produces in `lib/blog/schedule.mjs`: `checkScheduleAt(value, now = new Date()) -> Date`. It throws `ApiError(400)` unless the value is ≥ now + 5 min and ≤ now + 365 days.
- Produces in `lib/blog/status.mjs`: `nextStatus(...)` gains `scheduleAt` and returns `{ status, appeal, scheduledAt }`:
  - from `draft` / `rejected` with submit + scheduleAt: trusted → `scheduled`, untrusted → `pending` (with `scheduledAt`);
  - `scheduled` + plain save stays `scheduled`;
  - `archived` + save stays `archived`;
  - scheduling anything else → `ApiError(409)`.
- Produces `approvedStatus({ scheduledAt, now }) -> "scheduled" | "published"`.

- [ ] **Step 1: Write failing tests:**
  - draft schema accepts `{ title: "", body: "", tags: [] }` and rejects 4 tags;
  - `checkScheduleAt`: + 4 min throws, + 5 min ok, + 366 days throws;
  - `nextStatus({ current: "draft", submit: true, trusted: true, scheduleAt: future })` → `{ status: "scheduled" }`;
  - untrusted → `"pending"` with `scheduledAt`;
  - `{ current: "published", scheduleAt }` throws 409;
  - `approvedStatus` with a past `scheduledAt` → `"published"`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/blogValidation.test.js __tests__/blog/blogStatus.test.js __tests__/blog/schedule.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement the interfaces above.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): draft and schedule rules`.

### Task 3: Draft service (create, autosave, revisions, restore, read)

**Files:**
- Modify: `db/blog.db.js`, `services/blog.service.js`
- Create: `services/blogDraft.service.js`, so drafts and revisions stay out of the already large `blog.service.js`.
- Test: `__tests__/blog/blogDraft.integration.test.js`

**Interfaces:**
- Consumes: `draftInputSchema` (Task 2).
- Produces in `blogDraftService`:
  - `createDraft({ userId }) -> { id, version: 1 }`. One transaction: post (`status 'draft'`, empty content, `slug = postSlug("", publicId)`) plus `post_draft`.
  - `saveDraft({ userId, postId, expectedVersion, input, checkpoint = false }) -> { version, savedAt }`.
    - `UPDATE community.post_draft SET …, version = version + 1, saved_at = now() WHERE post_id = $id AND version = $expected`, scoped to the author's own live post.
    - 0 rows → 404 if the post is missing, deleted or not the author's; otherwise `ApiError(409, …, { draft })`, where `draft` is the server copy.
    - Throws 403 if the post is `hidden` or under appeal.
    - The cover is resolved like `setCover`: the author's own live blog asset, otherwise 400.
    - It creates a revision when `checkpoint`, or periodically per the Global Constraints.
  - `listRevisions({ userId, postId }) -> Array<{ id, reason, draftVersion, createdAt, title, words, live: boolean }>`. `live` marks the newest `commit`.
  - `getRevision({ userId, postId, revisionId }) -> { id, reason, title, body, tags, coverUrl, createdAt }`.
  - `restoreRevision({ userId, postId, revisionId, expectedVersion }) -> { version, savedAt, title, body, tags, coverUrl }`. It writes a `restore` revision of the current draft first, then copies.
  - Internal `snapshot(client, { postDbId, reason, authorDbId })`. It handles dedupe, the commit upgrade and keeping the newest 50, as in the Global Constraints.
- Produces: `blogService.getOwn` adds `draft: { title, body, tags, coverUrl, version, committedVersion, savedAt }`, plus `scheduledAt` and `archivedAt`.
- Check that `ApiError` can carry a payload. If it cannot, add an optional `details` argument and surface it through `runAction`'s error shape. Check `lib/serverAction.js`'s `unwrapActionResult` first.

- [ ] **Step 1: Write failing tests:**
  - `it("creates an empty draft post and a draft row")`.
  - `it("saves with the expected version and bumps it")`: three saves produce `version` 2, 3, 4, and there is still one `post_draft` row.
  - `it("rejects a stale version with 409 and the server copy")`: `rejects.toMatchObject({ status: 409 })`, and the error details hold the latest title.
  - `it("never changes the public post while autosaving")`: a published post's `title`, `body_md` and `updated_at` are unchanged after `saveDraft`.
  - `it("returns 404 for another user's post and 403 for a hidden post")`.
  - `it("creates a manual revision on checkpoint and skips identical content")`.
  - `it("creates a periodic revision only after 10 minutes")`: set `last_revision_at = now() - interval '11 minutes'` via SQL.
  - `it("keeps 50 revisions but always the newest commit")`: insert 55 via SQL plus one older commit, trigger a snapshot, assert the count and that the commit survives.
  - `it("restores a revision into the draft after snapshotting the current one")`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/blogDraft.integration.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement. Add db functions in `db/blog.db.js`: `insertDraftPost`, `lockDraft`, `updateDraft`, `insertRevision`, `trimRevisions`, `listRevisions`, `getRevision`, `latestRevision`, `ownPostState`.
- [ ] **Step 4:** Run the same file. Expected: PASS. Then run `npx vitest run __tests__/blog`. Expected: PASS. Existing editor tests may need `getOwn` fixtures updated.
- [ ] **Step 5:** Commit: `feat(blog): working drafts with versioned autosave and revisions`.

### Task 4: Commit, schedule, archive, and moderation hookup

**Files:**
- Modify: `services/blog.service.js` (`write()` gains a draft-sourced path), `services/adminBlog.service.js` (approve), `db/blog.db.js`
- Test: `__tests__/blog/blogCommit.integration.test.js`, `__tests__/blog/adminBlog.integration.test.js`

**Interfaces:**
- Consumes: `nextStatus`, `approvedStatus`, `checkScheduleAt` (Task 2); draft rows (Task 3).
- Produces in `blogService`:
  - `commit({ userId, postId, expectedVersion, input: commitInputSchema }) -> { id, slug, status, version, scheduledAt?, rewards? }`.
    - Lock `post`, then `post_draft` (409 on a version mismatch).
    - Validate the draft content with `postInputSchema`, the full rules, majors 1–3.
    - Run the existing write logic with the draft content: images, cover, status, rewards.
    - On the first commit where `published_at IS NULL`, regenerate the slug with `postSlug(title, publicId)`.
    - Snapshot `commit`, set `committed_version = version`, then revalidate as today.
  - `cancelSchedule({ userId, postId }) -> { status: "draft" }` (409 unless `scheduled`).
  - `archive({ userId, postId })` (`published` → `archived`), `unarchive` (`archived` → `published`, keeping `published_at`). Revalidate immediately.
  - `publishDue({ limit = 50 }) -> { published: n }`. `SELECT … WHERE status = 'scheduled' AND scheduled_at <= now() FOR UPDATE SKIP LOCKED`. Per row: `published`, `published_at = scheduled_at`, publish reward (same helper as write), notify the author, revalidate. Idempotent.
- Change in `adminBlog.service.js`: approving a pending post with a `scheduled_at` uses `approvedStatus`.
- Public reads already filter on `status = 'published'`. Verify every public query in `db/blog.db.js` (`listPublished`, `featuredCandidates`, `getPublishedBySlug`, `topTags`, `listSitemap`, `feedState`, `viewerState`, `lockLive`) and fix any that does not.

- [ ] **Step 1: Write failing tests:**
  - commit copies the draft into the post, and `committed_version` equals `version`;
  - commit with a stale version → 409;
  - commit of an empty-title draft → 400;
  - the first publish regenerates the slug from the title, and a second commit keeps it;
  - a trusted schedule → `scheduled`, and `getPublishedBySlug` returns null;
  - an untrusted schedule → `pending`; approve with a future time → `scheduled`; approve after the time → `published`;
  - `publishDue` publishes rows that are due, sets `published_at = scheduled_at`, and a second run publishes 0;
  - archive hides the post from `listPublished` and `getPublishedBySlug`; unarchive restores it with the same `published_at`;
  - cancel schedule → `draft`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/blogCommit.integration.test.js __tests__/blog/adminBlog.integration.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run __tests__/blog`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): commit drafts, schedule, archive`.

### Task 5: Jobs, scheduled publish and orphan images

**Files:**
- Modify: `jobs/crons.js`, `jobs/index.js`, `services/blog.service.js` (or `blogDraft.service.js`), `db/blog.db.js`
- Test: `__tests__/blog/blogOrphans.integration.test.js`

**Interfaces:**
- Produces:
  - `blogScheduledPublish = inngest.createFunction({ id: "blog-scheduled-publish", triggers: [{ cron: "* * * * *" }], concurrency: 1, retries: 2 }, …)`. It calls `blogService.publishDue` in steps until 0, at most 20.
  - `blogOrphanImages` (cron `"45 3 * * *"`). It calls `blogService.retireOrphanImages({ limit: 100 }) -> { retired, files }`. Candidates are assets with `purpose = 'blog'`, older than 7 days, not deleted, not in `post_asset`, not a cover of a post, draft or revision, and whose `external_url` is not found (`position(url IN body_md) > 0`) in any post, draft or revision body by the same owner. Candidates are soft-deleted and queued to the storage purge outbox like `runHiddenPurge`.
  - Both are registered in `jobs/index.js`.

- [ ] **Step 1: Write failing tests:**
  - an asset referenced only inside a `post_draft.body_md` is not retired;
  - one referenced only by a revision body is not retired;
  - an unreferenced asset older than 7 days is retired;
  - an unreferenced asset 1 day old is kept.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/blogOrphans.integration.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement the service, the db query and the two Inngest functions.
- [ ] **Step 4:** Run the same file. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): scheduled publishing and orphan image cleanup jobs`.

### Task 6: Server actions, API read and rate limit

**Files:**
- Modify: `actions/blog.actions.js`, `lib/rateLimit.js`, `app/api/blog/posts/[id]/route.js` (no change if `getOwn` already returns the draft), `queries/blog.query.js`, `clients/blog.client.js`
- Test: `__tests__/blog/blogActions.test.js`

**Interfaces:**
- Produces these actions, each `runAction` with the given limiter:
  - `createDraftAction()` (`blogCreate`);
  - `saveDraftAction({ id, expectedVersion, title, body, tags, coverUrl, checkpoint })` (new `blogAutosave` limiter, 60 / 60 s, prefix `blog-autosave`);
  - `commitPostAction({ id, expectedVersion, submit, appealReason, scheduleAt })` (`blogWrite`);
  - `listRevisionsAction({ id })`, `getRevisionAction({ id, revisionId })`, `restoreRevisionAction({ id, revisionId, expectedVersion })` (`blogWrite`);
  - `cancelScheduleAction(id)`, `archivePostAction(id)`, `unarchivePostAction(id)` (`blogWrite`).
- Ids are validated with the existing `POST_ID`; revision ids are positive integers.
- A 409 surfaces `details.draft` to the client through `unwrapActionResult`.
- `createPostAction` / `updatePostAction` are kept until Task 8 switches the editor over, then removed in Task 11 if unused.

- [ ] **Step 1: Write failing tests**, mocking the services as the existing `blogActions.test.js` does:
  - each action passes the parsed input and `userId`;
  - an invalid id → 400;
  - `saveDraftAction` uses the `blogAutosave` limiter;
  - a 409 from the service reaches the client with `details.draft`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/blogActions.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same file. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): draft, commit, revision, schedule and archive actions`.

### Task 7: Pure client logic (history, autosave queue, recovery, diff)

**Files:**
- Create: `lib/blog/editHistory.mjs`, `lib/blog/autosaveQueue.mjs`, `lib/blog/localRecovery.mjs`, `lib/blog/lineDiff.mjs`
- Test: `__tests__/blog/editHistory.test.js`, `__tests__/blog/autosaveQueue.test.js`, `__tests__/blog/localRecovery.test.js`, `__tests__/blog/lineDiff.test.js`

**Interfaces:**
- **`editHistory.mjs`:** `historyReducer(state, action)` with `state = { past: Entry[], present: Entry, future: Entry[] }` and `Entry = { title, body, selStart, selEnd, at }`. Actions:
  - `{ type: "type", entry }`, coalesced into `present` when within 500 ms and the last char is not whitespace or a newline;
  - `{ type: "commit", entry }` (toolbar, paste, image, restore), always a new entry;
  - `{ type: "undo" }`, `{ type: "redo" }`, `{ type: "reset", entry }`.
  - Cap `past` at 200. A new entry clears `future`.
  - Exports `canUndo(state)` and `canRedo(state)`.
- **`autosaveQueue.mjs`** is a pure state machine: `createQueue({ save, now, schedule })` exposes `.change(content)`, `.flush()`, `.onResult(seq, result)`, `.status`, `.version`.
  - Statuses: `idle | dirty | saving | saved | error | conflict | blocked`.
  - Debounce 1500 ms, max wait 10000 ms, single flight, a monotonically increasing `seq`.
  - A result for an older `seq` than the latest applied one is ignored for content but still updates `version` if it is higher.
  - Retry delays `[2000, 4000, 8000, 16000, 30000]`, then stay at 30000.
  - 409 → `conflict`, stop. 403 / 404 → `blocked`, stop. 429 → wait for `retryAfter`, else 30 s.
  - `schedule` and `now` are injected for tests.
- **`localRecovery.mjs`:** `recoveryDecision({ local, server }) -> "none" | "offer" | "stale"`.
  - `"offer"` when `local` exists, its content differs from the server's, `local.baseVersion === server.version`, and `local.updatedAt > server.savedAt`.
  - `"stale"` when `local.baseVersion < server.version` and the content differs.
  - Otherwise `"none"`.
- **`lineDiff.mjs`:** `lineDiff(a: string, b: string, { maxLines = 3000 }) -> Array<{ type: "same" | "add" | "del", text }>`, an LCS on lines. Over `maxLines` it returns `[{ type: "too-large" }]`.

- [ ] **Step 1: Write failing tests**, including:
  - **history:** typing "abc" in 3 quick steps → one undo returns to the start; typing "a b" across a space → 2 undo steps; undo then type clears redo; 205 commits keep 200.
  - **queue:** two changes within 1.5 s → one save; a change while saving → a second save after the first resolves; an out-of-order result (seq 1 resolving after seq 2) does not lower `version`; network errors retry at 2000 then 4000; 409 → `conflict` with no further save; 404 → `blocked`.
  - **recovery:** each of the three outcomes.
  - **diff:** `"a\nb\nc"` vs `"a\nx\nc"` → same, del b, add x, same; a 3001-line input → too-large.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/editHistory.test.js __tests__/blog/autosaveQueue.test.js __tests__/blog/localRecovery.test.js __tests__/blog/lineDiff.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): undo history, autosave queue, recovery and line diff`.

### Task 8: Editor, autosave, recovery and undo wired in

**Files:**
- Create: `lib/blog/draftStore.js` (IndexedDB), `components/blog/useDraftAutosave.js`, `components/blog/saveStatus.jsx`, `components/blog/conflictDialog.jsx`, `components/blog/recoveryBanner.jsx`
- Modify: `components/blog/postEditor.jsx`, `editorTopBar.jsx`, `editorToolbar.jsx`, `app/[locale]/blog/new/page.jsx`, `messages/*/blog.json`
- Test: `__tests__/blog/editorAutosave.test.jsx`, plus updates to `postEditorShell`, `postEditorRewards`, `postEditorDirty` and `editorPanel` tests

**Interfaces:**
- Consumes: the actions (Task 6), `autosaveQueue`, `editHistory`, `localRecovery` (Task 7), `getOwn().draft` (Task 3).
- **`draftStore.js`:**
  - `readLocalDraft(key) -> Promise<Local | null>`, `writeLocalDraft(key, value) -> Promise<void>`, `deleteLocalDraft(key) -> Promise<void>`, `moveLocalDraft(fromKey, toKey)`.
  - `Local = { title, body, tags, coverUrl, baseVersion, updatedAt }`.
  - Every function resolves (null / no-op) if IndexedDB is unavailable.
- **`useDraftAutosave({ postId, initialDraft })`** returns `{ status, savedAt, version, change(content), saveNow({ checkpoint }), flush(), conflict, resolveConflict("server" | "mine"), blockedReason }`.
- **Editor behaviour:**
  - The editor state is the `present` entry of `historyReducer`.
  - `/blog/new` creates the draft on the first non-empty title or body, then calls `router.replace` to `/blog/edit/<id>` and moves the local key from `new` to the id.
  - Ctrl/Cmd+S triggers a checkpoint save.
  - The commit buttons call `flush()`, then `commitPostAction` with the current version.
  - `beforeunload` is active while status ∈ dirty / saving / error / conflict.
  - `visibilitychange → hidden` calls `flush()`.
- **Top bar:** `SaveStatus` shows "Đã lưu HH:mm / Đang lưu… / Chưa lưu / Lỗi lưu — Thử lại / Xung đột", plus the badge "Có thay đổi chưa đăng" when `version > committedVersion` on a committed post.
- **Toolbar:** Undo and Redo buttons (`LuUndo2`, `LuRedo2`, disabled via `canUndo` / `canRedo`). Keyboard: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y in the title and body fields, which calls `preventDefault` on the native undo. Markdown buttons, paste, image insert and restore dispatch `commit`.
- The old dirty snapshot logic is replaced by the queue status.

- [ ] **Step 1: Write failing tests** (jsdom, actions mocked, timers faked):
  - typing then 1.5 s → `saveDraftAction` called once with `expectedVersion`;
  - the 409 path shows `ConflictDialog`; "Dùng bản trên server" loads the server body;
  - after a refresh with a newer local draft → `RecoveryBanner` "Khôi phục" restores it;
  - Ctrl+Z after a Bold toolbar click restores the text;
  - the first keystroke on `/blog/new` calls `createDraftAction` and `router.replace`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/editorAutosave.test.jsx`. Expected: FAIL.
- [ ] **Step 3:** Implement, following the checklist (Task 0 section C).
- [ ] **Step 4:** Run `npx vitest run __tests__/blog __tests__/i18n --exclude "**/*.integration.test.js"`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): editor autosave, local recovery and undo/redo`.

### Task 9: History Sheet (list, diff, restore)

**Files:**
- Create: `components/blog/revisionHistory.jsx`, `components/blog/revisionDiff.jsx`
- Modify: `editorToolbar.jsx` (a "Lịch sử" button, `LuHistory`), `postEditor.jsx`, `messages/*/blog.json`
- Test: `__tests__/blog/revisionHistory.test.jsx`

**Interfaces:**
- Consumes: `listRevisionsAction`, `getRevisionAction`, `restoreRevisionAction` (Task 6), `lineDiff` (Task 7), `useDraftAutosave` (Task 8; after a restore it sets the new version and history via `reset`).
- Produces `RevisionHistory({ postId, open, onOpenChange, currentBody, onRestored(draft) })`. It renders as a Sheet on the right, using the same Sheet pattern as the editor panel:
  - a list with reason labels and a "Đang hiển thị" badge on `live`;
  - Preview and "So sánh" tabs;
  - "Khôi phục bản này" behind a `ConfirmDialog`, followed by the note "Bài công khai chưa đổi cho tới khi bạn đăng".
- The diff marks added lines with a green tint and `+`, and deleted lines with a red tint and `−`, using sr-only words "thêm" / "xoá". The too-large case shows a message instead of the diff.

- [ ] **Step 1: Write failing tests:**
  - the list renders reasons and the live badge;
  - "So sánh" shows add and del rows;
  - restore calls the action with `expectedVersion` and then `onRestored`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/revisionHistory.test.jsx`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same file. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): revision history with diff and restore`.

### Task 10: Schedule, publish confirm, archive, and /blog/me

**Files:**
- Create: `components/blog/scheduleDialog.jsx`, `components/blog/publishConfirm.jsx`
- Modify: `editorTopBar.jsx` (split primary button: "Đăng ngay" / "Hẹn giờ…"; scheduled badge with "Đổi giờ" / "Huỷ hẹn"), `components/blog/myPosts.jsx`, `db/blog.db.js` (`listMine`: title from the draft, `version > committed_version` flag, hide empty never-published drafts, `scheduled_at`, `archived_at`), `services/blog.service.js` (`listMine` shape), `messages/*/blog.json`
- Test: `__tests__/blog/schedulePublish.test.jsx`, `__tests__/blog/myPosts.test.jsx`, `__tests__/blog/blogService.integration.test.js` (`listMine` additions)

**Interfaces:**
- Consumes: `commitPostAction` (with `scheduleAt`), `cancelScheduleAction`, `archivePostAction`, `unarchivePostAction` (Task 6), `checkScheduleAt` for client-side validation (Task 2).
- **Schedule dialog:** a native `<input type="datetime-local">` styled with the shadcn Input, the timezone shown from `Intl.DateTimeFormat().resolvedOptions().timeZone`, and client-side validation of the 5-minute and 1-year bounds.
- **Publish confirm:** shown only on the first publish (`published_at` null). It lists the title, major labels, the cover thumbnail and the readiness score.
- **`/blog/me`:** new status badges, `scheduled` ("Đã hẹn · HH:mm dd/MM") and `archived` ("Đã lưu trữ"); the actions "Lưu trữ" on published posts and "Lấy lại" on archived ones; the "Có thay đổi chưa đăng" label.

- [ ] **Step 1: Write failing tests:**
  - choosing "Hẹn giờ…" with a valid time calls `commitPostAction({ scheduleAt })`; 4 minutes ahead shows an error;
  - the first publish shows the confirm dialog, and a later "Lưu thay đổi" does not;
  - `/blog/me` renders the scheduled and archived badges and the archive and restore actions;
  - `listMine` hides empty drafts and returns `hasUnpublishedChanges`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/schedulePublish.test.jsx __tests__/blog/myPosts.test.jsx`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run __tests__/blog`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): schedule, publish confirm, archive and my-posts states`.

### Task 11: Clean-up and verification

- [ ] **Step 1:** Remove `createPostAction` / `updatePostAction` and their client paths if nothing imports them (grep). Keep `deletePostAction`.
- [ ] **Step 2:** Run `npm test` in the background (5–10 min). Expected: all pass.
- [ ] **Step 3:** Run `npm run build`. Expected: success, and `/blog` and `/blog/[slug]` are still ◐ Partial Prerender.
- [ ] **Step 4: Browser check** (dev :3107, signed in via the user's Chrome):
  - typing shows "Đang lưu… / Đã lưu";
  - DevTools offline → error, then it saves on reconnect;
  - a reload shows the recovery banner;
  - two tabs → conflict;
  - history → compare → restore;
  - schedule 6 minutes ahead → the post publishes within ~1 minute after the time (with the Inngest dev server; if not running, call `publishDue` via a script);
  - archive and unarchive;
  - undo/redo;
  - 375px.
- [ ] **Step 5:** Run `ui-consistency:verifying` against the checklist (sections B and C). Fix what it reports.
- [ ] **Step 6:** Commit: `chore(blog): remove old post write actions`.
