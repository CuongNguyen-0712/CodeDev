// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Circuit breaker mở vì đúng lý do",
    description:
        "Khi courier-matching xuống cấp, mọi đơn hàng chờ nó 3 s; cái breaker viết tay ra đời sau đó lại mở chỉ vì một lỗi và vì lỗi gõ nhầm của khách. Bạn sẽ học cách circuit breaker của Resilience4j ra quyết định: một window gồm các lời gọi gần đây, số lời gọi tối thiểu, tỷ lệ lỗi và tỷ lệ lời gọi chậm, thời gian chờ khi mở và lượt thử ở trạng thái half-open, cùng những lỗi nó phải bỏ qua.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "order-service hỏi courier-matching để tìm tài xế cho mỗi đơn được đặt. Khi courier-matching xuống cấp, order-service cứ chờ 3 s mỗi lời gọi và trang đặt hàng bị timeout. Một breaker được thêm vội sau đó lại mở ban đêm chỉ sau một lỗi, và ban ngày thì mở mỗi khi một khách gửi địa chỉ không hợp lệ.",
    },

    content: [
        h2("Bối cảnh"),
        p("Hai sự cố cách nhau một tuần, trích từ log của order-service:"),
        code("text", `
# Monday: courier-matching degraded, no breaker
11:52:10 POST /orders  503  3,012 ms  courier-matching: timeout
11:52:10 POST /orders  503  3,008 ms  courier-matching: timeout
... 4,180 orders in 6 minutes, each waiting 3 s for an answer that never came

# Friday: hand-written breaker "open after an error, retry after 60 s"
02:14:33 courier-matching 400 Bad Request (address outside delivery zone)   -> breaker OPEN
02:14:41 POST /orders  503  2 ms  courier-matching circuit open
... 58 s without couriers for any order, after one customer typo`, "order-service logs"),
        bullets([
            "Không có breaker, một dependency xuống cấp khiến mọi bên gọi đều chậm; việc của breaker là thất bại nhanh trong lúc dependency còn ốm.",
            "Với một breaker phán xét dựa trên một lời gọi, bất kỳ lỗi đơn lẻ nào (kể cả lỗi do chính bên gọi) cũng cắt đứt một dependency đang khỏe.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Ba trạng thái.** CLOSED: lời gọi đi qua và được ghi nhận. OPEN: lời gọi thất bại ngay (`CallNotPermittedException`) mà không chạm tới dependency. HALF_OPEN: một vài lời gọi thử được cho qua để kiểm tra xem nó đã hồi phục chưa.",
            "**Một window và một mức tối thiểu.** Window theo số lượng giữ N lời gọi được ghi nhận gần nhất (window theo thời gian giữ N giây gần nhất). Không có quyết định nào được đưa ra trước khi ghi nhận đủ `minimumNumberOfCalls` lời gọi, nên một lỗi lúc 2 giờ sáng là 1 lời gọi, không phải tỷ lệ lỗi 100%.",
            "**Hai tỷ lệ.** Breaker mở khi tỷ lệ lỗi hoặc tỷ lệ lời gọi chậm (lời gọi lâu hơn `slowCallDurationThreshold`) chạm ngưỡng của nó. Lời gọi thành công nhưng chậm cũng được tính: một dependency trả lời sau 3 s gây hại cho bên gọi không kém một dependency bị lỗi.",
            "**Không phải lỗi nào cũng do dependency.** Một 400 vì địa chỉ không hợp lệ là lỗi của bên gọi; hãy liệt kê những exception như vậy trong `ignoreExceptions` để chúng đi qua mà không bị ghi nhận.",
            "**Mở, rồi thăm dò.** Sau `waitDurationInOpenState`, lời gọi kế tiếp chuyển breaker sang HALF_OPEN; sau `permittedNumberOfCallsInHalfOpenState` lời gọi thử, nó đóng lại, hoặc mở lần nữa nếu các tỷ lệ vẫn xấu. Mỗi lần đổi trạng thái bắt đầu một window mới, trống.",
            "**Fallback là một phần của thiết kế.** Trong lúc breaker mở, order-service đưa đơn hàng vào hàng đợi để ghép tài xế sau thay vì cho nó thất bại.",
        ]),

        flow("breaker", {
            alt: "Một circuit breaker ghi nhận các lời gọi tới courier-matching trong window gồm 10 lời gọi. Ba lỗi trên năm lời gọi làm nó mở, đơn hàng kế tiếp thất bại ngay, và sau 5 s ba lời gọi thử thành công đóng nó lại.",
            caption: "Breaker quyết định dựa trên window các lời gọi gần đây, không dựa vào một lỗi đơn lẻ.",
            text: {
                "title": "Breaker đóng, mở và thăm dò",
                "nodes.matching": "Ghép tài xế",
                "steps.0.caption": "CLOSED: các lời gọi tới courier-matching đi qua breaker, và breaker ghi nhận kết quả của từng lời gọi trong một window gồm 10 lời gọi gần nhất.",
                "steps.1.caption": "Một lời gọi thành công và một lời gọi thất bại. Với minimum-number-of-calls bằng 5, chưa có quyết định nào: một lỗi là 1 lời gọi, không phải tỷ lệ lỗi 100%.",
                "steps.2.caption": "Thêm ba lời gọi nữa: lời gọi được ghi nhận thứ năm làm thành 3 lỗi trên 5, tỷ lệ lỗi 60% so với ngưỡng 50%. Breaker mở.",
                "steps.3.caption": "OPEN: đơn hàng kế tiếp thất bại ngay với CallNotPermittedException, không chạm tới courier-matching. Fallback đưa đơn hàng vào hàng đợi.",
                "steps.4.caption": "Sau 5 s chờ ở trạng thái open, lời gọi kế tiếp chuyển breaker sang HALF_OPEN, và mỗi lần đổi trạng thái bắt đầu một window mới, trống.",
                "steps.5.caption": "3 lời gọi thử được phép đều thành công, nên breaker đóng lại.",
            },
        }),

        h2("Áp dụng vào dự án"),
        code("yaml", `
resilience4j:
  circuitbreaker:
    instances:
      courierMatching:
        sliding-window-type: COUNT_BASED
        sliding-window-size: 10
        minimum-number-of-calls: 5
        failure-rate-threshold: 50              # %
        slow-call-duration-threshold: 1s
        slow-call-rate-threshold: 80            # %
        wait-duration-in-open-state: 5s
        permitted-number-of-calls-in-half-open-state: 3
        ignore-exceptions:
          - com.ricerocket.order.matching.InvalidAddressException   # mapped from 400`, "order-service/src/main/resources/application.yml"),
        code("java", `
@Service
class CourierMatchingClient {
    @CircuitBreaker(name = "courierMatching", fallbackMethod = "matchLater")
    MatchResult match(Order order) {
        return restClient.post().uri("/v1/matches").body(order).retrieve()
            .onStatus(s -> s.value() == 400, (req, res) -> { throw new InvalidAddressException(order.id()); })
            .body(MatchResult.class);
    }

    // Called while the breaker is open (and for recorded failures): the order waits for a courier.
    MatchResult matchLater(Order order, Throwable cause) {
        pendingMatches.enqueue(order.id());
        return MatchResult.pending(order.id());
    }
}`, "order-service/src/main/java/com/ricerocket/order/matching/CourierMatchingClient.java"),
        callout("info", "Thử lại và breaker cùng nhau",
            "Khi cả hai cùng bọc một lời gọi, cơ chế thử lại của bài 1 nên nằm bên ngoài breaker trong chuỗi quyết định, để các lần thử lại dừng ngay khi breaker mở (`CallNotPermittedException` không có trong `retry-exceptions`). Hãy kiểm tra thứ tự aspect mà phiên bản Resilience4j của bạn áp dụng mặc định."),

        h2("Kiểm chứng"),
        code("bash", `
# Make the stub fail 3 of 5 calls, then watch the breaker
curl -s localhost:8080/actuator/health | jq '.components.circuitBreakers.details.courierMatching.details'
# { "state": "OPEN", "failureRate": "60.0%", "slowCallRate": "0.0%", "bufferedCalls": 0, ... }
curl -s 'localhost:8080/actuator/metrics/resilience4j.circuitbreaker.not.permitted.calls?tag=name:courierMatching' | jq '.measurements[0].value'
# 37.0   <- calls answered by the fallback while open, without waiting 3 s`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Mức tối thiểu thấp hơn lượng traffic bạn thấy ban đêm.** Với `minimum-number-of-calls: 1`, một lỗi là đủ mở breaker. Hãy chọn mức tối thiểu mà một sự cố ngừng dịch vụ thật đạt tới trong vài giây vào giờ vắng nhất của bạn.",
            "**Lỗi nghiệp vụ bị ghi nhận là thất bại.** Các câu trả lời 4xx phụ thuộc vào request (validation, not found, conflict) không nói gì về sức khỏe của dependency. Đối chiếu `bufferedCalls` với các request lỗi trong log để phát hiện chúng.",
            "**Mỗi instance một breaker, mỗi instance tự quyết.** Mỗi pod order-service có breaker và window riêng; với 10 pod và mức tối thiểu thấp, một số pod mở trong khi số khác thì không. Hãy xem trạng thái theo từng pod trong metrics, không chỉ tổng.",
        ]),

        p("Giờ hãy viết các quyết định của breaker. Trình soạn thảo chứa `Main.java` với một breaker mô phỏng CircuitBreaker theo số lượng của Resilience4j, bị thiếu các khối then chốt, mỗi chỗ đánh dấu bằng một dòng `// [ ]`: nhấp vào một mảnh để điền vào một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố ý lặp lại sai lầm của cái breaker viết vội. Test runner phát lại các lời gọi theo thời gian và in trạng thái trước mỗi lời gọi cùng mọi lần đổi trạng thái."),
        challenge("chal_coding_jrm_122"),
    ],
});
