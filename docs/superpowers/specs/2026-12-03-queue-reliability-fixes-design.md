# Sửa 4 rủi ro hàng đợi chấm bài, cron blog và khóa Redis

Ngày 03/12/2026. Thay đổi nhỏ, bốn mục độc lập, một plan.

## Vì sao

Rà soát sau đợt khôi phục Inngest Production (`docs/superpowers/plans/2026-12-02-inngest-production-recovery.md`) chỉ ra bốn rủi ro. Đọc lại code xác nhận cả bốn, với mức độ như sau.

| # | Rủi ro | Kết luận sau khi đọc code | Mức |
|---|---|---|---|
| 1 | Job hết hạn trước khi được gửi lại | Nhánh gửi lại của sweeper không bao giờ cứu được run: sweeper chạy mỗi giờ, run sống 45/180 giây, và điều kiện `published_at < now() - 5 phút` không khớp với row còn hạn. Khi `inngest.send` lỗi, học viên chờ hết deadline rồi mới thấy `Grading did not start in time`. | P1 |
| 2 | Cron `blog-scheduled-publish` mỗi phút | 1.440 lượt/ngày, mỗi lượt mở một transaction, giữ Neon compute thức. Trái với ghi chú trong `jobs/sweeper.js` (mọi cron chạy đúng giờ để Neon ngủ). | P1 chi phí |
| 3 | `stalled` nhận nhầm sandbox đang bận | `admitCodeRun` không xét job đang chạy. Thêm: sandbox không có run hoàn tất trong 10 phút thì `since_last_done_sec = 1e9`, một row chờ quá 60 giây là đủ để từ chối. | P2 |
| 4 | Race khi nhả khóa Redis | `GET` rồi `DEL` không nguyên tử. Chỉ `leaseSlot` dùng khóa, TTL = ngân sách job + 30 giây, khóa trong VM vẫn chặn. Hẹp nhưng sửa rẻ. | P3 |

## Mục tiêu

- Lỗi publish được báo cho học viên ngay, không tính lượt.
- Bài hẹn giờ vẫn đăng đúng phút mà không cần cron mỗi phút.
- Một loạt Submit dài không làm app trả 503 `stalled`.
- Nhả khóa không xóa được khóa của worker khác.

Không làm: đổi deadline 45/180 giây, đổi lịch sweeper, chấm inline khi Inngest lỗi, thêm panel Grafana, đổi schema DB.

Thất bại dù chạy đúng kỹ thuật: thêm bất kỳ truy vấn DB định kỳ nào dày hơn mỗi giờ.

## Ràng buộc

- Working tree đang có thay đổi chưa commit ở `services/challenge.service.js`, `db/codeRun.db.js`, `lib/challenges/vercelRunner.js`, `lib/challenges/codeRunner.js` (dual-sandbox). Sửa trên nền đó, không revert.
- `inngest@4.26.2`: `inngest.send` đã tự retry 5 lần, backoff 100 ms nhân đôi (khoảng 1,5 đến 2 giây), cùng payload và event ID (`node_modules/inngest/components/Inngest.js:575-654`). Không viết thêm vòng retry.
- `step.sleepUntil` có giới hạn theo gói Inngest (Free: 7 ngày). Lịch blog cho phép tới 365 ngày.

## Hướng đã cân nhắc

**Mục 1.**
- A (chọn): dựa vào retry có sẵn của SDK; vẫn lỗi thì kết thúc run `failed` và trả 503 ngay. Xóa nhánh gửi lại chết trong sweeper.
- B: chấm inline trong request khi publish lỗi. Loại: bỏ qua giới hạn concurrency của Inngest đúng lúc hệ thống đang có sự cố, và Submit có thể chạy tới 120 giây trong một server action.
- C: sweeper chạy dày hơn. Loại: vi phạm ràng buộc Neon.

**Mục 2.**
- A (chọn): event `blog/post.scheduled` kèm thời điểm, function `sleepUntil` rồi gọi `publishDue`. Cùng mẫu với `jobs/announcement.js`. Cron giữ lại nhưng chạy mỗi giờ tại phút 0 làm lưới an toàn.
- B: chỉ đổi cron sang mỗi giờ. Loại: bài đăng trễ tới 60 phút.
- C: cron 5 phút. Loại: Neon vẫn không ngủ được.

**Mục 3.**
- A (chọn): chỉ coi là treo khi không có run `running` nào bắt đầu trong 150 giây gần nhất (`RUNNING_GRACE_SEC`, bằng một job dài nhất + 30 giây).
- B: nâng ngưỡng 60 giây lên 150 giây. Loại: vẫn nhận nhầm với các job nối tiếp nhau, và chậm phát hiện treo thật khi không có gì đang chạy.

**Mục 4.** Một cách hợp lý: Lua so token rồi xóa, theo mẫu `eval` đã có ở `slidingWindow` cho cả ioredis và Upstash.

