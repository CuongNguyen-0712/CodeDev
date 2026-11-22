// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách ánh xạ lỗi domain sang HTTP exception",
    description:
        "Mọi lỗi domain của service đăng ký học đều trả về 500 \"Internal server error\", nên ứng dụng di động thử lại những lượt đăng ký học đã thất bại vì xung đột, và người trực bị gọi vì lỗi của người học. Bạn sẽ học cách mô hình hóa lỗi domain thành các class mang dữ liệu và không biết gì về HTTP, ánh xạ chúng một lần trong một global exception filter sang status code cho client biết nên thử lại, sửa input, thanh toán hay bỏ cuộc, trả lời bằng body application/problem+json, và giữ các lỗi không lường trước ở mức một 500 chung chung kèm correlation id dẫn tới đầy đủ mục log.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (module enrollments)",
        problem:
            "Sau bản release di động hôm thứ Năm, cảnh báo tỷ lệ lỗi của https://api.codedev.test gọi người trực ba lần trong một buổi tối: POST /enrollments trả lời khoảng 1.900 request mỗi giờ bằng 500. Không request nào là lỗi của server. Service đăng ký học throw new Error(\"Already enrolled\"), new Error(\"Prerequisites missing\") và new Error(\"Course not found\"), Nest biến mọi Error thuần thành 500 {\"statusCode\":500,\"message\":\"Internal server error\"}, và client di động thử lại mọi lỗi 5xx ba lần. Người học bấm Đăng ký học trên một khóa học họ đã có thì thấy spinner quay bảy giây rồi hiện \"Lỗi máy chủ, vui lòng thử lại sau\".",
    },

    content: [
        h2("1. Sự cố: lỗi nào cũng là 500"),
        p("Service kiểm tra quy tắc đúng. Vấn đề nằm ở cách nó báo một quy tắc bị vi phạm:"),
        code("typescript", `
// enrollments/enrollments.service.ts - the version that shipped
async enroll(input: { userId: string; courseId: string }): Promise<Enrollment> {
  const course = await this.courses.findById(input.courseId);
  if (!course) throw new Error("Course not found");

  if (await this.enrollmentsRepo.exists(input.userId, input.courseId)) {
    throw new Error("Already enrolled");
  }
  const missing = await this.progress.missingPrerequisites(input.userId, course);
  if (missing.length > 0) throw new Error("Prerequisites missing");

  return this.enrollmentsRepo.create(input);
}`, "enrollments.service.ts"),
        p("Một `Error` thuần mang một thông điệp cho con người và không mang gì mà chương trình có thể dựa vào để xử lý. Khi nó tới tầng HTTP, exception filter có sẵn của NestJS không có cách nào phân biệt \"bạn đã đăng ký học rồi\" với \"database bị sập\", nên nó cho cả hai cùng một câu trả lời an toàn: 500."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Đăng ký học hai lần cùng một khóa học. Request thứ hai mới là request đáng chú ý:"),
        code("bash", `
curl -i -X POST https://api.codedev.test/enrollments \\
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
  -d '{"courseId":"c_1042","email":"ana@codedev.test","plan":"premium"}'

HTTP/1.1 500 Internal Server Error
Content-Type: application/json; charset=utf-8

{"statusCode":500,"message":"Internal server error"}`, "terminal"),
        p("Access log cho thấy client di động đã làm gì với câu trả lời đó, còn application log cho thấy server thực sự biết gì:"),
        code("text", `
# access log - one tap on Enroll
21:14:07.402 POST /enrollments 500 29ms  ua=CodeDevMobile/3.4
21:14:08.441 POST /enrollments 500 27ms  ua=CodeDevMobile/3.4
21:14:10.478 POST /enrollments 500 31ms  ua=CodeDevMobile/3.4
21:14:14.512 POST /enrollments 500 28ms  ua=CodeDevMobile/3.4

# application log
21:14:07.401 ERROR [ExceptionsHandler] Already enrolled
Error: Already enrolled
    at EnrollmentsService.enroll (src/enrollments/enrollments.service.ts:31:13)`, "logs"),
        p("Hãy đọc hai log cùng nhau. Server biết chính xác chuyện gì xảy ra (xung đột với lượt đăng ký học sẵn có của người học) và vứt bỏ hiểu biết đó tại ranh giới. Client làm điều hợp lý với một lỗi 500, vốn trong HTTP có nghĩa là \"server đã thất bại; cùng request đó có thể thành công sau\", và thử lại ba lần. Cảnh báo đếm lỗi của người dùng như sự cố ngừng dịch vụ. Một status code sai đã sinh ra ba sự cố riêng biệt."),

        h2("3. Ý tưởng cốt lõi: đặt tên lỗi trong domain, chọn status ở rìa"),
        p("Chia vấn đề làm hai, và giao mỗi nửa cho tầng hiểu nó:"),
        numbered([
            "**Service đặt tên cho điều gì đã sai.** Mỗi lỗi mà bên gọi phải phản ứng khác nhau có một class nhỏ kế thừa một `DomainError` chung và mang dữ liệu (`courseId`, danh sách khóa tiên quyết còn thiếu). Nó không nhắc tới HTTP: cùng service đó được gọi bởi web API, việc import CSV của nhân viên và một queue consumer, và một `409` chẳng có nghĩa gì với một queue.",
            "**Một phép ánh xạ ở rìa quyết định HTTP response.** Một global exception filter biến mỗi lỗi domain thành một status code và một body. Đó là nơi duy nhất biết `AlreadyEnrolled` là 409, nên toàn bộ API trả lời nhất quán và một thay đổi chỉ là một dòng.",
        ]),
        h3("Status code là một chỉ dẫn cho client"),
        p("Chọn status bằng cách hỏi client nên làm gì tiếp theo. Đó là thứ client, proxy, chính sách thử lại và dashboard đọc:"),
        bullets([
            "**404 Not Found** (`CourseNotFound`): thứ đó không tồn tại. Đừng thử lại; hiện \"không tìm thấy\".",
            "**409 Conflict** (`AlreadyEnrolled`): request xung đột với trạng thái hiện tại của resource. Thử lại cùng request sẽ nhận cùng câu trả lời; hãy hiện trạng thái (\"Bạn đã đăng ký học khóa này rồi\").",
            "**422 Unprocessable Content** (`PrerequisitesMissing`): request đúng định dạng, nhưng người học này chưa thể làm việc đó. Client có thể hiện những gì còn thiếu.",
            "**400 Bad Request** (`ValidationFailed`): bản thân request sai định dạng; client phải sửa nó. Danh sách field cho client biết sửa ở đâu.",
            "**403 Forbidden** (`NotAllowed`): người dùng đã được nhận diện nhưng không được phép. Đừng thử lại.",
            "**402 Payment Required** (`PaymentRequired`): RFC 9110 dành riêng mã này mà không định nghĩa cách dùng, và nhiều API dùng nó cho \"hãy nâng cấp trước\". Nếu dùng, hãy ghi tài liệu cho nó, như CodeDev làm: ứng dụng đáp lại nó bằng màn hình nâng cấp.",
            "**500 Internal Server Error**: mọi thứ bạn không lường trước. Chỉ 5xx (và một vài mã khác, như 408 và 429) mới nói \"hãy thử lại sau\".",
        ]),
        h3("Một định dạng body mà mọi client đều parse được"),
        p("RFC 9457, Problem Details for HTTP APIs, định nghĩa một định dạng lỗi JSON với media type `application/problem+json`. Các thành phần của nó là `type` (một URI nhận diện loại vấn đề, và là giá trị client nên dựa vào để rẽ nhánh), `title` (một tóm tắt ngắn không đổi giữa các lần xảy ra), `status`, `detail` (giải thích cho lần xảy ra này) và `instance` (đó là request nào). Bạn có thể thêm các thành phần mở rộng, như danh sách khóa tiên quyết còn thiếu. Một định dạng cho mọi lỗi nghĩa là ứng dụng di động chỉ viết một bộ parse lỗi thay vì mỗi endpoint một bộ."),
        h3("Lỗi không lường trước: nói ít, log nhiều"),
        p("Một `TypeError` từ một khóa học null, một kết nối database bị mất hay một timeout là bug hoặc sự cố ngừng dịch vụ, không phải thông điệp dành cho người học. Response không được chứa thông điệp hay stack của lỗi: chúng làm lộ tên bảng, đường dẫn file, host nội bộ và đôi khi cả dữ liệu. Thay vào đó, hãy trả lời một lỗi 500 chung chung có kèm một **correlation id**, và ghi đầy đủ lỗi vào log với cùng id đó. Bộ phận hỗ trợ khi đó có thể tìm trong log theo id mà người học đọc từ màn hình báo lỗi."),
        callout("info", "Sao không throw ConflictException trong service?",
            "Nhiều ví dụ NestJS throw các subclass của HttpException từ service, và trong một ứng dụng nhỏ chỉ có một điểm vào thì điều đó ổn. Trong một modular monolith, service đăng ký học còn được gọi bởi việc import CSV và một queue consumer: một HTTP exception ở đó là vô nghĩa, và phép ánh xạ HTTP rốt cuộc bị rải khắp mọi service. Hãy throw lỗi domain; ánh xạ chúng một lần."),
        h3("Khi nào không nên"),
        bullets([
            "**Không phải mỗi `if` một class.** Hãy tạo một lỗi domain khi bên gọi phải phản ứng khác nhau (hiện màn hình khác, thử lại hay không, status khác). Hai thông điệp dẫn tới cùng một phản ứng có thể dùng chung một class với dữ liệu khác nhau.",
            "**Không dùng 4xx cho một bug.** Một `TypeError` là lỗi của bạn, không phải của client. Ánh xạ nó sang 400 khiến client \"sửa\" một request vốn không có gì sai và giấu bug khỏi cảnh báo 5xx của bạn.",
            "**Không dùng lỗi cho một kết quả bình thường.** \"Không có khóa học nào khớp tìm kiếm này\" là một danh sách rỗng với 200, không phải 404.",
        ]),

        h2("4. Ví dụ hoàn chỉnh: class, filter và correlation id"),
        code("typescript", `
// common/domain-errors.ts - no import from @nestjs/common or express here
export abstract class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class CourseNotFound extends DomainError {
  constructor(readonly courseId: string) { super(\`course \${courseId} not found\`); }
}
export class AlreadyEnrolled extends DomainError {
  constructor(readonly userId: string, readonly courseId: string) { super(\`user \${userId} already enrolled in \${courseId}\`); }
}
export class PrerequisitesMissing extends DomainError {
  constructor(readonly courseId: string, readonly missing: string[]) { super(\`prerequisites missing for \${courseId}\`); }
}
// ValidationFailed, NotAllowed, PaymentRequired follow the same pattern`, "domain-errors.ts"),
        p("Giờ service throw `new AlreadyEnrolled(input.userId, input.courseId)`. Unit test của nó có thể assert `rejects.toBeInstanceOf(AlreadyEnrolled)` và kiểm tra `courseId`, không cần HTTP."),
        p("Một middleware gán cho mọi request một correlation id trước khi bất kỳ handler nào chạy. Nó dùng lại id mà client hoặc gateway gửi, nhưng chỉ khi id đó ngắn và gồm các ký tự an toàn: header này sẽ nằm trong log và trong một response header, nên một giá trị có khoảng trắng hay ký tự xuống dòng tuyệt đối không được chép lại."),
        code("typescript", `
// common/correlation-id.middleware.ts
const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;

export function correlationId(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header("x-correlation-id");
  const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  req.correlationId = id;                       // declared on Express.Request in a .d.ts
  res.setHeader("X-Correlation-Id", id);
  next();
}`, "correlation-id.middleware.ts"),
        p("Filter bắt mọi thứ (`@Catch()` không có đối số), biến nó thành một problem, log đầy đủ các lỗi không lường trước và trả lời bằng problem+json:"),
        code("typescript", `
// common/problem.filter.ts
@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger("ProblemFilter");

  catch(exception: unknown, host: ArgumentsHost) {
    const req = host.switchToHttp().getRequest<Request>();
    const res = host.switchToHttp().getResponse<Response>();
    const problem = toProblem(exception, req.path);

    if (problem.status >= 500) {
      // the full story goes to the log, under the id the client will quote
      this.logger.error(\`\${req.correlationId} \${req.method} \${req.path}\`, exception instanceof Error ? exception.stack : String(exception));
    }
    res.status(problem.status)
      .type("application/problem+json")
      .json({ ...problem, correlationId: req.correlationId });
  }
}

const PROBLEMS = "https://api.codedev.test/problems/";

function toProblem(error: unknown, path: string): Problem {
  if (error instanceof AlreadyEnrolled) {
    return { type: PROBLEMS + "already-enrolled", title: "Already enrolled", status: 409,
             detail: \`You are already enrolled in \${error.courseId}.\`, instance: path };
  }
  // ... one branch per domain error, then HttpException (route 404s and the like)
  return { type: PROBLEMS + "internal-error", title: "Internal server error", status: 500,
           detail: "An unexpected error occurred. Quote the correlation id when you contact support.", instance: path };
}`, "problem.filter.ts"),
        p("Đăng ký cả hai trong `main.ts` bằng `app.use(correlationId)` và `app.useGlobalFilters(new ProblemFilter())`. Hai mối nối nữa giúp định dạng này áp dụng cho mọi nơi:"),
        bullets([
            "**Lỗi validate đi cùng một đường.** Cho `ValidationPipe` từ bài 2.1 một `exceptionFactory` throw `new ValidationFailed(errors.map(...))` với các cặp `{ field, message }`, và lỗi DTO cũng ra dưới dạng problem+json.",
            "**Exception của framework vẫn hoạt động.** Nest throw `NotFoundException` cho một route không tồn tại và guard throw `UnauthorizedException`. Hãy cho `HttpException` một nhánh riêng giữ nguyên status của nó, để `@Catch()` không biến một 401 thành 500.",
        ]),
        p("Cùng request như ở mục 2 giờ trả lời:"),
        code("bash", `
HTTP/1.1 409 Conflict
Content-Type: application/problem+json; charset=utf-8
X-Correlation-Id: 5f0c2a9e-7d41-4c2b-9a51-0b8e3f6d2c17

{"type":"https://api.codedev.test/problems/already-enrolled","title":"Already enrolled","status":409,
 "detail":"You are already enrolled in c_1042.","instance":"/enrollments",
 "correlationId":"5f0c2a9e-7d41-4c2b-9a51-0b8e3f6d2c17"}`, "terminal"),

        challenge("chal_quiz_nmm_231"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Unit test phép ánh xạ như một bảng.** Mỗi lỗi domain một bài kiểm thử: tạo lỗi, gọi `toProblem`, so sánh status và type. Một lỗi domain mới chưa có ánh xạ sẽ hiện ra là 500 trong bài kiểm thử đó, không phải trên production.",
            "**Chứng minh lỗi không lường trước vẫn kín miệng.** Cho một repository giả throw `new Error(\"SECRET duplicate key enrollments_user_id_course_id_key\")` và assert rằng body của response không chứa `SECRET` và có chứa một correlation id.",
            "**End-to-end, hai lần.** Đăng ký học, rồi đăng ký học lần nữa: response thứ hai là 409 với `Content-Type: application/problem+json`. Rồi tìm trong log theo `X-Correlation-Id` của nó.",
            "**Theo dõi dashboard.** Sau bản release, tỷ lệ 5xx của POST /enrollments sẽ giảm xuống chỉ còn các lỗi thật, và phân tách 4xx theo `type` cho thấy người học vấp phải từng quy tắc thường xuyên đến mức nào.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**`throw new Error(\"...\")` cho một quy tắc.** Thông điệp là thông tin duy nhất, nên mọi bên gọi đều phải parse nó. Cách nhận ra: tìm trong service `new Error(` và trong controller hoặc filter `message.includes(` hay `message ===`.",
            "**So khớp theo tên thay vì theo class.** `if (err.name === \"CourseNotFound\")` cũng khớp với một object thuần hoặc một class được chép từ package khác. Cách nhận ra: các filter đọc `name` hoặc `constructor.name`; hãy dùng `instanceof`.",
            "**Filter chỉ bắt lỗi domain.** `@Catch(DomainError)` để mọi thứ khác cho mặc định của Nest, nên API có hai định dạng lỗi và lỗi không lường trước không mang correlation id. Cách nhận ra: một số response 500 là `application/json`, số khác là `application/problem+json`.",
            "**Làm lộ chi tiết nội bộ trong lỗi 500.** `detail: error.message` hay một stack trong body làm lộ tên ràng buộc SQL, đường dẫn file và host. Cách nhận ra: bài kiểm thử `SECRET` ở trên.",
            "**Chép input ngược vào lỗi.** Lỗi validate lặp lại giá trị bị từ chối có thể gửi một mật khẩu hay token ngược vào response và log. Cách nhận ra: kiểm tra field nào của một lỗi validate đi tới body.",
        ]),

        h2("7. Viết phép ánh xạ"),
        p("Bài tập cho bạn các class lỗi domain (không được thay đổi) và yêu cầu viết hàm ánh xạ nằm ở trung tâm của filter: bất cứ thứ gì bị throw, cùng với request và một cách tạo id mới, trở thành một response `{ status, headers, body }`. Runner không có NestJS, nên không có nhánh `HttpException`; mọi thứ không phải một trong các lỗi domain được liệt kê đều là 500. Các bài kiểm thử throw lỗi domain thật, error thuần, string, `null` và các object chỉ trông giống lỗi domain, và kiểm tra rằng không có văn bản nội bộ nào lọt tới body:"),
        code("typescript", `
function toProblemResponse(error: unknown, req: ProblemRequest, newId: () => string): HttpResponse {
  // 1. decide the correlation id once: a safe incoming header, or one new id
  // 2. instanceof each domain error -> status, type, title, detail, extensions
  // 3. anything else -> a generic 500 that says nothing about the error
}`),
        challenge("chal_coding_nmm_232"),

        h2("8. Tóm tắt"),
        bullets([
            "Service throw các class lỗi domain mang dữ liệu và không biết gì về HTTP; một filter `@Catch()` toàn cục ánh xạ chúng sang status code, nên cùng một quy tắc trả lời giống nhau trên mọi endpoint.",
            "Chọn mỗi status theo việc client nên làm tiếp (404, 409, 422, 400, 403, 402 không mời thử lại; 5xx thì có) và trả lời bằng một body `application/problem+json` có `type` để client rẽ nhánh.",
            "Lỗi không lường trước trở thành một lỗi 500 chung chung không có thông điệp hay stack, kèm một correlation id được trả về cho client và ghi vào log cạnh lỗi đầy đủ.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu NestJS: Exception filters (docs.nestjs.com/exception-filters) - filter có sẵn, @Catch(), global filter",
            "RFC 9457, Problem Details for HTTP APIs - type, title, status, detail, instance và các thành phần mở rộng",
            "RFC 9110, HTTP Semantics, mục 15 - các status code 400, 402, 403, 404, 409, 422 và 500",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê mọi lỗi mà API của chính bạn có thể trả về hôm nay và viết một bảng: lỗi domain, status, problem type, client nên làm gì. Rồi xuất bản một trang ngắn cho mỗi problem type tại URI type của nó, và thêm bài kiểm thử SECRET vào bộ kiểm thử end-to-end của bạn."),
    ],
});
