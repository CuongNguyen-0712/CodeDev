// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Backpressure: hàng đợi bài nộp có giới hạn",
    description:
        "Trong kỳ thi thử, hàng đợi bài nộp chấp nhận mọi job trong chưa tới 200 ms và phình lên 30.000 job; những người học cuối cùng chờ kết quả hơn năm phút và cứ tiếp tục nhấn Chạy code. Bạn sẽ học vì sao một hàng đợi không giới hạn che giấu tình trạng quá tải thay vì hấp thụ nó, cách định cỡ giới hạn từ thời gian chờ bạn có thể hứa, cách cắt tải các lượt chạy luyện tập trước các bài nộp thi được chấm điểm mà không bao giờ làm rơi một job đã được chấp nhận, và cách suy ra Retry-After từ thời gian drain đo được.",

    scenario: {
        role: "Kỹ sư backend sở hữu đường nộp bài, nền tảng học CodeDev",
        problem:
            "Kỳ thi thử, thứ Bảy lúc 10:00. Lượt đến trên POST /submissions đạt mức dự kiến 340 mỗi giây và giữ ở đó trong hai phút. Scaling theo lịch đã đưa dàn trình chấm bài lên 400 slot (bài 2 ước lượng khoảng 300; team đã thêm dư địa sau buổi tổng duyệt), và API trả lời 202 Accepted trong 120-180 ms suốt thời gian đó, nên mọi dashboard trên đường nộp bài đều xanh. Trong khi đó, hàng đợi chấm bài lên tới 30.120 job, kết quả đến chậm tới 5 phút 38 giây sau khi nộp, 6.800 người học nhấn Chạy code lần nữa trong lúc chờ, và hàng đợi chỉ cạn vào khoảng 10:08. Các lượt chạy luyện tập của những người học đang ôn các khóa khác nằm trong cùng hàng đợi, đứng trước những bài nộp thi được gửi sau đó.",
    },

    content: [
        h2("1. Sự cố: request nào cũng được chấp nhận, không có gì hoàn tất"),
        p("Rate limit theo từng người học từ bài 7 đã có mặt và hoạt động: không một người học nào gửi nhiều hơn một bài nộp mỗi 5 giây. Vấn đề là tổng số. Các metric của hàng đợi trong những phút đầu của kỳ thi:"),
        code("text", `
time      arrivals/s  graded/s  queue depth  wait for a new job  POST /submissions p95
10:00:00         340        89            0                0 s  120 ms
10:01:00         340        89       15,060              169 s  170 ms
10:02:00         340        89       30,120              338 s  180 ms
10:03:00          10        89       25,380              285 s  150 ms
10:08:30           6         6            0                0 s  110 ms`, "grafana: submission queue, mock exam"),
        p("Cột `p95` là yêu cầu mà team đang theo dõi: p95 2 giây cho việc chấp nhận bài nộp. Nó được đáp ứng suốt buổi sáng. Nhưng **chấp nhận** một bài nộp chỉ là ghi một job vào hàng đợi; người học thì đang chờ **kết quả**. Khi lượt đến vượt năng lực chấm, hàng đợi đã làm đúng việc hàng đợi vẫn làm: nó biến một vấn đề về tốc độ thành một vấn đề về chờ đợi, và làm điều đó trong im lặng. Mỗi response 202 là một lời hứa mà nền tảng không thể giữ đúng hạn."),

        h2("2. Đọc bằng chứng: những con số dự đoán thời gian chờ"),
        p("Hai con số giải thích toàn bộ bảng. Năng lực chấm bằng số slot chia cho thời gian chấm trung bình: 400 slot / 4,5 giây = **89 job mỗi giây**. Lượt đến là 340 mỗi giây. Vì vậy hàng đợi tăng thêm 340 - 89 = 251 job mỗi giây, 15.060 mỗi phút. Và thời gian chờ của một job vào hàng đợi bằng độ sâu phía trước nó chia cho tốc độ drain (xả hết):"),
        code("text", `
wait ≈ depth / throughput
     = 30,120 jobs / 89 jobs/s ≈ 338 s          (the "wait for a new job" column)

Little's law, for a steady state:  jobs in system = arrival rate x time in system
If the arrival rate is above the throughput, there is no steady state: the time grows without bound.`, "back of the envelope"),
        p("Bạn có thể đối chiếu dự đoán với chính các job: những bài nộp được chấp nhận lúc 10:02:00 được một trình chấm bài lấy lúc 10:07:38, tức 338 giây sau (khóa Background Jobs & Messaging đo các thời gian chờ như thế này trong bài \"Đo độ trễ & tuổi của hàng đợi\"). Khi hàng đợi còn đang tăng, tuổi của job đang chờ lâu nhất là một con số nhỏ hơn: lúc 10:01 nó chưa tới một phút, trong khi một job mới phải đối mặt với 169 giây. Điều đó khiến độ sâu trở thành một tín hiệu tiếp nhận trung thực và rẻ: API có thể đọc nó ở mỗi request và biết một job mới sẽ chờ bao lâu."),

        h2("3. Ý tưởng cốt lõi: đẩy ngược lại ngay tại cửa"),
        p("**Backpressure** nghĩa là một thành phần không theo kịp sẽ bảo các thành phần phía trước chậm lại, thay vì buffer không giới hạn. Với một HTTP API, tín hiệu đó là một lời từ chối kèm lời khuyên: `429 Too Many Requests` (hoặc `503`) và `Retry-After`. Nhiệm vụ của nó khác với rate limit theo từng người học: rate limit là chuyện công bằng theo từng client; backpressure bảo vệ **tổng** năng lực tải, ngay cả khi mọi client đều cư xử đúng mực."),
        h3("Định cỡ giới hạn từ thời gian chờ bạn hứa"),
        p("Giới hạn không phải là một thiết lập bộ nhớ. Nó là thời gian chờ dài nhất mà sản phẩm chấp nhận, nhân với thông lượng: với 89 job mỗi giây, một giới hạn 5.000 job đang chờ nghĩa là không bài nộp thi đã được chấp nhận nào bắt đầu được chấm muộn hơn khoảng 5.000 / 89 = 56 giây sau khi nó được chấp nhận. Nếu 56 giây là quá lâu, câu trả lời là một giới hạn nhỏ hơn (nhiều 429 hơn) hoặc nhiều slot chấm bài hơn (tốn chi phí hơn, bài 14) - một sự đánh đổi mà product owner có thể quyết định khi có những con số này trước mặt."),
        h3("Cắt tải công việc kém quan trọng nhất trước"),
        p("Không phải bài nộp nào cũng quan trọng như nhau vào ngày thi. Một bài nộp thi được chấm điểm quyết định chứng chỉ của một người học; một lượt chạy luyện tập ở khóa khác có thể chờ hoặc được thử lại sau một phút. CodeDev cho mỗi mức ưu tiên một **ngưỡng tiếp nhận** riêng: lượt chạy luyện tập chỉ được chấp nhận khi độ sâu dưới 2.000; bài nộp thi thì tới 5.000. Worker lấy các job thi đang chờ trước các lượt chạy luyện tập. Khi tải tăng, traffic luyện tập bị từ chối trước và traffic thi giữ được năng lực tải."),
        h3("Một response 202 là một lời hứa: đừng bao giờ làm rơi một job đã được chấp nhận"),
        p("Lối tắt hấp dẫn là dọn chỗ cho một bài nộp thi bằng cách xóa một lượt chạy luyện tập đang chờ sẵn. Đừng làm thế. Người học đang luyện tập đã nhận 202 và đang nhìn một spinner; một job âm thầm biến mất còn tệ hơn một response 429, vì client không thể biết nó phải thử lại, và nó làm hỏng mọi con số đếm ở phía sau (\"đã nộp 3, đã chấm 2\"). Việc cắt tải diễn ra **tại cửa**, bằng cách từ chối công việc mới, không bao giờ bằng cách vứt bỏ công việc đã được chấp nhận."),
        callout("warning", "Khi nào không nên thêm mức ưu tiên",
            "Mức ưu tiên thêm một failure mode: bỏ đói. Trong một đợt dồn dập kéo dài của kỳ thi, worker cứ lấy job thi, còn các lượt chạy luyện tập đã vào được hàng đợi có thể chờ nhiều phút (đợt dồn dập trong bài tập cho thấy thời gian chờ của luyện tập dài gấp nhiều lần thời gian chờ của bài thi). Điều đó chấp nhận được trên CodeDev vì luyện tập làm lại rất rẻ và khung giờ thi ngắn. Nếu cả hai lớp traffic đều có hạn chót, bạn sẽ dành riêng một phần slot cho mỗi lớp hoặc nâng ưu tiên job theo tuổi. Với một lớp traffic duy nhất, một giới hạn đơn lẻ đơn giản hơn và là đủ."),

        challenge("chal_quiz_sdc_321"),

        h2("4. Retry-After từ thời gian drain"),
        p("Một response 429 không kèm lời khuyên mời gọi hành vi tệ nhất của client: thử lại ngay lập tức, tới nơi đúng lúc hàng đợi đầy nhất. Một response 429 với hằng số `Retry-After: 30` thì khá hơn nhưng sai theo cả hai hướng: quá dài ở đầu đợt dồn dập, quá ngắn ở đỉnh của nó. Hãy suy ra nó từ chính những con số đã dự đoán thời gian chờ: job có thể vào được khi độ sâu tụt xuống dưới ngưỡng của nó, nên nó phải chờ `depth - threshold + 1` job được lấy đi, ở tốc độ đo được:"),
        code("text", `
retryAfterSec = ceil( (depth - threshold + 1) x averageGradeMs / (workers x 1000) )

practice at depth 4,100 (threshold 2,000), 400 workers, average 4,500 ms:
  ceil( 2,101 x 4,500 / 400,000 ) = ceil(23.6) = 24 s
exam at depth 5,000 (threshold 5,000):
  ceil(     1 x 4,500 / 400,000 ) = ceil(0.011) = 1 s`, "Retry-After"),
        p("Hãy dùng thời gian chấm **đo được**, một giá trị trung bình trên vài trăm job hoàn tất gần nhất, không phải một hằng số từ tài liệu thiết kế. Thời gian chấm phụ thuộc vào thử thách (một thử thách Python + sqlite3 với 80 ca kiểm thử ẩn mất 8 giây, một thử thách kiểu trắc nghiệm mất 1 giây), và vào ngày thi mọi người đều chạy cùng vài thử thách. Ước lượng nên dịch chuyển theo công việc thực sự đang được làm. Client thêm jitter vào khoảng chờ được khuyên (khóa Background Jobs & Messaging, bài \"Retry với exponential backoff & jitter\") để 5.000 người học bị từ chối không quay lại trong cùng một giây."),

        h2("5. Ví dụ minh họa: tiếp nhận trong API"),
        p("Trên production, hàng đợi có giới hạn là một phép kiểm tra trong handler submissions của NestJS đặt trước hàng đợi thật, cộng với thứ tự ưu tiên của worker. Độ sâu lấy từ hàng đợi (một con số đếm xấp xỉ là đủ: một giới hạn 5.000 mà đôi lúc thành 5.030 vẫn chặn được thời gian chờ), còn thời gian chấm trung bình lấy từ các metric hoàn tất của worker:"),
        code("typescript", `
// submissions.controller.ts - admission before the job is enqueued
const THRESHOLD = { exam: 5_000, practice: 2_000 } as const;

@Post()
async submit(@Body() dto: SubmitDto, @Res({ passthrough: true }) res: Response) {
  const depth = await this.queue.waitingCount();             // jobs accepted, not yet taken
  const threshold = THRESHOLD[dto.priority];
  if (depth >= threshold) {
    const { sumMs, count } = await this.graderStats.recent(200);   // last 200 completed jobs
    const excess = depth - threshold + 1;
    const retryAfter = Math.ceil((excess * sumMs) / (count * this.graderSlots() * 1000));
    res.setHeader("Retry-After", String(retryAfter));
    throw new HttpException({ code: "GRADING_BUSY", retryAfterSec: retryAfter }, 429);
  }
  const submission = await this.submissions.create(dto);       // same transaction as the outbox row (lesson 10)
  res.status(202);
  return { submissionId: submission.id, status: "queued" };
}`, "submissions.controller.ts"),
        p("Có ba điều cần để ý. Dạng số nguyên của công thức (`excess * sumMs / (count * workers * 1000)`) tránh việc làm tròn một giá trị trung bình hai lần. Phép kiểm tra dùng ngưỡng của chính mức ưu tiên của request. Và response là một contract rõ ràng: một response 429 mang một mã máy đọc được và một khoảng chờ, thứ mà web client hiển thị thành \"Các trình chấm bài đang bận, sẽ thử lại sau 24 giây\" kèm đồng hồ đếm ngược, thay vì một lỗi chung chung khiến người ta nhấn lại."),

        h2("6. Xây dựng nó và chạy đợt dồn dập"),
        p("Hãy hiện thực phần của hàng đợi trong thiết kế: tiếp nhận theo mức ưu tiên, một Retry-After từ thời gian drain đo được, lấy job thi trước, và các thống kê thời gian chờ theo mức ưu tiên. Runner điều khiển các worker chấm bài trên một đồng hồ giả và, với các ca kiểm thử lớn, sinh ra một đợt dồn dập của ngày thi: 340 bài nộp mỗi giây trong 60 giây trên 400 slot, và một đợt dồn dập ngoài kế hoạch trên 40 slot luôn bật."),
        challenge("chal_coding_sdc_322"),

        h2("7. Cách kiểm chứng"),
        numbered([
            "**Mô phỏng trước khi kiểm thử tải.** Runner của bài tập là một mô hình của hệ thống: hãy đổi giới hạn, các ngưỡng hoặc số slot rồi so sánh thời gian chờ tối đa theo mức ưu tiên và số 429. Hãy chọn các con số ở đó, nơi một lần chạy chỉ mất vài mili giây.",
            "**Kiểm thử tải đường thật** ở mức đỉnh dự kiến (ví dụ một scenario k6 ở 340 request mỗi giây trong 3 phút trên một dàn máy staging). Tiêu chí đạt: độ sâu hàng đợi dừng ở giới hạn, tuổi của job lâu nhất luôn dưới giới hạn / thông lượng, mọi response 429 đều có Retry-After, và số bài nộp được chấp nhận bằng số bài đã được chấm.",
            "**Đối soát số được chấp nhận và số đã chấm.** Sau bài kiểm thử, `SELECT count(*) FROM submissions WHERE status = 'queued' AND created_at < now() - interval '10 minutes'` phải bằng 0. Bất kỳ hàng nào ở đó đều là một job đã được chấp nhận mà hệ thống làm mất hoặc bỏ quên.",
            "**Theo dõi đúng tín hiệu vào ngày thi**: độ sâu và tuổi lâu nhất theo mức ưu tiên, số 429 theo mức ưu tiên mỗi phút, các giá trị Retry-After đã gửi, và độ trễ của kết quả (từ lúc chấp nhận tới lúc chấm xong), không chỉ độ trễ chấp nhận.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Chỉ giám sát độ trễ chấp nhận của một đường bất đồng bộ.** Nó vẫn xanh trong khi kết quả mất nhiều phút. Cách nhận ra: không dashboard nào hiển thị tuổi của hàng đợi hay thời gian từ lúc chấp nhận tới lúc chấm xong.",
            "**Một giới hạn được chọn theo dung lượng bộ nhớ thay vì thời gian chờ đã hứa.** \"Redis chứa được một triệu job\" là đúng và chẳng liên quan. Cách nhận ra: không ai nói được job cuối cùng được chấp nhận phải chờ bao lâu khi hàng đợi ở mức giới hạn.",
            "**Làm rơi các job ưu tiên thấp đã được chấp nhận để dọn chỗ.** Những người học đã nhận 202 không bao giờ có kết quả. Cách nhận ra: số được chấp nhận trừ số đã chấm lớn hơn không sau khi hàng đợi drain xong.",
            "**Một Retry-After hằng số hoặc bị ước lượng thấp.** Client quay lại khi hàng đợi vẫn còn đầy, và các lần thử lại trở thành một phần của đợt dồn dập. Cách nhận ra: nhiều 429 cho cùng một người học trong khoảng chờ được khuyên cộng vài giây, hoặc một Retry-After không đổi trong khi độ sâu thay đổi.",
            "**Một ngưỡng cho tất cả.** Traffic luyện tập lấp đầy hàng đợi mà các bài nộp thi cần. Cách nhận ra: bài nộp thi nhận 429 trong khi các lượt chạy luyện tập đang chờ trong hàng đợi.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Một hàng đợi hấp thụ các đợt dồn dập ngắn; khi lượt đến cứ ở trên thông lượng, nó chỉ che giấu tình trạng quá tải dưới dạng thời gian chờ tăng dần. Hãy chặn độ sâu bằng thông lượng x thời gian chờ dài nhất bạn hứa.",
            "Cắt tải tại cửa theo mức ưu tiên (ngưỡng thấp hơn cho các lượt chạy luyện tập), lấy bài nộp thi trước, và không bao giờ làm rơi một job đã nhận 202.",
            "Trả lời 429 với một Retry-After suy ra từ thời gian drain đo được tới ngưỡng của request, và kiểm chứng bằng một mô phỏng, một bài kiểm thử tải và một lần đối soát số được chấp nhận với số đã chấm.",
        ]),

        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Hãy mở rộng hàng đợi của bạn với cơ chế nâng ưu tiên theo tuổi: một lượt chạy luyện tập đã chờ lâu hơn 60 giây được lấy trước các job thi mới hơn. Chạy lại đợt dồn dập của ngày thi và so sánh thời gian chờ tối đa của luyện tập với thời gian chờ tối đa của bài thi khi có và không có cơ chế đó, rồi viết hai câu cho tài liệu thiết kế về việc CodeDev nên đưa phương án nào lên production và vì sao."),
    ],
});
