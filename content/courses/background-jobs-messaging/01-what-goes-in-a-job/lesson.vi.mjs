// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Việc gì nên đưa vào background job, việc gì không",
    description:
        "POST /submissions chấm code, tính lại bảng xếp hạng và gửi email chứng chỉ trước khi trả lời, nên một buổi tối thi đấu biến thành hàng loạt lỗi 504, bài nộp bị trùng và một lỗi 500 cho một người học đã đạt. Bạn sẽ học cách chia việc thành phần response cần ngay và phần có thể chạy sau, vì sao validation và thao tác ghi mà người dùng phải thấy vẫn nằm trong request, cách trả lời 202 Accepted kèm một status URL, cách không làm mất job giữa lần ghi database và lần enqueue, và một hàng đợi khiến bạn tốn những gì trước khi bạn thêm nó.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Trong buổi thi tối thứ Sáu, POST /submissions trên https://api.codedev.test trả về 504 Gateway Timeout cho một trên năm request. Handler chạy code của người học trong sandbox, cập nhật tiến độ, tính lại bảng xếp hạng và, khi khóa học hoàn thành, gửi email chứng chỉ, tất cả trước khi trả lời. Gateway bỏ cuộc sau 30 giây. Những người học thấy lỗi 504 đã bấm Chạy code lần nữa, và bảng submissions giờ có 1.847 hàng trùng lặp. Một người học đã hoàn thành khóa học nhận lỗi 500 \"Something went wrong\": phần chấm đã đạt và đã được lưu, nhưng nhà cung cấp email bị timeout và exception lan tới controller.",
    },

    content: [
        h2("1. Sự cố: một request làm mọi thứ"),
        p("Đây là handler đã được đưa lên. Từng bước riêng lẻ đều hợp lý, và mọi bước đều chạy trước khi người học thấy bất cứ thứ gì:"),
        code("typescript", `
// submissions.controller.ts - the version that shipped
@Post()
async submit(@Body() dto: CreateSubmissionDto, @CurrentUser() user: User) {
    const submission = await this.submissions.create(user.id, dto);          // INSERT, ~10 ms
    const result = await this.sandbox.run(dto.challengeId, dto.code);        // 2-25 s, depends on the code
    await this.submissions.saveResult(submission.id, result);                // UPDATE, ~10 ms
    await this.progress.recordAttempt(user.id, dto.challengeId, result);     // UPDATE, ~10 ms
    await this.leaderboard.recompute(dto.courseId);                          // 1-6 s during a contest
    if (await this.progress.isCourseComplete(user.id, dto.courseId)) {
        await this.mail.sendCertificate(user.id, dto.courseId);              // 0.3 s, or 30 s when the provider is slow
    }
    return result;
}`, "submissions.controller.ts"),
        p("Ba vấn đề khác nhau ẩn trong những dòng này. Các bước chậm cộng lại vượt quá giới hạn 30 giây của gateway. Một lỗi ở bước mà người học chưa cần ngay (email chứng chỉ) làm hỏng cả request, dù phần chấm đã thành công và đã được lưu. Và một client bị timeout không biết bài nộp của nó có tồn tại hay không, nên nó gửi lại."),
        p("Chuyển việc sang một **background job** sửa được cả ba, nhưng chỉ với đúng các bước. Chuyển sai bước và bạn có bug mới: một người học trả tiền cho khóa học rồi không mở được nó, hay một form báo \"đã lưu\" cho thứ chưa bao giờ được lưu. Bài học này nói về việc vạch ranh giới đó trước khi bạn viết bất kỳ dòng code hàng đợi nào."),

        h2("2. Đọc bằng chứng"),
        p("Trace của một request thất bại (OpenTelemetry, như hiển thị trong giao diện tracing) cho bạn biết thời gian đã đi đâu:"),
        code("text", `
POST /submissions  trace 7f3c9e...   29.98 s   status 504 (gateway timeout, client gone)
  submissions.create              12 ms
  sandbox.run  challenge c_17  21,804 ms     8 tests, CPU-bound, queue of 40 runs ahead
  submissions.saveResult           9 ms
  progress.recordAttempt           8 ms
  leaderboard.recompute         5,912 ms     SELECT ... ORDER BY score DESC on 48k rows
  mail.sendCertificate          2,240 ms     (span still open when the gateway gave up)`, "trace"),
        p("Các bản trùng hiện rõ trong database. Mỗi người học đã thử lại đều có hai hàng cùng code trong vòng một phút:"),
        code("sql", `
SELECT user_id, challenge_id, count(*) AS copies
FROM submissions
WHERE created_at > now() - interval '3 hours'
GROUP BY user_id, challenge_id, md5(code), date_trunc('minute', created_at)
HAVING count(*) > 1
ORDER BY copies DESC
LIMIT 5;

 user_id | challenge_id | copies
---------+--------------+--------
 u_5521  | c_17         |      4
 u_0932  | c_17         |      3
 u_7710  | c_21         |      3
 ...`, "psql"),
        p("Còn lỗi 500 đến từ dòng cuối của handler. Log API cho thấy thứ tự: kết quả đã được lưu, rồi nhà cung cấp email bị timeout, và exception biến một bài nộp đạt thành trang lỗi:"),
        code("text", `
21:14:07.311 INFO  submission s_88412 saved result=passed score=100
21:14:07.402 INFO  course ts-foundations complete for u_2290, sending certificate
21:14:37.405 ERROR MailTimeoutError: provider did not answer in 30000 ms
21:14:37.406 ERROR POST /submissions 500 (u_2290)`, "api.log"),
        p("Đọc ba mảnh này cùng nhau: hai bước (`sandbox.run`, `leaderboard.recompute`) làm request chậm, một bước (`mail.sendCertificate`) làm nó dễ vỡ, và không bước nào trong ba bước đó cần thiết để nói với người học \"chúng tôi đã nhận bài nộp của bạn\"."),

        h2("3. Ba câu hỏi cho mỗi bước"),
        p("Với mỗi bước của một request handler, hãy hỏi:"),
        numbered([
            "**Response có cần kết quả của nó không?** Nếu màn hình tiếp theo của người dùng phụ thuộc vào nó, nó thuộc về request. Nếu người dùng chỉ cần biết rằng việc đó sẽ xảy ra, thì không.",
            "**Nó chậm hay không đáng tin cậy?** Chậm: tính bằng giây, hoặc thời gian phụ thuộc vào input bạn không kiểm soát (code của người học). Không đáng tin cậy: nó gọi một bên thứ ba (email, webhook thanh toán, storage) có thể sập khi bạn vẫn chạy.",
            "**Nó có thể chạy sau, và được thử lại an toàn không?** Chạy sau nghĩa là người dùng chấp nhận độ trễ vài giây hoặc vài phút. Thử lại nghĩa là chạy hai lần không gây hại, hoặc bạn có thể làm cho nó như vậy (bài 4).",
        ]),
        p("Một bước được chuyển sang job khi câu trả lời cho câu 1 là không và câu trả lời cho câu 2 và 3 là có. Áp dụng vào handler:"),
        bullets([
            "**Chấm một bài nộp** (`sandbox.run` + `saveResult`): người học muốn có kết quả, nhưng không phải trong một HTTP request. Nó chậm, thời gian phụ thuộc vào code, và có thể thử lại. Job.",
            "**Tính lại bảng xếp hạng**: không ai chờ nó, nó chậm khi tải cao, và tính lại hai lần cho cùng một bảng xếp hạng. Job (và trong một cuộc thi thật, tính lại mỗi vài giây một lần là đủ, không phải mỗi bài nộp một lần).",
            "**Gửi email chứng chỉ**: không cần cho response, phụ thuộc vào bên thứ ba, có thể thử lại, nhưng gửi hai lần thì người học thấy được, nên job phải idempotent (bài 4 và 9). Job.",
            "**Tạo bản export khóa học** (một admin tải về file ZIP của mọi bài học): vài phút làm việc, admin chỉ cần một đường link khi nó sẵn sàng. Job.",
        ]),
        h3("Những gì ở lại trong request"),
        p("Một số việc phải thành công hoặc thất bại khi người dùng vẫn đang ở đó, vì hành động tiếp theo của người dùng phụ thuộc vào nó:"),
        bullets([
            "**Validation và phân quyền.** Một bài nộp cho thử thách mà người học chưa đăng ký học phải bị từ chối bằng `403` ngay, không phải được chấp nhận rồi thất bại sau đó trong một job không ai theo dõi. Job không phải là nơi để phát hiện rằng request không hợp lệ.",
            "**Thao tác ghi mà người dùng phải thấy.** Lưu chính hàng bài nộp, đăng ký học sau khi thanh toán bằng điểm, đổi mật khẩu, chấp nhận lời mời vào khóa học. Nếu trang tiếp theo đọc nó, nó phải được commit trước response. Một job \"sẽ đăng ký học cho bạn trong một giây nữa\" thua cuộc đua với trình duyệt mở trang khóa học sau 200 ms.",
            "**Việc nhanh, cục bộ.** Một lệnh `UPDATE` 10 ms không nhanh hơn khi vào hàng đợi; nó chậm hơn (enqueue, chờ, dequeue) và khó debug hơn.",
        ]),
        callout("info", "Quy tắc kinh nghiệm xoay quanh người dùng, không phải code",
            "Chỉ \"chậm\" thôi chưa đủ để chuyển một việc ra ngoài, và chỉ \"nhanh\" thôi chưa đủ để giữ nó lại. Một lần đổi mật khẩu mất 2 giây vẫn ở lại trong request, vì người dùng phải biết nó đã thành công trước khi đóng tab. Một lời gọi 50 ms tới nhà cung cấp email được chuyển ra ngoài, vì nhà cung cấp bị sập không được làm hỏng request đã kích hoạt nó."),

        h2("4. Response: 202 Accepted và một status URL"),
        p("Khi việc chấm đã là một job, `POST /submissions` không thể trả về kết quả. Nó trả về điều nó biết chắc: bài nộp đã được lưu và việc chấm đã vào hàng đợi. HTTP có một status cho việc đó. RFC 9110 định nghĩa **202 Accepted** là \"accepted for processing, but the processing has not been completed\", và khuyến nghị response mô tả trạng thái hiện tại và chỉ tới nơi client có thể kiểm tra nó. Một header `Location` và một `statusUrl` trong body làm điều đó:"),
        code("typescript", `
// submissions.controller.ts - the request does only what the learner needs now
@Post()
@HttpCode(HttpStatus.ACCEPTED)
async submit(
    @Body() dto: CreateSubmissionDto,
    @CurrentUser() user: User,
    @Res({ passthrough: true }) res: Response,
) {
    await this.enrollments.assertEnrolled(user.id, dto.courseId);        // 403 now, not later
    const submission = await this.submissions.createQueued(user.id, dto); // INSERT ... status 'queued'
    await this.gradingQueue.add(
        "grade-submission",
        { submissionId: submission.id },
        { jobId: submission.id },                                        // one job per submission
    );
    const statusUrl = \`/submissions/\${submission.id}\`;
    res.setHeader("Location", statusUrl);
    return { submissionId: submission.id, status: "queued", statusUrl };
}`, "submissions.controller.ts"),
        p("Việc chấm được chuyển sang một worker. Với `@nestjs/bullmq`, một worker là một class được gắn decorator `@Processor` và kế thừa `WorkerHost`; nó chạy trong tiến trình riêng, nên một lần chạy sandbox chậm không còn giữ một kết nối HTTP mở nữa:"),
        code("typescript", `
// grading.processor.ts - runs in the worker process, not in the API
@Processor("grading")
export class GradingProcessor extends WorkerHost {
    constructor(private readonly sandbox: SandboxService, private readonly submissions: SubmissionsService) {
        super();
    }

    async process(job: Job<{ submissionId: string }>) {
        const submission = await this.submissions.markRunning(job.data.submissionId);
        const result = await this.sandbox.run(submission.challengeId, submission.code);
        await this.submissions.saveResult(submission.id, result);
        // next jobs: progress, leaderboard, certificate (each its own job)
    }
}`, "grading.processor.ts"),
        p("Client hiện \"Đang chấm...\" và kiểm tra `GET /submissions/s_88412` mỗi một hai giây, hoặc lắng nghe một sự kiện realtime (CodeDev đã dùng Pusher cho thông báo), cho tới khi status là `passed` hoặc `failed`. Một người học tải lại trang vẫn thấy đúng trạng thái, vì status nằm trong database, không nằm trong một request đang mở."),
        callout("warning", "Kiểm tra API của thư viện hàng đợi trước khi sao chép",
            "Các lời gọi ở trên theo `queue.add(name, data, opts)` của BullMQ và pattern `WorkerHost` của `@nestjs/bullmq`. Các tùy chọn như `jobId` (BullMQ không thêm job thứ hai với id đã tồn tại trong hàng đợi) và thời gian giữ lại các job đã xong thay đổi giữa các phiên bản. Hãy xem tài liệu BullMQ và NestJS hiện hành cho phiên bản bạn cài. Trên SQS hình dạng khác (`SendMessage` với body JSON), nhưng logic của controller vẫn vậy."),
        h3("Đừng làm mất job giữa lệnh INSERT và lần enqueue"),
        p("Hãy nhìn hai thao tác ghi trong controller mới: một vào PostgreSQL, một vào Redis. Chúng không nằm trong một transaction. Nếu tiến trình API crash, hoặc không kết nối được Redis, sau lệnh `INSERT` và trước `queue.add`, bài nộp nằm ở `queued` mãi mãi và không ai chấm nó. Hai cách phòng vệ đơn giản, theo thứ tự công sức:"),
        bullets([
            "**Ghi trước, enqueue sau, quét tìm bài mồ côi.** Hàng dữ liệu là nguồn dữ liệu gốc. Một job nhỏ chạy theo lịch tìm các bài nộp vẫn ở `queued` sau vài phút mà không có job nào trong hàng đợi và enqueue lại chúng. `jobId` ngăn việc đó tạo ra job thứ hai khi job đầu tiên đã tồn tại.",
            "**Transactional outbox.** Chèn một hàng `outbox` trong cùng transaction với bài nộp, và để một tiến trình relay chuyển các hàng outbox sang hàng đợi. Nhiều bộ phận chuyển động hơn; đáng làm khi mất một job là đắt (thanh toán, chứng chỉ).",
        ]),
        p("Thứ tự quan trọng: nếu enqueue trước rồi insert sau, một worker có thể nhận job cho một bài nộp chưa tồn tại, hoặc sẽ không bao giờ tồn tại nếu lệnh `INSERT` thất bại."),

        challenge("chal_quiz_bjm_111"),

        h2("5. Một hàng đợi khiến bạn tốn những gì"),
        p("Hàng đợi là thêm một bộ phận chuyển động, và mọi bài học trong khóa này tồn tại vì một trong các chi phí của nó. Trước khi thêm một hàng đợi, hãy đếm chúng:"),
        bullets([
            "**Hạ tầng phải chạy và theo dõi.** Redis (cho BullMQ) hoặc một hàng đợi được quản lý (SQS), cộng với các tiến trình worker phải deploy, scale và khởi động lại. Khi Redis sập, API của bạn phải quyết định `POST /submissions` làm gì.",
            "**Các trạng thái thay vì một câu trả lời.** Một request hoặc trả về hoặc ném lỗi. Một job thì ở queued, running, failed, retrying, cancelled hoặc done, và giao diện phải hiển thị từng trạng thái (bài 2).",
            "**Bản trùng.** Hàng đợi phân phối at-least-once: một job có thể chạy hai lần sau khi worker crash hoặc một lần thử chậm (bài 4 và 5). Mọi job phải an toàn khi lặp lại.",
            "**Độ trễ.** Việc diễn ra sau, và \"sau\" có thể thành hàng giờ khi worker bị tụt lại (bài 10). Bạn cần đo nó trước khi người dùng của bạn phát hiện.",
            "**Debug khó hơn.** Một hành động của người dùng giờ trải ra một trace của API và một trace của worker. Hãy truyền trace context và id bài nộp vào job, nếu không bạn không nối chúng lại được.",
        ]),
        h3("Khi nào không dùng hàng đợi"),
        bullets([
            "Việc nhanh, cục bộ và response cần nó: giữ nó trong request.",
            "Việc chậm nhưng hiếm và do người vận hành chạy bằng tay: một script hoặc một endpoint admin với timeout dài có thể là đủ.",
            "Bạn chỉ muốn trả lời nhanh hơn: `void this.mail.sendCertificate(...)` không có `await` (\"fire and forget\") trông như một background job nhưng không phải. Nó chạy trong tiến trình API, nên một lần deploy hay một lần crash làm mất nó, không gì thử lại nó, và một unhandled rejection có thể làm sập tiến trình. Nếu việc đó quan trọng, hãy cho nó một hàng đợi thật; nếu không, hãy hỏi vì sao nó còn chạy.",
        ]),

        h2("6. Cách kiểm chứng việc tách"),
        bullets([
            "**Trace sau thay đổi.** Trace của `POST /submissions` giờ chỉ nên chứa `assertEnrolled`, `createQueued` và lần enqueue: vài chục mili giây, không phải vài giây. Việc chấm xuất hiện thành trace riêng trong worker, được nối bằng id bài nộp.",
            "**Tắt dependency.** Trỏ mail client tới một cổng đóng trong staging và nộp một lời giải đạt cho thử thách cuối của một khóa học. Request vẫn phải trả về `202` và bài nộp phải kết thúc ở `passed`; chỉ job chứng chỉ thất bại và chờ thử lại.",
            "**Tắt worker giữa chừng job.** Dừng tiến trình worker khi một job chấm đang chạy. Sau khi nó khởi động lại, bài nộp vẫn phải tới được `passed` hoặc `failed`, không mắc kẹt ở `running` mãi mãi (bài 2 và 5).",
            "**Đếm bản trùng.** Chạy lại câu SQL ở mục 2 sau cuộc thi tiếp theo. Người học không còn lý do để bấm Chạy code hai lần, vì API trả lời trong vài mili giây.",
            "**Tắt Redis.** Dừng Redis trong staging rồi nộp bài. Hãy quyết định, và kiểm thử, điều gì xảy ra: một lỗi `503` rõ ràng mà client có thể thử lại, hoặc một hàng `queued` đã lưu mà lần quét bài mồ côi sẽ enqueue sau. Im lặng không phải là một lựa chọn.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chuyển validation vào job.** API trả `202` cho một bài nộp vào thử thách mà người học không có quyền truy cập, và job thất bại sau đó ở nơi không ai thấy. Cách nhận ra: các job thất bại với `403`, `404` hoặc lỗi validation trong log của worker. Hãy validate trong request.",
            "**Chuyển thao tác ghi mà người dùng đọc ngay sau đó.** Đăng ký học sau thanh toán trả về `202`, trình duyệt mở trang khóa học và nhận `403`. Cách nhận ra: các ticket hỗ trợ nói \"tải lại trang thì được\", và một job có kết quả được request tiếp theo đọc.",
            "**Enqueue trước commit.** Worker nhận job cho một hàng chưa được commit và thất bại với \"submission not found\", hoặc transaction rollback và job chạy vô ích. Cách nhận ra: lỗi \"not found\" trong worker chỉ vài mili giây sau lần enqueue. Hãy enqueue sau commit.",
            "**Không có status cho client.** API trả về `202` không kèm id và không có status URL, nên client không phân biệt được đang chờ với bị mất. Cách nhận ra: frontend poll một endpoint danh sách và đoán. Hãy trả về id và một `statusUrl`.",
            "**Fire and forget trong tiến trình API.** Một promise không được await không phải là job. Cách nhận ra: việc biến mất quanh các lần deploy và một `unhandledRejection` trong log.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Chuyển một bước sang job khi response không cần kết quả của nó và bước đó chậm hoặc phụ thuộc vào người khác; giữ validation, phân quyền và thao tác ghi mà người dùng đọc ngay sau đó trong request.",
            "Trả lời `202 Accepted` kèm id của job và một status URL, giữ status trong database, và enqueue sau commit cùng một cách khôi phục những job chưa bao giờ được enqueue.",
            "Một hàng đợi thêm trạng thái, bản trùng, độ trễ và hạ tầng; hãy thêm nó khi bạn chỉ ra được bước nào cần nó, và kiểm thử điều gì xảy ra khi worker, dependency hoặc chính hàng đợi bị sập.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9110, HTTP Semantics: mục 15.3.3 (202 Accepted) - rfc-editor.org/rfc/rfc9110",
            "Tài liệu BullMQ: queues, workers và job options - docs.bullmq.io",
            "Tài liệu NestJS: Queues (@nestjs/bullmq) - docs.nestjs.com/techniques/queues",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê mọi bước của một handler trong dự án của bạn và trả lời ba câu hỏi cho từng bước. Với một bước nên chuyển ra ngoài, hãy phác thảo response 202, status mà client poll, và điều gì xảy ra nếu tiến trình chết giữa lần ghi database và lần enqueue. Sau đó quyết định bạn cần outbox hay một lần quét bài mồ côi là đủ, và ghi lại lý do."),
    ],
});
