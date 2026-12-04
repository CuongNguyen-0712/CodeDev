// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Inbox: khử trùng lặp phía consumer",
    description:
        "Dashboard của khóa học SQL for Analysts báo đã cấp 1.312 chứng chỉ; bảng certificates có 1.207. Mỗi lần rolling deploy consumer bộ đếm đều kill nó giữa lần commit database và lần ack, và broker phân phối lại những message đó. Bạn sẽ học vì sao phân phối at-least-once biến bản trùng thành một input bình thường, khi nào một tác động vốn đã idempotent và không cần gì thêm, cách một bảng inbox được ghi trong cùng transaction với tác động biến các lần phân phối lại thành no-op kể cả khi hai consumer chạy đua, nên khử trùng lặp theo id nào, và inbox phải ghi nhớ bao lâu.",

    scenario: {
        role: "Lập trình viên backend, chứng chỉ và analytics, nền tảng học CodeDev",
        problem:
            "Giảng viên so sánh bộ đếm chứng chỉ trên dashboard khóa học của họ với danh sách chứng chỉ và báo rằng bộ đếm quá cao: 1.312 so với 1.207 cho SQL for Analysts, và chênh lệch tương tự ở mọi khóa học phổ biến. Các bộ đếm được duy trì bởi consumer certificate-counters, cộng 1 cho mỗi event certificate.issued. Chênh lệch tăng thêm vài chục sau mỗi lần deploy consumer đó, và dashboard của broker hiện các message được phân phối lại đúng vào những thời điểm đó.",
    },

    content: [
        h2("1. Sự cố: một bộ đếm tăng lên sau mỗi lần deploy"),
        p("Consumer rất ngắn. Đó là kiểu handler phần lớn chúng ta đều từng viết:"),
        code("typescript", `
// certificate-counters/consumer.ts
broker.subscribe("certificate-events", async (msg) => {
  if (msg.type !== "certificate.issued") return msg.ack();
  await pg.query(
    "UPDATE course_stats SET certificates = certificates + 1 WHERE course_id = $1",
    [msg.payload.courseId],
  );
  await msg.ack();
});`, "consumer.ts (as deployed)"),
        p("Nó ack sau lần ghi database, đó là thứ tự đúng: ack trước sẽ làm mất chứng chỉ khi tiến trình chết trước lệnh UPDATE. Nhưng một tiến trình cũng có thể chết sau khi UPDATE commit và trước khi ack tới broker. Khi đó broker chỉ biết message chưa được ack, và nó làm điều một broker at-least-once phải làm: phân phối lại. Lệnh UPDATE chạy lần thứ hai."),

        h2("2. Đọc bằng chứng"),
        p("Đầu tiên, đo sai lệch so với nguồn dữ liệu gốc. Bảng certificates do service chứng chỉ ghi và có một hàng cho mỗi chứng chỉ, nên đó là con số bộ đếm phải khớp:"),
        code("sql", `
SELECT s.course_id, s.certificates AS counter, count(c.id) AS actual,
       s.certificates - count(c.id) AS drift
FROM course_stats s
LEFT JOIN certificates c ON c.course_id = s.course_id
GROUP BY s.course_id, s.certificates
HAVING s.certificates <> count(c.id)
ORDER BY drift DESC;

 course_id      | counter | actual | drift
----------------+---------+--------+-------
 sql-analysts   |    1312 |   1207 |   105
 react-201      |     884 |    861 |    23`, "drift query"),
        p("Sau đó tìm xem các lần cộng thừa xảy ra khi nào. Consumer log message id mà nó xử lý. Nhóm log theo id cho thấy cùng một id được xử lý hai lần, cách nhau vài giây, bởi các pod khác nhau:"),
        code("text", `
14:02:11.402  certificate-counters-5c8d-x  handled m-30117 course=sql-analysts
14:02:11.950  kubelet                      Stopping container certificate-counters (rolling update)
14:02:41.951  kubelet                      Killing container with grace period 30s exceeded
14:02:44.318  certificate-counters-6f1a-q  handled m-30117 course=sql-analysts  redelivered=true`, "consumer and kubelet logs"),
        p("Pod cũ đã commit lệnh UPDATE cho m-30117, được yêu cầu dừng, không ack xong trong khoảng ân hạn và bị kill. Pod mới nhận cùng message đó, được broker gắn cờ là phân phối lại, và đếm nó thêm lần nữa. Một lần tắt êm (graceful shutdown) ngừng consume và ack các message đang xử lý làm chuyện này hiếm hơn. Nó không thể làm chuyện này không xảy ra: OOM kill, lỗi node và network partition giữa consumer và broker tạo ra cùng một dòng thời gian."),

        h2("3. Bản trùng là input, không phải tai nạn"),
        p("Chương 1 và bài 2.1 cố ý chọn at-least-once: outbox relay publish lại sau một lần crash, và broker phân phối lại cho tới khi nhận được ack. Bản trùng đến từ cả hai phía, nên mọi consumer đều phải trả lời một câu hỏi: **chuyện gì xảy ra nếu chính message này được xử lý hai lần?** Có ba câu trả lời trung thực."),
        h3("Câu trả lời 1: tác động vốn đã idempotent"),
        p("Một số tác động cho cùng kết quả dù chạy bao nhiêu lần. Hãy ưu tiên chúng mỗi khi nghiệp vụ cho phép, vì chúng không cần bảng nào thêm:"),
        bullets([
            "**Gán một giá trị thay vì cộng thêm vào nó.** `UPDATE enrollments SET status = 'completed' WHERE id = $1` là idempotent; `progress = progress + 10` thì không.",
            "**Insert theo một business key có ràng buộc unique.** `INSERT INTO certificates (user_id, course_id, ...) ON CONFLICT (user_id, course_id) DO NOTHING` cấp một chứng chỉ cho mỗi người dùng và khóa học dù event đến bao nhiêu lần.",
            "**Suy ra thay vì đếm.** Bộ đếm có thể là `SELECT count(*) FROM certificates WHERE course_id = $1`, hoặc một materialized view được làm mới theo lịch, nếu dashboard chấp nhận được truy vấn đó hoặc một độ trễ ngắn.",
        ]),
        h3("Câu trả lời 2: một inbox được ghi cùng với tác động"),
        p("Khi tác động là một phép cộng, một lần nối thêm, hay bất cứ thứ gì thay đổi thêm sau mỗi lần chạy, hãy ghi lại rằng bạn đã xử lý message, và làm điều đó **trong cùng transaction database với tác động**. Đó là inbox: một bảng các message id đã xử lý với một unique key. Hoặc tác động và hàng inbox cùng commit, và mọi bản sao sau đó của message tìm thấy hàng và không thay đổi gì, hoặc không cái nào commit và bản sao tiếp theo được xử lý như bản đầu tiên."),
        flow("inbox", {
            "alt": "Một consumer xử lý mỗi message certificate.issued trong một transaction PostgreSQL cùng với một hàng inbox. Bản sao đầu tiên insert hàng inbox và cập nhật bộ đếm. Bản sao được giao lại thấy id trong inbox, trả về 0 hàng và không thay đổi gì.",
            "caption": "Hàng inbox và bộ đếm commit cùng nhau, nên một bản sao được giao lại không thay đổi gì.",
            "text": {
                "title": "Một bản trùng gặp inbox",
                "links.consumer-db": "một transaction",
                "steps.0.caption": "Một message certificate.issued nằm trên topic. Consumer xử lý mỗi bản sao trong một transaction.",
                "steps.1.caption": "Bản sao đầu tiên đến nơi.",
                "steps.1.effect": "bản sao đầu tiên",
                "steps.2.caption": "INSERT vào inbox trả về 1 hàng, nên bộ đếm được cập nhật trong cùng transaction. Cả hai commit cùng nhau.",
                "steps.2.effect": "hàng inbox + bộ đếm",
                "steps.3.caption": "Tiến trình chết trước khi ack, nên broker giao lại cùng message đó.",
                "steps.4.caption": "INSERT thấy id đã có trong inbox và trả về 0 hàng. Consumer không thay đổi gì và ack.",
                "steps.4.effect": "id đã có: bỏ qua"
            }
        }),
        h3("Câu trả lời 3: tác động nằm ngoài database của bạn"),
        p("Một inbox không thể nguyên tử cùng một lời gọi tới nhà cung cấp email hay một API thanh toán. Ở đó, hãy dùng cơ chế idempotency riêng của hệ thống kia (một idempotency key suy ra từ message id, nếu API hỗ trợ), hoặc ghi lại lời gọi trước và sau, rồi chấp nhận và giám sát một bản trùng hiếm hoi. Đừng giả vờ rằng một inbox trong PostgreSQL làm cho một lời gọi HTTP chỉ xảy ra một lần."),
        callout("info", "Khử trùng lặp theo id nào",
            "Dùng một id do producer gán một lần cho mỗi event và mọi bản sao đều mang theo: id của hàng outbox từ bài 2.1, hoặc một UUID của event được ghi vào hàng outbox. Không dùng delivery tag của broker, thứ thay đổi ở mỗi lần phân phối lại trong một số broker, và không chỉ dùng offset: khi outbox relay publish cùng một hàng hai lần sau một lần crash, hai bản sao là hai message ở hai offset khác nhau với cùng event id. Hãy kiểm tra broker của bạn bảo đảm gì về các message được phân phối lại trước khi xây dựa trên metadata của nó."),

        h3("Vì sao phép kiểm tra phải nằm trong transaction"),
        p("Một phép kiểm tra ở bước riêng để lại một khoảng hở. \"SELECT id; nếu không có thì UPDATE và INSERT\" để hai consumer nhận cùng một message trong lúc rebalance cùng thấy \"không có\" và cùng áp dụng tác động. Một cache đặt trước database (một lệnh Redis `SET NX` trên message id) còn tệ hơn: key và lệnh UPDATE nằm ở hai store khác nhau, nên một lần crash giữa chúng hoặc làm mất event (key đã ghi, UPDATE chưa) hoặc đếm nó hai lần (UPDATE đã ghi, key chưa), tùy thứ tự bạn chọn."),
        p("Hãy để database quyết định. Với một primary key trên inbox, `INSERT ... ON CONFLICT DO NOTHING` trả về 1 hàng lần đầu và 0 hàng cho mọi bản sao sau đó. Nếu hai phiên insert cùng một id cùng lúc, phiên thứ hai chờ transaction thứ nhất: nếu nó commit, phiên thứ hai nhận 0 hàng; nếu nó rollback, phiên thứ hai insert. Số hàng chính là câu trả lời, kể cả khi có race."),

        h3("Inbox ghi nhớ bao lâu?"),
        p("Inbox tăng thêm một hàng cho mỗi message. Bạn phải xóa các hàng cũ, và ngay khi bạn xóa, một bản sao của message đó sẽ được xử lý như mới. Vì vậy thời hạn lưu giữ là một hợp đồng: **inbox chỉ khử trùng lặp bên trong window lưu giữ của nó.** Hãy chọn một window dài hơn mọi độ trễ mà sau đó một bản sao vẫn có thể tới: độ trễ phân phối lại của broker, các dead-letter queue được replay bằng tay, và đặc biệt là các lần replay từ một broker dạng log giữ event trong nhiều ngày (bài 3.2). Nếu topic giữ 7 ngày còn inbox giữ 3, một lần replay từ ngày thứ 5 sẽ đi thẳng qua."),

        challenge("chal_quiz_dce_221"),

        h2("4. Ví dụ minh họa: inbox trong PostgreSQL"),
        p("Một bảng inbox có thể phục vụ nhiều consumer trong cùng database nếu key bao gồm tên consumer: cùng một event là mới với bộ đếm và, riêng biệt, cũng mới với bảng xếp hạng."),
        code("sql", `
CREATE TABLE inbox (
  consumer     text        NOT NULL,
  message_id   text        NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer, message_id)
);
CREATE INDEX inbox_processed_at ON inbox (processed_at);`, "migration"),
        code("typescript", `
broker.subscribe("certificate-events", async (msg) => {
  if (msg.type !== "certificate.issued") return msg.ack();
  if (!msg.id || !msg.payload?.courseId) {
    logger.warn({ msg }, "invalid certificate.issued, sent to dead letter");
    return msg.ack();                       // never retry a message that cannot succeed
  }
  await pg.transaction(async (tx) => {
    const first = await tx.query(
      "INSERT INTO inbox (consumer, message_id) VALUES ('certificate-counters', $1) ON CONFLICT DO NOTHING",
      [msg.id],
    );
    if (first.rowCount === 0) {
      metrics.duplicatesSkipped.inc({ consumer: "certificate-counters" });
      return;                               // already counted: change nothing
    }
    await tx.query(
      "UPDATE course_stats SET certificates = certificates + 1 WHERE course_id = $1",
      [msg.payload.courseId],
    );
  });
  await msg.ack();                          // only after the commit
});`, "consumer.ts (with an inbox)"),
        p("Giờ một lần crash ở bất kỳ điểm nào cũng có kết cục an toàn. Trước commit: không có gì được ghi, message đến lại và được đếm một lần. Sau commit và trước ack: message đến lại, lần insert trả về 0 hàng, và handler ack mà không đếm. Hai consumer cùng lúc: primary key quyết định."),
        p("Việc dọn dẹp chạy theo lịch, theo từng lô, để nó không bao giờ giữ lock lâu hay tạo ra một transaction khổng lồ:"),
        code("sql", `
-- run every few minutes until it deletes 0 rows
DELETE FROM inbox
WHERE ctid IN (
  SELECT ctid FROM inbox
  WHERE processed_at < now() - interval '14 days'
  LIMIT 10000
);`, "inbox cleanup"),
        p("Ở lưu lượng cao, hãy partition inbox theo ngày và drop nguyên partition thay vào đó; xóa từng hàng để lại các dead tuple cho vacuum dọn. Cách nào cũng vậy, hãy ghi thời hạn lưu giữ ra cạnh thời hạn lưu giữ của broker và lần replay dài nhất bạn hỗ trợ, để người tiếp theo rút ngắn một trong số đó sẽ thấy cái còn lại."),
        p("Xây cùng consumer đó trên một database in-memory mà `tx` chỉ commit một bản sao khi callback trả về. Các bài kiểm thử làm tiến trình crash ngay trước hoặc ngay sau commit, khởi động một consumer mới sau lần crash, đẩy một đồng hồ giả lên phía trước và chạy dọn dẹp ở ranh giới thời hạn lưu giữ."),
        challenge("chal_coding_dce_222"),

        h2("5. Cách kiểm chứng việc khử trùng lặp"),
        bullets([
            "**Các bài kiểm thử cố ý phân phối bản trùng:** cùng một message hai lần, một lần crash sau commit kèm lần phân phối lại, một lần crash trước commit kèm lần phân phối lại, một bản trùng sau khi dọn dẹp. Mỗi trường hợp là một dòng input với một broker giả.",
            "**Truy vấn sai lệch ở mục 2, chạy theo lịch.** Bộ đếm trừ nguồn dữ liệu gốc phải luôn bằng 0. Bất kỳ giá trị nào khác là một bản trùng bị bỏ sót, một event bị mất hoặc một lỗi ở chỗ khác, và đó là input cho đối soát (bài 4.2).",
            "**Một metric bản trùng.** Đếm các lần insert trả về 0 hàng theo từng consumer. Một dòng nhỏ đều đặn là bình thường; một đợt tăng vọt sau deploy xác nhận inbox đang làm đúng việc, và một giá trị đúng bằng 0 suốt nhiều tuần thì đáng xem xét (đường này có được kiểm thử chút nào không?).",
            "**Kill consumer giữa commit và ack trên staging.** Gửi một đợt event dồn dập, `kill -9` consumer giữa chừng, và kiểm tra rằng các bộ đếm vẫn bằng số chứng chỉ.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Bản ghi khử trùng lặp nằm ở một store khác với tác động.** Redis, một file cục bộ hay một Set trong bộ nhớ cạnh một lần ghi PostgreSQL. Cách nhận ra: hai lần ghi vào hai hệ thống trong handler, hoặc một Set trống sau mỗi lần khởi động lại.",
            "**Kiểm tra và insert trong hai bước.** `SELECT ... WHERE message_id = $1` rồi mới tới một lệnh INSERT. Cách nhận ra: inbox không có unique key, hoặc code bỏ qua số hàng của lần insert.",
            "**Hàng inbox và tác động nằm ở hai transaction riêng.** Dù cái nào commit trước, một lần crash giữa chúng cũng làm mất event hoặc nhân đôi nó. Cách nhận ra: hai khối `transaction(...)`, hoặc các câu lệnh autocommit, cho mỗi message.",
            "**Khử trùng lặp theo một thuộc tính của lần phân phối.** Delivery tag và receipt handle thay đổi khi phân phối lại; offset khác nhau với một event được publish lại. Cách nhận ra: key của inbox lấy từ metadata của broker thay vì từ chính event.",
            "**Thời hạn lưu giữ ngắn hơn lần replay dài nhất.** Cách nhận ra: bản trùng xuất hiện sau khi replay một topic hay một dead-letter queue, trong khi traffic bình thường thì sạch.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Phân phối at-least-once biến bản trùng thành một input bình thường. Trước tiên hãy hỏi liệu tác động có tự idempotent được không (gán thay vì cộng, insert theo business key); khi đó không cần inbox.",
            "Nếu không, hãy ghi event id vào một bảng inbox trong cùng transaction với tác động, để primary key quyết định (`ON CONFLICT DO NOTHING`, 0 hàng = bản trùng), và chỉ ack sau commit.",
            "Inbox chỉ khử trùng lặp bên trong window lưu giữ của nó: chọn window dài hơn mọi lần phân phối lại hay replay bạn hỗ trợ, dọn dẹp theo lô, và giám sát sai lệch và bản trùng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Chris Richardson, Pattern: Idempotent Consumer - microservices.io/patterns/communication-style/idempotent-consumer.html",
            "Tài liệu PostgreSQL: INSERT, ON CONFLICT clause (và ghi chú về các lần insert đồng thời cùng một key) - postgresql.org/docs/current/sql-insert.html",
            "Tài liệu của broker bạn dùng về ack và phân phối lại (RabbitMQ consumer acknowledgements, Kafka consumer offsets, SQS visibility timeout): hãy kiểm tra đúng phiên bản bạn đang chạy",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Mở hai phiên psql và chạy lần insert inbox cho cùng một message id ở cả hai mà chưa commit phiên đầu; rồi commit, và thử lại với một lần rollback. Ghi lại mỗi phiên báo gì. Sau đó liệt kê các consumer trong hệ thống của chính bạn, đánh dấu tác động nào vốn đã idempotent và tác động nào cần inbox, và ghi thời hạn lưu giữ mỗi inbox cần cạnh thời hạn lưu giữ của broker."),
    ],
});
