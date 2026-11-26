// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tính percentile đúng cách: p50, p95 & p99 từ mẫu",
    description:
        "Báo cáo kiểm thử tải hằng tuần đánh dấu bảng xếp hạng màu xanh với giá trị trung bình 264 ms so với mục tiêu 300 ms, trong khi người học phải chờ một đến hai giây ở cứ mười lần tải trang thì một lần. Bạn sẽ học vì sao một giá trị trung bình có thể không mô tả request nào cả, cách tính percentile nearest-rank từ mẫu thô, vì sao các công cụ cho kết quả khác nhau trên cùng dữ liệu, vì sao không thể lấy trung bình của các percentile, một p99 cần bao nhiêu mẫu, và phải làm gì với các mẫu thất bại và không hợp lệ.",

    scenario: {
        role: "Kỹ sư QA phụ trách báo cáo kiểm thử tải hằng tuần, nền tảng học CodeDev",
        problem:
            "Mỗi thứ Hai, bài kiểm thử tải của CodeDev API tạo ra một báo cáo dài một trang. Tuần này nó ghi GET /api/leaderboard: trung bình 264 ms, mục tiêu p95 300 ms, PASS. Bộ phận hỗ trợ lại kể một câu chuyện khác: trong cuộc thi tối Chủ nhật, người học báo rằng bảng xếp hạng \"quay một hai giây\" ở khoảng một trong mười lần tải trang. Không ai thay đổi code. Báo cáo và người học không thể cùng đúng, và trình tạo tải đã giữ lại mọi mẫu thô của lần chạy.",
    },

    content: [
        h2("1. Sự cố: một báo cáo xanh và một bảng xếp hạng chậm"),
        p("Đây là phần quan trọng của báo cáo:"),
        code("text", `
Weekly load test - week 43 - steady state 20 min, staging, 1x exam-day profile
endpoint                 requests   avg      target         result
GET /api/leaderboard     612,400    264 ms   p95 <= 300 ms  PASS
POST /api/submissions    408,200    412 ms   p95 <= 2 s     PASS`, "load-test-report-week-43.txt"),
        p("Hãy nhìn hai cột cạnh nhau: mục tiêu là một **p95**, giá trị đo được là một **giá trị trung bình**. Báo cáo so sánh hai đại lượng thống kê khác nhau và gọi kết quả là đạt. Chỉ riêng điều đó đã là lý do để không tin nó. Để thấy nó sai lệch đến đâu, hãy quay lại các mẫu thô."),

        h2("2. Đọc các mẫu thô"),
        p("Đây là 20 request bảng xếp hạng liên tiếp ở giữa lần chạy, sắp xếp theo thời lượng. Hai mươi mẫu là quá ít để làm báo cáo (mục 4 giải thích vì sao), nhưng đủ để thấy hình dạng:"),
        code("text", `
GET /api/leaderboard - 20 consecutive successful requests, sorted (ms)
  38   41   44   47   49   52   55   58   61   63
  66   70   74   79   85   91   98 1180 1420 1610

    0-100 ms   #################   17
  100-1000 ms                       0
 1000-2000 ms  ###                  3

mean = 5,281 / 20 = 264.05 ms`, "raw samples"),
        p("Trung bình cộng là 264 ms, và **không request nào mất thời gian gần với 264 ms cả**. Mười bảy request mất dưới 100 ms; ba request mất hơn một giây; ở giữa không có gì. Độ trễ ở đây **có hai đỉnh** (bimodal): hai nhóm cách nhau một khoảng trống. Trong trường hợp này, nguyên nhân dễ tìm ngay khi có người chịu nhìn: bảng xếp hạng được cache 30 giây, và một request đến sau khi entry hết hạn sẽ dựng lại bảng xếp hạng từ bảng submissions, mất hơn một giây. Trong cuộc thi, chuyện đó xảy ra ở khoảng một trong mười lần tải trang."),
        p("Giá trị trung bình đã trộn một trải nghiệm 60 ms và một trải nghiệm 1,4 s thành con số 264 ms mà không ai trải qua. Nằm dưới vạch 300 ms, nó trông như đạt; với một trong mười người học, đó là 1 đến 2 giây chờ đợi."),

        h2("3. Percentile: câu trả lời về các request"),
        p("Một percentile trả lời một câu hỏi bạn có thể nói với người học: \"95% số lần tải bảng xếp hạng mất nhiều nhất X ms.\" Khóa học này dùng một định nghĩa ở mọi nơi, phương pháp **nearest-rank** (hạng gần nhất), vì mọi giá trị nó trả về đều là một mẫu có thật:"),
        numbered([
            "Lấy các mẫu thành công của **một** endpoint và sắp xếp chúng theo thứ tự tăng dần. Gọi số lượng là n.",
            "Với một percentile p nằm giữa 0 (không tính 0) và 100, tính hạng: `rank = ceil(p / 100 * n)`.",
            "Percentile là mẫu ở hạng đó, đếm từ 1: `sorted_ms[rank - 1]`. Không có mẫu thì không có percentile: báo cáo null, không phải 0.",
        ]),
        code("text", `
n = 20
p50: rank = ceil(0.50 * 20) = 10  ->  63 ms
p95: rank = ceil(0.95 * 20) = 19  ->  1,420 ms
p99: rank = ceil(0.99 * 20) = ceil(19.8) = 20  ->  1,610 ms
mean: 264 ms`, "the 20 samples"),
        p("Giờ báo cáo đọc lên rất khác: người học trung vị chờ 63 ms, tức là xuất sắc, còn p95 là 1.420 ms, gần gấp năm lần mục tiêu. Trung bình cộng nằm giữa hai nhóm và không nói gì về nhóm nào cả."),
        p("Hãy đọc một percentile nearest-rank như hai lời hứa: ít nhất p% request mất chừng đó thời gian **hoặc ít hơn**, và ít nhất (100 - p)% mất chừng đó thời gian **hoặc nhiều hơn**. Làm tròn hạng **lên** là điều giữ lời hứa thứ nhất: với 10 mẫu, ceil(9,5) = 10, vì 9 request mới chỉ là 90%."),
        h3("Vì sao không dùng giá trị trung bình, và khi nào giá trị trung bình là đúng"),
        bullets([
            "**Một request chậm làm trung bình cộng dịch chuyển; nó hầu như không làm trung vị dịch chuyển.** Làm request chậm nhất chậm hơn 10 lần thì trung bình cộng của 20 mẫu nhảy thêm hàng trăm mili giây, trong khi p50 không đổi chút nào.",
            "**Độ trễ có phân phối lệch.** Nó không thể xuống dưới thời gian phục vụ, nhưng có thể cao hơn gấp nhiều lần: hàng đợi, các lần thử lại, cache miss, garbage collection. Trong dữ liệu lệch, trung bình cộng bị kéo về phía đuôi và không mô tả được cả request điển hình lẫn các request chậm.",
            "**Nhưng trung bình cộng đúng cho các tổng.** Các server đã làm bao nhiêu việc? Độ trễ trung bình x số request. Trung bình có bao nhiêu request đang bay (in flight)? Thông lượng x độ trễ trung bình (Little's Law, bài 1.1 và 4.2). Các phép tính năng lực xử lý dùng trung bình cộng. Trải nghiệm người dùng và SLO dùng percentile. Hãy báo cáo cả hai, có ghi nhãn, và đừng bao giờ so sánh cái này với một mục tiêu đặt ra cho cái kia.",
        ]),

        h2("4. Cùng mẫu, p95 khác nhau"),
        p("Không phải công cụ nào cũng tính percentile theo cách của khóa học này. Nhiều công cụ nội suy giữa hai mẫu kề nhau, và có nhiều quy tắc nội suy. Thư viện chuẩn của Python cho thấy vấn đề trên cùng 20 mẫu đó:"),
        code("python", `
import math
import statistics

samples = [38, 41, 44, 47, 49, 52, 55, 58, 61, 63,
           66, 70, 74, 79, 85, 91, 98, 1180, 1420, 1610]


def nearest_rank(sorted_ms, p):
    if not sorted_ms:
        return None
    return sorted_ms[math.ceil(p / 100 * len(sorted_ms)) - 1]


exclusive = statistics.quantiles(samples, n=100)                       # the default method
inclusive = statistics.quantiles(samples, n=100, method="inclusive")
print("p95 nearest-rank:", nearest_rank(samples, 95))
print("p95 exclusive:   ", exclusive[94])
print("p95 inclusive:   ", inclusive[94])
print("p99 exclusive:   ", exclusive[98], " max:", max(samples))`, "percentile_methods.py"),
        code("text", `
p95 nearest-rank: 1420
p95 exclusive:    1600.5
p95 inclusive:    1429.5
p99 exclusive:    1760.1  max: 1610`, "output"),
        p("Ba giá trị \"p95\" cho cùng dữ liệu, và một p99 exclusive **cao hơn cả request chậm nhất**: phương pháp này ngoại suy vượt ra ngoài dữ liệu khi có quá ít mẫu. Không phương pháp nào trong số này sai; chúng trả lời những câu hỏi hơi khác nhau. Cái sai là so sánh một con số từ phương pháp này với một con số từ phương pháp khác, hoặc với một mục tiêu được đặt bằng một phương pháp thứ ba. `histogram_quantile` của Prometheus thêm một lớp nữa: nó nội suy bên trong các bucket của histogram, nên câu trả lời của nó còn phụ thuộc vào ranh giới các bucket (xem khóa học về observability)."),
        callout("info", "Hãy nói con số được tính thế nào",
            "Bên cạnh mỗi percentile trong báo cáo, hãy ghi phương pháp (nearest-rank trên mẫu thô, một histogram với các bucket cho trước, bản tóm tắt có sẵn của công cụ tạo tải) và số mẫu. Các công cụ tạo tải tính bản tóm tắt theo cách riêng và một số chỉ giữ một xấp xỉ của phân phối, nên hãy kiểm tra tài liệu hiện hành của công cụ trước khi so sánh p95 của nó với p95 của bạn."),
        h3("Một p99 cần bao nhiêu mẫu?"),
        p("Với ít hơn 100 mẫu, p99 chính là giá trị lớn nhất: một request xui xẻo quyết định nó. Percentile chỉ ổn định khi có đủ mẫu nằm **phía trên** nó. Một quy tắc kinh nghiệm phổ biến là có ít nhất khoảng 10 mẫu trong phần đuôi bạn báo cáo: khoảng 200 mẫu cho một p95 và 1.000 mẫu cho một p99. Lần chạy bảng xếp hạng có 612.400 mẫu, nên các percentile của nó vững chắc; một smoke test 50 request chỉ cho bạn một trung vị và không gì hơn."),

        h2("5. Gộp mẫu, đừng bao giờ lấy trung bình các percentile"),
        p("Các bài kiểm thử tải thường bị chia nhỏ: theo từng máy tạo tải, theo từng phút, theo từng instance của API. Rất dễ bị cám dỗ tính một p95 cho mỗi phần rồi lấy trung bình. Con số đó không phải là p95 của bất cứ thứ gì:"),
        code("text", `
instance   requests   p95
api-1        9,000    210 ms
api-2        1,000    2,900 ms
average of the two p95s  ->  1,555 ms   (not a percentile of the 10,000 requests)`, "two instances"),
        p("p95 thật của cả 10.000 request cần hạng 9.500 của tất cả các mẫu gộp lại. Với 9.000 request nhanh trên api-1, nó có thể thấp hơn nhiều so với 1.555 ms, hoặc gần 2.900 ms nếu nhiều request của api-1 cũng chậm: hai bản tóm tắt không thể cho bạn biết trường hợp nào. Hãy giữ các mẫu thô (hoặc một histogram bạn có thể gộp theo từng bucket) và tính percentile một lần, trên tất cả."),
        p("Chiều ngược lại cũng vậy: **đừng** gộp những thứ nên tách riêng. Bảng xếp hạng (một thao tác đọc với mục tiêu 300 ms) và endpoint nộp bài (một thao tác ghi với mục tiêu 2 s) có phân phối khác nhau và mục tiêu khác nhau. Một percentile trên cả hai không mô tả cái nào cả. Hãy nhóm theo endpoint trước."),

        challenge("chal_quiz_qpr_121"),

        h2("6. Mẫu thất bại và mẫu không hợp lệ"),
        p("Mẫu thô thì lộn xộn, và cách bạn xử lý những mẫu lộn xộn làm thay đổi câu trả lời:"),
        bullets([
            "**Thất bại nhanh.** Một `503` trả về sau 3 ms không phải là một request nhanh; nó là một request bị từ chối. Trộn vào các độ trễ, một lần chạy từ chối một phần ba tải trông còn nhanh hơn một lần chạy khỏe mạnh (bài 1.1). Hãy để các request thất bại ngoài phân phối độ trễ và báo cáo số lượng của chúng bên cạnh.",
            "**Timeout.** Khi không có response nào đến, trình tạo tải ghi status là 0 và thời lượng bằng timeout của nó, chẳng hạn 10.000 ms. Con số đó không phải độ trễ của request, chỉ là cận dưới của nó. Hãy đếm nó là một thất bại, không phải một mẫu ở mức 10 s. Nếu nhiều request bị timeout thì percentile của các request thành công không còn là câu chuyện chính nữa: số thất bại mới là câu chuyện.",
            "**Bản ghi không hợp lệ.** Một thời lượng âm (đồng hồ hệ thống bị chỉnh trong lúc chạy: trình tạo tải nên đo bằng đồng hồ monotonic), một field bị thiếu, một thời lượng ghi dưới dạng chuỗi. Hãy bỏ qua chúng, nhưng đếm chúng: một lần chạy có nhiều bản ghi không hợp lệ là một phép đo hỏng, và báo cáo phải nói ra điều đó.",
        ]),
        p("Quy tắc đằng sau cả ba: **đừng bao giờ lặng lẽ bỏ dữ liệu**. Mỗi mẫu rơi vào đúng một chỗ: trong các độ trễ, trong các thất bại hoặc trong số bản ghi không hợp lệ, và báo cáo hiển thị cả ba."),
        p("Đã đến lúc dựng bản báo cáo mà bảng xếp hạng xứng đáng có. Bạn nhận các mẫu thô của một lần chạy, nhiều endpoint trộn lẫn, có thất bại và vài bản ghi hỏng, và bạn tạo ra p50, p95 và p99 theo từng endpoint, kèm trung bình cộng bên cạnh để khoảng cách vẫn lộ rõ:"),
        challenge("chal_coding_qpr_122"),

        h2("7. Cách kiểm chứng một báo cáo percentile"),
        bullets([
            "**Tính lại từ dữ liệu thô đã xuất.** Lấy output theo từng request của công cụ tạo tải (k6 ghi nó bằng output JSON hoặc CSV; Locust và wrk2 báo cáo số liệu tổng hợp, nên hãy thu mẫu thô bằng một request hook hoặc từ access log; kiểm tra tài liệu của phiên bản bạn dùng) và tự tính các percentile. Chênh lệch lớn nghĩa là khác phương pháp, khác cách lọc, hoặc khác window.",
            "**Những phép kiểm tra hợp lý phải luôn đúng.** p50 <= p95 <= p99 <= max, và với nearest-rank thì mọi percentile là một giá trị có xuất hiện trong các mẫu. Một p99 cao hơn giá trị lớn nhất nghĩa là một phương pháp ngoại suy.",
            "**So sánh trung bình cộng với trung vị.** Trung bình cộng cao hơn p50 nhiều nghĩa là một phân phối lệch hoặc hai đỉnh. Hãy vẽ histogram trước khi giải thích bất cứ điều gì: hai cái bướu thường nghĩa là hai đường code (cache hit và miss, nóng và nguội, một instance khỏe và một instance ốm).",
            "**Kiểm tra các số đếm.** count + failed + invalid phải bằng số bản ghi. Ghi số mẫu bên cạnh mỗi percentile để người đọc phân biệt được một p99 từ 50 request với một p99 từ 600.000 request.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**So sánh một giá trị trung bình với một mục tiêu percentile.** Báo cáo tuần 43 đã làm đúng như vậy. Cách nhận ra: đại lượng thống kê ở cột kết quả khác với đại lượng ở cột mục tiêu.",
            "**Lấy trung bình các percentile.** Giữa các instance, các trình tạo tải hoặc các phút. Cách nhận ra: một truy vấn dashboard kiểu `avg(p95_ms)`, hoặc một \"p95\" bằng trung bình cộng của các giá trị p95 khác.",
            "**Làm tròn hạng xuống.** `int(0.95 * n)` dùng không cẩn thận sẽ rơi thấp hơn một hạng khi 0,95 x n không phải số nguyên. Cách nhận ra: với 10 mẫu, một p95 không phải là giá trị lớn nhất.",
            "**Báo cáo p99 từ quá ít mẫu.** Cách nhận ra: p99 bằng giá trị lớn nhất, hoặc nó nhảy gấp đôi giữa hai lần chạy giống hệt nhau.",
            "**Trộn các endpoint hoặc các status.** Một percentile trên cả thao tác đọc lẫn thao tác ghi, hoặc trên cả request thành công lẫn các 503 nhanh. Cách nhận ra: báo cáo có ít hàng hơn số endpoint có mục tiêu của hệ thống, hoặc không có số thất bại.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Độ trễ có phân phối lệch và thường có hai đỉnh, nên trung bình cộng của nó có thể không mô tả request thật nào. Hãy báo cáo p50, p95 và p99 theo từng endpoint, kèm số mẫu và số thất bại, và giữ trung bình cộng cho các phép tính năng lực xử lý.",
            "Nearest-rank: sắp xếp, rank = ceil(p / 100 * n), lấy sorted_ms[rank - 1]. Hãy ghi rõ phương pháp; các công cụ khác nội suy và cho giá trị khác trên cùng dữ liệu.",
            "Gộp các mẫu thô hoặc các histogram trước khi tính percentile; đừng bao giờ lấy trung bình các percentile. Để các thất bại và bản ghi không hợp lệ ngoài các độ trễ, nhưng luôn đếm chúng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Python: statistics.quantiles (các phương pháp \"exclusive\" và \"inclusive\") - docs.python.org/3/library/statistics.html",
            "Tài liệu Grafana k6: trend metrics và end-of-test summary - grafana.com/docs/k6/latest/",
            "wrk2 README: vì sao độ trễ nên được ghi theo từng request và báo cáo dưới dạng một phân phối - github.com/giltene/wrk2",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy kết quả thô của bất kỳ bài kiểm thử tải nào bạn có và tính p50, p95 và p99 theo từng endpoint bằng nearest-rank và bằng statistics.quantiles. Sau đó chia lần chạy thành mười phần, lấy trung bình mười giá trị p95, và so sánh nó với p95 của cả lần chạy. Viết hai câu giải thích vì sao chúng khác nhau."),
    ],
});
