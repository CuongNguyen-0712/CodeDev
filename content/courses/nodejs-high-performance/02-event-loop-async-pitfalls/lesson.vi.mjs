// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Event loop khi server chịu tải",
    description:
        "Trong một đợt flash sale, một lần upload của người bán làm đóng băng thanh toán của tất cả mọi người, giỏ hàng chạy 40 truy vấn tuần tự, một báo cáo nói rằng người bán kiếm được 0 và một email gửi lỗi làm crash mọi pod. Bạn sẽ học điều gì chặn event loop, cách gom lô các lệnh gọi N+1, và cách giữ cho lỗi async không kéo sập tiến trình.",

    scenario: {
        role: "Lập trình viên backend, nền tảng đơn hàng của một sàn thương mại điện tử",
        problem:
            "11:00, flash sale. p99 của POST /checkout leo từ 90 ms lên 4 s trong khi mỗi pod có một core ở mức 100%. Trace cho thấy một người bán đang upload một product feed 60 MB mà API parse ngay tại chỗ, GET /cart chạy một SELECT cho mỗi dòng giỏ hàng (một giỏ 40 món là 40 round trip tuần tự), và bản xem trước quyết toán báo cho người bán rằng họ kiếm được 0. Lúc 11:07 nhà cung cấp mail sập, một email biên nhận kiểu fire-and-forget bị reject, và các pod lần lượt crash.",
    },

    content: [
        h2("1. Sự cố"),
        p("Không handler nào trong số này tự nó chậm trong một bài kiểm thử tải với một người dùng. Đây là hai trong số đó, đã được đơn giản hóa:"),
        code("javascript", `
// Merchant product feed: up to 100 MB of JSON, parsed by the body parser
app.post("/merchant/feed", express.json({ limit: "100mb" }), async (req, res) => {
    await feeds.save(req.user.merchantId, req.body.products);
    res.status(202).end();
});

// Cart: one product lookup per line, one after another
app.get("/cart/:id", async (req, res) => {
    const cart = await carts.findById(req.params.id);
    const lines = [];
    for (const item of cart.items) {
        const product = await products.findById(item.productId);
        lines.push({ ...item, name: product.name, priceCents: product.priceCents });
    }
    res.json({ ...cart, lines });
});`, "routes.js"),
        p("Cái thứ nhất chặn: parse 60 MB JSON tốn vài trăm mili giây CPU thuần, và trong lúc nó chạy **không request nào khác trên tiến trình đó tiến thêm được bước nào**. Cái thứ hai không hề chặn - nhưng nó biến một lượt xem trang thành 41 round trip tuần tự và giữ một connection của pool suốt thời gian đó. Thêm một async callback không ai chờ và một promise rejection không ai xử lý, và bạn có trọn vẹn sự cố."),
        callout("warning", "Nhanh khi một mình, chậm khi cùng nhau",
            "Các vấn đề về event loop ẩn mình trong những bài kiểm thử một người dùng. Một bước đồng bộ 300 ms là vô hình khi một người dùng API, và cộng thêm 300 ms vào mọi request đồng thời khi một nghìn người dùng."),

        h2("2. Event loop xếp lịch code của bạn như thế nào"),
        p("Node.js chạy JavaScript của bạn trên một thread duy nhất. Công việc phải chờ - socket, file, timer, phản hồi từ database - được giao cho hệ điều hành hoặc thread pool của libuv, và khi nó hoàn tất thì một **callback** được đưa vào hàng đợi. Event loop nhặt các callback đó lên theo từng phase:"),
        image("event-loop-phases", {
            alt: "Năm phase của event loop - timers, pending, poll, check, close - trong một vòng lặp, với các microtask queue (process.nextTick, rồi tới promise job) được xả hết sau mỗi callback, và một ghi chú rằng code đồng bộ chặn mọi phase.",
            caption: "Macrotask chờ tới phase của chúng. Microtask chạy ngay khi callback hiện tại return - nextTick trước, rồi tới promise.",
        }),
        bullets([
            "**timers** - các callback `setTimeout` và `setInterval` đã hết thời gian trễ. Thời gian trễ là mức tối thiểu: một loop đang bận sẽ kích hoạt chúng muộn.",
            "**poll** - I/O đã hoàn tất: connection mới, body của request, phản hồi từ driver database. Mọi HTTP request bạn phục vụ đều bắt đầu ở đây.",
            "**check** - các callback `setImmediate`, chạy ngay sau phase poll.",
            "**Microtask** không phải là một phase. Sau mỗi callback, Node xả hết hàng đợi `process.nextTick`, rồi tới hàng đợi promise job (các callback `.then` và phần code sau mỗi `await`), và chỉ khi đó mới cho loop đi tiếp.",
        ]),
        p("Với một server, hệ quả quan trọng là mỗi request handler là một chuỗi callback. Phần code giữa hai `await` chạy mà không bị ngắt quãng; tại mỗi `await` handler tạm dừng và loop rảnh để phục vụ người khác. Thông lượng phụ thuộc vào việc giữ cho những đoạn không bị ngắt quãng đó thật ngắn."),

        h2("3. Một handler chậm làm đứng mọi request"),
        p("Trước khi đọc tiếp, hãy quyết định cái nào trong số này làm hại một request và cái nào làm hại tất cả:"),
        challenge("chal_quiz_nhp_111"),
        p("Công việc đồng bộ không bao giờ bị ngắt. Trong lúc nó chạy, không socket nào được đọc, không timer nào kích hoạt và không phản hồi nào từ database được xử lý - kể cả phản hồi cho những request khác đã nằm sẵn trong kernel. **I/O** chậm chỉ làm trễ request đang await nó; **CPU** chậm làm trễ mọi request trên tiến trình."),
        p("Những thủ phạm điển hình trong backend thanh toán và thương mại điện tử:"),
        bullets([
            "`JSON.parse` / `JSON.stringify` trên payload nhiều megabyte: product feed, file quyết toán, webhook kèm toàn bộ lịch sử đơn hàng, `res.json()` của một báo cáo khổng lồ.",
            "Crypto đồng bộ trên đường xử lý request: `crypto.pbkdf2Sync`, `scryptSync`, `bcrypt.hashSync` cho mỗi lần đăng nhập hay kiểm tra PIN. Hãy dùng các biến thể async, chúng chạy trên thread pool.",
            "Biểu thức chính quy có backtracking thảm họa trên input của người dùng (ReDoS).",
            "Dựng một file CSV, PDF hay báo cáo hàng chục nghìn hàng trong một vòng lặp.",
            "`fs.readFileSync` và các API `*Sync` khác bên ngoài code khởi động.",
        ]),
        code("javascript", `
// Looks harmless, but nested quantifiers backtrack exponentially on a near-miss:
const SKU = /^([A-Z0-9]+-?)+$/;

SKU.test("AB-12-CD-34");                    // fast
SKU.test("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123!"); // tens of seconds of CPU - one request freezes the instance

// Same intent, linear time: no ambiguous nesting
const SKU_SAFE = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;`),
        h3("Bỏ đói loop mà không chặn nó"),
        p("Một callback không cần phải chậm mới bỏ đói được server. Các callback `process.nextTick` và promise job chạy trước khi loop được phép đi tiếp, và các hàng đợi được xả cho tới khi rỗng. Code cứ liên tục đưa thêm microtask vào hàng đợi - một `nextTick` tự xếp lịch lại chính nó, hay một hàm async đệ quy không bao giờ await I/O thật - sẽ giữ loop ở ngoài phase poll mãi mãi, dù mỗi callback đều tí hon. Công việc cần lặp lại nên nằm trong `setImmediate` hoặc một timer, những thứ đi vòng lại qua loop."),
        h3("Đo nó, rồi sửa nó"),
        p("`monitorEventLoopDelay` lấy mẫu xem loop đang chạy muộn bao nhiêu. Hãy export p99 của nó bên cạnh độ trễ HTTP: khi chúng cùng tăng, nguyên nhân là CPU trên main thread, không phải database."),
        code("javascript", `
import { monitorEventLoopDelay } from "node:perf_hooks";

const loopDelay = monitorEventLoopDelay({ resolution: 20 });
loopDelay.enable();

setInterval(() => {
    metrics.gauge("event_loop_delay_p99_ms", loopDelay.percentile(99) / 1e6); // ns -> ms
    loopDelay.reset();
}, 10_000).unref();`, "lib/metrics.js"),
        p("Rồi chọn bản sửa khớp với loại công việc:"),
        bullets([
            "**Đừng làm nó trên đường xử lý request**: stream các lần upload lớn tới object storage và parse chúng trong một job chạy nền; đặt trần kích thước body (`express.json({ limit: \"1mb\" })`) trên các endpoint công khai.",
            "**Dùng API async**: `crypto.pbkdf2`, `crypto.scrypt`, `fs.promises` chạy trên thread pool của libuv thay vì main thread.",
            "**Chia phần và nhường lượt**: chia nhỏ các vòng lặp dài và `await setImmediate()` từ `node:timers/promises` giữa các phần để những request đang chờ có lượt.",
            "**Chuyển nó sang một worker thread** khi nó thật sự nặng CPU - bài 4.1 nói về worker pool.",
        ]),
        callout("tip", "Nhường lượt bằng setImmediate, không phải một promise đã resolve",
            "await Promise.resolve() hay await null chỉ đưa một microtask vào hàng đợi - loop vẫn không tới được phase poll. Nhường lượt bằng setImmediate đặt phần việc còn lại ra sau các I/O callback đang chờ sẵn."),

        h2("4. Async callback không ai chờ"),
        p("`await` tạm dừng một handler; nó không làm cho các hàm tiện ích của mảng trở thành bất đồng bộ. `forEach`, `map`, `filter` và `reduce` gọi callback của bạn một cách đồng bộ rồi đi tiếp. Một callback `async` trả về một promise ngay lập tức, và các hàm tiện ích này không làm gì với nó."),
        code("javascript", `
// Looks like it waits for every fee. It waits for none of them.
let total = 0;
orders.forEach(async (order) => {
    total += await gateway.getFee(order.id);
});
console.log(total); // 0 - the callbacks are parked at their first await`),
        bullets([
            "`forEach(async ...)` vứt bỏ các promise: code sau vòng lặp chạy trước khi bất kỳ callback nào chạy tiếp, và một rejection bên trong trở thành unhandled rejection.",
            "`await items.forEach(...)` không giúp gì - `forEach` trả về `undefined`, và await `undefined` chỉ nhường lượt đúng một lần.",
            "`map(async ...)` trả về một mảng promise, thứ hữu ích: truyền nó cho `Promise.all` và await kết quả.",
            "`reduce(async ...)` biến accumulator thành một promise; quên await nó ở bên trong sẽ tạo ra những giá trị như `[object Promise]500`.",
            "`for...of` với `await` bên trong là lựa chọn tuần tự, và là lựa chọn đúng khi các bước phải diễn ra theo thứ tự.",
        ]),
        callout("error", "Dùng lint để bắt nó",
            "@typescript-eslint/no-misused-promises (checksVoidReturn) báo một async callback được truyền vào nơi cần một hàm void - đúng trường hợp forEach - và @typescript-eslint/no-floating-promises báo những promise không được await cũng không được xử lý."),
        challenge("chal_fix_nhp_112"),

        h2("5. Await tuần tự và vấn đề N+1"),
        p("Một handler await từng lệnh gọi độc lập một sẽ trả giá bằng tổng độ trễ của chúng. Khi các lệnh gọi không phụ thuộc vào nhau, hãy khởi động chúng cùng lúc:"),
        code("javascript", `
// ~3 x 15 ms: each call waits for the previous one for no reason
const customer = await customers.findById(order.customerId);
const rate = await fx.getRate(order.currency);
const risk = await fraud.score(order);

// ~15 ms: start all three, then wait for all three
const [customer2, rate2, risk2] = await Promise.all([
    customers.findById(order.customerId),
    fx.getRate(order.currency),
    fraud.score(order),
]);`),
        p("Handler giỏ hàng có một phiên bản tệ hơn của vấn đề này: **truy vấn N+1**, một truy vấn cho giỏ hàng cộng với một truy vấn cho mỗi dòng. Chạy 40 lần tra cứu song song bằng `Promise.all` cắt giảm độ trễ nhưng vẫn gửi 40 truy vấn và chiếm tới 40 connection của pool cho một lượt xem trang duy nhất. Bản sửa thật sự là một truy vấn cho tất cả:"),
        code("sql", `
SELECT id, name, price_cents
FROM products
WHERE id = ANY($1);   -- $1 = ['p1', 'p2', ..., 'p40']`),
        p("Các hàng trả về theo thứ tự bất kỳ và những id không tồn tại đơn giản là vắng mặt, nên bên gọi phải ánh xạ chúng trở lại theo id. Viết lại mọi nơi gọi để gom id trước không phải lúc nào cũng khả thi - các lần tra cứu nằm rải rác trong helper, serializer và GraphQL resolver. Một **batch loader** (pattern được DataLoader của Facebook phổ biến) cho phép mỗi nơi gọi tiếp tục gọi `load(id)` trong khi loader biến mọi lần load được thực hiện trong cùng một tick thành một truy vấn:"),
        numbered([
            "`load(key)` lưu key cùng với một promise đang pending và trả về promise đó.",
            "Key đầu tiên của một lô mới xếp lịch một lần flush bằng `queueMicrotask`. Microtask chỉ chạy sau khi code đồng bộ hiện tại kết thúc, nên mọi `load` được thực hiện bởi `Promise.all(items.map(...))` - hoặc bởi bất kỳ code nào khác trong cùng lượt chạy - đều nhập vào lô.",
            "Tại thời điểm flush, loader lấy các key duy nhất, chia chúng thành các phần có kích thước `maxBatchSize` (một danh sách `IN` gồm 50.000 id tự nó đã là một sự cố) và gọi `batchFn(keys)` một lần cho mỗi phần.",
            "`batchFn` resolve thành các giá trị xếp thẳng hàng với các key của nó. Mỗi promise đang pending được settle từ vị trí của key tương ứng: một giá trị resolve nó, một instance `Error` chỉ reject những bên gọi của key đó, và một `batchFn` bị reject sẽ reject cả phần.",
        ]),
        code("javascript", `
// One loader per request: batching stays within the request, nothing leaks between users
app.use((req, res, next) => {
    req.loaders = {
        product: createBatchLoader(async (ids) => {
            const rows = await db.query("SELECT id, name, price_cents FROM products WHERE id = ANY($1)", [ids]);
            const byId = new Map(rows.map((row) => [row.id, row]));
            return ids.map((id) => byId.get(id) ?? new Error(\`NOT_FOUND:\${id}\`));
        }, { maxBatchSize: 500 }),
    };
    next();
});

// The cart handler: 40 load() calls in the same tick -> 1 query
const products = await Promise.all(cart.items.map((item) => req.loaders.product.load(item.productId)));`),
        challenge("chal_coding_nhp_113", "Giữ một Map cho mỗi lô đang pending (key -> promise của nó và resolve/reject) và tạo một Map mới khi lần flush bắt đầu. Settle mỗi key từ vị trí của nó trong kết quả của batchFn."),
        callout("info", "Gom lô không phải là cache",
            "Thư viện DataLoader còn memoize các key trong suốt vòng đời của loader, đó là lý do nó nên được tạo cho từng request. Nếu bạn muốn kết quả được dùng chung giữa các request, đó là một cache có quy tắc invalidate - một quyết định riêng được nói tới ở bài 3.2."),

        h2("6. Lỗi trong code đồng thời"),
        p("Một khi nhiều promise cùng đang bay (in flight) một lúc, việc xử lý lỗi thay đổi. Hãy thử trực giác của bạn trước:"),
        challenge("chal_quiz_nhp_114"),
        p("Chọn combinator theo điều bạn cần biết khi có gì đó thất bại:"),
        bullets([
            "`Promise.all` - thất bại nhanh. Reject với lỗi đầu tiên; bạn mất kết quả của mọi thứ khác, nhưng phần việc đó vẫn tiếp tục chạy.",
            "`Promise.allSettled` - chờ tất cả và trả về `{ status, value | reason }` cho mỗi phần tử. Công cụ đúng cho những job phải báo cáo mọi kết quả.",
            "`Promise.any` - lần thành công đầu tiên thắng; nó chỉ reject với một `AggregateError` nếu tất cả đều thất bại.",
            "`Promise.race` - cái settle đầu tiên thắng. Chủ yếu dùng cho timeout, cùng với một `AbortController` để bên thua thật sự bị dừng.",
        ]),
        code("javascript", `
const outcomes = await Promise.allSettled(refunds.map((r) => provider.refund(r)));

outcomes.forEach((outcome, i) => {
    if (outcome.status === "rejected") {
        logger.error({ refundId: refunds[i].id, err: outcome.reason }, "refund failed");
        reconcileQueue.add({ refundId: refunds[i].id }); // check with the provider, do not guess
    }
});`),
        h3("Unhandled rejection làm crash tiến trình"),
        p("Một promise reject trong khi chưa ai gắn handler là một **unhandled rejection**. Từ Node.js 15, mặc định là xử lý nó như một uncaught exception: tiến trình thoát, và mọi request đang bay trên instance đó thất bại theo. Trong đợt flash sale, mọi pod đều gửi email biên nhận theo cùng một cách, nên mọi pod đều crash ngay khi nhà cung cấp mail sập:"),
        code("javascript", `
// Bad: if the mail provider is down, this rejection kills the API process
sendReceiptEmail(order);

// Better: fire-and-forget, but owned (or push it to a queue - lesson 2.3)
sendReceiptEmail(order).catch((err) =>
    logger.warn({ orderId: order.id, err }, "receipt email failed")
);

// Last resort: log loudly and exit so the orchestrator replaces the instance
process.on("unhandledRejection", (reason) => {
    logger.fatal({ reason }, "unhandled rejection");
    process.exit(1);
});`),
        callout("warning", "Đừng chạy tiếp sau một unhandled rejection",
            "Một handler toàn cục ghi log rồi tiếp tục phục vụ sẽ che giấu bug và có thể để lại trạng thái dở dang (một đơn hàng đã thanh toán mà không có hàng trong sổ cái). Hãy ghi log, ngừng nhận traffic và để instance khởi động lại - bài 4.2 chỉ cách drain các request đang bay trước."),

        h2("7. Checklist"),
        bullets([
            "Giữ phần code giữa hai `await` thật ngắn: không `JSON.parse` nhiều megabyte, crypto đồng bộ, regex backtracking hay I/O `*Sync` trên đường xử lý request.",
            "Theo dõi p99 của độ trễ event loop bên cạnh độ trễ HTTP; khi cả hai cùng tăng, hãy profile main thread.",
            "Không bao giờ xếp lịch lại công việc bằng một `process.nextTick` đệ quy hay một chuỗi promise; dùng `setImmediate` hoặc một timer để I/O có lượt.",
            "Không bao giờ truyền một callback `async` cho `forEach`; dùng `map` + `Promise.all` hoặc một vòng lặp `for...of`.",
            "Chạy các await độc lập cùng lúc, và thay các lần tra cứu N+1 bằng một truy vấn `WHERE id = ANY($1)` hoặc một batch loader theo từng request có `maxBatchSize`.",
            "Dùng `Promise.allSettled` cho những lô phải báo cáo mọi kết quả; một lệnh gọi bị reject vẫn có thể đã được thực thi.",
            "Mọi promise đều được await hoặc có một `.catch()`; coi một unhandled rejection là một lần crash, không phải một cảnh báo.",
        ]),
    ],
});
