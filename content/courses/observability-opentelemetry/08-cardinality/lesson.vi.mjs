// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cardinality: label không bùng nổ",
    description:
        "Một release gắn label là path URL thô cho counter request. Traffic vẫn vậy, nhưng Prometheus đi từ 140 nghìn lên 1,2 triệu series, hết bộ nhớ hai lần và mọi dashboard đều timeout. Bạn sẽ học time series là gì, vì sao số series là tích số giá trị của từng label, label nào có giới hạn và label nào không, chi tiết có cardinality cao nên nằm ở đâu thay vào đó (trace, log, event), và cách chuẩn hóa và đặt trần cho label ngay tại nguồn để một URL mới không bao giờ tạo được một series mới.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev",
        problem:
            "Thứ Ba 09:20: server Prometheus scrape API của CodeDev bị OOMKilled, khởi động lại, rồi lại bị kill lúc 10:05. Trong lúc nó sập, mọi panel Grafana hiện \"No data\" và các cảnh báo SLO im lặng. Bộ nhớ của nó đã tăng từ 3 GB lên 11 GB kể từ release hôm thứ Sáu, mà changelog ghi: \"metrics: add path label to http_server_requests_total so product can see traffic per page\". Số request mỗi ngày không đổi.",
    },

    content: [
        h2("1. Sự cố: traffic như cũ, số series gấp tám"),
        p("Prometheus export metric về chính nó. Metric quan trọng ở đây đếm số **series** nó giữ trong bộ nhớ (\"head\" của nó):"),
        code("text", `
prometheus_tsdb_head_series
  Thu 2026-10-22   138,904
  Fri 2026-10-23   141,220    <- release codedev-api 2026.10.23 at 17:00
  Sat 2026-10-24   402,881
  Mon 2026-10-26   1,180,447
  Tue 2026-10-27   OOMKilled at 09:20 and 10:05 (limit 12 GB)

http requests per day (load balancer): 2.1M Thu, 2.1M Mon`, "Prometheus self-monitoring"),
        p("Release đó thêm một label vào một counter. Chừng đó đủ để nhân số series của cả server lên tám lần trong ba ngày, và đường cong vẫn đang đi lên khi nó sập. Để hiểu vì sao, bạn cần một định nghĩa và một phép nhân."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Hãy tìm metric nào sở hữu các series, rồi tới label nào. Các truy vấn này đủ rẻ để chạy trên một server đang chật vật (trang TSDB status trong giao diện Prometheus, dưới Status, hiển thị cùng các danh sách top đó):"),
        code("text", `
topk(5, count by (__name__) ({__name__=~".+"}))
  http_server_requests_total                         1,043,112
  http_server_request_duration_seconds_bucket          27,540
  process_cpu_seconds_total                                 6
  ...

count(count by (path) (http_server_requests_total))      347,038
count(count by (method) (http_server_requests_total))          5
count(count by (status) (http_server_requests_total))         19`, "PromQL"),
        p("Sau đó hãy xem API thực sự export gì. Endpoint `/metrics` của một instance cho thấy hình dạng của vấn đề:"),
        code("text", `
$ curl -s http://api-1:9464/metrics | grep -c '^http_server_requests_total'
61873
$ curl -s http://api-1:9464/metrics | grep '^http_server_requests_total' | shuf -n 5
http_server_requests_total{method="GET",path="/courses/42/lessons/7",status="200"} 3
http_server_requests_total{method="GET",path="/courses/react-hooks?utm_source=newsletter&utm_campaign=oct",status="200"} 1
http_server_requests_total{method="POST",path="/password-reset/3f2b8c1e-9a4d-4e7b-8c21-0d5e6f7a8b9c",status="204"} 1
http_server_requests_total{method="GET",path="/users/88231/progress",status="200"} 2
http_server_requests_total{method="GET",path="/leaderboard?page=118",status="304"} 1`, "terminal"),
        p("Mỗi lesson id, mỗi id người học, mỗi token đặt lại mật khẩu và mỗi tham số tracking là một giá trị mới của `path`, và mỗi giá trị mới là một series mới. Phần lớn chúng chỉ xuất hiện một lần và sẽ không bao giờ xuất hiện lại, nhưng Prometheus giữ chúng trong bộ nhớ cho đến khi chúng thôi được scrape, và giữ các sample của chúng trên đĩa suốt thời hạn lưu giữ."),

        h2("3. Ý tưởng cốt lõi: một series là một tổ hợp giá trị label"),
        p("Một **time series** là một tên metric cộng với đúng một tập giá trị label: `http_server_requests_total{method=\"GET\",route=\"/courses/:id\",status=\"2xx\"}` là một series, và đổi bất kỳ giá trị nào sẽ tạo ra một series khác. Trong OpenTelemetry, ý tưởng tương tự là một **tập attribute** trên một data point; mỗi tập khác nhau trở thành một stream riêng, và thành một series riêng khi được export. Backend trả giá theo từng series: một entry trong index, một khối bộ nhớ, một sample ở mỗi lần scrape, thường là một dòng trên hóa đơn. Một series tốn gần như nhau dù counter của nó là 1 hay 1.000.000."),
        h3("Phép nhân"),
        p("Số series của một metric bị chặn bởi **tích** số giá trị của từng label:"),
        code("text", `
route (templates)   40
method               5
status class         5     40 x 5 x 5        =     1,000 series at most
+ raw path      347,000    replaces route    =  8,675,000 at most
+ user_id       120,000    on top of route   = 120,000,000 at most`, "back-of-the-envelope"),
        p("Con số thực tế thấp hơn, vì không phải tổ hợp nào cũng xảy ra, nhưng giới hạn lớn lên cùng với bất cứ thứ gì label đó gắn vào. Một **histogram** lại nhân thêm lần nữa: mỗi tổ hợp label có một series cho mỗi bucket cộng `_sum` và `_count`, nên một histogram có 14 biên là 17 series cho mỗi tổ hợp (bài 7)."),
        h3("Label có giới hạn và không giới hạn"),
        p("Hãy hỏi một câu về mọi label: **năm sau nó sẽ có bao nhiêu giá trị, và con số đó có lớn lên theo người dùng, nội dung hay thời gian không?**"),
        bullets([
            "**Có giới hạn, an toàn:** HTTP method, route template, status code hoặc nhóm status, service, region, môi trường deploy, một biến thể của feature flag, một ngôn ngữ lập trình từ một danh sách cố định, một *loại* lỗi từ một enum cố định.",
            "**Có giới hạn nhưng lớn, hãy kiểm tra ngân sách:** slug của khóa học (lớn lên theo catalog), gói của khách hàng, tên pod Kubernetes (đổi ở mỗi lần deploy, nên các series cũ chất đống suốt thời hạn lưu giữ).",
            "**Không giới hạn, không bao giờ làm label:** user id, email, session id, request id hoặc trace id, URL thô hoặc query string, địa chỉ IP, thông báo lỗi dạng văn bản tự do, timestamp, thời lượng hoặc kích thước làm giá trị label.",
        ]),
        h3("Chi tiết đi đâu thay vào đó"),
        p("Bỏ `user_id` khỏi một metric không có nghĩa là từ bỏ các câu trả lời theo từng người dùng. Nó có nghĩa là hỏi tín hiệu được xây cho chúng:"),
        bullets([
            "**Trace** giữ các attribute theo từng request như `url.full` hoặc một user id (tôn trọng các quy tắc quyền riêng tư của bạn, bài 6) và được sampling, nên chi tiết của một request không tốn một series.",
            "**Log và event phân tích** là một bản ghi cho mỗi lần xảy ra; một `GROUP BY user_id` trên một tuần event là một truy vấn bình thường với một warehouse.",
            "**Exemplar** gắn một trace id vào một số sample của metric, nên một bucket chậm trên panel độ trễ dẫn tới một trace ví dụ mà không cần label trace id. Việc hỗ trợ tùy vào SDK và backend: hãy kiểm tra cả hai.",
        ]),
        p("Khi nào một label có cardinality cao là chấp nhận được? Khi số giá trị đã biết và đủ nhỏ so với ngân sách của bạn, và có người đã chủ ý quyết định nó: \"50 khóa học x 5 nhóm status = 250 series cho SLO ở mức khóa học, đã phê duyệt\". Không phải khi nó tình cờ còn nhỏ vào hôm nay."),

        challenge("chal_quiz_otl_321"),

        h2("4. Chuẩn hóa tại nguồn, đặt trần làm lưới an toàn"),
        p("Hãy sửa label ở nơi metric được ghi, trước khi bất cứ thứ gì được export. Ba công cụ, từ được ưu tiên nhất đến ít được ưu tiên nhất:"),
        numbered([
            "**Ghi đúng giá trị.** Dùng route template mà router đã khớp (`/courses/:courseId/lessons/:lessonId`), không phải URL. HTTP instrumentation cho phần lớn framework Node.js set `http.route` từ router; hãy kiểm tra rằng nó được điền với framework của bạn, vì thiếu route khiến một số cấu hình lùi về dùng path. Rút status code về nhóm khi bạn chỉ cảnh báo theo nhóm.",
            "**Loại bỏ những thứ không bao giờ được có mặt.** Một View của OpenTelemetry có thể chỉ giữ một allowlist các key attribute cho một instrument, và OpenTelemetry Collector có thể xóa attribute trong một processor trước khi export. Tên các tùy chọn đã đổi giữa các version SDK và collector, nên hãy tra cho version của bạn. Loại bỏ vô điều kiện các label danh tính (`user_id`, `email`, `session_id`): ngoài chi phí, một metrics backend là nơi sai chỗ cho dữ liệu cá nhân, với quyền đọc rộng, thời hạn lưu giữ dài và không có cách nào xóa các hàng của một người dùng.",
            "**Đặt trần cho những thứ bạn không lường trước được.** Quy tắc sẽ sót: một slug, một định dạng id mới, một con bot gọi các URL ngẫu nhiên. Một mức trần cho mỗi metric và mỗi label giữ N giá trị đầu tiên và ánh xạ phần còn lại thành `other`, nên một giá trị lạ không bao giờ tạo được số series không giới hạn. Đặc tả metrics SDK của OpenTelemetry định nghĩa một giới hạn cardinality tương tự cho mỗi metric stream (mặc định 2.000 trong đặc tả), sau đó các tập attribute mới đi vào một series overflow được đánh dấu `otel.metric.overflow=true`; hãy kiểm tra xem version SDK của bạn có cài đặt nó không và với mặc định nào.",
        ]),
        p("Một hàm chuẩn hóa cho một label bạn thực sự muốn có, họ trình duyệt cho metric của web client, cho thấy pattern: ánh xạ một input không giới hạn về một danh sách ngắn, cố định, có một giá trị hứng tất cả phần còn lại."),
        code("typescript", `
// web client metrics: "which browsers do our learners use?" without one series per user agent string
const FAMILIES = ["edge", "chrome", "firefox", "safari"] as const;

export function browserFamily(userAgent: string): string {
    const ua = userAgent.toLowerCase();
    if (ua.includes("edg/")) return "edge";                 // Edge also says "chrome": test it first
    if (ua.includes("firefox/")) return "firefox";
    if (ua.includes("chrome/") || ua.includes("crios/")) return "chrome";
    if (ua.includes("safari/")) return "safari";
    return "other";                                          // bots, new browsers, empty strings
}

pageLoad.record(seconds, { "browser.family": browserFamily(navigator.userAgent) });   // 5 values, ever`, "browserFamily.ts"),
        p("Giờ hãy xây chốt chặn mà API đã cần hôm thứ Sáu: route template thay cho path thô, nhóm status, loại bỏ các label bị cấm, và một mức trần cho mỗi metric và mỗi label có báo lại những gì nó đã chặn, để bất ngờ kế tiếp hiện ra trong một dòng log thay vì trong bộ nhớ của Prometheus."),
        challenge("chal_coding_otl_322"),

        h2("5. Cách kiểm chứng cardinality"),
        bullets([
            "**Kiểm thử giới hạn, không phải các giá trị.** Trong một unit test, ghi 10.000 request từ 10.000 người dùng giả trên các id ngẫu nhiên, rồi assert số tập label khác nhau nằm dưới giới hạn bạn đã thiết kế (ví dụ 40 x 5 x 5). Bài kiểm thử này thất bại vào ngày có ai đó thêm một label không giới hạn.",
            "**Đếm series theo từng metric sau mỗi lần deploy.** `topk(10, count by (__name__) ({__name__=~\".+\"}))` trước và sau, trên staging với traffic được phát lại. Một metric có số đếm lớn lên khi phát lại traffic là một bug.",
            "**Cảnh báo khi tăng trưởng.** Một cảnh báo khi `prometheus_tsdb_head_series` tăng hơn, chẳng hạn, 30% trong một ngày (hoặc mức dùng active series ở nhà cung cấp của bạn) lẽ ra đã kích hoạt hôm thứ Bảy, ba ngày trước khi sập.",
            "**Đọc `/metrics` khi review code.** `curl -s localhost:9464/metrics | grep -c '^my_metric'` sau khi bấm qua ứng dụng trong một phút: con số phải ngừng tăng.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Path hoặc URL thô làm label.** Cách nhận ra: một label tên `path`, `url` hoặc `endpoint` có giá trị chứa chữ số, UUID hoặc `?`.",
            "**Label danh tính.** Cách nhận ra: `user_id`, `email`, `session`, `ip`, `trace_id` nằm trong các key attribute; `count(count by (user_id) (...))` gần bằng số người dùng.",
            "**\"Không sao, ta tổng hợp cho nó biến mất trong truy vấn.\"** Cách nhận ra: dashboard đầy `sum without (user_id)`. Các series vẫn được lưu và tính tiền; truy vấn chỉ giấu chúng đi (bài 9).",
            "**Văn bản tự do làm giá trị.** Cách nhận ra: một label `error` có các giá trị như `timeout after 3012 ms on job 8812`. Hãy dùng một loại lỗi cố định và đưa thông báo vào log hoặc span.",
            "**Quên rằng histogram nhân lên.** Cách nhận ra: một label mới trên một histogram thời lượng có 14 biên; số series tăng nhanh gấp 17 lần so với trên một counter.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Một series là một tổ hợp giá trị label, và chi phí của một metric đi theo số series của nó, vốn bị chặn bởi tích số giá trị của từng label, không phải bởi traffic.",
            "Label phải có một tập giá trị nhỏ, cố định: route template, method, nhóm status. Id, URL, email và văn bản tự do đi vào trace, log hoặc event.",
            "Chuẩn hóa tại nguồn, loại bỏ các label danh tính, đặt trần cho phần còn lại bằng một giá trị `other`, và kiểm thử giới hạn với hàng nghìn người dùng giả.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Prometheus: Instrumentation, Use labels (không dùng label cho các chiều có cardinality cao) - prometheus.io/docs/practices/instrumentation/ và Metric and label naming - prometheus.io/docs/practices/naming/",
            "Đặc tả OpenTelemetry: Metrics SDK, giới hạn cardinality - opentelemetry.io/docs/specs/otel/metrics/sdk/",
            "OpenTelemetry semantic conventions: HTTP metrics (http.route trên metric của server) - opentelemetry.io/docs/specs/semconv/http/http-metrics/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy topk(10, count by (__name__) ({__name__=~\".+\"})) trên một Prometheus bạn đọc được. Với ba metric đứng đầu, liệt kê mọi label bằng count(count by (<label>) (<metric>)) và phân loại từng cái là có giới hạn, có giới hạn nhưng lớn, hay không giới hạn. Với mỗi label không giới hạn, viết ra chi tiết của nó nên nằm ở đâu thay vào đó (attribute của trace, field của log, event phân tích) và truy vấn nào của dashboard nào sẽ phải thay đổi."),
    ],
});
