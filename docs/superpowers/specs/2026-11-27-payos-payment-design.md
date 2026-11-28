# Thanh toán payOS (VietQR) và Stripe (thẻ) — thiết kế

Ngày: 2026-11-27. Trạng thái: chờ duyệt. Bản 2: thêm Stripe cho thanh toán thẻ.

## 1. Mục đích

Cho người học mua khoá premium bằng một trong hai cách:

- **Chuyển khoản VietQR** qua payOS (của Casso).
- **Thẻ quốc tế** qua Stripe Checkout.

Cả hai cắm vào lớp provider đã có và chạy được ở production. Mục tiêu học: ký HMAC, webhook, chống trùng, đối chiếu trạng thái, hoàn tiền, với hai provider khác nhau trên cùng một lõi.

Thiết kế phải đủ an toàn để nhận tiền thật. payOS không có sandbox (mọi lần thử là chuyển khoản thật). Stripe có test mode, và các khoá đang cấu hình đều là khoá test.

## 2. Mục tiêu, ngoài phạm vi, điều không được xảy ra

Mục tiêu:

- Người dùng chọn VietQR hoặc thẻ khi mua; chỉ hiện cách đang bật.
- Quyền truy cập chỉ được cấp từ dữ liệu đã xác minh ở server: webhook có chữ ký, hoặc truy vấn trực tiếp provider.
- Mất webhook không làm mất quyền của người đã trả tiền.
- Admin hoàn được đơn tiền: payOS bằng chuyển khoản tay rồi ghi nhận, Stripe bằng API.
- `mock` vẫn là provider cho test tự động và môi trường không có khoá thật.

Ngoài phạm vi:

- Ví điện tử, NAPAS, Apple Pay / Google Pay riêng (Stripe Checkout tự hiện nếu tài khoản bật), thanh toán định kỳ, giỏ nhiều khoá.
- Hoàn một phần. Hoàn tiền payOS tự động qua API chi hộ.
- Stripe Elements / form thẻ nhúng trong app (không dùng `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`).
- Xử lý kết quả tranh chấp thẻ (thắng/thua dispute): chỉ thu hồi quyền khi dispute mở, phần sau làm tay.
- Hoá đơn điện tử, thuế.
- Màn admin Payments / Webhook lỗi (đã có trên `feat/admin-p8`).

Điều không được xảy ra:

- Cấp quyền dựa trên tham số của return URL, hoặc trường không được ký.
- Một giao dịch cấp quyền hai lần; một lần gửi lại webhook làm đổi trạng thái.
- Ghi payload webhook, thông tin thẻ hay tài khoản người trả vào log hoặc DB.
- `mock` bật ở production; khoá Stripe test dùng ở production, hoặc khoá live dùng ngoài production.

## 3. Hiện trạng

