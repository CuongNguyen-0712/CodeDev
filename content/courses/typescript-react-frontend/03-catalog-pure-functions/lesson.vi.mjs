// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Lọc, sắp xếp & phân trang danh mục bằng hàm thuần",
    description:
        "Bấm tab \"Newest\" (Mới nhất) trên catalog của CodeDev cũng sắp xếp lại luôn sidebar \"Top rated\" (Đánh giá cao nhất), vì trang gọi .sort() trong lúc render trên chính mảng mà query cache đang giữ. Bạn sẽ học cách viết tìm kiếm, bộ lọc, sắp xếp và phân trang dưới dạng hàm thuần trên Course[]: không bao giờ mutate input, cho mọi phép sắp xếp một tie-break ổn định để các trang không xê dịch, kẹp các trang nằm ngoài phạm vi, và kiểm thử tất cả bằng dữ liệu thường, không cần trình duyệt.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học tập CodeDev",
        problem:
            "QA báo một bug trên catalog tại https://app.codedev.test/courses: sau khi bấm tab \"Newest\" (Mới nhất), sidebar \"Top rated this month\" (Đánh giá cao nhất tháng này) hiện các khóa học mới nhất ở trên cùng thay vì các khóa được đánh giá cao nhất, và nó cứ sai như vậy cho tới khi tải lại trang. Một báo cáo thứ hai nói trang 2 của \"Top rated\" đôi khi lặp lại một khóa học của trang 1 và bỏ sót một khóa khác. Cả code sidebar lẫn code phân trang đều không thay đổi trong release vừa rồi; release đó thêm tab \"Newest\".",
    },

    content: [
        h2("1. Sự cố: một phép sắp xếp chạm tới component khác"),
        p("Tab \"Newest\" được thêm bằng ba dòng bên trong phần render của trang catalog:"),
        code("tsx", `
// CatalogPage.tsx - the version that shipped
const { data: courses = [] } = useQuery({ queryKey: ["courses"], queryFn: fetchCourses });

const visible =
    tab === "newest"
        ? courses.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
        : courses.sort((a, b) => b.rating - a.rating);`, "CatalogPage.tsx"),
        p("Còn sidebar, do một lập trình viên khác viết từ nhiều tháng trước, đọc cùng query đó:"),
        code("tsx", `
// TopRatedSidebar.tsx
const { data: courses = [] } = useQuery({ queryKey: ["courses"], queryFn: fetchCourses });
const top = courses.slice(0, 5);    // "the API returns courses by rating"`, "TopRatedSidebar.tsx"),
        p("`Array.prototype.sort` sắp xếp **tại chỗ** và trả về chính mảng đó. Cả hai component nhận cùng một object mảng từ cache của TanStack Query, vì chúng dùng cùng một query key. Sắp xếp nó cho tab đã viết lại entry trong cache cho mọi bên đọc. React không biết một mảng đã bị thay đổi sau lưng nó, nên sidebar chỉ hiện thứ tự mới vào lần tiếp theo nó tình cờ re-render, khiến bug trông như ngẫu nhiên."),
        p("Báo cáo thứ hai có nguyên nhân liên quan. Khi hai khóa học có cùng rating, thứ tự tương đối của chúng phụ thuộc vào thứ tự mà API tình cờ trả về. Một lần làm mới cache giữa lúc tải trang 1 và trang 2 có thể hoán đổi hai khóa học có rating bằng nhau, nên một khóa xuất hiện ở cả hai trang còn khóa kia không ở trang nào."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Bạn có thể chứng minh mutation ngay trong console của trình duyệt, không cần công cụ React nào. `QueryClient` của TanStack Query cho truy cập giá trị được cache; ở môi trường development nhiều ứng dụng gắn nó lên `window` cho mục đích này:"),
        code("text", `
> const cached = queryClient.getQueryData(["courses"]);
> cached.slice(0, 3).map((c) => c.id)
[ "c03", "c07", "c11" ]          // by rating, as the API sent it

// click the "Newest" tab, then:
> cached.slice(0, 3).map((c) => c.id)
[ "c01", "c08", "c04" ]          // same array object, new order
> cached === queryClient.getQueryData(["courses"])
true`, "DevTools console"),
        p("Một unit test khẳng định cùng điều đó một cách lâu dài. Đóng băng input trong bài kiểm thử, và một phép sắp xếp tại chỗ sẽ throw thay vì âm thầm làm hỏng dữ liệu:"),
        code("typescript", `
import { test, expect } from "vitest";

test("sorting for the Newest tab does not change the cached list", () => {
    const courses = Object.freeze([...fixtureCourses]);   // a frozen array cannot be sorted in place
    sortForTab(courses, "newest");                          // TypeError: Cannot assign to read only property '0'
    expect(courses.map((c) => c.id)).toEqual(fixtureCourses.map((c) => c.id));
});`, "catalog.test.ts"),

        h2("3. Ý tưởng cốt lõi: logic catalog là một hàm thuần"),
        p("Một **hàm thuần** trả về một giá trị chỉ phụ thuộc vào các tham số của nó và không thay đổi gì bên ngoài chính nó: không mutate input, không gửi request, không đọc đồng hồ hay URL. React vốn đã yêu cầu điều này ở component và hook trong lúc render (react.dev, Keeping Components Pure); tìm kiếm, lọc, sắp xếp và phân trang của catalog là chỗ dễ tuân thủ nhất, vì chúng là dữ liệu vào, dữ liệu ra:"),
        code("typescript", `
type CatalogQuery = {
    search: string;
    category: Category | "all";
    level: Level | "all";
    sort: "rating" | "newest" | "title";
    page: number;
    pageSize: number;
};

type CatalogPage = { items: Course[]; page: number; totalPages: number; total: number };

function selectCatalogPage(courses: readonly Course[], query: CatalogQuery): CatalogPage;`, "catalog.ts"),
        p("Chữ ký này mua được ba thứ mà phiên bản viết inline không thể cho:"),
        bullets([
            "**Kiểm thử không cần trình duyệt.** Một bài kiểm thử Vitest truyền vào mười khóa học viết tay cùng một query và kiểm tra các id trả về. Không render, không mock fetch, không chờ đợi; hàng trăm ca chạy trong chưa tới một giây.",
            "**Một chủ sở hữu cho các quy tắc.** Tab, sidebar và một tính năng \"Export to CSV\" trong tương lai đều có thể gọi cùng một hàm với các query khác nhau, và nhận các câu trả lời nhất quán.",
            "**Dùng chung an toàn.** Input không bao giờ bị thay đổi, nên có bao nhiêu component đọc cùng một mảng trong cache cũng không sao.",
        ]),
        h3("Ba quy tắc làm cho nó đúng"),
        numbered([
            "**Sao chép trước khi sắp xếp.** `filter`, `map` và `slice` trả về mảng mới; `sort`, `reverse` và `splice` thay đổi chính mảng bạn gọi chúng. Hãy sắp xếp một bản sao: `[...courses].sort(compare)`, hoặc `courses.toSorted(compare)` (ES2023: kiểm tra `lib` trong `tsconfig` của bạn có `ES2023` và các trình duyệt bạn nhắm tới có hỗ trợ). Định kiểu tham số là `readonly Course[]` khiến TypeScript từ chối `courses.sort(...)` ngay lúc compile.",
            "**Cho mọi phép sắp xếp một thứ tự toàn phần.** Từ ES2019 `sort` là stable, nghĩa là các giá trị bằng nhau giữ thứ tự input của chúng, và thứ tự input là bất cứ thứ tự nào API gửi về. Hãy thêm một tie-break cuối cùng trên một key duy nhất, thường là id, để cùng một tập khóa học luôn đi ra theo cùng một thứ tự, bất kể nó đi vào theo thứ tự nào. Khi đó ranh giới giữa các trang không dịch chuyển.",
            "**Kẹp số trang.** Bộ lọc làm thay đổi số kết quả. Một người học đang ở trang 5 thu hẹp tìm kiếm còn 12 kết quả (2 trang, mỗi trang 10) nên rơi vào trang 2, không phải một trang 5 trống. Tính `totalPages` trước (ít nhất là 1, để một kết quả rỗng là \"trang 1 trên 1\"), rồi kẹp trang được yêu cầu vào `1..totalPages`.",
        ]),
        callout("info", "Khi nào không nên làm việc này trong trình duyệt",
            "Lọc phía client chỉ hoạt động khi client có toàn bộ danh sách. Catalog của CodeDev có khoảng 200 khóa học đã xuất bản, đủ ổn để tải một lần và lọc trong bộ nhớ. Với hàng nghìn hàng, hoặc dữ liệu mà người dùng không được xem đầy đủ, hãy gửi tìm kiếm, bộ lọc, sắp xếp và trang tới API và để database làm (với một ORDER BY ổn định, vì cùng lý do tie-break). Ngoài ra, đừng mặc định với tay lấy useMemo: lọc 200 object mất chưa tới một mili giây. Hãy đo bằng React Profiler trước, và chỉ memoize nếu hàm đó hiện lên."),

        challenge("chal_quiz_trf_131"),

        h2("4. Ví dụ chi tiết: một comparator có tie-break"),
        p("Đây là kỹ thuật đó trên một danh sách khác, bảng xếp hạng hằng tuần: điểm cao nhất trước, rồi tới người đạt điểm đó sớm nhất, rồi tới user id. Nó trả về một mảng mới và để yên `entries`:"),
        code("typescript", `
type Entry = { userId: string; score: number; reachedAt: string };   // ISO timestamp

function compareEntries(a: Entry, b: Entry): number {
    if (a.score !== b.score) return b.score - a.score;                     // primary: score, high to low
    if (a.reachedAt !== b.reachedAt) return a.reachedAt < b.reachedAt ? -1 : 1;  // then: earliest first
    return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;          // last: a unique key
}

export function rankLeaderboard(entries: readonly Entry[]): Entry[] {
    return [...entries].sort(compareEntries);
}`, "leaderboard.ts"),
        p("Có hai chi tiết đáng sao chép. Ngày và timestamp ISO 8601 có cùng định dạng và múi giờ sắp xếp đúng khi là chuỗi, nên không cần parse `Date`. Và comparator so sánh bằng `<` và `>` thay vì `localeCompare`: `localeCompare` phụ thuộc vào dữ liệu locale của runtime, điều này đúng khi hiển thị tên cho con người nhưng có thể khác nhau giữa Node và trình duyệt, trong khi một tie-break phải cho cùng một thứ tự ở mọi nơi."),
        p("Trong trang catalog, component khi đó trở thành một bên gọi mỏng. Trạng thái query (tìm kiếm, bộ lọc, trang) là bài 2.1; hiện giờ nó là props thường:"),
        code("tsx", `
export function CatalogResults({ query }: { query: CatalogQuery }) {
    const { data: courses = [] } = useCatalog();
    const page = selectCatalogPage(courses, query);   // pure: safe to call on every render

    return (
        <>
            <CourseGrid courses={page.items} />
            <Pagination page={page.page} totalPages={page.totalPages} total={page.total} />
        </>
    );
}`, "CatalogResults.tsx"),
        p("Giờ hãy viết chính `selectCatalogPage`. Code khởi đầu nêu chính xác các quy tắc tìm kiếm, lọc, sắp xếp, tie-break và phân trang; test runner gọi hàm của bạn nhiều lần trên cùng một mảng, giống các tab dùng chung một entry trong cache, và kiểm tra mảng sau đó."),
        challenge("chal_coding_trf_132"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Kiểm thử dạng bảng trên dữ liệu thường.** Mười khóa học được chọn để có các giá trị bằng nhau (cùng rating, cùng ngày, cùng title nhưng khác hoa thường), và mỗi quy tắc một bài kiểm thử: tìm kiếm được trim và không phân biệt hoa thường, từng bộ lọc, từng cách sắp xếp, trang 0 và trang 99. Không DOM, không mạng.",
            "**Một input bị đóng băng.** Truyền `Object.freeze([...courses])` trong các bài kiểm thử: mọi `sort`, `reverse` hay `splice` tại chỗ đều throw `TypeError` thay vì âm thầm đạt.",
            "**Input bị xáo trộn, output giống nhau.** Gọi hàm trên cùng các khóa học theo hai thứ tự khác nhau và mong đợi cùng các trang. Đây là bài kiểm thử bắt được một tie-break bị thiếu.",
            "**Compiler.** Với `courses: readonly Course[]`, `courses.sort(...)` thất bại với `Property 'sort' does not exist on type 'readonly Course[]'`.",
            "**Trong ứng dụng.** Chuyển qua lại giữa các tab và kiểm tra sidebar vẫn theo thứ tự rating; trong console, `queryClient.getQueryData([\"courses\"])` phải giữ thứ tự của API.",
        ]),

        h2("6. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Sắp xếp mảng trong cache.** `data.sort(...)` trong render, hoặc trong tùy chọn `select` của TanStack Query. Cách nhận ra: dùng một input bị đóng băng trong bài kiểm thử, hoặc so sánh mảng trong cache trước và sau khi chuyển tab.",
            "**Chỉ thỉnh thoảng mới sao chép.** `const list = filtered ? courses.filter(match) : courses; list.sort(...)` mutate cache đúng lúc không có bộ lọc nào đang bật, tức là giao diện mặc định. Cách nhận ra: một bài kiểm thử hoàn toàn không dùng bộ lọc.",
            "**Không có tie-break.** `sort((a, b) => b.rating - a.rating)` trông đầy đủ cho tới khi hai khóa học cùng có 4.8. Cách nhận ra: bài kiểm thử input bị xáo trộn, hoặc hai khóa học đổi chỗ cho nhau sau một lần refetch.",
            "**Không kẹp số trang.** Thu hẹp tìm kiếm khi đang ở trang 5 hiện một trang trống với \"Trang 5 trên 2\". Cách nhận ra: một bài kiểm thử yêu cầu trang 99, và một bài hoàn toàn không có kết quả (trang 1 trên 1, không phải trang 1 trên 0).",
            "**Tìm kiếm trên input thô.** `title.includes(search)` thất bại với \"React\" so với \"react\" và với dấu cách cuối mà bàn phím điện thoại thêm vào. Cách nhận ra: một bài kiểm thử cho `\"  REACT \"`.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Logic catalog là dữ liệu vào, dữ liệu ra: viết tìm kiếm, bộ lọc, sắp xếp và phân trang thành một hàm thuần của `(courses, query)` và gọi nó trong lúc render.",
            "Không bao giờ mutate input (sao chép trước khi `sort`, định kiểu nó là `readonly`), và kết thúc mọi comparator bằng một tie-break duy nhất để các phần tử bằng nhau luôn đi ra theo cùng một thứ tự và các trang không xê dịch.",
            "Kẹp trang vào `1..totalPages` với `totalPages` ít nhất là 1, và chứng minh từng quy tắc bằng các bài kiểm thử trên dữ liệu thường: input bị đóng băng, input bị xáo trộn, trang nằm ngoài phạm vi.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu React, Keeping Components Pure - react.dev/learn/keeping-components-pure",
            "MDN Web Docs, Array.prototype.sort() (tại chỗ, stable từ ES2019) và Array.prototype.toSorted()",
            "Tài liệu TanStack Query v5, Render Optimizations: structural sharing và tùy chọn select",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Tìm một chỗ trong một codebase React bạn biết mà ở đó một mảng bị sort, reverse hoặc splice. Kiểm tra xem mảng đó có thể bị dùng chung không (props, context, một query cache, một hằng số ở cấp module). Viết bài kiểm thử input bị đóng băng và bài kiểm thử input bị xáo trộn cho nó, chạy chúng, và sửa những gì thất bại."),
    ],
});
