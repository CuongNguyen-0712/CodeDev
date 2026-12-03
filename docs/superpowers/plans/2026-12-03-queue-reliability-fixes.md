# Queue Reliability Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sửa bốn rủi ro: publish code run lỗi mà học viên phải chờ hết deadline, cron blog mỗi phút, admission `stalled` nhận nhầm sandbox bận, và nhả khóa Redis không nguyên tử.

**Architecture:** Bốn thay đổi độc lập, mỗi thay đổi một task và một commit. Không đổi schema DB. Blog chuyển từ polling sang event hẹn giờ theo mẫu `jobs/announcement.js`, giữ cron giờ làm lưới an toàn.

**Tech Stack:** Next.js, PostgreSQL (Neon), Inngest 4.26.2, Redis (ioredis hoặc Upstash REST), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-queue-reliability-fixes-design.md`

## Global Constraints

- Working tree có thay đổi chưa commit ở `services/challenge.service.js`, `db/codeRun.db.js`, `lib/challenges/vercelRunner.js`, `lib/challenges/codeRunner.js`. Sửa trên nền đó. Không revert, không `git stash`, không `git checkout --` các file này. Khi commit chỉ `git add -p` phần của task; nếu không tách được, dừng và hỏi.
- Không thêm truy vấn DB định kỳ nào dày hơn mỗi giờ.
- Không viết vòng retry quanh `inngest.send`: SDK đã retry 5 lần (`node_modules/inngest/components/Inngest.js:575-654`).
- Không đổi `RUN_DEADLINE_SEC` (45/180), lịch sweeper, schema DB.
- Thông điệp cho học viên bằng tiếng Anh, luôn kết bằng "no attempt was used." như các thông điệp hiện có.
- Test tích hợp cần `DATABASE_URL`; cả suite mất 5 đến 10 phút, nên mỗi task chỉ chạy file test của mình. `npm run lint` có 42 lỗi sẵn có; chỉ cần không thêm lỗi mới.

## Review Focus

1. `inngest.send` thành công nhưng `markPublished` lỗi DB: run không được bị đánh `failed` (Task 3, test thứ hai).
2. Sandbox yên lặng hơn 10 phút (`since_last_done_sec = 1e9`) với job đang chạy: không bị từ chối (Task 2, test thứ nhất không tạo run `completed` nào).
3. Bài hẹn xa hơn 7 ngày: không gửi event, cron giờ vẫn đăng (Task 4, test `skips beyond 7 days`).
4. Event blog đến sau khi lịch đã bị hủy: function chạy rỗng, không lỗi (Task 4, test `published: 0`).
5. Redis sập lúc nhả khóa: hàm release không ném lỗi (Task 1, test fallback).

---

### Task 1: Nhả khóa Redis nguyên tử

**Files:**
- Modify: `lib/cache.js:492-501`
- Test: `__tests__/setup/redisLock.test.js` (tạo mới)

**Interfaces:**
- Produces: `redis.acquireLock(key, ttlSeconds)` giữ nguyên chữ ký; hàm release trả về giờ chạy một lệnh `eval`.

- [ ] **Step 1: Viết test lỗi**

Lấy `redis` từ `@/lib/cache`. `vi.spyOn(redis, "set").mockResolvedValue("OK")`. `vi.spyOn(redis, "exec").mockImplementation((command) => command(client))` với `client = { eval: vi.fn(async () => 1) }`. Ba test:

```js
it("releases with one compare-and-delete eval (ioredis)", async () => {
    redis.clientType = "ioredis";
    const release = await redis.acquireLock("k", 10);
    await release();
    expect(client.eval).toHaveBeenCalledTimes(1);
    const [script, numKeys, key, token] = client.eval.mock.calls[0];
    expect(script).toContain('redis.call("get", KEYS[1]) == ARGV[1]');
    expect([numKeys, key]).toEqual([1, "k"]);
    expect(token).toBe(redis.set.mock.calls[0][1]);
});
it("uses the Upstash argument shape", async () => {
    redis.clientType = "upstash";
    await (await redis.acquireLock("k", 10))();
    expect(client.eval.mock.calls[0].slice(1)).toEqual([["k"], [redis.set.mock.calls[0][1]]]);
});
it("release does not throw when Redis is down", async () => {
    redis.exec.mockImplementation((_command, fallback) => fallback());
    await expect((await redis.acquireLock("k", 10))()).resolves.not.toThrow();
});
```

- [ ] **Step 2: Chạy, xác nhận lỗi**

Run: `npx vitest run __tests__/setup/redisLock.test.js`
Expected: FAIL, `client.eval` gọi 0 lần.

- [ ] **Step 3: Sửa hàm release trong `acquireLock`**

Hằng `RELEASE_LOCK_LUA` cạnh `SLIDING_WINDOW_LUA`:

```lua
if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) end
return 0
```

Release gọi `this.exec(...)` với hai dạng tham số giống `slidingWindow` (`lib/cache.js:562-566`). Fallback bộ nhớ: nếu `this.memory.get(key) === token` thì xóa key khỏi memory store.

- [ ] **Step 4: Chạy lại**

Run: `npx vitest run __tests__/setup/redisLock.test.js`
Expected: PASS, 3 test.

- [ ] **Step 5: Commit**

```bash
git add lib/cache.js __tests__/setup/redisLock.test.js
git commit -m "fix(cache): release locks with an atomic compare-and-delete"
```

---

### Task 2: `stalled` xét job đang chạy

**Files:**
- Modify: `db/codeRun.db.js` (hàm `load`, CTE `active`)
- Modify: `services/challenge.service.js:352` (`admitCodeRun`)
- Test: `__tests__/learning/codeRun.integration.test.js`

**Interfaces:**
- Produces: `codeRunDb.load(sandbox)` trả thêm `running_fresh: number` = số run `running` của sandbox đó có `started_at > now() - 150 giây` (`RUNNING_GRACE_SEC`).
- Produces: hàm thuần `isStalled(load): boolean` export từ `lib/challenges/limits.js`, đúng khi `load.oldest_wait_sec > 60 && Number(load.since_last_done_sec) > 60 && Number(load.running_fresh) === 0`.

- [ ] **Step 1: Viết test lỗi**

Thêm vào `codeRun.integration.test.js`, dùng sandbox riêng `TAG + "-busy"` (không tạo run `completed` nào ở sandbox này):

```js
it("does not call a busy sandbox stalled while jobs are running", async () => {
    const { isStalled } = await import("@/lib/challenges/limits");
    const sandbox = TAG + "-busy";
    const running = [];
    for (let i = 0; i < 4; i++) {
        const id = await newRun(await makeUser(`busy${i}`), { runType: "submit", deadlineSec: 180, sandbox });
        await codeRunDb.start({ publicId: id });
        running.push(id);
    }
    const waiting = await newRun(await makeUser("waiting"), { runType: "submit", deadlineSec: 180, sandbox });
    await sql(`UPDATE challenge.code_runs SET queued_at = now() - interval '90 seconds' WHERE public_id = $1`, [waiting]);

    let load = await codeRunDb.load(sandbox);
    expect(load.running_fresh).toBe(4);
    expect(load.oldest_wait_sec).toBeGreaterThan(60);
    expect(isStalled(load)).toBe(false);

    await sql(`UPDATE challenge.code_runs SET started_at = now() - interval '200 seconds' WHERE public_id = ANY($1)`, [running]);
    load = await codeRunDb.load(sandbox);
    expect(load.running_fresh).toBe(0);
    expect(isStalled(load)).toBe(true);

    for (const id of [...running, waiting]) await codeRunDb.finish({ publicId: id, status: "cancelled" });
});
```

- [ ] **Step 2: Chạy, xác nhận lỗi**

Run: `npx vitest run __tests__/learning/codeRun.integration.test.js -t "busy sandbox"`
Expected: FAIL, `isStalled` không tồn tại.

- [ ] **Step 3: Thêm `running_fresh` vào `codeRunDb.load`**

Trong CTE `active`, thêm cột `COUNT(*) FILTER (WHERE status = 'running' AND started_at > now() - make_interval(secs => ${RUNNING_GRACE_SEC}) AND ($1::text IS NULL OR sandbox = $1))::int AS running_fresh` và đưa `active.running_fresh` vào SELECT cuối.

- [ ] **Step 4: Thêm `isStalled` vào `lib/challenges/limits.js` và dùng trong `admitCodeRun`**

`admitCodeRun` thay điều kiện ở dòng 352 bằng `isStalled(load)`. Log và thông điệp 503 giữ nguyên. Sửa JSDoc của `admitCodeRun` và của `load` cho khớp: treo = có run chờ, không run nào hoàn tất gần đây, và không run nào đang chạy.

- [ ] **Step 5: Chạy lại cả file**

Run: `npx vitest run __tests__/learning/codeRun.integration.test.js`
Expected: PASS toàn bộ.

- [ ] **Step 6: Commit**

```bash
git add -p db/codeRun.db.js services/challenge.service.js
git add lib/challenges/limits.js __tests__/learning/codeRun.integration.test.js
git commit -m "fix(code-run): a sandbox with running jobs is busy, not stalled"
```

---

### Task 3: Publish lỗi thì báo ngay, bỏ nhánh gửi lại chết

**Files:**
- Modify: `services/challenge.service.js` (`publishCodeRun` dòng 358-370, `queueCodeRun` dòng 743, `executeCodeRun` dòng 764, `sweepCodeRuns` dòng 907-924)
- Modify: `db/codeRun.db.js` (xóa `listUnpublished`)
- Modify: `jobs/sweeper.js` (comment đầu file), `docs/query-audit.md:252` (xóa dòng `listUnpublished`)
- Test: `__tests__/learning/codeRun.integration.test.js`

**Interfaces:**
- Produces: `challengeService.publishCodeRun({ publicId, userPublicId, challengeId, kind, sandbox }): Promise<void>`. Gửi lỗi hoặc không có `ids[0]`: kết thúc run `failed` với `error` là thông điệp dưới, rồi ném `ApiError` 503 `{ expose: true, retryAfter: 10 }`.
- Thông điệp cố định: `The grading queue is not reachable right now. Try again in a moment; no attempt was used.`
- Produces: `challengeService.sweepCodeRuns(): Promise<{ expired: number }>`.

- [ ] **Step 1: Viết test lỗi**

Đầu file thêm `vi` vào import từ `vitest`. Trong `beforeAll` lấy `({ inngest } = await import("@/lib/inngest"))`.

```js
it("fails a run at once when its event cannot be sent, and frees the learner", async () => {
    const user = await makeUser("nopublish");
    const runId = await newRun(user);
    const send = vi.spyOn(inngest, "send").mockRejectedValue(new Error("inngest down"));
    await expect(challengeService.publishCodeRun({ publicId: runId, userPublicId: user.publicId, challengeId, kind: "manual", sandbox: "docker" }))
        .rejects.toMatchObject({ status: 503, retryAfter: 10 });
    send.mockRestore();
    expect(await challengeService.getCodeRun({ userId: user.publicId, runId }))
        .toMatchObject({ status: "failed", error: { status: 503, message: expect.stringContaining("no attempt was used") } });
    await expect(newRun(user)).resolves.toMatch(/^run_/);
});

