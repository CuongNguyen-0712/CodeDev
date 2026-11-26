// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Có thật sự nhanh hơn? So sánh các lần chạy khi có nhiễu",
    description:
        "Perf bot nói một pull request làm GET /api/leaderboard nhanh hơn 11%, dựa trên một lần chạy cho mỗi build; một tuần sau, một pull request chỉ sửa file README cũng \"nhanh hơn 9%\". Bạn sẽ học vì sao đơn vị của một phép so sánh là lần chạy chứ không phải request, cách đo nhiễu bằng một phép kiểm tra A/A, cách chạy xen kẽ các lần chạy, và cách quyết định bằng một quy tắc bạn chốt từ trước: không chồng lấn giữa các lần chạy, hoặc một khoảng bootstrap cho hiệu của các p95.",

    scenario: {
        role: "Kỹ sư QA / hiệu năng phụ trách perf bot, nền tảng học CodeDev",
        problem:
            "Mỗi pull request trên CodeDev API nhận một comment từ perf bot: một lần chạy k6 của main, một lần chạy của branch, GET /api/leaderboard ở 150 req/s trong 60 s trên staging, và một phán quyết. PR #1042 \"leaderboard: cache rank lookups\" nhận \"p95 212 ms -> 188 ms, -11.3%, FASTER\" và đã được merge. Lần chạy hằng đêm sau khi merge cho thấy p95 là 219 ms. Rồi PR #1051, vốn chỉ sửa một lỗi chính tả trong README, nhận \"-9.1%, FASTER\". Team hỏi bạn liệu có thể tin bot hay không trước khi dùng nó để đánh giá các công việc hiệu năng cho ngày thi.",
    },

    content: [
        h2("1. Sự cố: một con bot tìm thấy mức tăng tốc trong file README"),
        p("Perf bot là một ý tưởng hay: mọi thay đổi đều có một con số trước khi được merge. Vấn đề là con số đó được so sánh với cái gì. Đây là ba comment của nó trong cùng một tuần:"),
        code("text", `
PR #1042 leaderboard: cache rank lookups
  main     http_req_duration p(95)=212ms
  branch   http_req_duration p(95)=188ms   -11.3%  FASTER

PR #1049 submissions: log the judge queue depth
  main     http_req_duration p(95)=193ms
  branch   http_req_duration p(95)=226ms   +17.1%  SLOWER   (the PR was blocked)

PR #1051 docs: fix typo in README
  main     http_req_duration p(95)=231ms
  branch   http_req_duration p(95)=210ms    -9.1%  FASTER`, "perf bot comments, GET /api/leaderboard"),
        p("Việc sửa một lỗi chính tả trong một file Markdown không thể thay đổi độ trễ của bảng xếp hạng. Vậy là bot vừa cho bạn thấy, hoàn toàn miễn phí, nó báo một khác biệt lớn đến mức nào khi **không có gì** thay đổi: khoảng 10% theo cả hai chiều. Bất kỳ khẳng định nào nhỏ hơn mức đó đều chưa phải là bằng chứng, và PR #1049 có thể đã bị chặn một cách vô cớ."),
        p("Câu hỏi của bài học này không phải là \"phép kiểm định thống kê nào tốt nhất\". Nó đơn giản hơn và hữu ích hơn: **hai lần chạy của cùng một code khác nhau bao nhiêu, và thay đổi có lớn hơn mức đó không?**"),

        h2("2. Đo nhiễu trước: phép kiểm tra A/A"),
        p("Một phép kiểm tra A/A chạy cùng một build vài lần trong cùng điều kiện và nhìn vào độ dao động. Nó tốn vài phút và cho bạn biết kích thước của khác biệt nhỏ nhất mà bạn có thể hy vọng nhìn thấy. Chính script của bot, chạy năm lần liên tiếp trên main ở commit 8c41d2e:"),
        code("text", `
A/A check: main@8c41d2e, k6, GET /api/leaderboard, 150 req/s, 60 s, staging, 9,000 requests per run

run   p(95)    med    avg
1     196ms    82ms   96.1ms
2     231ms    84ms   101.7ms
3     188ms    80ms   94.0ms
4     214ms    81ms   98.3ms
5     205ms    83ms   97.2ms

p95 across runs: min 188, max 231, spread 43 ms; mean 206.8 ms`, "A/A check"),
        p("Hãy đọc nó chậm rãi. Trung vị hầu như không nhúc nhích (80 đến 84 ms) nhưng p95 dịch chuyển tới 43 ms, khoảng 20% giá trị của nó. Điều đó là điển hình: một percentile ở phần đuôi phụ thuộc vào vài request chậm nhất của lần chạy, và những request đó phụ thuộc vào bất cứ thứ gì khác xảy ra trong phút ấy - một lần garbage collection, một lần vacuum trên bảng leaderboard, một job của team khác trên cùng host staging, một page nguội trong cache của database."),
        callout("info", "Vì sao 9.000 request không làm một lần chạy chính xác hơn",
            "Mọi request trong một lần chạy đều chung điều kiện của lần chạy đó. Nếu host staging bận hơn trong lần chạy 2, cả 9.000 request đều cảm nhận điều đó. Nhiều request hơn cho mỗi lần chạy làm p95 thành một mô tả chính xác về lần chạy đó, nhưng không thu hẹp được mức biến thiên giữa các lần chạy. Chỉ có thêm lần chạy mới làm được. Đây là lỗi phổ biến nhất khi so sánh benchmark: coi các mẫu là độc lập trong khi chúng được gom theo nhóm."),

        h2("3. Ý tưởng cốt lõi: so sánh lần chạy, không phải request"),
        p("Một khi bạn chấp nhận rằng lần chạy là đơn vị, ba quy tắc theo sau."),
        numbered([
            "**Vài lần chạy cho mỗi bên.** Một lần chạy cho mỗi build chỉ là một giai thoại. Ba là mức tối thiểu để thấy độ dao động; năm lần cho mỗi bên là lựa chọn phổ biến cho một bot CI.",
            "**Chạy xen kẽ các lần chạy.** Chạy A, B, A, B, ... thay vì toàn bộ A rồi toàn bộ B. Staging trôi dần: cache nóng lên, một job hằng đêm bắt đầu, database lớn dần. Nếu mọi lần chạy A đến trước, sự trôi đó trông y hệt một tác động của thay đổi. Chạy xen kẽ trải sự trôi đó ra cả hai bên.",
            "**Quyết định quy tắc trước khi nhìn.** Chốt từ trước số lần chạy, phần warm-up bạn loại bỏ (bài 3.1) và quy tắc quyết định. Chạy lại cho tới khi bot nói FASTER, hoặc dừng ngay khi nó nói vậy, sẽ tìm thấy mức tăng tốc trong bất kỳ thay đổi nào, kể cả một file README.",
        ]),
        h3("Hai quy tắc quyết định bạn bảo vệ được"),
        p("**Quy tắc 1: không chồng lấn.** Chạy mỗi bên năm lần, xen kẽ. Chỉ gọi B là nhanh hơn nếu lần chạy B chậm nhất nhanh hơn lần chạy A nhanh nhất, tức là max(p95 của B) < min(p95 của A). Nếu thay đổi không làm gì cả, mười lần chạy có thể hoán đổi cho nhau, và xác suất để cả năm lần chạy B tình cờ rơi xuống dưới cả năm lần chạy A là 1 trên C(10, 5) = 1 trên 252, khoảng 0,4%. Quy tắc này thô, không cần thư viện thống kê nào, và bất kỳ ai trong một buổi code review cũng kiểm tra được bằng mắt."),
        p("**Quy tắc 2: một khoảng cho hiệu.** Hiệu mà bạn quan tâm là mean(p95 của các lần chạy A) - mean(p95 của các lần chạy B). Một **bootstrap** ước lượng con số đó sẽ dịch chuyển bao nhiêu nếu bạn lặp lại toàn bộ thí nghiệm: rút, có hoàn lại, từ danh sách của A đúng bằng số lần chạy nó có, và tương tự từ danh sách của B, tính lại hiệu, và lặp lại việc đó một nghìn lần. 95% ở giữa của các hiệu đó là một khoảng. Nếu toàn bộ khoảng nằm trên không, B nhanh hơn; nếu nó nằm dưới không, B chậm hơn; nếu nó chứa số không, dữ liệu không phân định được. Hai chi tiết quan trọng:"),
        bullets([
            "**Lấy mẫu lại các lần chạy, không bao giờ từng request riêng lẻ.** Lấy mẫu lại 9.000 request của một lần chạy che giấu độ dao động giữa các lần chạy mà bạn đã đo trong phép kiểm tra A/A và cho ra một khoảng hẹp, tự tin thái quá.",
            "**Làm cho nó tái lập được.** Một bootstrap dùng số ngẫu nhiên. Hãy đặt seed cho bộ sinh số và ghi seed cùng kết quả, để bot cho cùng phán quyết khi ai đó chạy lại phân tích trên cùng các file.",
        ]),
        h3("Rõ ràng về thống kê không có nghĩa là đáng làm"),
        p("Với đủ số lần chạy, bạn có thể chứng minh rằng một thay đổi tiết kiệm 2 ms ở p95. Điều đó có thể là thật mà vẫn không liên quan: mục tiêu của bảng xếp hạng là 300 ms. Hãy quyết định cùng team, từ trước, khác biệt nhỏ nhất có ý nghĩa cho một quyết định (ví dụ 5% của p95), và báo cáo cả hai: \"B nhanh hơn, khoảng 12 đến 31 ms\" cho người review biết nhanh hơn bao nhiêu, không chỉ có hay không."),
        h3("Khi nào không cần bận tâm"),
        bullets([
            "**Tác động rất lớn.** Một thay đổi đưa p95 từ 2,4 s xuống 180 ms không cần bootstrap: một cặp chạy xen kẽ và một cái nhìn vào độ dao động A/A là đủ để kết luận.",
            "**Nhiễu chính là vấn đề.** Nếu độ dao động A/A bằng 40% giá trị, thống kê sẽ chỉ nói rằng bạn không nhìn thấy được gì. Hãy sửa môi trường trước: một trình tạo tải và host staging dành riêng, một bộ dữ liệu cố định, loại bỏ warm-up (bài 3.1 và 4.3).",
            "**Bạn cần sự thật từ production.** Một phép so sánh trên staging cho bạn biết B có nhanh hơn A trên staging hay không. Một canary với traffic production trả lời một câu hỏi khác và có nhiễu riêng của nó.",
        ]),

        challenge("chal_quiz_qpr_411"),

        h2("4. Ví dụ chi tiết: quy tắc không chồng lấn và một ngân sách nhiễu"),
        p("Team chạy lại PR #1042 một cách đàng hoàng: năm lần chạy của main và năm lần của branch, xen kẽ, loại bỏ 30 s warm-up, cùng host staging. Bot tính p95 của từng lần chạy từ các mẫu k6 thô (nearest-rank, như ở mọi nơi trong khóa học này) và áp dụng quy tắc 1. Script này đọc các p95 theo từng lần chạy mà bot đã ghi vào một file JSON:"),
        code("python", `
import json
import math
import sys
from statistics import mean


def noise_budget(aa_p95s):
    """Spread of an A/A check: the smallest difference worth looking at."""
    return max(aa_p95s) - min(aa_p95s)


def no_overlap_verdict(p95_a, p95_b):
    if max(p95_b) < min(p95_a):
        return "B is faster"
    if min(p95_b) > max(p95_a):
        return "B is slower"
    return "no clear difference"


def chance_of_no_overlap(n_a, n_b):
    # probability that, with no real effect, all B runs land below all A runs
    return 1 / math.comb(n_a + n_b, n_b)


runs = json.load(sys.stdin)            # {"aa": [...], "a": [...], "b": [...]}
print("noise budget (A/A spread):", noise_budget(runs["aa"]), "ms")
print("mean A", round(mean(runs["a"]), 1), "mean B", round(mean(runs["b"]), 1))
print("verdict:", no_overlap_verdict(runs["a"], runs["b"]))
print("false alarm chance:", round(chance_of_no_overlap(len(runs["a"]), len(runs["b"])), 4))`, "compare_runs.py"),
        code("bash", `
$ echo '{"aa": [196, 231, 188, 214, 205],
         "a":  [204, 226, 197, 219, 209],
         "b":  [191, 214, 199, 205, 186]}' | python3 compare_runs.py
noise budget (A/A spread): 43 ms
mean A 211 mean B 199
verdict: no clear difference
false alarm chance: 0.004`, "terminal"),
        p("Branch nhanh hơn trung bình 12 ms, và bốn trong năm lần chạy của nó thấp hơn lần chạy main tương ứng. Nhưng lần chạy chậm nhất của nó (214 ms) chậm hơn lần chạy nhanh nhất của main (197 ms), và 12 ms nằm gọn trong 43 ms mà phép kiểm tra A/A đã cho thấy. Bản tóm tắt trung thực cho PR #1042 là: \"không có khác biệt nào ta nhìn thấy được ở mức nhiễu này\". Đó là một kết quả hữu ích: cache không gây hại, và nếu team muốn biết nó có giúp ích không, họ cần một môi trường yên tĩnh hơn hoặc nhiều lần chạy hơn - không phải một tính từ hay hơn."),
        callout("tip", "Viết phán quyết kèm bằng chứng",
            "Một comment tốt của bot cho thấy các lần chạy, không chỉ kết luận: \"main 204/226/197/219/209, branch 191/214/199/205/186 (interleaved, 30 s warm-up excluded), A/A spread 43 ms: no clear difference.\" Người review kiểm tra được điều đó trong mười giây, và người đọc về sau thấy được vì sao PR được merge."),
        p("Quy tắc 1 vứt bỏ thông tin: nó chỉ nhìn vào các giá trị cực trị. Khi team muốn một con số cho \"nhanh hơn bao nhiêu\", quy tắc 2 cho một khoảng. Bài tập bên dưới dựng quy tắc 2 vào trong bot, với một bộ sinh số giả ngẫu nhiên được đặc tả đầy đủ để mọi lần chạy phân tích đều cho cùng phán quyết."),

        challenge("chal_coding_qpr_412"),

        h2("5. Cách kiểm chứng chính phép so sánh"),
        bullets([
            "**Chạy một phép kiểm tra A/A mỗi khi bot thay đổi.** Cho bot so main với main. Nó phải nói \"no clear difference\" gần như mọi lần; nếu nó nói FASTER hoặc SLOWER nhiều hơn khoảng một lần trong hai mươi phép kiểm tra A/A với khoảng 95%, quy tắc hoặc môi trường đã hỏng.",
            "**Cài một khác biệt đã biết.** Cố ý thêm một lệnh sleep cố định 30 ms vào branch. Bot phải gọi nó là chậm hơn mọi lần, và khoảng phải chứa 30 ms. Việc này kiểm tra rằng phép so sánh nhìn thấy được một tác động có kích thước mà bạn quan tâm.",
            "**Kiểm tra điều kiện của lần chạy.** Mỗi lần chạy ghi lại build, host, thời điểm bắt đầu, phần warm-up đã loại bỏ và CPU của trình tạo tải. Một lần chạy mà trình tạo tải ở trên khoảng 80% CPU là đã đo chính trình tạo tải (bài 2.3) và bị bỏ trước phép so sánh, theo một quy tắc viết từ trước.",
            "**Tái lập phán quyết.** Chạy lại phân tích trên các mẫu đã lưu với seed đã lưu. Cùng input phải cho cùng một khoảng tới chữ số cuối cùng.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Một lần chạy cho mỗi bên.** Cách nhận ra: báo cáo có một con số cho mỗi build và không có độ dao động A/A bên cạnh. Cách sửa: vài lần chạy xen kẽ cho mỗi bên và ngân sách nhiễu trong báo cáo.",
            "**Coi các request là mẫu độc lập.** Cách nhận ra: một khoảng tí hon hoặc một \"p < 0.001\" tính trên 9.000 request mỗi lần chạy, trong khi các lần chạy A/A lệch nhau 20%. Cách sửa: lần chạy là đơn vị; lấy mẫu lại các lần chạy.",
            "**Chạy toàn bộ A, rồi toàn bộ B.** Cách nhận ra: timestamp của các lần chạy cho thấy hai bên nằm trong hai khối, và B luôn là khối sau. Cách sửa: chạy xen kẽ A, B, A, B, hoặc xáo trộn ngẫu nhiên thứ tự và ghi lại nó.",
            "**Chạy lại cho tới khi xanh.** Cách nhận ra: lịch sử CI cho thấy job perf được thử lại ba lần trên một PR, và kết quả cuối cùng được giữ. Cách sửa: số lần chạy được chốt trước khi lần đầu tiên bắt đầu; một lần thử lại thay thế cả bộ.",
            "**So sánh trung bình để đánh giá phần đuôi.** Cách nhận ra: avg cải thiện 3%, p95 của cùng các lần chạy không nhúc nhích, và PR viết \"nhanh hơn\". Cách sửa: so sánh số liệu thống kê mà người dùng cảm nhận - ở đây là p95 - và nói rõ bạn đã so sánh cái nào.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Hai lần chạy của cùng một code khác nhau. Hãy đo khác biệt đó bằng một phép kiểm tra A/A trước khi bạn tin bất kỳ phép so sánh nào; đó là mức nhiễu mà mọi thay đổi phải vượt qua.",
            "Lần chạy là đơn vị: vài lần chạy xen kẽ cho mỗi bên, loại bỏ warm-up, một quy tắc quyết định chốt từ trước. Nhiều request hơn cho mỗi lần chạy không thay thế được việc có thêm lần chạy.",
            "Quyết định bằng một quy tắc ai cũng chạy lại được - không chồng lấn giữa các lần chạy, hoặc một khoảng bootstrap có seed cho hiệu của các p95 - và báo cáo kích thước của khác biệt, không chỉ dấu của nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Grafana k6: end-of-test summary và per-request JSON/CSV output (kiểm tra tài liệu cho phiên bản k6 của bạn) - grafana.com/docs/k6/latest/",
            "Bradley Efron và Robert Tibshirani, An Introduction to the Bootstrap (1993): lấy mẫu lại để ước lượng độ biến thiên của một số liệu thống kê.",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy một phép kiểm tra A/A trên một endpoint bạn phụ trách: cùng build, năm lần chạy, cùng script. Viết ra độ dao động của p95. Sau đó viết quy tắc mà team bạn sẽ dùng để gọi một thay đổi là nhanh hơn - số lần chạy, chạy xen kẽ, warm-up, quy tắc quyết định và khác biệt nhỏ nhất có ý nghĩa - và đặt nó cạnh script kiểm thử tải, trước pull request về hiệu năng tiếp theo."),
    ],
});
