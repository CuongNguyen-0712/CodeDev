// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Trạng thái server như một cache: query key & invalidation sau mutation",
    description:
        "Sau khi đăng ký học, tab My courses (Góc học tập của tôi) vẫn hiện Enroll (Đăng ký học) cho tới khi tải lại cả trang; bản hotfix invalidate mọi query và biến một lần bấm thành 40 request. Bạn sẽ học cách coi dữ liệu server là một cache của trạng thái thuộc về người khác: một query key đặt tên cho đúng một request, một key factory với bộ lọc được chuẩn hóa giữ cho các key nhất quán, và sau một mutation bạn invalidate những key mà nó làm sai - tìm theo prefix - và không gì khác.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học tập CodeDev",
        problem:
            "Ticket hỗ trợ #4471: \"Tôi bấm Enroll (Đăng ký học) ở khóa Node Streams in Practice, nút hiện Enrolled (Đã đăng ký học), nhưng My courses (Góc học tập của tôi) vẫn chỉ liệt kê React Basics và thẻ trong catalog vẫn ghi Enroll. Sau khi F5 thì mọi thứ đúng.\" Mutation enroll gửi POST tới API và cập nhật nút của chính nó, nhưng không có gì báo cho query cache rằng danh sách enrollments và chi tiết khóa học nó đang giữ giờ đã lỗi thời. Hôm thứ Năm một bản hotfix thêm queryClient.invalidateQueries() không có bộ lọc vào mọi mutation; hôm thứ Sáu dashboard API cho thấy 40 request GET cho mỗi lần bấm enroll từ dashboard admin, và rate limiter bắt đầu trả về 429.",
    },

    content: [
        h2("1. Sự cố: một cái nút nói dối cho tới khi F5"),
        p("Nút enroll và tab My courses đọc cùng một dữ liệu server qua TanStack Query, nhưng chúng không nói chuyện với nhau:"),
        code("tsx", `
// features/enrollments/MyCourses.tsx
const { data: enrollments } = useQuery({
    queryKey: ["enrollments", userId],
    queryFn: () => getEnrollments(userId),
    staleTime: 60_000,                       // reuse the answer for a minute without refetching
});

// features/catalog/EnrollButton.tsx
const enroll = useMutation({
    mutationFn: (courseId: string) => postEnrollment(courseId),
    onSuccess: () => setEnrolled(true),     // the button's own state, nothing else
});`, "before"),
        p("POST thành công, nút chuyển sang Enrolled từ state cục bộ của riêng nó, còn cache vẫn giữ danh sách enrollments được fetch vài giây trước. Theo cấu hình, danh sách đó còn fresh trong 60 giây, nên chuyển sang My courses sẽ hiện nó mà không có request nào. Tải lại trang vứt bỏ cache, vì thế F5 \"sửa\" được nó."),
        p("Bản hotfix mắc lỗi ngược lại:"),
        code("tsx", `
onSuccess: () => queryClient.invalidateQueries(),   // no filter: every query in the cache`, "hotfix"),
        p("Trên trang catalog của người học, lệnh đó refetch bốn hoặc năm query đang mount. Trên dashboard admin, với biểu đồ, bảng và các panel theo từng khóa học trên màn hình, nó refetch khoảng 40 query cùng lúc, sau mỗi lần enroll, chỉnh sửa hoặc xuất bản."),

        h2("2. Đọc bằng chứng"),
        p("Cài TanStack Query Devtools (`@tanstack/react-query-devtools`, được render thành `<ReactQueryDevtools />` cạnh ứng dụng của bạn) và mở panel. Nó liệt kê mọi query trong cache theo key cùng trạng thái của query đó - **fresh**, **stale**, **fetching** hoặc **inactive** - và số component đang quan sát nó."),
        code("text", `
Query key                                              Observers  State
["courses","list",{"category":"react"}]                1          fresh
["courses","detail","c_214"]                           1          fresh
["enrollments","u_7"]                                  0          inactive (fresh for 41 s)
["leaderboard","weekly"]                               0          inactive

Network after clicking Enroll on c_214:
POST /enrollments                 201   48 ms
(nothing else)`, "Devtools and Network, before the hotfix"),
        p("Hãy đọc nó theo cách cache nhìn thấy: trạng thái server đã thay đổi, cache không hề được báo, và `[\"enrollments\",\"u_7\"]` sẽ được phục vụ như dữ liệu fresh thêm 41 giây nữa. Với bản hotfix, cùng lần bấm đó kéo theo một GET cho mọi query **đang mount**, có liên quan hay không. Không phiên bản nào trả lời câu hỏi thật: mutation này đã làm sai những câu trả lời nào trong cache?"),

        h2("3. Ý tưởng cốt lõi: một cache của trạng thái thuộc về người khác"),
        p("Dữ liệu từ API không phải state của bạn. Server sở hữu nó, người khác thay đổi nó, và thứ ứng dụng của bạn giữ là một **bản sao tại một thời điểm**: một cache. TanStack Query là một trình quản lý cache, và nó cần ở bạn hai thứ mà nó không đoán được:"),
        numbered([
            "**Một cái tên cho mỗi câu trả lời: query key.** Key phải chứa mọi thứ làm thay đổi response - resource, người dùng, mọi bộ lọc - và không chứa thứ gì không làm thay đổi response. Hai component cần cùng một câu trả lời phải dựng cùng một key, để chúng dùng chung một request và một entry trong cache.",
            "**Một danh sách các câu trả lời mà mỗi thay đổi làm sai: invalidation.** Sau khi một mutation thành công, bạn báo cho cache những key nào đã stale. Các query stale đang ở trên màn hình refetch ngay; các query khác refetch vào lần tới có component dùng chúng.",
        ]),
        h3("Key phân cấp và khớp theo prefix"),
        p("Key là mảng, xếp từ tổng quát tới cụ thể: `[\"courses\"]`, rồi `[\"courses\", \"list\"]`, rồi `[\"courses\", \"list\", { category: \"react\" }]`. `invalidateQueries({ queryKey })` khớp mọi key trong cache **bắt đầu bằng** các phần tử đã cho, nên một lời gọi có thể nhắm tới một detail, mọi list, hoặc mọi thứ về courses:"),
        code("text", `
filter                          matches
["courses"]                     every list and every detail
["courses","list"]              every list, whatever its filters
["courses","detail","c_214"]    that course, and keys below it such as ["courses","detail","c_214","reviews"]
                                not ["courses","detail","c_2140"]: elements are compared whole, not as text`, "prefix matching"),
        p("Với một phần tử là object, TanStack Query còn khớp một phần: `[\"courses\", \"list\", { category: \"react\" }]` khớp một list trong cache có bộ lọc là `{ category: \"react\", page: 2 }`. Dùng `exact: true` khi bạn muốn nói tới đúng một key và không gì bên dưới nó."),
        h3("Một key factory, để các key không thể lệch nhau"),
        p("Viết key bằng tay trong từng file là cách `[\"enrollment\", userId]` rốt cuộc nằm cạnh `[\"enrollments\", userId]`: một lệnh invalidate không khớp gì sẽ thất bại trong im lặng. Thay vào đó hãy dựng mọi key ở một nơi:"),
        code("typescript", `
export const courseKeys = {
    all: ["courses"] as const,
    lists: () => [...courseKeys.all, "list"] as const,
    list: (filters: CatalogFilters) => [...courseKeys.lists(), normalizeFilters(filters)] as const,
    details: () => [...courseKeys.all, "detail"] as const,
    detail: (id: string) => [...courseKeys.details(), id] as const,
};

export const enrollmentKeys = {
    all: ["enrollments"] as const,
    byUser: (userId: string) => [...enrollmentKeys.all, userId] as const,
};`, "features/catalog/queryKeys.ts"),
        p("Mỗi cấp được dựng từ cấp phía trên nó, nên quan hệ prefix được bảo đảm ngay từ cách dựng, và một lỗi gõ nhầm trở thành một lỗi compile (`courseKeys.detial`) thay vì một lần miss im lặng."),
        h3("Chuẩn hóa bộ lọc trước khi chúng thành key"),
        p("Bộ lọc thường đến từ URL, và URL mang theo những thứ server không quan tâm. `?category=react`, `?category=react&page=1` và `?category=react&utm_source=newsletter` đều hỏi API cùng một danh sách, nhưng ở dạng object thô chúng là ba key khác nhau: ba entry trong cache và ba request cho một câu trả lời. TanStack Query hash key với các thuộc tính của object được sắp xếp, nên ở đó thứ tự thuộc tính vốn đã không quan trọng; giá trị mặc định, chuỗi rỗng và tham số lạ thì vẫn quan trọng. Hãy chuẩn hóa chúng trong factory: chỉ giữ những bộ lọc API hiểu, bỏ các giá trị mặc định (trang 1, cách sắp xếp mặc định, một nội dung tìm kiếm rỗng) và đưa về một dạng chuẩn những gì server coi là bằng nhau (một nội dung tìm kiếm mà API khớp không phân biệt hoa thường, dấu cách ở hai đầu)."),
        h3("Invalidate những gì mutation đã thay đổi, theo một bảng"),
        p("Với mỗi mutation, hãy viết ra nó thay đổi dữ liệu server nào và dữ liệu đó được hiển thị ở đâu. Với catalog:"),
        code("text", `
mutation                 what changed on the server            keys to invalidate
enroll / unenroll        the user's enrollments,               courseKeys.detail(courseId)
                         the course's enrolled count            enrollmentKeys.byUser(userId)
edit course              title, level, rating... of a course    courseKeys.detail(courseId)
                                                               courseKeys.lists()
                                                               enrollmentKeys.all   (My courses shows titles)
publish course           a course appears in lists             courseKeys.lists()`, "the invalidation table"),
        p("Các list cố ý không bị invalidate sau một lần enroll: số người đã đăng ký học trên một thẻ catalog có thể trễ một phút, và team sản phẩm chấp nhận điều đó để đổi lấy việc không refetch mọi list ở mỗi lần bấm. Đó là một quyết định, được viết trong một bảng, chứ không phải chuyện tình cờ tùy vào ai viết mutation."),
        h3("Khi nào không nên invalidate"),
        bullets([
            "**Response của mutation đã chứa dữ liệu mới.** Nếu `PATCH /courses/c_214` trả về khóa học đã cập nhật, hãy ghi nó vào cache bằng `queryClient.setQueryData(courseKeys.detail(id), updated)` và bỏ được một GET. Dù vậy vẫn invalidate các list nếu chúng được sắp xếp hoặc lọc theo thứ đã thay đổi.",
            "**Dữ liệu người dùng không bao giờ được thấy ở dạng cũ**, chẳng hạn số dư trước một lần thanh toán: đừng dựa vào một cache có `staleTime`; hãy fetch nó vào đúng thời điểm ra quyết định, và để server kiểm tra lại.",
            "**`invalidateQueries()` không có bộ lọc.** Nó là một nút reset, không phải một bản sửa: nó che một hàng còn thiếu trong bảng của bạn và tốn một request cho mỗi query đang mount ở mọi mutation.",
        ]),

        challenge("chal_quiz_trf_421"),

        h2("4. Ví dụ chi tiết: mutation enroll, đã sửa"),
        p("Catalog đọc các list và detail qua factory:"),
        code("tsx", `
export function useCourseList(filters: CatalogFilters) {
    return useQuery({
        queryKey: courseKeys.list(filters),          // the key holds every filter the API uses
        queryFn: ({ signal }) => getCourses(filters, signal),
        staleTime: 60_000,
    });
}

export function useCourse(id: string) {
    return useQuery({ queryKey: courseKeys.detail(id), queryFn: () => getCourse(id) });
}`, "features/catalog/queries.ts"),
        p("Mutation invalidate đúng các hàng trong bảng, sau khi server đã xác nhận thay đổi:"),
        code("tsx", `
export function useEnroll(userId: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (courseId: string) => postEnrollment(courseId),
        onSuccess: (_data, courseId) =>
            // returning the promise keeps the mutation pending until the refetches finish,
            // so the button does not say "Enrolled" over a My courses tab that does not yet
            Promise.all([
                queryClient.invalidateQueries({ queryKey: courseKeys.detail(courseId) }),
                queryClient.invalidateQueries({ queryKey: enrollmentKeys.byUser(userId) }),
            ]),
    });
}`, "features/enrollments/useEnroll.ts"),
        bullets([
            "**`onSuccess`, không phải `onMutate`.** Invalidate trước khi server xong việc sẽ refetch dữ liệu cũ và đánh dấu nó là fresh.",
            "**Không có state `enrolled` cục bộ trong nút.** Nó đọc `enrollments` từ cache như My courses, nên cả hai hiện cùng một sự thật sau lần refetch.",
            "**Giờ chỉ các query đang mount mới refetch** (`refetchType: \"active\"` là mặc định trong v5). `[\"enrollments\",\"u_7\"]` ở trạng thái inactive trong lúc catalog đang trên màn hình: nó được đánh dấu stale và refetch khi người học mở My courses.",
        ]),

        h2("5. Đến lượt bạn: một key factory và keysToInvalidate"),
        p("Bài tập dựng lại hai mảnh quyết định việc này có chạy đúng hay không, không dùng thư viện: một factory có `list(filters)` cho ra các key giống hệt nhau với những bộ lọc mang nghĩa cùng một request, và một hàm nhận các key đang có trong cache cùng một mutation rồi trả về các key cần invalidate, khớp theo prefix từng phần tử một. Các ca kiểm thử phát lại sự cố, các bộ lọc URL có lẫn rác, các id trông giống nhau như `c_1` và `c_10`, và một cache gồm 155 key."),
        challenge("chal_coding_trf_422"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Đếm request cho mỗi lần bấm.** Trong panel Network, xóa log, bấm Enroll và đếm các GET: một cho chi tiết khóa học nếu nó đang trên màn hình, một cho enrollments nếu My courses đang mount, không có cái nào cho các tính năng không liên quan. Với bản hotfix không bộ lọc, con số đó bằng số query đang mount.",
            "**Quan sát Devtools.** Sau mutation, các key bị invalidate chuyển sang stale (và fetching, nếu đang mount); mọi thứ khác giữ nguyên trạng thái. Một key lẽ ra phải chuyển sang stale mà không chuyển là một hàng còn thiếu trong bảng hoặc một lỗi gõ nhầm trong key.",
            "**Unit test các phần thuần.** Factory và bảng invalidation là những hàm bình thường: hãy kiểm thử rằng `courseKeys.list({ category: \"react\", page: 1 })` bằng `courseKeys.list({ category: \"react\" })`, và rằng một lần enroll trên `c_1` không chạm tới `c_10`.",
            "**Tái hiện báo cáo lỗi.** Mở catalog và My courses trong hai tab của cùng ứng dụng (hoặc chuyển qua lại giữa chúng), enroll, và kiểm tra rằng My courses đúng mà không cần F5.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Key viết bằng tay trong từng file.** `[\"enrollment\", id]` ở một nơi và `[\"enrollments\", id]` ở nơi khác: lệnh invalidate không khớp gì và không báo gì. Cách nhận ra: tìm `queryKey: [`; mọi kết quả nằm ngoài factory là một ứng viên.",
            "**Một biến bị thiếu trong key.** `queryKey: [\"courses\", \"list\"]` trong khi `category` chỉ được dùng bên trong `queryFn`: đổi bộ lọc sẽ hiện câu trả lời đã cache của bộ lọc cũ. Plugin ESLint `@tanstack/eslint-plugin-query` (quy tắc `exhaustive-deps`) đánh dấu lỗi này.",
            "**Dùng bộ lọc URL thô làm key.** `utm_source`, `page: 1` và `search: \"\"` chia một câu trả lời thành nhiều entry trong cache. Cách nhận ra trong Devtools: hai key chỉ khác nhau ở một giá trị mặc định hoặc một tham số tracking.",
            "**Invalidate mọi thứ.** `invalidateQueries()` hoặc `queryKey: [\"courses\"]` sau mọi mutation. Cách nhận ra: đếm số GET cho mỗi lần bấm trên trang bận rộn nhất.",
            "**Key dạng chuỗi phẳng.** `\"courses-react-2\"` không thể khớp theo prefix nếu không dùng mẹo xử lý chuỗi, và prefix của chuỗi nhầm `c_1` với `c_10`. Hãy giữ key là mảng xếp từ tổng quát tới cụ thể.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Dữ liệu server trong trình duyệt là một cache của trạng thái thuộc về người khác. Một query key đặt tên cho một câu trả lời: nó chứa mọi thứ làm thay đổi response và không chứa thứ gì khác, nên hãy dựng key trong một factory và chuẩn hóa bộ lọc trước khi chúng thành một phần của key.",
            "Sau khi một mutation thành công, hãy invalidate những key có câu trả lời bị nó làm sai, theo một bảng đã viết ra: key phân cấp cho phép một prefix chạm tới một detail, mọi list hoặc các enrollments của một người dùng.",
            "Invalidate quá ít làm UI sai cho tới khi tải lại; invalidate mọi thứ tốn một request cho mỗi query đang mount ở mọi lần bấm. Hãy kiểm chứng cả hai bằng cách đếm request trong panel Network và quan sát các key stale trong Devtools.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu TanStack Query, hướng dẫn Query Invalidation: https://tanstack.com/query/latest/docs/framework/react/guides/query-invalidation",
            "Tài liệu TanStack Query, hướng dẫn Query Keys (key được hash một cách tất định; thứ tự trong mảng có ý nghĩa, thứ tự thuộc tính của object thì không)",
            "Tài liệu TanStack Query, Invalidations from Mutations và Updates from Mutation Responses",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết bảng invalidation cho ba mutation trong một dự án bạn đang làm: mỗi cái thay đổi gì trên server, dữ liệu đó được hiển thị ở đâu, và những key nào đi theo. Sau đó mở panel Network trên trang bận rộn nhất, thực hiện mỗi mutation một lần và so các request bạn thấy với bảng."),
    ],
});
