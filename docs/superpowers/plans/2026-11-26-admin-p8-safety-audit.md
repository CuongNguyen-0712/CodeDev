# Admin P8: An toàn và audit — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every admin action that changes money, points, access or public content requires a reason of at least 10 characters, enforced by the server and asked for in the UI.

**Architecture:** One shared zod field `adminReason` in `lib/validation/premium.js` (the base validation module, already imported by `admin.js`; `blog.js` will import it too) replaces the scattered 5-char and optional reasons. Routes already pass `reason` into services and `identity.audit_log.reason`; only `announcementService.cancel` lacks it. UI: `ConfirmDialog` default `MIN_REASON` goes to 10 and the screens that act without a dialog get one.

**Tech Stack:** Next.js App Router (JSX), zod, vitest, shadcn.

**Spec:** `docs/superpowers/specs/2026-11-26-admin-functional-gaps-design.md` §4.1 and §4.5. P9 and P10 get their own plans.

## Global Constraints

- Reason: `z.string().trim().min(10, "Give a reason of at least 10 characters").max(500)`. Error text stays English (admin is English only).
- No migration: reason is stored in the existing `identity.audit_log.reason` column.
- No new dependency. No new list idiom.
- Lint has 42 pre-existing problems; add none. Full test suite takes 5–10 min on local PG.
- Approve / show a blog post: confirm, reason optional. Feedback mark handled / reopen: unchanged.

## Review Focus

1. A reason of 10 spaces must be rejected (trim before length) — pinned in Task 1.
2. An old client still sending a 5–9 char reason gets a 400 with the message above, not a 500 — pinned in Task 1 (schema) since `parseOrThrow` maps zod errors to 400.
3. Announcement `retry` must keep working with no reason — pinned in Task 2.
4. Course metadata saves (`PATCH /api/admin/courses/[id]`) keep the reason optional; only publish and price need it — pinned in Task 1.
5. Existing integration tests that send short reasons (e.g. `"test"`) must be updated, not loosened — Task 1 Step 5.

---

### Task 1: Shared `adminReason` and stricter schemas

**Files:**
- Modify: `lib/validation/premium.js` (add export; use in `adminPublishSchema`, `adminOfferSchema`, `adminOfferDeleteSchema`, `adminPointsAdjustSchema`, `adminRefundSchema`, `adminGrantSchema`, `adminRevokeSchema`)
- Modify: `lib/validation/admin.js:8,94,98` (local `reason` and `auditReason` become `adminReason`; `adminChatReportActionSchema` requires reason for both actions)
- Modify: `lib/validation/blog.js:51-54` (`adminBlogActionSchema`: reason required for `reject`, `hide`, `dismiss`, min 10)
- Create: `__tests__/admin/adminReason.test.js`

**Interfaces:**
- Produces: `export const adminReason` in `@/lib/validation/premium` (zod string schema). Later tasks and P9/P10 use it for every new sensitive action.

- [ ] **Step 1: Write the failing test** `__tests__/admin/adminReason.test.js`

```js
import { describe, expect, it } from "vitest";
import { adminReason, adminPublishSchema, adminOfferDeleteSchema, adminPointsAdjustSchema, adminGrantSchema, adminRefundSchema, adminCoursePatchSchema } from "@/lib/validation/premium";
import { adminCatalogDeleteSchema, adminChatReportActionSchema, adminStructureChangeSchema } from "@/lib/validation/admin";
import { adminBlogActionSchema } from "@/lib/validation/blog";

const ok = "duplicate of an earlier post";
describe("adminReason", () => {
    it("rejects blank, padded and short reasons", () => {
        expect(adminReason.safeParse("          ").success).toBe(false);
        expect(adminReason.safeParse("  short  ").success).toBe(false);
        expect(adminReason.safeParse("x".repeat(501)).success).toBe(false);
        expect(adminReason.safeParse(ok).success).toBe(true);
    });
    it("is required on publish, price removal, points, grant, refund, catalog and structure", () => {
        expect(adminPublishSchema.safeParse({ status: "published" }).success).toBe(false);
        expect(adminOfferDeleteSchema.safeParse({ priceType: "points", reason: "short" }).success).toBe(false);
        expect(adminRefundSchema.safeParse({ reason: "12345" }).success).toBe(false);
        expect(adminCatalogDeleteSchema.safeParse({ reason: "12345" }).success).toBe(false);
        // Each schema's other fields: fill with a valid value read from the schema file.
    });
    it("keeps course metadata saves reason-optional", () => {
        // adminCoursePatchSchema with a valid metadata field and no reason parses.
    });
    it("needs a reason to dismiss a chat report or a blog report, not to approve a post", () => {
        expect(adminChatReportActionSchema.safeParse({ action: "dismiss" }).success).toBe(false);
        expect(adminBlogActionSchema.safeParse({ action: "dismiss" }).success).toBe(false);
        expect(adminBlogActionSchema.safeParse({ action: "approve" }).success).toBe(true);
        expect(adminBlogActionSchema.safeParse({ action: "reject", reason: ok }).success).toBe(true);
    });
});
```

