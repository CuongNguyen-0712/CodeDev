# Admin: lấp khoảng trống chức năng (P8–P10) và backlog UI/UX (P11)

Ngày: 2026-11-26. Nối tiếp `docs/admin-panel-plan.md` (P0–P7 đã làm). Nguồn: review 17 màn admin ngày 2026-11-26.

## 1. Mục đích

Admin hiện có đủ khung (gate, 2FA, ⌘K, audit before/after, ConfirmDialog có lý do), nhưng:

- một số thao tác đổi tiền, quyền truy cập hoặc nội dung công khai chạy không có xác nhận hoặc lý do, nên audit thiếu "vì sao";
- một số việc vận hành không làm trọn trong admin được: tra học viên theo course, xem thanh toán / webhook, lọc run theo người học, xem lỗi dead letter đầy đủ;
- việc lặp lại hằng ngày (kiểm duyệt blog, chat report, hủy run) phải làm từng dòng, không có số đếm báo việc đang chờ.

Mục tiêu: **mọi việc vận hành thường ngày làm được trọn trong admin, và mọi thao tác nhạy cảm đều có lý do trong audit.** Thống nhất giao diện (UI/UX) để sau, gom vào P11.

## 2. Goals / non-goals / anti-goals

**Goals**
- P8: mọi thao tác đổi tiền, điểm, quyền truy cập, trạng thái công khai đều qua ConfirmDialog và gửi lý do; server kiểm lý do giống UI.
- P9: có màn Enrollments, Payments; Orders có phân trang và chi tiết; User detail có Runs, Entitlements, Orders; Runs lọc được theo user, challenge, ngày; Challenges có danh sách xuyên course; System có chi tiết dead letter và khối jobs.
- P10: số đếm trên sidebar, thao tác hàng loạt cho hàng đợi kiểm duyệt và runs, xuất CSV cho Users / Orders / Audit.

**Non-goals**
- Sửa role / permission trên UI (plan cũ đã hoãn).
- Refund đơn thanh toán online qua provider (chỉ hiển thị; refund điểm giữ như hiện tại).
- OpenTelemetry G3, luồng duyệt của instructor (`in_review`).
- Thống nhất giao diện của các màn cũ: thuộc P11.

**Anti-goals** (làm xong mà vi phạm thì coi như hỏng)
- Một thao tác đổi tiền / quyền / nội dung công khai mà audit không có lý do.
- Lộ email, IP hay dữ liệu cá nhân cho người không có `user.pii` (kể cả trong CSV).
- Màn mới làm theo kiểu bảng cũ: màn mới dùng kiểu danh sách mới (xem §4.0), để P11 không phình thêm.
- Route admin mới không có test quyền tĩnh như các route hiện có.

## 3. Cách làm đã chọn

| Cách | Đánh đổi | Kết quả |
|---|---|---|
| **A. Theo pha rủi ro**: P8 an toàn → P9 màn thiếu → P10 năng suất → P11 UI/UX | Sửa nhỏ rải nhiều màn ở P8; mỗi pha giao được riêng | **Chọn** (Claude chọn; người dùng giao quyết định cách làm và bảo dời UI/UX) |
| B. Sửa trọn từng màn | Mỗi màn xong hẳn, nhưng trộn UI/UX vào ngay | Loại: trái yêu cầu dời UI/UX |
| C. Theo luồng việc (hỗ trợ học viên, kiểm duyệt…) | Bám nhu cầu thật | Loại tạm: chưa biết luồng nào đau nhất |

## 4. Thiết kế

### 4.0 Quy ước chung cho mọi việc mới

- Danh sách: `ul` + `divide-y`, hàng 2 dòng, keyset "Load more", bộ lọc qua `useUrlFilters`, tìm qua `ListSearch`, ngày giờ qua `components/admin/ui/format` (như Users, Runs, Audit).
- Hành động nhạy cảm: `ConfirmDialog` có `reasonLabel`; server tự kiểm độ dài lý do, không tin UI.
- Mỗi route mới: kiểm permission riêng + test quyền tĩnh như các route `app/api/admin/**` hiện có; mỗi thao tác ghi audit.
- Không thêm thư viện.

### 4.1 P8: An toàn và audit (nhỏ, làm trước)

