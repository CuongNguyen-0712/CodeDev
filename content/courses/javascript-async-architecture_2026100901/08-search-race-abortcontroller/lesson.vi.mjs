// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Race condition khi tìm kiếm & AbortController",
    description:
        "Response không về theo thứ tự bạn gửi request. Bạn sẽ học vì sao một response tìm kiếm cũ và chậm ghi đè lên một response mới hơn, sửa nó bằng pattern request mới nhất thắng (latest-request-wins) dựa trên AbortController, chuyển sang request id khi công việc không hủy được, và đảm bảo không gì được render sau khi component đã biến mất.",

    scenario: {
        role: "Kỹ sư frontend, cổng tài liệu của một nền tảng cho lập trình viên",
        problem:
            "Ô tìm package trên cổng tài liệu hiện kết quả không khớp với từ khóa. Một người dùng gõ \"react\" và nhận danh sách cho \"reac\" - gồm cả \"reactive-cache\" và \"reach-router\" - trong khi ô nhập vẫn ghi \"react\". Các bản session replay cho thấy nó xảy ra ở 3,8% lượt tìm kiếm trên di động và gần như không bao giờ trên Wi-Fi văn phòng. Thêm nữa, đóng lớp phủ tìm kiếm khi một request đang bay (in flight) sẽ log một lần cập nhật state trên một component đã unmount, và mỗi lần gõ phím đều tải về trọn một trang kết quả 80 KB mà không ai sẽ nhìn thấy.",
    },

    content: [
        h2("1. Sự cố: câu trả lời chậm thắng"),
        p("Ô tìm kiếm bắn một request ở mỗi sự kiện input (debounce ở bài 5.1 sẽ đến sau trong khóa học; nó giảm số request nhưng, như bạn sẽ thấy, không sửa được bug này). Code là phiên bản mà hầu hết chúng ta viết đầu tiên:"),
        code("javascript", `
const input = document.querySelector("#package-search");

input.addEventListener("input", async () => {
    const query = input.value;
    try {
        const res = await fetch(\`/api/packages?q=\${encodeURIComponent(query)}\`);
        renderResults(await res.json());
    } catch (error) {
        renderError(error);
    }
});`, "packageSearch.js"),
        p("Từng request riêng lẻ đều đúng. Bug nằm **giữa** các request: không gì nối một response với từ khóa đang hiện trên màn hình lúc nó về tới. Hãy dự đoán người dùng nhìn thấy gì."),
        challenge("chal_quiz_js_321"),

        h2("2. Vì sao response về không theo thứ tự"),
        p("Độ trễ của request không phải là thuộc tính của thứ tự request. Từ khóa ngắn hơn khớp nhiều package hơn, nên \"reac\" là một truy vấn lớn hơn, chậm hơn \"react\"; một request có thể rơi vào một node cache nguội, chờ một slot trong pool kết nối của trình duyệt, hay bị mất gói tin trên đường truyền di động. Trên Wi-Fi văn phòng, mọi request mất 40 ms và cuộc đua là vô hình. Trên 4G với độ trễ 300-1500 ms, nó xảy ra vài lần mỗi ngày với mỗi người dùng."),
        image("search-race-timeline", {
            alt: "Dòng thời gian của hai request. reac bắt đầu ở 0 ms và mất 900 ms; react bắt đầu ở 150 ms và mất 200 ms. Không có hủy, màn hình hiện kết quả react ở 350 ms và bị kết quả reac cũ ghi đè ở 900 ms. Với latest-request-wins, request reac bị abort ở 150 ms khi react bắt đầu, và kết quả react ở lại trên màn hình.",
            caption: "Không có hủy, response cuối cùng thắng. Với latest-request-wins, request cuối cùng thắng.",
        }),
        flow("stale", {
            alt: "Một dòng thời gian 900 ms. Request reac bắt đầu ở 0 ms và mất 900 ms; request react bắt đầu ở 150 ms và mất 200 ms. Không có abort, kết quả react hiện ở 350 ms và kết quả reac cũ ghi đè lên chúng ở 900 ms. Có abort, reac bị hủy ở 150 ms và kết quả react được giữ lại.",
            caption: "Không hủy request thì phản hồi cuối cùng thắng. Với latest-request-wins, request cuối cùng thắng.",
            text: {
                "title": "Phản hồi chậm thắng",
                "lanes.screen": "không abort",
                "lanes.abort": "có abort",
                "events.0.label": "bắt đầu",
                "events.1.label": "bắt đầu",
                "events.3.label": "phản hồi",
                "events.4.label": "kết quả react",
                "events.5.label": "kết quả react",
                "events.6.label": "reac cũ", "spans.0.label": "request chậm", "spans.1.label": "request nhanh",
                "steps.0.caption": "Người dùng gõ reac, rồi react ở 150 ms. Request reac mất 900 ms, request react mất 200 ms. Với latest-request-wins, reac bị abort ở 150 ms.",
                "steps.1.caption": "Phản hồi react đến trước, ở 350 ms, và cả hai màn hình hiện kết quả react.",
                "steps.2.caption": "Không hủy request, phản hồi reac cũ đến ở 900 ms và ghi đè màn hình. Có abort, nó không bao giờ đến, và kết quả react được giữ lại.",
            },
        }),
        p("Còn một cái giá thứ hai, lặng lẽ hơn: request cho \"reac\" vẫn tiếp tục tải 80 KB của nó sau khi người dùng đã chuyển sang từ khóa khác. Trên kết nối chậm, các request cũ tranh băng thông với request quan trọng, khiến request hiện tại chậm hơn và cuộc đua càng dễ xảy ra."),
        callout("info", "Đây không phải một điểm kỳ quặc của JavaScript",
            "Mọi UI phát ra các request async chồng lấn nhau cho cùng một phần state đều có cuộc đua này: typeahead, bộ lọc, tab tải dữ liệu, phân trang, chuyển route. Cách sửa luôn là cùng một quy tắc - chỉ request mới nhất được cập nhật state."),

        h2("3. Latest-request-wins với AbortController"),
        p("Một `AbortController` là một công tắc hủy dùng một lần. `signal` của nó được truyền cho công việc mà bạn muốn có thể hủy; `controller.abort()` bật công tắc. `fetch` lắng nghe signal: nó đóng kết nối, ngừng tải body và reject với một `AbortError` - kể cả khi lệnh abort xảy ra trong lúc bạn đang đọc `res.json()`."),
        code("javascript", `
let inflight = null;

input.addEventListener("input", async () => {
    const query = input.value;

    inflight?.abort();                        // 1. cancel the previous request
    const controller = new AbortController();
    inflight = controller;

    try {
        const res = await fetch(\`/api/packages?q=\${encodeURIComponent(query)}\`, {
            signal: controller.signal,        // 2. let fetch observe the cancellation
        });
        const packages = await res.json();
        if (controller.signal.aborted) return; // 3. superseded while parsing: drop it
        renderResults(packages);
    } catch (error) {
        if (controller.signal.aborted) return; // 4. a cancelled request is not an error
        renderError(error);
    }
});`, "packageSearch.js"),
        numbered([
            "**Abort trước khi bắt đầu.** Request mới thay thế request trước, nên hãy hủy request trước đi đã. Abort một request đã xong là một no-op vô hại.",
            "**Truyền signal đi khắp nơi.** Cho `fetch`, và cho mọi thứ khác chấp nhận nó - các helper của riêng bạn cũng nên nhận một tùy chọn `signal`.",
            "**Kiểm tra `signal.aborted` sau mỗi `await`.** Lệnh abort có thể đến sau bước cuối cùng hủy được: JSON đã được parse xong, hoặc công việc vốn không hủy được. Phép kiểm tra khiến kết quả biến mất bất kể lệnh abort rơi vào đâu.",
            "**Coi việc hủy là im lặng.** Đừng bao giờ hiện \"Something went wrong\" chỉ vì người dùng gõ thêm một chữ cái.",
        ]),
        p("Việc hủy chỉ hoạt động nếu mọi tầng đều truyền signal xuống. Một helper ở tầng dữ liệu lặng lẽ bỏ rơi signal sẽ biến mọi lệnh abort thành \"thôi chờ\" thay vì \"thôi tải\":"),
        code("javascript", `
export async function searchPackages(query, { signal } = {}) {
    const res = await fetch(\`/api/packages?q=\${encodeURIComponent(query)}\`, { signal });
    if (!res.ok) throw Object.assign(new Error(\`HTTP \${res.status}\`), { status: res.status });
    const { items } = await res.json();            // the body read is aborted too
    signal?.throwIfAborted();                      // and so is any work after it
    return items.map(toSearchResult);
}`, "api/packages.js"),
        p("Các thư viện theo cùng quy ước: axios nhận `{ signal }`, và TanStack Query truyền một `signal` cho query function của bạn và abort nó khi query key thay đổi hoặc component unmount - miễn là bạn chuyển tiếp nó cho `fetch`."),
        callout("warning", "Kiểm tra signal, không chỉ tên lỗi",
            "if (error.name === \"AbortError\") chỉ đúng với reason mặc định. controller.abort(reason) khiến fetch reject với reason đó, và AbortSignal.timeout() reject với một TimeoutError. controller.signal.aborted là true trong mọi trường hợp này - và nó cho bạn biết đây là request do CHÍNH BẠN hủy, chứ không phải một request tự lỗi."),
        h3("Timeout và kết hợp signal"),
        p("Cùng cơ chế đó cho bạn timeout. `AbortSignal.timeout(ms)` abort sau một khoảng trễ, và `AbortSignal.any([...])` kết hợp các signal - request dừng khi người dùng thay thế nó **hoặc** khi nó mất quá lâu:"),
        code("javascript", `
const res = await fetch(url, {
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
});
// controller.signal aborted  -> superseded: ignore silently
// timeout fired              -> TimeoutError: show "Search is slow, try again"`),

        h2("4. Khi bạn không thể hủy: request id"),
        p("Không phải thứ gì cũng nhận signal. Một phép tính trong Web Worker, một truy vấn IndexedDB, một phương thức SDK bên thứ ba hay một message WebSocket không thể bị abort - câu trả lời sẽ về dù thế nào đi nữa. Trong trường hợp đó bạn không dừng được công việc, nhưng vẫn có thể từ chối kết quả của nó: đánh số cho mỗi request và chỉ áp dụng một kết quả nếu nó thuộc về request mới nhất."),
        code("javascript", `
let latestId = 0;

async function search(query) {
    const id = ++latestId;                    // captured when the request starts
    const packages = await searchIndex.query(query);  // cannot be aborted
    if (id !== latestId) return;              // a newer search started meanwhile
    renderResults(packages);
}`, "localSearch.js"),
        bullets([
            "**Lưu id khi request bắt đầu**, trong một biến cục bộ, và so sánh khi kết quả về tới. Bài 6.2 biến đúng điều này thành một máy trạng thái bỏ qua các sự kiện cũ theo id.",
            "**Abort khi có thể, luôn kiểm tra id hoặc `signal.aborted`.** Abort tiết kiệm băng thông và công việc của server; phép kiểm tra đảm bảo tính đúng đắn.",
            "**Đừng abort thao tác ghi để hoàn tác nó.** Abort một `POST` chỉ khiến trình duyệt thôi chờ - server có thể đã áp dụng nó rồi. Việc hủy dành cho thao tác đọc và cho công việc mà bạn không còn muốn kết quả nữa.",
        ]),

        h2("5. Dọn dẹp: unmount, đóng, chuyển trang"),
        p("Lớp phủ tìm kiếm có thể bị đóng khi một request đang bay. Không có dọn dẹp, response về muộn hơn và render vào một component không còn tồn tại - tốt nhất là một request lãng phí, tệ nhất là một lần crash hoặc một thoáng UI cũ. Quy tắc: thứ gì khởi động một request thì sở hữu controller của nó và abort nó khi biến mất."),
        code("javascript", `
useEffect(() => {
    if (!query) return;
    const controller = new AbortController();

    fetch(\`/api/packages?q=\${encodeURIComponent(query)}\`, { signal: controller.signal })
        .then((res) => res.json())
        .then((packages) => { if (!controller.signal.aborted) setResults(packages); })
        .catch((error) => { if (!controller.signal.aborted) setError(error); });

    return () => controller.abort();          // runs on unmount AND before the next query
}, [query]);`, "PackageSearch.jsx"),
        p("Hàm cleanup của React chạy cả khi component unmount lẫn trước khi effect chạy lại cho một `query` mới, nên chỉ một dòng này cho bạn cả latest-request-wins lẫn an toàn khi unmount. Trong môi trường phát triển, StrictMode mount mọi component hai lần - bạn sẽ thấy request đầu tiên bị hủy trong tab Network, đó là cleanup đang làm đúng việc của nó."),
        p("Ngoài React, hãy bọc pattern này trong một controller nhỏ có `dispose()` rõ ràng. Đó là thứ cổng tài liệu đang dùng - và phiên bản đã được đưa lên vẫn để lọt kết quả cũ:"),
        challenge("chal_fix_302", "Abort controller trước đó trước khi tạo controller mới, và truyền signal mới cho search. Sau await - ở cả đường thành công lẫn đường lỗi - return lặng lẽ nếu signal của request này đã bị abort. dispose() phải abort request đang bay, không chỉ quên nó đi."),
        callout("tip", "Một signal cho cả vòng đời",
            "Một component có thể tạo một AbortController cho cả vòng đời của nó và truyền signal cho các lời gọi fetch, addEventListener(type, handler, { signal }) và các helper async của riêng bạn. Khi đó một lệnh abort() lúc dỡ bỏ sẽ hủy request và gỡ listener cùng một lúc - bài 5.3 xây tiếp trên ý này."),

        h2("6. Checklist"),
        bullets([
            "Mọi state UI được tải bất đồng bộ đều có quy tắc cho các request chồng lấn: chỉ request mới nhất được cập nhật nó.",
            "Khởi động một request mới sẽ abort request trước đó; signal được truyền cho `fetch` và cho các helper của riêng bạn.",
            "Sau mỗi `await`, kết quả bị bỏ nếu signal của request này đã bị abort; việc hủy không bao giờ hiện lỗi.",
            "Công việc không hủy được được gắn một request id lưu lúc bắt đầu; kết quả cũ bị bỏ qua.",
            "Component và controller abort các request đang bay của chúng khi unmount, đóng và chuyển trang.",
            "Timeout dùng `AbortSignal.timeout()` kết hợp với signal của người dùng qua `AbortSignal.any()`, và được báo cáo khác với việc hủy.",
            "Thao tác ghi không bao giờ được \"hủy\" bằng cách abort; thay vào đó chúng được làm cho idempotent.",
        ]),
    ],
});
