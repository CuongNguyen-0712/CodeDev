// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách dependency của useEffect hoạt động, và khi nào bạn không cần effect",
    description:
        "Gõ vào ô tìm kiếm của catalog làm gửi đi một request stats ở mỗi lần gõ phím, và số khóa học hiện con số cũ trong một frame sau mỗi lần đổi bộ lọc. Bạn sẽ học effect dùng để làm gì (đồng bộ với một thứ nằm ngoài React), cách React so sánh dependency bằng Object.is, vì sao object, mảng và hàm được tạo trong lúc render lần nào cũng là cái mới, cách phụ thuộc vào giá trị nguyên thủy hoặc dựng object bên trong effect, khi nào useMemo và useCallback là phương án cuối cùng hợp lý, cleanup và lần mount thêm của StrictMode ở môi trường development hoạt động thế nào, và code nào hoàn toàn không cần effect.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học tập CodeDev",
        problem:
            "Một ticket hỗ trợ về catalog của CodeDev tại https://app.codedev.test: \"Khi tôi gõ vào ô tìm kiếm, panel Levels bên trái nháy ở mỗi phím, và sau khi tôi đổi bộ lọc trình độ thì header hiện số khóa học cũ trong chốc lát.\" Dashboard API của https://api.codedev.test cũng xác nhận: GET /courses/stats đã tăng từ khoảng 2 request mỗi lượt vào catalog lên khoảng 14 kể từ khi có ô tìm kiếm, dù stats hoàn toàn không phụ thuộc vào nội dung tìm kiếm.",
    },

    content: [
        h2("1. Sự cố: một panel stats refetch ở mỗi lần gõ phím"),
        p("Trang catalog có ba phần: một ô tìm kiếm, một panel **Levels** cho biết mỗi trình độ có bao nhiêu khóa học trong danh mục đang chọn, và lưới khóa học với một header kiểu như \"12 courses\" (12 khóa học). Sprint trước ô tìm kiếm được thêm vào. Từ đó có ticket ở trên, và đoạn code này, thứ trông vô hại lúc review:"),
        code("tsx", `
// features/catalog/CatalogPage.tsx
function CatalogPage({ courses }: { courses: Course[] }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<Category>("react");
  const [level, setLevel] = useState<Level | "all">("all");

  return (
    <>
      <SearchBox value={search} onChange={setSearch} />
      <CategoryTabs value={category} onChange={setCategory} />
      <LevelFilter value={level} onChange={setLevel} />
      <CatalogStats filters={{ category, level }} />
      <CourseGrid courses={courses} category={category} level={level} search={search} />
    </>
  );
}

// features/catalog/CatalogStats.tsx
function CatalogStats({ filters }: { filters: StatsFilters }) {
  const [stats, setStats] = useState<LevelStats | null>(null);

  useEffect(() => {
    fetchStats(filters).then(setStats);
  }, [filters]);

  return stats ? <LevelsPanel stats={stats} /> : <Skeleton />;
}

// features/catalog/CourseGrid.tsx
function CourseGrid({ courses, category, level, search }: GridProps) {
  const [visible, setVisible] = useState<Course[]>([]);

  useEffect(() => {
    setVisible(filterCourses(courses, { category, level, search }));
  }, [courses, category, level, search]);

  return <CourseCards title={\`\${visible.length} courses\`} courses={visible} />;
}`, "catalog (as shipped)"),
        p("Cả hai component đều dùng effect, và cả hai effect đều sai theo những cách khác nhau. `CatalogStats` chạy effect của nó thường xuyên hơn nhiều so với mức dữ liệu của nó thay đổi. `CourseGrid` chạy một effect mà nó chưa bao giờ cần. Để sửa cái nào bạn cũng cần một mô hình chính xác về việc khi nào React chạy một effect."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Mở catalog cùng DevTools, chọn tab **Network** và gõ `stats` vào ô lọc. Gõ từ `hooks` vào ô tìm kiếm: năm lần gõ phím, năm hàng `GET /courses/stats?category=react&level=all`, tất cả cùng URL và cùng response body. Stats không hề thay đổi; chỉ có nội dung tìm kiếm thay đổi."),
        code("text", `
Name                                   Status  Time   Initiator
stats?category=react&level=all         200     31 ms  CatalogStats.tsx:6
stats?category=react&level=all         200     29 ms  CatalogStats.tsx:6
stats?category=react&level=all         200     34 ms  CatalogStats.tsx:6
stats?category=react&level=all         200     30 ms  CatalogStats.tsx:6
stats?category=react&level=all         200     28 ms  CatalogStats.tsx:6`, "Network panel, after typing \"hooks\""),
        p("Sau đó mở React DevTools, chọn tab **Profiler**, bật \"Record why each component rendered while profiling\" trong phần cài đặt của nó, ghi lại, và gõ một chữ cái. Chọn `CatalogStats` trong flame graph: lý do là **Props changed: (filters)**. Component cha render vì `search` thay đổi, và nó truyền một prop `filters` mà React coi là khác. Chọn `CourseGrid` sau khi đổi trình độ: có hai commit cho một lần bấm, commit thứ hai có **Hook 1 changed**, chính là `setVisible` chạy bên trong effect."),

        h2("3. Effect dùng để làm gì"),
        p("Effect là code **đồng bộ component của bạn với một thứ nằm ngoài React**: một request mạng, một timer, một API của trình duyệt như `document.title`, một WebSocket, một widget của bên thứ ba. React render, commit kết quả lên màn hình, rồi mới chạy các effect của bạn. Bản thân việc render phải thuần: với cùng props và state, trả về cùng JSX, không request và không subscription."),
        p("Định nghĩa đó cho bạn câu hỏi đầu tiên với mọi effect khi review code: **effect này đồng bộ với hệ thống bên ngoài nào?** `CatalogStats` có câu trả lời tốt: endpoint stats. `CourseGrid` không có: nó đọc props và ghi state, tất cả nằm trong React. Đó là dấu hiệu đầu tiên cho thấy không cần effect (mục 6)."),

        h3("Cách React quyết định chạy lại một effect"),
        p("Sau mỗi lần render, React so sánh từng giá trị trong mảng dependency với giá trị ở cùng vị trí của lần render trước, bằng `Object.is`. Nếu có **bất kỳ** giá trị nào khác, React chạy cleanup của effect trước rồi chạy lại effect. Nếu tất cả giống nhau, nó bỏ qua effect."),
        bullets([
            "**Không có mảng**: `useEffect(fn)` chạy sau mỗi lần render.",
            "**Mảng rỗng**: `useEffect(fn, [])` chạy sau lần render đầu tiên (lúc mount) và cleanup của nó chạy lúc unmount.",
            "**Có giá trị**: `useEffect(fn, [a, b])` chạy lúc mount và sau mỗi lần render mà `a` hoặc `b` không bằng giá trị trước đó theo `Object.is`.",
        ]),
        p("`Object.is` hoạt động như `===` với hai ngoại lệ nhỏ (`NaN` bằng `NaN`, và `+0` không bằng `-0`). Với chuỗi, số và boolean nó so sánh giá trị: `\"react\"` của lần render này bằng `\"react\"` của lần trước. Với object, mảng và hàm nó so sánh **identity** (danh tính): hai object có nội dung giống hệt nhau vẫn là hai object khác nhau."),
        code("typescript", `
Object.is("react", "react");                                         // true
Object.is(1, 1);                                                     // true
Object.is({ category: "react" }, { category: "react" });            // false: two objects
Object.is(["react"], ["react"]);                                     // false: two arrays
Object.is(() => {}, () => {});                                       // false: two functions

const filters = { category: "react" };
Object.is(filters, filters);                                         // true: the same object`, "Object.is in the console"),
        p("Giờ hãy nhìn lại `CatalogPage`. `filters={{ category, level }}` là một object literal viết trong thân render. Mỗi lần `CatalogPage` render - tức mỗi lần gõ phím, vì `search` là state của nó - dòng đó tạo ra một object **mới**. `CatalogStats` nhận nó, React so sánh bằng `Object.is`, thấy khác, và chạy fetch. Điều tương tự đúng với một mảng (`[category, level]`), một hàm inline (`() => load(category)`) hay bất kỳ giá trị nào được tính bằng `{ ...spread }`, `.map` hoặc `.filter` trong lúc render."),
        callout("info", "Dependency không phải là thứ bạn chọn",
            "Mảng dependency không phải danh sách \"những lúc tôi muốn effect chạy\". Nó phải liệt kê mọi giá trị reactive mà effect đọc: props, state, và bất cứ thứ gì được tính từ chúng trong thân component. Quy tắc `exhaustive-deps` của eslint-plugin-react-hooks kiểm tra điều này, và bài 3.3 cho thấy chuyện gì xảy ra khi nó bị tắt tiếng. Để đổi thời điểm effect chạy, hãy đổi code để nó đọc những giá trị khác, đừng đổi mảng."),

        h2("4. Sửa dependency: giá trị nguyên thủy trước"),
        p("Cách sửa đơn giản nhất là cho effect phụ thuộc vào những giá trị được so sánh theo giá trị. Truyền các giá trị nguyên thủy thay cho một object, và dựng object **bên trong** effect, nơi nó chỉ được tạo khi effect thật sự chạy:"),
        code("tsx", `
// features/catalog/CatalogStats.tsx
type StatsProps = { category: Category; level: Level | "all" };

function CatalogStats({ category, level }: StatsProps) {
  const [stats, setStats] = useState<LevelStats | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const filters: StatsFilters = { category, level };      // created only when the effect runs
    fetchStats(filters, controller.signal)
      .then(setStats)
      .catch((error) => {
        if (error.name !== "AbortError") throw error;
      });
    return () => controller.abort();                         // cleanup: cancel the previous request
  }, [category, level]);                                     // strings: compared by value

  return stats ? <LevelsPanel stats={stats} /> : <Skeleton />;
}

// in CatalogPage
<CatalogStats category={category} level={level} />`, "CatalogStats.tsx (fixed)"),
        p("Gõ vào ô tìm kiếm vẫn làm `CatalogPage` và `CatalogStats` render, và render thì rẻ. Điều đã thay đổi là `\"react\"` bằng `\"react\"`, nên effect được bỏ qua. Chỉ khi danh mục hoặc trình độ thật sự thay đổi thì một request mới được gửi."),
        p("Cách làm này cũng dùng được cho hàm. Nếu một effect gọi một helper được định nghĩa trong thân component, hãy chuyển helper vào trong effect, hoặc ra hẳn ngoài component khi nó không dùng props hay state nào:"),
        code("tsx", `
// Before: buildUrl is a new function every render, so [buildUrl] changes every render
const buildUrl = () => \`/courses/stats?category=\${category}&level=\${level}\`;
useEffect(() => { load(buildUrl()); }, [buildUrl]);

// After: the effect only reads strings
useEffect(() => {
  const url = \`/courses/stats?category=\${category}&level=\${level}\`;
  load(url);
}, [category, level]);`, "functions as dependencies"),

        h3("useMemo và useCallback: phương án cuối cùng"),
        p("Đôi khi bạn không thể truyền giá trị nguyên thủy: object đến từ một hook không phải của bạn, hoặc quá nhiều field sẽ làm props trở nên lủng củng. Khi đó `useMemo` (cho object hoặc mảng) hay `useCallback` (cho hàm) giữ nguyên identity giữa các lần render cho tới khi một trong các dependency của chính nó thay đổi:"),
        code("tsx", `
const filters = useMemo(() => ({ category, level }), [category, level]);
<CatalogStats filters={filters} />`, "keeping one object identity"),
        p("Hãy ưu tiên cách sửa bằng giá trị nguyên thủy khi có thể, vì ba lý do. Memoize đẩy đúng vấn đề dependency đó lên một tầng: quên một field trong mảng của `useMemo` và bạn nhận một object cũ (stale), tệ hơn một request thừa. Mọi component ở giữa cũng phải truyền object đi mà không tạo lại nó. Và tài liệu React mô tả `useMemo` là một tối ưu hiệu năng: code vẫn phải đúng nếu một giá trị đã cache bị tính lại."),
        callout("tip", "Dữ liệu server với TanStack Query",
            "Chương 4 thay các effect fetch viết tay bằng TanStack Query. Ở đó query key được hash theo giá trị, nên `queryKey: [\"stats\", { category, level }]` với một object mới ở mỗi lần render là ổn. Quy tắc trong bài này áp dụng cho mảng dependency của useEffect, useMemo và useCallback, những thứ so sánh bằng Object.is."),

        challenge("chal_quiz_trf_311"),

        h2("5. Cleanup, và vì sao môi trường development chạy effect của bạn hai lần"),
        p("Một effect khởi động thứ gì thì phải dừng thứ đó. React gọi hàm bạn trả về từ effect **trước lần chạy kế tiếp** của effect đó và **khi component unmount**. Với request stats, cleanup abort request cũ, nên một câu trả lời chậm cho `level=all` không bao giờ ghi đè được một câu trả lời mới hơn cho `level=beginner` (một response về sai thứ tự). Timer được xóa, subscription được đóng, listener được gỡ: setup làm gì, cleanup hoàn tác cái đó."),
        p("Ở môi trường development, `<StrictMode>` cố ý làm điều này lộ ra. Ngay sau lần mount đầu tiên nó chạy **cleanup rồi setup thêm một lần nữa** cho effect của bạn, như thể component bị unmount rồi mount lại. Trong panel Network bạn thấy request stats đầu tiên bị hủy (hoặc hai request giống hệt nhau nếu không có cleanup), rồi tới một request hoàn tất."),
        bullets([
            "Nó **chỉ xảy ra ở development** và chỉ một lần, lúc mount. Bản build production không làm vậy.",
            "Nó tồn tại để tìm những effect không đối xứng: một subscription không có unsubscribe, một interval không có clearInterval, một request mà câu trả lời muộn vẫn được áp dụng. Nếu setup, cleanup, setup hoạt động giống như chỉ có setup, effect đó đúng.",
            "Đừng \"sửa\" nó bằng một cờ `useRef` để bỏ qua lần chạy thứ hai. Làm vậy che mất cleanup còn thiếu, và bug quay lại ở production khi người dùng rời trang rồi quay lại, hoặc khi dependency thay đổi.",
        ]),

        h2("6. Khi nào bạn không cần effect"),
        p("Nhiều effect trong code thật không đồng bộ với thứ gì ngoài React cả. Chúng làm component render hai lần và hiện một frame cũ ở giữa. Hai trường hợp bao phủ phần lớn số đó."),
        h3("Dữ liệu bạn tính được từ props và state"),
        p("`CourseGrid` sao chép một danh sách đã lọc vào state sau mỗi thay đổi. Hãy đọc trình tự sau một lần đổi trình độ: React render `CourseGrid` với `level` mới nhưng `visible` cũ, commit kết quả đó (header giữ số đếm cũ, và trình duyệt có thể paint nó), chạy effect, effect gọi `setVisible`, rồi render lại. Đó là cú nháy trong ticket, và là commit thứ hai trong Profiler. Ngay cả khi frame cũ không được paint, mỗi thay đổi vẫn tốn hai lần render. Thay vào đó hãy tính giá trị trong lúc render (bài 2.2 nói kỹ về derived state):"),
        code("tsx", `
function CourseGrid({ courses, category, level, search }: GridProps) {
  const visible = filterCourses(courses, { category, level, search });   // derived, never stale
  return <CourseCards title={\`\${visible.length} courses\`} courses={visible} />;
}`, "CourseGrid.tsx (fixed)"),
        p("Nếu `filterCourses` chậm ở mức đo được - hãy kiểm tra bằng Profiler, đừng đoán - hãy bọc nó trong `useMemo(() => filterCourses(...), [courses, category, level, search])`. Như vậy nó vẫn được tính trong lúc render, không có commit thừa."),
        h3("Việc do một hành động của người dùng gây ra"),
        p("Trường hợp phổ biến còn lại: một effect theo dõi một cờ state để làm việc người dùng yêu cầu."),
        code("tsx", `
// Before: the click only sets a flag, an effect does the work
const [enrolling, setEnrolling] = useState(false);
useEffect(() => {
  if (enrolling) enroll(course.id).then(() => showToast("Enrolled"));
}, [enrolling, course.id]);
<button onClick={() => setEnrolling(true)}>Enroll</button>

// After: the work belongs to the event
async function handleEnroll() {
  await enroll(course.id);
  showToast("Enrolled");
}
<button onClick={handleEnroll}>Enroll</button>`, "event handler instead of an effect"),
        p("Phép thử là lý do khiến code chạy. Nếu nó chạy **vì component đang ở trên màn hình** (hiện stats cho danh mục đang chọn), nó là một effect. Nếu nó chạy **vì người dùng đã làm gì đó** (bấm Enroll, tức Đăng ký học; submit một form), nó thuộc về event handler. Phiên bản dùng effect còn chạy sai khi `course.id` thay đổi trong lúc `enrolling` vẫn là `true`: nó đăng ký học luôn cả khóa kế tiếp."),

        h2("7. Cách kiểm chứng"),
        bullets([
            "**Panel Network.** Lọc theo endpoint, gõ vào ô tìm kiếm: không có request stats nào. Đổi trình độ: đúng một request. Ở development, hãy chờ đợi một request bị hủy cộng một request hoàn tất lúc mount do StrictMode.",
            "**Profiler của React DevTools** với \"Record why each component rendered\" được bật. Một component render hai lần cho mỗi thay đổi, có \"Hook N changed\" ở commit thứ hai, thường có một bản sao state được ghi trong effect.",
            "**Một unit test** render component, render lại nó với cùng props, và đếm số lần gọi tới một API đã mock. Nó fail ngay khi ai đó lại truyền một object literal:",
        ]),
        code("tsx", `
// CatalogStats.test.tsx (Vitest + React Testing Library)
vi.mock("../api/stats");

test("re-rendering with the same category and level does not refetch", async () => {
  vi.mocked(fetchStats).mockResolvedValue({ beginner: 4, intermediate: 2, advanced: 1 });

  const { rerender } = render(<CatalogStats category="react" level="all" />);
  rerender(<CatalogStats category="react" level="all" />);
  await screen.findByText("4 beginner");

  expect(fetchStats).toHaveBeenCalledTimes(1);

  rerender(<CatalogStats category="react" level="beginner" />);
  await waitFor(() => expect(fetchStats).toHaveBeenCalledTimes(2));
});`, "CatalogStats.test.tsx"),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Một object, mảng hoặc hàm literal trong mảng dependency, hoặc được truyền làm prop rồi rốt cuộc nằm trong một mảng như vậy.** Cách nhận ra: effect chạy khi những state không liên quan thay đổi; Profiler hiện \"Props changed\" với các giá trị trông giống hệt nhau.",
            "**Bỏ một dependency hoặc dùng `[]` để chặn các lần chạy thừa.** Khi đó effect đọc giá trị từ một lần render cũ và không bao giờ thấy giá trị mới. Cách nhận ra: một comment `eslint-disable` phía trên mảng, hoặc một danh sách ngừng cập nhật sau khi đổi bộ lọc (bài 3.3).",
            "**Bọc mọi thứ trong useMemo và useCallback.** Nó che mất câu hỏi thật (effect có cần giá trị này không?) và chỉ một dependency thiếu trong memo là có dữ liệu cũ. Cách nhận ra: các hook memo có mục đích duy nhất là nuôi một mảng dependency vốn có thể nhận giá trị nguyên thủy.",
            "**State sao chép props hoặc giá trị tính được thông qua một effect.** Cách nhận ra: `useEffect(() => setX(f(props)), [props])`, hai commit cho mỗi thay đổi, một frame cũ ở giữa.",
            "**Không có cleanup cho một request, timer hoặc subscription.** Cách nhận ra: StrictMode hiện hai request hoàn tất lúc mount, hoặc một response chậm ghi đè response mới hơn khi bạn đổi bộ lọc nhanh.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Effect đồng bộ với một thứ nằm ngoài React. React chạy nó sau một lần render khi có dependency nào không bằng giá trị trước đó theo `Object.is`, và chạy cleanup của nó trước lần chạy kế tiếp và lúc unmount.",
            "Object, mảng và hàm được tạo trong lúc render lần nào cũng là cái mới. Hãy phụ thuộc vào giá trị nguyên thủy và dựng object bên trong effect; chỉ dùng `useMemo` hoặc `useCallback` khi bạn không làm được vậy.",
            "Dữ liệu tính được thuộc về render còn hành động của người dùng thuộc về event handler. Lần mount thêm của StrictMode ở development là một phép kiểm tra cleanup của bạn, không phải một bug cần dập đi.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu React: tài liệu tham chiếu useEffect (dependency, cleanup, StrictMode) - react.dev/reference/react/useEffect",
            "Tài liệu React: You Might Not Need an Effect - react.dev/learn/you-might-not-need-an-effect",
            "MDN Web Docs: Object.is()",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Tìm các lời gọi useEffect trong dự án React của chính bạn. Với mỗi cái, viết ra bằng một cụm từ hệ thống bên ngoài mà nó đồng bộ. Effect nào không có câu trả lời là ứng viên để chuyển thành dữ liệu suy ra hoặc một event handler. Với phần còn lại, kiểm tra rằng mọi dependency là một giá trị nguyên thủy hoặc một giá trị có identity ổn định, và rằng effect có cleanup nếu nó khởi động thứ gì đó."),
    ],
});
