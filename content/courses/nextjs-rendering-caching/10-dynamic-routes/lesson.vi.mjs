// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Dynamic route, params & generateStaticParams",
    description:
        "Một bản release khiến build production mất 40 phút vì generateStaticParams trả về cả 12.000 trang bài học, và mỗi trang fetch dữ liệu của nó hai lần. Bạn sẽ học cách dynamic segment và params hoạt động, vì sao params là một Promise trong các phiên bản gần đây, cách chỉ prerender các trang khóa học phổ biến, dynamicParams làm gì với một slug không được tạo lúc build, vì sao một khóa học không tồn tại phải gọi notFound() thay vì render một trang trống, và generateMetadata tốn những gì.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học CodeDev",
        problem:
            "Thứ Hai, lần deploy https://app.codedev.test thất bại hai lần với \"CI job exceeded the 30 minute limit\". Lần thứ ba, chạy bằng tay, xong sau 41 phút. Log build cho thấy \"Generating static pages (12,214/12,214)\", so với 220 trang một tuần trước đó. Một pull request được merge hôm thứ Sáu đã thêm generateStaticParams vào trang bài học app/courses/[slug]/lessons/[lessonSlug]/page.tsx và trả về mọi bài học đã xuất bản, khoảng 12.000 bài. Team API cũng báo có 24.400 request GET /v1/lessons/:id từ build runner trong 41 phút, 412 request trong số đó nhận về 429 Too Many Requests, và hỏi vì sao mỗi bài học bị fetch hai lần.",
    },

    content: [
        h2("1. Sự cố: một lần build prerender toàn bộ catalog"),
        p("Trang bài học trước đây được render theo yêu cầu. Pull request muốn trang bài học tải nhanh hơn, nên nó prerender tất cả chúng lúc build:"),
        code("tsx", `
// app/courses/[slug]/lessons/[lessonSlug]/page.tsx - the version that shipped
import { api } from "@/lib/api";   // a small HTTP client around node:https, not fetch()

export async function generateStaticParams() {
    const lessons = await api.get("/v1/lessons?status=published&limit=all");   // ~12,000 rows
    return lessons.map((l: { courseSlug: string; slug: string }) => ({
        slug: l.courseSlug,
        lessonSlug: l.slug,
    }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string; lessonSlug: string }> }) {
    const { slug, lessonSlug } = await params;
    const lesson = await api.get(\`/v1/courses/\${slug}/lessons/\${lessonSlug}\`);
    return { title: \`\${lesson.title} | CodeDev\` };
}

export default async function LessonPage({ params }: { params: Promise<{ slug: string; lessonSlug: string }> }) {
    const { slug, lessonSlug } = await params;
    const lesson = await api.get(\`/v1/courses/\${slug}/lessons/\${lessonSlug}\`);
    return <LessonView lesson={lesson} />;
}`, "page.tsx (shipped)"),
        p("Xét riêng lẻ, không có gì trong file này sai. Gộp lại, nó yêu cầu build render 12.000 trang, mỗi trang thực hiện hai lệnh gọi API giống hệt nhau, trước khi lần deploy có thể hoàn tất. Phần lớn các trang đó được mở vài lần mỗi tháng; một số thậm chí không bao giờ được mở trước khi lần deploy tiếp theo vứt chúng đi và render lại."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Chạy build production ở máy local với API staging và đo thời gian. Build in ra tiến độ trong lúc prerender, và một bảng route khi kết thúc:"),
        code("bash", `
$ time npm run build
   Creating an optimized production build ...
   Compiled successfully in 51s
   Generating static pages (1,412/12,214)
   ...
   Generating static pages (12,214/12,214)

Route (app)
...
├ ● /courses/[slug]/lessons/[lessonSlug]
│ ├ /courses/react-basics/lessons/what-is-jsx
│ ├ /courses/react-basics/lessons/props
│ └ [+11,997 more paths]
...
●  (SSG)  prerendered as static HTML (uses generateStaticParams)

real    41m12s`, "terminal"),
        p("Ba con số quan trọng. Số trang (`12,214`) cho bạn biết build đã render bao nhiêu trang. Bảng route đánh dấu route bài học là được prerender bằng `generateStaticParams` và liệt kê nó đã tạo ra bao nhiêu path. Tổng thời gian là cái giá bạn trả ở **mỗi** lần deploy, kể cả lần deploy khẩn cấp để sửa một bug production. Ký hiệu và câu chữ chính xác của bảng route thay đổi giữa các phiên bản Next.js: hãy đọc phần chú giải mà build in ra dưới bảng thay vì học thuộc các ký hiệu."),
        p("Phía API xác nhận vấn đề thứ hai. Đếm các request từ build runner theo path cho thấy hai lệnh gọi cho mỗi bài học:"),
        code("text", `
02:10-02:51  source=build-runner
GET /v1/lessons?status=published&limit=all        1
GET /v1/courses/:slug/lessons/:lessonSlug         24,422   (12,211 distinct paths)
  -> 429 Too Many Requests                          412`, "API request log, grouped"),
        p("`generateMetadata` và trang mỗi bên đều gọi `api.get()` cho cùng một bài học. Next.js memoize các lệnh gọi `fetch` có cùng URL và tùy chọn trong một lần render, nhưng client này không phải `fetch`, nên không có gì được dùng chung. 412 request đụng bộ giới hạn (rate limiter) đã làm hỏng build của trang đó hoặc, với một client nuốt lỗi, lẽ ra đã được lưu thành một trang tĩnh trống."),

        h2("3. Dynamic segment và params"),
        p("Một tên thư mục trong ngoặc vuông là một **dynamic segment**: `app/courses/[slug]/page.tsx` phục vụ `/courses/react-basics`, `/courses/node-streams` và bất kỳ giá trị nào khác. Giá trị đến trong prop `params` của page, layout và `generateMetadata`, với mỗi segment trong path một key:"),
        bullets([
            "`app/courses/[slug]/lessons/[lessonSlug]/page.tsx` nhận `{ slug, lessonSlug }`.",
            "`app/docs/[...path]/page.tsx` là một **catch-all**: `/docs/a/b/c` cho ra `{ path: [\"a\", \"b\", \"c\"] }`.",
            "`app/docs/[[...path]]/page.tsx` là **optional catch-all**: nó khớp cả chính `/docs`, với `path` là undefined.",
            "Các giá trị đến từ URL, nên hãy coi chúng là đầu vào không đáng tin: validate dạng của chúng trước khi đưa vào một truy vấn, và đừng bao giờ mặc định là slug tồn tại.",
        ]),
        callout("info", "params là một Promise trong các phiên bản gần đây",
            "Trong Next.js 15 trở về sau, params (và searchParams) được truyền dưới dạng một Promise, nên bạn viết const { slug } = await params. Các phiên bản trước truyền một object thường, và một số phiên bản cho phép cả hai trong một giai đoạn chuyển đổi. Các ví dụ trong khóa học này dùng dạng Promise, đúng như các trang Next.js 16 của repository này. Nếu kiểu dữ liệu hoặc phiên bản của bạn khác, hãy xem tài liệu Next.js cho phiên bản của bạn trước khi chép code."),
        p("Bản thân việc đọc `params` không làm một route trở thành động. Một route có dynamic segment vẫn có thể được prerender cho các giá trị bạn liệt kê trong `generateStaticParams`, và được render một lần rồi cache cho các giá trị còn lại. Lựa chọn đó là chủ đề của bài này."),

        h2("4. Ý tưởng cốt lõi: prerender những gì nóng, render phần còn lại theo yêu cầu"),
        p("Prerender lúc build chuyển công việc từ khách truy cập đầu tiên sang build. Sự đánh đổi đó chỉ đáng giá với những trang có nhiều người mở ngay sau lần deploy. Với catalog của CodeDev, lưu lượng rất không đồng đều:"),
        code("text", `
Last 30 days, page views by course page
top 50 courses       71% of views
next 150 courses     19% of views
remaining 410        10% of views

Lesson pages: 12,000 published, median 3 views per page per week`, "analytics"),
        p("Prerender 200 trang khóa học hàng đầu bao phủ 90% lượt xem trang khóa học và chỉ mất vài giây. Prerender 12.000 trang bài học bao phủ một cái đuôi dài mà việc render lúc request kèm cache xử lý tốt không kém: khách truy cập đầu tiên của một bài học ít người đọc chờ một lần render, và những khách tiếp theo nhận kết quả trong cache."),
        h3("generateStaticParams: một danh sách giá trị, không phải một yêu cầu bắt buộc"),
        p("`generateStaticParams` trả về các giá trị param cần prerender lúc build. Mặc định nó không phải một whitelist: nó chỉ quyết định **những trang nào sẵn sàng trước request đầu tiên**. Điều gì xảy ra với các giá trị khác do `dynamicParams` quyết định:"),
        bullets([
            "**`dynamicParams = true` (mặc định).** Một slug không được trả về sẽ được render ở request đầu tiên của nó. Nếu route ngoài ra là tĩnh (không có dữ liệu theo từng request như cookie hay header), kết quả được cache và sau đó được phục vụ như một trang đã prerender.",
            "**`dynamicParams = false`.** Một slug không được trả về sẽ trả lời 404. Chỉ dùng nó khi danh sách là đóng và biết trước lúc build, ví dụ 8 trang pháp lý. Với một catalog nơi giảng viên xuất bản khóa học mỗi ngày, nó có nghĩa là một khóa học mới sẽ là 404 cho tới lần deploy tiếp theo.",
        ]),
        callout("warning", "Kiểm tra cách phiên bản và cấu hình của bạn xử lý các tùy chọn này",
            "dynamicParams là một tùy chọn route segment config (export const dynamicParams = true). Next.js 16 còn cung cấp Cache Components, một chế độ phải bật thủ công, trong đó các tùy chọn route segment dynamic, dynamicParams, revalidate và fetchCache bị loại bỏ để nhường chỗ cho directive \"use cache\", và generateStaticParams phải trả về ít nhất một giá trị. Hãy đọc các trang route segment config và generateStaticParams trong tài liệu Next.js cho phiên bản của bạn trước khi dựa vào một giá trị mặc định."),
        h3("Khi nào không nên dùng generateStaticParams"),
        bullets([
            "**Những trang phụ thuộc vào khách truy cập.** Trang chủ có tiến độ cá nhân không phải ứng viên: nó render theo từng request, bất kể params của nó là gì (bài 9).",
            "**Những tập trang khổng lồ, ít được truy cập.** Hàng nghìn trang, mỗi trang vài lượt xem, tốn thời gian build ở mỗi lần deploy mà gần như không được gì.",
            "**Dữ liệu mà build không với tới được.** Nếu build runner không gọi được API production, build hoặc thất bại hoặc gắn chết dữ liệu staging vào trang.",
        ]),
        h3("notFound(): một khóa học không tồn tại là 404, không phải một trang trống"),
        p("Một slug không khớp với khóa học nào là bug dynamic route phổ biến nhất. Trả về `null` hoặc một layout trống sẽ render một trang với status `200`, thứ mà công cụ tìm kiếm index và cache lưu như một câu trả lời hợp lệ. Hãy gọi `notFound()` từ `next/navigation` thay vào đó: nó dừng render, hiển thị `not-found.tsx` gần nhất và trả lời `404`. Bên trong nó ném lỗi, nên code sau nó không chạy và TypeScript biết rằng sau đó giá trị không phải `null`."),
        h3("generateMetadata cũng tốn một lần render"),
        p("`generateMetadata` chạy mỗi khi trang render: lúc build cho mỗi trang được prerender, và lúc request cho các trang khác. Nếu nó tải cùng dữ liệu với trang thông qua một client không được memoize, mỗi lần render sẽ làm việc hai lần, đúng như 24.422 request ở trên. Hãy bọc loader trong `cache()` của React để cả hai lệnh gọi trong cùng một lần render dùng chung một kết quả, hoặc dùng `fetch`, thứ mà Next.js memoize theo từng lần render cho các request giống hệt nhau. Một số phiên bản gần đây còn stream metadata sau những byte đầu tiên của một trang động; hãy xem tài liệu cho phiên bản của bạn nếu thời điểm đó quan trọng với bạn."),

        challenge("chal_quiz_nrc_411"),

        h2("5. Bản sửa"),
        p("Trang khóa học prerender 200 khóa học được xem nhiều nhất và render các khóa học khác ở request đầu tiên. Trang bài học giữ `generateStaticParams` nhưng trả về một danh sách rỗng (`return []`): không có gì được prerender lúc build, và mỗi bài học được render ở lần truy cập đầu tiên rồi được cache từ đó. Bỏ hẳn hàm này sẽ không cho kết quả tương tự: trong mô hình mặc định, một dynamic route không có `generateStaticParams` được render ở mọi request. Cả hai dùng chung một loader đã memoize với `generateMetadata`:"),
        code("typescript", `
// lib/courses.ts
import { cache } from "react";

export type Course = { slug: string; title: string; summary: string };

// One call per render, shared by generateMetadata and the page.
export const getCourse = cache(async (slug: string): Promise<Course | null> => {
    if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null;          // untrusted URL input
    const res = await fetch(\`https://api.codedev.test/v1/courses/\${slug}\`, {
        next: { revalidate: 3600, tags: [\`course:\${slug}\`] },   // lesson 7: revalidate by tag after an edit
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(\`course \${slug}: HTTP \${res.status}\`);   // error.tsx, not a cached empty page
    return res.json();
});

export async function getPopularCourseSlugs(limit: number): Promise<string[]> {
    const res = await fetch(\`https://api.codedev.test/v1/courses/popular?limit=\${limit}\`);
    if (!res.ok) throw new Error(\`popular courses: HTTP \${res.status}\`);
    return (await res.json()).map((c: { slug: string }) => c.slug);
}`, "lib/courses.ts"),
        code("tsx", `
// app/courses/[slug]/page.tsx
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getCourse, getPopularCourseSlugs } from "@/lib/courses";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = true;   // the default, written down so nobody flips it by accident

export async function generateStaticParams() {
    const slugs = await getPopularCourseSlugs(200);   // 90% of course views, about 20 s of build
    return slugs.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { slug } = await params;
    const course = await getCourse(slug);
    return course ? { title: \`\${course.title} | CodeDev\`, description: course.summary } : { title: "Course not found" };
}

export default async function CoursePage({ params }: Props) {
    const { slug } = await params;
    const course = await getCourse(slug);       // same render: served from cache(), no second request
    if (!course) notFound();                    // 404 + app/courses/[slug]/not-found.tsx
    return <CourseView course={course} />;
}`, "app/courses/[slug]/page.tsx"),
        p("Với các segment lồng nhau, `generateStaticParams` của segment con nhận params của segment cha, nên một route bài học có thể chỉ prerender bài học đầu tiên của mỗi khóa học phổ biến. Team đã chọn không làm vậy: trang bài học được đọc bởi những người học đã đăng ký học, rải rác trên hàng nghìn trang, và render theo yêu cầu trong khoảng 150 ms."),
        p("Sau thay đổi, build prerender 214 trang và hoàn tất trong 3 phút 40 giây, và build runner thực hiện 201 lệnh gọi API thay vì 24.423."),

        h2("6. Cách kiểm chứng"),
        numbered([
            "**Thời gian build và số trang.** Chạy `time npm run build` trước và sau. Dòng \"Generating static pages (x/y)\" và bảng route cho thấy mỗi route đã prerender bao nhiêu path. Đưa thời gian build lên dashboard CI để lần tăng vọt tiếp theo hiện ra ngay trên pull request, không phải vào ngày deploy.",
            "**Số lệnh gọi API cho mỗi trang.** Log hoặc đếm số lần gọi loader trong lúc build. Mỗi trang và loader một lệnh gọi nghĩa là memoization hoạt động; hai lệnh nghĩa là `generateMetadata` và trang không dùng chung.",
            "**Một slug không được tạo.** Khởi động server production (`npm run start`) và yêu cầu một khóa học ngoài top 200 hai lần với `curl -s -o /dev/null -w \"%{http_code} %{time_total}\\n\"`. Kỳ vọng `200` cả hai lần, lần thứ hai nhanh hơn rõ rệt. Bài 12 chỉ cách đọc các header cache giải thích lý do.",
            "**Một slug không tồn tại.** `curl -s -o /dev/null -w \"%{http_code}\\n\" https://app.codedev.test/courses/no-such-course` phải in ra `404`, không phải `200`.",
            "**Một khóa học được xuất bản sau lần build.** Xuất bản một khóa học trên staging và mở nó mà không deploy lại. Với `dynamicParams` để nguyên `true`, nó render được; với `false`, nó là 404, chính là hành vi cần bắt được khi review.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Prerender mọi thứ \"vì tĩnh thì nhanh\".** Cách nhận ra: thời gian build tăng theo catalog và bảng route cho thấy hàng nghìn path. Hãy prerender những trang mà dữ liệu lưu lượng cho thấy là nóng.",
            "**`dynamicParams = false` trên một catalog đang lớn dần.** Cách nhận ra: khóa học hoặc bài học mới trả lời 404 cho tới lần deploy tiếp theo, trong khi API và trang admin hiển thị chúng là đã xuất bản.",
            "**Trả về `null` hoặc một trang trống cho một slug không tồn tại.** Cách nhận ra: `curl -w \"%{http_code}\"` in ra `200` cho một slug không tồn tại, và kết quả tìm kiếm hiển thị các trang khóa học trống. Hãy gọi `notFound()`.",
            "**`generateMetadata` và trang tải cùng dữ liệu một cách riêng rẽ.** Cách nhận ra: hai request API giống hệt nhau cho mỗi lần render trong log. Hãy dùng chung một loader qua `cache()` hoặc `fetch` đã memoize.",
            "**Dùng params mà không await nó.** Cách nhận ra: TypeScript báo `slug` không tồn tại trên kiểu `Promise<...>`, hoặc giá trị là `undefined` lúc chạy trên các phiên bản truyền vào một Promise. Hãy await nó một lần ở đầu hàm.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Một dynamic segment cho mỗi trang một giá trị `params` cho mỗi segment; trong các phiên bản gần đây nó là một Promise cần await, và các giá trị của nó là đầu vào không đáng tin.",
            "`generateStaticParams` quyết định những gì sẵn sàng lúc build, không phải những gì tồn tại: prerender các trang nóng và để `dynamicParams` (mặc định `true`) render phần còn lại ở request đầu tiên; `false` biến mọi slug không được liệt kê thành 404.",
            "Một bản ghi không tồn tại thì gọi `notFound()`, và `generateMetadata` dùng chung loader với trang để mỗi lần render chỉ fetch một lần.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Next.js: generateStaticParams - nextjs.org/docs/app/api-reference/functions/generate-static-params",
            "Tài liệu Next.js: Route Segment Config (dynamicParams) - nextjs.org/docs/app/api-reference/file-conventions/route-segment-config",
            "Tài liệu Next.js: notFound và generateMetadata - nextjs.org/docs/app/api-reference/functions/not-found, nextjs.org/docs/app/api-reference/functions/generate-metadata",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy một dynamic route trong một dự án của bạn và ghi lại, từ dữ liệu lưu lượng thực, có bao nhiêu trang của nó nhận 80% lượt xem. Chỉ prerender những trang đó, đo thời gian build trước và sau, và dùng curl yêu cầu một slug không được tạo và một slug không tồn tại để xác nhận 200 và 404."),
    ],
});
