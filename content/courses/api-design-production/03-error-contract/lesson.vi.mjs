// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Một error contract: code, message, details & trace id",
    description:
        "CodeDev API trả lỗi theo ba dạng - body validation mặc định của NestJS, problem+json từ filter của enrollment và một định dạng payments cũ - và ứng dụng mobile hiện \"undefined\" trong một nửa số banner lỗi. Bạn sẽ học cách định nghĩa một error contract dựa trên RFC 9457 với một mã ổn định cho máy đọc, một message key mà client tự dịch, các field detail có thứ tự và giới hạn số lượng, và một trace id dẫn tới log, rồi tạo nó từ một formatter duy nhất không bao giờ để lộ thông điệp nội bộ cho lỗi 5xx.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (team nền tảng)",
        problem:
            "Số liệu analytics tuần trước của team mobile cho thấy 2.380 banner lỗi, và 1.214 trong số đó chỉ ghi đúng \"undefined\". Bộ phận hỗ trợ không thể giúp những người học đó: ảnh chụp màn hình không có thông điệp nào và không có gì để tìm trong log. API tại https://api.codedev.test có ba định dạng lỗi: lỗi validation đến từ response mặc định của ValidationPipe trong NestJS, lỗi enrollment đến từ ProblemFilter được thêm vào quý trước (application/problem+json), còn lỗi thanh toán đến từ một filter cũ hơn trong module payments, bọc chúng trong {\"error\":{\"code\",\"msg\"}}. Ứng dụng đọc body.message, thứ chỉ một trong ba định dạng có.",
    },

    content: [
        h2("1. Sự cố: ba dạng lỗi, một banner"),
        p("Ứng dụng mobile có một error handler duy nhất, và nó không sai với API mà nó được viết cho:"),
        code("typescript", `
// mobile app 3.6 - shared error handling
async function handleError(res: Response) {
  const body = await res.json();
  showBanner(String(body.message));
}`, "errors.ts"),
        p("Khi nó được viết, mọi lỗi đều đến từ cơ chế xử lý có sẵn của NestJS, với body có `message`. Từ đó hai team đã cải thiện lỗi một cách độc lập: team enrollment thêm một filter theo RFC 9457 với `title` và `detail`, còn module payments giữ định dạng riêng có từ trước khi chuyển sang NestJS. Mỗi định dạng tự nó đều hợp lý. Gộp lại, chúng có nghĩa là không client nào parse được một lỗi nếu không biết team nào đã viết endpoint."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Kích hoạt mỗi loại một lỗi và so sánh các body:"),
        code("bash", `
curl -s -X POST https://api.codedev.test/enrollments -H "Authorization: Bearer $TOKEN" \\
  -H "Content-Type: application/json" -d '{"email":"ana@"}'
{"statusCode":400,"message":["email must be an email","courseId should not be empty"],"error":"Bad Request"}

curl -s -X POST https://api.codedev.test/enrollments -H "Authorization: Bearer $TOKEN" \\
  -H "Content-Type: application/json" -d '{"courseId":"crs_42"}'
{"type":"https://api.codedev.test/problems/already-enrolled","title":"Already enrolled","status":409,
 "detail":"You are already enrolled in crs_42.","instance":"/enrollments"}

curl -s -X POST https://api.codedev.test/orders -H "Authorization: Bearer $TOKEN" \\
  -H "Content-Type: application/json" -d '{"courseId":"crs_42","card":"tok_declined"}'
{"error":{"code":"CARD_DECLINED","msg":"The card was declined."}}`, "terminal"),
        p("Sau đó tìm nơi tạo ra từng dạng. Mọi body rời một ứng dụng NestJS dưới dạng lỗi đều đi qua một exception filter, nên các filter là toàn bộ câu chuyện:"),
        code("bash", `
grep -rn "@Catch(" src/
src/enrollments/problem.filter.ts:12:@Catch(DomainError)
src/payments/payment-error.filter.ts:8:@Catch(PaymentError)
# ...and everything else falls through to Nest's built-in BaseExceptionFilter`, "terminal"),
        p("Ba nơi tạo, ba dạng, và một bên dùng chỉ đọc được một trong số đó. Số liệu analytics khớp: khoảng một nửa số banner đến từ lỗi enrollment và lỗi thanh toán, và đó chính là những banner ghi \"undefined\". Cách sửa không phải là một ứng dụng thông minh hơn; client tiếp theo (web app, một tích hợp của đối tác) sẽ đụng cùng bức tường. Cách sửa là một contract, được cưỡng chế ở một chỗ."),

        h2("3. Ý tưởng cốt lõi: một contract, một formatter"),
        h3("Contract"),
        p("Bắt đầu từ RFC 9457 (Problem Details), thứ mà client và công cụ đã biết, rồi thêm bốn member mà client của CodeDev yêu cầu. RFC 9457 cho phép rõ ràng các extension member, và client không biết chúng phải bỏ qua chúng:"),
        code("json", `
{
  "type": "https://api.codedev.test/problems/validation-failed",
  "title": "Bad Request",
  "status": 400,
  "code": "VALIDATION_FAILED",
  "message": "request.invalid",
  "details": [
    { "field": "courseId", "code": "isNotEmpty", "message": "validation.isNotEmpty" },
    { "field": "email", "code": "isEmail", "message": "validation.isEmail" }
  ],
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
  "instance": "/enrollments"
}`, "the CodeDev error contract (Content-Type: application/problem+json)"),
        bullets([
            "**`code`**: một mã ổn định cho máy đọc, dạng UPPER_SNAKE_CASE. Client rẽ nhánh theo nó (`switch (body.code)`), analytics gom nhóm theo nó. Một khi đã công bố, ý nghĩa của nó không bao giờ đổi, y như một status code. `type` mang cùng thông tin dưới dạng một URI có thể trỏ tới tài liệu; `code` là dạng dễ dùng trong switch.",
            "**`message`**: một **message key** (`enrollment.already_enrolled`) mà client tra trong bản dịch của chính nó, tiếng Việt hay tiếng Anh. Server không biết màn hình đang hiện ngôn ngữ nào, và một câu tiếng Anh không thể được dịch đáng tin cậy trên thiết bị. Client hiện một văn bản chung cho key mà nó chưa biết.",
            "**`details`**: một danh sách `{ field, code, message }` cho các lỗi thuộc về một phần của request: field trong form cần tô sáng, dòng CSV bị lỗi. Rỗng, không bao giờ thiếu, để client luôn duyệt được.",
            "**`traceId`**: id của request này trong log và trace. Màn hình của người học hiện nó, bộ phận hỗ trợ dán nó vào ô tìm kiếm log và thấy toàn bộ câu chuyện, kể cả stack.",
        ]),
        h3("Năm quy tắc mà formatter cưỡng chế"),
        numbered([
            "**Một nơi tạo.** Mọi lỗi, từ mọi module và từ chính framework, đều đi qua một hàm. Filter thứ hai là contract thứ hai.",
            "**5xx không nói gì nội bộ.** Với mọi status từ 500 trở lên, message là một key chung và details rỗng. Thông điệp được throw và stack đi vào log dưới trace id, không bao giờ tới client: chúng chứa host, tên bảng, đường dẫn file và đôi khi cả dữ liệu. `code` riêng của một domain error thì giữ lại được (nó là của chúng ta và đã được ghi tài liệu).",
            "**Details theo thứ tự ổn định.** Các validator có thể chạy theo thứ tự bất kỳ, và một API trả cùng các lỗi theo thứ tự khác là trả một câu trả lời khác: form hiện một lỗi đầu tiên khác, một snapshot test bị đảo kết quả. Sắp xếp theo field, rồi theo code.",
            "**Details có giới hạn.** Một lần import CSV 5.000 dòng không được tạo ra một error body 2 MB. Giữ một mức tối đa cố định và thêm một entry đánh dấu để client có thể nói \"và còn nữa\".",
            "**Chuyển key nguyên vẹn, không sao chép gì khác.** Formatter không cắt, viết lại hay dịch message key, và nó không bao giờ sao chép `value` bị từ chối vào một detail: nếu không, một lỗi validation trên field mật khẩu sẽ gửi mật khẩu ngược vào response và log.",
        ]),
        h3("Trace id đến từ đâu"),
        p("Trace id phải được biết trước khi bất kỳ code nào chạy, để mọi dòng log của request đều mang nó. Đọc header `traceparent` của W3C Trace Context khi một gateway hoặc client đã gửi nó (`00-<32 hex trace id>-<16 hex span id>-<flags>`), nếu không thì tạo một id mới, và giữ nó trong một context theo từng request mà cả logger và formatter đều đọc. Nếu bạn đã chạy OpenTelemetry, hãy dùng trace id của span đang hoạt động thay vì tự parse header. Khóa B3 gọi cùng ý tưởng này là correlation id; đặt tên nó là `traceId` và dùng định dạng trace context giúp id bạn hiện cho người học mở được distributed trace, không chỉ log."),
        h3("Khi nào không nên"),
        bullets([
            "**Không dùng một dạng cho body thành công.** Contract dành cho lỗi. Bọc mọi kết quả thành công trong `{ data, error: null }` không thêm được gì mà status code chưa nói.",
            "**Không dùng details cho mọi thứ.** Một 409 \"đã đăng ký học\" không có field nào để trỏ tới; `details` rỗng. Đừng chuyển lời giải thích của lỗi vào details để trông có vẻ kỹ lưỡng.",
            "**Không làm bảng dịch phía server trước.** Nếu bạn chỉ có một ngôn ngữ phía client, key vẫn tốn rất ít và để ngỏ cánh cửa; nhưng đừng xây một dịch vụ dịch trên API chỉ để điền `message`.",
        ]),

        challenge("chal_quiz_adp_131"),

        h2("4. Ví dụ minh họa: request context, validation và một filter"),
        p("Một middleware tạo request context trước khi bất kỳ handler nào chạy. `AsyncLocalStorage` giữ nó dùng được trong suốt phần còn lại của request mà không cần truyền qua mọi hàm:"),
        code("typescript", `
// common/request-context.ts
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";

export type RequestContext = { traceId: string; path: string };
export const requestContext = new AsyncLocalStorage<RequestContext>();

const TRACEPARENT = /^00-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/;

export function requestContextMiddleware(req: Request, _res: Response, next: NextFunction) {
  const match = TRACEPARENT.exec(req.header("traceparent") ?? "");
  const valid = match !== null && !/^0+$/.test(match[1]);           // all zeros is invalid in the spec
  const traceId = valid ? match[1] : randomBytes(16).toString("hex");
  requestContext.run({ traceId, path: req.path }, next);
}`, "request-context.ts"),
        p("Validation thôi tạo ra dạng riêng của nó. `ValidationPipe` nhận một `exceptionFactory` throw một `ValidationFailed` với các lỗi field dạng phẳng. Hãy để ý thứ nó không sao chép: `ValidationError` của class-validator mang `value` bị từ chối, và giá trị đó bị loại ra:"),
        code("typescript", `
// main.ts
app.use(requestContextMiddleware);
app.useGlobalPipes(new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  exceptionFactory: (errors) => new ValidationFailed(flatten(errors)),
}));
app.useGlobalFilters(new ErrorContractFilter());

function flatten(errors: ValidationError[], parent = ""): FieldError[] {
  return errors.flatMap((e) => {
    const field = parent ? \`\${parent}.\${e.property}\` : e.property;
    const own = Object.keys(e.constraints ?? {}).map((rule) => ({ field, code: rule, message: \`validation.\${rule}\` }));
    return [...own, ...flatten(e.children ?? [], field)];       // nested DTOs: "lessons.0.title"
  });
}`, "main.ts"),
        p("Và một filter cho mọi thứ. `@Catch()` không có tham số nhận mọi exception, kể cả của chính framework; filter payments bị xóa và `PaymentError` trở thành một `AppError` với code `CARD_DECLINED` và status 402:"),
        code("typescript", `
// common/error-contract.filter.ts
@Catch()
export class ErrorContractFilter implements ExceptionFilter {
  private readonly logger = new Logger("Errors");

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const ctx = requestContext.getStore() ?? { traceId: "", path: http.getRequest<Request>().path };
    const thrown = exception instanceof HttpException
      ? new HttpError(exception.getStatus(), \`http.\${exception.getStatus()}\`)   // a key, not Nest's English text
      : exception;
    const { status, headers, body } = formatError(thrown, ctx);

    if (status >= 500) {
      this.logger.error({ traceId: body.traceId, path: ctx.path, err: exception });   // the full story, here only
    }
    http.getResponse<Response>().status(status).set(headers).json(body);  // json() keeps the Content-Type set before it
  }
}`, "error-contract.filter.ts"),
        p("Ba request ở mục 2 giờ trả lời theo cùng một dạng, và handler của ứng dụng mobile đọc `code` để quyết định và `message` để hiển thị:"),
        code("bash", `
{"type":"https://api.codedev.test/problems/card-declined","title":"Payment Required","status":402,
 "code":"CARD_DECLINED","message":"payment.card_declined","details":[],
 "traceId":"0af7651916cd43dd8448eb211c80319c","instance":"/orders"}`, "terminal"),
        callout("warning", "Đổi định dạng lỗi là một breaking change",
            "Client parse các dạng cũ sẽ ngừng hoạt động ngay ngày bạn chuyển đổi. Với body payments, CodeDev giữ member error cũ bên cạnh các member mới trong hai bản release của ứng dụng và theo dõi log API tìm các client vẫn gửi phiên bản ứng dụng cũ trước khi gỡ nó. Chương 4 chỉ cách lên kế hoạch và phát hiện những thay đổi như vậy."),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Validate mọi lỗi mà bộ e2e test của bạn thấy.** Thêm một response hook vào e2e test để kiểm tra mỗi body 4xx và 5xx theo JSON Schema của contract (ví dụ với Ajv). Một endpoint trả lời theo dạng khác sẽ làm bộ kiểm thử thất bại, bất kể ai viết nó.",
            "**Bài kiểm thử SECRET.** Cho một repository giả throw `new Error(\"SECRET connect 10.0.3.7:5432\")` và assert rằng body response không chứa `SECRET` lẫn `10.0.3.7`, còn dòng log có cùng `traceId` thì chứa cả hai.",
            "**Gửi cùng một request không hợp lệ hai lần.** Snapshot hai body; chúng phải giống hệt nhau từng byte. Sau đó gửi một file CSV có 500 dòng lỗi và kiểm tra body có đúng số details tối đa cộng với entry đánh dấu.",
            "**Lần theo một trace id.** Gửi một request với header `traceparent` của riêng bạn, đọc `traceId` từ error body và tìm nó trong log: mọi dòng của request đó phải khớp, và chỉ những dòng đó.",
            "**Theo dõi metric phía client.** Sau release, tỷ lệ banner ghi \"undefined\" phải giảm về không; gom nhóm các banner còn lại theo `code` để xem người học gặp lỗi nào nhiều nhất.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Mỗi module một filter.** `@Catch(PaymentError)` cạnh `@Catch(DomainError)` và filter mặc định của framework chính là cách sự cố bắt đầu. Cách nhận ra: chạy `grep -rn \"@Catch(\"`: chỉ nên có một `@Catch()` toàn cục.",
            "**Code suy ra từ message.** `code: message.toUpperCase().replace(/ /g, \"_\")` đổi code mỗi khi ai đó sửa lỗi chính tả trong văn bản. Cách nhận ra: code dựng `code` từ một chuỗi thay vì khai báo nó là một hằng số.",
            "**Message có nội suy.** `\"You are already enrolled in crs_42\"` làm `message` thì không dịch được và phá vỡ việc gom nhóm. Cách nhận ra: các giá trị `message` chứa id hoặc số; hãy đưa chúng vào member riêng.",
            "**Details không có thứ tự hoặc không giới hạn.** Cách nhận ra: dùng request gửi hai lần và file CSV 500 dòng ở mục 5.",
            "**Trả lại giá trị bị từ chối.** `{ ...validationError }` sao chép `value`, và cùng với nó là mật khẩu và token. Cách nhận ra: tìm trong các filter và exception factory những chỗ spread object của validation error.",
        ]),

        h2("7. Viết formatter"),
        p("Bài tập là trái tim của filter: `formatError(thrown, ctx)` nhận bất cứ thứ gì đã được throw cùng request context, và trả về status, header và body của contract. Test runner throw các object `AppError`, `ValidationFailed`, `HttpError` và `Error` thật, cùng với chuỗi, `null` và các object chỉ trông giống domain error, rồi so sánh từng member của body:"),
        code("typescript", `
function formatError(thrown: unknown, ctx: RequestContext): ErrorResponse {
  // 1. where did it come from? status, code, message, raw details
  // 2. is it the server's fault? then say nothing internal
  // 3. details: clean, sort, cap; then type, title, traceId, instance
}`),
        challenge("chal_coding_adp_132"),

        h2("8. Tóm tắt"),
        bullets([
            "Một error contract cho toàn bộ API: problem+json theo RFC 9457 mở rộng với một `code` ổn định để rẽ nhánh, một key `message` để dịch, `details` cho lỗi field và một `traceId` dẫn tới log và trace.",
            "Một formatter tạo ra nó cho mọi lỗi, kể cả lỗi của framework và của module cũ: filter thứ hai là contract thứ hai, và client phải trả giá cho mỗi dạng bạn thêm vào.",
            "Formatter bảo vệ cả client lẫn server: lỗi 5xx không mang văn bản nội bộ, details được sắp xếp, giới hạn kèm entry đánh dấu và không bao giờ trả lại giá trị, còn message key được chuyển nguyên vẹn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9457, Problem Details for HTTP APIs - các member, extension member và media type application/problem+json - rfc-editor.org/rfc/rfc9457",
            "W3C Trace Context - header traceparent và định dạng trace id - w3.org/TR/trace-context",
            "Tài liệu NestJS: Exception filters và Validation (exceptionFactory) - docs.nestjs.com",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê mọi error code mà API của bạn có thể trả về và viết mỗi code một dòng: status, message key, có details hay không, và client nên làm gì. Công bố danh sách đó làm trang đứng sau mỗi URI problem type, và thêm phép kiểm tra JSON Schema của contract vào bộ e2e test của bạn."),
    ],
});