- `services/payments/index.js`: hợp đồng provider gồm `name`, `isEnabled()`, `createCheckout(payment) -> { providerRef, checkoutUrl }`, `parseWebhook(rawBody, headers) -> event`. Chỉ có `mock`. Chọn provider bằng một biến `PAYMENT_PROVIDER`.
- `services/payments/signature.js`: đã là đúng sơ đồ chữ ký của Stripe (`t=…,v1=…`, HMAC-SHA256 trên `"<t>.<raw body>"`, lệch tối đa 5 phút), nhưng chỉ đọc một `v1`.
- `app/api/webhooks/payments/[provider]/route.js`: raw body tối đa 64 KB, rate limit 300/phút/IP, trả `{ received: true }`. Gọi `parseWebhook` không `await`.
- `public.apply_payment_event`: chống trùng theo `UNIQUE (provider, event_id)`; tìm payment theo `provider_ref` hoặc `public_id`; nếu payment chưa có `provider_ref` thì ghi `_provider_ref` vào; kiểm số tiền và tiền tệ; cấp hoặc thu hồi entitlement. `payment.succeeded` đến sau khi đơn `expired` vẫn cấp quyền. `payment.refunded` / `payment.disputed` chỉ có tác dụng khi payment đang `succeeded` (hoặc `disputed`).
- `public.create_money_order`: giá từ `commerce.offer`; tái dùng đơn `pending` còn hạn của cùng khoá học nếu payment của đơn đó thuộc **cùng provider**; TTL mặc định 30 phút.
- `components/commerce/purchaseActions.jsx`: một nút "Mua", gọi checkout rồi chuyển tới `checkoutUrl` (đã kiểm `isSafeCheckoutUrl`).
- `components/commerce/orderStatusPage.jsx`: trang trạng thái đơn, cũng là trang quay về; poll khi `pending`.
- Hoàn đơn tiền: `adminService.refundPointsOrder` trả 409 `PROVIDER_REFUND_REQUIRED`.
- Inngest đã chạy job `sweeper` đầu mỗi giờ (`jobs/sweeper.js`).
- Môi trường đã cấu hình:
  - `.env.local`: `STRIPE_SECRET_KEY` (`sk_test_`), `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (`pk_test_`), `STRIPE_MCP_KEY` (`rk_test_`, cho Stripe MCP, app không dùng).
  - `.env.production`: ba khoá `PAYOS_*`, `STRIPE_SECRET_KEY` là restricted key `rk_live_`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (`pk_live_`).
  - Chưa có `STRIPE_WEBHOOK_SECRET` ở đâu. Chưa cài gói `stripe`.
- Quyết định của chủ dự án: production **tạm chưa nhận thanh toán thẻ**; thiết kế vẫn đầy đủ cho Stripe.

## 4. Ràng buộc từ provider

### payOS (tài liệu và mã nguồn SDK)

- API `https://api-merchant.payos.vn`, header `x-client-id`, `x-api-key`. Không sandbox.
- Tạo link `POST /v2/payment-requests`: `orderCode` (số nguyên), `amount` (VND), `description`, `returnUrl`, `cancelUrl`, `expiredAt` (Unix timestamp), `signature` = HMAC-SHA256 hex trên `amount=..&cancelUrl=..&description=..&orderCode=..&returnUrl=..` (không URL-encode). Trả `paymentLinkId`, `checkoutUrl`.
- Chữ ký webhook: HMAC-SHA256 hex trên `data`, khoá sắp alphabet, `key=value` nối `&`, `null` thành rỗng, khoá có giá trị `undefined` bị bỏ, mảng thành JSON với khoá đã sắp. Không có timestamp.
- Webhook `data`: `orderCode`, `amount`, `reference`, `paymentLinkId`, `currency`, `code`, `desc`, thông tin tài khoản người trả.
- `description` tối đa 9 ký tự với tài khoản không liên kết qua payOS.
- Trạng thái link: `PENDING`, `PROCESSING`, `PAID`, `UNDERPAID`, `CANCELLED`, `EXPIRED`, `FAILED`. `GET /v2/payment-requests/{id}` trả thêm `amountPaid`.
- Đăng ký webhook `POST /confirm-webhook`.
- Không nêu: chính sách gửi lại webhook, webhook khi huỷ/hết hạn, API hoàn tiền, biểu phí sau khuyến mãi.

### Stripe (tài liệu chính thức)

- API `https://api.stripe.com/v1`, `Authorization: Bearer <secret key>`, body `application/x-www-form-urlencoded` (khoá lồng dạng `a[b][c]`). Header `Idempotency-Key` cho mọi POST (tối đa 255 ký tự, giữ ít nhất 24 giờ; dùng lại khoá với tham số khác thì lỗi).
- Checkout Session: `expires_at` từ 30 phút đến 24 giờ sau khi tạo; `client_reference_id` tối đa 200 ký tự; `metadata`; `payment_intent_data.metadata`.
- Sự kiện thanh toán: `checkout.session.completed` (kiểm `payment_status`), `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`. Stripe ghi rõ hàm cấp quyền có thể bị gọi nhiều lần, đồng thời.
- Hoàn tiền: `POST /v1/refunds` với `payment_intent`; trạng thái `pending`, `succeeded`, `failed`, `canceled`, `requires_action`; sự kiện `charge.refunded` (cả hoàn một phần), `refund.failed`.
- Chữ ký: header `Stripe-Signature`, dạng `t=…,v1=…[,v1=…][,v0=…]`; hợp lệ khi **ít nhất một** `v1` khớp (có nhiều `v1` trong 7 ngày xoay secret); HMAC-SHA256 trên `"<t>.<raw body>"`; thư viện chính thức cho lệch 5 phút. Phải dùng raw body.
- Gửi lại: live tới 3 ngày, lùi dần; test mode 3 lần trong vài giờ. Không đảm bảo thứ tự; có thể gửi trùng.
- `GET /v1/events` giữ sự kiện 30 ngày.
- VND là tiền tệ không có phần thập phân trong Stripe (theo hiểu biết của người viết; trang currencies đọc được không hiện danh sách). Mức tối thiểu: tương đương 0,50 USD theo tiền thanh toán về tài khoản.
- Stripe không mở tài khoản cho doanh nghiệp đặt tại Việt Nam (theo hiểu biết của người viết; trang danh sách quốc gia trả 404 khi đọc). Xem mục 8.

