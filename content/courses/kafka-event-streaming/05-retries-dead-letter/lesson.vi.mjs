// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Retry và dead-letter topic",
    description:
        "Một event OrderPlaced không có địa chỉ đã làm courier-matcher của Rice Rocket đứng trên cả một partition trong 25 phút; bản sửa nhanh bỏ qua lỗi sau đó lại làm mất đơn hàng thật trong một lần API bản đồ ngừng dịch vụ. Bạn sẽ học cách phân loại lỗi thành có thể retry và không, retry qua các topic trễ mà không chặn partition, và gác lại những gì không sửa được vào một dead-letter topic có người chịu trách nhiệm.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "courier-matcher tiêu thụ các event OrderPlaced từ orders.v1 (6 partition, key = id đơn hàng) và hỏi API bản đồ về thời gian di chuyển trước khi chọn tài xế. Hai sự cố trong một tuần đến từ cùng một chỗ: consumer làm gì khi việc ghép tài xế cho một đơn hàng thất bại.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là message handler của consumer. Mọi exception đều thoát ra khỏi `eachMessage`:"),
        code("ts", `
await consumer.run({
  eachMessage: async ({ message }) => {
    const order = OrderPlaced.parse(JSON.parse(message.value!.toString()));
    await matchCourier(order);           // calls the maps API
  },
});`, "src/consumer.ts"),
        bullets([
            "Thứ Hai, 11:42: một đơn hàng tới mà không có địa chỉ. `parse` ném lỗi, client không commit, phân phối lại cùng record đó, và nó lại ném lỗi. Partition 5 đứng lại; khoảng 2.000 đơn hàng trên đó chờ 25 phút trong khi năm partition còn lại vẫn ổn.",
            "Bản hotfix bọc handler trong `try { ... } catch { log.warn(...) }`. Thứ Năm, 18:05: API bản đồ trả về 503 trong năm phút giữa giờ cao điểm bữa tối. Mọi đơn hàng trong năm phút đó đều được ghi log rồi bỏ qua: khách hàng của chúng không bao giờ có tài xế.",
        ]),
        p("Cả hai phiên bản đều đối xử với mọi lỗi như nhau. Một record không được phép giữ chân cả partition, và một đơn hàng chỉ cần thử lần thứ hai thì không được phép bị bỏ."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một partition được tiêu thụ theo thứ tự, mỗi lần một record cho mỗi group.** Offset đã commit chỉ vượt qua một record khi handler hoàn tất. Một handler cứ ném lỗi trên một record sẽ giữ chân mọi record phía sau nó trên partition đó: thử lại tại chỗ thì sẽ chặn.",
            "**Hai loại lỗi.** Có những lỗi không thể sửa bằng cách chờ: dữ liệu không hợp lệ, một schema mà consumer không hiểu. Thử lại chúng chỉ đốt thời gian. Những lỗi khác là tạm thời: timeout, 503, một lần failover. Chúng thường thành công sau đó một chút.",
            "**Retry topic cho phép thử lại có độ trễ mà không chặn.** Khi gặp lỗi tạm thời, publish record vào `orders.v1.retry.30s` rồi đi tiếp. Một consumer riêng đọc topic đó và chỉ xử lý mỗi record khi nó đã được 30 giây (nó tạm dừng partition cho tới lúc đó). Lần thất bại thứ hai đi vào `orders.v1.retry.5m`; lần thứ ba đi vào dead-letter topic.",
            "**Dead-letter topic (DLT) là một hàng đợi có người chịu trách nhiệm.** Record nằm ở đó với đủ ngữ cảnh để xử lý: số lần thử, lỗi cuối cùng, record đến từ đâu (topic, partition, offset) và lần đầu thất bại khi nào. Hãy đặt cảnh báo theo kích thước của nó, và giữ một công cụ phát lại một record đã sửa vào `orders.v1`.",
            "**Sự đánh đổi: thứ tự.** Một record đi vào retry topic sẽ rời khỏi thứ tự của partition của nó. Nếu hai event của cùng một đơn hàng phải giữ đúng trình tự (OrderPlaced, rồi OrderCancelled), consumer của event sau phải xử lý được trường hợp nó tới trước, hoặc team giữ thứ tự theo key bằng cách thử lại tại chỗ, chặn partition và chậm hơn. Hãy quyết định theo từng topic.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Giờ handler bắt mọi lỗi, hỏi một hàm định tuyến xem record đi đâu, publish nó tới đó rồi trả về, nhờ vậy offset được commit:"),
        code("ts", `
const RETRY_TOPICS = ["orders.v1.retry.30s", "orders.v1.retry.5m"];
const DEAD_LETTER_TOPIC = "orders.v1.dlt";

function routeFailure(record: Record_, failure: Failure, nowMs: number) {
  const previous = record.headers ?? {};
  const attempts = Number(previous["x-attempts"] ?? "0") + 1;
  const headers = {
    ...previous,
    "x-original-topic": previous["x-original-topic"] ?? record.topic,
    "x-original-partition": previous["x-original-partition"] ?? String(record.partition),
    "x-original-offset": previous["x-original-offset"] ?? String(record.offset),
    "x-first-failed-at": previous["x-first-failed-at"] ?? String(nowMs),
    "x-attempts": String(attempts),
    "x-error": \`\${failure.kind}: \${failure.message}\`,
  };
  if (failure.kind === "validation" || failure.kind === "schema") return { topic: DEAD_LETTER_TOPIC, headers };
  return { topic: RETRY_TOPICS[attempts - 1] ?? DEAD_LETTER_TOPIC, headers };
}`, "src/failures.ts"),
        p("Trong service thật, cùng một handler chạy cho topic chính và cả hai retry topic; các consumer retry kiểm tra timestamp của record và tạm dừng partition cho tới khi đến hạn. Với `@confluentinc/kafka-javascript` và API tương thích KafkaJS của nó, đó là `consumer.pause([{ topic, partitions: [partition] }])` cùng một bộ hẹn giờ để resume; hãy xem tài liệu của client để biết chính xác các lời gọi trong phiên bản của bạn."),
        callout("info", "Vì sao các header giữ giá trị đầu tiên",
            "Một record trên `orders.v1.retry.5m` được consumer retry ghi vào đó, nên topic và offset của chính nó trỏ tới retry topic. Các header `x-original-*` chỉ được sao chép khi chúng còn thiếu, nên mục trong DLT vẫn ghi `orders.v1-5@18342`: offset cần kiểm tra và nơi để phát lại tới."),

        h2("Kiểm chứng"),
        code("bash", `
# The partition keeps moving: LAG on orders.v1 stays low while failures happen.
kafka-consumer-groups.sh --bootstrap-server $BROKERS --describe --group courier-matcher
# GROUP            TOPIC      PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG ...
# courier-matcher  orders.v1  5          18350           18352           2   ...

# What is parked, and why:
kafka-console-consumer.sh --bootstrap-server $BROKERS --topic orders.v1.dlt \\
  --from-beginning --property print.headers=true --max-messages 1
# x-original-topic:orders.v1,x-original-partition:5,x-original-offset:18342,
# x-first-failed-at:1793849520000,x-attempts:1,x-error:validation: address is required
# {"orderId":"o-1003","address":null,...}`, "terminal"),
        p("Output chỉ mang tính minh họa; định dạng chính xác của header phụ thuộc vào phiên bản Kafka của các công cụ console."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Bộ đếm số lần thử bắt đầu lại từ đầu.** Một hàm định tuyến ghi `x-attempts: 1` thay vì đọc giá trị đến sẽ gửi record trở lại topic 30 giây mãi mãi, và không có gì tới được DLT. Cách nhận ra: lưu lượng retry topic không bao giờ giảm dần sau khi sự cố ngừng dịch vụ kết thúc.",
            "**Mọi thứ đều vào DLT.** Coi một 503 như dữ liệu hỏng sẽ gác lại mọi đơn hàng của một lần ngừng dịch vụ ngắn, và ai đó phải phát lại chúng bằng tay. Cách nhận ra: kích thước DLT tăng vọt mỗi khi một dependency chập chờn. Chỉ những lỗi mà thử lại không sửa được mới bỏ qua retry topic.",
            "**Một DLT không ai đọc.** Record bị gác lại chính là đơn hàng bị mất, chỉ thêm vài bước. Hãy cảnh báo khi DLT không rỗng, hiển thị header lỗi trong cảnh báo, và kiểm thử công cụ phát lại trước khi bạn cần đến nó.",
        ]),

        p("Giờ hãy viết phần định tuyến. Trình soạn thảo chứa `src/failures.ts` bị thiếu các khối chính, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại hai sự cố. Chạy code sẽ phát lại một đợt cao điểm trưa theo từng giây trên một broker in-memory, với một đơn hàng poison và một lần API bản đồ ngừng dịch vụ, rồi báo cáo mỗi đơn hàng được ghép tài xế lúc nào và những gì đã tới DLT."),
        challenge("chal_coding_kfk_152"),
    ],
});
