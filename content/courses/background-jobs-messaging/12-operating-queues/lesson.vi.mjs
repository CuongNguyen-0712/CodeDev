// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Vận hành hàng đợi: cảnh báo, runbook & backpressure",
    description:
        "Trong một tuần, hàng đợi email bị kẹt ba giờ mà không ai bị gọi dậy, một lần deploy giết các job chứng chỉ giữa chừng, và một thay đổi payload đẩy 214 job vào dead-letter queue. Bạn sẽ học cách cảnh báo theo tuổi của message cũ nhất và theo mức tăng của dead-letter queue thay vì theo độ sâu, cách viết một runbook mà kỹ sư trực có thể làm theo lúc 02:00, cách đẩy ngược áp lực về producer khi một hàng đợi bị tụt lại quá xa, cách tắt worker mà không mất hay lặp lại việc, và cách thay đổi payload của job một cách an toàn khi code cũ và code mới chạy song song.",

    scenario: {
        role: "Lập trình viên backend, chủ sở hữu nền tảng worker của CodeDev",
        problem:
            "Buổi review vận hành hằng tuần có ba mục, tất cả đều về hàng đợi. Tối thứ Năm, thông tin xác thực SMTP của worker email hết hạn lúc 01:10 và không ai nhận ra cho tới khi một người học viết cho bộ phận hỗ trợ lúc 08:30 rằng email đặt lại mật khẩu của cô ấy chưa bao giờ tới; cảnh báo hàng đợi duy nhất, theo độ sâu trên 1.000, chưa bao giờ kích hoạt. Sáng thứ Sáu, một lần rolling deploy khởi động lại các worker chứng chỉ, và một số người học nhận email chứng chỉ hai lần. Một giờ sau, bản release tiếp theo đổi tên một trường trong job chứng chỉ, và dead-letter queue đầy lên với những job mà worker cũ không đọc được. Mỗi sự cố có một nguyên nhân kích hoạt khác nhau; cả ba đều là lỗ hổng vận hành, không phải bug trong một job đơn lẻ.",
    },

    content: [
        h2("1. Sự cố: ba lỗ hổng trong một tuần"),
        p("Đặt ba mục cạnh nhau và quy luật trở nên rõ ràng. Worker phần lớn vẫn ổn. Thứ còn thiếu là lớp vận hành bao quanh chúng:"),
        bullets([
            "**Phát hiện.** Một hàng đợi ngừng di chuyển không tạo ra tín hiệu nào, vì cảnh báo duy nhất đếm số job, và một hàng đợi email bị kẹt ban đêm có ít job.",
            "**Vòng đời.** Worker bị dừng theo cách mà bất kỳ tiến trình nào bị dừng, không hề tính tới job đang nằm trong tay nó.",
            "**Hợp đồng.** Một payload job do một phiên bản code ghi lại được một phiên bản khác đọc, và không ai coi nó là một interface.",
        ]),
        p("Bài 10 và 11 đã cho bạn các con số (tuổi, thời gian chờ, thông lượng) và mô hình năng lực xử lý. Bài này biến chúng thành những thứ giữ cho một hàng đợi nhàm chán trên production: cảnh báo, runbook, backpressure, graceful shutdown và payload có phiên bản."),

        h2("2. Đọc bằng chứng"),
        p("Cảnh báo hàng đợi duy nhất, và hàng đợi email trông như thế nào vào tối thứ Năm:"),
        code("yaml", `
# alerts/queues.yaml - before
- alert: QueueBacklog
  expr: queue_depth > 1000
  for: 5m
  labels: { severity: page }`, "alerts/queues.yaml"),
        code("text", `
time    queue   depth  oldest_age  dlq_depth  worker log
01:05   emails      4       2 s        0
01:15   emails     11      5 min       0      535 5.7.8 Authentication credentials invalid  (attempt 1/8)
02:00   emails     18     50 min       0      535 5.7.8 Authentication credentials invalid  (attempt 3/8)
04:20   emails     30   3 h 10 min     6      535 5.7.8 ... attempt 8/8 -> DLQ
08:30   (support ticket: "reset email never arrived")`, "emails queue, Thursday night"),
        p("Mỗi dòng đều cho thấy một hàng đợi đang gặp rắc rối. Độ sâu chưa bao giờ tiến gần 1.000, nên cảnh báo đúng theo định nghĩa của chính nó và vô dụng trong thực tế. Hai cột khác đã kể câu chuyện từ 01:15: tuổi lâu nhất, tăng một phút mỗi phút, và sau đó là dead-letter queue, bắt đầu nhận những job đã dùng hết số lần thử lại (bài 8)."),

        h2("3. Cảnh báo có nghĩa là \"phải có người hành động\""),
        p("Một lần gọi người trực nên kích hoạt khi người dùng đang, hoặc sắp, bị ảnh hưởng, và im lặng trong các trường hợp khác. Với hàng đợi, điều đó nghĩa là hai tín hiệu cho mỗi hàng đợi, mỗi tín hiệu có ngưỡng riêng:"),
        numbered([
            "**Tuổi của message chờ lâu nhất vượt SLO của hàng đợi.** Tín hiệu này bắt được một consumer đã dừng, một dịch vụ phía sau chậm và tình trạng thiếu năng lực xử lý, bất kể độ sâu. SLO là theo từng hàng đợi: 2 phút cho grading, 15 cho emails, 6 giờ cho một bản export hằng đêm.",
            "**Mức tăng của dead-letter queue.** Một message trong DLQ là một job sẽ không chạy lại cho tới khi có người hành động. Hãy cảnh báo theo số message đi vào nó (mức tăng trong một window), không chỉ theo tổng kích thước, để một DLQ đầy lên từ từ được nhận ra ngay ngày đầu thay vì khi nó chạm tới một con số tròn nào đó.",
        ]),
        code("yaml", `
# alerts/queues.yaml - after (Prometheus rules; one SLO per queue from a recording rule)
- alert: QueueTooOld
  expr: queue_oldest_age_seconds > on(queue) queue_age_slo_seconds
  for: 5m
  labels: { severity: page }
  annotations:
    summary: "{{ $labels.queue }}: oldest job is {{ $value | humanizeDuration }} old"
    runbook: "https://wiki.codedev.test/runbooks/queue-too-old"

- alert: DeadLetterGrowing
  expr: increase(queue_dead_lettered_total[15m]) > 0
  labels: { severity: ticket }      # page instead for queues where one lost job matters (payments)
  annotations:
    runbook: "https://wiki.codedev.test/runbooks/dead-letter-growing"`, "alerts/queues.yaml"),
        p("Độ sâu vẫn giữ một chỗ trên dashboard, và trong giới hạn backpressure ở mục 5, nhưng không có chỗ trên pager. Một cảnh báo chỉ dựa trên độ sâu kích hoạt vào mọi đợt cao điểm vô hại buổi tối, mọi người học cách phớt lờ nó, và nó vẫn bỏ sót một hàng đợi nhỏ đã dừng."),
        h3("Khi nào không nên gọi người trực"),
        bullets([
            "**Hàng đợi batch trong khung giờ của chúng.** Một bản export được phép chạy tới 06:00 không nên gọi người trực lúc 01:00 chỉ vì job cũ nhất của nó đã một giờ tuổi. SLO của nó là 6 giờ.",
            "**Các lần thử lại đang hoạt động đúng.** Vài job thử lại sau một trục trặc ngắn của dịch vụ phía sau chính là lý do thử lại tồn tại. Hãy gọi người trực theo tuổi mà chúng gây ra hoặc theo DLQ, không theo từng lần thử thất bại.",
            "**Bất cứ thứ gì không có hành động nào.** Nếu runbook cho một cảnh báo nói \"chờ xem sao\", hãy biến nó thành một ticket hoặc một chú thích trên dashboard thay vì gọi người trực.",
        ]),

        h2("4. Runbook: nửa còn lại của cảnh báo"),
        p("Lúc 02:00, kỹ sư trực có thể chưa bao giờ đụng vào worker email. Mọi cảnh báo đều liên kết tới một runbook trả lời bốn câu hỏi theo thứ tự. Hãy giữ nó đủ ngắn để đọc trên điện thoại:"),
        code("text", `
RUNBOOK  QueueTooOld

What it means
  The oldest waiting job in <queue> is older than its SLO. Users are waiting for that queue's work.

First checks (5 minutes)
  1. Are workers running and taking jobs?    dashboard "Workers": active slots, completed/min
  2. Is a downstream failing?                worker error log grouped by message (SMTP, code runner, DB)
  3. Did something change?                   deploy log and feature flags of the last 2 hours
  4. Is one tenant flooding the queue?       depth by tenant / lane (lesson 11)

Actions
  - Workers down after a deploy: roll back.
  - Downstream failing for every job: fix it or fail over; do not add workers (more failures, same backlog).
  - Capacity short and downstream healthy: raise replicas up to the downstream limit (lesson 11).
  - Bulk tenant flooding: pause the bulk lane or its producer.

Done when
  Oldest age is back under the SLO and DLQ growth is 0. Then redrive any dead-lettered jobs (runbook: dead-letter-growing).`, "runbooks/queue-too-old"),
        p("Runbook được kiểm thử như code: đi qua nó trong một buổi game day trên staging, với một người không phải tác giả, và sửa mọi bước mà họ phải đặt câu hỏi."),

        h2("5. Backpressure: ngừng nhận việc bạn không thể làm kịp"),
        p("Một hàng đợi hấp thụ các đợt tăng ngắn. Nó không tạo ra năng lực xử lý. Nếu producer cứ tiếp tục thêm job trong khi consumer đang ngừng hoặc tụt lại xa, lượng tồn đọng tăng cho tới khi các job trở nên vô dụng vào lúc cuối cùng chúng được chạy (một kết quả chấm bài cho một người học đã rời đi từ một giờ trước) và việc hồi phục mất thêm nhiều giờ so với thời gian ngừng dịch vụ. Backpressure bảo producer chậm lại trong khi hàng đợi đang tụt lại quá xa:"),
        code("typescript", `
// api/routes/regrade.ts - bulk work is refused while its lane is too far behind
const BULK_MAX_AGE_SEC = 900;
const BULK_MAX_DEPTH = 50_000;

app.post("/courses/:id/regrade", async (req, res) => {
    const lag = await queueStats.get("grading-bulk");              // depth and oldest age, cached for 10 s
    if (lag.oldestAgeSec > BULK_MAX_AGE_SEC || lag.depth > BULK_MAX_DEPTH) {
        res.set("Retry-After", "600");
        return res.status(429).json({ error: "queue_busy", message: "Regrades are paused for a few minutes, try again later." });
    }
    const count = await regradeCourse(req.params.id, bulkQueue);
    return res.status(202).json({ queued: count });
});`, "api/routes/regrade.ts"),
        bullets([
            "**Từ chối sớm, trước khi việc được nhận.** Một khi API đã trả lời 202, job là một lời hứa. Từ chối ngay từ cửa với 429 hoặc 503 kèm `Retry-After` giữ cho mọi job đã nhận đều có ý nghĩa.",
            "**Cắt bỏ việc ít quan trọng nhất trước.** Tạm dừng chấm lại, import và backfill từ rất lâu trước khi bạn đụng tới bài nộp của người học. Với việc tương tác, hãy ưu tiên giảm chất lượng dịch vụ (\"việc chấm bài đang bị trễ, chúng tôi sẽ thông báo cho bạn\") hơn là từ chối.",
            "**Giới hạn hàng đợi, nhưng không bao giờ âm thầm bỏ đi.** Một độ sâu tối đa kèm một lỗi rõ ràng là backpressure. Một hàng đợi vứt bỏ các job cũ nhất khi đầy mà không báo cho ai là mất dữ liệu.",
        ]),

        h2("6. Graceful shutdown: hoàn thành hoặc trả lại những gì bạn đang giữ"),
        p("Deploy, autoscale và bảo trì node dừng worker nhiều lần mỗi ngày. Trên Kubernetes, một pod nhận `SIGTERM`, và sau `terminationGracePeriodSeconds` (mặc định 30 giây) nó nhận `SIGKILL`. Một worker thoát ngay ở tín hiệu đầu tiên sẽ bỏ rơi job đang trong tay: broker chỉ phân phối lại nó sau khi visibility timeout hoặc lock hết hạn (bài 5), và mọi side effect nó đã thực hiện sẽ được thực hiện lại ở lần chạy tiếp theo. Một worker tắt êm làm ba việc:"),
        numbered([
            "**Ngừng nhận job mới** ngay khi tín hiệu đến.",
            "**Hoàn thành các job đang xử lý** trong một deadline ngắn hơn khá nhiều so với khoảng ân hạn.",
            "**Trả lại những gì nó không thể hoàn thành**, để một worker khác có thể nhận ngay thay vì sau visibility timeout. Với SQS, đặt visibility timeout của message về 0 (`ChangeMessageVisibility`); với BullMQ, `worker.close()` chờ các job đang chạy hoàn thành, nên hãy giữ job ngắn hơn khoảng ân hạn hoặc chia nhỏ chúng.",
        ]),
        code("typescript", `
// workers/certificates.ts - SQS-style loop with a graceful stop
const stopping = new AbortController();
const inFlight = new Map<string, { message: Message; done: Promise<void> }>();   // by message id

process.on("SIGTERM", () => stopping.abort());                     // 1. stop taking new jobs

async function run(): Promise<void> {
    while (!stopping.signal.aborted) {
        const messages = await sqs.receive({ max: 4, waitSeconds: 10, signal: stopping.signal }).catch(() => []);
        for (const m of messages) {
            const done = handle(m)                                  // idempotent steps (lessons 4 and 9)
                .then(() => sqs.delete(m))
                .catch((error) => log.warn("job failed, the queue will retry it", { id: m.id, error }))
                .finally(() => inFlight.delete(m.id));
            inFlight.set(m.id, { message: m, done });
        }
    }
    // 2. finish what we hold, but stop well before SIGKILL (grace period 30 s)
    const allDone = Promise.all([...inFlight.values()].map((j) => j.done));
    await Promise.race([allDone, new Promise((resolve) => setTimeout(resolve, 20_000))]);
    // 3. release anything still running so it is redelivered now, not in 15 minutes
    await Promise.all([...inFlight.values()].map((j) => sqs.changeVisibility(j.message, 0)));
    process.exit(0);
}`, "workers/certificates.ts"),
        callout("warning", "Graceful shutdown giảm bản trùng, nhưng không loại bỏ chúng",
            "Một pod vẫn có thể bị giết bởi lỗi hết bộ nhớ hoặc một node hỏng mà không có tín hiệu nào. Trả lại một job đã gửi email nghĩa là worker tiếp theo sẽ chạy lại nó. Graceful shutdown làm cho việc phân phối lại nhanh và hiếm; chỉ các bước idempotent mới làm cho nó vô hại."),

        h2("7. Thay đổi payload của job khi cả code cũ và code mới cùng chạy"),
        p("Một job là một message từ code đã đưa nó vào hàng đợi gửi tới code sẽ chạy nó, có thể nhiều ngày sau: job bị trì hoãn, thử lại với backoff và DLQ đều giữ cho payload cũ tồn tại. Trong một lần rolling deploy, worker cũ và mới, producer cũ và mới chạy cùng lúc. Hãy coi payload là một hợp đồng có phiên bản:"),
        code("typescript", `
// jobs/certificatePayload.ts
type CertificateJobV1 = { userId: string; courseId: string };               // no "v": written by v41 and earlier
type CertificateJobV2 = { v: 2; learnerId: string; courseId: string };

export function parseCertificateJob(raw: unknown): { learnerId: string; courseId: string } {
    const p = raw as Partial<CertificateJobV1 & CertificateJobV2>;
    if (p.v === 2 && typeof p.learnerId === "string" && typeof p.courseId === "string") {
        return { learnerId: p.learnerId, courseId: p.courseId };
    }
    if (p.v === undefined && typeof p.userId === "string" && typeof p.courseId === "string") {
        return { learnerId: p.userId, courseId: p.courseId };
    }
    // unknown version or broken payload: retrying cannot fix it (lesson 6) - dead-letter at once
    throw new NonRetryableError(\`unsupported certificate payload: v=\${String(p.v)}\`);
}`, "jobs/certificatePayload.ts"),
        p("Sau đó triển khai thay đổi theo một thứ tự mà không phiên bản nào gặp một payload nó không đọc được:"),
        numbered([
            "**Mở rộng consumer.** Release các worker đọc được cả v1 và v2. Chờ cho tới khi mọi worker đều chạy bản đó.",
            "**Chuyển producer.** Release code ghi v2.",
            "**Rút hết dạng cũ.** Chờ cho tới khi không còn payload v1 nào ở bất cứ đâu: hàng đợi, job bị trì hoãn và đã lên lịch, các lần thử lại đang chờ backoff, và DLQ (redrive hoặc lưu trữ chúng).",
            "**Thu hẹp.** Gỡ bỏ hỗ trợ v1 trong một bản release sau.",
        ]),
        p("Nếu producer và consumer được phát hành trong cùng một image, bước 1 và 2 là hai bản release của image đó, với thay đổi ở producer nằm sau một flag mà bạn bật lên sau khi bản release đầu tiên đã có mặt ở mọi nơi."),
        challenge("chal_quiz_bjm_431"),

        h2("8. Cách kiểm chứng lớp vận hành"),
        bullets([
            "**Cố ý kích hoạt mọi cảnh báo.** Trên staging, dừng các worker email và xác nhận `QueueTooOld` gọi người trực sau SLO cộng 5 phút; gửi một job luôn thất bại và xác nhận `DeadLetterGrowing` kích hoạt khi nó rơi vào DLQ. Một cảnh báo chưa bao giờ kích hoạt chỉ là một giả định.",
            "**Giết một worker giữa chừng job.** Gửi `SIGTERM` tới một worker trong khi một job kiểm thử chậm đang chạy: job phải hoặc hoàn thành trước khi thoát, hoặc xuất hiện lại trong hàng đợi trong vài giây (kiểm tra receive count hoặc số lần thử của nó), và nó không được tạo ra side effect thứ hai.",
            "**Đẩy tải producer vượt giới hạn.** Đẩy lane hàng loạt vượt giới hạn backpressure của nó và xác nhận API trả lời 429 kèm `Retry-After`, trong khi bài nộp của người học vẫn được nhận.",
            "**Trộn các phiên bản trong bài kiểm thử.** Chạy parser với một fixture gồm mọi phiên bản payload còn trên production (sao chép vài payload thật từ hàng đợi và DLQ) và trong CI với bản release tiếp theo trước khi nó được phát hành.",
        ]),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Gọi người trực theo độ sâu.** Cách nhận ra: cảnh báo kích hoạt vào cùng một giờ mỗi ngày bận rộn và tự hết, trong khi những lần kẹt thật lại do bộ phận hỗ trợ phát hiện.",
            "**Một DLQ không ai theo dõi.** Cách nhận ra: message cũ nhất trong DLQ đã nhiều tuần tuổi, và không ai nói được bên trong có gì.",
            "**`process.exit()` khi nhận SIGTERM.** Cách nhận ra: side effect bị lặp và các job xuất hiện lại khoảng một visibility timeout sau mỗi lần deploy.",
            "**Nhận việc không giới hạn.** Cách nhận ra: sau một lần ngừng dịch vụ, lượng tồn đọng mất thời gian rút lâu gấp nhiều lần thời gian ngừng, và các job cũ nhất không còn hữu ích khi chúng được chạy.",
            "**Thay đổi producer và consumer trong một bước.** Cách nhận ra: một loạt lỗi parse hoặc validation trong worker ngay sau một lần deploy, và các message DLQ đều mang dạng payload mới.",
        ]),

        h2("10. Tóm tắt"),
        bullets([
            "Gọi người trực theo tuổi của message cũ nhất so với SLO của từng hàng đợi và theo mức tăng của dead-letter, mỗi cảnh báo liên kết tới một runbook có các bước kiểm tra, hành động và định nghĩa thế nào là xong; giữ độ sâu cho dashboard và backpressure.",
            "Áp dụng backpressure ở producer: từ chối hoặc trì hoãn việc ít quan trọng nhất bằng 429 và Retry-After trước khi lượng tồn đọng làm cho job trở nên vô dụng.",
            "Dừng worker một cách êm (ngừng nhận, hoàn thành trong khoảng ân hạn, trả lại phần còn lại) và đánh phiên bản cho payload của job, mở rộng consumer trước producer và chỉ gỡ phiên bản cũ khi không còn payload nào của nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Amazon SQS Developer Guide: visibility timeout và ChangeMessageVisibility, dead-letter queue và redrive - docs.aws.amazon.com/AWSSimpleQueueService",
            "Tài liệu Kubernetes: Pod lifecycle, termination of Pods (SIGTERM, terminationGracePeriodSeconds) - kubernetes.io/docs",
            "Tài liệu BullMQ: graceful shutdown (worker.close) và stalled jobs - docs.bullmq.io (hãy kiểm tra phiên bản hiện hành)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một hàng đợi bạn phụ trách và viết runbook của nó theo bốn phần ở trên, với một SLO về tuổi và một cảnh báo DLQ. Sau đó chạy một buổi game day trên staging: dừng consumer của nó, làm hết hạn một thông tin xác thực của dịch vụ phía sau, và deploy một thay đổi payload, rồi đo thời gian để mỗi sự cố được nhận ra và sửa xong khi chỉ có runbook trong tay."),
    ],
});