## 5. Các hướng đã cân nhắc

| Hướng | Mô tả | Đánh đổi |
|---|---|---|
| **A. Trang thanh toán của provider (chọn)** | payOS: trang `checkoutUrl`; Stripe: Checkout Session hosted | Ít code, không chạm dữ liệu thẻ (PCI SAQ A). Người dùng rời site |
| B. Form trong app | QR tự vẽ; Stripe Elements | Giữ người dùng trong app. Thêm trang, i18n, và Elements kéo theo phạm vi PCI rộng hơn |
| C. SePay thay payOS | Webhook biến động số dư | Có sandbox. Khớp đơn theo nội dung chuyển khoản, dễ lệch |

Chọn A. Thẻ dùng Stripe vì chủ dự án đã cấu hình Stripe; payOS không nhận thẻ quốc tế.

Gói `stripe` không được cài: lõi chỉ cần 4 lệnh gọi (tạo session, đọc session, đọc PaymentIntent, tạo refund) và sơ đồ chữ ký đã có trong `signature.js`. Cái giá: tự viết mã hoá form và tự theo dõi thay đổi API (mục 8).

## 6. Thiết kế

### 6.1 Chọn phương thức

- `PAYMENT_METHODS`: danh sách phương thức nhận đơn mới, phân cách bằng dấu phẩy, giá trị `vietqr`, `card`; mặc định `vietqr`. Production hiện đặt `vietqr`.
- Biến này chỉ chặn **đơn mới**. Webhook và đối soát của một provider vẫn chạy khi provider có khoá (`isEnabled()`), để đơn cũ (hoàn tiền, tranh chấp) vẫn được xử lý sau khi tắt một phương thức.
- `purchaseSchema` nhận thêm `method: "vietqr" | "card"`, không bắt buộc, mặc định `"vietqr"` (tương thích client cũ).
- `getCheckoutProvider(method)`:
  - `method` không có trong `PAYMENT_METHODS` → `null`.
  - `vietqr` → provider tên trong `PAYMENT_PROVIDER` (`payos` hoặc `mock`); chỉ cho giá VND.
  - `card` → `stripe` khi đã bật.
  - Không có provider → 503 `PAYMENTS_DISABLED` như hiện nay.
- `getOffers` trả thêm `money.methods`: các phương thức có trong `PAYMENT_METHODS` và có provider bật. `card` bị bỏ khi giá dưới `STRIPE_MIN_AMOUNT_VND = 15000` (đệm trên mức 0,50 USD).
- `purchaseActions`: một phương thức thì giữ một nút như hiện nay; hai phương thức thì hai nút "Chuyển khoản VietQR" và "Thẻ". Mỗi lần bấm dùng khoá idempotency riêng theo phương thức.
- Đổi phương thức giữa chừng: `create_money_order` chỉ tái dùng đơn cùng provider, nên đơn mới được tạo; người dùng có thể có hai đơn `pending` cho cùng khoá. Nếu trả cả hai, đơn sau thành `already_owned_refund_required` và vào luồng hoàn tiền. Không chặn thêm.

### 6.2 Provider `payos`

File `services/payments/payos.js`.

- `isEnabled()`: đủ `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`.
- Gọi API bằng `fetch`, timeout 10 giây.
- `createCheckout({ orderId, paymentId, amountMinor, currency })`:
  - Từ chối `currency` khác `VND`.
  - `orderCode` = `Date.now() * 1000` + số ngẫu nhiên 0–999. Không lưu.
  - `description` = `CD` + 7 ký tự hex đầu sau `pay_`.
  - `expiredAt` = bây giờ + `ORDER_TTL_MINUTES` (30).
  - `returnUrl` = `cancelUrl` = URL tuyệt đối của `/orders/{orderId}` (gốc là `NEXTAUTH_URL`).
  - Lỗi HTTP, `code` khác `"00"`, thiếu `checkoutUrl` → ném lỗi; checkout trả 502 và đóng đơn (sẵn có).
  - Trả `{ providerRef: paymentLinkId, checkoutUrl }`.
