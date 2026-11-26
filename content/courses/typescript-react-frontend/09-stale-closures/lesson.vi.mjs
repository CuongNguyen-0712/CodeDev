// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Stale closure: khi effect giữ bộ lọc cũ",
    description:
        "Một trợ lý AI đã thêm cơ chế refresh mỗi 30 giây vào catalog trực tiếp, tắt tiếng cảnh báo lint bằng một comment eslint-disable, và thay đổi được merge. Giờ catalog nhảy về danh mục cũ. Bạn sẽ học vì sao mọi hàm được tạo trong một lần render đều giữ props và state của lần render đó, quy tắc exhaustive-deps bảo vệ điều gì, bốn cách đưa giá trị mới nhất cho một effect (dependency kèm cleanup, functional update, một ref, useEffectEvent), và cách review code React do AI sinh ra để tìm đúng loại lỗi này.",

    scenario: {
        role: "Lập trình viên frontend kiêm người review code, nền tảng học tập CodeDev",
        problem:
            "Người học báo rằng catalog trực tiếp tại https://app.codedev.test \"nhảy ngược lại\": họ đổi danh mục từ React sang Node, thấy các khóa học Node, và tối đa 30 giây sau danh sách lại hiện các khóa học React, trong khi tab Node vẫn đang được chọn. Bộ phận hỗ trợ tìm thấy GET /courses?category=react trong log của https://api.codedev.test từ những tab đang hiện Node. Thay đổi gần đây duy nhất với trang là một cơ chế refresh mỗi 30 giây, được viết cùng một trợ lý lập trình AI và được phê duyệt vì trang trông đúng lúc review.",
    },

    content: [
        h2("1. Sự cố: một lần refresh nhớ về quá khứ"),
        p("Yêu cầu gửi cho trợ lý rất ngắn: \"LiveCatalog hiện các khóa học của danh mục đang chọn. Hãy refresh danh sách mỗi 30 giây để các khóa học do giảng viên xuất bản xuất hiện mà không cần tải lại trang.\" Đây là thay đổi nó tạo ra:"),
        code("tsx", `
// features/catalog/LiveCatalog.tsx
export function LiveCatalog({ filter }: { filter: Category }) {
  const [courses, setCourses] = useState<Course[]>([]);

  useEffect(() => {
    fetchCourses(filter).then(setCourses);
  }, [filter]);

  // Refresh every 30 seconds so newly published courses show up.
  useEffect(() => {
    const id = setInterval(() => {
      fetchCourses(filter).then(setCourses);
    }, 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <CourseCards courses={courses} />;
}`, "LiveCatalog.tsx (as merged)"),
        p("Code có cleanup, có một comment giải thích ý định, và qua được lint. Trong bản preview của pull request, người review mở tab React, chờ một lần refresh, thấy danh sách vẫn đúng, và phê duyệt. Không ai đổi danh mục rồi chờ 30 giây."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Mở catalog cùng DevTools, chọn **Network** và lọc theo `courses?`. Chọn React, rồi Node, rồi chờ. Các hàng kể lại câu chuyện:"),
        code("text", `
Name                        Status  Started     Initiator
courses?category=react      200     0.0 s       LiveCatalog.tsx:6    (mount)
courses?category=node       200     12.4 s      LiveCatalog.tsx:6    (filter changed)
courses?category=react      200     30.0 s      LiveCatalog.tsx:12   (interval)
courses?category=react      200     60.0 s      LiveCatalog.tsx:12   (interval)`, "Network panel: React, switch to Node at 12 s, wait"),
        p("Dòng 6 là effect đầu tiên và nó đi theo bộ lọc. Dòng 12 là interval, và nó vẫn hỏi React ở giây thứ 30 và 60 dù màn hình đang hiện tab Node. Các response của nó ghi đè các khóa học Node: cú \"nhảy ngược lại\". Giờ hãy xóa dòng `eslint-disable` và chạy linter trên file:"),
        code("bash", `
npx eslint src/features/catalog/LiveCatalog.tsx

  14:6  warning  React Hook useEffect has a missing dependency: 'filter'.
                 Either include it or remove the dependency array
                 react-hooks/exhaustive-deps`, "terminal"),
        p("Công cụ đã báo bug từ trước khi merge. Comment đó đã tắt lời báo ấy đi."),

        h2("3. Ý tưởng cốt lõi: mỗi lần render có các giá trị của riêng nó"),
        p("Bên trong một component, props và state là những hằng số bình thường **của một lần render**. Khi `filter` thay đổi, React không cập nhật một biến tên là `filter`; nó gọi lại `LiveCatalog`, và lời gọi mới đó có `filter` của riêng nó. Mọi hàm được tạo trong một lần render - event handler, thân effect, callback bạn truyền cho `setInterval` - đều là một **closure**: nó giữ các biến của lời gọi đã tạo ra nó."),
        code("typescript", `
function makeRefresh(filter: string) {
  return () => console.log("refreshing", filter);   // closes over this call's filter
}

const fromRender1 = makeRefresh("react");
const fromRender2 = makeRefresh("node");

fromRender1();   // refreshing react  - forever, whatever happens later
fromRender2();   // refreshing node`, "closures in plain TypeScript"),
        p("Mỗi lần render của `LiveCatalog` giống như một lời gọi `makeRefresh`. Với `[]`, effect interval chỉ chạy sau lần render đầu tiên, nên `setInterval` nhận callback của lần render 1, thứ đang giữ `filter = \"react\"`. Lần render 2 tạo một callback mới với `\"node\"`, nhưng React không bao giờ chạy lại effect, nên không ai trao callback mới cho một timer. Một **stale closure** là một hàm vẫn tiếp tục chạy sau khi lần render mà nó giữ giá trị không còn là lần render trên màn hình."),
        h3("Vì sao có exhaustive-deps"),
        p("Mảng dependency là thứ duy nhất cho React biết khi nào closure bên trong một effect đã lỗi thời. `react-hooks/exhaustive-deps` đọc thân effect, tìm mọi prop, giá trị state và biến trong scope của render mà nó dùng, và kiểm tra rằng tất cả đều có trong mảng. Khi nó phàn nàn, nó đang nói \"effect này sẽ giữ một giá trị cũ của X\". Có những câu trả lời trung thực cho cảnh báo đó (mục 4), và câu nào cũng thay đổi code. Xóa cảnh báo đi không thay đổi gì ngoài bằng chứng."),
        callout("warning", "Một cảnh báo exhaustive-deps bị tắt tiếng là cờ đỏ khi review",
            "Hãy coi `// eslint-disable-next-line react-hooks/exhaustive-deps` trong một diff như một bài kiểm thử bị vô hiệu hóa: hỏi effect sẽ đọc giá trị nào ở dạng cũ, và chuyện gì xảy ra khi giá trị đó thay đổi. Tài liệu React khuyến nghị coi quy tắc này là một error. Nếu một team vẫn cho phép tắt cảnh báo, chỗ tắt đó phải kèm một comment giải thích vì sao giá trị cũ là vô hại, và người review phải kiểm chứng được nhận định đó."),

        challenge("chal_quiz_trf_331"),

        h2("4. Bốn cách sửa trung thực, và khi nào mỗi cách phù hợp"),
        p("Các ví dụ dùng một component khác, panel bảng xếp hạng của một trang khóa học, thứ poll `GET /courses/:id/leaderboard` mỗi 15 giây và có cùng bug đó. Hãy chọn cách sửa bằng cách hỏi callback thật sự cần gì."),
        h3("Cách 1: liệt kê dependency và để cleanup thay timer"),
        p("Cách sửa đơn giản nhất và là mặc định. Effect đọc `courseId`, nên nó liệt kê `courseId`. Khi giá trị này thay đổi, React chạy cleanup (xóa interval cũ) rồi chạy effect (khởi động một interval mới có callback giữ id mới):"),
        code("tsx", `
useEffect(() => {
  let active = true;
  const refresh = () => fetchLeaderboard(courseId).then((rows) => { if (active) setRows(rows); });
  const id = setInterval(refresh, 15_000);
  return () => {
    active = false;            // a response for the old course arrives late: ignore it
    clearInterval(id);         // exactly one interval at a time
  };
}, [courseId]);`, "dependency + cleanup"),
        p("Cái giá: chu kỳ 15 giây bắt đầu lại khi `courseId` thay đổi. Với một lần refresh thì đó thường đằng nào cũng là điều bạn muốn. Không có cleanup, mỗi thay đổi sẽ thêm một interval nữa, mỗi cái giữ một id khác nhau: nhiều request hơn, và vẫn còn vài request cho khóa học cũ."),
        h3("Cách 2: functional update, khi callback chỉ cần state trước đó"),
        p("Một số callback đọc state chỉ để tính state kế tiếp. Khi đó dạng updater loại bỏ lần đọc ấy, và `[]` trở nên trung thực vì callback không dùng giá trị nào của render cả:"),
        code("tsx", `
// "Updated 45 s ago": ticks every second, needs only the previous count
useEffect(() => {
  const id = setInterval(() => setSecondsAgo((s) => s + 1), 1000);
  return () => clearInterval(id);
}, []);`, "functional update"),
        p("Nó chỉ giúp được với **state bạn đang cập nhật**. Nó không làm được gì cho một prop hay một giá trị state khác mà callback đọc, chẳng hạn id khóa học hoặc bộ lọc nó gửi tới API."),
        h3("Cách 3: một ref giữ giá trị mới nhất"),
        p("Khi khởi động lại effect là đắt hoặc sai - một WebSocket bạn không muốn kết nối lại, một timer phải giữ nguyên pha của nó - hãy giữ subscription và để callback đọc giá trị mới nhất qua một ref. Ref phải được **cập nhật sau mọi lần render** mà giá trị thay đổi; một ref chỉ được gán một lần thì cũng chỉ là một bản sao cũ khác:"),
        code("tsx", `
const latestCourseId = useRef(courseId);
useEffect(() => {
  latestCourseId.current = courseId;          // keep it current after each commit
}, [courseId]);

useEffect(() => {
  const id = setInterval(() => {
    fetchLeaderboard(latestCourseId.current).then(setRows);
  }, 15_000);
  return () => clearInterval(id);
}, []);`, "latest value in a ref"),
        p("Hãy cập nhật ref trong một effect, không phải trong lúc render: React kỳ vọng việc render là thuần, và một ref được ghi trong một lần render về sau bị bỏ đi sẽ giữ một giá trị chưa từng lên tới màn hình."),
        h3("Cách 4: useEffectEvent (kiểm tra phiên bản React của bạn)"),
        p("React thêm `useEffectEvent` cho đúng sự tách bạch này: *subscription* phụ thuộc vào một số giá trị, còn *code chạy ở mỗi tick* thì phải luôn thấy props và state mới nhất. Đây là một API mới hơn: nó được phát hành ở dạng stable trong React 19.2 sau một thời gian dài là API thử nghiệm, nên hãy kiểm tra phiên bản React của dự án, và phiên bản eslint-plugin-react-hooks hiểu được nó, trước khi dùng."),
        code("tsx", `
const onTick = useEffectEvent(() => {
  fetchLeaderboard(courseId).then(setRows);   // always the latest courseId
});

useEffect(() => {
  const id = setInterval(() => onTick(), 15_000);
  return () => clearInterval(id);
}, []);                                         // onTick is not a dependency`, "useEffectEvent (React 19.2+)"),
        p("Chỉ gọi một Effect Event từ bên trong effect; đừng truyền nó cho component khác hoặc gọi nó trong lúc render. Khi không rơi vào trường hợp đặc biệt nào, hãy ưu tiên Cách 1: nó dễ đọc nhất và dễ kiểm thử nhất."),

        h2("5. Review code React do AI sinh ra"),
        p("Các trợ lý lập trình rất nhanh trong việc tạo ra một effect trông hoàn chỉnh. Chúng cũng giỏi làm một cảnh báo biến mất, điều không giống với việc trả lời cảnh báo đó, và code sinh ra thường được review bằng cách nhìn nó chạy một lần. Bạn mới là người phải chứng minh nó chạy đúng. Hãy đọc mọi effect được sinh ra với danh sách này:"),
        numbered([
            "**Tìm `eslint-disable` trong diff.** Mỗi chỗ tắt `react-hooks/exhaustive-deps` nhận câu hỏi: giá trị nào bị cũ, và chuyện gì xảy ra khi nó thay đổi? `git diff main -- '*.tsx' | grep -n \"eslint-disable\"` tìm ra chúng trong vài giây.",
            "**Đọc mọi `[]` đối chiếu với thân effect.** Nếu thân dùng một prop, state hoặc một hàm của component, mảng rỗng là một lời khẳng định rằng giá trị đó không bao giờ thay đổi. Có đúng vậy không?",
            "**Ghép mỗi setup với một cleanup.** `setInterval`, `setTimeout`, `addEventListener`, `subscribe`, `new WebSocket` và `fetch` đều cần phần hoàn tác của mình trong hàm được trả về. Cleanup bị thiếu lộ ra thành các request bị nhân đôi trong StrictMode.",
            "**Kiểm tra ref được ghi ở nơi giá trị thay đổi.** Một `useRef(prop)` không bao giờ được gán lại sẽ giữ giá trị đầu tiên mãi mãi.",
            "**Đòi bài kiểm thử mà lẽ ra đã fail.** Với bug này: đổi danh mục, đẩy một đồng hồ giả tới 30 giây, assert danh mục nào đã được request. Nếu thay đổi đến mà không kèm bài kiểm thử, hãy viết bài kiểm thử đó trước khi phê duyệt.",
        ]),
        p("Bạn sẽ tự review code của trợ lý trong thử thách. File chứa cùng runtime hook nhỏ như ở bài 3.2, cộng thêm một đồng hồ giả (`timers.setInterval`, `timers.clearInterval`) để 30 giây trôi qua tức thì. Test runner mount `LiveCatalog`, đổi `filter` của nó, đẩy đồng hồ tới và unmount nó, rồi in ra các request sau mỗi bước. Các ca kiểm thử công khai đạt trên code của trợ lý, giống lượt kiểm tra nhanh của người review; các ca ẩn thì đổi danh mục trước khi timer chạy."),
        challenge("chal_coding_trf_332"),

        h2("6. Cách kiểm chứng bản sửa"),
        bullets([
            "**Một bài kiểm thử với timer giả.** Nó điều khiển thời gian, nên nó làm được điều người review đã không làm: đổi danh mục, rồi chờ.",
            "**Panel Network.** React, rồi Node, rồi chờ 60 giây: mọi hàng interval phải ghi `category=node`, và chỉ một hàng interval cho mỗi 30 giây (hai hàng nghĩa là có một interval không có cleanup).",
            "**Lint ở mức error.** Đặt `react-hooks/exhaustive-deps` thành `error` trong CI, để một lần tắt cảnh báo là một quyết định nhìn thấy được và review được thay vì một quyết định lặng lẽ.",
        ]),
        code("tsx", `
// LiveCatalog.test.tsx (Vitest + React Testing Library)
vi.mock("../api/courses");

test("the refresh asks for the category on screen, and stops after unmount", async () => {
  vi.useFakeTimers();
  vi.mocked(fetchCourses).mockResolvedValue([]);

  const { rerender, unmount } = render(<LiveCatalog filter="react" />);
  rerender(<LiveCatalog filter="node" />);
  vi.mocked(fetchCourses).mockClear();

  await vi.advanceTimersByTimeAsync(30_000);
  expect(fetchCourses).toHaveBeenCalledTimes(1);
  expect(fetchCourses).toHaveBeenLastCalledWith("node");

  unmount();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetchCourses).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});`, "LiveCatalog.test.tsx"),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Tắt tiếng exhaustive-deps thay vì trả lời nó.** Cách nhận ra: một comment `eslint-disable` phía trên một mảng dependency, thường nằm cạnh một `[]` rỗng.",
            "**Thêm dependency nhưng quên cleanup.** Mỗi lần giá trị thay đổi lại khởi động thêm một interval. Cách nhận ra: số request mỗi 30 giây tăng lên sau mỗi lần đổi danh mục.",
            "**Dùng functional update để sửa một prop cũ.** `setCourses((prev) => ...)` cho bạn các khóa học mới nhất, không phải bộ lọc mới nhất. Cách nhận ra: giá trị cũ là một prop hoặc một state khác, không phải state đang được set.",
            "**Một ref được tạo ra rồi không bao giờ cập nhật.** `useRef(filter)` chụp lại bộ lọc đầu tiên y như `[]` đã làm. Cách nhận ra: không có phép gán nào cho `.current` sau lần render đầu tiên.",
            "**Chỉ kiểm thử đường suôn sẻ về mặt thời gian.** Bug này cần một thay đổi rồi tới một khoảng chờ. Cách nhận ra: các bài kiểm thử và lượt kiểm tra tay không bao giờ đổi một giá trị trước khi timer chạy.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một hàm được tạo trong một lần render giữ props và state của lần render đó. Một effect có quá ít dependency giữ callback của nó từ một lần render cũ: một stale closure.",
            "exhaustive-deps là phép kiểm tra rằng closure và mảng dependency khớp nhau. Một chỗ tắt cảnh báo là cờ đỏ khi review; các cách sửa trung thực là dependency kèm cleanup, functional update, một ref luôn được cập nhật, hoặc useEffectEvent trên React 19.2+.",
            "Hãy review các effect được sinh ra để tìm `eslint-disable`, mảng rỗng, cleanup bị thiếu và ref không bao giờ cập nhật, và chứng minh bản sửa bằng một bài kiểm thử dùng timer giả, đổi một giá trị rồi chờ.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu React: Removing Effect Dependencies (đừng tắt linter) - react.dev/learn/removing-effect-dependencies",
            "Tài liệu React: Separating Events from Effects (useEffectEvent) - react.dev/learn/separating-events-from-effects",
            "Tài liệu React: tài liệu tham chiếu useEffect - react.dev/reference/react/useEffect",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Tìm trong codebase của bạn các comment eslint-disable cho react-hooks/exhaustive-deps. Với mỗi cái, viết ra effect đọc giá trị nào ở dạng cũ và người dùng sẽ thấy gì khi giá trị đó thay đổi, rồi chọn một trong bốn cách sửa và viết bài kiểm thử dùng timer giả hoặc render lại để chứng minh nó. Lần tới khi bạn nhờ một trợ lý AI viết một effect, hãy yêu cầu nó viết bài kiểm thử đó trong cùng prompt và review cả hai cùng nhau."),
    ],
});
