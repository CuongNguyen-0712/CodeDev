// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Visibility timeout: khi một job chậm chạy hai lần",
    description:
        "Một job chấm bài mất 70 giây nằm trong một hàng đợi có visibility timeout 60 giây. Một worker thứ hai nhận nó trong khi worker đầu tiên vẫn đang chấm, người học nhận hai kết quả và mất một trong năm lượt thử. Bạn sẽ học visibility timeout (hay job lock) thực chất là gì, vì sao hàng đợi không phân biệt được worker chậm với worker đã chết, cách receipt handle ngăn một lần phân phối cũ tác động lên lần phân phối mới, cách chọn timeout từ thời lượng đo được, và cách một heartbeat gia hạn nó khi việc vẫn đang chạy.",

    scenario: {
        role: "Lập trình viên backend phụ trách các worker chấm bài, nền tảng học CodeDev",
        problem:
            "Một người học viết cho bộ phận hỗ trợ: một lần Chạy code trên các ca kiểm thử ẩn của chal_coding_rdp_412 tạo ra hai kết quả chấm cách nhau một phút, hai thông báo \"Bài nộp của bạn đã được chấm\", và bộ đếm lượt thử nhảy từ 2/5 lên 4/5. Có vẻ chỉ các bài nộp lớn bị ảnh hưởng. Các worker chấm bài đọc bài nộp từ một hàng đợi kiểu SQS có visibility timeout 60 giây; không ai thay đổi nó kể từ khi hàng đợi được tạo.",
    },

    content: [
        h2("1. Sự cố: một bài nộp, hai lần chấm"),
        p("Bài nộp được chấm bất đồng bộ. `POST /submissions` lưu code và gửi một message tới hàng đợi `grading`; một worker NestJS nhận nó, chạy các ca kiểm thử ẩn trong code runner, ghi kết quả, thông báo cho người học và xóa message. Log của worker cho bài nộp được báo cáo:"),
        code("text", `
12:00:00.012 grader-1 received sub_4471 receiveCount=1 (challenge chal_coding_rdp_412, 80 hidden tests)
12:01:00.031 grader-2 received sub_4471 receiveCount=2 (challenge chal_coding_rdp_412, 80 hidden tests)
12:01:10.144 grader-1 graded sub_4471 in 70.1 s -> result r_9001, notification sent
12:01:10.162 grader-1 DeleteMessage sub_4471 (receipt from 12:00:00) -> 200
12:01:10.205 grader-1 received sub_4480 receiveCount=1 (challenge chal_coding_sql_214, 40 hidden tests)
12:02:10.377 grader-2 graded sub_4471 in 70.3 s -> result r_9002, notification sent
12:02:10.391 grader-2 DeleteMessage sub_4471 (receipt from 12:01:00) -> 200`, "grading worker logs"),
        p("Grader 2 nhận message đúng 60 giây sau grader 1, trong khi grader 1 vẫn đang chạy các bài kiểm thử. Không có gì crash. Hàng đợi đã làm đúng như được cấu hình: nó chờ 60 giây để được xóa, không nhận được lệnh xóa, và cho rằng grader 1 đã biến mất."),

        h2("2. Đọc bằng chứng"),
        p("Hai con số giải thích sự cố: timeout của hàng đợi và thời lượng của các job. Con số đầu tiên chỉ cách một lệnh:"),
        code("bash", `
aws sqs get-queue-attributes \\
  --queue-url https://sqs.eu-central-1.amazonaws.com/123456789012/grading \\
  --attribute-names VisibilityTimeout ApproximateNumberOfMessagesNotVisible

{
  "Attributes": {
    "VisibilityTimeout": "60",
    "ApproximateNumberOfMessagesNotVisible": "14"
  }
}`, "terminal"),
        p("Con số thứ hai đến từ chính bản ghi của các worker. Mỗi lần chấm được lưu kèm thời lượng, nên phân bố chỉ là một câu truy vấn:"),
        code("sql", `
SELECT percentile_cont(ARRAY[0.5, 0.95, 0.99]) WITHIN GROUP (ORDER BY duration_ms) AS p50_p95_p99,
       max(duration_ms)                                                       AS max_ms,
       count(*) FILTER (WHERE duration_ms > 60000)                             AS over_timeout
FROM grading_runs
WHERE started_at > now() - interval '7 days';

     p50_p95_p99      | max_ms | over_timeout
----------------------+--------+--------------
 {24800,51200,69800}  | 118400 |          312`, "psql"),
        p("Job trung vị vẫn ổn, nhưng 312 lần chạy trong một tuần mất lâu hơn timeout. Mỗi lần đó đều có thể bị nhận lần thứ hai khi vẫn đang chạy. Vì các lần chấm được ghi theo từng lần phân phối, các bản trùng dễ đếm: `SELECT submission_id FROM grading_runs GROUP BY submission_id HAVING count(*) > 1` trả về gần như đúng các bài nộp đó."),

        h2("3. Ý tưởng cốt lõi: một lần nhận là một lease, không phải một lần bàn giao"),
        p("Khi một worker nhận một message, hàng đợi không trao message đi. Nó **ẩn** message trong khoảng visibility timeout và đưa cho worker một **receipt handle** cho lần phân phối này. Tiếp theo có thể xảy ra ba điều:"),
        numbered([
            "**Worker xóa message bằng receipt handle của nó** trước khi timeout kết thúc. Job đã xong.",
            "**Worker gia hạn lease** (`ChangeMessageVisibility` trong SQS) vì việc vẫn đang chạy. Message tiếp tục bị ẩn thêm một khoảng mới, tính từ thời điểm gọi.",
            "**Timeout trôi qua.** Message hiện lại, lần nhận tiếp theo phân phối nó với receive count tăng thêm một và một receipt handle **mới**.",
        ]),
        p("Hàng đợi không nhìn được vào bên trong worker của bạn. Một worker vẫn đang chấm và một worker có pod đã bị kill trông giống hệt nhau từ phía hàng đợi: không có lệnh xóa nào đến. Timeout là cách duy nhất để hàng đợi phục hồi từ các worker đã chết, và cái giá là một worker chậm nhưng còn sống bị coi như đã chết. Đó là sự đánh đổi đằng sau mọi giá trị bạn có thể chọn:"),
        bullets([
            "**Quá ngắn** (dưới các job chậm của bạn): job chậm chạy hai lần trở lên, như trong sự cố. Với nhiều worker, một job luôn mất lâu hơn timeout có thể chạy lại hết lần này đến lần khác cho tới khi receive count tối đa chuyển nó sang dead-letter queue (bài 3.2).",
            "**Quá dài** (chẳng hạn một giờ cho một job 30 giây): không có bản trùng do chậm, nhưng một job có worker đã crash phải chờ trọn một giờ trước khi ai đó thử lại nó. Người học chờ một kết quả không hề được tạo ra.",
        ]),
        h3("Receipt handle: chỉ lần phân phối hiện tại được hoàn tất job"),
        p("Mỗi lần phân phối có receipt handle riêng, và handle của lần phân phối mới nhất mới là cái được tính. Khi grader 2 đã nhận message, handle của grader 1 mô tả một lease không còn tồn tại. Trong Amazon SQS, một lệnh xóa với handle cũ có thể trả về thành công mà không xóa message, đó là lý do cả hai lệnh xóa trong log đều trả 200. Các hàng đợi kiểm tra handle nghiêm ngặt thì từ chối nó. Dù thế nào, một lần phân phối cũ cũng không được phép xóa, gia hạn hay thả một message mà một lần phân phối mới hơn đang xử lý."),
        callout("info", "Cùng một ý tưởng dưới những cái tên khác",
            "Amazon SQS gọi nó là visibility timeout (mặc định 30 giây, tối đa 12 giờ cho mỗi message). BullMQ cho worker một lock trên job (lockDuration, mặc định 30 giây) mà worker tự động gia hạn khi đang chạy; nếu lock hết hạn, một lần kiểm tra stalled-job chuyển job về waiting, và sau maxStalledCount lần stalled thì job bị đánh failed. RabbitMQ phân phối lại các message chưa được ack khi channel của consumer đóng, và có thể đánh timeout một lần phân phối không bao giờ được ack. Giá trị mặc định thay đổi giữa các phiên bản: hãy xem tài liệu của phiên bản bạn chạy."),

        challenge("chal_quiz_bjm_221"),

        h2("4. Ví dụ minh họa: chọn timeout, rồi thêm heartbeat"),
        h3("Bước 1: đặt timeout từ thời lượng đo được"),
        p("Hãy bắt đầu từ những job chậm nhất mà bạn thực sự thấy, không phải từ mức trung bình. Một timeout cao hẳn trên p99, với khoảng dư cho một node chậm hay một database đang bận, tự nó đã loại bỏ hầu hết bản trùng. Với hàng đợi chấm bài, p99 là 70 giây và tối đa 118 giây, nên 60 giây chắc chắn sẽ thất bại. Lưu ý rằng với một hàng đợi kích hoạt một hàm Lambda, AWS khuyến nghị visibility timeout ít nhất gấp sáu lần timeout của hàm: khoảng dư được dự định là rộng rãi."),
        p("Chỉ một timeout dài vẫn có cái giá đã mô tả ở trên: nếu một grader crash ở giây thứ 5, bài nộp phải chờ trọn timeout. Đó là lý do các job dài hoặc có thời lượng thất thường thường kết hợp một timeout vừa phải với một heartbeat."),
        h3("Bước 2: gia hạn lease khi việc vẫn đang chạy"),
        p("Một **heartbeat** là một bộ hẹn giờ trong worker gia hạn visibility của message mà nó đang xử lý, trước khá lâu so với lúc lease hiện tại kết thúc. Khi worker còn sống, message vẫn bị ẩn; khi worker chết, heartbeat dừng và message quay lại sau một khoảng ngắn."),
        code("typescript", `
// grading/grading.consumer.ts - AWS SDK v3 inside a NestJS provider
const HEARTBEAT_EVERY_MS = 20_000;     // a third of the lease: two missed beats before it ends
const LEASE_SECONDS = 60;
const MAX_LEASE_MS = 15 * 60_000;      // a run longer than this is stuck: stop extending

async handle(message: Message): Promise<void> {
  const startedAt = Date.now();
  let leaseLost = false;
  const heartbeat = setInterval(() => {
    if (Date.now() - startedAt > MAX_LEASE_MS) return clearInterval(heartbeat);
    this.sqs
      .send(new ChangeMessageVisibilityCommand({
        QueueUrl: this.queueUrl,
        ReceiptHandle: message.ReceiptHandle,
        VisibilityTimeout: LEASE_SECONDS,          // counted from now, not added to the old deadline
      }))
      .catch((error) => {
        leaseLost = true;                           // someone else may have the message now
        this.logger.warn({ error, messageId: message.MessageId }, "heartbeat failed");
      });
  }, HEARTBEAT_EVERY_MS);

  try {
    const result = await this.grader.grade(JSON.parse(message.Body!)); // runs in the code runner, not on this event loop
    if (leaseLost) this.logger.warn({ messageId: message.MessageId }, "finished after losing the lease");
    await this.results.saveOnce(result);                               // idempotent, lesson 2.1
    await this.sqs.send(new DeleteMessageCommand({ QueueUrl: this.queueUrl, ReceiptHandle: message.ReceiptHandle }));
  } finally {
    clearInterval(heartbeat);
  }
}`, "grading.consumer.ts"),
        p("Mỗi dòng bảo vệ điều gì:"),
        bullets([
            "**Chu kỳ là một phần nhỏ của lease.** Với lease 60 giây và một nhịp mỗi 20 giây, một nhịp chậm hoặc thất bại không làm mất message.",
            "**Lần gia hạn được tính từ lúc này.** `ChangeMessageVisibility` đặt một timeout mới bắt đầu từ lúc gọi; nó không cộng thêm vào deadline cũ. Một heartbeat cứ cộng dồn sẽ ẩn message của một worker đã crash quá lâu.",
            "**Có một mức trần.** Một lần chạy đã kéo dài 15 phút là đang kẹt trong một vòng lặp hoặc đang chờ thứ sẽ không bao giờ trả lời. Gia hạn nó mãi mãi sẽ giấu job khỏi mọi worker khác và khỏi các cảnh báo của bạn.",
            "**Kết quả vẫn được lưu một cách idempotent.** Heartbeat làm bản trùng hiếm đi; nó không làm chúng không thể xảy ra. Một nhịp có thể thất bại, một pod có thể dừng lại vì một lần garbage collection dài, một sự cố phân vùng mạng có thể cắt worker ra. Phép kiểm tra processed-jobs của bài 2.1 vẫn giữ lại.",
            "**Việc không chặn event loop.** Bộ hẹn giờ chỉ chạy khi event loop rảnh. Ở đây việc chấm chạy trong service code runner; việc nặng CPU bên trong tiến trình worker thuộc về một worker thread hoặc một child process (BullMQ gọi chúng là sandboxed processor), nếu không heartbeat và lần gia hạn lock riêng của BullMQ không bao giờ có cơ hội chạy.",
        ]),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Kiểm thử các quy tắc lease trên đồng hồ giả.** Nhận ở thời điểm 0, kiểm tra rằng lần nhận thứ hai ở 59.999 ms không nhận được gì và lần nhận ở 60.000 ms nhận được message với receive count 2; sau đó kiểm tra rằng handle của lần phân phối đầu không còn xóa được nó. Đó là thử thách bên dưới.",
            "**Theo dõi receive count.** Ghi log `ApproximateReceiveCount` (SQS) hoặc `attemptsStarted` / bộ đếm stalled (BullMQ) ở mỗi lần phân phối và cảnh báo theo tỷ lệ lần phân phối có count lớn hơn 1. Sau khi sửa, nó nên giảm xuống bằng tỷ lệ crash thật.",
            "**So sánh thời lượng với lease.** Giữ câu truy vấn thời lượng ở mục 2 trên một dashboard cạnh timeout đã cấu hình. Khi p99 nhích dần về phía timeout, hãy tăng timeout hoặc tách job trước khi nó thành sự cố.",
            "**Cố ý kill một worker.** Trong staging, dừng một grader giữa một job dài và đo xem message mất bao lâu để quay lại. Với heartbeat, nó nên vào khoảng một lease, không phải bằng thời lượng job.",
        ]),
        p("Trong thử thách, bạn xây phía hàng đợi của hợp đồng này: receive ẩn một message và cấp một receipt handle, ack chỉ xóa với handle hiện tại, extendVisibility là heartbeat, và các message không được ack quay lại với receive count cao hơn. Test runner điều khiển các worker mô phỏng trên đồng hồ giả, gồm cả job 70 giây, heartbeat và các worker bị crash, rồi in ra các lần phân phối của mỗi message và mọi lần ack bị từ chối."),
        challenge("chal_coding_bjm_222"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Timeout chép từ giá trị mặc định.** 30 giây do tác giả của hàng đợi chọn, không phải từ các job của bạn. Cách nhận ra: timeout của hàng đợi là giá trị mặc định và không ai nói được p99 của job là bao nhiêu.",
            "**Tăng timeout lên hàng giờ để \"sửa\" bản trùng.** Giờ các job bị crash phải chờ hàng giờ để được thử lại. Cách nhận ra: timeout cao hơn rất nhiều so với job chậm nhất, và các phàn nàn về kết quả đến rất muộn sau một lần deploy.",
            "**Heartbeat trên một event loop bị chặn.** Việc nặng CPU trong cùng tiến trình bỏ đói bộ hẹn giờ, nên lease vẫn hết hạn. Cách nhận ra: không có dòng log heartbeat nào trong các lần chạy dài; các job BullMQ kết thúc với \"job stalled more than allowable limit\".",
            "**Heartbeat không có mức trần.** Một job bị kẹt được gia hạn mãi mãi và không bao giờ tới đường thử lại hay dead-letter. Cách nhận ra: các message \"in flight\" hàng giờ với receive count bằng 1.",
            "**Hành động dựa trên receipt cũ.** Một lần phân phối cũ xóa, gia hạn hoặc thả message sau khi một lần phân phối mới hơn đã nhận nó. Cách nhận ra: hai lệnh xóa cho một message trong log, hoặc một message biến mất trong khi một worker vẫn đang xử lý nó.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Một lần nhận là một lease: message bị ẩn trong khoảng visibility timeout và quay lại nếu không được xóa kịp thời. Hàng đợi không phân biệt được worker chậm với worker đã chết.",
            "Chọn timeout từ thời lượng đo được (cao hẳn trên p99), và với job dài hoặc thất thường, gia hạn lease bằng một heartbeat tính từ lúc này, có mức trần, từ một tiến trình có event loop rảnh.",
            "Chỉ receipt handle hiện tại được hoàn tất một lần phân phối, và bản trùng vẫn có thể xảy ra: giữ worker idempotent và theo dõi receive count.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Amazon SQS Developer Guide: Visibility timeout, và ChangeMessageVisibility - docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html",
            "Tài liệu BullMQ: Stalled jobs, và Sandboxed processors - docs.bullmq.io",
            "AWS Lambda Developer Guide: using Lambda with Amazon SQS (visibility timeout và function timeout)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một hàng đợi bạn đang chạy. Ghi ra visibility timeout hoặc lock duration của nó, rồi đo thời lượng p50, p99 và tối đa của các job trong một tuần. Nếu p99 lớn hơn một nửa timeout, hãy viết ra thay đổi bạn sẽ làm: một timeout mới, một heartbeat với chu kỳ và mức trần của nó, hoặc tách job, và cách bạn sẽ chứng minh trên dashboard rằng nó hiệu quả."),
    ],
});
