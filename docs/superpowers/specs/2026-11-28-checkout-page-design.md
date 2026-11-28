# Trang thanh toán và thông báo lỗi — thiết kế

Ngày: 2026-11-28. Trạng thái: chờ duyệt. Tiếp nối `2026-11-27-payos-payment-design.md` (gọi tắt "spec thanh toán").

## 1. Mục đích

Chủ dự án muốn người mua trả tiền trong giao diện của app, không bị đẩy sang trang của Stripe hay payOS ngay khi bấm, và chưa tạo đơn hay giao dịch nào cho tới khi họ điền xong và bấm xác nhận. Kèm theo: hộp báo lỗi mua hàng hiện tương phản thấp và lệch bố cục ở màn hình nhỏ.

## 2. Mục tiêu, ngoài phạm vi, điều không được xảy ra

Mục tiêu:

- Trang khoá học chỉ còn một nút "Thanh toán" (cùng nút "Đổi bằng điểm" nếu có). Nút này mở trang thanh toán của app.
- Trang thanh toán cho chọn "Chuyển khoản VietQR" hoặc "Thẻ quốc tế".
- Thẻ: form trong app (số thẻ, hạn, CVC); chỉ khi bấm "Thanh toán" mới tạo đơn và giao dịch Stripe.
- VietQR: bấm "Tạo mã QR" mới tạo đơn; mã QR hiện ngay trong trang.
- Lỗi mua hàng: toast trên mobile; hộp đủ tương phản trên tablet và desktop.

Ngoài phạm vi:

- Ví điện tử, Apple Pay / Google Pay, lưu thẻ, mua nhiều khoá.
- Đổi bằng điểm (giữ nguyên `RedeemDialog`).
- Admin, hoàn tiền tay payOS, đối soát: giữ nguyên, trừ phần Stripe đổi theo mục 6.4.

Điều không được xảy ra:

- Số thẻ, hạn, CVC đi qua server hoặc nằm trong DOM của app (chỉ trong iframe Stripe).
- Tạo đơn hay giao dịch khi người mua mới mở trang hoặc mới chọn phương thức.
- Mất bất biến của spec thanh toán: tiền đã nhận phải kết thúc ở "có quyền" hoặc "đánh dấu cần hoàn"; không cấp quyền hai lần.

## 3. Hiện trạng

