// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Commit offset sau khi xử lý xong, không phải trước",
    description:
        "Một pod notifications bị OOM-kill đã làm mất 300 thông báo push \"đơn của bạn đang trên đường giao\" vì auto-commit đã dời offset từ trước; bản sửa đầu tiên lại gửi bản trùng sau mỗi lần crash. Bạn sẽ học một offset đã commit hứa hẹn điều gì, at-most-once so với at-least-once, vì sao commit phải đứng sau side effect, và cách một idempotency key làm cho một lần push được thử lại trở nên vô hại.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Consumer notifications đọc orders.v1 và push \"Đơn ... của bạn đang trên đường giao\" khi tài xế lấy một đơn hàng. Trong giờ cao điểm bữa tối thứ Sáu, một pod bị OOM-kill giữa chừng một batch; 300 khách hàng không bao giờ nhận được thông báo push, và các ticket hỗ trợ hỏi đồ ăn đang ở đâu.",
    },

    content: [
        h2("Bối cảnh"),
        p("Consumer để client tự commit theo bộ đếm giờ, vốn là mặc định của hầu hết các client Kafka:"),
        code("ts", `
// notifications/src/main.ts (before)
const config = { "group.id": "notifications", "enable.auto.commit": true, "auto.commit.interval.ms": 5000 };

for (const record of await poll(500)) {
  const event = JSON.parse(record.value);
  if (event.status === "picked_up") await push.send(onTheWay(event));   // 20-40 ms each
}`, "notifications/src/main.ts"),
        code("text", `
18:42:07  notifications-6d8f-4kq2  fetched 500 records, partitions 0-5
18:42:10  (auto-commit) committed offsets up to the end of the fetched batch
18:42:13  notifications-6d8f-4kq2  OOMKilled (exit code 137) after 196 pushes
18:42:31  notifications-6d8f-9wz7  resumed from committed offsets, next push: order-88415`, "notifications logs"),
        p("Offset của batch đã được commit trong khi 300 thông báo push vẫn đang chờ. Bản sửa đầu tiên dời commit ra sau vòng lặp; sau lần kill tiếp theo, khách hàng nhận cùng một thông báo push hai lần."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một offset đã commit là một lời hứa.** Nó nói rằng \"mọi thứ trước offset này đã xong\". Sau một lần khởi động lại hoặc một lần rebalance, group bắt đầu từ đó. Giá trị là record tiếp theo cần đọc: offset đã xử lý cuối cùng + 1.",
            "**Auto-commit không quan tâm tới công việc của bạn.** `enable.auto.commit` commit những gì poll trả về, theo một bộ đếm giờ. Một lần crash giữa commit đó và lúc công việc kết thúc sẽ làm mất phần còn lại: at-most-once.",
            "**Commit sau side effect.** Xử lý batch, rồi commit những gì bạn đã xử lý. Một lần crash trước commit khiến các record chạy lại: at-least-once. Không có gì bị mất, nhưng side effect có thể xảy ra hai lần.",
            "**Làm cho lần thử lại trở nên vô hại.** Cho mỗi side effect một key không đổi khi thử lại (id của event), và để hệ thống thực hiện nó bỏ qua một key nó đã thấy: một idempotency key trên một API, một unique constraint trên một bảng. Một Set trong bộ nhớ của pod không sống sót qua chính lần kill mà nó được dùng để xử lý.",
            "**Exactly-once có giới hạn.** Transaction của Kafka làm cho consume-transform-produce đạt exactly-once bên trong Kafka. Một thông báo push tới điện thoại nằm ngoài Kafka, nên tốt nhất bạn có được là at-least-once cộng với một bên nhận idempotent.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Tắt auto-commit, commit theo từng partition sau các lần push của batch, và gửi id của event làm idempotency key cho gateway (push gateway của Rice Rocket giữ key trong 24 giờ):"),
        code("ts", `
function runConsumer(consumer: ConsumerApi, push: PushGateway): void {
  for (;;) {
    const batch = consumer.poll(50);
    if (batch.length === 0) return;
    const next = new Map<number, number>();
    for (const record of batch) {
      const event = JSON.parse(record.value) as OrderEvent;
      if (event.status === "picked_up") {
        push.send({ userId: event.customerId, text: \`Your order \${event.orderId} is on the way\`, idempotencyKey: event.eventId });
      }
      next.set(record.partition, record.offset + 1);
    }
    for (const [partition, offset] of next) consumer.commit(partition, offset);
  }
}`, "notifications/src/consumer.ts"),
        code("ts", `
export const consumerConfig = {
  "group.id": "notifications",
  "enable.auto.commit": false,
  "max.poll.interval.ms": 300000,
};`, "notifications/src/config.ts"),
        callout("info", "Batch nhỏ hơn, phát lại ít hơn",
            "Mọi thứ kể từ lần commit cuối sẽ chạy lại sau một lần kill. Năm mươi record mỗi batch giới hạn phần phát lại ở năm mươi lần gửi idempotent; năm trăm sẽ phát lại lượng công việc gấp mười lần."),

        h2("Kiểm chứng"),
        code("bash", `
# kill a pod mid-batch during a load test
kubectl -n rice-rocket delete pod -l app.kubernetes.io/name=notifications --grace-period=0 --force
kafka-consumer-groups.sh --bootstrap-server kafka:9092 --describe --group notifications
# LAG drops back to 0 once the new pod catches up
kubectl -n rice-rocket logs deploy/push-gateway | grep -c "duplicate idempotency key, dropped"
# > 0 after a kill: replays happened and were dropped
psql "$GATEWAY_DB" -c "select count(*), count(distinct idempotency_key) from deliveries where created_at > now() - interval '10 minutes'"
# both counts equal: no customer got a push twice`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Commit offset đã xử lý cuối cùng thay vì offset + 1.** Mỗi lần khởi động lại phát lại một record trên mỗi partition, và lag của group không bao giờ về 0. Cách nhận ra: dùng `kafka-consumer-groups.sh --describe`: CURRENT-OFFSET luôn thấp hơn LOG-END-OFFSET một đơn vị trên một topic không có lưu lượng.",
            "**Khử trùng lặp trong bộ nhớ.** Nó chạy được trong mọi bài kiểm thử không khởi động lại pod. Cách nhận ra: kill một pod trong một bài kiểm thử tải và đếm số lần phân phối theo từng key.",
            "**Một key thay đổi khi thử lại.** Một UUID ngẫu nhiên tạo ra lúc gửi là một key mới ở mỗi lần phát lại. Hãy suy ra key từ event (`eventId`), vốn giống nhau mỗi lần record được đọc.",
        ]),

        p("Giờ hãy sửa consumer. Trình soạn thảo chứa `runConsumer` bị thiếu các khối chính, mỗi khối được đánh dấu bằng một dòng `// [ ]`: đặt con trỏ vào một dòng rồi bấm một mảnh, hoặc kéo một mảnh vào dòng đó. Các mảnh bao gồm cả những phiên bản đã làm mất hoặc nhân đôi thông báo push. Chạy code sẽ kill pod sau một lần push hoặc trong lúc commit, khởi động lại nó từ các offset đã commit và đếm những gì khách hàng nhận được."),
        challenge("chal_coding_kfk_142"),
    ],
});
