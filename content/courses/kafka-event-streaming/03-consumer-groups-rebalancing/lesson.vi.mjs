// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Consumer group và rebalancing",
    description:
        "Rice Rocket bật autoscale cho các consumer courier-matcher và nhận về những pod ngồi không, một group bị đứng mỗi lần scale, và các đơn hàng được ghép tài xế hai lần sau một batch chậm. Bạn sẽ học cách một consumer group chia partition, một lần rebalance làm gì dưới giao thức eager và cooperative, hai bộ đếm giờ loại một member khỏi group, và cách một worker commit tiến độ của nó trước khi partition bị dời đi.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "courier-matcher đọc các event đơn hàng từ orders.v1 (6 partition, key theo id đơn hàng) và ghép một tài xế cho mỗi đơn. Nó chạy trên Kubernetes với một HPA. Vào buổi tối bận rộn đầu tiên, HPA tăng lên 9 pod, group bị đứng mỗi lần scale, và một số khách hàng nhận hai tài xế trong khi những đơn khác không có tài xế nào.",
    },

    content: [
        h2("Bối cảnh"),
        p("Consumer được viết trong một buổi chiều. Nó poll, ghép tài xế, và để client tự commit ở chế độ nền:"),
        code("ts", `
const consumer = kafka.consumer({ "group.id": "courier-matcher", "enable.auto.commit": true });
await consumer.subscribe({ topics: ["orders.v1"] });
await consumer.run({
  eachMessage: async ({ message }) => {
    await matchCourier(JSON.parse(message.value.toString()));   // 0.3 to 1 s per order
  },
});`, "courier-matcher/src/main.ts"),
        bullets([
            "Lúc 18:40, HPA scale từ 6 lên 9 pod. Consumer lag tiếp tục tăng; `kafka-consumer-groups.sh --describe --members` cho thấy ba member có 0 partition.",
            "Mỗi lần scale (lên hoặc xuống) làm việc ghép tài xế đứng lại trên mọi pod trong vài giây.",
            "Một pod ghi log `Application maximum poll interval (300000ms) exceeded ... leaving group`; sau đó 9 đơn hàng nhận thêm một tài xế thứ hai.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một partition, một bên đọc cho mỗi group.** Các partition của một topic được chia cho các member của một consumer group, và mỗi partition được tối đa một member đọc tại một thời điểm; nhờ vậy các record của một key giữ đúng thứ tự. Các member vượt quá số partition không nhận được gì.",
            "**Một lần rebalance dời partition.** Nó bắt đầu khi một member tham gia, rời đi, hoặc bị coi là đã chết. Group phát ra một bản phân công mới, và một member phải ngừng đọc những gì nó mất và bắt đầu đọc những gì nó nhận thêm.",
            "**Eager và cooperative.** Dưới giao thức eager (range, round-robin), mọi member trước tiên thu hồi toàn bộ partition của mình, rồi tất cả nhận một bản phân công mới: cả group tạm dừng. Phân công cooperative-sticky diễn ra từng phần (incremental): các member giữ những gì chúng vẫn sở hữu và chỉ những partition bị dời mới bị thu hồi. Kafka 4 thêm một giao thức group do broker điều khiển (KIP-848), vốn được thiết kế để chạy từng phần; bạn có dùng được hay không phụ thuộc vào phiên bản client.",
            "**Hai bộ đếm giờ.** `session.timeout.ms` (mặc định 45 s ở các phiên bản gần đây) hết hạn khi heartbeat ngừng, ví dụ khi một pod chết. `max.poll.interval.ms` (mặc định 5 phút) hết hạn khi khoảng cách giữa hai lần poll quá dài: một batch chậm. Heartbeat chạy ở chế độ nền, nên nó không cứu được một batch chậm.",
            "**Commit những gì bạn đã xử lý, trước khi bạn mất nó.** Offset đã commit của một partition là record tiếp theo mà group đọc sau một lần dời: offset đã xử lý cuối cùng + 1. Hãy commit nó khi partition bị thu hồi (client gọi bạn trước khi giao chúng đi), và theo định kỳ. Những gì đã xử lý mà chưa commit sẽ chạy lại trên chủ sở hữu mới: at-least-once.",
            "**Static membership.** Đặt `group.instance.id` (ví dụ bằng tên pod của một StatefulSet) cho phép một pod khởi động lại lấy lại các partition của nó mà không cần rebalance, nếu nó quay lại trong session timeout.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Đặt trần HPA bằng số partition, chuyển sang rebalancing từng phần, giữ batch thấp hơn nhiều so với poll interval và commit thủ công:"),
        code("ts", `
// courier-matcher/src/config.ts (librdkafka property names, used by @confluentinc/kafka-javascript)
export const consumerConfig = {
  "group.id": "courier-matcher",
  "partition.assignment.strategy": "cooperative-sticky",
  "enable.auto.commit": false,          // the worker commits what it handled
  "max.poll.interval.ms": 300000,       // 5 min between polls at most
  "session.timeout.ms": 45000,
};
export const MAX_BATCH = 100;           // 100 x ~1 s per order, far below 5 min`, "courier-matcher/src/config.ts"),
        code("yaml", `
spec:
  minReplicas: 2
  maxReplicas: 6        # orders.v1 has 6 partitions: a 7th pod would sit idle`, "k8s/courier-matcher-hpa.yaml"),
        p("Worker giữ hai offset cho mỗi partition: những gì nó đã fetch và những gì nó đã xử lý. Chỉ offset thứ hai là an toàn để commit. Callback rebalance của client gọi `onRevoke` trước khi partition bị dời và `onAssign` sau đó:"),
        code("ts", `
onAssign(partitions) {
  for (const p of partitions) {
    const start = committedOffset("courier-matcher", "orders.v1", p) ?? 0;
    position.set(p, start);
    done.set(p, start);
  }
},
onRevoke(partitions) {
  for (const p of partitions) {
    const next = done.get(p);
    if (next !== undefined) commit("courier-matcher", "orders.v1", p, next);
    position.delete(p);
    done.delete(p);
  }
},`, "courier-matcher/src/worker.ts"),
        callout("info", "Ở đây không có exactly once",
            "Việc ghép tài xế gọi một service bên ngoài, nên commit và side effect không thể xảy ra một cách nguyên tử. Hãy lường trước việc một record chạy lại sau một lần crash hoặc một lần bị đá khỏi group, và làm cho handler an toàn khi lặp lại (bài 4)."),

        h2("Kiểm chứng"),
        code("bash", `
kafka-consumer-groups.sh --bootstrap-server kafka:9092 --describe --group courier-matcher
# GROUP            TOPIC      PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG  CONSUMER-ID ...
# courier-matcher  orders.v1  0          18211           18214           3    courier-matcher-7f9c-0a1b ...
# courier-matcher  orders.v1  1          17990           17990           0    courier-matcher-7f9c-0a1b ...
kafka-consumer-groups.sh --bootstrap-server kafka:9092 --describe --group courier-matcher --members
# 6 members, #PARTITIONS 1 each
kubectl -n rice-rocket scale deployment/courier-matcher --replicas=5
kubectl -n rice-rocket logs deploy/courier-matcher | grep rebalance
# only the moved partition is revoked: rebalance: revoking partitions: orders.v1 [5]`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Autoscale vượt quá số partition.** Các pod thừa tốn tiền và thêm rebalance mà không tăng thông lượng. Cách nhận ra: xem `--describe --members` (member có 0 partition); đặt trần `maxReplicas` hoặc thêm partition.",
            "**Commit những gì đã fetch, không phải những gì đã xử lý.** Sau một lần rebalance, chủ sở hữu mới bỏ qua các record nằm giữa hai offset, và không ai nhận ra cho tới khi một khách hàng phàn nàn. Cách nhận ra: so sánh số đã xử lý với end offset của topic trong một bài kiểm thử như bài bên dưới.",
            "**Tăng `session.timeout.ms` cho batch chậm.** Nó chỉ quản heartbeat. Một batch kéo dài quá `max.poll.interval.ms` vẫn khiến member bị đá ra; hãy thu nhỏ batch thay vào đó.",
        ]),

        challenge("chal_quiz_kfk_131"),
        p("Giờ hãy viết worker. Trình soạn thảo chứa `createWorker` bị thiếu các khối chính, mỗi khối được đánh dấu bằng một dòng `// [ ]`: đặt con trỏ vào một dòng rồi bấm một mảnh, hoặc kéo một mảnh vào dòng đó. Một số mảnh cố tình lặp lại những sai lầm của tối hôm trước. Chạy code sẽ produce các đơn hàng và diễn lại các lần tham gia, rời đi, một pod bị đá ra và các batch bị gián đoạn, rồi đếm số bản trùng và số đơn bị mất."),
        challenge("chal_coding_kfk_132"),
    ],
});
