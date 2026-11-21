// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Đo độ trễ & tuổi của hàng đợi",
    description:
        "Hàng đợi chấm bài trông bình thường trên biểu đồ độ sâu trong khi người học chờ sáu phút để có kết quả. Bạn sẽ học bốn con số mà mọi hàng đợi cần - độ sâu, tuổi của job chờ lâu nhất, thời gian chờ và thời gian xử lý - vì sao chỉ riêng độ sâu che giấu độ trễ, vì sao thời gian chờ ghi lại lúc dequeue trở nên mù khi hàng đợi bị kẹt, cách tính bách phân vị theo nearest-rank cho từng hàng đợi và từng phút từ một log sự kiện có dòng trùng lặp và dòng sai thứ tự, và cách đặt SLO về tuổi cho từng hàng đợi.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev",
        problem:
            "Thứ Hai lúc 18:40, bộ phận hỗ trợ chuyển tiếp mười một ticket trong mười phút: \"Bài nộp của tôi đã hiện Đang chấm... suốt năm phút.\" Dashboard của người trực cho hàng đợi chấm bài cho thấy độ sâu khoảng 240 job, giống như lúc 17:40, và thấp hơn nhiều so với ngưỡng cảnh báo 1.000. Không có cảnh báo nào kích hoạt. Hai trong tám worker chấm bài đã bị crash-loop từ 18:05 và code runner trả lời chậm, nên hàng đợi rút xuống chỉ bằng một phần mười tốc độ bình thường. Team đã đo có bao nhiêu job đang chờ, nhưng chưa bao giờ đo chúng đã chờ bao lâu.",
    },

    content: [
        h2("1. Sự cố: một hàng đợi trông bình thường và sáu phút chờ đợi"),
        p("Mỗi bài nộp trên https://app.codedev.test trở thành một job trên hàng đợi `grading`. Một worker chấm bài nhận job, gửi code của người học tới code runner, lưu kết quả và đẩy nó tới trình duyệt của người học. Vào một buổi tối bình thường, người học thấy kết quả một hoặc hai giây sau khi bấm Submit."),
        p("Đây là panel hàng đợi duy nhất mà team trực có, cùng cảnh báo gắn với nó:"),
        code("yaml", `
# alerts/queues.yaml - the version in production on Monday
- alert: GradingQueueBacklog
  expr: queue_depth{queue="grading"} > 1000
  for: 5m
  labels: { severity: page }`, "alerts/queues.yaml"),
        p("Lúc 18:40 độ sâu là 238. Lúc 17:40 nó là 240. Cảnh báo vẫn xanh, và panel trông giống mọi buổi tối thứ Hai khác. Thế nhưng các người học trong ticket đã đúng: bài nộp của họ đã chờ nhiều phút. Một con số đếm job đang chờ không thể cho bạn biết điều đó, vì nó không nói gì về **các job đó rời đi nhanh tới mức nào**."),
        p("Bản sửa cho worker khá nhanh (rollback image bị crash-loop, nâng pool của code runner về lại mức bình thường). Bản sửa mà bài học này nói tới là bản sửa giúp sự cố tiếp theo không phải do bộ phận hỗ trợ phát hiện: đo chính độ trễ."),

        h2("2. Đọc bằng chứng: số lượng, tốc độ và tuổi"),
        p("Worker ghi một dòng cho mỗi sự kiện của job. Đây là các dòng của một bài nộp tối hôm đó, lấy bằng `grep sub-88412` từ log của worker:"),
        code("text", `
2026-10-19T18:34:28Z enqueue  grading sub-88412
2026-10-19T18:40:31Z dequeue  grading sub-88412
2026-10-19T18:40:40Z complete grading sub-88412`, "worker-events.log"),
        p("Ba timestamp cho hai khoảng thời gian: job đã **chờ** 6 phút 3 giây trong hàng đợi và được **xử lý** trong 9 giây. Thời gian xử lý chậm hơn thường lệ nhưng chưa tới mức nghiêm trọng; thời gian chờ mới là vấn đề. Giờ hãy so sánh hai cách mô tả hàng đợi lúc 18:40:"),
        bullets([
            "**Độ sâu: khoảng 240 job.** Đúng, và tự nó thì vô dụng. 300 job được rút ở tốc độ 600 mỗi phút là 30 giây chờ; cùng 300 job đó được rút ở tốc độ 30 mỗi phút là mười phút chờ. Panel độ sâu vẽ cả hai thành cùng một đường.",
            "**Tuổi của job chờ lâu nhất: khoảng 6 phút.** Chỉ một con số này nói lên điều người học đang trải qua ngay lúc này, và nó không phụ thuộc vào việc biết thông lượng.",
        ]),
        p("Mối quan hệ giữa hai con số đáng ghi nhớ như một quy tắc ước lượng: thời gian một job mới sẽ phải chờ xấp xỉ bằng **độ sâu chia cho thông lượng**. Biểu đồ độ sâu chỉ có ý nghĩa khi đặt cạnh biểu đồ thông lượng, và kể cả khi đó bạn vẫn phải tự làm phép chia trong đầu lúc 18:40 tối thứ Hai. Tuổi của job chờ lâu nhất làm phép chia đó cho bạn."),

        h2("3. Bốn con số cho mỗi hàng đợi, và mỗi con số che giấu điều gì"),
        p("Hãy đo từng hàng đợi riêng biệt (grading, emails, certificates có các giá trị bình thường rất khác nhau) và giữ bốn con số sau:"),
        numbered([
            "**Độ sâu** - số job đang chờ được nhận. Hữu ích cho việc lập kế hoạch năng lực và cho giới hạn backpressure ở bài 12. Nó che giấu độ trễ: cùng một độ sâu có thể nghĩa là vài giây hoặc vài giờ.",
            "**Tuổi của job chờ lâu nhất** - `now - enqueuedAt` của job ở đầu hàng, lấy mẫu theo một bộ hẹn giờ. Tín hiệu đơn lẻ tốt nhất cho một hàng đợi bị kẹt hoặc chậm: khi không có gì được nhận, nó tăng đúng một phút mỗi phút. Nó che giấu có bao nhiêu job bị ảnh hưởng, đó là việc của độ sâu.",
            "**Thời gian chờ (queue time)** - `dequeuedAt - enqueuedAt` cho mỗi job, dưới dạng bách phân vị theo từng phút. Nó mô tả những gì các job đã bắt đầu thực sự trải qua. Nó che giấu các job vẫn đang chờ: nó chỉ được ghi lại khi một job rời hàng đợi.",
            "**Thời gian xử lý (service time)** - `completedAt - dequeuedAt`. Nó cho bạn biết worker chậm đi (code runner chậm) hay hàng đợi dài ra (nhiều lượt đến hơn, ít worker hơn). Đó là con số bạn cần để scale ở bài 11.",
        ]),
        p("Hãy giữ cả **in flight**: các job đã được worker nhận và chưa xong. Chúng không đang chờ, nên chúng không thuộc về độ sâu hay tuổi lâu nhất. SQS báo cáo chúng riêng dưới tên `ApproximateNumberOfMessagesNotVisible`, cạnh `ApproximateNumberOfMessagesVisible` (đang chờ) và `ApproximateAgeOfOldestMessage`."),
        h3("Vì sao tuổi lâu nhất, chứ không phải bách phân vị thời gian chờ, được dùng cho cảnh báo"),
        p("Thời gian chờ được quan sát vào thời điểm một worker nhận job. Nếu mọi worker dừng, không có gì được nhận, và panel thời gian chờ im lặng hoặc giữ giá trị khỏe mạnh cuối cùng, đúng lúc hàng đợi ở tình trạng tệ nhất. Đây là thiên kiến kẻ sống sót: bạn chỉ đo những job đã thoát ra được. Tuổi lâu nhất được lấy mẫu theo đồng hồ, độc lập với worker, nên nó tiếp tục tăng khi không có gì di chuyển. Hãy dùng bách phân vị thời gian chờ để mô tả hoạt động bình thường và tuổi lâu nhất để phát hiện sự cố."),
        h3("Khi nào không cần bận tâm (hoặc cần đo theo cách khác)"),
        bullets([
            "**Một hàng đợi vốn được thiết kế để chờ.** Một bản export analytics hằng đêm có thể nằm chờ hàng giờ mà không làm hại ai. Nó vẫn được đo tuổi, nhưng SLO của nó là giờ, không phải giây, và nó không gọi người trực dậy ban đêm.",
            "**Job bị trì hoãn và job thử lại.** Một job được lên lịch lúc 03:00, hoặc một lần thử lại đang chờ backoff (bài 3), không bị trễ khi nó đang chờ tới giờ của mình. Hãy đo tuổi của nó từ thời điểm nó sẵn sàng chạy, không phải từ lúc nó được tạo lần đầu.",
            "**Một hàng đợi chỉ có vài job mỗi ngày.** Bách phân vị trên ba mẫu là nhiễu. Tuổi lâu nhất vẫn có ý nghĩa; hãy bỏ panel p95.",
        ]),
        challenge("chal_quiz_bjm_411"),

        h2("4. Ví dụ minh họa: gắn đo lường cho worker"),
        p("Thiết kế đáng tin cậy đơn giản nhất ghi ba timestamp trên chính job và biến chúng thành metric trong worker. Producer lưu thời điểm job trở nên sẵn sàng; worker quan sát thời gian chờ khi nhận job và thời gian xử lý khi hoàn thành; một bộ hẹn giờ riêng lấy mẫu tuổi lâu nhất. Các interface bên dưới được cố ý giữ nhỏ để cùng một đoạn code chạy được với hàng đợi in-memory trong bài kiểm thử và với một broker thật trên production:"),
        code("typescript", `
// metrics/queueMetrics.ts
export interface JobTimes {
    queue: string;
    readyAt: number;      // ms; enqueue time, or the run-at time of a delayed job or a retry
    startedAt?: number;   // ms; set when a worker takes the job
}

export interface Histogram { observe(labels: { queue: string }, seconds: number): void }
export interface Gauge { set(labels: { queue: string }, value: number): void }

export function onJobStarted(job: JobTimes, now: number, wait: Histogram): void {
    job.startedAt = now;
    wait.observe({ queue: job.queue }, (now - job.readyAt) / 1000);
}

export function onJobFinished(job: JobTimes, now: number, processing: Histogram): void {
    if (job.startedAt === undefined) return; // never started here: no processing time to report
    processing.observe({ queue: job.queue }, (now - job.startedAt) / 1000);
}

// Runs every 15 s from a timer, NOT from the worker loop: it must keep running when workers stop.
export function sampleQueue(
    queue: string,
    now: number,
    waiting: { depth(): number; oldestReadyAt(): number | null },
    depthGauge: Gauge,
    ageGauge: Gauge,
): void {
    const oldest = waiting.oldestReadyAt();
    depthGauge.set({ queue }, waiting.depth());
    ageGauge.set({ queue }, oldest === null ? 0 : (now - oldest) / 1000);
}`, "metrics/queueMetrics.ts"),
        p("Với một broker, bạn hiếm khi cần tự lưu timestamp, nhưng hãy kiểm tra mỗi timestamp đến từ đồng hồ nào. Trong BullMQ, một job mang `timestamp` (lúc tạo), `processedOn` (lúc worker nhận) và `finishedOn`; một job bị trì hoãn còn có `delay`, nên thời điểm sẵn sàng của nó là `timestamp + delay`. Trong SQS, mỗi message có thuộc tính `SentTimestamp` và CloudWatch công bố `ApproximateAgeOfOldestMessage` cho từng hàng đợi. Timestamp của broker đến từ một đồng hồ; timestamp do producer ghi trên các máy khác nhau có thể lệch nhau vài giây, điều này quan trọng khi SLO của bạn là 30 giây."),
        h3("Bách phân vị mà bạn giải thích được"),
        p("Giá trị trung bình che giấu phần đuôi chậm: 95 job chờ 1 giây và 5 job chờ 5 phút cho trung bình khoảng 16 giây, một con số không ai trải qua. Hãy báo cáo bách phân vị, và nói rõ bạn dùng định nghĩa nào. Phương pháp **nearest-rank** dễ kiểm tra bằng tay nhất: sắp xếp n giá trị tăng dần; bách phân vị thứ p là giá trị ở hạng (bắt đầu từ 1) `ceil(p / 100 * n)`. Với các thời gian chờ `[2, 9, 4, 30]` được sắp thành `[2, 4, 9, 30]`, p50 là hạng 2 (4 s) và p95 là hạng 4 (30 s)."),
        bullets([
            "Tính bách phân vị từ các mẫu thô của một hàng đợi và một window (hoặc từ một histogram giữ các bucket). Không bao giờ lấy trung bình hai giá trị p95: trung bình của p95 của grading và p95 của emails không phải là p95 của bất cứ thứ gì.",
            "Một window không có mẫu thì không có bách phân vị. Hãy hiển thị `null` hoặc một khoảng trống, không bao giờ là 0: thời gian chờ 0 giây trong một phút không có gì được nhận là một lời nói dối trông như tin tốt.",
            "p95 trên một window 1 phút với 8 mẫu là giá trị thứ 8, tức giá trị lớn nhất. Điều đó ổn cho một cuộc điều tra; còn cho cảnh báo, hãy ưu tiên tuổi lâu nhất.",
        ]),

        h2("5. Từ log sự kiện tới báo cáo theo từng phút"),
        p("Trong một sự cố, bạn thường chưa có panel mình cần, nhưng bạn có log của worker. Biến chúng thành các con số theo từng hàng đợi, từng phút có bốn cái bẫy, tất cả đều xuất hiện trong log thật:"),
        bullets([
            "**Dòng sai thứ tự.** Log từ nhiều pod worker được gửi đi riêng rẽ; một dòng `dequeue` có thể đến trước dòng `enqueue` của nó. Hãy nhóm các dòng theo job trước, rồi mới tính; đừng bao giờ giả định thứ tự trong file là thứ tự thời gian.",
            "**Dòng trùng lặp.** Một log shipper thử lại sẽ gửi cùng một dòng hai lần, và phân phối at-least-once (bài 4) có thể dequeue cùng một job hai lần. Hãy giữ timestamp sớm nhất của mỗi loại sự kiện cho mỗi job, để thời gian chờ phản ánh lần đầu tiên một worker nhận nó.",
            "**Dòng bị thiếu.** Một job đã dequeue nhưng chưa bao giờ complete là đang in flight (hoặc worker của nó đã chết); một job có dòng complete nhưng không có dòng dequeue đã mất một dòng log. Cả hai đều không đang chờ. Một job có lần enqueue xảy ra trước khi log bắt đầu thì không biết được thời gian chờ: hãy bỏ nó ra thay vì bịa ra một con số.",
            "**Ranh giới window.** Dùng window nửa mở `[start, end)` để một sự kiện rơi đúng vào đầu phút thuộc về đúng một window, và đo độ sâu cùng tuổi lâu nhất ở cuối window.",
        ]),
        p("Đây là dạng của log trong bài tập. Báo cáo theo từng phút mà bài tập yêu cầu là thứ team ước gì đã có lúc 18:40: một dòng cho mỗi hàng đợi và mỗi phút với độ sâu, tuổi lâu nhất, thời gian chờ p50/p95, thời gian xử lý p95, và một cờ khi tuổi lâu nhất vượt SLO của hàng đợi."),
        code("text", `
2026-10-19T18:39:58Z enqueue grading sub-88530
2026-10-19T18:40:02Z dequeue grading sub-88412
2026-10-19T18:40:01Z dequeue grading sub-88409      <- shipped late, out of order
2026-10-19T18:40:02Z dequeue grading sub-88412      <- duplicate
2026-10-19T18:40:05Z enqueue emails  mail-20114
2026-10-19 18:40:06 complete grading sub-88409      <- malformed timestamp: skip and count it`, "worker-events.log"),
        challenge("chal_coding_bjm_412"),

        h2("6. Cách kiểm chứng các con số độ trễ của bạn"),
        bullets([
            "**Dừng worker trên staging.** Scale worker chấm bài về 0 trong năm phút trong khi một script nộp một job mỗi vài giây. Đường tuổi lâu nhất phải tăng thành một đường thẳng với 60 giây mỗi phút, độ sâu phải tăng, và panel thời gian chờ phải im lặng. Nếu tuổi lâu nhất vẫn nằm ngang, nó đang được tính bởi worker thay vì bởi một bộ hẹn giờ độc lập.",
            "**So sánh với broker.** Gauge tuổi lâu nhất của bạn cho một hàng đợi SQS nên bám theo `ApproximateAgeOfOldestMessage` của CloudWatch trong phạm vi khoảng lấy mẫu. Một độ lệch ổn định vài giây thường nghĩa là đồng hồ của producer bị lệch.",
            "**Phát lại một log đã biết.** Giữ một log nhỏ với đáp án tính bằng tay (như các bài kiểm thử công khai của bài tập) và chạy báo cáo của bạn trên nó trong CI. Xáo trộn các dòng và nhân đôi vài dòng: báo cáo không được thay đổi.",
            "**Kiểm thử cảnh báo, không chỉ metric.** Trên staging, đưa một job vào một hàng đợi không có worker và xác nhận cảnh báo tuổi kích hoạt sau SLO cộng với khoảng `for` của nó, và nó tự hết sau khi job được nhận.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chỉ cảnh báo theo độ sâu.** Nó kích hoạt vào mọi buổi tối bận rộn và im lặng với một hàng đợi nhỏ nhưng chậm. Cách nhận ra: tìm một quy tắc cảnh báo có biểu thức duy nhất là số đếm job đang chờ.",
            "**Đo tuổi từ worker.** Nếu vòng lặp của worker cập nhật gauge tuổi lâu nhất, gauge sẽ đóng băng khi worker chết. Cách nhận ra: panel tuổi hiện một đường nằm ngang hoặc không có dữ liệu trong lúc worker ngừng hoạt động, như trong bài kiểm thử trên staging ở trên.",
            "**Đếm job in flight là đang chờ.** Độ sâu tính bằng `enqueued - completed` bao gồm các job mà worker đang xử lý, và tuổi lâu nhất khi đó trỏ vào một job chậm thay vì đầu hàng. Cách nhận ra: độ sâu không bao giờ giảm xuống dưới concurrency của worker, ngay cả khi hàng đợi rảnh.",
            "**Một con số cho mọi hàng đợi.** Lấy trung bình grading (giây) với export hằng đêm (giờ) làm cả hai trở nên vô nghĩa. Cách nhận ra: một panel hoặc metric không có label `queue`.",
            "**Đo thời gian chờ của một lần thử lại từ lần enqueue đầu tiên.** Một job được thử lại sau backoff 5 phút trông như bị trễ 5 phút. Cách nhận ra: các đỉnh thời gian chờ trùng với lịch backoff của lần thử lại thay vì với tải.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Độ sâu đếm số job đang chờ; tuổi của job chờ lâu nhất đo độ trễ mà người học cảm nhận. Thời gian chờ ≈ độ sâu / thông lượng, nên độ sâu không có nghĩa gì nếu thiếu tốc độ.",
            "Ghi lại thời điểm sẵn sàng, bắt đầu và kết thúc cho từng job, từng hàng đợi; quan sát thời gian chờ và thời gian xử lý dưới dạng bách phân vị (nearest-rank, từ mẫu thô, null cho window trống) và lấy mẫu tuổi lâu nhất bằng một bộ hẹn giờ độc lập.",
            "Log dùng để đo độ trễ thường sai thứ tự, trùng lặp và không đầy đủ: nhóm theo job, giữ timestamp sớm nhất, loại job in flight khỏi độ sâu, và đặt SLO về tuổi cho từng hàng đợi.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Amazon SQS Developer Guide: available CloudWatch metrics for Amazon SQS (ApproximateAgeOfOldestMessage, ApproximateNumberOfMessagesVisible, ApproximateNumberOfMessagesNotVisible) và message attributes (SentTimestamp) - docs.aws.amazon.com/AWSSimpleQueueService",
            "Tài liệu BullMQ: Job (timestamp, processedOn, finishedOn, delay), queue metrics và events - docs.bullmq.io (hãy kiểm tra phiên bản hiện hành)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy log worker của một trong các hàng đợi của chính bạn trong một giờ bận rộn và chạy báo cáo từ bài tập trên đó. Sau đó viết ra một SLO cho mỗi hàng đợi - mức tuổi lâu nhất mà tại đó một người học hoặc đồng đội sẽ nhận ra - và so sánh nó với phút tệ nhất trong báo cáo. Hàng đợi nào lẽ ra đã gọi người trực, và vào lúc nào?"),
    ],
});
