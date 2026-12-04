// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Outbox publisher sống sót qua crash",
    description:
        "Outbox đã lấp được dual write, nhưng relay sao chép nó sang broker lại gửi mọi event hai lần sau một lần scale-out, quay vòng liên tục khi broker gặp sự cố ngừng dịch vụ và để một event tiến độ vượt lên trước lượt đăng ký học của nó. Bạn sẽ học một relay có thể và không thể hứa hẹn điều gì (at-least-once, thứ tự theo aggregate, không bao giờ exactly-once), cách claim các hàng bằng một lease thay vì một transaction dài, vì sao đánh dấu sau khi publish là thứ tự an toàn duy nhất, cách backoff và gác lại một poison event mà không làm đình trệ mọi aggregate khác, và cách chứng minh bằng một đồng hồ giả.",

    scenario: {
        role: "Lập trình viên backend, service đăng ký học, nền tảng học CodeDev",
        problem:
            "Từ khi service đăng ký học chuyển sang outbox (bài 1.3), không event nào bị mất. Rồi ba chuyện xảy ra trong một tuần. Service được scale từ một pod lên hai, và pod nào cũng chạy relay, nên service chứng chỉ bắt đầu nhận mọi event enrollment.created hai lần. Trong một lần broker ngừng dịch vụ bốn phút, relay thử lại trong một vòng lặp liên tục và ghi 1,2 triệu dòng lỗi. Và sau sự cố, service chứng chỉ log \"progress.updated for unknown enrollment\" cho 37 lượt đăng ký học: event tiến độ của chúng tới broker trước event enrollment.created vẫn đang được thử lại.",
    },

    content: [
        h2("1. Sự cố: một relay được viết trong một buổi chiều"),
        p("Outbox từ bài 1.3 bảo đảm một lượt đăng ký học và event của nó commit cùng nhau. Vẫn phải có thứ gì đó sao chép các hàng sang broker. Đây là relay được đưa lên cùng với nó, chạy bên trong mọi pod của service đăng ký học:"),
        code("typescript", `
// enrollments/outbox-relay.ts - the first version
async function relayLoop(): Promise<void> {
  for (;;) {
    const { rows } = await db.query(
      "SELECT id, aggregate_id, event_type, payload FROM outbox WHERE sent_at IS NULL ORDER BY seq LIMIT 100",
    );
    for (const row of rows) {
      try {
        await broker.publish("enrollment-events", { id: row.id, key: row.aggregate_id, payload: row.payload });
        await db.query("UPDATE outbox SET sent_at = now() WHERE id = $1", [row.id]);
      } catch (err) {
        logger.error({ err, id: row.id }, "publish failed, will retry");
      }
    }
    if (rows.length === 0) await sleep(200);
  }
}`, "outbox-relay.ts (as shipped)"),
        p("Trông nó hợp lý: nó đọc các hàng chưa gửi theo thứ tự id, publish từng hàng, đánh dấu đã gửi, và để lại hàng thất bại cho vòng lặp sau. Với một pod và một broker khỏe, nó chạy ổn suốt nhiều tháng. Mỗi dòng của sự cố đến từ một giả định nó ngầm đặt ra: rằng nó là relay duy nhất, rằng một lần publish thất bại nên được thử lại ngay, và rằng bỏ qua một hàng thất bại là vô hại."),

        h2("2. Đọc bằng chứng"),
        p("Bắt đầu với các bản trùng. Service chứng chỉ log outbox id nhận được cùng mỗi message, nên một truy vấn trên bảng log của nó cho thấy id nào đến hai lần và từ đâu:"),
        code("text", `
received_at   outbox_id  type                producer
10:14:07.311  5501       enrollment.created  enrollments-7d9f-a
10:14:07.318  5501       enrollment.created  enrollments-7d9f-b
10:14:07.402  5502       enrollment.created  enrollments-7d9f-a
10:14:07.405  5502       enrollment.created  enrollments-7d9f-b`, "certificates: received events after the scale-out"),
        p("Cả hai pod chạy cùng một câu SELECT cùng lúc, thấy cùng các hàng chưa gửi và publish tất cả. Không có gì trong truy vấn nói \"hàng này đang được xử lý\". Giờ tới sự cố ngừng dịch vụ. Log của relay có một dòng cho mỗi lần publish thất bại, không có độ trễ nào giữa các lần thử:"),
        code("text", `
09:00:00.004 ERROR publish failed, will retry  id=6120 err="broker unavailable"
09:00:00.005 ERROR publish failed, will retry  id=6121 err="broker unavailable"
09:00:00.007 ERROR publish failed, will retry  id=6120 err="broker unavailable"
... 1,206,331 lines until 09:04:02 ...
09:04:02.913 INFO  published id=6121 aggregate=e-9131 type=progress.updated
09:04:02.917 INFO  published id=6120 aggregate=e-9131 type=enrollment.created`, "relay log during the broker outage"),
        p("Hai dòng cuối là lỗi thứ tự. Hàng 6120 (lượt đăng ký học) và hàng 6121 (tiến độ đầu tiên của nó) thuộc cùng một aggregate, lượt đăng ký học e-9131. Mỗi vòng lặp thử chúng theo thứ tự id, nhưng một lần publish là một lời gọi mạng: khi broker trở lại, lần thử cho 6120 vừa thất bại và lần thử cho 6121 thành công. Vì vòng lặp cứ thế đi tiếp sau một lỗi, một event sau của cùng lượt đăng ký học đã vượt lên trước một event trước đó."),
        p("Cuối cùng, kiểm tra bảng cho biết gì khi hệ thống đang chạy. Hai truy vấn trả lời được phần lớn câu hỏi về một outbox:"),
        code("sql", `
-- how far behind is the relay, and is anything stuck?
SELECT status, count(*) AS rows, min(created_at) AS oldest
FROM outbox
WHERE status <> 'sent'
GROUP BY status;

-- which aggregates have more than one unsent event (candidates for overtaking)?
SELECT aggregate_id, array_agg(id ORDER BY seq) AS unsent
FROM outbox
WHERE status <> 'sent'
GROUP BY aggregate_id
HAVING count(*) > 1;`, "outbox health queries"),

        h2("3. Một relay có thể hứa hẹn gì, và không thể hứa hẹn gì"),
        p("Relay lại ghi vào hai hệ thống: nó publish tới broker và cập nhật hàng outbox. Đó là dual write của bài 1.1, và không thứ tự nào của hai lời gọi làm nó nguyên tử được. Khác biệt so với bài 1.1 là giờ event đã an toàn trong PostgreSQL, nên relay luôn có thể thử lại. Bạn được chọn một lần crash sẽ thất bại theo hướng nào:"),
        bullets([
            "**Đánh dấu, rồi publish: at-most-once.** Một lần crash hay một lỗi broker sau khi đánh dấu sẽ làm mất event vĩnh viễn. Chứng chỉ không bao giờ được cấp và không ai được báo.",
            "**Publish, rồi đánh dấu: at-least-once.** Một lần crash sau lần publish và trước lần đánh dấu để lại hàng ở trạng thái chưa gửi, nên nó được publish lại sau đó. Consumer thấy một bản trùng với cùng outbox id, thứ nó phát hiện được (bài 2.2).",
        ]),
        p("Mọi relay trên production đều chọn cách thứ hai. \"Exactly-once\" giữa một database và một broker không phải thứ một relay tự cung cấp được: thứ bạn xây thay vào đó là **phân phối at-least-once cộng với consumer idempotent**. Một số broker có producer transactional hoặc idempotent giúp loại bỏ bản trùng do chính các lần thử lại của producer; chúng không bao được một tiến trình relay chết giữa hai hệ thống khác nhau, nên hãy kiểm tra tính năng của broker bạn thực sự bảo đảm gì trước khi dựa vào nó."),
        p("Lời hứa thứ hai là **thứ tự theo aggregate, không phải thứ tự toàn cục**. Service chứng chỉ cần `enrollment.created` trước `progress.updated` cho cùng một lượt đăng ký học. Nó không quan tâm lượt đăng ký học e-1 được publish trước hay sau e-2. Thứ tự toàn cục sẽ buộc phải có một relay, mỗi lần một hàng, và một event bị kẹt sẽ dừng mọi thứ. Thứ tự theo aggregate cho phép các relay chạy song song và chỉ để một event hỏng chặn chính aggregate của nó. Ở phía broker, hãy dùng aggregate id làm key của message, để một broker phân partition theo key (ví dụ Kafka) giữ các event của một aggregate trong một partition có thứ tự."),
        callout("info", "Khi nào bạn không cần bài này",
            "Nếu relay chạy như một tiến trình duy nhất (một replica, hoặc một leader được nền tảng của bạn bầu ra), broker đủ tin cậy để một lần tạm dừng ngắn khi lỗi là ổn, và consumer không phụ thuộc vào thứ tự, thì vòng lặp đơn giản cộng một backoff là đủ: đừng thêm lease mà bạn không kiểm thử được. Nếu bạn đã chạy change data capture với một outbox router (ví dụ Debezium, bài 4.3), công cụ đó chính là relay của bạn và tài liệu của nó định nghĩa các bảo đảm này. Hãy xây phiên bản dưới đây khi nhiều instance cùng publish, hoặc khi thứ tự theo aggregate quan trọng."),

        h3("Claim các hàng: một lease, không phải một transaction dài"),
        p("Hai relay không được xử lý cùng một hàng cùng lúc. Ý tưởng đầu tiên là lock hàng: `SELECT ... FOR UPDATE SKIP LOCKED` bên trong một transaction, publish, đánh dấu, commit. Cách này chạy được, nhưng nó giữ một transaction database mở xuyên qua một lời gọi mạng tới broker. Khi đó một broker chậm nghĩa là transaction dài, lock và connection bị giữ, và trong PostgreSQL là các phiên bản hàng cũ mà vacuum không thể xóa khi chúng còn mở. Một lần crash giữa chừng được xử lý (transaction rollback), nhưng cái giá phải trả ở mọi lần publish."),
        p("Một **lease** giữ transaction ngắn. Một relay claim các hàng trong một transaction nhanh bằng cách ghi tên của nó và một thời điểm hết hạn lên chúng, commit, rồi publish bên ngoài mọi transaction:"),
        bullets([
            "**Claim:** `lease_owner = 'relay-a'`, `lease_until = now() + 30 s`. Các relay khác bỏ qua những hàng có lease còn hiệu lực.",
            "**Publish và đánh dấu:** mỗi hàng được đánh dấu đã gửi trong một transaction ngắn riêng ngay sau khi lần publish của nó thành công, nên một lần crash chỉ làm mất tối đa lần đánh dấu của một hàng.",
            "**Hết hạn:** nếu relay chết, không ai giải phóng lease của nó. Sau 30 s lease hết hạn và một relay khác claim các hàng rồi publish lại chúng. Đó là bản trùng bạn đã chấp nhận ở trên.",
            "**Mất lease:** trước khi publish, một relay chỉ đọc những hàng mà nó vẫn giữ lease tại thời điểm đó. Một relay bị tạm dừng lâu hơn lease của nó (một lần GC pause dài, một container bị đóng băng) sẽ thấy các hàng giờ thuộc về relay khác và không publish gì.",
        ]),
        flow("lease", {
            "alt": "Một dòng thời gian với relay-a, relay-b và broker. relay-a claim một hàng với lease 30 s, publish nó rồi crash trước khi đánh dấu đã gửi. Sau khi lease hết hạn, relay-b claim hàng đó, publish lại lần nữa và đánh dấu đã gửi.",
            "caption": "Một lần crash giữa publish và mark để hàng chưa được gửi, nên nó bị publish lại: at least once. Các mốc thời gian chỉ là ví dụ.",
            "text": {
                "title": "Relay bị crash và lease",
                "steps.0.caption": "relay-a claim một hàng với lease 30 s và publish nó. Các mốc thời gian ở đây chỉ là ví dụ.",
                "steps.1.caption": "relay-a crash trước khi đánh dấu hàng đã gửi. Không ai giải phóng lease.",
                "steps.2.caption": "Sau 30 s lease hết hạn: relay-b claim cùng hàng đó và publish lại.",
                "steps.3.caption": "relay-b đánh dấu hàng đã gửi. Broker đã thấy event hai lần, nên consumer phải loại trùng."
            }
        }),
        p("Chọn lease lớn hơn hẳn thời gian publish một lô, đo đạc chứ không đoán: quá ngắn thì một relay chậm nhưng khỏe sẽ mất các hàng của nó vào tay một relay khác, và relay đó publish chúng lần thứ hai; quá dài thì một relay bị crash sẽ làm chậm các event của nó đúng bằng chừng đó thời gian."),

        h3("Giữ thứ tự: chặn cả aggregate, không chỉ hàng"),
        p("Thứ tự bị phá vỡ mỗi khi một hàng sau của một aggregate được publish trong khi một hàng trước đó vẫn chưa gửi. Điều đó xảy ra theo ba cách: hàng trước đã thất bại và đang chờ thử lại, nó đã bị gác lại sau quá nhiều lần thất bại, hoặc một relay khác đang giữ nó dưới một lease. Quy tắc bao cả ba: **duyệt các hàng chưa gửi theo thứ tự id, và khi một hàng chưa thể lấy ngay, chặn aggregate của nó trong phần còn lại của lần duyệt.** Các hàng của aggregate khác vẫn tiếp tục chảy. Quy tắc tương tự áp dụng khi publish: khi một lần publish thất bại, bỏ qua các hàng còn lại của aggregate đó trong lô."),

        h3("Lỗi broker: backoff, rồi gác lại"),
        p("Một lỗi broker không phải lý do để thử lại một mili giây sau. Lưu lần thất bại lên hàng: `attempts = attempts + 1` và `next_attempt_at = now() + base * 2^(attempts - 1)` (1 s, 2 s, 4 s ...). Lần claim bỏ qua những hàng chưa tới lượt, nên relay giữ im lặng trong suốt sự cố ngừng dịch vụ. Sau một số lần thử tối đa, đặt hàng thành `failed` (gác lại): payload có thể quá lớn với broker hoặc topic có thể không tồn tại, và thử lại sẽ không sửa được điều đó. Một hàng bị gác lại chặn aggregate của nó cho tới khi một kỹ sư xem xét, đó chính xác là điều bạn muốn, và một cảnh báo trên `status = 'failed'` bảo đảm sẽ có người xem."),

        challenge("chal_quiz_dce_211"),

        h2("4. Ví dụ minh họa: relay trong PostgreSQL"),
        p("Bảng outbox được thêm các cột relay cần. Partial index giữ cho truy vấn claim nhanh dù bảng chứa bao nhiêu hàng đã gửi:"),
        code("sql", `
-- Lesson 1.3's table already has seq, status ('pending' | 'sent') and sent_at.
ALTER TABLE outbox
  DROP CONSTRAINT outbox_status_check,
  ADD CONSTRAINT outbox_status_check CHECK (status IN ('pending', 'sent', 'failed')),
  ADD COLUMN attempts        int         NOT NULL DEFAULT 0,
  ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN lease_owner     text,
  ADD COLUMN lease_until     timestamptz;

DROP INDEX outbox_pending;
CREATE INDEX outbox_unsent ON outbox (seq) WHERE status <> 'sent';`, "migration"),
        p("Lần claim chạy trong một transaction ngắn. Nó lấy một advisory lock cấp transaction trước để hai lần claim không bao giờ đan xen: phép kiểm tra theo aggregate đọc các hàng trước đó mà không lock chúng, và nếu không có lock thì hai lần claim đồng thời có thể cùng kết luận rằng hàng của mình là hàng chưa gửi đầu tiên của aggregate. Mỗi lần claim chỉ mất vài mili giây, nên tuần tự hóa chúng tốn rất ít; việc publish vẫn chạy song song."),
        code("sql", `
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('outbox-claim'));

WITH candidates AS (
  SELECT o.id
  FROM outbox o
  WHERE o.status = 'pending'
    AND o.next_attempt_at <= now()
    AND (o.lease_until IS NULL OR o.lease_until <= now() OR o.lease_owner = $1)
    AND NOT EXISTS (                       -- an earlier event of this aggregate is still out
      SELECT 1 FROM outbox e
      WHERE e.aggregate_id = o.aggregate_id
        AND e.seq < o.seq
        AND e.status <> 'sent'
        AND (e.status = 'failed'
             OR e.next_attempt_at > now()
             OR (e.lease_owner <> $1 AND e.lease_until > now()))
    )
  ORDER BY o.seq
  LIMIT $2
)
UPDATE outbox o
SET lease_owner = $1, lease_until = now() + interval '30 seconds'
FROM candidates c
WHERE o.id = c.id
RETURNING o.id;

COMMIT;`, "claim.sql ($1 = relay name, $2 = batch size)"),
        p("Sau đó là vòng lặp publish, bên ngoài mọi transaction. Nó không cần ý tưởng mới nào, chỉ áp dụng các quy tắc của mục 3 theo thứ tự:"),
        bullets([
            "**Chỉ đọc những gì bạn vẫn còn giữ.** Chọn các hàng đang chờ có `lease_owner` là relay này và `lease_until` vẫn ở tương lai, theo thứ tự `seq`. Một relay bị tạm dừng quá lease của nó sẽ không thấy gì và không publish gì.",
            "**Publish, rồi đánh dấu, từng hàng một.** Dùng `id` của outbox làm message id và `aggregate_id` làm key. Sau khi broker nhận message, đặt `status = 'sent'`, `sent_at = now()` và xóa lease trong một transaction ngắn riêng. Đặt điều kiện cho lệnh UPDATE đó là `lease_owner` vẫn là relay này: nếu nó cập nhật không hàng nào, lease đã bị mất trong lúc publish, một relay khác có thể publish lại hàng đó, và đó là hợp đồng at-least-once, không phải lỗi. Một lần crash giữa lần publish và lần đánh dấu nghĩa là hàng được publish lại sau khi lease của nó hết hạn.",
            "**Khi gặp lỗi broker, backoff và dừng aggregate.** Tăng `attempts`, đẩy `next_attempt_at` lên bằng độ trễ cơ sở nhân đôi theo mỗi lần thất bại trước (1 s, 2 s, 4 s ...), gác lại hàng thành `failed` khi `attempts` đạt mức tối đa, và xóa lease của nó. Sau đó bỏ qua các hàng còn lại của aggregate đó trong lô này, để một event sau không bao giờ vượt lên trước event đã thất bại. Các aggregate khác vẫn tiếp tục.",
            "**Trả lại những gì bạn không dùng.** Cuối lô, xóa lease trên mọi hàng relay này vẫn giữ mà vẫn đang chờ, để relay khác không phải đợi tới lúc hết hạn.",
        ]),
        p("Bọc vòng lặp bằng một lần sleep ngắn khi lần claim không trả về gì, và dừng nó khi nhận SIGTERM sau hàng hiện tại, để một lần deploy không cắt đôi một lô thường xuyên hơn mức cần thiết."),
        p("Viết cùng relay đó trên các khối dựng in-memory: một `FakeDb` mà `tx` chỉ commit một bản sao khi callback trả về, một `FakeBroker` mà các bài kiểm thử lập kịch bản cho nó thất bại hoặc làm tiến trình crash ngay sau một lần publish, và một đồng hồ giả. Các bài kiểm thử đan xen hai relay, làm lease hết hạn, phát lại các sự cố ngừng dịch vụ, và in ra mọi lần publish cùng trạng thái cuối cùng của outbox."),
        challenge("chal_coding_dce_212"),

        h2("5. Cách kiểm chứng một relay"),
        bullets([
            "**Unit test trên một đồng hồ giả**, như trong bài tập: một lần crash sau lần publish thứ N, hai relay cùng claim trước khi bên nào publish, một lease hết hạn trước lần publish, N lỗi broker liên tiếp. Mỗi lỗi là một dòng input, không phải một lần sleep.",
            "**Hai phiên psql trên lần claim.** Chạy lần claim ở phiên 1 mà không commit, chạy nó ở phiên 2: phiên 2 chờ advisory lock, rồi thấy các lease của phiên 1 sau khi commit và claim các aggregate khác. Không có lock, cả hai phiên có thể claim các event khác nhau của cùng một aggregate.",
            "**Kill relay giữa lần publish và lần đánh dấu trên staging.** `kill -9` tiến trình relay giữa một đợt cao điểm, rồi đếm số lần phân phối theo outbox id ở phía consumer: một số id đến hai lần, không id nào bị thiếu (`SELECT count(*) FROM outbox WHERE status <> 'sent'` trở về 0).",
            "**Các metric lẽ ra đã bắt được từng sự cố:** tuổi của hàng chưa gửi cũ nhất (độ trễ của relay), số lỗi publish mỗi phút (vòng lặp nóng), số hàng có `status = 'failed'` (các event bị gác lại, cảnh báo khi lớn hơn 0), và số bản trùng consumer phát hiện được (bài 5.2).",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Đánh dấu hàng đã gửi trước khi publish.** Nó biến mọi lỗi broker hay lần crash thành một event bị mất. Cách nhận ra: lệnh UPDATE thành `sent` đứng trước lời gọi `publish`, hoặc cả hai diễn ra trong một transaction vẫn commit kể cả khi publish throw.",
            "**Publish bên trong transaction claim.** `FOR UPDATE SKIP LOCKED` quanh một lời gọi mạng giữ lock và một transaction lâu bằng chừng broker còn chậm. Cách nhận ra: `pg_stat_activity` cho thấy relay ở trạng thái `idle in transaction` với tuổi `xact_start` ngày càng tăng.",
            "**Bỏ qua một hàng thất bại và đi tiếp.** Hàng tiếp theo của cùng aggregate sẽ vượt lên trước nó. Cách nhận ra: truy vấn sức khỏe ở trên cho thấy các aggregate có nhiều hàng chưa gửi, và consumer log các event cho thực thể không xác định sau một sự cố ngừng dịch vụ.",
            "**Thử lại không có độ trễ.** Một sự cố ngừng dịch vụ của broker trở thành một cơn bão CPU và log, và làm chậm quá trình hồi phục. Cách nhận ra: lỗi publish mỗi giây lên tới hàng nghìn, tất cả cho cùng vài id.",
            "**Không bao giờ xóa các hàng đã gửi.** Outbox phình ra không giới hạn. Xóa các hàng đã gửi cũ hơn vài ngày theo từng lô nhỏ (hoặc dùng partition theo thời gian và drop các partition cũ), và giữ chúng đủ lâu để debug và publish lại nếu consumer cần.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Một relay ghi vào hai hệ thống, nên nó không thể exactly-once. Publish trước, đánh dấu sau: một lần crash chỉ tốn một bản trùng với cùng outbox id, thứ consumer khử trùng lặp được, không bao giờ là một event bị mất.",
            "Claim bằng một transaction ngắn và một lease (owner + thời điểm hết hạn), publish bên ngoài transaction, đánh dấu mỗi hàng ngay khi lần publish của nó thành công, và chỉ publish những hàng bạn vẫn giữ lease.",
            "Giữ thứ tự theo aggregate bằng cách chặn một aggregate mỗi khi một event trước đó của nó chưa thể đi ngay (đang chờ thử lại, bị gác lại, bị relay khác giữ lease); backoff theo cấp số nhân khi gặp lỗi broker và gác lại một poison event để nó chỉ chặn chính aggregate của nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Chris Richardson, Pattern: Transactional outbox (và pattern Polling publisher) - microservices.io/patterns/data/transactional-outbox.html",
            "Tài liệu PostgreSQL: SELECT, The Locking Clause (FOR UPDATE, SKIP LOCKED) và Advisory Locks (pg_advisory_xact_lock) - postgresql.org/docs/current",
            "Tài liệu của broker bạn dùng về producer idempotence và message key/partitioning (ví dụ idempotent producer của Kafka): hãy kiểm tra đúng phiên bản bạn đang chạy",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy truy vấn claim trong hai phiên psql, có và không có advisory lock, và ghi lại mỗi phiên claim những hàng nào. Sau đó thêm một lệnh admin 'republish' đặt lại một hàng bị gác lại về pending với attempts = 0, và quyết định nó cần những phép kiểm tra nào (ai được chạy nó, và chuyện gì xảy ra với các event sau đó của aggregate đã chờ phía sau nó)."),
    ],
});
