// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Percentile từ histogram",
    description:
        "Panel độ trễ nói p95 của POST /submissions là 210 ms trong khi người học chờ nhiều giây sau khi bấm Chạy code, và panel tốc độ request tụt xuống dưới 0 ở mỗi lần deploy. Bạn sẽ học vì sao percentile mô tả điều người dùng cảm nhận còn trung bình thì không, vì sao bạn cộng được các bucket của histogram nhưng không bao giờ cộng được percentile, chính xác histogram_quantile biến các bucket thành p50/p95/p99 như thế nào (và nó có thể lệch bao xa), counter sống sót qua một lần khởi động lại ra sao, và cách chọn biên bucket.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev",
        problem:
            "Tuần này bộ phận hỗ trợ có 23 ticket nói rằng \"Chạy code quay 3-4 giây rồi mới có gì đó xảy ra\". Panel độ trễ của team cho POST /submissions trên https://api.codedev.test nói p95 = 210 ms và đã nói vậy cả tuần. Panel hiển thị trung vị của các p95 mà mỗi instance trong sáu instance API tự tính cho mình, \"để một instance nhiễu không làm lệch nó\". Panel thứ hai, \"số request nộp bài mỗi giây\", tụt xuống âm 3.000 trong một phút ở mỗi lần deploy. Không ai tin panel nào, và trưởng nhóm sản phẩm muốn biết việc nộp bài thực sự chậm đến mức nào.",
    },

    content: [
        h2("1. Sự cố: một p95 mà không ai trải qua"),
        p("Đây là panel độ trễ mà team vẫn nhìn bấy lâu, và truy vấn đằng sau nó. Mỗi instance API giữ trong bộ nhớ một cửa sổ trượt năm phút gồm thời lượng các request và export percentile thứ 95 của riêng nó:"),
        code("text", `
Panel: Submit latency p95                      last 7 days: 0.19 - 0.23 s
Query: quantile(0.5, submit_latency_p95_seconds{route="/submissions"})

Panel: Submit requests per second
Query: sum(delta(submit_requests_total[1m])) / 60
       14:02  -3034.3/s   <- deploy of codedev-api 2026.10.22
       14:03   38.9/s`, "Grafana, Platform overview"),
        p("Cả hai truy vấn trông hợp lý và cả hai đều sai vì những lý do không liên quan gì tới code phục vụ việc nộp bài. Truy vấn thứ nhất tổng hợp các percentile; truy vấn thứ hai trừ các giá trị counter qua một lần khởi động lại tiến trình. Bài học này thay chúng bằng một histogram và hai hàm PromQL được xây cho đúng những việc này, và cho bạn thấy các hàm đó tính gì, để bạn tin được (và kiểm thử được) các con số."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Hãy tách panel theo instance thay vì tổng hợp nó. Một instance nổi bật hẳn lên:"),
        code("text", `
submit_latency_p95_seconds{route="/submissions"}     requests in the last 5 min
api-1   0.19 s                                        1,480
api-2   0.20 s                                        1,510
api-3   0.18 s                                        1,450
api-4   0.21 s                                        1,470
api-5   3.40 s                                          460
api-6   0.19 s                                        1,500`, "PromQL, last 5 minutes"),
        p("`api-5` chạy trên một node dùng chung với một batch job làm CPU của nó bão hòa. Load balancer gửi cho nó ít request hơn vì nó trả lời chậm, nhưng 460 request đó là gần 6% của toàn bộ 7.870 bài nộp, và gần như tất cả đều mất 3-4 s. Cứ mười bảy bài nộp thì một bài phải chờ nhiều giây, đúng như các ticket mô tả. Trung vị của sáu giá trị p95 không cho `api-5` chút tiếng nói nào: khoảng 0,195 s, đường nằm ngang của panel. Lấy trung bình thay vào cũng không giúp gì: trung bình của 0,19, 0,20, 0,18, 0,21, 3,40 và 0,19 là khoảng 0,73 s, tức là cho một instance có 460 request cùng trọng số với một instance có 1.510 request, và đó không phải p95 của mọi request, cũng không phải điều người học nào cảm nhận."),
        p("Cách sửa không phải là một công thức tốt hơn đặt trên sáu percentile: từ chúng bạn hoàn toàn không thể có câu trả lời đúng. Mỗi instance phải export **số đếm**, không phải percentile, để số đếm của mọi instance được cộng lại trước."),

        h2("3. Ý tưởng cốt lõi: đếm request theo bucket, tính percentile sau cùng"),
        h3("Vì sao là percentile, không phải trung bình"),
        p("Độ trễ request không phân bố quanh một giá trị trung bình như chiều cao trong một lớp học. Phần lớn request thì nhanh; một số ít rất chậm (cache nguội, một node chậm, một lock, một lần thử lại). **Trung bình cộng** trộn cả hai thành một con số không mô tả bên nào. Một **percentile** trả lời một câu hỏi người dùng cảm nhận được: p95 = 2,1 s nghĩa là 95% request hoàn thành trong vòng 2,1 s và 5% mất lâu hơn. Với 30 bài nộp mỗi người học mỗi ngày, một người học có p95 là 2,1 s phải chờ hơn 2,1 s khoảng một hoặc hai lần mỗi ngày."),
        p("Khi nào **không** nên với lấy p99: với 40 request trong một cửa sổ, p99 do đúng một request chậm nhất quyết định, và nó nhảy lung tung theo từng giá trị ngoại lai. Hãy dùng cửa sổ dài hơn, percentile thấp hơn, hoặc xem chính các request chậm trong trace (bài 5). Percentile là một thống kê về nhiều request; nó không phải phép đo của một request."),
        h3("Một histogram lưu gì"),
        p("Một metric kiểu histogram không giữ các thời lượng. Nó giữ **một counter cho mỗi bucket**: bao nhiêu request mất nhiều nhất `le` (\"less than or equal\", nhỏ hơn hoặc bằng) giây, tính từ khi tiến trình khởi động. Ở định dạng text của Prometheus, một histogram có label route trông như sau:"),
        code("text", `
# TYPE http_server_request_duration_seconds histogram
http_server_request_duration_seconds_bucket{http_route="/submissions",le="0.1"}   18210
http_server_request_duration_seconds_bucket{http_route="/submissions",le="0.25"}  51870
http_server_request_duration_seconds_bucket{http_route="/submissions",le="0.5"}   60455
http_server_request_duration_seconds_bucket{http_route="/submissions",le="1"}     61980
http_server_request_duration_seconds_bucket{http_route="/submissions",le="2"}     62310
http_server_request_duration_seconds_bucket{http_route="/submissions",le="5"}     62390
http_server_request_duration_seconds_bucket{http_route="/submissions",le="+Inf"}  62402
http_server_request_duration_seconds_sum{http_route="/submissions"}   11873.6
http_server_request_duration_seconds_count{http_route="/submissions"} 62402`, "curl -s http://api-1:9464/metrics"),
        bullets([
            "**Bucket có tính cộng dồn.** `le=\"0.5\"` bao gồm mọi thứ trong `le=\"0.25\"`. Số request nằm giữa 0,25 s và 0,5 s là hiệu của hai bucket: 60.455 - 51.870 = 8.585.",
            "**`le=\"+Inf\"` đếm mọi request**, nên nó luôn bằng `_count`. `_sum` là tổng mọi thời lượng, từ đó có trung bình (`_sum / _count`) nếu có lúc bạn cần.",
            "**Mọi con số đều là counter.** Nó chỉ tăng, cho đến khi tiến trình khởi động lại và nó bắt đầu lại từ 0.",
        ]),
        h3("Vì sao cộng được bucket mà không cộng được percentile"),
        p("\"Số request trên api-1 mất nhiều nhất 0,5 s\" cộng \"số request trên api-5 mất nhiều nhất 0,5 s\" là \"số request trên cả hai mất nhiều nhất 0,5 s\". Số đếm thì cộng được. Percentile thì không: p95 của phần hợp phụ thuộc vào mỗi bên có bao nhiêu request và chúng phân bố ra sao, thứ mà một con số duy nhất cho mỗi instance đã vứt đi. Vì thế quy tắc là **cộng các bucket theo `le`, rồi mới tính quantile**, không bao giờ làm ngược lại. Đó cũng là lý do một percentile tính trong tiến trình (một *summary* của Prometheus, hay p95 trượt trong sự cố này) thì ổn với một tiến trình và vô dụng ngay khi bạn có hai."),
        callout("info", "Tên của OpenTelemetry và tên của Prometheus",
            "Quy ước ngữ nghĩa HTTP của OpenTelemetry định nghĩa histogram `http.server.request.duration` tính bằng giây, với các attribute như `http.request.method`, `http.route` và `http.response.status_code`. Khi export sang Prometheus, các version exporter gần đây biến nó thành `http_server_request_duration_seconds_bucket`, `_sum` và `_count`, và biến `http.route` thành label `http_route`. Các version instrumentation cũ hơn ghi `http.server.duration` tính bằng mili giây. Hãy kiểm tra SDK và exporter của bạn thực sự tạo ra gì trên `/metrics` trước khi viết truy vấn."),

        h2("4. histogram_quantile tính một percentile như thế nào"),
        p("`histogram_quantile(q, buckets)` chỉ biết có bao nhiêu request rơi vào mỗi bucket, nên nó ước lượng. Đây là những gì Prometheus làm, trên các bucket cộng dồn được sắp theo `le`:"),
        numbered([
            "Lấy tổng, tức số đếm của bucket `+Inf`. Nếu không có bucket `+Inf`, hoặc tổng bằng 0 (không có request nào trong cửa sổ), kết quả là `NaN`: không có gì để ước lượng. `q` nhỏ hơn 0 cho `-Inf` và lớn hơn 1 cho `+Inf`.",
            "Tính **hạng** `q x total`: với p95 của 2.000 request, hạng là 1.900.",
            "Đi qua các bucket từ `le` nhỏ nhất và dừng ở bucket đầu tiên có số đếm đạt tới hạng. Các request có hạng đó hoàn thành ở đâu đó bên trong bucket này.",
            "**Nội suy tuyến tính** bên trong nó: giả định các request của nó trải đều giữa cạnh dưới của bucket (`le` liền trước, hoặc 0 với bucket đầu tiên) và cạnh trên của nó (`le` của chính nó).",
            "Nếu hạng chỉ đạt được ở bucket `+Inf`, không có cạnh trên nào để nội suy tới. Prometheus trả về `le` hữu hạn lớn nhất: \"chậm ít nhất chừng này, chúng tôi không nói được gì hơn\".",
        ]),
        p("Một ví dụ chi tiết với các con số khác với bài tập: 2.000 request, các bucket `le=0.25` -> 1.500, `le=0.5` -> 1.880, `le=1` -> 1.960, `+Inf` -> 2.000. Hạng của p95 là 1.900. Bucket đầu tiên đạt tới nó là `le=1`, có cạnh dưới là 0,5 và số request của riêng nó là 1.960 - 1.880 = 80. Hạng nằm sâu 20 request vào trong bucket đó: 0,5 + (1 - 0,5) x 20 / 80 = **0,625 s**. Hạng của p99, 1.980, không bao giờ đạt được ở một bucket hữu hạn, nên p99 được báo là **1 s**, kể cả khi 40 request đó mất 30 s."),
        h3("Nó có thể lệch bao xa?"),
        p("p95 thật trong ví dụ đó nằm đâu đó giữa 0,5 s và 1 s; 0,625 s giả định 80 request của bucket đó trải đều. **Sai số bị chặn bởi độ rộng của bucket**, nên hãy đặt biên ở nơi các quyết định được đưa ra. SLO nộp bài ở bài 10 đếm các request được trả lời trong vòng 2 s, nên 2 phải là một biên; một câu hỏi dashboard \"chúng ta có dưới 500 ms không?\" cần một biên ở 0,5. Quy ước ngữ nghĩa của OpenTelemetry khuyến nghị các biên cho thời lượng HTTP (từ 5 ms đến 10 s); chúng là điểm khởi đầu hợp lý, không phải luật. Nhiều bucket hơn nghĩa là chính xác hơn và nhiều series hơn: mỗi biên là thêm một counter cho mỗi tổ hợp label (bài 8)."),
        callout("tip", "Exponential histogram và native histogram",
            "OpenTelemetry còn định nghĩa exponential histogram, và Prometheus có native histogram, chúng tự chọn biên với một sai số tương đối cố định. Chúng tránh được việc quyết định biên, với cái giá là backend phải hỗ trợ. Hãy kiểm tra rằng SDK, collector và backend của bạn đều xử lý được chúng trước khi chuyển; lập luận trong bài học này (tổng hợp số đếm, rồi mới ước lượng) vẫn giữ nguyên."),

        challenge("chal_quiz_otl_311"),

        h2("5. Counter, lần khởi động lại và rate()"),
        p("Mỗi bucket là một counter tăng mãi trong suốt đời của tiến trình. Một panel độ trễ cho \"5 phút gần nhất\" cần **mức tăng** trong cửa sổ, và đó là chỗ panel thứ hai sai. Ở lần deploy, `api-3` khởi động lại: counter của nó đi từ 184.220 về 210. `delta()` dành cho gauge và chỉ đơn giản lấy hiệu: -184.010 cho `api-3`, nhiều hơn 1.950 request mà năm instance còn lại phục vụ trong phút đó, nên tổng là số âm."),
        p("`rate()` và `increase()` được viết cho counter. Khi một giá trị thấp hơn giá trị trước, chúng coi đó là một lần **reset**: tiến trình đã bắt đầu lại từ 0, nên mức tăng kể từ lần reset chính là giá trị mới (ở đây là 210), không phải một số âm. Hai quy tắc suy ra từ đó:"),
        bullets([
            "**Dùng `rate()` hoặc `increase()` cho counter, `delta()` chỉ cho gauge.** Bucket, `_count` và `_sum` đều là counter.",
            "**Áp dụng `rate()` trước, rồi mới `sum`.** Cộng các counter thô của các instance trước sẽ giấu lần reset của từng instance vào trong một tổng chỉ giảm đi một chút, và `rate()` không còn thấy nó nữa.",
        ]),
        code("text", `
# requests per second, all instances, resets handled per series
sum(rate(http_server_request_duration_seconds_count{http_route="/submissions"}[5m]))

# p50 / p95 / p99 over all instances: rate per bucket, sum by le, then estimate
histogram_quantile(0.95,
  sum by (le) (rate(http_server_request_duration_seconds_bucket{http_route="/submissions"}[5m])))`, "PromQL"),
        p("Hãy giữ `le` trong mệnh đề `by`, nếu không `histogram_quantile` không còn bucket nào để đọc. Để giữ một panel theo từng route, hãy thêm label: `sum by (le, http_route)`. `rate()` của Prometheus còn ngoại suy tới hai mép của cửa sổ; bài tập bên dưới bỏ phần đó ra và làm việc trên hai snapshot."),

        h2("6. Ví dụ chi tiết: ghi một lần, truy vấn cho đúng"),
        p("Phần lớn HTTP instrumentation đã ghi sẵn histogram thời lượng request. Với một thời lượng bạn tự đo, chẳng hạn thời gian một bài nộp chờ trong hàng đợi chấm bài, hãy tạo histogram với các biên khớp với những quyết định của bạn. API JavaScript của OpenTelemetry nhận các biên dưới dạng advice khi instrument được tạo; tùy chọn này đã đổi giữa các version SDK, nên hãy kiểm tra version của bạn, hoặc đặt chúng trong SDK bằng một View:"),
        code("typescript", `
// src/grading/grading.metrics.ts
import { metrics } from "@opentelemetry/api";

const meter = metrics.getMeter("codedev-grading");

// Seconds, with a boundary at every threshold the team reasons about (2 s is the submit SLO).
export const queueWait = meter.createHistogram("codedev.grading.queue_wait", {
    description: "Time a submission waits in the grading queue before a worker picks it up",
    unit: "s",
    advice: { explicitBucketBoundaries: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60] },
});

// in the worker, when a job starts
queueWait.record((Date.now() - job.enqueuedAt) / 1000, { "codedev.language": job.language });`, "grading.metrics.ts"),
        p("Sau đó thay hai panel hỏng bằng các truy vấn ở mục 5. Khi sáu instance được cộng lại theo bucket, p95 thật của `POST /submissions` tuần đó là khoảng 3,1 s: các request mà `api-5` phục vụ là 6% chậm nhất, nên percentile thứ 95 rơi vào giữa chúng. Chuyển batch job khỏi node đó đưa nó trở lại dưới 300 ms, và panel cho thấy điều đó ngay trong cùng phút."),
        p("Giờ hãy xây phần lõi của những gì Prometheus làm, trên dữ liệu đã ghi: mức tăng của từng bucket trong một cửa sổ có các lần khởi động lại, các bucket gộp từ nhiều instance, và `histogram_quantile` với phép nội suy và quy tắc `+Inf` của nó."),
        challenge("chal_coding_otl_312"),

        h2("7. Cách kiểm chứng các con số độ trễ"),
        bullets([
            "**Cho nó một phân bố bạn đã biết.** Chạy một bài kiểm thử tải trên staging với một endpoint giả ngủ một khoảng thời gian cố định (ví dụ 90% ở 100 ms, 10% ở 1,5 s) và kiểm tra rằng p50 gần 0,1 s và p95 rơi vào bucket chứa 1,5 s.",
            "**Kiểm tra chéo số đếm.** `sum(increase(..._count[1h]))` phải khớp với số request trong access log hoặc load balancer cho cùng giờ đó, sai lệch trong vài phần trăm.",
            "**Nhìn các bucket, không chỉ quantile.** `sum by (le) (increase(..._bucket[5m]))` không bao giờ được giảm từ một `le` sang giá trị kế tiếp. Nếu có, các instance đang dùng biên khác nhau, và điều đó làm hỏng phép ước lượng.",
            "**Quan sát một lần deploy.** Panel tốc độ request phải luôn dương và mượt trong lúc các pod khởi động lại. Một giá trị âm nghĩa là `delta()` trên một counter hoặc một `sum` trước `rate()`.",
            "**Đọc p99 cạnh số request.** Một p99 trên 50 request là một request. Hãy hiển thị số đếm trên cùng panel.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Lấy trung bình (hoặc lấy max) các percentile của từng instance.** Cách nhận ra: `avg(...p95...)`, `max(...p99...)`, hoặc một metric kiểu summary có label `quantile` trong một service nhiều instance.",
            "**Cộng trước `rate()`.** Cách nhận ra: `rate(sum(...)[5m:])` hoặc một recording rule cộng các counter thô; rate tụt xuống ở mỗi lần khởi động lại.",
            "**Đọc một giá trị nội suy như một phép đo.** Cách nhận ra: một p95 được báo chính xác tới mili giây từ các bucket rộng 0,5 s. Hãy báo bucket, hoặc thêm một biên ở nơi có quyết định.",
            "**Một p99 bằng biên trên cùng suốt nhiều giờ.** Cách nhận ra: quantile nằm ngang ở `le` hữu hạn lớn nhất; cái đuôi nằm trong `+Inf` và bạn không biết nó chậm đến mức nào. Hãy thêm một biên lớn hơn hoặc xem các trace chậm.",
            "**Làm rơi `le` trong một phép tổng hợp.** Cách nhận ra: `sum by (http_route) (rate(..._bucket[5m]))` bên trong `histogram_quantile` không trả về dữ liệu hoặc trả về kết quả vô nghĩa.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Percentile mô tả điều người dùng cảm nhận; trung bình che mất cái đuôi chậm. Một percentile trên rất ít request là nhiễu.",
            "Export số đếm theo từng bucket, cộng các bucket của mọi instance theo `le`, và chỉ sau đó mới ước lượng percentile: percentile không thể lấy trung bình hay cộng lại.",
            "`histogram_quantile` nội suy bên trong một bucket và dừng ở biên hữu hạn lớn nhất, nên hãy đặt biên ở các ngưỡng của bạn; dùng `rate()`/`increase()` cho counter để các lần khởi động lại không làm hỏng các con số.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Prometheus: Histograms and summaries - prometheus.io/docs/practices/histograms/",
            "Tài liệu Prometheus: Query functions (histogram_quantile, rate, increase, delta) - prometheus.io/docs/prometheus/latest/querying/functions/",
            "OpenTelemetry: Metrics concepts - opentelemetry.io/docs/concepts/signals/metrics/ và quy ước ngữ nghĩa cho metric HTTP - opentelemetry.io/docs/specs/semconv/http/http-metrics/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Mở endpoint /metrics của một service bạn vận hành và chọn một histogram thời lượng. Ghi lại các biên của nó và những ngưỡng team bạn quan tâm (một SLO, một timeout, một mục tiêu UX): mỗi ngưỡng có phải là một biên không? Sau đó thay một panel độ trễ đang lấy trung bình hoặc lấy max các percentile bằng histogram_quantile trên sum by (le) (rate(...)), và so sánh hai panel cho một ngày có một instance chậm."),
    ],
});
