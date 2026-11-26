// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cảnh báo burn rate nhiều cửa sổ",
    description:
        "Cảnh báo SLO đầu tiên ở CodeDev gọi người trực khi SLI 28 ngày rơi xuống dưới 99,5%, nên một sự cố ngừng dịch vụ 40 phút của bộ chấm bài đã tiêu 39% error budget mà không gọi ai. Bạn sẽ học burn rate (tỷ lệ lỗi chia cho error budget), vì sao một cửa sổ thì hoặc quá chậm hoặc quá nhiễu, và chính sách nhiều cửa sổ, nhiều burn rate từ Google SRE Workbook: gọi người trực ở 14,4x trên 1 giờ được xác nhận bởi 5 phút và ở 6x trên 6 giờ được xác nhận bởi 30 phút, mở ticket ở 1x trên 3 ngày được xác nhận bởi 6 giờ, kèm một số request tối thiểu cho những giờ vắng.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev",
        problem:
            "Thứ Năm 14:00. Một nửa số sandbox worker của bộ chấm bài trên https://api.codedev.test fail health check sau một lần nâng cấp node pool, và 30% request POST /submissions trả về 503 trong 40 phút. Team đã áp dụng SLO nộp bài (99,5% request hợp lệ là tốt trên 28 ngày trượt) hai tuần trước, cùng với cảnh báo đầu tiên của nó: gọi người trực khi SLI 28 ngày tụt xuống dưới 99,5%. Cảnh báo im lặng. Người học báo lỗi trên Discord của cộng đồng lúc 14:20, bộ phận hỗ trợ chuyển tiếp một ảnh chụp màn hình lúc 14:31, và kỹ sư trực rollback node pool lúc 14:38. Panel error budget cho thấy còn 56% lúc 13:59 và 17% lúc 14:41.",
    },

    content: [
        h2("1. Sự cố: một cảnh báo SLO chờ đến cuối tháng"),
        p("Rule cảnh báo trông hợp lý khi review. Nó cảnh báo trên chính SLO, nên nó không bao giờ có thể kích hoạt vì thứ gì đó người học không cảm nhận:"),
        code("yaml", `
# prometheus/rules/slo-submit-alerts.yml (first version)
- alert: SubmitSLOViolated
  expr: slo:submit_sli:ratio_rate28d < 0.995
  labels:
    severity: page`, "slo-submit-alerts.yml"),
        p("Và đây là những gì sự cố ngừng dịch vụ hôm thứ Năm đã làm với các con số nó theo dõi:"),
        code("text", `
time    submit req/min   bad req/min   28-day SLI   budget left
13:59   2,000            2             99.780%      56%
14:10   2,000            600           99.732%      46%
14:20   2,000            600           99.683%      37%
14:30   2,000            600           99.635%      27%
14:41   2,000            2             99.586%      17%
alert SubmitSLOViolated: never fired (threshold 99.500%)`, "thursday-1400.txt"),
        p("Bốn mươi phút, 24.000 bài nộp thất bại, 39% budget 28 ngày biến mất, và SLI dịch chưa tới hai phần mười của một phần trăm. Một giá trị trung bình 28 ngày là thứ đúng để báo cáo và là thứ sai để cảnh báo: đến lúc nó vượt vạch, budget đã cạn rồi, và nó nằm bên kia vạch nhiều tuần sau khi vấn đề được sửa."),
        p("Thiết kế ngược lại, gọi người trực khi tỷ lệ lỗi của phút vừa qua cao, phản ứng trong vòng một phút nhưng không phân biệt được một nhiễu thoáng qua dài một phút với một sự cố ngừng dịch vụ. Bài 12 nói về việc điều đó gây ra gì cho một lịch trực on-call. Bài học này xây cảnh báo nằm ở giữa."),

        h2("2. Tái hiện: cùng một sự cố qua các cửa sổ khác nhau"),
        p("Hãy lấy sự cố đó và tính tỷ lệ lỗi trên các cửa sổ có độ dài khác nhau, cho phút kết thúc lúc 14:15 (15 phút sau khi sự cố bắt đầu, sự cố kéo dài từ 14:00 đến 14:40) và cho phút kết thúc lúc 14:45 (5 phút sau khi phục hồi). Traffic đều đặn ở 2.000 request mỗi phút và tỷ lệ lỗi nền là 0,1%:"),
        code("text", `
window   at 14:15 (outage running)          at 14:45 (outage over)
1 min    600 / 2,000      = 30.0%           2 / 2,000        = 0.1%
5 min    3,000 / 10,000   = 30.0%           10 / 10,000      = 0.1%
1 h      9,090 / 120,000  = 7.6%            24,040 / 120,000 = 20.0%
28 d     99.71% good                        99.59% good`, "windows.txt"),
        callout("info", "Cách đọc bảng này",
            "Các con số chính xác ít quan trọng hơn quy luật. Các cửa sổ ngắn thấy sự cố bắt đầu trong vòng một phút và thấy nó kết thúc trong vòng vài phút. Cửa sổ 1 giờ thấy nó bắt đầu chậm hơn, tiếp tục báo về nó suốt một giờ sau khi nó kết thúc, và là cửa sổ mà trong đó 24.000 lần lỗi thực sự trông giống một vấn đề. Cửa sổ 28 ngày hầu như không nhúc nhích."),
        p("Mỗi cửa sổ trả lời một câu hỏi khác nhau. Cửa sổ dài trả lời **\"đã tiêu đủ budget để đáng quan tâm chưa?\"**; cửa sổ ngắn trả lời **\"nó có còn đang xảy ra không?\"**. Một lần gọi người trực tốt cần câu trả lời có cho cả hai."),

        h2("3. Burn rate: bạn tiêu budget nhanh cỡ nào"),
        p("SRE Workbook biểu diễn cả hai câu trả lời bằng một đơn vị, **burn rate**: service tiêu error budget của nó nhanh cỡ nào so với tốc độ sẽ tiêu vừa đúng toàn bộ budget vào cuối cửa sổ SLO."),
        code("text", `
burn rate = error ratio in the window / (1 - SLO)

SLO 99.5% -> error budget 0.5%
error ratio 0.5%  -> burn rate 1     the budget lasts exactly 28 days
error ratio 1.0%  -> burn rate 2     the budget is gone in 14 days
error ratio 30%   -> burn rate 60    the budget is gone in 28 d / 60 = 11.2 hours

budget spent in a window = burn rate x window / SLO period   (at average traffic)
1 h at burn rate 14.4 = 14.4 x 1 h / 672 h = 2.1% of a 28-day budget`, "burn-rate.txt"),
        p("Burn rate khiến một ngưỡng cảnh báo có ý nghĩa. \"Gọi người trực khi tỷ lệ lỗi trên 1 giờ vượt 7,2%\" là một con số tùy tiện; \"gọi người trực khi giờ vừa qua tiêu budget nhanh gấp 14,4 lần mức cho phép\", vốn là cùng một rule với SLO 99,5%, nói rõ vì sao nó quan trọng và vẫn đúng nếu SLO thay đổi."),
        h3("Chính sách từ SRE Workbook"),
        p("Điểm khởi đầu mà Workbook khuyến nghị dùng ba cặp cửa sổ. Các tỷ lệ phần trăm của nó là cho một SLO 30 ngày (720 giờ): 14,4x trong 1 giờ tiêu 2% budget, 6x trong 6 giờ tiêu 5%, 1x trong 3 ngày tiêu 10%. CodeDev giữ cùng các hệ số và cửa sổ đó với SLO 28 ngày của mình, điều đó làm mỗi rule nhạy hơn một chút:"),
        code("text", `
rule      severity  burn rate  long window  short window  error ratio (99.5%)  budget spent (28 d)
burn-1h   page      14.4       1 h          5 min         7.2%                 2.1%
burn-6h   page      6          6 h          30 min        3.0%                 5.4%
burn-3d   ticket    1          3 days       6 h           0.5%                 10.7%

fires when: burn rate(long window) > factor AND burn rate(short window) > factor`, "burn-rate-policy.txt"),
        bullets([
            "**Nhiều burn rate** phủ các kiểu lỗi khác nhau. burn-1h bắt các sự cố ngừng dịch vụ thật nhanh; burn-6h bắt một lỗi một phần nghiêm trọng mà cửa sổ 1 giờ chưa cho thấy; burn-3d bắt một rò rỉ chậm, như một release làm 0,8% bài nộp thất bại mãi mãi, thứ mà không rule nhanh nào từng thấy.",
            "**Mức độ nghiêm trọng đi theo mức độ khẩn cấp.** Ở 14,4x, toàn bộ budget biến mất trong chưa đầy hai ngày: hãy đánh thức ai đó. Ở 1x, nó biến mất vào cuối cửa sổ: một ticket mà team xử lý trong giờ làm việc là đủ.",
            "**Cửa sổ ngắn bằng 1/12 cửa sổ dài** trong các ví dụ của Workbook. Nó hầu như không làm chậm việc phát hiện, vì trong một sự cố thật, tỷ lệ của cửa sổ ngắn ít nhất cũng cao bằng của cửa sổ dài, và nó khiến cảnh báo tắt trong vòng vài phút sau khi phục hồi thay vì một giờ sau.",
        ]),
        h3("Thời gian phát hiện và thời gian reset"),
        p("Với một tỷ lệ lỗi `e` bắt đầu đột ngột, cửa sổ dài vượt ngưỡng của nó sau khoảng `factor x (1 - SLO) / e x long window`. Với sự cố 30% hôm thứ Năm: 14,4 x 0,005 / 0,3 x 60 phút = 14,4 phút, nên burn-1h lẽ ra đã gọi người trực vào khoảng 14:14, trước tin nhắn Discord đầu tiên. Một sự cố ngừng dịch vụ hoàn toàn (100%) gọi người trực sau khoảng 4,3 phút; một tỷ lệ lỗi dưới 7,2% thì không bao giờ kích hoạt burn-1h và được để lại cho các rule chậm hơn, đúng là sự đánh đổi mà chính sách chấp nhận."),
        p("Thời gian reset là nửa còn lại. Với cửa sổ xác nhận 5 phút, lần gọi người trực tắt khoảng 5 phút sau khi phục hồi. Không có nó, cửa sổ 1 giờ giữ cảnh báo kích hoạt tới một giờ sau lần rollback, kỹ sư trực không biết được bản sửa có hiệu quả không, và một sự cố thứ hai trong giờ đó là vô hình."),
        h3("Traffic thấp: khi một tỷ lệ không còn ý nghĩa gì"),
        p("Lúc 03:00 endpoint nộp bài thấy khoảng 15 request một phút. Hai lần lỗi trong năm phút là một tỷ lệ lỗi 2,7% và một burn rate trên 5 từ hai request, có thể đến từ script hỏng của một người học. Workbook bàn về các cách khắc phục như sinh traffic giả lập và gộp các service nhỏ vào một SLO; một cách phổ biến khác là đòi một số event tối thiểu trước khi một cảnh báo được kích hoạt. CodeDev dùng cách đó: **một rule chỉ kích hoạt khi cả hai cửa sổ của nó chứa ít nhất 100 request**. Ban đêm cửa sổ 5 phút rơi xuống dưới mức đó, nên burn-1h không thể gọi người trực vì một nhúm request, trong khi burn-6h, với cửa sổ ngắn 30 phút, vẫn thấy một sự cố ngừng dịch vụ thật vào ban đêm."),
        callout("warning", "Khi nào không dùng cảnh báo burn rate",
            "Chúng cần một SLO mà mọi người đã thống nhất (bài 10) và đủ traffic để một tỷ lệ có ý nghĩa. Với một batch job, thay vào đó hãy cảnh báo trên điều nó hứa (\"bảng xếp hạng được dựng lại trước 06:00\"). Với một endpoint có vài request mỗi giờ, hãy dùng probe giả lập hoặc gộp nó vào một hành trình lớn hơn trước khi cảnh báo trên tỷ lệ của nó."),

        challenge("chal_quiz_otl_421"),

        h2("4. Ví dụ chi tiết: các rule trong Prometheus"),
        p("Dựa trên các recording rule ở bài 10, hãy định nghĩa tỷ lệ lỗi trên mỗi cửa sổ mà chính sách dùng, rồi một cảnh báo cho mỗi rule. Các cửa sổ là 5m, 30m, 1h, 6h và 3d; ở đây chỉ viết đầy đủ bản 1h:"),
        code("yaml", `
# prometheus/rules/slo-submit-alerts.yml
groups:
  - name: slo-submit-burn
    rules:
      - record: slo:submit_error_ratio:rate1h
        expr: |
          1 - (
            sum(rate(http_server_request_duration_seconds_bucket{
              http_request_method="POST", http_route="/submissions",
              http_response_status_code!~"[45]..", le="2"}[1h]))
            /
            sum(rate(http_server_request_duration_seconds_count{
              http_request_method="POST", http_route="/submissions",
              http_response_status_code!~"4.."}[1h]))
          )
      # ... the same for 5m, 30m, 6h and 3d

      - alert: SubmitBurnRate1h
        expr: |
          slo:submit_error_ratio:rate1h > (14.4 * 0.005)
          and slo:submit_error_ratio:rate5m > (14.4 * 0.005)
          and on() sum(increase(http_server_request_duration_seconds_count{
                http_request_method="POST", http_route="/submissions",
                http_response_status_code!~"4.."}[5m])) >= 100
        labels:
          severity: page
        annotations:
          summary: "POST /submissions is spending its 28-day error budget more than 14.4x too fast"
          runbook: "https://app.codedev.test/runbooks/submit-slo"`, "slo-submit-alerts.yml"),
        bullets([
            "**Không có mệnh đề `for:`.** Cửa sổ ngắn đã xác nhận rằng vấn đề là thật và đang diễn ra; thêm `for: 5m` lên trên chỉ làm lần gọi người trực chậm đi.",
            "**Phép kiểm tra traffic tối thiểu dùng cửa sổ ngắn**: nó là cửa sổ nhỏ hơn trong hai cái, nên khi nó có 100 request thì cửa sổ dài có ít nhất chừng đó.",
            "**Cửa sổ dài thì đắt.** Một `rate(...[3d])` trên các bucket histogram thô đọc ba ngày sample ở mỗi lần đánh giá. Các team thường giữ tỷ lệ 3 ngày trong recording rule riêng được đánh giá thưa hơn, hoặc tính nó từ các counter đã tổng hợp trước; dù bạn chọn gì, hãy kiểm thử rằng nó cho cùng tỷ lệ với truy vấn trực tiếp trên một tuần trong quá khứ.",
            "**Link runbook là một phần của cảnh báo.** Một lần gọi người trực lúc 03:00 phải nói cái gì đang cháy, nhanh cỡ nào, và kiểm tra gì trước tiên.",
        ]),
        p("Trước khi tin các rule, hãy phát lại chúng. Với số đếm request tốt và xấu theo từng phút của các tuần trước, bạn tính được chính xác khi nào mỗi rule lẽ ra đã kích hoạt và tắt, rồi so điều đó với những gì bạn biết đã xảy ra. Một helper ngắn giúp kiểm tra dễ dàng các con số trong bảng chính sách:"),
        code("typescript", `
const SLO = 0.995;

// minutes until a sudden error ratio e makes the long window cross factor x budget
function detectionMinutes(e: number, factor: number, longMinutes: number): number | null {
    const threshold = factor * (1 - SLO);
    return e > threshold ? (threshold / e) * longMinutes : null;   // null: this rule never fires
}

console.log(detectionMinutes(0.30, 14.4, 60));   // ~14.4 - Thursday's outage, burn-1h
console.log(detectionMinutes(1.00, 14.4, 60));   // ~4.3  - total outage
console.log(detectionMinutes(0.05, 14.4, 60));   // null  - left to burn-6h
console.log(detectionMinutes(0.05, 6, 360));     // ~216  - burn-6h, after 3.6 hours`, "detection.ts"),
        p("Giờ hãy xây chính công cụ phát lại: đó là công cụ bạn sẽ dùng ở bài kế tiếp để chứng minh rằng một chính sách cảnh báo mới lẽ ra đã hành xử tốt hơn chính sách cũ trên các tuần traffic thật."),

        challenge("chal_coding_otl_422"),

        h2("5. Cách kiểm chứng cảnh báo burn rate"),
        bullets([
            "**Phát lại các tuần đã ghi.** Chạy chính sách trên số đếm theo từng phút của vài tuần gần nhất và liệt kê mọi lần gọi người trực và mọi ticket nó lẽ ra đã gửi. Mỗi lần gọi phải khớp với một thời điểm mà ai đó đồng ý là đáng bị đánh thức; mọi sự cố đã biết đều phải xuất hiện.",
            "**Kiểm tra bảng thời gian phát hiện.** Với một sự cố ngừng dịch vụ 100%, một sự cố 30% và một lỗi một phần 5%, hãy tính khi nào mỗi rule phải kích hoạt (như trên) và xác nhận lần phát lại khớp trong phạm vi một hai phút.",
            "**Tiêm một lỗi trên staging.** Cho bộ chấm bài trả về 503 với một tỷ trọng request cố định cùng traffic giả lập trên mức tối thiểu, và quan sát cảnh báo kích hoạt, rồi tắt trong khoảng một cửa sổ ngắn sau khi bạn dừng.",
            "**Kiểm thử chính các rule.** `promtool test rules` đánh giá các rule cảnh báo của Prometheus trên các series giả lập bạn viết trong một file kiểm thử, nên một lỗi gõ trong một label hay một hệ số sẽ thất bại trong CI thay vì lúc 03:00.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Cảnh báo trên chính cửa sổ SLO.** SLI 28 ngày tụt xuống dưới 99,5% nghĩa là budget đã hết rồi. Cách nhận ra: cảnh báo kích hoạt nhiều ngày sau sự cố, hoặc không bao giờ.",
            "**Bỏ cửa sổ ngắn.** Cảnh báo tiếp tục kích hoạt tới một giờ sau khi phục hồi. Cách nhận ra: các cảnh báo tắt rất lâu sau lần rollback, và các kỹ sư trực thôi tin vào thông báo cảnh báo đã tắt.",
            "**Nhầm burn rate với phần trăm lỗi.** \"14,4\" không phải \"14,4% lỗi\"; với SLO 99,5%, ngưỡng của burn-1h là 7,2%. Cách nhận ra: một ngưỡng viết là `> 0.144` trong rule.",
            "**Gọi người trực theo rule chậm nhất.** Một burn 1x trên 3 ngày là một ticket, không phải một lần gọi lúc 03:00. Cách nhận ra: những lần gọi mà không ai hành động được gì trước buổi sáng.",
            "**Không có traffic tối thiểu.** Cách nhận ra: những lần gọi ban đêm mà annotation của cảnh báo cho thấy một tỷ lệ cao và tổng cộng vài chục request.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Burn rate = tỷ lệ lỗi / (1 - SLO): 1 tiêu vừa đúng budget trên cửa sổ SLO; một ngưỡng cảnh báo viết dưới dạng burn rate nói budget đang đi nhanh cỡ nào và vẫn dùng được khi SLO thay đổi.",
            "Chỉ kích hoạt khi một cửa sổ dài (đã tiêu đủ budget) và một cửa sổ ngắn (vẫn đang xảy ra) cùng vượt hệ số: 14,4x trên 1 giờ cùng 5 phút và 6x trên 6 giờ cùng 30 phút thì gọi người trực, 1x trên 3 ngày cùng 6 giờ thì mở một ticket.",
            "Đòi một số request tối thiểu trong các cửa sổ để những giờ vắng không thể gọi người trực, và phát lại các tuần đã ghi trước khi tin một chính sách.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Google SRE Workbook, chương \"Alerting on SLOs\": burn rate, nhiều cửa sổ và nhiều burn rate, service có traffic thấp - sre.google/workbook/alerting-on-slos/",
            "Tài liệu Prometheus: alerting rules và unit testing rules với promtool",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết cùng ba rule đó cho một SLO thứ hai của CodeDev, \"mở một bài học\" ở 99,9% trên 28 ngày: các ngưỡng tỷ lệ lỗi, lượng budget mỗi rule tiêu trước khi kích hoạt, và thời gian phát hiện cho một lỗi 2% và một lỗi 20%. Sau đó viết một bài kiểm thử promtool đưa vào một sự cố ngừng dịch vụ 30 phút ở 25% lỗi và kiểm tra rằng SubmitBurnRate1h kích hoạt rồi tắt."),
    ],
});
