// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Timeout và ngân sách retry",
    description:
        "Khi nhà cung cấp thanh toán của Rice Rocket chậm lại, order-service cạn thread và các lần thử lại của nó biến 95 lượt checkout mỗi giây thành 1.400 lời gọi thanh toán. Bạn sẽ học timeout cho từng lần thử nằm trong một deadline, lỗi nào đáng thử lại, exponential backoff và ngân sách retry, và cách chúng ánh xạ sang Spring Boot và Resilience4j.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "order-service (Spring Boot, Java 21) thu tiền khách qua payment-service, service này gọi nhà cung cấp thanh toán. Vào một buổi trưa thứ Sáu, nhà cung cấp trả lời sau 8 giây thay vì 200 ms; trong vòng hai phút order-service ngừng trả lời mọi thứ, kể cả menu và trạng thái đơn hàng.",
    },

    content: [
        h2("Bối cảnh"),
        p("Những gì dashboard cho thấy từ 10:39 đến 10:43:"),
        code("text", `
order-service    Tomcat busy threads   12 -> 200 (max)      p99 latency   180 ms -> 30 s
payment-service  requests/s           120 -> 1,410          checkouts/s  95 (unchanged)
provider         p50 latency          210 ms -> 8.1 s
gateway          5xx on GET /menus    0 -> 61%`, "dashboard"),
        bullets([
            "`RestClient` thanh toán có connect timeout nhưng không có read timeout: mọi thread xử lý request đều chờ lâu bằng nhà cung cấp.",
            "Gateway thử lại order-service 3 lần và order-service thử lại payment-service 3 lần: tối đa 12 lời gọi thanh toán cho mỗi lượt checkout, nhắm vào một nhà cung cấp vốn đã đang chật vật.",
            "Một lần thu tiền được thử lại thực ra đã thành công ở nhà cung cấp: một khách hàng bị trừ tiền hai lần.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một deadline cho mỗi thao tác, một timeout cho mỗi lần thử.** Lượt checkout có thể dành tổng cộng, chẳng hạn, 2 s cho thanh toán; mỗi lần thử được tối đa 800 ms và không bao giờ nhiều hơn phần còn lại của 2 s đó. Không có read timeout, một dependency chậm sẽ giữ thread của bạn làm con tin.",
            "**Chỉ thử lại những gì một lần thử lại có thể sửa.** Không có câu trả lời kịp lúc, 429 và 5xx thường là lỗi tạm thời. 400, 404, 409 và 422 sẽ lại thất bại y như cũ. Một POST bị timeout là mơ hồ (lần thu tiền đã xảy ra chưa?), nên chỉ thử lại nó khi có idempotency key (bài 4).",
            "**Backoff theo cấp số nhân.** Lần thử lại thứ n chờ `base * 2^(n-1)`, cộng thêm jitter ngẫu nhiên ở production để hàng nghìn client không thử lại cùng nhịp. Bỏ qua lần thử lại nào mà thời gian chờ sẽ chạm deadline: nó chỉ có thể thất bại muộn hơn.",
            "**Các lần thử lại nhân lên qua các tầng.** 4 lời gọi từ gateway x 3 lần thử thanh toán = 12 lời gọi cho một lượt checkout. Chỉ thử lại ở một tầng, tầng gần dependency đang lỗi nhất.",
            "**Ngân sách retry đặt mức trần cho tổng số.** Mỗi request thêm một phần nhỏ của một token (ví dụ 0,1), mỗi lần thử lại tiêu một token trọn vẹn. Lúc bình thường luôn có token; khi có sự cố ngừng dịch vụ, các lần thử lại dừng sau khoảng 10% tải thêm thay vì nhân ba tải. gRPC và Envoy gọi đây là retry throttling; với Resilience4j bạn tự thêm nó.",
        ]),

        flow("deadline", {
            alt: "Dòng thời gian của một lần thanh toán khi checkout với deadline 2 s: lần thử 1 timeout ở 800 ms, tiếp theo là backoff 100 ms, lần thử 2 timeout ở 1.700 ms, tiếp theo là backoff 200 ms, và lần thử 3 chỉ còn 100 ms cuối trước deadline.",
            caption: "Mỗi lần thử có timeout riêng, và không lần nào được chạy quá deadline.",
            text: {
                "title": "Các lần thử trong deadline 2 s",
                "lanes.attempt": "lần thử",
                "spans.0.label": "tổng cộng 2 s",
                "spans.1.label": "lần thử 1",
                "spans.3.label": "lần thử 2",
                "spans.5.label": "còn lại",
                "steps.0.caption": "Ví dụ với cấu hình của bài: lượt checkout có deadline 2 s cho thanh toán, mỗi lần thử có read timeout 800 ms. Provider chậm khiến lần thử 1 bị timeout ở 800 ms.",
                "steps.1.caption": "Backoff: chờ 100 ms rồi tới lần thử 2, bị timeout ở 1.700 ms. Thời gian chờ kế tiếp gấp đôi, thành 200 ms.",
                "steps.2.caption": "Lần thử 3 chỉ có 100 ms còn lại của 2 s, không bao giờ đủ 800 ms. Đến 2 s, deadline kết thúc lượt checkout.",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Các timeout trên HTTP client và chính sách thử lại, trong cấu hình của order-service (tên property như trong các phiên bản Spring Boot và resilience4j-spring-boot3 gần đây; hãy đối chiếu với phiên bản của bạn):"),
        code("yaml", `
spring:
  http:
    client:
      connect-timeout: 300ms
      read-timeout: 800ms          # per attempt

resilience4j:
  retry:
    instances:
      payment:
        max-attempts: 3            # 1 call + 2 retries
        wait-duration: 100ms
        enable-exponential-backoff: true
        exponential-backoff-multiplier: 2
        retry-exceptions:
          - org.springframework.web.client.ResourceAccessException      # timeouts, resets
          - org.springframework.web.client.HttpServerErrorException     # 5xx
        ignore-exceptions:
          - org.springframework.web.client.HttpClientErrorException     # 4xx: never retried`, "order-service/src/main/resources/application.yml"),
        p("Deadline và ngân sách nằm trong code thực hiện lời gọi; các lần thử lại của chính gateway cho route này được tắt:"),
        code("java", `
@Service
class PaymentClient {
    private final RetryBudget budget = new RetryBudget(10, 0.1);  // shared by every checkout

    ChargeResult charge(ChargeRequest request, Instant deadline) {
        budget.onRequest();
        return retry.executeSupplier(() -> {
            Duration left = Duration.between(Instant.now(), deadline);
            if (left.isNegative()) throw new DeadlineExceeded();
            return restClient.post().uri("/v1/charges")
                .header("Idempotency-Key", request.orderId())   // makes the POST safe to retry
                .body(request).retrieve().body(ChargeResult.class);
        });
    }
}`, "order-service/src/main/java/com/ricerocket/order/payment/PaymentClient.java"),
        callout("info", "Sao không chỉ tăng thread pool",
            "Với 200 thread và một nhà cung cấp mất 8 s, service xử lý tối đa 25 lời gọi thanh toán mỗi giây; với 2.000 thread là 250. Hàng đợi vẫn tăng không giới hạn khi nhà cung cấp còn chậm, và các thread đang chờ thì không phục vụ menu. Timeout khiến đường chậm thất bại nhanh; virtual thread (bài 3) khiến việc chờ trở nên rẻ nhưng không làm nhà cung cấp nhanh hơn."),

        h2("Kiểm chứng"),
        code("bash", `
# Slow the provider stub down to 5 s and run a checkout
curl -s -X POST localhost:8081/__admin/latency -d '{"ms":5000}'
time curl -s -o /dev/null -w '%{http_code}\\n' -X POST localhost:8080/api/checkouts -d @checkout.json
# 504
# real 0m2.01s        <- the 2 s deadline, not 5 s or 15 s
curl -s localhost:8080/actuator/metrics/resilience4j.retry.calls | jq '.availableTags'
# kind: successful_with_retry, failed_with_retry, failed_without_retry, ...`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Thử lại ở mọi tầng.** Kiểm tra cấu hình của gateway, service mesh và thư viện client cùng lúc; tốc độ request tới dependency trong lúc có sự cố (số request/s trên mỗi lượt checkout) là dấu hiệu nhận biết.",
            "**Thử lại 4xx.** Một 409 cho khoản thanh toán đã được capture, hay một 422 cho thẻ không hợp lệ, thất bại giống hệt nhau ở mọi lần thử và chỉ thêm tải. Hãy phân loại theo status, không chỉ theo kiểu exception.",
            "**Timeout dài hơn timeout của bên gọi.** Nếu gateway bỏ cuộc sau 3 s mà order-service vẫn thử lại trong 6 s, phần việc sau 3 s là lãng phí. Hãy truyền deadline xuống (qua một header hoặc request context) và dừng khi nó đã qua.",
        ]),

        challenge("chal_quiz_jrm_111"),
        p("Giờ hãy giới hạn lời gọi thanh toán. Trình soạn thảo chứa `Main.java`: vòng lặp gọi bị thiếu các khối then chốt, mỗi chỗ đánh dấu bằng một dòng `// [ ]`. Nhấp vào một mảnh để điền vào một dòng, hoặc kéo nó vào dòng đó; một số mảnh cố ý lặp lại sai lầm của sự cố. Test runner ở phía dưới phát lại các lượt checkout với một nhà cung cấp chạy theo kịch bản và in số lần thử cùng thời gian trôi qua của từng lượt."),
        challenge("chal_coding_jrm_112"),
    ],
});
