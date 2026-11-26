// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Rate limit theo từng người dùng cho bài nộp",
    description:
        "Trong ngày thi thử, một giới hạn theo IP trên POST /submissions đã trả về 1.870 response 429 cho một phòng lab đại học gồm 118 người học, trong khi userscript của một người học nộp lại mỗi 200 ms mà không hề bị giới hạn. Bạn sẽ học rate limit bảo vệ điều gì (tính công bằng, không phải tổng năng lực tải), vì sao key phải là người học đã đăng nhập và chỉ fallback về IP với traffic ẩn danh, cách định cỡ một token bucket từ các ước lượng năng lực tải, cách override cho ngày thi và Retry-After hoạt động, và vì sao chỉ an toàn khi quên một bucket nhàn rỗi lúc nó đã đầy.",

    scenario: {
        role: "Kỹ sư backend sở hữu đường nộp bài, nền tảng học CodeDev",
        problem:
            "Trong kỳ thi thử hôm thứ Bảy, 10:00-10:10, bộ phận hỗ trợ nhận 40 ticket từ một trường đại học: \"Quá nhiều yêu cầu, hãy thử lại sau\" ở mỗi lần nhấn Chạy code, với cả một phòng. Cũng trong mười phút đó, hàng đợi chấm bài phình quá 30.000 job (bài 8), và 2.960 trong số 41.000 bài nộp đến từ một người học duy nhất, learner-8812, có userscript nhấn Chạy code mỗi 200 ms. Giới hạn duy nhất trên POST /submissions là một quy tắc ở gateway: 10 request mỗi giây cho mỗi địa chỉ IP của client. Kỳ thi thật diễn ra sau hai tuần nữa, ở mức đỉnh dự kiến là 340 bài nộp mỗi giây.",
    },

    content: [
        h2("1. Sự cố: một giới hạn phạt cả một phòng và bỏ sót một script"),
        p("Gateway đứng trước API của CodeDev (https://api.codedev.test) chỉ có một quy tắc cho bài nộp kể từ khi nền tảng ra mắt:"),
        code("text", `
# gateway.conf - POST /submissions
limit_req_zone $binary_remote_addr zone=submit_ip:10m rate=10r/s;
location = /submissions {
    limit_req zone=submit_ip burst=20 nodelay;     # 429 when the IP is over 10 r/s (+20 burst)
    proxy_pass http://api;
}`, "gateway.conf"),
        p("Quy tắc trông hợp lý: không ai gõ code nhanh tới mức nộp mười lần một giây. Access log của kỳ thi thử, nhóm theo địa chỉ và theo người học, cho thấy vì sao nó thất bại theo cả hai hướng:"),
        code("text", `
10:00-10:10 POST /submissions, grouped by client_ip
client_ip        learners  requests   429s   per learner per second
203.0.113.40          118     7,412  1,870   0.10      <- university lab behind one NAT address
198.51.100.23           1     2,960      0   4.93      <- learner-8812, userscript every 200 ms
(19,840 other IPs)  19,310    30,628    112   0.003`, "access log, mock exam"),
        p("Mỗi người học trong phòng lab nộp khoảng mười giây một lần, một nhịp bình thường cho một kỳ thi, nhưng 118 người trong số họ dùng chung một địa chỉ công khai, nên gateway cộng dồn họ lên thành 12 request mỗi giây và từ chối một phần tư số đó. learner-8812 gửi năm request mỗi giây từ một địa chỉ của riêng nó, dưới 10 r/s, và request nào cũng tới được hàng đợi. Giới hạn đã đếm sai thứ."),

        h2("2. Rate limit dùng để làm gì"),
        p("Trước khi chọn con số, hãy tách hai công việc dễ bị nhầm lẫn:"),
        bullets([
            "**Tính công bằng và kiểm soát lạm dụng (bài học này).** Không một client nào được lấy nhiều hơn phần của mình: một script, một vòng lặp thử lại bị kẹt hay một lỗi trong trình soạn thảo khiến nó nộp lại sau mỗi phím gõ đều nên đụng tường từ rất lâu trước khi làm hại người khác. Giới hạn này là **theo từng client**, và một người dùng sản phẩm bình thường không bao giờ nên chạm tới nó.",
            "**Bảo vệ năng lực tải (bài 8).** Các trình chấm bài chỉ chấm được một số job nhất định mỗi giây. Giới hạn đó là **toàn cục**, và nó phải đứng vững ngay cả khi mọi client đều cư xử đúng mực. Một giới hạn theo từng người học không thể làm việc này: 20.000 người học hoạt động hằng ngày x 0,2 bài nộp mỗi giây là 4.000 mỗi giây, hơn mười lần mức đỉnh ngày thi mà nền tảng được xây để chịu.",
        ]),
        p("Vì vậy giới hạn theo từng người học là một **rào chắn**, được định cỡ cao hơn hẳn mức dùng bình thường, còn backpressure trên hàng đợi bài nộp (bài tiếp theo) mới là cơ chế kiểm soát **năng lực tải**. Một thiết kế dựa vào rate limit để bảo vệ các trình chấm bài sẽ hoặc chặt tới mức người học thật chạm phải nó, hoặc lỏng tới mức không bảo vệ được gì."),
        h3("Đặt key theo ai, không theo ở đâu"),
        p("API đã biết ai đang gọi: access token được xác minh trước khi handler chạy. Hãy dùng danh tính đó làm key. Một địa chỉ IP xác định một đường mạng, không phải một con người: NAT của trường học và công ty đặt hàng trăm người sau một địa chỉ, nhà mạng di động xoay vòng địa chỉ, và một script quyết tâm có thể dùng nhiều địa chỉ. Chỉ giữ giới hạn đặt key theo IP ở nơi IP là tất cả những gì bạn có, mà trên CodeDev nghĩa là traffic **ẩn danh** (playground công khai trên các landing page của khóa học), và hãy làm nó chặt hơn, vì client ẩn danh tốn chi phí chấm như nhau mà lại rất rẻ để nhân bản."),
        callout("info", "Nội dung này đã được dạy kỹ ở đâu",
            "Khóa Redis Patterns (bài \"Rate limit với Redis: fixed window & sliding window\") so sánh fixed window, sliding window và các lệnh Redis của chúng, còn API Design for Production (bài \"Header rate limit & Retry-After\") trình bày contract của response. Bài học này dùng lại cả hai và tập trung vào các quyết định thiết kế: key, các con số, ngày thi và vòng đời của trạng thái."),

        h2("3. Một token bucket, định cỡ từ các ước lượng"),
        p("Một **token bucket** cấp cho mỗi key `capacity` token và thêm `refillPerSec` token mỗi giây, không bao giờ vượt quá `capacity`. Mỗi request lấy một token; khi không còn nguyên một token nào, request nhận `429`. Hai con số diễn đạt hai lời hứa khác nhau: **capacity** (sức chứa) là đợt dồn dập mà một người học có thể gửi cùng lúc (chạy các bài kiểm thử ba lần liên tiếp sau khi sửa một lỗi gõ nhầm), **refill** (tốc độ nạp lại) là tốc độ duy trì qua nhiều phút. Một fixed window không nói được cả hai, và nó để một client gửi gấp đôi giới hạn của mình vắt qua ranh giới window."),
        p("Hãy định cỡ các con số từ dữ liệu, không theo cảm tính. Con số lập kế hoạch của bài 2 là khoảng 5 bài nộp cho mỗi người học hoạt động mỗi ngày; vào ngày thi, mức đỉnh là 340 bài nộp mỗi giây. Một truy vấn trên bảng submissions của kỳ thi thử cho ra nhịp của con người:"),
        code("sql", `
-- seconds between consecutive submissions of the same learner, mock exam window
SELECT percentile_cont(ARRAY[0.01, 0.05, 0.5])
         WITHIN GROUP (ORDER BY gap_s) AS gaps
FROM (
  SELECT EXTRACT(EPOCH FROM created_at - lag(created_at) OVER (PARTITION BY user_id ORDER BY created_at)) AS gap_s
  FROM submissions
  WHERE created_at >= '2026-10-24 10:00' AND created_at < '2026-10-24 10:10'
    AND user_id <> 'learner-8812'
) g
WHERE gap_s IS NOT NULL;

--  gaps
-- {1.8, 6.4, 58.0}      p1 = 1.8 s, p5 = 6.4 s, median = 58 s`, "psql"),
        p("Một nửa số khoảng cách là khoảng một phút; 5% dưới 6,4 giây và chúng đến theo từng đợt dồn dập ngắn. Giới hạn của CodeDev cho một người học đã đăng nhập: **capacity 5, refill 0,2 mỗi giây** (một token mỗi 5 giây, 12 mỗi phút). Một đợt năm request đi qua, và một người học nộp mỗi phút một lần không bao giờ thấy 429. Với traffic ẩn danh theo từng IP: **capacity 2, refill 0,05 mỗi giây** (một token mỗi 20 giây). Hãy đối chiếu lựa chọn với log trước khi đưa lên production: phát lại các request của kỳ thi thử qua limiter (đúng việc bài tập bên dưới làm) và đếm số 429 theo từng người học. Một giới hạn tốt từ chối learner-8812 và gần như không ai khác."),
        h3("Override cho ngày thi"),
        p("Trong một khung giờ thi, dàn trình chấm bài scale lên theo lịch, nhưng nó vẫn hữu hạn, và một đợt nộp lại dồn dập trong phút cuối là traffic đắt nhất của cả tháng. CodeDev siết mọi bucket trong khung giờ đó: **capacity 3, refill 0,1 mỗi giây**. Hai chi tiết làm cho override an toàn:"),
        bullets([
            "**Nó lấy giá trị thấp hơn của từng con số**, nó không thay thế các giới hạn: min(5, 3) cho người học, nhưng bucket ẩn danh giữ mức chặt hơn của mình, min(2, 3) = 2. Một override thay thế mọi giới hạn sẽ *nới lỏng* traffic ẩn danh trong kỳ thi.",
            "**Nó áp dụng tại thời điểm của request.** Một bucket đang giữ 5 token khi khung giờ mở bị cắt xuống 3 ở request kế tiếp của nó, và khi khung giờ đóng thì capacity bình thường lại được áp dụng và bucket nạp lại tới mức đó. Khung giờ là khoảng nửa mở, `fromMs <= now < toMs`, nên các ranh giới không mơ hồ.",
        ]),

        challenge("chal_quiz_sdc_311"),

        h2("4. Ví dụ minh họa: limiter trên một đồng hồ giả"),
        p("Limiter nhận `now` làm tham số thay vì đọc đồng hồ, nên các bài kiểm thử có thể phát lại cả một kỳ thi trong vài mili giây. Nó giữ token dưới dạng **micro-token** nguyên: với một tốc độ như 0,3 mỗi giây, việc cộng `elapsed * 0.3 / 1000` bằng số thực dấu phẩy động sẽ trôi dần (`0.1 + 0.2` không phải là `0.3`), và một bucket lẽ ra giữ đúng 1 token lại giữ 0,9999999 và từ chối một request lẽ ra nó phải cho qua. Với 1 token = 1.000.000 micro-token, một tốc độ r mỗi giây đúng bằng `r * 1000` micro-token mỗi mili giây:"),
        code("typescript", `
const TOKEN = 1_000_000;                        // micro-tokens per token

function refill(b: { tokens: number; last: number }, now: number, capacity: number, perSec: number): number {
  const rate = Math.round(perSec * 1000);       // micro-tokens per millisecond (0.2/s -> 200)
  return Math.min(capacity * TOKEN, b.tokens + (now - b.last) * rate);
}

// learner-8812, capacity 5, refill 0.2/s: five requests at 0..800 ms empty the bucket
const b = { tokens: 0, last: 800 };
b.tokens = refill(b, 1000, 5, 0.2);             // 200 ms later: 40,000 micro-tokens (0.04 token)
const waitMs = Math.ceil((TOKEN - b.tokens) / 200);   // 4,800 ms until one whole token
const retryAfterSec = Math.ceil(waitMs / 1000);       // 5: round UP, or the client is rejected again`, "tokenBucket.ts"),
        p("Response mang theo những gì client cần để lùi lại cho đúng:"),
        code("text", `
HTTP/1.1 429 Too Many Requests
Retry-After: 5
Content-Type: application/problem+json

{"type":"https://api.codedev.test/problems/rate-limited","title":"Too many submissions",
 "code":"SUBMISSION_RATE_LIMITED","retryAfterSec":5,"traceId":"4bf92f3577b34da6"}`, "response"),
        p("Việc làm tròn quan trọng hơn vẻ ngoài của nó. `Retry-After` tính bằng giây nguyên; nếu 4,8 giây được làm tròn thành 4, một client cư xử đúng mực sẽ quay lại sớm 0,8 giây, bị từ chối lần nữa, và số 429 tăng gấp đôi đúng lúc hệ thống bận nhất. Hãy làm tròn **lên**."),

        h2("5. Vòng đời của trạng thái: khi nào được quên một bucket?"),
        p("200.000 người học đã đăng ký tài khoản nghĩa là tối đa 200.000 bucket, cộng thêm một bucket cho mỗi IP ẩn danh. Quên các bucket nhàn rỗi là cần thiết, và nó có một cái bẫy: một bucket bị quên sẽ quay lại ở trạng thái **đầy**. Quên một bucket đang vơi một nửa là trao cho người học những token họ chưa kiếm được. Quy tắc khiến eviction trở nên vô hình rất đơn giản: **chỉ loại bỏ một bucket mà đằng nào cũng đã đầy**. Trong Redis, đó là một TTL của key ít nhất bằng `capacity / refill` sau request cuối (25 giây cho một người học, 40 giây cho một IP ẩn danh, 30 giây cho một bucket ngày thi), cộng một khoảng dự trữ; trong bộ nhớ, đó là một lần quét kiểm tra cả thời gian nhàn rỗi lẫn số token đã nạp lại."),
        code("typescript", `
// sweep before each decision: idle long enough AND full at the limits in force now
for (const [key, bucket] of buckets) {
  const { capacity, rate } = limitsInForce(bucket.limit, now);
  const full = Math.min(capacity, bucket.tokens + (now - bucket.last) * rate) >= capacity;
  if (now - bucket.last >= idleTtlMs && full) buckets.delete(key);
}`, "sweep.ts"),
        callout("warning", "Một limiter, không phải mỗi instance một limiter",
            "Bài tập giữ các bucket trong bộ nhớ để dễ kiểm thử. API chạy trên nhiều instance sau một load balancer; một limiter trong bộ nhớ của từng instance sẽ nhân giới hạn lên theo số instance và để client chọn instance còn token. Trên production, cùng phép tính đó chạy ở một nơi: một script Lua trên Redis mà API vốn đã dùng (Redis Patterns), với quy tắc TTL ở trên. Nếu Redis đó không truy cập được, hãy fail **open** với người học đã đăng nhập (backpressure vẫn bảo vệ các trình chấm bài) và tiếp tục đếm trong bộ nhớ cục bộ như một fallback yếu hơn."),

        h2("6. Tự tay xây dựng"),
        p("Hãy hiện thực limiter với cả ba key của thiết kế: một bucket cho mỗi người học đã đăng nhập, một bucket chặt hơn cho mỗi IP ẩn danh, override cho ngày thi, Retry-After làm tròn lên, số token còn lại, và một lần quét quên các bucket nhàn rỗi mà không làm thay đổi một quyết định nào. Runner phát lại các request của kỳ thi thử theo thứ tự thời gian."),
        challenge("chal_coding_sdc_312"),

        h2("7. Cách kiểm chứng"),
        numbered([
            "**Phát lại một khung giờ thật.** Xuất các request của một khung giờ thi (thời điểm, user id, IP của client) và chạy chúng qua limiter ở chế độ offline. Đếm số 429 theo từng người học: mục tiêu là \"các client chạy script và không ai khác\". So sánh với log theo IP của gateway trong cùng khung giờ.",
            "**Unit test trên một đồng hồ giả** cho từng quy tắc: một đợt capacity + 2 request (hai lần 429 với đúng Retry-After), một request 1 ms trước và đúng tại thời điểm một token hoàn tất, cả hai biên của khung giờ thi, một bucket nhàn rỗi chưa đầy sống sót qua một lần quét.",
            "**Một bất biến về eviction.** Chạy cùng một log request hai lần, một lần với idleTtlMs = Infinity và một lần với TTL của production. Các quyết định phải giống hệt nhau; chỉ số lượng bucket được phép khác.",
            "**Metric trên production**: số 429 mỗi phút tách theo loại key (`user`, `ip`) và theo route, cùng số key riêng biệt bị từ chối. Một đợt tăng đột ngột số người học riêng biệt bị từ chối nghĩa là giới hạn đang làm hại người thật; một đợt tăng đột ngột từ vài key nghĩa là nó đang hoạt động.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Đặt key cho traffic đã đăng nhập theo IP.** Các mạng dùng chung nhận 429 trong khi script từ một địa chỉ riêng lại đi qua. Cách nhận ra: log 429 cho thấy vài địa chỉ có nhiều user id riêng biệt.",
            "**Dùng rate limit để bảo vệ năng lực tải.** Hãy cộng giới hạn theo từng người học trên toàn bộ người học hoạt động và so với thông lượng của trình chấm bài; nếu tổng cao hơn nhiều, giới hạn không bảo vệ được gì ở mức toàn cục. Cách nhận ra: hàng đợi vẫn phình ra vào ngày thi trong khi 429 vẫn hiếm.",
            "**Làm tròn Retry-After xuống hoặc tới giây gần nhất.** Client quay lại sớm và bị từ chối lần nữa. Cách nhận ra: một lần 429 thứ hai cho cùng một key trong vòng một giây quanh thời điểm đã thông báo.",
            "**TTL ngắn hơn thời gian nạp lại.** Mọi bucket hết hạn đều quay lại ở trạng thái đầy, nên tốc độ thực tế là capacity / TTL. Cách nhận ra: phát lại có và không có eviction cho ra các quyết định khác nhau.",
            "**Một override thay thế các giới hạn thay vì lấy giá trị thấp hơn.** Traffic ẩn danh được nới lỏng trong kỳ thi. Cách nhận ra: số 429 của traffic ẩn danh giảm khi khung giờ thi mở.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Rate limit theo từng client là chuyện công bằng: đặt key theo người học đã đăng nhập, chỉ fallback về một bucket theo IP chặt hơn với traffic ẩn danh, và định cỡ nó từ các khoảng cách đo được để mức dùng bình thường không bao giờ chạm tới.",
            "Một token bucket nêu một đợt dồn dập (capacity) và một tốc độ duy trì (refill); hãy tính nó một cách lười trên một đồng hồ giả bằng đơn vị nguyên, trả lời 429 với Retry-After làm tròn lên, và siết nó vào ngày thi bằng giá trị thấp hơn của từng con số.",
            "Chỉ được quên các bucket nhàn rỗi khi chúng đằng nào cũng đã đầy; bảo vệ tổng năng lực tải của các trình chấm bài là một cơ chế kiểm soát khác, backpressure, trong bài tiếp theo.",
        ]),

        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Hãy chuyển limiter của bạn sang một script Lua của Redis (một HGET/HSET cho tokens và last_ms, PEXPIRE ít nhất bằng capacity / refill), rồi phát lại cùng một log request với cả hai phiên bản và diff các quyết định. Sau đó nhấn Chạy code sáu lần thật nhanh trong trình duyệt và kiểm tra response 429 cùng Retry-After của nó trong tab Network."),
    ],
});
