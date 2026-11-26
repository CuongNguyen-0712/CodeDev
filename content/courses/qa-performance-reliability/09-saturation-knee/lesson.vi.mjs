// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm điểm uốn bão hòa",
    description:
        "Một bản nháp kế hoạch năng lực tải cho ngày thi chia 340 bài nộp mỗi giây cho 158 mỗi giây mà một instance API đạt được trong một step test, và xin ba instance. Nhưng ở 158 mỗi giây người học đã phải chờ hàng giây. Bạn sẽ học vì sao thông lượng đi ngang và độ trễ bẻ cong lên khi một tài nguyên đầy dần, vì sao điểm uốn đến sớm hơn nhiều so với mức trần, cách chạy một step test có thể cho thấy điểm uốn (mô hình mở, độ dài bậc, warm-up theo từng bậc), và cách đọc điểm uốn từ thông lượng, độ trễ và lỗi bằng một quy tắc mà ai cũng áp dụng theo cùng một cách.",

    scenario: {
        role: "Kỹ sư QA / hiệu năng chuẩn bị kế hoạch năng lực tải cho ngày thi, nền tảng học CodeDev",
        problem:
            "Bản nháp kế hoạch năng lực tải cho kỳ thi quốc gia viết: \"Một instance API xử lý 158 bài nộp/s (step test, thông lượng tối đa đạt được). Dự báo 340/s -> 340 / 158 = 2,2 -> 3 instance.\" Step test mà nó trích dẫn được đính kèm. Bạn được yêu cầu ký duyệt số instance, và bảng theo bậc cho thấy p95 trên 3 giây ở đúng tốc độ mà bản nháp gọi là năng lực xử lý.",
    },

    content: [
        h2("1. Sự cố: năng lực xử lý được đọc từ nhầm cột"),
        p("Sau sự cố lúc deadline ở bài 3.2, team chạy một step test trên một instance API duy nhất, để có thể lập kế hoạch năng lực xử lý theo từng instance. Instance có một pool 6 kết nối database, và mỗi bài nộp giữ một kết nối trung bình 38 ms. Đây là bảng kết quả và dòng trong bản nháp kế hoạch năng lực tải đã dùng nó:"),
        code("text", `
offered/s  achieved/s  p95       errors
   100       100.0      66 ms    0.00%
   110       110.0      70 ms    0.00%
   120       119.9      79 ms    0.00%
   130       129.9     104 ms    0.00%
   140       139.8     205 ms    0.00%
   150       149.1     820 ms    0.00%
   160       157.2     3.9 s     0.00%
   170       157.9     8.4 s     0.20%
   180       158.1    12.1 s     2.60%

Capacity draft: "1 instance = 158 submissions/s (max achieved). 340 / 158 -> 3 instances."`, "step test, POST /api/submissions, 1 API instance, 2 minutes per step, warm-up excluded"),
        p("158 mỗi giây là một con số thật: đó là mức nhiều nhất mà instance này từng hoàn thành. Đó cũng là tốc độ mà ở đó mọi người học phải chờ vài giây. Ba instance có thể hoàn thành tổng cộng 474 mỗi giây, nhưng ở 340 mỗi giây mỗi instance sẽ ở mức 113 mỗi giây, và ở mức dự báo cộng 20% (408 mỗi giây, 136 mỗi instance) chúng sẽ nằm ngay chỗ độ trễ bắt đầu leo lên. Bản nháp đã nhầm **mức trần** với **điểm uốn**."),

        h2("2. Đọc bảng: ba tín hiệu, ba thời điểm khác nhau"),
        p("Hãy đọc từng cột từ trên xuống và ghi lại hàng đầu tiên mà ở đó nó đổi hành vi:"),
        bullets([
            "**Độ trễ** thay đổi trước tiên. p95 đi ngang quanh 66-79 ms cho tới 120/s, tăng lên 104 ms ở 130/s, gấp đôi lên 205 ms ở 140/s, và từ đó tăng gấp nhiều lần qua mỗi bậc.",
            "**Thông lượng** thay đổi muộn hơn. Cột achieved bám theo cột offered cho tới 150/s (149,1), rồi đi ngang ở khoảng 158/s và ở yên đó bất kể tải đưa vào là bao nhiêu.",
            "**Lỗi** thay đổi sau cùng. Chúng chỉ xuất hiện ở 170/s, khi thời gian chờ đủ dài để timeout phía client kích hoạt.",
        ]),
        p("Vậy cùng một bảng cho ba \"năng lực xử lý\" khác nhau tùy vào cột bạn đọc: khoảng 130 theo độ trễ, khoảng 158 theo thông lượng, khoảng 160-170 theo lỗi. Chỉ con số đầu tiên mô tả một tốc độ mà ở đó người học nhận được chất lượng dịch vụ như họ có ở mức tải thấp."),

        h2("3. Vì sao có điểm uốn"),
        p("Mọi tài nguyên trên đường đi của request đều có một tốc độ tối đa mà nó phục vụ được. Với pool, Little's Law (bài 4.2) cho ra con số đó: 6 kết nối / 0,038 s = khoảng 158 bài nộp mỗi giây. Đó là mức trần trong bảng. Điểm uốn đến sớm hơn vì **việc xếp hàng**:"),
        bullets([
            "**Các lượt đến không cách đều nhau.** Ở 130 mỗi giây, các bài nộp không đến chính xác mỗi 7,7 ms; có những mili giây mang tới ba bài cùng lúc. Khi cả 6 kết nối đều bận trong một khoảnh khắc, request tiếp theo phải chờ, dù mức sử dụng trung bình chỉ khoảng 130 / 158 = 82%.",
            "**Thời gian chờ tăng nhanh hơn tải.** Trong các mô hình hàng đợi đơn giản nhất, thời gian chờ trung bình tăng theo mức sử dụng u xấp xỉ u / (1 - u): ở 50% nó bằng 1 lần thời gian phục vụ, ở 80% là 4, ở 90% là 9, ở 95% là 19. Bậc từ 120 lên 130 mỗi giây tốn ít; bậc từ 140 lên 150 tốn rất nhiều.",
            "**Trên mức trần, hàng đợi không có steady state.** Ở 160 mỗi giây, mỗi giây có khoảng 2 request đến nhiều hơn số rời đi. Trong suốt bậc 2 phút hàng chờ dài ra, và mọi thời gian chờ cũng vậy. p95 của một bậc như thế phụ thuộc vào việc bậc đó kéo dài bao lâu, không phụ thuộc vào hệ thống.",
        ]),
        p("Một số hệ thống còn tệ hơn là đi ngang. Khi nhiều công việc đồng thời hơn gây ra tranh chấp và phối hợp (lock, chia sẻ cache line, thử lại, garbage collection khi bộ nhớ chịu áp lực), thông lượng có thể **giảm** sau khi qua đỉnh. Universal Scalability Law mô hình hóa điều này. Nếu bảng theo bậc của bạn cho thấy thông lượng đạt được giảm ở các bậc cao nhất, hệ thống đang tiêu năng lực xử lý vào chi phí phụ, và chạy gần mức trần còn nguy hiểm hơn nữa."),
        callout("info", "Khi nào một step test không thể cho thấy điểm uốn",
            "Điểm uốn chỉ lộ ra khi trình tạo tải tiếp tục đưa vào tốc độ đã định bất kể thời gian phản hồi: một mô hình mở, chẳng hạn các executor constant-arrival-rate hoặc ramping-arrival-rate của k6, hoặc wrk2 với một tốc độ cố định (-R). Một mô hình đóng - một số lượng người dùng ảo cố định, mỗi người chờ response rồi mới gửi request tiếp theo - tự làm chậm các lượt đến của chính nó khi server chậm lại. Khi đó tốc độ đạt được của nó luôn trông giống tốc độ đưa vào, và độ trễ chỉ tăng nhẹ. Đó lại là coordinated omission (bài 2.3): bài kiểm thử che giấu hàng đợi mà người học thật, vốn không chờ nhau, sẽ tạo ra."),

        challenge("chal_quiz_qpr_331"),

        h2("4. Chạy một step test có thể cho thấy điểm uốn"),
        p("Bảng chỉ tốt ngang với bài kiểm thử đứng sau nó. Một step test để tìm điểm uốn cần:"),
        numbered([
            "**Một executor mô hình mở với tốc độ cố định cho mỗi bậc**, và đủ người dùng ảo được cấp phát trước để trình tạo tải không bao giờ cạn (trong k6, hãy theo dõi dropped_iterations; bất kỳ giá trị khác không nào cũng có nghĩa là trình tạo tải, chứ không phải server, đã đặt trần cho tốc độ).",
            "**Các bậc đủ dài để đạt steady state**, thường từ 2 đến 5 phút, và các bậc mịn hơn quanh điểm uốn dự kiến. Một bậc 20 giây ở 150 mỗi giây có thể kết thúc trước khi hàng đợi của nó kịp lộ ra.",
            "**Loại bỏ warm-up theo từng bậc.** Hàng đợi của một bậc bão hòa tràn sang bậc kế tiếp. Hãy bỏ window đầu tiên của mỗi bậc khỏi số liệu thống kê của nó (bài 3.1), hoặc tạm dừng giữa các bậc.",
            "**Một cấu hình tài nguyên, được viết ra.** Số instance, kích thước pool, kích thước database và lượng dữ liệu quyết định điểm uốn nằm ở đâu. Một điểm uốn đo với pool 6 không còn đúng với pool 10.",
            "**Một trình tạo tải không phải là nút thắt cổ chai.** Kiểm tra CPU và mạng của nó; một trình tạo tải ở 100% CPU cộng thêm độ trễ của chính nó vào mọi mẫu.",
        ]),
        code("javascript", `
// step-submit.js - k6 step test, 2-minute steps from 100 to 180 submissions/s
// (check the ramping-arrival-rate docs of your k6 version: a 0s stage jumps to the new rate)
const rates = [100, 110, 120, 130, 140, 150, 160, 170, 180];

export const options = {
  scenarios: {
    steps: {
      executor: "ramping-arrival-rate",
      startRate: rates[0], timeUnit: "1s",
      preAllocatedVUs: 500, maxVUs: 3000,
      stages: rates.flatMap((rate) => [
        { target: rate, duration: "0s" },
        { target: rate, duration: "2m" },
      ]),
      exec: "submit",
    },
  },
};`, "step-submit.js"),
        h3("Ví dụ chi tiết: từ mẫu thô đến bảng theo bậc"),
        p("Hãy tự dựng bảng từ các mẫu thô thay vì đọc bản tóm tắt cả lần chạy của k6, để mỗi bậc có tốc độ đạt được riêng, p95 riêng (nearest-rank) và tỷ lệ lỗi riêng, với 30 giây đầu của mỗi bậc bị bỏ đi:"),
        code("python", `
import math

STEP_S = 120      # seconds per step
SKIP_S = 30       # dropped at the start of every step (warm-up of the step)

def percentile(values, p):
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(math.ceil(p * len(ordered) / 100), 1) - 1]

def step_table(samples, rates):
    """samples: (sent_at_s, latency_ms, ok) per request, sent_at_s from the start of the test."""
    rows = []
    for i, rate in enumerate(rates):
        start, end = i * STEP_S + SKIP_S, (i + 1) * STEP_S
        step = [s for s in samples if start <= s[0] < end]
        rows.append({
            "offered_rps": rate,
            "achieved_rps": round(len(step) / (end - start), 1),
            "p95_ms": percentile([ms for _, ms, _ in step], 95),
            "requests": len(step),
            "errors": sum(1 for _, _, ok in step if not ok),
        })
    return rows`, "step_table.py"),
        p("Tốc độ đạt được ở đây đếm request theo thời điểm chúng được **gửi**, điều này đúng với một mô hình mở, nơi việc gửi không chờ response. Nếu thay vào đó bạn đếm theo thời điểm hoàn thành, một bậc vượt mức trần sẽ cho thấy tốc độ hoàn thành của server, tức mức đi ngang 158 mỗi giây trong bảng ở trên. Hãy quyết định bạn báo cáo cái nào và ghi rõ điều đó ở tiêu đề bảng."),

        h2("5. Một quy tắc cho điểm uốn"),
        p("\"Chỗ đường cong bẻ lên\" chỉ là chuyện cảm tính trừ khi nó được viết ra. Một quy tắc mà các team có thể áp dụng theo cùng một cách:"),
        bullets([
            "**Baseline:** p95 của bậc thấp nhất, nơi không có gì phải xếp hàng.",
            "**Một bậc đã qua điểm uốn** khi nó phá vỡ bất kỳ giới hạn nào trong ba giới hạn: achieved dưới 95% của offered (nó không còn theo kịp), p95 trên hai lần baseline (độ trễ đã rời mức của tải thấp), hoặc lỗi trên 1%.",
            "**Điểm uốn** là bậc ngay trước bậc đầu tiên phá vỡ một giới hạn. Một bậc về sau tình cờ trông tốt hơn không kéo nó lùi lại: nhiễu ở một bậc không xóa được sự bão hòa ở một bậc thấp hơn.",
            "**Không bậc nào phá vỡ giới hạn?** Vậy là chưa chạm tới điểm uốn: kết quả trung thực là \"trên 180 mỗi giây, chưa đo\", và bài kiểm thử tiếp theo cần các bậc cao hơn.",
        ]),
        p("Áp dụng vào bảng: baseline là 66 ms, giới hạn độ trễ là 132 ms. 130 mỗi giây (104 ms) đạt, 140 mỗi giây (205 ms) phá vỡ giới hạn, nên điểm uốn là 130 mỗi giây cho mỗi instance. Điều đó khớp với những gì step test ở bài 3.2 cho thấy với hai instance ở 280 mỗi giây: thời gian chờ pool đã vượt giới hạn của nó ở 140 mỗi instance."),
        p("Các ngưỡng là một lựa chọn. Hai lần baseline hợp với một endpoint nộp bài có mục tiêu cao hơn nhiều so với độ trễ của nó ở tải thấp; một endpoint có mục tiêu chặt có thể cần 1,5 lần. Hãy dùng cùng các ngưỡng cho mọi lần chạy bạn so sánh, và tách riêng điểm uốn với mục tiêu: mục tiêu (p95 của việc chấp nhận bài dưới 2 s) nói người học cần gì, điểm uốn nói hệ thống thôi hành xử như một hệ thống rảnh ở đâu. Năng lực xử lý được lập kế hoạch sao cho đỉnh dự kiến nằm dưới điểm uốn, với dư địa cho sai số của dự báo - và đó là việc chương 5 làm với những con số này."),

        h2("6. Thử thách: tìm điểm uốn trong một bảng theo bậc"),
        p("Thử thách cho bạn các bảng theo bậc giống như bảng ở trên, dưới dạng các hàng JSON với tốc độ đưa vào, tốc độ đạt được, p95, số request và số lỗi. Hãy cài đặt quy tắc đúng như phần mô tả nêu, bao gồm cả những trường hợp mà bảng thật có: các hàng không theo thứ tự, các hàng không phải là phép đo hợp lệ, một bậc hồi phục sau một bậc tệ, một bảng mà bậc thấp nhất đã không đạt, và một bảng không bao giờ chạm tới điểm uốn của nó."),
        challenge("chal_coding_qpr_332"),

        h2("7. Cách kiểm chứng một điểm uốn"),
        bullets([
            "**Lặp lại step test.** Điểm uốn phải rơi vào cùng một bậc, hoặc lệch một bậc. Nếu hai lần chạy lệch nhau vài bậc thì các bậc quá ngắn hoặc môi trường nhiều nhiễu.",
            "**Làm mịn quanh nó.** Chạy các bậc cách nhau 5 mỗi giây giữa bậc khỏe mạnh cuối cùng và bậc bão hòa đầu tiên (ở đây là 130 đến 140) để thu hẹp nó lại trước khi nó đi vào một kế hoạch.",
            "**Soak ở điểm uốn.** Chạy 30 phút ở tốc độ của điểm uốn. p95 phải đi ngang. Nếu nó nhích dần lên, điểm uốn thấp hơn mức step test cho thấy: có thứ gì đó đang tích tụ (một hàng đợi, bộ nhớ, một bảng lớn dần).",
            "**Gọi tên tài nguyên.** Ở bậc bão hòa đầu tiên, phải có một tài nguyên cho thấy thời gian chờ (bài 3.2). Nếu không có tài nguyên nào, hãy nghi ngờ trình tạo tải, mạng hoặc phép đo.",
            "**Kiểm tra trình tạo tải.** dropped_iterations bằng 0, CPU của trình tạo tải thấp hơn hẳn 100%, và tốc độ đưa vào thực sự đạt được ở mỗi bậc.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Năng lực xử lý = thông lượng tối đa đạt được.** Đó là mức trần, nơi thời gian chờ đã tính bằng giây. Cách nhận ra: tra p95 ở tốc độ mà kế hoạch gọi là năng lực xử lý.",
            "**Một step test theo mô hình đóng.** Người dùng ảo chờ response sẽ che giấu hàng đợi. Cách nhận ra: achieved bằng offered ở mọi bậc trong khi độ trễ chỉ tăng chút ít, hoặc bài kiểm thử được cấu hình theo số người dùng thay vì theo tốc độ.",
            "**Chỉ đọc một tín hiệu.** Thông lượng thay đổi sau cùng, lỗi có thể không bao giờ thay đổi nếu timeout dài, và chỉ riêng độ trễ thì bỏ sót một server cắt tải bằng các lỗi nhanh. Cách nhận ra: quy tắc chỉ dùng một cột của bảng.",
            "**Bậc quá ngắn hoặc không loại bỏ warm-up.** Hàng đợi của một bậc tràn sang bậc kế tiếp và điểm uốn dịch chuyển giữa các lần chạy. Cách nhận ra: p95 tăng ngay trong một bậc, hoặc điểm uốn khác nhau giữa các lần lặp lại.",
            "**Lấy điểm uốn từ một cấu hình khác.** Nhiều kết nối hơn, một kích thước instance khác hoặc lượng dữ liệu gấp mười lần đều làm nó dịch chuyển. Cách nhận ra: báo cáo step test không nêu kích thước pool, kích thước instance và lượng dữ liệu.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Thông lượng đi ngang ở mức trần của nút thắt cổ chai đầu tiên, nhưng độ trễ bẻ cong lên sớm hơn nhiều, vì các đợt dồn dập xếp hàng từ lâu trước khi mức sử dụng trung bình đạt 100%: điểm uốn nằm dưới mức trần.",
            "Chỉ một step test theo mô hình mở với các bậc đủ dài, loại bỏ warm-up theo từng bậc và một trình tạo tải theo kịp mới cho thấy được điểm uốn; một mô hình đóng che giấu nó.",
            "Đọc điểm uốn bằng một quy tắc viết sẵn trên cả ba tín hiệu - tỷ lệ thông lượng, p95 so với baseline ở tải thấp, tỷ lệ lỗi - và lập kế hoạch năng lực xử lý dưới điểm uốn, không phải ở thông lượng tối đa.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Grafana k6: open and closed models, ramping-arrival-rate executor, dropped_iterations - grafana.com/docs/k6/latest/",
            "wrk2: a constant-throughput HTTP load generator and coordinated omission - github.com/giltene/wrk2",
            "Marc Brooker, \"Little's Law\" - brooker.co.za/blog/2018/06/20/littles-law.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết lại bản nháp kế hoạch năng lực tải ở mục 1 trong năm dòng: điểm uốn của mỗi instance và cách tìm ra nó, mức trần và vì sao nó không phải là năng lực xử lý, cấu hình mà các con số này đúng (kích thước pool, thời gian giữ, kích thước instance), điều gì làm thay đổi điểm uốn (ví dụ cách sửa thời gian giữ ở bài 3.2), và các bài kiểm thử tiếp theo bạn sẽ chạy trước khi ký duyệt (lặp lại, bậc mịn hơn, soak ở điểm uốn)."),
    ],
});
