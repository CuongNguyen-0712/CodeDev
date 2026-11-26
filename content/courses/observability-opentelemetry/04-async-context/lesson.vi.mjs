// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Giữ context qua async callback & hàng đợi",
    description:
        "Từ khi việc chấm bài chuyển sang một worker của hàng đợi, không ai lần theo được một bài nộp từ POST /submissions tới bảng xếp hạng: span của worker bắt đầu trace mới, log của nó không có trace id, và callback của antivirus log với trace của người khác. Bạn sẽ học AsyncLocalStorage mang giúp bạn những gì (await, promise, timer), context vẫn bị mất ở đâu (callback do một thư viện hay emitter cất giữ, scheduler tự viết, ranh giới tiến trình), và cách mang nó đi: bind callback tại nơi nó được đăng ký, inject một traceparent vào job, extract nó ở worker.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev",
        problem:
            "Hai tuần trước, việc chấm bài chuyển khỏi API sang một worker kiểu BullMQ: POST /submissions giờ lưu bài nộp, đưa một job chấm bài vào hàng đợi và trả lời 202. Từ đó, bộ phận hỗ trợ không trả lời được câu \"chuyện gì đã xảy ra với bài nộp của tôi?\": trace của request kết thúc ở bước enqueue, span \"process grading\" của worker là root của một trace khác, log của worker không có trace_id, và callback antivirus của API log với trace id của antivirus poller thay vì của request. OpenTelemetry SDK chạy ở cả hai tiến trình và các span HTTP trông ổn.",
    },

    content: [
        h2("1. Sự cố: một trace dừng lại ở hàng đợi"),
        p("Bộ phận hỗ trợ dán một submission id, `sub_7c1`, vào kênh sự cố: người học thấy \"Đang chấm\" suốt bốn phút. Bạn tìm nó trong tracing backend và kho log. Đây là thứ trả về:"),
        code("text", `
Trace 4bf92f3577b34da6a3ce929d0e0e4736  (service submissions-api)
POST /submissions                 0 ms ───────── 74 ms
  auth.verify                     1 ms ─ 9 ms
  INSERT submissions              9 ms ── 41 ms
  send grading                   41 ms ─ 72 ms

Trace 1d6be2c08f3a4e7b9c55a0e4f1d2b688  (service grading-worker)
process grading                   (root span, no parent)  3m 51s
  run tests                       ...`, "Tracing backend, search submission.id = sub_7c1"),
        code("json", `
{"time":"14:03:12.041","service":"submissions-api","msg":"submission stored","submission_id":"sub_7c1","trace_id":"4bf92f3577b34da6a3ce929d0e0e4736"}
{"time":"14:03:12.398","service":"submissions-api","msg":"scan result","verdict":"clean","submission_id":"sub_7c1","trace_id":"9e01c3b5a7d24f6e8b1a0c2d4e6f8a1b"}
{"time":"14:03:13.000","service":"submissions-api","msg":"rate-limit window closed","submission_id":"sub_7c1"}
{"time":"14:07:03.512","service":"grading-worker","msg":"grading finished","submission_id":"sub_7c1","job_id":"4411","score":70}
{"time":"14:07:03.530","service":"grading-worker","msg":"leaderboard updated","submission_id":"sub_7c1"}`, "Log store, submission_id = sub_7c1"),
        p("Bốn lỗi khác nhau ẩn trong năm dòng log, và chỉ một trong số đó liên quan tới một tiến trình thứ hai. Trước khi sửa bất cứ thứ gì, hãy học cơ chế duy nhất đứng sau tất cả."),

        h2("2. Đọc bằng chứng"),
        bullets([
            "**Trace của request kết thúc ở `send grading`.** Phía producer ổn: job được gửi bên trong trace của request.",
            "**`process grading` là một root span.** Worker không biết job thuộc về trace nào, nên SDK của nó bắt đầu một trace mới. Không gì trong job mang context từ tiến trình này sang tiến trình kia.",
            "**`scan result` có trace id, nhưng sai.** `9e01...` là trace của antivirus poller, vòng lặp hỏi scanner lấy kết quả và phát ra event `scanned`. Listener của event đó chạy trong context của poller.",
            "**`rate-limit window closed` hoàn toàn không có trace id.** Nó được log bởi một helper `RateWindow` tự viết, gom các callback vào một mảng và chạy chúng từ một interval timer nó khởi động lúc boot.",
            "**Log của worker cũng không có trace id.** Chúng chạy bên trong span của worker, nhưng span đó thuộc về nhầm trace, và cơ chế tương quan log chỉ thêm trace id khi có một span đang hoạt động (bài 1.2).",
        ]),

        h2("3. Ý tưởng cốt lõi: context được chụp lại khi công việc được lên lịch"),
        p("Trong OpenTelemetry, **context** là một túi bất biến chứa span đang hoạt động (và baggage). `context.active()` trả về context hiện tại, `context.with(ctx, fn)` chạy `fn` với `ctx` đang hoạt động, và mọi span bạn bắt đầu mà không có span cha tường minh sẽ trở thành con của bất cứ thứ gì `context.active()` trả về tại thời điểm đó. Một span nằm nhầm trace gần như luôn là một span được bắt đầu khi context sai đang hoạt động."),
        p("Trong Node.js, SDK giữ \"context hiện tại\" trong một `AsyncLocalStorage` (`AsyncLocalStorageContextManager` từ `@opentelemetry/context-async-hooks`, thứ mà `NodeSDK` và `NodeTracerProvider.register()` cài sẵn cho bạn; hãy kiểm tra phần setup của phiên bản SDK bạn dùng). Quy tắc của nó ngắn gọn:"),
        bullets([
            "Khi công việc bất đồng bộ được **tạo ra** (một phản ứng promise, một `await`, một `setTimeout`, một socket, một lần đọc file), Node ghi lại context đang hoạt động tại thời điểm đó.",
            "Khi công việc đó **chạy**, Node khôi phục context đã ghi lại, bất kể thứ gì đang chạy xung quanh.",
        ]),
        p("Vì thế `await`, `.then`, `setTimeout`, `setImmediate` và các callback của I/O do chính Node cung cấp đều mang context mà bạn không cần viết dòng code nào. Thứ chúng không thể biết là một callback mà **một thư viện tự cất giữ rồi gọi sau đó từ một công việc bất đồng bộ khác**:"),
        bullets([
            "**Listener của EventEmitter** chạy đồng bộ bên trong `emit()`, trong context của bên đã gọi `emit()`. Antivirus poller phát event, nên listener nhận trace của poller.",
            "**Scheduler, pool và batcher tự viết** giữ các callback trong một mảng và xả mảng đó từ một timer hay một kết nối được tạo lúc khởi động. Các callback chạy trong context của công việc lúc khởi động đó: không có context nào.",
            "**Client kiểu callback** giữ một kết nối sống lâu và phân phát response từ handler `data` của kết nối đó. Bạn sẽ gặp một cái như vậy ở bài tiếp theo.",
            "**Ranh giới tiến trình** (một hàng đợi, một lệnh gọi HTTP, một cron job): bộ nhớ không đi qua được. Chỉ những gì bạn ghi vào message mới qua.",
            "**Hoàn toàn không có context manager.** Nếu SDK không bao giờ được khởi động trong một tiến trình (hoặc được khởi động sau các module nó cần patch), `context.active()` luôn là root context rỗng và mọi span là một trace mới.",
        ]),
        p("Với mỗi trường hợp trên có một cách sửa: **chụp context tại nơi công việc được đăng ký và khôi phục nó tại nơi công việc chạy.** Bên trong một tiến trình, điều đó nghĩa là bind callback (`context.bind(context.active(), fn)`); qua ranh giới tiến trình, điều đó nghĩa là serialize context vào message (`propagation.inject`) và đọc lại nó ở phía bên kia (`propagation.extract`), dùng cùng định dạng W3C `traceparent` như HTTP (bài 1.3)."),
        h3("Khi nào không nên"),
        bullets([
            "**Đừng bind listener sống lâu vào một request.** Một listener đăng ký một lần lúc khởi động cho mọi request (chẳng hạn một listener metric trên scanner) không được bind vào request đầu tiên tình cờ đăng ký nó, nếu không mọi event về sau đều rơi vào đúng một trace đó.",
            "**Đừng bind cả một emitter dùng chung.** `context.bind(ctx, emitter)` khiến mọi listener được thêm về sau chạy trong `ctx`. Trên một emitter dùng chung cho mọi request, đó là cùng lỗi ấy ở quy mô lớn hơn. Hãy bind hàm listener.",
            "**Đừng ép mọi consumer vào trace của producer.** Một job được xử lý sau nhiều giờ, hay một batch job từ nhiều request, nên được nối bằng một **span link** hơn là làm span con (bài 2.3). Job vẫn nên mang context; thứ thay đổi là cách worker dùng nó.",
        ]),

        challenge("chal_quiz_otl_211"),

        h2("4. Ví dụ chi tiết: sửa từng ranh giới"),
        p("Đây là phía producer sau bản sửa, trong service NestJS đứng sau POST /submissions. Các lệnh gọi API đến từ `@opentelemetry/api` 1.x; hàng đợi kiểu BullMQ, nên context đi bên trong dữ liệu của job. Các phiên bản BullMQ gần đây có phần tích hợp telemetry tùy chọn của riêng nó: nếu bạn bật nó, hãy kiểm tra xem nó ghi gì vào job thay vì thêm một carrier thứ hai."),
        code("typescript", `
import { SpanKind, context, propagation, trace } from "@opentelemetry/api";

const tracer = trace.getTracer("submissions-api");

async create(dto: CreateSubmissionDto): Promise<{ id: string }> {
  const submission = await this.repo.insert(dto);          // await: context follows by itself

  // EventEmitter: bind the listener to the context of THIS request, where it is registered
  this.scanner.once(\`scanned:\${submission.id}\`, context.bind(context.active(), (verdict: string) => {
    this.logger.info({ verdict, submission_id: submission.id }, "scan result");
  }));

  // In-house helper that drains callbacks from a boot-time timer: same fix
  this.rateWindow.onClose(context.bind(context.active(), () => {
    this.logger.info({ submission_id: submission.id }, "rate-limit window closed");
  }));

  // Queue: the context crosses the process boundary only inside the message
  await tracer.startActiveSpan("send grading", { kind: SpanKind.PRODUCER }, async (span) => {
    const carrier: Record<string, string> = {};
    propagation.inject(context.active(), carrier);          // writes carrier.traceparent (and tracestate, baggage)
    await this.gradingQueue.add("grade", { submissionId: submission.id, otel: carrier });
    span.end();
  });
  return { id: submission.id };
}`, "submissions.service.ts"),
        p("Và phía consumer. Worker extract context từ job và bắt đầu span của nó với context đó làm cha. Nếu job không có carrier (job cũ, một producer chưa được cập nhật), `extract` trả về root context và worker đơn giản bắt đầu một trace mới, đó là fallback đúng."),
        code("typescript", `
import { ROOT_CONTEXT, SpanKind, context, propagation, trace } from "@opentelemetry/api";

const tracer = trace.getTracer("grading-worker");

new Worker("grading", async (job) => {
  const parent = propagation.extract(ROOT_CONTEXT, job.data.otel ?? {});
  return tracer.startActiveSpan("process grading", { kind: SpanKind.CONSUMER }, parent, async (span) => {
    try {
      const result = await grade(job.data.submissionId);   // logs inside carry the request's trace id
      await leaderboard.update(job.data.submissionId, result.score);
      return result;
    } finally {
      span.end();
    }
  });
});`, "grading.worker.ts"),
        p("Có hai chi tiết quan trọng. `extract` xuất phát từ `ROOT_CONTEXT`, không phải từ `context.active()`, để bất cứ thứ gì vòng lặp của worker tình cờ đang để hoạt động không thể rò vào job. Và SDK phải được khởi động trong tiến trình worker **trước khi** thư viện hàng đợi và logger được nạp (ví dụ bằng `node --import ./otel.js dist/worker.js`; hãy kiểm tra hướng dẫn nạp của phiên bản SDK bạn dùng), nếu không worker không có context manager và không có tương quan log."),
        callout("info", "Con hay link?",
            "Cho span của worker làm con (như trên) tạo ra một trace từ cú nhấp tới bảng xếp hạng, đúng thứ bộ phận hỗ trợ cần ở đây vì job thường chạy trong vòng vài giây. Quy ước messaging của OpenTelemetry cũng cho phép dùng một link từ span của consumer tới context của producer, và đó là lựa chọn tốt hơn khi một job có thể chờ nhiều giờ hoặc khi một span của consumer xử lý message từ nhiều producer. Bài 2.3 so sánh hai cách."),

        h2("5. Thử thách: tự mang context"),
        p("Runner không có OpenTelemetry SDK, nên file thử thách chứa một tracer tí hon và một context store với đúng hai lệnh gọi như trên: `store.run(ctx, fn)` và `store.active()`. Store cố ý **không theo dõi async**: một context chỉ hoạt động trong lúc `fn` chạy đồng bộ. Điều đó làm lộ ra mọi ranh giới, kể cả promise và timer mà AsyncLocalStorage vốn xử lý giúp bạn, nên các mảnh bạn đặt vào thực hiện đúng việc chụp-và-khôi phục mà một context manager làm."),
        bullets([
            "**`bind(fn)`** chụp context đang hoạt động khi `bind` được gọi và chạy `fn` trong context đó về sau. Code ứng dụng đã bọc sẵn callback của promise, timer, listener của scanner và callback bảng xếp hạng của worker bằng nó.",
            "**`inject(headers)`** ghi span context đang hoạt động thành `traceparent`, version `00`, flags `01`.",
            "**`extract(headers)`** đọc lại nó và validate như W3C spec: hex chữ thường, id không toàn số không, chỉ version `00` (phần parse best-effort các version tương lai của spec nằm ngoài phạm vi). Một header không hợp lệ nghĩa là \"không có cha\": bắt đầu một trace mới, không bao giờ crash.",
        ]),
        p("Test runner gửi vài request lần lượt, rồi để các promise settle, kích các timer, cho antivirus poller báo cáo (từ span của chính nó), và chạy worker. Nó in ra mọi lần bắt đầu span kèm span cha và mọi dòng log kèm context nó thấy. Hãy chạy code khởi đầu trước: mọi callback in ra `no context` và mọi span của worker bắt đầu một trace mới, đó chính là sự cố ở dạng thu nhỏ."),
        challenge("chal_coding_otl_212"),

        h2("6. Cách kiểm chứng"),
        p("\"Giờ trace trông đã liền mạch\" chỉ là một trace trong một buổi chiều. Hãy biến nó thành một bài kiểm thử thất bại trên code hôm nay, dùng in-memory exporter của SDK:"),
        code("typescript", `
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

const exporter = new InMemorySpanExporter();
// SDK 2.x takes the processors in the constructor; 1.x used provider.addSpanProcessor()
new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }).register();

test("the worker span continues the request trace", async () => {
  await request(app).post("/submissions").send(validSubmission).expect(202);
  await runNextJob(gradingWorker);                       // test helper: process one job in-process

  const spans = exporter.getFinishedSpans();
  const send = spans.find((s) => s.name === "send grading")!;
  const work = spans.find((s) => s.name === "process grading")!;
  expect(work.spanContext().traceId).toBe(send.spanContext().traceId);
  // SDK 2.x: parentSpanContext; 1.x: parentSpanId
  expect(work.parentSpanContext?.spanId).toBe(send.spanContext().spanId);
});`, "grading.trace.test.ts"),
        bullets([
            "**Chạy hai request đồng thời trong cùng một bài kiểm thử.** Một bản sửa giữ \"context cuối cùng\" trong một biến dùng chung sẽ đạt với một request và thất bại với hai.",
            "**Kiểm tra log, không chỉ span.** Truy vấn kho log với `service = grading-worker AND trace_id IS NULL` (hoặc câu tương đương trong công cụ log của bạn) sau một lần deploy: kết quả phải giảm xuống chỉ còn các job được enqueue trước lần deploy.",
            "**Nhìn vào một job thật.** Mở một job trong giao diện admin của hàng đợi hoặc trong Redis và xác nhận carrier có ở đó: `otel.traceparent` = `00-<32 hex>-<16 hex>-01`.",
            "**Kiểm thử fallback.** Một job không có carrier vẫn phải được xử lý, như một trace mới.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chụp context lúc callback chạy thay vì lúc nó được đăng ký.** `() => context.with(context.active(), fn)` khôi phục chính context nó đang ở trong. Cách nhận ra: callback vẫn log `no context` hoặc trace của emitter.",
            "**Giữ context đã chụp trong một biến dùng chung hoặc trên một service singleton.** Request cuối cùng ghi đè nó và callback của các request trước nhập vào nhầm trace. Cách nhận ra: hai request đồng thời trong một bài kiểm thử, hoặc các trace chứa span từ hai bài nộp khác nhau.",
            "**Truyền context qua hàng đợi dưới dạng object.** Một object context hay span không sống sót qua serialize; chỉ chuỗi `traceparent` mới sống sót. Cách nhận ra: dữ liệu job hiện `{}` hoặc `[object Object]` ở chỗ lẽ ra là carrier.",
            "**Tin một traceparent nhận vào mà không validate.** Một id sai định dạng hoặc toàn số không phải bị bỏ qua, không được sao chép vào span của bạn. Cách nhận ra: các trace có id là `00000000...` hoặc không bao giờ kết thúc vì nhiều client gửi cùng một id.",
            "**Khởi động SDK sau các module nó instrument.** Worker \"có tracing\" nhưng không có lan truyền context và không có tương quan log. Cách nhận ra: `context.active()` là root context bên trong callback của một span trong một dòng log debug, hoặc các span của hàng đợi và logger hoàn toàn vắng mặt.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một span nhập vào trace của context đang hoạt động lúc nó bắt đầu. AsyncLocalStorage mang context qua await, promise, timer và I/O của Node bằng cách ghi lại context khi công việc được tạo ra.",
            "Nó không thể theo các callback mà một thư viện, emitter hay scheduler tự viết cất giữ rồi gọi sau, cũng không qua được ranh giới tiến trình: hãy bind callback tại nơi nó được đăng ký, inject context vào message và extract nó ở consumer.",
            "Kiểm chứng bằng span và log: cùng trace id, span của producer làm cha, hai request đồng thời trong bài kiểm thử, và một carrier bạn nhìn thấy được trong một job thật.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OpenTelemetry: Context propagation - https://opentelemetry.io/docs/concepts/context-propagation/",
            "W3C Trace Context (traceparent) - https://www.w3.org/TR/trace-context/",
            "OpenTelemetry semantic conventions for messaging spans (span của producer và consumer, link) - opentelemetry.io/docs/specs/semconv/messaging/",
            "Tài liệu Node.js: AsyncLocalStorage and AsyncResource - nodejs.org/api/async_context.html",
        ]),
    ],
});
