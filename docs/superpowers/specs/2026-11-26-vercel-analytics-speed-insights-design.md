# Vercel Web Analytics và Speed Insights

Ngày: 2026-11-26. Kích thước: thay đổi nhỏ (thiết kế ngắn).

## Mục đích

Có insight theo dõi tốt hơn về traffic và tốc độ thực tế ở trình duyệt người học: lượt xem, nguồn truy
cập, quốc gia, thiết bị, Core Web Vitals (LCP, INP, CLS) theo route. Hiện app chưa đo gì phía trình
duyệt. Funnel học tập (đăng ký, ghi danh, hoàn thành bài, nộp challenge, thanh toán) đã có trong
PostgreSQL và trang admin (`content-kpis`, dashboard), không lặp lại ở đây.

## Mục tiêu

- Bật Vercel Web Analytics và Speed Insights cho mọi trang learner (`app/[locale]`).
- Không URL nào chứa bí mật rời khỏi trình duyệt.
- Không tải script khi app không chạy trên Vercel.

## Không làm

- Custom event (`track()`), cả client lẫn server: cần gói Pro và trùng dữ liệu DB (hướng B, có thể làm
  sau trên nền này).
- `/admin` và `/studio`: ít người dùng, `/admin` có CSP report-only với `strict-dynamic`.
- Banner xin đồng ý cookie: Web Analytics không dùng cookie.

## Phản mục tiêu (chạy được vẫn là hỏng)

- Một `token`, `secret`, `code` hay email xuất hiện trong dashboard Vercel.
- Docker hoặc loadtest gọi `/_vercel/insights/*` hay `/_vercel/speed-insights/*` và nhận 404.
- Script làm chậm trang hoặc gây lỗi hydration.

## Ràng buộc

- `components/layouts/appDocument.jsx` dùng chung cho cả ba root layout; không gắn ở đó.
- `beforeSend` là hàm, nên phải nằm trong client component.
- URL có bí mật hiện tại: `/auth/verify-email?token=…`, `/auth/link/confirm?token=…&mode=…&provider=…`.

## Các hướng đã cân nhắc

| Hướng | Nội dung | Đánh đổi |
|---|---|---|
| **A (chọn)** | Hai component, lọc URL, chỉ trên Vercel | Ít code, không cookie; không có funnel trong Vercel |
| B | A + `track()` phía server ở 4-5 mốc | Cần Pro; đếm hai nơi, số sẽ lệch DB |
| C | A + event phía client | Bị ad-blocker chặn, vẫn trùng DB; loại |

Người dùng chọn A.

## Thiết kế

1. **`components/analytics/vercelInsights.jsx`** (`'use client'`): render `<Analytics />` từ
   `@vercel/analytics/next` và `<SpeedInsights />` từ `@vercel/speed-insights/next`, cả hai nhận cùng
   một `beforeSend`.
2. **`beforeSend`**: parse `event.url`, xóa query `token`, `secret`, `code`, `email` (và xóa hash), trả
   về event với URL đã lọc. Hàm thuần, export riêng để test.
3. **`app/[locale]/layout.jsx`**: thêm `{process.env.VERCEL && <VercelInsights />}` cạnh `children`
   bên trong `<AppDocument>`. Layout là server component, `VERCEL=1` có sẵn lúc build và runtime trên
   Vercel, không có trong Docker.
4. **Test**: unit test cho `beforeSend` (URL có `token` bị xóa, query khác giữ nguyên, URL không query
   giữ nguyên).
5. **Docs**: một đoạn trong `docs/environments.md`: bật Web Analytics và Speed Insights trong Vercel
   (Project > Analytics, Project > Speed Insights), danh sách query bị lọc.

## Quyết định của mình (người dùng kiểm lại khi đọc)

- Gắn ở `app/[locale]/layout.jsx`, không ở `appDocument.jsx`, để loại `/admin` và `/studio`.
- Danh sách query bị lọc: `token`, `secret`, `code`, `email`; xóa luôn hash.
- `sampleRate` của Speed Insights để mặc định (1); hạ khi chạm giới hạn gói.
- Bật theo `process.env.VERCEL`, nên Preview deployment cũng gửi dữ liệu (Vercel tách theo môi
  trường trong dashboard).

## Để lại cho người làm

- Kiểm tra trên một Preview deployment: request tới `/_vercel/insights/view` có URL đã lọc khi mở
  `/auth/verify-email?token=x`.
- Bật hai tính năng trong Vercel dashboard (việc của người dùng, cần quyền project).