- `parseWebhook`: kiểm chữ ký trên `data` (constant-time), sai → 401. `data.code` khác `"00"` → `null`. Ngược lại: `payment.succeeded`, `eventId = "{paymentLinkId}:{reference}"` (reference ngoài `[A-Za-z0-9_.-]` thì băm SHA-256), `providerRef = paymentLinkId`, `amountMinor = data.amount`, `currency = VND`.
- `fetchStatus(providerRef)` → dạng chuẩn (6.4): `PAID` → `paid`; `CANCELLED`, `EXPIRED` → `closed`; `FAILED` → `failed`; còn lại → `pending`. `amountPaid` lấy từ payOS.
- Webhook mẫu của `confirm-webhook` không khớp payment nào → `unknown_payment`, trả 200.

### 6.3 Provider `stripe`

> Card flow now uses PaymentIntents instead of Checkout Sessions: see [2026-11-28-checkout-page-design.md](2026-11-28-checkout-page-design.md) section 6.4.

File `services/payments/stripe.js`.

- `isEnabled()`: có `STRIPE_SECRET_KEY` và `STRIPE_WEBHOOK_SECRET`, và chế độ khoá khớp môi trường: production chỉ nhận `sk_live_` / `rk_live_`, ngoài production chỉ nhận `sk_test_` / `rk_test_`. Sai chế độ → tắt (và `envCheck` báo lỗi).
- Nên dùng restricted key (`rk_`) với đúng ba quyền: Checkout Sessions (ghi), PaymentIntents (đọc), Refunds (ghi). Thiếu quyền thì Stripe trả 403; lúc tạo session là 502 cho người mua, lúc đọc PaymentIntent trong webhook là 5xx để Stripe gửi lại.
> Update: with PaymentIntents the restricted key needs PaymentIntents (write) and Refunds (write), not Checkout Sessions; see [docs/payments.md](../../payments.md).
- Gọi API bằng `fetch`, timeout 10 giây, form-encoded. Không gửi `Stripe-Version`: dùng phiên bản mặc định của tài khoản; phiên bản webhook cố định theo endpoint lúc tạo.
- `createCheckout({ orderId, paymentId, amountMinor, currency, courseTitle })`:
  - `POST /v1/checkout/sessions` với `mode=payment`, một `line_items` (`price_data[currency]` = currency viết thường, `price_data[unit_amount]` = `amountMinor`, `price_data[product_data][name]` = tên khoá, `quantity=1`), `client_reference_id = paymentId`, `metadata[orderId]`, `metadata[paymentId]`, `payment_intent_data[metadata][paymentId]`, `payment_method_types[0]=card`, `success_url` = `cancel_url` = URL trang đơn, `expires_at` = bây giờ + 31 phút (Stripe đòi tối thiểu 30).
  - `Idempotency-Key: checkout:{paymentId}`.
  - Trả `{ providerRef: session.id, checkoutUrl: session.url }`.
- `parseWebhook(rawBody, headers)` (bất đồng bộ):
  - Kiểm `Stripe-Signature` bằng `verifySignatureHeader` đã sửa để nhận nhiều `v1`; sai hoặc quá 5 phút → 401.
  - Ánh xạ:

    | `type` | Điều kiện | Sự kiện chuẩn |
    |---|---|---|
    | `checkout.session.completed` | `payment_status = "paid"` | `payment.succeeded` |
    | `checkout.session.completed` | khác `paid` | `null` (chờ sự kiện async) |
    | `checkout.session.async_payment_succeeded` | | `payment.succeeded` |
    | `checkout.session.async_payment_failed` | | `payment.failed` |
    | `checkout.session.expired` | | `payment.cancelled` |
    | `charge.refunded` | `refunded = true` (hoàn đủ) | `payment.refunded` |
    | `charge.refunded` | hoàn một phần | `null`, log cảnh báo |
    | `charge.dispute.created` | | `payment.disputed` |
    | `refund.failed` | | `null`, log cảnh báo (id hoàn tiền và payment_intent) |
    | loại khác | | `null` |

  - Sự kiện không do app tạo (session không có `client_reference_id`, charge không có `payment_intent`): `null` kèm log cảnh báo, không trả 400, để Stripe không gửi lại tới 3 ngày.

  - Sự kiện session: `eventId = event.id`, `providerRef = session.id`, `paymentId = session.client_reference_id`, `amountMinor = session.amount_total`, `currency` viết hoa.
  - Sự kiện charge/dispute không mang session id: đọc `GET /v1/payment_intents/{payment_intent}` lấy `metadata.paymentId`; gửi `providerRef = null` (để `apply_payment_event` tìm theo `public_id` và không ghi đè `provider_ref`). Không gọi được Stripe → ném lỗi 503, route trả 5xx, Stripe gửi lại.
