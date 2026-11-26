// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Lớp API có kiểu: kiểu response & lỗi dưới dạng union",
    description:
        "API đổi tên rating thành averageRating và catalog crash sâu bên trong CourseCard, trong khi tsc báo không có lỗi nào, vì client đã ép kiểu JSON thành Course[]. Bạn sẽ học vì sao kiểu kết thúc ở ranh giới mạng, cách parse JSON kiểu unknown thành một Course lúc runtime, cách mô hình hóa các lỗi network, timeout, HTTP và invalid-response thành một union mà UI có thể switch trên đó, và cách xử lý body problem+json cùng response 204 ở một nơi duy nhất.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học tập CodeDev",
        problem:
            "Thứ Hai lúc 10:40, công cụ theo dõi lỗi của https://app.codedev.test tràn ngập một lỗi duy nhất: \"TypeError: Cannot read properties of undefined (reading 'toFixed')\" (không đọc được thuộc tính 'toFixed' của undefined) trong CourseCard. Trang catalog trắng trơn với mọi người học. Ứng dụng web không có gì thay đổi từ thứ Sáu; team API đã deploy v2.14 lúc 10:35, bản này đổi tên field rating của khóa học thành averageRating. Client web đọc GET /courses bằng `(await res.json()) as Course[]`, nên TypeScript vẫn tin rằng mọi khóa học đều có một rating kiểu số. Cùng tuần đó, bộ phận hỗ trợ báo rằng hủy đăng ký học hiện \"Đã xảy ra lỗi\" dù khóa học đúng là rời khỏi danh sách sau khi tải lại trang.",
    },

    content: [
        h2("1. Sự cố: một cú crash ở rất xa nguyên nhân của nó"),
        p("Stack trace trong công cụ theo dõi lỗi chỉ vào một component đã nhiều tháng không thay đổi:"),
        code("text", `
TypeError: Cannot read properties of undefined (reading 'toFixed')
    at CourseCard (src/features/catalog/CourseCard.tsx:18:38)
    at renderWithHooks (react-dom.development.js)
    at CourseGrid (src/features/catalog/CourseGrid.tsx:24:9)
    at CatalogPage (src/features/catalog/CatalogPage.tsx:41:7)

Release: web 2026.10.24 (unchanged since Friday)
First seen: Mon 10:41  Events: 18,204  Users: 3,912`, "error tracker"),
        p("Dòng 18 của CourseCard là code bình thường, đã chạy đúng từ bản release đầu tiên:"),
        code("tsx", `
// src/features/catalog/CourseCard.tsx
export function CourseCard({ course }: { course: Course }) {
    return (
        <article className="course-card">
            <h3>{course.title}</h3>
            <span aria-label="rating">{course.rating.toFixed(1)} / 5</span>   {/* line 18 */}
            <span>{course.enrolled} learners</span>
        </article>
    );
}`, "CourseCard.tsx"),
        p("Nguyên nhân nằm ở một file khác, được viết từ nhiều tháng trước, và nó vẫn compile không một lỗi nào:"),
        code("typescript", `
// src/features/catalog/api.ts
export async function getCourses(): Promise<Course[]> {
    const res = await fetch("https://api.codedev.test/courses");
    return (await res.json()) as Course[];
}`, "api.ts - the version that shipped"),
        p("Mọi phần của hàm này đều là TypeScript hợp lệ. Vấn đề là một lời hứa nó không giữ được: nó nói nó trả về `Course[]`, nhưng nó không hề nhìn vào thứ server đã gửi. Hôm thứ Hai server bắt đầu gửi một thứ khác, và đoạn code đầu tiên nhận ra là một component cách đó ba lời gọi, vào đúng lúc nó render."),

        h2("2. Đọc bằng chứng"),
        p("Mở https://app.codedev.test, mở DevTools, chọn tab **Network**, lọc theo `courses` và tải lại trang. Bấm vào hàng `GET /courses` và mở **Response**. Body có mọi field trừ một field:"),
        code("json", `
[
  { "id": "c_101", "title": "React Basics", "category": "react", "level": "beginner",
    "averageRating": 4.6, "enrolled": 1820, "publishedAt": "2026-03-02T09:00:00Z" },
  { "id": "c_305", "title": "SQL Joins Without Fear", "category": "sql", "level": "beginner",
    "averageRating": 4.8, "enrolled": 2210, "publishedAt": "2026-01-11T09:00:00Z" }
]`, "Network > Response"),
        p("Giờ hãy xem compiler nghĩ gì. `npx tsc --noEmit` kết thúc mà không có output nào. Bạn có thể tái hiện toàn bộ sự cố trong console của trình duyệt bằng hai dòng, không cần React:"),
        code("typescript", `
const course = JSON.parse('{"id":"c_101","averageRating":4.6}') as Course;
course.rating.toFixed(1);   // TypeError: Cannot read properties of undefined (reading 'toFixed')`, "console"),
        p("Hai sự thật giải thích tất cả. Thứ nhất, kiểu của TypeScript bị xóa khi code được compile: lúc runtime không tồn tại phép kiểm tra `Course` nào. Thứ hai, `res.json()` trả về `Promise<any>`, và `as Course[]` là một **type assertion** (phép khẳng định kiểu): một chỉ thị bảo compiler ngừng kiểm tra, và nó không sinh ra code nào. Giữa hai thứ đó, không có gì từng so sánh response với kiểu."),
        p("Báo cáo thứ hai có cùng gốc rễ. Hủy đăng ký học gọi `DELETE /enrollments/c_214`, panel Network hiện `204 No Content` với kích thước 0 B, và console hiện `SyntaxError: Failed to execute 'json' on 'Response': Unexpected end of JSON input`. Server đã làm xong việc của nó; client gọi `res.json()` trên một response không có body, và khối catch biến điều đó thành \"Đã xảy ra lỗi\"."),

        h2("3. Ý tưởng cốt lõi: kiểu kết thúc ở ranh giới mạng"),
        p("Bên trong ứng dụng của bạn, TypeScript chứng minh được nhiều điều vì nó thấy cả hai phía của mọi lời gọi. Một response từ mạng thì khác: phía bên kia là một server được deploy theo lịch riêng của nó, một proxy có thể trả lời bằng một trang lỗi HTML, hoặc một kết nối không bao giờ trả lời. Kiểu bạn viết cho response chỉ là một hy vọng cho tới khi có code kiểm tra nó."),
        p("Một **lớp API có kiểu** là module duy nhất nơi phép kiểm tra đó diễn ra. Nó chỉ có một việc: biến bất cứ thứ gì `fetch` tạo ra thành một giá trị có kiểu trung thực. Mọi thứ bên ngoài nó - hook, component, reducer - khi đó có thể tin vào kiểu của nó, vì cánh cửa duy nhất từ mạng vào ứng dụng kiểm tra những gì đi qua."),
        h3("Parse, đừng khẳng định"),
        p("Response body khởi đầu là `unknown`: một giá trị bạn không được dùng cho tới khi đã kiểm tra nó là gì. Một parser thu hẹp nó từng bước bằng những phép kiểm tra mà compiler hiểu (`typeof`, `Array.isArray`, so sánh với các giá trị được phép) và trả về một object **mới** dựng từ các field đã kiểm tra. Từ đó bạn có miễn phí hai thứ: một field bị đổi tên fail ngay ở ranh giới với một lý do rõ ràng (`courses[0].rating is invalid`) thay vì một cú crash trong component, và các field thừa mà server thêm vào không bao giờ rò vào state của bạn."),
        h3("Mỗi kiểu lỗi có một cái tên"),
        p("Một request có thể thất bại theo bốn cách cần những phản ứng khác nhau trong UI, nên lớp API trả chúng về dưới dạng một discriminated union thay vì một `Error` chung chung:"),
        code("typescript", `
type ApiError =
    | { kind: "network" }                                   // fetch rejected: offline, DNS, CORS
    | { kind: "timeout" }                                   // our own limit fired (TimeoutError)
    | { kind: "http"; status: number; message: string }     // the server answered with 4xx or 5xx
    | { kind: "invalid-response"; reason: string };         // 2xx, but not the shape we expect

type Result<T> = { ok: true; data: T } | { ok: false; error: ApiError };`, "api/types.ts"),
        bullets([
            "**network** và **timeout**: người dùng có thể thử lại, hoặc kiểm tra kết nối của họ (bài Timeouts & retries của khóa Web Application Fundamentals nói về những lỗi nào nên thử lại tự động).",
            "**http**: server đã đưa ra một lý do. Với `Content-Type: application/problem+json` (RFC 9457, Problem Details for HTTP APIs), body là một object có `title` (tóm tắt ngắn về loại vấn đề) và `detail` (lời giải thích cho lần xảy ra này), những thứ bạn có thể hiện cho người dùng.",
            "**invalid-response**: một bug về contract giữa API và client. Người dùng không sửa được nó, nên hãy hiện một thông báo trung tính và gửi `reason` tới công cụ theo dõi lỗi kèm endpoint, nơi nó chỉ thẳng vào field đã thay đổi.",
        ]),
        p("Vì `kind` là một literal, một `switch` trên nó là vét cạn: sau này thêm một kind thứ năm thì mọi `switch` kết thúc bằng một `assertNever` sẽ ngừng compile cho tới khi nó xử lý kind đó (bài 1.2)."),
        h3("Khi nào không nên làm vậy"),
        bullets([
            "**Lời gọi bên trong code của chính bạn.** Một hàm trong cùng bundle đã được compiler kiểm tra; parse lại kết quả của nó chỉ thêm nhiễu. Ranh giới là mạng (và `localStorage`, `postMessage`, tham số URL: bất cứ thứ gì do một chương trình khác ghi ra).",
            "**Khi đã có sẵn một thư viện schema.** Nếu dự án dùng zod hoặc valibot, hãy viết schema một lần và để nó parse; đừng viết tay một parser thứ hai. Nếu API công bố một tài liệu OpenAPI, hãy sinh kiểu từ đó và vẫn validate lúc runtime: kiểu được sinh ra mô tả contract, chúng không cưỡng chế contract.",
            "**Prototype dùng một lần.** Một spike sẽ bị xóa vào thứ Sáu thì có thể ép kiểu. Ngay khi nó được đưa lên production cho người học, nó phải có một parser.",
        ]),
        callout("info", "Từ chối cả danh sách, hay bỏ qua phần tử hỏng?",
            "Bài này từ chối toàn bộ response khi một khóa học không hợp lệ: một thay đổi contract sẽ ồn ào, được sửa nhanh và không bao giờ hiện nửa catalog mà trông như đầy đủ. Một số team thích loại bỏ các phần tử không hợp lệ và báo cáo chúng, để một bản ghi hỏng không che mất 119 bản ghi tốt. Cả hai đều có lý; điều quan trọng là lựa chọn được đưa ra một lần, trong lớp API, và nó hiện rõ trong công cụ theo dõi lỗi của bạn."),

        challenge("chal_quiz_trf_411"),

        h2("4. Ví dụ chi tiết: endpoint enrollments"),
        p("Đây là pattern đó trên một resource khác, `GET /users/{id}/enrollments`, thứ mà tab My courses (Góc học tập của tôi) đọc. Hình dạng của nó nhỏ, nên cả parser nằm gọn trên màn hình:"),
        code("typescript", `
type Enrollment = { courseId: string; progress: number; status: "active" | "completed" };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A checked Enrollment, or the reason this element is not one. */
function parseEnrollment(value: unknown, i: number): Enrollment | string {
    if (!isRecord(value)) return \`enrollments[\${i}] is not an object\`;
    const { courseId, progress, status } = value;
    if (typeof courseId !== "string" || courseId === "") return \`enrollments[\${i}].courseId is invalid\`;
    if (typeof progress !== "number" || progress < 0 || progress > 100) return \`enrollments[\${i}].progress is invalid\`;
    if (status !== "active" && status !== "completed") return \`enrollments[\${i}].status is invalid\`;
    return { courseId, progress, status };   // a new object: unknown fields stay behind
}`, "features/enrollments/parse.ts"),
        p("Không có `as` ở đâu cả: sau khi `typeof progress !== \"number\"` return sớm, compiler biết `progress` là một số; sau hai phép so sánh, nó biết `status` là `\"active\" | \"completed\"`. Nếu ai đó xóa một phép kiểm tra, dòng `return` ngừng compile, đó chính xác là lưới an toàn mà phép ép kiểu đã gỡ bỏ."),
        p("Wrapper của fetch quyết định, theo thứ tự, xem có gì để parse hay không:"),
        code("typescript", `
async function request(url: string): Promise<Result<unknown>> {
    let res: Response;
    try {
        res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    } catch (error) {
        const kind = error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "network";
        return { ok: false, error: { kind } };
    }
    if (!res.ok) return { ok: false, error: { kind: "http", status: res.status, message: await problemMessage(res) } };
    if (res.status === 204) return { ok: true, data: null };     // success, and nothing to parse
    const text = await res.text();
    try {
        return { ok: true, data: JSON.parse(text) as unknown };  // unknown: the parser decides what it is
    } catch {
        return { ok: false, error: { kind: "invalid-response", reason: "body is not JSON" } };
    }
}`, "api/request.ts"),
        bullets([
            "`res.text()` rồi `JSON.parse` thay vì `res.json()`: bạn giữ được text thô cho báo cáo lỗi, và một trang HTML từ proxy trở thành một lỗi có tên thay vì một `SyntaxError` ở đâu đó phía trên stack.",
            "`as unknown` là phép khẳng định duy nhất luôn an toàn: nó mở rộng thay vì thu hẹp, nên dòng kế tiếp không thể dùng giá trị mà không kiểm tra.",
            "`problemMessage` đọc `res.headers.get(\"content-type\")` - object `Headers` so sánh tên không phân biệt hoa thường, còn một object thường chứa các header đã ghi lại thì không - và dùng `detail`, rồi tới `title`, rồi tới một `HTTP 503` chung chung.",
            "Abort từ một nút Cancel là trường hợp khác: hãy ném lại một `AbortError` hoặc trả về một kết quả thứ ba, nhưng đừng bao giờ hiện nó như một lỗi (bài 4.3).",
        ]),
        h3("Nối Result vào TanStack Query"),
        p("TanStack Query quyết định giữa `error` và `success` dựa trên việc query function có throw hay không. Hãy giữ union làm giá trị lỗi và throw nó từ query function:"),
        code("tsx", `
export function useCourses() {
    return useQuery<Course[], ApiError>({
        queryKey: ["courses", "list"],
        queryFn: async () => {
            const result = await getCourses();      // Result<Course[]>
            if (!result.ok) throw result.error;     // the union becomes query.error
            return result.data;
        },
    });
}

function CatalogError({ error }: { error: ApiError }) {
    switch (error.kind) {
        case "network": return <p role="alert">You seem to be offline. Check your connection and try again.</p>;
        case "timeout": return <p role="alert">The catalog is taking too long to answer. Try again.</p>;
        case "http": return <p role="alert">{error.message}</p>;
        case "invalid-response": return <p role="alert">The catalog could not be loaded. We have been notified.</p>;
        default: return assertNever(error);
    }
}`, "features/catalog/useCourses.tsx"),
        p("Component không còn cần biết về status code, content type hay JSON: nó switch trên bốn cái tên, và compiler kiểm tra rằng nó xử lý đủ cả bốn."),

        h2("5. Đến lượt bạn: từ một response đã ghi lại tới một Result"),
        p("Bài tập làm việc trên các bản ghi thay vì một server thật: mỗi bản ghi hoặc là lỗi mà `fetch` đã reject, hoặc là một status, các header và text thô của body, đúng những gì bạn có thể copy từ panel Network. Nhờ vậy mọi quy tắc đều kiểm thử được mà không cần mạng, gồm cả `averageRating` của sự cố, một `204`, một trang HTML được trả về với status 200 và một body problem bị hỏng."),
        challenge("chal_coding_trf_412"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Unit test trên các bản ghi.** Lưu các response thật từ panel Network (bấm chuột phải vào hàng, **Copy > Copy response**) làm fixture, rồi tự tay thêm các biến thể hỏng: một field bị đổi tên, một body rỗng, một trang HTML, một 503 kèm problem details. Một bài kiểm thử cho mỗi fixture chứng minh rằng lớp API, chứ không phải component, báo từng trường hợp.",
            "**Ghi đè response trong DevTools.** Trong Chrome, bấm chuột phải vào hàng `GET /courses` và chọn **Override content**, rồi đổi tên `rating` trong body đã lưu và tải lại trang. Trang phải hiện thông báo invalid-response, và công cụ theo dõi lỗi phải nhận được `courses[0].rating is invalid`.",
            "**Quan sát compiler.** Bỏ một phép kiểm tra khỏi một parser: dòng `return { ... }` phải ngừng compile. Tìm trong codebase `as Course` và `.json() as`: mỗi kết quả là một ranh giới không có phép kiểm tra.",
            "**204 và body rỗng.** Trong panel Network, một hàng `204` có kích thước 0 B; console phải sạch sau hành động và UI phải hiện thành công.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**`(await res.json()) as T`.** Cả sự cố trong một dòng. Cách nhận ra: tìm `as ` cạnh `json()`; một wrapper `fetch` có kiểu với generic `<T>` và không có tham số parser là cùng phép ép kiểu đó dưới một cái tên đẹp hơn.",
            "**`if (!res.ok) throw new Error(\"Request failed\")`.** Status và lời giải thích của server bị vứt đi, nên UI không phân biệt được 401 với 503. Cách nhận ra: mọi lỗi trong công cụ theo dõi đều có cùng một thông báo.",
            "**`res.json()` trước khi kiểm tra status.** Một trang lỗi từ proxy là HTML, và một 204 không có body: cả hai trở thành `SyntaxError: Unexpected token '<'` hoặc `Unexpected end of JSON input`. Cách nhận ra: lỗi đó trong console nằm cạnh một request có status khác 200.",
            "**`catch { return [] }`.** Catalog hiện trạng thái trống của nó (\"Không có khóa học nào khớp với bộ lọc của bạn\") khi API bị hỏng, và không ai nhận được cảnh báo. Cách nhận ra: trạng thái trống xuất hiện cùng một hàng đỏ trong panel Network.",
            "**Validate bên trong component.** `course.rating ?? 0` trong CourseCard che mất thay đổi contract và hiện dữ liệu sai. Phép kiểm tra thuộc về ranh giới, một lần; component nhận những giá trị vốn đã đúng.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Kiểu của TypeScript không tồn tại lúc runtime: `res.json()` đưa cho bạn bất cứ thứ gì server đã gửi, và `as Course[]` chỉ làm compiler im lặng. Hãy coi body là `unknown` và parse nó thành các object mới, đã kiểm tra, trong một lớp API duy nhất.",
            "Mô hình hóa mọi cách một request có thể thất bại thành một discriminated union - network, timeout, http (kèm thông báo từ problem details) và invalid-response - và để UI switch trên `kind`.",
            "Quyết định có gì để parse trước khi parse: một fetch bị reject, một status không phải 2xx và một 204 không bao giờ tới được `JSON.parse`, và một body rỗng hoặc không phải JSON là một lỗi có tên, không phải một cú crash.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9457, Problem Details for HTTP APIs (thay thế RFC 7807): media type problem+json và các thành phần title, detail của nó",
            "RFC 9110, HTTP Semantics: mục 15.3.5 (204 No Content)",
            "TypeScript Handbook: Narrowing (type guard với typeof, Array.isArray và predicate `value is T` do người dùng định nghĩa)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy một endpoint của một dự án bạn đang làm, lưu ba response thật từ panel Network và viết cho nó một parser từ unknown. Sau đó làm hỏng mỗi fixture theo một cách (đổi tên một field, đổi một số thành chuỗi, trả về HTML) và kiểm tra rằng lớp API của bạn báo một lý do mà bạn hiểu được vào lúc 10:41 một sáng thứ Hai."),
    ],
});