1. `MIN_REASON` mặc định trong `components/admin/confirmDialog.jsx` từ 5 lên 10; bỏ các chỗ truyền 10 riêng.
2. Thêm xác nhận + lý do bắt buộc:
   - Access: điều chỉnh điểm, EXP; grant / revoke entitlement.
   - Courses: publish, unpublish, archive, lưu giá (UI gửi `reason`; API đã audit, cần nhận và lưu lý do).
   - Announcements: retract, cancel.
   - Blog: dismiss report, hide, reject. Approve / show: xác nhận, lý do không bắt buộc (*quyết định của Claude*: approve là việc thường xuyên nhất, bắt lý do làm chậm hàng đợi).
   - Chat reports: dismiss.
   - Orders refund, Catalog: đã có lý do, chỉ đổi lên mức 10.
   - Feedback mark handled / reopen: không thêm (*quyết định của Claude*: không đổi dữ liệu của người khác).
3. Server: mỗi service tương ứng kiểm `reason` (trim, ≥ 10) và trả 400 nếu thiếu; viết một helper chung nếu chưa có.
4. Settings › Time zone: tách khỏi gate `platform.settings` (đây là tuỳ chọn của từng trình duyệt), chỉ cần `admin.read`.
5. `app/admin/challenges/page.jsx`: kiểm permission ở trang như các trang khác.
6. Cập nhật mục 0 của `docs/admin-panel-plan.md`: ⌘K đã xong; ghi thêm các màn đã có nhưng plan chưa nhắc (Announcements, Blog, Chat reports, Feedback, Ratings, Translations); trỏ sang doc này cho P8–P11.

### 4.2 P9: Màn và API còn thiếu

1. **Enrollments** `/admin/enrollments` (nhóm People; đọc: `user.read`, ghi: `entitlement.grant`).
   - Tra theo course hoặc theo user; mỗi hàng: user, course, `learning.register` (progress, status), `commerce.entitlement` (source, hạn, trạng thái).
   - Grant / revoke dùng lại API hiện có; không sửa `progress` bằng tay.
   - Phần entitlement của Access chuyển sang đây; Access giữ điểm / EXP và nhận `?user=<id>` để mở thẳng một user.
2. **User detail**: thêm tab Runs (dùng runs list với bộ lọc user), tab Entitlements và Orders (chỉ đọc, link sang Enrollments / Orders); tên course là link.
3. **Orders**: keyset "Load more" + tổng số, bỏ trần 50; username link tới user; sheet chi tiết đơn: items, các `commerce.payment`, các `payment_event` liên quan.
4. **Payments** `/admin/payments` (nhóm Operations, quyền `payment.read`, đã có từ migration `20261101_007` và đã cấp cho `admin`), chỉ đọc:
   - Tab Payments: `commerce.payment` lọc theo status, provider, ngày; link tới order.
   - Tab Webhooks: `commerce.payment_event` (event_type, result, received/processed), nổi bật event chưa xử lý hoặc `result` lỗi. Payload thô không được lưu, nên không hiển thị.
5. **Runs**: lọc theo user, challenge, khoảng ngày (bỏ cửa sổ 7 ngày cố định khi có khoảng ngày), tìm theo run id. Detail: thêm stdout / stderr (cột đã có trong DB), cùng mức audit như xem source.
6. **Challenges**: danh sách xuyên course gộp bảng sửa và bảng KPI (pass rate, số lần nộp trước khi pass), lọc type / status / difficulty / course qua URL. Xem test case chỉ đọc, có audit như xem source (test ẩn là dữ liệu nhạy cảm).
7. **System**:
   - Dead letters: lọc open / resolved / source, sheet chi tiết với lỗi đầy đủ và payload, keyset.
   - Khối Jobs: danh sách function và cron lấy từ `jobs/` (tên, lịch), lần chạy gần nhất nếu có nguồn dữ liệu, link sang dashboard Inngest.
8. **Announcements**: chọn course và user bằng picker có tìm kiếm (dùng `/api/admin/search`), thay ô nhập id tự do; hiển thị tên course thay vì id.
9. **Audit**: link target cho order, announcement, blog post; khoảng ngày tuỳ chọn ngoài các preset.

### 4.3 P10: Năng suất vận hành

1. **Số đếm trên sidebar**: một endpoint `GET /api/admin/counts` trả số việc đang chờ theo quyền của admin (blog pending, chat report mở, feedback mở, run active, dead letter mở). Cache ngắn phía server, client làm mới 60 s khi tab đang hiển thị. Số 0 thì không hiện.
2. **Thao tác hàng loạt**: chọn nhiều dòng ở Blog queue (approve / reject), Chat reports (hide / dismiss), Runs (cancel). Một lý do cho cả lô; audit ghi từng đối tượng; giới hạn kích thước lô (ví dụ 50).
3. **Xuất CSV**: Users, Orders, Audit theo bộ lọc hiện tại. Cột cá nhân bị che nếu thiếu `user.pii`; mỗi lần xuất ghi audit `export`; giới hạn số dòng.
4. **Overview**: các mục "Needs attention" link kèm bộ lọc (`/admin/courses?status=draft`…); tự làm mới 60 s như System.
5. **Hàng đợi kiểm duyệt**: số đếm trên tab Blog; tìm theo tác giả / tiêu đề; Chat reports có tab đã xử lý; trạng thái lọc của Feedback / Comments ghi vào URL.