- `fetchStatus(sessionId)` → `GET /v1/checkout/sessions/{id}`: `status = complete` và `payment_status = paid` → `paid` với `amountPaid = amount_total`; `status = expired` → `closed`, `amountPaid = 0`; còn lại → `pending`.
- `refund({ providerRef, orderId })` → đọc session lấy `payment_intent`, rồi `POST /v1/refunds` với `payment_intent`, `reason=requested_by_customer`, `metadata[orderId]`, `Idempotency-Key: refund:{orderId}`. Trả `{ status, amount }`.

### 6.4 Route webhook

- `await provider.parseWebhook(...)` (payOS đồng bộ, Stripe bất đồng bộ; `await` dùng được cho cả hai).
- Kết quả `null` → 200 `{ received: true, result: "ignored" }`, không gọi DB.
- Phản hồi khác giữ nguyên (cả hai provider chấp nhận mọi 2xx).

### 6.5 Đối soát trạng thái (sync)

Hợp đồng chung: `fetchStatus(providerRef) -> { state: "paid" | "closed" | "failed" | "pending", amountPaid }`.

`commerceService.syncPayment(row)`:

| `state` | Hành động | `eventId` |
|---|---|---|
| `paid` | `payment.succeeded`, `amountMinor = amountPaid` | `{ref}:sync:paid` |
| `closed`, `amountPaid = 0` | `payment.cancelled` | `{ref}:sync:cancelled` |
| `closed` hoặc `failed`, `amountPaid > 0` | đóng payment (`failed`, `failure_code = 'underpaid'`) và đơn (`failed`, `failure_reason = 'underpaid_refund_required'`); không cấp quyền | |
| `failed`, `amountPaid = 0` | `payment.failed` | `{ref}:sync:failed` |
| `pending` | không làm gì | |

Số tiền khi `paid` (sửa sau review Task 4): so `amountPaid` với `amount_minor` của payment.

- `amountPaid >= amount_minor` → sự kiện mang `amountMinor = amount_minor` để cấp quyền; phần thừa chỉ ghi log (id và số tiền), hoàn tay nếu người mua yêu cầu.
- `amountPaid < amount_minor` → xử lý như `closed` với `amountPaid > 0` (đánh dấu cần hoàn).

Lý do: event id `{ref}:sync:paid` cố định, nên một lần sync bị `amount_mismatch` sẽ không bao giờ được thử lại.

Đánh dấu cần hoàn áp dụng cả cho payment đã `failed` vì `checkout_failed` (link được gắn lại ở lần thử lại). Khi đơn đã đánh dấu `underpaid_refund_required` sau đó được cấp quyền (webhook trả đủ đến muộn), xoá `failure_reason` và `failed_at` của đơn; cũng xoá `checkout_failed` khi link gắn lại được trả (không bao giờ xoá `already_owned_refund_required`).

Sự kiện đi qua đúng `applyPaymentEvent` như webhook. Webhook và sync cùng báo đã trả thì lần sau là `already_applied`. Trả nhiều lần cho đủ tiền (payOS): mỗi webhook lẻ ghi `amount_mismatch`, chỉ sync mới hoàn tất; không cộng dồn.

Điểm kích hoạt:

- `POST /api/commerce/orders/[id]/sync` (đăng nhập, CSRF, `rateLimiters.commerce`, chỉ đơn của chính mình). Trang trạng thái đơn gọi khi mở mà đơn đang `pending`, `expired` hoặc `failed`, rồi theo nhịp poll, tối đa 6 lần mỗi lần mở trang.
- Bước `payment-reconcile` trong job Inngest `sweeper` (đầu mỗi giờ): lấy tối đa 200 payment của các provider có `fetchStatus`, đã có `provider_ref`, tạo trong 7 ngày gần nhất, đang `pending` (hoặc `failed` vì `checkout_failed` trong 3 giờ gần nhất). Mỗi payment lỗi riêng, không chặn payment khác. Gộp vào `sweeper` vì mỗi lần đánh thức Neon giữ compute 5 phút.

Lỗi gọi provider trong sync theo yêu cầu người dùng: ghi log id, trả trạng thái đơn hiện có. Tham số trên return URL bị bỏ qua.

Link payOS hoặc session Stripe mồ côi (provider tạo được nhưng app không lưu): không ai được thấy nên không ai trả; tự hết hạn. Riêng Stripe, khoá idempotency `checkout:{paymentId}` khiến lần thử lại với cùng payment nhận lại đúng session cũ.

