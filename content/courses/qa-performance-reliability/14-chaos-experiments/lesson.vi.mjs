// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Thí nghiệm chaos với một giả thuyết",
    description:
        "Một kỹ sư dừng một trong hai connection pooler trên production để \"kiểm tra failover\", theo dõi CPU của pooler còn sống và đăng \"failover OK\" trong khi 7% bài nộp thất bại suốt 14 phút. Bạn sẽ học điều gì biến việc phá hỏng thứ gì đó thành một thí nghiệm: một metric steady state mà người học cảm nhận được, một giả thuyết có thể bị bác bỏ kèm con số, một bán kính ảnh hưởng bắt đầu từ nhỏ, các điều kiện dừng mà một runner tự động kiểm tra, và phép tính cho bạn biết khi nào không cần thí nghiệm vì câu trả lời đã biết sẵn.",

    scenario: {
        role: "Kỹ sư QA phụ trách các bài kiểm thử hiệu năng, nền tảng học CodeDev",
        problem:
            "Thứ Năm 2026-10-15, 19:40, trong cuộc thi luyện tập hằng tuần (khoảng 210 bài nộp mỗi giây). Để kiểm tra failover trước ngày thi, một kỹ sư dừng pooler-b, một trong hai connection pooler nằm giữa API và PostgreSQL. Kế hoạch trong kênh chat của team chỉ có một dòng: \"kill pooler-b, xem pooler-a tiếp quản\". pooler-a đúng là đã tiếp quản: CPU của nó tăng từ 35% lên 61%, và lúc 19:43 kỹ sư đó đăng \"failover OK\" (failover ổn). Bộ phận hỗ trợ báo lên lúc 19:54 với 212 ticket ghi \"Nộp bài bị treo, rồi hiện Đã xảy ra lỗi\". pooler-b được khởi động lại lúc 19:54 và các lỗi dừng hẳn. Không ai quyết định trước phải theo dõi gì hay khi nào thì dừng.",
    },

    content: [
        h2("1. Sự cố: \"failover OK\" trong khi người học gặp lỗi"),
        p("Đây là những gì kỹ sư đó theo dõi và những gì người học nhận được, theo từng phút. Cả hai cột đều là thật; chỉ một trong hai nằm trên màn hình của kỹ sư đó:"),
        code("text", `
minute   pooler-a CPU   submit good ratio   submit p95   note
19:39        35%            99.8%              0.41 s
19:40        52%            94.6%              5.0 s     pooler-b stopped
19:41        60%            93.1%              5.0 s
19:43        61%            93.0%              5.0 s     "failover OK" posted
19:50        61%            93.2%              5.0 s
19:54        48%            97.9%              0.62 s    pooler-b restarted
19:55        36%            99.7%              0.43 s

good = 202 Accepted within 2 s, valid requests only (lesson 5.1)`, "pooler-incident-timeline.txt"),
        p("pooler-a gánh được tải, nên phần failover mà kỹ sư đó quan tâm đã hoạt động. Thứ không hoạt động là API: mỗi instance vẫn giữ các kết nối đã mở sẵn tới pooler-b trong connection pool của nó. Một request mượn phải một trong những kết nối chết đó sẽ chờ cho tới statement timeout 5 s rồi thất bại. Khoảng 7% bài nộp, trong 14 phút, đúng giờ thi."),
        p("Bản thân lỗi này đáng được tìm ra: nó sẽ giáng vào ngày thi ngay lần đầu một pooler sập. Cách nó được tìm ra thì không. Không có phát biểu nào về điều lẽ ra phải xảy ra, không có metric nào người học cảm nhận được, không có giới hạn nào về việc ai bị ảnh hưởng, và không có quy tắc dừng. Đó là khác biệt giữa việc phá hỏng thứ gì đó và việc chạy một **thí nghiệm chaos**."),

        h2("2. Đọc bằng chứng: vì sao CPU nói có"),
        p("CPU trên pooler còn sống là một metric **tài nguyên**: nó nói một thành phần đang bận đến đâu. Nó tăng, đúng như một thành phần tiếp quản thêm việc phải thế, nên nó xác nhận mô hình trong đầu kỹ sư đó. Nó không thể cho thấy một lỗi xảy ra ở nơi khác, ở đây là trong pool của API, và nó không thể cho bạn biết request của một người học có thành công hay không."),
        p("Tỷ lệ tốt của lượt nộp bài là một metric **đầu ra**: nó đếm những gì hệ thống giao được cho người học, theo cùng định nghĩa với SLO ở bài 5.1. Nó tụt lúc 19:40 và hồi phục lúc 19:54, khớp đúng với lỗi đã chèn. Bài 3.2 đã nêu cùng ý đó về kiểm thử tải: một tài nguyên ở mức 40% không nói gì về việc nút thắt cổ chai đầu tiên có nằm ở nơi khác hay không."),
        callout("info", "Vì sao p95 nằm đúng ở 5,0 s",
            "Một percentile ngừng nhúc nhích ở một con số tròn thường là một timeout, không phải một số đo. 5,0 s là statement timeout: mọi request mượn phải một kết nối chết đều kết thúc ở đó. Khi bạn thấy một đường đi ngang ở một giới hạn đã cấu hình, hãy tìm thành phần sở hữu giới hạn đó."),

        h2("3. Ý tưởng cốt lõi: một thí nghiệm kiểm tra một niềm tin"),
        p("Chaos engineering, như mô tả trong Principles of Chaos Engineering, là việc thí nghiệm trên một hệ thống để xây dựng sự tự tin rằng nó chịu được các điều kiện hỗn loạn. Từng từ trong đó đều quan trọng: đó là một **thí nghiệm**, nên nó bắt đầu bằng một dự đoán có thể hóa ra sai, và đầu ra của nó là **sự tự tin** hoặc một **phát hiện**, không phải một sự cố ngừng dịch vụ. Một thí nghiệm gồm năm phần:"),
        h3("Steady state: một metric người học cảm nhận được"),
        p("Chọn metric đầu ra nói rằng hệ thống đang làm đúng việc của nó, và đo khoảng bình thường của nó trước khi bạn chèn bất cứ thứ gì. Với ngày thi của CodeDev, đó là SLI nộp bài theo từng phút ở bài 5.1, cộng với số bài nộp được chấp nhận mỗi giây (một hệ thống từ chối nhanh phần lớn request vẫn có thể giữ độ trễ tươm tất). Các metric tài nguyên như CPU, độ sâu hàng đợi hay mức dùng pool hữu ích với vai trò **chỉ số chẩn đoán** và chốt chặn cứng, không phải với vai trò định nghĩa của \"ổn\"."),
        h3("Giả thuyết: một dự đoán kèm con số"),
        p("Viết ra điều bạn kỳ vọng, theo metric steady state, sao cho kết quả có thể chứng minh bạn sai:"),
        code("text", `
Hypothesis H-17 (pooler failover)
When one of the two poolers is stopped while the API serves 200 submissions/s,
  - the submit good ratio per minute stays >= 99.5% (normal: 99.7 - 99.9%)
  - accepted submissions/s stay within 5% of the offered rate
  - the API stops using connections to the stopped pooler within 30 s`, "hypothesis.txt"),
        p("\"Hệ thống vẫn chịu lỗi tốt\" không phải là một giả thuyết: không kết quả nào mâu thuẫn được với nó. \"Failover hoạt động\" cũng không phải, trừ khi nó nói hoạt động cho ai và bạn sẽ đo bằng cách nào."),
        h3("Sự kiện: mỗi lần một lỗi có thật ngoài đời"),
        p("Hãy chèn những lỗi (fault) xảy ra ngoài đời thật: một instance dừng, một dependency chậm thêm 300 ms, một pooler khởi động lại, một ổ đĩa đầy, một dependency trả lời 503. Mỗi lần một lỗi, để một thay đổi của steady state chỉ có một nguyên nhân. Các công cụ như Chaos Toolkit, LitmusChaos, AWS Fault Injection Service hay Toxiproxy có thể chèn lỗi theo lịch; định dạng cấu hình của chúng khác nhau và thay đổi theo thời gian, nên hãy kiểm tra tài liệu hiện hành."),
        h3("Bán kính ảnh hưởng: bắt đầu nhỏ, mở rộng theo bằng chứng"),
        p("Bán kính ảnh hưởng (blast radius) là những ai và những gì có thể bị tổn hại nếu giả thuyết sai. Chỉ mở rộng nó sau khi bước nhỏ hơn đã xác nhận giả thuyết:"),
        numbered([
            "**Staging dưới tải.** Chạy bài kiểm thử tải ngày thi ở bài 5.1 tại 200/s và chèn lỗi ở đó. Không người học nào có thể bị tổn hại, và trình tạo tải theo mô hình mở giúp đo được tác động.",
            "**Production, nhỏ và ngắn.** Một pooler phục vụ một phần nhỏ traffic, ngoài giờ cuộc thi và kỳ thi, trong vài phút, với các điều kiện dừng đã được bật sẵn và kỹ sư trực (on-call) được báo trước.",
            "**Production ở phạm vi bạn dựa vào.** Chỉ khi cả hai bước trước đều đứng vững, và không bao giờ trong một kỳ thi, khi error budget còn ít, hay trong một sự cố khác.",
        ]),
        h3("Điều kiện dừng: quyết định từ trước, do máy kiểm tra"),
        p("Điều kiện dừng (abort condition) nói khi nào thí nghiệm dừng lại và lỗi đã chèn được rollback, bất kể giả thuyết nói gì. Chúng được viết trước lần chạy, được kiểm tra tự động mỗi phút, và bất kỳ ai cũng có thể dừng bằng tay. Các điều kiện điển hình cho luồng nộp bài:"),
        bullets([
            "**Mức sàn của steady state:** tỷ lệ tốt của lượt nộp bài dưới 99,0% trong 2 phút liên tiếp. Một phút xấu có thể là nhiễu; hai phút liền nhau là một xu hướng.",
            "**Chốt chặn cứng:** một chỉ số chẩn đoán vượt qua một vạch báo trước tổn hại, chẳng hạn hàng đợi chấm bài trên 5.000 job. Dừng ngay, không chờ thêm phút thứ hai.",
            "**Chốt chặn budget:** thí nghiệm chỉ được tiêu tối đa một phần cố định của error budget, ví dụ 5% budget 28 ngày.",
            "**Rollback:** một lệnh gỡ bỏ lỗi đã chèn, đã được kiểm thử trên staging trước lần chạy production. Một lần dừng cần ai đó nhớ ra cách khởi động lại một pooler thì không phải là một lần dừng.",
        ]),
        h3("Khi nào không nên chạy một thí nghiệm chaos"),
        bullets([
            "**Khi câu trả lời đã biết sẵn.** Nếu đã biết pool của API giữ lại các kết nối chết, hãy sửa nó trước. Thí nghiệm dành cho những niềm tin bạn chưa chắc.",
            "**Khi phép tính đã dự đoán sẽ thất bại.** Mất một trong bốn instance API ở tải thiết kế ngày thi 408/s để lại 136/s mỗi instance. Step test (bài 3.3) chỉ giữ được SLI tới 130/s mỗi instance, nên thí nghiệm sẽ thất bại; hãy thêm năng lực xử lý trước (bài 5.3).",
            "**Khi bạn không nhìn thấy steady state.** Không có một metric đầu ra theo từng phút, bạn không phân biệt được một giả thuyết được xác nhận với một giả thuyết bị phá vỡ.",
            "**Vào ngày thi, trong một sự cố, hoặc khi error budget gần cạn.** Chính sách budget quyết định khi nào rủi ro là chấp nhận được, không phải lịch thí nghiệm.",
        ]),

        h2("4. Ví dụ chi tiết: thí nghiệm và phép kiểm tra điều kiện dừng"),
        p("CodeDev giữ các thí nghiệm dưới dạng những file nhỏ cạnh các bài kiểm thử tải. Định dạng bên dưới thuộc về runner riêng của team; các công cụ khác mô tả cùng những phần đó bằng các key khác:"),
        code("yaml", `
# experiments/h17-pooler-failover.yaml
id: H-17
hypothesis: >
  With one of two poolers stopped at 200 submissions/s, the submit good ratio
  per minute stays >= 99.5% and the API drops connections to it within 30 s.
environment: staging            # step 1 of the blast radius
load: loadtests/exam-day.k6.js --env RATE=200
steady_state:
  metric: submit_good_ratio_per_minute
  baseline_minutes: 10          # measured before the fault: 99.7 - 99.9%
fault:
  action: stop-container pooler-b
  start_after_minutes: 10
  duration_minutes: 10
abort:
  floor: 0.990                  # good ratio below this ...
  consecutive_minutes: 2        # ... for this many minutes in a row
  max_grading_queue: 5000       # hard guard: abort at once
rollback: start-container pooler-b`, "h17-pooler-failover.yaml"),
        p("Phép kiểm tra điều kiện dừng là phần bắt buộc phải đúng, nên nó là code thuần kèm một bài kiểm thử. Nó đọc mỗi phút một hàng và trả về phút mà runner phải dừng, hoặc `None`:"),
        code("python", `
def first_abort_minute(minutes, floor, consecutive, max_queue):
    """Return the minute at which the runner must stop the injection, or None."""
    below = 0
    for m in minutes:
        if m["queue_depth"] > max_queue:
            return m["minute"]                      # hard guard: abort at once
        below = below + 1 if m["good_ratio"] < floor else 0
        if below >= consecutive:
            return m["minute"]
    return None


run = [
    {"minute": "14:00", "good_ratio": 0.9991, "queue_depth": 40},
    {"minute": "14:01", "good_ratio": 0.9962, "queue_depth": 310},   # injection starts
    {"minute": "14:02", "good_ratio": 0.9978, "queue_depth": 520},
    {"minute": "14:03", "good_ratio": 0.9931, "queue_depth": 900},
    {"minute": "14:04", "good_ratio": 0.9902, "queue_depth": 1_450},
]
assert first_abort_minute(run, floor=0.995, consecutive=2, max_queue=5_000) == "14:04"
assert first_abort_minute(run, floor=0.995, consecutive=2, max_queue=800) == "14:03"
assert first_abort_minute(run, floor=0.990, consecutive=2, max_queue=5_000) is None`, "abort_check.py"),
        p("Hãy đọc ba câu assert như một bản đặc tả. Với mức sàn 99,5%, phút 14:03 là phút xấu đầu tiên và 14:04 là phút thứ hai liền sau, nên runner dừng ở 14:04. Với một chốt chặn hàng đợi chặt hơn, 14:03 đã vượt qua nó. Với mức sàn 99,0%, không phút nào dưới mức sàn và lần chạy tiếp tục. Bộ đếm reset ở mỗi phút tốt: hai phút xấu có một phút tốt xen giữa không phải là hai phút liên tiếp."),
        p("Lần chạy H-17 trên staging không giữ được giả thuyết ngay trong phút đầu tiên, đúng như sự cố production đã dự đoán: tỷ lệ tốt rơi xuống 94% và runner dừng ở phút thứ hai. Phát hiện được chuyển cho team API, họ cho pool validate một kết nối trước khi cho mượn và đặt connect timeout 1 s, nên một kết nối chết được thay thế thay vì bị chờ (tên tùy chọn khác nhau theo từng thư viện pool; hãy kiểm tra tài liệu của nó). Lần chạy lại giữ ở 99,7% với API bỏ các kết nối của pooler-b trong 8 s. Chỉ khi đó H-17 mới được lên lịch trên production, ngoài giờ cuộc thi, với cùng file điều kiện dừng."),

        challenge("chal_quiz_qpr_521"),

        h2("5. Cách kiểm chứng một thí nghiệm"),
        bullets([
            "**Kiểm thử phanh trước.** Trên staging, ép điều kiện dừng xảy ra (ví dụ cho grader trả về 503 trong hai phút) và kiểm tra rằng runner dừng việc chèn lỗi và chạy rollback mà không ai phải đụng vào.",
            "**So sánh với một baseline hoặc một nhóm đối chứng.** Đo steady state trong 10 phút trước khi chèn lỗi, hoặc giữ một nhóm đối chứng (các instance không bị chèn lỗi) chạy cùng lúc. Một thay đổi bạn không so sánh được với thứ gì thì không phải là một kết quả.",
            "**Ghi kết quả đối chiếu với giả thuyết.** Mỗi dòng của giả thuyết được xác nhận hoặc bị bác bỏ kèm con số đo được, thời điểm dừng nếu có, và phát hiện rút ra. \"Trông ổn\" không phải là một kết quả.",
            "**Chạy lại sau khi sửa.** Một giả thuyết bị bác bỏ trở thành một thí nghiệm hồi quy: cùng file đó, chạy lại sau khi sửa và chạy lại trước mỗi kỳ thi.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Lấy một metric tài nguyên làm steady state.** CPU, bộ nhớ hay mức dùng pool nằm trong giới hạn trong khi người học gặp lỗi. Cách nhận ra: biên bản thí nghiệm không hề nhắc tới một tỷ lệ phía người dùng; hãy thay nó bằng SLI theo từng phút và giữ các tài nguyên làm chốt chặn.",
            "**Một giả thuyết không thể sai.** \"Nền tảng chịu được việc mất pooler.\" Cách nhận ra: không con số, không metric, không giới hạn thời gian; hãy hỏi kết quả nào sẽ chứng minh nó sai.",
            "**Dừng theo cảm tính.** \"Dừng nếu mọi thứ trông tệ\" giao quyết định cho một người đang bận nhìn nhầm panel. Cách nhận ra: điều kiện dừng không có ngưỡng và không có runner; hãy viết nó thành code và kiểm thử nó.",
            "**Bắt đầu trên production ở phạm vi đầy đủ.** Chính là sự cố trong bài học này. Cách nhận ra: không có lần chạy staging nào cho cùng giả thuyết; hãy đi theo các bước của bán kính ảnh hưởng.",
            "**Thí nghiệm trên một điểm yếu đã biết.** Cách nhận ra: team dự đoán được thất bại trước lần chạy, từ một ticket hoặc từ phép tính năng lực xử lý; hãy sửa nó, rồi mới thí nghiệm.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Một thí nghiệm chaos kiểm tra một niềm tin: một giả thuyết có thể bị bác bỏ về một metric đầu ra của steady state (SLI nộp bài theo từng phút), không phải một metric tài nguyên như CPU.",
            "Giới hạn tổn hại trước khi bạn bắt đầu: mỗi lần một lỗi có thật, một bán kính ảnh hưởng mở rộng từ staging dưới tải tới các bước nhỏ trên production, và các điều kiện dừng được quyết định từ trước và do code kiểm tra, kèm một rollback đã được kiểm thử.",
            "Bỏ qua thí nghiệm khi câu trả lời đã biết sẵn hoặc phép tính năng lực xử lý dự đoán sẽ thất bại, và không bao giờ chạy nó vào ngày thi hay khi error budget gần cạn; sửa trước, rồi xác nhận bằng một thí nghiệm và chạy lại nó trước mỗi kỳ thi.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Principles of Chaos Engineering - principlesofchaos.org",
            "Tài liệu Grafana k6: scenarios and thresholds, cho mức tải giữ cho steady state đo được - grafana.com/docs/k6/latest/",
            "Google SRE Workbook, chương \"Implementing SLOs\": error budget policies - sre.google/workbook/implementing-slos/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết file thí nghiệm cho H-18: một trong các node chấm bài dừng trong khi 200 bài nộp/s đang được chấm. Nêu steady state (gồm cả thời gian từ lúc chấp nhận đến lúc có kết quả, không chỉ việc chấp nhận), một giả thuyết kèm con số, các bước của bán kính ảnh hưởng, hai điều kiện dừng và rollback. Trước khi lên lịch, hãy dùng Little's Law (bài 4.2) với thời gian chấm đo được để kiểm tra xem các node còn lại có gánh nổi tải hay không; nếu không, hãy viết phát hiện về năng lực xử lý thay cho thí nghiệm."),
    ],
});
