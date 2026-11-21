// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Trạng thái job không thể sai: queued, running, succeeded, failed",
    description:
        "Một job chấm bài được giao cho worker thứ hai sau khi worker đầu tiên bị treo, và kết quả \"failed\" đến muộn của worker đầu tiên ghi đè kết quả \"passed\" của worker thứ hai. Một bản export khóa học đã bị hủy vẫn gửi email chứa đường link tải về. Bạn sẽ học cách mô hình hóa một job thành máy trạng thái với các chuyển trạng thái tường minh và các trạng thái kết thúc, biến mọi chuyển trạng thái thành một phép compare-and-set trên trạng thái và chủ sở hữu, đếm số lần thử tại đúng nơi chúng xảy ra, tách một lần thất bại khỏi quyết định thử lại, và kiểm thử rằng các chuyển trạng thái bất khả bị từ chối.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Bài nộp s_88412 của một người học hiện \"Passed, +30 XP\" trong vài giây rồi lật thành \"Failed\". XP vẫn giữ nguyên. Log job cho thấy hai worker đã chấm cùng một job: w-3 bị treo, hàng đợi giao job cho w-7, w-7 lưu \"passed\", rồi w-3 tỉnh lại và lưu \"failed\" đè lên. Cùng tuần đó, một admin hủy một bản export khóa học 2 GB đã được khởi chạy nhầm; hai mươi phút sau giảng viên vẫn nhận được email chứa đường link tải về. Cả hai worker đều kết thúc bằng một lệnh UPDATE đặt status, bất kể status trước đó là gì.",
    },

    content: [
        h2("1. Sự cố: ai ghi sau cùng thì thắng"),
        p("Cả hai job đều kết thúc giống nhau. Worker chấm bài:"),
        code("typescript", `
// grading.processor.ts - the version that shipped
async process(job: Job<{ submissionId: string }>) {
    const submission = await this.submissions.findById(job.data.submissionId);
    const result = await this.sandbox.run(submission.challengeId, submission.code);
    await this.db.query(
        "UPDATE submissions SET status = $2, score = $3 WHERE id = $1",
        [submission.id, result.status, result.score],
    );
    if (result.status === "passed") await this.progress.awardXp(submission.userId, submission.challengeId);
}`, "grading.processor.ts"),
        p("Worker export ghi `status = 'succeeded'` và gửi email. Không worker nào hỏi câu hỏi quan trọng: **job này có còn là của tôi không, và nó có còn ở trạng thái mà kết quả của tôi có ý nghĩa không?** Một worker đã bị treo, đã mất lock hoặc đã bị hủy không có quyền ghi kết quả cuối cùng, nhưng lệnh `UPDATE` không biết điều đó. Ai ghi sau cùng thì thắng."),

        h2("2. Đọc bằng chứng"),
        p("Log của job chấm bài (các sự kiện BullMQ, như được ghi vào structured log của API):"),
        code("text", `
10:02:00.104  grade:s_88412  added
10:02:00.350  grade:s_88412  active   worker=w-3  attemptsStarted=1
10:02:05.000  w-3            event loop blocked 71 s (GC pause + sandbox I/O on a full disk)
10:03:00.351  grade:s_88412  stalled  lock expired, moved back to wait
10:03:00.902  grade:s_88412  active   worker=w-7  attemptsStarted=2
10:03:04.118  grade:s_88412  completed worker=w-7  result=passed  score=100
10:03:04.130  progress       awardXp u_2290 c_17 +30
10:03:11.640  submissions    UPDATE s_88412 status=failed (from w-3, rowCount=1)`, "worker.log"),
        p("Còn bản export, từ audit log của admin và nhà cung cấp email:"),
        code("text", `
14:20:12  admin u_0007  POST /admin/exports/x_311/cancel    -> 200 {"status":"cancelled"}
14:40:55  export-worker w-2  x_311 upload done (2.1 GB)
14:40:56  export-worker w-2  UPDATE exports SET status='succeeded' WHERE id='x_311'  rowCount=1
14:40:57  mail  "Your course export is ready" -> instructor u_0151   delivered`, "audit.log"),
        p("Hai điều nổi bật. Thứ nhất, `rowCount=1` ở cả hai lần ghi muộn: database đã chấp nhận kết quả từ một worker không còn sở hữu job (w-3) và cho một job đã kết thúc (x_311). Thứ hai, hàng đợi đã làm đúng phần việc của nó: nó nhận ra w-3 ngừng gia hạn lock và giao job cho worker khác, đúng như một hàng đợi nên làm (bài 5 giải thích vì sao điều này không tránh được). Bug nằm trong code của chúng ta, code ghi kết quả mà không kiểm tra ai được phép ghi."),

        h2("3. Ý tưởng cốt lõi: một job là một máy trạng thái nhỏ"),
        p("Hãy viết ra các trạng thái một job có thể ở và các sự kiện chuyển nó giữa chúng. Mọi thứ không có trong bảng đều bị từ chối:"),
        code("text", `
state       event              -> new state    who may send it
---------   ----------------   ------------    ------------------------------
(none)      enqueue            -> queued       the API
queued      start(worker)      -> running      any worker (attempts + 1)
retrying    start(worker)      -> running      any worker (attempts + 1)
running     heartbeat(worker)  -> running      only the worker that owns it
running     succeed(worker)    -> succeeded    only the worker that owns it
running     fail(worker, kind) -> failed       only the worker that owns it
running     timeout            -> failed       the system (lease expired), counts as retryable
failed      retry-scheduled    -> retrying     the retry policy, only after a retryable failure
                                               and while attempts < max attempts
queued      cancel             -> cancelled    an admin or the user
running     cancel             -> cancelled
retrying    cancel             -> cancelled

succeeded and cancelled are terminal: no event leaves them.
failed is terminal unless the retry policy schedules a retry.`, "job-states.txt"),
        p("Mỗi dòng trả lời một câu hỏi mà code đã đưa lên bỏ qua:"),
        bullets([
            "**Ai sở hữu lần thử?** `start` ghi lại worker. Chỉ worker đó được heartbeat, succeed hoặc fail job. Sau một `timeout` chủ sở hữu bị xóa, nên kết quả đến muộn của worker bị treo là **cũ (stale)** và bị từ chối, kể cả khi nó đến lúc một worker khác đang chạy job.",
            "**Job đã kết thúc chưa?** Một job đã bị hủy hoặc đã thành công thì không quay lại. Lệnh `succeed` của worker export sau một `cancel` bị từ chối, và email lẽ ra chỉ đi sau một chuyển trạng thái thành công cũng vậy.",
            "**Lần thất bại có phải là cuối cùng không?** `fail` ghi lại điều đã xảy ra (`retryable`: host sandbox bị khởi động lại; `permanent`: bài nộp tham chiếu tới một thử thách đã bị xóa). Có thử lại hay không, và khi nào, là một quyết định riêng, `retry-scheduled`, do chính sách thử lại đưa ra (bài 3). Tách riêng chúng nghĩa là một lỗi vĩnh viễn không bao giờ bị thử lại do vô tình, và một job đã hết số lần thử vẫn ở `failed`.",
            "**Nó đã chạy bao nhiêu lần?** Đếm số lần thử tại `start`, thời điểm một worker thực sự bắt đầu. Đếm khi enqueue hoặc khi retry-scheduled cho ra con số sai với một job bị hủy trước khi bắt đầu, và quy tắc số lần thử tối đa dùng con số này.",
        ]),
        callout("info", "Trạng thái của bạn so với trạng thái của hàng đợi",
            "BullMQ giữ các trạng thái job riêng (waiting, active, delayed, completed, failed và vài trạng thái khác, xem tài liệu cho phiên bản của bạn) và một lock cho mỗi job đang active mà worker phải liên tục gia hạn; khi lock hết hạn, job bị coi là stalled và được chuyển về wait. SQS hoàn toàn không có trạng thái job, chỉ có các message hiện lại sau một timeout. Bảng ở trên là trạng thái trong domain của bạn, lưu trong database của bạn (một bảng `jobs`, hoặc `status` của một bài nộp hay một bản export). Hãy giữ nó khi người dùng hoặc admin thấy status, có thể hủy, hoặc khi một kết quả không bao giờ được phép bị ghi đè. Với một job không ai theo dõi và có tác động idempotent, như tính lại bảng xếp hạng, trạng thái riêng của hàng đợi thường là đủ."),

        challenge("chal_quiz_bjm_121"),

        h2("4. Ví dụ minh họa: chuyển trạng thái bằng compare-and-set"),
        p("Trong database, mọi chuyển trạng thái trở thành một lệnh `UPDATE` có mệnh đề `WHERE` là phía \"từ\" của bảng. Nếu hàng không ở trạng thái mong đợi, hoặc không thuộc sở hữu của worker này, lệnh update chạm tới không hàng nào và chuyển trạng thái bị từ chối. Không lock, không có race đọc-rồi-ghi giữa hai worker:"),
        code("sql", `
-- start: claim a queued or retrying job; returns the new attempt number
UPDATE jobs
SET state = 'running', worker_id = $2, attempts = attempts + 1,
    lease_until = now() + interval '60 seconds', last_failure = NULL
WHERE id = $1 AND state IN ('queued', 'retrying')
RETURNING attempts;

-- succeed: only the owner of a running job
UPDATE jobs
SET state = 'succeeded', worker_id = NULL, finished_at = now()
WHERE id = $1 AND state = 'running' AND worker_id = $2;

-- timeout sweep: the system fails attempts whose lease expired
UPDATE jobs
SET state = 'failed', last_failure = 'retryable', worker_id = NULL
WHERE state = 'running' AND lease_until < now();

-- cancel: anything not finished
UPDATE jobs SET state = 'cancelled', worker_id = NULL
WHERE id = $1 AND state IN ('queued', 'running', 'retrying');`, "jobs.sql"),
        p("Worker coi `rowCount = 0` là \"bạn đã mất job này\" và không làm gì thêm. Các side effect thuộc về một kết quả thành công (XP, email) chỉ chạy sau một chuyển trạng thái trả về một hàng:"),
        code("typescript", `
// grading.processor.ts - results only count from the owner of a running job
async process(job: Job<{ submissionId: string }>) {
    const workerId = \`\${this.hostname}:\${job.id}:\${job.attemptsStarted}\`;   // unique per attempt
    const claimed = await this.jobs.start(job.data.submissionId, workerId);
    if (!claimed) return;                                   // cancelled or already running elsewhere

    const result = await this.sandbox.run(claimed.challengeId, claimed.code, {
        onProgress: () => this.jobs.heartbeat(claimed.id, workerId),   // extends lease_until
    });

    const won = result.ok
        ? await this.jobs.succeed(claimed.id, workerId, result)
        : await this.jobs.fail(claimed.id, workerId, result.retryable ? "retryable" : "permanent");
    if (!won) {
        this.logger.warn({ jobId: claimed.id, workerId }, "stale result discarded");
        this.metrics.increment("job_transition_rejected_total", { reason: "stale_worker" });
        return;
    }
    if (result.ok && result.status === "passed") await this.progress.awardXp(claimed.userId, claimed.challengeId);
}`, "grading.processor.ts"),
        p("Chạy lại sự cố trên code này. w-3 nhận job với `worker_id = host-a:grade:s_88412:1`. Lần quét đánh timeout nó lúc 10:03:00 và xóa chủ sở hữu. w-7 nhận nó ở lần thử 2 và thành công. Khi w-3 tỉnh lại, lệnh `succeed` hoặc `fail` của nó gặp `state = 'succeeded'` và trả về không hàng nào: không ghi đè, không có XP lần hai. Bản export cũng vậy: sau lệnh hủy, lệnh `succeed` của worker không khớp gì cả, nên email không bao giờ được gửi."),
        h3("Hủy một job đang chạy"),
        p("Một chuyển trạng thái sang `cancelled` ngăn kết quả được tính; nó không dừng CPU của worker. Với job dài, worker nên kiểm tra giữa các bước (trước khi upload một file 2 GB, trước mỗi bài học của một bản export) xem job của nó có còn `running` và thuộc sở hữu của nó không, và dừng sớm nếu không. Heartbeat là chỗ tự nhiên để làm việc này: khi lệnh `UPDATE` của heartbeat trả về không hàng nào, job đã bị hủy hoặc được giao lại, và worker có thể dừng."),
        callout("warning", "Worker id phải là duy nhất cho mỗi lần thử",
            "Nếu chủ sở hữu chỉ là tên host, một worker khởi động lại trên cùng host, hoặc hai lần thử của cùng một job trên một host, trông như cùng một chủ sở hữu, và phép kiểm tra stale vẫn qua. Hãy dùng thứ thay đổi theo mỗi lần thử: số lần thử do lệnh update start trả về, một token ngẫu nhiên, hoặc lock token riêng của hàng đợi. Giá trị này thường được gọi là fencing token."),

        h2("5. Mô hình hóa bằng TypeScript thuần"),
        p("Bảng đủ nhỏ để kiểm thử đầy đủ mà không cần database. Hãy viết `applyEvent(jobs, event, maxAttempts)`, hàm áp dụng một sự kiện lên một map job trong bộ nhớ và hoặc chấp nhận nó hoặc trả về lý do nó bị từ chối. Runner chạy lại một log sự kiện từ các job chấm bài, chứng chỉ, bảng xếp hạng và export của CodeDev, rồi in ra các sự kiện bị từ chối và trạng thái cuối cùng của mọi job:"),
        challenge("chal_coding_bjm_122"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Kiểm thử bảng, từng ô một.** Bảy trạng thái (kể cả \"không có job\") nhân tám sự kiện là 56 trường hợp. Một bài kiểm thử dạng bảng thử mọi cặp và kiểm tra chấp nhận hay từ chối, kèm lý do, sẽ bắt được chuyển trạng thái mà ai đó vô tình thêm vào.",
            "**Cho hai worker đua nhau.** Trong một bài kiểm thử tích hợp, chạy lệnh update `start` cho cùng một job từ hai kết nối cùng lúc. Đúng một kết nối phải nhận lại một hàng.",
            "**Tạm dừng một worker quá lease của nó.** Trong staging, gửi `kill -STOP <pid>` tới một worker trong một job chấm bài dài, chờ quá lease, rồi `kill -CONT`. Job phải kết thúc với kết quả của worker kia và log phải hiện \"stale result discarded\" một lần.",
            "**Hỏi database về các trạng thái bất khả.** `SELECT state, count(*) FROM jobs WHERE (state = 'running') <> (worker_id IS NOT NULL) GROUP BY state;` phải không trả về hàng nào. Một ràng buộc `CHECK` có thể áp đặt cùng quy tắc, và `CHECK (state IN (...))` chặn một lỗi gõ như `'succeded'` ngay lúc ghi.",
            "**Theo dõi metric từ chối.** `job_transition_rejected_total` theo lý do nên gần bằng không. Một dòng `stale_worker` đều đặn nghĩa là lease quá ngắn so với các job của bạn (bài 5).",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**`UPDATE ... SET status = $2 WHERE id = $1`.** Không có trạng thái \"từ\", không có chủ sở hữu: ai ghi sau cùng thì thắng. Cách nhận ra: bất kỳ lệnh cập nhật status nào có mệnh đề `WHERE` chỉ chứa id, và một lịch sử status mà trạng thái cuối cùng lại thay đổi.",
            "**Kiểm tra trạng thái nhưng không kiểm tra chủ sở hữu.** `WHERE state = 'running'` từ chối các lần ghi sau khi kết thúc, nhưng không từ chối một worker stale ghi trong khi chủ sở hữu mới vẫn đang chạy. Cách nhận ra: kết quả của hai worker khác nhau trong log cho cùng một job, cả hai đều được chấp nhận.",
            "**Dùng boolean thay cho trạng thái.** `is_done`, `is_failed`, `is_cancelled` cho phép `is_done AND is_cancelled`. Cách nhận ra: các câu truy vấn với điều kiện ba cột để tìm job \"thực sự đang chờ\".",
            "**Thử lại sau mọi lần thất bại.** Một job `failed` quay thẳng về `queued` mà không hỏi lỗi đó có vĩnh viễn không hay số lần thử đã hết chưa. Cách nhận ra: cùng một job id thất bại với cùng một lỗi validation mỗi vài giây (bài 6).",
            "**Side effect trước chuyển trạng thái.** Worker gửi email, rồi cố đánh dấu job `succeeded` và thua. Cách nhận ra: email hoặc XP cho các job có trạng thái cuối cùng là `cancelled` hoặc thuộc sở hữu của worker khác. Hãy commit chuyển trạng thái trước, rồi mới thực hiện tác động (và làm cho tác động idempotent, bài 4).",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Viết các trạng thái của job và các sự kiện được phép thành một bảng; succeeded và cancelled là trạng thái kết thúc, và failed chỉ rời đi qua một lần thử lại mà policy cho phép.",
            "Biến mọi chuyển trạng thái thành một phép compare-and-set trên trạng thái mong đợi và, với sự kiện của worker, trên một owner id duy nhất cho mỗi lần thử; không hàng nào được cập nhật nghĩa là worker đã mất job và không được làm gì thêm.",
            "Đếm số lần thử khi một worker bắt đầu, ghi lại lỗi là retryable hoặc permanent, và để một quyết định thử lại riêng chuyển job từ failed sang retrying.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu BullMQ: job lifecycle, stalled jobs và job locks - docs.bullmq.io",
            "Amazon SQS Developer Guide: visibility timeout - docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html",
            "Tài liệu PostgreSQL: UPDATE ... RETURNING và CHECK constraints - postgresql.org/docs/current/sql-update.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một background job trong dự án của bạn và vẽ bảng trạng thái của nó. Với mỗi dòng, viết câu SQL (hoặc lời gọi hàng đợi) thực hiện nó và điều kiện từ chối nó. Sau đó tìm mọi chỗ trong code thay đổi status của job và kiểm tra rằng mỗi chỗ đều có trạng thái \"từ\" và, với kết quả của worker, một chủ sở hữu trong mệnh đề WHERE."),
    ],
});
