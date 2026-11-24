# Kế hoạch: thiết kế lại toaster theo chủ đề và nội dung

## 1. Hiện trạng

- Một vùng toast duy nhất: `AppToaster` trong [components/ui/alert.jsx](../components/ui/alert.jsx), bọc Sonner ở [components/shadcn/sonner.jsx](../components/shadcn/sonner.jsx). Kiểu dáng trong `.app-toaster` ở [app/globals.css](../app/globals.css) (đang chưa commit: lưới icon/nội dung/đóng, icon nằm trong vòng tròn màu nhạt, nút action `primary-soft`, mobile canh giữa phía trên).
- Mọi toast đi qua `notify(status, message, { callback, id, actionLabel, description, preview, severity })`. Chỉ có 4 loại: `success`, `info`, `warning`, `error`. Loại được suy ra từ HTTP status.
- Khoảng 70 chỗ gọi. Nội dung thực tế chia thành 5 nhóm:

| Nhóm | Ví dụ | Hiện hiển thị | Vấn đề |
|---|---|---|---|
| A. Phản hồi thao tác | "Saved", "Comment hidden", "Đã sao chép liên kết" | success, chỉ tiêu đề | Ổn. Chiếm đa số. |
| B. Lỗi / cảnh báo | lỗi server, tệp đính kèm bị từ chối, bản nháp xung đột | error (5xx) / warning (còn lại) | 4xx do người dùng (validation) và 409 xung đột cùng một kiểu warning; lỗi tự tắt sau 4 s, dễ bỏ lỡ. |
| C. Phần thưởng học tập | `+20 điểm · +50 EXP`, thành tựu, lên hạng (`RankUpWatcher`, `announceRewards`) | success: dấu tích xanh, giống hệt "Saved" | Mất cảm giác "được thưởng". Không dùng token `--xp` / `--xp-soft` và các icon `LuCoins`, `LuAward`, `LuCrown` đã có. Một lần hoàn thành có thể bắn 3 toast cùng lúc (điểm, thành tựu, hạng). |
| D. Tin nhắn thời gian thực | tin nhắn mới, lời mời nhắn tin (`messageToast`) | info: icon chữ "i" xanh, nút "Mở" | Trông như thông báo hệ thống, không như tin nhắn. Không có người gửi. |
| E. Hệ thống / phiên | thông báo từ `sessionWatcher`, announcement gửi chưa xác nhận | success/warning | Ít, giữ nguyên. |

## 2. Mục tiêu

1. Nhìn icon và màu là biết loại nội dung trong một giây: thao tác xong, có lỗi, được thưởng, có tin nhắn.
2. Toast phần thưởng mang màu và icon của hệ thống EXP/điểm, nhất quán với `LevelBadge` và `ExpBar`.
3. Toast tin nhắn trông như tin nhắn.
4. Không đổi chữ ký `notify` / `showAlert`. Các chỗ gọi nhóm A, B, E không phải sửa.

Ngoài phạm vi: dịch chuỗi tiếng Anh cứng trong trang admin; đổi thư viện; thêm hàng đợi thông báo.

## 3. Thiết kế

### 3.1 Thêm tuỳ chọn `kind` cho `notify`

`kind` là chủ đề nội dung, tách khỏi `type` (mức độ của Sonner):

| `kind` | `type` Sonner | Icon | Nền icon | Thời lượng |
|---|---|---|---|---|
| (không có) | theo status như cũ | như hiện tại | như hiện tại | 4 s / 6.5 s có mô tả |
| `reward` | success | `LuSparkles` màu `text-xp` | `--xp-soft` | 5 s |
| `achievement` | success | `LuAward` `text-xp` | `--xp-soft` | 6 s |
| `rank` | success | `LuCrown` `text-xp` | `--xp-soft` | 6 s |
| `message` | info | avatar người gửi (`message.sender.image`, chữ cái đầu khi không có ảnh); `LuMessageCircle` khi payload không có người gửi | `--primary-soft` | 8 s (có action) |

Cài đặt: trong `notify`, nếu có `kind` thì truyền `icon` và `className: "toast-kind-<kind>"` cho `toast[type]`. CSS dùng lại biến `--toast-icon-bg`:

```css
.app-toaster .toast-kind-reward,
.app-toaster .toast-kind-achievement,
.app-toaster .toast-kind-rank { --toast-icon-bg: var(--xp-soft); }
.app-toaster .toast-kind-message { --toast-icon-bg: var(--primary-soft); }
```

### 3.2 Toast phần thưởng (nhóm C)

- Tiêu đề là con số: `+20 điểm · +50 EXP`, chữ `tabular-nums`, số EXP màu `text-xp`.
- Mô tả là ngữ cảnh: "Hoàn thành bài học", "Vượt qua thử thách", "Đăng bài viết" (đang có sẵn ở `title` truyền vào `announceRewards`).
- Gộp: điểm + EXP của cùng một sự kiện là một toast (đã làm qua `id`). Thành tựu và lên hạng giữ toast riêng nhưng dùng `kind` riêng để phân biệt.
- Khi có hộp thoại lên level (`LevelUpDialog`), không đổi: hộp thoại vẫn là khoảnh khắc chính.
- Hiệu ứng: một lần "pop" nhẹ của icon (scale 0.8 → 1, 200 ms), tắt khi `prefers-reduced-motion: reduce`. Không confetti, không âm thanh/rung.

### 3.3 Toast tin nhắn (nhóm D)

- Tiêu đề = tên người gửi / tên nhóm (giữ), mô tả = xem trước 2 dòng (giữ `toast-preview`).
- Avatar người gửi thay cho "i" (nhóm: avatar người gửi, tiêu đề tên nhóm). Payload rút gọn (tin quá lớn cho Pusher) thêm `senderImage` để vẫn có avatar. Lời mời nhắn tin ẩn danh dùng icon bong bóng chat, không avatar.
- Nút "Mở" giữ nguyên vị trí dưới cột chữ.

### 3.4 Lỗi và cảnh báo (nhóm B)

- `error`: thời lượng 8 s (đang 4 s); lỗi có mô tả không tự tắt khi con trỏ đang ở trong toast (Sonner đã có, giữ).
- Thêm viền trái 3 px màu loại cho `error` và `warning` để phân biệt nhanh với success khi chồng nhiều toast. Success/info không có viền, giữ nhẹ.
- Không đổi cách suy loại từ status.

### 3.5 Chồng toast

- `visibleToasts={3}` (mặc định Sonner), `expand={false}`: giữ.
- Kiểm tra trường hợp hoàn thành thử thách: phần thưởng + thành tựu + lên hạng phải đọc được khi chồng (rê chuột mở rộng).

## 4. Các bước

1. `components/ui/alert.jsx`: thêm `kind` vào `notify` (map → icon, className, thời lượng). Cập nhật JSDoc.
2. `app/globals.css`: thêm biến thể `.toast-kind-*`, viền trái error/warning, animation icon có `prefers-reduced-motion`.
3. `components/ui/level.jsx` (`RankUpWatcher`): truyền `kind: "rank"`, `"achievement"`, `"reward"`; tách chuỗi thành tiêu đề số + mô tả ngữ cảnh. Cập nhật key i18n trong `messages/{en,vi}/shell` nếu tách chuỗi.
4. `lib/chat/messageToast.js` trả thêm `image`; `services/chatRealtime.service.js` thêm `senderImage` vào payload rút gọn; `components/realtime/userRealtimeBridge.jsx` truyền `kind: "message"` và `image`.
5. Test: mở rộng `__tests__/notifications/toast.test.js` cho `kind` (icon, className, duration); kiểm tra `__tests__/chat/messageToastBridge.test.jsx` vẫn qua.
6. Kiểm tra trực quan qua Claude in Chrome trên dev server: sáng/tối, desktop (dưới phải), mobile 375 px (trên giữa), màn hình chạm (`--toast-control` 2.25rem), từng nhóm A–D và một chồng 3 toast. Đo tương phản `text-xp` trên `--xp-soft` ở cả hai theme.

## 5. Quyết định

- Payload `chat-message` có avatar người gửi: toast tin nhắn dùng avatar.
- Không âm thanh, không rung cho phần thưởng.
