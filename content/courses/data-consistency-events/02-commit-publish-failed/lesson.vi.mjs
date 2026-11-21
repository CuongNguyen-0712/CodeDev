// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "DB commit thành công, publish thất bại: event không bao giờ tới",
    description:
        "Trong một lần broker failover kéo dài ba phút, 37 người học đã được đăng ký học trong PostgreSQL và nhận phản hồi 201 Created, nhưng service chứng chỉ không bao giờ biết về họ: không email chào mừng, không huy hiệu. Xử lý sự cố như kỹ sư trực: đọc truy vấn đối soát, log của service, code và metric của broker, gọi tên dual write, loại bỏ giả thuyết một consumer \"làm mất\" event và một bản sửa bọc lần publish trong transaction, lấp khoảng hở bằng một transactional outbox và một relay, và chứng minh bằng một bài kiểm thử làm tiến trình crash giữa các bước.",

    scenario: {
        role: "Lập trình viên backend trực, team đăng ký học, nền tảng học CodeDev",
        problem:
            "Thứ Ba 27 tháng 10, 16:20. Bộ phận hỗ trợ chuyển lên một loạt ticket: những người học đăng ký học ngay sau 14:00 không có email chào mừng, không có huy hiệu \"Đã đăng ký học\" và không có giấy chứng nhận đăng ký học, dù khóa học xuất hiện trên Trang chủ của họ và họ mở được các bài học. Team nền tảng cho biết cụm broker đã nâng cấp một node lúc 14:03. Service đăng ký học không báo một lỗi nào cho client.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là tình huống của khóa học. Sau các event ma của bài 1.1, team đăng ký học đã chuyển lần publish **ra khỏi** transaction: commit trước, rồi publish, và không bao giờ để một lượt đăng ký học thất bại vì broker. Đó là code chạy trên production hôm thứ Ba:"),
        code("typescript", `
// enrollments/enrollment.service.ts (release 2026.10.26-2)
async enroll(userId: string, courseId: string): Promise<Enrollment> {
  const enrollment = await this.db.transaction(async (tx) => {
    await this.assertCanEnroll(tx, userId, courseId);
    return tx.enrollments.insert({ userId, courseId, status: "active" });
  });                                                   // COMMIT

  try {
    await this.broker.publish("enrollments", {
      id: randomUUID(),
      key: enrollment.id,
      type: "enrollment.created",
      payload: { enrollmentId: enrollment.id, userId, courseId },
    });
  } catch (err) {
    // The learner is enrolled either way: a missing email is not worth a 500.
    this.logger.warn(\`publish enrollment.created failed for \${enrollment.id}: \${err}\`);
  }
  return enrollment;
}`, "enrollment.service.ts"),
        p("Trước khi gọi tên lỗi, hãy thu thập bằng chứng. Trọng tâm của bài này là phương pháp: mỗi mẩu bằng chứng chứng minh điều gì, nó loại bỏ những lời giải thích nào, và vì thế một bản sửa phải bảo đảm điều gì."),

        h2("2. Bộ bằng chứng"),
        p("Năm mẩu bằng chứng được thu thập trong nửa giờ đầu. Bài trắc nghiệm gọi chúng theo chữ cái."),
        h3("A. Ticket chuyển lên từ bộ phận hỗ trợ"),
        code("text", `
Tickets: 37 learners, all enrolled on 27 Oct between 14:03 and 14:06 UTC.
Symptoms: course visible in the dashboard, lessons open; no welcome email,
no "Enrolled" badge, no certificate of enrollment PDF.
No ticket for enrollments before 14:03 or after 14:06.`, "support escalation SUP-2291"),
        h3("B. Đối soát: lượt đăng ký học so với receipt của service chứng chỉ"),
        code("sql", `
-- analytics warehouse (loads enroll.enrollments and cert.enrollment_receipts every 5 minutes)
SELECT date_trunc('minute', e.created_at) AS minute,
       count(*)                           AS enrolled,
       count(r.enrollment_id)             AS receipted
FROM   enroll.enrollments e
LEFT   JOIN cert.enrollment_receipts r ON r.enrollment_id = e.id
WHERE  e.created_at >= '2026-10-27 14:00' AND e.created_at < '2026-10-27 14:08'
GROUP  BY 1 ORDER BY 1;

       minute        | enrolled | receipted
---------------------+----------+-----------
 2026-10-27 14:00:00 |       29 |        29
 2026-10-27 14:01:00 |       34 |        34
 2026-10-27 14:02:00 |       33 |        33
 2026-10-27 14:03:00 |       31 |        22
 2026-10-27 14:04:00 |       28 |        14
 2026-10-27 14:05:00 |       30 |        16
 2026-10-27 14:06:00 |       27 |        27
 2026-10-27 14:07:00 |       32 |        32`, "warehouse query"),
        h3("C. Log của service đăng ký học"),
        code("text", `
14:04:12.481 INFO  POST /enrollments user=u_51207 course=postgres-performance
14:04:12.493 DEBUG tx COMMIT enrollment enr_88412 (12 ms)
14:04:17.498 WARN  publish enrollment.created failed for enr_88412:
                   BrokerTimeoutError: publish to enrollments timed out after 5000 ms
14:04:17.499 INFO  POST /enrollments 201 Created 5018 ms

$ grep -c "WARN  publish enrollment.created failed" enrollment-service-2026-10-27.log
37      (first 14:03:13.115, last 14:05:54.310)`, "enrollment-service, one request, then a count"),
        h3("D. Code"),
        p("Handler ở mục 1: transaction commit, rồi `await this.broker.publish(...)` chạy trong một `try`, và `catch` log một cảnh báo rồi trả về lượt đăng ký học, nên controller trả lời 201."),
        h3("E. Metric của broker và chính topic"),
        code("text", `
14:03:08  broker-2 restarted (node upgrade); leader election for partitions 1 and 4 of "enrollments"
14:05:55  all partitions of "enrollments" have a leader again

Producer errors, client enrollment-service    14:03: 9   14:04: 14   14:05: 14   14:06: 0
Records in, topic enrollments, per minute     14:02: 33  14:03: 22   14:04: 14   14:05: 16   14:06: 27
Consumer group certificate-service, max lag   14:00-14:10: 2 (no partition above 2)

$ search topic "enrollments" for keys of the 37 enrollments (offsets from 14:00 to 14:10)
0 records found`, "broker dashboard and a topic search"),

        h2("3. Đọc bằng chứng"),
        p("Mỗi mẩu một dòng, chỉ những gì nó cho thấy:"),
        bullets([
            "**A** cho biết tác động và khoảng thời gian: 37 người học, 14:03 tới 14:06, không ai ngoài khoảng đó.",
            "**B** cho thấy các lượt đăng ký học **có tồn tại** (chúng được đếm trong `enrolled`) và số receipt bị thiếu đúng bằng 9 + 14 + 14 = 37, tất cả nằm trong khoảng thời gian đó.",
            "**C** cho thấy trình tự của một request: COMMIT lúc .493, một lần publish timeout sau 5 giây, một cảnh báo, và **201 Created**. Số cảnh báo là 37, cái đầu và cái cuối đều nằm trong khoảng thời gian đó.",
            "**D** giải thích vì sao client không bao giờ thấy lỗi: `catch` nuốt lỗi publish sau khi commit đã xảy ra.",
            "**E** cho thấy một lần failover từ 14:03:08 tới 14:05:55, số lỗi producer cộng lại bằng 37, số record vào topic giảm đúng bằng những con số đó, một consumer chưa từng bị chậm, và **không có record nào** trong topic cho bất kỳ key nào trong 37 key.",
        ]),
        p("Hãy để ý những gì khớp nhau: 37 ticket, 37 receipt bị thiếu, 37 cảnh báo, 37 lỗi producer, 0 record trong topic. Event bị mất ở phía producer, trước broker, và các hàng trong database đã được commit khi điều đó xảy ra."),

        h2("4. Giả thuyết: một dual write, và lần failover rơi đúng vào khoảng hở"),
        p("Theo một request qua dòng thời gian:"),
        numbered([
            "Transaction insert lượt đăng ký học và COMMIT (C, 14:04:12.493). Từ thời điểm này lượt đăng ký học đã bền vững.",
            "Service publish. Partition của key này không có leader (E), và sau 5 giây client bỏ cuộc với một lần timeout.",
            "`catch` log một cảnh báo và trả về lượt đăng ký học. Controller trả lời 201 (C, D).",
            "Không có message nào tồn tại ở bất kỳ đâu cho lượt đăng ký học này (E: 0 record). Sẽ không có gì thử lại nó: thứ duy nhất ghi nhớ \"event này vẫn phải được gửi đi\" là request, và request đã kết thúc.",
        ]),
        p("Đây là thứ tự A của bài 1.1, commit rồi publish, và lần này thứ mở ra khoảng hở không phải một lần crash mà là một lần broker failover kéo dài ba phút. Một lần deploy, một lần bị OOM kill hoặc một trục trặc mạng giữa bước 1 và 2 cũng sẽ làm mất event theo cùng cách, thậm chí không để lại cảnh báo nào trong log."),
        h3("Loại bỏ những giả thuyết sai hấp dẫn"),
        bullets([
            "**\"Consumer chứng chỉ đã làm mất chúng trong lúc rebalance.\"** E cho biết consumer group chưa bao giờ chậm quá 2 message, và topic **không** chứa record nào cho 37 key. Một consumer không thể làm mất một message chưa từng được ghi. Đặt lại offset của nó sẽ replay những gì nó đã xử lý và không phân phối thêm gì mới.",
            "**\"Broker đã làm mất các lần ghi đã được ack.\"** Producer chưa bao giờ nhận được ack: C cho thấy một lần timeout, E cho thấy lỗi producer đúng trong những phút đó. Không có gì được ack rồi bị mất.",
            "**\"Bọc lần insert và lần publish trong một transaction.\"** Đó là code ngày ra mắt của bài 1.1: broker không tham gia transaction của PostgreSQL, nên nó đổi event bị mất lấy event ma, và nó sẽ làm mọi lượt đăng ký học thất bại suốt ba phút.",
            "**\"Thử lại lần publish năm lần.\"** Lần failover kéo dài 2 phút 47 giây; một request không thể chờ lâu như vậy, và một lần pod khởi động lại giữa COMMIT và lần thử đầu tiên vẫn làm mất event.",
        ]),
        callout("warning", "Timeout không có nghĩa là \"chưa được phân phối\"",
            "Ở đây lần tìm kiếm trên topic chứng minh 37 message chưa được ghi. Nói chung, một lần publish timeout là mơ hồ: broker có thể đã ghi message và ack có thể đã bị mất. Mọi bản sửa gửi lại sau một lần timeout đều phải tính tới bản trùng, đó là lý do các consumer khử trùng lặp theo event id."),

        h2("5. Chọn bản sửa"),
        p("Viết ra các yêu cầu từ bằng chứng trước khi chọn thiết kế:"),
        bullets([
            "Mọi lượt đăng ký học đã commit **cuối cùng** đều tạo ra `enrollment.created` của nó, kể cả khi broker sập trong vài phút và tiến trình khởi động lại giữa chừng.",
            "Không có event nào tồn tại cho một lượt đăng ký học chưa commit (không có event ma, bài 1.1).",
            "Việc đăng ký học không phụ thuộc vào việc broker đang chạy.",
            "Mỗi lượt đăng ký học tạo ra **một event logic**: nó có thể được phân phối nhiều lần, luôn với cùng event id, và service chứng chỉ bỏ qua một id nó đã xử lý.",
        ]),
        p("Một vòng lặp thử lại không đạt yêu cầu thứ nhất, publish bên trong transaction không đạt yêu cầu thứ hai và thứ ba, và một hàng đợi thử lại trong bộ nhớ tiến trình không đạt yêu cầu thứ nhất ngay khi pod khởi động lại. Transactional outbox đáp ứng cả bốn:"),
        code("sql", `
-- In the request: one transaction, two rows
BEGIN;
INSERT INTO enrollments (id, user_id, course_id, status) VALUES ($1, $2, $3, 'active');
INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, payload, status)
VALUES ($4, 'enrollment', $1, 'enrollment.created',
        jsonb_build_object('enrollmentId', $1, 'userId', $2, 'courseId', $3), 'pending');
COMMIT;

-- In the relay, every second: publish what is pending, oldest first
SELECT id, aggregate_id, event_type, payload FROM outbox
WHERE status = 'pending' ORDER BY id LIMIT 100;
-- publish each row with message id = outbox.id, then:
UPDATE outbox SET status = 'sent', sent_at = now() WHERE id = $1;`, "the outbox, in SQL"),
        p("Đi qua các trường hợp lỗi với nó. Một lần crash trước COMMIT không để lại hàng nào. Một lần crash sau COMMIT để lại một hàng outbox đang chờ, và relay publish nó sau khi khởi động lại. Một sự cố ngừng dịch vụ của broker để các hàng ở trạng thái chờ cho tới khi nó kết thúc. Một lần crash sau một lần publish và trước `UPDATE` sẽ publish lại hàng đó ở nhịp tiếp theo với **cùng id**, và consumer bỏ bản trùng. Relay là at-least-once; khử trùng lặp theo event id biến nó thành một event logic. Bài 1.3 thiết kế bảng outbox cho đúng và bài 2.1 làm relay an toàn khi chạy nhiều instance."),
        challenge("chal_quiz_dce_121"),

        h2("6. Thử thách: sự cố trong một file"),
        p("Code runner không có PostgreSQL và không có broker, nên file thử thách mang theo các bản thay thế nhỏ giữ lại những tính chất quan trọng. Bạn không cần đọc hết chúng:"),
        bullets([
            "**`db.tx(fn)`** chạy `fn` trên một bản sao của các bảng (`courses`, `enrollments`, `outbox`) và chỉ commit bản sao nếu `fn` trả về mà không throw, như một transaction. Throw `Rejected` bên trong nó sẽ rollback và trả lời 409.",
            "**`broker.publish(topic, message)`** nối message vào topic, hoặc throw `BrokerTimeout` khi broker đang sập, và không có gì được ghi.",
            "**Điểm crash.** Một bước kiểm thử có thể ghi `crash: \"beforeCommit\" | \"afterCommit\" | \"afterPublish\"`: tiến trình chết lần đầu tiên nó tới điểm đó. Runner khi đó khởi động lại service, làm mất mọi thứ giữ trong bộ nhớ. Một `catch` không cứu được một tiến trình đã chết: mọi lời gọi sau đó cũng throw `Crash`.",
            "**`ids.next(prefix)`** hoạt động như một sequence, `clock.now()` là một đồng hồ giả.",
            "**Runner** chạy các bước (enroll, nhịp relay, broker sập/chạy lại), in ra mỗi request enroll đã trả lời gì, rồi khởi động lại service, bật broker lên, chạy ba nhịp relay và in ra, với mỗi lượt đăng ký học đã commit, service chứng chỉ đã nhận bao nhiêu event khác nhau, bao nhiêu event không thuộc lượt đăng ký học đã commit nào, và còn bao nhiêu hàng outbox đang chờ.",
        ]),
        p("Chạy code khởi đầu trước: các bài kiểm thử công khai hiện `(missing)` cho những người học đăng ký học khi broker sập, cùng bằng chứng như truy vấn B. Sau đó sửa `enroll` và `relayOnce` sao cho mọi lượt đăng ký học đã commit kết thúc với đúng một event."),
        challenge("chal_coding_dce_122"),

        h2("7. Cách kiểm chứng bản sửa"),
        p("\"Log không còn cảnh báo\" không phải là kiểm chứng: code cũ cũng có những ngày yên ắng. Hãy kiểm chứng bất biến tại mọi điểm tiến trình có thể chết:"),
        bullets([
            "**Một bài kiểm thử điểm crash.** Với mỗi điểm crash (trước COMMIT, sau COMMIT, sau một lần relay publish, trước UPDATE của relay) và với broker sập trong một phần của lần chạy: enroll, khởi động lại, chạy relay cho tới khi không còn gì chờ, rồi assert mỗi lượt đăng ký học đã commit có một event id riêng và không có event nào cho các lượt đã rollback. Với code từ D, nó thất bại ở \"sau COMMIT\" và khi broker sập; với phiên bản outbox, nó đạt ở mọi điểm. Bài tập lập trình chính là bài kiểm thử này.",
            "**Truy vấn B như một phép kiểm tra thường trực.** Chạy đối soát vài phút một lần và cảnh báo khi `enrolled - receipted` vẫn lớn hơn không lâu hơn độ trễ bình thường của relay.",
            "**Sức khỏe của outbox.** Xuất số hàng đang chờ và tuổi của hàng cũ nhất. Trong lần failover tiếp theo, tuổi đó sẽ tăng lên vài phút rồi giảm về gần không sau đó, và B không có khoảng hở nào.",
            "**Sửa 37 trường hợp.** Khi outbox đã được đưa lên, insert một hàng outbox cho mỗi lượt đăng ký học mà B báo thiếu, trong một transaction, và để relay publish chúng. Chạy lại B: khoảng hở phải về không, và không người học nào được nhận email thứ hai.",
        ]),
        code("sql", `
-- One-off backfill for the incident window, after the outbox is deployed.
-- Run it once; check the count first (expect 37), then run B again.
INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, payload, status)
SELECT gen_random_uuid(), 'enrollment', e.id, 'enrollment.created',
       jsonb_build_object('enrollmentId', e.id, 'userId', e.user_id, 'courseId', e.course_id), 'pending'
FROM   enrollments e
WHERE  e.id = ANY($1::text[]);      -- the 37 ids reported by query B`, "backfill.sql"),

        h2("8. Lỗi thường gặp trong một sự cố mất event"),
        bullets([
            "**Debug consumer trước tiên.** Các tác động bị thiếu phía sau trông giống lỗi của consumer. Cách nhận ra: kiểm tra xem message có nằm trong topic hay không trước khi động vào offset của consumer.",
            "**Coi 201 là thành công.** Service trả lời 201 cho cả 37 người học. Cách nhận ra: liệt kê mọi side effect của một request và kiểm tra xem status code thực sự bao được những cái nào.",
            "**Chỉ sửa yếu tố kích hoạt.** \"Nâng cấp từng broker một\" hay \"tăng timeout của publish\" làm lần failover này nhỏ đi và không động gì tới crash và sự cố ngừng dịch vụ tiếp theo. Cách nhận ra: hỏi xem một lệnh `kill -9` giữa COMMIT và publish có còn làm mất event không.",
            "**Đưa lên một outbox relay tạo id mới cho mỗi lần publish.** Nếu relay tạo một message id mới mỗi lần nó gửi một hàng, một lần publish lại sau crash trở thành một event thứ hai, khác hẳn, và consumer không thể bỏ nó. Cách nhận ra: id truyền đi phải là id của hàng outbox.",
            "**Đánh dấu hàng đã gửi trước khi publish chúng.** Đó là at-most-once, lỗi ban đầu bị chuyển vào relay. Cách nhận ra: làm relay crash giữa UPDATE và lần publish trong một bài kiểm thử.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Event bị mất sau một lần commit thành công là một dual write: 37 ticket, 37 receipt bị thiếu, 37 cảnh báo, 37 lỗi producer và 0 record trong topic đặt chỗ mất mát vào giữa COMMIT và publish, không phải trong consumer.",
            "Cả thử lại lẫn publish bên trong transaction đều không lấp được khoảng hở; một transactional outbox ghi event trong cùng lần commit, và một relay publish nó ít nhất một lần với một id ổn định mà consumer dùng để khử trùng lặp.",
            "Chứng minh bằng một bài kiểm thử làm crash ở mọi bước và một truy vấn đối soát thường trực, rồi sửa khoảng thời gian sự cố bằng một lần backfill outbox.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Chris Richardson, Pattern: Transactional outbox - microservices.io/patterns/data/transactional-outbox.html",
            "Chris Richardson, Pattern: Idempotent consumer - microservices.io/patterns/communication-style/idempotent-consumer.html",
            "Tài liệu PostgreSQL: Logical Replication (lựa chọn CDC thay thế ở bài 4.3) - postgresql.org/docs/current/logical-replication.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết bản review sự cố",
            "Viết bản review sự cố như bạn sẽ đăng cho team nền tảng, tối đa một trang: tác động (ai, bao nhiêu người, khoảng thời gian nào, họ không nhận được gì), dòng thời gian từ 14:03:08 tới lần backfill, nguyên nhân gốc trong một câu, vì sao phản hồi 201 che giấu nó và vì sao review không phát hiện ra, bản sửa (outbox và relay, với bảo đảm at-least-once và việc consumer khử trùng lặp), bản sửa đã được kiểm chứng thế nào, và ba việc tiếp theo (ví dụ cảnh báo đối soát, metric tuổi của outbox và một bài kiểm thử điểm crash cho mọi lệnh có publish). Mỗi khẳng định nên trỏ tới một mẩu bằng chứng, từ A tới E."),
    ],
});
