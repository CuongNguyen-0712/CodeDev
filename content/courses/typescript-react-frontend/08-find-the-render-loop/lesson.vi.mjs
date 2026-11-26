// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm vòng lặp render: effect fetch mãi không dừng",
    description:
        "Sau bản release hôm thứ Sáu, catalog của CodeDev tải mãi không xong: mỗi tab đang mở gửi GET /courses?category=react&page=1 khoảng 40 lần mỗi giây cho tới khi rate limiter trả về 429. Bạn sẽ xử lý sự cố như một kỹ sư trực: đọc diff của bản release, panel Network, Profiler của React DevTools và log của API, lập một giả thuyết, loại trừ khả năng backend chậm và StrictMode, chọn một bản sửa giữ cho danh sách vẫn đi theo category và page, và chứng minh nó bằng một bài kiểm thử hồi quy đếm số request.",

    scenario: {
        role: "Lập trình viên frontend đang trực sự cố, nền tảng học tập CodeDev",
        problem:
            "Thứ Hai, 14:05. Team API gọi người trực của frontend: từ bản release hôm thứ Sáu, GET /courses?category=react&page=1 đổ về https://api.codedev.test khoảng 40 lần mỗi giây từ mọi tab đang mở catalog, và rate limiter đã bắt đầu trả về 429 Too Many Requests. Người học báo rằng danh sách khóa học tại https://app.codedev.test nhấp nháy giữa một spinner và các khóa học, rồi đứng luôn ở spinner. Thay đổi duy nhất với catalog trong bản release hôm thứ Sáu là một lần refactor gom các tham số request của CourseList vào một object query.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là bài tình huống của khóa học: một loại bug có thật, với những bằng chứng bạn thực sự sẽ có trong tay. Bản release nhỏ, lượt review nhanh, và trang trông ổn trên máy của người review trong vài giây họ nhìn vào. Đây là component đúng như khi được đưa lên:"),
        code("tsx", `
// features/catalog/CourseList.tsx (release 2026.10.23-1)
type CourseQuery = { category: Category; page: number };
type Props = { category: Category; page: number };

export function CourseList({ category, page }: Props) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const query: CourseQuery = { category, page };

  useEffect(() => {
    setLoading(true);
    fetchCourses(query).then((result) => {
      setCourses(result);
      setLoading(false);
    });
  }, [query]);

  if (loading) return <Spinner />;
  return courses.length ? <CourseCards courses={courses} /> : <EmptyState />;
}`, "CourseList.tsx"),
        p("Trước khi đọc tiếp, hãy kìm lại ý muốn sửa nó. Khi trực sự cố, việc đầu tiên là **chứng minh** điều gì đang xảy ra, vì bằng chứng còn cho bạn biết một bản sửa phải giữ lại những gì và làm sao bạn biết nó có hiệu quả. Mục tiêu của bài này là phương pháp, áp dụng lên một vòng lặp."),

        h2("2. Bộ bằng chứng"),
        p("Bốn bằng chứng được thu thập trong mười lăm phút đầu. Bài trắc nghiệm bên dưới gọi chúng bằng chữ cái."),
        h3("A. Diff của bản release"),
        code("text", `
 export function CourseList({ category, page }: Props) {
   const [courses, setCourses] = useState<Course[]>([]);
   const [loading, setLoading] = useState(true);
+  const query: CourseQuery = { category, page };

   useEffect(() => {
     setLoading(true);
-    fetchCourses({ category, page }).then((result) => {
+    fetchCourses(query).then((result) => {
       setCourses(result);
       setLoading(false);
     });
-  }, [category, page]);
+  }, [query]);`, "PR #482 \"catalog: group request params into a query object\""),
        h3("B. Panel Network, production, một tab"),
        code("text", `
Name                            Status  Started    Time   Initiator
courses?category=react&page=1   200     0.000 s    22 ms  CourseList.tsx:12
courses?category=react&page=1   200     0.024 s    19 ms  CourseList.tsx:12
courses?category=react&page=1   200     0.047 s    23 ms  CourseList.tsx:12
courses?category=react&page=1   200     0.072 s    21 ms  CourseList.tsx:12
... about 2,000 more rows with the same URL ...
courses?category=react&page=1   429     50.310 s   3 ms   CourseList.tsx:12`, "https://app.codedev.test/catalog?category=react, DevTools > Network"),
        h3("C. Profiler của React DevTools, tái hiện trên máy local (npm run dev)"),
        code("text", `
Commit  Component    Why did this render?
41      CourseList   Hook 2 changed
42      CourseList   Hooks 1 and 2 changed
43      CourseList   Hook 2 changed
44      CourseList   Hooks 1 and 2 changed
...
CatalogPage (the parent of CourseList) did not render during the recording.`, "Profiler with \"Record why each component rendered while profiling\" enabled"),
        h3("D. Access log của API"),
        code("text", `
14:02:07.112 GET /courses?category=react&page=1 200 4ms user=u_8812 build=2026.10.23-1
14:02:07.136 GET /courses?category=react&page=1 200 3ms user=u_8812 build=2026.10.23-1
14:02:07.159 GET /courses?category=react&page=1 200 4ms user=u_8812 build=2026.10.23-1
...
14:02:57.422 GET /courses?category=react&page=1 429 0ms user=u_8812 limit=2000/min
14:02:57.447 GET /courses?category=react&page=1 429 0ms user=u_8812 limit=2000/min`, "api.codedev.test, filtered by one user"),

        h2("3. Đọc bằng chứng"),
        p("Hãy đọc từng bằng chứng theo điều nó **cho thấy**, không theo điều bạn chờ đợi. Viết một dòng cho mỗi cái:"),
        bullets([
            "**A** thay đổi hai thứ: một object `query` giờ được tạo trong thân render, và effect phụ thuộc vào `query` thay vì vào `category` và `page`.",
            "**B** cho thấy cùng một URL lặp đi lặp lại, mỗi request bắt đầu ngay sau khi request trước kết thúc, khoảng 40 request mỗi giây. Initiator là effect trong `CourseList`, không phải một hành động của người dùng. Mã 429 ở giây thứ 50 là rate limiter phản ứng, không phải nguyên nhân.",
            "**C** cho thấy `CourseList` render hết lần này tới lần khác trong khi component cha của nó không render lần nào. Trong React DevTools, hook được đánh số theo thứ tự gọi: Hook 1 là state `courses`, Hook 2 là `loading`. Vậy mọi lần render đều do state của chính component gây ra: `loading` thành `true`, rồi `courses` và `loading` cùng thay đổi khi response về.",
            "**D** cho thấy server trả lời trong 3-4 ms với mã 200, từ bản build production của bản release hôm thứ Sáu, cho tới khi giới hạn 2.000 request mỗi phút của từng người dùng bị dùng hết.",
        ]),
        p("Hãy để ý điều mà riêng Profiler đã loại trừ được: không có gì phía trên `CourseList` làm nó render lại. Vòng lặp khép kín **bên trong** component."),

        h2("4. Giả thuyết: một dependency không bao giờ bằng chính nó"),
        p("Xếp các dữ kiện theo thứ tự và bạn có một chu trình. Hãy đi theo một vòng của nó với các quy tắc ở bài 3.1:"),
        numbered([
            "Response về. `setCourses(result)` và `setLoading(false)` cập nhật state (Hook 1 và 2).",
            "React render `CourseList`. Thân render chạy `const query = { category, page }`: một object **mới**.",
            "React so sánh dependency bằng `Object.is(previousQuery, query)`. Hai object khác nhau: `false`. Dependency \"đã thay đổi\".",
            "Effect chạy: `setLoading(true)` (Hook 2) và một `fetchCourses(query)` mới.",
            "Response về. Quay lại bước 1.",
        ]),
        p("Trước thứ Sáu, các dependency là chuỗi và số `category` và `page`, những thứ được so sánh theo giá trị, nên bước 3 trả về \"không đổi\" và chu trình dừng sau một request. Lần refactor không thay đổi thứ được fetch; nó thay đổi thứ React so sánh. Một giả thuyết tốt giải thích được **toàn bộ** bằng chứng: URL lặp lại (B), các lần render tự gây ra (C), các mã 200 nhanh (D) và thời điểm của bản release (A). Giả thuyết này làm được."),
        h3("Loại trừ những giả thuyết sai nhưng hấp dẫn"),
        p("Có hai cách giải thích khác luôn xuất hiện trong mọi kênh sự cố. Hãy đối chiếu chúng với bằng chứng trước khi có ai hành động theo:"),
        bullets([
            "**\"Backend chậm, request dồn ứ lại.\"** D nói mỗi request mất 3-4 ms trên server và B nói khoảng 20 ms từ đầu tới cuối. Mỗi request mới bắt đầu *sau khi* request trước đã kết thúc. Một API nhanh hơn sẽ làm vòng lặp này quay nhanh hơn chứ không dừng nó, và một timeout ở client sẽ không bao giờ kích hoạt.",
            "**\"Đó là StrictMode chạy effect hai lần.\"** Lần setup và cleanup thêm của StrictMode xảy ra một lần cho mỗi lần mount và chỉ ở development. B và D đến từ bản build production và cho thấy hàng nghìn request, không phải hai.",
            "**\"Người học cứ tải lại trang.\"** C cho thấy không có lần render nào của component cha và B cho thấy không có lần điều hướng nào, chỉ có cùng một fetch từ cùng một initiator.",
        ]),
        callout("info", "Linter đã thấy nó trước",
            "eslint-plugin-react-hooks báo pattern này: quy tắc exhaustive-deps của nó cảnh báo rằng object query làm các dependency của effect thay đổi ở mỗi lần render. Dự án đặt quy tắc này ở mức \"warn\", và cảnh báo thì không làm fail bản build CI. Output của lint cũng là bằng chứng: hãy xem nó trước khi bạn mở DevTools."),

        h2("5. Chọn bản sửa"),
        p("Một bản sửa phải dừng được vòng lặp **và** giữ được hành vi mà component tồn tại để làm. Hãy viết các yêu cầu đó ra từ bằng chứng và từ tính năng, trước khi viết code:"),
        bullets([
            "Một request khi `CourseList` mount.",
            "Thêm một request mỗi khi `category` hoặc `page` thật sự thay đổi.",
            "Không có request nào khi component cha render lại `CourseList` với cùng props.",
            "Spinner vẫn hiện trong lúc một request đang bay (in flight).",
        ]),
        p("Giờ hãy thử từng bản sửa ứng viên với danh sách đó, không chỉ với \"vòng lặp dừng\":"),
        bullets([
            "**Một mảng dependency rỗng.** Vòng lặp dừng, nên nó qua được một cái nhìn lướt. Nó trượt yêu cầu thứ hai: chuyển sang trang 2 không bao giờ fetch trang 2.",
            "**Bỏ mảng dependency.** Effect chạy sau mỗi lần render, tức lại là vòng lặp, thậm chí không còn chút vỏ bọc điều kiện nào.",
            "**`useMemo` bọc quanh `query`.** Nó chỉ hoạt động khi danh sách dependency của chính nó đầy đủ; bỏ sót `page` thì đổi trang sẽ ngừng fetch. Nó dời vấn đề đi chứ không loại bỏ vấn đề.",
            "**Một chốt chặn như `if (loading) return;` hoặc một cờ `useRef` bên trong effect.** Nó che triệu chứng và để lại một effect có dependency nói dối về những gì nó đọc.",
            "**Revert bản release.** Một bước khẩn cấp hợp lệ trong lúc bạn chuẩn bị bản sửa thật, và là quyết định đúng nếu bản sửa cần hơn vài phút. Revert, rồi sửa tiến lên kèm một bài kiểm thử.",
        ]),
        p("Bản sửa đáp ứng cả bốn yêu cầu đi theo quy tắc ở bài 3.1: effect nên phụ thuộc vào những giá trị **xác định** request, và những giá trị đó được so sánh theo giá trị. Bạn sẽ thực hiện thay đổi đó trong bài tập bên dưới."),

        challenge("chal_quiz_trf_321"),

        h2("6. Thử thách: một React thu nhỏ trong một file"),
        p("Runner không có trình duyệt và không có React, nên file thử thách mang theo một runtime hook nhỏ khoảng một trăm dòng, tuân theo cùng các quy tắc cho trường hợp này. Bạn không cần đọc hết nó. Những điều quan trọng:"),
        bullets([
            "**Hook được lưu theo thứ tự gọi.** Mỗi lời gọi `useState`, `useEffect` hoặc `useMemo` lấy slot kế tiếp, đó là lý do hook phải được gọi theo cùng một thứ tự ở mọi lần render (và là lý do DevTools gọi tên được chúng là Hook 1, Hook 2...).",
            "**`useEffect(effect, deps)`** so sánh từng dependency với giá trị trước đó bằng `Object.is`, đúng như React. Không có mảng thì nó chạy sau mỗi lần render. Effect chạy sau lần render, và cleanup trước đó chạy trước.",
            "**`setState`** bỏ qua một giá trị bằng giá trị hiện tại theo `Object.is`; nếu không thì nó xếp lịch một lần render lại cho cả lô, trên một microtask, giống cơ chế automatic batching của React.",
            "**Stub của API** trả lời ở microtask kế tiếp với một mảng mới mỗi lần, giống `fetch` cộng `json()`. Sau 20 request trong một bước nó ngừng trả lời, như rate limiter đã làm, nên một vòng lặp không thể chạy mãi.",
            "**Test runner** mount `CourseList` với props đầu tiên, rồi render lại nó với từng object props kế tiếp. Sau mỗi bước nó in ra các request được gửi trong bước đó và những gì màn hình hiển thị trước và sau khi các request xong.",
        ]),
        p("Trước tiên hãy bấm Chạy code với code khởi đầu và xem output của nó: bạn sẽ thấy vòng lặp dưới dạng một số đếm request, cùng loại bằng chứng với panel Network. Sau đó thực hiện thay đổi và chạy lại."),
        challenge("chal_coding_trf_322"),

        h2("7. Cách kiểm chứng bản sửa"),
        p("\"Giờ trang tải được rồi\" không phải là kiểm chứng: code đã đưa lên cũng trông ổn trong vài giây. Hãy kiểm chứng từng yêu cầu bằng một thứ biết đếm:"),
        bullets([
            "**Một bài kiểm thử hồi quy đếm số request.** Mount component với một API giả, render lại với cùng props, rồi với một page mới, và assert số lần gọi sau mỗi bước. Trên code của hôm thứ Sáu nó fail ngay ở assertion đầu tiên; sau bản sửa nó đạt. Nó cũng fail nếu sau này ai đó \"sửa\" vòng lặp bằng một mảng rỗng.",
            "**Panel Network, trên máy local và trên staging.** Lọc theo `courses?`: một hàng lúc tải (cộng thêm request bị hủy của StrictMode ở development), một hàng cho mỗi lần đổi page hoặc category, không hàng nào trong lúc gõ vào các input không liên quan.",
            "**Profiler.** `CourseList` render khi props của nó thay đổi và khi request của chính nó hoàn tất, rồi dừng.",
            "**Production sau khi deploy.** Dashboard API cho thấy `GET /courses` trở về gần tốc độ bình thường và số 429 của route đó về không.",
        ]),
        code("tsx", `
// CourseList.test.tsx (Vitest + React Testing Library)
vi.mock("../api/courses");

test("fetches once per category and page, never on a same-props re-render", async () => {
  vi.mocked(fetchCourses).mockImplementation(async (q) => fakeCatalog(q));

  const { rerender } = render(<CourseList category="react" page={1} />);
  await screen.findByText("React Basics");
  expect(fetchCourses).toHaveBeenCalledTimes(1);

  rerender(<CourseList category="react" page={1} />);
  await screen.findByText("React Basics");
  expect(fetchCourses).toHaveBeenCalledTimes(1);

  rerender(<CourseList category="react" page={2} />);
  await screen.findByText("Testing React");
  expect(fetchCourses).toHaveBeenCalledTimes(2);
});`, "CourseList.test.tsx"),
        p("Cuối cùng, bịt khoảng hở đã để nó lọt lên: đặt `react-hooks/exhaustive-deps` thành `error` trong config ESLint để lần tới cảnh báo ở mục 4 làm fail CI."),

        h2("8. Lỗi thường gặp trong một sự cố vòng lặp render"),
        bullets([
            "**Đổ lỗi cho triệu chứng dễ thấy nhất.** Các mã 429 và spinner là hệ quả của vòng lặp. Cách nhận ra: một bản sửa được đề xuất là nâng rate limit hoặc thêm một lần thử lại. Hãy hỏi cái gì gửi các request đó.",
            "**Sửa vòng lặp bằng cách làm hỏng tính năng.** `[]` dừng các request và cũng dừng luôn việc đổi trang. Cách nhận ra: thử bản sửa với các yêu cầu đã viết ra, không chỉ với \"hết vòng lặp\".",
            "**Tin vào một cái nhìn lướt trong trình duyệt.** Một vòng lặp chờ một response 20 ms trông như một trang bình thường trong chốc lát. Cách nhận ra: đếm request trong panel Network hoặc trong một bài kiểm thử, đừng ước lượng bằng mắt.",
            "**Gạt các request lặp đôi đi, cho là do StrictMode mà không đếm.** StrictMode thêm đúng một lần setup cho mỗi lần mount, chỉ ở development. Cách nhận ra: nhiều hơn hai request, hoặc có bất kỳ request thừa nào ở production, thì không phải StrictMode.",
            "**Để cảnh báo lint mãi là cảnh báo.** exhaustive-deps đã báo chuyện này trước bản release. Cách nhận ra: chạy linter trên diff và đọc các cảnh báo trên những file bạn đã chạm vào.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Một vòng lặp render qua effect là một chu trình: cập nhật state, render, một dependency là object mới, effect, cập nhật state. \"Hook N changed\" của Profiler mà không có lần render nào của component cha cho thấy chu trình nằm bên trong component.",
            "Dùng bằng chứng để loại trừ các cách giải thích: các mã 200 nhanh loại trừ backend chậm, traffic production và hàng nghìn request loại trừ StrictMode.",
            "Một bản sửa phải đáp ứng mọi yêu cầu (mount, thay đổi, render lại với cùng props, loading), và một bài kiểm thử hồi quy đếm số request là bằng chứng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu React: tài liệu tham chiếu useEffect, \"My Effect runs after every re-render\" và \"My Effect keeps re-running in an infinite cycle\" - react.dev/reference/react/useEffect",
            "Tài liệu React: Removing Effect Dependencies - react.dev/learn/removing-effect-dependencies",
            "React Developer Tools: Profiler, \"Why did this render?\"",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết ghi chú nguyên nhân gốc",
            "Viết ghi chú nguyên nhân gốc cho sự cố này như khi bạn đăng nó lên kênh sự cố, tối đa mười dòng: người dùng đã thấy gì, tác động (số request mỗi tab, các mã 429, kéo dài bao lâu), nguyên nhân gốc trong một câu, vì sao lượt review không bắt được, bản sửa, nó được kiểm chứng thế nào, và hai việc tiếp theo giúp ngăn vòng lặp kế tiếp (ví dụ đặt quy tắc exhaustive-deps thành error và bài kiểm thử hồi quy). Mọi nhận định nên chỉ vào một bằng chứng, từ A tới D."),
    ],
});
