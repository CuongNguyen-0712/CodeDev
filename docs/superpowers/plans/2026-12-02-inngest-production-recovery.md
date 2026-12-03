# Khôi phục chấm bài và sync Inngest Production

**Mục tiêu** — Một Run và một Submit từ app tạo event thật, được worker chấm và có kết quả cuối trên UI. Phạm vi thao tác là Vercel `codedevteam/codedev` và môi trường Production của Inngest app `codedev`.

## Bằng chứng trước khi thay đổi

- Ngày 02/12/2026, GET ẩn danh tới https://code-dev-navy.vercel.app/api/inngest trả HTTP 401 JSON với `X-Inngest-Sdk-Handled: true` và matched path đúng. Request đã tới SDK. Cần lần sync có xác thực để kiểm tra signing key.
- Vercel liệt kê cả hai secret `WORKFLOW_INNGEST_EVENT_KEY`, `WORKFLOW_INNGEST_SIGNING_KEY` trong Production. Không thấy `INNGEST_DEV`, `CODE_EXEC_MODE`, `OUTBOX_DELIVERY` trong danh sách đó. Chưa xác minh giá trị key, deployment nào đã nhận chúng, trạng thái Cloud hoặc backlog DB.
- `jobs/index.js` đăng ký 15 function nghiệp vụ trong checkout hiện tại. Lấy commit của deployment làm chuẩn. Ghi chú 7 function trong tài liệu admin thuộc bản cũ.

## 1. Chẩn đoán và khôi phục tạm khi đang có sự cố

- [ ] Ghi domain, deployment ID, commit, thời điểm bắt đầu (UTC), một runId lỗi và sandbox đích. Tra DB, logs và Inngest Events/Runs theo runId. Event thiếu thì kiểm tra publish và event key; event có nhưng không có worker run thì kiểm tra environment, sync và trigger; worker đã vào execute thì kiểm tra slot, sandbox và lỗi step.
- [ ] Nếu học viên đang bị kẹt, đặt `CODE_EXEC_MODE=sync` cho Production và redeploy **cùng commit đang phục vụ**, dùng env mới. Chỉ thêm `OUTBOX_DELIVERY=inline` nếu outbox cũng cần phục hồi. Ghi giá trị cũ của từng switch đã đổi. Tách đợt cứu sự cố khỏi rollout image hoặc routing hai sandbox.
- [ ] Dùng tài khoản test chạy một bài có sample và submit lời giải đúng. Xác minh row mới hoàn tất, điểm và lượt nộp đúng. Inline vẫn cần sandbox, Redis, DB và thời lượng request đủ cho job. `maxDuration=300` của route Inngest chỉ áp dụng cho route đó. Theo dõi timeout/503. Thời gian deploy do Vercel quyết định.
- [ ] Đối soát riêng row đã queued trước thời điểm chuyển. Switch tác động tới request mới. Theo dõi deadline/sweeper và yêu cầu chạy lại khi row cũ kết thúc. Kiểm tra cron trong Cloud độc lập với switch.

## 2. Sync rồi mới mở lại queue

- [ ] Xác nhận secret thuộc cùng environment Inngest Production. Integration có thể tạo tên chuẩn `INNGEST_EVENT_KEY` và `INNGEST_SIGNING_KEY`; logic bật queue của repo đọc `WORKFLOW_INNGEST_EVENT_KEY`. Khi sửa env, redeploy trước khi sync. Giữ giá trị secret trong secret manager/dashboard.
- [ ] Trong Inngest Production → Apps, mở app codedev đang có rồi resync; dùng Sync new app nếu chưa đăng ký. URL thủ công là https://code-dev-navy.vercel.app/api/inngest. Nếu dùng auto-sync, xác minh chính URL deployment mà integration gọi. Nếu URL đó bị Vercel Authentication chặn, cấu hình protection bypass cho integration khi gói hỗ trợ.
- [ ] Ghi nhận lần sync thành công, kiểm tra danh sách function theo commit đang chạy, trigger `code/run.requested`, worker `code-run` và lần cron thực chạy. Khi dùng bản workspace hai sandbox, kiểm tra concurrency 4 theo sandbox và 1 theo user. Nếu sync thất bại, giữ fallback và lưu lỗi cụ thể.
- [ ] Khôi phục đúng giá trị ban đầu của các switch đã đổi và redeploy với env mới. Kiểm tra sync của **deployment cuối**; nếu manual sync, resync sau deploy. Tiếp tục fallback nếu Cloud từ chối deployment mới.

## 3. Nghiệm thu và điều kiện quay lại fallback

- [ ] Qua UI Production, dùng tài khoản test Run và Submit TypeScript, rồi lặp lại với Python. Ghi runId và deployment. Run JavaScript trong browser không kiểm tra hàng đợi. Đối chiếu sandbox theo routing của deployment hiện hành.
- [ ] Với mỗi lời giải hợp lệ, tìm event theo runId, worker Completed với `execute` → `finalize`, UI hiển thị kết quả và DB có finished_at. Với Submit kiểm tra lượt/điểm chỉ ghi một lần. Kiểm tra một lần sweeper theo lịch và một outbox event hợp lệ nếu đã thay switch outbox.
- [ ] Truy vấn dưới đây dùng thông số timestamptz là mốc mở lại queue; chạy lại sau ít nhất 180 giây. Manual có deadline 45 giây và Submit 180 giây theo checkout. Đối chiếu cả run cancelled/timeout/failed vì row hết hạn có thể đã rời queued. Theo dõi backlog cũ riêng.

```sql
SELECT public_id, sandbox, run_type, status, queued_at, started_at, finished_at, deadline_at
FROM challenge.code_runs
WHERE queued_at >= $1::timestamptz
  AND ((status = 'queued' AND deadline_at <= now())
       OR status IN ('cancelled','timeout','failed'))
ORDER BY queued_at DESC;
```

- [ ] Sau deploy bản queue-reliability (02/12 → 03/12): resync app Inngest để `blog-scheduled-publish` nhận trigger mới (cron `0 * * * *` và event `blog/post.scheduled`). Sau 24 giờ, số run của function này phải giảm từ khoảng 1.440 xuống khoảng 24 cộng số bài hẹn giờ; đối chiếu Active Compute của Neon.
- [ ] Nếu run mẫu không bắt đầu trước deadline hoặc lỗi mới tiếp tục tăng, bật lại fallback chấm bài và redeploy cùng commit. Lưu runId, event ID, sync ID, lỗi step và mốc thời gian trước lần sửa tiếp theo.

Tham chiếu trong repo gồm `app/api/inngest/route.js`, `lib/inngest.js`, `jobs/index.js`, `jobs/codeRun.js`, `jobs/sweeper.js` và `services/challenge.service.js`. [Hướng dẫn triển khai Inngest trên Vercel](https://www.inngest.com/docs/durable-execution/deploying-functions/platforms/vercel)