### 6.6 Bảng "không mất thanh toán"

Tiền đã vào thì đơn phải kết thúc ở "có quyền" hoặc "đánh dấu cần hoàn".

| Tình huống | Đường xử lý | Chậm nhất |
|---|---|---|
| Webhook đến | `apply_payment_event`, một transaction | Tức thì |
| Webhook Stripe lỗi 5xx | Stripe gửi lại tới 3 ngày; sync; đối soát | 1 giờ |
| Webhook payOS mất hoặc lỗi | Sync khi mở trang đơn; đối soát | 1 giờ |
| Webhook trùng, replay, sai thứ tự | `UNIQUE (provider, event_id)`; `apply_payment_event` bỏ qua chuyển trạng thái sai thứ tự | |
| Lỗi sau khi DB commit (cache, thông báo) | Quyền đã có trong DB; cache tự hết hạn | 5 phút |
| Trả nhiều lần cho đủ (payOS) | Sync/đối soát thấy `paid` | 1 giờ |
| Trả thiếu rồi hết hạn (payOS) | Đánh dấu `underpaid_refund_required` | 1 giờ |
| Trả cho khoá đã sở hữu, kể cả trả cả hai phương thức | Đánh dấu `already_owned_refund_required` | Tức thì |
| Trả sau khi đơn `expired` trong DB | Vẫn cấp quyền | Tức thì |
| Provider không trả lời lúc đối soát | Payment vẫn `pending`, giờ sau thử lại (trong 7 ngày) | |
| Inngest tắt ở production | Chỉ còn webhook và sync; `envCheck` báo lỗi | |
| Hoàn tiền Stripe đang `pending` | Quyền giữ nguyên tới khi `charge.refunded` về | Theo Stripe |

Rủi ro còn lại: provider ghi nhận sai một khoản đã vào tài khoản. Phát hiện bằng đối chiếu tay hàng tháng (sao kê ngân hàng với đơn payOS; Stripe Dashboard với đơn Stripe), ghi trong runbook.

### 6.7 Hoàn tiền đơn tiền

Mở rộng `POST /api/admin/orders/[id]/refund` (quyền `order.refund`, xác thực gần đây). Route gọi `adminService.refundOrder`, hàm này chọn theo phương thức và provider. Đơn được hoàn khi `completed`, hoặc có `failure_reason` là `already_owned_refund_required` / `underpaid_refund_required` mà chưa `refunded`.

**payOS (tay):**

1. Admin mở hộp hoàn tiền; app đọc số tiền payOS đã nhận (`GET /api/admin/orders/[id]/refund`, `amountPaid`) và hiển thị. Admin chuyển khoản đúng số đó cho người dùng ngoài hệ thống.
2. Admin bấm hoàn, nhập lý do và `transferReference` (bắt buộc).
3. Trước transaction: `fetchStatus`; `amountPaid = 0` → 409 `NOTHING_RECEIVED`; không gọi được → 502.
4. Trong một `withTransaction`: payment và đơn thành `refunded`, entitlement của đơn bị thu hồi (`revoke_reason = 'refund'`), ghi audit (lý do, `transferReference`, `amountRefunded = amountPaid`).
5. Sau commit: làm mới cache, thông báo (như kết quả `revoked` của `applyPaymentEvent`), chỉ khi có quyền bị thu hồi.

**Stripe (API):**

1. Admin bấm hoàn, nhập lý do (không cần mã tham chiếu).
2. Gọi `refund()`; lỗi gọi API → 502, không đổi gì.
3. `succeeded` → làm như bước 4–5 của payOS, `amountRefunded = amount`; audit ghi id refund.
4. `pending` / `requires_action` → ghi audit "refund requested", trả `{ status: "pending" }`; webhook `charge.refunded` hoàn tất qua `apply_payment_event`.
5. `failed` / `canceled` → 502 `REFUND_FAILED`, không đổi gì.
6. Webhook `charge.refunded` đến sau khi admin đã đánh dấu: payment đã `refunded` → `ignored_out_of_order`, vô hại.
7. `refund.failed` về sau (hiếm): log cảnh báo; admin xử lý trong Stripe Dashboard.

**Mock:** như payOS nhưng bỏ bước kiểm `fetchStatus`.

### 6.8 Cấu hình và môi trường

