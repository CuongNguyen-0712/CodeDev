// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Dead-letter queue & redrive",
    description:
        "Dead-letter queue ngăn một message hỏng chặn các message khác, nhưng nó chỉ có ích nếu bạn có thể đưa các message ra lại một cách an toàn. Sau một bản sửa font, một kỹ sư đã bấm \"redrive all\" trên 1.189 job chứng chỉ chết: chứng chỉ mới phải chờ tới mười phút, 41 người học nhận hai chứng chỉ và ba người nhận một chứng chỉ với tên trống. Bạn sẽ học một mục DLQ phải ghi lại những gì, cách redrive theo nguyên nhân sau khi sửa, ở tốc độ hàng đợi hấp thụ được, không tạo bản trùng và không phát lại những payload mà code không đọc được, và cách dọn các mục cũ mà không xóa mất bằng chứng.",

    scenario: {
        role: "Lập trình viên backend, team nền tảng CodeDev (hàng đợi và worker)",
        problem:
            "Thứ Hai 08:12, một bản release của renderer làm mất font Inter Display, và mọi PDF chứng chỉ đều thất bại với RenderError. Nhờ dead-letter queue từ bài 3.1, hàng đợi vẫn tiếp tục chạy, và 1.184 job chứng chỉ được đỗ lại. Lúc 09:52 bản sửa được deploy và lúc 09:55 một kỹ sư bấm \"Redrive all\" trong console hàng đợi. Tới 10:10, bộ phận hỗ trợ có ba loại ticket mới: chứng chỉ mất mười phút, người học nhận hai email chứng chỉ, và một chứng chỉ có tên trống.",
    },

    content: [
        h2("1. Sự cố: một lần redrive gây ra ba loại thiệt hại"),
        p("DLQ đã làm đúng việc của nó vào sáng thứ Hai. Bài 3.1 đã thêm `maxReceiveCount: 3` và một dead-letter queue cho renderer chứng chỉ, nên khi một bản release làm hỏng font, mỗi job thất bại được thử ba lần rồi đỗ lại, và chứng chỉ của các khóa học khác vẫn tiếp tục được render. Rắc rối bắt đầu khi các message quay **trở lại**. Đây là thao tác trên console đã chạy lúc 09:55:"),
        code("text", `
Redrive certificate-renderer-dlq -> certificate-renderer
  source messages:   1,189 (all)
  velocity:          system optimized (as fast as possible)
  started 09:55:02   finished 09:55:09`, "queue console, Start DLQ redrive"),
        p("Bảy giây để chuyển 1.189 message. Những gì xảy ra sau đó nằm trong bằng chứng bên dưới. Không cái nào là bug trong renderer; tất cả đều đến từ **cách** các message được chuyển trở lại."),

        h2("2. Bằng chứng"),
        h3("A. DLQ, nhóm theo lỗi cuối, trước lần redrive"),
        code("text", `
lastError                                           count  schema  first failure     last failure
RenderError: font "Inter Display" not found         1,184  v2      10-27 08:12       10-27 09:40
SchemaVersionError: unsupported payload version 1       3  v1      10-21 14:03       10-21 14:05
ValidationError: course c_404 does not exist            2  v2      10-25 10:31       10-25 10:33`, "codedev-queue dlq list certificate-renderer-dlq --group-by lastError"),
        h3("B. Hàng đợi chính sau lần redrive"),
        code("text", `
time    waiting  oldest age   rendered/min
09:54       35       4 s           41
09:56    1,144     1 min 00 s     120
10:00      824     5 min 00 s     120
10:05      424    10 min 00 s     120
10:08      184     4 min 36 s     120
10:12       38       5 s           42`, "Grafana, Queues > certificate-renderer"),
        h3("C. Chứng chỉ bị gửi hai lần"),
        code("sql", `
SELECT learner_id, course_id, count(*) AS certificates
FROM certificates
WHERE issued_at >= '2026-10-27 09:55'
GROUP BY learner_id, course_id
HAVING count(*) > 1;
-- 41 rows. For each: one certificate from the redriven message, one from a "Resend certificate"
-- click between 08:12 and 09:52 that created a new job with the same certificate id.`, "psql, certificates database"),
        h3("D. Một chứng chỉ đã được render"),
        code("text", `
cert_7d21  learner u_2290  course sql-data-modeling  payload v1 {"learner_name": "Mai Tran", "course": "..."}
renderer 1.14.2 reads payload.learnerName (v2 field) -> undefined -> PDF line "This certifies that  has completed"`, "renderer log, 09:55:06"),

        h2("3. Ý tưởng cốt lõi: DLQ là một bãi đỗ xe kèm bằng chứng"),
        p("Dead-letter queue là nơi các message đi tới sau `maxAttempts` lần thất bại, để chúng thôi chặn hàng đợi (bài 3.1) mà không bị vứt bỏ. Hãy coi nó như một bãi đỗ xe với một tấm vé trên mỗi chiếc xe: mỗi mục phải nói **vì sao** nó ở đó, để ai đó có thể quyết định làm gì với nó. Không có tấm vé đó, DLQ chỉ là một cách chậm hơn để mất dữ liệu."),
        p("Ghi lại ít nhất những thứ sau cùng mỗi dead letter:"),
        bullets([
            "**Message gốc**: id, body và **phiên bản schema**, không thay đổi. Bạn cần đúng các byte đó để phát lại hoặc để debug.",
            "**attempts**: nó đã được thử bao nhiêu lần. Ba lần thử với cùng một lỗi là một poison message; một lần thử là một quyết định phân loại (bài 2.3).",
            "**firstFailedAt và lastFailedAt**: cùng nhau chúng cho bạn biết nó thất bại thành một đợt (một bản release lỗi lúc 08:12) hay rải rác qua nhiều ngày (một vấn đề chậm, lặp lại), và chúng quyết định thời gian lưu giữ.",
            "**lastError**: tên và thông báo. Đây là thứ bạn dùng để nhóm. Lỗi đầu tiên có thể là một timeout nhất thời; lỗi cuối cùng là lý do nó rốt cuộc bỏ cuộc.",
            "**Hàng đợi nguồn** và, nếu có, trace id của request gốc.",
        ]),
        p("Bằng chứng A cho thấy vì sao nhóm theo `lastError` lại quan trọng: một DLQ, ba vấn đề hoàn toàn khác nhau. Chỉ một trong số đó được sửa lúc 09:52."),
        h3("Redrive phát lại message qua code của hôm nay"),
        p("Redrive nghĩa là chuyển message từ DLQ trở lại hàng đợi chính để worker xử lý chúng lần nữa. Câu đó che giấu bốn điều kiện, và sự cố đã vi phạm cả bốn:"),
        numbered([
            "**Chỉ sau khi nguyên nhân đã được sửa, và chỉ cho nguyên nhân đó.** Một message được redrive trước khi sửa chỉ thất bại thêm ba lần nữa. Hãy chọn theo `lastError` (hoặc theo các id từ nhóm đó), không bao giờ \"tất cả\". Bằng chứng A: chỉ nhóm RenderError có bản sửa.",
            "**Chỉ những payload mà code hiện tại đọc được.** Một message được ghi với schema v1 vào tháng Mười gặp code đọc các trường của v2. Nếu code từ chối nó, nó chỉ bị lãng phí; nếu code đọc nó với tên trường sai, nó tạo ra một kết quả sai mà không DLQ nào bắt được (bằng chứng D). Hãy kiểm tra phiên bản schema so với những gì consumer hỗ trợ trước khi chuyển bất cứ thứ gì, và để phần còn lại cho một migration hoặc một người xử lý.",
            "**Ở tốc độ hàng đợi hấp thụ được.** Renderer xử lý khoảng 120 mỗi phút với khoảng 40 message mới mỗi phút. Chuyển 1.189 message trong bảy giây đã đặt mọi chứng chỉ mới phía sau lượng tồn đọng, tới mười phút (bằng chứng B). Tốc độ 50 mỗi phút chừa chỗ cho lưu lượng thực và rút hết tồn đọng trong khoảng 24 phút.",
            "**Không bao giờ thành bản trùng.** Trong lúc font bị hỏng, người học bấm \"Resend certificate\" và API tạo job mới cho cùng certificate id. Những job đó thành công sau 09:52, rồi các bản sao được redrive cũng thành công (bằng chứng C). Trước khi chuyển một message, hãy kiểm tra rằng không có message nào cùng id đã đang chờ trong hàng đợi chính - và giữ consumer idempotent (bài 2.1, và bài 3.3 cho side effect), vì một phép kiểm tra trên hàng đợi không thấy được những gì đã được xử lý.",
        ]),
        callout("info", "Các broker cung cấp gì cho bạn",
            "SQS thiết lập DLQ bằng một redrive policy (maxReceiveCount) và chuyển message trở lại bằng một message move task, cho phép đặt số message tối đa mỗi giây. BullMQ không có DLQ riêng: job thất bại nằm lại trong failed set với failedReason và attemptsMade, và bạn thử lại chúng bằng job.retry() hoặc chuyển chúng sang một hàng đợi mà bạn gọi là DLQ. RabbitMQ dùng một dead-letter exchange với header x-death đếm số lần chết theo từng hàng đợi. Trong mọi trường hợp, việc chọn theo nguyên nhân, kiểm tra schema và kiểm tra bản trùng là code của bạn. Hãy xem tài liệu hiện hành của broker bạn dùng để biết API chính xác."),
        h3("Khi DLQ không phải là công cụ phù hợp"),
        bullets([
            "**Khi thứ tự theo từng thực thể là một phần của tính đúng đắn.** Nếu message 2 của một người học chỉ có nghĩa sau message 1 (đăng ký học, rồi hoàn thành), việc đưa message 1 vào dead-letter sẽ khiến message 2 chạy trên trạng thái sai. Thay vào đó hãy tạm dừng group của thực thể đó và cảnh báo, hoặc cho handler kiểm tra trạng thái nó cần.",
            "**Khi message đằng nào cũng đã hết hạn.** Một lời nhắc \"buổi học của bạn bắt đầu sau 10 phút\" đã thất bại suốt một giờ nên được bỏ đi kèm một dòng log, không phải đỗ lại rồi phát lại.",
            "**Như một thứ thay thế cho việc phân loại lỗi.** Một ValidationError sẽ nằm trong DLQ mãi mãi. Hãy sửa producer hoặc từ chối đầu vào ở API; DLQ là lưới an toàn, không phải kế hoạch.",
        ]),

        challenge("chal_quiz_bjm_321"),

        h2("4. Ví dụ minh họa: một endpoint redrive bạn có thể tin cậy"),
        p("Team nền tảng đã thay nút bấm trên console bằng một endpoint quản trị thực hiện các phép kiểm tra. Một bản phác thảo bằng NestJS, dùng queue client mà worker đang dùng:"),
        code("typescript", `
// apps/admin/src/queues/dlq.service.ts
type RedriveRequest = { queue: string; lastError?: string; ids?: string[]; perMinute: number };

@Injectable()
export class DlqService {
  constructor(private readonly queues: QueueClient, private readonly schemas: SchemaRegistry) {}

  async planRedrive(req: RedriveRequest): Promise<RedrivePlan> {
    if (!req.lastError === !req.ids?.length) throw new BadRequestException("give either ids or lastError");
    const dead = await this.queues.listDead(req.queue); // id, body, schema, attempts, firstFailedAt, lastFailedAt, lastError
    const selected = req.ids
      ? req.ids.map((id) => dead.find((d) => d.id === id) ?? { id, missing: true as const })
      : dead.filter((d) => d.lastError === req.lastError);

    const supported = this.schemas.supported(req.queue); // e.g. [2, 3]
    const plan: RedrivePlan = { move: [], refused: [] };
    for (const d of selected) {
      if ("missing" in d) plan.refused.push({ id: d.id, reason: "not in the DLQ" });
      else if (!supported.includes(d.schema)) plan.refused.push({ id: d.id, reason: \`schema v\${d.schema} is not supported\` });
      else plan.move.push(d.id);
    }
    return plan; // shown to the engineer before anything moves
  }

  /** Called once a minute by a scheduler while a redrive is running. */
  async redriveStep(queue: string, pending: string[], perMinute: number): Promise<string[]> {
    const batch = pending.splice(0, perMinute);
    for (const id of batch) {
      if (await this.queues.isWaiting(queue, id)) continue;         // already back in the main queue: leave it in the DLQ
      await this.queues.moveFromDead(queue, id, { resetAttempts: true });
    }
    return pending;
  }
}`, "dlq.service.ts"),
        p("Ba chi tiết gánh phần an toàn. `planRedrive` là một **dry run**: nó cho thấy cái gì sẽ được chuyển và cái gì bị từ chối, và không có gì thay đổi cho tới khi một người xác nhận. Lần redrive là một **quá trình**, không phải một lời gọi: một scheduler chuyển `perMinute` message mỗi phút, nên có thể theo dõi và dừng nó. Và một message được redrive bắt đầu với **số lần thử được đặt lại**: nó có một lượt thử mới dưới code mới, và nếu nó thất bại thêm ba lần nữa, nó quay về với thời điểm thất bại mới, cho thấy bản sửa không bao phủ nó."),
        h3("Purge: xóa các mục cũ, không bao giờ xóa bằng chứng của hôm nay"),
        p("Một DLQ không thể phình mãi. Broker cũng tự làm hết hạn message: SQS giữ một message trong khoảng thời gian lưu giữ của hàng đợi, và với hàng đợi standard, đồng hồ bắt đầu từ thời điểm đưa vào hàng đợi **ban đầu**, không phải lúc chuyển sang DLQ, nên một message đã mất ba ngày để thử lại sẽ còn ít đi ba ngày trong DLQ (hãy xem tài liệu SQS cho loại hàng đợi của bạn). Đừng âm thầm dựa vào điều đó; hãy purge có chủ đích, theo tuổi của lần thất bại cuối, sau khi các mục đã được export hoặc tóm tắt trong nhật ký sự cố:"),
        code("typescript", `
async purge(queue: string, olderThanDays: number): Promise<number> {
  if (!Number.isInteger(olderThanDays) || olderThanDays < 1) {
    throw new BadRequestException("olderThanDays must be a whole number of at least 1"); // 0 would mean "everything"
  }
  const cutoff = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
  return this.queues.deleteDead(queue, (d) => d.lastFailedAt <= cutoff);
}`, "dlq.service.ts"),
        p("Phần validate không phải để trang trí. Một lần purge với `olderThanDays: 0` xóa mọi mục, kể cả những mục mới đến năm phút trước mà chưa ai xem. Đó chính xác là loại lệnh mà ai đó gõ lúc 3 giờ sáng."),

        h2("5. Thử thách: một DLQ bạn có thể redrive và purge"),
        p("Thử thách cho bạn một hàng đợi chính và một DLQ trong bộ nhớ, một đồng hồ tính theo phút và một handler mà bạn có thể tắt các lỗi của nó bằng một lệnh `deploy`. Bạn ghép ba hàm làm cho DLQ dùng được:"),
        bullets([
            "**`tick`**: một phút. Chuyển tối đa `redrivePerTick` message trở lại (bỏ qua những message có id đã nằm trong hàng đợi chính), rồi phân phối một message; đưa nó vào dead-letter kèm metadata khi nó đạt `maxAttempts`.",
            "**`redrive`**: chọn theo id hoặc theo lỗi cuối, từ chối những gì không có trong DLQ hoặc có schema không được hỗ trợ, và xếp hàng phần còn lại. Ở đây không có gì được chuyển; `tick` làm việc chuyển, ở tốc độ có giới hạn.",
            "**`purge`**: validate tuổi, rồi xóa theo thời điểm thất bại cuối.",
        ]),
        p("Phần mô tả liệt kê chính xác nội dung các sự kiện. Mỗi bài kiểm thử là một sự cố thu nhỏ: một bản sửa và một lần redrive, một lần gửi lại của người học chạy đua với lần redrive, một payload v1, một lần purge ở đúng ranh giới."),
        challenge("chal_coding_bjm_322"),

        h2("6. Cách kiểm chứng một lần redrive"),
        bullets([
            "**Trước: dry run.** Đếm những gì sẽ được chuyển theo từng nhóm lỗi và những gì bị từ chối, rồi so với danh sách DLQ. 1.184 được chuyển, 5 bị từ chối, khớp với bằng chứng A.",
            "**Trong khi chạy: hàng đợi chính.** Tuổi của message cũ nhất nên ở gần giá trị bình thường (vài giây), và tốc độ render nên ở dưới năng lực xử lý. Nếu tuổi tăng lên, hãy giảm tốc độ hoặc dừng lại.",
            "**Sau: DLQ và các side effect.** Nhóm RenderError trống; không message được redrive nào quay lại với cùng lỗi. Một truy vấn như bằng chứng C trả về không hàng nào cho khoảng thời gian redrive: không người học nào nhận cùng một chứng chỉ hai lần.",
            "**Trong bài kiểm thử:** một đồng hồ giả và một hàng đợi in-memory, như trong thử thách. Assert tốc độ mỗi phút, việc từ chối một schema không được hỗ trợ, việc bỏ qua một id đã có trong hàng đợi chính và việc đặt lại số lần thử.",
        ]),

        h2("7. Lỗi thường gặp với dead-letter queue"),
        bullets([
            "**Redrive tất cả.** Những nhóm có nguyên nhân chưa được sửa lại thất bại và có thể lại gọi người trực dậy. Cách nhận ra: một lệnh redrive không có bộ lọc, và các mục DLQ quay lại với cùng lỗi cuối vài phút sau.",
            "**Redrive hết tốc lực.** Lượng tồn đọng đổ lên trên lưu lượng thực. Cách nhận ra: tuổi của message cũ nhất trong hàng đợi chính tăng vọt ngay sau một lần redrive.",
            "**Phát lại schema cũ vào code mới.** Kết quả có thể sai thay vì thất bại. Cách nhận ra: các mục DLQ cũ hơn lần thay đổi schema gần nhất, và đầu ra có trường trống hoặc giá trị mặc định sau một lần redrive.",
            "**Bỏ qua bản trùng.** Người dùng thường tự thử lại bằng tay trong khi DLQ đầy lên. Cách nhận ra: hai job có cùng business id trong hàng đợi chính, hoặc hai side effect (email, chứng chỉ) cho một sự kiện.",
            "**Purge không validate.** \"Xóa các mục cũ hơn 0 ngày\" xóa mọi thứ. Cách nhận ra: một API purge chấp nhận 0, số âm hoặc số thập phân, hoặc một lần purge không có bản export hay log về những gì đã bị xóa.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một mục DLQ là bằng chứng: giữ message gốc cùng phiên bản schema, số lần thử, thời điểm thất bại đầu và cuối và lỗi cuối, và nhóm theo lỗi cuối để quyết định.",
            "Chỉ redrive sau khi đã sửa, chỉ nhóm mà bản sửa xử lý, chỉ những schema code hỗ trợ, ở tốc độ hàng đợi hấp thụ được, và không bao giờ chồng lên một message đã quay lại hàng đợi chính; đặt lại số lần thử để code mới có một cơ hội công bằng.",
            "Purge theo tuổi của lần thất bại cuối, với tham số đã được validate và một bản ghi về những gì đã bị xóa, để DLQ luôn nhỏ mà không mất những gì chưa ai xem.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Amazon SQS Developer Guide: using dead-letter queues, redrive policy và moving messages out of a dead-letter queue - docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/",
            "Tài liệu BullMQ: retrying failing jobs, failed jobs và job.retry() - docs.bullmq.io",
            "Tài liệu RabbitMQ: dead letter exchanges - rabbitmq.com/docs/dlx",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): checklist redrive",
            "Biến mục 3 thành một checklist mà console hàng đợi hiển thị trước khi bất kỳ lần redrive nào có thể bắt đầu: nguyên nhân và lần deploy đã sửa nó, phạm vi chọn (nhóm lỗi hoặc các id), kết quả kiểm tra schema, tốc độ và thời gian dự kiến để rút hết, phép kiểm tra bản trùng, ai đã phê duyệt, và truy vấn sẽ chứng minh không side effect nào xảy ra hai lần. Sau đó áp dụng nó cho bằng chứng A và viết ba dòng bạn sẽ đăng trong kênh xử lý sự cố trước khi bấm nút."),
    ],
});
