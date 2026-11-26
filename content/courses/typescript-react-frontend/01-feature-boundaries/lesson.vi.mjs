// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách chia ứng dụng React theo tính năng: component, hook & lớp API",
    description:
        "Một thay đổi một dòng cho badge Premium trên catalog của CodeDev đã làm hỏng tìm kiếm, vì cả hai cùng nằm trong một file CatalogPage.tsx dài 900 dòng và dùng chung một helper mà không ai biết có hai nơi gọi. Bạn sẽ học cách chia ứng dụng React theo tính năng thành component, hook và một module API, giữ component trình bày trên props có kiểu, biến module API thành nơi duy nhất biết URL, cho mọi dependency chỉ theo một chiều, và nhận ra khi nào một màn hình còn quá nhỏ để đáng chia.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học tập CodeDev",
        problem:
            "Thứ Hai, một ticket yêu cầu viết hoa badge Premium trên các thẻ khóa học. Pull request đổi bốn ký tự trong src/pages/CatalogPage.tsx, một file 900 dòng vừa fetch khóa học, lọc và sắp xếp chúng, định dạng giá và ngày, vừa render cả trang. Nó qua review. Đến sáng thứ Ba, bộ phận hỗ trợ nhận 31 báo cáo: gõ bất cứ gì vào ô tìm kiếm của catalog tại https://app.codedev.test/courses đều hiện \"No courses found\" (không tìm thấy khóa học nào). Không có gì trong diff nhắc tới tìm kiếm.",
    },

    content: [
        h2("1. Sự cố: một thay đổi badge làm hỏng tìm kiếm"),
        p("Đây là báo cáo lỗi, đúng như khi nó tới team frontend:"),
        code("text", `
BUG-2291  Catalog search returns nothing                         Severity: high
Steps:    open https://app.codedev.test/courses, type "react" in Search
Expected: React Basics, Hooks in Depth, Testing React Apps, ...
Actual:   "No courses found" for every query except an empty one
Since:    release 2026.10.19 (only change touching the catalog: PR #812
          "Uppercase the Premium badge")`, "bug report"),
        p("Và đây là toàn bộ diff của PR #812:"),
        code("tsx", `
// src/pages/CatalogPage.tsx  (line 214 of 903)
 function normalize(value: string): string {
-    return value.trim().toLowerCase();
+    return value.trim().toUpperCase();
 }`, "PR #812"),
        p("Tác giả cần `normalize(course.access)` trả về `PREMIUM` cho badge. Thứ tác giả không nhìn thấy được, ở 500 dòng phía dưới, là bộ lọc tìm kiếm:"),
        code("tsx", `
// src/pages/CatalogPage.tsx  (line 731 of 903)
const visible = courses.filter((c) =>
    normalize(c.title).includes(search.toLowerCase())   // "REACT BASICS".includes("react") -> false
);`, "CatalogPage.tsx"),
        p("Không ai mắc lỗi cẩu thả. Chính file đã khiến lỗi này dễ xảy ra: một helper phục vụ hai tính năng với nhu cầu khác nhau (văn bản hiển thị và so khớp tìm kiếm), và thứ duy nhất nối chúng với nhau là chúng tình cờ nằm trong cùng 900 dòng. Bài học này nói về việc vẽ ranh giới để một thay đổi cho badge không thể chạm tới tìm kiếm, và để khi hai phần thật sự dùng chung thứ gì đó, việc dùng chung ấy nhìn thấy được."),

        h2("2. Đọc bằng chứng: file thực sự chứa những gì"),
        p("Trước khi chia bất cứ thứ gì, hãy đo những gì đang có. Hai lệnh cho bạn biết gần hết câu chuyện. Thứ nhất, có bao nhiêu chỗ dùng helper đã bị hỏng:"),
        code("bash", `
$ grep -n "normalize(" src/pages/CatalogPage.tsx
214:function normalize(value: string): string {
388:      <Badge>{normalize(course.access)}</Badge>
402:      <span className="level">{normalize(course.level)}</span>
731:      normalize(c.title).includes(search.toLowerCase())
744:      normalize(c.category) === normalize(categoryFilter)`, "terminal"),
        p("Bốn nơi gọi với hai việc khác nhau: dòng 388 và 402 định dạng văn bản để hiển thị, dòng 731 và 744 so sánh giá trị để lọc. Dòng 744 vẫn chạy được sau thay đổi chỉ vì cả hai vế đều được viết hoa. Thứ hai, có bao nhiêu chỗ biết API nằm ở đâu:"),
        code("bash", `
$ grep -rn "api.codedev.test" src/
src/pages/CatalogPage.tsx:97:    const res = await fetch(\`https://api.codedev.test/courses?category=\${category}\`);
src/pages/CatalogPage.tsx:512:   await fetch(\`https://api.codedev.test/enrollments\`, { method: "POST", ... });
src/pages/CourseDetailPage.tsx:41: const res = await fetch(\`https://api.codedev.test/courses/\${id}\`);
src/components/Sidebar.tsx:23:     fetch("https://api.codedev.test/courses?sort=popular")`, "terminal"),
        p("Sau đó lướt qua file và ghi lại mỗi vùng làm gì. Với `CatalogPage.tsx`, nó trông như sau:"),
        code("text", `
lines   1-90    imports, 14 useState calls
lines  91-180   fetching: useEffect + fetch + JSON parsing + error flags
lines 181-330   helpers: normalize, formatPrice, formatDate, formatEnrolled
lines 331-520   JSX for a course card, inlined in a .map()
lines 521-700   enroll button: POST, optimistic update, toast
lines 701-800   search, category filter, sort, pagination
lines 801-903   page layout JSX`, "CatalogPage.tsx outline"),
        p("Bảy vùng, ít nhất bốn lý do để thay đổi (định dạng API, quy tắc hiển thị, logic catalog, layout), một file. Mọi thay đổi cho bất kỳ vùng nào đều được review như \"một thay đổi cho CatalogPage\", và không bài kiểm thử nào kiểm tra được logic tìm kiếm mà không render cả trang."),

        h2("3. Ý tưởng cốt lõi: chia theo tính năng, rồi theo vai trò"),
        p("Phần lớn codebase React bắt đầu với các thư mục theo **loại file**: `components/`, `hooks/`, `utils/`, `services/`. Cách đó ổn với vài màn hình. Khi ứng dụng lớn dần, một tính năng bị trải ra năm thư mục, và `utils.ts` thành một ngăn kéo chứa các helper không rõ nơi gọi, đúng là cách `normalize` trở thành thứ dùng chung. Chia **theo tính năng trước** giữ mọi thứ một tính năng cần ở một chỗ, và biến bất cứ thứ gì dùng chung giữa các tính năng thành một quyết định có chủ ý:"),
        code("text", `
src/
  features/
    catalog/
      api/catalogApi.ts          the only file that knows URLs and response shapes
      hooks/useCatalog.ts        server state and UI state for the catalog page
      components/
        CatalogPage.tsx          container: calls hooks, decides what to render
        CourseCard.tsx           presentational: typed props in, JSX out
        AccessBadge.tsx          presentational
      catalog.ts                 pure logic: search, filter, sort, paginate (lesson 1.3)
      format.ts                  pure display helpers: price, date, badge text
      index.ts                   what other features may import
    enrollment/
      api/enrollmentApi.ts
      hooks/useEnroll.ts
      components/EnrollButton.tsx
      index.ts
  shared/
    ui/Button.tsx, ui/Badge.tsx  generic UI with no catalog knowledge
    http/request.ts              fetch wrapper: base URL, auth header, errors`, "folder layout"),
        p("Bên trong một tính năng, mỗi file có một vai trò:"),
        bullets([
            "**Module API** (`api/catalogApi.ts`): dựng URL, gửi request, kiểm tra response và trả về dữ liệu có kiểu. Đây là đoạn code duy nhất biết `https://api.codedev.test` và hình dạng của JSON. Khi API đổi tên một tham số, đây là file duy nhất thay đổi.",
            "**Hook** (`hooks/useCatalog.ts`): nối React với API: trạng thái server (với TanStack Query), trạng thái UI cục bộ, và các giá trị suy ra mà màn hình cần. Một hook trả về dữ liệu và hàm, không bao giờ trả về JSX.",
            "**Component trình bày (presentational)** (`CourseCard`, `AccessBadge`): nhận mọi thứ qua props có kiểu và render ra. Chúng không fetch, không đọc URL và không biết dữ liệu đến từ đâu. Bạn có thể render một component như vậy bằng một object viết tay.",
            "**Component container** (`CatalogPage`): gọi các hook và chọn component trình bày nào được render cho trạng thái hiện tại. Container mỏng: nếu một container dài quá một màn hình code, một phần logic thuộc về một hook hoặc một hàm thuần.",
            "**Module thuần** (`catalog.ts`, `format.ts`): các hàm thường trên dữ liệu thường, không import React. Bộ lọc tìm kiếm và văn bản badge nằm trong các hàm khác nhau ở đây, nên thay đổi cái này không thể thay đổi cái kia.",
        ]),
        h3("Chiều dependency: chỉ một chiều"),
        p("Các vai trò tạo thành các tầng, và import chỉ theo một chiều: **components -> hooks -> api**, còn module thuần dùng được từ mọi tầng và không import gì ở phía trên chúng. Module API không bao giờ import một component hay một hook; một hook không bao giờ import một component. Các tính năng khác chỉ import những gì `index.ts` export, không bao giờ import thẳng `features/catalog/components/CourseCard`."),
        p("Vì sao điều này quan trọng trong thực tế: một thay đổi chỉ lan về phía các file import file bị thay đổi. Nếu module API import kiểu props của một component, một lần đổi tên thuần hình thức trong `CourseCard` sẽ buộc phải sửa module API, và người review diff của API sẽ phải hiểu code UI. Giữ các mũi tên một chiều thì mọi thay đổi có phạm vi ảnh hưởng ngắn và đoán trước được."),
        callout("info", "Khi nào không nên chia",
            "Một thư mục tính năng với năm thư mục con cho một trang cài đặt 60 dòng là nghi thức, không phải kiến trúc. Hãy giữ một màn hình nhỏ trong một file cho tới khi nó có hai lý do để thay đổi, có nơi gọi thứ hai cho một phần nào đó, hoặc có logic bạn muốn kiểm thử mà không cần render. Hãy chia khi bạn gọi tên được ranh giới (\"đây là định dạng hiển thị, kia là tìm kiếm\"); đừng chia chỉ dựa trên số dòng, và đừng tạo một thư mục cho một file. Mục tiêu là một thay đổi chạm vào ít file nhất có thể và mọi phần dùng chung đều được dùng chung có chủ đích."),

        challenge("chal_quiz_trf_111"),

        h2("4. Ví dụ chi tiết: catalog sau khi chia"),
        p("Bắt đầu với kiểu của domain. Nó thuộc về tính năng (hoặc về module API, nơi định nghĩa những gì server trả về), không bao giờ thuộc về một component:"),
        code("typescript", `
// features/catalog/api/catalogApi.ts
import { request } from "../../../shared/http/request";

export type Category = "react" | "node" | "sql" | "python" | "devops";
export type Level = "beginner" | "intermediate" | "advanced";

export type Course = {
    id: string;
    title: string;
    category: Category;
    level: Level;
    access: "free" | "premium";
    rating: number;
    enrolled: number;
    publishedAt: string;          // ISO date
};

export type CourseListParams = { category?: Category; signal?: AbortSignal };

// The only place that knows this URL and its query parameters.
export function fetchCourses({ category, signal }: CourseListParams = {}): Promise<Course[]> {
    const query = category ? \`?category=\${encodeURIComponent(category)}\` : "";
    return request<Course[]>(\`/courses\${query}\`, { signal });
}`, "catalogApi.ts"),
        p("Hook nối hàm đó với React. Với TanStack Query v5, trạng thái server là một lời gọi `useQuery`; hook truyền abort signal để request cho một danh mục cũ bị hủy:"),
        code("typescript", `
// features/catalog/hooks/useCatalog.ts
import { useQuery } from "@tanstack/react-query";
import { fetchCourses, type Category } from "../api/catalogApi";

export function useCatalog(category: Category | undefined) {
    return useQuery({
        queryKey: ["courses", { category }],
        queryFn: ({ signal }) => fetchCourses({ category, signal }),
    });
}`, "useCatalog.ts"),
        p("Văn bản hiển thị nằm trong module thuần của riêng nó. Badge có hàm riêng, nên viết hoa nó không chạm vào thứ gì khác:"),
        code("typescript", `
// features/catalog/format.ts
import type { Course } from "./api/catalogApi";

export function accessLabel(access: Course["access"]): string {
    return access === "premium" ? "PREMIUM" : "FREE";
}

export function formatEnrolled(count: number): string {
    return new Intl.NumberFormat("en", { notation: "compact" }).format(count);   // 5400 -> "5.4K"
}`, "format.ts"),
        p("Component trình bày nhận props có kiểu. `CourseCard` không biết gì về fetch, URL hay query cache; nó nhận một `Course` và một callback:"),
        code("tsx", `
// features/catalog/components/CourseCard.tsx
import type { Course } from "../api/catalogApi";
import { accessLabel, formatEnrolled } from "../format";
import { Badge } from "../../../shared/ui/Badge";

type CourseCardProps = {
    course: Course;
    onOpen: (courseId: string) => void;
};

export function CourseCard({ course, onOpen }: CourseCardProps) {
    return (
        <article className="course-card">
            <h3>{course.title}</h3>
            <Badge tone={course.access === "premium" ? "gold" : "neutral"}>{accessLabel(course.access)}</Badge>
            <p>{course.rating.toFixed(1)} stars, {formatEnrolled(course.enrolled)} learners</p>
            <button type="button" onClick={() => onOpen(course.id)}>View course</button>
        </article>
    );
}`, "CourseCard.tsx"),
        p("Container thì mỏng: nó gọi hook, xử lý các trạng thái, và ánh xạ dữ liệu thành các thẻ. (Bài 1.2 thay chuỗi `if` bằng một trạng thái UI có kiểu; bài 1.3 chuyển tìm kiếm và sắp xếp vào `catalog.ts`.)"),
        code("tsx", `
// features/catalog/components/CatalogPage.tsx
import { useNavigate } from "react-router";
import { useCatalog } from "../hooks/useCatalog";
import { CourseCard } from "./CourseCard";

export function CatalogPage() {
    const navigate = useNavigate();
    const { data, isPending, isError } = useCatalog(undefined);

    if (isPending) return <p>Loading courses...</p>;
    if (isError) return <p>Could not load courses.</p>;
    return (
        <section className="catalog-grid">
            {data.map((course) => (
                <CourseCard key={course.id} course={course} onOpen={(id) => navigate(\`/courses/\${id}\`)} />
            ))}
        </section>
    );
}`, "CatalogPage.tsx"),
        p("Cuối cùng, `index.ts` là bề mặt công khai của tính năng. Router import trang từ đây; không thứ gì bên ngoài tính năng thò tay vào các thư mục của nó:"),
        code("typescript", `
// features/catalog/index.ts
export { CatalogPage } from "./components/CatalogPage";
export type { Course, Category, Level } from "./api/catalogApi";`, "index.ts"),
        p("Phát lại PR #812 trên cấu trúc này. Ticket \"viết hoa badge Premium\" thay đổi `accessLabel` trong `format.ts`. Tìm kiếm nằm trong `catalog.ts` và không import `format.ts`, nên nó không thể bị ảnh hưởng, và diff cho thấy điều đó chỉ bằng một cái liếc mắt."),

        h2("5. Cách kiểm chứng các ranh giới"),
        p("Ranh giới không được kiểm tra sẽ bị bào mòn trong vài tháng. Mỗi phép kiểm tra dưới đây chạy trong vài giây:"),
        bullets([
            "**Một nơi duy nhất biết API.** `grep -rn \"api.codedev.test\" src/` (hoặc hằng số base URL của bạn) chỉ được trả về `shared/http/request.ts`, và `grep -rn \"fetch(\" src/features` chỉ trả về các file dưới `api/`. Hãy chạy nó trong CI dưới dạng một script thất bại khi có kết quả khớp thừa.",
            "**Import chỉ theo một chiều.** Quy tắc `no-restricted-imports` của ESLint có thể cấm import `**/components/**` bên trong `api/` và `hooks/`, cũng như import sâu vào một tính năng khác. Quy tắc `import/no-cycle` của eslint-plugin-import báo các vòng phụ thuộc như api -> component -> hook -> api.",
            "**Props có kiểu và đầy đủ.** `npx tsc --noEmit` thất bại khi một container quên một prop bắt buộc hoặc truyền sai hình dạng. Một `CourseCard` cần `course.access` thì không thể nhận một object thiếu nó.",
            "**Logic kiểm thử được mà không cần trình duyệt.** Một bài kiểm thử Vitest có thể gọi `accessLabel(\"premium\")` hoặc hàm tìm kiếm từ `catalog.ts` với dữ liệu thường. Nếu một bài kiểm thử phải render cả trang để kiểm tra một bộ lọc, bộ lọc đó vẫn đang nằm sai chỗ.",
            "**React DevTools.** Panel Components nên hiện `CatalogPage > CourseCard` với props đọc được. Một component có 14 hook liệt kê bên dưới là một container đang làm việc của một hook.",
        ]),
        code("javascript", `
// eslint.config.js (flat config: ESLint 9 and later; ESLint 10 no longer reads .eslintrc files)
export default [
  {
    files: ["src/features/*/api/**", "src/features/*/hooks/**"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          { group: ["**/components/**"], message: "api/ and hooks/ must not import components" },
          { group: ["**/features/*/*/**"], message: "import another feature through its index.ts" },
        ],
      }],
    },
  },
];`, "eslint.config.js"),

        h2("6. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Một `utils.ts` mà mọi tính năng đều import.** Nó tái tạo lại `normalize` dùng chung: một helper, nhiều nơi gọi không liên quan. Cách nhận ra: `grep -rn \"from .*utils\" src | wc -l`; một helper có nơi gọi ở ba tính năng thì hoặc thật sự là generic (chuyển nó sang `shared/` kèm kiểm thử) hoặc nên được tách theo từng cách dùng.",
            "**Một component trình bày lại đi fetch.** `CourseCard` có một `useEffect` nạp tên giảng viên sẽ gửi một request cho mỗi thẻ (20 thẻ, 20 request trong tab Network) và không thể render trong một bài kiểm thử hay một story nếu không mock fetch. Hãy truyền dữ liệu xuống, hoặc fetch một lần trong container.",
            "**Response của API được dùng làm props ở khắp nơi.** Nếu `CourseCard` đọc `course.meta.stats.avg_rating` thẳng từ JSON của server, việc đổi tên một field phía server làm hỏng các file UI khắp ứng dụng. Hãy ánh xạ response sang kiểu `Course` của bạn một lần, trong module API; khi đó một lỗi TypeScript chỉ ra đúng một chỗ cần sửa.",
            "**Import chỉ ngược lên trên.** Một module API import kiểu props của một component, hoặc một hook import một component để đọc một hằng số. Cách nhận ra: dùng các quy tắc ESLint ở trên hoặc đọc các dòng import ở đầu mỗi file `api/`: chúng chỉ nên nhắc tới code dùng chung.",
            "**Chia quá sớm.** Mười hai thư mục và một `index.ts` cho một trang có một form và một request. Nếu mọi thay đổi vẫn chạm vào cùng ba file đó, chúng là một đơn vị; hãy gộp chúng lại.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Chia theo tính năng trước (`features/catalog`), rồi theo vai trò bên trong nó: một module API là nơi duy nhất biết URL và hình dạng response, các hook nối React với nó, các container mỏng, và các component trình bày trên props có kiểu.",
            "Cho dependency chỉ theo một chiều (components -> hooks -> api, module thuần dùng được ở mọi nơi) và đưa mỗi tính năng ra ngoài qua `index.ts`, để một thay đổi chỉ chạm tới các file import nó.",
            "Kiểm tra các ranh giới bằng grep, các quy tắc import của ESLint và `tsc --noEmit`, và đừng chia một màn hình cho tới khi bạn gọi tên được ranh giới.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu React, Thinking in React: chia một UI thành cây phân cấp component - react.dev/learn/thinking-in-react",
            "Tài liệu React, Reusing Logic with Custom Hooks - react.dev/learn/reusing-logic-with-custom-hooks",
            "Tài liệu ESLint, no-restricted-imports - eslint.org/docs/latest/rules/no-restricted-imports",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy một trang của một ứng dụng React bạn đang làm (hoặc dàn ý CatalogPage ở mục 2) và vẽ sơ đồ ranh giới của nó ra giấy: mỗi file trong cách bố trí đích là một ô, mỗi import là một mũi tên. Đánh dấu mọi mũi tên chỉ sai chiều (api -> component, hook -> component, tính năng -> chi tiết bên trong của tính năng khác) và mọi helper có nơi gọi ở hai tính năng. Sau đó viết ba phép kiểm tra bằng grep hoặc ESLint lẽ ra đã bắt được chúng."),
    ],
});