| Biến | Ý nghĩa |
|---|---|
| `PAYMENT_METHODS` | Phương thức nhận đơn mới. Production hiện `vietqr`; local `vietqr,card` |
| `PAYMENT_PROVIDER` | Provider cho VietQR: `payos` ở production, `mock` ở staging và local |
| `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` | Kênh payOS; production và local dùng kênh riêng |
| `STRIPE_SECRET_KEY` | `sk_live_` / `rk_live_` ở production, `sk_test_` / `rk_test_` ở nơi khác |
| `STRIPE_WEBHOOK_SECRET` | `whsec_` của endpoint; local lấy từ `stripe listen` |

- `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` và `STRIPE_MCP_KEY` app không dùng.
> Update: the app now uses `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (Stripe.js card form); see [docs/payments.md](../../payments.md) and [2026-11-28-checkout-page-design.md](2026-11-28-checkout-page-design.md).
- Khoá test ở `.env.local`, khoá live ở `.env.production` và Vercel Production, đúng quy ước dự án.
- Production lúc này: `PAYMENT_METHODS=vietqr`. Khoá `rk_live_` có thể để sẵn, nhưng không đặt `STRIPE_WEBHOOK_SECRET` cho tới khi bật thẻ; thiếu nó thì provider `stripe` tắt hẳn (cả webhook), và `envCheck` chỉ cảnh báo vì `card` không có trong `PAYMENT_METHODS`.
- Bật thẻ ở production sau này: tạo endpoint webhook live, đặt `STRIPE_WEBHOOK_SECRET`, thêm `card` vào `PAYMENT_METHODS`, redeploy. Không cần đổi code.
- Production: Vercel (Fluid compute) + Neon + Upstash + Inngest. Route webhook chạy runtime Node.
- Staging (Vercel Preview): URL đổi theo bản deploy và có thể bị Deployment Protection chặn, nên cả payOS và Stripe không gọi webhook tới được. Staging giữ `mock`, không bật thẻ.
- Local: payOS qua tunnel; Stripe qua `stripe listen --forward-to localhost:3000/api/webhooks/payments/stripe`.
- `lib/envCheck.mjs`, ở môi trường deployed:
  - `PAYMENT_METHODS` có giá trị lạ → lỗi.
  - `vietqr` trong `PAYMENT_METHODS`, `PAYMENT_PROVIDER=payos` mà thiếu khoá payOS → lỗi.
  - `card` trong `PAYMENT_METHODS` mà Stripe chưa bật (thiếu khoá, thiếu `STRIPE_WEBHOOK_SECRET`, sai chế độ) → lỗi.
  - `card` không có trong `PAYMENT_METHODS` mà `STRIPE_SECRET_KEY` có, thiếu `STRIPE_WEBHOOK_SECRET` → chỉ cảnh báo ("card payments off").
  - Production với khoá `_test_` → lỗi.
  - Có provider thật mà Inngest chưa bật → lỗi.
  - Ngoài production với khoá `_live_` → fatal.
- Đăng ký webhook:
  - payOS: script `scripts/payos-confirm-webhook.mjs`.
  - Stripe: tạo endpoint trong Dashboard `https://<domain>/api/webhooks/payments/stripe`, chọn đúng 7 sự kiện ở 6.3 (sáu sự kiện trong bảng ánh xạ và `refund.failed`), chép `whsec_` vào Vercel. Ghi trong runbook.

### 6.9 Kiểm thử

- Unit payOS: ký tạo link, kiểm chữ ký webhook với payload mẫu; chữ ký sai, thiếu trường, `code` khác `"00"`, `null`, mảng lồng; `createCheckout` / `fetchStatus` với `fetch` giả (thành công, `code` lỗi, 4xx, 5xx, 429, timeout).
- Unit Stripe: chữ ký nhiều `v1` (một đúng một sai), quá 5 phút, thiếu header; mã hoá form khoá lồng; từng dòng bảng ánh xạ 6.3; sự kiện charge đọc PaymentIntent; khoá sai chế độ thì tắt.
- Integration (DB thật): webhook mỗi provider cấp quyền một lần; trùng là `duplicate`; lệch số tiền; sync từng trạng thái; webhook và sync đồng thời chỉ một entitlement; đối soát cô lập lỗi; hoàn đơn mỗi provider; Stripe `charge.refunded` thu hồi quyền; dispute thu hồi quyền.
- Không có test tự động chạm provider thật. Smoke test tay sau mỗi lần deploy đụng tới payment: payOS một giao dịch nhỏ thật; Stripe ở local với thẻ test `4242 4242 4242 4242` và `stripe listen`.

