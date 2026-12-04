// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Bulkhead và virtual thread",
    description:
        "Vào tối cuối tháng, các lượt xuất báo cáo của bộ phận tài chính giữ hết mọi kết nối database và checkout thất bại, trên một service vốn đã chạy bằng virtual thread. Bạn sẽ học bulkhead cô lập cái gì, bulkhead semaphore và bulkhead thread pool trong Resilience4j, một lời gọi nên chờ permit bao lâu, và vì sao virtual thread dời giới hạn đi chỗ khác chứ không xóa bỏ nó.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "order-service phục vụ checkout, tra cứu tài xế và các lượt xuất CSV của bộ phận tài chính. Sau khi chuyển sang virtual thread, team cho rằng một endpoint chậm không còn ảnh hưởng tới các endpoint khác được nữa. Lúc 18:00 ngày cuối tháng, mười lượt xuất đang chạy và checkout trả về 500 suốt 20 phút.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
18:01:40 GET  /reports/orders.csv   started   (finance, ~4 min each, holds one DB connection)
...       10 exports running
18:02:11 POST /checkouts  500  HikariPool-1 - Connection is not available, request timed out after 30000ms
         (total=10, active=10, idle=0, waiting=184)
18:02:11 GET  /orders/ORD-90412/status  500  same error`, "order-service logs"),
        bullets([
            "Virtual thread đã làm đúng việc của nó: không thiếu thread xử lý request nào. 10 kết nối của pool mới là tài nguyên dùng chung, và các lượt xuất đã chiếm hết chúng.",
            "Mọi endpoint chờ tới 30 s để có kết nối, nên một tính năng chậm biến thành sự cố ngừng dịch vụ toàn phần.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Bulkhead đặt mức trần cho số lời gọi đồng thời tới một dependency,** nên một dependency chậm hoặc bận chỉ có thể dùng phần của riêng nó: hai lượt xuất cùng lúc để lại tám kết nối cho checkout.",
            "**Mỗi dependency một bulkhead.** Một giới hạn duy nhất cho \"HTTP client\" sẽ cho phép dependency chậm nhất chiếm mọi slot. Hãy cho payments, couriers và reports giới hạn riêng, định cỡ theo mức mỗi dịch vụ phía sau chịu được.",
            "**Chờ ngắn, hoặc không chờ.** Một lời gọi không tìm được permit trống có thể chờ tối đa `maxWaitDuration`, ai đến trước được trước; sau đó, hoặc ngay lập tức nếu thời gian chờ là 0, nó bị từ chối với `BulkheadFullException`. Chờ lâu biến bulkhead thành một hàng đợi chậm giữ request và bộ nhớ.",
            "**Luôn trả lại permit.** Một lời gọi thất bại phải nhả permit giống như lời gọi thành công; rò rỉ permit làm bulkhead co lại cho tới khi không gì đi qua được.",
            "**Semaphore và thread pool.** Bulkhead semaphore (mặc định) chạy lời gọi trên thread của bên gọi và chỉ đếm. Bulkhead thread pool chạy nó trên pool riêng có giới hạn và trả về một `CompletionStage`. Với virtual thread, chặn bên gọi là rẻ, nên loại semaphore thường là lựa chọn đúng.",
            "**Virtual thread dời giới hạn đi chỗ khác.** Chúng gỡ bỏ trần số platform thread; pool database, rate limit của đối tác hoặc bộ nhớ trở thành giới hạn mới, và đó là thứ bulkhead phải bảo vệ.",
        ]),

        h2("Áp dụng vào dự án"),
        code("yaml", `
spring:
  threads:
    virtual:
      enabled: true
  datasource:
    hikari:
      maximum-pool-size: 10

resilience4j:
  bulkhead:
    instances:
      payments:
        max-concurrent-calls: 6
        max-wait-duration: 100ms
      couriers:
        max-concurrent-calls: 4
        max-wait-duration: 200ms
      reports:
        max-concurrent-calls: 2       # leaves 8 connections for everything else
        max-wait-duration: 0`, "order-service/src/main/resources/application.yml"),
        code("java", `
@RestController
class ReportController {
    @GetMapping("/reports/orders.csv")
    @Bulkhead(name = "reports", fallbackMethod = "busy")
    ResponseEntity<StreamingResponseBody> export(@RequestParam YearMonth month) {
        return ResponseEntity.ok(out -> reports.writeCsv(month, out));
    }

