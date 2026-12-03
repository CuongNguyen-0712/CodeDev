# Course Withdraw Rule Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A learner can leave a course as long as they have completed no lesson in it.

**Architecture:** The withdraw gate moves from `register.status = 'enrolled'` to `COALESCE(register.progress, 0) = 0 AND status <> 'completed'`, in the one SQL statement that performs the withdraw. The My learning row applies the same rule to the `progress` and `status` it already receives. No migration, no new file.

**Tech Stack:** Next.js server actions, PostgreSQL (`pg`), TanStack Query, next-intl, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-course-withdraw-rule-design.md`

## Global Constraints

- No database migration. `db/functions/*.sql` and `db/schema.sql` are generated: do not edit them.
- `register.status` keeps changing to `in_progress` on the first view of `/learning/:id`. Do not touch `learning_progress_content`.
- A withdraw stays a soft delete (`is_deleted = true`, `deleted_at = now()`). History rows and entitlements stay.
- `learning.register.progress` is nullable (`DEFAULT 0`): always read it through `COALESCE(progress, 0)` in SQL and `?? 0` in JS.
- Server and client use the same rule: zero completed lessons and status not `completed`.
- Copy changes go to both `messages/vi` and `messages/en`.
- The integration test needs `DATABASE_URL` pointing at the local PostgreSQL with migrations applied; without it the suite is skipped, which is not a pass.

## Review Focus

1. Stale list: the row shows a course as withdrawable, the learner completed lesson 1 in another tab. Expected: the server refuses, the row comes back after the refetch. Covered by Task 1 (1 completed lesson is refused).
2. `progress IS NULL` on an old row. Expected: treated as 0, withdraw allowed. Covered by Task 1.
3. A completed course with `progress = 0` (no visible lessons). Expected: refused. Covered by Task 1.
4. Withdraw, then enrol again: the revived row keeps `in_progress`. Expected: still withdrawable while `progress = 0`. Covered by Task 1.
5. `status` is `paused` or `cancelled` with `progress = 0`. Expected: withdrawable; the spec only excludes `completed`. No test: nothing in `db/`, `services/` or `app/api/` writes these statuses to `learning.register` (checked 2026-12-03).
6. A withdrawn row can now be `in_progress` with `last_seen` set. Expected: it appears in no list or count. No new test: every reader of `learning.register` and `learning.user_progress` in `db/*.js` and `db/functions/*.sql` already filters `is_deleted` / `r_deleted` (checked 2026-12-03).

---

### Task 1: Server rule

**Files:**
- Modify: `db/course.db.js:430-431` (`postWithdraw`)
- Modify: `services/course.service.js:204` (`postWithdraw` error text)
- Test: `__tests__/premium/premium.integration.test.js:439-447` (test 14)

**Interfaces:**
- Consumes: nothing.
- Produces: `courseDb.postWithdraw({ userId, courseId })` keeps its signature and return (`pg` result; `rowCount` 1 when withdrawn, 0 when refused). Task 2 mirrors its rule on the client.

- [ ] **Step 1: Rewrite the withdraw assertions of test 14**

Replace lines 439-447 (from the comment `// Opening the course started it...` to the last `expectDbError` of the test) with:

```js
        // Opening the course marks it in_progress, but no lesson is completed: it can still be withdrawn.
        const register = () => one(
            `SELECT status::text, progress, is_deleted FROM learning.register WHERE user_id = $1 AND course_id = $2`,
            [users.stranger.id, courses.free.id]
        );
        const setRegister = (status, progress) => sql(
            `UPDATE learning.register SET status = $3::status_course_enum, progress = $4, is_deleted = false, deleted_at = NULL
             WHERE user_id = $1 AND course_id = $2`,
            [users.stranger.id, courses.free.id, status, progress]
        );
        const withdraw = () => courseDb.postWithdraw({ userId: publicId, courseId: courses.free.publicId });

        expect(await register()).toMatchObject({ status: "in_progress", progress: 0, is_deleted: false });
        expect((await withdraw()).rowCount).toBe(1);
        // Withdrawing closes the lessons again (enrolment is required as well).
        await expectDbError(courseDb.getLearning({ userId: publicId, lessonId: courses.free.lessonId }), "CD403");

        // Enrolling again revives the row as it was; still nothing completed, still withdrawable.
        await courseDb.postRegister({ userId: publicId, courseId: courses.free.publicId });
        expect(await register()).toMatchObject({ status: "in_progress", is_deleted: false });
        expect((await withdraw()).rowCount).toBe(1);

        // A NULL progress (old rows) counts as nothing completed.
        await setRegister("in_progress", null);
        expect((await withdraw()).rowCount).toBe(1);

        // One completed lesson: the course can no longer be withdrawn.
        await setRegister("in_progress", 1);
        expect((await withdraw()).rowCount).toBe(0);

        // A completed course is never withdrawn, even with no lesson counted.
        await setRegister("completed", 0);
        expect((await withdraw()).rowCount).toBe(0);
        expect((await register()).is_deleted).toBe(false);
```

- [ ] **Step 2: Run the test and see it fail**

Run: `npx vitest run __tests__/premium/premium.integration.test.js -t "14."`
Expected: FAIL at the first `withdraw()` assertion, `expected 0 to be 1`. If the output says the suite was skipped, `DATABASE_URL` is not set: fix that first.

- [ ] **Step 3: Change the condition in `courseDb.postWithdraw` (`db/course.db.js`)**

Replace the comment and the `conditions.push` at lines 430-431 with:

```js
        // An active enrolment with no completed lesson can be withdrawn. Not `status`: opening the
        // course page already makes it in_progress (learning_progress_content).
        conditions.push(`COALESCE(progress, 0) = 0`, `status <> 'completed'`, `is_deleted = false`);
```

- [ ] **Step 4: Change the error text in `courseService.postWithdraw` (`services/course.service.js:204`)**

New message: `'A course with a completed lesson cannot be withdrawn'`. Keep `throw new Error(...)` as it is.

- [ ] **Step 5: Run the test and see it pass**

Run: `npx vitest run __tests__/premium/premium.integration.test.js`
Expected: PASS, all 15 scenarios, none skipped.

- [ ] **Step 6: Commit**

```bash
git add db/course.db.js services/course.service.js __tests__/premium/premium.integration.test.js
git commit -m "fix(course): allow withdrawing a course with no completed lesson"
```

### Task 2: My learning row and copy

**Files:**
- Modify: `components/learning/course.jsx:81-82`
- Modify: `messages/vi/learning.json:48`, `messages/en/learning.json:48` (`row.withdrawHint`)
- Modify: `messages/vi/help.json:27`, `messages/en/help.json:27` (`withdraw.a`)

**Interfaces:**
- Consumes: the rule of Task 1. The row's `item` already has `progress` (completed lessons, may be null) and `status`; `completedLessons` is already computed at line 76 as `item.progress ?? 0`.
- Produces: nothing other tasks use.

- [ ] **Step 1: Change `canWithdraw` in `components/learning/course.jsx`**

Replace lines 81-82 with:

```js
    // Same rule as courseDb.postWithdraw: nothing completed yet. Opening the course is not "started".
    const canWithdraw = completedLessons === 0 && item.status !== 'completed'
```

- [ ] **Step 2: Replace the four strings**

| File | Key | New value |
|------|-----|-----------|
| `messages/vi/learning.json` | `row.withdrawHint` | `Chỉ khi bạn chưa hoàn thành bài học nào` |
| `messages/en/learning.json` | `row.withdrawHint` | `Only before you complete a lesson` |
| `messages/vi/help.json` | `withdraw.a` | `Có, miễn là bạn chưa hoàn thành bài học nào. Trong Góc học tập, mở menu thao tác ở dòng của khóa học và chọn Rút khỏi khóa học. Khi đã hoàn thành một bài học, khóa học sẽ ở lại trong danh sách của bạn cùng tiến độ đã lưu.` |
| `messages/en/help.json` | `withdraw.a` | `Yes, as long as you have not completed a lesson in it. In My learning, open the actions menu on the course row and choose Withdraw. Once you complete a lesson, the course stays in your list with your progress saved.` |

- [ ] **Step 3: Run the tests that render these files**

Run: `npx vitest run __tests__/i18n/learning.test.jsx __tests__/i18n`
Expected: PASS. A failure about message keys differing between `vi` and `en` means a key was renamed instead of its value changed.

- [ ] **Step 4: Lint the changed component**

Run: `npx eslint components/learning/course.jsx`
Expected: no new problem in this file (the repo has 42 older lint problems elsewhere).

- [ ] **Step 5: Check it in the browser**

Start the dev server with the preview tool (not a shell command), sign in with a test account, and on `/learning`:
- A row showing "Đang học" with `0/N`: the menu item "Rút khỏi khóa học" is enabled, the withdraw succeeds, the row leaves the list, and the success toast shows.
- A row with `1/N` or more: the item is disabled and shows "Chỉ khi bạn chưa hoàn thành bài học nào".
- A completed row: the item is disabled.

Then run the `ui-consistency:verifying` skill on `components/learning/course.jsx`.

- [ ] **Step 6: Commit**

```bash
git add components/learning/course.jsx messages/vi/learning.json messages/en/learning.json messages/vi/help.json messages/en/help.json
git commit -m "fix(learning): show withdraw for courses with no completed lesson"
```
