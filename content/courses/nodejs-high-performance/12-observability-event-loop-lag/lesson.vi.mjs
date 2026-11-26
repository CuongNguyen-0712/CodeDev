// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Observability: độ trễ event loop, p99 & load shedding",
    description:
        "Dashboard nói checkout trung bình 92 ms trong khi khách hàng bị timeout. Học vì sao số trung bình nói dối, tự tính bách phân vị, đo độ trễ event loop, gắn metric RED và log theo từng request, và bảo vệ service bằng một load shedder thất bại nhanh thay vì xếp hàng.",

    scenario: {
        role: "Lập trình viên backend đang trực sự cố cho service checkout của một sàn thương mại điện tử",
        problem:
            "Black Friday, 20:00. Bảng Grafana cho thấy độ trễ checkout ở mức trung bình 92 ms êm ả và CPU ở 60%. Trong khi đó bộ phận hỗ trợ ngập ticket: \"Spinner thanh toán quay, rồi báo lỗi\". App di động bỏ cuộc sau 2,5 s và thử lại, và mỗi lần thử lại cộng thêm tải. Tới 20:20 các instance bận tới mức ngay cả mức trung bình 92 ms cũng leo lên 4 s, health check fail và autoscaler restart các pod ngay giữa đỉnh tải. Không ai nhìn các metric trên bảng mà thấy trước được điều đó.",
    },

    content: [
        h2("1. Sự cố"),
        p("Sau đó, log request thô kể một câu chuyện khác với dashboard. Trong 10.000 lần checkout ở năm phút trước khi sụp đổ, 9.850 lần là nhanh - và 150 lần mất khoảng 3 giây, chờ sau các lần tính lại giỏ hàng nặng CPU trên cùng event loop. 150 khách hàng đó chạm timeout của app, thử lại, và nhân đôi tải lên đúng những instance vốn đã bị tụt lại."),
        p("Có ba thứ bị thiếu: một con số độ trễ cho thấy cái đuôi chậm, một tín hiệu rằng chính event loop đang tụt lại, và một cơ chế nói \"không\" thật nhanh khi instance quá tải thay vì để request xếp hàng cho tới khi chúng timeout."),
        callout("info", "Bạn sẽ xây dựng gì",
            "Một hàm tính bách phân vị theo nearest rank, một bộ theo dõi độ trễ event loop, các metric RED với log theo từng request, và một load shedder trả về 503 trước khi một instance quá tải làm mọi thứ tệ hơn."),

        h2("2. Vì sao số trung bình nói dối"),
        p("Số trung bình trộn mọi request thành một con số. Khi độ trễ có hai quần thể - một đa số nhanh và một thiểu số chậm - số trung bình không mô tả được bên nào: nó nằm sát nhóm nhanh và che mất nhóm chậm chậm tới mức nào."),
        image("latency-distribution", {
            alt: "Histogram của 10.000 độ trễ checkout: phần lớn request nằm giữa 25 và 100 ms, 150 request nằm giữa 2,5 và 5 giây. avg 92 ms, p50 45 ms, p95 90 ms, p99 3.000 ms, timeout của app ở 2,5 s.",
            caption: "avg và p95 nằm trong nhóm nhanh. Chỉ p99 rơi vào cái đuôi nơi các timeout xảy ra.",
        }),
        p("Một **bách phân vị** trả lời một câu hỏi hay hơn: \"X% request chậm nhất đã chạm tới độ trễ nào?\" p50 (trung vị) là request điển hình, p95 và p99 là cái đuôi. Với 1.000 request mỗi giây, một p99 tệ nghĩa là mười khách hàng không hài lòng **mỗi giây**."),
        h3("Định nghĩa nearest-rank"),
        p("Có vài cách tính một bách phân vị từ các mẫu thô. Cách đơn giản nhất, và là cách dùng trong khóa học này, là **nearest rank** (hạng gần nhất): sắp xếp n mẫu theo thứ tự tăng dần và lấy mẫu ở hạng tính từ 1 là `ceil(p / 100 * n)` (ít nhất là hạng 1). Kết quả luôn là một giá trị đã thật sự được quan sát."),
        p("Ví dụ minh họa với năm mẫu `[40, 310, 55, 48, 62]`: sau khi sắp xếp chúng là `40, 48, 55, 62, 310`. Với p50, hạng là `ceil(2.5) = 3`, nên p50 là 55. Với p99, hạng là `ceil(4.95) = 5`, nên p99 là 310 - một request chậm trong năm request chính là thứ p99 có nhiệm vụ làm lộ ra."),
        callout("warning", "Sắp xếp số như số",
            "Array.prototype.sort() không có comparator sẽ so sánh chuỗi, nên [1200, 35, 400].sort() cho ra [1200, 35, 400]. Luôn truyền (a, b) => a - b - và sắp xếp một bản sao, vì bên gọi có thể vẫn cần các mẫu theo thứ tự tới."),
        challenge("chal_coding_nhp_422"),
        p("Trong production bạn hiếm khi giữ lại mọi mẫu. Các thư viện metric ghi **histogram** - các bộ đếm theo từng bucket độ trễ - và ước lượng bách phân vị từ các bucket. Số đếm của bucket có thể cộng lại giữa các instance; bách phân vị thì không."),

        h2("3. Đo chính event loop"),
        p("Độ trễ của request cho bạn biết người dùng đang chờ. **Độ trễ event loop** cho bạn biết vì sao: nó đo xem timer và callback I/O chạy muộn bao nhiêu so với lúc chúng đến hạn. Khi nó tăng, mọi request trên tiến trình đó phải chờ trước khi handler của nó kịp bắt đầu - bất kể handler nhanh tới đâu."),
        code("javascript", `
const { monitorEventLoopDelay, performance } = require("node:perf_hooks");

const delay = monitorEventLoopDelay({ resolution: 10 }); // samples every 10 ms
delay.enable();

let lastElu = performance.eventLoopUtilization();
let lagP99Ms = 0; // read by the load shedder (section 5)

setInterval(() => {
    const elu = performance.eventLoopUtilization(lastElu); // busy fraction since last tick
    lastElu = performance.eventLoopUtilization();

    lagP99Ms = delay.percentile(99) / 1e6;                 // histogram values are in nanoseconds
    logger.info({
        msg: "event_loop",
        lagP50Ms: +(delay.percentile(50) / 1e6).toFixed(1),
        lagP99Ms: +lagP99Ms.toFixed(1),
        lagMaxMs: +(delay.max / 1e6).toFixed(1),
        utilization: +elu.utilization.toFixed(2),          // 0..1, 1 = never idle
    });
    delay.reset();
}, 5_000).unref();

module.exports.getLagP99Ms = () => lagP99Ms;`, "src/observability/eventLoop.js"),
        bullets([
            "**p99 của độ trễ event loop dưới ~20 ms** là bình thường với một API. Các giá trị kéo dài từ 100 ms trở lên nghĩa là có việc CPU, áp lực GC hoặc lệnh gọi đồng bộ trên main thread (bài 4.1).",
            "**Event loop utilization** gần 1 nghĩa là event loop không bao giờ rỗi: tiến trình đã bão hòa ngay cả khi CPU của máy trông vừa phải.",
            "`collectDefaultMetrics()` của `prom-client` export cùng dữ liệu đó dưới tên `nodejs_eventloop_lag_p99_seconds`, kèm các metric về GC và heap.",
        ]),
        challenge("chal_quiz_nhp_421"),

        h2("4. Metric RED và log bạn ghép nối được"),
        p("Với mọi service, ba metric về request trả lời phần lớn câu hỏi khi trực sự cố - phương pháp **RED**: **R**ate (số request mỗi giây), **E**rrors (số request thất bại mỗi giây) và **D**uration (một histogram độ trễ). Ghi chúng một lần, trong middleware, gắn label theo route và status:"),
        code("javascript", `
const client = require("prom-client");

const httpDuration = new client.Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP request duration",
    labelNames: ["method", "route", "status"],
    buckets: [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5], // include your client timeout as a bucket edge
});

app.use((req, res, next) => {
    const stop = httpDuration.startTimer();
    res.on("finish", () => {
        // route template, never the raw URL: /orders/:id, not /orders/8f3a... (label cardinality!)
        stop({ method: req.method, route: req.route?.path ?? "unmatched", status: res.statusCode });
    });
    next();
});

app.get("/metrics", async (req, res) => {
    res.set("Content-Type", client.register.contentType);
    res.end(await client.register.metrics());
});`, "src/observability/metrics.js"),
        code("bash", `
# Rate and error ratio per route
sum by (route) (rate(http_request_duration_seconds_count[5m]))
sum by (route) (rate(http_request_duration_seconds_count{status=~"5.."}[5m]))
  / sum by (route) (rate(http_request_duration_seconds_count[5m]))

# Fleet-wide p99: sum the buckets of all instances first, then take the quantile
histogram_quantile(0.99, sum by (le, route) (rate(http_request_duration_seconds_bucket[5m])))`),
        h3("Log có cấu trúc với một request id"),
        p("Metric cho bạn biết **rằng** p99 đang tệ; log cho bạn biết **những** request nào chậm và vì sao. Hãy ghi log dạng JSON, cấp cho mỗi request một id (dùng lại `x-request-id` đi vào từ gateway nếu có), và gắn nó vào mọi dòng log được ghi trong lúc xử lý request đó. `AsyncLocalStorage` mang nó qua các await mà không cần truyền qua từng hàm."),
        code("javascript", `
const { AsyncLocalStorage } = require("node:async_hooks");
const { randomUUID } = require("node:crypto");
const pino = require("pino");

const als = new AsyncLocalStorage();
const logger = pino({ mixin: () => als.getStore() ?? {} }); // adds { requestId } to every line

app.use((req, res, next) => {
    const requestId = req.get("x-request-id") ?? randomUUID();
    res.set("x-request-id", requestId);
    const started = process.hrtime.bigint();
    res.on("finish", () => {
        const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
        logger.info({ msg: "request", method: req.method, route: req.route?.path, status: res.statusCode, durationMs });
    });
    als.run({ requestId }, next);
});`, "src/observability/logging.js"),
        code("json", `
{"level":30,"time":1792195200123,"requestId":"5b1e0c2a-9f7d-4a5e-b1c3-2f8e6d4a9c10","msg":"request","method":"POST","route":"/checkout","status":200,"durationMs":3012.4}`),
        callout("tip", "Ghi log chi tiết cho những request chậm",
            "Ghi log mọi request với đầy đủ chi tiết thì đắt ở lúc traffic cao điểm. Một cách dung hòa phổ biến: một dòng gọn cho mỗi request, cộng thêm một dòng chi tiết (thời gian của các lệnh gọi DB, nhà cung cấp thanh toán, việc tính lại giỏ hàng) chỉ khi durationMs vượt mục tiêu p99."),

        h2("5. Load shedding: thất bại nhanh thay vì xếp hàng"),
        p("Khi một instance quá tải, mỗi request thêm vào làm tất cả những request khác chậm hơn. Các request xếp hàng vẫn timeout ở phía client - sau khi đã tiêu tốn CPU và bộ nhớ - và client thử lại. Từ chối một số request **ngay lập tức** bằng `503 Service Unavailable` và một header `Retry-After` giữ độ trễ trong giới hạn cho những request bạn nhận, đồng thời cho load balancer và client một tín hiệu rõ ràng."),
        p("Hai tín hiệu rẻ là đủ để quyết định:"),
        numbered([
            "**Độ trễ event loop** vượt một ngưỡng (ví dụ p99 của độ trễ trên 100 ms): tiến trình vốn đã tụt lại, một request mới sẽ phải chờ trước cả khi nó bắt đầu.",
            "**Số request đang bay (in flight)** vượt một giới hạn: một mức trần cứng cho concurrency trên mỗi instance, đặt theo các bài kiểm thử tải (điểm mà p99 bắt đầu leo dốc).",
        ]),
        code("javascript", `
const { getLagP99Ms } = require("./observability/eventLoop");

const shedder = createLoadShedder({ maxInFlight: 200, maxLagMs: 100 }, getLagP99Ms);
const shedCounter = new client.Counter({ name: "http_shed_total", help: "Shed requests", labelNames: ["reason"] });

// Register before body parsing and auth: rejecting must cost almost nothing.
app.use((req, res, next) => {
    if (req.path === "/livez") return next(); // never shed the liveness probe

    const decision = shedder.admit();
    if (!decision.accepted) {
        shedCounter.inc({ reason: decision.reason });
        return res.status(503).set("Retry-After", "1").json({ error: "OVERLOADED" });
    }
    res.on("close", decision.release); // "close" fires for finished and aborted responses
    next();
});`, "src/middleware/shed.js"),
        bullets([
            "Cắt tải **sớm** trong chuỗi middleware - trước khi parse JSON, xác thực hay bất kỳ lệnh gọi database nào.",
            "Nhả slot đúng một lần, kể cả khi cả error handler lẫn event `close` cùng chạy.",
            "Đếm các request bị cắt tải theo lý do và đặt cảnh báo cho chúng: cắt tải là triệu chứng cho thấy năng lực xử lý hoặc code cần được chú ý, không phải một cách sửa.",
            "Client phải tôn trọng `Retry-After` và thử lại với backoff và jitter (bài 2.2), nếu không việc cắt tải chỉ nắn lại hình dạng của cơn bão retry.",
        ]),
        challenge("chal_coding_nhp_423", "Quyết định trước khi đếm: một request bị từ chối không bao giờ được làm thay đổi bộ đếm request đang bay. Cấp cho mỗi request được nhận một cờ released riêng."),

        h2("6. Checklist"),
        bullets([
            "Đặt cảnh báo trên p95/p99 theo từng route, không bao giờ trên số trung bình; đặt timeout của client vào một cạnh bucket của histogram.",
            "Tổng hợp histogram (số đếm của bucket) giữa các instance, rồi mới tính quantile - không bao giờ lấy trung bình các bách phân vị.",
            "Export p99 của độ trễ event loop và utilization theo từng instance; điều tra khi độ trễ event loop kéo dài trên ~100 ms.",
            "Ghi các metric RED trong một middleware với route template làm label để giữ cardinality thấp.",
            "Ghi log JSON với một request id do AsyncLocalStorage mang theo và được trả về trong `x-request-id`.",
            "Cắt tải sớm bằng 503 + `Retry-After` khi độ trễ event loop cao hoặc có quá nhiều request đang bay, đếm nó, và không bao giờ cắt tải probe liveness.",
        ]),
    ],
});
