// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Thiết kế span: tên, attribute & những gì không nên ghi lại",
    description:
        "Một tháng sau khi tracing đi vào hoạt động, trace backend của CodeDev có hai triệu tên span khác nhau, một đợt review bảo mật tìm thấy access token và hash mật khẩu trong attribute của span, và đúng cái timeout chấm bài mà người trực cần thì chưa từng được sampling. Bạn sẽ học cách thiết kế span có chủ đích: tên có cardinality thấp lấy từ route template, attribute theo quy ước ngữ nghĩa (và bạn phát ra version nào), những gì không bao giờ ghi lại, khi nào một event tốt hơn một span con, link cho hàng đợi và batch, và head sampling cùng tail sampling làm gì với các lỗi hiếm.",

    scenario: {
        role: "Lập trình viên backend, team nền tảng CodeDev",
        problem:
            "Buổi review tracing hằng tháng đầu tiên ở CodeDev đưa ra ba phát hiện. Danh sách thả xuống chọn operation của giao diện trace cho submissions-api không dùng được: nó liệt kê hơn hai triệu tên span, phần lớn chứa course id, user id hoặc nguyên cả câu lệnh SQL. Một đợt review bảo mật tìm thấy các span mang header Authorization, địa chỉ email và hash mật khẩu, mà ai có quyền vào giao diện trace cũng đọc được. Và khi một người học báo một lần timeout chấm bài, người trực không tìm được lấy một trace nào của nó, dù đã biết job id và thời điểm. Bạn được giao viết các quy tắc thiết kế span cho team và sửa những chỗ vi phạm nặng nhất.",
    },

    content: [
        h2("1. Sự cố: những trace không ai dùng được"),
        p("Instrument thì dễ: auto-instrumentation tạo span cho mọi HTTP request, truy vấn và thao tác hàng đợi, và vài lệnh gọi `startActiveSpan` thêm phần còn lại. Thiết kế xem các span đó được **gọi là gì**, **mang gì** và span nào được **giữ lại** mới là thứ quyết định trace có trả lời được câu hỏi sau một tháng hay không. CodeDev đã bỏ qua bước đó. Đây là những gì buổi review tìm thấy."),

        h2("2. Bằng chứng"),
        h3("A. Tên span, submissions-api, 7 ngày gần nhất"),
        code("text", `
Distinct span names: 2,184,331
  GET /courses/8812/lessons/3                                    count 41
  GET /courses/8812/lessons/4                                    count 38
  GET /courses/9921/lessons/1                                    count 12
  SELECT * FROM progress WHERE user_id = 'u_8812' AND lesson_id = 'l_3'   count 1
  grade submission sub_7c1 for an.nguyen@example.com             count 1
  ...
Backend notice: span name limit reached, further names grouped as "other"`, "Trace backend, operations of submissions-api (the wording of the notice depends on your backend)"),
        h3("B. Một span do đợt review bảo mật tìm thấy"),
        code("text", `
Span  PATCH /users/u_8812/email      service submissions-api
  http.method                         PATCH
  http.target                         /users/u_8812/email?token=7f3a91c2e0b4
  http.request.header.authorization   Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...
  user.email                          an.nguyen@example.com
  db.statement                        UPDATE users SET email = 'an.nguyen@example.com', password_hash = '$2b$12$Qe1...' WHERE id = 'u_8812'`, "Trace UI, span attributes"),
        h3("C. Trace không có ở đó"),
        code("text", `
Support: learner u_4410, submission sub_88a, "grading timed out" at 09:41.
Log store:  grading-worker  09:41:07  "grading timed out"  job_id=5120  trace_id=2c9e41f0...
Trace UI:   trace 2c9e41f0...  -> "Trace not found"

Sampler (otel.ts, both services):  ParentBasedSampler({ root: new TraceIdRatioBasedSampler(0.1) })
Grading jobs yesterday: 2,140, timed out: 7 (0.33%)`, "On-call notes"),

        h2("3. Tên span: cardinality thấp, ngay từ thiết kế"),
        p("Tên span cho biết đây là **loại thao tác gì**. Đó là thứ giao diện trace dùng để gom nhóm, thứ mà các bảng phân tích độ trễ được tính theo, và thứ bạn gõ vào ô tìm kiếm. Vì thế nó phải có một tập giá trị nhỏ và ổn định. Bất cứ thứ gì định danh **đúng request này** (một id, một người dùng, một giá trị) đều thuộc về attribute, nơi nó tìm kiếm được mà không tạo ra một operation mới cho mỗi request."),
        bullets([
            "**Span của HTTP server:** method cộng route template: `GET /courses/:courseId/lessons/:lessonId`, không phải path thô. HTTP instrumentation chỉ làm được điều này khi instrumentation của framework (cho NestJS hoặc Express) báo cho nó route; không có thì bạn chỉ nhận được `GET`, có cardinality thấp nhưng mơ hồ. Đừng bao giờ lùi về dùng URL thô.",
            "**Span của HTTP client:** method, hoặc method cộng một URL template do bạn định nghĩa. Không phải URL đầy đủ kèm query string.",
            "**Span của database:** thao tác và bảng, ví dụ `SELECT progress` hoặc `INSERT submissions`, không bao giờ là nội dung câu lệnh.",
            "**Span của messaging:** thao tác và đích đến, ví dụ `send grading` và `process grading`.",
            "**Span của riêng bạn:** một động từ và một đối tượng từ một bộ từ vựng cố định: `plagiarism.check`, `grade submission`, `leaderboard.update`. Nếu bạn muốn đặt một biến vào tên span, thì đó là một attribute.",
        ]),
        p("Các quy tắc này theo quy ước ngữ nghĩa của OpenTelemetry cho tên span. Các quy ước được đánh version và một số phần vẫn bị đánh dấu là thử nghiệm, nên hãy kiểm tra version mà các thư viện instrumentation của bạn cài đặt thay vì sao chép tên từ một bài blog."),

        h2("4. Attribute: dùng quy ước, biết rõ version"),
        p("Attribute mang các chi tiết: route, status code, bảng, hàng đợi, các id của riêng bạn. Hãy dùng **quy ước ngữ nghĩa** cho bất cứ thứ gì chúng có định nghĩa, vì các backend xây tính năng trên chính xác những key đó (tỷ lệ lỗi theo route, panel database, service map). Hai cái bẫy:"),
        bullets([
            "**Tên đã đổi giữa các version.** Quy ước HTTP ổn định đổi tên `http.method` thành `http.request.method`, `http.status_code` thành `http.response.status_code` và thay `http.target` bằng `url.path` và `url.query`. Quy ước database chuyển từ `db.statement` sang `db.query.text` và từ `db.system` sang `db.system.name` ở các version sau. Nhiều package instrumentation cho bạn chọn bằng `OTEL_SEMCONV_STABILITY_OPT_IN` (ví dụ `http`, hoặc `http/dup` để phát ra cả hai trong lúc migration). Hãy kiểm tra dashboard và cảnh báo của bạn truy vấn những key nào trước khi chuyển.",
            "**Attribute của riêng bạn cần một namespace và một kiểu.** `submission.id` và `course.id` dễ đọc trong khóa học này; trong một hệ thống thật, một tiền tố như `codedev.` tránh đụng với các quy ước tương lai. Hãy giữ kiểu ổn định (một id luôn là chuỗi), nếu không truy vấn sẽ hỏng trong im lặng.",
        ]),
        p("Id dùng làm **attribute của span** thì ổn: một trace backend được xây để lưu attribute có cardinality cao và tìm theo chúng, đúng là cách bài 2.2 đã tìm ra trace mồ côi. Cũng những id đó làm **label của metric** thì là chuyện khác (chương 3)."),

        h2("5. Những gì không bao giờ được vào span"),
        p("Trace được sao chép tới một backend mà nhiều người đọc được hơn database của bạn, được giữ nhiều tuần, và được export tới các nhà cung cấp. Hãy coi mọi attribute như thể nó sẽ được đọc bởi tất cả những ai có quyền vào giao diện trace."),
        bullets([
            "**Secret:** header `Authorization` và `Cookie`, API key, session token, token đặt lại mật khẩu trong query string (`?token=` ở B), URL đã ký. Việc ghi lại header của request là opt-in trong HTTP instrumentation; hãy đưa vào allowlist số ít header bạn cần.",
            "**Dữ liệu cá nhân:** địa chỉ email, tên, số điện thoại, địa chỉ IP nếu chính sách quyền riêng tư của bạn quy định vậy. Hãy dùng một id bí danh (`u_8812`) và tra người đó trong hệ thống được phép giữ dữ liệu của họ.",
            "**SQL đầy đủ kèm giá trị:** một câu lệnh có literal có thể chứa bất cứ thứ gì hàng đó chứa, kể cả hash mật khẩu. Các database instrumentation thường ghi nội dung đã tham số hóa (`... WHERE id = $1`) và bỏ giá trị ra trừ khi bạn bật một tùy chọn cho việc đó; hãy giữ nguyên như vậy, và sanitize các câu lệnh bạn tự ghi lại.",
            "**Body:** body của request và response, và ở CodeDev là **code nguồn** của người học, vốn là công sức của họ và có thể chứa secret của chính họ.",
        ]),
        p("Hãy sửa ở nguồn trước: đừng set attribute đó. Rồi thêm phòng thủ nhiều lớp ở Collector, nơi các processor `attributes`, `transform` và `redaction` có thể xóa hoặc hash key và che các giá trị khớp một pattern (hãy kiểm tra bản phân phối Collector của bạn có những processor nào). Và hãy xử lý một lần rò rỉ như B như một sự cố: dữ liệu đã được lưu rồi, nên hãy purge hoặc cho nó hết hạn trong backend và rotate các token đã bị lộ."),

        h2("6. Event hay span con?"),
        p("Cả hai đều nằm bên trong một span. Một **span con** là một thao tác có điểm bắt đầu, điểm kết thúc, status riêng và attribute riêng, và nó hiện ra trong waterfall. Một **span event** là một điểm có timestamp bên trong một span, có attribute, và không có thời lượng."),
        bullets([
            "**Dùng span con** khi công việc tốn một lượng thời gian tự nó có ý nghĩa và tự nó có thể thất bại: một truy vấn, một lệnh gọi HTTP, bước kiểm tra đạo văn, mỗi lần thử của một lệnh gọi được thử lại (quy ước HTTP ghi mỗi lần gửi lại thành một client span riêng).",
            "**Dùng event** cho một khoảnh khắc: một lần cache miss, một quyết định thử lại, \"lock acquired\", một cảnh báo validate. Exception được ghi thành một event có tên `exception` (`span.recordException(err)`), cùng với status lỗi trên span.",
            "**Không dùng cái nào bên trong vòng lặp nóng.** Chấm 400 ca kiểm thử thành 400 span con khiến trace không đọc nổi và đắt đỏ. Hãy ghi một span `run tests` với số lượng và thời lượng làm attribute, và thêm một event cho mỗi ca thất bại, hoặc chỉ tạo span con cho các ca chậm hơn một ngưỡng.",
        ]),

        h2("7. Link: khi một span cha là không đủ"),
        p("Một span có nhiều nhất một cha. Có hai hình dạng phổ biến không vừa với quy tắc đó:"),
        bullets([
            "**Fan-in (batch).** Worker bảng xếp hạng lấy tối đa 100 job \"score changed\" từ 100 request khác nhau và cập nhật bảng xếp hạng một lần. Span `process leaderboard-updates` của nó không thể là con của 100 trace. Hãy cho nó các **link** tới 100 context của producer và ghi `messaging.batch.message_count`; từ bất kỳ request nào bạn cũng theo được link tới batch đã xử lý nó.",
            "**Công việc tiếp theo kéo dài hoặc độc lập.** Một job chạy sau nhiều giờ, hay một lần tính lại hằng đêm do nhiều event trước đó khởi động, tạo ra một trace rất dài và phần lớn trống rỗng nếu nó là span con. Hãy bắt đầu một trace mới và link nó tới context đã gây ra nó.",
        ]),
        code("typescript", `
import { ROOT_CONTEXT, SpanKind, SpanStatusCode, propagation, trace, type SpanContext } from "@opentelemetry/api";

const tracer = trace.getTracer("leaderboard-worker");

async function processBatch(jobs: Job<ScoreChanged>[]): Promise<void> {
  const links = jobs
    .map((job) => trace.getSpanContext(propagation.extract(ROOT_CONTEXT, job.data.otel ?? {})))
    .filter((ctx): ctx is SpanContext => ctx !== undefined)
    .map((ctx) => ({ context: ctx }));

  await tracer.startActiveSpan("process leaderboard-updates", {
    kind: SpanKind.CONSUMER,
    links,                                               // the SDK caps links per span (OTEL_SPAN_LINK_COUNT_LIMIT)
    attributes: { "messaging.destination.name": "leaderboard-updates", "messaging.batch.message_count": jobs.length },
  }, async (span) => {
    try {
      await leaderboard.applyBatch(jobs.map((j) => j.data));
    } catch (err) {
      span.recordException(err as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw err;
    } finally {
      span.end();
    }
  });
}`, "leaderboard.worker.ts (OpenTelemetry API 1.x)"),

        h2("8. Sampling: bạn giữ những trace nào"),
        p("Giữ mọi span của mọi request thường quá đắt, nên trace được sampling. Quyết định được đưa ra ở đâu sẽ thay đổi những gì bạn tìm được về sau."),
        bullets([
            "**Head sampling** quyết định khi root span bắt đầu, trước khi bất cứ điều gì xảy ra. `ParentBasedSampler({ root: new TraceIdRatioBasedSampler(0.1) })` (hoặc `OTEL_TRACES_SAMPLER=parentbased_traceidratio` với `OTEL_TRACES_SAMPLER_ARG=0.1`) giữ khoảng 10% trace, và phần parent-based khiến mọi service phía sau theo quyết định được mang trong flags của `traceparent`, nên các trace được giữ là đầy đủ. Nó rẻ và đơn giản. Nó cũng mù: một lỗi hay một timeout xảy ra muộn hơn trong request được giữ với cùng xác suất 10% như một lần thành công nhanh.",
            "**Tail sampling** quyết định sau khi các span của một trace đã tới nơi, ở Collector (processor `tail_sampling` trong bản contrib). Các policy như \"giữ mọi trace có status lỗi\", \"giữ các trace chậm hơn 2 s\" và \"giữ 5% phần còn lại\" giữ đúng những trace hiếm bạn cần. Cái giá: mọi span của một trace phải tới cùng một instance Collector (định tuyến theo trace id, ví dụ bằng load-balancing exporter), Collector giữ trace trong bộ nhớ trong lúc chờ, và các span tới sau cửa sổ quyết định, chẳng hạn một worker lấy job vài phút sau, được quyết định mà không có phần còn lại của trace.",
        ]),
        p("Hãy nhìn lại C với điều đó trong đầu: 7 timeout trên 2.140 job, giữ ở mức 10%, nghĩa là trung bình 0,7 trace timeout mỗi ngày, và khoảng một nửa số ngày như vậy thì không có trace nào. Hai quy tắc suy ra từ đó. **Đếm bằng metric, giải thích bằng trace**: metric không bị sampling, nên tỷ lệ timeout và cảnh báo của nó phải đến từ một counter, không phải từ việc tìm kiếm trace. Và **sampling theo kết cục khi các lỗi hiếm quan trọng**: tail sampling với một policy lỗi, hoặc ít nhất một tỷ lệ head sampling cao hơn cho các trace riêng của worker nếu chúng là các trace tách biệt (được link)."),

        challenge("chal_quiz_otl_231"),

        h2("9. Ví dụ chi tiết: thiết kế span của luồng nộp bài"),
        p("Hãy viết bản thiết kế ra ở nơi team review được, cạnh code. Với luồng nộp bài của CodeDev, nó vừa một màn hình:"),
        code("text", `
Span name                     Kind      Key attributes                                          Notes
POST /submissions             SERVER    http.request.method, http.route, http.response.status_code,
                                        submission.id, course.id                                 from instrumentation + 2 custom
auth.verify                   INTERNAL  (none)                                                   no token, no user e-mail
SELECT problems               CLIENT    db.system.name, db.operation.name, db.collection.name    query text parameterised only
plagiarism.check              CLIENT    submission.id, plagiarism.verdict                        no source code
INSERT submissions            CLIENT    db.* as above
send grading                  PRODUCER  messaging.destination.name=grading, messaging.message.id  carrier injected into job
process grading               CONSUMER  messaging.*, submission.id                               child of send grading
  run tests                   INTERNAL  tests.total, tests.failed                                event per failing case
process leaderboard-updates   CONSUMER  messaging.batch.message_count                            links, no parent
Events: cache miss, exception (recordException + ERROR status)
Never: Authorization, Cookie, e-mail, names, request bodies, learner code, SQL values`, "docs/observability/span-design.md"),

        h2("10. Cách kiểm chứng"),
        p("Thiết kế span sẽ mục dần nếu không có bài kiểm thử nào kiểm tra nó. Hãy chạy luồng với in-memory exporter và assert trên kết quả:"),
        code("typescript", `
const ALLOWED_NAMES = new Set(["POST /submissions", "auth.verify", "SELECT problems", "plagiarism.check",
  "INSERT submissions", "send grading", "process grading", "run tests"]);
const FORBIDDEN_KEY = /authorization|cookie|password|token|e-?mail|body|source/i;
const LOOKS_PERSONAL = /@|Bearer |\\$2[aby]\\$/;

test("submit flow spans follow the span design", async () => {
  await submitAndGrade(fixtures.submission);
  for (const span of exporter.getFinishedSpans()) {
    expect(ALLOWED_NAMES).toContain(span.name);
    for (const [key, value] of Object.entries(span.attributes)) {
      expect(key).not.toMatch(FORBIDDEN_KEY);
      expect(String(value)).not.toMatch(LOOKS_PERSONAL);
    }
  }
});`, "span-design.test.ts"),
        bullets([
            "**Trên production, theo dõi số tên span khác nhau theo từng service.** Nó nên xấp xỉ số route cộng các operation tự định nghĩa của bạn, và đi ngang khi traffic tăng.",
            "**Tìm rò rỉ trong backend theo lịch:** các giá trị attribute chứa `@`, `Bearer `, `$2b$` hoặc `password`. Không có kết quả nào là kết quả duy nhất chấp nhận được.",
            "**Kiểm tra sampling với một sự kiện hiếm đã biết.** Đếm số lỗi trong metric của một ngày, đếm số trace lỗi bạn tìm được cho cùng ngày đó; tỷ số là tỷ lệ sampling thực tế của bạn đối với lỗi.",
        ]),

        h2("11. Lỗi thường gặp"),
        bullets([
            "**URL thô hoặc id trong tên span.** Cách nhận ra: danh sách operation lớn lên theo traffic, hoặc backend bắt đầu gom các tên thành \"other\".",
            "**Trộn các version của quy ước.** Một nửa số service phát ra `http.status_code`, nửa kia `http.response.status_code`, và panel tỷ lệ lỗi lặng lẽ chỉ phủ một nửa traffic. Cách nhận ra: một truy vấn dashboard trả về ít request hơn số load balancer đếm được.",
            "**Ghi lại \"mọi thứ, phòng khi cần\".** Header, body, SQL đầy đủ. Cách nhận ra: bất kỳ giá trị attribute nào chứa `@`, một tiền tố token hoặc một hash; hãy chạy bài kiểm thử ở trên.",
            "**Một span con cho mỗi vòng lặp.** Cách nhận ra: trace có hàng nghìn span giống hệt nhau và giao diện trace mất vài giây để mở.",
            "**Tìm kiếm trace để lấy tỷ lệ lỗi.** Khi có sampling, một lần tìm kiếm trace đếm thiếu theo đúng tỷ lệ sampling. Cách nhận ra: một cảnh báo hoặc báo cáo đếm trace thay vì đọc một metric.",
        ]),

        h2("12. Tóm tắt"),
        numbered([
            "Tên span mô tả loại thao tác và đến từ một tập nhỏ cố định (route template, thao tác cộng bảng hoặc hàng đợi); mọi thứ định danh một request đều vào attribute.",
            "Attribute theo quy ước ngữ nghĩa của một version đã biết, và không bao giờ mang secret, dữ liệu cá nhân, giá trị SQL, body hay code của người học. Loại bỏ ở nguồn, che ở Collector như tuyến phòng thủ thứ hai.",
            "Dùng event cho khoảnh khắc và span con cho thao tác, link cho batch và các công việc tiếp theo kéo dài, và nhớ rằng head sampling giữ các lỗi hiếm ở cùng tỷ lệ thấp như mọi thứ khác: đếm bằng metric, giữ trace lỗi bằng tail sampling.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OpenTelemetry concepts: Signals (trace, span, event, link) - https://opentelemetry.io/docs/concepts/signals/",
            "OpenTelemetry semantic conventions: span của HTTP, database và messaging - opentelemetry.io/docs/specs/semconv/",
            "OpenTelemetry concepts: Sampling - opentelemetry.io/docs/concepts/sampling/",
            "W3C Trace Context (flag sampled) - https://www.w3.org/TR/trace-context/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): review span của chính bạn",
            "Chọn một service bạn sở hữu. Export danh sách tên span khác nhau trong một tuần và các key attribute của mười span xuất hiện nhiều nhất. Đánh dấu mọi tên chứa một biến và mọi key hay giá trị rơi vào mục 5, viết bảng thiết kế span cho luồng chính của nó như mục 9, và ước tính bạn giữ được bao nhiêu trace của lỗi hiếm nhất mỗi ngày với sampler hiện tại."),
    ],
});
