// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "HTTP caching và stale-while-revalidate",
    description:
        "Rice Rocket revalidate các bundle có hash ở mọi lượt truy cập, phải chờ hàng phút để chỉnh sửa menu hiện ra, và có lần để CDN đưa giỏ hàng của khách này cho khách khác. Bạn sẽ học cách trình duyệt và CDN quyết định lưu, dùng lại và revalidate một response, stale-while-revalidate mang lại gì, và cách CDN-Cache-Control cho CDN các quy tắc riêng của nó.",

    scenario: {
        role: "Lập trình viên frontend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Ứng dụng đặt món chạy trên Next.js phía sau một CDN. Lưu lượng giờ trưa đẩy phần lớn request menu về origin, khách quay lại không tải lại gì nhưng vẫn phải chờ một round trip cho mỗi bundle, và một quy tắc CDN được thêm vào để tăng tốc đã phục vụ giỏ hàng được cache chéo giữa các khách trong 30 giây.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
$ curl -sI https://ricerocket.vn/_next/static/chunks/app-3f9a1c.js | grep -i cache
cache-control: public, max-age=0, must-revalidate          # 304 round trip on every visit
$ curl -sI https://ricerocket.vn/api/restaurants/42/menu | grep -i -E 'cache|age'
cache-control: public, max-age=300                          # browsers keep old prices for 5 min
x-cache: HIT
$ curl -sI -H 'Cookie: session=...' https://ricerocket.vn/api/cart | grep -i cache
cache-control: public, max-age=30                           # the CDN stores one customer's cart
x-cache: HIT`, "terminal"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Hai cache, hai chủ sở hữu khác nhau.** Cache của trình duyệt thuộc về một người dùng; CDN thì dùng chung cho mọi người. Một cache dùng chung lưu response theo URL (cộng `Vary`), nên mọi thứ mang tính cá nhân phải nằm ngoài nó: `private` (chỉ trình duyệt) hoặc `no-store` (không ở đâu cả).",
            "**Độ tươi.** Một response đã lưu còn tươi khi tuổi của nó dưới `max-age` (trình duyệt) hoặc `s-maxage` (cache dùng chung, vốn ưu tiên nó hơn `max-age`). Response còn tươi được dùng lại mà không cần hỏi ai.",
            "**`no-cache` không có nghĩa là \"đừng cache\".** Nó nghĩa là cứ lưu, nhưng phải validate trước mỗi lần dùng lại: cache gửi `If-None-Match` kèm `ETag` và nhận về một `304 Not Modified` rất nhỏ khi không có gì thay đổi. `no-store` mới là thứ cấm lưu.",
            "**`stale-while-revalidate=N`** (RFC 5861): trong N giây sau khi trở nên cũ, cache có thể trả lời ngay bằng bản đã lưu và làm mới nó ở chế độ nền, nên không người dùng nào phải chờ origin chừng nào vẫn còn lượt truy cập.",
            "**`immutable`** báo cho trình duyệt rằng một response còn tươi sẽ không bao giờ thay đổi, nên ngay cả khi reload cũng không revalidate nó. Điều này chỉ an toàn với các file có URL thay đổi theo nội dung, như các file `/_next/static/` có hash của Next.js.",
            "**`CDN-Cache-Control`** (RFC 9213, được Vercel, Cloudflare và Fastly hỗ trợ) cho CDN các directive riêng của nó, nên CDN có thể giữ menu trong 60 s trong khi trình duyệt vẫn kiểm tra mỗi lần.",
        ]),

        h2("Áp dụng vào dự án"),
        code("js", `
import { NextResponse } from "next/server";

export function middleware(request) {
  const response = NextResponse.next();
  for (const [name, value] of Object.entries(cachingHeaders(request.nextUrl.pathname))) {
    response.headers.set(name, value);
  }
  return response;
}

function cachingHeaders(path) {
  if (path.startsWith("/_next/static/")) return { "Cache-Control": "public, max-age=31536000, immutable" };
  if (/^\\/api\\/restaurants\\/[^/]+\\/menu$/.test(path)) {
    return { "Cache-Control": "no-cache", "CDN-Cache-Control": "max-age=60, stale-while-revalidate=300" };
  }
  if (path === "/api/cart") return { "Cache-Control": "private, no-store" };
  if (path.startsWith("/restaurants/")) return { "Cache-Control": "no-cache" };
  return { "Cache-Control": "no-store" };
}`, "middleware.js"),
        callout("info", "Quy tắc nằm ở đâu",
            "Next.js tự đặt header cho file tĩnh và cho các route được cache, và một mục `headers()` trong `next.config.js` là một chỗ khác để đặt chúng. Hãy giữ một nguồn dữ liệu gốc cho mỗi route, và kiểm tra response cuối cùng bằng `curl -I`, vì một quy tắc CDN hay một mặc định của framework có thể ghi đè thứ bạn đã viết."),

        h2("Kiểm chứng"),
        code("bash", `
curl -sI https://ricerocket.vn/_next/static/chunks/app-3f9a1c.js | grep -i cache-control
# cache-control: public, max-age=31536000, immutable
curl -sI https://ricerocket.vn/api/restaurants/42/menu | grep -i -E 'cache-control|age|x-cache'
# cache-control: no-cache          (the CDN-Cache-Control header may be stripped before the browser)
# age: 74
# x-cache: STALE                   (header names differ per CDN; illustrative)
curl -sI -H 'Cookie: session=...' https://ricerocket.vn/api/cart | grep -i -E 'cache-control|x-cache'
# cache-control: private, no-store
# x-cache: MISS`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`immutable` trên một file có tên không đổi.** Một logo ở `/logo.png` với `max-age, immutable` một năm sẽ không cập nhật được cho khách quay lại. Chỉ các URL có fingerprint mới được thời hạn dài.",
            "**Dữ liệu cá nhân thiếu `private`.** Mọi response được quyết định bởi một cookie hay một header `Authorization` đều có thể bị cache dùng chung lưu lại nếu nó được đánh dấu `public` kèm một thời hạn. Hãy grep log CDN để tìm các HIT trên những route cần xác thực.",
            "**Nghĩ rằng purge sẽ tới được trình duyệt.** Purge CDN không làm gì với các bản sao đã nằm trong trình duyệt; đó là lý do menu là `no-cache` với trình duyệt và chỉ CDN giữ nó trong 60 s.",
        ]),

        challenge("chal_quiz_fwp_171"),
        p("Giờ hãy đặt các header. Trình soạn thảo chứa `cachingHeaders` với các quy tắc bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại cấu hình cũ. Chạy code phát các dòng thời gian request của nhiều khách hàng qua trình duyệt của họ, CDN và origin."),
        challenge("chal_coding_fwp_172"),
    ],
});
