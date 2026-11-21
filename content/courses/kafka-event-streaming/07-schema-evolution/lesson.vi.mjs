// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Schema và thay đổi event tương thích",
    description:
        "Rice Rocket đổi tên một field và biến một field khác thành bắt buộc trong event OrderPlaced: consumer analytics được deploy hằng tuần bị crash, và một consumer nâng cấp sớm không đọc được các event của tuần trước. Bạn sẽ học ai đọc dữ liệu của ai trong tương thích BACKWARD, FORWARD và FULL, vì sao các chế độ transitive quan trọng khi event cũ vẫn còn được lưu giữ, những thay đổi nào là an toàn, rồi sửa phép kiểm tra trong CI đã để thay đổi đó lọt qua.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "api publish các event OrderPlaced vào `orders.v1`; analytics, courier-matcher và notifications tiêu thụ chúng theo lịch release riêng của từng bên. Schema nằm trong một schema registry, và CI chạy một phép kiểm tra tương thích trước khi một phiên bản mới được đăng ký. Phép kiểm tra đó đã cho qua một thay đổi làm hỏng hai consumer.",
    },

    content: [
        h2("Bối cảnh"),
        p("Team api dọn dẹp schema OrderPlaced: `deliveryAddress` trở thành `address`, và `tip`, field mà một số client không gửi, trở thành bắt buộc (nó vốn đã có default là 0):"),
        code("json", `
{
  "type": "object",
  "properties": {
    "orderId":      { "type": "string" },
    "restaurantId": { "type": "string" },
    "address":      { "type": "string" },
    "total":        { "type": "integer" },
    "tip":          { "type": "integer", "default": 0 }
  },
  "required": ["orderId", "restaurantId", "address", "total", "tip"]
}`, "schemas/order-placed.v2.json"),
        bullets([
            "api deploy vào thứ Ba. Consumer analytics, được deploy hằng tuần, ném `TypeError: Cannot read properties of undefined (reading 'split')` trên mọi event mới và lag của nó tăng suốt cả ngày.",
            "Vào thứ Năm, team courier-matcher nâng cấp lên schema mới sớm. Sau đó nó validate thất bại trên các event OrderPlaced từ thứ Hai, vẫn còn trong topic: `must have required property 'address'`.",
            "Phép kiểm tra tương thích của CI đã báo thay đổi đó là tương thích.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một thay đổi schema có một bên đọc và một bên ghi.** Event được ghi bằng một phiên bản sẽ được đọc bởi các consumer giữ một phiên bản khác. Tương thích luôn là câu hỏi về một cặp: schema bên đọc này có đọc được dữ liệu mà schema bên ghi kia tạo ra không?",
            "**Chế độ đi theo bên nào deploy trước.** BACKWARD: schema mới đọc được dữ liệu ghi bằng schema cũ, nên consumer nâng cấp trước. FORWARD: schema cũ đọc được dữ liệu ghi bằng schema mới, nên producer nâng cấp trước. FULL: cả hai, nên bên nào đi trước cũng được. Confluent Schema Registry dùng BACKWARD trừ khi bạn cấu hình một mức khác.",
            "**Các chế độ transitive nhìn xa hơn về quá khứ.** BACKWARD, FORWARD và FULL chỉ so phiên bản mới với phiên bản mới nhất. BACKWARD_TRANSITIVE, FORWARD_TRANSITIVE và FULL_TRANSITIVE so nó với mọi phiên bản đã đăng ký, đó chính là điều quan trọng khi topic vẫn còn giữ các event được ghi bằng những phiên bản cũ hơn.",
            "**Thay đổi an toàn và không an toàn.** Thêm một field tùy chọn (với một default mà bên đọc dùng được) là an toàn. Bỏ một field tùy chọn là an toàn với những bên đọc không bắt buộc nó. Đổi tên là một lần bỏ cộng một lần thêm. Đổi kiểu của một field, hoặc biến một field thành bắt buộc, sẽ làm hỏng những bên đọc nhận dữ liệu không có field đó.",
            "**Default không thỏa mãn `required`.** Trong JSON Schema, `default` là một annotation: các trình validate không điền nó vào, nên một event không có `tip` vẫn thất bại với `required: [\"tip\"]`.",
            "**Bên đọc dễ dãi (tolerant reader).** Một consumer bỏ qua các field nó không biết, và đọc các field tùy chọn với một giá trị dự phòng, sẽ sống sót qua mọi thay đổi an toàn. Một thay đổi không thể làm cho an toàn thì đi sang một topic mới (`orders.v2`): ghi vào cả hai topic trong một khoảng thời gian migration, chuyển từng consumer, rồi ngừng ghi vào topic cũ.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Producer và consumer của Rice Rocket release độc lập, và topic giữ event trong 7 ngày, nên subject chuyển sang FULL_TRANSITIVE:"),
        code("bash", `
curl -s -X PUT "$REGISTRY/config/orders.v1-value" \\
  -H "Content-Type: application/vnd.schemaregistry.v1+json" \\
  -d '{"compatibility": "FULL_TRANSITIVE"}'
# {"compatibility":"FULL_TRANSITIVE"}`, "terminal"),
        p("Thay đổi địa chỉ trở thành thay đổi bổ sung: `address` được thêm vào như một field tùy chọn, `deliveryAddress` vẫn bắt buộc cho tới khi mọi consumer đều đọc `address`, và `tip` vẫn là tùy chọn:"),
        code("json", `
{
  "type": "object",
  "properties": {
    "orderId":         { "type": "string" },
    "restaurantId":    { "type": "string" },
    "deliveryAddress": { "type": "string" },
    "address":         { "type": "string", "default": "" },
    "total":           { "type": "integer" },
    "tip":             { "type": "integer", "default": 0 }
  },
  "required": ["orderId", "restaurantId", "deliveryAddress", "total"]
}`, "schemas/order-placed.v2.json"),
        p("Consumer đọc field mới khi nó có mặt và dùng giá trị dự phòng trong trường hợp ngược lại:"),
        code("ts", `
interface OrderPlaced { orderId: string; deliveryAddress: string; address?: string; total: number; tip?: number }

export function deliveryAddressOf(order: OrderPlaced): string {
  return order.address || order.deliveryAddress;
}

export function tipOf(order: OrderPlaced): number {
  return order.tip ?? 0;
}`, "analytics/src/orderPlaced.ts"),
        callout("info", "Các quy tắc trong thử thách là một mô hình đơn giản hóa",
            "Các phép kiểm tra JSON Schema của registry còn xét `additionalProperties` (content model mở hoặc đóng) và các thay đổi bên trong object lồng nhau. Thử thách giữ ba quy tắc - field bắt buộc, kiểu, phiên bản transitive - đủ bao quát các sự cố trong bài này. Hãy hỏi registry với `?verbose=true` để xem các thông báo của chính nó."),

        h2("Kiểm chứng"),
        code("bash", `
# Ask the registry before registering anything
curl -s -X POST "$REGISTRY/compatibility/subjects/orders.v1-value/versions/latest?verbose=true" \\
  -H "Content-Type: application/vnd.schemaregistry.v1+json" \\
  -d "{\\"schemaType\\": \\"JSON\\", \\"schema\\": $(jq -c tostring schemas/order-placed.v2.json)}"
# {"is_compatible":true,"messages":[]}

# The rename alone is refused under FULL_TRANSITIVE
# {"is_compatible":false,"messages":["...deliveryAddress..."]}

# CI runs the same rules in-repo before it calls the registry
npx tsx ci/schema-compat.ts < ci/cases/order-placed-v2.json
# {"compatible":true,"problems":[]}`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Chuyển subject sang NONE để kịp ra một bản release.** Phép kiểm tra tiếp theo sẽ qua, và mọi consumer phát hiện ra vấn đề trên production. Cách nhận ra: dùng `GET /config/<subject>` trong một job CI chạy theo lịch, job này thất bại với bất kỳ mức nào khác mức đã thống nhất.",
            "**\"Bắt buộc, nhưng nó có default.\"** Default không làm cho một field có mặt. Cách nhận ra: khi review, một field được thêm vào `required` trong cùng thay đổi thêm nó vào `properties` là một thay đổi phá vỡ tương thích.",
            "**Ngừng topic hoặc field cũ quá sớm.** Một khoảng thời gian migration kết thúc khi consumer chậm nhất đã chuyển xong, không phải khi producer đã chuyển. Trước khi gỡ bỏ một trong hai, hãy kiểm tra lag của từng consumer group trên `orders.v1` bằng 0 và code của nó không còn đọc `deliveryAddress`.",
        ]),

        challenge("chal_quiz_kfk_171"),
        p("Giờ hãy sửa phép kiểm tra trong CI. Trình soạn thảo chứa bộ kiểm tra đã sửa nhưng thiếu các khối chính, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh là những phiên bản có bug đã để lần đổi tên lọt qua. Chạy code sẽ đưa vào các lịch sử schema, gồm cả sự cố, và in ra `{ compatible, problems }`."),
        challenge("chal_coding_kfk_172"),
    ],
});