- `components/commerce/purchaseActions.jsx`: hai nút theo `money.methods` (`vietqr`, `card`); `startCheckout(method)` gọi `POST /api/commerce/checkout` rồi `window.location.assign(checkoutUrl)`. Lỗi hiện bằng `PurchaseProblem` (nền `destructive-soft/50`, chữ phụ `muted-foreground`, nút "Thử lại" outline) nằm chung hàng nút (`order-1 basis-full max-w-xl`).
- `components/ui/alert.jsx`: `notify(status, message, { callback, actionLabel, description, id })` — toast Sonner của app, `AppToaster` ở `bottom-right`, toast có action giữ 8 giây.
- Stripe (`services/payments/stripe.js`): Checkout Session hosted; webhook `checkout.session.*`, `charge.refunded`, `charge.dispute.created`, `refund.failed`; `fetchStatus` và `refund` đọc session.
- payOS (`services/payments/payos.js`): `createCheckout` trả `{ providerRef: paymentLinkId, checkoutUrl }`; API của payOS còn trả `qrCode` (chuỗi VietQR) nhưng đang bị bỏ.
- Có sẵn: gói `qrcode`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` trong env, route `app/[locale]/checkout/mock/[orderId]`.
- Chưa có: `@stripe/stripe-js`, `@stripe/react-stripe-js`.

## 4. Các hướng đã cân nhắc (form thẻ)

| Hướng | Mô tả | Đánh đổi |
|---|---|---|
| **A. Stripe Elements tách ô + tạo PaymentIntent khi bấm (chọn)** | Form của app; ô số thẻ/hạn/CVC là iframe Stripe; Elements khởi tạo không cần client secret (`mode: "payment"`, amount, currency); bấm "Thanh toán" mới gọi server tạo đơn và PaymentIntent, rồi `stripe.confirmCardPayment` | Đúng ý "chỉ gọi khi xong", giao diện tự chỉnh. Phần Stripe chuyển từ Checkout Session sang PaymentIntent; thêm 2 gói npm |
| B. Embedded Checkout | Form của Stripe nhúng trong trang | Ít sửa backend; giao diện là của Stripe; session tạo ngay khi mở trang |
| C. Ô input tự viết | Số thẻ về server | Loại: số thẻ chạm server, vi phạm điều kiện Stripe |

Chủ dự án chọn A.

## 5. Quyết định giao diện (chủ dự án đã chọn trên mockup)

- **Bố cục trang thanh toán:**
  - Từ `lg` (≥ 1024px): hai cột — form bên trái (chọn phương thức, form thẻ hoặc khối VietQR, nút cuối), tóm tắt đơn bên phải (ảnh, tên khoá, giá, tổng).
  - Dưới `lg` (tablet, mobile): một cột hẹp — tóm tắt đơn gọn ở đầu, rồi chọn phương thức, form, nút "Thanh toán" toàn chiều rộng.
- **Chọn phương thức:** hai lựa chọn kiểu radio-card ("Chuyển khoản VietQR" · "Mã QR", "Thẻ quốc tế" · "Visa · Mastercard"); chỉ hiện phương thức có trong `money.methods`; một phương thức thì chọn sẵn và ẩn bộ chọn.
- **Form thẻ:** nhãn "Số thẻ", "Hết hạn", "CVC"; ba ô Stripe Elements riêng; nút "Thanh toán 249.000 ₫"; dòng chú thích "Số thẻ do Stripe xử lý, CodeDev không lưu". Không có ô "Tên chủ thẻ" (quyết định của người viết: Stripe không bắt buộc, bớt một ô).
- **VietQR:** trước khi bấm: một dòng giải thích (hiệu lực 30 phút, mở quyền ngay khi ngân hàng xác nhận) và nút "Tạo mã QR · 249.000 ₫". Sau khi bấm: mã QR, số tiền, nội dung chuyển khoản, đồng hồ đếm ngược tới `expiresAt`, dòng "Đang chờ ngân hàng xác nhận…", nút phụ "Mở trang payOS".
- **Lỗi mua hàng (cả trang khoá học và trang thanh toán):**
  - Dưới `md` (< 768px): toast qua `notify` (đỏ/error), mô tả ngắn, cùng `id` để lỗi mới thay toast cũ. Mỗi lỗi có đúng một bước tiếp, thành action của toast: `ALREADY_OWNED` → "Vào học", `OFFER_UNAVAILABLE`/`COURSE_UNAVAILABLE` → "Tải lại giá", `IDEMPOTENCY_CONFLICT` → "Xem đơn hàng", lỗi thử lại được → "Thử lại"; `RATE_LIMITED` không có action. Toast có action giữ 8 giây (như `notify` hiện có).
  - Áp dụng cho mọi chỗ dùng `PurchaseProblem` (trang khoá học: lỗi tải, lỗi kiểm quyền, lỗi đăng ký khoá miễn phí; trang thanh toán). `PurchaseProblem` tách thành component dùng chung trong `components/commerce`.
  - Từ `md`: hộp `PurchaseProblem` ở hàng riêng, toàn chiều rộng khung chứa; trên trang thanh toán đặt ở đầu form. Nền đặc (`destructive-soft`, bỏ `/50`), viền `destructive` rõ hơn, chữ phụ đủ tương phản (≥ 4.5:1 ở cả light và dark). Nút "Thử lại": đỏ đặc, chữ trắng (phương án 1), màu đủ AA — dùng token `destructive` nếu đạt, không thì một token mới cho nền nút (dark `#dc2626` đã đo đạt).
  - Ghi chú `checkoutNote` (thanh toán chưa mở) giữ dạng hiện tại.

## 6. Thiết kế kỹ thuật

### 6.1 Luồng và route

- Trang mới `app/[locale]/checkout/[courseId]/page.jsx` (cần đăng nhập; chưa đăng nhập thì về trang đăng nhập như các trang cần auth khác). Trang đọc chi tiết khoá học qua `useCourseDetails` hoặc dữ liệu server sẵn có (có `offers.money.methods`, `owned`).
- Khoá đã sở hữu, không bán, hay không còn phương thức nào: hiện trạng thái tương ứng và nút về trang khoá học, không render form.
- Nút "Thanh toán" trên trang khoá học = link tới `/checkout/<courseId>` (không gọi API). `startCheckout` và hai nút phương thức bị bỏ khỏi `purchaseActions.jsx`.
- Khoá idempotency: một khoá cho mỗi phương thức, sống trong trang thanh toán; giữ quy tắc hiện tại (bỏ khoá khi `IDEMPOTENCY_CONFLICT` hoặc `PROVIDER_UNAVAILABLE`).

