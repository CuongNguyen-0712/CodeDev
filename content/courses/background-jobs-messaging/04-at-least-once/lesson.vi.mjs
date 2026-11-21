// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Phân phối at-least-once & worker idempotent",
    description:
        "Một lần deploy đã dừng worker chứng chỉ sau khi nó ghi một chứng chỉ nhưng trước khi nó ack job. Hàng đợi phân phối job lần nữa, và một người học nhận hai chứng chỉ, hai email và hai lần thưởng khóa học. Bạn sẽ học vì sao một hàng đợi có thể hứa phân phối at-least-once nhưng không thể hứa exactly-once, cách chọn idempotency key (job id hoặc business key), và cách một bảng processed-jobs được ghi trong cùng transaction với side effect biến các lần phân phối trùng thành no-op vô hại.",

    scenario: {
        role: "Lập trình viên backend phụ trách worker chứng chỉ, nền tảng học CodeDev",
        problem:
            "Thứ Năm lúc 14:02, một lần deploy đã khởi động lại lần lượt các worker chứng chỉ. Trong vòng một giờ, bộ phận hỗ trợ nhận ba ticket: những người học hoàn thành khóa học đúng lúc đó thấy hai chứng chỉ với số serial khác nhau trên hồ sơ, nhận hai email \"Chúc mừng\" và được cộng 150 EXP thưởng khóa học hai lần. Code của worker không thay đổi trong lần deploy đó. Dashboard của hàng đợi không hiện lỗi nào, chỉ vài job có receive count bằng 2.",
    },

    content: [
        h2("1. Sự cố: một chứng chỉ được cấp hai lần"),
        p("Khi một người học hoàn thành bài cuối của một khóa học, `POST /enrollments/:id/complete` trên https://api.codedev.test enqueue một job `issue-certificate`. Một worker NestJS đọc nó, chèn một hàng vào `certificates` và publish một sự kiện `certificate.issued`. Hai consumer phản ứng với sự kiện đó: một gửi email, một cộng EXP thưởng khóa học. Đây là worker như nó đã chạy hôm thứ Năm:"),
        code("typescript", `
// certificates/certificate.processor.ts (BullMQ via @nestjs/bullmq)
@Processor("certificates")
export class CertificateProcessor extends WorkerHost {
  constructor(private readonly certificates: CertificatesRepository, private readonly events: EventBus) {
    super();
  }

  async process(job: Job<{ userId: string; courseId: string }>): Promise<void> {
    const { userId, courseId } = job.data;
    const certificate = await this.certificates.insert({ userId, courseId, serial: newSerial() });
    await this.events.publish("certificate.issued", { userId, courseId, certificateId: certificate.id });
  }   // returning marks the job completed: that is the "ack"
}`, "certificate.processor.ts (as deployed)"),
        p("Xét từng dòng thì không có gì sai. Vấn đề là điều xảy ra **giữa** hai dòng: sau khi lệnh insert đã commit và trước khi hàng đợi được báo rằng job đã xong."),

        h2("2. Đọc bằng chứng"),
        p("Bắt đầu từ dữ liệu, vì nó cho bạn biết quy mô. Một bản trùng là hai chứng chỉ cho cùng một người học và khóa học:"),
        code("sql", `
SELECT user_id, course_id, count(*) AS certificates, min(created_at), max(created_at)
FROM certificates
GROUP BY user_id, course_id
HAVING count(*) > 1;

 user_id | course_id      | certificates | min                 | max
---------+----------------+--------------+---------------------+---------------------
 u_anna  | redis-patterns |            2 | 2026-10-22 14:02:11 | 2026-10-22 14:02:41
 u_minh  | sql-basics     |            2 | 2026-10-22 14:02:12 | 2026-10-22 14:02:42`, "psql"),
        p("Cách nhau ba mươi giây, cả hai lần. Giờ xem log của worker cho trường hợp đầu tiên, lọc theo job id:"),
        code("text", `
14:02:11.402 certificates-worker-7 job=8812 attempt=1 issue-certificate user=u_anna course=redis-patterns
14:02:11.519 certificates-worker-7 job=8812 INSERT certificates serial=C-5521 OK
14:02:11.523 certificates-worker-7 SIGTERM received, closing worker
14:02:11.530 certificates-worker-7 exited (code 143)
14:02:41.611 certificates-worker-3 job=8812 attempt=2 issue-certificate user=u_anna course=redis-patterns
14:02:41.690 certificates-worker-3 job=8812 INSERT certificates serial=C-5522 OK
14:02:41.702 certificates-worker-3 job=8812 completed`, "worker logs, job 8812"),
        p("Worker 7 đã chèn chứng chỉ và bị kill trước khi `process()` trả về, nên hàng đợi không bao giờ ghi nhận job là đã xong. Ba mươi giây sau, hàng đợi kết luận job đã bị bỏ dở và giao nó cho worker 3, worker này làm lại toàn bộ job. Hàng đợi đã làm đúng những gì nó hứa. Worker đã giả định một điều hàng đợi chưa bao giờ hứa: rằng nó sẽ thấy mỗi job một lần."),
        callout("info", "Vì sao là 30 giây?",
            "Khoảng cách đó là thời gian một hàng đợi chờ trước khi coi một job đã nhận là bị bỏ dở: visibility timeout trong SQS, thời hạn lock cộng với lần kiểm tra stalled-job trong BullMQ. Bài 2.2 nói về bộ hẹn giờ đó. Trong bài này, điều duy nhất quan trọng là job đã quay lại."),

        h2("3. Ý tưởng cốt lõi: hàng đợi phân phối ít nhất một lần, worker làm cho nó chỉ tính một lần"),
        p("Mọi hàng đợi đều phải chọn điều gì xảy ra khi một worker chết vào thời điểm tệ nhất. Chỉ có hai chỗ để đặt lần ack:"),
        bullets([
            "**Ack trước khi làm việc: at-most-once.** Job bị xóa khi được nhận. Nếu worker chết giữa chừng, job mất luôn: một người học hoàn thành khóa học không nhận được chứng chỉ nào, và sẽ không có gì thử lại nó.",
            "**Ack sau khi làm việc: at-least-once.** Job chỉ bị xóa khi worker báo thành công. Nếu worker chết sau side effect nhưng trước lần ack, job quay lại và side effect xảy ra lần nữa.",
        ]),
        p("Không có vị trí thứ ba. Lần ack là một message qua mạng: nó có thể bị mất, hoặc tiến trình có thể chết ngay một lệnh trước khi gửi nó. Vì vậy **phân phối exactly-once** không phải thứ một hàng đợi có thể cho bạn từ đầu đến cuối. Thứ bạn có thể xây là **tác động exactly-once**: phân phối at-least-once cộng với một worker nhận ra một job nó đã xử lý. Tính chất đó gọi là **idempotency**: xử lý cùng một job hai lần có cùng tác động như xử lý một lần."),
        p("Các hàng đợi thật đều ghi rõ điều này trong tài liệu. Hàng đợi standard của Amazon SQS nói một message được phân phối ít nhất một lần và đôi khi nhiều hơn một lần. BullMQ xử lý lại một job khi lock của nó hết hạn trong lúc worker vẫn đang bận hoặc đã chết (một job \"stalled\"). Hàng đợi FIFO trong SQS loại trùng lặp các lần *gửi* trong một window năm phút, giúp chống lại một producer gửi lại, nhưng một message vẫn được nhận lại nếu consumer không xóa nó kịp thời. Hãy xem tài liệu hiện hành của hàng đợi bạn dùng; giả định an toàn luôn là \"job này có thể đến hai lần\"."),
        h3("Trước tiên hãy hỏi: side effect đã idempotent sẵn chưa?"),
        p("Không phải job nào cũng cần thêm cơ chế. Một số side effect tự bản chất đã idempotent, và khi đó một lần phân phối trùng là vô hại:"),
        bullets([
            "**Đặt một giá trị**: chạy `UPDATE submissions SET status = 'graded', score = 87 WHERE id = $1` hai lần vẫn để lại cùng một hàng.",
            "**Tính lại từ nguồn**: dựng lại bản tóm tắt tiến độ của một khóa học từ bảng `progress` cho ra cùng bản tóm tắt mỗi lần.",
            "**Thao tác ghi có unique key tự nhiên**: một lệnh upsert theo key `(user_id, lesson_id)` không thể tạo ra hàng thứ hai.",
        ]),
        p("Những thứ nguy hiểm là những thứ **thêm** vào: chèn một hàng với id mới, gửi một email, cộng điểm, trừ tiền, gọi một API bên ngoài tạo ra một tài nguyên. Cấp chứng chỉ làm ba trong số đó. Với những việc này, worker phải nhớ những gì nó đã làm."),
        h3("Chọn idempotency key"),
        p("Worker nhớ các job đã xử lý theo một key. Key nào quyết định bạn bắt được những bản trùng nào:"),
        bullets([
            "**Job id** bắt được các lần phân phối lại của *cùng một* message: lần crash trong log của chúng ta. Nó không bắt được cùng một yêu cầu được enqueue hai lần dưới hai id, chuyện xảy ra khi lời gọi enqueue của API bị timeout và được gửi lại, hoặc khi hai đường code cùng quyết định một khóa học đã hoàn thành.",
            "**Business key** mô tả chính tác động: một chứng chỉ cho mỗi người học mỗi khóa học, nên là `certificate:<userId>:<courseId>`. Nó bắt được cả hai loại bản trùng. Hãy dùng nó bất cứ khi nào quy tắc nghiệp vụ nói \"tối đa một lần cho mỗi X\".",
            "**Key do producer chọn** (một idempotency key gửi kèm job, giống header `Idempotency-Key` của một HTTP API) phù hợp khi cùng một hành động nghiệp vụ có thể hợp lệ xảy ra hai lần, như hai lần thanh toán riêng biệt cùng số tiền. Producer tạo một key cho mỗi hành động và worker loại trùng lặp theo nó.",
        ]),
        callout("warning", "Một key quá thô cũng là bug",
            "`certificate:<userId>` sẽ chặn chứng chỉ thứ hai của người học cho một khóa học khác. Hãy viết quy tắc bằng lời trước (\"một chứng chỉ cho mỗi người học và khóa học\") và dựng key từ đúng các trường trong câu đó."),

        challenge("chal_quiz_bjm_211"),

        h2("4. Ví dụ minh họa: một bảng processed-jobs trong cùng transaction"),
        p("Thiết kế đáng tin cậy đơn giản nhất giữ bộ nhớ về các job đã xử lý trong cùng database với side effect, và ghi cả hai trong một transaction. Khi đó một lần crash chỉ có hai kết cục khả dĩ: mọi thứ đã được commit (lần phân phối lại thấy key và bỏ qua), hoặc không gì được commit (lần phân phối lại làm việc đó lần đầu tiên)."),
        p("Ví dụ dùng một worker khác có cùng hình dạng, để phần sửa cho chứng chỉ vẫn dành cho bạn trong thử thách. Khi một bài nộp đạt, một job `award-points` cộng điểm của thử thách vào sổ điểm của người học và phát ra `points.awarded`, sự kiện này cập nhật bảng xếp hạng. Quy tắc là \"một người học nhận điểm của một thử thách một lần\", nên key là `points:<userId>:<challengeId>`."),
        code("sql", `
CREATE TABLE processed_jobs (
  key          text PRIMARY KEY,               -- 'points:u_anna:chal_coding_rdp_222'
  job_id       text NOT NULL,                  -- for debugging: which delivery did the work
  processed_at timestamptz NOT NULL DEFAULT now()
);

-- The backstop: even a bug in the worker cannot award a challenge twice.
ALTER TABLE points_ledger
  ADD CONSTRAINT points_ledger_user_challenge_key UNIQUE (user_id, challenge_id);`, "migration"),
        p("Sự kiện đi vào một bảng **outbox** trong cùng transaction thay vì đi thẳng tới event bus. Một relay riêng publish các hàng outbox sau khi chúng được commit. Event bus không thuộc transaction database của bạn, nên publish trực tiếp sẽ đưa khoảng hở quay lại: commit, crash, không có sự kiện - hoặc có sự kiện, crash, rollback. Bài 3.3 xem xét relay đó và consumer email phía sau nó."),
        code("typescript", `
@Processor("points")
export class PointsProcessor extends WorkerHost {
  constructor(private readonly db: Database) {
    super();
  }

  async process(job: Job<{ userId: string; challengeId: string; points: number }>): Promise<"awarded" | "duplicate"> {
    const { userId, challengeId, points } = job.data;
    const key = \`points:\${userId}:\${challengeId}\`;

    return this.db.transaction(async (tx) => {
      // Claim the key first. ON CONFLICT DO NOTHING is atomic: if two workers race,
      // exactly one INSERT returns a row and the other one gets zero rows.
      const claimed = await tx.query(
        \`INSERT INTO processed_jobs (key, job_id) VALUES ($1, $2)
         ON CONFLICT (key) DO NOTHING RETURNING key\`,
        [key, job.id],
      );
      if (claimed.length === 0) return "duplicate";          // already done: ack and move on

      await tx.query(
        \`INSERT INTO points_ledger (user_id, challenge_id, points) VALUES ($1, $2, $3)\`,
        [userId, challengeId, points],
      );
      await tx.query(
        \`INSERT INTO outbox (type, payload) VALUES ('points.awarded', $1)\`,
        [{ userId, challengeId, points }],
      );
      return "awarded";
    });   // COMMIT here; a throw or a crash before it rolls back all three inserts
  }
}`, "points.processor.ts (idempotent)"),
        p("Chạy lại lần crash ở mục 2 trên worker này. Nếu nó chết trước commit, PostgreSQL rollback key, hàng sổ điểm và hàng outbox cùng lúc: lần phân phối lại không thấy key và cộng điểm một lần. Nếu nó chết sau commit nhưng trước lần ack, lần phân phối lại thấy key, trả về `\"duplicate\"`, và job được ack mà không chạm vào thứ gì."),
        p("Ba chi tiết giúp cách này đứng vững trên production:"),
        bullets([
            "**Claim key bằng `INSERT ... ON CONFLICT`, không phải `SELECT` rồi `INSERT`.** Hai lần phân phối của cùng một job có thể chạy cùng lúc trên hai worker (bài 2.2 cho thấy cách điều đó xảy ra). Cả hai lệnh `SELECT` đều có thể thấy \"chưa xử lý\"; chỉ một lệnh `INSERT` với cùng primary key có thể thành công.",
            "**Trả về bình thường khi gặp bản trùng.** Một bản trùng là thành công. Ném lỗi sẽ khiến hàng đợi thử lại một job đã xong, mãi mãi.",
            "**Vẫn giữ ràng buộc unique.** Bảng processed-jobs bảo vệ job; ràng buộc bảo vệ dữ liệu khỏi mọi đường khác ghi vào sổ điểm, kể cả một bug trong tương lai.",
        ]),
        callout("info", "Giữ các key đã xử lý trong bao lâu",
            "Một key chỉ cần sống chừng nào một bản trùng còn có thể đến. Với key là job id, đó là window phân phối lại dài nhất của hàng đợi (thời gian lưu giữ cộng các lần thử lại), nên các hàng cũ có thể bị xóa bởi một job chạy hằng đêm. Một quy tắc nghiệp vụ như một lần thưởng cho mỗi thử thách, hoặc một chứng chỉ cho mỗi khóa học, là vĩnh viễn, nên sự bảo vệ của nó cũng nên vĩnh viễn: đó là việc của ràng buộc unique. Một Redis set với TTL ngắn là chỗ hấp dẫn để chứa key, nhưng một key hết hạn trước lần phân phối lại cuối cùng thì chẳng bảo vệ được gì."),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Một bài kiểm thử phân phối hai lần.** Chạy handler, rồi chạy lại với cùng job: một chứng chỉ, một hàng outbox, và lần gọi thứ hai trả về `\"duplicate\"`. Lặp lại với một job id khác và cùng người học, cùng khóa học.",
            "**Một bài kiểm thử crash giữa chừng.** Cho một fake ném lỗi ngay sau lệnh insert chứng chỉ, bên trong transaction: không được để lại gì, và lần phân phối tiếp theo phải cấp chứng chỉ đúng một lần.",
            "**Câu truy vấn bản trùng ở mục 2** trả về không hàng nào sau khi sửa, và tiếp tục trả về không hàng nào trong một lần kiểm tra hằng ngày.",
            "**Một lần chạy chaos trong staging.** Enqueue 1.000 job và kill worker bằng `kill -9` khi chúng đang chạy. Sau đó đếm số chứng chỉ cho mỗi người học và khóa học.",
            "**Một metric cho bản trùng.** Đếm số lần handler trả về `\"duplicate\"`. Một con số nhỏ khác không sau các lần deploy là sự bảo vệ đang hoạt động; một con số lớn chỉ ra một producer enqueue hai lần.",
        ]),
        p("Thử thách chạy worker chứng chỉ trên một hàng đợi in-memory với đồng hồ giả. Input của bài kiểm thử viết sẵn kịch bản các lần phân phối, gồm cả các lần crash sau một side effect và trước lần ack. Hàng đợi phân phối lại mỗi job chưa được ack khi timeout của nó trôi qua, và các fake ghi lại mọi chứng chỉ và mọi sự kiện, nên output cho thấy chính xác mỗi thứ đã xảy ra bao nhiêu lần."),
        challenge("chal_coding_bjm_212"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Ack trước để \"tránh bản trùng\".** Nó biến bản trùng thành job bị mất, điều không ai nhận ra cho tới khi một người học hỏi chứng chỉ đâu. Cách nhận ra: lần ack (hoặc `job.moveToCompleted`, hoặc `DeleteMessage`) được gọi trước khi làm việc, hoặc hàng đợi được cấu hình tự động ack khi nhận.",
            "**Kiểm tra, rồi hành động, trong hai bước.** `if (!(await processed.has(key)))` theo sau là side effect để lại một khoảng hở cho worker thứ hai và không sống sót qua một lần crash giữa side effect và `processed.add(key)`. Cách nhận ra: phép kiểm tra đã xử lý và side effect không nằm trong một transaction, hoặc lần claim key là một `SELECT` thay vì một lệnh insert nguyên tử.",
            "**Dùng job id làm key khi producer có thể enqueue hai lần.** Các lần phân phối lại bị bắt; một lần enqueue được gửi lại thì không. Cách nhận ra: các bản trùng trong dữ liệu có các hàng mang hai job id khác nhau.",
            "**Bắt mọi lỗi rồi trả về.** Handler ghi log lỗi rồi trả về, nên hàng đợi đánh dấu job là xong dù không có gì được ghi. Cách nhận ra: một `try/catch` bao quanh toàn bộ handler mà không ném lại; các job \"completed\" kèm log lỗi.",
            "**Một kho loại trùng lặp quên quá sớm.** Key trong Redis với TTL một giờ, hoặc trong bộ nhớ của một tiến trình worker. Cách nhận ra: các bản trùng chỉ xuất hiện với những lần phân phối lại sau một khoảng trễ dài, hoặc chỉ khi một worker khác nhận job.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Một hàng đợi có thể phân phối at-least-once hoặc at-most-once. Một worker có thể chết giữa side effect và lần ack của nó, nên một job bạn quan tâm đôi khi sẽ đến hai lần.",
            "Làm cho tác động xảy ra một lần: ưu tiên các side effect tự bản chất idempotent; nếu không, ghi lại một key đã xử lý được chọn từ quy tắc nghiệp vụ, được claim một cách nguyên tử trong cùng transaction với side effect và sự kiện outbox của nó.",
            "Chứng minh bằng các bài kiểm thử phân phối hai lần và crash giữa chừng, và giữ một ràng buộc unique cùng một câu truy vấn bản trùng làm tuyến phòng thủ cuối cùng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Amazon SQS Developer Guide: at-least-once delivery của standard queues, và exactly-once processing trong FIFO queues - docs.aws.amazon.com/AWSSimpleQueueService",
            "Tài liệu BullMQ: Stalled jobs, và Workers - docs.bullmq.io",
            "Tài liệu PostgreSQL: INSERT ... ON CONFLICT - postgresql.org/docs/current/sql-insert.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê các consumer hàng đợi trong một service bạn biết. Với mỗi consumer, ghi ra các side effect của nó và đánh dấu từng cái là tự bản chất idempotent hay không. Với mỗi cái \"không\", viết quy tắc thành một câu (\"tối đa một X cho mỗi Y\"), suy ra idempotency key từ đó và kiểm tra xem code có claim key đó trong cùng transaction với side effect không."),
    ],
});
