// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Async generator & phân trang lazy",
    description:
        "Một panel \"hiện 50 đơn hàng bị gắn cờ đầu tiên\" tải về 190.000 đơn hàng trước khi render được một hàng nào. Bạn sẽ học giao thức async iteration, viết async generator chỉ tải trang khi cần, và ghép map/filter/take để một lần thoát sớm cũng dừng luôn các request mạng.",

    scenario: {
        role: "Kỹ sư frontend, dashboard back-office của một sàn thương mại điện tử",
        problem:
            "Thứ Hai, 09:10. Team chống gian lận mở \"Flagged orders\", nơi lẽ ra hiện 50 đơn hàng gần nhất bị gắn cờ cần xem xét. Panel quay suốt 40 giây, tab vượt quá 900 MB và Chrome kill nó trên những chiếc laptop 8 GB của team hỗ trợ. API gateway cũng bắn cảnh báo rate limit: mỗi lần mở panel lại request toàn bộ 1.900 trang của /api/orders. Panel lúc nào cũng chỉ hiển thị 50 hàng.",
    },

    content: [
        h2("1. Sự cố"),
        p("Panel được xây trên một helper trông vô hại lúc code review. Nó gom mọi trang vào một mảng, rồi filter và slice:"),
        code("javascript", `
async function fetchAllOrders() {
    const all = [];
    let cursor = null;
    do {
        const res = await fetch(\`/api/orders?cursor=\${cursor ?? ""}&limit=100\`);
        const page = await res.json();     // { items, nextCursor }
        all.push(...page.items);
        cursor = page.nextCursor;
    } while (cursor);
    return all;
}

const flagged = (await fetchAllOrders())
    .filter((order) => order.flagged)
    .slice(0, 50);
render(flagged);`, "flaggedOrders.js"),
        p("Ba vấn đề ẩn trong mấy dòng này:"),
        bullets([
            "**Eager**: cả 1.900 request chạy xong trước khi hàng đầu tiên được hiện, dù ba trang đầu đã chứa đủ 50 đơn hàng bị gắn cờ.",
            "**Bộ nhớ không giới hạn**: 190.000 object đơn hàng nằm trong `all`, rồi thêm lần nữa trong bản sao đã filter. Bộ nhớ tăng theo kích thước database, không theo những gì người dùng nhìn thấy.",
            "**Không có cách dừng**: đóng panel không dừng vòng lặp. Nó tiếp tục dội vào API ở chế độ nền cho đến trang cuối cùng.",
        ]),
        p("Thứ panel cần là một chuỗi được bên tiêu thụ **kéo** (pull): tải một trang khi có ai đó xin phần tử kế tiếp, và dừng ngay khi không còn ai xin nữa. JavaScript có đúng thứ đó: async iterator."),
        callout("warning", "Mảng là hình dạng sai cho dữ liệu không giới hạn",
            "Trả về một mảng nghĩa là: \"Tôi đã sinh xong mọi thứ\". Với một feed, một log, một lượt tìm kiếm qua API hay một lần export, bên sinh dữ liệu không nên xong trước - bên tiêu thụ quyết định nó cần bao nhiêu."),

        h2("2. Giao thức async iteration"),
        p("Một object là **async iterable** khi nó có phương thức `[Symbol.asyncIterator]()` trả về một **async iterator**: một object có `next()` trả về promise của `{ value, done }`. Hai phương thức không bắt buộc quan trọng cho việc dọn dẹp: `return()` (bên tiêu thụ dừng sớm) và `throw()`."),
        code("javascript", `
// A hand-written async iterable over a numbered feed - no generator yet.
function countdown(from, delayMs) {
    return {
        [Symbol.asyncIterator]() {
            let current = from;
            return {
                async next() {
                    if (current < 0) return { value: undefined, done: true };
                    await new Promise((resolve) => setTimeout(resolve, delayMs));
                    return { value: current--, done: false };
                },
                async return() {
                    console.log("consumer stopped early");
                    return { value: undefined, done: true };
                },
            };
        },
    };
}

for await (const n of countdown(3, 100)) {
    console.log(n);          // 3, 2, 1 ...
    if (n === 1) break;      // ... break calls return()
}`),
        p("`for await...of` làm bốn việc cho bạn: gọi `[Symbol.asyncIterator]()`, await mọi `next()`, dừng khi `done` là `true`, và gọi `return()` khi vòng lặp bị rời sớm. Nó cũng chạy được trên sync iterable thông thường chứa promise (một mảng các lời gọi `fetch`), await từng phần tử theo thứ tự."),
        callout("info", "Kéo, không phải đẩy",
            "Không có gì xảy ra giữa hai lần gọi next(). Bên tiêu thụ đặt nhịp: một renderer chậm chỉ đơn giản là xin thưa hơn, và bên sinh dữ liệu không làm việc gì trước nó. Đó là tính chất mà sự cố kia thiếu."),

        h2("3. Async generator: iterator không cần boilerplate"),
        p("Viết `next()` và `return()` bằng tay rất dễ sai. Một `async function*` dựng iterator cho bạn: `await` hoạt động như bình thường, mỗi `yield` trao một giá trị cho bên tiêu thụ rồi **tạm dừng** hàm cho đến lần gọi `next()` kế tiếp."),
        code("javascript", `
// Offset/limit API (the older audit-log endpoint). The cursor API in the
// challenge below works the same way, with nextCursor instead of offset.
async function* auditLog({ pageSize = 200, signal } = {}) {
    let offset = 0;
    while (true) {
        const res = await fetch(\`/api/audit-log?offset=\${offset}&limit=\${pageSize}\`, { signal });
        if (!res.ok) throw new Error(\`audit-log HTTP \${res.status}\`);
        const rows = await res.json();

        for (const row of rows) yield row;   // suspends here until the consumer pulls again

        if (rows.length < pageSize) return;  // a short page is the last one
        offset += rows.length;
    }
}

for await (const entry of auditLog()) {
    if (entry.action === "refund.approved") {
        highlight(entry);
        break;                               // no further pages are requested
    }
}`, "auditLog.js"),
        bullets([
            "Gọi `auditLog()` **không** chạy dòng nào của thân hàm. Nó trả về một generator object; request đầu tiên được gửi ở lần `next()` đầu tiên.",
            "Mỗi lúc chỉ một trang nằm trong bộ nhớ: `rows` của trang hiện tại.",
            "`yield*` chuyển giao việc duyệt cho một iterable khác, nên `yield* rows` là dạng ngắn hơn của vòng `for...of` bên trong.",
            "Lỗi thì bình thường: một `fetch` bị reject khiến `next()` đang chờ reject, và vòng `for await` throw ở phía bên tiêu thụ.",
        ]),
        callout("tip", "Ưu tiên cursor hơn offset",
            "Với phân trang offset, một hàng được chèn lên đầu trong lúc người dùng cuộn sẽ đẩy mọi trang sau lệch đi một: bạn thấy một hàng trùng hoặc bỏ sót một hàng. Một cursor opaque (\"tiếp tục sau id o-48213\") vẫn ổn định khi dữ liệu thay đổi, và server có thể phục vụ nó từ một index."),

        h2("4. Thoát sớm: break, return() và finally"),
        p("Khi bên tiêu thụ rời vòng lặp bằng `break`, `return` hoặc một exception, `for await` gọi `return()` của generator. Generator tiếp tục tại `yield` đang tạm dừng **như thể ở đó có một câu lệnh return**: code sau `yield` không chạy, nhưng mọi khối `finally` bao quanh thì có. Đó là nơi việc dọn dẹp nằm."),
        code("javascript", `
async function* liveOrders(signal) {
    const socket = new WebSocket("wss://example.com/orders");
    const inbox = createInbox(socket);          // buffers messages until pulled
    try {
        while (!signal.aborted) {
            yield await inbox.next();
        }
    } finally {
        socket.close();                          // runs on break, on throw and on normal end
        console.log("orders socket closed");
    }
}`),
        p("Hai hệ quả dễ bị bỏ sót lúc code review:"),
        numbered([
            "Nếu bạn duyệt **thủ công** bằng `it.next()` rồi thôi không gọi nữa, sẽ không ai gọi `return()`: `finally` không bao giờ chạy và socket vẫn mở. Hoặc dùng `for await`, hoặc tự gọi `await it.return()` trong một `finally` của riêng bạn.",
            "Một generator **chưa bao giờ bắt đầu** (chưa có `next()` nào) chưa đi vào khối `try`, nên `return()` kết thúc nó mà không chạy `finally`. Hãy lấy tài nguyên bên trong thân generator, không phải trước khi nó được tạo.",
        ]),
        challenge("chal_quiz_js_411"),

        h2("5. Ghép các helper lazy: map, filter, take"),
        p("Vì mỗi tầng chỉ kéo những gì tầng sau xin, các async generator nhỏ có thể được nối thành một pipeline - bản async tương đương với `array.filter().map().slice()`, mà không tạo ra các mảng."),
        code("javascript", `
async function* map(source, fn) {
    for await (const item of source) yield fn(item);
}

async function* filter(source, predicate) {
    for await (const item of source) {
        if (await predicate(item)) yield item;
    }
}

// The panel, rebuilt as a pull-based pipeline
const rows = take(map(filter(paginate(fetchOrdersPage), isFlagged), toRow), 50);
for await (const row of rows) table.append(row);`, "pipeline.js"),
        flow("pull", {
            alt: "Một chuỗi gồm for await, take(50), filter, map, paginate và Orders API. next() đi về phía API, API chỉ bị hỏi trang 1 ở lần kéo đầu tiên, rồi đến trang 2 và 3 khi bên tiêu thụ cần thêm hàng. Khi take đã có 50 hàng, return() lan tới paginate; trang 4 đến 1.900 không bao giờ được request.",
            caption: "Bên tiêu thụ điều khiển pipeline. Khi take() đã có 50 hàng, lần thoát sớm lan xuống cả chuỗi và không trang nào được request thêm.",
            poster: "lazy-pagination-pull",
            text: {
                title: "Bên tiêu thụ kéo, các trang theo sau",
                "links.pages-api": "tải trang",
                "steps.0.caption": "Pipeline đã được dựng, nhưng việc gọi nó không chạy thân generator nào. Chưa có gì được request.",
                "steps.1.caption": "next() đầu tiên đi xuống dọc chuỗi. Chỉ đến lúc này paginate mới gửi request đầu tiên, cho trang 1.",
                "steps.1.beats.3.effect": "trang 1",
                "steps.2.caption": "Trang trả về và các hàng được yield từng cái một, mỗi cái là câu trả lời cho một next().",
                "steps.2.beats.0.effect": "1 trang trong bộ nhớ",
                "steps.2.beats.3.effect": "hàng 1",
                "steps.3.caption": "Phần lớn hàng không được gắn cờ, nên filter cứ kéo tiếp: trang 2 và 3 chỉ được tải khi bên tiêu thụ vẫn còn thiếu hàng.",
                "steps.3.beats.0.effect": "trang 2, rồi trang 3",
                "steps.3.beats.1.effect": "đang kéo hàng",
                "steps.4.caption": "take đã có đủ 50 hàng nên thoát khỏi vòng lặp: return() lan tới paginate và finally của nó chạy. Trang 4 đến 1.900 không bao giờ được request.",
                "steps.4.beats.0.effect": "50 hàng, return()",
                "steps.4.beats.2.effect": "finally chạy",
            },
        }),
        p("Tầng cuối, `take`, là tầng khiến pipeline hữu hạn, và nó dễ sai một cách tinh vi đến bất ngờ:"),
        bullets([
            "Nó phải dừng **trước khi** xin source phần tử thứ n + 1. Kéo thêm một phần tử có thể nghĩa là thêm một request trang - cho mỗi lần mở panel.",
            "Nó phải rời vòng `for await` của mình (không chỉ thôi yield) để `return()` đến được source và các khối `finally` của source chạy.",
            "`take(source, 0)` không được đụng tới source chút nào.",
        ]),
        challenge("chal_coding_js_412", "Trong paginate, lặp cho đến khi nextCursor là null - một mảng items rỗng không phải là điểm kết thúc. Trong take, quyết định đã xong hay chưa ngay sau khi yield, không phải ở đầu vòng lặp kế tiếp."),
        callout("info", "Helper có sẵn",
            "Sync iterator đã có thêm các helper như Iterator.prototype.map, filter và take trong ES2025. Các bản async vẫn còn là một đề xuất TC39, nên với async iterable bạn hoặc tự viết những generator nhỏ này, hoặc dùng một thư viện. Array.fromAsync(iterable) gom một async iterable thành mảng - chỉ dùng khi biết chắc kết quả nhỏ, hoặc sau take()."),

        h2("6. Các vấn đề khi chạy production"),
        h3("Hủy"),
        p("Truyền một `AbortSignal` vào generator và tiếp xuống `fetch`. Khi người dùng đóng panel, abort signal sẽ reject request đang bay (in flight), `next()` đang chờ reject, và vòng `for await` thoát theo đường lỗi - với các khối `finally` của generator chạy trên đường ra."),
        code("javascript", `
const controller = new AbortController();
panel.onClose(() => controller.abort());

try {
    const pages = paginate((cursor) => fetchOrdersPage(cursor, { signal: controller.signal }));
    for await (const row of take(filter(pages, isFlagged), 50)) table.append(toRow(row));
} catch (error) {
    if (error.name !== "AbortError") throw error;
}`),
        h3("Độ trễ và tính lazy"),
        p("Một generator lazy tuyệt đối sẽ chờ mạng ở mọi ranh giới trang. Nếu UI render trang nhanh hơn API trả lời, bạn có thể tải trước **một** trang: khởi động `fetchPage` kế tiếp trước khi yield các phần tử hiện tại, và await nó sau đó. Hãy giữ phần tải trước có giới hạn - một trang, không phải \"mọi trang song song\" - nếu không bạn sẽ tái tạo lại sự cố."),
        h3("Mỗi generator một bên tiêu thụ"),
        p("Một generator object là một cursor dùng một lần. Hai component cùng duyệt một object sẽ giành phần tử của nhau, và component đầu tiên `break` sẽ đóng nó cho cả hai. Hãy cho mỗi bên tiêu thụ một lời gọi `paginate(...)` riêng, hoặc đặt một hàng đợi tường minh giữa bên sinh và các bên tiêu thụ (chủ đề của một bài sau trong chương này)."),
        callout("tip", "Nút \"Load more\"",
            "Giữ iterator trong state của component và kéo 50 phần tử kế tiếp khi người dùng bấm: const batch = await Array.fromAsync(take(iterator, 50)). Vì take() đóng source của nó khi dừng sớm, hãy bọc iterator dùng chung để return() bị bỏ qua cho những lần đọc từng phần này, và đóng iterator thật khi component unmount."),

        h2("7. Checklist"),
        bullets([
            "Collection lớn hoặc không giới hạn từ API là async iterable, không phải mảng: bên tiêu thụ quyết định đọc bao nhiêu.",
            "Viết bên sinh dữ liệu bằng `async function*`; chỉ tải trang kế tiếp khi trang hiện tại đã dùng hết.",
            "Kết thúc theo tín hiệu của server (`nextCursor === null`, một trang ngắn), không bao giờ chỉ dựa vào một trang rỗng.",
            "Đặt việc dọn dẹp (socket, reader, lock) trong `finally`, và lấy tài nguyên bên trong thân generator.",
            "Tiêu thụ bằng `for await`, để `break`, `return` và exception gọi `return()` giúp bạn; khi duyệt thủ công, hãy gọi `it.return()` trong `finally` của riêng bạn.",
            "Làm cho `take(n)` dừng mà không kéo phần tử thứ n + 1; truyền một `AbortSignal` xuống `fetch` để hủy.",
            "Tải trước nhiều nhất một số trang có giới hạn, và không bao giờ chia sẻ một generator object giữa các bên tiêu thụ.",
        ]),
    ],
});
