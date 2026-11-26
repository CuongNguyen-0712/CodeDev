// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm kiếm có debounce hủy request cũ, kiểm thử bằng timer giả",
    description:
        "Gõ \"react hooks\" vào ô tìm kiếm của catalog làm gửi đi 11 request, và câu trả lời chậm cho \"re\" về sau cùng rồi thay thế các kết quả đúng. Bạn sẽ học ba việc tách biệt của một ô tìm kiếm - chờ tới khi người dùng dừng gõ (debounce), dừng những việc không ai cần (abort) và không bao giờ để một câu trả lời cũ lên tới màn hình (latest-wins, request mới nhất thắng) - cách TanStack Query lo hai việc sau bằng query key và AbortSignal, và cách kiểm thử tất cả trong vài mili giây bằng timer giả.",

    scenario: {
        role: "Lập trình viên frontend, nền tảng học tập CodeDev",
        problem:
            "Báo cáo lỗi từ QA: \"Tìm 'react hooks' trên catalog. Danh sách nhấp nháy trong lúc tôi gõ, và khoảng một trong năm lần nó kết thúc với những khóa học không chứa 'hooks' - Node Streams in Practice nằm trong kết quả. Gõ chậm hơn thì hết bị.\" Dashboard API cho thấy endpoint tìm kiếm nhận mười một request cho mỗi lần tìm, và độ trễ p95 của nó đã tăng gấp đôi từ khi ô tìm kiếm được đưa lên. Ô này gọi GET /courses?search= ở mỗi lần gõ phím và ghi bất kỳ response nào về tới vào kết quả.",
    },

    content: [
        h2("1. Sự cố: câu trả lời về sau cùng không phải của câu hỏi mới nhất"),
        p("Ô tìm kiếm được viết trong một buổi chiều, và nó trông hợp lý:"),
        code("tsx", `
function CatalogSearch() {
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<Course[]>([]);

    useEffect(() => {
        if (!query) return;
        fetch(\`https://api.codedev.test/courses?search=\${encodeURIComponent(query)}\`)
            .then((res) => res.json())
            .then(setResults);
    }, [query]);

    return (
        <>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
            <CourseList courses={results} />
        </>
    );
}`, "CatalogSearch.tsx - the version that shipped"),
        p("Mỗi lần gõ phím thay đổi `query`, mỗi thay đổi chạy effect, và mỗi effect gửi một request. Gõ `react hooks` là 11 lần gõ phím, tức 11 request. Các response không quay về theo thứ tự chúng được gửi: một prefix ngắn như `re` khớp nhiều khóa học và là truy vấn chậm nhất trong mười một cái. Khi nó xong sau cùng, `setResults` của nó chạy sau cùng, và màn hình hiện câu trả lời cho một câu hỏi mà người dùng đã thôi hỏi từ một giây trước."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Mở catalog, mở DevTools, chọn **Network**, lọc theo `search=` và đặt throttling thành **Slow 4G** để chênh lệch về độ trễ hiện rõ. Gõ `react hooks` ở tốc độ bình thường. Waterfall cho thấy đại loại thế này:"),
        code("text", `
Name                       Start     Time      Finished at
?search=r                  0 ms      140 ms    140
?search=re                 80 ms     1.10 s    1180   <- finished last
?search=rea                160 ms    210 ms    370
?search=reac               240 ms    190 ms    430
?search=react              320 ms    230 ms    550
?search=react%20           400 ms    220 ms    620
...
?search=react%20hooks      800 ms    260 ms    1060`, "Network panel, Slow 4G"),
        p("Request cho toàn bộ nội dung xong ở 1060 ms; request cho `re` ở 1180 ms. Cái gì render sau cùng thì thắng, nên danh sách rốt cuộc hiện mọi khóa học chứa `re`, kể cả Node Streams in Practice. Bạn có thể xác nhận điều đó mà không cần mạng: trong tab **Components** của React DevTools, chọn `CatalogSearch` và xem `results` thay đổi thêm một lần cuối sau khi input đã dừng."),
        p("Trong waterfall đó có ba vấn đề khác nhau, và mỗi vấn đề cần cách sửa riêng:"),
        numbered([
            "**Quá nhiều request.** Mười trong mười một request chưa bao giờ cần thiết: người dùng chưa gõ xong. Cách sửa: chờ tới khi người dùng dừng gõ - **debounce**.",
            "**Công việc lãng phí.** Những request đã lỗi thời vẫn tiếp tục tải về và làm server bận. Cách sửa: **abort** request trước khi một request mới bắt đầu.",
            "**Một câu trả lời sai trên màn hình.** Một response cũ đã ghi đè một response mới hơn. Cách sửa: chỉ request **mới nhất** mới được cập nhật màn hình.",
        ]),

        h2("3. Ý tưởng cốt lõi: ba việc, ba công cụ"),
        h3("Debounce: gửi sau một quãng dừng, không phải ở mỗi phím"),
        p("Debounce khởi động lại một timer ở mỗi lần gõ phím và chỉ hành động khi timer chạy hết, tức là sau `N` ms không gõ. Với 300 ms, gõ `react hooks` ở 80 ms mỗi phím gửi một request, 300 ms sau phím cuối cùng. **Throttle** thì khác: nó hành động nhiều nhất một lần mỗi khoảng thời gian trong lúc event vẫn tới, hợp với các handler scroll và resize, không hợp với tìm kiếm, vì nó vẫn gửi những prefix mà người dùng sắp gõ dài thêm."),
        p("Hãy chọn thời gian chờ của debounce dựa trên cách người ta gõ, không phải từ một bài blog: 200 tới 400 ms là phổ biến. Quá ngắn thì bạn quay về một request mỗi phím; quá dài thì ô tìm kiếm tạo cảm giác ì. Hãy trim nội dung trước khi quyết định bất cứ điều gì: `react` và `react ` là cùng một câu hỏi, và một ô chỉ chứa dấu cách là một ô rỗng - xóa kết quả và không gửi gì."),
        h3("Abort: dừng việc không ai đang chờ"),
        p("`fetch` nhận một `AbortSignal`. Gọi `controller.abort()` sẽ reject `fetch` đang pending với một `DOMException` tên là `AbortError`, giải phóng kết nối trong trình duyệt và hiện hàng đó là **(canceled)** trong panel Network. `AbortError` đó không phải một thất bại: nó là kết quả bạn đã yêu cầu, nên đừng bao giờ hiện nó như một lỗi."),
        p("Abort không phải là một bảo đảm. Server có thể đã làm xong việc và gửi câu trả lời; một wrapper hoặc SDK có thể nhận signal rồi bỏ qua nó; một tầng cache có thể resolve từ bộ nhớ trước khi abort. Đó là lý do việc thứ ba tồn tại riêng."),
        h3("Latest-wins: một câu trả lời phải còn được cần tới"),
        p("Trước khi ghi một response lên màn hình, hãy kiểm tra rằng request sinh ra nó vẫn là request mới nhất. Trong một effect, cleanup đặt một cờ mà `.then` cũ đọc được; trong code thường, một bộ đếm mà mỗi request mới tăng lên và mỗi response so với giá trị lúc nó bắt đầu. Riêng phép kiểm tra này giữ cho màn hình đúng ngay cả khi abort không làm gì; riêng abort tiết kiệm công việc nhưng để màn hình hở. Hãy dùng cả hai."),
        h3("Khi nào không nên làm vậy"),
        bullets([
            "**Dữ liệu đã nằm trong bộ nhớ.** Lọc 50 khóa học đã tải về không cần request, không cần debounce và không cần abort: hãy tính danh sách đã lọc trong lúc render (bài 2.2). `useDeferredValue` có thể giữ cho việc gõ mượt nếu render chậm.",
            "**Tìm kiếm khi submit.** Nếu sản phẩm muốn kết quả sau Enter, không có gì để debounce: một request cho mỗi lần submit, vẫn kèm abort và latest-wins nếu người dùng có thể submit hai lần.",
            "**Đừng debounce chính input.** `<input>` phải hiện mọi phím ngay lập tức; chỉ request mới chờ. Debounce `setQuery` làm việc gõ bị trễ và mất ký tự.",
        ]),

        challenge("chal_quiz_trf_431"),

        h2("4. Ví dụ chi tiết: ô tìm kiếm, đã sửa"),
        h3("Với TanStack Query"),
        p("Một hook nhỏ debounce một giá trị; query key lo phần còn lại:"),
        code("tsx", `
function useDebouncedValue<T>(value: T, delayMs: number): T {
    const [debounced, setDebounced] = useState(value);
    useEffect(() => {
        const id = setTimeout(() => setDebounced(value), delayMs);
        return () => clearTimeout(id);              // every new value restarts the timer
    }, [value, delayMs]);
    return debounced;
}

function CatalogSearch() {
    const [text, setText] = useState("");
    const query = useDebouncedValue(text.trim(), 300);

    const search = useQuery({
        queryKey: ["courses", "search", query],
        queryFn: ({ signal }) => searchCourses(query, signal),   // pass the signal to fetch
        enabled: query !== "",
        placeholderData: keepPreviousData,           // keep the old list while the new one loads
    });
    const courses = query === "" ? [] : search.data ?? [];

    return (
        <>
            <input type="search" value={text} onChange={(e) => setText(e.target.value)} />
            <CourseList courses={courses} />
        </>
    );
}`, "CatalogSearch.tsx"),
        bullets([
            "**Latest-wins ngay từ cách dựng.** Mỗi response được lưu dưới key của riêng nó. Một câu trả lời muộn cho `re` rơi vào `[\"courses\",\"search\",\"re\"]`, trong khi component đọc `[\"courses\",\"search\",\"react hooks\"]`: nó không bao giờ lên được màn hình.",
            "**Abort đến từ signal.** Vì query function dùng `signal`, TanStack Query abort request khi query của nó không còn được dùng trước khi settle, ví dụ khi key thay đổi. Một query function bỏ qua `signal` vẫn có màn hình đúng, chỉ là không tiết kiệm được công việc.",
            "**Debounce giá trị đã trim.** Thêm một dấu cách ở cuối làm `text` thay đổi nhưng `query` thì không, nên nó không gửi gì.",
            "**`keepPreviousData`** hiện các kết quả trước đó cho tới khi kết quả mới về, nhờ vậy hết cảnh danh sách rỗng nhấp nháy ở mỗi quãng dừng.",
        ]),
        h3("Không dùng thư viện"),
        p("Cùng ba việc đó trong một effect thường, cho code không dùng TanStack Query. `query` là giá trị đã debounce và đã trim từ hook ở trên:"),
        code("tsx", `
useEffect(() => {
    if (query === "") return;                       // the list is derived as [] during render
    const controller = new AbortController();
    let current = true;
    searchCourses(query, controller.signal)
        .then((courses) => { if (current) setResults(courses); })
        .catch((error: unknown) => {
            if (!current || (error instanceof DOMException && error.name === "AbortError")) return;
            setError(error);
        });
    return () => {                                  // runs before the next query, and on unmount
        current = false;                            // latest wins, even if the abort is ignored
        controller.abort();                         // stop the work
    };
}, [query]);`, "useCourseSearch.ts"),

        h2("5. Kiểm thử thời gian mà không phải chờ"),
        p("Debounce là chuyện về thời gian, và các bài kiểm thử chờ thật thì chậm và flaky: trên một máy CI đang bận, một timer 300 ms chạy ở 320 ms, và bài kiểm thử không phân biệt được. **Timer giả** (fake timer) thay `setTimeout` và `Date` bằng một đồng hồ do bài kiểm thử tự tay dịch chuyển. Khi đó thời gian trong code được kiểm thử đúng bằng những gì bài kiểm thử nói, chính xác tới từng mili giây:"),
        code("typescript", `
import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("sends one request 300 ms after the last key", async () => {
    const search = vi.fn().mockResolvedValue([]);
    const box = createSearchBox({ debounceMs: 300, search });

    for (const text of ["r", "re", "rea", "reac", "react"]) {
        box.onInput(text);
        await vi.advanceTimersByTimeAsync(80);      // typing speed
    }
    await vi.advanceTimersByTimeAsync(219);         // 299 ms since the last key
    expect(search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);           // 300 ms
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith("react", expect.anything());
});`, "search.test.ts"),
        p("Để kiểm thử thứ tự response, hãy cho API giả trả lời vào lúc bạn quyết định: trả về một promise mà bài kiểm thử giữ `resolve` của nó, gửi hai truy vấn, resolve cái **mới hơn** trước rồi tới cái cũ hơn, và assert rằng màn hình hiện các kết quả mới hơn. `advanceTimersByTimeAsync` còn cho các promise đang pending settle giữa các timer, điều mà `advanceTimersByTime` (bản không async) không làm được. Jest có cùng API đó dưới `jest.useFakeTimers()` và `jest.advanceTimersByTimeAsync()`."),
        p("Bài tập dùng cùng ý tưởng đó mà không cần framework kiểm thử: runner sở hữu một đồng hồ giả và một API tìm kiếm giả có độ trễ được đặt theo từng truy vấn, phát lại một dòng thời gian gồm các lần gõ phím, quãng dừng và lần unmount, rồi in ra mọi request, abort, response và lần cập nhật màn hình kèm thời điểm của nó."),
        challenge("chal_coding_trf_432"),

        h2("6. Cách kiểm chứng trong trình duyệt"),
        bullets([
            "**Panel Network, Slow 4G.** Gõ một truy vấn dài ở tốc độ bình thường: một request sau khi bạn dừng. Gõ, dừng vừa đủ lâu cho một request, rồi gõ tiếp: hàng trước đó hiện **(canceled)**.",
            "**Ép ra trường hợp sai thứ tự.** Thêm một độ trễ tạm thời cho các truy vấn ngắn trong một mock local (hoặc dùng **Override content** của DevTools với một server local chậm) để `re` trả lời sau `react`, và kiểm tra rằng danh sách giữ các kết quả của `react`.",
            "**Xóa trắng ô tìm kiếm.** Chọn tất cả và xóa: kết quả biến mất ngay và không có request nào được gửi; một request đang bay (in flight) bị hủy.",
            "**Rời trang trong lúc một request đang bay.** Điều hướng đi nơi khác: hàng đó hiện (canceled), và không có lỗi nào xuất hiện trong console.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Một hàm debounce được tạo ở mỗi lần render.** `const debounced = debounce(send, 300)` trong thân component là một hàm mới với một timer mới ở mỗi lần render, nên không có gì được debounce cả. Cách nhận ra trong panel Network: vẫn một request mỗi phím. Hãy giữ timer trong một effect (như trên) hoặc trong một ref.",
            "**Abort mà không có latest-wins.** Đúng chừng nào mọi tầng còn tôn trọng signal; sai vào ngày một tầng trong số đó không làm vậy. Cách nhận ra: trong một bài kiểm thử, ép ra một request chậm và phớt lờ abort.",
            "**Hiện `AbortError` như một lỗi.** Một dòng \"Search failed\" (tìm kiếm thất bại) màu đỏ lóe lên ở mỗi quãng dừng. Cách nhận ra: trạng thái lỗi xuất hiện trong lúc gõ, cùng với các hàng (canceled).",
            "**Không trim, không xử lý trường hợp rỗng.** Một dấu cách gửi một request mới; xóa trắng ô tìm kiếm gửi `?search=` và hiện cả catalog. Cách nhận ra cả hai: xem panel Network.",
            "**Kiểm thử bằng timer thật.** `await new Promise((r) => setTimeout(r, 350))` trong một bài kiểm thử làm bộ kiểm thử chậm mà vẫn không chốt được giá trị biên. Cách nhận ra: xem thời lượng của bài kiểm thử, một bài kiểm thử debounce chỉ nên mất vài mili giây.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một ô tìm kiếm có ba việc tách biệt: debounce (chỉ gửi sau một quãng dừng, với nội dung đã trim), abort (dừng những request không ai chờ) và latest-wins (một câu trả lời chỉ lên tới màn hình nếu request của nó vẫn là mới nhất).",
            "Abort tiết kiệm công việc nhưng không phải là một bảo đảm; latest-wins giữ cho màn hình đúng ngay cả khi server hoặc một wrapper bỏ qua abort. TanStack Query cho bạn cả hai qua query key và `signal`; không có nó, hãy dùng một AbortController và một cờ hoặc bộ đếm trong cleanup.",
            "Kiểm thử thời gian bằng timer giả: tự tay dịch chuyển đồng hồ, kiểm tra chính xác giá trị biên của debounce, và cố ý resolve các response sai thứ tự.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "MDN Web Docs: AbortController và AbortSignal (fetch reject với một DOMException AbortError)",
            "Tài liệu TanStack Query, hướng dẫn Query Cancellation (signal được truyền cho query function)",
            "Tài liệu Vitest: vi.useFakeTimers, vi.advanceTimersByTime và vi.advanceTimersByTimeAsync",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Tìm một ô tìm kiếm hoặc autocomplete trong một dự án bạn đang làm. Ghi lại waterfall Network của nó trên Slow 4G trong lúc gõ một truy vấn dài, đếm số request và tìm một response xong sau một response mới hơn. Sau đó viết một bài kiểm thử dùng timer giả, resolve hai response sai thứ tự và fail trên code hiện tại."),
    ],
});
