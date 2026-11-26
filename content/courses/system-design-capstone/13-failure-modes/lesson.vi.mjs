// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Failure mode & điểm lỗi duy nhất",
    description:
        "Một trình render PDF bị treo trong service chứng chỉ đã chặn mọi người học lưu tiến độ suốt 26 phút. Bạn sẽ học cách đi qua thiết kế của CodeDev từng thành phần một (PostgreSQL, Redis, hàng đợi bài nộp, các worker chấm bài, service chứng chỉ và nhà cung cấp thanh toán), hỏi xem mỗi thành phần hỏng thế nào, ai nhận ra và thiệt hại lan xa tới đâu, tìm ra những điểm lỗi duy nhất mà bạn đang có và quyết định chấp nhận cái nào, cho mọi lệnh gọi từ xa một timeout nằm trong một deadline của request cùng một budget thử lại, và biến tất cả thành một bảng failure mode trong đó mỗi hàng nói rõ nó đã được kiểm chứng thế nào.",

    scenario: {
        role: "Kỹ sư backend chuẩn bị buổi review mức sẵn sàng cho production của CodeDev",
        problem:
            "Chủ nhật lúc 21:04, trình render PDF bên trong service chứng chỉ ngừng trả lời: một lần tải font mà nó thực hiện ở mỗi lần render bị treo. API cấp chứng chỉ ngay trong request: POST /lessons/:id/complete lưu tiến độ, cập nhật bảng xếp hạng rồi gọi service chứng chỉ qua HTTP mà không có timeout riêng. Những người học vừa hoàn thành một khóa học phải chờ cho tới khi load balancer bỏ cuộc sau 30 giây. Trong vòng bốn phút, mọi instance API đều bị các lần chờ đó giữ hết cả 40 slot request, và từ 21:08 đến 21:34 không ai lưu được tiến độ ở bất kỳ bài học nào, mở được trang khóa học hay nộp được code. Chứng chỉ được cấp vài trăm lần mỗi ngày; tiến độ được lưu hàng chục nghìn lần. Buổi review mức sẵn sàng cho production hôm thứ Tư giờ đòi team một thứ: một bảng failure mode cho mọi thành phần, kèm bằng chứng.",
    },

    content: [
        h2("1. Sự cố: một tính năng có-thì-tốt làm sập phần cốt lõi"),
        p("Đây là request đã khởi đầu mọi chuyện, lấy từ backend tracing (khóa Observability with OpenTelemetry nói về cách các span này được tạo ra):"),
        code("text", `
trace 7f3a91c2  POST /lessons/l_88/complete          30,004 ms   504 (load balancer idle timeout)
  ├─ auth.verifySession                                  1 ms
  ├─ progress.update          PostgreSQL               14 ms
  ├─ leaderboard.zincrby      Redis                     2 ms
  └─ certificate.issue        HTTP POST cert-svc   29,987 ms   (no response, span ended by client abort)`, "trace 7f3a91c2"),
        p("Và đây là tình trạng của các instance API vài phút sau đó:"),
        code("text", `
time    api_inflight (max 40)   waiting_on        GET /courses/:id p95   POST /progress p95   5xx rate
21:03            6              -                       120 ms              95 ms           0.1 %
21:05           23              cert-svc (19)           140 ms             110 ms           0.4 %
21:08           40              cert-svc (37)        30,000 ms          30,000 ms          61 %
21:20           40              cert-svc (38)        30,000 ms          30,000 ms          74 %
21:34           11              -                       130 ms             100 ms           0.2 %   (cert-svc restarted)`, "api dashboard, Sunday"),
        p("Hãy đọc hai cột cuối. `GET /courses/:id` không bao giờ gọi service chứng chỉ, vậy mà nó cũng timeout. Nó không cần service chứng chỉ: nó cần một slot request trống, và mọi slot đều bị giữ bởi những request đang chờ một dependency không có timeout. Lỗi của một thành phần nhỏ đã lan qua một tài nguyên dùng chung tới mọi tính năng. Mức lan đó là **phạm vi ảnh hưởng** (blast radius), và đó là thứ bài học này dạy bạn dự đoán trước khi production làm việc đó thay bạn."),

        h2("2. Đọc bằng chứng: ba câu hỏi cho mỗi thành phần"),
        p("Phân tích failure mode là một lượt đi qua thiết kế, từng thành phần một, hỏi cùng ba câu hỏi:"),
        numbered([
            "**Nó hỏng thế nào?** Không chỉ là \"sập\". Chậm, treo, trả về lỗi, trả về dữ liệu sai hoặc cũ, mất các lần ghi gần đây, bị đầy, hoặc chỉ trả lời một số request. Chậm và treo là những kiểu nguy hiểm, vì không có gì thất bại đủ nhanh để kích hoạt một fallback.",
            "**Ai nhận ra, và nhanh đến mức nào?** Metric hay cảnh báo nào dịch chuyển (tỷ lệ lỗi, độ trễ, tuổi của job cũ nhất, một con số đối soát), hay người học nhận ra trước?",
            "**Nó lan xa tới đâu?** Hành trình người dùng nào hỏng, hành trình nào vẫn hoạt động, và lỗi đi qua tài nguyên dùng chung nào (các slot request, một connection pool, một thread pool, một node Redis, một hàng đợi).",
        ]),
        p("Với sự cố chứng chỉ, các câu trả lời là: nó **bị treo** (không sập, nên không có lỗi kết nối và không có fallback); tín hiệu đầu tiên là số request đang bay (in flight) của API lúc 21:05, vốn không có cảnh báo nào; và nó lan qua các slot request của API tới mọi route. Mỗi câu trả lời chỉ tới một bản sửa: một timeout biến một lần treo thành một lỗi nhanh, một cảnh báo trên số request đang bay và trên tuổi của job chứng chỉ phát hiện nó sớm hơn, và đưa lệnh gọi ra khỏi đường request cắt đứt con đường mà nó lan qua."),
        callout("info", "Xếp hạng các hành trình trước các thành phần",
            "Hãy viết ra các hành trình người dùng và xếp hạng chúng trước. Với CodeDev: (1) mở một bài học và lưu tiến độ, (2) nộp code và được chấp nhận (p95 2 giây), (3) xem kết quả chấm, rồi (4) bảng xếp hạng, (5) chứng chỉ, (6) mua một khóa học, (7) email. Lỗi ở một thành phần nghiêm trọng tương ứng với hành trình xếp hạng cao nhất mà nó có thể làm hỏng. Service chứng chỉ phục vụ hành trình 5 và đã làm hỏng hành trình 1: sự lệch nhau đó chính là phát hiện."),

        h2("3. Đi qua các thành phần"),
        p("Kiến trúc từ bài 3: API (NestJS), service tiến độ, PostgreSQL là nguồn dữ liệu gốc, Redis làm cache và cho projection bảng xếp hạng (một sorted set có thể dựng lại), hàng đợi bài nộp với các worker chấm bài, service chứng chỉ, và một nhà cung cấp thanh toán bên ngoài. Các giả định về quy mô dùng bên dưới: 20.000 người học hoạt động mỗi ngày, mức đỉnh 340 bài nộp/giây vào ngày thi, p95 300 ms cho các lần đọc và 2 giây cho việc chấp nhận bài nộp, 1 đến 8 giây cho mỗi job chấm bài."),
        h3("PostgreSQL"),
        bullets([
            "**Mất primary** (crash, sự cố ngừng dịch vụ của một zone): mọi lần ghi dừng lại - tiến độ, bài nộp, giao dịch mua - cho tới khi một standby được đưa lên làm primary. Với một standby được quản lý và failover tự động, việc này thường mất một đến hai phút; đừng tin con số đó, hãy đo nó trong một buổi diễn tập failover. Các lần đọc phục vụ từ cache vẫn hoạt động nếu cơ chế suy giảm của bài 9 đã có sẵn.",
            "**Chậm** (một plan tồi, một lock bị một migration giữ, một báo cáo chạy lâu): kiểu nguy hiểm. Các request chờ connection pool, pool đầy, và mọi route cần database xếp hàng phía sau nó. Giảm thiểu bằng `statement_timeout` theo từng role, một pool nhỏ riêng cho báo cáo và admin, và một timeout chờ pool để một request thất bại trong vài mili giây thay vì chờ một kết nối.",
            "**Mất dữ liệu** (migration lỗi, một bug ghi đè các hàng): các replica sao chép luôn thiệt hại. Chỉ các bản backup có point-in-time recovery mới giúp được, và chỉ khi một lần khôi phục đã được kiểm thử.",
        ]),
        h3("Redis: cache và bảng xếp hạng"),
        bullets([
            "**Sập hoặc chậm**: sự cố của bài 12. Nếu API chờ Redis với một timeout dài hoặc coi lỗi cache là lỗi request, cache trở thành một dependency cứng. Với timeout 50 ms và một fallback sang PostgreSQL (sau một giới hạn, để database không bị ngập), phạm vi ảnh hưởng thu lại thành \"các lần đọc chậm hơn một chút\".",
            "**Failover làm mất các lần ghi gần đây**: replication của Redis là bất đồng bộ, nên một replica được đưa lên làm primary có thể thiếu những lần ghi cuối cùng mà primary đã xác nhận. Với cache thì điều đó vô hại. Với bảng xếp hạng thì nó nghĩa là điểm số âm thầm biến mất, đó là lý do bảng xếp hạng là một projection được dựng lại từ PostgreSQL (bài 11) và được đối chiếu với nó, chứ không phải một nguồn dữ liệu gốc.",
            "**Node dùng chung**: cache và bảng xếp hạng trên cùng một Redis nghĩa là một đợt tăng vọt bộ nhớ hay một chính sách eviction ảnh hưởng tới cả hai. Các instance riêng, hoặc ít nhất các chính sách bộ nhớ riêng, cho mỗi bên một phạm vi ảnh hưởng riêng.",
        ]),
        h3("Hàng đợi bài nộp và các worker chấm bài"),
        bullets([
            "**Hàng đợi không khả dụng**: bài nộp mới không thể được bàn giao cho các trình chấm bài. Nếu API ghi bài nộp và một hàng outbox trong một transaction PostgreSQL (bài 10), nó vẫn có thể chấp nhận bài nộp trong vòng 2 giây và một relay sẽ publish nó khi hàng đợi hoạt động trở lại. Không có điều đó thì một sự cố ngừng dịch vụ của hàng đợi là một sự cố ngừng dịch vụ của việc nộp bài.",
            "**Worker chậm, crash hoặc quá ít**: kết quả chấm đến muộn; tuổi của job cũ nhất tăng dần (khóa Background Jobs & Messaging). Một worker chết giữa chừng job được lease hoặc visibility timeout lo, và thời hạn đó phải dài hơn job chậm nhất: các trình chấm bài mất tới 8 giây và sandbox giết một lần chạy ở giây thứ 10, nên một lease 30 giây còn chừa chỗ. Một lease ngắn hơn một job sẽ trao cùng một bài nộp cho hai worker.",
            "**Input độc (poison input)**: một bài nộp lần nào cũng làm trình chấm bài crash. Không có số lần thử tối đa thì nó quay vòng mãi mãi và mỗi lần lại chiếm một slot; có thì nó rơi vào dead-letter queue và có người được báo.",
            "**Tồn đọng (backlog)**: vào ngày thi, lượt đến có thể vượt năng lực chấm bài trong nhiều phút. Hàng đợi có giới hạn và backpressure từ bài 8 giữ cho việc chấp nhận trung thực thay vì để lượng tồn đọng phình ra không giới hạn.",
        ]),
        h3("Service chứng chỉ"),
        bullets([
            "**Chậm hoặc treo**: chính là sự cố. Cấp chứng chỉ không thuộc về việc lưu tiến độ, nên nó không nên chạy bên trong request đó. Lần cập nhật tiến độ publish một event `CourseCompleted`; một job chứng chỉ consume nó với timeout và các lần thử lại của riêng mình. Khi đó một trình render bị treo chỉ làm chậm chứng chỉ và không gì khác, và cảnh báo về tuổi của job sẽ báo cho bạn.",
            "**Cấp hai lần**: một job được thử lại không được gửi hai email hay tạo hai PDF; job đặt key cho các side effect của nó theo `(userId, courseId)`.",
        ]),
        h3("Nhà cung cấp thanh toán bên thứ ba"),
        bullets([
            "**Sự cố ngừng dịch vụ hoặc response chậm**: bạn không sửa được nó, chỉ khoanh vùng được. Thanh toán nên là hành trình duy nhất gọi nhà cung cấp; các trang khóa học, tiến độ và bài nộp đọc quyền truy cập của người học từ PostgreSQL.",
            "**Kết quả không rõ**: một timeout ở lệnh \"tạo thanh toán\" nghĩa là bạn không biết người học đã bị trừ tiền hay chưa. Hãy gửi một idempotency key mà nhà cung cấp hỗ trợ, thử lại nhiều nhất một lần với key đó, và xác nhận qua webhook của nhà cung cấp hoặc bằng cách truy vấn khoản thanh toán, không bao giờ bằng cách phỏng đoán.",
            "**Webhook đến muộn hoặc bị mất**: hãy cấp quyền truy cập khi khoản thanh toán đã xác nhận được ghi lại, và chạy một lần đối soát định kỳ với API của nhà cung cấp để một webhook bị mất trở thành một lần chậm trễ, chứ không phải một người học đã trả tiền mà không có quyền truy cập.",
        ]),

        h2("4. Điểm lỗi duy nhất: tìm ra chúng, rồi quyết định"),
        p("Một điểm lỗi duy nhất (single point of failure, SPOF) là một bộ phận mà chỉ riêng lỗi của nó đã chặn đứng một hành trình quan trọng. Cách nhanh nhất để tìm ra chúng là liệt kê mọi thứ chỉ có đúng một, kể cả những thứ không phải server:"),
        code("text", `
exactly one of ...                         breaks journeys      decision
PostgreSQL primary                          1, 2, 3, 6           accept: managed standby, auto failover, RTO 2 min (drilled quarterly)
Redis node (cache + leaderboard)            4 (and 1-2 before    split into two instances; API degrades without either (lesson 9)
                                            lesson 12's fix)
region                                      all                  accept: single region, multi-zone (cost, lesson 14)
payment provider                            6                    accept: contract + reconciliation; no other journey depends on it
cron host running reconciliation jobs       6 (slowly)           move to the scheduled-job runner with 2 replicas + a lock
certificate signing key, one secret store   5                    accept; documented restore from the backup vault
the one engineer who knows the grader       3 (during incidents) runbook + second on-call trained by a game day
sandbox`, "spof-list.txt"),
        p("Không phải SPOF nào cũng nên bị loại bỏ. Loại bỏ một SPOF tốn tiền và thêm độ phức tạp: một region thứ hai làm hạ tầng tăng gần gấp đôi và biến mọi lần ghi thành một câu hỏi về tính nhất quán (bài 14 tính giá cho nó). Điều một buổi review cần là mọi SPOF đều **được biết đến**, tác động của nó được xếp hạng theo hành trình, và việc chấp nhận nó là một quyết định thành văn kèm một thời gian phục hồi mà ai đó đã đo."),
        callout("warning", "Một replica không tự động là dự phòng",
            "Một standby chưa từng được đưa lên làm primary, một replica mà không ai theo dõi độ trễ replication, hay một instance thứ hai dùng chung disk, zone, file config hoặc pipeline deploy với instance thứ nhất chỉ còn cách việc trở lại thành một SPOF đúng một lỗi. Dự phòng chỉ được tính sau khi bạn đã cố ý failover sang nó."),

        h2("5. Timeout nằm trong một deadline, thử lại nằm trong một budget"),
        p("Gần như mọi lỗi dây chuyền (cascading failure) đều có cùng hình dạng với sự cố chứng chỉ: một dependency chậm, các bên gọi chờ quá lâu, và các lần thử lại thêm tải vào đúng thời điểm tồi tệ nhất. Chương \"Addressing Cascading Failures\" của Google SRE book (trong phần nguồn tham khảo của khóa học này) mô tả nó chi tiết. Hai quy tắc khoanh vùng được nó."),
        h3("Quy tắc 1: mọi lệnh gọi từ xa đều có timeout, và tất cả nằm gọn trong một deadline của request"),
        p("Hãy bắt đầu từ mục tiêu, không phải từ mặc định của từng client. Việc chấp nhận bài nộp có mục tiêu p95 là 2 giây; hãy cho handler một deadline 1.500 ms và để phần còn lại cho mạng và load balancer. Mỗi lệnh gọi nhận giá trị nhỏ hơn giữa giới hạn riêng của nó và phần request còn lại:"),
        code("typescript", `
// api/lib/deadline.ts
export class Deadline {
    private constructor(private readonly endsAt: number, private readonly now: () => number) {}

    static in(ms: number, now: () => number = Date.now): Deadline {
        return new Deadline(now() + ms, now);
    }

    remaining(): number {
        return Math.max(0, this.endsAt - this.now());
    }

    // the call's own limit, but never more than the request has left (minus time to answer)
    timeoutFor(callLimitMs: number, reserveMs = 50): number {
        return Math.max(0, Math.min(callLimitMs, this.remaining() - reserveMs));
    }
}`, "api/lib/deadline.ts"),
        p("Giới hạn cho từng lệnh gọi lấy từ độ trễ đo được: vài lần p99 lúc khỏe của dependency, không phải ngày tồi tệ nhất của nó. Các điểm khởi đầu điển hình cho CodeDev: Redis 50 ms, một câu lệnh PostgreSQL 300 ms trên đường request, enqueue 200 ms, nhà cung cấp thanh toán vài giây và chỉ ở bước thanh toán. Một timeout chỉ tồn tại dưới dạng mặc định của client (30 giây, hoặc không có gì cả) chính là bug ở mục 1."),
        h3("Quy tắc 2: các lần thử lại bị chặn trần theo từng request và từng dependency"),
        p("Một timeout cho mỗi lần thử không phải là một deadline cho mỗi request. Ba lần thử lại của một lệnh gọi 2 giây có thể giữ request 8 giây cộng thêm backoff. Và các lần thử lại nhân lên qua các tầng: nếu trình duyệt, API và client thanh toán mỗi bên thực hiện tối đa 3 lần thử, một cú click có thể thành 27 lệnh gọi tới một nhà cung cấp vốn đã chật vật. Hãy thử lại ở một tầng, dừng khi deadline đã cạn, và cho mỗi dependency một **budget thử lại** (retry budget): các lần thử lại chỉ được thêm một phần nhỏ vào traffic của nó (chương \"Handling Overload\" của SRE book dùng 10%), nhờ đó một dependency đang thất bại với mọi người nhận ít lần thử lại hơn, không phải nhiều hơn."),
        code("typescript", `
// api/lib/retryBudget.ts - retries may add at most \`ratio\` to a dependency's calls in the current window
export class RetryBudget {
    private calls = 0;
    private retries = 0;

    constructor(private readonly ratio = 0.1, private readonly minRetries = 10) {}

    onCall(): void { this.calls++; }
    onRetry(): void { this.retries++; }
    canRetry(): boolean { return this.retries < Math.max(this.minRetries, this.calls * this.ratio); }
    resetWindow(): void { this.calls = 0; this.retries = 0; }       // every 10 s, from a timer
}

// api/payments/checkout.ts - the one route that talks to the provider
const providerBudget = new RetryBudget();

export async function createPayment(order: Order, deadline: Deadline): Promise<ProviderPayment> {
    const idempotencyKey = \`order-\${order.id}\`;                   // same key on every attempt
    for (let attempt = 1; ; attempt++) {
        const timeoutMs = deadline.timeoutFor(4_000);
        if (timeoutMs === 0) throw new DeadlineExceeded("payment.create");
        providerBudget.onCall();
        try {
            return await provider.createPayment(order, { idempotencyKey, timeoutMs });
        } catch (error) {
            const retry = attempt < 2 && isRetryable(error) && providerBudget.canRetry();
            if (!retry) throw error;                                // checkout shows "try again" - nothing else is affected
            providerBudget.onRetry();
        }
    }
}`, "api/payments/checkout.ts"),
        p("Còn bản thân bản sửa cho chứng chỉ không phải là một timeout tốt hơn: nó là đưa lệnh gọi ra khỏi đường request."),
        code("typescript", `
// progress/completeLesson.ts - after the fix
await db.transaction(async (tx) => {
    const done = await progress.markComplete(tx, userId, lessonId);              // lesson 4
    if (done.courseCompleted) {
        await outbox.add(tx, { type: "CourseCompleted", key: \`\${userId}:\${courseId}\`, userId, courseId });
    }
});
// the certificate worker consumes CourseCompleted with a 10 s render timeout, retries with backoff,
// and an alert on the age of its oldest job; the request above never waits for it`, "progress/completeLesson.ts"),

        challenge("chal_quiz_sdc_511"),

        h2("6. Bảng failure mode"),
        p("Hãy gom lượt đi qua vào một bảng. Mỗi thành phần và failure mode một hàng, và mọi cột đều được điền. Cột cuối cùng là thứ biến bảng từ một danh sách hy vọng thành bằng chứng:"),
        code("text", `
component / failure        detection                     blast radius (journeys)      mitigation                                verified by
-------------------------  ----------------------------  ---------------------------  ----------------------------------------  -----------------------------------------
PostgreSQL primary lost    write errors, failover event  1,2,3,6 for failover time    managed standby, auto failover, idem-     staging drill 2026-10-12: 74 s write gap,
                                                                                      potent writes retried once after it       0 lost submissions
PostgreSQL slow            pool wait p95, statement      all DB routes               statement_timeout 300 ms, report pool,    load test with a 5 s lock held: API p95
                           timeouts                                                   pool wait timeout 100 ms                  410 ms, errors only on locked rows
Redis down / slow          cache error rate              none (reads slower)          50 ms timeout, fallback to PG behind a    game day: Redis stopped 10 min, progress
                                                                                      limit (lessons 9, 12)                     p95 180 ms, 0 errors; then packets
                                                                                                                                dropped 10 min (lesson 12 chaos run)
Leaderboard data lost      rank count != PG count        4 (stale until rebuilt)      rebuild projection from PG (lesson 11)    rebuild drill: 200k learners in 3 min 10 s
Queue unavailable          enqueue errors, outbox lag    3 delayed; 2 still accepted  outbox in the submission transaction      broker paused 5 min: 0 lost, relay caught
                                                                                                                                up in 40 s
Grader worker dies         lease expiry, job age         3 delayed                    30 s lease (> 10 s sandbox kill), idem-   kill -9 during job: regraded once, one
                                                                                      potent result write, max 5 attempts, DLQ  result row
Certificate svc hung       certificate job age > 15 min  5 delayed                    async job, 10 s render timeout, backoff   renderer paused 20 min: progress p95
                                                                                                                                unchanged, certificates caught up
Payment provider down      checkout error rate,          6                            4 s timeout, 1 retry with idempotency     provider sandbox returning 503: checkout
                           webhook lag                                                key, webhook + reconciliation             fails, course pages unaffected`, "docs/failure-modes.txt"),
        bullets([
            "**Cột phát hiện (detection) nêu tên một tín hiệu, không phải \"monitoring\".** Nếu bạn không chỉ ra được metric và cảnh báo, thì lỗi được phát hiện bởi người học.",
            "**Cột phạm vi ảnh hưởng (blast radius) nêu tên các hành trình**, và tài nguyên dùng chung mà lỗi đi qua khi nó rộng hơn chính thành phần đó.",
            "**Cột \"verified by\" (được kiểm chứng bằng)** là một buổi diễn tập, một bài kiểm thử tải, một game day hoặc một bài kiểm thử tự động kèm ngày và kết quả của nó. Một hàng có cột cuối để trống là một rủi ro còn mở và nên được liệt kê đúng như vậy.",
        ]),

        h2("7. Cách kiểm chứng"),
        bullets([
            "**Chèn lỗi trong các bài kiểm thử.** Cho mỗi client một fake có thể treo, thất bại hoặc trả lời chậm, như các thử thách trong khóa học này làm với các thành phần trong bộ nhớ và đồng hồ giả, rồi assert rằng request thất bại trong deadline của nó và các route không liên quan vẫn trả lời.",
            "**Game day trên staging.** Dừng Redis, tạm dừng trình render chứng chỉ, đưa standby của PostgreSQL lên làm primary, chặn sandbox thanh toán. Với mỗi trường hợp, hãy theo dõi dashboard của các hành trình lẽ ra phải tiếp tục hoạt động, và bấm giờ việc phát hiện lẫn phục hồi.",
            "**Chèn độ trễ, không chỉ tắt hẳn.** Một proxy thêm 5 giây độ trễ vào một dependency (ví dụ Toxiproxy) tái hiện trường hợp treo, chính là trường hợp gây lỗi dây chuyền. Tắt hẳn một dependency chỉ kiểm thử trường hợp dễ: kết nối bị từ chối, thất bại nhanh.",
            "**Kiểm tra rằng các timeout có tồn tại.** Tìm trong code mọi client HTTP, database và Redis và xác nhận mỗi cái có một timeout tường minh gắn với deadline; một client được tạo với giá trị mặc định là một phát hiện.",
            "**Trace trong một buổi diễn tập.** Một span kết thúc tại deadline với một `DeadlineExceeded` rõ ràng là bằng chứng rằng quy tắc 1 hoạt động; một span kéo dài tới mốc 30 giây của load balancer là bằng chứng rằng nó không hoạt động.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Chỉ phân tích trường hợp \"sập\".** Cách nhận ra: bảng có các hàng cho crash nhưng không có hàng nào cho chậm, treo hay dữ liệu cũ, và sự cố gần nhất lại là một lần treo.",
            "**Coi timeout cho mỗi lần thử là một deadline.** Cách nhận ra: một trace cho thấy cùng một lệnh gọi ba hoặc bốn lần liên tiếp, và tổng thời gian của request là một bội số của timeout ở client.",
            "**Thử lại ở mọi tầng.** Cách nhận ra: trong một sự cố ngừng dịch vụ của dependency, tốc độ request tới nó tăng lên chứ không giảm, và các bộ đếm thử lại của API tăng cùng tỷ lệ lỗi của nó.",
            "**Một pool dùng chung cho mọi thứ.** Cách nhận ra: một dependency chậm làm tăng độ trễ trên những route không bao giờ gọi nó, như `GET /courses/:id` lúc 21:08. Hãy cho các hành trình quan trọng slot hoặc pool riêng (bulkhead).",
            "**Dự phòng chưa từng được vận hành thử.** Cách nhận ra: không ai nói được standby được đưa lên làm primary lần cuối khi nào hay lần failover mất bao lâu.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Hãy đi qua mọi thành phần với ba câu hỏi - nó hỏng thế nào (kể cả chậm, treo và dữ liệu cũ), ai nhận ra, và nó lan xa tới đâu - và xếp hạng thiệt hại theo hành trình người dùng, không theo thành phần.",
            "Hãy liệt kê những thứ chỉ có đúng một; loại bỏ những điểm lỗi duy nhất làm hỏng các hành trình hàng đầu khi việc đó rẻ, và chấp nhận phần còn lại như những quyết định thành văn kèm một thời gian phục hồi đo được.",
            "Hãy đặt timeout của mọi lệnh gọi từ xa gọn trong một deadline của request, chặn trần các lần thử lại theo từng request và từng dependency, giữ công việc không thiết yếu ngoài đường request, và ghi lại trong một bảng failure mode cách mỗi hàng đã được kiểm chứng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Google SRE book: Addressing Cascading Failures, và Handling Overload (budget thử lại, lan truyền deadline) - sre.google/sre-book",
            "AWS Builders' Library: Using load shedding to avoid overload - aws.amazon.com/builders-library",
            "Tài liệu Redis: replication (mặc định là bất đồng bộ) - redis.io/docs",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Hãy viết bảng failure mode cho bản thiết kế CodeDev của riêng bạn, mỗi thành phần và failure mode một hàng, với sáu cột ở trên. Sau đó chọn hai hàng có phạm vi ảnh hưởng rộng nhất, chạy chúng như một game day trên môi trường staging hoặc local (dừng một container, thêm độ trễ bằng một proxy), và điền vào cột \"verified by\" những gì bạn đo được."),
    ],
});