Fill the two commented cases with concrete `expect(...).toBe(...)` lines using each schema's real field names (`adminPointsAdjustSchema`, `adminGrantSchema`, `adminStructureChangeSchema`, `adminOfferSchema`, `adminCoursePatchSchema`).

- [ ] **Step 2: Run it, expect FAIL** (`adminReason` is not exported)

Run: `npx vitest run __tests__/admin/adminReason.test.js`

- [ ] **Step 3: Implement**
  - `premium.js`: `export const adminReason = z.string().trim().min(10, "Give a reason of at least 10 characters").max(500);` and use it, **required**, in the seven schemas listed above. Leave `adminCoursePatchSchema.reason` optional but switch it to `adminReason.optional()`.
  - `admin.js`: replace local `reason` and `auditReason` with the import; `adminStructureChangeSchema.reason` uses it too; `adminChatReportActionSchema` = `z.object({ action: z.enum(["hide","dismiss"]), reason: adminReason }).strict()` (drop the refine).
  - `blog.js`: `adminBlogActionSchema` reason `adminReason.optional()` with refine on `["reject","hide","dismiss"]`, message `"Give a reason of at least 10 characters"`. Keep the learner-facing `reason` (appeal / report, 5 chars) unchanged.

- [ ] **Step 4: Run it, expect PASS**

Run: `npx vitest run __tests__/admin/adminReason.test.js`

- [ ] **Step 5: Fix callers and tests that send short or missing reasons**

Run: `rg -n "reason: \"[^\"]{0,9}\"" __tests__ components/admin` and `rg -n "dismiss" __tests__/admin __tests__/blog`. Lengthen each such reason to ≥ 10 chars; add a reason where a test dismisses without one. Then `npx vitest run __tests__/admin __tests__/blog` → all pass (DB tests skip without `DATABASE_URL`).

- [ ] **Step 6: Commit** `feat(admin): one 10-character reason rule for sensitive admin actions`

---

### Task 2: Reason on announcement cancel and retract

**Files:**
- Modify: `lib/validation/admin.js:156-159` (`adminAnnouncementActionSchema`)
- Modify: `app/api/admin/announcements/[id]/route.js:19-22`
- Modify: `services/announcement.service.js:202` (`cancel`)
- Test: `__tests__/admin/adminReason.test.js` (add cases)

**Interfaces:**
- Consumes: `adminReason` (Task 1).
- Produces: `announcementService.cancel({ actor, id, reason, ip })` writes `reason` to its audit row.

- [ ] **Step 1: Add failing cases**: `{ action: "cancel" }` and `{ action: "retract" }` fail; `{ action: "retry" }` passes; `{ action: "cancel", reason: ok }` passes.
- [ ] **Step 2: Run, expect FAIL.** `npx vitest run __tests__/admin/adminReason.test.js`
- [ ] **Step 3: Implement**: schema `reason: adminReason.optional()` + refine requiring it unless `action === "retry"`; route passes `input.reason` to both `cancel` and `retract` (drop `|| null`); `cancel` adds `reason` to its `adminDb.audit` call.
- [ ] **Step 4: Run, expect PASS**; also `npx vitest run __tests__/notifications`.
- [ ] **Step 5: Commit** `feat(admin): announcement cancel and retract need a reason`

