# Course withdraw rule: allow leaving before any lesson is completed

Date: 2026-12-03. Size: small change.

## Intent

A learner who enrolled in a course and has not completed any lesson must be able to leave it.
Today they cannot: the withdraw fails with the generic "Đã xảy ra lỗi khi rút khỏi khóa học".

## Cause

- `learning_progress_content` (db/functions) sets `learning.register.status` from `enrolled` to
  `in_progress` on the first view of `/learning/:id`, before any lesson is completed.
- `courseDb.postWithdraw` (db/course.db.js) only updates a row with `status = 'enrolled'`.
  Zero rows updated makes `courseService.postWithdraw` throw.
- Both enrol buttons (`StartLearningButton`, `courseItem.jsx`) navigate to `/learning/:id` right
  after enrolling, so almost every enrolment is `in_progress` within seconds.
- The row menu in `components/learning/course.jsx` enables Withdraw on `item.status === 'enrolled'`.
  A stale list can still show `enrolled`, so the learner clicks and the server rejects.
- The server action answers HTTP 200 with `{ success: false }`, so no failed request shows in the
  browser console.

## Goals

- Withdraw is allowed when the learner has completed no lesson of the course
  (`COALESCE(progress, 0) = 0`) and the enrolment is not `completed`.
- Client and server use the same rule, based on `progress`, not on `status`.
- Learners who are already stuck (`in_progress`, 0 lessons done) can withdraw without a data fix.
- The hint under the disabled menu item and the Help FAQ say the real rule.

## Non-goals

- No change to when `status` becomes `in_progress`. Profile and overview statistics read it.
- No change to what a withdraw does: it stays a soft delete (`is_deleted`, `deleted_at`), the
  history rows and the entitlement stay, and enrolling again restores the row.
- No refund or entitlement change for premium courses.
- No database migration.

## Anti-goals

- A learner with one or more completed lessons must not be able to withdraw.
- A completed course must not be withdrawable, including a course whose `progress` is 0 because
  it has no visible lessons.

## Approaches

1. **Gate on completed lessons (picked).** `postWithdraw` matches
   `COALESCE(progress, 0) = 0 AND status <> 'completed'`. No migration, fixes stuck learners,
   and the list row already carries `progress`. Trade-off: a learner who tried a challenge in
   lesson 1 without completing the lesson can still withdraw. Accepted, since nothing is deleted.
2. **Stop setting `in_progress` on page view.** Needs a migration to replace the function and a
   backfill for existing rows, and it changes what "in progress" means in the statistics.
3. **Allow withdraw any time before completion.** A wider rule change than requested.

"Opened a lesson" cannot be the gate: `unlock_first_open_lesson` marks the first lesson
`in_progress` with a `last_seen` on a course page view, so it does not mean the learner opened it.

## Changes

- `db/course.db.js` `postWithdraw`: replace the `status = 'enrolled'` condition and its comment.
- `services/course.service.js` `postWithdraw`: error text names the new rule.
- `components/learning/course.jsx`: `canWithdraw` uses completed lessons and status, same as the
  server.
- `messages/{vi,en}/learning.json` `row.withdrawHint`, and `messages/{vi,en}/help.json`
  `withdraw.a`: say "before you complete a lesson".
- `__tests__/premium/premium.integration.test.js` test 14: an opened course with 0 completed
  lessons withdraws; a course with 1 completed lesson is refused; a completed course is refused.

## Left to the builder

- Exact wording of the two strings, in the existing voice of each file.
- Whether the client rule lives inline or in a small shared helper. Inline is expected.
