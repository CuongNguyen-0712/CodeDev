// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Derived state: tính ra, đừng sao chép",
    description:
        "Catalog cứ hiện kết quả của hôm qua sau khi danh sách khóa học được tải lại, và panel chi tiết giữ title cũ của một khóa học sau khi giảng viên đổi tên nó. Cả hai bug đều là bản sao: một danh sách đã lọc và một khóa học được chọn, lưu trong state ngay cạnh dữ liệu gốc của chúng. Bạn sẽ học cách tính các giá trị suy ra trong lúc render, lưu id thay vì object, chỉ dùng useMemo sau khi đã đo, nâng state lên chủ sở hữu chung gần nhất và đặt lại state bằng một key.",

    scenario: {
        role: "Lập trình viên frontend, catalog khóa học của CodeDev",
        problem:
            "Hai ticket trong cùng một ngày. Ticket #4188, từ một giảng viên: \"Tôi đã xuất bản 'SQL Window Functions' một giờ trước. Nó hiện trong tìm kiếm trên điện thoại của tôi nhưng không hiện trên laptop, kể cả sau khi danh sách đã được làm mới.\" Ticket #4191, từ team nội dung: \"Tôi đã đổi tên 'React Hooks 101' thành 'React Hooks in Depth'. Thẻ trong lưới hiện title mới, panel chi tiết ngay cạnh vẫn hiện title cũ.\" Trong cả hai trường hợp, tab Network cho thấy dữ liệu mới về từ https://api.codedev.test/courses. Dữ liệu đã tới component; màn hình đã không dùng nó.",
    },

    content: [
        h2("1. Sự cố: hai bản sao đã ngừng lắng nghe"),
        p("Đây là component kết quả của catalog đúng như khi được đưa lên production. Nó nhận các khóa học (từ cache server) và bộ lọc hiện tại qua props, và giữ hai phần state của riêng nó:"),
        code("tsx", `
// features/catalog/CourseResults.tsx - the version that shipped
type Props = { courses: Course[]; filter: CatalogFilter };

export function CourseResults({ courses, filter }: Props) {
  const [visible, setVisible] = useState(filterCourses(courses, filter));
  const [selected, setSelected] = useState<Course | null>(null);

  return (
    <div className="results">
      <CourseGrid courses={visible} onSelect={(course) => setSelected(course)} />
      {selected && <CourseDetails course={selected} />}
    </div>
  );
}`, "CourseResults.tsx"),
        p("Cả hai biến state đều là **bản sao**. `visible` là bản sao của một thứ bạn tính ra được từ `courses` và `filter`. `selected` là bản sao của một object trong `courses`. Một bản sao đúng tại thời điểm nó được tạo, rồi sau đó phải được giữ đồng bộ bằng tay mãi mãi. Không ai viết đoạn code đồng bộ đó, nên cả hai bản sao giữ nguyên giá trị từ lúc chúng được tạo."),
        p("Tham số của `useState` là một giá trị **khởi tạo**. React dùng nó ở lần render đầu tiên và bỏ qua nó ở mọi lần render sau đó. `filterCourses(courses, filter)` vẫn chạy ở mọi lần render (nó là một lời gọi hàm bình thường), nhưng kết quả của nó bị vứt đi."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Mở https://app.codedev.test/courses với React DevTools. Ở một tab khác, với vai trò giảng viên, xuất bản một khóa học; rồi quay lại để danh sách khóa học refetch (TanStack Query mặc định refetch khi cửa sổ lấy lại focus)."),
        numbered([
            "**Tab Network:** `GET https://api.codedev.test/courses?category=sql` trả về 20 phần tử, gồm cả \"SQL Window Functions\".",
            "**Tab Components, chọn CourseResults:** dưới **props**, `courses` có 20 mục. Dưới **hooks**, `State` đầu tiên (tức là `visible`) vẫn có 19.",
            "Đổi bộ lọc rồi đổi lại. Khóa học mới hiện ra - nhưng chỉ vì người dùng đã gõ, và chỉ cho tới lần refetch tiếp theo.",
        ]),
        p("Lần đổi tên cũng là câu chuyện đó. Bấm một thẻ, đổi tên khóa học trong trang admin, quay lại: `props.courses` chứa `{ id: \"c_12\", title: \"React Hooks in Depth\" }`, trong khi `State` thứ hai giữ một object riêng `{ id: \"c_12\", title: \"React Hooks 101\" }`. Hai object cho một khóa học, và panel render cái cũ."),
        callout("info", "Quy tắc cần nhớ",
            "Nếu một giá trị có thể được tính ra từ props hoặc state khác, nó không phải là state. Khi DevTools hiện cùng một dữ kiện trong props và trong state với các giá trị khác nhau, bạn đang nhìn vào một bản sao."),

        h2("3. Ý tưởng cốt lõi: một nguồn dữ liệu gốc, mọi thứ khác được tính ra"),
        p("Mỗi dữ kiện trên màn hình nên có đúng **một** nơi lưu nó. Mọi thứ khác phụ thuộc vào nó được tính ra từ nó trong lúc render. React re-render component mỗi khi props hoặc state thay đổi, nên một giá trị được tính trong thân component luôn mới như các input của nó. Bạn không cần effect để giữ nó đồng bộ, và bạn không thể quên cập nhật nó."),
        p("Với mỗi phần state, hãy hỏi ba câu (hướng dẫn chọn cấu trúc state của react.dev hỏi đúng những câu này bằng lời của nó):"),
        bullets([
            "**Nó có được truyền vào từ component cha không?** Vậy thì nó là prop, không phải state. Đừng sao chép nó.",
            "**Nó có giữ nguyên theo thời gian không?** Vậy thì nó cũng không phải state; nó có thể là một hằng số hoặc một prop.",
            "**Bạn có tính ra nó được từ props hoặc state khác không?** Vậy thì hãy tính. Danh sách đã lọc, số kết quả, \"có bộ lọc nào đang bật không?\", object khóa học được chọn và tổng giá của một giỏ hàng đều rơi vào đây.",
        ]),
        p("Phần còn lại là state thật: những thứ chỉ hành động của người dùng tạo ra, như bộ lọc họ chọn và họ đã bấm khóa học *nào*."),
        h3("Khi một bản sao chính là thứ bạn muốn"),
        bullets([
            "**Một snapshot có chủ ý.** Một form chỉnh sửa khóa học bắt đầu từ title đã lưu và *không* được chạy theo các thay đổi sau đó trong lúc người dùng gõ. Đó là state được cố ý khởi tạo từ một prop. Hãy đặt tên prop là `initialTitle` hoặc `defaultTitle` để người đọc biết các cập nhật bị bỏ qua, và đặt lại nó bằng một key (mục 4).",
            "**Một phép tính tốn kém mà bạn đã đo.** Tính ra vẫn là mô hình đúng; `useMemo` cache kết quả giữa các lần render. Nó là một tối ưu hóa cho một giá trị được tính ra, không phải một bản sao trong state.",
            "**Dữ liệu server.** Nó vốn đã là một bản sao của database. Hãy giữ nó trong một cache (chương 4) và suy ra từ cache đó; đừng sao chép nó thêm lần nữa vào state của component.",
        ]),

        h2("4. Ví dụ chi tiết: bốn cách sửa"),
        h3("Tính danh sách đã lọc trong lúc render"),
        code("tsx", `
export function CourseResults({ courses, filter }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const visible = filterCourses(courses, filter);                       // derived: always fresh
  const selected = courses.find((c) => c.id === selectedId) ?? null;    // derived from the id

  return (
    <div className="results">
      <CourseGrid courses={visible} onSelect={(course) => setSelectedId(course.id)} />
      {selected && <CourseDetails course={selected} />}
    </div>
  );
}`, "CourseResults.tsx"),
        p("`visible` được tính lại ở mọi lần render từ `courses` và `filter` hiện tại. Khi danh sách refetch, component cha re-render `CourseResults` với mảng mới và khóa học mới hiện ra. Không có effect, không có lần render thừa và không có gì để quên."),
        h3("Lưu id, không lưu object"),
        p("`selectedId` là thứ duy nhất mà lần bấm của người dùng tạo ra. Object được tra trong lúc render, nên một khóa học được đổi tên hiện title mới trong panel chi tiết ngay khi danh sách refetch. Id còn cho bạn miễn phí một hành vi hợp lý: nếu khóa học được chọn biến mất khỏi danh sách (bị hủy xuất bản, hoặc bị lọc ra), `find` trả về `undefined` và panel đóng lại thay vì hiện một khóa học không còn ở đó."),
        h3("useMemo chỉ khi bạn đã đo được chi phí"),
        p("Lọc 200 khóa học là một vòng lặp qua 200 object nhỏ; nó mất một phần nhỏ của một mili giây. Hãy đo trước khi cache:"),
        code("tsx", `
console.time("filterCourses");
const visible = filterCourses(courses, filter);
console.timeEnd("filterCourses");   // filterCourses: 0.06 ms  -> leave it alone`, "CourseResults.tsx"),
        p("Hướng dẫn của chính React là một phép tính đáng được memoize khi nó mất khoảng 1 ms trở lên, đo trên một bản build production và tốt nhất là có bật CPU throttling trong DevTools. Nếu đúng vậy, hãy bọc **phép tính**, liệt kê mọi input nó đọc, và giữ nó là một giá trị được tính ra:"),
        code("tsx", `
const visible = useMemo(() => filterCourses(courses, filter), [courses, filter]);`, "CourseResults.tsx"),
        p("`useMemo` chạy lại hàm khi `courses` hoặc `filter` thay đổi (so sánh bằng `Object.is`). Một dependency bị thiếu đưa danh sách cũ quay lại: chỉ với `[filter]`, một mảng `courses` vừa refetch bị bỏ qua cho tới khi bộ lọc thay đổi. Quy tắc lint `react-hooks/exhaustive-deps` bắt đúng lỗi đó."),
        h3("Nâng state dùng chung lên chủ sở hữu chung gần nhất"),
        p("Sidebar hiện \"19 kết quả\" và panel kết quả hiện lưới. Lần thử đầu tiên cho mỗi component một bản sao riêng của bộ lọc, đồng bộ qua một effect, và số đếm chậm hơn lưới một lần gõ phím. Khi hai component cần cùng một state, hãy chuyển nó lên **component cha chung gần nhất** của chúng, giữ một bản ở đó và truyền nó xuống:"),
        code("tsx", `
export function CatalogPage() {
  const [filter, setFilter] = useState<CatalogFilter>(emptyFilter);   // one owner
  const { data: courses = [] } = useCourses();

  const visible = filterCourses(courses, filter);                     // computed once, shared

  return (
    <>
      <FilterSidebar filter={filter} onChange={setFilter} resultCount={visible.length} />
      <CourseResults courses={visible} />
    </>
  );
}`, "CatalogPage.tsx"),
        p("Chỉ nâng lên xa đến mức cần thiết. State chỉ một component dùng thì ở lại trong component đó; nâng nó lên trang sẽ re-render cả trang ở mọi thay đổi và khiến trang sở hữu những chi tiết nó không quan tâm."),
        h3("Đặt lại state bằng key, không phải bằng effect"),
        p("Trình chỉnh sửa khóa học giữ một title nháp trong lúc giảng viên gõ. Khi họ chọn một khóa học khác trong danh sách, bản nháp phải bắt đầu lại từ khóa học đó:"),
        code("tsx", `
function CourseEditor({ course }: { course: Course }) {
  const [draft, setDraft] = useState(course.title);   // deliberate snapshot of the saved title
  return <input value={draft} onChange={(e) => setDraft(e.target.value)} />;
}

// in the parent: a different course id means a different editor, with fresh state
<CourseEditor key={course.id} course={course} />`, "CourseEditor.tsx"),
        p("React giữ state cho một component chừng nào cùng kiểu component đó còn được render ở cùng vị trí trong cây. Không có key, chuyển từ khóa học A sang khóa học B sẽ render cùng `CourseEditor` ở cùng chỗ, nên bản nháp của A ở lại. Một `key` khác báo cho React rằng đây là một component khác: cái cũ unmount cùng state của nó và một cái mới mount với title của B. Phương án thay thế đầy cám dỗ, `useEffect(() => setDraft(course.title), [course.id])`, trước hết render B với bản nháp của A, rồi render lại với bản nháp đúng, và mỗi phần state mới trong trình chỉnh sửa lại cần thêm một dòng trong effect đó."),

        challenge("chal_quiz_trf_221"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**React DevTools, tab Components.** Chọn component và so sánh props với hooks. Sau khi sửa, danh sách đã lọc và khóa học được chọn không xuất hiện ở đâu dưới hooks; chỉ có `selectedId` và bộ lọc. Nếu bạn thấy cùng dữ liệu ở cả hai nơi, bạn có một bản sao.",
            "**Cố ý refetch.** Rời tab rồi quay lại, hoặc gọi `queryClient.invalidateQueries({ queryKey: [\"courses\"] })` từ console ở môi trường development. Một khóa học mới hoặc vừa đổi tên phải hiện ra trong lưới và trong panel chi tiết mà không cần đụng tới bộ lọc.",
            "**Profiler.** Ghi lại một lần gõ phím trong ô tìm kiếm. Effect đồng bộ đã bị xóa hiện ra thành một commit thứ hai cho mỗi lần gõ phím ở phiên bản cũ và biến mất ở phiên bản mới. Hãy dùng chính bản ghi đó để quyết định một phép tính có đủ chậm để cần `useMemo` không.",
            "**Unit test trên các phần thuần.** `filterCourses` và phép tra khóa học được chọn là các hàm thường: hãy kiểm thử chúng với một danh sách, một bộ lọc và một id, kể cả một id không có trong danh sách.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Sao chép một prop vào state.** `const [title, setTitle] = useState(props.title)` bỏ qua mọi `props.title` về sau. Cách nhận ra: trong DevTools, prop và state không khớp nhau; sửa bằng cách dùng prop, hoặc đổi tên nó thành `initialTitle` và đặt lại bằng key nếu một snapshot đúng là điều bạn muốn.",
            "**Đồng bộ derived state bằng một effect.** `useEffect(() => setVisible(filterCourses(courses, filter)), [courses, filter])` chạy được, nhưng render một lần với danh sách cũ rồi một lần nữa với danh sách mới, và thêm một state thứ hai vẫn có thể bị set nhầm ở chỗ khác. Cách nhận ra: hai commit cho mỗi thay đổi trong Profiler; hãy xóa state và effect đó rồi tính giá trị ra.",
            "**Lưu object được chọn.** `setSelected(course)` đóng băng một bản sao của khóa học. Cách nhận ra: một chỉnh sửa hiện trong danh sách nhưng không hiện trong phần chi tiết; hãy lưu id và tra object.",
            "**useMemo ở khắp nơi, với dependency không đầy đủ.** Nó không làm một bug dữ liệu cũ biến mất; với một dependency bị thiếu, nó tạo ra một bug như vậy. Cách nhận ra: dùng rule lint exhaustive-deps, và gỡ những memo mà Profiler không biện minh được.",
            "**Đặt lại state bằng một effect.** Một effect sao chép `course.title` vào bản nháp khi `course.id` thay đổi sẽ hiện dữ liệu của khóa học trước trong một lần render và phình ra theo mỗi field mới. Hãy dùng một key trên component.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Giữ mỗi dữ kiện ở một nơi. Tính mọi thứ bạn suy ra được từ props và state trong lúc render; React re-render với input mới, nên kết quả không bao giờ cũ.",
            "Lưu những gì hành động của người dùng tạo ra (một id, một bộ lọc), không lưu bản sao của các object sống ở nơi khác; nâng state dùng chung lên chủ sở hữu chung gần nhất, và đặt lại state bằng một key.",
            "Chỉ thêm useMemo khi một phép tính đã được đo tốn khoảng một mili giây trở lên, liệt kê mọi input trong dependency của nó, và xác nhận trong React DevTools rằng không giá trị suy ra nào xuất hiện dưới hooks.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "react.dev: You Might Not Need an Effect - https://react.dev/learn/you-might-not-need-an-effect",
            "react.dev: Choosing the State Structure, Sharing State Between Components, Preserving and Resetting State",
            "react.dev: tài liệu tham chiếu useMemo - cách biết một phép tính có tốn kém không",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Mở một component bạn viết gần đây và liệt kê mọi useState kèm ba câu hỏi ở mục 3. Với mỗi cái hóa ra là giá trị suy ra, hãy xóa nó và tính giá trị ra; với mỗi object lưu trong state, hãy lưu id của nó thay thế. Kiểm tra kết quả bằng React DevTools sau một lần refetch."),
    ],
});
