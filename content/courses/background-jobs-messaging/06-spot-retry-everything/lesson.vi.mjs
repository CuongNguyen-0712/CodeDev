// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: thử lại những lỗi không bao giờ thành công",
    description:
        "Khi được yêu cầu làm cho worker export khóa học đáng tin cậy, một trợ lý AI đã bọc nó trong một vòng lặp thử lại có backoff, thử lại mọi lỗi tới 10 lần: timeout, nhưng cả course id không hợp lệ, lỗi 404 từ reports API và file template bị thiếu. Hàng đợi bị tụt lại và cảnh báo đến trễ vài phút. Bạn sẽ học cách phân loại lỗi thành có thể thử lại và vĩnh viễn, vì sao 408 và 429 là các ngoại lệ trong nhóm 4xx, cách dừng thử lại trong BullMQ và SQS, và cách review code thử lại được sinh ra bằng các bài kiểm thử dùng những lỗi mà nó đã bỏ quên.",

    scenario: {
        role: "Lập trình viên backend kiêm người review code, nền tảng học CodeDev",
        problem:
            "Giảng viên export tiến độ khóa học của họ dưới dạng CSV hoặc XLSX từ https://app.codedev.test. Kể từ thay đổi \"làm cho worker export đáng tin cậy\" tuần trước, được viết cùng một trợ lý AI, hàng đợi export bị tụt lại mỗi buổi chiều, các bản export hợp lệ mất vài phút thay vì vài giây, và kỹ sư trực biết về các bản export hỏng từ giảng viên trước khi cảnh báo kịp kích hoạt. Log của worker đầy những lỗi giống nhau lặp lại mười lần.",
    },

    content: [
        h2("1. Sự cố: một worker đáng tin cậy không bao giờ bỏ cuộc"),
        p("Trước đây thỉnh thoảng export thất bại khi reports API chậm, và giảng viên phải bấm Export lần nữa. Yêu cầu gửi trợ lý chỉ có một câu: \"Worker export khóa học thỉnh thoảng thất bại và giảng viên phải bấm Export lần nữa. Hãy làm cho worker export đáng tin cậy.\" Đây là thay đổi nó tạo ra, và nó đã được merge sau khi các bài kiểm thử của nó đạt:"),
        code("typescript", `
// exports/export.processor.ts (@nestjs/bullmq; the job itself is not retried by BullMQ)
const MAX_ATTEMPTS = 10;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 30_000;

/** Retries failed exports with exponential backoff so a flaky dependency does not fail the export. */
async function runExportJob(job: ExportJob, deps: Deps): Promise<ExportResult> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await exportCourse(job, deps);      // validate id, GET progress, read template, upload
      return { status: "done" };
    } catch (error) {
      lastError = error;
      if (attempt === MAX_ATTEMPTS) break;
      const retryAfterMs = error instanceof HttpError ? error.retryAfterMs : undefined;
      await deps.sleep(retryAfterMs ?? Math.min(BASE_DELAY_MS * 2 ** (attempt - 1), MAX_DELAY_MS));
    }
  }
  deps.alert(\`export \${job.id} failed: \${describe(lastError)}\`);
  return { status: "failed", error: describe(lastError) };
}`, "export.processor.ts (as merged)"),
        p("Trông nó cẩn thận: có giới hạn, exponential backoff có mức trần, tôn trọng `Retry-After`, một cảnh báo ở cuối. Các bài kiểm thử của nó dựng kịch bản một reports API bị timeout hoặc trả 503 hay 429 rồi hồi phục, và lần nào export cũng thành công. Nhưng hãy nhìn vào `catch`: nó không bao giờ hỏi **cái gì** đã thất bại. Mọi lỗi đều bị xử lý như nhau."),

        h2("2. Đọc bằng chứng"),
        p("Log của worker cho một bản export, lọc theo job id:"),
        code("text", `
14:03:02.118 export-worker-2 exp-7731 attempt=1 HttpError: reports API answered 404 (course "nestjs-basics")
14:03:03.121 export-worker-2 exp-7731 attempt=2 HttpError: reports API answered 404 (course "nestjs-basics")
14:03:05.125 export-worker-2 exp-7731 attempt=3 HttpError: reports API answered 404 (course "nestjs-basics")
14:03:09.130 export-worker-2 exp-7731 attempt=4 HttpError: reports API answered 404 (course "nestjs-basics")
   ... attempts 5 to 9, after waiting 8 s, 16 s, then 30 s each ...
14:05:33.161 export-worker-2 exp-7731 attempt=10 HttpError: reports API answered 404 (course "nestjs-basics")
14:05:33.163 export-worker-2 exp-7731 ALERT export exp-7731 failed`, "export worker logs"),
        p("Khóa học `nestjs-basics` đã được đổi tên từ nhiều tháng trước; reports API trả 404 cho nó và sẽ luôn như vậy. Worker vẫn bỏ ra 151 giây để hỏi, và cảnh báo đến ở cuối khoảng đó. Đếm số lần thử trong một ngày theo loại lỗi cho thấy đây không phải là ngoại lệ:"),
        code("text", `
error type                        attempts   exports   attempts per export
-------------------------------  ---------  --------  -------------------
HttpError 404 (reports API)          1,840       184                 10.0
ValidationError (course id)            960        96                 10.0
Error ENOENT (template file)           410        41                 10.0
TimeoutError (reports API)             356       301                  1.2
HttpError 503 (reports API)            122        97                  1.3
HttpError 429 (reports API)             64        55                  1.2`, "attempts by error type, one day"),
        p("Các lỗi tạm thời - timeout, 503, 429 - cần khoảng một lần thử lại mỗi lỗi rồi thành công: vòng lặp đã làm đúng việc với chúng. Ba loại còn lại không thành công ở lần thử nào, và chúng dùng 3.210 trên 3.752 lần thử: khoảng 85% khối lượng việc thất bại của worker. Một worker bỏ ra 151 giây cho một bản export vô vọng là một worker không chạy 30 bản export đang chờ phía sau nó."),

        h2("3. Ý tưởng cốt lõi: chỉ thử lại những gì có thể thay đổi"),
        p("Một lần thử lại là một ván cược rằng lần thử tiếp theo sẽ gặp một thế giới khác: reports API đã khởi động lại, window của rate limit đã qua, đường mạng đã thông trở lại. Trước khi viết một lần thử lại, hãy hỏi với mỗi lỗi: **nếu tôi gửi lại đúng request y hệt, câu trả lời có thể khác không?**"),
        bullets([
            "**Có thể thử lại (tạm thời).** Timeout, connection reset, `5xx` từ một dependency (`502`, `503`, `504`, và trong background job thường cả `500`), `408 Request Timeout`, và `429 Too Many Requests`, chờ theo `Retry-After` khi server gửi nó. Những lỗi này phụ thuộc vào trạng thái của phía bên kia, và trạng thái đó thay đổi.",
            "**Vĩnh viễn.** Lỗi validation của chính bạn (một course id sai định dạng), `4xx` ngoài `408` và `429` (`400`, `401`, `403`, `404`, `409`, `410`, `422`), và một file không tồn tại (`ENOENT`). Câu trả lời nói về chính request, và request không thay đổi giữa các lần thử.",
        ]),
        p("`408` và `429` là hai ngoại lệ trong nhóm 4xx. `408` nghĩa là server đã thôi chờ request, điều đó không nói gì về nội dung của request. `429` nói \"không phải bây giờ\", không phải \"không bao giờ\", và thường nói chính xác khi nào (`Retry-After`). Coi mọi 4xx là vĩnh viễn sẽ làm thất bại những bản export trong giờ cao điểm mà lẽ ra vài giây sau đã thành công."),
        h3("Thay vào đó, một lỗi vĩnh viễn nên làm gì"),
        bullets([
            "**Thất bại ngay, kèm lý do.** Đánh dấu bản export là thất bại với thông báo lỗi mà giảng viên có thể xử lý được (\"course nestjs-basics not found\").",
            "**Cảnh báo ngay,** hoặc đếm nó trên một dashboard, tùy đó là vấn đề của ai. Một file template bị thiếu là bug của lần deploy và nên gọi người trực ngay, không phải sau hai phút rưỡi.",
            "**Giải phóng worker.** Bản export tiếp theo trong hàng đợi bắt đầu ngay lập tức.",
        ]),
        callout("info", "Khi bạn không phân biệt được",
            "Một số lỗi không rõ ràng: một `Error` từ thư viện không có mã, một lỗi `500` từ một service bạn không biết rõ. Một mặc định hợp lý trong background job là thử lại chúng với giới hạn và backoff, và ghi log chúng kèm một đánh dấu như `unclassified=true` để bạn có thể chuyển chúng vào một trong hai danh sách khi đã hiểu ý nghĩa của chúng. Điều bạn không nên làm là quyết định bằng cách khớp từ ngữ trong thông báo lỗi: thông báo thay đổi theo phiên bản thư viện."),
        h3("Dừng thử lại trong hàng đợi của bạn"),
        p("Vòng lặp trong worker này thử lại bên trong một job, nên phần sửa nằm trong vòng lặp. Nếu bạn để hàng đợi thử lại thay vào đó, cùng một cách phân loại quyết định bạn báo gì cho hàng đợi:"),
        bullets([
            "**BullMQ** thử lại một job ném lỗi, tới số lần trong tùy chọn `attempts` với `backoff` của nó. Ném `UnrecoverableError` từ processor làm job thất bại mà không dùng các lần thử còn lại.",
            "**Amazon SQS** phân phối lại mọi message bạn không xóa. Với một lỗi vĩnh viễn, hãy ghi lại lần thất bại và xóa message, hoặc tự gửi nó vào dead-letter queue, thay vì để nó quay lại cho tới `maxReceiveCount` (bài 3.2).",
        ]),
        p("Hãy xem tài liệu hiện hành của thư viện hàng đợi bạn dùng để biết tên chính xác; quyết định thì giống nhau ở tất cả."),

        challenge("chal_quiz_bjm_231"),

        h2("4. Review code thử lại do AI sinh ra"),
        p("Vòng lặp thử lại nằm trong số những thứ phổ biến nhất mà trợ lý viết ra khi được yêu cầu \"đáng tin cậy\", và cũng nằm trong số những thứ dễ sai một cách tinh vi nhất. Các bài kiểm thử của nó có xu hướng chỉ chứng minh đường hồi phục suôn sẻ: một lỗi tạm thời, rồi thành công. Hãy review mọi đoạn thử lại được sinh ra với các câu hỏi sau:"),
        numbered([
            "**`catch` bắt những gì?** Nếu nó bắt mọi thứ và không bao giờ nhìn vào lỗi, nó cũng thử lại cả lỗi validation lẫn bug. Hãy yêu cầu danh sách các lỗi có thể thử lại nằm trong code, không phải trong comment.",
            "**Một job có thể đốt bao nhiêu thời gian?** Cộng các độ trễ lại: 10 lần thử với base 1 giây nhân đôi tới mức trần 30 giây là 151 giây ngủ cho mỗi job vô vọng. Nhân với số job như vậy đến mỗi giờ.",
            "**Khi nào con người biết về nó?** Một cảnh báo sau lần thử lại cuối bị trễ bằng toàn bộ ngân sách thử lại, cho những lỗi đã hiển nhiên ngay từ lần thử đầu.",
            "**Bài kiểm thử nào dùng một lỗi không bao giờ hồi phục?** Nếu mọi lỗi trong bài kiểm thử cuối cùng đều chuyển thành thành công, chưa ai kiểm tra vòng lặp làm gì với một lỗi 404, một id không hợp lệ hay một file bị thiếu.",
            "**Nó có thử lại ở nhiều hơn một tầng không?** Một vòng lặp trong job cộng `attempts: 5` trên hàng đợi cộng các lần thử lại trong HTTP client sẽ nhân lên: 10 x 5 x 3 = 150 lời gọi cho một bản export.",
        ]),

        h2("5. Ví dụ minh họa: cùng ý tưởng cho một giao thức khác"),
        p("Worker email chứng chỉ ở bài 2.1 gửi thư qua SMTP, và các lỗi của nó cần được phân loại tương tự. SMTP cho thấy vì sao bạn phân loại theo từng giao thức và không bao giờ theo một quy tắc chung kiểu \"4xx nghĩa là client sai\": trong SMTP, **các phản hồi 4xx là tạm thời** (`421` service không khả dụng, `450` mailbox đang bận, `452` không đủ dung lượng lưu trữ) và **các phản hồi 5xx là vĩnh viễn** (`550` mailbox không khả dụng, `553` tên mailbox không được phép). Ngược hẳn với HTTP."),
        code("typescript", `
// emails/email.processor.ts - the queue retries (attempts: 6, exponential backoff); we decide what is worth it
import { UnrecoverableError } from "bullmq";

const TRANSIENT_NETWORK = new Set(["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN"]);

function isTemporarySmtpFailure(error: { responseCode?: number; code?: string }): boolean {
  if (error.responseCode !== undefined) {
    return error.responseCode >= 400 && error.responseCode < 500;   // SMTP: 4yz = try again later
  }
  return error.code !== undefined && TRANSIENT_NETWORK.has(error.code);
}

@Processor("emails")
export class EmailProcessor extends WorkerHost {
  async process(job: Job<CertificateEmail>): Promise<void> {
    try {
      await this.mailer.sendMail(renderCertificateEmail(job.data));
    } catch (error) {
      if (isTemporarySmtpFailure(error as { responseCode?: number; code?: string })) throw error; // BullMQ retries
      this.metrics.increment("email.permanent_failure");
      throw new UnrecoverableError(\`not retrying: \${(error as Error).message}\`);              // fails now
    }
  }
}`, "email.processor.ts"),
        p("Có hai điều nên học theo từ nó. Việc phân loại là một hàm nhỏ, có tên, bạn có thể unit test với một ca cho mỗi mã phản hồi. Và đường vĩnh viễn vẫn ghi lại lần thất bại (một metric, lý do thất bại của job), nên một lỗi vĩnh viễn hiện ra ngay thay vì biến mất."),

        h2("6. Cách kiểm chứng bản sửa"),
        bullets([
            "**Bài kiểm thử với những lỗi không bao giờ hồi phục.** Với mỗi lỗi vĩnh viễn - id không hợp lệ, 404, 400, 403, file bị thiếu - hãy assert một lần thử, không ngủ và một cảnh báo ở thời điểm 0 trên đồng hồ giả. Với 408, 429 và một connection reset, assert rằng chúng vẫn được thử lại.",
            "**Số lần thử mỗi job theo loại lỗi.** Bảng ở mục 2 là phép kiểm tra hồi quy: sau khi sửa, lỗi vĩnh viễn hiện 1,0 lần thử mỗi bản export, lỗi tạm thời thì gần như trước.",
            "**Độ trễ của cảnh báo.** Thời gian từ lần thử thất bại đầu tiên tới cảnh báo. Với lỗi vĩnh viễn, nó nên giảm từ vài phút xuống vài giây.",
            "**Tuổi của hàng đợi.** Tuổi của bản export chờ lâu nhất nên thôi tăng vào buổi chiều (bài 4.1 cho thấy cách đo nó).",
        ]),
        p("Thử thách chứa worker của trợ lý, các client giả thất bại theo kịch bản và một đồng hồ giả. Các bài kiểm thử công khai là của chính trợ lý: các lỗi tạm thời rồi hồi phục, và storage sập hẳn. Chúng đạt với code đúng như lúc được merge. Các bài kiểm thử ẩn dùng những lỗi trong sự cố và kiểm tra số lần thử, thời gian worker đã dùng và thời điểm cảnh báo được gửi."),
        challenge("chal_coding_bjm_232"),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**`catch (error)` mà không hỏi gì.** Mọi lỗi đều bị thử lại, kể cả bug của chính bạn. Cách nhận ra: quyết định thử lại không đọc loại, status hay mã của lỗi.",
            "**Coi mọi 4xx là vĩnh viễn.** Các bản export thất bại trong lúc bị rate limit mà lẽ ra vài giây sau sẽ qua. Cách nhận ra: các job thất bại với status 429 hoặc 408 và chỉ một lần thử.",
            "**Phân loại theo nội dung thông báo.** `if (error.message.includes(\"timeout\"))` hỏng khi một thư viện đổi cách diễn đạt thông báo. Cách nhận ra: so khớp chuỗi trên `message` thay vì `instanceof`, `status` hoặc `code`.",
            "**Một lỗi vĩnh viễn bị nuốt.** Bản sửa trả về sớm nhưng không ghi lại gì, nên không ai biết một bản export đã thất bại. Cách nhận ra: không có metric, log hay cảnh báo nào trên đường vĩnh viễn.",
            "**Thử lại ở nhiều tầng.** HTTP client, vòng lặp của job và hàng đợi đều thử lại cùng một lỗi. Cách nhận ra: một bản export thất bại tạo ra hàng chục request giống hệt nhau trong access log của dependency.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một lần thử lại chỉ có ích khi lần thử tiếp theo có thể gặp một câu trả lời khác: timeout, reset, 5xx, 408 và 429 (sau Retry-After). Lỗi validation, các 4xx khác và file bị thiếu lần nào cũng thất bại y như vậy.",
            "Cho lỗi vĩnh viễn thất bại ngay, kèm lý do và một cảnh báo, để chúng tốn một lần thử thay vì cả ngân sách thử lại và worker đi tiếp; cũng báo cho hàng đợi (UnrecoverableError trong BullMQ, xóa hoặc chuyển dead-letter trong SQS).",
            "Review các vòng lặp thử lại được sinh ra bằng cách hỏi catch bắt những gì, một job vô vọng có thể chạy bao lâu và bài kiểm thử nào dùng một lỗi không bao giờ hồi phục.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "AWS Builders' Library: Timeouts, retries and backoff with jitter - aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter",
            "Tài liệu BullMQ: Retrying failing jobs, và Stop retrying jobs (UnrecoverableError) - docs.bullmq.io",
            "RFC 9110, HTTP Semantics: 408 Request Timeout và Retry-After; RFC 6585: 429 Too Many Requests; RFC 5321, SMTP: các mã phản hồi",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy một worker bạn phụ trách và liệt kê mọi lỗi nó gặp trong log một tuần. Xếp mỗi lỗi vào nhóm có thể thử lại, vĩnh viễn hoặc không rõ, và viết hàm phân loại với một unit test cho mỗi lỗi. Sau đó yêu cầu một trợ lý AI \"làm cho worker đáng tin cậy\" và review câu trả lời của nó dựa trên danh sách của bạn và năm câu hỏi review ở mục 4."),
    ],
});