it("keeps the run queued when the event went out but published_at could not be written", async () => {
    const user = await makeUser("published");
    const runId = await newRun(user);
    const send = vi.spyOn(inngest, "send").mockResolvedValue({ ids: ["evt_1"] });
    const mark = vi.spyOn(codeRunDb, "markPublished").mockRejectedValue(new Error("db blip"));
    await expect(challengeService.publishCodeRun({ publicId: runId, userPublicId: user.publicId, challengeId, kind: "manual", sandbox: "docker" })).resolves.toBeUndefined();
    send.mockRestore(); mark.mockRestore();
    expect((await codeRunDb.get({ publicId: runId })).status).toBe("queued");
    await codeRunDb.finish({ publicId: runId, status: "cancelled" });
});
```

Kiểm tra `ApiError` để biết `retryAfter` nằm ở đâu trên object lỗi (`lib/error/apiError.js`); nếu không phải thuộc tính trực tiếp thì sửa matcher cho đúng, giữ giá trị 10.

Trong test sweeper hiện có (dòng 171-172) không cần sửa: nó chỉ đọc `swept.expired`.

- [ ] **Step 2: Chạy, xác nhận lỗi**

Run: `npx vitest run __tests__/learning/codeRun.integration.test.js -t "event"`
Expected: FAIL, `challengeService.publishCodeRun is not a function`.

- [ ] **Step 3: Chuyển `publishCodeRun` thành method của `challengeService`**

Hai `try` riêng: một cho `inngest.send` (kiểm tra `result.ids?.[0]`, như `announcement.service.js:97-103`), một cho `markPublished` (chỉ `console.error`). Lỗi gửi: `console.error("[code-run] publish failed:", publicId, error?.message)`, `codeRunDb.finish({ publicId, status: "failed", error: <thông điệp> })`, ném 503. `queueCodeRun` gọi `challengeService.publishCodeRun(...)` thay cho hàm cũ.

- [ ] **Step 4: Rút gọn `sweepCodeRuns` và xóa `listUnpublished`**

`sweepCodeRuns` trả `{ expired: await codeRunDb.expireAll() }`. Xóa `codeRunDb.listUnpublished`. Bỏ import `codeRunsViaInngest` nếu không còn chỗ dùng trong file (vẫn còn ở `queueCodeRun`, nên giữ). Sửa JSDoc của `sweepCodeRuns`, dòng 12 trong comment đầu `jobs/sweeper.js` (bỏ "queued runs"), và xóa dòng `listUnpublished` trong `docs/query-audit.md`.

- [ ] **Step 5: Thêm cảnh báo khởi động chậm trong `executeCodeRun`**

Ngay sau `codeRunDb.start` trả về `run`: tính `waitSec` từ `run.started_at - run.queued_at`; nếu lớn hơn 30 thì `console.warn("[code-run] slow start", { runId, sandbox: run.sandbox, kind: runKind(run), waitSec })`.

- [ ] **Step 6: Chạy lại cả file và tìm tham chiếu sót**

Run: `npx vitest run __tests__/learning/codeRun.integration.test.js`
Expected: PASS toàn bộ.

Run: `git grep -n "listUnpublished\|republished" -- . ":!docs/superpowers"`
Expected: không có kết quả.

- [ ] **Step 7: Commit**

```bash
git add -p services/challenge.service.js db/codeRun.db.js
git add jobs/sweeper.js docs/query-audit.md __tests__/learning/codeRun.integration.test.js
git commit -m "fix(code-run): fail a run at once when its event cannot be sent"
```

---

### Task 4: Blog đăng theo event, cron về mỗi giờ

**Files:**
- Create: `lib/blog/publishEvent.js`
- Modify: `jobs/crons.js:67-79`
- Modify: `services/blog.service.js:97-104` (`finishWrite`)
- Modify: `services/adminBlog.service.js` (trong `act`, sau `adminCountsService.invalidate`)
- Test: `__tests__/blog/scheduledPublishEvent.test.js` (tạo mới)

**Interfaces:**
- Produces: `scheduleBlogPublish(at: Date | string): Promise<void>` từ `lib/blog/publishEvent.js`. Không làm gì khi `!inngestEnabled()` hoặc `at` xa hơn `MAX_SLEEP_MS = 7 * 24 * 60 * 60 * 1000` tính từ bây giờ. Còn lại `inngest.send({ name: "blog/post.scheduled", data: { at: <ISO string> } })`. Không bao giờ ném lỗi: bắt và `console.error("[blog] schedule event not sent", error?.message)`.
- Event: `blog/post.scheduled`, `data.at` là ISO string.

- [ ] **Step 1: Xác minh giới hạn sleep của gói Inngest đang dùng**

Mở trang pricing/limits của Inngest và ghi lại giới hạn `step.sleepUntil` của gói Production hiện tại. Nếu nhỏ hơn 7 ngày, đặt `MAX_SLEEP_MS` bằng giới hạn đó trừ 1 giờ và sửa con số trong test Step 2. Nếu không xác minh được, giữ 7 ngày và ghi rõ trong mô tả commit.

- [ ] **Step 2: Viết test lỗi**

Mock theo `__tests__/chat/chatJobs.test.js:12-15` (`inngestEnabled` điều khiển bằng biến `enabled`, `inngest.send` là `vi.fn`). Mock `@/services/blog.service` với `publishDue = vi.fn(async () => ({ published: 0 }))` và các service khác mà `jobs/crons.js` import (theo cách `chatJobs.test.js` làm). `step = { run: vi.fn(async (_n, fn) => fn()), sleepUntil: vi.fn(async () => {}) }`.

```js
const HOUR = 3600_000;
it("sends blog/post.scheduled with the ISO time", async () => {
    const at = new Date(Date.now() + HOUR);
    await scheduleBlogPublish(at);
    expect(send).toHaveBeenCalledWith({ name: "blog/post.scheduled", data: { at: at.toISOString() } });
});
it("skips beyond 7 days", async () => {
    await scheduleBlogPublish(new Date(Date.now() + 8 * 24 * HOUR));
    expect(send).not.toHaveBeenCalled();
});
it("skips when Inngest is off, and never throws when the send fails", async () => {
    enabled = false;
    await scheduleBlogPublish(new Date(Date.now() + HOUR));
    expect(send).not.toHaveBeenCalled();
    enabled = true;
    send.mockRejectedValueOnce(new Error("down"));
    await expect(scheduleBlogPublish(new Date(Date.now() + HOUR))).resolves.toBeUndefined();
});
it("the function runs hourly and on the event", () => {
    expect(blogScheduledPublish.opts.triggers).toEqual([{ cron: "0 * * * *" }, { event: "blog/post.scheduled" }]);
});
it("waits until a future time, then publishes; a stale event publishes nothing", async () => {
    const at = new Date(Date.now() + HOUR).toISOString();
    const out = await blogScheduledPublish.fn({ event: { data: { at } }, step });
    expect(step.sleepUntil).toHaveBeenCalledWith("wait-until-due", at);
    expect(publishDue).toHaveBeenCalledTimes(1);
    expect(out).toEqual({ published: 0 });
});
it("a cron run does not sleep", async () => {
    await blogScheduledPublish.fn({ event: { data: {} }, step });
    expect(step.sleepUntil).not.toHaveBeenCalled();
});
```

Nếu `opts.triggers` không phải đường dẫn đúng trên object function của `inngest@4.26.2`, xem `chatJobs.test.js` đọc cấu hình function thế nào và dùng cách đó.

- [ ] **Step 3: Chạy, xác nhận lỗi**

Run: `npx vitest run __tests__/blog/scheduledPublishEvent.test.js`
Expected: FAIL, không tìm thấy `@/lib/blog/publishEvent`.

- [ ] **Step 4: Viết `lib/blog/publishEvent.js`**

Theo Interfaces ở trên.

- [ ] **Step 5: Sửa `blogScheduledPublish` trong `jobs/crons.js`**

`triggers: [{ cron: "0 * * * *" }, { event: "blog/post.scheduled" }]`. Handler nhận `{ event, step }`; trước vòng lặp: nếu `event.data?.at` còn ở tương lai thì `await step.sleepUntil("wait-until-due", event.data.at)` (giống `jobs/announcement.js:25-26`). Sửa JSDoc: đăng đúng giờ qua event; cron giờ, cùng phút 0 với sweeper để Neon ngủ, bắt những bài bị lỡ event hoặc hẹn xa hơn 7 ngày.

- [ ] **Step 6: Gọi `scheduleBlogPublish` ở hai nơi bài chuyển sang `scheduled`**

- `services/blog.service.js`, `finishWrite`: sau `revalidateAfter(result)`, nếu `result.status === "scheduled" && result.scheduledAt` thì `await scheduleBlogPublish(result.scheduledAt)`.
- `services/adminBlog.service.js`, `act`: sau dòng `if (result.dismissed) return ...`, nếu `result.status === "scheduled"` thì `await scheduleBlogPublish(result.post.scheduled_at)`.

- [ ] **Step 7: Chạy test mới và test blog hiện có**

Run: `npx vitest run __tests__/blog/scheduledPublishEvent.test.js __tests__/blog/blogCommit.integration.test.js`
Expected: PASS toàn bộ.

- [ ] **Step 8: Commit**

```bash
git add lib/blog/publishEvent.js jobs/crons.js services/blog.service.js services/adminBlog.service.js __tests__/blog/scheduledPublishEvent.test.js
git commit -m "perf(blog): publish scheduled posts by event, hourly cron as fallback"
```

---

### Task 5: Kiểm tra cuối và ghi chú triển khai

**Files:**
- Modify: `docs/superpowers/plans/2026-12-02-inngest-production-recovery.md` (thêm một dòng ở mục 3)

- [ ] **Step 1: Lint các file đã sửa**

Run: `npx eslint lib/cache.js lib/blog/publishEvent.js lib/challenges/limits.js db/codeRun.db.js services/challenge.service.js services/blog.service.js services/adminBlog.service.js jobs/crons.js jobs/sweeper.js`
Expected: không có lỗi mới so với baseline.

- [ ] **Step 2: Chạy bốn file test của plan cùng lúc**

Run: `npx vitest run __tests__/setup/redisLock.test.js __tests__/learning/codeRun.integration.test.js __tests__/blog/scheduledPublishEvent.test.js __tests__/blog/blogCommit.integration.test.js`
Expected: PASS toàn bộ.

- [ ] **Step 3: Thêm ghi chú sau deploy vào runbook 02/12**

Thêm vào mục 3 một checkbox: sau deploy phải resync app Inngest để `blog-scheduled-publish` nhận trigger mới (cron `0 * * * *` + event `blog/post.scheduled`); sau 24 giờ kiểm tra số run của function này giảm từ khoảng 1.440 xuống khoảng 24 cộng số bài hẹn giờ, và Active Compute của Neon giảm tương ứng.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/plans/2026-12-02-inngest-production-recovery.md docs/superpowers/specs/2026-12-03-queue-reliability-fixes-design.md docs/superpowers/plans/2026-12-03-queue-reliability-fixes.md
git commit -m "docs: queue reliability fixes, design, plan and post-deploy check"
```
