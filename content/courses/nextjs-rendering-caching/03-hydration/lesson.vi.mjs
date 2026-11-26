// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Lỗi hydration: ý nghĩa và cách sửa",
    description:
        "Trang chủ của CodeDev báo lỗi \"Text content does not match server-rendered HTML\" chỉ với người học dùng tiếng Việt: server định dạng giá và ngày theo en-US và UTC, còn trình duyệt theo vi-VN và Asia/Ho_Chi_Minh. Bạn sẽ học hydration là gì, vì sao lần render trên server và trên trình duyệt phải khớp nhau, những nguyên nhân thường gặp của sự không khớp (định dạng theo locale và múi giờ, Date.now, id ngẫu nhiên, nhánh typeof window), và cách sửa đúng cho từng nguyên nhân: định dạng trên server với locale và múi giờ tường minh, useId, effect cho dữ liệu chỉ có trên trình duyệt, component chỉ chạy phía client, và suppressHydrationWarning chỉ dành cho mốc thời gian.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học CodeDev",
        problem:
            "Kể từ khi Trang chủ được thiết kế lại, công cụ theo dõi lỗi của https://app.codedev.test/dashboard đã ghi nhận 2.340 lỗi hydration trong một tuần. Bộ phận hỗ trợ có một ticket tương ứng tên \"Text content does not match server-rendered HTML\" kèm ảnh chụp màn hình từ một người học ở Hà Nội: giá khóa học của cô ấy nhấp nháy từ \"149,000 VND\" sang \"149.000 VND\" khi trang tải và nút \"Tiếp tục\" không phản hồi trong giây lát. 97% số lỗi đến từ trình duyệt đặt tiếng Việt. Không ai trong team, với laptop đặt tiếng Anh, tái hiện được lỗi.",
    },

    content: [
        h2("1. Sự cố: một lỗi chỉ người học dùng tiếng Việt nhìn thấy"),
        p("Tiêu đề ticket là thông báo mà các phiên bản React cũ in ra (\"Text content does not match server-rendered HTML\"). React 19, phiên bản CodeDev đang chạy, diễn đạt khác đi, và công cụ theo dõi lỗi gộp chúng lại với nhau:"),
        code("text", `
Hydration failed because the server rendered text didn't match the client.
As a result this tree will be regenerated on the client. This can happen if a
SSR-ed Client Component used:
- A server/client branch \`if (typeof window !== 'undefined')\`.
- Variable input such as \`Date.now()\` or \`Math.random()\` which changes each time it's called.
- Date formatting in a user's locale which doesn't match the server.
...
Events (7 days): 2,340    browser locale: vi-VN 97%, en-US 3%    route: /dashboard`, "error tracker"),
        p("Component render các thẻ khóa học trên Trang chủ trông vô hại:"),
        code("tsx", `
// components/EnrollmentCard.tsx
"use client";
import { useState } from "react";

export function EnrollmentCard({ enrollment }: { enrollment: Enrollment }) {
    const [expanded, setExpanded] = useState(false);
    return (
        <article>
            <h3>{enrollment.courseTitle}</h3>
            <span>{enrollment.priceVnd.toLocaleString()} VND</span>
            <span>Enrolled {new Date(enrollment.enrolledAt).toLocaleDateString()}</span>
            <button type="button" onClick={() => setExpanded(!expanded)}>Details</button>
        </article>
    );
}`, "EnrollmentCard.tsx"),
        p("`toLocaleString()` và `toLocaleDateString()` không có tham số sẽ dùng locale và múi giờ **của máy đang chạy code**. Component này chạy hai lần: một lần trên web server (Node, en-US, UTC) và một lần trong trình duyệt của người học (vi-VN, Asia/Ho_Chi_Minh). Hai máy, hai câu trả lời. Với một laptop đặt tiếng Anh ở văn phòng, hai câu trả lời tình cờ giống nhau, vì thế không ai tái hiện được lỗi."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Bạn không cần một laptop đặt tiếng Việt. Trong Chrome DevTools, mở panel **Sensors** (Ctrl+Shift+P, gõ \"sensors\"), và trong mục **Location** đặt **Timezone ID** tùy chỉnh là `Asia/Ho_Chi_Minh` và **Locale** là `vi-VN`. Tải lại Trang chủ ở chế độ development: lớp phủ báo lỗi của Next.js hiển thị sự không khớp dưới dạng diff, dòng của client có `+` và dòng của server có `-`:"),
        code("text", `
  <EnrollmentCard enrollment={{...}}>
    <article>
      <h3>
      <span>
+       149.000 VND
-       149,000 VND
      <span>
+       Enrolled 26/10/2026
-       Enrolled 10/25/2026`, "Next.js dev overlay"),
        p("Bạn có thể xác nhận từng nửa câu chuyện trong Node, cùng runtime với server, bằng cách truyền locale và múi giờ tường minh:"),
        code("bash", `
$ node -e 'console.log((149000).toLocaleString("en-US"), (149000).toLocaleString("vi-VN"))'
149,000 149.000

$ node -e 'const d = new Date("2026-10-25T18:30:00Z");
  console.log(d.toLocaleDateString("en-US", { timeZone: "UTC" }), d.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }))'
10/25/2026 26/10/2026`, "terminal"),
        p("Hai nguyên nhân riêng biệt: **locale** thay đổi dấu phân cách và thứ tự ngày, tháng, còn **múi giờ** thay đổi chính ngày đó với một lượt đăng ký học diễn ra vào tối muộn theo giờ UTC (18:30 UTC là 01:30 sáng hôm sau ở Việt Nam). Bản sửa nào chỉ xử lý một trong hai sẽ bỏ sót cái còn lại."),

        h2("3. Ý tưởng cốt lõi: hai lần render phải khớp nhau"),
        p("Một client component được render trên server để tạo HTML mà người học thấy đầu tiên. Sau đó trình duyệt tải JavaScript của nó về và React render lại nó, lần này để gắn state và event handler vào HTML đã có trên màn hình. Bước thứ hai đó là **hydration**. React mong lần render trên trình duyệt tạo ra đúng y những gì server đã gửi, vì nó dùng lại DOM hiện có thay vì dựng DOM mới."),
        p("Khi hai lần render không khớp, React không thể tin HTML đó:"),
        bullets([
            "**Text khác nhau:** React 19 bỏ HTML của server tới ranh giới `<Suspense>` gần nhất và render lại phần đó trong trình duyệt. Người học thấy màn hình nhấp nháy, và phần đó của trang không tương tác được cho tới khi lần render phía client xong; đó chính là nút \"Tiếp tục\" không phản hồi trong ticket.",
            "**Attribute khác nhau** (một `id`, một `class`, một `href`): React ghi log \"A tree hydrated but some attributes of the server rendered HTML didn't match the client properties. This won't be patched up.\" DOM giữ giá trị của server, điều có thể làm hỏng những thứ như một label trỏ tới một input.",
            "**Server component không được hydrate.** Chúng render một lần, trên server, và trình duyệt nhận kết quả. Định dạng ngày trong một server component không thể gây ra sự không khớp, và đó là chìa khóa của bản sửa chính bên dưới.",
        ]),
        h3("Những nguyên nhân thường gặp"),
        bullets([
            "**Mặc định về locale và múi giờ:** `toLocaleString()`, `toLocaleDateString()`, `Intl.NumberFormat()` hoặc `Intl.DateTimeFormat()` không có locale và `timeZone` tường minh.",
            "**Giá trị thay đổi ở mỗi lần gọi:** `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()` được dùng trong lúc render.",
            "**Nhánh chỉ dành cho trình duyệt:** `typeof window !== \"undefined\"`, `localStorage`, `navigator.language`, `window.innerWidth` được đọc trong lúc render. Trên server chúng đi vào nhánh còn lại.",
            "**Lồng HTML không hợp lệ:** một `<div>` bên trong một `<p>`, hoặc một `<a>` bên trong một `<a>`. Bộ parse của trình duyệt sắp xếp lại HTML của server trước khi React nhìn thấy nó.",
            "**Extension của trình duyệt** chỉnh sửa trang trước khi React tải xong. Bạn không thể sửa những thứ đó bằng code; hãy kiểm tra bằng một profile không có extension trước khi đuổi theo chúng.",
        ]),
        challenge("chal_quiz_nrc_131"),

        h2("4. Ví dụ minh họa: mỗi nguyên nhân một cách sửa"),
        h3("Định dạng trên server, với locale và múi giờ tường minh"),
        p("Trang chủ vốn đã là động (nó hiển thị dữ liệu riêng của người học đã đăng nhập), và ngôn ngữ cùng múi giờ của người học đã được lưu trong phần cài đặt. Vì vậy server có thể tạo ra chuỗi cuối cùng và truyền chúng cho client component dưới dạng text thuần:"),
        code("typescript", `
// lib/format.ts - no defaults: the caller always says which locale and time zone
export function formatVnd(amount: number, locale: string): string {
    return new Intl.NumberFormat(locale, { style: "currency", currency: "VND" }).format(amount);
}

export function formatDay(iso: string, locale: string, timeZone: string): string {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(new Date(iso));
}`, "lib/format.ts"),
        code("tsx", `
// app/dashboard/page.tsx - server component
export default async function DashboardPage() {
    const learner = await requireLearner();
    const { locale = "vi-VN", timeZone = "Asia/Ho_Chi_Minh" } = learner.preferences;
    const enrollments = await getEnrollments(learner.id);

    return enrollments.map((e) => (
        <EnrollmentCard
            key={e.id}
            title={e.courseTitle}
            price={formatVnd(e.priceVnd, locale)}                   // "149.000 ₫" for vi-VN
            enrolledOn={formatDay(e.enrolledAt, locale, timeZone)}   // "26 thg 10, 2026"
        />
    ));
}`, "app/dashboard/page.tsx"),
        p("Giờ đây `EnrollmentCard` render hai chuỗi mà nó nhận được; nó không bao giờ định dạng gì cả, nên cả hai lần render in ra cùng một text. Truyền locale và `timeZone` tường minh bên trong client component cũng sẽ chạy được trong đa số trường hợp, nhưng Node của server và trình duyệt của người học mang theo bản dữ liệu locale Unicode (ICU) riêng của mỗi bên, và những chi tiết nhỏ như loại khoảng trắng trước AM/PM đã thay đổi giữa các phiên bản. Định dạng một lần, trên server, loại bỏ rủi ro đó."),
        callout("warning", "Đừng đọc Accept-Language trên một trang được cache để chọn locale",
            "Đọc headers() để chọn locale khiến route trở thành động (bài 1.1). Trên một trang công khai được cache như catalog, hãy định dạng bằng locale cố định của trang web (giá trên CodeDev luôn hiển thị theo vi-VN VND), hoặc đưa locale vào URL (/vi/courses, /en/courses) để mỗi ngôn ngữ là một trang được cache riêng."),
        h3("Id: useId"),
        p("Một id tạo bằng `Math.random()` khác nhau ở mỗi lần render, nên một `<label htmlFor>` và `<input id>` của nó không còn khớp nhau sau hydration. `useId` tạo id từ vị trí của component trong cây, thứ giống nhau trên server và trong trình duyệt:"),
        code("tsx", `
"use client";
import { useId } from "react";

export function SearchField() {
    const id = useId();
    return (
        <>
            <label htmlFor={id}>Search courses</label>
            <input id={id} type="search" />
        </>
    );
}`, "SearchField.tsx"),
        h3("Dữ liệu chỉ có trên trình duyệt: render phiên bản của server trước, rồi cập nhật"),
        p("Lần render đầu tiên trên trình duyệt phải khớp với server, nên hãy bắt đầu bằng những gì server có thể biết và đọc bộ nhớ của trình duyệt trong một effect, thứ chỉ chạy sau hydration:"),
        code("tsx", `
"use client";
import { useEffect, useState } from "react";

export function ContinueLink() {
    const [last, setLast] = useState<string | null>(null);     // same value as on the server
    useEffect(() => setLast(localStorage.getItem("lastLesson")), []);
    return <a href={last ?? "/courses"}>{last ? "Continue where you left off" : "Browse courses"}</a>;
}`, "ContinueLink.tsx"),
        p("Link thay đổi một chút sau khi tải. Nếu cú nhảy đó không chấp nhận được, và component không có ý nghĩa gì khi không có trình duyệt (một biểu đồ đo kích thước container của nó, một trình soạn thảo), hãy bỏ qua nó trên server: trong một client component, `dynamic(() => import(\"./CodeEditor\"), { ssr: false, loading: () => <EditorSkeleton /> })` từ `next/dynamic` chỉ render phần giữ chỗ trên server. Với những giá trị thay đổi trong lúc trang đang mở, `useSyncExternalStore` với một `getServerSnapshot` cho hành vi tương tự: server trước."),
        h3("Mốc thời gian: chỗ duy nhất dành cho suppressHydrationWarning"),
        p("\"Cập nhật 3 phút trước\" phụ thuộc vào đồng hồ, và đồng hồ của server và trình duyệt sẽ không bao giờ khớp đến từng giây. Cho text đó, và chỉ những text giống như vậy, React cung cấp một lối thoát:"),
        code("tsx", `
<time dateTime={updatedAtIso} suppressHydrationWarning>
    {formatRelative(updatedAtIso, Date.now())}
</time>`, "UpdatedAgo.tsx"),
        p("Nó tắt cảnh báo cho text và attribute của chính phần tử này, chỉ một cấp, và nó không làm hai lần render khớp nhau: một trong hai text vẫn nằm trên màn hình cho tới lần cập nhật tiếp theo. Điều đó chấp nhận được với \"3 phút trước\" bên cạnh \"4 phút trước\". Nó không bao giờ chấp nhận được với giá, ngày hay id, nơi sự khác biệt là một bug."),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Ghi đè trong DevTools Sensors.** Đặt locale là `vi-VN` và múi giờ là `Asia/Ho_Chi_Minh` (và thử một cặp thứ hai, như `en-US` với `America/Los_Angeles`), tải lại ở chế độ development: console không được có lỗi hydration nào.",
            "**Một bài kiểm thử end-to-end cho mỗi locale.** Playwright có thể đặt `locale` và `timezoneId` cho một browser context. Tải Trang chủ với `vi-VN` và cho bài kiểm thử thất bại nếu có bất kỳ thông báo console nào chứa \"Hydration failed\" hoặc \"didn't match\".",
            "**Một bài kiểm thử unit cho các hàm định dạng.** Trong Node, assert rằng `formatVnd(149000, \"vi-VN\")` và `formatDay(...)` với một mốc thời gian UTC buổi tối cho ra đúng những chuỗi bạn mong đợi. Nếu chúng phụ thuộc vào máy, bài kiểm thử sẽ thất bại trên một máy có mặc định khác.",
            "**Số liệu production.** Nhóm lỗi hydration trong công cụ theo dõi lỗi theo route và locale của trình duyệt. Sau release, tỷ lệ của vi-VN phải giảm về 0, không chỉ giảm bớt.",
            "**Một lệnh grep tìm giá trị mặc định.** `grep -rnE \"toLocale(Date|Time)?String\\(\\)\" app components` liệt kê mọi lệnh gọi định dạng bằng mặc định của máy.",
        ]),

        h2("6. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Sửa múi giờ hoặc locale của server.** `TZ=Asia/Ho_Chi_Minh` trên server làm lỗi biến mất với một quốc gia và chuyển nó sang các quốc gia khác, và không làm gì được cho dấu phân cách số. Cách nhận ra: xem config deploy; lệnh gọi định dạng nên tự nêu locale và múi giờ của nó.",
            "**`suppressHydrationWarning` trên mọi thứ có cảnh báo.** Nó giấu lỗi và giữ lại text hoặc attribute sai. Cách nhận ra: grep tìm nó; mọi chỗ dùng phải nằm trên một mốc thời gian tương đối.",
            "**Tin rằng `\"use client\"` nghĩa là chỉ chạy trên trình duyệt.** Client component cũng được render trên server. Cách nhận ra: code đọc `window` hoặc `localStorage` trong lúc render, được bảo vệ bằng `typeof window`.",
            "**Id ngẫu nhiên hoặc dựa trên bộ đếm.** `Math.random()`, `Date.now()` hoặc một bộ đếm ở cấp module trong id. Cách nhận ra: các thông báo attribute không khớp nhắc tới `id`, `htmlFor` hoặc `aria-*`.",
            "**Đọc request header trên một trang được cache để sửa locale.** Nó khiến trang trở thành động và chậm hơn với mọi người. Cách nhận ra: `headers()` trong một trang mà output của build từng hiển thị là tĩnh.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Hydration dùng lại HTML của server, nên lần render đầu tiên trên trình duyệt của mọi client component phải tạo ra output y hệt; server component không được hydrate và không thể gây ra sự không khớp.",
            "Phần lớn sự không khớp đến từ giá trị mặc định và đầu vào bên lề: locale và múi giờ của máy, Date.now và Math.random, và các nhánh chỉ dành cho trình duyệt; hãy cho việc định dạng một locale và múi giờ tường minh, tốt nhất là trên server, và dùng useId cho id.",
            "Đọc dữ liệu chỉ có trên trình duyệt sau hydration (một effect, useSyncExternalStore hoặc một component chỉ chạy phía client), và chỉ dùng suppressHydrationWarning cho những mốc thời gian không bao giờ khớp được.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu React, hydrateRoot: hydration mismatches và suppressHydrationWarning - react.dev/reference/react-dom/client/hydrateRoot",
            "Tài liệu React, useId - react.dev/reference/react/useId",
            "MDN Web Docs, Intl.DateTimeFormat và Intl.NumberFormat (các tùy chọn locale và timeZone)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Mở một ứng dụng Next.js bạn đang làm với panel Sensors của DevTools đặt locale và múi giờ khác xa của bạn (vi-VN với Asia/Ho_Chi_Minh, hoặc ja-JP với Asia/Tokyo) và bấm qua các trang chính của nó với console đang mở. Với mỗi thông báo hydration, ghi lại nguyên nhân theo mục 3 và cách sửa theo mục 4 mà bạn sẽ áp dụng."),
    ],
});
