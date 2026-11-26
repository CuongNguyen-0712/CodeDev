// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Log, metric & trace: mỗi loại trả lời câu hỏi nào",
    description:
        "POST /submissions tăng từ 180 ms lên 2,6 s ở p95 và kỹ sư trực mất hai giờ grep 40.000 dòng log không thể cho biết chúng thuộc về request nào. Bạn sẽ học mỗi tín hiệu trả lời câu hỏi nào - metric: có gì sai không và sai bao nhiêu; trace: ở đâu trong request; log: chính xác chuyện gì đã xảy ra - mỗi loại tốn bao nhiêu để lưu giữ, một trace id nối chúng lại ra sao, và vì sao OpenTelemetry cùng collector là cách trung lập với nhà cung cấp để tạo ra cả ba.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev (NestJS API, hàng đợi chấm bài và worker, PostgreSQL)",
        problem:
            "Thứ Năm lúc 19:42, cảnh báo \"POST /submissions 5xx > 2%\" kích hoạt cho https://api.codedev.test. Dashboard cho thấy độ trễ p95 là 2,6 s thay vì 180 ms và 4,2% bài nộp thất bại với 504 từ gateway. Kỹ sư trực tìm \"error\" trong log của API, worker chấm bài và grading-service, nhận về 40.000 dòng không có request id, và mất hai giờ đoán mò. Nguyên nhân - mọi request của API phải chờ một kết nối database vì một job bảng xếp hạng mới giữ gần hết pool - được tìm ra sáng hôm sau, trong đúng một trace.",
    },

    content: [
        h2("1. Sự cố: một dashboard nói \"tệ\" và log nói đủ mọi thứ"),
        p("Đường nộp bài của CodeDev có bốn bước. API validate code, chèn một hàng vào `submission`, đưa một job chấm bài vào hàng đợi và trả lời `202 Accepted`. Một worker lấy job, gửi code tới grading-service để chạy các bài kiểm thử, lưu kết quả và cập nhật bảng xếp hạng. Tối thứ Năm, bước đầu tiên trở nên chậm:"),
        code("text", `
Alert  19:42  POST /submissions 5xx ratio 4.2% (threshold 2%) - api.codedev.test

Dashboard  http.server.request.duration, route POST /submissions
  19:30-19:40   p50 0.11 s   p95 0.18 s   p99 0.31 s   5xx 0.1%
  19:40-19:50   p50 0.14 s   p95 2.6 s    p99 3.1 s    5xx 4.2%`, "on-call notes"),
        p("Metric làm xong việc của nó trong vài giây: có gì đó sai, trên route này, từ 19:40, tệ đến mức này. Rồi cuộc điều tra khựng lại. Log trông như thế này, ở ba service:"),
        code("text", `
2026-10-15 19:41:07 ERROR Timeout
2026-10-15 19:41:07 WARN  Slow query
2026-10-15 19:41:08 ERROR Grading failed for submission
2026-10-15 19:41:08 ERROR Timeout
... 40,112 lines between 19:40 and 20:00`, "api + worker logs"),
        p("Không có request id, không có submission id, không có thời lượng, một nửa số dòng không có tên service. `Timeout` nào thuộc về request nào? Truy vấn chậm nằm ở API hay ở worker? Sáng hôm sau, một đồng đội mở một request chậm trong giao diện tracing và thấy thế này:"),
        code("text", `
POST /submissions                          2,540 ms   codedev-api
  ├─ validate body                             2 ms
  ├─ pg-pool.connect                       2,410 ms   <- waiting for a free connection
  ├─ pg.query INSERT submission                 6 ms
  └─ queue.publish grading                      4 ms`, "trace 4bf92f35..."),
        p("Hai giây rưỡi trôi qua **trước** truy vấn, để chờ một kết nối. Pool có 20 kết nối; một job làm mới bảng xếp hạng được deploy chiều hôm đó giữ 18 kết nối trong số đó. Bản thân truy vấn thì nhanh, vì thế các cảnh báo \"slow query\" chẳng chỉ về đâu cả. Mỗi tín hiệu trả lời một câu hỏi, và team cầm nhầm tín hiệu cho câu hỏi thứ hai."),

        h2("2. Ba tín hiệu, ba câu hỏi"),
        p("OpenTelemetry gọi log, metric và trace là các **tín hiệu** (signal). Chúng không phải ba bản sao của cùng một dữ liệu: mỗi loại có hình dạng dành cho một câu hỏi khác nhau, và mỗi loại đều kém ở câu hỏi của các loại kia."),
        bullets([
            "**Metric: có gì sai không, và sai bao nhiêu?** Một metric là một con số được tổng hợp theo thời gian và theo vài attribute: một counter đếm bài nộp, một histogram về thời lượng request theo route và status. Nó rẻ khi lưu, truy vấn nhanh qua nhiều tháng, và là đầu vào đúng cho cảnh báo và SLO (chương 4). Nó không thể cho bạn biết request nào chậm: từng request riêng lẻ đã mất, chỉ còn lại số đếm theo bucket.",
            "**Trace: thời gian trôi vào đâu trong request?** Một trace là cây các **span** mà một request tạo ra khi nó đi qua gateway, API, hàng đợi, worker và grading-service. Mỗi span có tên, thời điểm bắt đầu, thời lượng, attribute và một span cha. Một trace cho thấy đường đi và bước chậm của một request. Một trace không nói gì về việc đường đi đó phổ biến đến đâu: muốn biết điều đó bạn quay lại metric.",
            "**Log: chính xác chuyện gì đã xảy ra?** Một bản ghi log là một sự kiện với mức chi tiết tùy bạn chọn: lỗi validate kèm tên field, exception kèm stack frame, job id đã được thử lại. Log trả lời \"vì sao thứ cụ thể này thất bại\", và là tín hiệu đắt nhất tính trên mỗi request, vì mọi dòng đều được lưu.",
        ]),
        p("Thứ tự của một cuộc điều tra suy ra từ đó: **metric để nhận ra, trace để định vị, log để giải thích**. Cảnh báo đến từ một metric. Một trace hẳn đã định vị được 2,4 s trong `pg-pool.connect` chỉ sau vài phút. Một dòng log ở job bảng xếp hạng (\"refresh started, 18 connections, 45,000 rows\") hẳn đã giải thích được nó. Thứ khiến buổi tối kéo dài không phải là thiếu một tín hiệu - cả ba đều có - mà là không có gì nối chúng lại."),
        callout("info", "Khi nào không nên thêm một tín hiệu",
            "Không phải câu hỏi nào cũng cần cả ba. Một job batch chạy hằng đêm, hoặc xong hoặc không, cần một metric (timestamp của lần thành công gần nhất) và log; trace của một job dài chẳng thêm được bao nhiêu. Một cron chạy mỗi giờ một lần không cần histogram độ trễ. Hãy bắt đầu từ câu hỏi bạn sẽ hỏi trong một sự cố, rồi thêm tín hiệu trả lời câu hỏi đó."),

        h2("3. Mỗi tín hiệu tốn bao nhiêu để lưu giữ"),
        p("Chi phí là lý do bạn không thể \"cứ log hết mọi thứ\" hay \"trace mọi request mãi mãi\". Ba tín hiệu lớn lên theo những thứ khác nhau:"),
        bullets([
            "**Metric lớn lên theo số time series, không theo traffic.** Một histogram cho `POST /submissions` với status 202, 400 và 504 là ba series dù bạn phục vụ mười request hay mười triệu. Thêm một attribute có một triệu giá trị (một user id) và nó thành một triệu series: hóa đơn và thời gian truy vấn bùng nổ. Đó là bài 8.",
            "**Trace lớn lên theo số request nhân số span, chia cho sampling.** Giữ 100% trace của một API bận rộn hiếm khi đáng. **Sampling** giữ lại một phần - ví dụ 10% trace bình thường - và một collector có thể giữ mọi trace chứa lỗi hoặc chậm hơn một ngưỡng (tail sampling).",
            "**Log lớn lên theo số byte.** Mọi dòng ở mọi level đều được lưu và đánh index. Log debug bị bỏ quên ở production, toàn bộ body của request, stack trace lặp lại ở mỗi lần thử lại: hóa đơn log đến từ đây. Level (bài 2) là công cụ kiểm soát chi phí cũng nhiều như kiểm soát nhiễu.",
        ]),
        p("Thời hạn lưu giữ theo cùng logic đó. Ví dụ, đây là chính sách CodeDev viết ra sau sự cố - một quyết định của team, không phải một tiêu chuẩn; bảng giá backend của bạn và lịch sử sự cố của bạn quyết định chính sách của bạn:"),
        code("yaml", `
# observability/retention.yaml - CodeDev policy (example values)
metrics:
  resolution: 15s
  retention: 13 months      # compare this November with last November
traces:
  sampling: 10% of new traces, plus every trace with an error or > 2 s (tail sampling)
  retention: 7 days         # long enough to debug last week's incident
logs:
  level: info and above in production
  retention: 14 days, then archived for 90 days (security and audit lines only)`, "retention.yaml"),

        challenge("chal_quiz_otl_111"),

        h2("4. Key nối: một trace id ở mọi nơi"),
        p("Ba tín hiệu chỉ trở thành một cuộc điều tra nếu chúng dùng chung một key. Key đó là **trace id**: một id ngẫu nhiên 16 byte, viết thành 32 ký tự hex chữ thường, được tạo khi một request đi vào hệ thống và được mang tới mọi service nó chạm vào (header `traceparent`, bài 3). Có nó:"),
        numbered([
            "**Từ metric sang trace.** Nhiều backend lưu **exemplar**: cạnh một bucket của histogram là trace id của vài request rơi vào bucket đó. Nhấp vào đỉnh nhọn ở 2,6 s, mở một trong các trace đó.",
            "**Từ trace sang log.** Nếu mọi dòng log mang `trace_id` và `span_id`, giao diện tracing có thể hiện các dòng log của một span, và một truy vấn log `trace_id:\"4bf92f35...\"` trả về các dòng của mọi service cho request đó.",
            "**Từ log sang trace.** Chiều ngược lại cũng chạy: một dòng log có exception cho bạn trace id, và trace cho thấy request đã làm gì trước khi thất bại.",
        ]),
        p("Đó là lý do bài tiếp theo nói về hình dạng của một dòng log. Một dòng không có trace id là một dòng mồ côi: đếm được, nhưng không nối được."),

        h2("5. OpenTelemetry: một tiêu chuẩn, nhiều backend"),
        p("Trước OpenTelemetry, mỗi nhà cung cấp observability đưa ra agent riêng và API riêng; đổi nhà cung cấp nghĩa là instrument lại code. **OpenTelemetry** (OTel) là tiêu chuẩn trung lập với nhà cung cấp của CNCF, chia bài toán thành các tầng:"),
        bullets([
            "**API**: thứ code và thư viện của bạn gọi (`trace.getTracer()`, `metrics.getMeter()`, `context`). Không có SDK thì nó không làm gì và gần như không tốn gì, nên các thư viện có thể phụ thuộc vào nó một cách an toàn.",
            "**SDK**: phần cài đặt bạn đưa vào ứng dụng: sampler, processor, resource (tên service, phiên bản, môi trường) và exporter.",
            "**Instrumentation**: các package tạo span và metric cho HTTP, NestJS, PostgreSQL, Redis và những thứ khác, để bạn không phải viết tay các span `pg-pool.connect`.",
            "**OTLP**: giao thức SDK dùng để gửi cả ba tín hiệu, qua gRPC (cổng 4317) hoặc HTTP (cổng 4318).",
            "**Collector**: một tiến trình riêng nhận OTLP, xử lý nó (gom batch, giới hạn bộ nhớ, sampling, bỏ attribute) và export tới một hoặc nhiều backend.",
        ]),
        p("Một cấu hình tối thiểu cho API của CodeDev. Nó được nạp trước ứng dụng NestJS để các instrumentation có thể patch `http` và `pg` trước khi chúng được import. Tên package và các tùy chọn thay đổi giữa các release: hãy kiểm tra tài liệu OpenTelemetry JS hiện tại trước khi sao chép."),
        code("typescript", `
// src/telemetry.ts - start with: node --require ./dist/telemetry.js dist/main.js
import { NodeSDK } from "@opentelemetry/sdk-node";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";

const sdk = new NodeSDK({
    serviceName: "codedev-api",
    // no URL: the exporters read OTEL_EXPORTER_OTLP_ENDPOINT (here http://otel-collector:4318)
    traceExporter: new OTLPTraceExporter(),
    metricReader: new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter(),
        exportIntervalMillis: 15_000,
    }),
    instrumentations: [getNodeAutoInstrumentations()],
});
sdk.start();

process.on("SIGTERM", () => {
    // flush what is still buffered, or the last seconds before a deploy are lost
    sdk.shutdown().finally(() => process.exit(0));
});`, "telemetry.ts"),
        p("Metric nghiệp vụ chỉ là vài dòng với API. Meter và các instrument được tạo một lần, lúc nạp module, không phải theo từng request:"),
        code("typescript", `
// src/submissions/submissions.metrics.ts
import { metrics } from "@opentelemetry/api";

const meter = metrics.getMeter("codedev-submissions");

export const submissionsCreated = meter.createCounter("codedev.submissions.created", {
    description: "Submissions accepted by POST /submissions",
});
export const gradingQueueWait = meter.createHistogram("codedev.grading.queue_wait", {
    description: "Time between enqueue and the worker picking the job",
    unit: "s",
});

// in the service: a small, fixed set of attribute values - never ids
submissionsCreated.add(1, { "codedev.language": dto.language });`, "submissions.metrics.ts"),
        h3("Vì sao cần collector, mà không export thẳng tới nhà cung cấp?"),
        p("SDK có thể export trực tiếp tới một backend. Một collector ở giữa trở nên đáng giá ngay khi bạn có hơn một service: các ứng dụng chỉ biết một endpoint cục bộ, thông tin xác thực cho backend nằm ở một chỗ, bạn có thể sampling, lọc và che dữ liệu tập trung, và việc đổi hay thêm backend là một thay đổi config, không phải một lần deploy mọi service. Một pipeline tối thiểu:"),
        code("yaml", `
# otel-collector.yaml - check the collector docs for the components in your distribution
receivers:
  otlp:
    protocols:
      grpc: { endpoint: 0.0.0.0:4317 }
      http: { endpoint: 0.0.0.0:4318 }
processors:
  memory_limiter: { check_interval: 1s, limit_percentage: 80, spike_limit_percentage: 20 }
  batch: {}
exporters:
  otlphttp:
    endpoint: https://otlp.observability.codedev.test   # your backend
  debug: { verbosity: basic }                           # prints a summary, for local runs
service:
  pipelines:
    traces:  { receivers: [otlp], processors: [memory_limiter, batch], exporters: [otlphttp] }
    metrics: { receivers: [otlp], processors: [memory_limiter, batch], exporters: [otlphttp] }
    logs:    { receivers: [otlp], processors: [memory_limiter, batch], exporters: [otlphttp] }`, "otel-collector.yaml"),
        callout("warning", "Khi nào không nên bắt đầu bằng một collector",
            "Một service nhỏ duy nhất trên một nền tảng được quản lý có thể export trực tiếp và thêm collector sau; code không đổi, chỉ endpoint đổi. Và collector là thêm một thứ có thể đổ: hãy cho nó một giới hạn bộ nhớ, theo dõi metric của chính nó (span bị rơi, kích thước hàng đợi) và đừng để ứng dụng phải chờ nó - SDK export ở chế độ nền và bỏ dữ liệu thay vì chặn request."),

        h2("6. Cách kiểm chứng các tín hiệu trước sự cố tiếp theo"),
        bullets([
            "**Chạy collector với debug exporter trên máy cục bộ**, gửi một `POST /submissions`, và kiểm tra rằng có một trace tới nơi với span từ API và worker, và các điểm metric mang `service.name = codedev-api`.",
            "**Mở một trace và một dòng log của cùng một request** và kiểm tra rằng `trace_id` giống hệt nhau ở cả hai. Nếu dòng log không có trace id, mối nối đã gãy trước khi một sự cố chứng minh điều đó.",
            "**Kiểm tra số series của một metric** trong backend của bạn sau một lần deploy có thêm attribute. Một con số lớn lên theo người dùng hay request là một bug cardinality (bài 8).",
            "**Kill collector trong một phút** ở staging và kiểm tra rằng độ trễ của API không đổi: telemetry phải fail open.",
            "**Phát lại sự cố**: giữ gần hết kết nối của pool bằng một job thử nghiệm và kiểm tra rằng dashboard, một trace và log đều cho thấy điều đó, và bạn đi được từ cái này sang cái kia bằng trace id.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Dùng log làm metric.** Đếm các dòng `ERROR` để tính tỷ lệ lỗi sẽ hỏng ngay khi ai đó đổi một message hay một level, và tốn bằng giá của mọi dòng. Cách nhận ra: một cảnh báo được định nghĩa bằng số đếm của một truy vấn log. Hãy dùng một counter hoặc histogram thời lượng HTTP.",
            "**Dùng metric làm log.** Thêm `submission_id` hay `user_id` làm attribute của metric để \"tìm những cái chậm\". Cách nhận ra: số series lớn lên theo traffic. Hãy đặt id vào span và dòng log, không bao giờ vào metric.",
            "**Trace không có log, hoặc log không có trace id.** Giao diện tracing hiện span chậm nhưng không hiện thông báo lỗi, hoặc dòng lỗi không gắn được với một request. Cách nhận ra: một dòng log không có `trace_id` trên đường đi của request.",
            "**Sampling mất cả metric.** Tính tốc độ request từ các span đã sampling sẽ đếm thiếu theo đúng tỷ lệ sampling. Cách nhận ra: số request trên dashboard tụt 90% vào ngày sampling trace chuyển về 10%.",
            "**Một SDK của nhà cung cấp trong mọi service.** Instrumentation gắn với một backend khiến lần chuyển đổi kế tiếp thành một lần viết lại. Cách nhận ra: import package của nhà cung cấp trong code nghiệp vụ. Hãy instrument bằng OpenTelemetry API và chọn backend ở collector.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Metric cho biết có gì sai không và sai bao nhiêu, trace cho biết ở đâu trong request, log cho biết chính xác chuyện gì đã xảy ra: nhận ra bằng metric, định vị bằng trace, giải thích bằng log.",
            "Metric tốn theo time series, trace theo span được sampling, log theo byte; thời hạn lưu giữ và sampling suy ra từ những câu hỏi bạn cần trả lời và trong bao lâu.",
            "Trace id là key nối giữa cả ba, và OpenTelemetry (API, SDK, instrumentation, OTLP, collector) tạo ra chúng mà không trói code của bạn vào một nhà cung cấp.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OpenTelemetry, Signals: opentelemetry.io/docs/concepts/signals/",
            "Tài liệu OpenTelemetry Collector: opentelemetry.io/docs/collector/",
            "W3C Trace Context (header traceparent, bài 3): www.w3.org/TR/trace-context/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy sự cố gần nhất của chính team bạn và viết ra, với mỗi câu hỏi bạn đã hỏi trong sự cố đó, tín hiệu nào đã trả lời nó và mất bao lâu để tìm ra. Sau đó chạy collector với debug exporter cạnh một ứng dụng NestJS nhỏ, gửi mười request, và tìm một request trong cả ba tín hiệu bằng trace id của nó."),
    ],
});
