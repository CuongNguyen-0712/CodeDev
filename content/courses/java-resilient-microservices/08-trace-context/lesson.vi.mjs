// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Trace context qua nhiều service",
    description:
        "Một lượt checkout của Rice Rocket hiện ra thành ba trace không liên quan: một HTTP client viết tay làm rơi context, cờ sampling nói không, và các record Kafka không mang header nào. Bạn sẽ học header W3C traceparent, cách Spring Boot với Micrometer Tracing truyền nó qua HTTP và Kafka, và nơi nó lặng lẽ dừng lại - rồi tự tay nối tiếp một trace ở chỗ không thư viện nào làm thay bạn.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Một ticket về checkout chậm: backend tracing hiển thị span của order-service, nhưng lời gọi thanh toán, đơn vị xử lý thẻ và courier-matcher hiện ra thành các trace riêng lẻ, nên không ai thấy được 4 giây đã đi đâu.",
    },

    content: [
        h2("Bối cảnh"),
        p("Những gì team tìm thấy khi xếp log của một request cạnh nhau:"),
        code("text", `
order-service    traceId=4bf92f3577b34da6a3ce929d0e0e4736 spanId=00f067aa0ba902b7  POST /checkout 4,212 ms
payment-service  traceId=4bf92f3577b34da6a3ce929d0e0e4736 spanId=53995c3f42cd8ad8  POST /payments 3,904 ms
card-processor   traceId=9c1e0d7a2b4f6e8d0a1c3e5f7b9d1f3a                          POST /authorize 3,850 ms
courier-matcher  traceId=e2a4c6b8d0f1a3c5e7b9d1f3a5c7e9b1                          OrderPlaced handled`, "correlated logs"),
        bullets([
            "payment-service gọi đơn vị xử lý thẻ bằng một helper `HttpURLConnection` cũ: không có `traceparent` nào rời khỏi service.",
            "Consumer của courier-matcher bắt đầu một trace mới cho mỗi record: producer không ghi Kafka header nào.",
            "Trước đó, với sampling 10 %, nhiều request có id khớp nhau trong log nhưng không có span nào trong backend.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**`traceparent`** (W3C Trace Context) có dạng `version-traceid-parentid-flags`: `00`, 32 chữ số hex viết thường, 16 chữ số hex viết thường, 2 chữ số hex mà bit `01` nghĩa là được sample. Id toàn số 0 và version `ff` là không hợp lệ; bên nhận không parse được header sẽ bắt đầu một trace mới. `tracestate` mang dữ liệu của nhà cung cấp đi kèm.",
            "**Mỗi chặng viết lại một trường.** Trace id giữ nguyên cho cả request; parent id trở thành id của span thực hiện lời gọi đi ra; cờ sampled được truyền tiếp.",
            "**Thư viện truyền context, code thuần thì không.** Trong Spring Boot, Micrometer Tracing (với bridge OpenTelemetry hoặc Brave) instrument các `RestClient`, `RestTemplate` và `WebClient` được dựng từ các builder auto-configure, và Kafka khi observation được bật trên template và listener. Một client bạn tự dựng, hay `new RestTemplate()`, không gửi gì cả.",
            "**Sampling được quyết định một lần, ở gốc.** Với sampler mặc định dựa trên parent, các service làm theo cờ của bên gọi; `management.tracing.sampling.probability` chỉ áp dụng ở nơi một trace bắt đầu.",
            "**Baggage không phải chỗ cho dữ liệu cá nhân.** Nó được sao chép vào mọi lời gọi tới dịch vụ phía sau và thường vào cả log.",
        ]),

        flow("traceparent", {
            alt: "Một request checkout đi qua order-service, payment-service và card-processor. Bước nhảy đầu mang traceparent, nhưng một helper HttpURLConnection viết tay làm rơi nó nên card-processor bắt đầu một trace mới; với RestClient được instrument thì trace id đi xuyên suốt.",
            caption: "Một client dựng bằng tay không gửi traceparent, nên trace đứt ở bước nhảy đó.",
            text: {
                "title": "Một trace bị client viết tay làm rơi",
                "steps.0.caption": "Một lượt checkout đi qua ba service. Mỗi bước nhảy đều phải mang header traceparent.",
                "steps.1.caption": "order-service gọi payment-service với traceparent: trace id 4bf92f35..., và span id của chính nó làm parent id.",
                "steps.2.caption": "payment-service gọi card processor bằng một helper HttpURLConnection cũ: không có traceparent nào rời khỏi service.",
                "steps.2.effect": "trace mới 9c1e0d7a",
                "steps.3.caption": "Cách sửa: dựng RestClient từ builder được auto-configure. Micrometer Tracing ghi header, với parent id mới cho bước nhảy này.",
            },
        }),

        h2("Áp dụng vào dự án"),
        code("yaml", `
management:
  tracing:
    sampling:
      probability: 0.2          # where a trace starts (the gateway); children follow the parent
    propagation:
      type: w3c
spring:
  kafka:
    template:
      observation-enabled: true # writes traceparent into record headers
    listener:
      observation-enabled: true # continues the trace in @KafkaListener methods`, "application.yaml"),
        code("java", `
@Bean
RestClient cardProcessor(RestClient.Builder builder) {       // the auto-configured, instrumented builder
    return builder.baseUrl("https://processor.example.vn").build();
}`, "PaymentClientConfig.java"),
        p("Ở chỗ thư viện không giúp được (SDK của nhà cung cấp, giao thức socket thô), hãy tự dựng header từ span hiện tại, như thử thách sẽ làm."),
        callout("info", "Log và trace cùng nhau",
            "Khi có Micrometer Tracing trên classpath, các phiên bản Spring Boot gần đây đưa `traceId` và `spanId` vào pattern log (logging.pattern.correlation), nên một dòng log dẫn thẳng tới trace của nó. Hãy xem tài liệu của phiên bản bạn dùng để biết chính xác property."),

        h2("Kiểm chứng"),
        code("bash", `
# the header the payment-service sends (point the processor URL at a local echo server)
curl -s -X POST localhost:8081/payments -H 'traceparent: 00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01' -d @payment.json
# echo server log: traceparent: 00-0af7651916cd43dd8448eb211c80319c-<new span id>-01
# Kafka records now carry the header
kafka-console-consumer --bootstrap-server kafka:9092 --topic orders.v1 --property print.headers=true --max-messages 1
# traceparent:00-0af7651916cd43dd8448eb211c80319c-...-01	{"orderId":"o-90412"}`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Chuyển tiếp nguyên header nhận vào.** Trace id khớp, nhưng mọi span phía sau đều nhận bên gọi là parent của nó và biểu đồ waterfall trong backend bị sai. Hãy kiểm tra parent id trong header đi ra là một span của service này.",
            "**Dễ dãi với header hỏng.** Chấp nhận hex viết hoa hoặc id toàn số 0 sẽ dán các request không liên quan vào một trace (một proxy lỗi gửi toàn số 0 sẽ nối mọi thứ lại). Hãy validate chặt chẽ và bắt đầu một trace mới.",
            "**Ranh giới bất đồng bộ.** Công việc giao cho một `ExecutorService` hoặc `CompletableFuture.supplyAsync` mà không truyền context sẽ mất span hiện tại; hãy dùng các executor có truyền context (hoặc virtual thread cùng observation API) và kiểm tra một span được tạo bên trong task.",
        ]),

        challenge("chal_quiz_jrm_181"),
        p("Giờ hãy tự tay nối tiếp trace. Trình soạn thảo chứa `Main.java` bị thiếu các khối then chốt, mỗi chỗ đánh dấu bằng một dòng `// [ ]`: nhấp vào một mảnh để điền vào một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố ý sai. Chạy code sẽ gửi một danh sách header nhận vào, cả hợp lệ lẫn hỏng, và kiểm tra dòng được in ra cho từng header."),
        challenge("chal_coding_jrm_182"),
    ],
});
