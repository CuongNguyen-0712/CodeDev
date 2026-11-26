// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: Redis làm nguồn dữ liệu gốc",
    description:
        "Được yêu cầu làm bảng xếp hạng nhanh hơn, một trợ lý AI đã chuyển mọi điểm số vào một sorted set Redis và ngừng ghi event điểm số vào PostgreSQL. Nó nhanh, nó qua review, và hai tuần sau một lần khởi động lại Redis xóa sạch mọi điểm số. Bạn sẽ học cách phân biệt nguồn dữ liệu gốc với một bản sao được suy ra, persistence, eviction và replication của Redis hứa và không hứa điều gì, cách ghi event một cách idempotent trước rồi mới cập nhật Redis, cách dựng lại một bảng xếp hạng bị mất, và cách review code do AI viết để bắt đúng lỗi này.",

    scenario: {
        role: "Lập trình viên backend và người review code, nền tảng học CodeDev",
        problem:
            "Sáng thứ Hai, bảng xếp hạng tại https://app.codedev.test/leaderboard trống trơn và hồ sơ của mọi người học đều hiện 0 điểm. Redis đã được khởi động lại để bảo trì vào tối Chủ nhật. Hai tuần trước, một pull request viết cùng một trợ lý lập trình AI đã thay truy vấn bảng xếp hạng chậm bằng một sorted set Redis; nó giảm thời gian tải trang từ 900 ms xuống 4 ms và đã được duyệt. Bộ phận hỗ trợ cũng có những ticket cũ hơn từ người học có số điểm tăng thêm cùng một lượng hai lần trong vòng một phút.",
    },

    content: [
        h2("1. Sự cố: nhanh, và không có ở đâu khác"),
        p("Yêu cầu gửi cho trợ lý chỉ có một dòng: \"GET /leaderboard chậm: nó chạy SUM(points) GROUP BY user_id trên mọi event điểm số ở mỗi request. Hãy làm bảng xếp hạng nhanh hơn.\" Đây là diff nó tạo ra, rút gọn một chút:"),
        code("typescript", `
// leaderboard/leaderboard.service.ts
 async awardPoints(event: ScoreEvent): Promise<AwardResult> {
   if (!isValidEvent(event)) return "rejected";
-  await this.db.query(
-    "INSERT INTO score_events (event_id, user_id, points) VALUES ($1, $2, $3)",
-    [event.eventId, event.userId, event.points],
-  );
+  // Sorted sets keep members ordered by score: ZINCRBY is O(log n) and the
+  // top N is one ZREVRANGE instead of a GROUP BY over every score event.
+  await this.redis.zincrby("leaderboard:global", event.points, event.userId);
   return "counted";
 }

 async top(n: number) {
-  return this.db.query("SELECT user_id, SUM(points) AS total FROM score_events GROUP BY user_id ORDER BY total DESC LIMIT $1", [n]);
+  return this.redis.zrevrange("leaderboard:global", 0, n - 1, "WITHSCORES");
 }`, "the merged diff"),
        p("Từng dòng riêng lẻ đều hợp lý. Sorted set là cấu trúc đúng cho bảng xếp hạng (bài 3.1 dựng một cái đúng cách). Comment chính xác. Các bài kiểm thử đều qua, vì chúng cộng điểm rồi đọc lại từ cùng một Redis. Điều diff còn làm, trong hai dòng bị xóa, là ngừng ghi các event điểm số vào bất cứ nơi lưu trữ bền vững nào. Từ lần deploy đó, bản duy nhất của số điểm mọi người học nằm trong bộ nhớ Redis."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Bắt đầu từ cấu hình Redis. Một instance làm cache thường được cấu hình không lưu gì xuống đĩa, vì cache lúc nào cũng nạp lại được:"),
        code("bash", `
$ redis-cli CONFIG GET save
1) "save"
2) ""                      # RDB snapshots disabled
$ redis-cli CONFIG GET appendonly
1) "appendonly"
2) "no"                    # no append-only file
$ redis-cli CONFIG GET maxmemory-policy
1) "maxmemory-policy"
2) "allkeys-lru"           # may evict ANY key when memory is full
$ redis-cli ZCARD leaderboard:global
(integer) 0`, "terminal, Monday 08:40"),
        p("Rồi đến database, nơi từng ghi lại mọi điểm:"),
        code("sql", `
SELECT max(created_at), count(*) FROM score_events;
--          max            | count
-- 2026-10-12 08:59:41+07  | 1840233      <- nothing since the deploy`, "psql"),
        p("Bạn có thể tái hiện việc mất dữ liệu trên staging trong một phút: cộng điểm, chạy `docker restart redis` (hoặc khởi động lại service), rồi tải bảng xếp hạng. Các ticket cộng trùng cũng tái hiện dễ như vậy: worker chấm bài gửi event **ít nhất một lần** và retry khi không nhận được xác nhận kịp thời, nên cùng một `eventId` có thể đến hai lần. Lệnh INSERT cũ thất bại ở primary key vào lần thứ hai; `ZINCRBY` thì đơn giản cộng điểm thêm lần nữa."),

        h2("3. Ý tưởng cốt lõi: nguồn dữ liệu gốc và các bản sao của nó"),
        p("Với mỗi phần dữ liệu, có một nơi lưu trữ là **nguồn dữ liệu gốc**: nếu nó nói một người học có 1.240 điểm, đó là câu trả lời, và mọi nơi lưu trữ khác giữ một bản sao được suy ra từ nó. Hãy đặt một câu hỏi cho mọi key Redis trong một thiết kế: *nếu key này biến mất ngay bây giờ, tôi sẽ dựng lại nó từ đâu, và mất bao lâu?* Nếu câu trả lời là \"từ chẳng gì cả\", Redis là nguồn dữ liệu gốc của bạn, dù bạn có chủ ý hay không."),
        h3("Điều gì có thể làm một key Redis biến mất"),
        bullets([
            "**Khởi động lại khi không có persistence.** Với `save \"\"` và `appendonly no`, một lần khởi động lại bắt đầu từ trạng thái trống.",
            "**Persistence không đủ bền vững.** RDB snapshot chạy theo chu kỳ, nên một lần crash làm mất mọi thứ kể từ snapshot gần nhất. AOF với `appendfsync everysec`, cấu hình thường dùng, có thể mất khoảng một giây ghi khi crash; `appendfsync always` an toàn hơn và chậm hơn nhiều.",
            "**Eviction.** Với `maxmemory` và một policy `allkeys-*`, Redis xóa key để lấy chỗ. Một bảng xếp hạng dùng chung instance với một cache bận rộn có thể bị evict như bất kỳ mục cache trang nào.",
            "**Failover.** Replication là bất đồng bộ: một replica được nâng lên sau khi primary hỏng có thể không có những lần ghi cuối cùng.",
            "**Con người và script.** Một lệnh `FLUSHALL` trên nhầm instance, một lần dọn dẹp theo pattern key khớp quá nhiều, một TTL được thêm bởi người tưởng đó là cache.",
        ]),
        p("Persistence và replica giảm tần suất và lượng dữ liệu bạn mất. Chúng không làm mọi lần ghi bền vững ngay tại thời điểm bạn xác nhận, và không cái nào giúp được với bug thứ hai: một event được retry bị đếm hai lần."),
        h3("Event trước, projection sau"),
        p("Hình dạng vững chắc cho điểm số là lưu các **dữ kiện** một cách bền vững và coi tổng điểm là một **projection** của các dữ kiện đó:"),
        numbered([
            "Mỗi lần cộng điểm là một event với một id duy nhất (id của bài nộp đã mang lại số điểm đó). Insert nó vào PostgreSQL với `ON CONFLICT (event_id) DO NOTHING`. Nếu dòng đã tồn tại, event đã được tính rồi: dừng lại. Điều này làm việc cộng điểm trở nên **idempotent**, nên retry là vô hại.",
            "Chỉ sau khi insert thành công, mới cập nhật projection trong Redis bằng `ZINCRBY`.",
            "Khi projection bị mất (khởi động lại, eviction, một lần deploy mới), dựng lại nó từ các event: một câu `SUM(points) GROUP BY user_id`, rồi `ZADD` từng tổng.",
        ]),
        p("Bảng xếp hạng vẫn nhanh: các lần đọc đi vào Redis, và truy vấn chậm chỉ chạy một lần cho mỗi lần dựng lại thay vì một lần cho mỗi lượt xem trang. Nếu Redis biến mất, bạn mất tốc độ cho một request, không mất dữ liệu."),
        callout("info", "Khi nào chấp nhận được việc Redis là nơi lưu trữ duy nhất",
            "Có những dữ liệu mất cũng không sao: ai đang online ngay lúc này, bộ đếm rate limit (bài 2.2), danh sách \"xem gần đây\", một cache. Session là chuyện phải cân nhắc: mất chúng thì mọi người bị đăng xuất. Hãy hỏi product owner việc mất dữ liệu sẽ có ý nghĩa gì, viết câu trả lời cạnh tên key, và cấu hình persistence cho phù hợp. Điểm người học đã đạt được, thanh toán, lượt đăng ký học và bất cứ thứ gì bạn sẽ khôi phục từ bản backup đều thuộc về database."),

        challenge("chal_quiz_rdp_231"),

        h2("4. Ví dụ chi tiết: khóa học phổ biến, dựng lại từ lượt đăng ký học"),
        p("Cùng hình dạng trên dữ liệu khác: danh sách \"khóa học phổ biến nhất\" của catalog là một sorted set `courses:popular` có score là số lượt đăng ký học. Lượt đăng ký học là dữ kiện; sorted set là một projection."),
        code("typescript", `
async enroll(userId: string, courseId: string): Promise<"enrolled" | "already-enrolled"> {
  // 1. The fact, idempotent: one row per (user, course).
  const inserted = await this.db.query(
    \`INSERT INTO enrollments (user_id, course_id) VALUES ($1, $2)
     ON CONFLICT (user_id, course_id) DO NOTHING RETURNING 1\`,
    [userId, courseId],
  );
  if (inserted.rowCount === 0) return "already-enrolled";
  // 2. The projection, only if it exists: ZINCRBY on a missing key would create
  //    a "popular" list that contains one course.
  await this.redis.eval(INCR_IF_EXISTS, 1, "courses:popular", 1, courseId);
  return "enrolled";
}

async popular(n: number) {
  if ((await this.redis.exists("courses:popular")) === 0) {
    const rows = await this.db.query("SELECT course_id, count(*)::int AS total FROM enrollments GROUP BY course_id");
    const pipeline = this.redis.pipeline();
    for (const r of rows.rows) pipeline.zadd("courses:popular", r.total, r.course_id);
    await pipeline.exec();
  }
  return this.redis.zrevrange("courses:popular", 0, n - 1, "WITHSCORES");
}`, "catalog/popular-courses.service.ts"),
        code("text", `
-- INCR_IF_EXISTS: KEYS[1] = sorted set, ARGV[1] = increment, ARGV[2] = member
if redis.call('EXISTS', KEYS[1]) == 1 then
  return redis.call('ZINCRBY', KEYS[1], ARGV[1], ARGV[2])
end
return false`, "incr-if-exists.lua"),
        bullets([
            "Lua script biến \"kiểm tra tồn tại, rồi tăng\" thành một bước atomic. Nếu là hai lệnh, key có thể bị evict giữa chúng và lệnh tăng sẽ tạo lại nó với một phần tử.",
            "Truy vấn dựng lại cần một index khớp với nó (ở đây là trên `enrollments (course_id)`), và chi phí của nó quyết định bạn chịu được việc thiếu key thường xuyên tới đâu. Bài 4.2 nói về chuyện xảy ra khi nhiều request cùng lúc thấy key bị thiếu.",
            "Vẫn còn một khoảng hở: một lượt đăng ký học commit sau câu SELECT của lần dựng lại nhưng lệnh tăng của nó chạy khi key vẫn còn thiếu thì có trong database mà không có trong set được dựng lại. Một lần dựng lại hoặc đối soát định kỳ sẽ đóng khoảng hở đó; bài 3.3 dựng lại bảng xếp hạng từ event log vào một key mới và hoán đổi nó vào mà không có khoảng hở này.",
        ]),

        h2("5. Review code dữ liệu do AI viết"),
        p("Trợ lý tối ưu cho yêu cầu đang ở trước mặt nó. \"Làm cho nhanh\" đã được đáp ứng; \"giữ lại mọi điểm\" chưa bao giờ được nói ra, nên không có gì trong code bảo vệ điều đó, và các bài kiểm thử trợ lý viết chỉ kiểm tra đường đi mới với chính nó. Hãy đọc mọi thay đổi được sinh ra có đụng đến dữ liệu với những câu hỏi sau:"),
        numbered([
            "**Lần ghi bền vững ở đâu?** Theo một request từ controller tới nơi lưu trữ. Nếu lần ghi duy nhất là vào Redis, hãy hỏi việc mất key đó có chấp nhận được không, bằng văn bản.",
            "**Diff đã xóa gì?** Những INSERT bị xóa, transaction bị xóa và constraint bị xóa rất dễ bị bỏ sót trong một diff chủ yếu là thêm vào. Hãy đọc các dòng màu đỏ trước.",
            "**Chuyện gì xảy ra khi retry?** Mọi handler nhận dữ liệu từ một queue, một webhook hay một lần retry của client đều sẽ thấy cùng một event hai lần. Hãy tìm idempotency key và constraint thực thi nó.",
            "**Chuyện gì xảy ra khi key bị thiếu?** Hãy hỏi về đường code sau một lần khởi động lại, một lần eviction và một lần deploy mới. `ZINCRBY`, `INCR` và `HINCRBY` trên một key không tồn tại sẽ lặng lẽ tạo key mới bắt đầu từ không.",
            "**Bài kiểm thử nào lẽ ra đã thất bại?** Với thay đổi này: cộng điểm, khởi động lại Redis, đọc. Nếu pull request không có bài kiểm thử như vậy, hãy viết nó trước khi duyệt, và lần sau hãy đưa nó vào prompt: \"PostgreSQL vẫn là nguồn dữ liệu gốc; kèm một bài kiểm thử khởi động lại Redis\".",
        ]),
        p("Thử thách chứa `LeaderboardService` của trợ lý, một model sorted set in-memory và một PostgreSQL giả với hai truy vấn bạn cần. Các bài kiểm thử công khai cộng điểm rồi đọc lại, như lần review ban đầu đã làm, và chúng qua với code của trợ lý. Các bài kiểm thử ẩn khởi động lại Redis, phát lại các event có cùng id và kiểm tra PostgreSQL đang giữ gì và bảng xếp hạng đã được dựng lại bao nhiêu lần."),
        challenge("chal_coding_rdp_232"),

        h2("6. Cách kiểm chứng bản sửa"),
        bullets([
            "**Bài kiểm thử khởi động lại.** Cộng điểm, xóa sạch Redis, đọc: top N và mọi điểm số phải khớp. Trong bản giả đó là một lời gọi; trên staging, hãy khởi động lại container.",
            "**Bài kiểm thử trùng lặp.** Gửi cùng một event hai lần (và thêm một lần sau khi khởi động lại): điểm số và số dòng trong `score_events` không được thay đổi.",
            "**Đối soát với SQL.** Một job định kỳ so sánh top 100 trong Redis với `SELECT user_id, SUM(points) ... ORDER BY 2 DESC LIMIT 100` và cảnh báo khi có bất kỳ khác biệt nào. Nó bắt được mọi loại sai lệch, kể cả những loại bạn chưa nghĩ tới.",
            "**Đọc cấu hình Redis.** `CONFIG GET save`, `appendonly` và `maxmemory-policy` trên instance giữ projection, để nhóm biết một lần khởi động lại hay áp lực bộ nhớ sẽ làm gì với nó.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Redis là nơi ghi duy nhất.** Cách nhận ra: một handler thay đổi dữ liệu người dùng nhìn thấy mà không có lần ghi database nào, hoặc lần ghi database của nó đã bị xóa trong diff.",
            "**Tăng mà không kiểm tra idempotency.** Cách nhận ra: `ZINCRBY`/`INCRBY` không có event id, hoặc một INSERT bị bỏ qua kết quả (`rowCount`, conflict).",
            "**Cập nhật Redis trước database.** Nếu sau đó INSERT thất bại hoặc hóa ra là trùng lặp, Redis đã tính nó rồi. Cách nhận ra: lời gọi Redis nằm phía trên lời gọi database.",
            "**Tăng một projection đang bị thiếu.** Sau một lần khởi động lại, lần cộng điểm đầu tiên tạo ra một bảng xếp hạng chỉ có một người học, và các lần đọc không còn thấy key bị thiếu nữa. Cách nhận ra: không có kiểm tra EXISTS, script hay bước dựng lại nào trước lệnh tăng.",
            "**Coi cấu hình persistence là sự bền vững.** Cách nhận ra: một tài liệu thiết kế viết \"Redis có AOF, nên an toàn\" cho dữ liệu không được phép mất.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Mọi key Redis đều cần câu trả lời cho \"nếu nó biến mất bây giờ, tôi sẽ dựng lại nó từ đâu?\"; nếu câu trả lời là không từ đâu cả, Redis đã trở thành nguồn dữ liệu gốc, và các lần khởi động lại, eviction, failover và retry sẽ phơi bày điều đó.",
            "Lưu mỗi event một cách bền vững và idempotent trước (event id duy nhất, ON CONFLICT DO NOTHING), rồi mới cập nhật projection trong Redis, và dựng lại projection từ các event khi nó bị thiếu.",
            "Review code dữ liệu do AI viết để tìm lần ghi bền vững bị xóa, đường retry và đường key bị thiếu, và yêu cầu các bài kiểm thử khởi động lại và trùng lặp để chứng minh điều đó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis: persistence (RDB, AOF, appendfsync trade-offs) - redis.io/docs/latest/operate/oss_and_stack/management/persistence/",
            "Tài liệu Redis: sorted sets (ZADD, ZINCRBY, ZREVRANGE) - redis.io/docs/latest/develop/data-types/sorted-sets/",
            "Tài liệu PostgreSQL: INSERT ... ON CONFLICT DO NOTHING - postgresql.org/docs/current/sql-insert.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê mọi họ key Redis trong một dự án bạn đang làm. Với mỗi họ, ghi ra nguồn dùng để dựng lại nó (hoặc \"không có\"), một lần dựng lại mất bao lâu, và người dùng sẽ thấy gì nếu nó biến mất. Với mỗi \"không có\" mà không được chấp nhận một cách rõ ràng, hãy phác thảo bảng event, idempotency key của nó và truy vấn dựng lại."),
    ],
});