---

### Task 3: `ConfirmDialog` defaults to 10 and the screens that skipped it

**Files:**
- Modify: `components/admin/confirmDialog.jsx:18` (`MIN_REASON = 10`)
- Modify: remove now-redundant `minReason={10}` props (`rg -n "minReason=\{10\}" components/admin`)
- Modify: `components/admin/accessAdmin.jsx` — points adjust and EXP adjust (≈ lines 182–205) and grant go through `ConfirmDialog` with `reasonLabel`; the inline reason inputs move into the dialog. Revoke already uses it (line 298).
- Modify: `components/admin/courseAdmin.jsx:239-253` — every publish-status change (not only archive) and both `savePrice` calls and offer removal open `ConfirmDialog` with `reasonLabel="Reason"`; send `reason` in the request body.
- Modify: `components/admin/announcements/announcementsPage.jsx:150-172` — cancel dialog gets `reasonLabel`; send `reason`.
- Modify: `components/admin/blog/blogQueue.jsx:261,305-312` — dismiss dialog gets `reasonLabel`; approve and show go through a `ConfirmDialog` without a reason field.
- Modify: `components/admin/chat/chatReports.jsx:133` — `reasonLabel="Reason"` for both actions.
- Test: extend `__tests__/admin/chatReports.test.jsx` if it asserts the dismiss flow; otherwise browser check in Task 5.

**Interfaces:**
- Consumes: the API contracts from Tasks 1–2 (every listed action sends `reason`).

- [ ] **Step 1: Make the edits above.** Follow the existing `ConfirmDialog` usage in `components/admin/users/userDetail.jsx` (title, description, `confirmLabel`, `reasonLabel`, `onConfirm(reason)`).
- [ ] **Step 2: Run** `npx vitest run __tests__/admin` → PASS; `npx eslint components/admin` → no new problems.
- [ ] **Step 3: Commit** `feat(admin): confirm with a reason before points, access, publishing, prices and moderation`

---

### Task 4: Time zone setting open to every admin

**Files:**
- Modify: `lib/adminPermissions.js:26` — Settings footer item `permission: ["platform.settings", "admin.read"]`.
- Modify: `app/admin/settings/page.jsx` — redirect to `/admin/settings/timezone` when `!(await adminCan("platform.settings"))`, else `/admin/settings/general`.
- Modify: `app/admin/settings/[section]/page.jsx:15` — `section === "timezone"` needs only `admin.read`; other sections keep `platform.settings`.
- Modify: `components/admin/settings/settingsPage.jsx` — accept `canPlatform` prop from the page; hide other sections from the section list when false.
- Test: `__tests__/admin/adminAccess.test.js` (add case if it covers settings pages; else browser check).

- [ ] **Step 1: Make the edits.**
- [ ] **Step 2: Run** `npx vitest run __tests__/admin` → PASS.
- [ ] **Step 3: Commit** `fix(admin): every admin can set their own time zone`

Note: spec §4.1.5 (Challenges page gate) needs no change: the nav item and the layout both require `admin.read`, and each challenge API checks its own permission.

---

### Task 5: Docs, full checks, browser pass

**Files:**
- Modify: `docs/admin-panel-plan.md` §0 — ⌘K moved from "Chưa làm" to done; list screens built after 2026-11-01 (Announcements, Blog moderation, Chat reports, Feedback inbox and comments, Ratings, Translations, Content KPI / EXP audit, Time zone); add a line: "P8–P11: `docs/superpowers/specs/2026-11-26-admin-functional-gaps-design.md`".

- [ ] **Step 1: Edit the doc.**
- [ ] **Step 2: Run** `npm test` (background, 5–10 min) → all pass; `npm run lint` → 42 problems, no more.
- [ ] **Step 3: Browser check** (dev server via preview): on Access, Courses, Announcements, Blog, Chat reports, confirm each action opens a dialog, the confirm button stays disabled under 10 characters, and the audit page shows the reason on the new row.
- [ ] **Step 4: Commit** `docs(admin): status after P8`
