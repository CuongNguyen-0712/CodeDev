// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Log có cấu trúc kèm trace id",
    description:
        "Một job chấm bài thất bại và worker log \"Grading failed for submission\" không kèm id nào, một Error in ra thành {} và nguyên vẹn bearer token của một người học: không ai nối được dòng đó với request đã thất bại. Bạn sẽ học cách viết một object JSON trên mỗi dòng với các field cố định, level để kiểm soát chi phí, child logger mang theo context, trace id và span id đang hoạt động trên mọi dòng, che dữ liệu ở mọi độ sâu và error giữ được name cùng stack frame - rồi tự dựng logger đó và chạy nó với các lệnh gọi đã ghi sẵn.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev (NestJS API, worker chấm bài, pino, OpenTelemetry)",
        problem:
            "Một người học báo rằng bài nộp của cô cho thử thách c_17 cứ ở trạng thái \"Đang chấm\" mãi. Bộ phận hỗ trợ có submission id s_981 và thời điểm. Log của worker trong phút đó có 300 dòng kiểu \"Grading failed for submission\" và \"[object Object]\", không dòng nào có submission id hay trace id, nên không ai biết dòng nào là của cô hay request nào đã tạo ra job. Trong lúc tìm, team phát hiện request logger của API in toàn bộ header của request, gồm cả bearer token trong Authorization của người học, vào một log index mà 40 người đọc được.",
    },

    content: [
        h2("1. Sự cố: một dòng log bạn không nối được"),
        p("Phần xử lý lỗi của worker, đúng như vào ngày có báo cáo:"),
        code("typescript", `
// grading.worker.ts - before
try {
    const result = await this.grading.run(job.data.code, job.data.challengeId);
    await this.submissions.saveResult(job.data.submissionId, result);
} catch (err) {
    this.logger.error("Grading failed for submission", JSON.stringify(err));
}`, "grading.worker.ts"),
        p("Và thứ nó đã ghi, giữa 300 dòng tương tự trong cùng một phút:"),
        code("text", `
[Nest] 41  - 10/20/2026, 9:14:05 AM   ERROR [GradingWorker] Grading failed for submission
[Nest] 41  - 10/20/2026, 9:14:05 AM   ERROR [GradingWorker] {}`, "worker stdout"),
        p("Ba lỗi riêng biệt ẩn trong hai dòng này. Message **không có định danh nào**: không có submission id, không có job id, không có trace id của request đã tạo ra job. Error là **`{}`**: `JSON.stringify` chỉ sao chép các thuộc tính enumerable của riêng object, mà `message` và `stack` của một `Error` thì không enumerable. Và dòng này là **văn bản**: muốn lọc theo bất cứ thứ gì, bạn cần một biểu thức chính quy sẽ hỏng vào ngày ai đó viết lại message."),
        p("Lỗi thứ tư nằm ở API, được tìm thấy trong lúc tìm kiếm:"),
        code("typescript", `
// submissions.controller.ts - before
this.logger.log(\`submit \${JSON.stringify({ body: dto, headers: req.headers })}\`);
// -> submit {"body":{...},"headers":{"authorization":"Bearer eyJhbGciOi...","cookie":"..."}}`, "submissions.controller.ts"),
        p("Một bearer token trong log index là một thông tin xác thực mà bất kỳ ai có quyền đọc đều dùng được cho tới khi nó hết hạn. Log được sao chép tới nhiều nơi hơn, giữ lâu hơn và được nhiều người đọc hơn so với database: hãy coi những gì bạn ghi vào log là đã công bố."),

        h2("2. Tái hiện trong ba mươi giây"),
        p("Cả hai hành vi đều là JavaScript thuần, nên bạn có thể xác nhận chúng trong một Node REPL trước khi đụng tới logger:"),
        code("bash", `
$ node -e 'console.log(JSON.stringify(new TypeError("Cannot read properties of undefined")))'
{}
$ node -e 'const e = new TypeError("x"); console.log(Object.keys(e), e.stack.split("\\n")[1].trim())'
[] at [eval]:1:11`, "terminal"),
        p("Và phép nối bạn đã không làm được: tìm trong log của worker submission id mà người học đưa cho bộ phận hỗ trợ."),
        code("bash", `
$ grep -c "s_981" worker-2026-10-20.log
0
$ grep -c "Grading failed" worker-2026-10-20.log
311`, "terminal"),
        p("Không dòng nào nhắc tới bài nộp; 311 dòng nói có gì đó thất bại. Đó là định nghĩa của một log bạn không dùng được: nó cho bạn biết bao nhiêu lần, việc mà metric làm tốt hơn, chứ không cho biết cái nào, thứ duy nhất log sinh ra để làm."),

        h2("3. Log có cấu trúc: một object JSON trên mỗi dòng"),
        p("Một **log có cấu trúc** ghi mỗi bản ghi thành một object JSON trên một dòng, với tên field không bao giờ đổi. Message vẫn ngắn và dành cho người đọc; mọi thứ bạn có thể muốn lọc hay nối đều vào field riêng của nó:"),
        code("json", `
{"time":"2026-10-20T09:14:05.112Z","level":"error","msg":"grading failed","trace_id":"4bf92f3577b34da6a3ce929d0e0e4736","span_id":"53995c3f42cd8ad8","challengeId":"c_17","err":{"name":"TypeError","message":"Cannot read properties of undefined (reading 'score')","stack":"at GradingWorker.grade (/app/dist/grading/grading.worker.js:42:17)"},"jobId":"g_77120","service":"grading-worker","submissionId":"s_981"}`, "worker stdout (after)"),
        p("Giờ thì `submissionId:\"s_981\"` tìm ra dòng đó, `trace_id` nối nó với request đã tạo ra job và với các dòng của API, và `level:\"error\"` đếm được mà không cần phân tích tiếng Anh. Các quy tắc khiến điều này chạy được:"),
        bullets([
            "**Field cố định đứng trước, theo thứ tự cố định.** `time` (ISO 8601, UTC), `level`, `msg`, rồi `trace_id` và `span_id`. Người đọc lướt qua các dòng thô luôn tìm thấy chúng ở cùng một chỗ; parser thì không quan tâm, con người thì có.",
            "**Một bản ghi, một dòng.** Một stack trace in ra trên 15 dòng thành 15 bản ghi trong phần lớn pipeline log, và chỉ bản ghi đầu tiên có level. JSON escape giữ ký tự xuống dòng bên trong chuỗi; hãy giữ stack ngắn (frame trên cùng thường là đủ trên dòng log; stack đầy đủ thuộc về exception event của span).",
            "**Cùng tên, cùng nghĩa, ở mọi nơi.** `submissionId` ở API và `submission_id` ở worker là hai field. Hãy thống nhất tên (quy ước ngữ nghĩa của OpenTelemetry là một nguồn tốt cho các tên phổ biến) và giữ đúng chúng.",
            "**Level là con số.** pino dùng trace 10, debug 20, info 30, warn 40, error 50, fatal 60; một logger đặt ở `info` ghi từ 30 trở lên. Production thường chạy ở `info`; `debug` chỉ dành cho một khoảng thời gian giới hạn trên một service giới hạn, vì chi phí log tính theo byte.",
            "**Context bằng child logger.** Thay vì lặp lại `submissionId` trong mọi lệnh gọi, hãy tạo `log = logger.child({ submissionId, jobId })` một lần cho mỗi job. Các **binding** của child được gộp vào mọi dòng; khi một lệnh gọi truyền cùng key, giá trị của lệnh gọi thắng.",
        ]),
        callout("info", "Khi nào không nên ghi JSON",
            "Một công cụ CLI in ra cho con người, hay terminal của bạn khi phát triển trên máy cục bộ, đọc dưới dạng văn bản sẽ dễ hơn. Hãy giữ JSON làm định dạng tiến trình ghi ra ở mọi môi trường được deploy, và in đẹp nó trên máy cục bộ bằng một công cụ như pino-pretty nối pipe sau tiến trình - đừng đổi định dạng của logger dựa trên một phỏng đoán về môi trường."),
        h3("Trace id phải có trên mọi dòng"),
        p("Dòng log nối được vì logger đọc **span đang hoạt động** lúc nó ghi và sao chép các id của span. Trong OpenTelemetry JS, `trace.getActiveSpan()` trả về span của async context hiện tại (bài 4 cho thấy context đó sống sót qua `await` và hàng đợi ra sao), và `span.spanContext()` cho `traceId` và `spanId`. Hãy đọc chúng **lúc ghi**: một logger tạo lúc khởi động không có span đang hoạt động, và một child logger tạo trong một request có thể ghi dòng trong lúc xử lý một request khác."),
        h3("Che dữ liệu và error"),
        p("Hai quy tắc bảo vệ những người có trong dữ liệu của bạn và người đang debug lúc 2 giờ sáng:"),
        bullets([
            "**Che mặc định, ở mọi độ sâu.** Các key như `authorization`, `cookie`, `password` và `token` phải được thay thế ở bất cứ đâu chúng xuất hiện: `req.headers.authorization` nguy hiểm ngang với một `authorization` ở cấp cao nhất. Tốt hơn nữa, đừng log nguyên cả object mà bạn không tự dựng: hãy log `{ method, url, userId }`, không phải `req`.",
            "**Serialize error một cách tường minh.** Giữ `name`, `message` và stack frame đầu tiên. Serializer `err` chuẩn của pino làm việc này cho key `err`; một logger viết tay phải kiểm tra `instanceof Error` trước khi coi một giá trị là object thường.",
        ]),

        challenge("chal_quiz_otl_121"),

        h2("4. Ví dụ chi tiết: pino kèm trace id trong API của CodeDev"),
        p("Logger của API sau bản sửa. Nó dùng các tùy chọn pino hiện có, nhưng tên tùy chọn thay đổi giữa các phiên bản major, các helper của OpenTelemetry cũng vậy: hãy kiểm tra tài liệu pino và OpenTelemetry JS cho phiên bản của bạn."),
        code("typescript", `
// src/logging/logger.ts
import pino from "pino";
import { trace } from "@opentelemetry/api";

export const logger = pino({
    level: process.env.LOG_LEVEL ?? "info",
    base: { service: "codedev-api" },
    timestamp: pino.stdTimeFunctions.isoTime,          // "time":"2026-10-20T09:14:05.112Z"
    formatters: { level: (label) => ({ level: label }) }, // "level":"error" instead of 50
    // pino's redact takes PATHS: list every place a secret can appear, wildcards included
    redact: {
        paths: ["authorization", "*.authorization", "req.headers.authorization", "req.headers.cookie", "*.password", "*.token"],
        censor: "[REDACTED]",
    },
    // called for every line: the ids of the span that is active right now
    mixin() {
        const span = trace.getActiveSpan();
        if (!span) return {};
        const { traceId, spanId } = span.spanContext();
        return { trace_id: traceId, span_id: spanId };
    },
});`, "logger.ts"),
        p("OpenTelemetry cũng có sẵn một instrumentation cho pino để chèn cùng các id đó (`trace_id`, `span_id`, `trace_flags`) mà không cần mixin; cách nào cũng được, miễn là đúng một trong hai làm việc đó. Sau đó worker tạo một child cho mỗi job và truyền error dưới key `err`:"),
        code("typescript", `
// src/grading/grading.worker.ts - after
async process(job: Job<GradingJob>) {
    const log = logger.child({ submissionId: job.data.submissionId, jobId: job.id, challengeId: job.data.challengeId });
    log.info("grading started");
    try {
        const result = await this.grading.run(job.data.code, job.data.challengeId);
        await this.submissions.saveResult(job.data.submissionId, result);
        log.info({ passed: result.passed, durationMs: result.durationMs }, "grading finished");
    } catch (err) {
        log.error({ err }, "grading failed");   // name, message and stack via pino's err serializer
        throw err;                              // let the queue retry; logging is not handling
    }
}`, "grading.worker.ts"),
        p("Và controller log những gì nó cần thay vì cả request:"),
        code("typescript", `
this.logger.info(
    { userId: user.id, challengeId: dto.challengeId, language: dto.language, bytes: dto.code.length },
    "submission received",
);`, "submissions.controller.ts"),
        p("Bài tập bên dưới dựng phần lõi của một logger như vậy mà không dùng pino, nên mọi quy tắc đều do bạn làm cho đúng: thứ tự field, level, binding, span đang hoạt động được đọc lúc ghi, che dữ liệu ở mọi độ sâu (theo tên key, không phân biệt hoa thường - cố ý chặt hơn các path của pino), error, giá trị undefined và chuỗi dài. Runner phát lại một chuỗi lệnh gọi theo kịch bản trên một đồng hồ giả và một stack các span đang hoạt động, rồi so sánh chính xác từng dòng."),
        challenge("chal_coding_otl_122"),

        h2("5. Cách kiểm chứng log của bạn"),
        bullets([
            "**Viết unit test cho logger với một sink trong bộ nhớ**, như bài tập làm: một đồng hồ cố định, một span đang hoạt động giả, và chính xác các dòng mong đợi. Đưa vào bài kiểm thử một secret lồng bên trong và một `Error` - đó là hai thứ hỏng trong im lặng.",
            "**Mọi dòng phải parse được.** Trong CI, chạy ứng dụng cho một request và nối pipe stdout qua một phép kiểm tra: `node -e` đọc từng dòng và gọi `JSON.parse` trên mỗi dòng sẽ làm build thất bại ở dòng văn bản đầu tiên ai đó thêm vào bằng `console.log`.",
            "**Nối một request từ đầu đến cuối.** Gửi một `POST /submissions` ở staging, lấy `trace_id` từ dòng của API và truy vấn log backend theo nó: bạn phải nhận được các dòng của API và các dòng của worker, và giao diện trace phải hiện cùng id đó.",
            "**Tìm secret.** Truy vấn log index với `Bearer `, `password` và tên cookie của bạn một lần sau mỗi release. Không có kết quả nào là câu trả lời duy nhất chấp nhận được.",
            "**Theo dõi khối lượng.** Số byte mỗi phút theo từng service, từ log backend hoặc collector, trên một dashboard. Một release làm nó tăng gấp đôi là có một dòng debug hoặc nguyên một object trong vòng lặp.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Log một Error bằng `JSON.stringify` hoặc template string.** Bạn nhận được `{}` hoặc `[object Object]`. Cách nhận ra: `\"err\":{}` hoặc `[object Object]` trong index. Hãy truyền error dưới key `err` cho một serializer đọc `name`, `message` và `stack`.",
            "**Tưởng rằng danh sách redact khớp key ở mọi độ sâu.** Trong pino đó là một danh sách path; `authorization` không bao trùm `req.headers.authorization`. Cách nhận ra: một bài kiểm thử log một secret lồng bên trong rồi kiểm tra output, hoặc một lần tìm `Bearer ` trong index.",
            "**Đọc trace id lúc logger được tạo.** Một child logger dựng trong constructor hoặc lúc khởi động không giữ span nào, hoặc giữ nhầm span. Cách nhận ra: các dòng trên đường đi của request không có `trace_id`, hoặc có cùng `trace_id` ở các request khác nhau.",
            "**Nội suy id vào message.** `Grading failed for s_981` không lọc hay gom nhóm được. Cách nhận ra: các message chỉ khác nhau ở một id. Hãy giữ message cố định và đặt id vào một field.",
            "**Tham số đắt đỏ ở một level đã tắt.** `log.debug({ summary: summarize(results) })` vẫn dựng bản tóm tắt ngay cả khi debug tắt. Cách nhận ra: hàm đó xuất hiện trong CPU profile của production. Hãy chắn nó bằng một phép kiểm tra level hoặc bỏ nó đi.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Ghi một object JSON trên mỗi dòng với các field cố định đứng trước - time, level, msg, trace_id, span_id - và các định danh trong field riêng, không bao giờ nằm trong message.",
            "Đọc id của span đang hoạt động lúc dòng được ghi, và mang context của request bằng child logger có binding mà các field của lệnh gọi có thể ghi đè.",
            "Che secret ở mọi độ sâu, serialize error thành name, message và một stack frame, và dùng level để kiểm soát chi phí; kiểm thử tất cả bằng một sink trong bộ nhớ.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OpenTelemetry, Signals - Logs, và mô hình dữ liệu log: opentelemetry.io/docs/concepts/signals/logs/",
            "Tài liệu pino: redaction, serializers, formatters và mixin (getpino.io)",
            "OpenTelemetry JS: @opentelemetry/api trace.getActiveSpan() và pino instrumentation (kiểm tra tài liệu hiện tại)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm vào một service của bạn một bước CI khởi động nó, gửi một request và thất bại nếu có dòng stdout nào không phải JSON, thiếu trace_id trên đường đi của request, hoặc chứa \"Bearer \". Sau đó ghi lại tên field của team bạn (userId hay user_id?) ở một chỗ và sửa ba dòng đầu tiên không khớp."),
    ],
});
