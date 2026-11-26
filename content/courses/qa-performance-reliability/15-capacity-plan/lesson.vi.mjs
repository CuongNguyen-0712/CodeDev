// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Kế hoạch năng lực tải bạn bảo vệ được",
    description:
        "Kế hoạch năng lực tải lần trước lấy 340 request mỗi giây chia cho 40% CPU và hứa 850; endpoint nộp bài sập ở 340. Hãy viết lại kế hoạch ngày thi với bằng chứng đứng sau từng con số: một dự báo 340 bài nộp/s từ kỳ thi trước, một khoảng dự trữ cho sai số của dự báo lấy từ các dự báo trước đây, năng lực xử lý mỗi instance từ điểm uốn của một step test, Little's Law cho connection pool và sandbox chấm bài, dư địa kèm lý do nêu rõ cho từng khoảng dự trữ, N+1, một giới hạn tiếp nhận, và một lần chạy xác nhận ở tải thiết kế với một đơn vị bị gỡ ra.",

    scenario: {
        role: "Kỹ sư QA phụ trách các bài kiểm thử hiệu năng, nền tảng học CodeDev",
        problem:
            "Hai tuần trước kỳ thi ngày 2026-11-12, trưởng nhóm sản phẩm hỏi đúng câu hỏi mà khóa học này bắt đầu: \"Hệ thống có chịu nổi vào ngày thi không, ta cần bao nhiêu máy, và bạn chắc đến mức nào?\" Kế hoạch năng lực tải của kỳ thi mùa xuân vẫn còn trên wiki. Nó ghi \"kiểm thử tải ở 340 req/s: CPU của API 40%, nên dàn máy hiện tại xử lý được 850 req/s (dư địa 2,5 lần)\". Kế hoạch đó đã được ký duyệt, và ở 340 request mỗi giây endpoint nộp bài sập trong khi CPU nằm ở mức 40% (bài 3.2). Kế hoạch mới phải trả lời cùng câu hỏi đó bằng những con số mà mỗi con số đều chỉ tới một phép đo ai đó có thể chạy lại.",
    },

    content: [
        h2("1. Sự cố: 340 chia cho 40%"),
        p("Đây là phần lõi của kế hoạch mùa xuân. Nó ngắn, nó trông có vẻ định lượng, và mỗi dòng của nó là một giả định:"),
        code("text", `
Capacity plan - spring exam (approved)
  load test:        340 req/s POST /api/submissions, 2 API instances
  API CPU:          40% average
  capacity:         340 / 0.40 = 850 req/s
  headroom:         850 / 340 = 2.5x  -> no changes needed
  grader:           "scales automatically"`, "capacity-plan-spring.txt"),
        p("Phép chia giả định rằng CPU là tài nguyên cạn trước tiên và rằng độ trễ đi ngang cho tới khi CPU chạm 100%. Cả hai đều không đúng. Nút thắt cổ chai đầu tiên là một connection pool (bài 3.2): request xếp hàng chờ một kết nối trong khi CPU chờ cùng chúng. Năng lực xử lý của một hệ thống là mức tải cao nhất mà ở đó nó vẫn đạt mục tiêu, và con số đó đến từ một bài kiểm thử tải tìm ra điểm uốn (bài 3.3), không phải từ việc ngoại suy một tài nguyên. Dòng grader thì hoàn toàn không có con số nào."),
        p("Một kế hoạch bạn bảo vệ được có hình dạng ngược lại: ít con số, mỗi con số có bằng chứng và một cách kiểm tra lại, và một lý do nêu rõ cho từng khoảng dự trữ cộng thêm."),

        h2("2. Đọc bằng chứng bạn đã có"),
        p("Phần lớn đầu vào đã có sẵn từ các bài học trước và từ kỳ thi trước. Hãy thu thập chúng trước, kèm nguồn, rồi mới tính bất cứ thứ gì:"),
        code("text", `
demand
  last exam (spring): peak 262 submissions/s with 3,700 learners sitting
  this exam: 4,800 learners enrolled                 -> 262 x 4,800 / 3,700 = 340/s
  past forecasts: actual peak beat the forecast by 9% and by 17%

API instance (step test, lesson 3.3, steady state per step, pool of 6, 38 ms hold)
  per instance  100/s  110/s  120/s  130/s  140/s  150/s
  SLI (>=99.5%) 99.9%  99.9%  99.8%  99.7%  99.1%  96.4%
  load balancer: busiest instance received up to 10% above the mean

traces at 340/s (steady state)
  submit holds a DB connection for 38 ms on average
  grading takes 1.6 s on average per submission (sandbox time)

grader node: 24 sandboxes; grading queue wait grows sharply above ~80% busy`, "evidence.txt"),
        p("Có hai điều cần để ý. SLI mỗi instance vẫn đạt mục tiêu 99,5% ở 130/s và gãy trong khoảng từ 140/s đến 150/s: năng lực xử lý đo được mỗi instance là 130/s, với điểm uốn nằm ngay phía trên. Và dự báo không phải là một phỏng đoán: nó nhân mức đỉnh lần trước theo số người học, và lịch sử các dự báo trước đây cho biết một dự báo như vậy thường sai đến đâu."),

        h2("3. Ý tưởng cốt lõi: nhu cầu, năng lực xử lý mỗi đơn vị, và khoảng dự trữ có lý do"),
        h3("Nhu cầu: một dự báo cộng với sai số của chính nó"),
        p("Mức đỉnh dự báo là 340 bài nộp/s. Hai dự báo gần nhất bị vượt 9% và 17%, nên kế hoạch cộng thêm 20% cho sai số của dự báo: **tải thiết kế** là 340 x 1,2 = 408 bài nộp/s. Đó là một khoảng dự trữ có lý do. \"Nhân đôi cho chắc\" là một khoảng dự trữ không có lý do: nó tốn gấp đôi số máy mà vẫn không nói được như thế đã đủ chưa."),
        h3("Năng lực xử lý mỗi đơn vị: đo tại mục tiêu"),
        p("Một đơn vị là bất cứ thứ gì bạn bổ sung thêm: một instance API, một node chấm bài, một kết nối trong pool. Năng lực xử lý của nó là mức tải cao nhất mà ở đó step test vẫn đạt mục tiêu, ở đây là 130/s mỗi instance API. Hãy lập kế hoạch dưới mức đó, với các lý do nêu rõ:"),
        bullets([
            "**Cân bằng tải không đều.** Instance bận nhất nhận tới 10% trên mức trung bình trong bài kiểm thử.",
            "**Các lần chạy dao động.** Cùng một bậc đo vào những ngày khác nhau sẽ khác nhau (bài 4.1); một kế hoạch cần lần chạy tốt nhất mới đứng vững thì mong manh.",
            "**Staging không phải production.** Bài kiểm thử là mức trần cho production (bài 5.1).",
        ]),
        p("CodeDev lập kế hoạch ở **100/s mỗi instance API**: với độ lệch 10%, instance bận nhất thấy 110/s, vẫn thấp hơn 20/s so với mức 130/s đo được."),
        h3("Little's Law cho pool và worker"),
        p("Với bất cứ thứ gì giữ một slot trong khi làm việc, Little's Law (bài 4.2) cho số slot bận trung bình: **L = lambda x W**, tốc độ đến nhân với thời gian giữ."),
        bullets([
            "**Kết nối database.** 408/s x 0,038 s = 15,5 kết nối bận trung bình trên cả dàn. Chia cho số instance còn lại sau khi một instance hỏng (5 trên 6), khoảng 3,1 mỗi instance so với một pool 6 kết nối. Little's Law cho giá trị trung bình, không phải các đợt dồn dập, nên bằng chứng rằng pool đủ lớn là thời gian chờ pool trong lần chạy xác nhận, không phải riêng phép chia này.",
            "**Sandbox chấm bài.** 408/s x 1,6 s = 652,8 sandbox bận trung bình. Bận tối đa 80% (trên mức đó thời gian chờ hàng đợi tăng vọt) nghĩa là 652,8 / 0,8 = 816 sandbox, tức 34 node, mỗi node 24 sandbox.",
            "**Các pool nhân lên với nhau.** 6 instance x 6 kết nối = 36 kết nối mà pooler và PostgreSQL phải chấp nhận. Hãy đối chiếu con số đó với giới hạn của chúng; một kế hoạch thêm instance API có thể làm sập chính database mà nó không hề nhắc tới.",
        ]),
        h3("Vì sao dùng một mức trần sử dụng mà không phải 100%"),
        p("Gần mức bão hòa, thời gian chờ tăng nhanh hơn tải rất nhiều. Trong mô hình hàng đợi đơn giản nhất (một server, lượt đến ngẫu nhiên), thời gian chờ trung bình trong hàng đợi là `rho / (1 - rho)` lần thời gian phục vụ ở mức sử dụng `rho`: 4 lần thời gian phục vụ ở 80%, 9 lần ở 90%, 19 lần ở 95%. Các hệ thống thật khác nhau ở đường cong chính xác, đó là lý do mức trần đến từ điểm uốn bạn đo được, nhưng hình dạng đó là lý do không kế hoạch nào cho một hàng đợi chạy gần 100%."),
        h3("Khả năng chịu hỏng hóc và một giới hạn tiếp nhận"),
        bullets([
            "**N+1.** Dàn máy phải giữ được tải thiết kế khi mất một đơn vị, vì một ngày nào đó một node sẽ hỏng hoặc được deploy lại đúng giờ bận nhất. 408/s cần 5 instance API ở 100/s; kế hoạch có **6**. Mất một node chấm bài để lại 33 x 24 = 792 sandbox, bận 82%: vẫn trong điểm uốn, nên 34 node đã bao được trường hợp đó.",
            "**Một giới hạn tiếp nhận (admission limit) trên mức kế hoạch, dưới năng lực xử lý đã được chứng minh.** Vượt quá kế hoạch, nền tảng nên từ chối nhanh (`503` kèm `Retry-After`) thay vì sụp đổ với tất cả mọi người. Giới hạn là **480/s** với một hạn mức ngắn cho đợt dồn dập: trên tải thiết kế 408/s, và dưới mức 500/s mà 5 instance còn sống gánh được ở giới hạn lập kế hoạch. Bài 5.1 đã cho thấy một giới hạn ở 350/s gây ra gì ở mức đỉnh 340/s.",
        ]),
        callout("warning", "Đừng chồng các khoảng dự trữ lên nhau một cách mù quáng",
            "Mỗi khoảng dự trữ ở trên bao một rủi ro khác nhau: sai số của dự báo, cân bằng tải không đều, nhiễu giữa các lần chạy, một đơn vị hỏng, hàng chờ khi gần bão hòa. Nhân năm \"hệ số an toàn\" 1,5 với nhau cho ra 7,6 lần số máy và che mất việc mỗi hệ số bao rủi ro nào. Hãy liệt kê từng khoảng dự trữ kèm rủi ro nó bao và bằng chứng cho độ lớn của nó; nếu hai khoảng bao cùng một rủi ro, hãy giữ một."),
        h3("Khi nào không nên lập kế hoạch chính xác đến mức này"),
        bullets([
            "**Khi traffic nhỏ.** Một service ở 5 request/s trên hai instance cần N+1 và một phép kiểm tra sơ bộ, không cần Little's Law cho từng pool.",
            "**Để thay cho bằng chứng về autoscaling.** Nếu dàn máy tự động scale, kế hoạch vẫn cần thời gian scale lên (một node chấm bài mất 4 phút để khởi động không thể hấp thụ một đợt dồn dập kéo dài 2 phút) và những giới hạn không scale được, chẳng hạn kết nối database.",
            "**Từ một lần chạy duy nhất.** Một step test là một điểm khởi đầu. Một kế hoạch sẽ được ký duyệt cần các con số được tái lập, hoặc ít nhất là biết được nhiễu giữa các lần chạy (bài 4.1).",
        ]),

        h2("4. Ví dụ chi tiết: kế hoạch dưới dạng code, kèm bằng chứng"),
        p("Hãy giữ phép tính trong một script để kế hoạch được tính lại, chứ không phải gõ lại, khi một số đo thay đổi. Mỗi đầu vào là một con số đo được kèm một comment nói nó đến từ đâu:"),
        code("python", `
import math


def ceil_up(x):
    # round first: float results land a hair off whole numbers (408 * 1.6 is
    # 652.8000000000001), and ceil() of 34.000000001 would buy a 35th node
    return math.ceil(round(x, 6))


def capacity_plan(e):
    design_rps = round(e["forecast_peak_rps"] * (1 + e["forecast_error"]))
    api = ceil_up(design_rps / e["api_rps_per_instance"]) + 1          # N + 1
    per_instance_after_loss = design_rps / (api - 1) * (1 + e["lb_skew"])
    busy_conns = design_rps * e["db_hold_s"] / (api - 1)               # Little's Law, per instance
    busy_sandboxes = design_rps * e["grading_s"]                       # Little's Law, whole fleet
    nodes = ceil_up(busy_sandboxes / e["sandbox_util_max"] / e["sandboxes_per_node"])
    return {
        "design_rps": design_rps,
        "api_instances": api,
        "busiest_instance_rps_after_loss": round(per_instance_after_loss, 1),
        "busy_db_conns_per_instance": round(busy_conns, 1),
        "db_conns_total": api * e["pool_per_instance"],
        "busy_sandboxes": round(busy_sandboxes, 1),
        "grader_nodes": nodes,
        "sandbox_util_one_node_lost": round(busy_sandboxes / ((nodes - 1) * e["sandboxes_per_node"]), 3),
    }


evidence = {
    "forecast_peak_rps": 340,       # last exam 262/s with 3,700 learners; 4,800 enrolled now
    "forecast_error": 0.20,         # last two exams beat their forecast by 9% and 17%
    "api_rps_per_instance": 100,    # step test: SLI held to 130/s per instance, broke at 150/s
    "lb_skew": 0.10,                # busiest instance got 10% above the mean in the test
    "db_hold_s": 0.038,             # mean connection hold time of a submit, from traces
    "pool_per_instance": 6,         # the pool size the step test ran with
    "grading_s": 1.6,               # mean grading time in the steady state at 340/s
    "sandboxes_per_node": 24,
    "sandbox_util_max": 0.80,       # queue wait grows fast above this, see the knee test
}
plan = capacity_plan(evidence)
for k, v in plan.items():
    print(f"{k:34} {v}")
assert plan["api_instances"] == 6 and plan["grader_nodes"] == 34`, "capacity_plan.py"),
        code("text", `
design_rps                         408
api_instances                      6
busiest_instance_rps_after_loss    89.8
busy_db_conns_per_instance         3.1
db_conns_total                     36
busy_sandboxes                     652.8
grader_nodes                       34
sandbox_util_one_node_lost         0.824`, "output"),
        p("Kế hoạch gửi tới trưởng nhóm sản phẩm là cùng những con số đó dưới dạng một bảng, mỗi quyết định một hàng, mỗi hàng kèm bằng chứng và cách kiểm tra lại:"),
        code("text", `
number               value      evidence                                     recheck
design load          408/s      forecast 340/s (262/s x 4,800/3,700)         actual peak after the exam
                                + 20% (past forecasts off by 9%, 17%)
API instances        6          100/s per instance; step test held 130/s,    step test per instance
                                broke at 150/s; 10% balancing skew; N+1      before each exam
DB connections       6 x 6      15.5 busy on average (408 x 0.038 s);        pool wait p95 in the
                                pooler and PostgreSQL accept 36 + admin      validation run
grader nodes         34 x 24    652.8 busy (408 x 1.6 s) at <= 80%;          queue wait at design load
                                82% with one node lost                       with one node removed
admission limit      480/s      > 408 design, < 500 = 5 x 100 after a loss   rejected share in the run`, "capacity-plan-exam-2026-11-12.txt"),

        challenge("chal_quiz_qpr_531"),

        h2("5. Cách kiểm chứng kế hoạch"),
        bullets([
            "**Chạy tải thiết kế trên topology đã lên kế hoạch, bớt đi một.** Một bài kiểm thử constant-arrival-rate ở 408/s (script của bài 5.1 với `RATE=408`) với một instance API và một node chấm bài bị dừng, dưới dạng một thí nghiệm chaos có điều kiện dừng (bài 5.2). Đạt nghĩa là SLI nộp bài đạt mục tiêu của kỳ thi ở steady state, p95 thời gian chờ pool vẫn nhỏ, và hàng đợi chấm bài drain hết trong vài phút sau đỉnh tải.",
            "**Đẩy vượt kế hoạch một lần.** Một bậc ngắn lên 480/s rồi 520/s cho thấy giới hạn tiếp nhận hoạt động: trên 480/s các request dư ra nhận response `503` nhanh kèm `Retry-After`, và SLI của các request được tiếp nhận vẫn giữ được. Một cú sụp đổ thay cho một lần từ chối gọn gàng là một phát hiện.",
            "**Theo dõi các chỉ báo sớm trong ngày thi.** Thời gian chờ pool, độ sâu hàng đợi chấm bài và tỷ lệ bị limiter từ chối nhúc nhích trước SLI vài phút. Hãy thống nhất trước các ngưỡng kích hoạt, ví dụ: hàng đợi chấm bài trên 2.000 job trong 2 phút thì thêm 4 node chấm bài (chúng mất khoảng 4 phút để khởi động).",
            "**Khép vòng sau kỳ thi.** So sánh mức đỉnh thực tế với dự báo và mức tải thực tế mỗi instance với kế hoạch. Khoảng dự trữ cho sai số của dự báo trong kế hoạch tiếp theo đến từ phép so sánh này.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Năng lực xử lý suy từ mức sử dụng của một tài nguyên.** \"CPU 40%, vậy dư địa 2,5 lần\". Cách nhận ra: kế hoạch có một phép chia cho một mức sử dụng; hãy thay nó bằng điểm uốn của một step test tại mục tiêu.",
            "**Một dự báo không kèm sai số.** Kế hoạch định cỡ cho đúng 340/s. Cách nhận ra: không khoảng dự trữ nào gắn với việc các dự báo trước đây sai đến đâu.",
            "**Khoảng dự trữ không có lý do.** \"x2 cho chắc\", đôi khi lặp lại vài lần. Cách nhận ra: một hệ số trong kế hoạch không truy ngược được về một rủi ro và một phép đo.",
            "**Chỉ định cỡ những gì bạn nhìn thấy.** Sáu instance API mỗi cái mở 50 kết nối tới một database chỉ chấp nhận 200. Cách nhận ra: kế hoạch không hề nhắc tới các tài nguyên dùng chung đứng sau những đơn vị nó thêm vào.",
            "**Không có trường hợp hỏng hóc.** Dàn máy chỉ vừa tải thiết kế khi mọi đơn vị đều đang chạy. Cách nhận ra: lần chạy xác nhận dùng topology đầy đủ; hãy chạy lại với một đơn vị bị gỡ ra.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Năng lực xử lý là mức tải cao nhất mà ở đó mục tiêu vẫn được giữ, đo bằng một step test, không phải lấy tải chia cho mức sử dụng của một tài nguyên: CPU ở 40% không nói gì về cái pool hỏng trước tiên.",
            "Lập kế hoạch từ bằng chứng: tải thiết kế = dự báo cộng sai số đo được của nó (340 lên 408/s), các đơn vị ở một giới hạn lập kế hoạch dưới điểm uốn đo được (100 so với 130/s mỗi instance), Little's Law cho pool và sandbox, một mức trần sử dụng, N+1 và một giới hạn tiếp nhận, mỗi khoảng dự trữ kèm rủi ro nó bao.",
            "Kiểm chứng kế hoạch bằng một bài kiểm thử tải ở tải thiết kế với một đơn vị bị gỡ ra, theo dõi các chỉ báo sớm với các ngưỡng kích hoạt đã thống nhất trong ngày thi, và so sánh dự báo với thực tế sau đó để các khoảng dự trữ của kế hoạch tiếp theo đến từ dữ liệu.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Marc Brooker, \"Telling Stories About Little's Law\" - brooker.co.za/blog/2018/06/20/littles-law.html",
            "Tài liệu Grafana k6: các executor constant-arrival-rate và ramping-arrival-rate - grafana.com/docs/k6/latest/",
            "wrk2 README: measuring latency at a constant throughput - github.com/giltene/wrk2",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết kế hoạch năng lực tải ngày thi cho GET /api/leaderboard, vốn có mục tiêu p95 300 ms. Ước lượng mức đỉnh của nó từ dự báo nộp bài (mỗi lượt nộp bài khiến trang kết quả làm mới bảng xếp hạng một lần, và người học cũng tự tải lại nó), đo hoặc giả định một điểm uốn mỗi instance và một tỷ lệ hit của cache, dùng Little's Law cho các kết nối database mà các lượt cache miss cần, rồi thêm N+1. Đặt mọi con số vào một bảng kèm bằng chứng và cách kiểm tra lại, như ở mục 4. Sau đó liệt kê những con số nào là giả định chứ không phải số đo, và bài kiểm thử tải sẽ thay thế từng con số đó."),
    ],
});
