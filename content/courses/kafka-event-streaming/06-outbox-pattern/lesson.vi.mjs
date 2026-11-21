// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Pattern outbox từ database tới Kafka",
    description:
        "api đơn hàng của Rice Rocket ghi đơn vào PostgreSQL rồi mới produce OrderPlaced lên Kafka: một lần broker chập chờn để lại những đơn hàng không có event, và đảo thứ tự hai lời gọi lại tạo ra event cho những đơn hàng đã bị rollback. Bạn sẽ học vì sao không thể ghi vào hai hệ thống một cách nguyên tử, ghi event vào một bảng outbox trong chính transaction của đơn hàng, và xây dựng relay chuyển chúng sang Kafka mà không làm mất event nào.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Mọi thay đổi của một đơn hàng (đặt, thanh toán, gán tài xế, hủy) phải tới được orders.v1, nơi courier-matcher và service thông báo đọc nó. api ghi đơn hàng vào PostgreSQL 17 và publish event, và hai lần ghi này cứ liên tục lệch nhau.",
    },

    content: [
        h2("Bối cảnh"),
        p("Phiên bản đầu tiên commit đơn hàng, rồi mới publish:"),
        code("ts", `
await db.query("INSERT INTO orders (id, status, ...) VALUES ($1, 'placed', ...)", [order.id]);
await producer.send({ topic: "orders.v1", messages: [{ key: order.id, value: JSON.stringify(placed) }] });`, "src/orders/place.ts"),
        bullets([
            "Vào một tối thứ Sáu, các broker được khởi động lại lần lượt để nâng cấp. Trong khoảng 40 giây, `send` thất bại sau khi INSERT đã commit: 31 đơn hàng đã được đặt và thanh toán, và không tài xế nào từng được mời nhận chúng.",
            "Bản sửa nhanh đảo hai dòng. Một tuần sau, một lỗi serialization đã rollback INSERT sau khi `send` đã thành công: courier-matcher gán tài xế cho một đơn hàng không tồn tại.",
        ]),
        p("Không thứ tự nào của hai lời gọi là an toàn: luôn có một thời điểm khi một lần ghi đã xong còn lần kia thì chưa, và tiến trình có thể chết hoặc một lời gọi có thể timeout đúng lúc đó."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Vấn đề dual write.** PostgreSQL và Kafka không dùng chung một transaction. Lồng lệnh send vào bên trong transaction của database cũng không giúp được: broker có thể lưu event mà COMMIT vẫn thất bại.",
            "**Outbox: một transaction, hai bảng.** api chèn đơn hàng và một hàng vào bảng `outbox` trong cùng một transaction. Hoặc cả hai được commit, hoặc không cái nào: không có event nào thiếu đơn hàng của nó, không có đơn hàng nào thiếu event của nó.",
            "**Một relay chuyển các hàng đi.** Nó đọc các hàng chưa gửi, cũ nhất trước (`ORDER BY id`), publish chúng, chờ acknowledgement của broker, và chỉ khi đó mới đánh dấu chúng là đã gửi. Nếu nó chết giữa lúc publish và lúc đánh dấu, nó sẽ gửi lại những hàng đó: việc phân phối là at least once.",
            "**Consumer khử trùng lặp theo id event.** Mọi hàng outbox mang một id event duy nhất, được gửi dưới dạng header. Một consumer ghi lại các id nó đã xử lý (ví dụ trong bảng riêng của nó, cùng transaction với thay đổi của chính nó) và bỏ qua các lần lặp lại.",
            "**Thứ tự theo từng đơn hàng.** Publish với id đơn hàng làm key, để mọi event của một đơn hàng đi vào một partition, theo thứ tự của các id outbox. Một relay đọc mà không có `ORDER BY` hoặc publish mà không có key có thể phân phối OrderCancelled trước OrderPlaced.",
            "**Change data capture là loại relay còn lại.** Một connector như Debezium đọc các lần chèn outbox đã commit từ write-ahead log thay vì poll bảng. Transaction của api vẫn giữ nguyên.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Bảng outbox, với một partial index để truy vấn của relay luôn nhanh dù còn bao nhiêu hàng đã gửi:"),
        code("sql", `
CREATE TABLE outbox (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    aggregate_id  text        NOT NULL,              -- the order id, used as the Kafka key
    event_id      text        NOT NULL UNIQUE,       -- consumers dedupe on it
    type          text        NOT NULL,              -- OrderPlaced, OrderPaid, ...
    payload       jsonb       NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    sent_at       timestamptz
);
CREATE INDEX outbox_unsent ON outbox (id) WHERE sent_at IS NULL;`, "migrations/0042_outbox.sql"),
        p("Việc đặt một đơn hàng ghi cả hai hàng trong một transaction:"),
        code("ts", `
await db.transaction(async (tx) => {
  await tx.query("INSERT INTO orders (id, status, ...) VALUES ($1, 'placed', ...)", [order.id]);
  await tx.query(
    "INSERT INTO outbox (aggregate_id, event_id, type, payload) VALUES ($1, $2, 'OrderPlaced', $3)",
    [order.id, \`\${order.id}:1\`, JSON.stringify(placed)],
  );
});`, "src/orders/place.ts"),
        p("Relay chạy như một tiến trình riêng (một replica) mỗi giây:"),
        code("ts", `
function relayOnce(db: Db, producer: Producer, batchSize: number): number {
  const rows = db.query(
    "SELECT id, aggregate_id, event_id, type, payload FROM outbox WHERE sent_at IS NULL ORDER BY id LIMIT $1",
    [batchSize],
  );
  if (rows.length === 0) return 0;
  producer.send("orders.v1", rows.map((row) => ({
    key: row.aggregateId,
    value: row.payload,
    headers: { "event-id": row.eventId, "event-type": row.type },
  })));
  db.query("UPDATE outbox SET sent_at = now() WHERE id = ANY($1)", [rows.map((row) => row.id)]);
  return rows.length;
}`, "src/outbox-relay.ts"),
        callout("info", "Vì sao chỉ một replica relay",
            "Hai relay cùng poll một bảng sẽ gửi cùng các hàng hai lần và, tệ hơn, có thể publish hai event của một đơn hàng sai thứ tự. Hãy chạy một replica duy nhất (một Kubernetes Deployment với `replicas: 1` và chiến lược Recreate), hoặc lấy một advisory lock của PostgreSQL ở đầu mỗi lượt để chỉ một relay làm việc tại một thời điểm."),

        h2("Kiểm chứng"),
        code("bash", `
# Nothing waits for long: the oldest unsent row is seconds old.
psql "$DATABASE_URL" -c "SELECT count(*) AS unsent, now() - min(created_at) AS oldest FROM outbox WHERE sent_at IS NULL"
#  unsent |     oldest
# --------+-----------------
#       2 | 00:00:00.812

# Every event of one order is on one partition, in order:
kafka-console-consumer.sh --bootstrap-server $BROKERS --topic orders.v1 --from-beginning \\
  --property print.partition=true --property print.key=true | grep o-2002
# Partition:4  o-2002  {"eventId":"o-2002:1","type":"OrderPlaced",...}
# Partition:4  o-2002  {"eventId":"o-2002:2","type":"OrderCancelled",...}`, "terminal"),
        p("Sau đó dừng các broker trong một phút ở staging: số hàng chưa gửi tăng lên, và giảm về 0 khi broker quay lại, không đơn hàng nào bị thiếu event."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Đánh dấu trước khi publish.** Trông như nó tránh được bản trùng, nhưng khi `send` thất bại sau UPDATE thì các hàng đã được đánh dấu là đã gửi và không bao giờ được publish. Cách nhận ra: so sánh các id outbox với những gì consumer đã thấy sau một lần broker ngừng dịch vụ ở staging.",
            "**Consumer giả định exactly once.** Một lần relay crash sẽ gửi lại batch cuối cùng. Một consumer không kiểm tra id event sẽ trừ tiền hoặc gán tài xế hai lần. Hãy kill relay giữa một batch ở staging và đếm các id event đã xử lý.",
            "**Một outbox chỉ có tăng.** Các hàng đã gửi chất đống và bảng phình to. Hãy xóa các hàng đã gửi cũ hơn vài ngày trong một job chạy hằng đêm (bài 9 của khóa Kubernetes), hoặc partition bảng theo ngày và drop các partition cũ.",
        ]),

        challenge("chal_quiz_kfk_161"),
        p("Giờ hãy viết relay. Trình soạn thảo chứa `src/outbox-relay.ts` bị thiếu các khối chính, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình là những lối tắt hấp dẫn. Chạy code sẽ commit các đơn hàng theo từng lượt, rollback một số transaction, đánh sập broker và kill relay vào những thời điểm tệ nhất, rồi kiểm tra những gì đã tới được `orders.v1`."),
        challenge("chal_coding_kfk_162"),
    ],
});
