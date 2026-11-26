// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm nút thắt cổ chai đầu tiên: báo cáo ghi 120 ms",
    description:
        "Báo cáo hằng tuần ghi POST /api/submissions trung bình 120 ms. Trong buổi tổng duyệt kỳ thi, những người học nộp bài lúc deadline phải chờ tới 6 giây, trong khi CPU của API ở mức 40%. Đây là tình huống của khóa học: bạn đi qua một bộ bằng chứng như một kỹ sư trực - bản tóm tắt k6, các trace, metric của pool và host, hàng đợi judge - lập một giả thuyết, kiểm tra nó bằng Little's Law, loại trừ CPU, database và hàng đợi judge, tái hiện nó bằng một step test, chọn một cách sửa và chứng minh nó.",

    scenario: {
        role: "Kỹ sư hiệu năng trong buổi rà soát mức sẵn sàng cho kỳ thi, nền tảng học CodeDev",
        problem:
            "Hai tuần trước kỳ thi quốc gia, CodeDev chạy một buổi tổng duyệt trên staging: 160 bài nộp mỗi giây trong hai giờ và một đợt spike lúc deadline 340 bài mỗi giây trong 80 giây, đúng theo dự báo cho ngày thi. Báo cáo hằng tuần tóm tắt nó là \"POST /api/submissions: trung bình 120 ms, 0 lỗi\". Những người học thử tham gia buổi đó không đồng ý: lúc deadline, nút Nộp bài quay tới 6 giây. Dashboard hạ tầng cho thấy CPU của API ở mức 40% trong đợt spike. Buổi rà soát mức sẵn sàng cho kỳ thi muốn biết cái gì giới hạn việc nộp bài, ở tốc độ nào, và cần thay đổi gì trước ngày thi.",
    },

    content: [
        h2("1. Sự cố: hai phát biểu đúng nhưng mâu thuẫn nhau"),
        p("Đây là tình huống của khóa học. Cả hai phía của sự bất đồng đều nói thật, và đó là điều làm nó khó. Báo cáo hằng tuần trích một con số thật từ lần chạy tổng duyệt. Lời phàn nàn của người học có kênh hỗ trợ và số đo thời gian trên trình duyệt của các tài khoản thử làm chứng:"),
        code("text", `
#exam-rehearsal  11:56  linh.tran (test learner group B)
  submitted at 11:55:31, spinner until 11:55:37, then "Submission received"
#exam-rehearsal  11:56  an.nguyen
  same here, ~5 s, two people in my group clicked Submit twice

Weekly performance report, week 43
  POST /api/submissions   average 120 ms   errors 0.00%   status: OK`, "support channel and weekly report"),
        p("Trung bình 120 ms và không có gì thất bại nghe có vẻ khỏe mạnh, và CPU của API ở mức 40% gợi ý rằng vẫn còn dư địa. Trước khi ai đó đề xuất thêm pod hay một database lớn hơn, việc cần làm là tìm **nút thắt cổ chai đầu tiên**: tài nguyên đầu tiên mà ở đó công việc bắt đầu phải chờ khi tải tăng. Sửa bất cứ thứ gì khác trước thì các bài nộp vẫn chờ ở đúng chỗ cũ."),

        h2("2. Bộ bằng chứng"),
        p("Bốn mảnh bằng chứng được thu thập từ buổi tổng duyệt. Bài trắc nghiệm trong bài học này gọi chúng theo chữ cái."),
        h3("A. Bản tóm tắt cuối bài kiểm thử của k6"),
        code("text", `
scenarios: exam  160 iterations/s for 2h, spike to 340 iterations/s for 80s at 1h55m

http_req_duration..: avg=120.4ms min=6.2ms med=41.3ms max=6.14s p(90)=58.9ms p(95)=74.0ms p(99)=3.64s
http_req_failed....: 0.00%  0 out of 1,166,412
http_reqs..........: 1,166,412  161.8/s
dropped_iterations.: 0`, "k6 run exam-rehearsal.js, staging, 2 API instances (summary format of recent k6 versions)"),
        h3("B. Trace của POST /api/submissions"),
        code("text", `
span                              at 160/s          deadline spike
                                  p50 / p95         p50 / p95
POST /api/submissions             41 ms / 68 ms     3.05 s / 5.83 s
  auth + validate                  2 ms /  4 ms      2 ms /  4 ms
  db.pool.acquire                  0 ms /  1 ms     3.01 s / 5.79 s
  tx: INSERT submissions           4 ms /  9 ms      5 ms / 11 ms
  tx: PUT source to storage       27 ms / 44 ms     28 ms / 46 ms
  tx: enqueue judge job            1 ms /  2 ms      1 ms /  3 ms
  tx: COMMIT                       2 ms /  4 ms      2 ms /  5 ms`, "OpenTelemetry traces, server side, grouped by span name"),
        h3("C. Metric"),
        code("text", `
                                  at 160/s          deadline spike
submissions accepted per second   160               316
API CPU (2 instances, average)    21%               40%
DB pool per instance (max 6)      3.0 in use        6 in use all the time
requests waiting for the pool     0                 grows to 1,920
mean connection hold time         38 ms             38 ms
PostgreSQL CPU                    15%               31%`, "Grafana, staging"),
        h3("D. Hàng đợi judge"),
        code("text", `
judge queue depth      < 100 at 160/s; grows to 11,600 during the spike; < 100 again at 12:04
judge workers busy     85% at 160/s; 100% from 11:55 to 12:04
grading time           1.6 s per submission (asynchronous: the learner gets "Submission received" first)`, "judge service dashboard"),

        h2("3. Đọc bằng chứng"),
        p("Hãy đọc từng mảnh theo những gì nó **cho thấy**, và viết một dòng cho mỗi mảnh trước khi bạn nối chúng lại:"),
        bullets([
            "**A** là bản tóm tắt của 1,17 triệu request, trong đó đợt spike và phần hậu quả của nó chỉ là một phần nhỏ. Trung bình và p95 trông khỏe mạnh; p99 bằng 3,64 s và max bằng 6,14 s nói rằng vài phần trăm request đã có một trải nghiệm rất khác. Không có gì thất bại, vì không có gì bị timeout: các request chờ rồi thành công.",
            "**B** cho thấy trong đợt spike có một span thay đổi: db.pool.acquire, từ khoảng 0 lên 5,79 s ở p95. Công việc được làm sau khi đã giữ một kết nối (INSERT, PUT, enqueue, COMMIT) mất thời gian gần như ở mức 160/s.",
            "**C** cho thấy pool đầy trong suốt đợt spike, một hàng chờ lớn dần tới 1.920 request, và thông lượng kẹt ở 316 mỗi giây trong khi có 340 đến. CPU của API và database ở mức vừa phải. Thời gian giữ kết nối trung bình là 38 ms bất kể tải.",
            "**D** cho thấy judge cũng bị tụt lại, nhưng judge chạy sau khi người học đã được báo \"Đã nhận bài nộp\". Nó làm chậm phán quyết, không làm chậm việc chấp nhận bài.",
        ]),
        p("Một điều đã rõ: bản tóm tắt trong A không sai, nó chỉ đang trả lời một câu hỏi khác (\"request điển hình trong hai giờ ra sao?\") với câu hỏi quan trọng (\"chuyện gì đã xảy ra với người học lúc deadline?\"). Percentile của cả lần chạy cũng không trả lời được; hãy chia lần chạy theo thời gian và tính riêng đợt spike."),

        h2("4. Giả thuyết: một pool bị giữ quá lâu"),
        p("Một cách hữu ích để lần lượt xem từng tài nguyên là phương pháp USE: với mỗi tài nguyên, kiểm tra **U**tilization (mức sử dụng: nó bận đến đâu), **S**aturation (mức bão hòa: bao nhiêu công việc đang chờ nó) và **E**rrors (lỗi). Bão hòa là tín hiệu quan trọng ở đây, vì chờ đợi là thứ người học cảm nhận. Áp dụng vào bằng chứng:"),
        bullets([
            "**CPU của API:** mức sử dụng 40%, hầu như không có run queue. Không bão hòa.",
            "**Connection pool của DB:** mức sử dụng 100% (6 trên 6 mỗi instance), bão hòa với 1.920 request đang chờ, thời gian chờ acquire 5,79 s ở p95. Bão hòa.",
            "**PostgreSQL:** CPU 31%, 12 kết nối đang hoạt động, INSERT 11 ms ở p95. Không bão hòa.",
            "**Object storage:** PUT mất cùng thời gian ở cả hai mức tải. Không bão hòa.",
            "**Worker judge:** mức sử dụng 100%, bão hòa với 11.600 job trong hàng đợi, nhưng không request nộp bài nào chờ chúng.",
        ]),
        p("Pool là tài nguyên duy nhất trên đường đi của request mà ở đó request phải chờ. Little's Law (bài 4.2) nói vì sao nó đầy: số kết nối đang dùng bằng tốc độ request nhân với thời gian mỗi request giữ một kết nối. Với 2 instance x 6 = 12 kết nối và thời gian giữ 38 ms, pool phục vụ được tối đa 12 / 0,038 s = khoảng 316 bài nộp mỗi giây. Đó chính xác là thông lượng trong C. Ở 340 mỗi giây, mỗi giây có thêm 24 request đến nhiều hơn số rời đi; qua 80 giây đó là 1.920 request đang chờ, và request cuối cùng trong số đó chờ sau tất cả những request khác: 1.920 / 316 = khoảng 6 giây."),
        p("Và vì sao thời gian giữ là 38 ms khi INSERT chỉ mất 4 ms? Hãy xem lại B: lệnh PUT code nguồn lên object storage chạy **bên trong** transaction, nên kết nối bị giữ trong lúc API chờ một service khác qua mạng. Database rảnh trong phần lớn thời gian mà kết nối được dành riêng cho nó."),
        h3("Loại trừ những lời giải thích sai nhưng hấp dẫn"),
        bullets([
            "**\"CPU chỉ ở mức 40%, vậy API còn dư địa.\"** Một request đang chờ kết nối gần như không dùng CPU. CPU cho bạn biết về một tài nguyên; nó không thể cho thấy việc chờ một tài nguyên khác.",
            "**\"Database chậm.\"** INSERT trong đợt spike nhanh như ở 160/s, và CPU của PostgreSQL là 31%. Một instance database lớn hơn sẽ không thay đổi gì.",
            "**\"Judge là nút thắt cổ chai, nhìn hàng đợi mà xem.\"** Hàng đợi judge là thật và cần mục tiêu riêng (thời gian đến phán quyết), nhưng việc enqueue mất 1-3 ms và việc chấp nhận bài không chờ chấm bài.",
            "**\"Trình tạo tải không theo kịp.\"** dropped_iterations bằng 0 và executor arrival-rate vẫn gửi 340 mỗi giây; việc chờ xảy ra trên server, như B cho thấy.",
        ]),

        h2("5. Tái hiện bằng một step test"),
        p("Một giả thuyết dự đoán được một con số thì kiểm thử được. Nếu pool là nút thắt cổ chai đầu tiên, một step test (tải tăng theo từng bậc) phải cho thấy thời gian chờ pool tăng trước mọi thứ khác, gần mức 316 mỗi giây tính tổng, tức khoảng 158 mỗi giây cho mỗi instance. Team đã chạy một bài như vậy: 2 phút mỗi bậc, cùng tỷ lệ pha trộn request, loại bỏ warm-up như ở bài 3.1."),
        code("text", `
offered/s  achieved/s  submit p95  pool wait p95  pool in use  API CPU  judge busy
   100        100.0       66 ms        0 ms          1.9/6       16%       53%
   160        160.0       68 ms        1 ms          3.0/6       21%       85%
   220        219.9       79 ms        9 ms          4.2/6       28%      100%
   280        279.3      208 ms      140 ms          5.3/6       35%      100%
   340        315.8      5.52 s      5.40 s          6.0/6       40%      100%`, "step test, staging, 2 API instances"),
        p("Ở 280 mỗi giây (140 mỗi instance), p95 của thời gian chờ pool đã là 140 ms: các request xếp hàng chờ kết nối trước khi pool đạt 100% tính trung bình, vì các lượt đến dồn thành từng đợt. CPU ở mức 35% và vẫn tăng chậm. Các worker judge trông \"tệ hơn\" (bận 85% ở 160 mỗi giây, 100% từ 220), và đó chính là lý do việc xếp hạng tài nguyên theo mức sử dụng chọn nhầm tài nguyên."),
        callout("info", "\"Đầu tiên\" nghĩa là gì",
            "Nút thắt cổ chai đầu tiên là tài nguyên bão hòa ở mức tải thấp nhất, không phải tài nguyên có mức sử dụng cao nhất hay con số lớn nhất ở bậc trên cùng. Ở bậc cuối của một bài kiểm thử, mọi thứ phía sau nút thắt cổ chai đầu tiên cũng có thể trông bão hòa, hoặc trông rảnh vì nút thắt cổ chai đầu tiên giới hạn lượng công việc tới được nó. Hãy đọc bảng theo bậc từ dưới lên: bậc thấp nhất mà ở đó request bắt đầu chờ một tài nguyên chỉ ra tên tài nguyên đó."),

        h2("6. Chọn cách sửa"),
        p("Hãy viết ra điều mà cách sửa phải đạt được trước khi so sánh các lựa chọn: chấp nhận 340 bài nộp mỗi giây (408 khi tính cả biên sai số của dự báo) với p95 của việc chấp nhận bài dưới 2 s, mà không đẩy vấn đề sang database. Sau đó kiểm tra từng ứng viên theo điều đó:"),
        bullets([
            "**Tăng timeout của acquire.** Request chờ lâu hơn thay vì thất bại; hàng chờ vẫn lớn lên không giới hạn chừng nào lượt đến còn vượt 316 mỗi giây. Nó thay đổi triệu chứng, không thay đổi năng lực xử lý.",
            "**Một pool lớn hơn (6 lên 12 mỗi instance).** Năng lực xử lý tăng gấp đôi lên khoảng 630 mỗi giây, và PostgreSQL còn chỗ cho 24 kết nối. Một biện pháp giảm thiểu nhanh hợp lệ, nhưng mỗi kết nối vẫn bị giữ 38 ms mà phần lớn là chờ mạng, và lần tăng tải tiếp theo lại cần thêm kết nối.",
            "**Thêm instance API.** Mỗi instance mang theo pool riêng, nên năng lực xử lý cũng tăng; cùng sự đánh đổi như một pool lớn hơn, và thêm instance thì tốn thêm tiền cho một tài nguyên không phải là vấn đề.",
            "**Đưa PUT ra khỏi transaction.** Upload code nguồn trước, rồi mới mở transaction, insert hàng kèm object key và commit. Thời gian giữ giảm từ 38 ms xuống khoảng 10 ms và cũng 12 kết nối đó phục vụ khoảng 1.200 mỗi giây. Cách này loại bỏ nguyên nhân. Nó cần cẩn thận với các lỗi: một lần upload mà transaction sau đó thất bại sẽ để lại một object mồ côi, nên một job dọn dẹp xóa các object không có hàng tương ứng sau một ngày.",
        ]),
        p("Team đã chọn cách cuối cùng, với pool lớn hơn làm phương án dự phòng nếu thay đổi không kịp hoàn thành. Giờ hãy kiểm chứng, bắt đầu từ bằng chứng lẽ ra đã cho thấy vấn đề."),

        challenge("chal_quiz_qpr_321"),

        h2("7. Thử thách: sửa công cụ tìm nút thắt cổ chai"),
        p("Để phân tích này lặp lại được trước mỗi kỳ thi, team có một script, tools/perf/bottleneck.py, đọc một step test (theo từng bậc và từng tài nguyên: mức sử dụng trung bình và các mẫu thời gian chờ của request) và chỉ ra nút thắt cổ chai đầu tiên. Trên step test ở trên nó đã cho câu trả lời sai: nó báo db_pool ở 340 mỗi giây, bậc cuối cùng, và liệt kê judge_workers là bão hòa. Hãy sửa nó để nó tuân theo quy tắc trong phần mô tả: bão hòa là p95 thời gian chờ vượt giới hạn, không bao giờ là mức sử dụng, và một tài nguyên bão hòa kể từ tốc độ thấp nhất mà điều đó xảy ra."),
        challenge("chal_coding_qpr_322"),

        h2("8. Cách kiểm chứng cách sửa"),
        bullets([
            "**Cơ chế trước tiên.** Trong các trace, span PUT giờ nằm trước BEGIN, và metric thời gian giữ của pool ghi khoảng 10 ms. Nếu thời gian giữ không đổi thì cách sửa chưa có hiệu lực, dù độ trễ nói gì đi nữa.",
            "**Chạy lại step test.** Chạy cùng các bậc, và thêm các bậc trên 340 (400, 480, 560). Thời gian chờ pool phải ở gần 0 cho tới hết 408 mỗi giây; nút thắt cổ chai đầu tiên đã dời đi, và bảng theo bậc cho bạn biết nó dời tới đâu.",
            "**Đợt spike, đo riêng.** Chạy lại buổi tổng duyệt và tính percentile của riêng window của đợt spike (hoặc gắn tag cho đợt spike thành một scenario k6 riêng với threshold riêng, ví dụ p(95)<2000 trên đợt spike). Trung bình của cả lần chạy không phải là bằng chứng: lần đầu nó đã che giấu sự cố.",
            "**Xử lý lỗi.** Trong một bài kiểm thử, hãy kill kết nối database giữa lần upload và lệnh INSERT, và kiểm tra rằng job dọn dẹp xóa object mồ côi.",
        ]),
        code("javascript", `
// exam-rehearsal.js (excerpt): the spike is its own scenario with its own threshold
export const options = {
  scenarios: {
    exam:  { executor: "constant-arrival-rate", rate: 160, timeUnit: "1s", duration: "2h",
             preAllocatedVUs: 400, exec: "submit" },
    spike: { executor: "constant-arrival-rate", rate: 180, timeUnit: "1s", duration: "80s",
             startTime: "1h55m", preAllocatedVUs: 2000, exec: "submit" }, // 160 + 180 = 340/s
  },
  thresholds: {
    "http_req_duration{scenario:spike}": ["p(95)<2000", "max<3000"],
    "http_req_duration{scenario:exam}":  ["p(95)<2000"],
  },
};`, "exam-rehearsal.js (check the scenarios docs of your k6 version)"),

        h2("9. Lỗi thường gặp khi săn tìm nút thắt cổ chai"),
        bullets([
            "**Tin vào trung bình của một lần chạy dài.** Một sự cố ngắn mà nghiêm trọng biến mất trong hàng giờ traffic yên ả. Cách nhận ra: một p99 hoặc max cao hơn hẳn trung bình; khi đó hãy chia lần chạy theo thời gian.",
            "**Xếp hạng tài nguyên theo mức sử dụng.** Một pool judge được dựng để luôn bận, hoặc một cache ở mức 95%, có thể được dùng hết mà không bắt ai phải chờ. Cách nhận ra: hỏi \"ai chờ tài nguyên này, và chờ bao lâu?\" rồi nhìn vào thời gian chờ hoặc độ dài hàng đợi.",
            "**Đọc bậc trên cùng.** Ở mức tải cao nhất, mọi thứ đều trông tệ. Cách nhận ra: tìm bậc thấp nhất mà ở đó thời gian chờ của một tài nguyên vượt giới hạn.",
            "**Sửa một tài nguyên phía sau.** Một database lớn hơn với cùng pool và cùng thời gian giữ vẫn cho đúng 316 mỗi giây. Cách nhận ra: cách sửa được đề xuất không thay đổi con số mà Little's Law đưa ra cho nút thắt cổ chai đầu tiên.",
            "**Tăng timeout hoặc số lần thử lại.** Chúng biến thời gian chờ thành thời gian chờ dài hơn và biến các lần thử lại thành thêm lượt đến. Cách nhận ra: thông lượng ở bậc trên cùng không đổi sau \"cách sửa\".",
        ]),

        h2("10. Tóm tắt"),
        numbered([
            "Nút thắt cổ chai đầu tiên là tài nguyên mà ở đó request bắt đầu chờ ở mức tải thấp nhất. Tìm nó từ mức bão hòa (thời gian chờ, độ dài hàng đợi) của từng tài nguyên, không phải từ trung bình, mức sử dụng hay CPU.",
            "Kiểm tra giả thuyết bằng con số: Little's Law biến kích thước pool và thời gian giữ thành một thông lượng tối đa, và một step test phải cho thấy thời gian chờ tăng ở gần tốc độ đó.",
            "Một cách sửa phải thay đổi con số giới hạn (ở đây là thời gian giữ), và bằng chứng là metric của cơ chế cộng với percentile mà người dùng thấy được trong đúng khoảng thời gian gây đau, không bao giờ là trung bình của cả lần chạy.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Brendan Gregg, \"The USE Method\" - brendangregg.com/usemethod.html",
            "Marc Brooker, \"Little's Law\" - brooker.co.za/blog/2018/06/20/littles-law.html",
            "Tài liệu Grafana k6: scenarios, arrival-rate executors, thresholds on tagged sub-metrics - grafana.com/docs/k6/latest/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết báo cáo sự cố",
            "Viết báo cáo cho buổi rà soát mức sẵn sàng cho kỳ thi trong tối đa mười lăm dòng: người học đã thấy gì (kèm thời điểm từ kênh hỗ trợ), vì sao báo cáo hằng tuần ghi 120 ms, tác động (bao nhiêu bài nộp chờ hơn 2 s, lấy từ window của đợt spike), nút thắt cổ chai đầu tiên và tốc độ mà nó xuất hiện, nguyên nhân gốc trong một câu, bằng chứng loại trừ CPU, database và judge, cách sửa cùng sự đánh đổi của nó (object mồ côi), nó sẽ được kiểm chứng như thế nào, và hai việc tiếp theo - ví dụ một threshold chỉ dành cho đợt spike trong buổi tổng duyệt và một mục tiêu cho thời gian đến phán quyết. Gắn mỗi khẳng định với một mảnh bằng chứng, từ A đến D, hoặc với step test."),
    ],
});
