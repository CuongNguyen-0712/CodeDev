// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Tìm lỗi của AI: consumer cộng điểm hai lần",
    description:
        "Một trợ lý AI viết consumer của ví chỉ trong một prompt: validate event, cộng điểm trong một transaction, kiểm thử xanh. Sau một lần rebalance, điểm của người học bị nhân đôi. Bạn sẽ học cách đọc một consumer theo cách broker sẽ chạy nó, vì sao balance = balance + amount là lỗi còn transaction không phải bản sửa, những bản sửa tiếp theo mà trợ lý hay đưa ra và vì sao chúng thất bại (một Set trong bộ nhớ, Redis, offset, khử trùng lặp theo user và amount), hai thiết kế hiệu quả (một inbox hoặc một sổ cái có key là event id), cách sửa lại số dư, và lần sau nên yêu cầu gì trong prompt.",

    scenario: {
        role: "Lập trình viên backend kiêm người review code, điểm và ví, nền tảng học CodeDev",
        problem:
            "Thứ Hai lúc 10:00, một lần deploy khởi động lại các consumer ví và consumer group rebalance. Tới trưa, bộ phận hỗ trợ có 41 ticket nói \"điểm của tôi bị nhân đôi\", và bảng xếp hạng tuần, xếp hạng theo số dư ví, có những người dẫn đầu mới. Consumer ví được viết hai tuần trước bằng một trợ lý lập trình AI và được phê duyệt vì các bài kiểm thử của nó đạt và code trông cẩn thận: có validate, có transaction, có handler định kiểu.",
    },

    content: [
        h2("1. Sự cố: một consumer trông có vẻ cẩn thận"),
        p("Yêu cầu gửi cho trợ lý chỉ có một câu: \"Viết một consumer cộng điểm từ các event `points.awarded` vào số dư ví.\" Đây là thứ nó tạo ra, kèm một bài kiểm thử cho mỗi nhánh:"),
        code("typescript", `
// wallet/points-awarded.consumer.ts
@Injectable()
export class PointsAwardedConsumer {
  constructor(private readonly db: DataSource) {}

  @EventPattern("points.awarded")
  async handle(@Payload() event: PointsAwarded): Promise<void> {
    if (!event.userId || !Number.isInteger(event.amount) || event.amount <= 0) {
      this.logger.warn({ event }, "invalid points.awarded");
      return;
    }
    await this.db.transaction(async (tx) => {
      await tx.query(
        "UPDATE wallets SET balance = balance + $2 WHERE user_id = $1",
        [event.userId, event.amount],
      );
    });
  }
}`, "points-awarded.consumer.ts (as merged)"),
        p("Riêng từng phần thì không có gì sai. Phần validate hợp lý, transaction là thật, SQL được tham số hóa. Các bài kiểm thử phân phối mỗi event một lần và kiểm tra số dư, đúng như yêu cầu đã đặt ra. Vấn đề nằm ở điều yêu cầu không nói: broker phân phối mỗi event **ít nhất** một lần."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Consumer client commit offset định kỳ, vài giây một lần, sau khi xử lý. Đây là một partition quanh thời điểm deploy, lấy từ log của consumer:"),
        code("text", `
10:00:05.000  wallet-1  points-3: processed up to 4812, committed offset 4813
10:00:06.200  wallet-1  points-3: processed 4813, 4814, 4815
10:00:07.010  wallet-1  SIGTERM, left the group without committing
10:00:09.480  wallet-2  assigned points-3, starting at offset 4813
10:00:09.512  wallet-2  processed 4813, 4814, 4815`, "consumer group logs"),
        flow("redelivery", {
            "alt": "Một dòng thời gian với hai làn. wallet-1 cộng điểm cho các event 4813 đến 4815, rồi nhận SIGTERM trước khi commit offset. wallet-2 bắt đầu từ offset 4813 và cộng cùng số điểm đó lần nữa.",
            "caption": "Offset chưa được commit khi pod dừng, nên wallet-2 xử lý lại cùng các event và điểm bị cộng hai lần.",
            "text": {
                "title": "Giao lại sau một lần deploy",
                "events.0.label": "+điểm",
                "events.2.label": "+điểm lần nữa",
                "steps.0.caption": "Số giây sau 10:00:05. wallet-1 cộng điểm của các event 4813 đến 4815 vào ví; offset đã commit vẫn là 4813.",
                "steps.1.caption": "wallet-1 nhận SIGTERM và rời group mà không commit các offset đó.",
                "steps.2.caption": "wallet-2 bắt đầu từ offset 4813 và cộng cùng số điểm đó lần thứ hai."
            }
        }),
        p("wallet-1 đã chạy các lệnh UPDATE cho 4813 tới 4815 trong PostgreSQL. Nó chưa bao giờ báo cho broker. wallet-2 bắt đầu ở nơi ghi nhận của broker kết thúc và chạy chúng lần nữa. Database cho thấy kết quả. Service điểm giữ bảng riêng về các lần cộng điểm, nên có thể tính lại số dư mong đợi:"),
        code("sql", `
SELECT w.user_id, w.balance, a.awarded, w.balance - a.awarded AS extra
FROM wallets w
JOIN (SELECT user_id, sum(amount) AS awarded
      FROM points_awards GROUP BY user_id) a ON a.user_id = w.user_id
WHERE w.balance <> a.awarded
ORDER BY extra DESC;

 user_id | balance | awarded | extra
---------+---------+---------+-------
 u-18    |    2350 |    1300 |  1050
 u-602   |     980 |     540 |   440`, "drift: wallets against awarded points (points_awards is a replica of the points service's table)"),
        p("Tái hiện nó ở máy cục bộ không cần cluster: phân phối cùng một event hai lần tới handler, hoặc phân phối nó, \"crash\" trước khi ack, rồi phân phối lại. Số dư thay đổi hai lần. Đó là bài kiểm thử trợ lý đã không viết, vì không ai yêu cầu."),

        h2("3. Ý tưởng cốt lõi: một lần phân phối không phải là một event"),
        p("Một **event** xảy ra một lần: service điểm đã cộng 50 điểm cho u-18 vì hoàn thành một thử thách, và gán cho nó id p-9001. Một **lần phân phối** là broker trao một bản sao của event đó cho một consumer, và có thể có nhiều lần: sau một lần rebalance (các vị trí kể từ lần commit offset gần nhất được replay), sau một lần crash trước khi ack, sau một lần broker failover, và sau khi một outbox relay publish lại một hàng nó đã publish nhưng chưa đánh dấu (bài 2.1). Handler được gọi theo từng lần phân phối, nên câu hỏi cho mỗi dòng của nó là: **dòng này làm gì ở lần thứ hai?**"),
        p("`UPDATE ... SET balance = balance + $2` cộng thêm lần nữa. Transaction bao quanh bảo đảm lệnh UPDATE là tất cả hoặc không gì cả; nó không nói gì về việc event này đã được một transaction trước đó áp dụng hay chưa. Một transaction làm cho một lần phân phối nguyên tử. Tính idempotent làm cho nhiều lần phân phối chỉ được tính một lần. Chúng là hai tính chất khác nhau, và code chỉ có tính chất đầu."),
        h3("Vì sao các bài kiểm thử đạt"),
        p("Các bài kiểm thử mã hóa đúng yêu cầu: một event, một lời gọi, một số dư. Chúng là những bài kiểm thử đúng cho một hợp đồng sai. Khi bạn review code được sinh ra có chạm tới broker, các bài kiểm thử còn thiếu thường là những bài về phân phối: cùng một message hai lần, một lần crash giữa commit và ack, một lần phân phối lại sau các message mới hơn, một lần khởi động lại consumer. Nếu thay đổi không có bài nào trong số đó, việc đầu tiên của người review là viết một bài."),

        h3("Hai thiết kế hiệu quả"),
        bullets([
            "**Một inbox (bảng các event đã xử lý).** Trong cùng transaction với thay đổi số dư, insert event id vào `processed_events` có primary key. Nếu nó đã có ở đó, không thay đổi gì (bài 2.2). Số dư vẫn là một con số đơn thuần.",
            "**Một sổ cái có key là event id.** Insert một hàng cho mỗi event vào `points_ledger (event_id PRIMARY KEY, user_id, amount)` và coi số dư là giá trị suy ra: `SELECT sum(amount) FROM points_ledger WHERE user_id = $1`, hoặc một cột `wallets.balance` được cập nhật trong cùng transaction chỉ khi lần insert vào sổ cái thực sự insert được. Sổ cái vừa là inbox vừa là dấu vết audit: các lần đảo ngược trở thành hàng mới với số âm, và đối soát (bài 4.2) so sánh các sổ cái thay vì phỏng đoán.",
        ]),
        p("Cả hai đều đặt bản ghi khử trùng lặp và tác động vào một transaction, với key là id mà producer gán cho event. Với các giá trị giống tiền, sổ cái thường là thiết kế tốt hơn về lâu dài; inbox là thay đổi nhỏ hơn với code hiện có."),

        h3("Những bản sửa mà trợ lý hay đưa ra tiếp theo"),
        p("Yêu cầu một trợ lý \"làm cho nó xử lý được bản trùng\" mà không có thêm ngữ cảnh, bạn sẽ thường nhận được một trong những thứ sau. Mỗi cái đều đạt một bài kiểm thử phân phối cùng một message hai lần liên tiếp, đó là lý do bạn cần những bài kiểm thử tốt hơn thế:"),
        bullets([
            "**Một `Set` trong bộ nhớ chứa các id đã thấy.** Trống sau mỗi lần khởi động lại và trên mọi instance consumer khác, đúng là lúc các lần phân phối lại xảy ra.",
            "**Redis `SET NX` trước lệnh UPDATE.** Hai store, hai commit: một lần crash giữa chúng làm mất điểm (key đã ghi, UPDATE chưa), còn đặt key sau lệnh UPDATE thì lại nhân đôi điểm.",
            "**\"Bỏ qua các offset đã xử lý\".** Lưu offset cuối cùng của mỗi partition trong cùng transaction đúng là ngăn được việc replay cùng các vị trí sau một lần rebalance. Nó không ngăn được một lần publish lại của outbox relay, thứ tới ở một offset mới, cao hơn, hay một hàng đợi phân phối lại một message sau những message mới hơn; còn một high-water mark toàn cục cho mọi partition thì đơn giản là sai.",
            "**Khử trùng lặp theo `(userId, amount)`.** Hai lần cộng 50 điểm thật cho cùng một người học trong cùng một ngày trở thành một. Một business key chỉ dùng được khi nó thực sự xác định một event (một chứng chỉ cho mỗi người dùng và khóa học); các lần cộng điểm không có key nào như vậy ngoài event id.",
        ]),

        challenge("chal_quiz_dce_231"),

        h2("4. Bản sửa, và lần review lẽ ra đã phải diễn ra"),
        p("Thay đổi đúng nhỏ nhất giữ cấu trúc của trợ lý và thêm bản ghi còn thiếu trong cùng transaction. Phần validate cũng có thêm một quy tắc: một event không có id thì không thể khử trùng lặp, nên nó bị từ chối (và gửi vào dead-letter queue để điều tra) thay vì được áp dụng:"),
        code("typescript", `
@EventPattern("points.awarded")
async handle(@Payload() event: PointsAwarded): Promise<void> {
  if (!event.eventId || !event.userId || !Number.isInteger(event.amount) || event.amount <= 0) {
    this.logger.warn({ event }, "invalid points.awarded, sent to dead letter");
    return;
  }
  await this.db.transaction(async (tx) => {
    const first = await tx.query(
      "INSERT INTO points_ledger (event_id, user_id, amount) VALUES ($1, $2, $3) ON CONFLICT (event_id) DO NOTHING",
      [event.eventId, event.userId, event.amount],
    );
    if (first.rowCount === 0) return;          // this event already changed the balance
    await tx.query(
      "UPDATE wallets SET balance = balance + $2 WHERE user_id = $1",
      [event.userId, event.amount],
    );
  });
}`, "points-awarded.consumer.ts (fixed, ledger keyed by event id)"),
        p("Giờ hãy đi qua các lần phân phối một lần nữa. Một lần phân phối lại sau rebalance: lần insert trả về 0 hàng, không có gì thay đổi. Một lần crash trước commit: không có gì được ghi, lần phân phối lại cộng điểm một lần. Một lần crash sau commit và trước ack: lần phân phối lại trả về 0 hàng. Một lần publish lại của outbox relay ở một offset mới: cùng event id, 0 hàng. Hai lần cộng 50 điểm: hai id, hai hàng. Framework ack thế nào (tự động sau khi handler trả về, hay tường minh) không thay đổi điều gì trong số này; nó chỉ cần ack sau khi transaction commit."),
        h3("Checklist review cho các consumer được sinh ra"),
        numbered([
            "**Tìm tác động và hỏi nó làm gì ở lần thứ hai.** `+ $n`, `push`, `INSERT` không có unique key, gửi một email: mỗi cái đều cần khử trùng lặp. `SET status = 'x'` và upsert theo một business key thật có thể không cần.",
            "**Tìm id.** Có event id nào được producer gán một lần không (id của hàng outbox hoặc một UUID trong payload)? Nếu payload không có, đó là lỗi đầu tiên cần sửa, ở phía producer.",
            "**Kiểm tra rằng bản ghi khử trùng lặp và tác động dùng chung một transaction** trong một database. Hai store hay hai transaction nghĩa là có một khoảng hở để crash.",
            "**Kiểm tra khi nào message được ack** so với commit: sau, không bao giờ trước.",
            "**Yêu cầu các bài kiểm thử phân phối**: cùng một message hai lần, crash trước commit, crash sau commit, phân phối lại sau các message mới hơn, khởi động lại giữa các lần phân phối. Lần sau hãy đưa chúng vào prompt: \"broker phân phối ít nhất một lần và có thể phân phối lại sau khi khởi động lại; hãy viết các bài kiểm thử cho điều đó trước.\"",
        ]),
        p("Bạn sẽ review và sửa consumer của trợ lý trong thử thách. File có một `FakeDb` in-memory với các bảng `wallets`, `processed_events` và `points_ledger` cùng một test runner phân phối message, làm tiến trình crash ngay trước hoặc ngay sau commit, và giao partition cho một consumer mới khi rebalance. Các bài kiểm thử công khai phân phối mỗi event một lần, giống các bài kiểm thử của trợ lý, và đạt với code của nó; các bài ẩn làm điều broker làm."),
        challenge("chal_coding_dce_232"),

        h2("5. Cách kiểm chứng bản sửa, và sửa lại dữ liệu"),
        bullets([
            "**Các bài kiểm thử phân phối** với một broker giả và các điểm crash, như trong thử thách: mọi kết cục đều phải để số dư bằng tổng của các event khác nhau.",
            "**Truy vấn sai lệch ở mục 2**, chạy theo lịch sau khi bản sửa được deploy: `extra` phải ngừng tăng. Các hàng đã sai vẫn sai; bản sửa chỉ ngăn thiệt hại mới.",
            "**Một metric bản trùng**: đếm các lần insert vào sổ cái trả về 0 hàng. Nó sẽ tăng trong chốc lát sau mỗi lần deploy, giờ thì vô hại, và chứng minh đường này có chạy trên production.",
        ]),
        p("Sau đó sửa lại số dư, từ nguồn dữ liệu gốc và theo cách bạn kiểm tra được trước và sau. Với một sổ cái, số dư ví có thể được dựng lại từ nó. Trong sự cố này sổ cái chưa tồn tại, nên bảng các lần cộng điểm của service điểm là tham chiếu:"),
        code("sql", `
BEGIN;
-- 1. keep the evidence
CREATE TABLE wallets_backup_20261026 AS SELECT * FROM wallets;
-- 2. backfill the ledger from the producer's awards (one row per event id)
INSERT INTO points_ledger (event_id, user_id, amount)
SELECT event_id, user_id, amount FROM points_awards
ON CONFLICT (event_id) DO NOTHING;
-- 3. recompute balances from the ledger
UPDATE wallets w
SET balance = l.total
FROM (SELECT user_id, sum(amount) AS total FROM points_ledger GROUP BY user_id) l
WHERE l.user_id = w.user_id AND w.balance <> l.total;
-- 4. check: the drift query returns no rows, then COMMIT (or ROLLBACK)`, "repair.sql (review it, run it on a copy first)"),
        p("Ví còn thay đổi vì những lý do khác (điểm tiêu trong cửa hàng, điều chỉnh của admin); một lần sửa thật phải tính cả những biến động đó, thêm một lý do nữa để đưa mọi thay đổi vào sổ cái. Chạy lần sửa khi consumer đang tạm dừng, để không event nào rơi vào giữa lần backfill và lần tính lại, và báo cho những người học có thứ hạng trên bảng xếp hạng bị thay đổi."),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Coi transaction là bảo đảm idempotency.** Cách nhận ra: một handler bọc một câu lệnh không idempotent trong `transaction(...)` và không có unique key nào theo từng event.",
            "**Chỉ kiểm thử một lần phân phối cho mỗi event.** Cách nhận ra: không bài kiểm thử nào gọi handler hai lần với cùng một message, và không bài nào khởi động lại consumer.",
            "**Chấp nhận cách khử trùng lặp đầu tiên mà trợ lý đưa ra.** Set trong bộ nhớ, key Redis và mốc offset đều đạt bài kiểm thử bản trùng liên tiếp. Cách nhận ra: bài kiểm thử không có crash, không có khởi động lại và không có đảo thứ tự.",
            "**Khử trùng lặp theo các giá trị nghiệp vụ không unique.** Cách nhận ra: một key dựng từ user, amount, khóa học hay timestamp thay vì một event id.",
            "**Sửa code mà quên dữ liệu.** Cách nhận ra: truy vấn sai lệch vẫn trả về hàng sau một tuần.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Handler chạy theo từng lần phân phối, không theo từng event. `balance = balance + amount` áp dụng lại event ở mỗi lần phân phối lại, và transaction bao quanh không thay đổi điều đó.",
            "Ghi event id của producer trong cùng transaction với tác động: một bảng inbox, hoặc một sổ cái có key là event id mà số dư được suy ra từ đó. Set trong bộ nhớ, một key Redis riêng, offset và các giá trị nghiệp vụ không unique đều thất bại khi có crash, khởi động lại, publish lại hay đảo thứ tự.",
            "Review các consumer được sinh ra theo tác động, id, transaction dùng chung và thứ tự ack; đòi hỏi các bài kiểm thử phân phối (bản trùng, crash, khởi động lại, đảo thứ tự) và sửa lại dữ liệu hiện có từ nguồn dữ liệu gốc.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Chris Richardson, Pattern: Idempotent Consumer - microservices.io/patterns/communication-style/idempotent-consumer.html",
            "Tài liệu PostgreSQL: INSERT, ON CONFLICT clause - postgresql.org/docs/current/sql-insert.html",
            "Tài liệu của broker và client bạn dùng về commit offset, rebalance và phân phối lại (ví dụ Kafka consumer offset management): hãy kiểm tra đúng phiên bản bạn đang chạy",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Đưa cho một trợ lý AI cùng yêu cầu một câu đó, rồi một prompt thứ hai nêu rõ hợp đồng phân phối (ít nhất một lần, phân phối lại sau khi khởi động lại và sau các message mới hơn) và yêu cầu viết các bài kiểm thử trước. So sánh hai kết quả theo checklist review ở trên. Sau đó chọn một consumer trong hệ thống của chính bạn và viết bài kiểm thử crash-sau-commit cho nó."),
    ],
});
