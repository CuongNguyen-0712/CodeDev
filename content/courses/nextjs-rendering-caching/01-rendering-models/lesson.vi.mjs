// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tĩnh, ISR hay động: chọn cách một trang render",
    description:
        "Danh mục khóa học của CodeDev bị render ở mọi request, và thời gian đến byte đầu tiên tăng gấp ba khi tải cao, chỉ vì root layout đọc cookies() để chọn theme. Bạn sẽ học ba cách một trang App Router có thể render (tĩnh, revalidate bằng ISR, động), những thao tác đọc nào biến cả một route thành động, cách chọn cho từng route dựa trên độ mới, dữ liệu theo từng người dùng và khả năng có dữ liệu lúc build, và cách kiểm tra lựa chọn đó trong output của build và trong response header.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học CodeDev",
        problem:
            "Release 2026.10.12 thêm theme tối cho https://app.codedev.test. Thứ Hai tuần sau, giữa đợt cao điểm đầu học kỳ, danh mục ở /courses chậm hẳn đi: thời gian đến byte đầu tiên ở p95 tăng từ 140 ms lên 430 ms và CPU của database tăng gấp đôi. Trang danh mục có `export const revalidate = 300` và đã được phục vụ từ cache suốt nhiều tháng. Không ai đụng vào nó trong release đó. Thay đổi duy nhất gần nó là bốn dòng trong app/layout.tsx đọc theme từ một cookie.",
    },

    content: [
        h2("1. Sự cố: một nút đổi theme biến mọi trang thành động"),
        p("Đây là ticket mà kỹ sư trực mở vào sáng thứ Hai:"),
        code("text", `
INC-0417  Catalog slow under load                                 Severity: high
Since:    release 2026.10.12 (dark theme)
Evidence: GET /courses   p95 TTFB  140 ms -> 430 ms at ~200 req/s
          Postgres CPU 35% -> 72%; query "published courses" now runs ~200 times/s
          (it used to run about once every 5 minutes)
Note:     app/courses/page.tsx unchanged since August (export const revalidate = 300)`, "incident ticket"),
        p("Và đây là phần diff của release đã chạm vào layout mà mọi trang dùng chung:"),
        code("tsx", `
// app/layout.tsx  (release 2026.10.12)
+import { cookies } from "next/headers";

-export default function RootLayout({ children }: { children: React.ReactNode }) {
-    return <html lang="en"><body>{children}</body></html>;
+export default async function RootLayout({ children }: { children: React.ReactNode }) {
+    const theme = (await cookies()).get("theme")?.value ?? "light";
+    return <html lang="en" data-theme={theme}><body>{children}</body></html>;
 }`, "PR #977"),
        p("Theme chạy đúng. Nhưng server chỉ đọc được cookie khi đang xử lý một request, nên một layout đọc cookie không thể render một lần rồi dùng lại: HTML của nó phụ thuộc vào người đang hỏi. Mọi trang bên trong layout đó thừa hưởng vấn đề này, và `revalidate = 300` của danh mục không còn ý nghĩa gì. Mỗi lượt truy cập giờ đều chạy truy vấn danh mục và render lưới khóa học từ đầu."),
        p("Không ai chọn biến danh mục thành động. Đó chính là bài học: trong App Router, cách một trang render được quyết định bởi mọi thứ trong cây của nó, và bạn phải kiểm tra quyết định đó, không được mặc định cho là đúng."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Ba bằng chứng cho bạn biết một route render thế nào. Thứ nhất là output của build. `next build` in ra mọi route với một ký hiệu đứng trước:"),
        code("text", `
$ next build
Route (app)
┌ ƒ /
├ ƒ /about
├ ƒ /courses
├ ƒ /courses/[slug]
└ ƒ /dashboard

ƒ  (Dynamic)  server-rendered on demand`, "before the fix"),
        p("Mọi route đều là `ƒ`, kể cả `/about`, trang không có chút dữ liệu nào. Khi một trang bạn tưởng là tĩnh lại hiện `ƒ`, hãy tìm một thao tác đọc lúc request trong trang **hoặc trong bất kỳ layout nào phía trên nó**. Phần chú giải cũng có thể hiện `○ (Static) prerendered as static content` và `● (SSG) prerendered as static HTML (uses generateStaticParams)`; các cột cụ thể cạnh route khác nhau giữa các phiên bản Next.js."),
        p("Thứ hai là response header. CodeDev chạy `next start` sau một load balancer (`output: \"standalone\"`), và Next.js thêm header `x-nextjs-cache` vào các response nó phục vụ từ page cache của chính nó:"),
        code("bash", `
# release 2026.10.05 (before the theme)
$ curl -sI https://app.codedev.test/courses | grep -i -E "x-nextjs-cache|cache-control"
x-nextjs-cache: HIT

# release 2026.10.12
$ curl -sI https://app.codedev.test/courses | grep -i -E "x-nextjs-cache|cache-control"
cache-control: private, no-cache, no-store, max-age=0, must-revalidate`, "terminal"),
        p("`HIT` nghĩa là HTML đến từ cache. Sau release, `HIT` biến mất, và header `private, no-cache, no-store` bảo mọi CDN và trình duyệt trên đường đi không được lưu response, vì nó có thể mang dữ liệu cá nhân. Bằng chứng thứ ba là database: truy vấn danh mục chạy khoảng 200 lần mỗi giây, mỗi request một lần. Ba công cụ khác nhau, một kết luận."),

        h2("3. Ý tưởng cốt lõi: ba cách một trang có thể render"),
        p("Một trang App Router được biến thành HTML trên server theo một trong ba cách. Chúng khác nhau ở **khi nào** HTML được tạo ra và **bao nhiêu người truy cập dùng chung nó**:"),
        bullets([
            "**Tĩnh.** HTML được tạo một lần, lúc build (hoặc ở request đầu tiên), và mọi người truy cập nhận cùng một bản cho tới lần deploy tiếp theo. Nhanh nhất và rẻ nhất: không render và không truy vấn database ở mỗi lượt truy cập. Phù hợp với những trang chỉ thay đổi khi bạn deploy: trang giới thiệu, điều khoản, tài liệu.",
            "**Tĩnh có revalidation (ISR, Incremental Static Regeneration).** Tĩnh, cộng thêm một khoảng thời gian: `export const revalidate = 300` cho phép HTML trong cache cũ tối đa 5 phút. Khi một request đến sau khoảng đó, Next.js vẫn phục vụ bản trong cache và tạo lại trang ở nền; những người truy cập tiếp theo nhận bản mới. Phù hợp với các trang công khai thỉnh thoảng thay đổi: danh mục, trang khóa học, bảng xếp hạng hằng tuần.",
            "**Động.** HTML được tạo cho mỗi request. Cần thiết khi HTML phụ thuộc vào request: Trang chủ của người học đã đăng nhập, trang kết quả tìm kiếm đọc `?q=`, bất cứ thứ gì phải chính xác tại thời điểm request. Cái giá là một lần render (và thường là một truy vấn) cho mỗi lượt truy cập.",
        ]),
        h3("Điều gì biến một route thành động"),
        p("Một route trở thành động khi trang, hoặc bất kỳ layout hay component nào được render trong đó, dùng một **API chỉ có lúc request (request-time API)**: `cookies()`, `headers()`, prop `searchParams` của trang, hoặc `connection()`. Những thứ này chỉ có giá trị khi một request đang được xử lý, nên Next.js không thể render cây đó trước. Chỉ một thao tác đọc ở bất kỳ đâu trong cây là đủ, vì thế một lần đọc cookie trong root layout đã biến mọi route thành `ƒ`."),
        bullets([
            "**`revalidate` không ghi đè được một thao tác đọc động.** Nó mô tả một kết quả trong cache được dùng lại bao lâu; một route đọc cookie không có kết quả dùng chung nào để dùng lại.",
            "**Chỉ truy cập dữ liệu thôi thì không biến route thành động.** Một trang truy vấn database lấy các khóa học đã xuất bản được render lúc build (hoặc lúc revalidate), và truy vấn chạy vào lúc đó, không phải ở mỗi lượt truy cập.",
            "**Việc một lệnh `fetch()` thông thường có được cache hay không đã thay đổi qua các phiên bản.** Trong Next.js 13 và 14 nó được cache mặc định; từ bản 15 thì không. Hãy xem tài liệu cho phiên bản của bạn trước khi dựa vào giá trị mặc định, và nên nói rõ điều bạn muốn.",
        ]),
        callout("info", "Next.js 16 và Cache Components",
            "Next.js 16 thêm một mô hình phải tự bật, Cache Components (`cacheComponents: true` trong next.config, cùng directive `\"use cache\"`, `cacheLife` và `cacheTag`). Trong mô hình đó, một thao tác đọc lúc request được bọc trong `<Suspense>` không còn buộc cả trang phải render theo từng request: phần khung tĩnh được cache và phần động được stream vào sau. Các tùy chọn route segment như `export const revalidate` và `export const dynamic` không có ở đó: Next.js 16 bỏ chúng khi Cache Components được bật. Khóa học này dùng mô hình mặc định (mô hình CodeDev đang chạy); hãy xem tài liệu Next.js cho phiên bản của bạn trước khi trộn hai mô hình."),
        h3("Khi nào không nên chọn từng cách"),
        bullets([
            "**Không chọn tĩnh** khi nội dung thay đổi mà không cần deploy (một giảng viên chỉnh sửa khóa học) hoặc phụ thuộc vào người truy cập.",
            "**Không chọn ISR** khi một câu trả lời cũ là sai chứ không chỉ hơi cũ: giá lúc thanh toán, người học đã đăng ký học hay chưa, kết quả một bài trắc nghiệm. Hãy để những trang đó động, hoặc giữ trang trong cache và revalidate nó theo yêu cầu ngay sau thay đổi (bài 3.1).",
            "**Không chọn động** cho một trang giống nhau với mọi người. Động không sai, nó là một chi phí cho mỗi request; chỉ trả chi phí đó cho những route có HTML thật sự phụ thuộc vào request.",
        ]),
        challenge("chal_quiz_nrc_111"),

        h2("4. Quyết định cho từng route"),
        p("Hỏi cùng những câu hỏi cho mọi route, theo thứ tự mà ràng buộc mạnh nhất thắng:"),
        numbered([
            "**HTML có hiển thị dữ liệu riêng của người học đã đăng nhập không?** Nếu có thì nó là động. Một cache mà mọi người truy cập dùng chung không bao giờ được chứa tiến độ của một người học (chương 2 nói đúng về kiểu rò rỉ đó).",
            "**Route có đọc cookie, header hay searchParams không?** Nếu có thì nó là động, bất kể nó khai báo gì khác. Nếu thao tác đọc không thật sự cần trên server, hãy chuyển nó đi (mục 5) rồi hỏi lại.",
            "**HTML được phép cũ đến mức nào?** 0 giây nghĩa là động. Không bao giờ cũ hơn lần deploy gần nhất nghĩa là tĩnh. Bất cứ mức nào ở giữa là ISR với đúng số giây đó.",
            "**Các trang có thể được tạo lúc build không?** Chỉ khi nguồn dữ liệu truy cập được trong lúc `next build` và số lượng trang giữ cho build ở mức hợp lý. Nếu không, chiến lược vẫn như vậy, nhưng mỗi trang được render ở request đầu tiên của nó và được cache từ đó trở đi.",
        ]),
        p("Áp dụng cho CodeDev, sau khi sửa:"),
        code("text", `
/about              same for everyone, changes with a deploy           -> static
/courses            public, may be 5 minutes old                       -> ISR, revalidate 300
/courses/[slug]     400 public pages, may be 1 hour old                -> ISR, revalidate 3600
/courses/search     reads searchParams (?q=react)                      -> dynamic
/dashboard          the signed-in learner's progress                   -> dynamic`, "rendering plan"),
        callout("tip", "SEO không phải lý do để render ở mọi request",
            "Công cụ tìm kiếm cần HTML đầy đủ trong response. Trang tĩnh, ISR và động đều gửi HTML đó; chỉ render trong trình duyệt (một trang rỗng được lấp bằng các lệnh fetch phía client) mới giấu nội dung khỏi crawler. Một trang khóa học được cache một giờ cũng index được như một trang render theo từng request, và nó trả lời nhanh hơn."),

        h2("5. Ví dụ minh họa: đưa cookie ra khỏi layout"),
        p("Theme là một chi tiết riêng của từng người truy cập mà trình duyệt đã biết. Hãy đọc nó ở đó. Root layout trở lại giống nhau với mọi người, và một script inline nhỏ đặt theme trước lần paint đầu tiên để người dùng chế độ tối không thấy màn hình chớp trắng:"),
        code("tsx", `
// app/layout.tsx - no next/headers import, so the layout is the same for every visitor
const THEME_SCRIPT = \`try {
  var m = document.cookie.match(/(?:^|; )theme=(dark|light)/);
  document.documentElement.dataset.theme = m ? m[1] : "light";
} catch (e) {}\`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        // the script changes data-theme before React hydrates; this silences that one attribute
        <html lang="en" suppressHydrationWarning>
            <head>
                <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
            </head>
            <body>{children}</body>
        </html>
    );
}`, "app/layout.tsx"),
        code("tsx", `
// components/ThemeToggle.tsx - the only code that writes the cookie, in the browser
"use client";

export function ThemeToggle() {
    function toggle() {
        const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        document.cookie = \`theme=\${next}; path=/; max-age=31536000; samesite=lax\`;
    }
    return <button type="button" onClick={toggle}>Toggle theme</button>;
}`, "components/ThemeToggle.tsx"),
        p("Còn đơn giản hơn nữa, nếu phía sản phẩm đồng ý: theo hệ điều hành bằng một rule CSS `@media (prefers-color-scheme: dark)` và không lưu gì cả. Hãy chọn phương án đơn giản nhất đáp ứng yêu cầu."),
        p("Khi layout đã tĩnh trở lại, các thiết lập riêng của danh mục sẽ quyết định. Nó hiển thị dữ liệu công khai được phép cũ năm phút, nên nó vẫn là ISR. Trang khóa học cũng cùng ý tưởng, chỉ thêm một tham số:"),
        code("tsx", `
// app/courses/page.tsx
export const revalidate = 300;        // the HTML may be at most 5 minutes old

export default async function CatalogPage() {
    const courses = await getPublishedCourses();      // runs at build and at each regeneration
    return <CourseGrid courses={courses} />;
}

// app/courses/[slug]/page.tsx
export const revalidate = 3600;

export async function generateStaticParams() {
    return (await getPublishedCourseSlugs()).map((slug) => ({ slug }));   // 400 pages at build
}

export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const course = await getCourseBySlug(slug);
    if (!course) notFound();
    return <CourseDetails course={course} />;
}`, "app/courses"),
        p("Một khóa học được xuất bản sau lần deploy không có trong danh sách từ `generateStaticParams`. Mặc định nó được render ở request đầu tiên rồi được cache như các trang khác (bài 4.1 nói về `dynamicParams`). Đó cũng là câu trả lời khi nguồn dữ liệu không truy cập được từ máy build, hoặc khi có quá nhiều trang để build trong thời gian hợp lý."),
        h3("Làm cho kỳ vọng thất bại thật rõ ràng"),
        p("Một comment ghi \"trang này là ISR\" đã không sống sót qua release theme. Một thiết lập thì có thể. Trong mô hình mặc định, `export const dynamic = \"error\"` báo cho Next.js rằng route phải được render tĩnh, và build sẽ thất bại nếu bất cứ thứ gì trong cây dùng một API lúc request, kèm tên API đó. Thêm nó vào danh mục sẽ chặn PR #977 ngay ở CI thay vì ở production. (`dynamic` không tồn tại khi Cache Components được bật; hãy xem tài liệu cho phiên bản của bạn để biết cơ chế chặn thay thế.)"),
        code("tsx", `
// app/courses/page.tsx
export const revalidate = 300;
export const dynamic = "error";   // fail the build if this route ever needs a request to render`, "app/courses/page.tsx"),

        h2("6. Bài tập"),
        p("Biến các câu hỏi ở mục 4 thành một hàm. Team CodeDev chạy nó trên các đặc điểm của mọi route trước mỗi release và so câu trả lời với output của build. Starter nêu chính xác các quy tắc, kể cả những gì được tính là đặc điểm không hợp lệ."),
        challenge("chal_coding_nrc_112"),

        h2("7. Cách kiểm chứng"),
        bullets([
            "**Output của build.** Sau `next build`, so ký hiệu của từng route với kế hoạch của bạn. `ƒ` ở một route bạn định là tĩnh hoặc ISR nghĩa là có một thao tác đọc lúc request ở đâu đó trong cây của nó. Giữ danh sách này trong mô tả pull request cho những release chạm vào layout.",
            "**Response header.** `curl -sI` route đó hai lần. Một route được cache trả về `x-nextjs-cache: HIT` (hoặc `STALE` ngay sau khoảng thời gian, trong lúc nó tạo lại). Một route động không có header đó và gửi `private, no-cache, no-store`. Nếu đứng sau một CDN, hãy đọc cả header cache riêng của CDN.",
            "**Một cơ chế chặn lúc build.** `export const dynamic = \"error\"` trên những route bắt buộc phải được cache biến sự cố thành một build thất bại.",
            "**Tải và database.** Trong một bài kiểm thử tải (k6 báo thời gian đến byte đầu tiên là `http_req_waiting`), p95 của một route được cache gần như không đổi theo số request, và truy vấn danh mục chỉ nên chạy khoảng một lần mỗi khoảng revalidation, không phải mỗi request một lần.",
        ]),

        h2("8. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Một thao tác đọc lúc request trong layout dùng chung.** Chỉ một lệnh gọi `cookies()` hay `headers()` trong `app/layout.tsx` là biến mọi route thành động. Cách nhận ra: xem output của build (mọi thứ đều là `ƒ`, kể cả những trang không có dữ liệu) và chạy `grep -rn \"next/headers\" app/`.",
            "**Chỉ tin vào `revalidate`.** Nó là tuổi tối đa của một kết quả trong cache, không phải mệnh lệnh phải cache. Cách nhận ra: kiểm tra ký hiệu build và header `x-nextjs-cache` của mọi route export nó.",
            "**Bịt thao tác đọc bằng `force-static`.** `export const dynamic = \"force-static\"` khiến `cookies()` và `headers()` trả về giá trị rỗng thay vì biến route thành động, nên code theme luôn thấy \"không có cookie\" và mọi người truy cập đều nhận chế độ sáng. Cách nhận ra: tìm `force-static` nằm cạnh các thao tác đọc lúc request; hãy chuyển thao tác đọc đi thay vì làm vậy.",
            "**Dùng ISR cho dữ liệu phải chính xác.** Giá lúc thanh toán hay nút đăng ký học bị cache một giờ thì sai suốt một giờ. Cách nhận ra: hỏi \"chuyện gì xảy ra nếu thứ này cũ 5 phút?\" cho mọi route được cache; nếu câu trả lời là một ticket hỗ trợ, nó cần render động hoặc revalidate theo yêu cầu.",
            "**Biến một trang công khai thành động \"vì SEO\".** Crawler đọc HTML trong cache cũng tốt như vậy. Cách nhận ra: trong kế hoạch render, có một route công khai được đánh dấu động mà không có thao tác đọc lúc request hay dữ liệu theo từng người dùng.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Tĩnh, ISR và động khác nhau ở thời điểm HTML được tạo ra và số người truy cập dùng chung nó; hãy chọn cho từng route dựa trên dữ liệu theo từng người dùng, thao tác đọc lúc request, độ mới và khả năng có dữ liệu lúc build, theo đúng thứ tự đó.",
            "Chỉ một thao tác đọc `cookies()`, `headers()` hay `searchParams` ở bất kỳ đâu trong cây của route, kể cả trong layout dùng chung, cũng biến route thành động, và `revalidate` không thể cache nó.",
            "Kiểm chứng lựa chọn thay vì mặc định cho là đúng: ký hiệu build, header `x-nextjs-cache`, `dynamic = \"error\"` làm cơ chế chặn, và số truy vấn khi tải cao.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Next.js, Caching and Revalidating (Previous Model, mô hình mặc định khóa học này dùng) - nextjs.org/docs/app/guides/caching-without-cache-components, và Caching with Cache Components - nextjs.org/docs/app/getting-started/caching",
            "Tài liệu Next.js, Route Segment Config (revalidate, dynamic) và các hàm cookies, headers và connection - nextjs.org/docs/app/api-reference",
            "Tài liệu Next.js, Incremental Static Regeneration - nextjs.org/docs/app/guides/incremental-static-regeneration",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy next build trên một ứng dụng Next.js bạn đang làm và viết kế hoạch render của nó cạnh output của build: từng route, ký hiệu bạn thấy, chiến lược bạn muốn và lý do. Với mỗi route mà hai thứ này không khớp, hãy tìm thao tác đọc quyết định nó (grep tìm next/headers, searchParams và connection) và ghi lại liệu nó có nên nằm trên server hay không."),
    ],
});
