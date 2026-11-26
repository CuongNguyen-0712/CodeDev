// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Yêu cầu chức năng & phi chức năng cho CodeDev",
    description:
        "Tài liệu thiết kế của CodeDev viết rằng nền tảng phải \"nhanh, đáng tin cậy và công bằng\". Vào ngày thi, health check vẫn xanh trong khi bài nộp mất 31 giây mới được chấp nhận và một số người học bị mất tiến độ, và không ai nói được các yêu cầu có được đáp ứng hay không. Bạn sẽ học cách tách yêu cầu chức năng khỏi yêu cầu phi chức năng, biến những đòi hỏi mơ hồ thành thứ đo được (độ trễ, độ khả dụng, độ bền của tiến độ, tính công bằng trong ngày thi), ghi lại các ràng buộc và giả định, và gắn một phép kiểm chứng vào từng dòng.",

    scenario: {
        role: "Kỹ sư trưởng viết tài liệu thiết kế của CodeDev",
        problem:
            "Ngày thi của lớp SQL Data Modeling diễn ra rất tệ: người học chờ tới 40 phút mới có kết quả, 4,1% bài nộp thất bại với 503, và 41 người học thấy một bài học đã hoàn thành quay về 60%. Trang trạng thái hiện 100% uptime suốt buổi sáng. Bản review sau sự cố bế tắc ở một câu hỏi không ai trả lời được: nền tảng có đáp ứng các yêu cầu của nó không? Tài liệu thiết kế chỉ viết \"nhanh, đáng tin cậy, mở rộng được và công bằng\". Trước khi ai đó vẽ kiến trúc cho phiên bản tiếp theo, bạn phải viết ra những yêu cầu mà một bài kiểm thử hoặc một dashboard có thể kiểm tra.",
    },

    content: [
        h2("1. Sự cố: yêu cầu không có con số"),
        p("Khóa học này thiết kế một hệ thống từ đầu đến cuối: nền tảng học CodeDev tại https://app.codedev.test, với API tại https://api.codedev.test. Nó bắt đầu ở nơi phần lớn thiết kế thực tế bắt đầu, với một sự cố và một tài liệu không trả lời được cho sự cố đó. Đây là phần yêu cầu của tài liệu thiết kế có hiệu lực vào ngày thi:"),
        code("text", `
CodeDev platform - requirements (v1)

  R1. Learners can enroll in courses, study lessons and submit code to challenges.
  R2. The platform must be fast.
  R3. The submission API shall be highly available (99.9%).
  R4. The platform must scale to many users.
  R5. Progress must be saved reliably.
  R6. Exams must be fair.`, "docs/design/requirements-v1.md"),
        p("Và đây là ngày thi trông như thế nào, từ ba nguồn khác nhau:"),
        code("text", `
Status page (uptime monitor, GET /health every 30 s)    09:00-12:00   100.0% up

API metrics, POST /submissions                          09:00-12:00
  requests 412,870   5xx 16,930 (4.1%)   p95 time to 202: 31.4 s (10:00-10:15)
Grader queue                                            peak depth 19,870 at 10:00:00
  last result for a 10:00 submission delivered at 10:38

Support tickets
  #8812 "I submitted at 9:59, the deadline was 10:00, it says my answer was late"
  #8830 "Lesson 7 was 100% yesterday, now it shows 60%"            (41 similar)
  #8841 "The leaderboard shows Minh first with twice the points he has"`, "exam day, SQL Data Modeling cohort"),
        p("Dòng nào của v1 nghe cũng hợp lý, và dòng nào cũng vô dụng trong buổi review. 31 giây có phải là \"fast\" (nhanh) không? Trang trạng thái nói R3 được giữ. Deadline được xét theo thời điểm API nhận code hay thời điểm một trình chấm bài xử lý tới nó? Một bài học tụt từ 100% xuống 60% có phải là \"saved reliably\" (được lưu một cách đáng tin cậy) vì hàng đó vẫn tồn tại không? Một yêu cầu không thể làm một phép kiểm tra thất bại thì cũng không thể dẫn dắt một thiết kế."),

        h2("2. Đọc bằng chứng: bốn lời phàn nàn, bốn loại yêu cầu"),
        p("Trước khi viết bất cứ thứ gì mới, hãy phân loại bằng chứng. Mỗi lời phàn nàn chỉ vào một thuộc tính khác nhau của hệ thống, và mỗi thuộc tính sẽ kéo kiến trúc theo một hướng khác nhau:"),
        bullets([
            "**Độ trễ.** \"Mất 31 giây mới chấp nhận code của tôi.\" Người học không quan tâm việc chấm mất bao lâu bằng việc họ phải nhìn spinner bao lâu trước khi nền tảng xác nhận đã nhận bài nộp. Có hai khoảng thời gian khác nhau ẩn trong chữ \"fast\": chấp nhận bài nộp và trả về kết quả.",
            "**Độ khả dụng.** 4,1% bài nộp thất bại trong khi health check vẫn xanh. Độ khả dụng đo trên `/health` đo việc một tiến trình có trả lời hay không; người học trải nghiệm độ khả dụng trên từng request tới những thao tác họ dùng.",
            "**Độ bền và tính đúng đắn của tiến độ.** Một bài học đã hoàn thành quay về 60%. Không có gì bị mất trên đĩa; một lần ghi đến sau với giá trị cũ hơn đã thay thế giá trị mới hơn. \"Saved reliably\" phải bao gồm cả hai: lần ghi sống sót qua lỗi, và một giá trị đã lưu không bao giờ đi lùi.",
            "**Tính công bằng.** Một bài nộp lúc 9:59 bị đánh dấu trễ, và một bảng xếp hạng có số điểm gấp đôi. Công bằng trong ngày thi nghĩa là luật như nhau cho mọi người dù tải ra sao: timestamp nào được tính, ai được chấm trước, điểm được đếm thế nào.",
        ]),
        p("Hãy để ý điều còn thiếu: không ai phàn nàn rằng một tính năng không tồn tại. Người học vẫn đăng ký học, học, nộp bài và xem kết quả được. Nền tảng thất bại ở chỗ nó làm những việc đó tốt đến mức nào, dưới một mức tải cụ thể."),

        h2("3. Ý tưởng cốt lõi: hệ thống làm gì, và làm tốt đến mức nào"),
        p("Một **yêu cầu chức năng** nói hệ thống làm gì: một input, một output, một quy tắc. \"Người học có thể nộp code cho một thử thách và xem nó có đạt hay không.\" Một **yêu cầu phi chức năng** (còn gọi là thuộc tính chất lượng) nói hệ thống phải làm việc đó tốt đến mức nào, trong điều kiện nào: tốc độ, độ khả dụng, độ bền, tính nhất quán, bảo mật, chi phí. Cần cả hai, và chúng làm những việc khác nhau trong một thiết kế:"),
        bullets([
            "Yêu cầu chức năng định hình **API và mô hình dữ liệu**: có những resource nào (khóa học, lượt đăng ký học, bài nộp, tiến độ), những thao tác nào, những quy tắc nghiệp vụ nào (một bài học chỉ hoàn thành khi các thử thách bắt buộc của nó đã đạt).",
            "Yêu cầu phi chức năng định hình **kiến trúc**: việc chấm là đồng bộ hay qua hàng đợi, tiến độ nằm trong PostgreSQL hay một cache, bạn có cần rate limit không. Hai hệ thống có tính năng giống hệt nhau có thể cần những thiết kế hoàn toàn khác nhau vì một bên phải chấp nhận 340 bài nộp mỗi giây còn bên kia là 3.",
        ]),
        h3("Phần chức năng cốt lõi của CodeDev"),
        p("Giữ danh sách ngắn và kiểm thử được. Đây là những chức năng mà phần còn lại của khóa học xây dựng trên đó:"),
        numbered([
            "**Catalog và đăng ký học.** Duyệt các khóa học; đăng ký học (miễn phí hoặc trả phí); chỉ người học đã đăng ký học mới mở được bài học và nộp bài.",
            "**Học và tiến độ.** Mỗi bài học có một số phần trăm từ 0 đến 100 cho từng người học; phần trăm của khóa học được suy ra từ các bài học; một bài học chỉ đạt 100 khi các thử thách bắt buộc của nó đã được vượt qua.",
            "**Bài nộp và chấm bài.** Nộp code cho một thử thách; nền tảng chấp nhận nó, chạy nó với các ca kiểm thử ẩn trong một sandbox (1 đến 8 giây mỗi job) và ghi nhận đạt hay không đạt.",
            "**Bảng xếp hạng.** Thứ hạng theo tuần và toàn thời gian từ số điểm nhận được cho các thử thách đã vượt qua và các bài học đã hoàn thành.",
            "**Chứng chỉ.** Được cấp một lần khi một khóa học được hoàn thành.",
        ]),
        h3("Biến những đòi hỏi mơ hồ thành thứ đo được"),
        p("Một yêu cầu đo được nêu tên năm thứ: **thao tác**, **metric**, **mục tiêu**, **điều kiện** (tải, lỗi) và **nó được đo ở đâu, trên cửa sổ nào**. Hãy viết lại từng dòng của v1 theo khuôn mẫu đó. Các con số dưới đây là giả định lập kế hoạch của CodeDev cho khóa học này: 200.000 người học đã đăng ký tài khoản, 20.000 người hoạt động mỗi ngày, đỉnh 340 bài nộp mỗi giây trong phút ngay trước deadline của một kỳ thi, và các trình chấm bài mất 1 đến 8 giây cho mỗi job."),
        code("text", `
R2a  Reads      95% of GET requests to the API (catalog, lesson, progress, leaderboard) complete
                within 300 ms, measured server-side per 5-minute window, at exam-day peak load.
R2b  Submit     95% of POST /submissions return 202 Accepted within 2 s, at 340 submissions/s.
R2c  Result     95% of submissions get a graded result within 5 min of acceptance on exam day,
                within 30 s on other days.
R3   Avail.     99.9% of POST /submissions per 30 days return a non-5xx response within 2 s
                (slower than 2 s counts as failed), measured at the API, not by /health.
R5   Progress   Once PATCH /progress returns 200, the value is committed in PostgreSQL and survives
                an API restart and a Redis flush. A lesson's stored percent never decreases.
R6a  Deadline   A submission is on time if the API accepted it (202) before the deadline,
                however long grading takes.
R6b  Fair load  Each learner may have at most 1 accepted submission per 5 s (burst of 3) during an
                exam; excess requests get 429 with Retry-After. Grading is first-in first-out.
R7   Ranks      The leaderboard reflects a passed challenge within 10 s (p95). Ranks may lag;
                points may never be counted twice.`, "docs/design/requirements-v2.md (non-functional)"),
        p("Hãy xem bao nhiêu phần thiết kế đã ẩn sẵn trong những dòng này. R2b cùng với R2c nói rằng chấp nhận và chấm là hai bước riêng với hai mục tiêu riêng: API không được giữ một request mở để chờ một trình chấm bài mất tới 8 giây. R5 nói tiến độ nằm trong PostgreSQL, không chỉ trong Redis. R6a chuyển quyết định về deadline tới thời điểm chấp nhận, nhờ đó một hàng đợi chậm không bất công với ai cả. R7 nói thẳng rằng bảng xếp hạng là nhất quán cuối cùng, và rằng đếm trùng là bug còn độ trễ thì không."),
        callout("info", "Percentile, không phải trung bình",
            "Mục tiêu về độ trễ dùng một percentile (p95, p99) trên một cửa sổ vì giá trị trung bình che mất phần đuôi: một trong hai mươi người học phải chờ 30 giây biến mất bên trong một giá trị trung bình 400 ms. Cách tính percentile từ histogram cho đúng được trình bày trong Observability with OpenTelemetry; ở đây, chỉ cần bảo đảm mọi yêu cầu về độ trễ đều nói rõ percentile nào và cửa sổ nào."),
        h3("Ràng buộc và giả định cũng là yêu cầu"),
        p("Một **ràng buộc** là một quyết định đã được đưa ra mà thiết kế phải tôn trọng. Một **giả định** là một con số hoặc dữ kiện bạn đang đặt cược vào, và phải được kiểm tra về sau. Hãy ghi lại cả hai, vì đó là thứ người review sẽ chất vấn đầu tiên:"),
        bullets([
            "**Ràng buộc:** một team bốn kỹ sư backend; TypeScript với NestJS cho API; PostgreSQL là hệ thống lưu dữ liệu gốc (system of record) và Redis đã có sẵn trên production; code của người học không đáng tin và phải chạy trong sandbox, không bao giờ trong tiến trình API; dữ liệu cá nhân nằm trong một region.",
            "**Giả định:** 200.000 người học đã đăng ký tài khoản và 20.000 người hoạt động mỗi ngày; khoảng 5 bài nộp cho mỗi người học hoạt động mỗi ngày; đỉnh ngày thi 340 bài nộp/s trong khoảng một phút; chấm bài 1-8 s mỗi job (trung bình khoảng 4,5 s). Bài 2 biến những con số này thành số liệu năng lực tải; bài 14 thành chi phí.",
        ]),
        h3("Khi nào không nên viết yêu cầu phi chức năng"),
        p("Không phải trang nào cũng cần một SLO, và đặc tả thừa tốn tiền thật. Một catalog khóa học chậm 600 ms trong một phút chẳng làm phiền ai; một bài nộp bị mất đúng lúc deadline thì sẽ đến tai trưởng khoa. Hãy viết mục tiêu cho những thao tác người học phụ thuộc vào (nộp bài, tiến độ, kết quả, deadline của kỳ thi) và để phần còn lại cho các mặc định hợp lý. Đừng bao giờ viết một mục tiêu mà bạn sẽ không đo: một con số \"99,99%\" không được đo chỉ là một điều ước khiến thiết kế đắt hơn."),

        challenge("chal_quiz_sdc_111"),

        h2("4. Ví dụ minh họa: yêu cầu tự kiểm tra chính nó"),
        p("Cách nhanh nhất để biết một yêu cầu có đo được hay không là viết phép kiểm tra. Script nhỏ này giữ các yêu cầu phi chức năng dưới dạng dữ liệu và đánh giá chúng trên các mẫu của ngày thi được export từ kho metric. Nó chạy bằng `node --experimental-strip-types check-requirements.ts` (hoặc `node` thuần trên Node 23.6+), không có dependency nào:"),
        code("typescript", `
// check-requirements.ts - evaluate requirements against exported request samples
type Sample = { route: string; status: number; ms: number };
type Requirement = {
  id: string;
  route: string;
  check: (samples: Sample[]) => { value: string; ok: boolean };
};

const percentile = (values: number[], p: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];   // nearest-rank
};

const requirements: Requirement[] = [
  {
    id: "R2b p95 POST /submissions <= 2000 ms",
    route: "POST /submissions",
    check: (s) => {
      const p95 = percentile(s.map((x) => x.ms), 95);
      return { value: \`\${p95} ms\`, ok: p95 <= 2000 };
    },
  },
  {
    id: "R3 good POST /submissions (non-5xx within 2 s) >= 99.9%",
    route: "POST /submissions",
    check: (s) => {
      const good = s.filter((x) => x.status < 500 && x.ms <= 2000).length;
      const ratio = (100 * good) / s.length;
      return { value: \`\${ratio.toFixed(2)}%\`, ok: ratio >= 99.9 };
    },
  },
];

export function evaluate(samples: Sample[]): string[] {
  return requirements.map((r) => {
    const mine = samples.filter((x) => x.route === r.route);
    if (mine.length === 0) return \`\${r.id}: NO DATA\`;          // a requirement nobody measures fails loudly
    const { value, ok } = r.check(mine);
    return \`\${r.id}: \${value} \${ok ? "OK" : "MISSED"}\`;
  });
}

// Ten samples from 10:00-10:01 on exam day (the real export has 412,870):
const examDay: Sample[] = [
  { route: "POST /submissions", status: 202, ms: 840 },   { route: "POST /submissions", status: 202, ms: 1210 },
  { route: "POST /submissions", status: 202, ms: 9800 },  { route: "POST /submissions", status: 503, ms: 30000 },
  { route: "POST /submissions", status: 202, ms: 31400 }, { route: "POST /submissions", status: 202, ms: 2600 },
  { route: "POST /submissions", status: 202, ms: 1900 },  { route: "POST /submissions", status: 202, ms: 700 },
  { route: "POST /submissions", status: 429, ms: 12 },    { route: "POST /submissions", status: 202, ms: 15500 },
];
console.log(evaluate(examDay).join("\\n"));`, "check-requirements.ts"),
        code("text", `
R2b p95 POST /submissions <= 2000 ms: 31400 ms MISSED
R3 good POST /submissions (non-5xx within 2 s) >= 99.9%: 50.00% MISSED`, "output"),
        p("Ba chi tiết mang toàn bộ bài học. Phép kiểm tra độ khả dụng tính một 202 chậm là thất bại, vì R3 nói vậy: một bài nộp được chấp nhận sau 31 giây không hề \"khả dụng\" với một người học đang nhìn đồng hồ. 429 được tính là tốt: một request bị rate limit là hệ thống đang hoạt động đúng đặc tả (R6b), không phải sự cố ngừng dịch vụ. Và một yêu cầu không có mẫu nào in ra `NO DATA` thay vì âm thầm đạt: cách phổ biến nhất khiến một yêu cầu thất bại trên production là không ai ghi lại metric mà nó cần."),
        p("Các yêu cầu về độ bền và tính công bằng được kiểm tra bằng bài kiểm thử và truy vấn thay vì bằng các mẫu độ trễ. R5 trở thành một integration test (ghi, khởi động lại, flush Redis, đọc lại) cộng với một truy vấn bất biến trên lịch sử tiến độ; R6a trở thành một truy vấn trên các bài nộp:"),
        code("sql", `
-- R6a: every submission accepted before the deadline is graded as on time
SELECT count(*) AS judged_late_but_accepted_on_time
FROM submission s
JOIN exam e ON e.id = s.exam_id
WHERE s.accepted_at <= e.deadline_at
  AND s.on_time = false;          -- must be 0

-- R5: no lesson percent ever went down (progress_history keeps every applied change)
SELECT user_id, lesson_id, changed_at, old_percent, new_percent
FROM progress_history
WHERE new_percent < old_percent;  -- must return no rows`, "invariant queries"),

        h2("5. Cách kiểm chứng chính các yêu cầu"),
        p("Hãy review từng yêu cầu bằng ba câu hỏi trước khi nó vào tài liệu thiết kế. Nếu một câu trả lời là \"chúng ta không thể\", hãy viết lại dòng đó."),
        numbered([
            "**Tín hiệu nào quyết định nó?** Nêu tên metric, bài kiểm thử hoặc truy vấn: một histogram của API, một bài kiểm thử tải, truy vấn bất biến ở trên. \"Công cụ theo dõi uptime\" không phải là một tín hiệu chấp nhận được cho mục tiêu độ khả dụng của việc nộp bài.",
            "**Nó có thể thất bại không?** Chạy phép kiểm tra trên một ngày tồi tệ mà bạn còn nhớ. R3 viết với `/health` sẽ đạt trong ngày thi; R3 viết lại thất bại ở mức 50%. Một yêu cầu vẫn đạt trong chính sự cố bạn đang sửa là yêu cầu sai.",
            "**Ai hành động khi nó thất bại?** Mỗi dòng có một chủ sở hữu và, với những dòng quan trọng, một cảnh báo. Observability with OpenTelemetry trình bày SLO và cảnh báo burn rate; tài liệu thiết kế chỉ cần nêu mục tiêu mà cảnh báo đó bảo vệ.",
        ]),
        p("Sau đó kiểm thử các yêu cầu như một tập hợp. Trước ngày thi, một bài kiểm thử tải phát lại mức đỉnh dự kiến lên một bản sao staging và script kiểm tra đánh giá kết quả:"),
        code("bash", `
# 340 submissions/s for 60 s against staging, then evaluate the requirements on the samples
k6 run --env BASE_URL=https://api.staging.codedev.test load/exam-peak.js --out json=samples.json
node scripts/check-requirements.ts samples.json`, "terminal"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Tính từ thay cho con số.** \"Fast\", \"scalable\" (mở rộng được), \"highly available\" (độ khả dụng cao). Cách nhận ra: thử viết phép kiểm tra ở mục 4; nếu bạn không chọn được ngưỡng, yêu cầu đó chưa xong.",
            "**Đo server thay vì thao tác của người dùng.** Uptime của `/health`, CPU dưới 70%. Cách nhận ra: tín hiệu vẫn xanh trong một sự cố mà người học cảm nhận được, như đã xảy ra trong ngày thi.",
            "**Một độ trễ cho hai thao tác.** \"Bài nộp trong vòng 2 s\" khi việc chấm mất tới 8 s ép ra một thiết kế không thể tồn tại. Cách nhận ra: mục tiêu nhỏ hơn lượng công việc mà thao tác cần; hãy tách việc chấp nhận khỏi việc hoàn tất.",
            "**Tính nhất quán không được nêu ra.** Không ai ghi lại rằng bảng xếp hạng có thể chậm, nên mọi độ trễ trông như một bug, hoặc rằng điểm không bao giờ được nhân đôi, nên không ai kiểm thử điều đó. Cách nhận ra: một tài liệu yêu cầu không có chữ nào về độ cũ hay trùng lặp của dữ liệu được suy ra.",
            "**Giả định ngụy trang thành dữ kiện.** \"20.000 người học hoạt động mỗi ngày\" không có nguồn và không có ngày tháng. Cách nhận ra: con số không nói nó đến từ đâu hay khi nào nó sẽ được đối chiếu với metric (bài 2).",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Yêu cầu chức năng nói CodeDev làm gì và định hình API cùng mô hình dữ liệu; yêu cầu phi chức năng nói tốt đến mức nào, dưới mức tải nào, và định hình kiến trúc.",
            "Một yêu cầu đo được nêu tên thao tác, metric, mục tiêu, điều kiện và cửa sổ đo. Độ trễ và độ khả dụng được đo trên các thao tác của người dùng (nộp bài, tiến độ, kết quả), bằng percentile và một định nghĩa về request tốt.",
            "Hãy ghi lại ràng buộc và giả định, cho mỗi yêu cầu một phép kiểm tra (metric, bài kiểm thử hoặc truy vấn bất biến) mà lẽ ra đã thất bại trong ngày tồi tệ, và đừng tiêu mục tiêu vào những thao tác không ai phụ thuộc.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Sách Google SRE, Addressing Cascading Failures - sre.google/sre-book/addressing-cascading-failures/",
            "Sách Google SRE, Service Level Objectives - sre.google/sre-book/service-level-objectives/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy một hệ thống bạn đang làm và viết năm yêu cầu quan trọng nhất của nó theo khuôn mẫu ở mục 3 (thao tác, metric, mục tiêu, điều kiện, cửa sổ). Với mỗi yêu cầu, nêu tên tín hiệu quyết định nó và đối chiếu với ngày tồi tệ gần nhất của bạn: yêu cầu đó có thất bại không? Giữ lại danh sách; bài 2 và bài 3 biến nó thành số liệu năng lực tải và một kiến trúc."),
    ],
});
