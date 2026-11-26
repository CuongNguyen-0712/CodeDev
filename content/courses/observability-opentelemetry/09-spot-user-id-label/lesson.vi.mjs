// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: user_id làm label của metric",
    description:
        "Được yêu cầu \"thêm một metric để chúng ta thấy người học nào nộp bài nhiều nhất\", một trợ lý AI đã gắn label user_id và URL thô cho counter bài nộp. Các tổng số đều đúng và các bài kiểm thử đều đạt; ba tuần sau hóa đơn metric tăng gấp ba. Bạn sẽ học cách phân biệt một câu hỏi vận hành (bao nhiêu, nhanh cỡ nào, có đang hỏng không) với một câu hỏi theo từng thực thể (ai, cái nào), mỗi loại nên được trả lời ở đâu, cách sửa counter mà không mất báo cáo theo từng người học, và cách review instrumentation do AI viết để tìm các label lớn lên theo người dùng của bạn.",

    scenario: {
        role: "Lập trình viên backend kiêm người review code, nền tảng học CodeDev",
        problem:
            "Hóa đơn hằng tháng của metrics backend được host cho codedev-api đi từ 310 đô la lên 970 đô la. Trang usage của nhà cung cấp cho thấy active series tăng từ 41.200 lên 128.900, và 87.400 trong số đó thuộc về một metric, codedev_submissions_total, thứ chưa tồn tại một tháng trước. Nó được thêm bởi một pull request viết cùng một trợ lý AI lập trình cho thẻ \"Người nộp bài nhiều nhất\" mới của dashboard quản trị. Thẻ hoạt động, các con số đúng, và số series vẫn đang leo lên theo từng người học đăng ký tài khoản.",
    },

    content: [
        h2("1. Sự cố: một metric đúng với các label sai"),
        p("Yêu cầu mà kỹ sư sản phẩm gửi cho trợ lý chỉ có một câu: **\"Thêm một metric để chúng ta thấy người học nào nộp bài nhiều nhất.\"** Đây là thay đổi nó tạo ra, được merge sau một lần chạy CI xanh:"),
        code("typescript", `
// src/submissions/submissions.metrics.ts (as merged)
const submissions = meter.createCounter("codedev.submissions", {
    description: "Submissions received, by learner",
    unit: "{submission}",
});

// called by the submit handler once the response status is known
export function onSubmission(req: Request, status: number): void {
    submissions.add(1, {
        user_id: req.user?.id ?? "anonymous",
        url: req.originalUrl,                 // "/submissions?challengeId=c_17&attempt=2"
        method: req.method,
        status: String(status),
    });
}

// admin dashboard: "Top submitters" = the counter summed by user_id, highest first`, "submissions.metrics.ts (as merged)"),
        p("Hãy đọc nó theo cách người review đã đọc: counter được tăng một lần cho mỗi bài nộp, các tên theo đúng quy ước, đơn vị đúng, và bài kiểm thử đã kiểm tra rằng ba bài nộp của `u_an` khiến `u_an` thành người nộp bài nhiều nhất. Xét như code thì không có gì trong đó *sai*. Vấn đề không nằm ở dòng nào; nó nằm ở việc chọn công cụ. Yêu cầu là một câu hỏi về **ai**, và trợ lý đã trả lời nó bằng một công cụ được xây cho **bao nhiêu**."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Hãy hỏi metrics backend xem counter có bao nhiêu series và label nào tạo ra chúng. (`codedev.submissions` được export sang Prometheus thành `codedev_submissions_total`.)"),
        code("text", `
count(codedev_submissions_total)                                  87,400
count(count by (user_id) (codedev_submissions_total))             31,906   <- learners who submitted this month
count(count by (url) (codedev_submissions_total))                 12,315
count(count by (status) (codedev_submissions_total))                   9

# the week after the release, one sample per day
count(codedev_submissions_total)   Mon 6,120   Wed 24,730   Fri 41,980   ...   today 87,400`, "PromQL"),
        p("Số series đi theo số người học (và số thử thách, và số lần thử trong query string), không phải số bài nộp mỗi giây. Nó sẽ tiếp tục lớn lên chừng nào CodeDev còn có thêm người học. Với `user_id` trong các label, mỗi người học là vài series trong suốt thời gian backend còn giữ dữ liệu. Status code thêm một hệ số chín trong khi việc cảnh báo chỉ dùng tới nhóm status."),
        p("Bài kiểm thử đã xanh không đo bất cứ điều gì trong số này. Nó đếm bài nộp, và các số đếm đều đúng. Một bài kiểm thử lẽ ra bắt được lỗi này sẽ ghi bài nộp từ 10.000 người học khác nhau và assert rằng số series vẫn nhỏ."),

        h2("3. Ý tưởng cốt lõi: câu hỏi vận hành và câu hỏi theo từng thực thể"),
        p("Trước khi chọn một tín hiệu, hãy phân loại câu hỏi:"),
        bullets([
            "**Vận hành:** bao nhiêu bài nộp mỗi giây, bao nhiêu bài thất bại, chúng chậm cỡ nào, có tệ hơn một giờ trước không? Câu trả lời là một giá trị tổng hợp trên vài chiều bạn chọn trước (route, method, nhóm status, ngôn ngữ). Đây là việc của **metric**: rẻ để giữ nhiều tháng, truy vấn nhanh, là đầu vào cho cảnh báo và SLO (bài 10-11).",
            "**Theo từng thực thể:** người học nào nộp bài nhiều nhất, người học 88231 đã làm gì hôm qua, thử thách nào có nhiều lần thử lại nhất? Câu trả lời cần một bản ghi cho mỗi thứ, và tập các thứ đó lớn lên theo nền tảng. Đây là việc của **event, log và database**: một `GROUP BY user_id` trên các hàng là công việc bình thường của chúng.",
        ]),
        p("Yêu cầu là một câu hỏi theo từng thực thể. Câu trả lời đúng đơn giản nhất có thể không cần thứ gì mới: bảng `submissions` trong PostgreSQL đã có sẵn `user_id` và `created_at` cho mọi bài nộp, và thẻ quản trị có thể đọc `SELECT user_id, count(*) FROM submissions WHERE created_at > now() - interval '7 days' GROUP BY user_id ORDER BY count(*) DESC LIMIT 10` (với một index trên `created_at`, và query plan đã được kiểm tra). Còn khi câu hỏi thuộc về phân tích sản phẩm, hãy gửi một event cho mỗi bài nộp tới pipeline phân tích. Cách nào thì metric cũng giữ việc của nó: đếm bài nộp theo route, method và nhóm status, với một nhúm series."),
        h3("Vì sao không giữ user_id \"phòng khi cần\"?"),
        bullets([
            "**Chi phí lớn lên theo người dùng, không theo traffic.** Hóa đơn tăng gấp ba trong khi traffic đi ngang. Kế hoạch tăng trưởng năm sau lại nhân nó lên lần nữa.",
            "**Truy vấn chậm đi với tất cả mọi người.** Các truy vấn SLO và cảnh báo trên `codedev_submissions_total` giờ đọc 87.400 series thay vì vài series.",
            "**Dữ liệu cá nhân ở sai chỗ.** Một metrics backend có quyền đọc rộng, thời hạn lưu giữ dài, đôi khi có nhà cung cấp ở một region khác, và không có cách thực tế nào để xóa dữ liệu của một người học khi được yêu cầu. Một user id ở đó là một quyết định về quyền riêng tư mà không ai đưa ra.",
        ]),
        callout("warning", "Tổng hợp trong truy vấn không xóa được một label",
            "`sum without (user_id) (...)` làm một panel trông đúng và không thay đổi gì trong nơi lưu trữ hay trên hóa đơn: các label đã được gắn trong tiến trình của API, trước khi export. Để thôi trả tiền cho chúng, hãy thôi ghi chúng, hoặc loại bỏ chúng trong SDK (một View) hoặc trong collector trước khi export."),

        challenge("chal_quiz_otl_331"),

        h2("4. Pattern sửa: label có giới hạn trên metric, thực thể trong một event"),
        p("Cùng lỗi đó xuất hiện ở những chỗ khác. Trang bài học có một counter lượt xem do chính trợ lý đó viết một tuần trước, với cùng hình dạng. Đây là nó trước và sau khi sửa, để bạn thấy pattern mà không cần tới code của thử thách:"),
        code("typescript", `
// before: one series per learner x lesson x query string
lessonViews.add(1, { user_id: req.user.id, lesson_id: lesson.id, url: req.originalUrl });

// after: the metric answers "how many lesson views, and are they failing?"
lessonViews.add(1, {
    "codedev.course.level": course.level,          // beginner | intermediate | advanced | expert
    "http.route": req.route.path,                  // "/courses/:courseId/lessons/:lessonId"
    "status_class": \`\${Math.floor(res.statusCode / 100)}xx\`,
});

// ...and the analytics pipeline answers "who viewed what": one row per view
if (req.user) {
    analytics.track({
        name: "lesson_viewed",
        userId: req.user.id,
        properties: { lessonId: lesson.id, courseId: course.id },
    });
}`, "lesson views, before and after"),
        bullets([
            "**Mọi label trên metric có một tập giá trị cố định.** Bốn trình độ, một route template cho mỗi handler, năm nhóm status: nhiều nhất vài chục series, bất kể traffic hay số người học.",
            "**Id của thực thể chuyển sang một event,** nơi một hàng cho mỗi lần xảy ra là hình dạng bình thường và \"top 10 người học tuần này\" là một phép group-by rẻ.",
            "**Request không có người dùng vẫn ở lại trong metric** (chúng là traffic và có thể là lỗi) nhưng không tạo ra một người dùng `anonymous` giả trong dữ liệu phân tích.",
            "**Exemplar, nếu stack của bạn hỗ trợ,** vẫn có thể nối một sample chậm tới một trace mang chi tiết của request, mà không cần label.",
        ]),

        h2("5. Review instrumentation do AI sinh ra"),
        p("Các trợ lý giỏi tạo ra instrumentation biên dịch được, theo đúng quy ước đặt tên và làm biểu đồ được yêu cầu hiện ra. Chúng có xu hướng trả lời yêu cầu theo nghĩa đen (\"thấy người học nào\") bằng công cụ được nêu tên trong đó (\"một metric\"), và không có gì trong một bài kiểm thử nhỏ cho thấy chi phí. Hãy review mọi `add`, `record` hoặc attribute của span được sinh ra với các câu hỏi sau:"),
        numbered([
            "**Liệt kê các key attribute của mọi `add()` và `record()`.** `git diff main -- 'src/**/*.ts' | grep -nE '\\.(add|record)\\('` tìm ra chúng. Với mỗi key: năm sau có bao nhiêu giá trị? Bất kỳ key nào có tên kiểu `user`, `id`, `email`, `session`, `url`, `path`, `query`, `ip` đều cần một lý do được viết ra.",
            "**Kiểm tra nguồn của route.** `req.url` và `req.originalUrl` là thô; template mà router đã khớp (`req.route.path` trong Express, attribute route do HTTP instrumentation set) thì có giới hạn.",
            "**Phân loại yêu cầu.** Đó là câu hỏi vận hành hay câu hỏi theo từng thực thể? Một yêu cầu theo từng thực thể được trả lời bằng một metric chính là lỗi của bài học này.",
            "**Đòi bài kiểm thử giới hạn.** Ghi từ 10.000 người dùng giả và assert số series. Nếu thay đổi đến mà không có nó, hãy viết nó trước khi phê duyệt.",
            "**Kiểm tra dữ liệu cá nhân.** Có thứ gì định danh một con người đang rời database để tới metrics backend hoặc tracing backend không? Việc đó cần cùng một đợt review như bất kỳ luồng dữ liệu mới nào.",
        ]),
        p("Trong thử thách, bạn tự review counter của trợ lý. File chứa một meter giả nhỏ (một data point cho mỗi tập attribute, như một counter của OpenTelemetry) và analytics sink mà nền tảng đang dùng. Các ca kiểm thử công khai kiểm tra các tổng số và danh sách top, như CI ban đầu đã làm, và đạt với code của trợ lý; các ca ẩn mô phỏng 10.000 người học và kiểm tra những gì tới được analytics sink."),
        challenge("chal_coding_otl_332"),

        h2("6. Cách kiểm chứng bản sửa"),
        bullets([
            "**Bài kiểm thử giới hạn.** 10.000 người học, mỗi người hai bài nộp: counter phải có nhiều nhất một series cho mỗi route x method x nhóm status, và analytics sink phải nhận một event `submission_created` cho mỗi bài nộp có đăng nhập.",
            "**Series sau khi deploy.** `count(codedev_submissions_total)` giảm về một con số có một chữ số khi các series cũ trở thành stale (chúng thôi được scrape và biến mất khỏi head sau vài phút; chúng ở lại trên đĩa cho đến khi hết thời hạn lưu giữ).",
            "**Các tổng số khớp nhau.** `sum(increase(codedev_submissions_total[1d]))` và số event `submission_created` của cùng ngày chỉ khác nhau ở các request không có session.",
            "**Hóa đơn.** Biểu đồ active series của nhà cung cấp cho codedev-api trở về mức cũ trong chu kỳ tính tiền của nó. Hãy đặt biểu đồ đó lên dashboard của team để thay đổi kế tiếp hiện ra ở đó trước tiên.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Trả lời \"người dùng nào\" bằng một label của metric.** Cách nhận ra: một thẻ dashboard gom nhóm một metric theo `user_id`, `customer_id` hoặc `email`.",
            "**Bỏ user_id nhưng giữ URL thô.** Cách nhận ra: label `url` hoặc `path` có query string; số series vẫn lớn lên theo thử thách và số lần thử.",
            "**Hash id.** Cách nhận ra: `user_hash` làm label. Một hash có số giá trị nhiều như id: cùng chi phí, và vẫn là dữ liệu cá nhân.",
            "**Status code chính xác ở nơi chỉ dùng nhóm.** Cách nhận ra: các rule cảnh báo và SLO khớp `status=~\"5..\"` trong khi label lưu từng code.",
            "**Ghi nhận request ẩn danh như một người dùng.** Cách nhận ra: một người dùng `anonymous` đứng đầu báo cáo phân tích, tạo thành từ mọi session đã hết hạn.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Metric trả lời các câu hỏi vận hành với vài label có giới hạn; câu hỏi về người dùng nào hay mục nào thuộc về event, log hoặc database.",
            "Một label lớn lên theo người dùng, nội dung hoặc URL nhân số series và chi phí lên kể cả khi traffic đi ngang, và đặt dữ liệu cá nhân vào một hệ thống không được xây cho nó. Tổng hợp cho nó biến mất trong truy vấn không giúp gì.",
            "Review instrumentation do AI viết bằng cách liệt kê mọi key attribute, hỏi nó sẽ có bao nhiêu giá trị, và yêu cầu một bài kiểm thử ghi từ hàng nghìn người dùng và kiểm tra số series.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Prometheus: Instrumentation, Use labels - prometheus.io/docs/practices/instrumentation/",
            "OpenTelemetry: Metrics concepts (attribute và cardinality) - opentelemetry.io/docs/concepts/signals/metrics/",
            "Đặc tả OpenTelemetry: Metrics SDK, View và giới hạn cardinality - opentelemetry.io/docs/specs/otel/metrics/sdk/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Tìm trong codebase của bạn các lệnh gọi counter và histogram rồi liệt kê các key attribute của chúng trong một bảng có một cột \"số giá trị năm sau\". Với mỗi key không giới hạn, viết ra câu hỏi theo từng thực thể mà nó định trả lời và truy vấn trả lời câu đó từ một bảng hoặc một event thay vào đó. Lần tới khi bạn nhờ một trợ lý AI viết một metric, hãy thêm bài kiểm thử giới hạn vào cùng prompt: \"ghi từ 10.000 người dùng và assert số series nằm dưới N\"."),
    ],
});
