// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách định kiểu trạng thái UI bằng discriminated union: đang tải, lỗi, trống & thành công",
    description:
        "Catalog của CodeDev báo với người học \"No courses found\" (không tìm thấy khóa học nào) trong khi nó vẫn đang tải, và hiện một trang trắng khi API lỗi, vì trạng thái của nó là ba giá trị độc lập: isLoading, isError và data. Bạn sẽ học cách mô hình hóa một màn hình thành một discriminated union gồm loading, error, empty và success để các tổ hợp không thể xảy ra không compile được, suy trạng thái đó ra từ request thay vì lưu nó, giữ danh sách trên màn hình trong lúc refetch nền, và quyết định lỗi nào xứng đáng có nút Thử lại.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học tập CodeDev",
        problem:
            "Hai ticket hỗ trợ về catalog tại https://app.codedev.test/courses tới trong cùng một tuần. Người học dùng kết nối di động chậm thấy \"No courses found - try another search\" (không tìm thấy khóa học nào - hãy thử tìm kiếm khác) trong một hai giây trước khi các khóa học hiện ra, và một số người bỏ đi. Còn trong một sự cố API kéo dài 12 phút hôm thứ Năm, khi GET /courses trả về 503, catalog hiện một vùng trắng trống trơn: không thông báo, không nút Thử lại, không cách nào biết trang đang hỏng. Cả hai bug đến từ cùng 20 dòng xử lý trạng thái trong CatalogPage.",
    },

    content: [
        h2("1. Sự cố: ba boolean, tám tổ hợp"),
        p("Đây là phần xử lý trạng thái đã được đưa lên. Đọc từng dòng thì nó trông hợp lý:"),
        code("tsx", `
// CatalogPage.tsx - the version that shipped
const [isLoading, setIsLoading] = useState(false);
const [isError, setIsError] = useState(false);
const [data, setData] = useState<Course[]>([]);

useEffect(() => {
    setIsLoading(true);
    fetchCourses({ search })
        .then((courses) => setData(courses))
        .catch(() => setIsError(true))
        .finally(() => setIsLoading(false));
}, [search]);

if (data.length === 0) return <EmptyState text="No courses found - try another search" />;
if (isLoading) return <Spinner />;
if (isError) return null; // TODO: error UI
return <CourseGrid courses={data} />;`, "CatalogPage.tsx"),
        p("Hãy đếm số trạng thái mà đoạn code này có thể rơi vào. Ba giá trị độc lập cho 2 x 2 x 2 = 8 tổ hợp (coi `data` là rỗng hoặc không), nhưng màn hình chỉ có bốn câu trả lời trung thực: đang tải, đã thất bại, không có gì để hiển thị, đây là các khóa học. Các tổ hợp còn lại là những trạng thái không ai thiết kế, và code vẫn render chúng:"),
        bullets([
            "**Đang tải mà chưa có dữ liệu** (`isLoading: true, data: []`): `if` đầu tiên thắng, nên một request chậm hiện \"No courses found\". Đó là ticket thứ nhất.",
            "**Lỗi** (`isError: true`): ở lần tải đầu tiên `data` là `[]`, nên `if` đầu tiên thắng và thất bại được báo thành \"No courses found\". Ở mọi lần tìm kiếm sau đó `data` vẫn giữ kết quả trước, nên `if` thứ ba trả về `null`: một vùng trống. Đó là ticket thứ hai.",
            "**Lỗi và đang tải cùng lúc** (`isError: true, isLoading: true`): sau một lần thất bại `isError` không bao giờ được đặt lại, nên lần tìm kiếm tiếp theo hiện spinner trong khi một cờ lỗi cũ chờ tới lượt.",
            "**Dữ liệu cũ trong lúc tải một lần tìm kiếm mới**: `data` vẫn giữ kết quả của lần tìm kiếm trước, nên lưới hiện các khóa học cho \"react\" dưới tiêu đề của \"sql\" cho tới khi response mới về.",
        ]),
        p("Đổi thứ tự các `if` sửa được một tổ hợp và làm hỏng một tổ hợp khác. Vấn đề không nằm ở thứ tự; vấn đề là kiểu cho phép những trạng thái mà màn hình không giải thích được."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Mở https://app.codedev.test/courses trong Chrome với DevTools đang mở. Trong tab **Network**, đặt throttling thành **Slow 4G** và gõ một từ tìm kiếm: \"No courses found\" hiện ra trong khi hàng `GET /courses?search=...` vẫn đang pending. Sau đó nhấp chuột phải vào hàng đó, chọn **Block request URL**, và tìm kiếm lại: request thất bại và trang trắng trơn."),
        p("React DevTools cho thấy cùng điều đó từ bên trong. Chọn `CatalogPage` trong panel **Components** và quan sát các hook của nó trong lúc request đang pending:"),
        code("text", `
CatalogPage
  hooks
    State: false        <- isLoading (the effect has not set it yet on the first render)
    State: false        <- isError
    State: []           <- data
    Effect

# after the effect ran, request still pending:
    State: true
    State: false
    State: []           <- the render picks EmptyState because data.length === 0 is checked first`, "React DevTools"),
        p("Bằng chứng chỉ vào hình dạng của trạng thái, không phải vào mạng: màn hình chọn \"trống\" vì không gì trong code phân biệt được \"trống\" với \"chưa tải xong\"."),

        h2("3. Ý tưởng cốt lõi: một trạng thái, mỗi lúc một kind"),
        p("Một **discriminated union** là một union của các kiểu object có chung một thuộc tính literal, gọi là discriminant. TypeScript thu hẹp kiểu khi bạn kiểm tra nó, và mỗi thành viên chỉ mang những field có nghĩa với nó:"),
        code("typescript", `
type CatalogUiState =
    | { kind: "loading" }
    | { kind: "error"; message: string; canRetry: boolean }
    | { kind: "empty"; query: string }
    | { kind: "success"; courses: Course[]; refreshing: boolean };`, "catalogUiState.ts"),
        p("So sánh nó với ba boolean. Không có cách nào viết ra một giá trị vừa đang tải vừa thất bại, không có field `courses` để đọc trong lúc đang tải, và một lỗi luôn đi kèm một thông báo. Tám tổ hợp co lại thành bốn cái mà designer đã vẽ. Điều này thường được tóm lại là **make impossible states impossible** (làm cho trạng thái không thể xảy ra thành không thể viết ra): chính compiler, chứ không phải một người đọc cẩn thận, từ chối những màn hình không ai thiết kế."),
        bullets([
            "**`loading`** không mang gì: chưa có gì để hiển thị.",
            "**`error`** mang những gì UI cần để giải thích thất bại: một thông báo cho con người và việc một nút Thử lại có giúp được không.",
            "**`empty`** là một câu trả lời thành công không có hàng nào. Nó không phải lỗi và không phải đang tải; nó mang truy vấn để UI có thể nói: Không có khóa học nào khớp với \"kubernetes\".",
            "**`success`** mang các khóa học và một cờ `refreshing`: một lần refetch nền giữ danh sách trên màn hình và hiện một chỉ báo nhỏ thay vì thay mọi thứ bằng một spinner.",
        ]),
        h3("Suy ra nó, đừng lưu nó"),
        p("Đừng thêm một `useState<CatalogUiState>` rồi tự tay giữ nó đồng bộ: làm vậy đưa trở lại đúng loại bug bạn vừa loại bỏ, vì giờ trạng thái request và trạng thái UI có thể mâu thuẫn nhau. Hãy tính trạng thái UI từ request ở mỗi lần render. Với TanStack Query v5, request đã có sẵn một status được định nghĩa rõ: `status` là `\"pending\"` (chưa có dữ liệu), `\"error\"` hoặc `\"success\"`, và `isFetching` là true mỗi khi có một request đang bay (in flight), kể cả một lần refetch nền cho dữ liệu bạn đã có."),
        code("tsx", `
// features/catalog/hooks/useCatalogState.ts
export function useCatalogState(search: string): CatalogUiState {
    const query = useQuery({
        queryKey: ["courses", { search }],
        queryFn: ({ signal }) => fetchCourses({ search, signal }),
    });
    return deriveUiState({
        status: query.status,
        isFetching: query.isFetching,
        query: search,
        data: query.data,
        error: query.error ? toApiError(query.error) : undefined,   // { status, message }, from the API layer (lesson 4.1)
    });
}`, "useCatalogState.ts"),
        p("`deriveUiState` là một hàm thường: snapshot vào, trạng thái UI ra, không có React. Chính điều đó làm cho các quy tắc kiểm thử được mà không cần trình duyệt, và đó là thứ bạn sẽ lắp ráp trong bài tập bên dưới."),
        callout("info", "Khi nào bạn không cần union",
            "Một boolean đơn lẻ là ổn cho một dữ kiện có/không đơn lẻ: `isMenuOpen`, `isDirty`. Một union đáng giá khi nhiều giá trị chỉ có nghĩa khi đi cùng nhau (thông báo chỉ khi thất bại, các hàng chỉ khi đã tải xong). Ngoài ra, nếu một thư viện đã trả về một discriminated union và màn hình ánh xạ nó một-một, hãy dùng nó trực tiếp: kết quả của TanStack Query thu hẹp theo `status`, nên `if (query.status === \"success\") query.data` đã có kiểu sẵn. Hãy viết `deriveUiState` của riêng bạn khi màn hình có những quy tắc mà thư viện không biết, như \"không có hàng nào là một màn hình riêng\" hay \"một lỗi 401 thì không thử lại được\"."),

        challenge("chal_quiz_trf_121"),

        h2("4. Ví dụ chi tiết: render mọi kind, và để compiler kiểm tra"),
        p("Component switch theo `kind`. Bên trong mỗi `case`, TypeScript biết chính xác những field nào tồn tại. Nhánh `default` truyền giá trị cho `assertNever`, hàm có tham số kiểu `never`: nếu ai đó thêm một kind thứ năm (chẳng hạn `{ kind: \"offline\" }`) và quên render nó, dòng này ngừng compile."),
        code("tsx", `
// features/catalog/components/CatalogBody.tsx
function assertNever(value: never): never {
    throw new Error(\`Unhandled catalog state: \${JSON.stringify(value)}\`);
}

type CatalogBodyProps = { state: CatalogUiState; onRetry: () => void };

export function CatalogBody({ state, onRetry }: CatalogBodyProps) {
    switch (state.kind) {
        case "loading":
            return <CourseGridSkeleton />;
        case "error":
            return (
                <ErrorPanel message={state.message}>
                    {state.canRetry && <button type="button" onClick={onRetry}>Try again</button>}
                </ErrorPanel>
            );
        case "empty":
            return <EmptyState text={state.query ? \`No courses match "\${state.query}"\` : "No courses yet"} />;
        case "success":
            return (
                <>
                    {state.refreshing && <RefreshingBadge />}
                    <CourseGrid courses={state.courses} />
                </>
            );
        default:
            return assertNever(state);
    }
}`, "CatalogBody.tsx"),
        p("Hàm suy ra trạng thái đi theo cùng hình dạng. Bộ khung của nó kiểm tra status của request trước, vì \"pending\" phải thắng \"không có hàng nào\":"),
        code("typescript", `
function deriveUiState(snapshot: RequestSnapshot): CatalogUiState {
    switch (snapshot.status) {
        case "pending":
            return { kind: "loading" };
        case "error":
            // which message? can a retry help? (401: no; network error, 503: yes)
        case "success":
            // zero rows -> empty; rows -> success, refreshing while a refetch runs
    }
}`),
        h3("Lỗi nào được có nút Thử lại"),
        p("`canRetry` là một quyết định sản phẩm bạn đưa ra một lần, trong hàm này, thay vì trong mọi component. Khóa học dùng chính sách từ khóa HTTP fundamentals: một lỗi mạng, một timeout (`408`), `429` và `5xx` có thể tự hết, nên một nút Thử lại có thể giúp được. Một `401` nghĩa là session đã hết hạn: thử lại sẽ gửi đúng token đã hết hạn đó, nên thay vào đó UI nên yêu cầu người học đăng nhập lại. Các lỗi `4xx` khác (`400`, `403`, `404`) mô tả chính request; hãy hiện thông báo của API và không có nút Thử lại."),

        h2("5. Bài tập"),
        p("Viết `deriveUiState` cho catalog. Code khởi đầu cho bạn kiểu snapshot, union và các quy tắc chính xác; test runner đưa vào nó các snapshot từ những phiên dùng catalog thật (lần tải đầu, các lần tìm kiếm chậm, một lần refetch nền, một 401, một 503, một snapshot không đầy đủ) và in ra trạng thái UI cho từng cái."),
        challenge("chal_coding_trf_122"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Compiler.** Thử đọc `state.courses` bên ngoài nhánh `success`, hoặc xóa `case \"empty\"`: `tsc --noEmit` phải thất bại. Những lỗi như `Property 'courses' does not exist on type 'CatalogUiState'` là union đang làm đúng việc của nó.",
            "**Unit test trên hàm thuần.** Một bảng gồm các snapshot và trạng thái mong đợi (pending -> loading, success với `[]` -> empty, success với `isFetching` -> success với `refreshing: true`, lỗi 401 -> không thử lại được) chạy trong vài mili giây với Vitest, không cần DOM.",
            "**Throttling và chặn request trong DevTools.** Với **Slow 4G**, một lần tìm kiếm mới phải hiện skeleton, không bao giờ hiện trạng thái trống. Với **Block request URL**, trang phải hiện panel lỗi. Với **Offline**, nút Thử lại phải hiện ra và hoạt động khi bạn online trở lại.",
            "**React DevTools.** Chọn `CatalogBody`: prop `state` của nó hiện một `kind` và chỉ các field của kind đó tại mọi thời điểm.",
        ]),

        h2("7. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Kiểm tra data trước status.** `if (!data?.length) return <Empty />` đặt trước phép kiểm tra đang tải chính là sự cố. Cách nhận ra: kiểm thử một snapshot pending không có dữ liệu: nó phải là `loading`.",
            "**Lưu trạng thái UI bằng useState và đồng bộ nó trong một effect.** Hai nguồn dữ liệu gốc lệch dần khỏi nhau (effect chạy sau lần render, nên có một frame hiện trạng thái cũ). Cách nhận ra: tìm `setUiState(` bên trong một `useEffect`; thay vào đó hãy suy ra giá trị trong lúc render.",
            "**Field tùy chọn thay vì union.** `{ status: string; data?: Course[]; error?: string }` compile được với mọi tổ hợp, nên nó cho đúng những đảm bảo như ba boolean. Cách nhận ra: component cần `!` hoặc `?.` để đọc những field lẽ ra nó đã biết là có.",
            "**Spinner ở mọi lần refetch.** Dùng `isFetching` thay cho `status === \"pending\"` để quyết định `loading` sẽ xóa sạch danh sách mỗi khi cửa sổ lấy lại focus. Cách nhận ra: xem tab Network: mỗi request nền làm lưới biến mất.",
            "**Nút Thử lại cho mọi lỗi.** Một người học có session hết hạn bấm Thử lại và nhận cùng một lỗi 401 mãi mãi. Cách nhận ra: chặn bằng một response 401 (hoặc đăng xuất ở một tab khác) và kiểm tra xem trang đưa ra lựa chọn gì.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Nhiều boolean chỉ có nghĩa khi đi cùng nhau cho phép những trạng thái không ai thiết kế; một discriminated union với mỗi lúc một `kind` làm các trạng thái đó không compile được.",
            "Suy trạng thái UI ra từ request ở mỗi lần render bằng một hàm thuần (status trước, rồi tới các hàng), và render nó bằng một `switch` vét cạn kết thúc ở `assertNever`.",
            "Đặt các quy tắc sản phẩm vào đúng một hàm đó: không có hàng nào là `empty`, một lần refetch nền giữ danh sách với `refreshing`, và chỉ những thất bại có thể tự hết mới có nút Thử lại.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "TypeScript Handbook, Narrowing: discriminated union và kiểm tra tính vét cạn với never - typescriptlang.org/docs/handbook/2/narrowing.html",
            "Tài liệu TanStack Query v5, Queries: status và fetchStatus - tanstack.com/query/latest/docs/framework/react/guides/queries",
            "Tài liệu React, Choosing the State Structure: tránh mâu thuẫn trong state - react.dev/learn/choosing-the-state-structure",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một màn hình trong một ứng dụng bạn biết (một trang hồ sơ, một trang thanh toán, một widget trên dashboard) và liệt kê mọi trạng thái mà code hiện tại của nó có thể rơi vào bằng cách nhân các boolean và field tùy chọn của nó. Sau đó viết union mà bạn muốn có thay thế, chỉ với những field mỗi kind cần, cùng bảng các snapshot request ánh xạ tới từng kind. So sánh hai con số."),
    ],
});
