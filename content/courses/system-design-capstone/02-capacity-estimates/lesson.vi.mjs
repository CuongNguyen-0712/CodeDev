// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Ước lượng năng lực tải sơ bộ",
    description:
        "Dàn trình chấm bài được định cỡ theo mức trung bình ngày và kết quả của kỳ thi gần nhất đến sau deadline 37 phút. Bạn sẽ học cách biến các giả định của CodeDev thành số request mỗi giây, tốc độ đỉnh, dung lượng lưu trữ mỗi năm và độ sâu hàng đợi bằng Little's Law, định cỡ một dàn máy theo mục tiêu thay vì theo mức trung bình, tìm ra con số không ai ước lượng (polling kết quả), và đối chiếu mọi ước lượng với metric khi hệ thống đã chạy.",

    scenario: {
        role: "Kỹ sư trưởng viết phần năng lực tải trong tài liệu thiết kế của CodeDev",
        problem:
            "Ticket hạ tầng cho kỳ thi tới hỏi một câu: chúng ta cần bao nhiêu slot chấm bài? Lần trước câu trả lời là \"40 slot chúng ta vẫn luôn có; dashboard nói chúng bận 13%\". Tại deadline 10:00, hàng đợi bài nộp đạt 19.870 job và những kết quả cuối cùng đến lúc 10:38. Bộ phận tài chính chỉ trả tiền cho năng lực bổ sung trong các khung giờ thi nếu con số đi kèm một phép tính họ theo dõi được, và team muốn biết còn thứ gì khác sẽ hỏng ở mức tải đó trước khi nó hỏng.",
    },

    content: [
        h2("1. Sự cố: định cỡ cho một ngày trung bình"),
        p("Đây là lập luận về năng lực tải trong tài liệu thiết kế cũ, và phép tính của nó không sai:"),
        code("text", `
daily active learners             20,000
submissions per active learner    5 per day          (planning number)
submissions per day               100,000  ->  1.2 per second on average
grader slots                      40, mean job 4.5 s ->  40 / 4.5 = 8.9 jobs per second
utilization                       1.2 / 8.9 = 13%    ->  "plenty of headroom"`, "docs/design/capacity-v1.md"),
        p("Và đây là dashboard chấm bài trong ngày thi:"),
        code("text", `
time      POST /submissions/s   queue depth   grader slots busy   jobs done/s
09:58:00          12                    0          11 / 40              2.6
09:59:30         340                9,930          40 / 40              8.9
10:00:00         340               19,867          40 / 40              8.9     <- deadline
10:01:00           0               19,333          40 / 40              8.9
10:20:00           0                9,200          40 / 40              8.9
10:37:15           0                    0          12 / 40              2.7`, "grader dashboard, exam day"),
        p("Giá trị trung bình đúng và vô dụng. Deadline của kỳ thi không đến dưới dạng 1,2 bài nộp mỗi giây trải đều cả ngày; chúng đến dưới dạng 20.400 bài nộp trong một phút. Một ước lượng năng lực tải phải hỏi **công việc đến nhanh tới mức nào lúc tệ nhất, trong bao lâu, và chúng ta đã hứa gì về nó**, chứ không phải bao nhiêu công việc đến mỗi ngày."),

        h2("2. Đọc bằng chứng: ba con số trên dashboard"),
        p("Trước khi ước lượng bất cứ thứ gì, hãy xem dashboard đã cho bạn biết những gì. Mỗi cột là một trong ba đại lượng của Little's Law:"),
        bullets([
            "**Tốc độ đến (λ):** 340 bài nộp mỗi giây trong phút cuối, sau đó gần như không còn gì.",
            "**Thời gian mỗi job (W):** trung bình khoảng 4,5 giây (trình chấm bài mất 1 đến 8 s, tùy thử thách và code).",
            "**Số job đang chạy (L):** 40 slot bận, mức tối đa. Khi L chạm kích thước của dàn máy, dàn máy hoàn thành L / W = 40 / 4,5 = 8,9 job mỗi giây, dù tốc độ đến là bao nhiêu. Mọi thứ vượt trên tốc độ đó đi vào hàng đợi.",
        ]),
        p("Trong phút đỉnh, hàng đợi tăng 340 - 8,9 = 331 job mỗi giây, và đó là cách nó đạt khoảng 19.870. Sau deadline nó giảm 8,9 job mỗi giây, nên cần 19.867 / 8,9 = 2.233 giây, khoảng 37 phút. Dashboard xác nhận phép tính chính xác đến từng phút: chính sự trùng khớp đó khiến mô hình đáng dùng cho quyết định tiếp theo."),

        h2("3. Ý tưởng cốt lõi: ước lượng mức đỉnh, rồi định cỡ theo mục tiêu"),
        h3("Little's Law"),
        p("Với mọi hệ thống ổn định, lấy trung bình trên một khoảng thời gian đủ dài: **L = λ × W**. Số phần tử trong hệ thống bằng tốc độ đến nhân với thời gian mỗi phần tử ở trong đó. Nó đúng với slot chấm bài (số job đang chạy = số job mỗi giây × số giây mỗi job), với các instance API (số request đang bay (in flight) = số request mỗi giây × độ trễ), với kết nối database (số kết nối bận = số truy vấn mỗi giây × thời gian truy vấn) và với hàng đợi (số job đang chờ = tốc độ đến × thời gian chờ). Nó không cần giả định nào về phân phối, vì vậy nó là công cụ đầu tiên của mọi ước lượng. Nó mô tả các giá trị trung bình: với mức đỉnh, hãy áp dụng nó cho tốc độ đỉnh trên cửa sổ đỉnh, và để lại khoảng dự trữ cho phương sai (một dàn máy bận 100% có hàng đợi đang tăng, không phải hàng đợi ngắn)."),
        h3("Bản ước lượng, từng dòng một"),
        p("Hãy viết bản ước lượng thành một bảng trong đó mỗi dòng có input, phép tính và nguồn của từng input. Làm tròn thật mạnh tay: bạn cần bậc độ lớn và số hạng chi phối, không cần ba chữ số có nghĩa."),
        code("text", `
INPUTS (assumptions, each with a source)
  registered learners          200,000     (users table, Oct 2026)
  daily active learners         20,000     (product analytics, 30-day average)
  submissions per active day         5     (planning number; measured 4.4 last month)
  exam peak                    340 /s for 60 s before a deadline   (last exam, API metrics)
  grader time per job          1-8 s, mean 4.5 s                   (grader histogram)

TRAFFIC
  submissions                  100,000 / day = 1.2 /s average; 340 /s at exam peak (x280)
  API reads                    20,000 x 200 / day = 4,000,000 / day = 46 /s average, ~200 /s busy hour
  progress writes              20,000 x 30 / day = 600,000 / day = 7 /s average

GRADERS (Little's Law: slots = rate x time per job)
  keep up with the peak        340 /s x 4.5 s = 1,530 slots
  meet R2c (results <= 5 min)  20,400 jobs x 4.5 s / 360 s = 255 slots   -> plan 300 for exam windows
  normal days                  busy hour ~4 /s x 4.5 s = 18 slots        -> 40 always-on is enough

STORAGE (per year, before replication and backups)
  submissions                  100,000 / day x ~5 KB (code, results, row, index) = 500 MB / day = ~180 GB / year
  progress                     200,000 learners x ~4 courses x ~0.6 KB = ~0.5 GB (grows with learners, not time)
  outbox / events              ~650,000 / day x 0.5 KB, kept 7 days = ~2.3 GB steady
  leaderboard (Redis)          200,000 members all-time + ~20,000 per weekly board: tens of MB`, "docs/design/capacity-v2.md"),
        p("Có ba kết luận nổi bật, và mỗi kết luận làm thay đổi thiết kế. Thứ nhất, dung lượng lưu bài nộp là thứ duy nhất tăng nhanh: 180 GB một năm là dễ với PostgreSQL, nhưng nó đòi hỏi một quyết định về thời hạn lưu giữ (giữ code một năm, giữ đạt/không đạt mãi mãi) và việc partition bảng `submission` theo tháng trước khi nó lớn lên, không phải sau. Thứ hai, dàn trình chấm bài cần hai kích thước: 40 slot luôn bật cho ngày thường và scaling theo lịch lên khoảng 300 slot cho các khung giờ thi; 1.530 slot để chấm tức thì sẽ tốn gấp năm lần để tiết kiệm bốn phút mà không ai yêu cầu. Thứ ba, mọi thứ còn lại đều nhỏ. Tiến độ, event và bảng xếp hạng nằm vừa trên một PostgreSQL primary và một Redis mà vẫn còn dư chỗ, đó là một lập luận mạnh chống lại việc tách chúng thành các service riêng để scale (bài 3)."),
        callout("info", "Định cỡ theo yêu cầu, không phải để hàng đợi bằng không",
            "Hàng đợi không phải là thất bại; một hàng đợi không giới hạn hoặc bất ngờ mới là thất bại. R2c (bài 1) hứa có kết quả trong vòng 5 phút vào ngày thi. Điều đó biến câu \"bao nhiêu trình chấm bài?\" từ một phỏng đoán thành phép tính: đủ để xử lý hết công việc của đợt đỉnh trong khoảng thời gian đỉnh cộng 5 phút. Không có yêu cầu đó, chữ \"đủ\" không có câu trả lời."),
        h3("Con số không ai ước lượng"),
        p("Hãy đi theo người học, không chỉ bài nộp. Sau khi nộp, web app poll `GET /submissions/:id` mỗi 2 giây cho tới khi kết quả xuất hiện. Trong lúc hàng đợi drain (xả hết) sau một deadline, khoảng 10.000 người học đang chờ cùng lúc:"),
        code("text", `
waiting learners after the deadline     ~10,000
poll interval                           2 s
GET /submissions/:id                    10,000 / 2 s = 5,000 requests /s   (for up to 37 minutes)
compared with                           340 submissions /s at the peak, ~200 reads /s on a busy normal hour`, "the polling estimate"),
        p("Tải lớn nhất trong ngày thi không phải là các bài nộp; đó là người học hỏi xem bài nộp của mình đã xong chưa, gấp 15 lần đỉnh nộp bài và gấp 25 lần một giờ bận rộn bình thường. Mỗi lần poll thì rẻ (một lần tra cứu có index theo khóa chính), nhưng 5.000 lần mỗi giây đi qua API và connection pool của nó tự thân đã là một vấn đề về năng lực tải. Hai cách sửa rẻ tiền rút ra từ bản ước lượng: poll với backoff (2 s, rồi 5 s, rồi 10 s) và với `Retry-After` từ server, hoặc push kết quả qua kênh realtime mà web app đã dùng sẵn và chỉ giữ polling làm phương án dự phòng. Một lần drain ngắn hơn (300 trình chấm bài) cũng rút ngắn cửa sổ polling từ 37 phút xuống 4."),

        challenge("chal_quiz_sdc_121"),

        h2("4. Ví dụ minh họa: một bản ước lượng bạn có thể chạy lại"),
        p("Hãy đặt bản ước lượng vào một script, để khi một giả định thay đổi (một kỳ thi mới với lớp đông gấp đôi, một image chấm bài chậm hơn) các con số được cập nhật và lập luận vẫn nhìn thấy được. Script này chạy bằng `node estimate.ts` thuần trên Node 23.6+ và mô hình hóa hàng đợi theo từng giây cho ba kích thước dàn máy:"),
        code("typescript", `
// estimate.ts - back-of-the-envelope numbers for CodeDev (inputs are assumptions, see the design doc)
const daily = { active: 20_000, submissionsPerLearner: 5, readsPerLearner: 200 };
const grader = { meanJobSeconds: 4.5 };
const exam = { peakPerSecond: 340, peakSeconds: 60, resultTargetSeconds: 300 };

const perDay = daily.active * daily.submissionsPerLearner;
console.log(\`submissions/day      \${perDay.toLocaleString("en-US")}  (avg \${(perDay / 86_400).toFixed(1)}/s)\`);
console.log(\`reads/s average      \${((daily.active * daily.readsPerLearner) / 86_400).toFixed(0)}\`);

// Little's Law: jobs in progress = arrival rate x time per job
const slotsToKeepUp = exam.peakPerSecond * grader.meanJobSeconds;
console.log(\`slots to keep up     \${slotsToKeepUp} (340/s x 4.5 s)\`);

// Smaller fleet + drain: all peak jobs must finish within the result target after the deadline
const peakJobs = exam.peakPerSecond * exam.peakSeconds;
const slotsForTarget = Math.ceil((peakJobs * grader.meanJobSeconds) / (exam.peakSeconds + exam.resultTargetSeconds));
console.log(\`peak jobs            \${peakJobs.toLocaleString("en-US")}\`);
console.log(\`slots for 5-min goal \${slotsForTarget}\`);

// Fluid model of the queue, one step per second
function simulate(slots: number): string {
  const rate = slots / grader.meanJobSeconds;          // jobs finished per second
  let queue = 0, maxQueue = 0, t = 0, done = 0;
  while (done < peakJobs) {
    if (t < exam.peakSeconds) queue += exam.peakPerSecond;
    const served = Math.min(queue, rate);
    queue -= served; done += served; t++;
    maxQueue = Math.max(maxQueue, queue);
  }
  const afterDeadline = t - exam.peakSeconds;
  return \`slots \${String(slots).padStart(4)}: \${rate.toFixed(1)} jobs/s, max queue \${Math.round(maxQueue).toLocaleString("en-US")}, \` +
    \`last result \${Math.floor(afterDeadline / 60)} min \${afterDeadline % 60} s after the deadline\`;
}
for (const slots of [40, 300, 1530]) console.log(simulate(slots));`, "estimate.ts"),
        code("text", `
submissions/day      100,000  (avg 1.2/s)
reads/s average      46
slots to keep up     1530 (340/s x 4.5 s)
peak jobs            20,400
slots for 5-min goal 255
slots   40: 8.9 jobs/s, max queue 19,867, last result 37 min 15 s after the deadline
slots  300: 66.7 jobs/s, max queue 16,400, last result 4 min 6 s after the deadline
slots 1530: 340.0 jobs/s, max queue 0, last result 0 min 0 s after the deadline`, "output"),
        p("Dòng 40 slot tái hiện sự cố (19.867 job trong hàng đợi, 37 phút), đó chính là phép kiểm tra cho thấy mô hình đủ tốt để lập kế hoạch. Dòng 300 slot đạt mục tiêu 5 phút với hàng đợi 16.400 tại deadline: một hàng đợi lớn nhưng hoàn toàn ổn, vì yêu cầu nói về kết quả, và quy tắc deadline (R6a) xét bài nộp theo thời điểm chấp nhận. Đây là một mô hình dòng chảy (fluid model): nó bỏ qua độ dao động 1-8 s và coi job là chia nhỏ được, nên hãy giữ một khoảng dự trữ, đó là lý do kế hoạch ghi 300 thay vì 255."),
        callout("warning", "Ước lượng bỏ qua cái giá của việc chờ",
            "Hàng đợi phải chứa 16.400 job ở mức 300 slot, và 19.900 ở mức 40. Hãy kiểm tra xem chính hàng đợi có làm được không: một Redis list hoặc một bảng job trong PostgreSQL chứa chừng đó dễ dàng, nhưng một hàng đợi có giới hạn 10.000 message hoặc visibility timeout 5 phút ngắn hơn thời gian chờ sẽ hỏng theo một kiểu mới. Background Jobs & Messaging trình bày sâu về giới hạn hàng đợi và visibility timeout."),

        h2("5. Cách kiểm chứng: đối chiếu mọi ước lượng với metric"),
        p("Một ước lượng là một giả thuyết. Khi hệ thống đã chạy, mỗi input và mỗi output đều có một số đo, và tài liệu thiết kế nên ghi cả hai cạnh nhau:"),
        code("sql", `
-- submissions per active learner, last 30 days (the planning number was 5)
SELECT round(count(*)::numeric / count(DISTINCT user_id) / 30, 1) AS per_learner_per_day
FROM submission
WHERE accepted_at >= now() - interval '30 days';

-- storage growth of the submission table, one row per day from a nightly job
SELECT day, pg_size_pretty(bytes), pg_size_pretty(bytes - lag(bytes) OVER (ORDER BY day)) AS growth
FROM table_size_history WHERE table_name = 'submission' ORDER BY day DESC LIMIT 7;`, "checking inputs"),
        code("text", `
# arrival rate at the peak (1-minute window), from the API histogram counter
sum(rate(http_server_request_duration_seconds_count{http_route="/submissions", http_request_method="POST"}[1m]))

# Little's Law check on the graders: busy slots should equal throughput x mean job time
avg_over_time(grader_slots_busy[10m])
  vs
sum(rate(grader_job_duration_seconds_count[10m])) * (sum(rate(grader_job_duration_seconds_sum[10m])) / sum(rate(grader_job_duration_seconds_count[10m])))`, "PromQL"),
        p("Phép kiểm tra bằng Little's Law là phép hữu ích nhất. Nếu dashboard hiện 40 slot bận nhưng thông lượng × thời gian job trung bình chỉ ra 30, thì các slot dành một phần tư thời gian bận mà không chạy một job nào được đo: kéo một container image, khởi động một sandbox, chờ một lock. Khoảng thời gian ẩn đó không thấy được trong histogram của job và chính là thứ khiến một dàn máy nhỏ hơn ước lượng của nó. Trường hợp ngược lại (ít slot bận hơn công thức) thường nghĩa là metric được lấy mẫu sai."),
        p("Hãy ghi lại phép so sánh và cập nhật bản ước lượng khi hai bên lệch nhau hơn khoảng 30%:"),
        code("text", `
                              estimated     measured (Oct 2026)    action
submissions / active / day        5             4.4                keep 5 (margin)
grader mean job time            4.5 s           4.6 s              keep
exam peak                     340 /s          312 /s               keep
polls during drain           5,000 /s         4,700 /s             ship backoff before next exam`, "estimate vs metrics"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Định cỡ theo mức trung bình ngày.** Cách nhận ra: một dòng năng lực tải chia cho 86.400 rồi dừng ở đó, không có tốc độ đỉnh và không có thời lượng đỉnh.",
            "**Chỉ ước lượng request hiển nhiên.** Bài nộp được ước lượng; polling kết quả, các lần thử lại sau lỗi và các client kết nối lại thì không. Cách nhận ra: đi theo một người dùng qua toàn bộ luồng và đếm mọi request họ gây ra, kể cả những request tự động.",
            "**Độ chính xác giả.** \"Chúng ta cần 1.527,3 slot.\" Cách nhận ra: nhiều chữ số hơn mức mà input kém chắc chắn nhất (một thời gian job trung bình chỉ biết chính xác khoảng 10%) có thể chống đỡ. Hãy làm tròn, và nói rõ câu trả lời nhạy với input nào nhất.",
            "**Định cỡ để hàng đợi bằng không.** 1.530 slot để chấm tức thì khi yêu cầu cho phép 5 phút. Cách nhận ra: không có yêu cầu nào được dẫn ra bên cạnh kích thước dàn máy.",
            "**Không bao giờ kiểm tra ước lượng.** Cách nhận ra: tài liệu thiết kế có bản ước lượng nhưng không có cột \"measured\" (đo được) sáu tuần sau khi ra mắt, và các con số lập kế hoạch trong đó vẫn là những phỏng đoán ban đầu.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Ước lượng mức đỉnh, không phải mức trung bình: tốc độ lúc tệ nhất, nó kéo dài bao lâu, và lời hứa được áp dụng (kết quả trong vòng 5 phút). Đỉnh ngày thi của CodeDev gấp 280 lần mức trung bình ngày.",
            "Little's Law (L = λ × W) định cỡ dàn máy, pool và hàng đợi: 340/s × 4,5 s = 1.530 slot để theo kịp, 255 để đạt mục tiêu 5 phút; hãy lên kế hoạch khoảng 300 cho các khung giờ thi và 40 luôn bật, và đi theo người dùng để tìm ra những tải như polling kết quả.",
            "Hãy viết bản ước lượng thành một script chạy lại được với các input có nguồn, tái hiện một sự cố đã biết bằng nó, và giữ một cột số đo cạnh mỗi ước lượng để kế hoạch tốt lên sau khi ra mắt.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Sách Google SRE, Addressing Cascading Failures (lập kế hoạch năng lực tải và kiểm thử tải) - sre.google/sre-book/addressing-cascading-failures/",
            "AWS Builders' Library, Using load shedding to avoid overload - aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Hãy viết bảng năng lực tải cho một hệ thống bạn biết: input kèm nguồn, tốc độ đỉnh và thời lượng đỉnh, Little's Law cho từng pool (instance, kết nối, worker), dung lượng lưu trữ mỗi năm. Sau đó tìm một con số bạn chưa ước lượng bằng cách đi theo một người dùng duy nhất qua một phút bận rộn. Sau một tuần trên production, điền vào cột số đo và ghi lại input nào lệch xa nhất."),
    ],
});
