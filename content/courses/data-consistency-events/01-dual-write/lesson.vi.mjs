// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Bài toán dual-write: hai hệ thống, một commit",
    description:
        "Sáu người học nhận được email chào mừng và huy hiệu \"Đã đăng ký học\" cho một khóa học họ chưa từng được đăng ký học: service đăng ký học đã publish enrollment.created bên trong transaction PostgreSQL của nó, rồi COMMIT thất bại. Bạn sẽ học vì sao một lần ghi vào database và một lần ghi vào broker không bao giờ có thể commit cùng nhau, vì sao cả hai thứ tự (commit rồi publish, publish rồi commit) đều thất bại, vì sao \"thử lại lần publish\" và \"publish bên trong transaction\" không lấp được khoảng hở, và những thiết kế nào lấp được: transactional outbox, change data capture và listen-to-yourself.",

    scenario: {
        role: "Lập trình viên backend, team đăng ký học, nền tảng học CodeDev",
        problem:
            "Thứ Hai 26 tháng 10, ngày ra mắt một khóa học premium mới với 500 chỗ. Tới chiều, bộ phận hỗ trợ có sáu ticket cùng một câu chuyện: \"Tôi nhận được email chào mừng và huy hiệu Đã đăng ký học, nhưng trang khóa học vẫn hiện nút Đăng ký ngay.\" Bảng enrollments không có hàng nào cho cả sáu người. Service chứng chỉ, nơi gửi email chào mừng và cấp huy hiệu khi nhận được enrollment.created, có receipt cho cả sáu.",
    },

    content: [
        h2("1. Sự cố: email chào mừng cho một lượt đăng ký học không tồn tại"),
        p("Service đăng ký học của CodeDev là một service NestJS với database PostgreSQL riêng. Khi người học đăng ký học, nó ghi lượt đăng ký học và báo cho phần còn lại của nền tảng bằng một event `enrollment.created` trên broker. Service chứng chỉ consume event đó để gửi email chào mừng và cấp huy hiệu \"Đã đăng ký học\"; các bài sau thêm bảng xếp hạng và ví. Vào ngày ra mắt, handler đăng ký học trông như sau:"),
        code("typescript", `
// enrollments/enrollment.service.ts (launch-day version)
async enroll(userId: string, courseId: string): Promise<Enrollment> {
  return this.db.transaction({ isolation: "serializable" }, async (tx) => {
    await this.assertSeatAvailable(tx, courseId);          // SELECT count(*) ... seats
    const enrollment = await tx.enrollments.insert({ userId, courseId, status: "active" });
    // Publish inside the transaction: "if the publish fails, the enrollment rolls back".
    await this.broker.publish("enrollments", {
      id: randomUUID(),
      key: enrollment.id,
      type: "enrollment.created",
      payload: { enrollmentId: enrollment.id, userId, courseId },
    });
    return enrollment;
  });                                                       // COMMIT happens here
}`, "enrollment.service.ts"),
        p("Lập luận của tác giả nằm trong comment, và nghe có vẻ đúng: đặt lần publish bên trong transaction, và một lần publish thất bại sẽ rollback lượt đăng ký học. Điều nó không bao quát là lỗi theo chiều ngược lại: lần publish thành công và lần **commit** thất bại."),

        h2("2. Đọc bằng chứng"),
        p("Cả sáu ticket đều rơi vào những phút đầu của buổi ra mắt, khi hàng trăm người học tranh nhau giành chỗ. Log của service cho một trong số đó:"),
        code("text", `
10:00:41.207 INFO  POST /enrollments user=u_40211 course=postgres-performance
10:00:41.219 DEBUG publish enrollment.created key=enr_70318 id=6f0c... acked (9 ms)
10:00:41.224 ERROR tx COMMIT failed: could not serialize access due to read/write dependencies
                   among transactions (SQLSTATE 40001)
10:00:41.225 INFO  POST /enrollments 409 Conflict "please try again" 18 ms`, "enrollment-service log"),
        code("sql", `
-- enrollments database
SELECT id, user_id, status FROM enrollments WHERE user_id = 'u_40211';
-- (0 rows)

-- certificate service database
SELECT event_id, enrollment_id, received_at FROM enrollment_receipts WHERE user_id = 'u_40211';
--  event_id  | enrollment_id |        received_at
-- -----------+---------------+----------------------------
--  6f0c...   | enr_70318     | 2026-10-26 10:00:41.233+00`, "the two databases disagree"),
        p("Đọc theo thứ tự. Broker **ack** event lúc .219. PostgreSQL **từ chối** commit lúc .224: dưới `SERIALIZABLE`, hai transaction cùng đếm số chỗ và cùng insert không thể cả hai cùng commit, nên một trong hai nhận SQLSTATE 40001 và bị rollback. Client nhận 409 và được bảo thử lại. Chín mili giây sau lần rollback, service chứng chỉ xử lý một event về `enr_70318`, một id giờ không tồn tại ở đâu trong database đăng ký học."),
        p("Không có gì bất thường trong code này, và không thành phần nào hoạt động sai. PostgreSQL làm đúng điều serializable isolation hứa hẹn, broker làm đúng điều một lần ack hứa hẹn, và consumer làm đúng điều event bảo nó. Lỗi nằm ở hình dạng của thao tác."),

        h2("3. Ý tưởng cốt lõi: hai commit không phải là một commit"),
        p("Một transaction database làm cho một tập các lần ghi **vào database đó** trở nên nguyên tử: tất cả cùng hiện ra lúc `COMMIT`, hoặc không cái nào. Broker là một hệ thống khác với độ bền riêng: khi nó ack một lần publish, message đã nằm trong log của nó, và không gì PostgreSQL làm sau đó có thể lấy nó ra. Một hành động nghiệp vụ ghi vào cả hai là một **dual write**: hai commit độc lập, cái này sau cái kia, với một khoảng hở giữa chúng mà trong đó tiến trình có thể crash, timeout hoặc bị trả lời \"không\"."),
        p("Chỉ có hai thứ tự, và bạn có thể liệt kê mọi chỗ một lần crash có thể rơi vào trong mỗi thứ tự:"),
        bullets([
            "**Thứ tự A: commit, rồi publish.** Một lần crash, một lần deploy, một lần bị OOM kill hoặc một lần broker timeout sau `COMMIT` và trước lần publish để lại một hàng không có event: một **event bị mất**. Người học đã được đăng ký học; không ai khác từng biết về điều đó.",
            "**Thứ tự B: publish, rồi commit** (đó thực chất là việc publish bên trong callback của transaction). Một lần commit thất bại, một lần vi phạm ràng buộc, một lỗi serialization hoặc một lần crash sau lần publish để lại một event không có hàng: một **event ma**. Mọi bên phía sau hành động dựa trên một điều chưa từng xảy ra.",
        ]),
        flow("gap", {
            "alt": "Một dòng thời gian với bốn làn. Ở thứ tự A, database commit ở mốc 10 và tiến trình crash ở mốc 40 trước khi broker nhận event: một event bị mất. Ở thứ tự B, broker nhận event ở mốc 60 và tiến trình crash ở mốc 90 trước khi commit: một event ma.",
            "caption": "Mỗi thứ tự có một điểm crash quan trọng: khoảng hở giữa hai lần ghi. Các mốc thời gian chỉ là ví dụ.",
            "text": {
                "title": "Khoảng hở giữa hai lần ghi",
                "steps.0.caption": "Thứ tự A: commit, rồi publish. Hàng được commit trước.",
                "steps.1.caption": "Tiến trình chết trước khi publish: hàng đã có, event thì không bao giờ có. Một event bị mất.",
                "steps.2.caption": "Thứ tự B: publish, rồi commit. Broker xác nhận event trước.",
                "steps.3.caption": "Lần commit thất bại hoặc tiến trình chết: event đã có, hàng thì không bao giờ có. Một event ma."
            }
        }),
        p("Cả hai thứ tự đều nhất quán khi không có gì thất bại, đó là lý do dual write qua được code review, qua được kiểm thử và chạy suốt nhiều tháng. Chúng thất bại đúng vào những ngày nhiều traffic nhất: deploy, failover, ra mắt."),
        h3("Vì sao \"cứ thử lại lần publish\" không lấp được khoảng hở"),
        bullets([
            "**Lần thử lại sống trong tiến trình có thể chết.** Một vòng lặp quanh `publish` không thể chạy sau khi pod bị kill giữa `COMMIT` và lần thử đầu tiên. Trạng thái \"event này vẫn phải được gửi đi\" chỉ nằm trong bộ nhớ.",
            "**Sự cố ngừng dịch vụ kéo dài hơn ngân sách thử lại.** Năm lần thử lại có backoff bao được vài giây; một lần broker failover hay một network partition kéo dài vài phút. Request không thể chờ lâu như vậy, nên vòng lặp bỏ cuộc và event vẫn bị mất.",
            "**Một lần timeout là mơ hồ.** Một lần publish bị timeout có thể đã hoặc chưa nằm trong log của broker. Thử lại nó có thể tạo ra bản sao thứ hai, nên dù thế nào consumer cũng phải xử lý được bản trùng (chương 2).",
        ]),
        h3("Vì sao \"publish bên trong transaction\" không lấp được khoảng hở"),
        bullets([
            "**Broker không tham gia transaction PostgreSQL.** Rollback hoàn tác các hàng; nó không thể với vào log của broker. Đó chính là sự cố ở trên: thứ tự B khoác áo thứ tự A.",
            "**Nó giữ transaction mở xuyên qua một lời gọi mạng.** Lock trên hàng và một connection trong pool bị chiếm suốt lần publish. Khi broker chậm lại, database đăng ký học hết connection.",
            "**Nó ràng buộc tính sẵn sàng.** Nếu broker sập, không ai đăng ký học được, dù database vẫn ổn. Broker đã trở thành một phụ thuộc cứng của đường ghi.",
        ]),
        callout("info", "Còn two-phase commit thì sao?",
            "XA / two-phase commit có thể làm hai resource manager commit cùng nhau, và PostgreSQL hỗ trợ PREPARE TRANSACTION. Nhưng các broker phổ biến (Kafka, SQS, hầu hết các thiết lập RabbitMQ) không tham gia XA với PostgreSQL, và ở nơi có coordinator thì nó thêm một giao thức chặn, các transaction lơ lửng (in-doubt) phải khôi phục bằng tay và độ trễ trên mọi lần ghi. Trên thực tế, các team bỏ lần ghi thứ hai ra khỏi request."),
        h3("Khi nào dual write chấp nhận được"),
        p("Không phải message nào cũng đáng một pattern. Nếu thỉnh thoảng mất một event là vô hại và không gì khác phụ thuộc vào nó (một ping analytics, một lần làm ấm cache, một bộ đếm \"có người vừa xem khóa học này\"), hãy commit rồi publish, log lỗi, và đi tiếp. Câu hỏi cần đặt ra là: **nếu event này bị mất hoặc xuất hiện mà không có hàng của nó, ai nhận ra và cái giá là gì?** Với một lượt đăng ký học cấp huy hiệu, gửi email và, về sau, cấp chứng chỉ, câu trả lời là: người học, bộ phận hỗ trợ và team tài chính."),

        h2("4. Các lựa chọn sửa"),
        p("Mọi bản sửa hiệu quả đều có cùng một ý tưởng: request thực hiện **một** lần ghi bền vững, và hệ thống thứ hai được cập nhật từ lần ghi đó về sau, bởi một thứ có thể thử lại an toàn. Chúng khác nhau ở chỗ lần ghi đó là gì."),
        bullets([
            "**Transactional outbox.** Request ghi hàng nghiệp vụ và một hàng `outbox` mô tả event, trong cùng một transaction PostgreSQL. Một relay riêng đọc các hàng outbox đang chờ, publish chúng và đánh dấu đã gửi. Một lần crash ở bất kỳ đâu để lại hoặc cả hai hàng hoặc không hàng nào, và các hàng đang chờ sống sót qua lần khởi động lại. Cái giá: một bảng, một tiến trình relay, phân phối at-least-once (consumer khử trùng lặp). Bài 1.3 và 2.1.",
            "**Change data capture (CDC).** Một connector như Debezium đọc write-ahead log của PostgreSQL qua logical replication và biến các thay đổi đã commit thành event. Chỉ dữ liệu đã commit mới tới được log, nên không có event ma. Cái giá: các replication slot phải vận hành, event có hình dạng của hàng trừ khi bạn capture một bảng outbox, và một connector trở thành hạ tầng quan trọng. Bài 4.3.",
            "**Listen to yourself.** Request chỉ publish event; service consume chính event của nó và ghi database từ event đó, như mọi consumer khác. Lần ghi duy nhất là broker. Cái giá: service không đọc được lần ghi của chính nó ngay sau request (người học có thể chưa thấy \"Đã đăng ký học\" trong chốc lát), và phần validate cần đến database (còn chỗ hay không) trở nên khó hơn.",
        ]),
        p("Với CodeDev, outbox là mặc định: nó giữ phần validate và lần ghi nghiệp vụ trong một transaction PostgreSQL, không cần hạ tầng mới ngoài một relay, và nội dung event do team thiết kế, không suy ra từ một hàng. Bối cảnh của bài tiếp theo cho thấy nửa còn lại của sự cố này, thứ tự A, và bản sửa của nó."),
        challenge("chal_quiz_dce_111"),

        h2("5. Ví dụ minh họa: liệt kê các điểm crash"),
        p("Bạn không cần broker để thấy vấn đề; bạn cần thôi nghĩ về đường suôn sẻ. Chương trình nhỏ này mô hình hóa hai lần ghi thành các bước và làm tiến trình crash trước mỗi bước, cho cả hai thứ tự. Chạy nó bằng Node 22+ (`node --experimental-strip-types dual-write-sim.ts`) hoặc bằng `npx tsx`:"),
        code("typescript", `
// dual-write-sim.ts: every place a crash can land, for both orders of the two writes
type World = { row: boolean; event: boolean };
type Step = { name: string; apply: (w: World) => void };

const commit: Step = { name: "COMMIT enrollment", apply: (w) => { w.row = true; } };
const publish: Step = { name: "publish enrollment.created", apply: (w) => { w.event = true; } };

function explore(label: string, order: Step[]): void {
    console.log(label);
    for (let crashAt = 0; crashAt <= order.length; crashAt++) {
        const w: World = { row: false, event: false };
        for (const step of order.slice(0, crashAt)) step.apply(w);
        const where = crashAt < order.length ? \`crash before "\${order[crashAt].name}"\` : "no crash";
        const verdict = w.row === w.event ? "consistent" : w.row ? "LOST EVENT" : "GHOST EVENT";
        console.log(\`  \${where.padEnd(44)} row=\${w.row} event=\${w.event}  \${verdict}\`);
    }
}

explore("Order A: commit, then publish", [commit, publish]);
explore("Order B: publish, then commit", [publish, commit]);`, "dual-write-sim.ts"),
        code("text", `
Order A: commit, then publish
  crash before "COMMIT enrollment"             row=false event=false  consistent
  crash before "publish enrollment.created"    row=true event=false  LOST EVENT
  no crash                                     row=true event=true  consistent
Order B: publish, then commit
  crash before "publish enrollment.created"    row=false event=false  consistent
  crash before "COMMIT enrollment"             row=false event=true  GHOST EVENT
  no crash                                     row=true event=true  consistent`, "output"),
        p("Mỗi thứ tự có đúng một điểm crash xấu, và đó là khoảng hở giữa hai lần ghi. Thêm lần thử lại là thêm các bước sau khoảng hở, không phải bên trong nó; chuyển lần publish vào callback của transaction chỉ biến thứ tự A thành thứ tự B. Với outbox, request chỉ có một bước, `COMMIT enrollment + outbox row`, nên không có khoảng hở nào để crash vào; lần publish chuyển sang một relay có thể lặp lại nó cho tới khi thành công."),

        h2("6. Cách kiểm chứng"),
        p("Dual write vô hình với các bài kiểm thử thông thường vì các bài kiểm thử thông thường không bao giờ crash. Hãy kiểm chứng bằng những phép kiểm tra tạo ra hoặc đo được khoảng hở:"),
        bullets([
            "**Một bài kiểm thử điểm crash.** Bọc database và broker trong các fake có thể thất bại hoặc \"kill tiến trình\" tại một điểm được đặt tên (trước commit, sau commit, sau publish), chạy lệnh một lần cho mỗi điểm, khởi động lại, và assert bất biến: mọi hàng đã commit có đúng một event (theo event id) và không có event nào tồn tại mà không có hàng của nó. Bài 1.2 dựng bài kiểm thử này.",
            "**Một truy vấn đối soát.** So sánh những gì phía nguồn đã commit với những gì consumer đã nhận, theo từng phút. Con số luôn bằng 0 là bằng chứng; bất kỳ chênh lệch nào là một event bị mất hoặc event ma kèm một timestamp bạn có thể đối chiếu với log.",
            "**Đọc code tìm một lời gọi mạng giữa hai commit.** `await broker.publish`, `await fetch`, `await queue.send` cạnh một `COMMIT` (trước nó, sau nó, hoặc bên trong callback của transaction) là một dual write cho tới khi chứng minh được điều ngược lại.",
        ]),
        code("sql", `
-- Ghost events: receipts whose enrollment does not exist (run where both are visible,
-- e.g. the analytics warehouse that loads both tables)
SELECT r.event_id, r.enrollment_id, r.received_at
FROM   cert.enrollment_receipts r
LEFT   JOIN enroll.enrollments e ON e.id = r.enrollment_id
WHERE  e.id IS NULL
  AND  r.received_at >= now() - interval '1 day';`, "reconciliation.sql"),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Tin vào callback của transaction.** Code bên trong `db.transaction(async (tx) => ...)` trông có vẻ thuộc transaction, nhưng chỉ những lời gọi đi qua `tx` mới thuộc. Cách nhận ra: mọi lời gọi trong callback không nhận `tx` (một broker, một HTTP client, một repository khác) đều nằm ngoài transaction.",
            "**Coi một lỗi 4xx hay một lần rollback là \"không có gì xảy ra\".** Request trong sự cố trả về 409 mà vẫn phát ra một event. Cách nhận ra: với mọi đường lỗi của một lệnh, hãy hỏi side effect nào đã rời khỏi tiến trình.",
            "**Dùng vòng lặp thử lại làm bản sửa.** Nó thu hẹp cửa sổ với các trục trặc ngắn và không động gì tới crash hay sự cố ngừng dịch vụ kéo dài. Cách nhận ra: kill tiến trình giữa `COMMIT` và lần thử đầu tiên trong một bài kiểm thử; event không bao giờ xuất hiện.",
            "**Nuốt lỗi publish.** `catch (err) { logger.warn(...) }` biến một event bị mất thành một phản hồi 201 mà không ai điều tra. Cách nhận ra: đếm số cảnh báo đó; mỗi cái là một hành động nghiệp vụ mà phần còn lại của nền tảng chưa từng biết.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một dual write (database + broker trong một request) có khoảng hở giữa hai commit độc lập; commit-rồi-publish làm mất event, publish-rồi-commit tạo event ma, và publish bên trong callback của transaction chính là publish-rồi-commit.",
            "Thử lại không thể bao được một lần crash hay một sự cố ngừng dịch vụ dài hơn request, và PostgreSQL không thể rollback broker; two-phase commit hiếm khi có sẵn hoặc đáng dùng.",
            "Mỗi request chỉ thực hiện một lần ghi bền vững và lan truyền nó về sau bằng một thứ có thể thử lại: một transactional outbox (mặc định của CodeDev), CDC, hoặc listen-to-yourself. Chứng minh bằng một bài kiểm thử điểm crash và một truy vấn đối soát.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Chris Richardson, Pattern: Transactional outbox - microservices.io/patterns/data/transactional-outbox.html",
            "Tài liệu PostgreSQL: Transaction Isolation, Serializable Isolation Level (SQLSTATE 40001) - postgresql.org/docs/current/transaction-iso.html",
            "Tài liệu PostgreSQL: Logical Replication - postgresql.org/docs/current/logical-replication.html",
        ]),
    ],
});
