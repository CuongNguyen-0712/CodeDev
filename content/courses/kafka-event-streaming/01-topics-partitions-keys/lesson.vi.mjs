// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Topic, partition và key của message",
    description:
        "Các event đơn hàng đầu tiên của Rice Rocket tới consumer sai thứ tự, và bản sửa dùng key theo nhà hàng lại khiến một partition gánh cả giờ cao điểm trưa của một chuỗi nhà hàng. Bạn sẽ học Kafka đảm bảo thứ tự cho những gì và không đảm bảo cho những gì - partition, key, partitioner mặc định, số partition và replication - rồi đặt key cho các event đơn hàng để mỗi đơn giữ đúng thứ tự và tải được dàn đều.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Giờ api publish mọi event đơn hàng (OrderPlaced, OrderAccepted, CourierAssigned, OrderDelivered, OrderCancelled) vào topic orders.v1, và ba service tiêu thụ nó: courier-matcher, notifications và analytics. Khách hàng nhận \"Tài xế của bạn đã tới\" trước cả \"Một tài xế đã nhận đơn của bạn\", và một tuần sau courier-matcher tụt lại 18.000 event vào giờ trưa trong khi phần lớn consumer của nó ngồi không.",
    },

    content: [
        h2("Bối cảnh"),
        p("Producer đầu tiên, nằm trong api, gửi từng event mà không có key:"),
        code("ts", `
await producer.send({
  topic: "orders.v1",
  messages: [{ value: JSON.stringify(event) }],
});`, "api/src/events/publish.ts"),
        bullets([
            "Với đơn o-1842, bốn event rơi vào các partition 3, 0, 5 và 1, và notifications xử lý OrderDelivered trước CourierAssigned.",
            "Bản sửa nhanh dùng `key: event.restaurantId`. Vào giờ trưa, partition 4 có lag 18.225 trong khi mười một partition còn lại dưới 10: phần lớn đơn buổi trưa đến từ một chuỗi nhà hàng.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một topic được chia thành các partition, và mỗi partition là một log có thứ tự, chỉ cho thêm.** Mọi record nhận một offset trong partition của nó. Kafka chỉ đảm bảo thứ tự bên trong một partition; giữa các partition hoàn toàn không có thứ tự.",
            "**Một consumer group đọc mỗi partition bằng đúng một consumer của nó.** Các partition được xử lý độc lập và song song, nên hai event ở hai partition khác nhau có thể được xử lý theo thứ tự bất kỳ. Số consumer nhiều hơn số partition thì những consumer thừa sẽ ngồi không.",
            "**Key chọn partition.** Partitioner mặc định hash các byte của key bằng murmur2 rồi lấy kết quả modulo số partition, nên cùng một key luôn rơi vào cùng một partition. Record không có key được rải ra các partition, không có thứ tự nào giữa chúng.",
            "**Đặt key theo thực thể mà các event của nó phải giữ đúng thứ tự.** Với event đơn hàng, đó là id đơn hàng: mọi event của một đơn dùng chung một partition, và hàng nghìn id đơn hàng được rải đều. Một key thô (nhà hàng, thành phố) tạo ra một partition nóng ngay khi một giá trị gánh phần lớn lưu lượng.",
            "**Chọn số partition ngay từ đầu.** Thêm partition về sau làm thay đổi `hash mod count`, nên các key đang có bị dời chỗ và một đơn hàng có thể bị tách qua hai partition trong một khoảng thời gian. Partition có thể thêm, không bao giờ bớt được. Số partition cũng là mức trần cho độ song song của một group.",
            "**Replication bảo vệ dữ liệu.** Một topic production dùng replication factor 3 và `min.insync.replicas` 2: một broker có thể ngừng hoạt động mà thao tác ghi vẫn thành công với hai bản sao. Kafka 4 chạy ở chế độ KRaft, nên topic được quản lý bởi chính các controller của broker, không có ZooKeeper.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Tạo topic một lần, chừa chỗ để tăng trưởng:"),
        code("bash", `
kafka-topics --bootstrap-server kafka:9092 --create --topic orders.v1 \\
  --partitions 12 --replication-factor 3 --config min.insync.replicas=2`, "terminal"),
        p("Đặt key cho mọi event theo id đơn hàng của nó và đưa loại event cùng phiên bản schema vào header, để consumer có thể bỏ qua hoặc định tuyến một event trước khi parse nó. Client là `@confluentinc/kafka-javascript`, có promise API theo phong cách KafkaJS (bản thân KafkaJS không còn được bảo trì tích cực):"),
        code("ts", `
import { KafkaJS } from "@confluentinc/kafka-javascript";

const kafka = new KafkaJS.Kafka({ kafkaJS: { brokers: process.env.KAFKA_BROKERS!.split(",") } });
const producer = kafka.producer();
await producer.connect();

export async function publish(event: OrderEvent) {
  await producer.send({
    topic: "orders.v1",
    messages: [{
      key: event.orderId,
      value: JSON.stringify(event),
      headers: { "event-type": event.type, "schema-version": "1" },
    }],
  });
}`, "api/src/events/publish.ts"),
        callout("info", "Khi một đơn hàng không phải là đơn vị",
            "Chỉ đặt key theo một thực thể thô hơn khi các event của những đơn hàng khác nhau phải có thứ tự tương đối với nhau, ví dụ các thay đổi thực đơn của một nhà hàng. Khi đó hãy tính số partition theo key bận nhất, hoặc tách key đó (id nhà hàng cộng một bucket) và chấp nhận thứ tự theo từng bucket."),

        h2("Kiểm chứng"),
        code("bash", `
kafka-topics --bootstrap-server kafka:9092 --describe --topic orders.v1 | head -1
# Topic: orders.v1  PartitionCount: 12  ReplicationFactor: 3  Configs: min.insync.replicas=2
kafka-console-consumer --bootstrap-server kafka:9092 --topic orders.v1 --from-beginning \\
  --property print.key=true --property print.partition=true | grep o-2005
# Partition:7  o-2005  {"type":"OrderPlaced",...}
# Partition:7  o-2005  {"type":"OrderAccepted",...}
# Partition:7  o-2005  {"type":"CourierAssigned",...}
# Partition:7  o-2005  {"type":"OrderDelivered",...}
kafka-consumer-groups --bootstrap-server kafka:9092 --describe --group courier-matcher
# the LAG column stays in the same range on all 12 partitions during the lunch rush`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Key quá mịn.** Đặt key theo id event rải tải hoàn hảo nhưng tách mọi đơn hàng qua nhiều partition, về mặt thứ tự thì chẳng khác gì không có key. Cách nhận ra: grep một id đơn hàng trong console consumer với `print.partition=true`.",
            "**Tăng partition khi đang có lưu lượng.** `--alter --partitions` ánh xạ lại phần lớn key cùng lúc. Hãy nhận ra rủi ro trước khi chạy: mọi consumer dựa vào thứ tự theo key sẽ thấy một khoảng thời gian ngắn thứ tự bị xáo trộn. Hãy tính số partition cho vài năm tăng trưởng, hoặc chuyển sang một topic mới.",
            "**Replication factor 1 trên production.** Một topic được tạo với các giá trị mặc định của cluster dev có thể chỉ có một replica: một lần khởi động lại broker làm mất các partition của nó cho tới khi broker quay lại. Kiểm tra `ReplicationFactor` trong `kafka-topics --describe`.",
        ]),

        challenge("chal_quiz_kfk_111"),
        p("Giờ hãy đặt key cho các event. Trình soạn thảo chứa `main.ts` với spec của topic và `toMessage` bị thiếu các khối chính, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại những lần thử đầu tiên. Chạy code sẽ produce một đợt cao điểm trưa vào một broker in-memory dùng partitioner mặc định của Kafka, rồi kiểm tra thứ tự theo từng đơn hàng và độ phân bổ trên các partition."),
        challenge("chal_coding_kfk_112"),
    ],
});
