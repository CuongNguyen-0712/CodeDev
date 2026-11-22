// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tách dữ liệu công khai được cache khỏi dữ liệu cá nhân",
    description:
        "Một response của trang khóa học trộn dữ liệu khóa học với tiến độ và giá sau mã giảm giá của người học đã được đánh dấu public trong năm phút, và CDN phục vụ trang của một người học cho tất cả mọi người. Bản hotfix tắt cache và nhân tải database lên nhiều lần. Bạn sẽ học cách xếp mỗi field vào nhóm công khai hoặc cá nhân, chỉ cache phần công khai (dùng chung, có tag, có thời hạn), tải phần cá nhân theo từng request rồi ghép chúng lại, trong Next.js 16 bằng một hàm được cache cộng một component động và qua HTTP bằng Cache-Control đúng, và chứng minh rằng dữ liệu của không người học nào đến được tay người khác.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Một bản release thêm một bảng thông tin người học vào trang khóa học: \"Đã đăng ký học, hoàn thành 35%\" cho người học đã đăng ký và giá sau mã giảm giá của người học cho những người còn lại. Trong vòng một giờ, bộ phận hỗ trợ nhận ticket từ những người học thấy \"Đã đăng ký học, hoàn thành 35%\" trên một khóa học họ chưa từng mua, và những người khác thấy \"199.200 VND với mã giảm giá SPRING20\" dù không có mã đó. Ứng dụng di động và trang web đều đọc GET https://api.codedev.test/course-page/42, endpoint trả về khóa học và dữ liệu của người học trong một response JSON với Cache-Control: public, s-maxage=300. Bản hotfix đổi nó thành no-store, rò rỉ dừng lại, và truy vấn khóa học trở thành truy vấn bận rộn nhất trong database.",
    },

    content: [
        h2("1. Sự cố: một response, hai loại dữ liệu"),
        p("Endpoint mà bảng thông tin mới dùng được viết ra để tiết kiệm cho client một round trip. Nó tải mọi thứ trang cần và trả về trong một object:"),
        code("typescript", `
// app/api/course-page/[id]/route.ts - as shipped
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser(req);                       // from the session cookie
  const course = await db.course.findUnique({ where: { id } });
  const enrollment = user ? await getEnrollment(user.id, id) : null;
  const coupon = user ? await getCoupon(user.id) : null;

  return Response.json(
    { course, enrollment, price: priceAfterCoupon(course!.price, coupon, id) },
    { headers: { "Cache-Control": "public, s-maxage=300" } },   // "the course page is hot, cache it at the CDN"
  );
}`, "route.ts (as shipped)"),
        p("`public, s-maxage=300` cho mọi cache dùng chung nằm giữa server và người học, đặc biệt là CDN, biết rằng nó được phép lưu response này và phục vụ nó cho **bất kỳ ai** yêu cầu cùng URL trong 300 giây tiếp theo. URL là `/course-page/42` với mọi người học. Người học đầu tiên sau mỗi lần hết hạn quyết định mọi người thấy gì trong năm phút."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Hai session, cùng một URL, cách nhau vài giây. `curl -i` in ra các header, và `Age` (một header chuẩn) cho bạn biết response đến từ một cache và nó đã cũ bao lâu:"),
        code("bash", `
$ curl -si https://api.codedev.test/course-page/42 -H "Cookie: session=LAN_SESSION" | grep -iE "^(cache-control|age|x-cache)|progress"
cache-control: public, s-maxage=300
x-cache: MISS
{"course":{"id":"42","title":"Next.js Rendering & Caching",...},"enrollment":{"progress":35},"price":249000}

$ curl -si https://api.codedev.test/course-page/42 -H "Cookie: session=BINH_SESSION" | grep -iE "^(cache-control|age|x-cache)|progress"
cache-control: public, s-maxage=300
age: 7
x-cache: HIT
{"course":{"id":"42","title":"Next.js Rendering & Caching",...},"enrollment":{"progress":35},"price":249000}`, "terminal"),
        p("Request của Bình không bao giờ tới được server: `x-cache: HIT` (một header riêng của CDN, tên gọi khác nhau tùy nhà cung cấp) và `age: 7` cho biết CDN đã trả lời từ bản nó lưu cho Lan bảy giây trước đó. Không có gì trong response báo cho CDN rằng câu trả lời phụ thuộc vào cookie. Một cache dùng chung đặt key cho response theo URL và theo các request header được liệt kê trong `Vary`; ở đây `Vary` thậm chí còn không được đặt."),
        p("Bản hotfix, `Cache-Control: no-store`, đúng về quyền riêng tư và tốn kém về mọi mặt khác. Dashboard database cho thấy lý do:"),
        code("text", `
                                 before release   public, s-maxage=300   no-store (hotfix)
course query per minute                 40              45                   1 900
enrollment query per minute             --              45                   1 900`, "database dashboard, course 42 during a promotion"),
        p("Truy vấn khóa học giống hệt nhau với mọi người học, nên chạy nó 1.900 lần một phút là lãng phí. Truy vấn lượt đăng ký học khác nhau với mỗi người học, nên chạy nó theo từng request là đúng việc của nó. Một response đã trộn hai thứ đó, và chính sách cache chỉ có thể đúng cho một trong hai."),

        h2("3. Ý tưởng cốt lõi: phân loại mọi field, rồi chỉ cache một phía"),
        p("Đi qua trang từng field một và hỏi một câu: **giá trị này có giống hệt không nếu một người khác yêu cầu?**"),
        bullets([
            "**Công khai:** tiêu đề, mô tả, danh sách bài học, số bài học, giá niêm yết, giảng viên. Giống nhau với mọi người; thay đổi khi một giảng viên lưu. Cache nó trong một cache dùng chung, với một tag cho các lần chỉnh sửa (bài 3.1) và một thời hạn làm lưới an toàn.",
            "**Cá nhân:** đã đăng ký học hay chưa, tiến độ, giá sau mã giảm giá của **chính người học này**, tên của họ, bài học tiếp theo của họ. Khác nhau với mỗi người học; tải nó theo từng request và không bao giờ lưu nó trong cache dùng chung.",
            "**Giá trị dẫn xuất đi theo đầu vào cá nhân nhất của nó.** Giá sau mã giảm giá được tính từ giá niêm yết công khai và một mã giảm giá cá nhân, nên nó là dữ liệu cá nhân. Hãy tính nó lúc request từ giá niêm yết trong cache; việc này tốn vài micro giây.",
        ]),
        p("Sau đó ghép hai phần lại lúc request. Phần tốn kém (khóa học và các bài học của nó) được tải một lần cho mỗi thời hạn và dùng chung; phần nhỏ, rẻ (một hàng lượt đăng ký học, một hàng mã giảm giá) được tải cho từng người học. Dữ liệu cá nhân không chậm vì nó là dữ liệu cá nhân; nó thường chỉ là một lần tra cứu theo khóa chính."),
        h3("Trong Next.js 16: một hàm được cache và một component động"),
        p("Trong App Router, việc tách đến một cách tự nhiên từ cây component. Phần công khai là một hàm hoặc component `\"use cache\"` nhận id khóa học làm tham số. Phần cá nhân là một component đọc cookie của session, điều khiến nó trở thành động: nó chạy theo từng request, và bọc nó trong `<Suspense>` cho phép phần được cache của trang được gửi đi trước. Next.js báo lỗi nếu bạn gọi `cookies()` hoặc `headers()` bên trong một phạm vi `\"use cache\"`, một chốt chặn hữu ích trước dạng trực tiếp nhất của bug này."),
        callout("warning", "Kiểm tra API của phiên bản bạn dùng",
            "\"use cache\", cacheTag và cacheLife cần tùy chọn Cache Components trong Next.js 16. Trong các phiên bản trước, cùng cách tách đó là một lần fetch được cache hoặc unstable_cache cho dữ liệu công khai, và một component động (component đọc cookies()) cho dữ liệu cá nhân. Nguyên tắc không phụ thuộc vào phiên bản: cache dùng chung chỉ giữ dữ liệu giống nhau với mọi người."),
        h3("Qua HTTP: nói rõ ai được phép lưu response"),
        bullets([
            "**Endpoint công khai**, `GET /courses/42`: `Cache-Control: public, s-maxage=300` (hoặc lâu hơn, kèm purge theo yêu cầu). Response hoàn toàn không được phụ thuộc vào cookie.",
            "**Endpoint cá nhân**, `GET /me/courses/42`: `Cache-Control: private, no-store`. `private` cấm cache dùng chung lưu nó; `no-store` còn giữ nó ngoài cache của trình duyệt, điều quan trọng trên các máy tính dùng chung.",
            "**`Vary: Cookie` không phải là cách sửa.** Nó chia cache theo giá trị cookie ở những cache tôn trọng nó, nghĩa là mỗi session một mục và gần như không có hit nào; một số CDN hoàn toàn không tôn trọng nó. Hãy tách dữ liệu thay vào đó.",
        ]),
        h3("Khi nào không nên tách"),
        bullets([
            "**Những trang gần như hoàn toàn là dữ liệu cá nhân**, chẳng hạn Trang chủ của người học: đừng dùng cache dùng chung chút nào; hãy làm cho các truy vấn nhanh.",
            "**Dữ liệu công khai tải rẻ**: nếu truy vấn khóa học mất 3 ms, cache nó chỉ thêm việc invalidate mà không được gì. Vẫn cứ tách (nó giữ cho quy tắc quyền riêng tư đơn giản), nhưng có thể bạn không cần cache phía công khai.",
        ]),

        challenge("chal_quiz_nrc_331"),

        h2("4. Ví dụ minh họa: trang khóa học, đã tách"),
        code("tsx", `
// lib/course-public.ts - shared, cached, tagged
import { cacheLife, cacheTag } from "next/cache";

export async function getPublicCourse(id: string) {
  "use cache";
  cacheTag(\`course:\${id}\`);
  cacheLife("minutes");
  return db.course.findUnique({
    where: { id, published: true },
    select: { id: true, title: true, price: true, lessons: { select: { id: true, title: true } } },
  });
}

// app/course/[id]/LearnerPanel.tsx - per request, never cached
import { cookies } from "next/headers";

export async function LearnerPanel({ courseId, listPrice }: { courseId: string; listPrice: number }) {
  const user = await getSessionUser(await cookies());
  if (!user) return <EnrollButton price={listPrice} />;

  const enrollment = await getEnrollment(user.id, courseId);
  if (enrollment) return <Progress percent={enrollment.progress} />;

  const coupon = await getCoupon(user.id);
  return <EnrollButton price={listPrice} coupon={applicableCoupon(coupon, courseId)} />;
}

// app/course/[id]/page.tsx - compose
export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const course = await getPublicCourse(id);
  if (!course) notFound();
  return (
    <>
      <CourseHeader course={course} />
      <Suspense fallback={<PanelSkeleton />}>
        <LearnerPanel courseId={course.id} listPrice={course.price} />
      </Suspense>
    </>
  );
}`, "the split in the App Router"),
        p("Ba chi tiết gánh cả thiết kế. Hàm được cache **không có người dùng trong tham số hay trong phần thân**, nên bất cứ thứ gì nó trả về đều an toàn để dùng chung. Bảng thông tin nhận giá niêm yết công khai dưới dạng prop và tự áp mã giảm giá, nên giá cá nhân không bao giờ tồn tại bên ngoài một request. Và bảng thông tin chỉ tải mã giảm giá khi nó sẽ hiển thị một mức giá: người học đã đăng ký học thấy tiến độ, không thấy giá."),
        p("Với ứng dụng di động, cùng cách tách đó trở thành hai endpoint với các header từ mục 3. Ứng dụng gọi chúng song song; endpoint công khai phần lớn thời gian được CDN trả lời."),
        p("Trong thử thách, bạn lắp ráp bước ghép, không cần Next.js. Bạn nhận một cache dùng chung mà mọi request của mọi người dùng đều đi qua, các loader cho dữ liệu khóa học công khai, lượt đăng ký học và mã giảm giá, cùng một dòng request từ nhiều người học và khách ẩn danh theo thời gian. Runner in ra từng trang kèm các lần tải nó gây ra, rồi in các key trong cache dùng chung: dữ liệu công khai phải được tải một lần cho mỗi thời hạn, và không gì cá nhân được phép nằm trong cache dùng chung hay trên trang của người học khác."),
        challenge("chal_coding_nrc_332"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Bài kiểm thử hai người dùng.** Yêu cầu cùng một trang với tư cách người học A, rồi người học B và một khách ẩn danh. B và khách không bao giờ được thấy tiến độ hay giá của A. Hãy tự động hóa nó: một bài kiểm thử end-to-end với hai browser context đã đăng nhập, hoặc hai lệnh `curl` với cookie khác nhau như ở mục 2.",
            "**Đọc header của mọi response cá nhân.** `Cache-Control` phải chứa `private` (và thường là `no-store`); một response cá nhân có `public` hoặc `s-maxage` là một bug ngay cả khi hôm nay CDN tình cờ không cache nó.",
            "**Liệt kê các key của cache dùng chung.** Không key hay giá trị nào trong cache dùng chung được chứa user id, session id hay một field cá nhân. Một bài kiểm thử với cache giả có thể assert điều đó trực tiếp, như runner của thử thách làm.",
            "**Đếm số lần tải dữ liệu công khai.** Với thời hạn 300 giây, truy vấn khóa học nên chạy khoảng một lần mỗi 5 phút cho mỗi khóa học và instance, bất kể lưu lượng. Dashboard database ở mục 2 là phép kiểm tra trong production.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Cache kết quả đã ghép.** Trang hoặc response API trộn dữ liệu công khai và cá nhân được cache nguyên khối. Cách nhận ra: một mục trong cache dùng chung có nội dung phụ thuộc vào việc ai hỏi trước.",
            "**Một cache key cá nhân không có người dùng.** `enrollment:42` thay vì tải theo từng request. Cách nhận ra: một key chỉ dựng từ id khóa học mà lại lưu một field cá nhân.",
            "**Đọc session bên trong hàm được cache.** Trong Next.js, `cookies()` bên trong `\"use cache\"` là một lỗi; ở các cache khác, nó lặng lẽ nướng cứng một người dùng vào mục cache. Cách nhận ra: một hàm được cache gọi `getSessionUser`.",
            "**Cache-Control `public` trên một response đọc cookie.** Cách nhận ra: grep các route handler gọi helper session và đặt `s-maxage`.",
            "**Sửa rò rỉ bằng no-store ở mọi nơi.** An toàn và chậm. Cách nhận ra: số truy vấn công khai mỗi phút vọt lên bằng tốc độ request.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Phân loại mọi field bằng một câu hỏi: nó có giống hệt với một người khác không? Dữ liệu công khai được phép vào cache dùng chung; dữ liệu cá nhân, kể cả những giá trị dẫn xuất từ nó, thì không bao giờ.",
            "Tải dữ liệu công khai qua một cache dùng chung có tag và thời hạn, tải dữ liệu cá nhân theo từng request, và ghép chúng lúc request: trong Next.js 16 bằng một hàm \"use cache\" và một component động trong Suspense, qua HTTP bằng các response công khai và riêng tư tách biệt.",
            "Chứng minh bằng một bài kiểm thử hai người dùng, Cache-Control của mọi response cá nhân, các key của cache dùng chung và số lần tải dữ liệu công khai trong mỗi thời hạn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Next.js: Caching and Revalidating (Previous Model, mô hình mặc định khóa học này dùng) - nextjs.org/docs/app/guides/caching-without-cache-components, và Caching with Cache Components - nextjs.org/docs/app/getting-started/caching",
            "Tài liệu Next.js: Server and Client Components - nextjs.org/docs/app/getting-started/server-and-client-components",
            "RFC 9111, HTTP Caching: mục 5.2.2.7 (private) và 5.2.2.10 (s-maxage) - rfc-editor.org/rfc/rfc9111",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy một trang hoặc response API trong một dự án bạn đang làm và viết mọi field vào hai cột, công khai và cá nhân. Kiểm tra hiện nay mỗi cột được cache ở đâu và response gửi Cache-Control gì, rồi yêu cầu nó bằng hai session khác nhau và so sánh body cùng header Age."),
    ],
});