### 6.2 API checkout

`POST /api/commerce/checkout` giữ đầu vào `{ courseId, idempotencyKey, method }`. Đầu ra theo provider:

- `{ orderId, kind: "redirect", checkoutUrl }` — mock (giữ trang mock hiện có).
- `{ orderId, kind: "qr", qrCode, checkoutUrl, amountMinor, currency, description, expiresAt }` — payOS. `qrCode`, `description` lấy từ phản hồi tạo link, không lưu DB.
- `{ orderId, kind: "card", clientSecret, amountMinor, currency }` — Stripe.
- `{ orderId, kind: "order" }` — không còn gì để trả (PaymentIntent đã `succeeded`/`canceled`); trang chuyển thẳng tới `/orders/<orderId>`.

Hợp đồng provider: `createCheckout(...)` trả thêm trường tuỳ chọn (`qrCode`, `description`, `clientSecret`); `attachCheckout` vẫn lưu `provider_ref` và `checkout_url` (Stripe: `checkout_url` null). Mọi phản hồi có thanh toán đều kèm `amountMinor`/`currency` của đơn.

Trang xử lý từng `kind`:

- `redirect`, provider mock: chuyển thẳng tới trang mock.
- `redirect`, payOS (đơn tái dùng): không chuyển tự động; hiện khối VietQR với dòng "Mã QR đã tạo trước đó" và nút "Mở trang payOS", không có đồng hồ.
- `qr`: hiện QR như mục 5.
- `card`: xác nhận thẻ như 6.3.
- `order`: chuyển tới trang đơn.
- Lỗi `PAYMENTS_DISABLED`: hiện ghi chú "chưa mở thanh toán" ngay trong khối phương thức, ẩn nút xác nhận.

Đơn `pending` được tái dùng (`create_money_order` trả `reused` + `checkout_url` có sẵn):

- payOS: không có `qrCode` đã lưu → trả `kind: "redirect"` với `checkoutUrl` của payOS.
- Stripe: đọc lại PaymentIntent (`provider_ref`) để lấy `client_secret`; nếu đã `succeeded`/`canceled` thì trả `kind: "order"`.

### 6.2b Đổi phương thức: huỷ đơn cũ (chủ dự án chọn)

Trước khi tạo đơn cho phương thức X, `commerceService.checkout` tìm các đơn `gateway` đang `pending` (chưa quá hạn hoặc đã quá hạn nhưng payment còn `pending`) của cùng người dùng và cùng khoá học, có payment thuộc provider khác X. Với mỗi đơn:

1. Gọi `provider.cancel(providerRef)` nếu provider có:
   - payOS: `POST /v2/payment-requests/{paymentLinkId}/cancel` với `cancellationReason`.
   - Stripe: `POST /v1/payment_intents/{id}/cancel` (`Idempotency-Key: cancel:{piId}`).
   - mock: không có, bỏ bước này.
2. Huỷ thành công (hoặc provider không có `cancel`): đóng đơn qua `applyPaymentEvent` với `payment.cancelled`, `eventId = "{ref}:switch:cancelled"`.
3. Huỷ thất bại (provider báo đã trả, hoặc không gọi được): chạy `syncPayment` cho payment đó. Nếu nó cấp quyền, `create_money_order` sau đó trả 409 `ALREADY_OWNED` và trang hiện "Vào học". Nếu vẫn `pending` (provider lỗi), vẫn tạo đơn mới; quy tắc "đánh dấu cần hoàn" của spec thanh toán bắt trường hợp trả cả hai.

Cùng phương thức thì không huỷ: `create_money_order` đã tái dùng đơn cũ.

Tiền đến muộn cho link đã huỷ (chuyển khoản đã lệnh trước khi huỷ): `apply_payment_event` vẫn cấp quyền với payment `cancelled`; nếu đơn mới cũng đã trả thì đơn sau bị đánh dấu `already_owned_refund_required`. Bất biến không đổi.

Kiểm thử: đổi VietQR → thẻ huỷ link payOS và đóng đơn cũ; huỷ thất bại vì đã trả → cấp quyền, checkout mới trả 409; provider lỗi → vẫn tạo đơn mới; đổi rồi đổi lại không để lại quá một đơn đang chờ.

### 6.3 Thẻ trên client

