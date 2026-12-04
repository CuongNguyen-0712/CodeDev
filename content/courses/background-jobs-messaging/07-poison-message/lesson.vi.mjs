// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Poison message & hàng đợi phình to: một job hỏng chặn 80.000 job",
    description:
        "Một báo cáo kiểm thử bị cắt cụt đến hàng đợi chấm bài lúc 09:01 và tới trưa đã có 80.000 bài nộp chờ chấm điểm. Bạn sẽ đi qua tình huống của khóa học như kỹ sư trực: đọc dashboard hàng đợi, log của worker, cấu hình thử lại và chính message đó, gọi tên nguyên nhân (một poison message, thử lại không giới hạn và head-of-line blocking), loại bỏ hai lời giải thích mà ai cũng nghĩ tới đầu tiên (quá ít worker, trình chấm chậm), chọn một bản sửa giới hạn thiệt hại của bất kỳ message hỏng nào - số lần thử tối đa, một dead-letter queue, một cảnh báo - và chứng minh nó bằng một lần phát lại.",

    scenario: {
        role: "Lập trình viên backend trực các worker chấm bài, nền tảng học CodeDev",
        problem:
            "Thứ Tư, 12:02. Bộ phận hỗ trợ có 140 ticket cùng một nội dung: \"Tôi đã nộp bài từ sáng mà nó vẫn hiện Đang chấm...\". Dashboard chấm bài cho thấy hàng đợi grade-submissions có 80.300 bài nộp đang chờ, tăng từ khoảng 200 lúc 09:00, và không có điểm nào được công bố kể từ 09:03. Autoscaler đã thêm bốn worker chấm bài lúc 10:15 mà không có gì thay đổi. Sáng nay không có lần deploy nào.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là tình huống của khóa học. Khi một người học bấm **Submit** tại https://app.codedev.test, `POST /submissions` trên https://api.codedev.test lưu code, chạy nó trong sandbox và đưa vào hàng đợi một message `grade-submissions` kèm báo cáo kiểm thử. Một worker NestJS đọc từng message, phân tích báo cáo, tính điểm và công bố điểm vào tiến độ của người học và bảng xếp hạng. Chấm bài là một background job vì request phải trả lời nhanh (bài 1.1); kết quả phải được công bố theo thứ tự nộp bài vì bảng xếp hạng hiển thị \"người giải đầu tiên\"."),
        p("Suốt nhiều tháng, hệ thống chạy ở khoảng 600 lượt chấm mỗi phút với hai worker và một hàng đợi hiếm khi chứa quá vài trăm message. Sáng nay nó dừng lại. Không ai deploy gì, database khỏe, sandbox vẫn chạy. Thứ duy nhất thay đổi là **một message**."),
        p("Trước khi sửa bất cứ thứ gì, hãy thu thập bằng chứng và đọc nó. Tình huống được dựng sao cho hai phản ứng đầu tiên phổ biến nhất - \"scale worker lên\" và \"chắc trình chấm chậm\" - đã nằm sẵn trong bằng chứng, và cả hai đều sai."),

        h2("2. Bộ bằng chứng"),
        p("Bốn mẩu bằng chứng, thu thập trong mười phút đầu. Bài trắc nghiệm gọi chúng theo chữ cái."),
        h3("A. Dashboard hàng đợi"),
        code("text", `
grade-submissions (FIFO, one message group "grading")
time    waiting   graded/min  oldest message age
09:00       200          598     3 s
09:05     1,535            0     3 min 07 s
09:30    12,660            0    28 min 16 s
10:00    26,010            0    58 min 02 s
10:15    autoscaler: grader-worker replicas 2 -> 6
10:30    39,360            0     1 h 28 min
11:00    52,710            0     1 h 58 min
12:02    80,300            0     3 h 00 min
submissions received: about 445 per minute all morning`, "Grafana, Queues > grade-submissions"),
        h3("B. Log của worker"),
        code("text", `
09:02:14.031 grader-worker-7c9f job=sub_8812 attempt=1 ERROR ParseError: Unexpected token '\\u0000' in JSON at position 4096
09:02:14.033 grader-worker-7c9f job=sub_8812 requeued at head of group "grading", next attempt in 30s (attempts: 1 of unlimited)
09:02:44.040 grader-worker-7c9f job=sub_8812 attempt=2 ERROR ParseError: Unexpected token '\\u0000' in JSON at position 4096
09:02:44.041 grader-worker-7c9f job=sub_8812 requeued at head of group "grading", next attempt in 30s (attempts: 2 of unlimited)
... the same two lines every 30 s ...
10:15:52.310 grader-worker-2d11 idle: message group "grading" is locked by an in-flight message
12:01:44.102 grader-worker-7c9f job=sub_8812 attempt=360 ERROR ParseError: Unexpected token '\\u0000' in JSON at position 4096`, "Loki, {app=\"grader-worker\"}, all replicas"),
        h3("C. Cấu hình hàng đợi và consumer"),
        code("yaml", `
queue: grade-submissions
type: fifo
messageGroupId: "grading"      # one group: results are published in submission order
consumer:
  concurrency: 1               # per message group
retry:
  attempts: 0                  # 0 = unlimited
  backoff: { type: fixed, delay: 30s }
  onFailure: requeue-head
deadLetterQueue: none
alerts: none on queue depth or message age`, "apps/worker/config/grade-submissions.yaml, as deployed"),
        h3("D. Message và trình chấm"),
        code("text", `
sub_8812: learner u_4471, lesson ts-generics, enqueued 09:01:58, body 9.8 MB
report.json: cut at 4,096 bytes and padded with NUL bytes (sandbox log writer, output over 4 MB)
time to fail one attempt: 38 ms
grader duration p50 before 09:02: 80 ms; sandbox CPU since 09:02: 2%`, "queue browser and sandbox metrics"),

        h2("3. Đọc bằng chứng"),
        p("Mỗi mẩu một dòng, mô tả những gì nó **cho thấy**, không phải những gì bạn mong nó cho thấy:"),
        bullets([
            "**A**: số message đang chờ tăng khoảng 13.350 mỗi 30 phút, tức 445 mỗi phút - đúng bằng tốc độ đến. Không có lượt hoàn thành nào kể từ 09:03. Message cũ nhất có tuổi bằng tuổi của sự cố. Sự kiện autoscaler lúc 10:15 không thay đổi gì trên đường cong.",
            "**B**: một job id, `sub_8812`, được thử mỗi 30 s với bộ đếm lần thử lên tới 360 (ba giờ thử). Không có một job id nào khác xuất hiện. Một replica thứ hai báo rằng nó đang rảnh vì group bị lock.",
            "**C**: một message group cho mọi bài nộp, một message đang xử lý cho mỗi group, số lần thử không giới hạn, một message thất bại quay về **đầu** hàng, và nó không có chỗ nào khác để đi. Không cảnh báo nào sẽ kích hoạt theo độ sâu hay tuổi.",
            "**D**: message bị hỏng theo cách không lần thử lại nào sửa được: báo cáo bị cắt ở 4 KB và bị lấp đầy bằng byte NUL. Trình chấm thất bại trong 38 ms và sandbox đang rảnh.",
        ]),
        p("Hãy để ý phép tính ở A. Nếu worker chậm, hàng đợi sẽ tăng bằng lượt đến **trừ** lượt hoàn thành. Nó tăng bằng toàn bộ tốc độ đến, nên lượt hoàn thành bằng không. Chỉ một phép trừ đó đã cho bạn biết hệ thống không quá tải; nó đã dừng hẳn."),

        h2("4. Giả thuyết: một poison message không có lối ra"),
        p("Một **poison message** là một message thất bại mỗi lần được xử lý, vì vấn đề nằm trong message (hoặc trong cách code xử lý nó), không nằm trong môi trường. Một báo cáo bị cắt cụt, một payload có phiên bản schema mà code không biết, một tham chiếu tới một người dùng đã bị xóa, một đầu vào chạm vào bug trong parser. Thử lại nó không thay đổi gì: cùng những byte đó gặp cùng đoạn code đó."),
        flow("poison", {
            alt: "Một producer gửi bốn message vào hàng đợi jobs. Worker xử lý xong m1, rồi thất bại với m2; m2 vẫn nằm ở đầu hàng và giữ chân m3, m4. Sau ba lần thử lại, m2 được chuyển sang dead-letter queue jobs.dlq, như một hàng đợi lành mạnh vẫn làm, rồi worker nhận m3.",
            caption: "Một message luôn thất bại giữ chân mọi message phía sau cho đến khi nó được chuyển ra khỏi hàng đợi.",
            text: {
                title: "Poison message trong một hàng đợi",
                "steps.0.caption": "Producer gửi 4 message. Mỗi message rơi vào một ô của hàng đợi jobs.",
                "steps.1.caption": "Worker nhận m1 ở đầu hàng đợi và xử lý xong. Các message phía sau dịch lên.",
                "steps.1.beats.0.effect": "nhận m1", "steps.1.beats.1.effect": "đang xử lý", "steps.1.beats.2.effect": "xong",
                "steps.2.caption": "m2 là poison message: worker xử lý lỗi, m2 vẫn nằm ở đầu hàng đợi.",
                "steps.2.effect": "thất bại",
                "steps.3.caption": "Thử lại 3 lần. m3 và m4 phía sau phải chờ dù không có lỗi.",
                "steps.3.hold": "đang chờ",
                "steps.3.beats.0.effect": "thử lại 1/3", "steps.3.beats.1.effect": "thử lại 2/3", "steps.3.beats.2.effect": "thử lại 3/3",
                "steps.4.caption": "Một hàng đợi lành mạnh đưa nó ra sau vài lần thử lại: m2 chuyển sang jobs.dlq, rồi worker nhận m3 và xử lý xong. m4 dịch lên.",
                "steps.4.beats.1.effect": "nhận m3", "steps.4.beats.2.effect": "đang xử lý", "steps.4.beats.3.effect": "xong",
            },
        }),
        p("Bản thân một poison message là một vấn đề nhỏ: một người học không nhận được điểm. Nó chỉ trở thành sự cố ngừng dịch vụ khi ba điều kiện gặp nhau, và C cho thấy cả ba:"),
        numbered([
            "**Nó không bao giờ thôi bị thử lại.** `attempts: 0` nghĩa là không giới hạn. Message không có cách nào rời hàng đợi ngoài thành công, và thành công là không thể.",
            "**Nó giữ chỗ ở đầu hàng.** `onFailure: requeue-head` đặt nó trở lại phía trước, nên nó luôn là message tiếp theo.",
            "**Không gì được vượt qua nó.** Một hàng đợi FIFO với một message group duy nhất và concurrency 1 chỉ cho phép một message đang xử lý trên toàn hàng đợi. Mọi thứ phía sau đầu hàng đều phải chờ, theo thiết kế, để giữ thứ tự.",
        ]),
        p("Đây là **head-of-line blocking**: phần tử đầu tiên trong hàng chặn mọi thứ phía sau nó, kể cả những phần tử lẽ ra thành công trong một giây. Lần theo nó qua bằng chứng: lúc 09:02:14 `sub_8812` thất bại (B), quay về đầu hàng (C), group vẫn bị lock trong khi nó chờ 30 s cho lần thử tiếp theo (B, replica đang rảnh), không có gì được chấm (A, không lượt nào mỗi phút) và mỗi bài nộp mới nối vào cuối hàng (A, +445 mỗi phút). Giả thuyết giải thích mọi dòng từ A tới D, và cả thời điểm: sự cố bắt đầu với lần thử đầu tiên trên message hỏng đầu tiên, không phải với một lần deploy."),
        h3("Loại bỏ những lời giải thích sai hấp dẫn"),
        p("Ba lời giải thích xuất hiện trong mọi kênh xử lý sự cố. Hãy kiểm tra từng cái với bằng chứng trước khi ai đó hành động theo nó:"),
        bullets([
            "**\"Chúng ta cần thêm worker.\"** Autoscaler đã thử lúc 10:15 và A không nhúc nhích. Với một message group và một message đang xử lý cho mỗi group, số worker hữu ích tối đa là một. Các replica thêm vào ghi log rằng chúng đang rảnh (B). Scale sẽ giúp một hàng đợi *chậm*; hàng đợi này đang *bị chặn*.",
            "**\"Trình chấm chậm.\"** D cho biết 38 ms mỗi lần thử thất bại và sandbox ở mức 2% CPU. Một trình chấm chậm tạo ra graded/min thấp hơn, không phải bằng không, và một lượng tồn đọng tăng bằng hiệu giữa lượt đến và lượt hoàn thành. Ở đây hiệu đó là toàn bộ tốc độ đến.",
            "**\"Dùng exponential backoff.\"** Backoff giãn cách các lần thử lại cho những lỗi tự biến mất: một timeout, một 503, một lock (bài 1.3). Lỗi này nằm trong các byte của message. Với `requeue-head`, độ trễ dài hơn chỉ có nghĩa là đầu hàng chờ lâu hơn trước khi thất bại lần nữa, và group vẫn bị lock suốt thời gian đó.",
        ]),
        callout("info", "Giảm thiểu trước, sửa sau",
            "Trong khi chuẩn bị bản sửa, hãy gỡ chặn hàng đợi bằng tay: sao chép body của sub_8812 ra một nơi an toàn (đó là bằng chứng), rồi xóa đúng message đó khỏi hàng đợi. Việc chấm bài tiếp tục trong vài giây và lượng tồn đọng rút xuống theo tốc độ thật của worker. Đây là giảm thiểu, không phải bản sửa: báo cáo bị cắt cụt tiếp theo, có thể trong một giờ nữa, lại chặn mọi thứ. Hãy ghi lại thời điểm xóa; đường cong tồn đọng sau đó là một phần của việc kiểm chứng."),

        h2("5. Bản sửa: giới hạn thiệt hại của bất kỳ message hỏng nào"),
        p("Mục tiêu không phải là làm cho `sub_8812` thành công - báo cáo của nó đã mất. Mục tiêu là **không một message đơn lẻ nào có thể làm dừng hàng đợi**, bất kể nó hỏng ở đâu. Hãy viết ra các yêu cầu từ bằng chứng trước khi chọn code:"),
        bullets([
            "Một message thất bại vì lý do nhất thời (sandbox bị timeout) vẫn có vài lần thử.",
            "Một message cứ tiếp tục thất bại sẽ rời hàng đợi chính sau một số lần thử cố định.",
            "Nó không bị vứt bỏ: nó được giữ lại cùng body, số lần thử và lỗi cuối cùng, để ai đó có thể xem và phát lại nó sau.",
            "Có người được báo, nhanh chóng, mà không phải ngồi canh dashboard.",
            "Message tiếp theo được xử lý ngay sau đó, và thứ tự của các message khác không đổi.",
        ]),
        p("Năm dòng đó là câu trả lời tiêu chuẩn: **số lần thử tối đa, rồi một dead-letter queue (DLQ), cộng một cảnh báo trên DLQ**. Theo thuật ngữ SQS, đây là một redrive policy trên hàng đợi nguồn; DLQ của một hàng đợi FIFO cũng phải là FIFO:"),
        code("json", `
{
  "RedrivePolicy": {
    "deadLetterTargetArn": "arn:aws:sqs:eu-west-1:123456789012:grade-submissions-dlq.fifo",
    "maxReceiveCount": 3
  },
  "VisibilityTimeout": 30
}`, "grade-submissions.fifo attributes (SQS-style; check the current SQS docs for your setup)"),
        p("Mỗi lần nhận đều được đếm; sau lần nhận thứ ba kết thúc mà không có lệnh xóa, broker chuyển message sang DLQ và message group lại được giải phóng. Trong worker NestJS, processor chỉ việc ném lỗi khi thất bại và broker lo việc đếm. Với BullMQ, vốn không có DLQ dựng sẵn, bạn đặt `attempts` và tự chuyển job khi lần thử cuối thất bại:"),
        code("typescript", `
// apps/worker/src/grading/grading.processor.ts (BullMQ via @nestjs/bullmq; check the current BullMQ docs)
@Processor("grade-submissions")
export class GradingProcessor extends WorkerHost {
  constructor(
    @InjectQueue("grade-submissions-dlq") private readonly dlq: Queue,
    private readonly grader: GraderService,
    private readonly metrics: MetricsService,
  ) {
    super();
  }

  async process(job: Job<GradeSubmission>): Promise<void> {
    await this.grader.grade(job.data); // throws ParseError, ValidationError, GraderTimeout...
  }

  @OnWorkerEvent("failed")
  async onFailed(job: Job<GradeSubmission>, error: Error): Promise<void> {
    const maxAttempts = job.opts.attempts ?? 1; // queue default: { attempts: 3, backoff: { type: "fixed", delay: 30_000 } }
    if (job.attemptsMade < maxAttempts) return; // the broker will retry it

    await this.dlq.add(
      "dead",
      {
        original: job.data,
        jobId: job.id,
        attempts: job.attemptsMade,
        lastError: \`\${error.name}: \${error.message}\`,
        failedAt: new Date().toISOString(),
      },
      { jobId: job.id }, // one DLQ entry per job, even if this handler runs twice
    );
    this.metrics.increment("queue_dead_lettered_total", { queue: "grade-submissions" });
  }
}`, "grading.processor.ts"),
        p("Và cảnh báo, vì một DLQ không ai theo dõi sẽ biến một sự cố ồn ào thành một sự mất điểm âm thầm:"),
        code("yaml", `
# alert rules (Prometheus-style; SQS exposes the same numbers as CloudWatch metrics)
- alert: GradeSubmissionsDeadLetters
  expr: queue_depth{queue="grade-submissions-dlq"} > 0
  for: 1m
  labels: { severity: ticket }
- alert: GradeSubmissionsStuck
  expr: queue_oldest_message_age_seconds{queue="grade-submissions"} > 300
  for: 5m
  labels: { severity: page }`, "alerts/grading.yaml"),
        p("Quy tắc thứ hai là quy tắc lẽ ra đã gọi người trực lúc 09:07 thay vì để bộ phận hỗ trợ phát hiện vào buổi trưa. Tuổi của message cũ nhất là tín hiệu đơn lẻ tốt nhất cho một hàng đợi bị chặn: độ sâu cũng tăng khi lưu lượng chỉ đơn giản là cao, nhưng tuổi chỉ tăng khi đầu hàng không di chuyển (bài 4.1)."),
        h3("Khi nào không nên, và chọn gì thay thế"),
        bullets([
            "**Bao nhiêu lần thử?** Đủ để vượt qua những lỗi nhất thời bạn đã thấy, đủ ít để một group bị chặn hồi phục nhanh. Với độ trễ 30 s, 3 lần thử chặn một group FIFO khoảng một phút cho mỗi poison message. 50 lần thử sẽ chặn nó 25 phút mỗi lần.",
            "**Bạn có cần một group cho mọi thứ không?** Thứ tự quan trọng ở đây là theo từng người học (\"người giải đầu tiên\" so sánh thời điểm nộp bài, vốn nằm trong message). Với `messageGroupId = learnerId`, một poison message chỉ chặn group của chính người học đó, và các người học khác nhau được chấm song song. Chỉ giữ một group duy nhất nếu quy tắc nghiệp vụ thực sự cần một thứ tự toàn cục.",
            "**Những lỗi không bao giờ có thể thành công** (một `ParseError` trên body bị cắt cụt) hoàn toàn không cần ba lần thử; bài 2.3 gửi chúng vào DLQ ngay từ lần thất bại đầu tiên. Số lần thử tối đa là lưới an toàn cho mọi thứ bạn chưa phân loại.",
        ]),

        challenge("chal_quiz_bjm_311"),

        h2("6. Thử thách: phát lại sự cố trên một đồng hồ giả"),
        p("Code runner không có broker, nên thử thách mang theo một hàng đợi FIFO nhỏ chạy trên đồng hồ giả, tuân theo các quy tắc của bằng chứng C. Bạn thay đổi một hàm; phần còn lại là sân khấu:"),
        bullets([
            "**`workOnce(worker, now)`** được gọi mỗi giây một lần. Nó chỉ được thử message ở đầu hàng, và chỉ khi đầu hàng không đang chờ thử lại (`notBefore > now`). Đó là concurrency 1 với thứ tự nghiêm ngặt.",
            "**Trình chấm** phân tích báo cáo và ném `ParseError`, `ValidationError` hoặc `GraderTimeout`. Một body có thể yêu cầu sandbox bị timeout ở N lần thử đầu tiên, để bạn thấy một lỗi nhất thời thành công ở một lần thử lại.",
            "**Runner** thêm các lượt đến mỗi giây, gọi `workOnce` và in ra những gì một kỹ sư trực sẽ xem: thứ tự đã xử lý kèm giây của mỗi lượt chấm, danh sách dead-letter, độ sâu hàng đợi theo thời gian và những gì còn lại ở đầu hàng.",
        ]),
        p("Hãy chạy code khởi đầu trước. Đầu hàng hiện cùng một message với bộ đếm lần thử tăng dần và độ sâu chỉ đi lên: dashboard từ bằng chứng A, trong vài dòng. Sau đó áp dụng chính sách thử lại từ mô tả và xem độ sâu giảm xuống."),
        challenge("chal_coding_bjm_312"),

        h2("7. Cách kiểm chứng bản sửa"),
        p("\"Hàng đợi đang rút xuống\" sau khi bạn xóa `sub_8812` bằng tay chứng minh việc giảm thiểu, không phải bản sửa. Hãy kiểm chứng rằng poison message **tiếp theo** không thể chặn hàng đợi:"),
        bullets([
            "**Phát lại payload thật trên staging.** Gửi body đã lưu của sub_8812, rồi 1.000 bài nộp bình thường. Kỳ vọng: ba lần thử cách nhau khoảng 30 s, message nằm trong DLQ với `ParseError` là lỗi cuối khoảng 60 s sau lần thử đầu, cả 1.000 bài được chấm theo thứ tự nộp sau nó, cảnh báo DLQ kích hoạt.",
            "**Một unit test trên đồng hồ giả** giống thử thách: một poison message nằm giữa các message tốt, assert thứ tự đã xử lý, mục DLQ (số lần thử, lỗi cuối) và độ sâu về không. Thêm một message bị timeout một lần và assert nó được chấm, không bị đưa vào dead-letter: điều này bắt được kiểu sửa quá tay \"dead-letter ngay lần thất bại đầu tiên\".",
            "**Production sau khi deploy.** Tuổi của message cũ nhất trở về mức giây, graded/min trở về gần 600 cho tới khi hết tồn đọng rồi bằng tốc độ đến, độ sâu DLQ ở mức 0 hoặc vài message, mỗi message đều có người xem.",
        ]),
        code("typescript", `
// grading.consumer.spec.ts - fake clock, no broker
it("parks a poison message after 3 attempts and grades the rest in order", () => {
  const w = worker([good("s1"), poison("s2"), good("s3"), timesOutOnce("s4")]);
  runUntil(w, 120); // seconds

  expect(w.processed).toEqual(["s1@0", "s3@62", "s4@93"]);
  expect(w.dlq).toEqual([{ id: "s2", attempts: 3, lastError: expect.stringMatching(/^ParseError/), at: 61 }]);
  expect(w.queue).toHaveLength(0);
});`, "grading.consumer.spec.ts"),

        h2("8. Lỗi thường gặp với poison message"),
        bullets([
            "**Scale một hàng đợi bị chặn.** Thêm worker giúp một hàng đợi chậm, không bao giờ giúp một hàng đợi bị chặn. Cách nhận ra: graded/min bằng không (không phải thấp), và các replica mới ghi log rằng chúng đang rảnh hoặc đang chờ một lock.",
            "**Thử lại không giới hạn \"cho chắc\".** Thử lại mãi mãi là cách một message biến thành 80.000 điểm bị trễ. Cách nhận ra: `attempts: 0`, `-1`, `Infinity` hoặc không có giới hạn nào trong cấu hình hàng đợi; bộ đếm lần thử trong log lên tới hàng trăm.",
            "**Một DLQ không có cảnh báo hay chủ sở hữu.** Message đi vào và không ai xem: người học âm thầm không bao giờ nhận được điểm. Cách nhận ra: độ sâu DLQ chỉ tăng, không quy tắc cảnh báo nào nhắc tới DLQ, không có runbook.",
            "**Đưa vào dead-letter ngay lần thất bại đầu tiên với mọi loại lỗi.** Nó chấm dứt việc bị chặn nhưng cũng bỏ cuộc với mọi lần sandbox bị timeout. Cách nhận ra: các mục DLQ có lỗi cuối là timeout hoặc 503 và thành công khi được phát lại nguyên trạng.",
            "**Sửa một message rồi coi như xong.** Xóa `sub_8812` gỡ chặn cho hôm nay; báo cáo bị cắt cụt tiếp theo sẽ chặn vào ngày mai. Cách nhận ra: danh sách bản sửa trong postmortem có \"đã xóa message\" mà không có thay đổi cấu hình hay code nào.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Một poison message thất bại mỗi lần vì vấn đề nằm trong message. Nó trở thành sự cố ngừng dịch vụ khi thử lại không giới hạn, đưa lại về đầu hàng và thứ tự nghiêm ngặt với concurrency 1 kết hợp với nhau: head-of-line blocking.",
            "Hãy đọc phép tính của hàng đợi: tăng đúng bằng tốc độ đến và không có lượt hoàn thành nghĩa là bị chặn, không phải chậm, nên thêm worker hay backoff đều không giúp được.",
            "Giới hạn thiệt hại của bất kỳ message hỏng nào: số lần thử tối đa, một dead-letter queue giữ lại body và lỗi cuối, một cảnh báo theo độ sâu DLQ và theo tuổi của message cũ nhất, và một lần phát lại payload thật để làm bằng chứng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Amazon SQS Developer Guide: dead-letter queue và redrive policy (maxReceiveCount), hàng đợi FIFO và message group - docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/",
            "Amazon SQS Developer Guide: visibility timeout - docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html",
            "Tài liệu BullMQ: retrying failing jobs (attempts, backoff) và worker events - docs.bullmq.io",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết runbook để xả một DLQ",
            "Viết runbook mà kỹ sư trực làm theo khi cảnh báo GradeSubmissionsDeadLetters kích hoạt, tối đa mười lăm dòng. Bao gồm: cách liệt kê các message chết và nhóm chúng theo lỗi cuối; cách quyết định, với từng nhóm, giữa sửa-rồi-redrive, phát lại sau khi sửa dữ liệu, và loại bỏ kèm một ghi chú gửi người học; ai phải phê duyệt việc loại bỏ; redrive nhanh tới mức nào để hàng đợi chính không bị ngập; cách xác nhận mỗi message được redrive đã được xử lý; và ghi gì vào nhật ký sự cố. Bài 3.2 xây dựng công cụ redrive mà runbook này dựa vào."),
    ],
});
