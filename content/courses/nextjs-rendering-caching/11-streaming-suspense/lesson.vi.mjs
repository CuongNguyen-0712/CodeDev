// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Streaming với Suspense & trạng thái đang tải",
    description:
        "Trang khóa học không hiển thị gì trong gần hai giây vì truy vấn tiến độ cá nhân chặn header công khai của khóa học, và bản sửa đầu tiên, một file loading.tsx, cũng giấu luôn header sau một skeleton. Bạn sẽ học cách streaming với Suspense gửi phần nhanh của trang đi trước, nên đặt boundary ở đâu để header hiện ngay trong khi bảng tiến độ được stream vào sau, các lệnh await tuần tự tạo ra waterfall như thế nào và Promise.all loại bỏ chúng ra sao, và cách error.tsx cùng các error boundary nhỏ hơn giữ cho một bảng bị lỗi không kéo sập cả trang.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học CodeDev",
        problem:
            "Ticket hỗ trợ #5120: \"Khi mở một khóa học, tôi nhìn chằm chằm vào một trang trắng trong hai giây, đôi khi lâu hơn. Các trang web khác hiển thị gì đó ngay lập tức.\" Số liệu real-user monitoring cho /courses/[slug] cũng đồng ý: thời gian đến byte đầu tiên ở p75 là 1,9 s với người học đã đăng nhập và 0,3 s với khách truy cập. Trang tải khóa học, các chương của nó và tiến độ của người học lần lượt từng thứ một, và truy vấn tiến độ, vốn tổng hợp các bài nộp, mất từ 0,9 đến 1,4 s. Thứ Tư, một đồng đội thêm app/courses/[slug]/loading.tsx: trang trắng trở thành một skeleton toàn trang trong cùng hai giây đó, và tiêu đề khóa học, vốn công khai và sẵn sàng sau 120 ms, vẫn xuất hiện sau cùng.",
    },

    content: [
        h2("1. Sự cố: một truy vấn chậm giữ chân cả trang"),
        p("Đây là trang đã được ship. Nó đọc rất trôi từ trên xuống dưới, và đó chính là vấn đề:"),
        code("tsx", `
// app/courses/[slug]/page.tsx - the version that shipped
export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const user = await getSessionUser();                    // reads the session cookie
    const course = await getCourse(slug);                   // ~120 ms, public
    const modules = await getModules(slug);                 // ~150 ms, public, does not need course
    const progress = user ? await getProgress(user.id, slug) : null;   // 900-1400 ms, personal

    return (
        <>
            <CourseHeader course={course} />
            <ModuleList modules={modules} />
            {progress && <ProgressPanel progress={progress} />}
        </>
    );
}`, "page.tsx (shipped)"),
        p("Một server component chỉ trả về JSX của nó sau khi mọi `await` phía trên đã resolve. Trước đó server không có gì để gửi, nên trình duyệt không hiển thị gì. Header chờ các chương, các chương chờ khóa học, và mọi thứ chờ truy vấn tiến độ, phần duy nhất chỉ người học cần và cũng là phần duy nhất chậm."),

        h2("2. Đọc bằng chứng"),
        p("Thêm đo thời gian quanh mỗi loader và yêu cầu trang với tư cách một người học đã đăng nhập. Log server cho thấy các request chạy lần lượt từng cái một:"),
        code("text", `
GET /courses/react-basics  user=u_7
  +0 ms     getSessionUser   start      +8 ms    done
  +8 ms     getCourse        start      +131 ms  done
  +131 ms   getModules       start      +284 ms  done
  +284 ms   getProgress      start      +1612 ms done
  +1631 ms  first byte sent`, "server log with timings"),
        p("Trong Chrome DevTools, mở tab **Network**, chọn request của document và mở **Timing**. \"Waiting for server response\" khoảng 1,6 s còn \"Content Download\" chỉ vài mili giây: server gửi toàn bộ trang trong một lần, sau khi mọi việc đã xong. Bạn có thể đo điều tương tự mà không cần trình duyệt:"),
        code("bash", `
curl -s -o /dev/null -b "session=$SESSION" \\
  -w "first byte %{time_starttransfer}s, total %{time_total}s\\n" \\
  https://app.codedev.test/courses/react-basics

first byte 1.642s, total 1.651s`, "terminal"),
        p("Hai vấn đề ẩn trong log đó. Các lệnh await tạo thành một **waterfall**: `getModules` không cần khóa học, vậy mà nó chỉ bắt đầu khi `getCourse` đã xong. Và trang là **tất cả hoặc không gì cả**: phần nhanh nhất, quan trọng nhất không thể rời server trước khi phần chậm nhất sẵn sàng."),

        h2("3. Ý tưởng cốt lõi: gửi những gì đã sẵn sàng, stream phần còn lại"),
        p("Với App Router, server có thể gửi HTML thành nhiều chunk trong một response. Một **Suspense boundary** đánh dấu nơi nó được phép làm điều đó: nếu thứ gì đó bên trong boundary vẫn đang chờ, server gửi `fallback` của boundary ngay bây giờ, giữ kết nối mở, và sau đó gửi nội dung thật kèm một script nhỏ để thay nó vào. Mọi thứ bên ngoài boundary đi ra trong chunk đầu tiên."),
        code("tsx", `
<CourseHeader course={course} />                      {/* first chunk */}
<Suspense fallback={<ProgressSkeleton />}>            {/* first chunk: the skeleton */}
    <ProgressPanel userId={user.id} slug={slug} />    {/* later chunk: awaits getProgress inside */}
</Suspense>`),
        p("Quy tắc quyết định cách này có hiệu quả hay không: **lệnh `await` chậm phải nằm bên trong component dưới boundary**, không phải trong component cha render boundary. Một Suspense boundary chỉ có thể stream những gì suspend bên dưới nó. Nếu bản thân trang await tiến độ rồi truyền kết quả xuống dưới dạng prop, trang đã chờ rồi, và boundary không còn gì để stream."),
        h3("loading.tsx là một Suspense boundary bao quanh cả trang"),
        p("Một file `loading.tsx` trong một route segment bọc `page.tsx` của segment đó trong một Suspense boundary có fallback là component loading. `layout.tsx` của segment nằm ngoài nó. Điều đó hữu ích cho điều hướng (layout và skeleton xuất hiện ngay trong khi trang tải), nhưng nó coi trang như một khối duy nhất: header khóa học, thứ sẵn sàng sau 120 ms, là một phần của trang, nên nó nằm sau skeleton cùng mọi thứ khác. Đó là lý do bản sửa đầu tiên không cho cảm giác nhanh hơn."),
        h3("Đặt boundary ở đâu"),
        bullets([
            "**Quanh phần chậm, không phải quanh cả trang.** Boundary nằm ở nơi nội dung nhanh kết thúc và nội dung chậm bắt đầu. Ở đây: header và danh sách chương ở ngoài, bảng tiến độ ở trong.",
            "**Quanh dữ liệu cá nhân.** Nội dung công khai có thể được prerender hoặc cache; bảng cá nhân thì không (bài 9). Giữ nó trong boundary riêng cho phép phần công khai đi ra trước, và ở những chế độ prerender một static shell, nó cho phép shell được cache trong khi bảng được render theo từng request.",
            "**Với kích thước khớp với nội dung.** Cho fallback cùng chiều cao với bảng thật để trang không bị giật khi nó đến.",
            "**Không phải quanh mọi thứ.** Mười boundary resolve theo thứ tự ngẫu nhiên tạo ra một trang \"bật\" ra từng mảnh. Hãy gom những phần đi cùng nhau dưới một boundary.",
        ]),
        h3("Khi nào streaming không phải là câu trả lời"),
        bullets([
            "**Nó không làm truy vấn chậm nhanh hơn.** Bảng vẫn mất 1,4 s. Streaming làm cho việc chờ được nhìn thấy và chỉ còn một phần; một index hoặc một hàng tiến độ được tính trước mới sửa được nguyên nhân.",
            "**Nội dung phải có trong HTML đầu tiên** (tiêu đề và phần tóm tắt mà công cụ tìm kiếm index) thuộc về bên ngoài mọi boundary.",
            "**Status code được gửi cùng chunk đầu tiên.** Một khi streaming đã bắt đầu, một 404 hoặc một redirect được phát hiện bên trong một boundary không thể đổi status đã được gửi; Next.js chuyển sang cách khác, như một thẻ meta. Hãy gọi `notFound()` trước boundary đầu tiên, dựa trên dữ liệu mà chính trang await.",
            "**Proxy có buffer.** Một reverse proxy hoặc một lớp nén buffer toàn bộ response sẽ biến streaming trở lại thành một chunk. Nếu các số đo thời gian bên dưới không đổi, hãy kiểm tra cấu hình proxy (với nginx là response buffering) trước khi đổ lỗi cho code.",
        ]),

        h2("4. Waterfall và Promise.all"),
        p("Bên trong một component bất kỳ, hai lệnh await liên tiếp chạy lần lượt ngay cả khi không lệnh nào cần kết quả của lệnh kia. Hãy khởi động các request độc lập cùng lúc và await chúng cùng nhau:"),
        code("tsx", `
// before: 120 ms + 150 ms = 270 ms
const course = await getCourse(slug);
const modules = await getModules(slug);

// after: max(120 ms, 150 ms) = 150 ms
const [course, modules] = await Promise.all([getCourse(slug), getModules(slug)]);`, "remove the waterfall"),
        p("Giữ thứ tự tuần tự khi có một phụ thuộc thật, ví dụ khi truy vấn thứ hai cần một id từ truy vấn thứ nhất. `Promise.all` reject ngay khi một promise reject; hãy dùng `Promise.allSettled` khi trang có thể render dù thiếu một phần dữ liệu. Chuyển truy vấn tiến độ vào boundary riêng của nó cũng loại nó khỏi waterfall: trang không còn chờ nó chút nào nữa."),
        callout("info", "Truyền một promise cho client component",
            "React 19 cho phép một server component khởi động một request và truyền chính promise đó cho một client component, nơi nó được đọc bằng use() bên trong một Suspense boundary. Cách này tiện khi client component cần dữ liệu cho tính tương tác. Các server component chỉ đơn giản await bên trong boundary thì đơn giản hơn và là cách bài này dùng."),

        challenge("chal_quiz_nrc_421"),

        h2("5. Bản sửa"),
        code("tsx", `
// app/courses/[slug]/page.tsx
import { Suspense } from "react";
import { notFound } from "next/navigation";

export default async function CoursePage({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const [course, modules] = await Promise.all([getCourse(slug), getModules(slug)]);   // public, ~150 ms
    if (!course) notFound();                       // before any boundary: a real 404 status

    return (
        <>
            <CourseHeader course={course} />
            <ModuleList modules={modules} />
            <ProgressErrorBoundary>
                <Suspense fallback={<ProgressSkeleton />}>
                    <ProgressPanel slug={slug} />
                </Suspense>
            </ProgressErrorBoundary>
        </>
    );
}

// The personal, slow part awaits its own data, so only it waits.
async function ProgressPanel({ slug }: { slug: string }) {
    const user = await getSessionUser();
    if (!user) return <SignInToTrackProgress />;
    const progress = await getProgress(user.id, slug);
    return <ProgressView progress={progress} />;
}`, "page.tsx (fixed)"),
        p("File `loading.tsx` đã bị xóa: giờ trang tự gửi header của nó sau khoảng 150 ms, và một skeleton toàn trang chỉ giấu nó đi lần nữa. Hãy giữ `loading.tsx` ở những trang không có gì hữu ích để hiển thị sớm; nó vẫn cho một phản hồi tức thì khi điều hướng phía client."),
        h3("Lỗi: error.tsx và các boundary nhỏ hơn"),
        p("Một Suspense boundary xử lý việc chờ, không xử lý việc thất bại. Khi một server component ném lỗi, lỗi đi tới error boundary gần nhất. `error.tsx` trong một route segment là một error boundary như vậy: nó phải là một client component (`\"use client\"`), nó bọc page của segment, và nó thay page bằng UI riêng của nó. Nó nhận lỗi và một hàm để thử lại: từ Next.js 16.3 đó là `retry`, hàm fetch lại segment và render lại nó (bản 16.2 gọi nó là `unstable_retry`), còn `reset` cũ hơn, thứ mà `app/error.jsx` của repository này dùng, chỉ render lại mà không fetch lại. Hãy xem tài liệu cho phiên bản của bạn. Hai chi tiết quan trọng:"),
        bullets([
            "`error.tsx` không bắt được lỗi do `layout.tsx` của **cùng** segment ném ra, vì layout nằm ngoài nó. Lỗi trong một layout đi tới error boundary của segment cha.",
            "Nếu `error.tsx` là boundary duy nhất, một truy vấn tiến độ bị lỗi sẽ thay toàn bộ trang khóa học bằng \"Đã xảy ra lỗi\", kể cả header công khai đã render bình thường. Hãy bọc bảng trong một error boundary nhỏ của riêng nó (một client component, hoặc một thư viện như react-error-boundary) để chỉ bảng đó hiển thị \"Không xem được tiến độ, hãy thử lại\".",
        ]),
        code("tsx", `
"use client";
// components/course/progressErrorBoundary.tsx
import { Component, type ReactNode } from "react";

export class ProgressErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() { return { failed: true }; }
    render() {
        return this.state.failed
            ? <p role="status">Progress is unavailable right now. The course itself is fine.</p>
            : this.props.children;
    }
}`, "progressErrorBoundary.tsx"),

        h2("6. Cách kiểm chứng"),
        numbered([
            "**Byte đầu tiên so với tổng thời gian.** Chạy lại lệnh curl ở mục 2. Kỳ vọng `time_starttransfer` gần với phần công khai (khoảng 0,15 đến 0,2 s) và `time_total` vẫn gần với truy vấn tiến độ. Khoảng chênh giữa hai số là phần được stream.",
            "**Xem các chunk đến.** `curl -N -s -b \"session=$SESSION\" https://app.codedev.test/courses/react-basics` in ra response trong lúc nó được stream: HTML của header và skeleton trước, markup tiến độ sau một khoảng dừng.",
            "**DevTools.** Trong Network > Timing, \"Waiting for server response\" giảm xuống và \"Content Download\" tăng lên. Trong panel Performance, tiêu đề khóa học được vẽ ra từ rất lâu trước bảng tiến độ.",
            "**Log server.** `getCourse` và `getModules` giờ bắt đầu ở cùng một mili giây; `getProgress` bắt đầu sau byte đầu tiên, không phải trước nó.",
            "**Thất bại.** Làm cho `getProgress` ném lỗi trên staging (ví dụ, trỏ nó tới một view không tồn tại). Trang vẫn phải hiển thị header và các chương, với thông báo lỗi của bảng ở vị trí của bảng, và vẫn trả lời `200`.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Await dữ liệu chậm ở component cha, rồi bọc component con trong Suspense.** Cách nhận ra: thời gian đến byte đầu tiên không đổi sau khi thêm boundary. Hãy chuyển lệnh await vào component bên trong boundary.",
            "**Một loading.tsx giấu nội dung nhanh.** Cách nhận ra: skeleton che những phần đã sẵn sàng sau 100 ms, như header công khai. Hãy dùng một boundary quanh phần chậm thay vào đó, hoặc giữ các phần nhanh trong layout.",
            "**Các lệnh await độc lập nối tiếp nhau.** Cách nhận ra: trong log server, mỗi loader bắt đầu khi loader trước kết thúc. Hãy dùng `Promise.all` khi không có gì phụ thuộc vào kết quả trước đó.",
            "**Một error boundary cho cả trang.** Cách nhận ra: lỗi ở một bảng thay cả trang bằng UI lỗi của route. Hãy thêm một boundary nhỏ hơn quanh những phần có thể thất bại riêng lẻ.",
            "**Gọi notFound() bên trong một component được stream.** Cách nhận ra: một khóa học không tồn tại trả lời `200` kèm thông báo không tìm thấy. Hãy kiểm tra sự tồn tại trong page, trước mọi boundary.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Một Suspense boundary cho phép server gửi mọi thứ bên ngoài nó trước và stream phần bên trong sau, nhưng chỉ khi lệnh await chậm nằm bên trong boundary; `loading.tsx` là một boundary bao quanh cả trang.",
            "Đặt boundary ở nơi nội dung công khai nhanh kết thúc và nội dung chậm hoặc cá nhân bắt đầu, và loại bỏ waterfall bằng `Promise.all` cho các request độc lập.",
            "Error boundary tách biệt với Suspense: `error.tsx` thay page của segment, nên hãy cho những phần có thể thất bại riêng lẻ một boundary của riêng chúng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Next.js: loading.js and Streaming - nextjs.org/docs/app/api-reference/file-conventions/loading",
            "Tài liệu Next.js: error.js - nextjs.org/docs/app/api-reference/file-conventions/error",
            "Tài liệu React: Suspense và use - react.dev/reference/react/Suspense, react.dev/reference/react/use",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một trang của bạn có tải dữ liệu cá nhân. Log thời điểm bắt đầu và kết thúc của mọi loader, vẽ waterfall ra giấy, rồi chuyển phần cá nhân chậm nhất vào Suspense boundary và error boundary riêng của nó. So sánh thời gian đến byte đầu tiên và tổng thời gian bằng curl trước và sau, và cố ý làm phần chậm thất bại để kiểm tra rằng phần còn lại của trang vẫn sống sót."),
    ],
});