    ResponseEntity<StreamingResponseBody> busy(YearMonth month, BulkheadFullException e) {
        return ResponseEntity.status(503).header("Retry-After", "120").build();
    }
}`, "order-service/src/main/java/com/ricerocket/order/report/ReportController.java"),
        flow("permits", {
            alt: "order-service với bulkhead reports có 2 permit: hai lượt xuất lấy hết permit và 2 trong 10 kết nối database, lượt xuất thứ ba bị từ chối với BulkheadFullException, và một lượt checkout vẫn được phục vụ.",
            caption: "Mỗi dependency có giới hạn riêng, nên một tính năng chậm không thể dùng hết mọi kết nối.",
            text: {
                "title": "Báo cáo không thể chiếm hết kết nối",
                "nodes.shopper": "Khách hàng",
                "steps.0.caption": "Bulkhead reports cho phép 2 lượt xuất đồng thời (max-concurrent-calls 2). Pool kết nối có 10 kết nối.",
                "steps.1.caption": "Finance bắt đầu hai lượt xuất. Mỗi lượt lấy một permit của bulkhead reports.",
                "steps.1.effect": "đã dùng 2/2 permit",
                "steps.2.caption": "Mỗi lượt xuất giữ một kết nối database trong khoảng 4 phút. Còn lại 8 kết nối cho mọi thứ khác.",
                "steps.2.effect": "đang dùng 2/10",
                "steps.3.caption": "Lượt xuất thứ ba không tìm được permit trống. Với max-wait-duration 0, nó bị từ chối ngay, và controller trả về 503 kèm Retry-After 120.",
                "steps.4.caption": "Checkout không dùng chung các permit đó, nên vẫn có kết nối và được phục vụ.",
                "steps.4.effect": "checkout được phục vụ",
            },
        }),

        callout("info", "Định cỡ theo dịch vụ phía sau, không theo số thread",
            "Hãy bắt đầu từ tài nguyên mà các lời gọi dùng chung: với 10 kết nối, checkout lúc cao điểm cần khoảng 6. Các lượt xuất được 2, lời gọi tới couriers không chạm vào database, và pool giữ lại 2 kết nối dự phòng. Hãy xem lại các con số bằng metrics của pool (`hikaricp.connections.pending`) sau một tuần bận rộn."),

        h2("Kiểm chứng"),
        code("bash", `
# Start 5 exports at once, then a checkout
for i in 1 2 3 4 5; do curl -s -o /dev/null -w '%{http_code} ' localhost:8080/reports/orders.csv?month=2026-10 & done; wait
# 200 200 503 503 503
curl -s -o /dev/null -w '%{http_code} %{time_total}\\n' -X POST localhost:8080/api/checkouts -d @checkout.json
# 201 0.212
curl -s 'localhost:8080/actuator/metrics/resilience4j.bulkhead.available.concurrent.calls?tag=name:reports' | jq '.measurements[0].value'
# 0.0   <- both export permits in use`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Rò rỉ permit khi có lỗi.** Chỉ nhả permit sau khi thành công khiến bulkhead co lại sau mỗi lần lỗi cho tới khi mọi lời gọi bị từ chối. Hãy theo dõi `available.concurrent.calls` lúc rảnh: nó phải trở về mức tối đa.",
            "**Thời gian chờ dài bằng timeout của request.** Một `max-wait-duration` 30 s bắt người dùng chờ một trang đằng nào cũng sẽ lỗi. Hãy giữ thời gian chờ ngắn và để fallback trả lời.",
            "**Một giới hạn cho các dependency không liên quan.** Một bulkhead dùng chung trên HTTP client lại cho phép reports chặn payments. Hãy xem tên các bulkhead trong metrics: mỗi dependency phải có một cái.",
        ]),

        challenge("chal_quiz_jrm_131"),
        p("Giờ hãy cô lập các dependency. Trình soạn thảo chứa `Main.java` với các bulkhead semaphore mô phỏng theo Resilience4j, bị thiếu các khối then chốt, mỗi chỗ đánh dấu bằng một dòng `// [ ]`: nhấp vào một mảnh để điền vào một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố ý lặp lại sai lầm của tối cuối tháng. Test runner phát lại các lời gọi theo thời gian tới payments, couriers và reports, rồi in thời điểm mỗi lời gọi bắt đầu, kết thúc hoặc bị từ chối."),
        challenge("chal_coding_jrm_132"),
    ],
});
