// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Little's Law: concurrency từ thông lượng & độ trễ",
    description:
        "Một lần chạy cho buổi rà soát năng lực tải, cr-200, được tóm tắt là 200 người dùng ảo, 340 request mỗi giây và độ trễ trung bình 105 ms - ba con số không thể cùng mô tả một bài kiểm thử. Bạn sẽ học Little's Law (L = X x W) và dạng vòng lặp kín của nó N = X x (R + Z), các điều kiện để chúng đúng, cách dùng chúng để bắt một báo cáo có các con số mâu thuẫn nhau, và cách định cỡ connection pool và sandbox chấm bài cho ngày thi từ thông lượng và thời gian giữ, với một mức trần sử dụng và không nhầm định luật này với một dự đoán.",

    scenario: {
        role: "Kỹ sư QA / hiệu năng trong buổi rà soát năng lực tải cho ngày thi, nền tảng học CodeDev",
        problem:
            "Buổi rà soát năng lực tải cho ngày thi bắt đầu từ bản tóm tắt của lần chạy cr-200, một lần chạy k6 theo mô hình đóng của POST /api/submissions trên staging: \"200 VU, không có think time, 5 phút steady state, 102.000 request, 340 req/s, độ trễ trung bình 105 ms, p95 380 ms, 0,2% lỗi.\" Bản nháp kế hoạch định cỡ API theo mức 105 ms cho mỗi lần nộp bài. Trước khi ai đó ký, bạn được hỏi một câu đơn giản: các con số này có khớp với nhau không? Và nếu không, con số nào sai, và pool database cùng dàn sandbox chấm bài nên được định cỡ cho mức nào ở tải thiết kế của ngày thi là 408 bài nộp mỗi giây?",
    },

    content: [
        h2("1. Sự cố: ba con số không thể cùng đúng"),
        p("Đây là bản tóm tắt đã đi vào kế hoạch năng lực tải:"),
        code("text", `
Run cr-200  POST /api/submissions  staging, capacity review
executor        constant-vus, 200 VUs, no sleep() between iterations
steady state    5 min (ramp-up excluded)
requests        102,000      throughput   340 req/s
latency         mean 105 ms   p95 380 ms
errors          0.2%`, "cr-200 summary"),
        p("Mỗi dòng đều trông hợp lý. Giờ hãy ghép chúng lại. Một người dùng ảo trong vòng lặp kín không có think time luôn có đúng một request đang chờ xử lý: nó gửi, chờ câu trả lời, rồi gửi tiếp. Vậy 200 VU giữ 200 request đang bay (in flight). Nếu mỗi request mất 105 ms, mỗi VU sẽ hoàn thành khoảng 1 / 0,105 = 9,5 request mỗi giây, và 200 VU sẽ hoàn thành khoảng **1.905 request mỗi giây** - không phải 340."),
        p("Có gì đó trong báo cáo bị sai, và tìm ra con số nào sai chỉ mất một dòng số học. Phép số học đó là Little's Law."),

        h2("2. Đọc bằng chứng: mỗi con số được đo ở đâu?"),
        p("Tác giả của bản tóm tắt lấy các con số từ hai công cụ. Output thô của k6, log của load balancer và tracing của API kể phần còn lại:"),
        code("text", `
k6 end-of-test summary (steady state only)
  http_reqs ............: 102000  340.0/s
  http_req_duration ....: avg=588.4ms med=541ms p(95)=1.21s
  vus ..................: 200

load balancer access log, same 5 minutes
  time queued before an instance accepted the request ......: mean 452 ms

APM, same 5 minutes, span of POST /api/submissions inside the API process
  submit.handle   (from the moment an instance accepted the request)
                  count 101,812   mean 105 ms   p95 380 ms`, "evidence"),
        p("Giờ các con số đã khớp. k6 đo toàn bộ request từ phía client: trung bình **588 ms**. 340/s x 0,588 s = 200, đúng bằng số VU. Con số 105 ms đến từ span APM bên trong API, vốn chỉ bắt đầu sau khi request đã chờ khoảng 452 ms trong hàng đợi của load balancer để một instance nhận nó - vậy là bản tóm tắt đã chép thời gian server **làm việc** và bỏ mất thời gian người học **chờ**. Bản nháp kế hoạch đã định cỡ API theo nhầm con số."),
        callout("info", "Cùng định luật, cùng ranh giới",
            "Little's Law liên hệ ba con số được đo ở cùng một ranh giới trong cùng một window. Concurrency ở client, thông lượng ở client và độ trễ ở client khớp với nhau; concurrency ở client và độ trễ bên trong handler thì không. Phần lớn các báo cáo \"bất khả thi\" đều trộn lẫn các ranh giới."),

        h2("3. Ý tưởng cốt lõi: L = X x W"),
        p("Với bất kỳ hệ thống nào ổn định trong một window - số request rời đi bằng số request đến, các hàng đợi không dài ra cũng không vơi đi - các giá trị trung bình dài hạn thỏa mãn:"),
        code("text", `
L  =  X  x  W

L   average number of requests inside the system (in flight, in the pool, in the queue)
X   throughput: requests per second that complete (= arrival rate when the system is stable)
W   average time a request spends inside the system, in SECONDS

Closed loop with N virtual users and think time Z (the time a user spends outside the system):
N  =  X  x  (R + Z)        R = mean response time`, "Little's Law"),
        p("Định luật này không cần giả định nào về phân phối của các lượt đến hay của thời gian phục vụ, và nó đúng với bất kỳ cái hộp nào bạn vẽ ra được: toàn bộ API, một instance, một connection pool, hàng đợi chấm bài. Đó là điều làm nó hữu ích trong một buổi rà soát năng lực tải: bạn có thể áp dụng nó cho mọi tài nguyên trên đường đi của request."),
        h3("Ba việc bạn làm được với nó"),
        numbered([
            "**Định cỡ một tài nguyên.** Bất cứ thứ gì một request giữ trong lúc nó làm việc - một kết nối database, một worker thread, một sandbox chấm bài - trung bình bận X x (thời gian giữ). Ở 408 bài nộp/s, mỗi bài giữ một kết nối 38 ms, cả dàn giữ trung bình 408 x 0,038 = 15,5 kết nối bận.",
            "**Kiểm tra một báo cáo.** Cho trước hai trong ba con số bất kỳ, con số thứ ba là cố định. Nếu một báo cáo đưa cả ba và chúng lệch nhau nhiều hơn nhiễu của phép đo, ít nhất một con số sai hoặc được đo ở một ranh giới khác - như ở cr-200.",
            "**Chặn trên thông lượng.** Một tài nguyên có số slot cố định đặt trần cho thông lượng ở mức slot / (thời gian giữ), bất kể CPU nói gì. Đây chính là buổi tổng duyệt kỳ thi ở bài 3.2: 2 instance x 6 = 12 kết nối, mỗi kết nối bị giữ 38 ms, phục vụ tối đa 12 / 0,038 = 316 bài nộp mỗi giây. Trong đợt spike 80 s ở 340/s, (340 - 316) x 80 = 1.920 request đã vào hàng chờ kết nối, và request cuối cùng trong số đó chờ khoảng 1.920 / 316 = 6 s - trong khi CPU của API ở mức 40%. Việc đưa lệnh PUT lên storage ra khỏi transaction đã cắt thời gian giữ xuống khoảng 10 ms, và cũng 12 kết nối đó phục vụ khoảng 1.200 mỗi giây.",
        ]),
        h3("Khi nào nó không áp dụng được, hoặc không giúp gì"),
        bullets([
            "**Giai đoạn chuyển tiếp.** Trong ramp-up, hoặc khi một hàng đợi đang dài ra, lượt đến và lượt rời đi khác nhau và các giá trị trung bình không ổn định. Chỉ dùng window steady state, và kiểm tra rằng độ dài hàng đợi đi ngang trong đó.",
            "**Percentile.** Định luật này nói về giá trị trung bình. p95 x thông lượng không phải là một concurrency. Hãy dùng độ trễ trung bình để định cỡ, và p95 cho mục tiêu hướng tới người dùng.",
            "**Dự đoán.** L = X x W là một đồng nhất thức, không phải một mô hình: nó không nói con số nào thay đổi khi bạn thêm tải. Ở trạng thái bão hòa, thêm VU làm tăng W, không tăng X (bài 3.3). Hãy dùng định luật này để kiểm tra và để định cỡ, và dùng một step test để biết hệ thống phản ứng thế nào.",
            "**Trung bình che giấu các đợt dồn dập.** Trung bình 15,5 kết nối bận không có nghĩa là 16 là đủ: các lượt đến dồn thành từng đợt, và một pool ở mức sử dụng 97% có một hàng chờ dài. Hãy định cỡ có dư địa, rồi xác nhận bằng thời gian chờ của pool trong một lần chạy xác nhận.",
        ]),

        challenge("chal_quiz_qpr_421"),

        h2("4. Ví dụ chi tiết: định cỡ cho ngày thi với POST /api/submissions"),
        p("Buổi rà soát năng lực tải dùng các con số đo được cho kế hoạch ngày thi: tải thiết kế là **408 bài nộp/s** (dự báo 340/s cộng 20% cho sai số của dự báo), mỗi lần nộp bài giữ một kết nối database trung bình **38 ms** (lấy từ trace), và việc chấm bài chạy bất đồng bộ trong một sandbox mất **1,6 s** cho mỗi bài nộp. Mức trần sử dụng là 80%, lấy từ điểm uốn của step test, không phải từ một quy tắc kinh nghiệm. Số học chính xác giữ cho các phép làm tròn lên trung thực:"),
        code("python", `
import math
from fractions import Fraction

DESIGN_RPS = 408
CAP_PCT = 80                        # at most 80% busy: the knee of the step test


def busy(rps, held_ms):
    """Little's Law: mean number of busy slots = throughput x time held (in seconds)."""
    return Fraction(rps) * held_ms / 1000


def slots_for(rps, held_ms, cap_pct=CAP_PCT):
    return math.ceil(busy(rps, held_ms) * 100 / cap_pct)


for name, held_ms in [("db connections", 38), ("grader sandboxes", 1600)]:
    print(f"{name:17} busy {float(busy(DESIGN_RPS, held_ms)):7.1f}   "
          f"slots at {CAP_PCT}%: {slots_for(DESIGN_RPS, held_ms)}")

# check run cr-200: closed loop, N = X x (R + Z)
vus, x, r_ms, z_ms = 200, Fraction(102_000, 300), 105, 0
print("closed-loop limit:", round(vus * 1000 / (r_ms + z_ms), 1), "req/s; measured", float(x))
print("latency the VUs must have seen:", round(float(vus / x * 1000), 1), "ms")`, "exam_day_sizing.py"),
        code("bash", `
$ python3 exam_day_sizing.py
db connections    busy    15.5   slots at 80%: 20
grader sandboxes  busy   652.8   slots at 80%: 816
closed-loop limit: 1904.8 req/s; measured 340.0
latency the VUs must have seen: 588.2 ms`, "terminal"),
        p("Hãy đọc từng kết quả một:"),
        bullets([
            "**Kết nối database: 20 cho cả dàn với thời gian giữ 38 ms.** Trung bình 15,5 kết nối bận đã nhiều hơn 12 kết nối từng đặt trần cho buổi tổng duyệt ở bài 3.2, nên các pool của buổi tổng duyệt không bao giờ gánh nổi tải thiết kế ở mức 38 ms. Với lệnh PUT đã được đưa ra khỏi transaction (khoảng 10 ms), cùng phép tính đó cho khoảng 4 kết nối bận. Dù theo cách nào thì phép chia không phải là bằng chứng: lần chạy xác nhận phải cho thấy thời gian chờ pool nhỏ và đi ngang (span db.pool.acquire). Bài 3.2 cho thấy điều ngược lại trông ra sao: p95 thời gian chờ 5,79 s trong đợt spike mà không biểu đồ CPU nào để lộ.",
            "**Sandbox chấm bài: 816.** Việc chấm bài là bất đồng bộ, nên một bộ chấm bài chậm không bao giờ hiện ra trong độ trễ nộp bài. Nó hiện ra dưới dạng một hàng đợi: với 400 sandbox, cả dàn hoàn thành tối đa 400 / 1,6 = 250 lượt chấm mỗi giây, và ở 408 bài nộp/s lượng tồn đọng tăng 158 mỗi giây chừng nào đỉnh tải còn kéo dài. Thiết kế bất đồng bộ đã dời nút thắt cổ chai đi; nó không loại bỏ nút thắt đó.",
            "**cr-200: các VU thấy 588 ms, không phải 105 ms.** Phép tính vòng lặp kín cho ra độ trễ mà báo cáo lẽ ra phải ghi, và output thô của k6 xác nhận điều đó.",
        ]),
        callout("warning", "Đếm slot theo cùng đơn vị",
            "Little's Law cho số slot bận của toàn bộ cái hộp bạn đã đo. Nếu 408/s được chia cho 6 instance API, pool của mỗi instance thấy khoảng một phần sáu con số đó - và tổng của mọi pool vẫn phải vừa với giới hạn kết nối của chính database. Hãy viết ra mỗi con số thuộc về cái hộp nào."),
        p("Trình kiểm tra mà team giờ chạy trên mọi báo cáo kiểm thử tải làm việc này một cách có hệ thống: nó tính lại thông lượng từ các số đếm thô, áp dụng L = X x W và N = X x (R + Z), định cỡ từng tài nguyên theo một mức sử dụng mục tiêu, và gắn nhãn báo cáo là consistent, suspicious hoặc impossible. Bạn lắp ráp nó trong bài tập."),

        challenge("chal_coding_qpr_422"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Đo L trực tiếp và so sánh.** Phần lớn hệ thống đều cung cấp một gauge về concurrency: số kết nối đang dùng của connection pool, số server connection đang hoạt động của một pool PgBouncer, metric http.server.active_requests của OpenTelemetry, metric vus của k6. Lấy trung bình của nó trên cùng window steady state; nó phải khớp với X x W trong phạm vi nhiễu.",
            "**Tính lại thông lượng từ các số đếm.** Số request trong window chia cho độ dài window, không phải dòng tóm tắt, vốn có thể bao gồm ramp-up hoặc đếm các request thất bại theo cách khác.",
            "**Kiểm tra ranh giới của mọi độ trễ.** Với mỗi độ trễ trong một báo cáo, hãy viết nó được đo ở đâu: client (k6), load balancer, span của handler. Chỉ các con số từ cùng một ranh giới mới được đưa vào cùng một phương trình.",
            "**Xác nhận việc định cỡ bằng thời gian chờ, không phải trung bình.** Sau khi đổi kích thước, hãy chạy bài kiểm thử xác nhận và đọc thời gian chờ pool (span db.pool.acquire) và độ dài hàng đợi chấm bài. Đi ngang và nhỏ nghĩa là kích thước đứng vững; lớn dần nghĩa là phép tính đã dùng nhầm thời gian giữ.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Mili giây trong công thức.** Cách nhận ra: 408 x 38 = 15.504 kết nối. Cách sửa: W luôn tính bằng giây; viết đơn vị cạnh mọi con số.",
            "**p95 thay cho trung bình.** Cách nhận ra: kích thước pool được tính bằng thông lượng x p95 thời gian giữ và ra lớn gấp đôi gauge số kết nối đang dùng đo được. Cách sửa: Little's Law dùng giá trị trung bình; xử lý các đợt dồn dập bằng một mức trần sử dụng và một lần chạy xác nhận.",
            "**Trộn lẫn các ranh giới.** Cách nhận ra: số VU phía client đi cùng thời gian handler phía server, như ở cr-200. Cách sửa: lấy cả ba con số ở một ranh giới, hoặc nói rõ mỗi con số thuộc về cái hộp nào.",
            "**Tính cả ramp-up.** Cách nhận ra: thông lượng được tính trên cả lần chạy, trong khi gauge số request đang bay vẫn còn leo lên trong phút đầu. Cách sửa: chỉ dùng window steady state.",
            "**Định cỡ tới 100%.** Cách nhận ra: kích thước pool = đúng ceil(X x W). Cách sửa: chia cho một mức trần lấy từ điểm uốn đo được (ở đây là 80%), rồi xác nhận.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "L = X x W gắn concurrency, thông lượng và thời gian trong hệ thống với nhau cho bất kỳ cái hộp ổn định nào; trong vòng lặp kín, N = X x (R + Z). Cả ba con số phải đến từ cùng một ranh giới và cùng một window ổn định.",
            "Hãy dùng nó để bắt các báo cáo có những con số không thể cùng đúng, và để định cỡ bất cứ thứ gì một request giữ: số slot bận = thông lượng x thời gian giữ, rồi chia cho một mức trần sử dụng lấy từ điểm uốn đo được.",
            "Nó là một đồng nhất thức, không phải một dự đoán: ở trạng thái bão hòa, thêm concurrency chỉ mua thêm độ trễ, không mua thêm thông lượng. Hãy xác nhận mọi kích thước bằng thời gian chờ của một lần chạy xác nhận.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Marc Brooker, \"Telling Stories About Little's Law\" - brooker.co.za/blog/2018/06/20/littles-law.html",
            "John D. C. Little, \"A Proof for the Queuing Formula: L = lambda W\", Operations Research 9(3), 1961.",
            "Tài liệu Grafana k6: built-in metrics (http_reqs, http_req_duration, vus) - grafana.com/docs/k6/latest/ (kiểm tra các tên cho phiên bản của bạn)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy báo cáo kiểm thử tải gần nhất của một service bạn phụ trách và viết, cho mỗi độ trễ trong đó, ranh giới nơi nó được đo. Kiểm tra báo cáo bằng L = X x W và N = X x (R + Z). Sau đó liệt kê mọi tài nguyên mà một request giữ (pool, worker, lock, sandbox), kèm kích thước và thời gian giữ trung bình của nó, và tính số slot bận của nó ở tải đỉnh của bạn."),
    ],
});
