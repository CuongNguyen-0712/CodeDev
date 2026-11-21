// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Retry với exponential backoff & jitter",
    description:
        "Khi nhà cung cấp email sập trong bốn phút, 12.000 job chứng chỉ thử lại mỗi 5 giây theo cùng một nhịp, bỏ qua Retry-After của nhà cung cấp, dùng hết mười lần thử trong chưa đầy một phút và kết thúc trong danh sách failed. Bạn sẽ học vì sao thử lại cần exponential backoff, một mức trần và full jitter, cách giới hạn chúng bằng số lần thử và bằng một deadline hợp với từng job, khi nào Retry-After của server thắng, và cách tính và kiểm thử một lịch thử lại với nguồn ngẫu nhiên được truyền vào.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Lúc 10:00, khóa mùa xuân của TypeScript Foundations kết thúc, và 12.000 job send-certificate được đưa vào hàng đợi trong vòng một phút. Đúng lúc đó nhà cung cấp email gặp sự cố kéo dài tới 10:04. Hàng đợi chứng chỉ được cấu hình attempts: 10 và một backoff cố định 5 giây. Dashboard của nhà cung cấp cho thấy tài khoản của chúng ta gửi 12.000 request trong cùng một giây, cứ 5 giây một lần, rồi nhận về 429 với Retry-After: 60. Lúc 10:00:50 hàng đợi lại trống: 11.874 job nằm trong danh sách failed với \"attempts exhausted\", bốn phút trước khi nhà cung cấp hồi phục. Bộ phận hỗ trợ mất cả buổi chiều trả lời câu hỏi \"chứng chỉ của tôi đâu?\"",
    },

    content: [
        h2("1. Sự cố: mười lần thử trong năm mươi giây"),
        p("Hàng đợi chứng chỉ được thiết lập một năm trước với những tùy chọn đầu tiên chạy được:"),
        code("typescript", `
// certificates.module.ts - the version that shipped
BullModule.registerQueue({
    name: "certificates",
    defaultJobOptions: {
        attempts: 10,
        backoff: { type: "fixed", delay: 5000 },   // retry every 5 s
    },
}),`, "certificates.module.ts"),
        p("Vào một ngày bình thường, thỉnh thoảng một lần gửi thất bại, job chờ 5 giây và lần thử thứ hai thành công. Hôm đó mọi job thất bại cùng lúc, nên mọi job chờ đúng 5 giây rồi lại thất bại, cùng lúc. Chính sách thử lại đã biến một sự cố ngừng dịch vụ thành một làn sóng đồng bộ cứ 5 giây một lần, và tổng ngân sách thời gian của nó, 9 lần chờ 5 giây, ngắn hơn một sự cố bình thường ở nhà cung cấp."),

        h2("2. Đọc bằng chứng"),
        p("Số request từ tài khoản của chúng ta mỗi giây, lấy từ dashboard của nhà cung cấp (bỏ qua các giây không có request):"),
        code("text", `
second     requests   2xx    429     503
10:00:00     12,000     0      0  12,000
10:00:05     12,000     0      0  12,000
10:00:10     12,000     0  11,412     588    429 carries Retry-After: 60
10:00:15     12,000     0  11,950      50
...                                          (the same every 5 s)
10:00:45     11,874     0  11,874       0
10:04:02          0                          provider healthy again, nothing left to send`, "provider dashboard"),
        p("Và góc nhìn của chính hàng đợi, từ danh sách failed của BullMQ:"),
        code("bash", `
$ redis-cli ZCARD bull:certificates:failed
(integer) 11874

$ redis-cli HMGET bull:certificates:c_u2290_tsf attemptsMade failedReason
1) "10"
2) "MailProviderError: 429 Too Many Requests (retry after 60 s)"`, "redis-cli"),
        p("Có ba vấn đề hiện rõ. **Các lần thử lại bị đồng bộ**: 12.000 job thất bại trong cùng một giây, nên một độ trễ cố định đưa chúng quay lại trong cùng một giây, lần nào cũng vậy. **Các lần thử lại bỏ qua server**: nhà cung cấp nói \"quay lại sau 60 giây\" và chúng ta quay lại sau 5 giây. **Ngân sách sai đơn vị**: mười lần thử nghe có vẻ hào phóng, nhưng với độ trễ cố định 5 giây nó có nghĩa là \"bỏ cuộc sau 50 giây\", và không ai cố ý chọn 50 giây."),

        h2("3. Ý tưởng cốt lõi: lùi lại, đặt trần, ngẫu nhiên hóa, giới hạn"),
        p("Một lần thử lại là một ván cược rằng lỗi chỉ là tạm thời. Bốn quy tắc giữ cho ván cược rẻ với bạn và với dịch vụ bạn gọi:"),
        numbered([
            "**Exponential backoff.** Chờ lâu hơn sau mỗi lần thất bại: `base * 2^(attempt - 1)`. Với base 1 giây: 1, 2, 4, 8, 16 giây. Một trục trặc thoáng qua được thử lại nhanh; một sự cố dài nhận ngày càng ít lần thử mỗi phút, cho phía bên kia khoảng trống để hồi phục.",
            "**Một mức trần.** Không có nó, độ trễ tăng không giới hạn: lần thử 15 với base 1 giây sẽ chờ hơn hai tiếng. `min(maxDelay, base * 2^(attempt - 1))` giữ lần chờ dài nhất ở một giá trị bạn chọn, chẳng hạn 5 phút.",
            "**Jitter.** Hàng nghìn job thất bại trong cùng một giây cũng lùi lại cùng một khoảng, nên chỉ exponential backoff thôi vẫn đưa chúng quay lại cùng nhau, chỉ là ít thường xuyên hơn. **Full jitter** chọn độ trễ ngẫu nhiên trong khoảng từ 0 tới giá trị đã đặt trần: `floor(random() * capped)`. Làn sóng trở thành một dải trải đều.",
            "**Giới hạn: số lần thử tối đa và một deadline.** Dừng sau một số lần thử, và cũng dừng khi lần thử lại tiếp theo sẽ bắt đầu sau một deadline tính từ lần thử đầu tiên. Deadline là giới hạn mà người dùng nhận thấy: một chứng chỉ đến trong vòng 24 giờ là ổn, một kết quả chấm bài sau 10 phút thì không, vì người học đã rời trang.",
        ]),
        p("Rồi một ngoại lệ: khi lỗi mang theo **Retry-After** (một HTTP 429 hoặc 503 từ nhà cung cấp, được client của bạn chuyển thành mili giây), và nó dài hơn độ trễ bạn đã tính, hãy chờ theo Retry-After. Server biết trạng thái của chính nó rõ hơn công thức của bạn. Nếu Retry-After ngắn hơn độ trễ đã có jitter của bạn, giữ độ trễ của bạn: rút ngắn nó sẽ đưa làn sóng đồng bộ quay lại."),
        callout("info", "Vì sao là full jitter, chứ không chỉ một chút nhiễu",
            "Bài viết \"Timeouts, retries, and backoff with jitter\" của Amazon Builders' Library (xem Nguồn tham khảo) so sánh việc không có jitter với vài chiến lược jitter khi nhiều client tranh nhau cùng một tài nguyên. Thêm jitter trải các lần thử lại theo thời gian và giảm tổng khối lượng việc mà dịch vụ đang quá tải phải nhận; full jitter, một độ trễ phân bố đều giữa 0 và giá trị backoff, là biến thể đơn giản mà bài viết khuyến nghị làm mặc định. Một số độ trễ ra ngắn, thậm chí bằng 0. Đó là cố ý: điều quan trọng với nhà cung cấp là có bao nhiêu request đến mỗi giây, không phải một job chờ bao lâu."),
        h3("Khi nào không thử lại, hoặc không thử lại kiểu này"),
        bullets([
            "**Lỗi không thể tự hết.** Một lỗi 400 từ API email vì địa chỉ không hợp lệ sẽ thất bại y như vậy sau một giờ. Đánh dấu lần thử là `permanent` (bài 2) và không lên lịch thử lại; bài 6 nói về vòng lặp thử lại do AI viết đã quên điều này.",
            "**Có người đang chờ trên một socket.** Bên trong một HTTP request, hãy lùi lại hàng trăm mili giây, không phải hàng phút. Backoff dài thuộc về background job, nơi việc chờ chẳng tốn gì ngoài một timestamp bị lùi lại.",
            "**Việc đằng nào cũng bị thay thế.** Một lần tính lại bảng xếp hạng thất bại không cần mười lần thử lại: lần tính lại tiếp theo, vài giây sau, làm cùng việc với dữ liệu mới hơn. Một lần thử lại, hoặc không lần nào, là đủ.",
            "**Thử lại ở nhiều tầng.** Nếu mail client đã tự thử lại 3 lần bên trong mỗi lần thử của job, 10 lần thử của job thành 30 request cho mỗi chứng chỉ. Hãy thử lại ở một tầng, tầng job, và để client thất bại nhanh.",
            "**Job không idempotent.** Một lần thử lại có thể lặp lại một side effect mà lần thử thất bại đã làm (email đã đi, rồi kết nối bị ngắt). Thử lại chỉ an toàn khi job đã idempotent (bài 4).",
        ]),

        challenge("chal_quiz_bjm_131"),

        h2("4. Ví dụ minh họa: một hàm quyết định lần thử tiếp theo"),
        p("Giữ policy trong một hàm thuần với nguồn ngẫu nhiên được truyền vào. Khi đó nó dễ đọc, dễ kiểm thử với các con số cố định, và giống nhau ở mọi worker:"),
        code("typescript", `
// retry-policy.ts
export type RetryPolicy = { baseDelayMs: number; maxDelayMs: number; maxAttempts: number; deadlineMs: number };

export const CERTIFICATE_POLICY: RetryPolicy = {
    baseDelayMs: 2_000,          // first retry within 0-2 s
    maxDelayMs: 300_000,         // never wait more than 5 min between attempts
    maxAttempts: 12,
    deadlineMs: 24 * 3_600_000,  // a certificate is still useful the next day
};

/** null = do not retry. attempt = the attempt that just failed (1-based). */
export function nextRetryAt(
    attempt: number, failedAt: number, firstAttemptAt: number,
    policy: RetryPolicy, retryAfterMs: number | undefined, random: () => number,
): number | null {
    if (attempt >= policy.maxAttempts) return null;
    const capped = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** (attempt - 1));
    let delay = Math.floor(random() * capped);                         // full jitter
    if (retryAfterMs !== undefined && retryAfterMs > delay) delay = retryAfterMs;
    const retryAt = failedAt + delay;
    return retryAt > firstAttemptAt + policy.deadlineMs ? null : retryAt;
}`, "retry-policy.ts"),
        p("Worker gọi nó sau một lần thất bại có thể thử lại, theo cùng kiểu compare-and-set như bài 2: chuyển trạng thái `fail` ghi lại lần thất bại, và lần thử lại chỉ được lên lịch nếu policy trả về một thời điểm. Nếu không, job ở lại `failed`, hiện trong trang admin và được đếm trong một metric, thay vì bị thử lại mãi mãi:"),
        code("typescript", `
// certificates.processor.ts (excerpt): after a failed send
const retryAt = error.retryable
    ? nextRetryAt(job.attempts, Date.now(), job.firstAttemptAt, CERTIFICATE_POLICY, error.retryAfterMs, Math.random)
    : null;
if (retryAt !== null) {
    await this.jobs.scheduleRetry(job.id, new Date(retryAt));   // failed -> retrying, run_at = retryAt
} else {
    this.metrics.increment("job_gave_up_total", { queue: "certificates", reason: error.retryable ? "budget" : "permanent" });
}`, "certificates.processor.ts"),
        callout("warning", "Backoff có sẵn: kiểm tra hàng đợi của bạn thực sự làm gì",
            "BullMQ có sẵn backoff `fixed` và `exponential`, và các phiên bản gần đây thêm một tùy chọn jitter và chấp nhận một chiến lược backoff tùy chỉnh trên worker. SQS không có cài đặt backoff; consumer trì hoãn lần phân phối tiếp theo của một message bằng cách đổi visibility timeout của nó (ChangeMessageVisibility, tối đa 12 giờ). Tên tùy chọn, công thức và giới hạn chính xác khác nhau giữa các phiên bản, nên hãy đọc tài liệu hiện hành và kiểm thử các độ trễ bạn thực sự nhận được. Dù hàng đợi cung cấp gì, các câu hỏi về policy vẫn vậy: lỗi nào, bao nhiêu lần thử, deadline nào, và Retry-After có thắng không."),
        p("Chạy lại sự cố với `CERTIFICATE_POLICY`. 12.000 lần thử lại đầu tiên trải ra trong 0-2 giây thay vì một khoảnh khắc. Từ đó nhà cung cấp trả lời 429 với Retry-After: 60, dài hơn mọi độ trễ có jitter ở những lần thử đầu, nên mỗi job chờ 60 giây: một lần thử mỗi job mỗi phút thay vì mười hai. Khi nhà cung cấp hồi phục lúc 10:04, một job điển hình đã dùng 5 hoặc 6 trong 12 lần thử và deadline còn cách 24 giờ, nên lần thử tiếp theo thành công và không có gì rơi vào danh sách failed."),
        p("Hãy để ý Retry-After làm gì với độ trải: mọi job chờ cùng 60 giây, nên các job chỉ trải ra đúng bằng mức trải của những lần thất bại đầu tiên. Khi một server trả cùng một Retry-After cho mọi người, một số team thêm jitter lên trên nó (Retry-After cộng một phần ngẫu nhiên) để làn sóng quay lại cũng được trải ra. Khóa học này giữ quy tắc đơn giản hơn, lấy giá trị lớn hơn trong hai, để mức tối thiểu của server luôn được tôn trọng."),

        h2("5. Tính một lịch thử lại"),
        p("Hãy viết `planRetries(job, policy, random)`. Hàm này duyệt kết quả đã ghi của từng lần thử của một job, sau mỗi lần thất bại quyết định có thử lại không và khi nào, và trả về lịch kèm độ trễ và thời điểm tuyệt đối. Runner dùng chung một dãy ngẫu nhiên cho nhiều job, nên gọi `random()` khi không nên gọi cũng làm thay đổi độ trễ của job tiếp theo:"),
        challenge("chal_coding_bjm_132"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Unit test policy với các số ngẫu nhiên cố định.** Với `random = () => 0.5`, base 1.000 và cap 30.000, độ trễ sau các lần thử 1 tới 7 là 500, 1.000, 2.000, 4.000, 8.000, 15.000, 15.000. Kiểm thử các biên: random 0 cho 0, random 0.999999 vẫn dưới mức trần, một Retry-After lớn hơn độ trễ thì thắng, một lần thử lại đúng tại deadline được cho phép còn trễ một mili giây thì không.",
            "**Vẽ lịch trước khi đưa lên.** In ra trường hợp xấu nhất (random gần 1) cho toàn bộ ngân sách: số lần thử, tổng thời gian chờ cộng dồn, và thời điểm của lần thử cuối. Nếu lần thử cuối ở giây thứ 50 cho một job lẽ ra phải sống sót qua một sự cố ngừng dịch vụ một giờ, policy đã sai trước cả khi có sự cố.",
            "**Xem histogram thử lại trong một sự cố.** Trong staging, cho mail client trả về 503 trong 5 phút. Số request mỗi giây tới nhà cung cấp giả nên tăng đều sau khi hồi phục, không thành các đỉnh ở khoảng cách cố định. Bộ đếm `job_gave_up_total` nên giữ ở 0 với một sự cố ngắn hơn deadline.",
            "**Kiểm tra Retry-After từ đầu đến cuối.** Cho nhà cung cấp giả trả lời 429 với Retry-After: 30. Lần thử tiếp theo của job đó phải bắt đầu ít nhất 30 giây sau đó, thấy được trong `run_at` hoặc timestamp delayed của job.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Độ trễ cố định cho một dependency dùng chung.** Mọi job thất bại cùng nhau thì thử lại cùng nhau. Cách nhận ra: các đỉnh request ở khoảng cách không đổi trong dashboard của dependency suốt sự cố.",
            "**Exponential mà không có mức trần.** Ổn với 5 lần thử, vô lý với 15: những lần chờ cuối dài hàng giờ và trông như job bị mất. Cách nhận ra: các job ở `delayed` với thời điểm chạy cách nhiều ngày.",
            "**Jitter áp dụng sau mức trần, hoặc cộng thêm lên trên.** `min(cap, random * 2^n * base)` hoặc `capped + random * 100` làm thay đổi phân bố: độ trễ dồn lại ở mức trần hoặc vẫn đồng bộ. Cách nhận ra: một histogram độ trễ có một đỉnh tại một giá trị.",
            "**Bỏ qua Retry-After.** Nhà cung cấp giới hạn tốc độ chúng ta lâu hơn vì chúng ta cứ gõ cửa. Cách nhận ra: một chuỗi response 429 sát nhau hơn giá trị Retry-After của chúng.",
            "**Ngân sách chỉ tính bằng số lần thử.** Mười lần thử có thể là 50 giây hoặc 3 ngày tùy độ trễ. Cách nhận ra: không ai nói được một job được thử lại bao lâu trước khi bỏ cuộc. Hãy thêm deadline và ghi nó cạnh policy.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Chỉ thử lại những lỗi có thể tự hết, ở một tầng, khi job đã idempotent; mọi thứ khác đưa thẳng tới failed.",
            "Độ trễ = floor(random() * min(maxDelay, base * 2^(attempt - 1))): tăng theo cấp số mũ, có mức trần, và full jitter để các job thất bại cùng nhau không quay lại cùng nhau; một Retry-After lớn hơn từ server thì thắng.",
            "Giới hạn thử lại bằng số lần thử tối đa và bằng một deadline tính từ lần thử đầu tiên phù hợp với job, và kiểm thử lịch với một nguồn ngẫu nhiên được truyền vào trước khi một sự cố ngừng dịch vụ kiểm thử nó thay bạn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Amazon Builders' Library: Timeouts, retries, and backoff with jitter - aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/",
            "RFC 9110, HTTP Semantics: mục 10.2.3 (Retry-After) - rfc-editor.org/rfc/rfc9110",
            "Tài liệu BullMQ: retrying failing jobs và custom backoff strategies - docs.bullmq.io",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết chính sách thử lại của từng job trong hệ thống của bạn vào một bảng: các lỗi có thể thử lại, độ trễ base, mức trần, số lần thử tối đa, deadline, và điều gì xảy ra khi hết ngân sách. In lịch trường hợp xấu nhất cho từng job với random gần 1 và kiểm tra rằng nó sống sót qua sự cố ngừng dịch vụ dài nhất của dependency trong năm qua. Sau đó tìm một chỗ mà hai tầng cùng thử lại một lời gọi và bỏ một trong hai."),
    ],
});