- Thêm `@stripe/stripe-js` và `@stripe/react-stripe-js`; `loadStripe(NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)` lazy, chỉ trên trang thanh toán.
- Dùng ba Element tách ô (`CardNumberElement`, `CardExpiryElement`, `CardCvcElement`) trong `<Elements stripe={stripePromise} options={{ appearance, locale }}>`, không truyền `mode`/`amount`/`currency` (các tuỳ chọn đó thuộc Payment Element). Ô thẻ không cần client secret lúc gắn vào trang, nên PaymentIntent vẫn chỉ tạo khi bấm. `appearance` lấy màu/font/bo góc từ token của app (light và dark). Nút "Thanh toán" chỉ bật khi cả ba ô báo `complete`.
- Bấm "Thanh toán": khoá nút → gọi API (6.2) → so `amountMinor`/`currency` trong phản hồi với số đang hiển thị; khác thì dừng, báo "Giá đã thay đổi" và tải lại giá (không xác nhận thanh toán) → `stripe.confirmCardPayment(clientSecret, { payment_method: { card: cardNumberElement } })` (Stripe tự hiện 3-D Secure) → thành công thì `router.push("/orders/<orderId>")`; trang đơn đã có sync. Lỗi thẻ (bị từ chối, sai CVC) hiện bằng cơ chế lỗi ở 5, không tạo đơn mới (khoá idempotency giữ nguyên, PaymentIntent dùng lại được).
- Thiếu publishable key, hoặc Stripe.js không tải được: hiện lỗi "Thanh toán thẻ đang không khả dụng" và vẫn cho chọn VietQR.

### 6.4 Stripe phía server: Checkout Session → PaymentIntent

- `createCheckout`: `POST /v1/payment_intents` với `amount`, `currency`, `automatic_payment_methods[enabled]=true` và `automatic_payment_methods[allow_redirects]=never` (phương thức do Dashboard quản lý, không chuyển hướng; chỉ-thẻ do form Elements tách ô đảm bảo), `metadata[orderId]`, `metadata[paymentId]`, `description` = tên khoá; `Idempotency-Key: checkout:{paymentId}` (không còn `expires_at`, nên lỗi idempotency do `expires_at` đổi của spec thanh toán biến mất). Trả `{ providerRef: pi.id, checkoutUrl: null, clientSecret: pi.client_secret }`.
- Webhook (thay các sự kiện `checkout.session.*`):

  | Sự kiện | Sự kiện chuẩn |
  |---|---|
  | `payment_intent.succeeded` | `payment.succeeded`, `amountMinor = amount_received`, `currency` viết hoa, `providerRef = pi.id`, `paymentId = metadata.paymentId` |
  | `payment_intent.payment_failed` | `null` + log id (người mua có thể thử thẻ khác trên cùng PaymentIntent) |
  | `payment_intent.canceled` | `payment.cancelled` |
  | `charge.refunded`, `charge.dispute.created`, `refund.failed` | giữ như hiện tại |
  | PaymentIntent không có `metadata.paymentId` | `null` + cảnh báo (không phải của app) |

- `fetchStatus(piId)`: `succeeded` → `paid` (`amountPaid = amount_received`); `canceled` → `closed`; còn lại → `pending`.
- `refund({ providerRef })`: `POST /v1/refunds` với `payment_intent = providerRef` (bỏ bước đọc session).
- Restricted key cần: PaymentIntents (ghi), Refunds (ghi). Cập nhật `docs/payments.md`: 6 sự kiện mới (3 `payment_intent.*` + 3 giữ lại), quyền key.
- Payment Stripe cũ dạng Checkout Session: production chưa bật thẻ nên không có. Dữ liệu test local có thể còn: `fetchStatus` gọi `/payment_intents/cs_...` sẽ lỗi → đối soát bỏ qua sau 7 ngày như mọi lỗi provider. Không viết code chuyển đổi.
- PaymentIntent không tự hết hạn: đơn hết hạn 30 phút, nhưng người mua trả muộn vẫn được cấp quyền (đúng hành vi hiện có của `apply_payment_event`). Không tự huỷ PaymentIntent (quyết định của người viết).

### 6.5 VietQR trên client

- Mã QR vẽ từ `qrCode` bằng gói `qrcode` (canvas hoặc data URL), có `alt`/nhãn cho trình đọc màn hình; kèm số tiền, nội dung, đồng hồ.
- Trong lúc chờ: poll đơn và gọi sync như trang đơn hàng đang làm (dùng lại hook/logic của `orderStatusPage`, giới hạn 6 lần sync); đơn `completed` thì chuyển sang trang đơn. Hết giờ: thông báo hết hạn và nút "Tạo mã mới" (khoá idempotency mới).

