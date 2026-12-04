// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Transactional outbox và phân phối at-least-once",
    description:
        "order-service của Rice Rocket gửi OrderPlaced từ bên trong transaction database: tài xế nhận được lời mời giao những đơn hàng đã bị rollback, và checkout ngừng mỗi khi Kafka ngừng. Bạn sẽ học pattern outbox trong Spring Boot - hàng event được ghi trong transaction của đơn hàng, một relay chiếm các hàng bằng FOR UPDATE SKIP LOCKED, publish, chờ ack rồi mới đánh dấu hàng đã gửi - và sửa relay đó.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "order-service (Spring Boot, PostgreSQL) publish OrderPlaced lên Kafka topic orders.v1, nơi courier-matcher tiêu thụ. Hai sự cố trong một tuần: lời mời giao cho những đơn hàng không tồn tại, và 20 phút checkout ngừng hoạt động trong lúc nâng cấp Kafka.",
    },

    content: [
        h2("Bối cảnh"),
        p("Phương thức checkout, và những gì log cho thấy về một trong các đơn hàng ma:"),
        code("java", `
@Transactional
public Order place(PlaceOrder cmd) {
    Order order = orders.save(Order.from(cmd));                  // INSERT is flushed at commit
    kafka.send("orders.v1", order.id(), new OrderPlaced(order.id()));
    return order;
}`, "OrderService.java"),
        code("text", `
10:42:07.118 KafkaProducer        sent orders.v1 key=o-88213 offset=91822
10:42:07.131 SqlExceptionHelper   ERROR: duplicate key value violates unique constraint "orders_idempotency_key"
10:42:07.132 TransactionInterceptor rolling back order placement
-- during the Kafka upgrade, 14:03-14:23:
14:03:41.904 OrderController      POST /orders 500 org.apache.kafka.common.errors.TimeoutException`, "order-service logs"),
        bullets([
            "Kafka nhận event 13 ms trước khi PostgreSQL từ chối đơn hàng: courier-matcher mời giao một đơn hàng chưa từng tồn tại.",
            "Trong lúc Kafka không khả dụng, `kafka.send` bị timeout ngay trong request và mọi lượt checkout trả về 500.",
            "Dời lệnh gửi ra sau commit (một `@TransactionalEventListener(AFTER_COMMIT)`) sửa được vấn đề thứ nhất nhưng tạo ra vấn đề khác: một pod khởi động lại giữa commit và lệnh gửi sẽ làm mất event.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**`@Transactional` chỉ bao phủ database.** Một lệnh gửi Kafka bên trong nó là một hệ thống thứ hai với kết quả riêng; không rollback nào thu hồi được một record mà Kafka đã ack.",
            "**Outbox.** Trong cùng transaction với đơn hàng, insert một hàng vào bảng `outbox` (`id`, `aggregate_id`, `type`, `payload`, `sent_at`). Đơn hàng và ý định publish giờ cùng commit hoặc cùng rollback, và checkout không còn phụ thuộc vào việc Kafka có đang chạy hay không.",
            "**Relay.** Một job định kỳ (hoặc Debezium đọc WAL) publish các hàng outbox đã commit theo thứ tự id, với order id làm Kafka key, và chỉ đánh dấu một hàng đã gửi sau khi Kafka ack nó. Một lần crash giữa hai bước đó sẽ gửi lại hàng: phân phối là at-least-once, nên consumer khử trùng lặp theo id event (bài 4).",
            "**Nhiều pod relay.** `SELECT ... FOR UPDATE SKIP LOCKED` cho mỗi pod lock lô riêng của mình và bỏ qua các hàng pod khác đang giữ, không phải chờ. Không có mệnh đề lock, cả hai pod đọc cùng các hàng; chỉ với `FOR UPDATE`, pod thứ hai bị chặn cho tới khi pod đầu commit.",
            "**Thứ tự giữa các pod không tự nhiên mà có.** Mỗi lô theo thứ tự id, nhưng hai pod có thể publish hai event của cùng một đơn hàng từ hai lô khác nhau theo sai thứ tự. Hãy chạy một relay active duy nhất, chia việc chiếm hàng theo hash của `aggregate_id`, hoặc để consumer kiểm tra version theo từng đơn hàng.",
        ]),

        flow("outbox", {
            alt: "order-service ghi đơn hàng và một hàng OrderPlaced vào outbox trong một transaction PostgreSQL rồi trả 201. OutboxRelay claim hàng đó, publish lên topic Kafka orders.v1, chờ xác nhận và chỉ sau đó mới đánh dấu hàng là đã gửi.",
            caption: "Đơn hàng và event của nó commit cùng nhau; relay chỉ đánh dấu hàng đã gửi sau khi Kafka xác nhận.",
            text: {
                "title": "Đơn hàng và event của nó commit cùng nhau",
                "nodes.client": "Khách hàng",
                "steps.0.caption": "order-service không bao giờ nói chuyện với Kafka. Một bảng outbox nằm trong cùng database PostgreSQL với các đơn hàng, và một relay đọc nó.",
                "steps.1.caption": "Một khách hàng đặt đơn.",
                "steps.1.effect": "nhận request",
                "steps.2.caption": "Một transaction insert đơn hàng và một hàng OrderPlaced vào outbox. Cả hai cùng commit hoặc cùng không.",
                "steps.2.effect": "commit cả hai hàng",
                "steps.3.caption": "Checkout trả 201 mà không chờ Kafka.",
                "steps.4.caption": "Relay claim các hàng chưa gửi bằng FOR UPDATE SKIP LOCKED, theo thứ tự id.",
                "steps.4.effect": "claim 1 hàng",
                "steps.5.caption": "Nó publish hàng đó với order id làm key, và chờ Kafka xác nhận.",
                "steps.5.effect": "đã xác nhận",
                "steps.6.caption": "Chỉ sau đó nó mới đặt sent_at cho hàng. Nếu crash trước đó, hàng bị gửi lại, nên delivery là at-least-once.",
                "steps.6.effect": "đã đặt sent_at",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Checkout ghi đơn hàng và event của nó; không gì nói chuyện với Kafka:"),
        code("java", `
@Transactional
public Order place(PlaceOrder cmd) {
    Order order = orders.save(Order.from(cmd));
    outbox.save(OutboxEvent.of(order.id(), "OrderPlaced", json.write(new OrderPlaced(order.id()))));
    return order;
}`, "OrderService.java"),
        p("Relay chiếm một lô, publish từng hàng và chờ ack trước khi đánh dấu nó:"),
        code("java", `
@Component
class OutboxRelay {
    private static final String CLAIM = """
        SELECT id, aggregate_id, type, payload FROM outbox
        WHERE sent_at IS NULL ORDER BY id LIMIT ? FOR UPDATE SKIP LOCKED""";

    @Scheduled(fixedDelay = 500)
    @Transactional
    public void relay() {
        for (OutboxRow row : jdbc.query(CLAIM, OutboxRow.MAPPER, 100)) {
            try {
                kafka.send("orders.v1", row.aggregateId(), row.payload()).get(10, TimeUnit.SECONDS);
            } catch (Exception e) {
                break;                      // Kafka not reachable: the rest stays for the next poll
            }
            jdbc.update("UPDATE outbox SET sent_at = now() WHERE id = ?", row.id());
        }
    }
}`, "OutboxRelay.java"),
        callout("info", "Debezium thay cho poller",
            "Một connector change-data-capture đọc các lần insert outbox đã commit từ write-ahead log của PostgreSQL và publish chúng, không cần query polling và không cần cột `sent_at`. Đó là thêm một hệ thống phải vận hành; các đảm bảo vẫn là at-least-once như cũ."),

        h2("Kiểm chứng"),
        code("bash", `
# events waiting longer than a minute (alert on this, not on CPU)
psql -c "SELECT count(*), min(created_at) FROM outbox WHERE sent_at IS NULL AND created_at < now() - interval '1 minute'"
# stop Kafka for a minute, place orders, start it again: checkout keeps answering 201
for i in 1 2 3; do curl -s -o /dev/null -w '%{http_code}\\n' -X POST localhost:8080/orders -d @order.json; done
# 201 201 201
# every committed order has exactly one OrderPlaced (dedupe by event id on the consumer side)
kafka-console-consumer --bootstrap-server kafka:9092 --topic orders.v1 --from-beginning --timeout-ms 5000 | wc -l`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Không chờ ack.** `KafkaTemplate.send` trả về một future; đánh dấu hàng đã gửi ngay sau khi gọi nó là đánh dấu những event có thể vẫn thất bại. Hãy chờ future (kèm timeout) trước lệnh UPDATE; phát hiện lỗi này bằng cách dừng Kafka và tìm các hàng được đánh dấu đã gửi nhưng chưa bao giờ tới topic.",
            "**Một outbox chỉ biết phình ra.** Hãy xóa hoặc lưu trữ các hàng đã gửi theo lịch (hoặc partition bảng theo ngày); outbox lớn làm query chiếm hàng chậm đi. Theo dõi kích thước bảng và thời gian chạy query chiếm hàng.",
            "**Tưởng là exactly-once.** Một pod relay bị kill sau khi Kafka đã ack nhưng trước khi transaction của nó commit sẽ publish lại hàng đó ở lần poll kế tiếp. Consumer phải coi một id event lặp lại là đã được xử lý.",
        ]),

        challenge("chal_quiz_jrm_151"),
        p("Giờ hãy sửa relay. Trình soạn thảo chứa `Main.java` với ba chỗ cần sửa bị thiếu, mỗi chỗ đánh dấu bằng một dòng `// [ ]`: nhấp vào một mảnh để điền vào một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố ý lặp lại các bug của tuần trước. Chạy code sẽ phát lại một đơn hàng bị rollback, một lần Kafka ngừng hoạt động, một lỗi giữa chừng một lô và hai pod relay cùng poll, rồi báo cáo những gì đã tới Kafka."),
        challenge("chal_coding_jrm_152"),
    ],
});