## Thiết kế

### 1. Publish lỗi thì báo ngay

`services/challenge.service.js`:
- `publishCodeRun` thành method `challengeService.publishCodeRun` (để test gọi được). `inngest.send` lỗi (sau retry của SDK) hoặc không trả `ids[0]` thì log, gọi `codeRunDb.finish({ status: "failed", error })` rồi ném `ApiError` 503 `expose: true`, `retryAfter: 10`, thông điệp "The grading queue is not reachable right now. Try again in a moment; no attempt was used." `markPublished` tách khỏi nhánh này: nó lỗi thì chỉ log, vì event đã đi.
- `queueCodeRun` gọi method đó; lỗi 503 đi thẳng ra action.
- `sweepCodeRuns` chỉ còn `expireAll`, trả `{ expired }`. Xóa `codeRunDb.listUnpublished`. Cập nhật comment đầu `jobs/sweeper.js` và dòng tương ứng trong `docs/query-audit.md`.
- `executeCodeRun`: sau `start`, nếu `started_at - queued_at` vượt 30 giây thì `console.warn("[code-run] slow start", { runId, sandbox, kind, waitSec })`. Đây là tín hiệu cho trường hợp event đã được nhận nhưng worker khởi động chậm.

Giữ cột `published_at` và `markPublished` để chẩn đoán theo runbook 02/12.

### 2. Blog đăng theo event

- `jobs/crons.js`: `blogScheduledPublish` có hai trigger, `{ cron: "0 * * * *" }` và `{ event: "blog/post.scheduled" }`. Nếu `event.data.at` còn ở tương lai thì `step.sleepUntil("wait-until-due", at)` trước vòng `publishDue`. Giữ `concurrency: 1`.
- Hàm mới `scheduleBlogPublish(at)` trong file mới `lib/blog/publishEvent.js` (để `adminBlog.service.js` không phải import `blog.service.js`, và test không cần DB): bỏ qua khi `!inngestEnabled()` hoặc `at` xa hơn 7 ngày; còn lại `inngest.send({ name: "blog/post.scheduled", data: { at } })`, lỗi thì log. Không đặt event ID, để đổi lịch tạo event mới.
- Gọi sau transaction ở hai nơi bài chuyển sang `scheduled`: `finishWrite` trong `blog.service.js` (khi `result.status === "scheduled"` và có `scheduledAt`), và `adminBlogService.act` khi `to === "scheduled"`.
- Hủy hoặc đổi lịch không cần hủy event: `publishDue` đọc DB, event cũ chạy rỗng.

Giới hạn đã biết: bài hẹn xa hơn 7 ngày, hoặc event bị mất, đăng trễ tối đa 60 phút nhờ cron giờ.

### 3. Stalled xét job đang chạy

- `codeRunDb.load`: CTE `active` thêm `COUNT(*) FILTER (WHERE status = 'running' AND started_at > now() - make_interval(secs => RUNNING_GRACE_SEC) AND ($1::text IS NULL OR sandbox = $1))::int AS running_fresh`.
- `admitCodeRun`: điều kiện treo thành `oldest_wait_sec > 60 && since_last_done_sec > 60 && running_fresh === 0`.

Treo thật khi đang có job chạy sẽ được phát hiện sau tối đa 150 giây thay vì 60 giây.

### 4. Nhả khóa nguyên tử

`lib/cache.js`, hàm trả về từ `acquireLock`: `eval` script `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) end return 0`, gọi theo đúng hai dạng tham số như `slidingWindow`. Nhánh fallback bộ nhớ giữ so sánh rồi xóa (một tiến trình, không có race).

## Kiểm thử

- Mục 1: test đơn vị với `inngest.send` bị mock ném lỗi: run kết thúc `failed`, action nhận 503, slot một-run-đang-chạy của học viên được nhả. Sửa test sweeper hiện có nếu nó dựa vào `republished`.
- Mục 2: test function với event có `at` tương lai gọi `sleepUntil`; `scheduleBlogPublish` bỏ qua mốc xa hơn 7 ngày; test tích hợp `publishDue` hiện có giữ nguyên.
- Mục 3: test tích hợp trong `__tests__/learning/codeRun.integration.test.js`: 4 run `running` mới bắt đầu + 1 Submit chờ 90 giây thì `running_fresh = 4` và không bị từ chối; cùng tình huống với `started_at` cũ hơn 150 giây thì bị từ chối `stalled`.
- Mục 4: test với client giả: token khác thì khóa còn nguyên; token đúng thì xóa; một lệnh `eval` duy nhất.

## Để người thực hiện quyết

- Vị trí file test mới cho mục 1, 2, 4 theo quy ước thư mục `__tests__` hiện có.
- Cách mock `inngest` theo các test đang có trong repo.
