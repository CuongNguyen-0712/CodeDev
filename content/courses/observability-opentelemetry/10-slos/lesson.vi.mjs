// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "SLO & error budget cho endpoint nộp bài",
    description:
        "Ba dashboard đưa ra ba câu trả lời khác nhau cho câu hỏi \"việc nộp code có đáng tin cậy không?\" trong khi người học gửi ticket về một nút Chạy code quay mười giây rồi thất bại. Bạn sẽ định nghĩa thế nào là một request nộp bài tốt (không phải 5xx, được trả lời trong vòng 2 s), request nào mới được tính, một mục tiêu trên cửa sổ trượt 28 ngày, và error budget suy ra từ đó: 0,5% số request, hay 201,6 phút ở traffic trung bình. Sau đó dùng budget để quyết định release tiếp theo của bộ chấm bài có được đưa lên production hay không.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev",
        problem:
            "Buổi review độ tin cậy sáng thứ Hai ở CodeDev. Trưởng nhóm sản phẩm hỏi một câu trước khi phê duyệt release tiếp theo của bộ chấm bài: POST /submissions đã đủ đáng tin cậy chưa? Uptime check trên GET /health nói 100% trong 28 ngày gần nhất. Panel độ trễ nói endpoint nộp bài trung bình mất 410 ms. Panel lỗi nói 0,9% response nộp bài là lỗi. Trong khi đó bộ phận hỗ trợ có 38 ticket kể từ release hôm thứ Sáu, đều nói cùng một điều: \"Tôi bấm Chạy code, nó quay mười giây, rồi tôi nhận được Đã xảy ra lỗi.\" Con số nào cũng đúng, không con số nào trả lời câu hỏi, và không ai nói được liệu đưa thêm một thay đổi của bộ chấm bài lên production trong tuần này có phải là rủi ro mà nền tảng chịu được hay không.",
    },

    content: [
        h2("1. Sự cố: ba dashboard, ba câu trả lời"),
        p("Đây là những gì buổi review độ tin cậy có trên màn hình, tất cả đều cho `POST /submissions` trên https://api.codedev.test trong 28 ngày gần nhất:"),
        code("text", `
Uptime check  GET https://api.codedev.test/health every 60 s       100.00% up
Latency       POST /submissions, mean of http.server.request.duration   410 ms
Errors        POST /submissions, responses with status >= 400          0.90%
Support       tickets tagged "submit" since Friday 2026-10-23           38`, "review-dashboards.txt"),
        p("Mỗi panel trả lời một câu hỏi không ai hỏi. Uptime check gọi một handler trả về `200 OK` mà không chạm tới bộ chấm bài, nên nó vẫn xanh trong khi các bài nộp thất bại. Trung bình che mất hình dạng của phân bố: phần lớn request mất 300-600 ms, vài phần trăm mất 8-10 s, và trung bình của hai nhóm là một con số không người học nào từng trải qua. Panel lỗi đếm mọi 4xx, nên nó trộn những người học dán một file 3 MB (bị từ chối bằng `413`, đúng đắn) với những request mà nền tảng không phục vụ được."),
        p("Thứ trưởng nhóm sản phẩm cần là một con số có nghĩa là \"người học nộp được code và nhận câu trả lời trong thời gian hợp lý\", một mục tiêu cho con số đó được thống nhất từ trước, và một quy tắc cho việc gì xảy ra khi mục tiêu bị đe dọa. Đó là một **service level indicator (SLI)**, một **service level objective (SLO)** và một **error budget**."),

        h2("2. Đọc bằng chứng: người học thực sự nhận được gì?"),
        p("Hãy bắt đầu từ các request, không phải từ các panel. Endpoint nộp bài đã được instrument bằng OpenTelemetry (bài 7): HTTP server instrumentation ghi histogram `http.server.request.duration` với các attribute `http.request.method`, `http.route` và `http.response.status_code`. Tách 28 ngày gần nhất của `POST /submissions` theo kết cục:"),
        code("text", `
POST /submissions, rolling 28 days (2026-09-29 .. 2026-10-26)
all requests                                   12,493,000
  4xx  (400 validation, 401, 403, 413 too large, 422)   93,000
  5xx  (500, 502, 503, 504)                          21,000
  2xx/3xx slower than 2 s                            10,500
  2xx/3xx within 2 s                             12,368,500

since Friday's release (2026-10-23 16:00): 5xx 0.4%, slower than 2 s 1.1%`, "submit-breakdown.txt"),
        p("Giờ thì các ticket có lý. Kể từ release, khoảng 1,5% request nộp bài hoặc thất bại với một 5xx hoặc mất hơn 2 s, tức là lúc client hiện spinner đủ lâu để người học bỏ cuộc. Trên cả 28 ngày thì ít hơn nhiều, và panel lỗi 0,9% bị chi phối bởi các response 4xx không liên quan gì tới sự cố."),
        callout("info", "Đo càng gần người học càng tốt",
            "Metric phía server bỏ sót những request chưa bao giờ tới được server (DNS, TLS, một load balancer đã làm rơi chúng). Với một SLO đầu tiên, histogram của server là nguồn trung thực đơn giản nhất và đó là thứ bài học này dùng. Nếu load balancer hoặc trình duyệt cũng ghi kết cục của request, hãy so chúng với số liệu của server mỗi tháng một lần: một khoảng chênh lớn nghĩa là người dùng đang thất bại ở đâu đó bạn không đo."),

        h2("3. SLI, SLO, error budget: vì sao và khi nào"),
        h3("SLI: tỷ lệ giữa event tốt và event hợp lệ"),
        p("Một SLI là một tỷ lệ: **event tốt / event hợp lệ**, đo trên một cửa sổ. Biểu diễn nó thành một tỷ lệ giữa 0 và 1 khiến nó so sánh được giữa các endpoint và cho phép bạn lập luận về nó theo cùng một cách với độ khả dụng và độ trễ request. Với endpoint nộp bài, team đã thống nhất một SLI kết hợp:"),
        bullets([
            "**Event hợp lệ:** một request `POST /submissions` đã tới được API và đúng định dạng. Các response 4xx do chính request gây ra (400, 401, 403, 413, 422) không phải event hợp lệ: service đã làm đúng việc của nó khi từ chối chúng.",
            "**Event tốt:** một request hợp lệ được trả lời với status dưới 500 **và** trong vòng 2 s (thời lượng phía server). Một 5xx là xấu; một 200 sau 9 s cũng là xấu, vì người học đã bỏ cuộc rồi.",
            "**Bị loại trừ:** synthetic check và bài kiểm thử tải (chúng mang header `x-codedev-synthetic: 1` và bị collector loại bỏ trước khi metric được ghi), và không gì khác. Các sự cố ngừng dịch vụ của chính bạn, các lần deploy và các dependency chậm vẫn được tính: người học đã trải qua chúng.",
        ]),
        p("Vì sao một SLI kết hợp thay vì một SLO về độ khả dụng và một SLO về độ trễ request? Nó đơn giản hơn: một budget, một chính sách cảnh báo, một con số trong buổi review. Những team cần mục tiêu khác nhau cho hai thứ đó (ví dụ 99,9% không phải 5xx nhưng chỉ 99% trong vòng 2 s) thì giữ hai SLO; hãy bắt đầu với một và chỉ tách khi một quyết định cần tới."),
        h3("SLO: một mục tiêu trên một cửa sổ"),
        p("SLO là mục tiêu cho SLI trên một cửa sổ: **99,5% request nộp bài hợp lệ là tốt, trên 28 ngày trượt**. Mỗi phần là một lựa chọn:"),
        bullets([
            "**Mục tiêu** đến từ những gì người học chịu được và những gì nền tảng làm được, không phải từ một mong ước. Bộ chấm bài phụ thuộc vào một sandbox pool và một database mà bản thân chúng không khả dụng 100%; một mục tiêu cao hơn những gì dependency cho bạn sẽ không đạt mỗi tháng. 100% không bao giờ là một mục tiêu: nó không để lại chỗ cho dù chỉ một lần deploy.",
            "**Cửa sổ trượt** (28 ngày gần nhất, tính lại mỗi phút) dịch chuyển mượt mà. Một tháng lịch reset budget vào ngày 1, điều đó mời gọi các release rủi ro vào ngày 2 và hoảng loạn vào ngày 29. 28 ngày chứa đúng bốn lần mỗi thứ trong tuần, nên các kiểu traffic hằng tuần không làm lệch kết quả.",
            "**Ngưỡng độ trễ** (2 s) phải là một biên bucket của histogram. Giữa các biên, backend chỉ có thể nội suy (bài 7), và một SLI đếm \"request tới 2 s\" từ một bucket kết thúc ở 2,5 s là sai một cách lặng lẽ.",
        ]),
        h3("Error budget: thứ SLO cho phép bạn tiêu"),
        p("Error budget là `1 - SLO`: tỷ trọng request hợp lệ được phép xấu trong cửa sổ, ở đây là 0,5%. Tính bằng request, đó là 0,5% số request hợp lệ trong cửa sổ. Tính bằng thời gian ở traffic **trung bình**, đó là 0,5% của 28 ngày:"),
        code("text", `
28 days                = 28 x 24 x 60      = 40,320 minutes
error budget (99.5%)   = 0.005 x 40,320    = 201.6 minutes
                       = 3 h 21 min 36 s of total failure at average traffic

valid requests (28 d)  = 12,493,000 - 93,000 = 12,400,000
error budget           = 0.005 x 12,400,000  = 62,000 bad requests`, "budget.txt"),
        p("Hai dạng này trả lời hai câu hỏi khác nhau. Phút thì dễ nói trong một buổi review. Request là thứ SLI thực sự đếm, nên một lần lỗi lúc 03:00, khi traffic chỉ bằng một phần của đỉnh ban ngày, tiêu ít budget hơn nhiều so với cùng số phút đó lúc 14:00. Khi hai dạng không khớp nhau, số request là sự thật đối với một SLI dựa trên request."),
        h3("Khi nào không nên viết một SLO"),
        bullets([
            "**Khi không ai hành động theo nó.** Một SLO không có hệ quả đã thống nhất (mục 5) chỉ là thêm một dashboard nữa. Hãy viết SLO cho số ít hành trình người dùng quan trọng (nộp code, tải một bài học, đăng nhập), không phải cho mọi endpoint.",
            "**Khi có quá ít traffic để đo.** Với 50 request một ngày, một lần lỗi làm SLI dịch 2%. Hãy dùng cửa sổ dài hơn, traffic giả lập, hoặc gom vài endpoint thành một hành trình (bài 11 quay lại chuyện này cho cảnh báo).",
            "**Cho công việc không người dùng nào chờ.** Một lần dựng lại bảng xếp hạng hằng đêm cần một mục tiêu về độ mới hoặc về việc hoàn thành (\"xong trước 06:00\"), không phải một tỷ lệ request thành công.",
        ]),

        h2("4. Ví dụ chi tiết: SLI từ histogram"),
        p("Với histogram của OpenTelemetry được export sang Prometheus, SLI cần hai recording rule: số request hợp lệ và số request tốt mỗi giây. Tên metric và label bên dưới theo cách chuyển đổi thông thường từ OpenTelemetry sang Prometheus (dấu chấm thành dấu gạch dưới, giây có thêm hậu tố); hãy kiểm tra các tên mà exporter của bạn thực sự tạo ra trước khi sao chép."),
        code("yaml", `
# prometheus/rules/slo-submit.yml
groups:
  - name: slo-submit
    rules:
      # valid: every POST /submissions except the 4xx caused by the request
      - record: slo:submit_valid:rate5m
        expr: |
          sum(rate(http_server_request_duration_seconds_count{
            http_request_method="POST", http_route="/submissions",
            http_response_status_code!~"4.."}[5m]))
      # good: valid, not 5xx, and in the le="2" bucket (answered within 2 s)
      - record: slo:submit_good:rate5m
        expr: |
          sum(rate(http_server_request_duration_seconds_bucket{
            http_request_method="POST", http_route="/submissions",
            http_response_status_code!~"[45]..", le="2"}[5m]))`, "slo-submit.yml"),
        p("Series `le=\"2\"` chỉ tồn tại nếu 2 s là một biên bucket được cấu hình, đó là lý do SLO và các bucket của histogram được quyết định cùng nhau. Nếu truy vấn không trả về gì, hãy sửa các bucket trước; đừng chuyển sang một biên lân cận rồi gọi đó là cùng một SLO."),
        p("Phép tính budget đủ nhỏ để giữ trong code kèm một bài kiểm thử, nên các con số của buổi review đến từ một nơi thay vì từ một bảng tính:"),
        code("typescript", `
type Window = { valid: number; good: number };

function budgetReport(w: Window, slo: number) {
    const allowedBad = (1 - slo) * w.valid;           // the budget, in requests
    const bad = w.valid - w.good;
    return {
        sli: w.good / w.valid,
        allowedBad: Math.round(allowedBad),
        bad,
        spent: Math.round((bad / allowedBad) * 1000) / 10,   // % of the budget used
    };
}

// a window with an easy answer: 1,000,000 valid, 2,000 bad, SLO 99.5%
const r = budgetReport({ valid: 1_000_000, good: 998_000 }, 0.995);
console.assert(r.allowedBad === 5000 && r.spent === 40, "40% of a 5,000-request budget");`, "budget.ts"),

        h2("5. Dùng budget để quyết định release"),
        p("Ý nghĩa của budget là nó biến \"đã đủ đáng tin cậy chưa?\" thành phép tính, và biến \"có nên đưa lên production không?\" thành một quy tắc được thống nhất trước khi ai đó chịu áp lực. Chính sách error budget của CodeDev cho endpoint nộp bài, được trưởng nhóm sản phẩm và team nền tảng ký duyệt:"),
        code("text", `
Error budget policy - POST /submissions (SLO 99.5%, rolling 28 days)
budget left >= 50%   ship as usual (canary 10% for 30 min, then everyone)
budget left 25-50%   ship, but only with a canary of 60 min and the on-call engineer watching
budget left < 25%    feature releases of the grader wait; reliability fixes and rollbacks only
budget exhausted     freeze grader changes until the 28-day SLI is back above 99.5%;
                     the postmortem names the change that spent the budget`, "error-budget-policy.txt"),
        p("Hãy đọc nó theo cả hai chiều. Một budget còn đầy là sự cho phép chấp nhận rủi ro: đưa lên production nhanh hơn, chạy migration database, thử runtime sandbox mới. Một budget đã cạn không phải là hình phạt; nó nói rằng service đã dùng hết mức thiếu tin cậy mà người học chịu được trong tháng này, nên giờ kỹ thuật tiếp theo đáng dành cho độ tin cậy hơn là cho tính năng. Chính sách chỉ có tác dụng vì nó được thống nhất trước sự cố; thương lượng nó giữa lúc có sự cố không bao giờ kết thúc tốt đẹp."),
        callout("tip", "Tiêu budget có chủ đích",
            "Những team không bao giờ tiêu budget thường có một mục tiêu quá lỏng hoặc release quá thận trọng. Nếu endpoint nộp bài kết thúc mỗi tháng với 90% budget còn lại, đó là lý do để đưa lên production thường xuyên hơn, hoặc siết SLO mà người học thực sự cảm nhận."),

        challenge("chal_quiz_otl_411"),

        h2("6. Cách kiểm chứng một SLO"),
        bullets([
            "**Tính lại một giờ bằng tay.** Lấy một giờ access log hoặc trace của `POST /submissions`, đếm request hợp lệ và request tốt theo cùng các quy tắc, rồi so với các recording rule cho giờ đó. Chúng phải khớp nhau trong phạm vi một phần nhỏ của một phần trăm; khoảng chênh lớn hơn nghĩa là có một bộ lọc khác nhau (thường là label route hoặc việc loại trừ 4xx).",
            "**Kiểm tra rằng biên độ trễ tồn tại.** Truy vấn `http_server_request_duration_seconds_bucket{le=\"2\"}` cho route đó. Không có series nghĩa là SLI đang lặng lẽ bằng 0 hoặc được nội suy.",
            "**Cố ý làm hỏng nó trên staging.** Cho bộ chấm bài trả về 503 trong một phút và thêm độ trễ 3 s trong một phút khác: số đếm xấu phải dịch đúng bằng số request đó, và một request bị từ chối bằng 413 không được làm nó dịch.",
            "**Viết unit test cho phép tính.** Hàm budget ở trên chạy dưới `tsc --strict` với các assert trên một cửa sổ mà bạn biết đáp án; slide của buổi review đọc các con số từ nó.",
            "**So với các ticket.** Trong một tháng, những tuần có nhiều ticket hỗ trợ về \"submit\" phải là những tuần SLI sụt xuống. Nếu người học phàn nàn trong khi SLI vẫn hoàn hảo, SLI đang đo sai thứ.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Một SLI lấy từ health check.** `GET /health` chạy qua web server, không qua bộ chấm bài. Cách nhận ra: SLI vẫn ở 100% trong một sự cố có ticket hỗ trợ; cách sửa là một SLI trên các request `POST /submissions` thật.",
            "**Trung bình thay cho ngưỡng.** Độ trễ request trung bình 410 ms che mất 1% request ở 9 s. Cách nhận ra: trung bình hầu như không nhúc nhích trong một sự cố mà người học nhận thấy; thay vào đó hãy đếm các request vượt ngưỡng.",
            "**Tính mọi 4xx là xấu.** Một người học dán một file 3 MB không phải là sự cố ngừng dịch vụ, và các lần thử lại của họ sẽ tiêu budget của bạn. Cách nhận ra: SLI tụt khi một người dùng hoặc một con bot gửi request không hợp lệ; hãy xem bảng tách theo status code. Hãy theo dõi một 4xx do bug của chính bạn gây ra (ví dụ, một thay đổi validate từ chối code hợp lệ) như một sự cố, không phải như nhiễu.",
            "**Một mục tiêu chặt hơn các dependency.** 99,99% đặt trên một sandbox pool chỉ đạt 99,9% sẽ không đạt mỗi tháng. Cách nhận ra: budget cạn ở mọi cửa sổ bất kể team làm gì; hãy đặt mục tiêu từ lịch sử đo được và từ các dependency.",
            "**Loại trừ các sự cố do bạn gây ra.** Các khoảng \"bảo trì theo kế hoạch\" và \"deploy lỗi\" bị lặng lẽ gỡ khỏi SLI khiến nó trông tuyệt vời và vô dụng. Cách nhận ra: danh sách loại trừ dài thêm sau mỗi sự cố; chỉ loại trừ traffic không người học nào gửi (synthetic check, bài kiểm thử tải).",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một SLI là event tốt / event hợp lệ ở nơi người dùng cảm nhận; với endpoint nộp bài, một request là tốt khi nó không phải 5xx và được trả lời trong vòng 2 s, và các 4xx do request gây ra không phải event hợp lệ.",
            "Một SLO là một mục tiêu trên một cửa sổ trượt (99,5% trên 28 ngày), và error budget là 1 - SLO: 0,5% request hợp lệ, hay 201,6 phút lỗi hoàn toàn ở traffic trung bình. Hãy tính budget bằng request, không phải bằng phút.",
            "Budget là một công cụ ra quyết định: một chính sách error budget được thống nhất từ trước nói khi nào release được đưa lên production bình thường, chậm lại hay dừng hẳn, và bài kế tiếp biến chính budget đó thành cảnh báo.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Google SRE Workbook, chương \"Implementing SLOs\" và chương \"Alerting on SLOs\" - sre.google/workbook/alerting-on-slos/",
            "OpenTelemetry semantic conventions cho metric HTTP: http.server.request.duration - opentelemetry.io/docs/specs/semconv/http/http-metrics/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết tài liệu SLO cho một hành trình khác của CodeDev, \"mở một bài học\" (GET /lessons/:id cộng với nội dung Sanity nó cần): SLI với event hợp lệ và event tốt của nó, bạn loại trừ gì và vì sao, mục tiêu và cửa sổ, budget tính bằng request cho traffic tháng trước, và chính sách error budget bạn sẽ đề xuất. Sau đó tính lại một giờ của SLI từ access log và so nó với recording rule của bạn."),
    ],
});
