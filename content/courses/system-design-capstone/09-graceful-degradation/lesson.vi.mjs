// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Suy giảm có kiểm soát: tiến độ vẫn hoạt động khi bảng xếp hạng thì không",
    description:
        "Redis chậm đi trong mười một phút và POST /progress trả lời 503 sau 5 giây, dù mọi hàng tiến độ đã được commit trong PostgreSQL. Bạn sẽ học cách tách dependency bắt buộc phải thành công khỏi những dependency được phép thất bại, chặn chi phí của mỗi lệnh gọi tùy chọn bằng một timeout lấy từ độ trễ đo được, ngừng trả giá cho timeout đó bằng một circuit breaker cho từng dependency, hoãn các lần ghi bảng xếp hạng vào một hàng đợi thử lại lưu user id thay vì điểm số, fallback sang PostgreSQL cho các lần đọc, và nói thật với client rằng câu trả lời đang ở trạng thái suy giảm.",

    scenario: {
        role: "Kỹ sư backend của service tiến độ, nền tảng học CodeDev",
        problem:
            "Thứ Ba, 19:40-19:51, giờ bận nhất trong tuần. Một job bảo trì chạy một lệnh ZUNIONSTORE lớn trên Redis dùng chung và độ trễ p99 của nó đi từ 1 ms lên khoảng 2 đến 6 giây. Redis chưa hề sập. Trong mười một phút đó, POST /progress trả về 503 cho 18.100 request với p95 5,0 giây, trang bài học hiện \"Không thể lưu tiến độ của bạn\", và nhiều người học đã làm lại bài học. PostgreSQL cho thấy 18.400 hàng tiến độ được commit trong cùng khoảng thời gian: công sức đã được lưu, còn câu trả lời lại nói là chưa. Trang bảng xếp hạng trả về 500 trong suốt giai đoạn đó.",
    },

    content: [
        h2("1. Sự cố: một câu trả lời đã lưu bị báo là thất bại"),
        p("Handler tiến độ làm ba việc theo thứ tự, và coi chúng quan trọng như nhau:"),
        code("typescript", `
// progress.service.ts - before
async completeLesson(userId: string, lessonId: string, points: number) {
  const total = await this.progress.complete(userId, lessonId, points);   // PostgreSQL, commits
  await this.redis.del(\`progress:\${userId}\`);                            // cache invalidation
  await this.redis.zadd("leaderboard", total, userId);                     // leaderboard projection
  return { total };
}

// redis.module.ts
new Redis(process.env.REDIS_URL);   // ioredis defaults: no commandTimeout, maxRetriesPerRequest 20`, "progress.service.ts"),
        p("Khi Redis trở nên chậm, `await` đầu tiên sau commit chờ Redis cho tới khi request timeout 5 giây của API hủy nó, exception lên tới global filter và API trả lời 503. Trace của một request cho thấy chính xác thời gian đã đi đâu:"),
        code("text", `
POST /progress                                  5,031 ms  503
  pg: INSERT lesson_progress ... COMMIT            14 ms  ok
  redis: DEL progress:u_51                      5,000 ms  aborted (5 s request timeout)
  (leaderboard ZADD not reached)`, "trace, 19:44:12"),

        h2("2. Đọc bằng chứng: cái gì đã mất, và cái gì không"),
        p("Trước khi thay đổi bất cứ điều gì, hãy đếm thiệt hại trong nguồn dữ liệu gốc. Nếu các hàng vẫn còn đó, sự cố ngừng dịch vụ không làm mất gì ngoài lòng tin và rất nhiều thời gian của người học:"),
        code("sql", `
SELECT count(*) AS committed
FROM lesson_progress
WHERE completed_at >= '2026-10-20 19:40' AND completed_at < '2026-10-20 19:51';
-- committed: 18,400

-- learners whose leaderboard score is behind PostgreSQL after the outage (from the nightly check)
-- behind: 6,912`, "psql"),
        p("Từ đó suy ra ba dữ kiện. **PostgreSQL chưa hề thất bại**: mọi lần ghi tiến độ quan trọng đều thành công. **Response 503 là một lời nói dối**: nó bảo người học rằng tiến độ của họ đã mất trong khi nó đã được lưu. Và **bảng xếp hạng bị bỏ lại phía sau** với 6.912 người học, vì lệnh ZADD sau một lệnh DEL thất bại không bao giờ chạy và không có gì thử lại nó. Redis không làm sập đường tiến độ; chính code đã làm, khi biến hai bước tùy chọn thành bắt buộc ngang với bước duy nhất quan trọng."),

        h2("3. Ý tưởng cốt lõi: dependency bắt buộc và dependency tùy chọn"),
        p("Với mỗi lệnh gọi trên đường đi của một request, hãy hỏi một câu: **nếu dependency này không khả dụng, người dùng nên nhận được gì?** Trên đường tiến độ của CodeDev, các câu trả lời rất rõ:"),
        bullets([
            "**PostgreSQL (kho tiến độ): bắt buộc.** Nó là nguồn dữ liệu gốc. Nếu nó sập, câu trả lời trung thực là một lỗi, và client giữ lần hoàn thành ở phía mình để thử lại. Đừng giả vờ.",
            "**Cache (Redis): tùy chọn.** Bỏ qua một lần invalidation nghĩa là tiến độ được cache của người học có thể cũ cho tới khi TTL của nó (60 giây trên CodeDev) hết hạn. Đó là cái giá, và đó là lý do tiến độ được cache có TTL ngắn. Các lần đọc bị miss hoặc thất bại sẽ đi tới PostgreSQL, sau một giới hạn concurrency để một sự cố ngừng dịch vụ của cache không trở thành sự cố ngừng dịch vụ của database (bài 13).",
            "**Bảng xếp hạng (sorted set của Redis): tùy chọn, và dựng lại được.** Nó là một projection của PostgreSQL. Một lần ghi bị lỡ có thể được thử lại sau; một bảng xếp hạng bị mất có thể được dựng lại (bài 11). Các lần đọc fallback sang một truy vấn PostgreSQL trên các tổng tiến độ, chậm hơn (khoảng 120 ms) nhưng đúng.",
        ]),
        p("**Suy giảm có kiểm soát** (graceful degradation) là làm đúng điều đó trong code: bước bắt buộc quyết định thành công, mỗi bước tùy chọn có chi phí bị chặn và một fallback đã lên kế hoạch, và response nói rõ những phần nào đã bị bỏ qua. Client hiển thị \"Đã lưu. Bảng xếp hạng sẽ sớm được cập nhật\" thay vì một lỗi."),
        callout("warning", "Khi nào không nên suy giảm",
            "Chỉ cho suy giảm những bước mà sản phẩm sống được khi thiếu chúng, và hãy biết cái giá của từng bước. Ghi một chứng chỉ, thu một khoản thanh toán hay ghi nhận một kết quả thi không phải là tùy chọn: âm thầm bỏ qua chúng là mất dữ liệu với status 200. Và đừng thêm những fallback bạn không bao giờ kiểm thử: một fallback sang PostgreSQL chưa từng chạy dưới tải có thể biến một sự cố Redis thành một sự cố database."),

        h2("4. Ba cơ chế, mỗi cơ chế một nhiệm vụ riêng"),
        h3("Một timeout cho từng dependency, lấy từ độ trễ đo được"),
        p("Một timeout chặn chi phí mà một lệnh gọi có thể gây ra. Hãy chọn nó từ độ trễ lúc khỏe mạnh của dependency, không phải từ con số nghe có vẻ rộng rãi: Redis của CodeDev có p99 khoảng 1,2 ms, nên **50 ms** là gấp khoảng bốn mươi lần mức đó, cao hơn hẳn mọi lệnh gọi khỏe mạnh và thấp hơn hẳn budget đọc 300 ms. Mặc định của ioredis (không có command timeout, tối đa 20 lần thử lại) cũng là một lựa chọn, chỉ là một lựa chọn chưa ai xem xét. Hãy nhớ rằng một timeout nghĩa là \"tôi không biết\": một lệnh ZADD chậm vẫn có thể được áp dụng sau khi bên gọi đã bỏ cuộc, nên lần thử lại phải vô hại trong trường hợp đó."),
        h3("Một circuit breaker cho từng dependency"),
        p("Chỉ riêng timeout thì mỗi request vẫn mất 50 ms cho mỗi dependency đã chết, và trong một sự cố ngừng dịch vụ thì đó là mọi request. Một **circuit breaker** ghi nhớ các lần thất bại gần đây và ngừng gọi trong một lúc:"),
        bullets([
            "**Closed** (đóng): các lệnh gọi đi qua. Một lần thành công đặt lại bộ đếm; `failureThreshold` lần thất bại liên tiếp (tính cả timeout) sẽ **mở** nó.",
            "**Open** (mở): các lệnh gọi bị bỏ qua ngay lập tức, tốn 0 ms, trong `openMs`. Điều này cũng ngăn nền tảng dội liên tục vào một Redis đang cố phục hồi.",
            "**Half-open** (nửa mở): sau `openMs`, đúng một lệnh gọi thử được đi qua. Thành công thì đóng breaker; thất bại thì mở nó lại thêm một khoảng `openMs` nữa.",
        ]),
        p("Hãy giữ một breaker **cho từng dependency**, ngay cả khi hai dependency dùng chung một server: nếu sorted set của bảng xếp hạng chậm vì một key khổng lồ, một breaker \"Redis\" duy nhất sẽ chặn luôn cả các lần invalidation cache vẫn đang hoạt động."),
        h3("Một hàng đợi thử lại lưu ai, không lưu cái gì"),
        p("Một lần ghi bảng xếp hạng đã thất bại phải được thực hiện sau. Hàng đợi hiển nhiên nhất sẽ lưu lần ghi thất bại, `{ userId, total }`, rồi phát lại nó. Cách đó sai một cách tinh vi: một lần phát lại bị trễ là một lần ghi **bị đảo thứ tự**. Nếu người học hoàn thành một bài học khác sau khi Redis phục hồi, lần ghi trực tiếp đặt 150 và lần phát lại sau đó đặt con số cũ 120. Hãy lưu **user id** và đọc tổng hiện tại từ PostgreSQL khi drain (xả hết): dù có chuyện gì xảy ra ở giữa, lần drain cũng ghi sự thật. Hãy drain qua cùng breaker đó, theo từng lô nhỏ, để một Redis đang phục hồi không bị dội hàng nghìn lần ghi trong cùng một mili giây."),

        challenge("chal_quiz_sdc_331"),

        h2("5. Ví dụ minh họa: handler sau khi sửa"),
        code("typescript", `
// progress.service.ts - after
async completeLesson(userId: string, lessonId: string, points: number): Promise<ProgressResponse> {
  const total = await this.progress.complete(userId, lessonId, points);    // required: errors propagate
  const skipped: string[] = [];

  if (!(await this.redisCall("cache", () => this.redis.del(\`progress:\${userId}\`)))) skipped.push("cache");

  const ok = await this.redisCall("leaderboard", () => this.redis.zadd("leaderboard", total, userId));
  if (ok) this.retry.remove(userId);
  else { skipped.push("leaderboard"); this.retry.add(userId); }          // a user id, not a score

  return { total, degraded: skipped.length > 0, skipped };
}

// every Redis call: breaker first, then a 50 ms timeout, then report the outcome to the breaker
private async redisCall(name: "cache" | "leaderboard", op: () => Promise<unknown>): Promise<boolean> {
  const breaker = this.breakers[name];
  if (!breaker.allow()) return false;                                     // open: skip, 0 ms
  try {
    await withTimeout(op(), 50);
    breaker.success();
    return true;
  } catch {
    breaker.failure();                                                    // error or timeout
    return false;
  }
}`, "progress.service.ts"),
        p("Response giờ đã trung thực và nhanh. Trong khoảng thời gian xảy ra sự cố, một request sẽ tốn 14 ms (PostgreSQL) cộng tối đa 50 ms cho mỗi lệnh gọi Redis cho tới khi các breaker mở, sau đó là 14 ms, và trả về `200 { total, degraded: true, skipped: [\"cache\", \"leaderboard\"] }`. Web client hiển thị trạng thái đã lưu và một ghi chú nhỏ \"bảng xếp hạng đang cập nhật\"; trang bảng xếp hạng, đọc từ PostgreSQL, hiển thị một banner \"thứ hạng trực tiếp đang bị trễ\" thay vì một lỗi 500."),
        p("Hàng đợi thử lại trong ví dụ này nằm trong bộ nhớ và bị mất khi deploy. Điều đó chỉ chấp nhận được vì bảng xếp hạng là một projection: việc đối soát và dựng lại ở bài 11 sẽ sửa bất cứ thứ gì một hàng đợi bị mất đã bỏ sót. Nếu projection không dựng lại được, lần ghi bị hoãn sẽ phải nằm trong PostgreSQL, trong cùng transaction với hàng tiến độ (outbox ở bài 10)."),

        h2("6. Tự tay xây dựng"),
        p("Hãy hiện thực breaker và service trên các fake trong bộ nhớ với những sự cố ngừng dịch vụ đã lên kịch bản: Redis sập (thất bại nhanh), Redis chậm (trả lời sau timeout, và vẫn có thể áp dụng lần ghi), còn PostgreSQL luôn hoạt động. Runner phát lại các lần cập nhật tiến độ và các lần đọc bảng xếp hạng, kích hoạt timer drain, và in ra mọi kết quả request, các lần chuyển trạng thái của breaker và hàng đợi thử lại."),
        challenge("chal_coding_sdc_332"),

        h2("7. Cách kiểm chứng"),
        numbered([
            "**Chèn đúng loại lỗi mà bạn đang thiết kế để đối phó.** Trên staging, đặt Toxiproxy giữa API và Redis rồi thêm một toxic độ trễ 3.000 ms (chậm), sau đó cắt kết nối (sập). Để kiểm tra nhanh trên máy, `redis-cli CLIENT PAUSE 5000` giữ mọi client của một Redis development trong 5 giây (`DEBUG SLEEP 5` làm điều tương tự, nhưng Redis 7 trở lên chặn DEBUG trừ khi `enable-debug-command` được đặt).",
            "**Assert trên kết cục, không phải trên việc không có lỗi**: POST /progress trả về 200 với `degraded: true`, p95 của nó giữ dưới 300 ms sau khi các breaker mở, và số hàng tiến độ mới bằng số response 200.",
            "**Theo dõi breaker và hàng đợi**: xuất trạng thái breaker theo từng dependency và độ dài hàng đợi thử lại dưới dạng metric (khóa Observability with OpenTelemetry trình bày cách đặt tên và label). Trong bài kiểm thử, hàng đợi phình ra; sau khi gỡ toxic, breaker chuyển sang half-open, rồi closed, và hàng đợi drain về không.",
            "**Đối soát projection**: so sánh bảng xếp hạng với các tổng trong PostgreSQL cho mọi người học bị đụng tới trong bài kiểm thử. Không có khác biệt nào sau khi drain là bằng chứng rằng hàng đợi thử lại đã ghi các tổng hiện tại.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Bước tùy chọn lại throw.** Một exception từ một lệnh gọi cache lên tới global error filter và làm thất bại một request mà công việc thật của nó đã thành công. Cách nhận ra: response 5xx cho những request có hàng tồn tại trong PostgreSQL.",
            "**Dùng mặc định của client làm timeout.** Timeout mặc định dài nhiều giây và các lần thử lại bên trong Redis client. Cách nhận ra: các trace trong đó một span Redis duy nhất kéo dài hàng nghìn mili giây.",
            "**Timeout mà không có breaker.** Mọi request trả đủ cả timeout trong suốt sự cố ngừng dịch vụ. Cách nhận ra: độ trễ request nhảy lên đúng bằng timeout và nằm ở đó cho tới khi dependency phục hồi.",
            "**Thử lại lần ghi đã lưu thay vì trạng thái hiện tại.** Các lần phát lại muộn ghi đè lên điểm số mới hơn. Cách nhận ra: điểm trên bảng xếp hạng thấp hơn tổng trong PostgreSQL ngay sau khi một sự cố ngừng dịch vụ kết thúc.",
            "**Che giấu tình trạng suy giảm.** Trả về 200 với dữ liệu cũ hoặc thiếu mà không có cờ nào. Cách nhận ra: người dùng báo thứ hạng sai trong khi mọi dashboard đều xanh; hãy thêm cờ degraded và một metric cho nó.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Hãy quyết định cho từng dependency xem nó là bắt buộc hay tùy chọn; chỉ dependency bắt buộc (PostgreSQL với tiến độ) quyết định thành công, và response nói rõ những gì đã bị bỏ qua.",
            "Chặn chi phí của mọi lệnh gọi tùy chọn bằng một timeout lấy từ độ trễ đo được (50 ms cho Redis), và ngừng trả giá cho nó bằng một circuit breaker cho từng dependency: closed, open, một lệnh gọi thử ở half-open.",
            "Hoãn các lần ghi bảng xếp hạng bị lỡ vào một hàng đợi thử lại gồm các user id, được drain qua breaker với các tổng hiện tại, phục vụ các lần đọc từ PostgreSQL trong lúc đó, và kiểm chứng bằng việc chèn lỗi cùng một lần đối soát với nguồn dữ liệu gốc.",
        ]),

        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Hãy thêm một giới hạn concurrency cho fallback PostgreSQL của getLeaderboard (ví dụ tối đa 20 truy vấn fallback cùng lúc; vượt quá thì trả lời từ một snapshot 30 giây) rồi phát lại ca kiểm thử lớn với cache và bảng xếp hạng sập trong suốt lần chạy. Sau đó viết mục runbook: cảnh báo nào kích hoạt, kỹ sư trực (on-call) kiểm tra những gì, và họ xác nhận hàng đợi đã drain xong bằng cách nào."),
    ],
});
