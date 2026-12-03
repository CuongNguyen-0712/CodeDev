# Kế hoạch triển khai hai sandbox chấm bài

> Khi triển khai, dùng Superpowers executing-plans để thực hiện và nghiệm thu từng nhóm thay đổi.

**Mục tiêu** — Chấm bài Node 24 và Python 3.13 trên hai sandbox có hàng đợi độc lập trong project `codedevteam/codedev`.

**Kiến trúc** — App Next.js lưu sandbox đích trên mỗi code run. Inngest giới hạn concurrency theo tên máy và người học. Redis cấp slot, runner thực thi test, app giữ đáp án và chấm điểm. PostgreSQL cung cấp số liệu để quyết định có nhận thêm job.

**Phạm vi** — Dùng thiết kế hiện tại trong `docs/sandbox.md` và các thay đổi dưới đây. Giữ luồng Run trong browser cho JavaScript và bài config. Giữ các ngôn ngữ khác trên image đa ngôn ngữ của máy mặc định.

## Hiện trạng đã xác minh ngày 02/12/2026

| Sandbox ở iad1 | Tài nguyên | Bằng chứng thực thi | Việc còn lại |
|---|---|---|---|
| sandbox-node | 4 vCPU, 8192 MB | Node v24.11.1 từ codedev-runner:v4, đã chạy JavaScript và C qua run-job | Nghiệm thu Submit qua deployment mới |
| sandbox-py | 4 vCPU, 8192 MB | Python 3.13.1 từ runtime python3.13, đã cài runner và vượt self-test sau stop/resume | Nghiệm thu Run/Submit qua deployment mới |

Hai máy đã dừng và có snapshot. CLI báo snapshot hết hạn sau 30 ngày. Runner cũ `codedev-runner-v4` là đích rollback. Việc provision chưa thay đổi routing production.

## 1. Làm cho sandbox Python có thể tái tạo và chấm bài

- [x] Trong `sandbox/vercel/Dockerfile`, tạo target Python có interpreter 3.13.x được ghim, runner Node, các tiện ích hệ thống, user slot và quyền thư mục tương ứng với image CodeDev. Giữ target mặc định đang được compose và VCR sử dụng.
- [x] Đối chiếu đường dẫn interpreter mà `sandbox/vercel/run-job` thực thi. Máy Python dùng `/opt/codedev/python3`; image cũ tiếp tục dùng `/usr/bin/python3`. Thêm kiểm tra trong `sandbox/vercel/selftest.mjs`: nộp bài in phiên bản interpreter, kiểm tra output 3.13.x và stdin/stdout trên từng slot run01–run04.
- [x] Build linux/amd64, chạy self-test với network none, ghi nhận digest sau khi push VCR. Kiểm thử job hợp lệ, lỗi cú pháp, timeout và giải phóng slot sau timeout.
- [x] Trang bị runner cho máy Python đã tạo bằng quy trình bootstrap có thể chạy lại từ cùng bộ artifact đã kiểm thử, giữ deny-all khi chạy bài. Nếu cần thay sandbox để đổi image, xác nhận riêng trước khi thay máy có cùng tên. Nghiệm thu lại sau một lần stop/resume.

## 2. Giữ đúng image khi tạo lại sandbox

- [x] Trong `lib/challenges/vercelRunner.js`, thêm mapping env đề xuất `CODE_RUNNER_IMAGES` từ tên sandbox cơ sở sang image. Đích mặc định dùng `CODE_RUNNER_IMAGE`. Truyền image đúng vào getOrCreate cả khi worker nhận tên sandbox từ run đã lưu. Báo lỗi cấu hình khi JSON mapping image sai.
- [x] Thêm unit test cho tên mặc định, override Python, tên shard khi pool > 1 và cấu hình cũ chỉ có một image. Xác minh sandbox Python mới trong môi trường test dùng đúng image khi chưa có snapshot.
- [x] Cập nhật `.env.example` và `docs/sandbox.md` với tag Python đã publish. Biến mới chỉ có hiệu lực sau khi triển khai code đọc mapping.

## 3. Tách quyết định nhận job theo sandbox

- [x] Trong `services/challenge.service.js`, tính runId và sandbox đích trước admitCodeRun. Trong `db/codeRun.db.js`, bổ sung truy vấn tải theo sandbox đích cho số run đang hoạt động, tuổi job chờ, thời gian chạy trung bình và lần hoàn tất gần nhất. Giữ trần 200 run toàn hệ thống và cơ chế hết hạn hiện tại.
- [x] Tính sức chứa từng máy bằng sandboxSlots() và deadline của loại run. Dùng tên đã lưu trên row để retry job cũ sau deploy. Kiểm tra query plan trước khi quyết định thêm index.
- [x] Bổ sung case regression vào `__tests__/learning/codeRun.integration.test.js`: backlog Python có thể từ chối thêm Python trong khi Node vẫn nhận job, một người học chỉ có một job hoạt động, lỗi hạ tầng không tiêu lượt. Chạy `npx vitest run __tests__/learning/codeRun.integration.test.js` cùng bộ test hiện có với DB test.

## 4. Chuyển traffic và đo hiệu quả

