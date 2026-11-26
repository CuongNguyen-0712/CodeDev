// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Chọn kiến trúc & luồng dữ liệu",
    description:
        "Một prototype chấm bài nộp ngay bên trong HTTP request và gục ở mức 50 bài nộp mỗi giây; một đề xuất cạnh tranh tách CodeDev thành tám microservice. Bạn sẽ học cách chọn kiến trúc đơn giản nhất đáp ứng được các yêu cầu (một modular monolith, các worker chấm bài, PostgreSQL và Redis), đặt ranh giới đồng bộ/bất đồng bộ ngay sau một lần ghi bền vững, lần theo một bài nộp từ đầu đến cuối, và nêu tên nguồn dữ liệu gốc cho từng mẩu dữ liệu.",

    scenario: {
        role: "Kỹ sư trưởng trình bày kiến trúc CodeDev với team",
        problem:
            "Có hai đề xuất trên bàn cho CodeDev v2. Đề xuất thứ nhất là một prototype chấm code bên trong POST /submissions: trong một bài kiểm thử tải ở mức 50 bài nộp mỗi giây, thời gian response p95 của nó lên tới 24 giây và API ghi log hàng trăm timeout của connection pool. Đề xuất thứ hai, từ một chuyên gia tư vấn, tách nền tảng thành tám microservice với tám database và một message broker giữa từng cặp. Team bốn người phải đưa lên production trước mùa thi tới và muốn một kiến trúc mà họ có thể bảo vệ bằng các con số từ bài 1 và bài 2.",
    },

    content: [
        h2("1. Sự cố: chấm bài bên trong request"),
        p("Prototype là phiên bản đầu tiên hiển nhiên: nhận code, chạy các ca kiểm thử, trả về kết quả. Trong môi trường phát triển, nó có cảm giác tức thì. Đây là handler và một trace từ bài kiểm thử tải ở mức 50 bài nộp mỗi giây:"),
        code("typescript", `
// submissions.controller.ts (prototype)
@Post("submissions")
async submit(@Body() body: SubmitDto, @User() user: AuthUser) {
  return this.db.transaction(async (tx) => {
    const sub = await tx.submission.insert({ userId: user.id, challengeId: body.challengeId, code: body.code });
    const result = await this.grader.run(body.challengeId, body.code);   // 1-8 s in a sandbox
    await tx.submission.update(sub.id, { status: result.passed ? "passed" : "failed", result });
    if (result.passed) await this.progress.onChallengePassed(tx, user.id, body.challengeId);
    await this.leaderboard.addPoints(user.id, result.points);           // Redis ZINCRBY
    return result;
  });
}`, "the prototype"),
        code("text", `
POST /submissions                                   6,912 ms   200
  pg.connect (wait for a pool connection)           1,480 ms
  BEGIN
    INSERT submission                                   4 ms
    grader.run  chal_sql_33                         5,390 ms   <- connection held, idle in transaction
    UPDATE submission                                   3 ms
    progress.onChallengePassed                          9 ms
    redis ZINCRBY lb:all-time                           1 ms
  COMMIT                                                6 ms

API log, same minute (x 412):
  Error: timeout exceeded when trying to connect   (pool size 20)`, "trace, load test at 50 submissions/s"),
        p("Đề xuất thứ hai trông như câu trả lời ngược lại: một service catalog, một service đăng ký học, một service tiến độ, một service bài nộp, một service chấm bài, một service bảng xếp hạng, một service chứng chỉ và một service thông báo, mỗi service có database riêng, nói chuyện qua một broker. Trước khi chọn, hãy đọc xem bằng chứng nói vấn đề thật sự là gì."),

        h2("2. Đọc bằng chứng: lại là Little's Law"),
        p("Mỗi request giữ một kết nối database trong suốt thời gian chấm, khoảng 5,4 giây. Little's Law từ bài 2 cho ra số kết nối nó cần: 50 request/s × 5,4 s = **270 kết nối đang dùng**, so với một pool 20 kết nối. 250 request còn lại chờ trong `pg.connect`, đó là nơi 1.480 ms và các timeout sinh ra. Ở đỉnh ngày thi 340/s, nó sẽ cần khoảng 1.800 kết nối, và 1.800 HTTP request đang mở, mỗi request chờ vài giây, trong khi bản thân PostgreSQL gần như rảnh rỗi."),
        p("Vậy nút thắt cổ chai không phải là kích thước codebase hay số lượng service. Nó là việc **một bước chậm, dễ lỗi (chạy code không đáng tin) nằm bên trong request và bên trong một transaction**. Tám microservice với cùng chuỗi đồng bộ đó sẽ gặp cùng vấn đề cộng thêm bảy chặng mạng. Cách sửa là dời ranh giới, không phải nhân số hộp lên."),

        h2("3. Ý tưởng cốt lõi: kiến trúc đơn giản nhất đáp ứng được các yêu cầu"),
        h3("Các khối xây dựng"),
        bullets([
            "**API: một modular monolith (NestJS).** Một đơn vị deploy với các module rõ ràng: catalog, đăng ký học, tiến độ, bài nộp, bảng xếp hạng, chứng chỉ. Các module nói chuyện qua service công khai của nhau, không bao giờ qua bảng của nhau. Nó chạy dưới dạng vài instance giống hệt nhau sau một load balancer.",
            "**Worker chấm bài: một đơn vị deploy riêng.** Chúng chạy code không đáng tin của người học trong một sandbox, mất 1-8 s mỗi job và scale theo một lịch khác (40 slot luôn bật, khoảng 300 trong các khung giờ thi, bài 2). Ba dữ kiện đó, cô lập về bảo mật, một hồ sơ tài nguyên khác và một đường cong scaling khác, là bằng chứng biện minh cho lần tách duy nhất này.",
            "**PostgreSQL: nguồn dữ liệu gốc.** Người dùng, lượt đăng ký học, tiến độ, bài nộp, lượt vượt qua thử thách, điểm, chứng chỉ và outbox. Bài 2 cho thấy tất cả nằm vừa trên một primary mà vẫn còn dư chỗ, và giữ chúng cùng nhau cho phép một transaction bao trọn một lượt vượt qua, thay đổi tiến độ của nó và các event của nó.",
            "**Redis: trạng thái nhanh, dựng lại được.** Cache, rate limit theo từng người dùng, hàng đợi job bài nộp và projection bảng xếp hạng (một sorted set). Mọi lệnh gọi Redis có một timeout ngắn (50 ms) và một fallback sang PostgreSQL, nên một sự cố ngừng dịch vụ của Redis làm nền tảng suy giảm thay vì dừng hẳn (bài 9 và bài 12).",
        ]),
        h3("Vì sao không phải tám service, và khi nào thì tách"),
        p("Mỗi ranh giới service tốn một lệnh gọi mạng có thể thất bại, một lần deploy phải phối hợp, dữ liệu không còn thay đổi được trong một transaction, và kiến thức trực on-call cho một team bốn người. Những chi phí đó mua được scaling độc lập, deploy độc lập và quyền sở hữu theo team. Hôm nay không cần thứ nào trong số đó, trừ việc chấm bài: bài 2 thấy mọi tải khác đều nhỏ. Hãy tách một module ra về sau khi bạn chỉ ra được bằng chứng, ví dụ một module có tải gấp mười lần phần còn lại, một team cứ chặn release của team khác, hoặc một ranh giới tuân thủ. Modular monolith khiến lần tách đó rẻ, vì module đã có sẵn interface và sở hữu các bảng của nó. Khóa học NestJS modular monolith (một khóa tiên quyết) trình bày các quy tắc về module."),
        h3("Request kết thúc ở đâu: ranh giới đồng bộ/bất đồng bộ"),
        p("Với mỗi thao tác, hãy hỏi người dùng cần một lời hứa về điều gì ngay lúc này, và để response chờ đúng điều đó, không hơn. Lời hứa phải **bền vững trước response**, để mọi thứ sau ranh giới có thể thất bại và được thử lại mà không phá vỡ nó:"),
        bullets([
            "**Nộp bài:** người học cần \"chúng tôi đã có code của bạn, và nó đúng hạn\" (R6a). Đồng bộ: xác thực, validate, rate limit, insert hàng bài nộp và một hàng outbox trong một transaction, trả lời `202 Accepted` kèm id bài nộp. Bất đồng bộ: chấm bài, bản ghi lượt vượt qua, tiến độ, điểm, bảng xếp hạng, chứng chỉ, thông báo.",
            "**Cập nhật tiến độ:** người học cần \"đã lưu\" (R5), và công việc là một lần ghi ngắn. Đồng bộ, trong PostgreSQL. Lần cập nhật bảng xếp hạng mà nó gây ra là bất đồng bộ.",
            "**Đọc bảng xếp hạng:** đồng bộ từ projection trong Redis, fallback sang một truy vấn PostgreSQL chậm hơn khi Redis không khả dụng. R7 cho phép nó chậm tới 10 giây.",
        ]),
        p("Biến một thứ thành bất đồng bộ không miễn phí: giờ client phải biết kết quả về sau (polling với backoff hoặc một lần push, bài 2), và mọi consumer phải đối phó với các lần thử lại và bản trùng lặp. Hãy giữ thao tác đồng bộ khi nó ngắn, rẻ và người dùng đằng nào cũng đang chờ kết cục, như một lần cập nhật tiến độ."),
        h3("Một bài nộp, từ đầu đến cuối"),
        numbered([
            "**Web app** gửi `POST /submissions` kèm code và một `Idempotency-Key`.",
            "**API (module bài nộp)** xác thực, kiểm tra lượt đăng ký học và rate limit theo từng người dùng (Redis), rồi trong một transaction PostgreSQL insert `submission` (status `queued`, `accepted_at`) và một hàng `outbox` `submission.created`. Nó trả lời `202 { submissionId }`. Mục tiêu: p95 dưới 2 s (R2b); đo được 38 ms.",
            "**Outbox publisher** đọc các hàng outbox mới và đẩy một job chấm bài vào hàng đợi bài nộp (Redis). Nếu Redis làm mất hàng đợi, một sweeper enqueue lại các bài nộp vẫn còn `queued` sau vài phút: hàng đợi dựng lại được từ PostgreSQL.",
            "**Worker chấm bài** lấy job, chạy các ca kiểm thử ẩn trong một sandbox (1-8 s) và, trong một transaction PostgreSQL, đặt kết quả bài nộp, insert `challenge_pass` (một lần cho mỗi người học và thử thách), áp dụng lần cập nhật tiến độ qua service tiến độ (bài 4) và ghi các hàng outbox `challenge.passed` và `progress.updated`. Sau đó nó ack job.",
            "**Outbox publisher** publish các event đó lên event bus.",
            "**Projection bảng xếp hạng** tiêu thụ chúng, một cách idempotent và theo thứ tự của từng người học, rồi cập nhật các sorted set trong Redis (bài 6). Mục tiêu: trong vòng 10 s (R7).",
            "**Service chứng chỉ** tiêu thụ `progress.updated` có `coursePercent` 100 và cấp chứng chỉ một lần (lại là một event outbox, bài 10).",
            "**Web app** biết kết quả bằng cách poll `GET /submissions/:id` với backoff, hoặc từ một lần push; cả hai đều đọc hàng bài nộp, không đọc hàng đợi.",
        ]),
        h3("Nguồn dữ liệu gốc cho từng mẩu dữ liệu"),
        p("Với mỗi mẩu dữ liệu, hãy nêu tên nơi duy nhất đúng khi hai nơi không khớp nhau, và cách mọi bản sao khác được dựng lại từ nó. Nếu bạn không nêu tên được, bạn sẽ phát hiện ra điều đó trong một sự cố:"),
        code("text", `
data                         source of truth             other copies (rebuildable)
users, enrollments           PostgreSQL                  Redis cache (TTL), session tokens
lesson & course progress     PostgreSQL course_progress  progress.updated events, cached course page
submissions & results        PostgreSQL submission       job in the Redis queue (rebuilt from status = queued)
challenge passes, points     PostgreSQL challenge_pass,  leaderboard sorted sets in Redis (projection)
                             points_ledger (one row per scoring fact, with its week)
leaderboard ranks            derived, never stored       Redis sorted sets, rebuilt from challenge_pass + progress
rate-limit counters          Redis (allowed to be lost)  none: losing them resets limits for one window
course content               CMS (Sanity)                CDN / Redis cache
certificates                 PostgreSQL certificate      PDF in object storage (re-renderable)`, "source of truth per piece of data"),
        p("Có hai dòng đáng chú ý. Thứ hạng trên bảng xếp hạng hoàn toàn không có sự thật nào được lưu: chúng là một hàm của các lượt vượt qua và tiến độ, nên mất Redis không làm mất thứ gì không tính lại được. Bộ đếm rate limit thì ngược lại: Redis là nơi ở duy nhất của chúng, và đó là một quyết định có chủ ý, vì mất chúng nghĩa là một vài người học được thêm một bài nộp trong một window, điều mà các yêu cầu chấp nhận được."),

        challenge("chal_quiz_sdc_131"),

        h2("4. Ví dụ minh họa: ranh giới trong code"),
        p("Phía API chỉ làm bước bàn giao bền vững. Nó dùng một transaction cho bài nộp và hàng outbox của nó, nên không bao giờ có bài nộp mà không có job hay job mà không có bài nộp (vấn đề dual write từ Data Consistency & Event-Driven Patterns):"),
        code("typescript", `
// submissions/submissions.service.ts
async accept(user: AuthUser, dto: SubmitDto, idempotencyKey: string): Promise<{ submissionId: string }> {
  await this.enrollment.assertEnrolled(user.id, dto.challengeId);
  await this.rateLimit.consume(user.id);                        // 429 + Retry-After when over the limit

  return this.db.transaction(async (tx) => {
    const existing = await tx.query(
      "SELECT id FROM submission WHERE user_id = $1 AND idempotency_key = $2", [user.id, idempotencyKey]);
    if (existing.rows[0]) return { submissionId: existing.rows[0].id };      // a retried POST

    const { rows } = await tx.query(
      \`INSERT INTO submission (user_id, challenge_id, code, status, accepted_at, idempotency_key)
       VALUES ($1, $2, $3, 'queued', now(), $4) RETURNING id\`,
      [user.id, dto.challengeId, dto.code, idempotencyKey]);
    await tx.query(
      "INSERT INTO outbox (topic, key, payload) VALUES ('submission.created', $1, $2)",
      [rows[0].id, { submissionId: rows[0].id }]);
    return { submissionId: rows[0].id };                        // controller answers 202
  });
}`, "the synchronous part"),
        p("Phía worker làm phần việc chậm rồi ghi nhận mọi hệ quả trong một transaction, được viết sao cho chạy cùng một job hai lần thì lần thứ hai không thay đổi gì:"),
        code("typescript", `
// grader-worker/handle-job.ts
export async function handleJob(job: { submissionId: string }): Promise<void> {
  const sub = await db.one("SELECT * FROM submission WHERE id = $1", [job.submissionId]);
  if (sub.status !== "queued" && sub.status !== "running") return;          // already graded: redelivery

  const result = await sandbox.run(sub.challengeId, sub.code, { timeoutMs: 10_000 });

  await db.transaction(async (tx) => {
    const updated = await tx.query(
      "UPDATE submission SET status = $2, result = $3, graded_at = now() WHERE id = $1 AND status IN ('queued', 'running')",
      [sub.id, result.passed ? "passed" : "failed", result]);
    if (updated.rowCount === 0) return;                                     // another worker won the race
    if (!result.passed) return;

    const pass = await tx.query(
      \`INSERT INTO challenge_pass (user_id, challenge_id, points, submission_id) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, challenge_id) DO NOTHING RETURNING id\`,
      [sub.userId, sub.challengeId, result.points, sub.id]);
    if (pass.rowCount === 0) return;                                        // passed before: no new points
    await tx.query("INSERT INTO outbox (topic, key, payload) VALUES ('challenge.passed', $1, $2)",
      [sub.userId, { userId: sub.userId, challengeId: sub.challengeId, points: result.points }]);
    await progress.onChallengePassed(tx, sub.userId, sub.challengeId);      // writes progress.updated to the outbox
  });
}`, "the asynchronous part"),
        p("Hãy để ý điều không có ở đây: không có lần ghi Redis nào. Worker không bao giờ chạm vào bảng xếp hạng; nó ghi nhận các dữ kiện vào PostgreSQL và projection suy ra thứ hạng từ các event. Đó là điều khiến bảng xếp hạng dựng lại được, và nó loại thêm một lệnh gọi chậm, dễ lỗi ra khỏi transaction của worker."),

        h2("5. Cách kiểm chứng kiến trúc"),
        bullets([
            "**Ranh giới nằm đúng nơi bạn nghĩ.** Trong một trace của `POST /submissions`, không được có span chấm bài nào và không có span Redis của bảng xếp hạng nào xuất hiện bên dưới request. Kiểm thử tải ở mức 340/s: p95 của 202 dưới 2 s (R2b), và số kết nối database đang dùng vào khoảng 340 × 0,02 s = 7, không phải hàng trăm.",
            "**Bước bàn giao sống sót qua crash.** Kill một worker chấm bài giữa chừng một job: job được phân phối lại và bài nộp được chấm đúng một lần (một hàng `challenge_pass`, một event `challenge.passed`). Flush hàng đợi Redis: sweeper enqueue lại mọi bài nộp vẫn còn `queued`.",
            "**Mọi bản sao đều dựng lại được từ nguồn dữ liệu gốc của nó.** Flush các key bảng xếp hạng trên staging, chạy lần dựng lại (bài 11) và so sánh kết quả với một truy vấn SQL trên `challenge_pass` và `course_progress`.",
            "**Module chỉ dùng bảng của mình.** Một bước kiểm tra CI thất bại khi một module truy vấn bảng của module khác, ví dụ một lệnh grep trên SQL trong thư mục của từng module để tìm tên những bảng nó không sở hữu.",
        ]),
        code("sql", `
-- after a crash test: no submission is stuck, and every passed submission is backed by a pass row
-- (the UNIQUE (user_id, challenge_id) constraint already makes a second pass row impossible)
SELECT s.id, s.status
FROM submission s
LEFT JOIN challenge_pass p ON p.user_id = s.user_id AND p.challenge_id = s.challenge_id
WHERE (s.status = 'passed' AND p.id IS NULL)
   OR (s.status IN ('queued', 'running') AND s.accepted_at < now() - interval '10 minutes');   -- must return no rows`, "crash test check"),
        callout("info", "Ghi lại quyết định",
            "Hãy ghi lại lựa chọn dưới dạng một architecture decision record: bối cảnh (yêu cầu và ước lượng), quyết định (modular monolith, trình chấm bài tách riêng, PostgreSQL là nguồn dữ liệu gốc, Redis cho trạng thái dựng lại được), các phương án đã cân nhắc (chấm bài đồng bộ, tám service) và bằng chứng sẽ làm thay đổi nó. Bài 15 biến các bản ghi này thành tài liệu thiết kế; bài 12 bảo vệ chúng trước một hội đồng review."),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Một bước chậm bên trong request hoặc transaction.** Cách nhận ra: một trace trong đó phần lớn thời gian của request là một span con gọi thứ gì đó bên ngoài, với kết nối database ở trạng thái idle in transaction.",
            "**Tách thành service trước khi có bằng chứng.** Cách nhận ra: mỗi danh từ một service, mỗi service một database riêng, trong khi ước lượng năng lực tải cho thấy một database ở mức tải vài phần trăm và team có bốn người.",
            "**Một cache hoặc một projection là bản sao duy nhất.** Điểm chỉ nằm trong một sorted set của Redis, tiến độ chỉ nằm trong một session. Cách nhận ra: bảng nguồn dữ liệu gốc có một dòng mà vị trí duy nhất là Redis và việc mất nó là không chấp nhận được.",
            "**Một bước bàn giao bất đồng bộ không bền vững.** Trả lời 202 trước commit, hoặc enqueue job bên ngoài transaction. Cách nhận ra: kill tiến trình ngay sau response và xem công việc có còn diễn ra không.",
            "**Worker giả định phân phối exactly-once.** Cách nhận ra: một job handler insert điểm hoặc gửi email mà không có ràng buộc unique hay kiểm tra status, nên một job được phân phối lại sẽ làm việc đó hai lần.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Bắt đầu từ các yêu cầu và ước lượng: một modular monolith (NestJS) cộng các worker chấm bài cộng PostgreSQL cộng Redis đáp ứng được các con số của CodeDev; chỉ tách thêm khi bằng chứng (tải, quyền sở hữu, cô lập) cho thấy một module cần điều đó.",
            "Đặt ranh giới đồng bộ/bất đồng bộ ngay sau lần ghi bền vững mà người dùng cần một lời hứa: nộp bài trả lời 202 sau khi hàng bài nộp và hàng outbox được commit; chấm bài, tiến độ, điểm và thứ hạng theo sau một cách bất đồng bộ và phải chịu được các lần thử lại.",
            "Nêu tên nguồn dữ liệu gốc cho từng mẩu dữ liệu: PostgreSQL cho các dữ kiện (tiến độ, bài nộp, lượt vượt qua, điểm), Redis cho trạng thái dựng lại được hoặc bỏ đi được (hàng đợi, cache, rate limit, bảng xếp hạng), và kiểm thử rằng mọi bản sao đều dựng lại được.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Martin Fowler, Patterns of Distributed Systems - martinfowler.com/articles/patterns-of-distributed-systems/",
            "Sách Google SRE, Addressing Cascading Failures - sre.google/sre-book/addressing-cascading-failures/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Hãy vẽ luồng dữ liệu của lần ghi quan trọng nhất trong một hệ thống bạn biết, từ client tới mọi bản sao dữ liệu mà nó tạo ra. Đánh dấu nơi response được gửi và kiểm tra rằng mọi thứ trước đó đều bền vững. Sau đó viết bảng nguồn dữ liệu gốc cho luồng đó và chọn một bản sao để xóa trên staging: bạn có dựng lại được nó không, và mất bao lâu?"),
    ],
});