### 6.6 i18n, a11y, kiểm thử

- Mọi chữ mới có trong `messages/en` và `messages/vi`.
- Radio-card dùng nhóm radio có nhãn; nút chính có `aria-busy`; lỗi trong hộp dùng `role="alert"`; toast giữ cách Sonner thông báo.
- Kiểm thử:
  - Unit Stripe adapter: tạo PaymentIntent (form, idempotency), ánh xạ 3 sự kiện `payment_intent.*`, `fetchStatus`, `refund` theo `payment_intent`.
  - Integration: checkout `card` trả `clientSecret` và không lưu `checkout_url`; webhook `payment_intent.succeeded` cấp quyền một lần; `payment_failed` không đóng đơn; tái dùng đơn Stripe trả lại `clientSecret`; payOS trả `qrCode`; tái dùng đơn payOS trả `redirect`.
  - Component: trang thanh toán chỉ gọi API khi bấm nút cuối; một phương thức ẩn bộ chọn; lỗi hiện toast dưới `md` và hộp từ `md`; nút "Thử lại" đỏ đặc.
  - Trình duyệt: thẻ test `4242 4242 4242 4242` và thẻ 3-D Secure `4000 0027 6000 3184` với `stripe.cmd listen`; VietQR qua `mock`; bố cục ở 1280, 768, 375; light và dark.

## 7. Đánh đổi

| Vấn đề | Lựa chọn | Cái giá |
|---|---|---|
| Thêm 2 gói npm của Stripe | Elements là cách duy nhất có form tự thiết kế mà số thẻ không qua server | Phụ thuộc mới; Stripe.js tải từ `js.stripe.com` (cần cho phép trong CSP nếu có) |
| PaymentIntent thay Checkout Session | Viết lại phần Stripe của adapter | Công sửa và test lại phần đã review; webhook endpoint phải đổi danh sách sự kiện |
| QR không lưu DB | Không migration | Tải lại trang mất QR, chỉ còn nút mở trang payOS |
| Toast trên mobile | Dùng toast sẵn có | Toast tự tắt sau 8 giây; lỗi biến mất nếu người dùng không kịp đọc (vẫn bấm lại được) |
| Không huỷ PaymentIntent khi đơn hết hạn | Ít code | Người mua có thể trả sau 30 phút; vẫn được cấp quyền như hiện nay |
| Huỷ đơn cũ khi đổi phương thức | Gọi API huỷ của provider trước khi tạo đơn mới | Thêm một lần gọi provider (chậm hơn khi đổi); payOS/Stripe lỗi thì vẫn có thể còn hai đơn, quy tắc hoàn bắt phần còn lại |

## 8. Để lại cho người thực hiện

- Cách lấy dữ liệu khoá học trên trang thanh toán (server component + hydrate như trang khoá học, hay chỉ client query).
- Giá trị `appearance` cụ thể cho Stripe Elements từ token của app.
- Token màu cho nút "Thử lại" và mức tương phản đo được ở light/dark.
- Cách tách component (trang, bộ chọn phương thức, form thẻ, khối QR, tóm tắt đơn) theo quy ước `components/commerce`.
- Chữ trên giao diện (en, vi) theo quy ước i18n của dự án.

## 9. Quyết định của người viết (chủ dự án chưa xác nhận từng mục)

- Không có ô "Tên chủ thẻ".
- Breakpoint: hai cột từ `lg`, toast dưới `md`.
- Lỗi thẻ bị từ chối không tạo đơn mới; dùng lại PaymentIntent.
- QR không lưu; tải lại trang thì chỉ còn nút mở trang payOS.
- Không tự huỷ PaymentIntent khi đơn hết hạn.
- Trang mock giữ nguyên cho `PAYMENT_PROVIDER=mock`.
- Ba Element thẻ tách ô, không dùng Payment Element.
- Phản hồi checkout kèm số tiền; giá đổi thì dừng trước khi xác nhận thẻ.
- Cách trang xử lý từng `kind` và lỗi `PAYMENTS_DISABLED` (mục 6.2).
- Toast mobile: mỗi lỗi một action; áp dụng cho mọi chỗ dùng `PurchaseProblem`.