- [x] Đối chiếu concurrency trong `lib/challenges/codeRunner.js`, `lib/challenges/vercelRunner.js` và `jobs/codeRun.js`. Với provider Vercel, `CODE_RUNNER_VCPUS=4` cấp bốn slot Redis và cấu hình giới hạn Inngest bốn job theo từng tên sandbox. Mỗi user có một job chạy đồng thời. Hai máy có thể thực thi tổng cộng tám job khi tải chia đều. Trước bước 3, admission vẫn ước lượng tải chung với bốn slot.
- [x] Xác nhận chính tả `CODE_RUNNER_CONCURRENCY` (hai chữ R trong CONCURRENCY). Biến này dành cho HTTP runner; Compose truyền nó vào `MAX_CONCURRENCY` của server. Có thể bỏ qua trên Vercel. `CODE_RUNNER_POOL_SIZE=1` giữ nguyên tên của mỗi sandbox.
- [ ] Trong lúc chuẩn bị, giữ routing production hiện hành. Sau khi test grading trên sandbox-node, có thể chuyển riêng máy mặc định trước: dùng block bên dưới với `CODE_RUNNER_SANDBOXES={}`. Python khi đó vẫn chạy bằng interpreter đi kèm image v4; cam kết Python 3.13 bắt đầu sau khi chuyển sang sandbox-py.
- [ ] Kiểm tra Redis dùng chung, Inngest đã đăng ký function code-run, và production dùng chế độ queue. Kiểm tra đáp án ẩn ở phía app, network deny-all và quyền các slot trên hai máy.
- [ ] Giữ nguyên giá trị thật của `REDIS_URL`, `REDIS_TOKEN` nếu dùng Upstash REST, `WORKFLOW_INNGEST_EVENT_KEY` và `WORKFLOW_INNGEST_SIGNING_KEY` trên app. Để `CODE_EXEC_MODE` chưa đặt để dùng queue. Sau redeploy, xác nhận function code-run đã sync concurrency mới.
- [ ] Sau khi runner Python đạt nghiệm thu, áp dụng cấu hình sau vào Vercel Production và redeploy. Thêm CODE_RUNNER_IMAGES cho sandbox-py với digest/tag đã nghiệm thu ở bước 2.

```dotenv
CODE_RUNNER_PROVIDER=vercel
CODE_RUNNER_IMAGE=codedev-runner:v4
CODE_RUNNER_IMAGES={"sandbox-py":"codedev-runner:py313-20261202"}
CODE_RUNNER_SANDBOX=sandbox-node
CODE_RUNNER_SANDBOXES={"python":"sandbox-py"}
CODE_RUNNER_VCPUS=4
CODE_RUNNER_POOL_SIZE=1
```

- [ ] Submit JavaScript và Run/Submit Python; kiểm tra sandbox trên từng row cùng điểm và số lượt. Chạy đồng thời 5 job Python từ 5 tài khoản và 1 Submit JS từ tài khoản thứ sáu; giữ job đủ lâu để quan sát 4 Python chạy, job Python thứ năm chờ và JS vẫn bắt đầu. Thử thêm một ngôn ngữ biên dịch trên máy mặc định.
- [ ] Trong `monitoring/grafana/dashboards/codedev-code-runs.json`, so sánh p95 thời gian chờ, thời gian thực thi, số lỗi 503 và timeout theo máy với baseline trước rollout ở tải tương đương. Tách thời gian resume khỏi thời gian chạy test khi đánh giá cold start.
- [ ] Nếu grading sai hoặc worker không lấy được slot, khôi phục env deployment trước (sandbox codedev-runner-v4, 2 vCPU, bỏ mapping mới) và redeploy. Theo dõi các run đã mang tên máy mới đến trạng thái cuối trước khi thu hồi tài nguyên.

## Kết quả triển khai trong workspace và Vercel

- Đã publish `codedev-runner:py313-20261202` với digest `sha256:297e1bb5fd70d82c5fc672287d9f189a2312432ee08afb63751fda187925fcbc`. Self-test bốn slot, lỗi cú pháp, timeout và tái sử dụng slot đạt trên Docker offline, VM Vercel mới từ VCR và sandbox-py sau khi resume. Image tái tạo chạy 3.13.9; máy có sẵn chạy 3.13.1.
- sandbox-node đã chấm smoke test JavaScript và C. Cả hai VM đã dừng, có snapshot và policy deny-all.
- 20 test thuộc bốn file (routing image, limits, DB queue và Python qua app service) đạt. Test admission dùng PostgreSQL thật, giả lập publish Inngest, xác minh một VM bị từ chối 503 trong khi VM khác nhận job ở vị trí 0.
- EXPLAIN ANALYZE local với tập active rỗng dùng hai sequential scans trong 0.113 ms. Giữ index hiện tại và kiểm tra lại với cardinality production khi rollout.
- Chưa đổi env/deploy app production. Sau khi người vận hành nhập env và triển khai code, kiểm tra Inngest sync, bài thử sáu tài khoản và p95/503 dưới tải thật. Dashboard đã nhóm theo sandbox, log admission lưu lý do 503.