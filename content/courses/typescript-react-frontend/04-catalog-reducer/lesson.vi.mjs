// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách quản lý tìm kiếm, bộ lọc & trang bằng reducer",
    description:
        "Một người học đang ở trang 7 của các khóa React chuyển sang SQL, vốn chỉ có 2 trang, và thấy một catalog trống: năm lời gọi useState mỗi cái đổi giá trị của riêng nó và không gì đặt lại trang. Bạn sẽ học khi nào nhiều phần trạng thái thuộc về một reducer, cách định kiểu các action của nó thành một discriminated union, những quy tắc nào nằm ở đó (bộ lọc mới nghĩa là trang 1, một trang không thể tồn tại thì bị bỏ qua, một no-op trả về chính object cũ), và cách kiểm thử nó như một hàm thuần.",

    scenario: {
        role: "Lập trình viên frontend, catalog khóa học của CodeDev",
        problem:
            "Ticket hỗ trợ #4127: \"Tôi đang xem các khóa React, sang tới trang 7, rồi chọn SQL thay thế. Trang báo 'Không có khóa học nào khớp với bộ lọc của bạn' nhưng có các khóa SQL mà, bạn tôi vẫn thấy.\" Catalog tại https://app.codedev.test/courses giữ tìm kiếm, danh mục, trình độ, sắp xếp và trang trong năm lời gọi useState riêng biệt. Mỗi chip, select và nút cập nhật giá trị của riêng nó; chỉ pager biết về trang. URL sau khi chuyển là /courses?category=sql&page=7, và API trả lời đúng rằng SQL có 2 trang và trang 7 trống.",
    },

    content: [
        h2("1. Sự cố: năm state, một quy tắc không ai sở hữu"),
        p("Đây là trang catalog đúng như khi được đưa lên production. Mỗi control có một phần state riêng, đó là điều đầu tiên React dạy và là một khởi đầu ổn cho một hai giá trị:"),
        code("tsx", `
// features/catalog/CatalogPage.tsx - the version that shipped
export function CatalogPage() {
  const [search, setSearch] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [level, setLevel] = useState<LevelFilter>("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [page, setPage] = useState(1);

  const { data } = useCourses({ search, categories, level, sort, page });

  return (
    <>
      <SearchBox value={search} onChange={setSearch} />
      <CategoryChips
        selected={categories}
        onToggle={(c) =>
          setCategories((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]))
        }
      />
      <LevelSelect value={level} onChange={setLevel} />
      <SortSelect value={sort} onChange={setSort} />
      <CourseGrid courses={data?.items ?? []} />
      <Pager page={page} totalPages={data?.totalPages ?? 1} onChange={setPage} />
    </>
  );
}`, "CatalogPage.tsx"),
        p("Đọc từng dòng thì không có gì sai ở đây. Bug là một quy tắc thuộc về **nhiều** giá trị cùng lúc: một số trang chỉ có nghĩa với một tổ hợp tìm kiếm, danh mục, trình độ và sắp xếp. Đổi tổ hợp thì \"trang 7\" trỏ vào một trang của một danh sách khác. Với năm setter, quy tắc đó phải được lặp lại trong mọi handler, và handler đầu tiên quên nó sẽ đưa bug lên production. Các chip danh mục đã quên nó."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Mở https://app.codedev.test/courses, chọn chip React và bấm tới trang 7. Sau đó bấm tắt React và bật SQL. Trong DevTools, mở tab **Network** và lọc theo `courses`:"),
        code("text", `
GET https://api.codedev.test/courses?category=react&page=7&pageSize=12   200  {"items":[12 courses],"total":143,"totalPages":12}
GET https://api.codedev.test/courses?page=7&pageSize=12                  200  {"items":[12 courses],"total":412,"totalPages":35}
GET https://api.codedev.test/courses?category=sql&page=7&pageSize=12     200  {"items":[],"total":19,"totalPages":2}`, "Network tab"),
        p("Hãy đọc dòng cuối như server đã đọc. 19 khóa SQL với 12 khóa mỗi trang là 2 trang; trang 7 trống. API đúng, còn client đã yêu cầu một trang không thể tồn tại. Request ở giữa là manh mối thứ hai: bấm tắt React tạo ra một trạng thái trung gian (không có danh mục, vẫn trang 7) mà người dùng không hề định xem."),
        p("Giờ mở tab **Components** của React DevTools và chọn `CatalogPage`. Danh sách **hooks** hiện năm mục `State`. Sau lần bấm thứ hai bạn thấy `categories: [\"sql\"]` và `page: 7` cạnh nhau. Đó là bằng chứng cho thấy bug nằm trong state của client, không phải trong API hay lưới."),

        h2("3. Ý tưởng cốt lõi: một chủ sở hữu cho các giá trị thay đổi cùng nhau"),
        p("Một reducer là một hàm thuần `(state, action) => nextState`. `useReducer(reducer, initialState)` cho bạn state hiện tại và một hàm `dispatch`; mọi thay đổi đều đi qua reducer. Có ba điều khiến nó là công cụ phù hợp cho catalog:"),
        bullets([
            "**Các quy tắc nằm ở một chỗ.** \"Bộ lọc mới nghĩa là trang 1\" được viết một lần, cạnh đoạn code thay đổi bộ lọc. Một chip mới, một phím tắt hay một link từ trang chủ dispatch cùng action đó và không thể quên quy tắc.",
            "**Handler nói điều gì đã xảy ra, không nói cách thay đổi state.** `dispatch({ type: \"categoryToggled\", category: \"sql\" })` đọc lên giống ý định của người dùng. Component không còn quyết định chạm vào field nào nữa.",
            "**Nó là một hàm thuần, nên bạn kiểm thử được mà không cần React.** Đưa cho nó một state và một danh sách action, rồi so sánh kết quả. Không render, không DOM, không timer. Đó chính là cách thử thách trong bài học này được chấm.",
        ]),
        h3("Khi nào không nên dùng reducer"),
        p("Một reducer tốn một kiểu cho state, một union cho các action và một switch. Đừng trả giá đó cho state không có quy tắc chung nào:"),
        bullets([
            "**Các giá trị độc lập.** `isOpen` của một modal và văn bản của một tooltip không ràng buộc lẫn nhau. Hai lời gọi `useState` đơn giản và rõ ràng hơn.",
            "**Các giá trị bạn tính ra được.** Danh sách khóa học đang hiển thị, số kết quả và \"có bộ lọc nào đang bật không?\" được suy ra từ state bạn đã có. Việc lưu chúng là chủ đề của bài học tiếp theo.",
            "**Dữ liệu server.** Bản thân các khóa học đến từ API và thuộc về một cache server (TanStack Query ở chương 4). Reducer giữ những gì người dùng đã chọn, không phải những gì server trả về. Ngoại lệ duy nhất trong bài học này là `totalPages`, thứ reducer cần để giữ cho trang hợp lệ.",
        ]),
        callout("info", "Reducer không phải là một global store",
            "useReducer giữ state bên trong một component, giống useState. Chuyển state của catalog vào một reducer không làm nó thành global và không đòi hỏi thư viện nào. Nếu sau này hai component ở xa nhau cần nó, hãy truyền state và dispatch xuống, hoặc lúc đó đặt chúng vào một context."),

        h2("4. Ví dụ chi tiết: kiểu trước, rồi tới quy tắc"),
        p("Bắt đầu với các kiểu. State là một object; các action là một **discriminated union** trên `type`, nên mỗi action mang đúng payload nó cần và TypeScript thu hẹp nó bên trong mỗi `case`:"),
        code("typescript", `
// features/catalog/catalogState.ts
export const CATEGORIES = ["react", "node", "sql", "python", "devops"] as const;
export const LEVELS = ["all", "beginner", "intermediate", "advanced"] as const;
export const SORTS = ["newest", "rating", "popular"] as const;

export type Category = (typeof CATEGORIES)[number];
export type LevelFilter = (typeof LEVELS)[number];
export type Sort = (typeof SORTS)[number];

export type CatalogState = {
  search: string;
  categories: Category[];
  level: LevelFilter;
  sort: Sort;
  page: number;
  totalPages: number;
};

export type CatalogAction =
  | { type: "searchTyped"; text: string }
  | { type: "categoryToggled"; category: Category }
  | { type: "levelSet"; level: LevelFilter }
  | { type: "sortChanged"; sort: Sort }
  | { type: "pageChanged"; page: number }
  | { type: "filtersReset" }
  | { type: "resultsLoaded"; totalPages: number };`, "catalogState.ts"),
        p("Hãy đặt tên action theo **điều đã xảy ra** (`searchTyped`, `resultsLoaded`), không theo field mà nó set (`setPage`). Khác biệt này quan trọng: `setPage` mời mọi bên gọi tự quyết định trang, đó là cách bug bắt đầu; `categoryToggled` để reducer quyết định rằng trang quay về 1."),
        p("Đây là một nhánh của reducer, để cho thấy hình dạng. Bạn sẽ viết đầy đủ bộ quy tắc, cùng các phép kiểm tra lúc runtime của chúng, trong thử thách:"),
        code("typescript", `
export function catalogReducer(state: CatalogState, action: CatalogAction): CatalogState {
  switch (action.type) {
    case "sortChanged":
      if (action.sort === state.sort) return state;          // nothing changed: same object
      return { ...state, sort: action.sort, page: 1 };       // new list order: back to page 1
    // ... searchTyped, categoryToggled, levelSet, pageChanged, filtersReset, resultsLoaded
    default:
      return state;
  }
}`, "catalogReducer.ts"),
        p("Ba thói quen hiện rõ trong vài dòng đó:"),
        numbered([
            "**Trả về một object mới cho một thay đổi, không bao giờ mutate.** `{ ...state, sort, page: 1 }` tạo một object mới; state cũ vẫn y nguyên như trước. React so sánh state cũ và mới bằng `Object.is`: một object bị mutate rồi được trả về chính nó trông như không đổi, và màn hình không cập nhật.",
            "**Trả về chính object cũ khi không có gì thay đổi.** Với `useReducer`, trả về chính `state` cho phép React bỏ qua lần re-render. Nó cũng làm cho \"không có gì xảy ra\" dễ kiểm thử: `expect(next).toBe(state)`.",
            "**Mọi action thay đổi danh sách đều đặt lại trang.** Tìm kiếm, danh mục, trình độ và sắp xếp đều mô tả danh sách *nào*; trang mô tả *chỗ nào* trong danh sách đó.",
        ]),
        h3("Action đến từ bên ngoài các kiểu"),
        p("TypeScript kiểm tra các action bạn viết trong code của chính mình. Nó không thể kiểm tra các giá trị tới lúc runtime: một trang được parse từ `?page=abc`, một session được lưu bởi phiên bản tháng trước của ứng dụng với một danh mục không còn tồn tại, một message từ tab khác. Những thứ đó tới reducer dưới dạng `CatalogAction` chỉ vì ai đó đã ép kiểu chúng. Reducer là nơi cuối cùng quyết định state được chứa những gì, nên nó kiểm tra các giá trị mà quy tắc của nó phụ thuộc vào (`Number.isInteger(page)`, `CATEGORIES.includes(...)`) và bỏ qua phần còn lại bằng cách trả về chính state cũ."),
        callout("tip", "Bỏ qua hay kẹp?",
            "Cả hai đều hợp lệ; hãy chọn một cách cho mỗi action và ghi nó lại. Trong bài học này pageChanged bỏ qua một trang nằm ngoài 1..totalPages (một lần bấm vào trang không tồn tại là bug ở chỗ khác, và âm thầm di chuyển người dùng thì gây bất ngờ), còn resultsLoaded kẹp trang hiện tại, vì người dùng không làm gì sai khi danh sách co lại dưới chân họ."),
        h3("Nối nó vào trang"),
        code("tsx", `
export function CatalogPage() {
  const [state, dispatch] = useReducer(catalogReducer, initialCatalogState);
  const { data } = useCourses(state);              // search, categories, level, sort, page

  useEffect(() => {
    if (data) dispatch({ type: "resultsLoaded", totalPages: data.totalPages });
  }, [data]);

  return (
    <>
      <SearchBox value={state.search} onChange={(text) => dispatch({ type: "searchTyped", text })} />
      <CategoryChips
        selected={state.categories}
        onToggle={(category) => dispatch({ type: "categoryToggled", category })}
      />
      <LevelSelect value={state.level} onChange={(level) => dispatch({ type: "levelSet", level })} />
      <SortSelect value={state.sort} onChange={(sort) => dispatch({ type: "sortChanged", sort })} />
      <CourseGrid courses={data?.items ?? []} />
      <Pager
        page={state.page}
        totalPages={state.totalPages}
        onChange={(page) => dispatch({ type: "pageChanged", page })}
      />
      <button onClick={() => dispatch({ type: "filtersReset" })}>Clear filters</button>
    </>
  );
}`, "CatalogPage.tsx"),
        p("Giờ mỗi handler chỉ còn một dòng và không cái nào biết về trang. Effect `resultsLoaded` đồng bộ một dữ kiện từ server vào reducer; chương 3 giải thích vì sao effect đó ổn (nó phản ứng với dữ liệu mới) và khi nào một effect giống nó thì không ổn."),
        callout("info", "dispatch là ổn định",
            "React đưa cho bạn cùng một hàm dispatch ở mọi lần render, nên có thể yên tâm truyền nó cho component con và bỏ nó khỏi dependency của effect. Bản thân reducer cũng thấy state mới nhất ở mọi lần gọi, điều này loại bỏ cả một họ bug giá trị cũ mà bạn sẽ gặp ở bài 3.3."),

        challenge("chal_quiz_trf_211"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Unit test reducer.** Nó là một hàm thuần, nên một bài kiểm thử chỉ có ba dòng: dựng một state, gọi reducer, so sánh. Viết mỗi quy tắc một bài kiểm thử, kể cả sự cố: `catalogReducer({ ...s, categories: [\"react\"], page: 7 }, { type: \"categoryToggled\", category: \"sql\" }).page` phải là 1. Thêm `expect(catalogReducer(s, { type: \"sortChanged\", sort: s.sort })).toBe(s)` cho quy tắc no-op.",
            "**Đóng băng input trong các bài kiểm thử.** `Object.freeze(state)` và `Object.freeze(state.categories)` khiến mọi mutation throw trong strict mode, nên một `push` hay `state.page = ...` làm bài kiểm thử thất bại ngay tại dòng gây ra nó.",
            "**React DevTools, tab Components.** Chọn CatalogPage: danh sách hooks giờ hiện một mục `Reducer` với toàn bộ state. Bật tắt một chip và quan sát `page` về 1 trong cùng lần cập nhật với `categories`.",
            "**Tab Network.** Lặp lại sự cố: trang 7 của React, rồi SQL. Bạn sẽ thấy một request cho `category=sql&page=1`, và không có request nào với trang lớn hơn `totalPages`.",
        ]),
        code("typescript", `
import { test, expect } from "vitest";
import { catalogReducer } from "./catalogReducer";
import type { CatalogState } from "./catalogState";

const start: CatalogState = {
  search: "", categories: ["react"], level: "all", sort: "newest", page: 7, totalPages: 12,
};
Object.freeze(start);
Object.freeze(start.categories);   // a push or a splice now throws instead of passing silently

test("switching category goes back to page 1", () => {
  const next = catalogReducer(start, { type: "categoryToggled", category: "sql" });
  expect(next.categories).toEqual(["react", "sql"]);
  expect(next.page).toBe(1);
});`, "catalogReducer.test.ts"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Action kiểu `setPage`.** Một action đặt tên theo field (`{ type: \"set\", field: \"category\", value }`) đưa các quy tắc quay lại các component. Cách nhận ra: reducer chỉ là một `case` generic và các handler chứa `page: 1`.",
            "**Mutate rồi trả về chính object cũ.** `state.page = n; return state;`, hoặc `state.categories.push(c); return { ...state, page: 1 };` (object ngoài thì mới, nhưng mảng của state trước đã bị thay đổi bên dưới nó). Cách nhận ra: dùng input kiểm thử bị đóng băng, hoặc khi một lần bấm chỉ cập nhật màn hình sau một lần re-render không liên quan nào đó.",
            "**Object mới cho mọi action.** `default: return { ...state }` làm mọi action không xác định hoặc no-op trông như một thay đổi, nên React re-render và mọi effect phụ thuộc vào `state` chạy lại. Cách nhận ra: một bài kiểm thử dùng `toBe(state)`, hoặc Profiler của React DevTools hiện các lần render sau những lần bấm không thay đổi gì.",
            "**Tin vào phép ép kiểu.** `JSON.parse(saved) as CatalogState` hoặc `Number(params.get(\"page\"))` biến `\"abc\"` thành `NaN` và `2.5` thành một trang. Cách nhận ra: mở `/courses?page=abc` và `/courses?page=999` rồi đọc xem reducer đã lưu gì.",
            "**Lưu thứ bạn tính ra được.** `visibleCount`, `hasFilters` hay danh sách khóa học đã lọc nằm trong reducer sẽ lệch dần khỏi các giá trị gốc của chúng. Hãy tính chúng trong lúc render (bài học tiếp theo).",
        ]),

        h2("7. Viết reducer cho catalog"),
        p("Thử thách cho bạn state, union action và một test runner áp dụng một danh sách action, gồm cả những action không hợp lệ được parse từ URL và session cũ. Nó in ra state sau mỗi action và đánh dấu khi bạn trả về chính object cũ hoặc đã thay đổi object trước đó. Hãy viết `catalogReducer` để sự cố không thể xảy ra lần nữa:"),
        code("typescript", `
function catalogReducer(state: CatalogState, action: CatalogAction): CatalogState {
  // for each action type:
  //   1. is the payload valid at runtime? if not, return state
  //   2. does it change anything? if not, return state
  //   3. return a new object; reset page to 1 when the list itself changed
}`),
        challenge("chal_coding_trf_212"),

        h2("8. Tóm tắt"),
        bullets([
            "Đặt các giá trị vào một reducer khi có một quy tắc nối chúng với nhau: ở đây là \"danh sách khác nghĩa là trang 1\" và \"trang luôn nằm trong totalPages\". Các giá trị độc lập có thể ở lại trong useState.",
            "Định kiểu action thành một discriminated union đặt tên theo điều đã xảy ra; trả về một object mới cho một thay đổi và chính object cũ cho một no-op hoặc một action không hợp lệ, và không bao giờ mutate.",
            "Kiểm thử reducer như một hàm thuần, với input bị đóng băng và `toBe(state)` cho các no-op, rồi xác nhận trong React DevTools và tab Network rằng không request nào yêu cầu một trang không thể tồn tại.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "react.dev: Extracting State Logic into a Reducer (learn/extracting-state-logic-into-a-reducer)",
            "react.dev: tài liệu tham chiếu useReducer - phép so sánh Object.is và vì sao mutate state không cập nhật màn hình",
            "TypeScript Handbook: Narrowing - discriminated union",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Đồng bộ state của reducer với URL: viết parseCatalogParams(searchParams) biến ?q=&category=&level=&sort=&page= thành một CatalogState (bỏ qua các giá trị không hợp lệ) và catalogToParams(state) cho chiều ngược lại, rồi kiểm tra rằng mọi URL của catalog đi một vòng khứ hồi vẫn nguyên vẹn và /courses?page=abc rơi vào trang 1."),
    ],
});