### 4.4 P11: Backlog UI/UX (làm sau, chưa thiết kế chi tiết)

- Đưa Access, Orders, Courses, Challenges sang kiểu danh sách mới; thống nhất empty / loading / error.
- `ListSearch` thay cho debounce tự viết (Users, Access); ngày giờ qua `ui/format` (Orders, Content KPI, Audit `stamp()`).
- Ghi tab của trang chi tiết (User, Course, Run) vào URL.
- Breadcrumb hiện tên thay vì id; bỏ id thô khỏi các hàng.
- Course: một nơi sửa duy nhất (bỏ dialog "Manage" hoặc trang chi tiết), thẻ Danger, tab Pricing.
- Catalog dùng `Input` của shadcn.
- Điện thoại: thanh nổi ở đáy; sidebar kéo giãn; nút help; chip phạm vi.

### 4.5 Quyết định chi tiết (sau builder check)

Đã có sẵn trong code:
- Lý do lưu vào cột `identity.audit_log.reason`, đã có sẵn, nên không cần migration. P8 chỉ cần route và service nhận `reason` rồi truyền vào `adminDb.audit`.
- Quyền đã có sẵn: `payment.read` (Payments) và `user.read` (đọc Enrollments). P8–P10 không cần permission mới.
- Che dữ liệu cá nhân theo mẫu `services/adminUser.service.js:16`: username luôn hiện; email, IP và user agent bị che nếu thiếu `user.pii`. Mọi API mới (Enrollments, Payments, chi tiết Orders, các tab của User detail, CSV) dùng chung mẫu này.
- Xem stdout / stderr và test case làm theo cách của `app/api/admin/runs/[id]/source/route.js`: cần `submission.read`, mỗi lần đọc ghi một dòng audit, không hỏi lý do.
- `ops.dead_letters` có cột `payload` (`db/deadLetter.db.js:8`).

*Quyết định của Claude* (sửa được):
- Payload của dead letter có thể chứa email. Có `user.pii` thì hiện đầy đủ. Không có thì chỉ hiện tên khoá và kiểu giá trị.
- Thao tác hàng loạt: một request, xử lý từng đối tượng trong transaction riêng. Response trả kết quả từng đối tượng (`ok`, `skipped` nếu đã được xử lý trước, `failed`). Không làm kiểu tất cả hoặc không gì. Tối đa 50 đối tượng mỗi lô.
- CSV: tối đa 10 000 dòng, dựng phía server rồi trả về một lần, không stream. Quyền xuất bằng quyền đọc của chính danh sách đó; cột cá nhân theo `user.pii`. Mỗi lần xuất ghi audit `export` kèm bộ lọc và số dòng.
- Counts: cache phía server theo từng loại số đếm, khoảng 30 s. Mỗi admin chỉ nhận các loại mà quyền của họ cho xem.
- Time zone: mọi người vào được admin đều có `admin.read` (layout đã chặn), nên chỉ cần kiểm `admin.read`.

## 5. Ràng buộc

- Next.js App Router, JSX, shadcn; admin chỉ tiếng Anh (`app/admin`, ngoài `app/[locale]`).
- Mỗi pha cần migration (nếu có, ví dụ permission mới) ghi rõ trong mục 0 của `admin-panel-plan.md`, chạy trên production trước khi deploy.
- Theo `docs/api-conventions.md` cho route mới.
- Test: full suite 5–10 phút trên PG local; lint có sẵn 42 lỗi cũ, không thêm lỗi mới.

## 6. Để lại cho builder

- Tên permission cho màn mới: dùng mã có sẵn nếu khớp (`entitlement.grant`, `order.list`, `submission.read`, `ops.read`); chỉ thêm mã mới khi cần tách đọc / ghi, kèm migration.
- Nguồn "lần chạy gần nhất" của Jobs: nếu không có bản ghi local, chỉ hiện danh sách và link Inngest.
- Thứ tự việc trong mỗi pha, cách chia commit, cách cache endpoint counts.
- Mỗi pha giao được riêng; P9 và P10 có thể làm song song theo màn nếu không đụng cùng file.
