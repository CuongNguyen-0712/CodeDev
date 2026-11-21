// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Giám sát độ trễ, trùng lặp & sai lệch",
    description:
        "Một sáng thứ Bảy, chứng chỉ và cập nhật bảng xếp hạng tới trễ ba giờ, và không một cảnh báo nào kích hoạt: outbox publisher vẫn chạy, broker vẫn chạy, mọi consumer vẫn chạy. Bạn sẽ học những con số nào thực sự mô tả một pipeline event - hàng outbox đang chờ lâu nhất, consumer lag theo partition tính bằng message và bằng thời gian, độ trễ end-to-end, tỷ lệ trùng lặp mà inbox thấy, dead-letter queue và số lần sửa của đối soát - cách biến chúng thành vài cảnh báo về những gì người học cảm nhận, và cách viết runbook đi kèm mỗi cảnh báo.",

    scenario: {
        role: "Lập trình viên backend trực on-call cho team platform, nền tảng học CodeDev",
        problem:
            "Thứ Bảy 12:15. Bộ phận hỗ trợ chuyển tiếp mười một ticket: người học hoàn thành khóa học buổi sáng mà không có chứng chỉ, và bảng xếp hạng không nhúc nhích từ khoảng 09:10. Dashboard on-call toàn màu xanh: health check của outbox publisher trả về 200, cluster broker khỏe, mọi pod consumer đều đang chạy. Bảng outbox kể một câu chuyện khác: 21.480 hàng đang chờ được publish và hàng cũ nhất đã chờ từ 09:08. Publisher đã thử lại cùng một hàng suốt ba giờ, một event LessonCompleted có payload nhúng toàn bộ bài nộp của người học (2,3 MB).",
    },

    content: [
        h2("1. Sự cố: mọi thứ đều chạy, không gì nhúc nhích"),
        p("Outbox publisher từ bài 2.1 đọc các hàng chưa publish cũ nhất theo thứ tự, publish chúng và đánh dấu đã publish. Để giữ thứ tự event, nó dừng một batch ở lần thất bại đầu tiên và bắt đầu lại từ chính hàng đó ở lần poll kế tiếp. Lúc 09:08, một tính năng mới, \"đính kèm lời giải của bạn vào event hoàn thành\", ghi một hàng `LessonCompleted` với toàn bộ bài nộp của người học trong payload. Broker từ chối nó vì lớn hơn kích thước message tối đa. Từ đó, mọi lần poll đều không publish được gì:"),
        code("text", `
outbox-publisher 09:08:02 WARN publish failed id=ob_771203 type=LessonCompleted size=2411022 error="record too large" attempt=1
outbox-publisher 09:08:07 WARN publish failed id=ob_771203 type=LessonCompleted size=2411022 error="record too large" attempt=2
...
outbox-publisher 12:14:57 WARN publish failed id=ob_771203 type=LessonCompleted size=2411022 error="record too large" attempt=2240
outbox-publisher 12:15:00 INFO health check ok`, "outbox-publisher logs"),
        p("Mỗi thứ được giám sát đều thực sự khỏe. Health check chứng minh tiến trình còn sống, chứ không chứng minh nó đang làm đúng việc. Không gì trên dashboard đo một điều duy nhất người học quan tâm: **một thay đổi mất bao lâu để tới những nơi hiển thị nó**."),

        h2("2. Đọc bằng chứng"),
        code("sql", `
SELECT count(*)                                  AS pending,
       min(created_at)                           AS oldest_created_at,
       now() - min(created_at)                   AS oldest_pending_age,
       max(attempts)                             AS max_attempts
FROM outbox
WHERE published_at IS NULL;

 pending | oldest_created_at      | oldest_pending_age | max_attempts
---------+------------------------+--------------------+--------------
   21480 | 2026-10-24 09:08:01+07 | 03:07:12           |         2240`, "psql, Saturday 12:15"),
        p("Hai con số quan trọng ở đây, và chúng nói những điều khác nhau. **21.480 hàng đang chờ** là nhiều, nhưng vào 20:00 một ngày trong tuần, giờ bận nhất, publisher thường xuyên mang vài nghìn hàng trong vài giây. Riêng con số đếm không cho biết đó là tồn đọng hay lưu lượng bình thường. **Ba giờ kể từ khi hàng cũ nhất được ghi** thì không thể hiểu sai: có người học đã chờ ba giờ cho một việc lẽ ra mất một giây. Đó là con số người dùng thấy được."),
        p("Cách sửa sáng hôm đó gồm hai bước: gác lại hàng poison (đặt `status` của nó thành `'parked'` để publisher ngừng lấy nó) để hàng đợi phía sau được xả hết, rồi bỏ bài nộp nhúng khỏi event và publish một tham chiếu (`submissionId`) thay vào đó. Hàng đợi xả hết trong bốn phút. Phần còn lại của bài học này nói về việc phát hiện ra lúc 09:15 thay vì 12:15."),

        h2("3. Đo gì, và vì sao từng con số"),
        p("Giám sát một pipeline event là giám sát độ trễ và sự chênh lệch, không phải giám sát tiến trình. Mỗi chặng từ chương 1 tới 4 có một con số cho bạn biết nó có giữ lời hứa hay không."),
        h3("Outbox: tuổi của hàng chờ lâu nhất, không chỉ con số đếm"),
        bullets([
            "**`outbox_oldest_pending_age_seconds`**: `now() - min(created_at)` trên các hàng chưa publish, bằng 0 khi không còn hàng nào. Đây là độ trễ mà event đang chờ lâu nhất đã phải chịu. Nó tăng một giây mỗi giây bất cứ khi nào publisher bị kẹt, bất kể lưu lượng.",
            "**`outbox_pending_rows`**: hữu ích cho năng lực xử lý (publisher có theo kịp vào giờ cao điểm không?), vô dụng để phát hiện kẹt vào ban đêm hay cuối tuần, khi lưu lượng thấp.",
            "**Lần thử thất bại và hàng bị gác lại**: một counter đếm lần publish thất bại theo loại event, và số hàng bị gác lại. Một hàng bị gác lại là một quyết định cần con người: nó không bao giờ nên nằm đó im lặng.",
        ]),
        p("Nếu publisher bỏ qua một hàng lỗi và chạy tiếp thay vì dừng lại (một lựa chọn phổ biến, vì chỉ event cùng aggregate key mới cần giữ thứ tự), con số đếm vẫn bình thường trong khi tuổi vẫn để lộ hàng bị kẹt: event của một người học bị chặn dù event của mọi người khác vẫn chảy."),
        h3("Consumer lag: theo partition, bằng message và bằng thời gian"),
        p("Lag là khoảng cách một consumer group tụt lại so với cuối log. Trên Kafka, `kafka-consumer-groups.sh --describe --group <name>` in nó theo từng partition; SQS cung cấp `ApproximateAgeOfOldestMessage` theo từng queue; RabbitMQ hiển thị message ready và unacknowledged theo từng queue. Tên gọi và exporter khác nhau, nên hãy xem tài liệu của broker và exporter bạn đang chạy. Hai quy tắc áp dụng ở mọi nơi:"),
        bullets([
            "**Nhìn vào partition tệ nhất, không phải tổng hay trung bình.** Event có key theo aggregate (bài 3.1), nên một key bị kẹt chặn cả partition của nó trong khi các partition khác ở mức 0. Trung bình trên 12 partition chia một sự cố thật cho 12.",
            "**Ưu tiên lag theo thời gian hơn lag theo offset.** Tụt 40.000 message là một phút vào giờ cao điểm và một ngày vào ban đêm. \"Message chưa xử lý cũ nhất được ghi 18 phút trước\" mang cùng một nghĩa vào bất kỳ giờ nào. Một số exporter (kafka-lag-exporter là một ví dụ) ước lượng lag theo thời gian từ offset; nếu không, consumer có thể tự báo cáo nó bằng thời điểm hiện tại trừ timestamp của message cũ nhất nó chưa xử lý xong.",
        ]),
        h3("Độ trễ end-to-end từ envelope"),
        p("Mọi event mang `occurredAt` (bài 5.1). Khi một consumer xử lý xong một event, nó ghi `now - occurredAt` vào một histogram. Con số đó bao trùm cả outbox, publisher, broker và consumer, và là con số bạn có thể so với lời hứa đã đưa ra ở bài 3.3 (ví dụ, \"một bài đã hoàn thành hiện lên bảng xếp hạng trong vòng một phút với 99% event\"). Đồng hồ trên các máy khác nhau bị lệch: hãy coi vài trăm mili giây nhiễu, và các giá trị âm, là lệch đồng hồ, không phải sự cố."),
        h3("Tỷ lệ trùng lặp từ inbox"),
        p("Inbox (bài 2.2) vốn đã biết khi nào nó thấy một event hai lần: lệnh insert event id đụng unique key và không thay đổi gì. Hãy đếm nó."),
        bullets([
            "**`inbox_duplicates_total / inbox_deliveries_total`** theo từng consumer. Một baseline nhỏ là bình thường: publisher crash giữa publish và đánh dấu (bài 2.1), một lần consumer rebalance, một lần deploy.",
            "**Tăng kéo dài là một vòng lặp.** Nguyên nhân điển hình là một handler chạy lâu hơn deadline phân phối lại của broker (visibility timeout của SQS, `max.poll.interval.ms` của Kafka), nên message được phân phối lại trong khi lần thử đầu vẫn đang chạy. Inbox giữ dữ liệu đúng; counter cho bạn biết hệ thống đang làm mọi việc hai lần.",
            "**Đó là nguyên nhân, không phải triệu chứng.** Không người học nào thấy một bản trùng mà inbox đã hấp thụ. Nó đáng một ticket, không đáng gọi người trực.",
        ]),
        h3("Dead-letter queue"),
        p("DLQ là danh sách các event mà hệ thống đã bỏ cuộc, và mỗi event là một hành động nghiệp vụ không xảy ra: một chứng chỉ không được cấp, điểm không được cộng. Hãy đo độ sâu và tuổi của message cũ nhất trong DLQ theo từng consumer, và giao mỗi DLQ cho một chủ sở hữu. Một DLQ không ai đọc là một cách chậm hơn để mất event."),
        h3("Số lần sửa của đối soát: làm sai lệch hiện ra"),
        p("Các job đối soát từ bài 4.2 so sánh nguồn dữ liệu gốc với những gì consumer đã dựng (đã thanh toán nhưng chưa đăng ký học, đã hoàn thành nhưng không có chứng chỉ, tổng sổ cái điểm so với điểm trên bảng xếp hạng) và sửa các chênh lệch. Một job sửa trong im lặng sẽ che giấu bug gây ra sai lệch. Hãy để mỗi lần chạy báo cáo nó đã sửa gì, theo từng phép kiểm tra:"),
        code("typescript", `
// reconciliation/run.ts - after each check
metrics.counter("reconciliation_checked_total", { check: "paid_not_enrolled" }).inc(result.checked);
metrics.counter("reconciliation_fixed_total",   { check: "paid_not_enrolled" }).inc(result.fixed);
log.info("reconciliation done", { check: "paid_not_enrolled", checked: result.checked, fixed: result.fixed, sampleIds: result.fixedIds.slice(0, 20) });`, "reconciliation/run.ts"),
        p("Với hầu hết các phép kiểm tra, giá trị khỏe mạnh là 0. Một lần sửa là bằng chứng rằng có đường nào đó đã làm mất, nhân đôi hoặc đảo thứ tự một event, và các sample id là nơi bắt đầu điều tra. Một dòng nhỏ đều đặn nghĩa là một bug vẫn còn trong code; một đỉnh đột biến nghĩa là một sự cố đã xảy ra."),

        challenge("chal_quiz_dce_521"),

        h2("4. Ví dụ minh họa: các con số trong code và cảnh báo bên trên"),
        p("Metric của outbox đến từ một truy vấn mà publisher (hoặc một exporter nhỏ) chạy mỗi 15 giây. Một partial index trên các hàng chưa publish giữ nó rẻ ngay cả khi bảng chứa hàng triệu hàng đã publish:"),
        code("sql", `
CREATE INDEX IF NOT EXISTS outbox_unpublished_created_at
  ON outbox (created_at)
  WHERE published_at IS NULL;

-- gauges, every 15 s
SELECT count(*) FILTER (WHERE status = 'pending')                                           AS pending_rows,
       count(*) FILTER (WHERE status = 'parked')                                            AS parked_rows,
       coalesce(extract(epoch FROM now() - min(created_at) FILTER (WHERE status = 'pending')), 0) AS oldest_pending_age_seconds
FROM outbox
WHERE published_at IS NULL;`, "outbox metrics query"),
        p("Trong consumer, lệnh insert vào inbox và thay đổi nghiệp vụ dùng chung một transaction (bài 2.2); metric được ghi sau khi commit:"),
        code("typescript", `
async function handle(msg: { eventId: string; occurredAt: string; partition: number; payload: unknown }) {
  const isNew = await db.tx(async (tx) => {
    const inserted = await tx.query(
      "INSERT INTO inbox (consumer, event_id) VALUES ('leaderboard', $1) ON CONFLICT DO NOTHING",
      [msg.eventId],
    );
    if (inserted.rowCount === 0) return false;     // seen before: change nothing
    await applyScore(tx, msg.payload);
    return true;
  });
  metrics.counter("inbox_deliveries_total", { consumer: "leaderboard" }).inc();
  if (!isNew) metrics.counter("inbox_duplicates_total", { consumer: "leaderboard" }).inc();
  metrics.histogram("event_end_to_end_seconds", { consumer: "leaderboard" })
    .observe((clock.now() - Date.parse(msg.occurredAt)) / 1000);
}`, "leaderboard/handler.ts"),
        p("Rồi một danh sách cảnh báo ngắn. Chỉ gọi người trực cho những gì người học cảm nhận; mở ticket cho các nguyên nhân. Ngưỡng đến từ lời hứa ở bài 3.3, không phải từ việc biểu đồ trông thế nào hôm thứ Ba tuần trước. Các rule bên dưới dùng cú pháp Prometheus; tên metric tùy vào exporter của bạn:"),
        code("yaml", `
groups:
  - name: event-pipeline
    rules:
      # PAGE: a learner is waiting for something that should take seconds
      - alert: OutboxOldestPendingTooOld
        expr: outbox_oldest_pending_age_seconds > 300
        for: 5m
        labels: { severity: page }
        annotations: { runbook: "https://runbooks.codedev.test/outbox-stuck" }
      - alert: ConsumerTimeLagHigh
        expr: max by (group) (consumer_time_lag_seconds) > 600      # worst partition, not avg/sum
        for: 10m
        labels: { severity: page }
        annotations: { runbook: "https://runbooks.codedev.test/consumer-lag" }
      - alert: PaidNotEnrolled
        expr: increase(reconciliation_fixed_total{check="paid_not_enrolled"}[1h]) > 0
        labels: { severity: page }
        annotations: { runbook: "https://runbooks.codedev.test/paid-not-enrolled" }
      # TICKET: something is wrong underneath, nobody is hurt yet
      - alert: OutboxParkedRows
        expr: outbox_parked_rows > 0
        labels: { severity: ticket }
      - alert: DlqNotEmpty
        expr: max by (queue) (dlq_oldest_message_age_seconds) > 3600
        labels: { severity: ticket }
      - alert: DuplicateRateHigh
        expr: |
          sum by (consumer) (rate(inbox_duplicates_total[30m]))
            / sum by (consumer) (rate(inbox_deliveries_total[30m])) > 0.05
        for: 30m
        labels: { severity: ticket }`, "alerts/event-pipeline.yaml"),
        callout("info", "Khi nào không nên thêm tất cả những thứ này",
            "Một pipeline có một producer, một consumer và một job đối soát chạy mỗi giờ có thể bắt đầu với hai cảnh báo: tuổi của hàng outbox chờ lâu nhất và số lần sửa của đối soát. Thêm lag theo thời gian theo partition khi có một broker với lưu lượng thật, và tỷ lệ trùng lặp khi bạn đã từng thấy một vòng lặp phân phối lại. Mỗi cảnh báo tốn sự chú ý; một cảnh báo kích hoạt rồi bị phớt lờ sẽ dạy mọi người phớt lờ cảnh báo tiếp theo."),

        h2("5. Runbook: người bị gọi trực làm gì"),
        p("Một cảnh báo không có runbook đánh thức một người dậy rồi để họ đoán mò. Hãy giữ mỗi runbook ngắn gọn, đặt cạnh cảnh báo, và kiểm thử nó trong một buổi diễn tập. Runbook cho sự cố hôm thứ Bảy:"),
        code("text", `
RUNBOOK: OutboxOldestPendingTooOld

Meaning   Events are waiting in the outbox longer than 5 minutes. Downstream (enrollment, leaderboard,
          certificates) is stale for the affected aggregates.

1. Find the head of the queue:
     SELECT id, event_type, aggregate_id, attempts, last_error, octet_length(payload::text) AS bytes, created_at
     FROM outbox WHERE published_at IS NULL AND status = 'pending' ORDER BY created_at LIMIT 5;
2. Decide:
     publisher not running / no recent "published batch" log  -> restart it, watch the age fall
     broker unreachable (every attempt fails, many ids)        -> broker incident, escalate to platform
     one id fails again and again (poison row)                 -> park it:
         UPDATE outbox SET status = 'parked' WHERE id = '<id>';
       and open a ticket with the id and last_error
3. Never DELETE outbox rows and never set published_at by hand: the event would be lost for every consumer.
   Re-publishing is safe: consumers deduplicate by eventId (inbox).
4. Recovered when: oldest_pending_age < 60 s and the backlog is draining.
   Afterwards run the reconciliation checks for the affected window and record their fixed counts.`, "runbooks/outbox-stuck.md"),

        h2("6. Cách kiểm chứng chính việc giám sát"),
        bullets([
            "**Cố ý làm hỏng nó trên staging.** Dừng publisher mười phút, insert một hàng quá cỡ, tạm dừng một partition của consumer. Mỗi cảnh báo phải kích hoạt trong khoảng `for` của nó, dẫn tới đúng runbook, và tự hết sau khi sửa. Một cảnh báo chưa từng kích hoạt trong buổi diễn tập chỉ là một giả định.",
            "**Unit test các rule.** File rule của Prometheus có thể được kiểm thử bằng `promtool test rules` trên các series tổng hợp (hãy xem tài liệu cho phiên bản của bạn); một bài kiểm thử cho một partition ở 40.000 và mười một partition ở 0 chứng minh cảnh báo dùng partition tệ nhất.",
            "**So với nghiệp vụ.** Sau mỗi sự cố, kiểm tra rằng `event_end_to_end_seconds` đã cho thấy nó, và số lần sửa của đối soát khớp với số người học bị ảnh hưởng. Nếu bộ phận hỗ trợ phát hiện vấn đề trước dashboard, đang thiếu một phép đo.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Health check là tín hiệu duy nhất.** Tiến trình đang chạy và không làm được gì hữu ích. Cách nhận ra: hỏi \"biểu đồ nào lẽ ra đã thay đổi lúc 09:08?\" Nếu câu trả lời là không có, dashboard đang đo việc còn sống, không phải việc phân phối.",
            "**Cảnh báo theo con số đang chờ.** Nó cao vào giờ cao điểm và rất nhỏ vào ban đêm, nên ngưỡng của nó sai nửa ngày. Cách nhận ra: một cảnh báo kích hoạt mỗi tối và bị tắt tiếng, hoặc một cảnh báo không bao giờ kích hoạt vào cuối tuần.",
            "**Cộng tổng hoặc lấy trung bình lag giữa các partition.** Một key bị kẹt biến mất trong con số trung bình. Cách nhận ra: truy vấn có `sum(` hoặc `avg(` trên label partition.",
            "**Đối soát sửa mà không nói gì.** Dữ liệu trông đúng và bug vẫn sống. Cách nhận ra: log của job không có số lần sửa, hoặc chưa ai từng nhìn vào nó.",
            "**Cảnh báo không có chủ sở hữu hay runbook.** Một cảnh báo DLQ được chuyển tới một kênh không ai đọc. Cách nhận ra: mọi cảnh báo nên ghi tên một team và dẫn tới một runbook mà ai đó trong team đã làm theo trong một buổi diễn tập.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Đo độ trễ và sự chênh lệch, không đo tiến trình: hàng outbox chờ lâu nhất, lag theo thời gian của partition tệ nhất, độ trễ end-to-end tính từ occurredAt, tuổi của DLQ và số lần sửa của đối soát.",
            "Gọi người trực cho những gì người học cảm nhận, với ngưỡng lấy từ lời hứa về tính nhất quán của bạn; mở ticket cho các nguyên nhân như hàng bị gác lại, tỷ lệ trùng lặp tăng hay DLQ không rỗng.",
            "Mỗi cảnh báo có một runbook với các hành động an toàn (gác lại, không bao giờ xóa; publish lại, vì consumer là idempotent), và mỗi cảnh báo đã kích hoạt ít nhất một lần trong một buổi diễn tập.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Transactional outbox pattern - microservices.io/patterns/data/transactional-outbox.html",
            "Tài liệu Apache Kafka: consumer group và kafka-consumer-groups.sh; tài liệu AWS SQS: ApproximateAgeOfOldestMessage - hãy xem tài liệu hiện hành",
            "Tài liệu Prometheus: alerting rules và unit test rule bằng promtool",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê các chặng của một luồng event trong hệ thống của bạn và ghi lại, cho mỗi chặng, con số sẽ thay đổi đầu tiên nếu chặng đó ngừng. Rồi viết runbook cho cảnh báo mà bạn sợ nhận nhất lúc 3 giờ sáng, và chạy nó một lần trên staging bằng cách cố ý làm hỏng chặng đó."),
    ],
});
