// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Loại bỏ warm-up trước khi so sánh",
    description:
        "Một pull request khẳng định POST /api/submissions nhanh hơn 40% ở p95, nhưng baseline của nó chạy trên các pod vừa được deploy 90 giây trước còn candidate thì chạy trên các pod đã nóng. Bạn sẽ học warm-up đến từ đâu (connection pool, JIT, cache, autoscaling), khi nào độ trễ lúc khởi động nguội chính là thứ bạn nên đo, cách tìm điểm kết thúc của warm-up bằng một quy tắc ai cũng chạy lại được (các window, một giá trị tham chiếu, một dải mà lần chạy phải nằm trong đó), và cách thiết kế các bài kiểm thử tải có warm-up tách khỏi phép đo.",

    scenario: {
        role: "Kỹ sư QA / hiệu năng review một pull request về hiệu năng, nền tảng học CodeDev",
        problem:
            "PR #1047 \"submissions: batch the judge enqueue\" viết: \"p95 của POST /api/submissions 410 ms -> 246 ms (-40%), xem các lần chạy k6 base-0412 và cand-0413.\" Hai người review đã phê duyệt. Bạn để ý rằng base-0412 bắt đầu 90 giây sau một lần deploy thay toàn bộ pod API, và cand-0413 chạy trên cùng các pod đó năm phút sau khi base-0412 kết thúc. Trước ngày thi, team muốn biết thay đổi này có thực sự làm việc nộp bài nhanh hơn không.",
    },

    content: [
        h2("1. Sự cố: một mức cải thiện 40% không ai tái hiện được"),
        p("Team judge của CodeDev đã thay đổi cách POST /api/submissions đưa một bài nộp mới vào hàng đợi judge: thay vì một lời gọi enqueue cho mỗi bài nộp, giờ API gộp các enqueue thành lô mỗi 5 ms. Pull request đi kèm số liệu, một thói quen tốt, và các con số trông thuyết phục:"),
        code("text", `
PR #1047 submissions: batch the judge enqueue

Load test: k6, constant-arrival-rate 150 req/s, 5 minutes, POST /api/submissions,
staging (https://api.codedev.test, 4 API pods)

run          build              http_req_duration p(95)
base-0412    main@8c1e2f0       410 ms
cand-0413    pr-1047@51d9a77    246 ms      (-40%)`, "PR description"),
        p("Một tuần sau, thay đổi đã lên production, và các dashboard không cho thấy p95 của việc nộp bài thay đổi chút nào. Ai đó chạy lại candidate trên các pod mới tinh và được 405 ms. Thay đổi vô dụng, production hành xử khác, hay phép so sánh đã hỏng ngay từ đầu? Các timestamp của lần chạy trong log CI trả lời gần hết:"),
        code("text", `
10:02:11  deploy main@8c1e2f0 to staging: 4/4 pods replaced
10:03:41  k6 run base-0412   (5 min)
10:08:44  base-0412 finished
10:09:30  deploy pr-1047@51d9a77: rolling config reload, pods NOT restarted (feature flag)
10:13:40  k6 run cand-0413   (5 min)`, "CI log, staging"),
        p("Baseline bắt đầu 90 giây sau khi mọi pod được thay. Candidate bắt đầu trên cùng các pod đó sau khi chúng đã phục vụ 45.000 request. Dù thay đổi đã làm gì, hai lần chạy không xuất phát từ cùng một trạng thái."),

        h2("2. Đọc bằng chứng: lần chạy không phải là một con số"),
        p("Một percentile của cả lần chạy che giấu việc các request chậm xảy ra **khi nào**. Hãy chia mỗi lần chạy thành các window cố định 30 giây và tính p95 của từng window từ các mẫu thô (nearest-rank, như ở mọi nơi trong khóa học này):"),
        code("text", `
window (s)   0-30  30-60  60-90  90-120  120-150  150-180  180-210  210-240  240-270  270-300
base-0412    2140    880    412     251      236      244      231      240      238      235
cand-0413     262    241    236     229      238      232      230      235      231      233
                                                                                  p95 in ms`, "per-window p95, 150 req/s, about 4,500 requests per window"),
        p("Hãy đọc từng dòng một:"),
        bullets([
            "**base-0412** bắt đầu ở 2,1 s và giảm qua ba window. Từ giây 90 trở đi nó dao động giữa 231 và 251 ms và ở yên đó.",
            "**cand-0413** gần như không có độ dốc: 262 ms ở window đầu tiên, sau đó 229-241 ms.",
            "**Từ giây 90 trở đi, hai lần chạy chồng lên nhau.** Base dao động giữa 231 và 251 ms, candidate giữa 229 và 241 ms. Một khác biệt vài phần trăm có thể là thật hoặc có thể là nhiễu (bài 4.1 nói về cách phân biệt hai trường hợp đó), nhưng nó không hề gần với 40%.",
        ]),
        p("Vậy con số -40% trong pull request phần lớn là chi phí của 90 giây đầu tiên sau một lần deploy, bị gán cho một thay đổi code tình cờ được đo trên các pod đã nóng. Việc gộp lô có thể vẫn có ích; bằng chứng này không nói được điều đó."),

        h2("3. Warm-up đến từ đâu, và khi nào nó chính là thứ cần đo"),
        p("Ngay sau khi khởi động, một service chậm hơn vì những lý do không liên quan gì tới code đang được kiểm thử. Trên CodeDev API, các nghi phạm quen thuộc là:"),
        bullets([
            "**Connection pool được lấp đầy một cách lười biếng.** Pool PostgreSQL bắt đầu với vài kết nối và mở phần còn lại khi có tải; mỗi kết nối mới tốn một lần handshake TCP và TLS cộng với xác thực, hàng chục mili giây trong lúc các request chờ.",
            "**Runtime biên dịch code nóng.** Node.js (V8) và JVM bắt đầu bằng việc thông dịch rồi tối ưu những hàm chạy thường xuyên. Vài nghìn request đầu tiên chạy code chậm hơn.",
            "**Cache bắt đầu rỗng.** Các cache trong process (metadata khóa học, định nghĩa ca kiểm thử của judge), buffer cache của database và page cache của hệ điều hành đều được lấp đầy từ những request đầu tiên.",
            "**Nền tảng phản ứng.** Một autoscaler thêm pod trong phút đầu, một load balancer tăng traffic từ từ tới các pod mới, DNS và service discovery dần ổn định.",
            "**Trình tạo tải cũng warm-up.** Các kết nối, TLS session và người dùng ảo của chính nó khởi động trong những giây đầu.",
        ]),
        p("Không cái nào trong số này là nhiễu theo nghĩa thống kê: chúng đẩy độ trễ lên một cách có hệ thống, trong một khoảng thời gian phụ thuộc vào trạng thái mà lần chạy xuất phát. Đó là lý do trạng thái xuất phát phải giống nhau cho mọi lần chạy bạn so sánh, hoặc warm-up phải được cắt khỏi cả hai."),
        callout("info", "Khi nào không nên loại bỏ warm-up",
            "Độ trễ lúc khởi động nguội là độ trễ thật với ai đó. Vào ngày thi, mỗi lần deploy, mỗi pod autoscaler thêm vào và mỗi lần khởi động lại sau một crash đều phục vụ phút đầu tiên trong trạng thái nguội, cho người học thật. Nếu câu hỏi là \"người học thấy gì ngay sau một lần deploy?\" hoặc \"một pod mới nhận traffic nhanh đến đâu?\", thì warm-up chính là phép đo: hãy giữ nó, báo cáo nó riêng với mục tiêu riêng, và kiểm thử nó một cách có chủ đích. Điều bạn không được làm là trộn nó vào một con số steady state, hoặc để nó tình cờ quyết định một phép so sánh giữa hai build."),
        p("Còn một lý do thứ hai để nghiêm khắc: một khi bạn bắt đầu cắt dữ liệu khỏi các lần chạy, rất dễ bị cám dỗ cắt bất cứ thứ gì làm kết quả trông đẹp hơn. Cách phòng vệ là một quy tắc được viết ra **trước khi** bạn nhìn vào phép so sánh và được áp dụng giống nhau cho cả hai lần chạy."),

        challenge("chal_quiz_qpr_311"),

        h2("4. Một quy tắc warm-up ai cũng chạy lại được"),
        p("\"Bỏ hai phút đầu\" là một quy tắc, nhưng mong manh: base-0412 cần 90 giây, một lần chạy sau một lần failover database có thể cần năm phút, còn một lần chạy trên các pod đã nóng thì không cần gì. Một quy tắc tốt hơn nhìn vào dữ liệu và nói lần chạy ổn định ở đâu. Hãy dựng nó từ bốn quyết định, mỗi quyết định có một lý do:"),
        numbered([
            "**Window, không phải từng request đơn lẻ.** Cắt lần chạy thành các window cố định (ví dụ 10 hoặc 30 giây) theo thời điểm mỗi request được gửi, và tính một p95 cho mỗi window. Một window cần đủ mẫu để p95 của nó có ý nghĩa: ở 150 req/s, một window 30 s có khoảng 4.500 mẫu. Các window không có mẫu bị bỏ qua, không bị coi là bằng không.",
            "**Một giá trị tham chiếu lấy từ cuối lần chạy.** Lần chạy ổn định, nếu có ổn định, về phía cuối. Lấy trung vị các p95 theo window của nửa sau lần chạy làm giá trị tham chiếu steady state: dùng trung vị để một window chậm ở cuối lần chạy không làm nó dịch chuyển.",
            "**Một dải, và lần chạy phải nằm trong đó.** Warm-up kết thúc ở window đầu tiên mà sau đó **mọi** window đều nằm trong phạm vi, chẳng hạn, 20% quanh giá trị tham chiếu. \"Window đầu tiên nằm trong dải\" là chưa đủ: warm-up không đơn điệu. Một cache có thể đầy, bị evict, rồi đầy lại; pool có thể lớn lên theo từng nấc; một JIT có thể deoptimise một hàm rồi biên dịch lại.",
            "**Một độ dài ổn định tối thiểu, nếu không thì không có phán quyết.** Nếu chỉ hai window cuối nằm trong dải, lần chạy chưa bao giờ thực sự đạt steady state. Một lần chạy có độ trễ cứ tăng mãi (một rò rỉ, một bảng lớn dần, một hàng đợi không bao giờ vơi) cũng không bao giờ đạt tới đó. Khi ấy câu trả lời trung thực là \"lần chạy này không thể đem ra so sánh\", không phải một con số.",
        ]),
        p("Quy tắc có các tham số (kích thước window, dải, độ dài tối thiểu), và chúng là lựa chọn theo phán đoán. Điều đó chấp nhận được miễn là chúng được viết ra, giống nhau cho cả hai lần chạy, và được chọn trước phép so sánh. Trong thử thách của bài này, bạn lắp ráp đúng một quy tắc như vậy; phần mô tả cho sẵn mọi tham số."),
        h3("Ví dụ chi tiết: bảng theo từng window từ mẫu thô"),
        p("Mọi quy tắc ở trên đều bắt đầu từ percentile theo từng window của mẫu thô, không phải từ bản tóm tắt của công cụ tạo tải. Đây là một script dựng bảng ở mục 2 từ một file CSV do k6 xuất (k6 run --out csv=base-0412.csv). Các cột CSV trong ví dụ là những cột mà các phiên bản k6 gần đây ghi ra; hãy kiểm tra output của phiên bản bạn dùng trước khi dựa vào chúng."),
        code("python", `
import csv
import math
import sys

def percentile(values, p):
    """Nearest-rank percentile on sorted samples; None for an empty list."""
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(math.ceil(p * len(ordered) / 100), 1) - 1]

def window_p95s(path, window_s=30):
    rows = []
    with open(path, newline="") as f:
        for row in csv.DictReader(f):
            if row["metric_name"] == "http_req_duration":
                rows.append((float(row["timestamp"]), float(row["metric_value"])))
    start = min(t for t, _ in rows)
    windows = {}
    for t, ms in rows:
        windows.setdefault(int((t - start) // window_s), []).append(ms)
    return [(w * window_s, len(windows[w]), percentile(windows[w], 95)) for w in sorted(windows)]

for start_s, count, p95 in window_p95s(sys.argv[1]):
    print(f"{start_s:>5}s  n={count:>5}  p95={p95:8.1f} ms")`, "window_p95.py"),
        p("Chạy nó trên cả hai file CSV và đặt hai bảng cạnh nhau trước khi bạn đọc bất kỳ dòng tóm tắt nào. Theo mặc định, timestamp trong CSV là Unix time tính bằng giây nguyên, ổn cho các window 30 s; với window mịn hơn, hãy tra các tùy chọn định dạng thời gian của phiên bản k6 bạn dùng hoặc dùng output JSON."),

        h2("5. Tốt hơn: thiết kế warm-up vào trong bài kiểm thử"),
        p("Phát hiện warm-up sau khi chạy cứu được một lần chạy cũ. Với các lần chạy mới, hãy cho warm-up một phase riêng để nó không bao giờ lọt vào các metric được đo. Trong k6, hai scenario làm được việc này, và threshold chỉ áp dụng cho scenario steady:"),
        code("javascript", `
// submit-steady.js - k6 (check the scenarios and thresholds docs of your k6 version)
export const options = {
  scenarios: {
    warmup: {
      executor: "constant-arrival-rate",
      rate: 150, timeUnit: "1s", duration: "3m",
      preAllocatedVUs: 300, exec: "submit",
    },
    steady: {
      executor: "constant-arrival-rate",
      rate: 150, timeUnit: "1s", duration: "10m", startTime: "3m",
      preAllocatedVUs: 300, exec: "submit",
    },
  },
  thresholds: {
    // k6 tags every sample with the scenario that sent it
    "http_req_duration{scenario:steady}": ["p(95)<2000"],
  },
};`, "submit-steady.js"),
        p("Locust có một flag cho cùng ý tưởng, --reset-stats, đặt lại số liệu thống kê khi mọi user đã được spawn xong. Nó chỉ loại bỏ phase spawn, không loại bỏ một warm-up kéo dài hơn ramp-up, nên vẫn hãy xem bảng theo từng window."),
        p("Hai thói quen làm cho phase warm-up đáng tin:"),
        bullets([
            "**Cùng trạng thái xuất phát cho mọi lần chạy.** Hoặc khởi động lại các pod trước mỗi lần chạy (cả hai lần chạy đều nguội, rồi đo warm-up riêng) hoặc chạy cùng một phase warm-up trước mỗi lần chạy (cả hai đều nóng). Không bao giờ mỗi kiểu một lần.",
            "**Warm-up ở cùng tốc độ và cùng tỷ lệ pha trộn request với phép đo.** Làm nóng bằng các request GET không làm nóng các đường code, cache và kết nối của POST /api/submissions.",
        ]),

        h2("6. Cách kiểm chứng một phép so sánh"),
        bullets([
            "**Xem cả hai bảng theo từng window trước mọi bản tóm tắt.** Nếu một lần chạy có độ dốc ở đầu còn lần kia thì không, các con số của cả lần chạy không so sánh được với nhau. Việc này mất một phút và lẽ ra đã chặn được PR #1047.",
            "**Chạy một A/A test.** Chạy **cùng một** build hai lần theo quy trình so sánh. Nếu quy trình báo một khác biệt lớn giữa hai build giống hệt nhau (nguội so với nóng, chẳng hạn), nó sẽ báo cùng khác biệt giả đó giữa các build khác nhau.",
            "**Kiểm tra rằng phần ổn định đủ lớn.** Đếm số window và số mẫu còn lại sau khi cắt. Vài trăm mẫu cho một p95 lung lay, và một p99 còn lung lay hơn.",
            "**Chạy lại quy tắc, đừng chọn lại điểm cắt.** Bất kỳ ai có các mẫu và các tham số đã viết ra đều phải tìm được cùng điểm kết thúc warm-up. Nếu điểm cắt được chọn bằng mắt, nó đã được chọn sau khi thấy kết quả.",
            "**Báo cáo những gì bạn đã loại bỏ.** \"Warm-up: 90 s đầu (13.520 request) được loại khỏi cả hai lần chạy theo quy tắc X\" cho phép người review kiểm tra quyết định thay vì phải tin nó.",
        ]),

        h2("7. Thử thách: loại bỏ warm-up, rồi so sánh"),
        p("Runner không có trình tạo tải, nên thử thách làm việc trên hai lần chạy đã ghi sẵn, mỗi lần là một danh sách các mẫu [time, latency]. Hàm của bạn tìm xem warm-up của từng lần chạy kết thúc ở đâu bằng đúng quy tắc trong phần mô tả, báo cáo phần ổn định của từng lần chạy, và so sánh hai giá trị p95. Nó cũng báo cáo phép so sánh ngây thơ trên cả lần chạy, để bạn thấy hai câu trả lời cách nhau bao xa trên dữ liệu kiểm thử."),
        p("Hãy chờ đợi những cái bẫy giống như trong dữ liệu thật: các mẫu không theo thứ tự, các mẫu không phải là phép đo hợp lệ, các window không có mẫu, một lần chạy rời khỏi dải lần nữa sau khi đã vào, và một lần chạy không bao giờ ổn định."),
        challenge("chal_coding_qpr_312"),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**So sánh một lần chạy nguội với một lần chạy nóng.** Khác biệt bạn đo được chính là warm-up. Cách nhận ra: đối chiếu timestamp của lần chạy với thời điểm deploy và khởi động lại, và một độ dốc chỉ có ở đầu một trong hai bảng theo từng window.",
            "**Một điểm cắt cố định chỉ vừa với một lần chạy.** \"Bỏ phút đầu tiên\" đúng với lần chạy tháng trước; hôm nay database khởi động lại và warm-up mất bốn phút. Cách nhận ra: các window đầu tiên sau điểm cắt vẫn cao hơn phần còn lại của lần chạy.",
            "**Kết thúc warm-up ở window tốt đầu tiên.** Một window nằm trong dải, rồi hai window nằm trên nó. Cách nhận ra: các window ngay sau điểm cắt của bạn không nằm trong dải.",
            "**So sánh một lần chạy không bao giờ ổn định.** Một độ trễ cứ tăng mãi thì không có steady state; mỗi điểm cắt cho một con số khác. Cách nhận ra: các window cuối vẫn có xu hướng tăng, và giá trị tham chiếu dịch chuyển khi bạn thêm nhiều phần của lần chạy hơn.",
            "**Che giấu độ trễ lúc khởi động nguội mà người dùng thực sự cảm nhận.** Loại warm-up khỏi một phép so sánh là đúng; bỏ nó khỏi báo cáo thì không. Cách nhận ra: không có con số nào trong báo cáo cho những phút đầu sau một lần deploy.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Warm-up (pool, JIT, cache, autoscaling) làm tăng độ trễ trong một khoảng thời gian phụ thuộc vào trạng thái xuất phát, nên hai lần chạy chỉ so sánh được khi cùng trạng thái xuất phát hoặc khi warm-up được cắt khỏi cả hai.",
            "Tìm điểm kết thúc của warm-up bằng một quy tắc viết sẵn trên percentile theo từng window: một giá trị tham chiếu lấy từ cuối lần chạy, một dải mà mọi window về sau phải nằm trong đó, một độ dài ổn định tối thiểu, và không có phán quyết cho một lần chạy không bao giờ ổn định.",
            "Tốt hơn việc phát hiện warm-up là thiết kế nó vào trong: một phase warm-up riêng ở cùng tốc độ và tỷ lệ pha trộn, threshold chỉ đặt trên phase steady, và một bài kiểm thử cùng mục tiêu riêng cho độ trễ lúc khởi động nguội.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Grafana k6: scenarios (startTime, constant-arrival-rate), thresholds on tagged sub-metrics, CSV output - grafana.com/docs/k6/latest/",
            "Tài liệu Locust: configuration options, --reset-stats - docs.locust.io",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy hai lần chạy của cùng một build từ các bài kiểm thử tải trong dự án của bạn, một lần bắt đầu ngay sau một lần deploy và một lần bắt đầu trên các instance đã nóng. Dựng bảng p95 theo từng window cho cả hai bằng script ở mục 4, viết ra quy tắc warm-up của bạn và các tham số của nó trước khi tính bất cứ thứ gì khác, và áp dụng nó cho cả hai lần chạy. Sau đó viết ba dòng bạn muốn thấy trong PR #1047: p95 ổn định của từng lần chạy, cái gì đã bị loại bỏ và vì sao, và khác biệt có lớn hơn độ dao động giữa các window của một lần chạy đơn lẻ hay không."),
    ],
});
