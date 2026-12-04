// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Thứ tự theo aggregate key",
    description:
        "Consumer tiến độ được cho chạy đồng thời để giảm lag, và tiến độ của người học bắt đầu đi lùi: hai event của một người học chạy cùng lúc và event cũ hơn xong sau cùng. Bạn sẽ học broker giữ thứ tự ở đâu (một partition của Kafka, một message group của SQS FIFO, một queue RabbitMQ với một consumer) và ở đâu thì không, vì sao key phải là aggregate mà thứ tự có ý nghĩa với nó, khi nào bạn hoàn toàn không cần thứ tự, cách giữ thứ tự theo key trong một consumer đồng thời mà không bị head-of-line blocking, và cách số thứ tự theo key để lộ ra các khoảng hở.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Để giảm lag 40.000 message của consumer trên topic progress-events, read model tiến độ bắt đầu xử lý tới 16 message cùng lúc. Lag giảm xuống vài trăm trong vài phút. Sáng hôm sau, bộ phận hỗ trợ có 23 ticket giống ticket này: \"Hôm qua tôi đã học xong Các pattern Redis, tôi đã nhận email chứng chỉ, nhưng Góc học tập của tôi vẫn ghi 90% và nút Tiếp tục đưa tôi tới bài 11.\" Bảng progress cho thấy percent = 90 với những người học này, dù event cuối cùng được publish cho mỗi người đều ghi 100.",
    },

    content: [
        h2("1. Sự cố: tiến độ đi lùi"),
        p("Service tiến độ ghi mọi thay đổi vào outbox của nó (bài 1.3) và outbox publisher gửi nó tới topic `progress-events` với learner id làm key. Read model tiến độ đứng sau **Góc học tập của tôi** tiêu thụ topic đó. Đây là thay đổi đã giảm được lag:"),
        code("typescript", `
// progress-read-model/progress.consumer.ts - the change that shipped
const limit = pLimit(16);

await consumer.run({
  eachMessage: async ({ message }) => {
    const event = decode(message);              // { learnerId, courseId, percent, ... }
    limit(() => this.progress.apply(event));    // not awaited: up to 16 handlers at once
  },
});

// progress.repository.ts
async apply(e: ProgressUpdated) {
  await this.db.query(
    "UPDATE progress SET percent = $3, updated_at = now() WHERE learner_id = $1 AND course_id = $2",
    [e.learnerId, e.courseId, e.percent]);
}`, "progress.consumer.ts"),
        p("Mỗi event `progress.updated` mang phần trăm **tuyệt đối**, nên lần ghi cuối cùng thắng. Điều đó ổn khi mỗi lúc chỉ xử lý một message. Với 16 message cùng lúc, hai event của cùng một người học có thể cùng đang được xử lý, và không có gì quyết định lệnh `UPDATE` nào xong sau cùng."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Consumer ghi một dòng log khi handler bắt đầu và khi nó kết thúc. Lọc theo một trong những người học bị báo lỗi cho thấy race condition:"),
        code("text", `
14:02:07.112  start  p4 offset=88123  u_17 redis-patterns percent=90
14:02:07.113  start  p4 offset=88124  u_17 redis-patterns percent=100
14:02:07.151  done   p4 offset=88124  u_17 redis-patterns percent=100
14:02:07.297  done   p4 offset=88123  u_17 redis-patterns percent=90     <- row lock wait 180 ms`, "consumer log, learner u_17"),
        p("Broker đã phân phối offset 88123 và 88124 theo đúng thứ tự, trên cùng một partition, tới cùng một consumer. Thứ tự bị mất **bên trong consumer**: handler 90% chờ 180 ms cho một row lock do transaction khác giữ, handler 100% thì không, và giá trị cũ hơn được ghi sau cùng. Database xác nhận điều đó:"),
        code("sql", `
SELECT p.percent, p.updated_at, e.payload->>'percent' AS last_published
FROM progress p
JOIN LATERAL (
  SELECT payload FROM outbox
  WHERE aggregate_id = p.learner_id AND payload->>'courseId' = p.course_id
  ORDER BY seq DESC LIMIT 1
) e ON true
WHERE p.learner_id = 'u_17' AND p.course_id = 'redis-patterns';

 percent |          updated_at           | last_published
---------+-------------------------------+---------------
      90 | 2026-10-26 14:02:07.297+07    | 100`, "psql"),
        p("Service chứng chỉ tiêu thụ cùng các event bằng consumer riêng, vẫn xử lý mỗi lúc một message, nên nó thấy 100% và gửi email. Hai read model, một luồng event, hai câu trả lời khác nhau."),

        h2("3. Broker giữ thứ tự ở đâu - và ở đâu thì không"),
        p("Không broker nào giữ một thứ tự toàn cục ở quy mô lớn; chúng giữ thứ tự **theo từng đơn vị song song**, và bạn chọn cái gì rơi vào cùng một đơn vị bằng một key:"),
        bullets([
            "**Kafka**: thứ tự được giữ trong một partition. Partitioner mặc định chọn partition từ hash của message key, nên mọi message có cùng key rơi vào cùng một partition, theo thứ tự chúng được produce (với idempotent producer, các lần thử lại không làm đảo thứ tự). Hai partition không có thứ tự nào giữa chúng.",
            "**Amazon SQS FIFO**: thứ tự được giữ theo `MessageGroupId`. Khi một message của một group đang được xử lý, queue không trao các message sau của group đó, nên các group khác nhau được xử lý song song còn một group thì vẫn tuần tự.",
            "**RabbitMQ**: một queue là FIFO, nhưng khi có nhiều consumer, khi một consumer xử lý đồng thời các message đã prefetch, hoặc khi requeue sau một lỗi (các message sau đã được phân phối), message bị xử lý sai thứ tự. Các lựa chọn là một single active consumer cho mỗi queue, hoặc một queue cho mỗi shard key (ví dụ với plugin consistent hash exchange).",
        ]),
        callout("info", "Kiểm tra chi tiết của broker bạn dùng",
            "Mỗi broker ghi rõ bảo đảm thứ tự của riêng nó và các ngoại lệ (thử lại, thay đổi số partition, phân phối lại sau visibility timeout). Hãy đọc tài liệu hiện hành của broker bạn đang chạy; bài này dùng ý tưởng chung - thứ tự theo key - mà cả ba đều hỗ trợ."),
        p("Vì vậy câu hỏi thiết kế đầu tiên là **key là gì**. Nó phải là **aggregate** mà thứ tự có ý nghĩa với nó: thứ có các event phải được áp dụng tuần tự. Với tiến độ, đó là người học (hoặc lượt đăng ký học); với một thanh toán, đó là payment id. Dùng event id hay một giá trị ngẫu nhiên làm key sẽ rải các event của một người học ra nhiều partition và từ bỏ thứ tự trước cả khi consumer bắt đầu."),
        flow("keys", {
            "alt": "Một producer gửi các event có key vào hai partition. Cả hai event của người học u_17 (90% rồi 100%) được hash vào partition p4. Một event của người học khác rơi vào p3. Consumer đọc p4 theo thứ tự: 90% trước, rồi 100%.",
            "caption": "Cùng một key luôn rơi vào cùng một partition, nên các event của một người học giữ nguyên thứ tự được tạo ra.",
            "text": {
                "title": "Cùng key, cùng partition",
                "steps.0.caption": "Key là id người học. Người học u_17 đi từ 90% lên 100%, và cả hai event được hash vào cùng một partition, p4.",
                "steps.1.caption": "Event của một người học khác (u_23, ví dụ) rơi vào partition khác. Hai partition không có thứ tự với nhau.",
                "steps.2.caption": "Consumer đọc p4 từ đầu: 90% trước, rồi 100%. Consumer xử lý từng event một sẽ ghi 100% sau cùng."
            }
        }),
        callout("warning", "Thay đổi số partition sẽ di chuyển key",
            "Với hash(key) mod N, thêm partition sẽ gửi các event mới của một người học tới một partition khác với các event cũ chưa được tiêu thụ. Trong một thời gian, hai partition chạy đua với nhau. Hãy lên kế hoạch số partition từ trước, hoặc xử lý hết topic trước khi thay đổi nó."),

        h2("4. Bạn có thực sự cần thứ tự?"),
        p("Thứ tự tốn thông lượng: một event chậm của một key làm trễ mọi event sau của key đó. Trước khi xây nó, hãy kiểm tra xem handler có thể được làm cho **không phụ thuộc thứ tự** không:"),
        bullets([
            "**Cập nhật giao hoán** không quan tâm thứ tự: cộng điểm (`+50`, `-10`) cho ra cùng một tổng theo bất kỳ thứ tự nào, miễn là mỗi event chỉ được tính một lần (bài 2.2, inbox).",
            "**Trạng thái tuyệt đối có version** có thể bỏ qua các event cũ. Nếu producer gán cho mọi event của một người học một số thứ tự tăng dần, consumer chỉ ghi khi event mới hơn cái nó đã lưu. Handler của sự cố trở thành:",
        ]),
        code("sql", `
-- stale events update 0 rows and are simply ignored
UPDATE progress
SET percent = $3, last_seq = $4, updated_at = now()
WHERE learner_id = $1 AND course_id = $2 AND last_seq < $4;`, "progress.repository.ts (SQL)"),
        p("Chỉ một điều kiện đó sửa được sự cố mà không cần thay đổi mức đồng thời của consumer. Đây là bản sửa đơn giản nhất và là cái nên thử đầu tiên."),
        p("Bạn **thật sự** cần áp dụng các event lần lượt, theo thứ tự, khi handler phụ thuộc vào trạng thái trước đó: một máy trạng thái (đã đăng ký học, rồi đang học, rồi hoàn thành, rồi đã cấp chứng chỉ), một số dư lũy kế có giới hạn, hoặc một event chỉ có nghĩa sau một event khác (\"hoàn thành bài 12\" trước \"hoàn thành khóa học\"). Bỏ qua hay đảo thứ tự những event đó tạo ra các trạng thái lẽ ra không được tồn tại."),
        h3("Số thứ tự đến từ đâu"),
        p("Producer gán nó, trong cùng transaction với thay đổi và hàng outbox, nên con số khớp với thứ tự commit các lần ghi của người học đó:"),
        code("sql", `
BEGIN;
UPDATE progress SET percent = 100 WHERE learner_id = 'u_17' AND course_id = 'redis-patterns';

INSERT INTO learner_event_seq (learner_id, last_seq) VALUES ('u_17', 1)
ON CONFLICT (learner_id) DO UPDATE SET last_seq = learner_event_seq.last_seq + 1
RETURNING last_seq;                                   -- 42; the row stays locked until COMMIT

INSERT INTO outbox (aggregate_id, seq, type, payload)
VALUES ('u_17', 42, 'progress.updated', '{"courseId":"redis-patterns","percent":100}');
COMMIT;`, "progress service, one transaction"),
        p("Row lock trên `learner_event_seq` khiến hai lần ghi đồng thời của cùng một người học phải lần lượt, nên seq 42 commit xong trước khi seq 43 có thể được gán. Những người học khác không bị chặn."),

        challenge("chal_quiz_dce_311"),

        h2("5. Giữ thứ tự theo key trong một consumer đồng thời"),
        p("Khi handler thật sự cần xử lý tuần tự, hãy giữ mức đồng thời, nhưng chỉ **giữa các key**. Phiên bản nhỏ nhất nhóm một batch đã lấy về theo key và chạy mỗi nhóm lần lượt từng event:"),
        code("typescript", `
// Different learners in parallel, one learner's events in offset order.
async function processBatch(messages: KafkaMessage[], handle: (m: KafkaMessage) => Promise<void>) {
  const byKey = new Map<string, KafkaMessage[]>();
  for (const m of messages) {
    const key = m.key!.toString();
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key)!.push(m);                      // keeps offset order inside the key
  }
  await Promise.all([...byKey.values()].map(async (group) => {
    for (const m of group) await handle(m);       // sequential per key
  }));
  // only now is the whole batch done: commit the offset after the last message
}`, "processBatch.ts"),
        p("Cách này dễ suy luận, và có một điểm yếu: batch chỉ kết thúc khi key chậm nhất của nó kết thúc, nên một người học có handler đang chờ lock sẽ giữ chân batch tiếp theo của mọi người. Đó là **head-of-line blocking**, cùng vấn đề mà một partition gặp khi một message chậm - chỉ nhỏ hơn."),
        p("Một worker pool chạy lâu dài tránh được nó bằng một **queue cho mỗi key**: một worker rảnh lấy event cũ nhất có key đang rảnh, nên một key chậm hay bị chặn chỉ làm trễ các event của chính nó. Hai chi tiết làm cho nó đúng:"),
        numbered([
            "**Mỗi key chỉ một event đang được xử lý.** Một key bận từ lúc một worker lấy event của nó cho tới khi handler xong.",
            "**Offset được commit theo low-water mark.** Khi các event giữa các key xong không theo thứ tự offset, bạn chỉ được commit offset N khi mọi event dưới N đã xong; nếu không, một lần crash sẽ làm mất các event chưa xong.",
        ]),
        callout("tip", "Các thư viện làm sẵn việc này",
            "Một số client có sẵn pattern này. KafkaJS có thể tiêu thụ nhiều partition đồng thời (partitionsConsumedConcurrently) mà vẫn giữ thứ tự trong mỗi partition; Confluent Parallel Consumer (Java) có chế độ theo thứ tự key với mức đồng thời theo key bên trong một partition (Confluent không còn bảo trì nó; hãy kiểm tra trạng thái dự án trước khi dùng). Hãy biết thư viện của bạn bảo đảm gì trước khi tự viết."),

        h2("6. Khoảng hở: khi một event bị thiếu"),
        p("Số thứ tự theo key còn cho consumer biết khi có gì đó bị **thiếu**. Nếu người học u_17 đang ở seq 41 và seq 43 tới, thì seq 42 đến muộn (vẫn đang thử lại, nằm trên partition khác sau một lần chia lại partition, hoặc bị mất do một lỗi ở phía trước). Consumer có ba lựa chọn:"),
        bullets([
            "**Giữ** 43 và các event sau của u_17 cho tới khi 42 tới. Những người học khác vẫn tiếp tục.",
            "**Bỏ cuộc sau một timeout**: báo cáo khoảng hở (một dòng log và một metric với key và khoảng bị thiếu), rồi tiếp tục từ 43. Chấp nhận được khi event mang trạng thái tuyệt đối, vì 43 thay thế 42.",
            "**Gác lại key** và gọi người trực, khi bỏ qua sẽ tạo ra trạng thái sai (một số dư, một máy trạng thái). Đối soát (bài 4.2) sửa nó từ nguồn dữ liệu gốc.",
        ]),
        p("Các bản trùng được xử lý luôn nhờ cùng cách ghi chép đó: một event có seq bằng hoặc thấp hơn seq kế tiếp mong đợi của key đã được xử lý (hoặc đã bỏ cuộc) và bị loại bỏ. Bộ hẹn giờ phải chạy trên một clock được inject, vừa để bài kiểm thử điều khiển được nó, vừa để khoảng hở được đo từ lúc nó xuất hiện - không phải từ lúc consumer khởi động."),
        p("Trong bài tập, bạn lắp ráp dispatcher của một pool như vậy: queue theo key, mỗi key một event đang được xử lý, phát hiện khoảng hở với timeout trên clock giả, và không key nào chặn key khác. Runner phân phối các event xen kẽ, sai thứ tự và trùng lặp với thời gian xử lý theo kịch bản, rồi in thứ tự xử lý theo key và thời điểm hoàn thành."),

        challenge("chal_coding_dce_312"),

        h2("7. Cách kiểm chứng thứ tự"),
        bullets([
            "**Một bài kiểm thử tất định, như trong bài tập.** Viết kịch bản các lần phân phối (sai thứ tự, trùng lặp, bị thiếu) và thời gian xử lý trên clock giả, rồi assert rằng các seq đã xử lý của mỗi key đều tăng dần và các key chậm không làm trễ các key khác.",
            "**Một phép kiểm tra tính chất trên những gì đã áp dụng.** Với mỗi key, seq của các event đã áp dụng chỉ được tăng. Nếu consumer ghi lại những gì nó đã áp dụng, một truy vấn sẽ tìm ra mọi vi phạm (bên dưới).",
            "**Metric.** Số event bị giữ theo key, tuổi của event bị giữ lâu nhất, số khoảng hở đã bỏ cuộc mỗi giờ và số bản trùng đã loại bỏ. Số event bị giữ tăng lên là dấu hiệu đầu tiên của một event bị thiếu hay một key bị kẹt.",
            "**So sánh với nguồn.** SQL của sự cố - read model so với event cuối cùng được publish cho mỗi người học - khi được biến thành một phép kiểm tra theo lịch sẽ bắt được sai lệch mà các lỗi thứ tự để lại.",
        ]),
        code("sql", `
-- learners whose events were applied out of sequence order
SELECT learner_id, seq, prev_seq, applied_at
FROM (
  SELECT learner_id, seq, applied_at,
         lag(seq) OVER (PARTITION BY learner_id ORDER BY applied_at, id) AS prev_seq
  FROM applied_events
) t
WHERE prev_seq IS NOT NULL AND seq <= prev_seq
ORDER BY applied_at;`, "ordering check"),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Dùng event id làm key, hoặc không dùng key nào.** Cách nhận ra: `key` của producer là một UUID hoặc rỗng; các event của một người học xuất hiện trên nhiều partition.",
            "**Đồng thời mà bỏ qua key.** `Promise.all` trên một batch, một `pLimit` bao quanh mọi message, hoặc nhiều consumer trên một queue RabbitMQ. Cách nhận ra: log có hai event của một key chồng lên nhau về thời gian.",
            "**Không await handler.** Consumer đi tiếp và commit offset trước khi công việc xong; một lần crash làm mất event. Cách nhận ra: một lời gọi handler không có `await` bên trong `eachMessage`.",
            "**Head-of-line blocking giữa các key.** Một queue dùng chung, hoặc một batch chờ key chậm nhất của nó. Cách nhận ra: lag tăng với mọi người học khi handler của một người học chậm.",
            "**Chờ một khoảng hở mãi mãi.** Không timeout, không cảnh báo: key bị kẹt mà không ai biết. Cách nhận ra: các event bị giữ có tuổi chỉ tăng lên.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Broker giữ thứ tự theo partition, message group hay queue - không bao giờ toàn cục. Hãy chọn key là aggregate mà thứ tự có ý nghĩa với nó, và đừng làm mất thứ tự đó một lần nữa bên trong consumer.",
            "Trước hết hãy thử làm cho handler không phụ thuộc thứ tự: cập nhật giao hoán, hoặc trạng thái tuyệt đối được bảo vệ bằng số thứ tự theo key (`WHERE last_seq < $seq`).",
            "Khi các event phải được áp dụng lần lượt, hãy chạy chúng tuần tự theo key và song song giữa các key, phát hiện khoảng hở bằng số thứ tự theo key, và đặt cho khoảng hở một timeout và một cảnh báo.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Apache Kafka: topic, partition và bảo đảm thứ tự theo partition - kafka.apache.org/documentation",
            "Amazon SQS Developer Guide: FIFO queues và message group ID",
            "Tài liệu RabbitMQ: queues (bảo đảm thứ tự) và single active consumer",
            "microservices.io: Transactional outbox pattern",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm một metric vào dispatcher của bạn: tuổi của event bị giữ lâu nhất theo key, và số khoảng hở đã bỏ cuộc. Sau đó viết cảnh báo mà bạn sẽ dùng để gọi người trực, và quyết định - với mỗi loại event mà service tiến độ publish - một khoảng hở hết timeout nên được bỏ qua hay key nên bị gác lại."),
    ],
});