## 7. Đánh đổi khi chạy production

| Vấn đề | Lựa chọn | Cái giá |
|---|---|---|
| Thẻ tạm tắt ở production | `PAYMENT_METHODS=vietqr`; code Stripe chỉ chạy ở local / test mode | Lỗi chỉ lộ ra ở production (khoá live, endpoint live, quyền restricted key) sẽ xuất hiện lần đầu khi bật thẻ. Bật lần đầu phải smoke test bằng thẻ thật |
| Stripe không mở cho doanh nghiệp Việt Nam | Thiết kế chạy với khoá test; bật live cần pháp nhân ở nước Stripe hỗ trợ | Không có pháp nhân đó thì thẻ chỉ chạy được ở test mode. Có thì tiền về tài khoản nước ngoài, quy đổi từ VND mất phí |
| Mức tối thiểu của Stripe | Ẩn thẻ khi giá dưới 15.000đ | Khoá rẻ chỉ mua được bằng VietQR. Tiền thanh toán về không phải USD thì mức tối thiểu khác, phải chỉnh hằng số |
| payOS không có sandbox | Test tự động dùng `mock` và vector mẫu | Thay đổi phía payOS chỉ lộ ra ở production |
| payOS không rõ chính sách gửi lại | Sync khi mở trang đơn + đối soát hàng giờ | Xấu nhất chờ 1 giờ. Đối soát 5 phút sẽ đốt hết CU-hours Neon Free |
| payOS không có API hoàn | Chuyển khoản tay, admin ghi nhận | Chậm, dễ sai người nhận |
| Không dùng SDK Stripe | `fetch` + form encoding tự viết | Tự theo dõi thay đổi API; phiên bản API theo mặc định tài khoản, đổi mặc định là đổi hành vi |
| Hai đơn khi đổi phương thức | Không chặn | Trả cả hai thì phải hoàn một đơn |
| Dispute thẻ | Thu hồi quyền khi mở dispute | Thắng dispute không tự trả lại quyền; admin cấp lại bằng tay. Phí dispute do Stripe thu |
| Trang thanh toán ngoài site | Hosted checkout | Không kiểm soát giao diện bước trả tiền |
| Hạn mức gói payOS | 502 khi tạo link | Hết hạn mức là ngừng bán VietQR, không cảnh báo trước |
| Hosting | Giữ nguyên | Vercel Hobby cấm thương mại; Neon Free tạm dừng DB thì webhook 5xx (Stripe tự gửi lại, payOS chỉ còn đường đối soát) |
| Thuế, hoá đơn | Ngoài phạm vi | Thu tiền thật có nghĩa vụ thuế |
| Lộ secret | Mỗi môi trường khoá riêng; chế độ khoá kiểm lúc khởi động | Có checksum payOS hay `whsec_` thì giả được webhook. Có `sk_live_` thì hoàn và đọc được mọi giao dịch: chỉ đặt trong Vercel Production |

## 8. Để lại cho người thực hiện

- Cách dựng URL trang đơn theo locale.
- Vị trí hằng số dùng chung (`ORDER_TTL_MINUTES`, `STRIPE_MIN_AMOUNT_VND`).
- Chữ trên giao diện (en, vi) cho hai nút phương thức, "đang xác nhận thanh toán", hộp hoàn tiền; theo quy ước i18n và UI của dự án.
- Cách trang đơn gọi sync và làm mới dữ liệu.
- Nội dung runbook.

## 9. Quyết định của người viết (chủ dự án chưa xác nhận từng mục)

- Hosted checkout cho cả hai provider.
- Tự viết `fetch` + HMAC, không cài `@payos/node` hay `stripe`.
- Không migration.
- `method` mặc định `vietqr`; ẩn thẻ dưới 15.000đ.
- `PAYMENT_METHODS` chỉ chặn đơn mới; webhook và đối soát theo khoá của provider.
- Nhận cả restricted key `rk_` cho Stripe.
- Sync khi mở trang đơn + đối soát hàng giờ trong `sweeper`, giới hạn 7 ngày.
- Staging giữ `mock`, không bật thẻ.
- Hoàn payOS tay; hoàn Stripe qua API, đánh dấu ngay khi `succeeded`, chờ webhook khi `pending`.
- Hoàn một phần Stripe bị bỏ qua.
- Dispute: chỉ thu hồi quyền khi mở.
- Không chặn hai đơn khi đổi phương thức.
