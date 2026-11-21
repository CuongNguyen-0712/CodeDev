// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Producer idempotent và acks",
    description:
        "Với acks=1, một lần leader gặp sự cố đã lặng lẽ làm rơi một OrderPlaced; với retry mà không có idempotence, một lần mất acknowledgement đã ghi một event khác hai lần. Bạn sẽ học acks, min.insync.replicas, retry, delivery timeout, idempotence và request đang bay (in flight) mỗi thứ đảm bảo điều gì, rồi sửa cấu hình producer để một event không bao giờ bị mất và không bao giờ được lưu hai lần.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "api produce các event đơn hàng vào orders.v1 (replication factor 3, min.insync.replicas 2). Trong một tháng, team đã gặp cả hai lỗi mà một producer có thể gây ra: một đơn hàng không bao giờ tới được courier-matcher sau một lần khởi động lại broker, và một đơn hàng được đề xuất cho hai tài xế cùng lúc.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là cấu hình producer, được chọn vì tốc độ:"),
        code("ini", `
acks=1
retries=10
enable.idempotence=false
max.in.flight.requests.per.connection=10`, "api producer settings"),
        bullets([
            "Broker-2, leader của partition 7, tắt ngay sau khi acknowledge OrderPlaced o-2977. Broker-3 tiếp quản mà không có record đó; o-2977 không bao giờ tới được consumer nào, và offset của nó bị dùng lại.",
            "OrderPlaced o-3050 bị timeout sau 30 giây và được thử lại. Cả hai request đều đã được ghi: partition chứa cùng một event ở offset 77309 và 77310, và courier-matcher đề xuất đơn đó hai lần.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**acks quy định khi nào một lần ghi được tính.** `0`: producer không chờ. `1`: leader đã có record. `all` (`-1`): mọi replica trong tập in-sync replica (ISR) đã có nó. Chỉ `all` sống sót qua một lần leader gặp sự cố, vì leader mới luôn được chọn từ ISR.",
            "**min.insync.replicas canh giữ acks=all.** Với `min.insync.replicas=2`, một lần ghi với acks=all cần ít nhất hai in-sync replica; nếu không, broker trả về NotEnoughReplicas, và producer sẽ thử lại. Nó không có tác dụng gì với producer dùng acks=1.",
            "**Retry bị giới hạn theo thời gian.** Producer thử lại các lỗi có thể retry cho tới khi `delivery.timeout.ms` (mặc định hai phút) hết; `retries` thường được để ở giá trị mặc định rất lớn. Mỗi request chờ phản hồi trong `request.timeout.ms` (mặc định 30 giây).",
            "**Timeout không có nghĩa là lần ghi thất bại.** Khi một acknowledgement bị mất, producer không thể biết broker đã lưu record hay chưa, nên một lần thử lại có thể ghi nó thêm lần nữa.",
            "**Idempotence loại bỏ bản trùng do producer.** Với `enable.idempotence=true`, producer nhận một producer id và đánh số các record của nó theo từng partition; broker bỏ một record có sequence number mà nó đã có và từ chối một khoảng trống. Nó đòi hỏi `acks=all`, retry lớn hơn 0 và tối đa 5 request đang bay trên mỗi kết nối. Các client gần đây bật nó mặc định khi các cấu hình khác cho phép; hãy đặt nó tường minh để một thay đổi cấu hình không thể lặng lẽ tắt nó.",
            "**Request đang bay (in-flight) và thứ tự.** Khi có nhiều request đang bay, một request đầu tiên bị lỗi và được thử lại sau khi request thứ hai đã thành công sẽ nằm sau request đó. Idempotence giữ thứ tự cho tối đa 5 request đang bay, vì broker từ chối record sai thứ tự cho tới khi khoảng trống được lấp.",
            "**Transaction là một công cụ khác.** Nó làm cho một bước đọc-xử lý-ghi trở nên nguyên tử trên nhiều topic. Một producer chỉ publish event thì cần idempotence, không cần transaction.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Đặt các thuộc tính producer một cách tường minh. Với `@confluentinc/kafka-javascript`, chúng được truyền dưới dạng thuộc tính librdkafka; hãy xem tài liệu của client để biết tên các tùy chọn kiểu KafkaJS của nó:"),
        code("ini", `
acks=all
enable.idempotence=true
delivery.timeout.ms=120000
max.in.flight.requests.per.connection=5
# retries: keep the client's default (very large); delivery.timeout.ms bounds the total time`, "api producer settings"),
        p("Báo lỗi rõ ràng khi hết ngân sách thời gian, để đơn hàng có thể được đánh dấu là chưa publish và được outbox (bài 6) thử lại thay vì biến mất:"),
        code("ts", `
try {
  await producer.send({ topic: "orders.v1", messages: [message] });
} catch (error) {
  // delivery.timeout.ms expired or a non-retriable error: the event was NOT confirmed.
  logger.error({ orderId: event.orderId, error }, "order event not published");
  throw error;
}`, "api/src/events/publish.ts"),
        callout("info", "Idempotence tính theo từng phiên producer",
            "Broker khử trùng lặp các lần gửi lại của một instance producer. Nếu pod api khởi động lại giữa hai lần thử, producer mới có id mới và có thể ghi event thêm lần nữa. Đó là lý do consumer vẫn khử trùng lặp theo id event (bài 4)."),

        h2("Kiểm chứng"),
        code("bash", `
kafka-topics --bootstrap-server kafka:9092 --describe --topic orders.v1 | head -1
# ... ReplicationFactor: 3  Configs: min.insync.replicas=2
# Stop one broker during a load test, then count events against the api's own count:
kafka-get-offsets --bootstrap-server kafka:9092 --topic orders.v1 \\
  | awk -F: '{ sum += $3 } END { print sum }'
# equals the number of orders the load test placed: nothing lost, nothing doubled`, "terminal"),
        p("Trong log khởi động của producer, cấu hình thực tế liệt kê `enable.idempotence = true` và `acks = -1` (\"all\")."),

        h2("Lỗi thường gặp"),
        bullets([
            "**acks=all với min.insync.replicas=1.** Mặc định của topic là 1, nên acks=all được thỏa mãn chỉ bởi leader và hoạt động giống acks=1 khi các follower bị tụt lại. Kiểm tra `Configs:` trong `kafka-topics --describe` cho mọi topic production.",
            "**Cấu hình không tương thích.** Yêu cầu idempotence với acks=1 hoặc hơn 5 request đang bay khiến client từ chối khởi động (hoặc, khi idempotence không được yêu cầu tường minh, chạy mà không có nó). Hãy đọc cấu hình thực tế trong log khởi động của producer.",
            "**Retry không giới hạn thời gian.** Một `delivery.timeout.ms` khổng lồ khiến một request treo rất lâu trong khi api chờ nó. Hãy giữ mặc định hai phút và xử lý lỗi.",
        ]),

        challenge("chal_quiz_kfk_121"),
        p("Giờ hãy sửa cấu hình. Trình soạn thảo chứa `main.ts` với `producerConfig()` bị thiếu các cấu hình, mỗi chỗ được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình là cấu hình của tháng trước. Chạy code sẽ khởi động producer và phát lại bốn sự cố trên một partition."),
        challenge("chal_coding_kfk_122"),
    ],
});
