// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Từ kết quả kiểm thử tải đến SLO",
    description:
        "Một ticket release ghi \"kiểm thử tải PASS: p95 nộp bài 1,42 s < 2 s\" và đề xuất hứa với người học rằng 99,9% bài nộp được chấp nhận trong vòng 2 s. Chính lần chạy đó đã từ chối 0,30% số bài nộp hợp lệ. Bạn sẽ học một bài kiểm thử tải nói được và không nói được gì cho một SLO: một mục tiêu percentile là một tỷ lệ trá hình, SLI phải được tính từ các mẫu steady state theo đúng định nghĩa hợp lệ và tốt của chính SLO, một kết quả kiểm thử là mức trần cho production chứ không phải một dự báo, và một lỗi ở đỉnh tải ngày thi tiêu error budget nhanh hơn nhiều lần so với cùng số phút đó vào ban đêm.",

    scenario: {
        role: "Kỹ sư QA phụ trách các bài kiểm thử hiệu năng, nền tảng học CodeDev",
        problem:
            "Kỳ thi ngày 2026-11-12 sẽ là giờ bận nhất CodeDev từng thấy: dự báo là 340 bài nộp mỗi giây ở đỉnh. Sau khi sửa pool ở chương 3, team chạy lại bài kiểm thử tải ngày thi trên staging và ticket CD-2291 giờ ghi: \"Kiểm thử tải PASS - POST /api/submissions p95 1,42 s < 2 s ở 340/s. SLO đề xuất cho trang trạng thái: 99,9% bài nộp được chấp nhận trong vòng 2 s.\" Trưởng nhóm sản phẩm muốn công bố lời hứa đó trước kỳ thi. Xa hơn bên dưới trong cùng ticket, bản tóm tắt cũng cho thấy http_req_failed 0,30%, điều mà không ai bình luận.",
    },

    content: [
        h2("1. Sự cố: một kết quả PASS hứa 99,9%"),
        p("Đây là phần của bản tóm tắt cuối bài kiểm thử của k6 đã được dán vào CD-2291. Định dạng được rút gọn, và bố cục chính xác phụ thuộc vào phiên bản k6 (hãy kiểm tra tài liệu hiện hành); các con số là những gì lần chạy tạo ra:"),
        code("text", `
scenarios: warmup  ramping-arrival-rate   0 -> 340 req/s over 5m
           peak    constant-arrival-rate  340 req/s for 30m

submit_duration (POST /api/submissions, all scenarios)
  avg=618ms  min=4ms  med=402ms  max=10s  p(90)=1.21s  p(95)=1.42s
http_req_failed (all requests, all scenarios; 413 marked expected)
  0.30%  (1,989 of 663,000)`, "CD-2291 k6 summary"),
        p("Hai khẳng định được rút ra từ nó. Khẳng định đầu, \"p95 1,42 s < 2 s\", là một phát biểu đúng về lần chạy này. Khẳng định thứ hai, \"ta có thể hứa 99,9% trong vòng 2 s\", không suy ra được từ đó, và chính bản tóm tắt này đã mâu thuẫn với nó: 0,30% số request thất bại hẳn, nhiều gấp ba lần mức mà một mục tiêu 99,9% cho phép, trước khi tính tới một request chậm nào."),
        p("Không ai nói dối. Bản tóm tắt trả lời câu hỏi mà bài kiểm thử được viết ra để trả lời (\"p95 có dưới 2 s không?\"), và ticket dùng lại nó để trả lời một câu hỏi khác (\"ta có thể hứa gì với người học?\"). Bài học này nói về việc chuyển đổi giữa hai câu hỏi đó một cách trung thực: một bài kiểm thử tải cho bạn những con số nào, cách tính SLI mà một SLO cần từ cùng lần chạy đó, và nên để lại bao nhiêu khoảng dự trữ."),

        h2("2. Đọc bằng chứng: các mẫu, không phải bản tóm tắt"),
        p("Bản tóm tắt trộn warm-up với đỉnh tải (bài 3.1 đã cho thấy vì sao điều đó che giấu steady state) và đếm mọi response không phải 2xx là một lỗi, kể cả những request mà service từ chối là đúng. Thay vào đó hãy xuất các mẫu thô (k6 có thể ghi mọi điểm metric bằng `--out json` hoặc `--out csv`; Locust và wrk2 có cách xuất riêng) và chia **chỉ riêng scenario peak** theo kết cục:"),
        code("text", `
POST /api/submissions, scenario=peak (30 min at 340/s)        612,000 requests
  413 payload too large  (deliberate 0.5% of the mix)          3,060
  503 admission limit reached                                  1,836
  202 accepted, slower than 2 s                                  980
  202 accepted within 2 s                                    606,124

valid = 612,000 - 3,060 = 608,940     good = 606,124
SLI   = 606,124 / 608,940 = 99.54%    bad = 2,816 (0.46% of valid)`, "peak-breakdown.txt"),
        p("Giờ lần chạy nói được điều hữu ích. Ở steady state tại 340/s, 99,54% bài nộp hợp lệ được chấp nhận trong vòng 2 s. Các response 413 không phải là lỗi của nền tảng (bài kiểm thử cố ý gửi vài payload quá cỡ, vì người học cũng làm vậy); các response 503 thì có. Chúng đến từ limiter tiếp nhận (admission limiter) đứng trước handler nộp bài, vốn được đặt ở 350 request mỗi giây. Với một trình tạo tải theo mô hình mở, các lượt đến không đều tuyệt đối, nên những đợt dồn dập ngắn vượt 350/s đã bị từ chối dù trung bình là 340/s."),
        callout("info", "Dùng mô hình mở cho bằng chứng SLO",
            "Các con số ở trên đến từ một scenario constant-arrival-rate: request được gửi theo lịch dù các request trước đã trả về hay chưa. Một trình tạo tải theo mô hình đóng (một số lượng người dùng ảo cố định, chờ từng response) chậm lại khi server chậm lại và báo thiếu các request chậm, chính là coordinated omission ở bài 2.3. Một SLI tính từ một lần chạy như vậy trông đẹp hơn những gì người học sẽ nhận được."),

        h2("3. Một bài kiểm thử tải nói được và không nói được gì cho một SLO"),
        h3("Một mục tiêu percentile là một tỷ lệ trá hình"),
        p("Với định nghĩa nearest-rank dùng trong khóa học này (`rank = ceil(p/100 x n)`, giá trị = `sorted[rank - 1]`), \"p95 tối đa là 2 s\" chính xác là cùng một phát biểu với \"ít nhất 95% số mẫu mất tối đa 2 s\". Vậy p95 = 1,42 s chứng minh rằng 95% request đạt ngưỡng. Nó không nói gì về 5% còn lại: chúng có thể đều là 2,1 s hoặc đều là timeout."),
        p("Một SLO \"99,9% trong vòng 2 s\" là phát biểu \"p99.9 tối đa là 2 s, và lỗi được tính là chậm hơn 2 s\". Bạn không thể đi tới đó từ p95. Hãy viết SLO dưới dạng tỷ lệ giữa event tốt và event hợp lệ, dạng được dùng trong khóa học về observability: các tỷ lệ có thể cộng gộp qua các instance, các phút và các trình tạo tải (cộng các số đếm tốt, cộng các số đếm hợp lệ, rồi chia), còn percentile thì hoàn toàn không thể lấy trung bình hay cộng lại."),
        h3("Tính SLI đúng như SLO định nghĩa"),
        p("SLI trong bài kiểm thử tải phải dùng cùng các định nghĩa với SLO trên production, nếu không hai con số không so sánh được với nhau:"),
        bullets([
            "**Event hợp lệ:** mọi request nộp bài, trừ những request bị từ chối vì chính request đó (`400`, `401`, `403`, `413`, `422`). Một `429` hoặc `503` từ limiter của chính bạn **là** hợp lệ: người học đã gửi một request đúng và nền tảng đã từ chối nó.",
            "**Event tốt:** một request hợp lệ được trả lời `202 Accepted` trong vòng 2 s, tính từ thời điểm gửi trên trình tạo tải. Một timeout không có response là xấu, không phải là thiếu.",
            "**Window:** chỉ steady state của scenario peak. Ramp-up và warm-up bị loại vì chúng không mô tả mức tải mà bạn đang hứa sẽ giữ được (bài 3.1).",
        ]),
        h3("Bài kiểm thử tải là mức trần, không phải dự báo"),
        p("Staging dưới một tỷ lệ pha trộn giả lập là trường hợp tốt nhất của production: không có deploy trong lần chạy, không có hàng xóm ồn ào trên database, không có dependency nào hỏng trong ba phút, không có người học nào dán 200 KB code lúc 23:59. Một lần chạy đạt 99,54% nói rằng production ở cùng mức tải khó có khả năng làm tốt hơn khoảng 99,5%. Nó không nói production sẽ đạt được mức đó."),
        p("Vì vậy hãy đặt mục tiêu **thấp hơn** mức bài kiểm thử đo được, và sửa những gì bài kiểm thử tìm ra trước khi bạn hứa nhiều hơn. Với CD-2291 điều đó có hai nghĩa: đừng công bố 99,9% (lần chạy không chống đỡ được con số đó), và coi các response 503 là một phát hiện. Limiter ở 350/s không để lại chỗ cho các đợt dồn dập ở mức đỉnh dự báo 340/s; bài 5.3 định cỡ nó từ bằng chứng. Một kết quả hợp lý của buổi rà soát là: công bố 99,0% cho ngày thi ngay bây giờ, chạy lại sau khi đổi limiter, và chỉ nâng mục tiêu lên 99,5% nếu lần chạy lại đạt ít nhất 99,8% ở đỉnh."),
        h3("Ngày thi: đánh giá window của sự kiện, không chỉ cả tháng"),
        p("Một SLO trượt 28 ngày pha loãng một giờ thi tồi tệ bằng 27 ngày yên ắng. Điều đó ổn cho các quyết định release, nhưng kỳ thi là giờ mà người học nhớ. Hãy đếm error budget bằng **số request**, và phép tính cho thấy vì sao đỉnh tải xứng đáng có phép kiểm tra riêng:"),
        code("text", `
SLO 99.5% of valid submits, rolling 28 days; last 28 days: 12,400,000 valid
error budget         = 0.005 x 12,400,000           = 62,000 bad requests

5-minute outage at 03:00 (20 submits/s)  = 20 x 300  =  6,000 bad  (9.7% of the budget)
the same 5 minutes at an exam-day peak                  ... many times more`, "budget-at-peak.txt"),
        p("Cùng số phút đó tốn kém hơn nhiều ở đỉnh tải, đó là lý do một bài kiểm thử tải ở mức đỉnh dự báo là bằng chứng đúng cho một SLO, và vì sao nhiều team thêm một mục tiêu cho sự kiện bên cạnh mục tiêu 28 ngày, ví dụ \"trong kỳ thi, mọi window 5 phút có ít nhất 99% lượt nộp bài tốt\". Một bài kiểm thử tải đo đúng kiểu window ngắn đó."),
        h3("Khi nào không nên suy ra SLO từ một bài kiểm thử tải"),
        bullets([
            "**Khi môi trường kiểm thử không đại diện.** Một database staging có 1% số hàng của production hoặc một cache luôn nóng cho ra một SLI vô nghĩa đối với production (bài 4.3). Hãy sửa benchmark trước.",
            "**Làm nguồn duy nhất.** Lịch sử production cho bạn biết người học đang trải nghiệm gì; bài kiểm thử tải cho bạn biết đỉnh tải dự kiến có giữ được mức đó không. Hãy dùng cả hai: mục tiêu đến từ điều người học cần và lịch sử chống đỡ được, còn bài kiểm thử tải xác nhận nó đứng vững ở đỉnh.",
            "**Cho những hành trình không ai hành động theo.** Một mục tiêu không có chính sách error budget chỉ là thêm một dashboard nữa. Hãy bắt đầu với những hành trình quan trọng vào ngày thi: nộp bài, mở một bài học, đọc bảng xếp hạng.",
        ]),

        h2("4. Ví dụ chi tiết: SLI từ các mẫu đã ghi sẵn"),
        p("Phép tính đủ nhỏ để giữ trong một script cạnh bài kiểm thử, để SLI trong ticket lần nào cũng đến từ cùng một đoạn code thay vì từ một bảng tính lọc bằng tay. Nó đọc các mẫu với thời điểm gửi `t` (ms kể từ đầu lần chạy), `status` HTTP (`0` cho một timeout phía client) và thời lượng `ms`:"),
        code("python", `
import math

INVALID = {400, 401, 403, 413, 422}   # the request's own fault: not a valid event


def percentile(values, p):
    """Nearest-rank: rank = ceil(p/100 * n), value = sorted[rank - 1]."""
    if not values:
        return None
    ordered = sorted(values)
    return ordered[math.ceil(p / 100 * len(ordered)) - 1]


def submit_sli(samples, start_ms, end_ms, threshold_ms=2000):
    """SLI of POST /api/submissions over the steady-state window [start_ms, end_ms)."""
    window = [s for s in samples if start_ms <= s["t"] < end_ms]
    valid = [s for s in window if s["status"] not in INVALID]
    good = [s for s in valid if s["status"] == 202 and s["ms"] <= threshold_ms]
    return {
        "valid": len(valid),
        "good": len(good),
        "sli": len(good) / len(valid) if valid else None,
        "p95_ms": percentile([s["ms"] for s in valid], 95),
    }


# ten recorded samples: t = send time in ms since the start, status 0 = client timeout
samples = [
    {"t": 1_000, "status": 202, "ms": 3_900},     # warm-up: outside the window
    {"t": 300_100, "status": 202, "ms": 410},
    {"t": 300_103, "status": 202, "ms": 380},
    {"t": 300_106, "status": 413, "ms": 12},      # 3 MB payload: not valid
    {"t": 300_109, "status": 202, "ms": 2_350},   # accepted, but too slow: bad
    {"t": 300_112, "status": 503, "ms": 4},       # admission limit: bad, still valid
    {"t": 300_115, "status": 202, "ms": 1_220},
    {"t": 300_118, "status": 0, "ms": 10_000},    # no answer within 10 s: bad
    {"t": 300_121, "status": 202, "ms": 640},
    {"t": 300_124, "status": 202, "ms": 1_980},
]
report = submit_sli(samples, start_ms=300_000, end_ms=2_100_000)
print(report)
assert report["valid"] == 8 and report["good"] == 5   # 5 / 8 = 62.5%`, "submit_sli.py"),
        p("Hãy để ý điều mà ví dụ tí hon này cho thấy: 503 thì nhanh (4 ms), nên nó kéo các percentile độ trễ **xuống** trong khi nó là một lỗi đối với người học. Một threshold chỉ dựa trên độ trễ thưởng cho một service vì từ chối request nhanh. SLI tính nó là xấu."),
        p("Sau đó hãy để chính bài kiểm thử tải cưỡng chế mục tiêu, để một lần chạy phá vỡ nó sẽ fail trong CI thay vì được diễn giải lại trong một ticket. Trong k6 đó là một metric `Rate` tùy chỉnh được nạp theo cùng quy tắc, với một threshold chỉ trên scenario peak. Tên các tùy chọn bên dưới theo tài liệu k6 tại thời điểm viết; hãy kiểm tra tài liệu hiện hành trước khi bạn chép chúng:"),
        code("javascript", `
import http from "k6/http";
import { Rate } from "k6/metrics";

const submitGood = new Rate("submit_good");          // good / valid, as the SLO defines it
const INVALID = [400, 401, 403, 413, 422];
http.setResponseCallback(http.expectedStatuses(202, 413));   // what http_req_failed treats as success

export const options = {
    scenarios: {
        warmup: { executor: "ramping-arrival-rate", startRate: 0, timeUnit: "1s",
                  preAllocatedVUs: 400, maxVUs: 2000, stages: [{ target: 340, duration: "5m" }] },
        peak:   { executor: "constant-arrival-rate", rate: 340, timeUnit: "1s", duration: "30m",
                  startTime: "5m", preAllocatedVUs: 800, maxVUs: 3000 },
    },
    thresholds: {
        // the objective proposed for exam day, judged on the steady state only
        "submit_good{scenario:peak}": ["rate>=0.99"],
    },
};

// payload() picks a body from the recorded production mix, including 0.5% oversized ones
export default function () {
    const res = http.post("https://api.codedev.test/api/submissions", payload(), { timeout: "10s" });
    if (!INVALID.includes(res.status)) {
        submitGood.add(res.status === 202 && res.timings.duration <= 2000);
    }
}`, "exam-day.k6.js"),
        callout("warning", "Biết số đo thời gian bao gồm những gì",
            "res.timings.duration trong k6 bao gồm việc gửi, chờ và nhận, không gồm tra cứu DNS hay thiết lập kết nối. Điều đó thường đúng cho một mục tiêu phía server, nhưng nếu người học phải trả giá cho các kết nối TLS mới vào ngày thi (không có keep-alive qua một proxy), hãy tính cả chúng hoặc đo chúng riêng. Dù bạn chọn gì, hãy dùng cùng một định nghĩa trên production và trong bài kiểm thử."),

        challenge("chal_quiz_qpr_511"),

        h2("5. Cách kiểm chứng phép chuyển đổi"),
        bullets([
            "**Tính lại SLI từ các mẫu thô.** Chạy script trên các mẫu đã xuất của scenario peak và so sánh với kết quả threshold của k6. Chúng phải khớp chính xác, vì chúng áp dụng cùng quy tắc cho cùng các mẫu; một khác biệt nghĩa là có một bộ lọc khác nhau (thường là tag scenario hoặc các status không hợp lệ).",
            "**Kiểm tra window.** Mẫu đầu tiên được đếm phải được gửi sau khi đoạn ramp kết thúc, và số đếm phải gần với tốc độ x thời lượng (340 x 1.800 = 612.000). Ít hơn hẳn nghĩa là trình tạo tải không theo kịp và lần chạy hoàn toàn không phải là bằng chứng cho 340/s.",
            "**Cố ý làm hỏng nó.** Hạ limiter trên staging cho tới khi nó từ chối 1% rồi chạy lại: SLI phải giảm khoảng 1% trong khi p95 hầu như không nhúc nhích. Nếu p95 là tất cả những gì bạn theo dõi, bài kiểm thử này cho bạn thấy vì sao như thế là chưa đủ.",
            "**So sánh với production.** Sau kỳ thi, tính cùng SLI đó từ access log của production cho giờ cao điểm. Một SLI production thấp hơn hẳn của bài kiểm thử nghĩa là môi trường kiểm thử hoặc tỷ lệ pha trộn đang thiếu thứ gì đó; hãy sửa bài kiểm thử trước kế hoạch tiếp theo.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Hứa percentile bạn đo được như một tỷ lệ thành công.** p95 dưới 2 s nghĩa là ít nhất 95% trong vòng 2 s, không hơn. Cách nhận ra: mục tiêu được đề xuất có nhiều số chín hơn percentile trong bằng chứng.",
            "**Bỏ các lỗi ra khỏi SLI độ trễ.** Các 503 nhanh và các timeout bị loại khỏi mẫu làm độ trễ trông đẹp hơn trong khi người học gặp lỗi. Cách nhận ra: số mẫu thấp hơn số request đã gửi; hãy tính các lỗi là event xấu.",
            "**Tính cả warm-up.** Một bản tóm tắt trên mọi scenario trộn một đoạn ramp nguội với đỉnh tải (bài 3.1). Cách nhận ra: những phút đầu có phân phối khác với phần còn lại; hãy lọc theo scenario hoặc theo thời gian.",
            "**Đặt mục tiêu đúng bằng kết quả kiểm thử.** 99,54% trên staging trở thành \"SLO 99,5%\" không có khoảng dự trữ, và lần deploy đầu tiên trong kỳ thi phá vỡ nó. Cách nhận ra: mục tiêu chỉ cách lần chạy tốt nhất vài phần trăm của một điểm phần trăm; hãy để lại chỗ hoặc sửa các phát hiện trước.",
            "**Lấy trung bình percentile giữa các trình tạo tải.** Hai máy báo p95 = 1,1 s và 1,9 s không có p95 gộp là 1,5 s. Cách nhận ra: báo cáo gộp các percentile bằng số học; thay vào đó hãy gộp các mẫu thô hoặc cộng các số đếm tốt và hợp lệ.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Một mục tiêu percentile là một tỷ lệ trá hình: p95 tối đa 2 s nghĩa là ít nhất 95% request trong vòng 2 s. Hãy viết SLO dưới dạng event tốt / event hợp lệ, thứ cộng được qua các instance và các window; percentile thì không.",
            "Tính SLI từ các mẫu steady state của một lần chạy theo mô hình mở, với định nghĩa của chính SLO về hợp lệ (loại các 4xx do chính request) và tốt (được chấp nhận trong vòng 2 s; các 503 của limiter và các timeout là xấu).",
            "Một kết quả kiểm thử tải là mức trần cho production: đặt mục tiêu thấp hơn nó, sửa những gì lần chạy tìm ra trước, và kiểm tra riêng đỉnh tải của kỳ thi, vì một lỗi ở 340/s tiêu error budget nhanh hơn nhiều so với cùng số phút đó vào ban đêm.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Grafana k6: scenarios and executors (constant-arrival-rate, ramping-arrival-rate), custom metrics, thresholds - grafana.com/docs/k6/latest/",
            "wrk2 README: constant throughput load and coordinated omission - github.com/giltene/wrk2",
            "Google SRE Workbook, chương \"Implementing SLOs\" - sre.google/workbook/implementing-slos/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết mục tiêu ngày thi cho GET /api/leaderboard, vốn có mục tiêu p95 300 ms: phát biểu lại nó dưới dạng tỷ lệ giữa lượt đọc tốt và lượt đọc hợp lệ, quyết định những status nào là không hợp lệ, thêm một phần về độ khả dụng, và biến cả hai thành threshold k6 trên scenario peak. Sau đó lấy một lần chạy đã ghi sẵn (bất kỳ bản xuất steady state nào từ k6, Locust hoặc wrk2), tính SLI bằng script ở trên, và viết một đoạn nói lần chạy chống đỡ được mục tiêu nào, với bao nhiêu khoảng dự trữ, và bạn sẽ sửa gì trước khi hứa nhiều hơn."),
    ],
});
