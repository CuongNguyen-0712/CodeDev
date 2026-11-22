// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Server hay client component? Quyết định cho từng component",
    description:
        "Một dòng \"use client\" ở đầu trang khóa học của CodeDev đã biến đề cương, phần đánh giá và một thư viện biểu đồ thành code chạy trên trình duyệt, và lượng JavaScript của trang tăng gấp ba. Bạn sẽ học thứ gì chạy ở đâu trong App Router, vì sao \"use client\" là một ranh giới kéo theo mọi thứ nó import, cách đẩy nó xuống lá nhỏ nhất cần state hoặc event, cách giữ server component bên trong client component bằng children, những prop nào được đi qua ranh giới, và cách kiểm tra kết quả trong bundle.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học CodeDev",
        problem:
            "Một ticket sản phẩm yêu cầu nút bật/tắt \"Show all lessons\" trên trang khóa học. Pull request thêm useState vào CourseView, component render toàn bộ thân trang, và đặt \"use client\" ở đầu file để build chạy qua. Hai tuần sau, báo cáo hiệu năng di động của https://app.codedev.test/courses/react-basics cho thấy JavaScript của trang tăng từ 96 kB lên 312 kB (đã gzip) và Largest Contentful Paint trên một điện thoại Android tầm trung tăng từ 1,9 s lên 3,8 s. Nút bật/tắt chỉ có 20 dòng.",
    },

    content: [
        h2("1. Sự cố: một directive, cả trang"),
        p("Đây là thay đổi đã được đưa lên:"),
        code("tsx", `
// app/courses/[slug]/CourseView.tsx  (PR #1012 "Show all lessons toggle")
+"use client";
+import { useState } from "react";
 import { CourseHeader } from "./CourseHeader";
 import { Syllabus } from "./Syllabus";
 import { EnrollButton } from "@/components/EnrollButton";
 import { ProgressChart } from "@/components/ProgressChart";   // imports a chart library
 import { Reviews } from "./Reviews";

 export function CourseView({ course, stats, reviews }: CourseViewProps) {
+    const [showAll, setShowAll] = useState(false);
     return (
         <main>
             <CourseHeader course={course} />
-            <Syllabus modules={course.modules} />
+            <Syllabus modules={course.modules} showAll={showAll} />
+            <button onClick={() => setShowAll(!showAll)}>Show all lessons</button>
             ...`, "PR #1012"),
        p("Không có directive, build thất bại với lỗi nói rằng `useState` chỉ dùng được trong client component. Thêm `\"use client\"` sửa được lỗi, nhưng cũng chuyển CourseHeader, Syllabus, ProgressChart cùng thư viện biểu đồ của nó và Reviews vào bundle của trình duyệt, vì mọi module mà một client component import đều trở thành code phía client. Không component nào trong số đó cần như vậy. Trang trông y hệt; nó chỉ gửi nhiều JavaScript gấp ba, và điện thoại phải tải, parse và chạy chỗ đó trước khi trang phản hồi các lần chạm."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Mở trang khóa học trong Chrome với DevTools, chọn tab **Network**, lọc theo **JS** và tải lại khi đã tắt cache. Thanh trạng thái ở dưới cùng hiển thị tổng dung lượng đã truyền. So release trước PR #1012 với release sau đó:"),
        code("text", `
                                  before #1012     after #1012
JS transferred (gzipped)              96 kB          312 kB
largest chunk                         41 kB          131 kB   <- contains the chart library
LCP, Moto G class phone, 4G           1.9 s          3.8 s`, "Network tab and Lighthouse"),
        p("Sau đó hỏi code xem những file nào là điểm vào phía client. Mỗi file có directive là điểm bắt đầu của một cây con phía client, và mọi thứ nó import đều đi theo:"),
        code("bash", `
$ grep -rln '"use client"' app/courses components
app/courses/[slug]/CourseView.tsx
components/EnrollButton.tsx
components/ThemeToggle.tsx

$ grep -n "^import" app/courses/[slug]/CourseView.tsx
2:import { useState } from "react";
3:import { CourseHeader } from "./CourseHeader";
4:import { Syllabus } from "./Syllabus";
5:import { EnrollButton } from "@/components/EnrollButton";
6:import { ProgressChart } from "@/components/ProgressChart";
7:import { Reviews } from "./Reviews";`, "terminal"),
        p("Directive nằm trên component render cả trang, nên cây con phía client chính là cả trang. Chỉ có hai thứ trong đó cần trình duyệt: nút bật/tắt và tooltip khi rê chuột của biểu đồ."),

        h2("3. Ý tưởng cốt lõi: thứ gì chạy ở đâu"),
        p("Trong App Router, mọi component đều là **server component** trừ khi có gì đó biến nó thành client component. Hai loại làm những việc khác nhau:"),
        bullets([
            "**Server component** chỉ chạy trên server. Chúng có thể là `async`, đọc trực tiếp database và secret, và code của chúng không bao giờ được gửi tới trình duyệt: chỉ kết quả render của chúng được gửi. Chúng không dùng được state, effect, event handler hay API của trình duyệt, vì không thứ nào trong số đó tồn tại trên server.",
            "**Client component** được render trên server để tạo HTML đầu tiên **và** chạy lại trong trình duyệt, nơi React gắn event handler và state vào HTML đó (hydration, bài tiếp theo). Code của chúng được mọi người truy cập tải về, parse và thực thi. Chúng cần thiết cho `useState`, `useEffect`, `onClick` và các thứ tương tự, cùng các API như `window`, `localStorage` hay `IntersectionObserver`.",
        ]),
        h3("\"use client\" là một ranh giới, không phải một nhãn"),
        p("`\"use client\"` ở đầu file nói rằng: module này và **mọi thứ nó import** thuộc về bundle phía client. Một file không có directive cũng trở thành code phía client nếu nó được import từ một file client. Đó là cách Reviews lọt vào trình duyệt mà không ai đụng vào Reviews.tsx. Vì vậy câu hỏi không bao giờ là \"component này có tương tác không?\" mà là \"chỗ nhỏ nhất mà tôi có thể bắt đầu cây con phía client là ở đâu?\""),
        p("Từ đó có hai quy tắc:"),
        numbered([
            "**Đẩy directive xuống lá cần nó.** Một nút bật/tắt cần state; đề cương mà nó hiển thị thì không. Hãy biến nút bật/tắt thành client component và giữ danh sách trên server.",
            "**Truyền server component vào dưới dạng `children` (hoặc bất kỳ prop JSX nào), không phải import.** Một client component có thể render JSX mà nó nhận được. Server render JSX đó, còn client component chỉ quyết định đặt nó ở đâu, nên `<SyllabusToggle><Syllabus /></SyllabusToggle>` giữ Syllabus là server component.",
        ]),
        h3("Thứ gì được đi qua ranh giới"),
        p("Prop từ server component sang client component đi qua mạng cùng với trang: React serialize chúng trên server và dựng lại chúng trong trình duyệt. Dữ liệu đi qua được; hành vi thì không:"),
        bullets([
            "**Đi qua được:** string, number, boolean, `null`, mảng và object thuần chứa những thứ đó, `Date` (React 19 serialize được nó), `Map` và `Set`, promise, phần tử JSX (kể cả `children`), và Server Function được đánh dấu `\"use server\"`, thứ đi qua dưới dạng một tham chiếu mà trình duyệt có thể gọi.",
            "**Không đi qua được:** hàm thông thường (`onEnrolled={() => ...}`), instance của các class của riêng bạn (một class `Course` có method, một kiểu decimal từ database driver), symbol. Hãy chuyển sang dữ liệu thuần trên server, hoặc chuyển hàm vào trong client component.",
            "**Giữa hai client component** không có ranh giới nào: hàm và instance của class được truyền trong bộ nhớ như trong mọi ứng dụng React.",
        ]),
        callout("info", "Khi nào không cần bận tâm",
            "Một trang chủ yếu là tương tác (một trình soạn thảo code, một bảng kéo thả) sẽ chủ yếu gồm client component, và điều đó ổn: khi đó ranh giới nằm gần đỉnh vì một lý do chính đáng. Quy tắc không phải là \"tránh client component\" mà là \"đừng vô tình biến phần tĩnh thành code phía client\". Ngoài ra, vài kilobyte trên một trang admin nội bộ có thể không đáng để refactor; hãy đo trước khi tách."),
        challenge("chal_quiz_nrc_121"),

        h2("4. Ví dụ minh họa: trang khóa học, tách theo từng component"),
        p("Trang vẫn là server component: nó tải dữ liệu và quyết định bố cục. Mỗi client component là một lá chỉ làm một việc:"),
        code("tsx", `
// app/courses/[slug]/page.tsx  - server component (no directive)
import { notFound } from "next/navigation";
import { getCourseBySlug, getCourseStats, getReviews } from "@/lib/courses";   // Postgres

export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const course = await getCourseBySlug(slug);
    if (!course) notFound();
    const [stats, reviews] = await Promise.all([getCourseStats(course.id), getReviews(course.id)]);

    return (
        <main>
            <CourseHeader title={course.title} level={course.level} rating={course.rating} />
            <SyllabusToggle lessonCount={course.lessonCount}>
                <Syllabus modules={course.modules} />          {/* still rendered on the server */}
            </SyllabusToggle>
            <EnrollButton courseId={course.id} />
            <ProgressChart points={stats.weekly} updatedAt={stats.updatedAt} />   {/* Date: allowed */}
            <Reviews reviews={reviews} />
        </main>
    );
}`, "app/courses/[slug]/page.tsx"),
        code("tsx", `
// app/courses/[slug]/SyllabusToggle.tsx - the only state on the page
"use client";
import { useState, type ReactNode } from "react";

export function SyllabusToggle({ lessonCount, children }: { lessonCount: number; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    return (
        <section>
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
                {open ? "Hide lessons" : \`Show all \${lessonCount} lessons\`}
            </button>
            {/* hidden, not removed: the syllabus stays in the HTML for crawlers and screen readers */}
            <div hidden={!open}>{children}</div>
        </section>
    );
}`, "SyllabusToggle.tsx"),
        code("tsx", `
// components/EnrollButton.tsx - the click handler lives here, so no function crosses the boundary
"use client";
import { useTransition } from "react";
import { enroll } from "@/app/courses/actions";      // a Server Function ("use server")

export function EnrollButton({ courseId }: { courseId: string }) {
    const [pending, startTransition] = useTransition();
    return (
        <button type="button" disabled={pending} onClick={() => startTransition(() => enroll(courseId))}>
            {pending ? "Enrolling..." : "Enroll"}
        </button>
    );
}`, "EnrollButton.tsx"),
        p("ProgressChart giữ `\"use client\"` của riêng nó vì thư viện biểu đồ cần DOM cho tooltip. Giờ nó là file duy nhất kéo thư viện vào, và nó nhận dữ liệu thuần (một mảng điểm và một `Date`). Nếu biểu đồ nằm dưới màn hình đầu tiên, bạn cũng có thể tải nó lười (lazy) bằng `next/dynamic` từ một client component, để code của nó chỉ được tải khi sắp cần đến."),
        h3("Giữ code server ngoài client ngay từ cách tổ chức"),
        p("Đánh dấu các module không bao giờ được tới trình duyệt bằng package `server-only`. Nếu bất kỳ file client nào import chúng, trực tiếp hay qua một module khác, build sẽ thất bại thay vì gửi đi code database hoặc cố làm vậy:"),
        code("typescript", `
// lib/courses.ts
import "server-only";
import { sql } from "./db";

export async function getCourseBySlug(slug: string) {
    const rows = await sql\`select id, slug, title, level, rating from courses where slug = \${slug} and published\`;
    return rows[0] ?? null;
}`, "lib/courses.ts"),
        p("Biến môi trường có một cơ chế chặn tương tự: chỉ những biến có tiền tố `NEXT_PUBLIC_` mới được inline vào code phía client. Một biến riêng tư như `DATABASE_URL` được đọc trong client component sẽ bị thay bằng chuỗi rỗng, thứ thường hiện ra dưới dạng một bug \"undefined\" khó hiểu hơn là một vụ rò rỉ. Dù thế nào, đó cũng là dấu hiệu code đang nằm sai phía của ranh giới."),

        h2("5. Bài tập"),
        p("Lên kế hoạch ranh giới cho một cây component. Với mỗi component, hãy quyết định nó chạy ở đâu, file nào nhận directive, prop nào không đi qua được, code chỉ dành cho server nào đã lọt sang client, và trình duyệt phải tải bao nhiêu kilobyte. Các ca kiểm thử có cả cây của sự cố, với nút bật/tắt nằm trong component trang."),
        challenge("chal_coding_nrc_122"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Tab Network.** Lọc theo JS, tắt cache và tải lại: tổng dung lượng truyền của trang khóa học giảm từ 312 kB về 104 kB sau khi tách. Tìm trong các chunk (bảng Sources, Ctrl+Shift+F) một chuỗi từ thư viện biểu đồ để xem trang nào tải nó.",
            "**Một bundle analyzer.** Nó cho thấy module nào nằm trong chunk client nào. Công cụ khác nhau giữa build webpack và Turbopack; hãy xem tài liệu Next.js cho phiên bản của bạn.",
            "**Danh sách directive.** `grep -rln '\"use client\"' app components` nên liệt kê những file lá nhỏ. Một component ở cấp trang hay cấp layout có trong danh sách đó cần một lý do trong pull request của nó.",
            "**Import `server-only`.** Thêm nó vào mọi module chạm tới database hoặc secret; khi đó một import sai sẽ làm `next build` thất bại trong CI.",
            "**Lighthouse với cấu hình điện thoại bị giới hạn tốc độ.** Total Blocking Time và LCP là nơi lượng JavaScript gửi đi lộ ra với người dùng.",
        ]),

        h2("7. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**`\"use client\"` trên một component trang hay layout chỉ để một hook biên dịch được.** Mọi thứ nó import đều đi theo. Cách nhận ra: grep tìm directive và đọc danh sách import của từng file tìm được.",
            "**Truyền event handler từ server component.** Lần render thất bại với \"Functions cannot be passed directly to Client Components\". Cách nhận ra: thông báo lỗi đó; sửa bằng cách chuyển handler vào client component hoặc dùng một Server Function.",
            "**Import một server component vào client component.** Nó lặng lẽ trở thành code phía client (và thất bại nếu nó là async hoặc đọc database). Cách nhận ra: xem danh sách import của file client; hãy truyền nó dưới dạng `children`.",
            "**Bọc ứng dụng trong một client provider rồi cho rằng mọi thứ bên dưới đều là client.** Một provider render `{children}` không biến những children đó thành client component: chúng được server render rồi truyền vào. Cách nhận ra sự nhầm lẫn: ai đó thêm `\"use client\"` vào các trang \"vì chúng nằm trong provider\".",
            "**Cho rằng client component chỉ chạy trong trình duyệt.** Nó còn được render trên server để tạo HTML đầu tiên, nên ở đó `window` là undefined. Cách nhận ra: `ReferenceError: window is not defined` lúc build hoặc một lỗi hydration (bài tiếp theo).",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Component mặc định là server component; chỉ biến một component thành client component khi cần state, effect, event handler hoặc API của trình duyệt.",
            "`\"use client\"` là một ranh giới kéo theo mọi module mà file đó import: hãy đặt nó trên lá nhỏ nhất, và truyền server component vào client component dưới dạng `children`.",
            "Prop đi từ server sang client phải là dữ liệu serialize được (string, number, object thuần, mảng, Date, JSX, Server Function); hãy kiểm tra kết quả trong bundle, không phải bằng cách đọc trang.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Next.js, Server and Client Components - nextjs.org/docs/app/getting-started/server-and-client-components",
            "Tài liệu React, 'use client' (các kiểu serialize được) và 'use server' - react.dev/reference/rsc/use-client",
            "Tài liệu Next.js, Environment Variables (tiền tố NEXT_PUBLIC_) - nextjs.org/docs/app/guides/environment-variables",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê mọi file có \"use client\" trong một ứng dụng Next.js mà bạn biết. Với mỗi file, ghi lý do (state, effect, handler, API trình duyệt) và danh sách module nó import. Chọn file có danh sách import dài nhất và phác thảo cách bạn sẽ tách nó: phần nào giữ directive, và phần nào trở thành children do server render. Đo lượng JS truyền đi trước và sau."),
    ],
});
