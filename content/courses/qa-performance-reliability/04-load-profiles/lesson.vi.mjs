// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Load profile: ramp-up, steady state & ramp-down",
    description:
        "Buổi tổng duyệt cho ngày thi đã đạt với \"340 người dùng\", và đến ngày thi endpoint nộp bài bắt người học xếp hàng nhiều giây. Bài kiểm thử đã tăng dần số người dùng ảo chứ không phải số lượt đến, và chưa bao giờ đưa vào 340 bài nộp mỗi giây. Bạn sẽ học sự khác nhau giữa mô hình tải đóng và mở, mỗi phần của một profile (ramp-up, steady state, ramp-down) dùng để làm gì, steady state phải dài bao lâu, cách tính kích cỡ cho trình tạo tải, và cách kiểm tra rằng nó thực sự đã chạy đúng profile bạn viết.",

    scenario: {
        role: "Kỹ sư QA / hiệu năng, nền tảng học CodeDev",
        problem:
            "Hai tuần trước ngày thi, team chạy bài kiểm thử tải tổng duyệt cho POST /api/submissions: \"340 người dùng trong 10 phút, p95 1,21 s, dưới mục tiêu 2 s\". Ticket được đóng. Vào ngày thi, 340 bài nộp mỗi giây đến lúc 09:00, p95 của thời gian chấp nhận bài nộp leo qua 6 s chỉ trong bốn phút, và bộ phận hỗ trợ nhận 180 tin nhắn về một nút Nộp bài cứ quay mãi. Không ai thay đổi code kể từ buổi tổng duyệt.",
    },

    content: [
        h2("1. Sự cố: một bài kiểm thử đạt và một buổi sáng không đạt"),
        p("Ticket đóng buổi tổng duyệt có đính kèm script và bản tóm tắt:"),
        code("javascript", `
// load/exam-day.js - rehearsal, 2026-10-12
export const options = {
  scenarios: {
    exam_day: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '2m', target: 340 },   // "ramp up to the exam-day peak"
        { duration: '10m', target: 340 },  // "hold the peak"
        { duration: '1m', target: 0 },
      ],
    },
  },
};

export default function () {
  http.post('https://api.codedev.test/api/submissions', payload(), params());
  sleep(1);
}`, "k6 script (option names as in current k6 releases; check current docs)"),
        code("text", `
http_req_duration..........: avg=571ms  p(95)=1.21s
http_reqs..................: 129840  216.4/s     (10-minute hold only)
vus........................: 340`, "k6 output, filtered to the hold"),
        p("Và dashboard của ngày thi, hai tuần sau:"),
        code("text", `
time   | arrivals POST /api/submissions | p95 submit acceptance | submit queue depth
09:00  | 338/s                          | 0.9 s                 |    40
09:02  | 341/s                          | 2.7 s                 |   910
09:04  | 340/s                          | 6.2 s                 |  2140`, "Grafana, exam day"),
        p("Buổi tổng duyệt không nói dối về thứ nó đo. Nó đo một thứ khác: **216 request mỗi giây**, không phải 340. Con số 340 trong script là số người dùng ảo (VU), và không có gì trong script nói 340 VU tạo ra bao nhiêu request mỗi giây."),

        h2("2. Đọc bằng chứng: 216/s đến từ đâu"),
        p("Một VU trong `ramping-vus` là một vòng lặp: gửi một request, chờ response, sleep 1 s, lặp lại. Một vòng lặp mất thời gian phản hồi cộng với khoảng sleep, nên tốc độ một VU tạo ra là 1 / (R + Z), trong đó R là thời gian phản hồi và Z là think time. Với N VU:"),
        code("text", `
throughput = N / (R + Z) = 340 / (0.571 s + 1 s) = 216.4 requests/s`, "closed model, response time law"),
        p("Phép tính khớp chính xác với http_reqs. Nó cũng cho thấy vấn đề sâu hơn: R nằm ở mẫu số. Nếu API chậm lại tới R = 3 s, cùng 340 VU đó chỉ gửi 340 / 4 = 85 request mỗi giây. Bài kiểm thử **lùi lại đúng lúc hệ thống chật vật**, nên hàng đợi đã dài ra vào ngày thi không bao giờ có thể dài ra trong buổi tổng duyệt."),
        p("Người học không hành xử như vậy. Lúc 09:00, mỗi người trong hàng nghìn người học bấm Nộp bài khi họ làm xong, độc lập với nhau; không ai chờ bài nộp của người khác xong rồi mới bấm. Tốc độ đến do kỳ thi quyết định, không phải do độ trễ của API."),

        h2("3. Ý tưởng cốt lõi: một load profile là một mô hình, một hình dạng và một thời lượng"),
        h3("Mô hình đóng hay mở"),
        bullets([
            "**Mô hình đóng (closed model):** một quần thể client cố định, mỗi client chờ response của mình trước khi gửi request tiếp theo. Thông lượng là một đầu ra: N / (R + Z). Trong k6: `ramping-vus`, `constant-vus`, `per-vu-iterations`. Cả wrk, ab, và phần lớn công cụ kiểu \"các thread trong một vòng lặp\".",
            "**Mô hình mở (open model):** request đến theo một lịch (một tốc độ), bất kể độ trễ. Thông lượng đưa vào là một đầu vào; độ trễ và độ dài hàng đợi là đầu ra. Trong k6: `constant-arrival-rate` và `ramping-arrival-rate`; wrk2 cho các endpoint đơn lẻ.",
        ]),
        p("Hãy dùng mô hình khớp với bên gửi traffic. Người học nộp câu trả lời, khách truy cập mở một trang, webhook từ một nhà cung cấp thanh toán: mở. Một pool worker chấm bài cố định lấy job từng cái một, một batch job với 8 thread: đóng, vì những client đó thực sự chờ. Khi phân vân với traffic công khai, hãy chọn mở: một bài kiểm thử đóng trên một hệ thống mở che giấu việc xếp hàng, và đó chính là thứ hỏng đầu tiên khi tải lên đỉnh."),
        callout("info", "Trình tạo tải theo mô hình mở cần đủ VU",
            "Một executor arrival-rate vẫn chạy các iteration trên VU. Nếu mọi VU cấp phát sẵn đều đang bận chờ những response chậm, k6 không thể bắt đầu iteration tiếp theo đúng giờ; nó báo cáo các lần bắt đầu bị lỡ trong metric dropped_iterations (tên và hành vi theo tài liệu k6 hiện hành; hãy kiểm tra cho phiên bản của bạn). Tính preAllocatedVUs bằng Little's Law: tốc độ x thời gian iteration dự kiến, cộng thêm dư địa cho trường hợp chậm mà bạn muốn thấy (bài 4.2)."),

        h3("Hình dạng: mỗi phần dùng để làm gì"),
        bullets([
            "**Ramp-up.** Tăng tốc độ dần dần để cache nóng lên, các connection pool đầy và autoscaling kịp phản ứng như nó sẽ làm trước một đợt đỉnh thật. Nó cũng cho bạn thấy độ trễ bắt đầu cong lên ở tốc độ nào (điểm uốn bão hòa, bài 3.3). Một đoạn ramp từ 0 lên 340/s trong một giây đo một lần khởi động nguội, không phải mức đỉnh.",
            "**Steady state (giai đoạn giữ tải, hold).** Phần duy nhất bạn đem so với mục tiêu. Ở một tốc độ đến không đổi, một hệ thống khỏe mạnh ổn định về một độ trễ và độ dài hàng đợi cố định; một hệ thống không theo kịp cho thấy độ trễ tăng từng phút. Bạn chỉ phân biệt được hai trường hợp nếu giai đoạn giữ tải đủ dài.",
            "**Ramp-down.** Quan sát sự phục hồi: độ trễ có trở về baseline không, hàng đợi nộp bài có vơi hết không, tỷ lệ lỗi có trở về 0 không? Một hệ thống vẫn chậm sau khi tải giảm là có rò rỉ, một pool bị kẹt hoặc một lượng tồn đọng.",
        ]),
        p("Khi nào **không** dùng hình dạng này: một spike test cố ý nhảy thẳng lên đỉnh để kiểm thử rate limiter và autoscaling, còn một soak test giữ một tốc độ vừa phải trong nhiều giờ để tìm rò rỉ. Cả hai là những bài kiểm thử riêng với câu hỏi riêng; chúng không thay thế bài kiểm thử steady state so với mục tiêu."),

        h3("Thế nào là đủ lâu để gọi là ổn định?"),
        p("Đủ lâu để thứ chậm nhất mà bạn quan tâm lặp lại nhiều lần. Những quy tắc đứng vững trong thực tế:"),
        bullets([
            "ít nhất 10 phút cho một endpoint tương tác, và dài hơn mọi job định kỳ chạy trên production trong lúc đỉnh (một lần làm mới cache mỗi 5 phút phải diễn ra ít nhất hai lần);",
            "gấp nhiều lần response chậm nhất còn chấp nhận được: với mục tiêu 2 s, một giai đoạn giữ tải 15 phút chứa hàng trăm khoảng dài bằng mục tiêu;",
            "đủ mẫu cho percentile bạn báo cáo: p99 từ 300 mẫu dựa trên 3 mẫu chậm nhất, nên một giai đoạn giữ tải vài phút ở hàng trăm request mỗi giây là ổn, còn 20 s thì không.",
        ]),
        p("Bản tóm tắt k6 ở cuối bài kiểm thử bao trùm cả lần chạy, kể cả các đoạn ramp. Các đoạn ramp chạy ở tốc độ thấp hơn và phần lớn là nhanh, nên chúng kéo các percentile xuống. Chỉ so sánh mục tiêu với window steady state: một dashboard lọc theo thời gian, hoặc phần phân tích log ở bài tiếp theo."),

        challenge("chal_quiz_qpr_211"),

        h2("4. Ví dụ chi tiết: buổi tổng duyệt dưới dạng một profile mô hình mở"),
        p("Script đã sửa giữ nguyên hình dạng và đổi mô hình. Các target giờ là số lượt đến mỗi giây:"),
        code("javascript", `
// load/exam-day.js - open model
export const options = {
  scenarios: {
    exam_day: {
      executor: 'ramping-arrival-rate',
      startRate: 0,
      timeUnit: '1s',          // targets are iterations (= requests) per second
      preAllocatedVUs: 800,
      maxVUs: 1500,
      stages: [
        { duration: '5m', target: 340 },   // ramp-up
        { duration: '15m', target: 340 },  // steady state: compare with the target here
        { duration: '2m', target: 0 },     // ramp-down: watch recovery
      ],
    },
  },
};

export default function () {
  http.post('https://api.codedev.test/api/submissions', payload(), params());
  // no sleep(): the schedule decides when the next request starts
}`, "k6 script (check current docs for option names)"),
        p("Trước khi chạy, hãy tính xem profile đòi hỏi những gì. Helper này là Python thuần và dùng được cho mọi danh sách stage; nó dùng diện tích dưới đường tốc độ, vốn chính xác với các đoạn ramp thẳng:"),
        code("python", `
def profile_summary(stages, start_rate=0, expected_iteration_s=0.6, slow_iteration_s=3.0):
    """stages: [(duration_s, target_rate), ...] with straight-line ramps between targets."""
    rate, total, duration = start_rate, 0.0, 0
    for seconds, target in stages:
        total += seconds * (rate + target) / 2     # trapezoid under the ramp or hold
        duration += seconds
        rate = target
    peak = max([start_rate] + [target for _, target in stages])
    return {
        "duration_min": duration / 60,
        "requests": round(total),
        "peak_rate": peak,
        # Little's Law: busy VUs = arrival rate x time per iteration
        "vus_expected": round(peak * expected_iteration_s),
        "vus_if_slow": round(peak * slow_iteration_s),
    }

print(profile_summary([(300, 340), (900, 340), (120, 0)]))
# {'duration_min': 22.0, 'requests': 377400, 'peak_rate': 340, 'vus_expected': 204, 'vus_if_slow': 1020}`, "profile_summary.py"),
        p("Các con số dẫn tới hai quyết định. 377.400 bài nộp cần 377.400 câu trả lời kiểm thử và đủ tài khoản kiểm thử để không rate limit theo người dùng nào can thiệp (bài 4.3 nói về dữ liệu kiểm thử). Và ở mức 3 s mỗi iteration, trường hợp chậm mà bạn muốn quan sát, trình tạo tải cần khoảng 1.020 VU bận: chỉ với 800, nó sẽ làm rơi iteration và lặng lẽ biến mô hình mở thành một mô hình bị chặn trần. Vì vậy mới có maxVUs 1500."),

        h2("5. Cách kiểm chứng profile đã chạy đúng như đã viết"),
        p("Một load profile là một kế hoạch. Hãy kiểm tra rằng trình tạo tải đã thực thi nó trước khi bạn tin bất kỳ độ trễ nào nó báo cáo:"),
        numbered([
            "**Tốc độ đạt được mỗi giây so với lịch.** Vẽ số request được bắt đầu mỗi giây bên cạnh tốc độ đã lên kế hoạch. Trong giai đoạn giữ tải, tốc độ đạt được phải nằm trên đường target; một chỗ võng nghĩa là trình tạo tải, chứ không phải API, đã quyết định nhịp độ.",
            "**dropped_iterations bằng không** (hoặc cảnh báo tương đương của k6 ở phiên bản của bạn). Bất kỳ iteration nào bị rơi trong giai đoạn giữ tải đều nghĩa là thiếu mẫu, và đó chính là những mẫu lẽ ra phải chờ lâu nhất (bài 2.3).",
            "**Trình tạo tải không phải là nút thắt cổ chai.** CPU của máy tạo tải dưới khoảng 70-80%, mạng không bão hòa, không có \"too many open files\". Một trình tạo tải bão hòa sẽ khựng lại và tạo ra cùng triệu chứng như một API chậm.",
            "**Window steady state lấy từ timestamp.** Lấy điểm bắt đầu và kết thúc của giai đoạn giữ tải từ đồng hồ của chính lần chạy (bài kiểm thử bắt đầu ở một thời điểm đã biết cộng với thời lượng ramp), và chỉ dùng window đó để so sánh với mục tiêu.",
        ]),
        p("Thử thách dưới đây dựng lịch đã lên kế hoạch mà bước 1 dùng để so sánh: tốc độ target theo từng giây của một profile, các tổng của nó và window steady state của nó."),

        challenge("chal_coding_qpr_212"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Đọc một target VU thành tốc độ request.** Cách nhận ra: http_reqs mỗi giây trong output thấp hơn hẳn con số trong script, và nó giảm khi độ trễ tăng.",
            "**So sánh bản tóm tắt cả lần chạy với mục tiêu.** Cách nhận ra: báo cáo trích p95 cuối bài kiểm thử của một lần chạy có các đoạn ramp; cùng percentile đó tính riêng trên giai đoạn giữ tải thì cao hơn.",
            "**Giai đoạn giữ tải quá ngắn để thấy xu hướng.** Cách nhận ra: hai ba phút ở mức đỉnh, và độ trễ vẫn đang tăng khi ramp-down bắt đầu; bạn không phân biệt được \"ổn định\" với \"chưa kịp hỏng\".",
            "**Trình tạo tải quá nhỏ.** Cách nhận ra: dropped_iterations lớn hơn không, hoặc tốc độ đạt được thấp hơn tốc độ đã lên kế hoạch trong giai đoạn giữ tải, trong khi CPU và các pool của API trông thảnh thơi.",
            "**Một đoạn ramp thực chất là một spike.** Cách nhận ra: một stage kiểu 0 lên 340 trong 10 s; lỗi và độ trễ trong những giây đầu đến từ cache và pool nguội mà một buổi sáng thi thật (với traffic tăng dần từ 08:45) hẳn đã làm nóng.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Chọn mô hình tải theo bên gửi traffic: những người học độc lập đến theo một tốc độ bất kể độ trễ (mô hình mở, các executor arrival-rate); một bài kiểm thử đóng trên một hệ thống mở che giấu việc xếp hàng.",
            "Ramp-up làm nóng hệ thống và cho thấy độ trễ cong lên ở đâu, steady state là window duy nhất bạn đem so với mục tiêu, ramp-down cho thấy sự phục hồi; hãy giữ tải đủ lâu để xu hướng và các job định kỳ kịp lộ ra.",
            "Kiểm chứng rằng trình tạo tải đã chạy đúng profile: tốc độ đạt được so với lịch, không có iteration bị rơi, một trình tạo tải còn dư địa, và một window steady state lấy từ timestamp.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Grafana k6: Scenarios and executors (ramping-vus, constant-arrival-rate, ramping-arrival-rate), dropped_iterations - https://grafana.com/docs/k6/latest/",
            "wrk2, a constant throughput HTTP load generator - https://github.com/giltene/wrk2",
            "Schroeder, Wierman, Harchol-Balter: Open Versus Closed: A Cautionary Tale (NSDI 2006)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy script kiểm thử tải gần nhất mà team của bạn đã chạy. Viết ra nó là mô hình đóng hay mở, mỗi stage dùng để làm gì, và giai đoạn giữ tải dài bao lâu so với mục tiêu chậm nhất và với các job định kỳ chạy trên production. Tính tốc độ đưa vào của một script đóng bằng N / (R + Z) từ chính output của nó, và tính số VU cho một script mở bằng tốc độ x thời gian iteration chậm."),
    ],
});
