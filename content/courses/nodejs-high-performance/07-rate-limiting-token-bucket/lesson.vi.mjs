// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Rate limit bằng token bucket",
    description:
        "Vòng lặp thử lại của một người bán làm ngập API thanh toán và mọi người bán khác bắt đầu bị timeout. Bạn sẽ học vì sao một bộ đếm fixed window để lọt gấp đôi giới hạn, xây một token bucket với đồng hồ được inject, trả lời bằng 429 và Retry-After, và dùng chung giới hạn giữa các instance bằng Redis.",

    scenario: {
        role: "Lập trình viên backend, nền tảng thanh toán của một sàn thương mại điện tử",
        problem:
            "Black Friday, 20:00. Một người bán lớn deploy một plugin checkout có bug: khi POST /payments chậm, nó thử lại ngay lập tức, trong một vòng lặp chặt, từ 40 server. Trong vòng hai phút, riêng API key đó tạo ra 70% traffic. Connection pool của database cạn kiệt, độ trễ p99 của mọi người bán khác đi từ 180 ms lên 9 s, và kỹ sư trực phải chặn key đó bằng tay. Hạng mục hành động của postmortem: rate limit theo từng người bán, tự động bảo vệ tất cả những người còn lại.",
    },

    content: [
        h2("1. Sự cố"),
        p("Không có gì trong API thanh toán bị hỏng. Mọi request đều hợp lệ, đã xác thực và được xử lý đúng - chỉ là có quá nhiều request từ một client. Năng lực xử lý là thứ dùng chung: connection pool, CPU và bên xử lý thẻ phía sau không quan tâm một request thuộc về người bán nào, nên một client ồn ào làm tất cả xuống cấp."),
        p("Một **rate limiter** đặt trần cho lượng công việc mà một key (một API key, một người bán, một người dùng, một IP) có thể yêu cầu trong một đơn vị thời gian và từ chối phần vượt quá một cách rẻ tiền - trước khi nó chạm tới database. Làm tốt thì nó biến \"ai cũng chậm\" thành \"một client nhận `429 Too Many Requests` và mọi người khác vẫn ổn\"."),
        bullets([
            "**Chọn key một cách có chủ đích.** Giới hạn theo API key hoặc người bán để công bằng về nghiệp vụ; thêm một giới hạn thô hơn theo IP ở phía trước cho các endpoint chưa xác thực như login.",
            "**Từ chối sớm.** Limiter chạy trước khi parse body và truy cập database, nên một request bị từ chối chỉ tốn vài micro giây.",
            "**Route khác nhau, ngân sách khác nhau.** Đọc trạng thái một khoản thanh toán thì rẻ; tạo một khoản thanh toán hay một đợt chi trả hàng loạt thì đắt và nhận một giới hạn chặt hơn.",
        ]),
        callout("info", "Rate limiting không phải là load shedding",
            "Một rate limiter cưỡng chế một contract theo từng client (\"100 khoản thanh toán mỗi phút cho mỗi người bán\"). Load shedding bảo vệ toàn bộ server khi nó quá tải, bất kể ai đang yêu cầu. Thường thì bạn muốn cả hai; bài này nói về cái thứ nhất."),

        h2("2. Fixed window và burst ở ranh giới"),
        p("Limiter đầu tiên mà phần lớn các team viết là một bộ đếm cho mỗi key mỗi phút:"),
        code("javascript", `
async function fixedWindowAllow(redis, apiKey, limit = 100) {
    const minute = Math.floor(Date.now() / 60000);
    const key = \`ratelimit:\${apiKey}:\${minute}\`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 60);
    return count <= limit;
}`, "fixedWindow.js"),
        p("Nó rẻ - một bộ đếm cho mỗi key - và dễ suy luận. Nhưng window có các cạnh cứng. Hãy nghĩ xem bộ đếm còn nhớ gì một mili giây sau 12:01:00."),
        challenge("chal_quiz_nhp_301"),
        p("Có hai bản sửa phổ biến:"),
        bullets([
            "**Sliding window log**: lưu một timestamp cho mỗi request (một sorted set của Redis) và đếm những cái nằm trong 60 giây gần nhất. Chính xác, nhưng bộ nhớ tăng theo giới hạn.",
            "**Sliding window counter**: giữ bộ đếm của window hiện tại và window trước đó rồi ước lượng `previous * overlap + current`. Rẻ và đủ sát cho phần lớn API.",
        ]),
        p("Cả hai đều trả lời câu \"có bao nhiêu request trong phút vừa qua?\". Với API thanh toán thường có một câu hỏi hay hơn: \"client này được gửi một burst lớn cỡ nào, và tính trung bình nó được đi nhanh cỡ nào?\" Đó chính xác là điều một token bucket diễn đạt."),

        h2("3. Token bucket"),
        p("Hãy hình dung một bucket chứa tối đa `capacity` token và được refill với tốc độ đều `refillPerSecond`. Mỗi request lấy một token (hoặc nhiều hơn với các thao tác đắt). Nếu không đủ token, request bị từ chối và không có gì bị lấy đi."),
        bullets([
            "`capacity` là **burst** mà bạn chấp nhận: một client vừa nhàn rỗi có thể gửi từng này request cùng lúc.",
            "`refillPerSecond` là **tốc độ duy trì**: trong một khoảng thời gian dài không ai vượt được nó, dù các request được căn giờ thế nào.",
            "Bucket không bao giờ chứa nhiều hơn `capacity`, nên nhàn rỗi một giờ không kiếm được một giờ burst.",
        ]),
        image("fixed-window-vs-token-bucket", {
            alt: "Hai dòng thời gian của cùng một burst 200 request. Fixed window chấp nhận 100 ở mỗi bên của ranh giới 12:01:00; token bucket chấp nhận 100, cạn, và từ chối 100 cái tiếp theo với 429 trong lúc nó refill chậm rãi.",
            caption: "Fixed window đặt lại ở ranh giới và để lọt 200. Bucket nhớ rằng nó vừa bị vét cạn.",
        }),
        h3("Không timer: refill kiểu lazy"),
        p("Bạn không cần một timer thêm token sau mỗi vài mili giây. Hãy lưu hai con số cho mỗi key - số token và thời điểm bạn nhìn lần cuối - và ở mỗi request cộng thêm số token kiếm được kể từ đó:"),
        code("javascript", `
// tokens earned since the last request, never above capacity
const elapsedMs = current - lastRefillAt;
tokens = Math.min(capacity, tokens + elapsedMs * refillPerSecond / 1000);
lastRefillAt = current;`),
        p("Khi một request bị từ chối, chính phép tính đó cho client biết chính xác phải chờ bao lâu: số token còn thiếu chia cho tốc độ refill."),
        callout("tip", "Inject đồng hồ",
            "Lấy thời gian hiện tại từ một hàm now() được truyền vào, không phải từ Date.now() bên trong limiter. Khi đó các bài kiểm thử có thể phát lại một dòng thời gian trong vài micro giây, và bạn có thể suy luận về các edge case (ranh giới chính xác, khoảng nhàn rỗi dài) mà không cần sleep."),
        challenge("chal_coding_nhp_302", "Giữ hai mẩu trạng thái: số token và thời điểm của lệnh gọi gần nhất. Refill trước, rồi mới quyết định. Một request bị từ chối không được tiêu thứ gì."),

        h2("4. Bảo client chậm lại: 429 và Retry-After"),
        p("Một lần từ chối là một phần của contract API của bạn. Hãy trả về `429 Too Many Requests` kèm một header `Retry-After` (tính bằng giây) để các client cư xử đúng mực lùi lại thay vì nện vào bạn, và kèm các header rate limit chuẩn để chúng tự điều tiết nhịp trước khi đâm vào tường."),
        code("javascript", `
function rateLimit(limiterFor) {
    return (req, res, next) => {
        const bucket = limiterFor(req.auth.merchantId, req.route.path);
        const cost = req.route.path === "/payouts/bulk" ? 10 : 1;
        const { allowed, retryAfterMs } = bucket.take(cost);

        if (allowed) return next();

        res.set("Retry-After", String(Math.ceil(retryAfterMs / 1000)));
        res.status(429).json({ error: "RATE_LIMITED", retryAfterMs });
    };
}`, "middleware/rateLimit.js"),
        bullets([
            "Làm tròn `Retry-After` **lên**: bảo một client thử lại sau 0 giây chỉ tạo ra thêm một 429 nữa.",
            "Không bao giờ tính một 429 là thất bại trong circuit breaker hay logic thử lại của chính bạn - đó là hệ thống đang hoạt động đúng như thiết kế.",
            "Client nên kết hợp `Retry-After` với backoff có jitter để hàng nghìn client bị từ chối không cùng quay lại trong cùng một mili giây.",
        ]),
        callout("warning", "Đừng rate limit hai lần cho các lần thử lại của cùng một khoản thanh toán",
            "Nếu một client thử lại một khoản thanh toán với cùng Idempotency-Key, response được phát lại là rẻ. Một số team áp dụng limiter sau bước tra cứu idempotency để một lần phát lại không bao giờ đốt một token - hãy quyết định điều này một cách tường minh thay vì để nó xảy ra tình cờ."),

        h2("5. Một giới hạn, nhiều instance: Redis"),
        p("Một bucket trong bộ nhớ cho mỗi tiến trình là ổn với một instance duy nhất. Sau một load balancer với sáu instance, mỗi instance giữ bucket riêng và client trên thực tế nhận gấp sáu lần giới hạn. Trạng thái phải được dùng chung, và chuỗi đọc-refill-ghi phải **nguyên tử** - nếu không, hai instance có thể đọc cùng một số token và cả hai cùng tiêu token cuối cùng (chính race read-modify-write ở bài 1.1)."),
        p("Limiter dùng chung đơn giản nhất là bộ đếm fixed window ở mục 2. Hai lệnh của nó trông vô hại:"),
        challenge("chal_quiz_nhp_303"),
        p("Với một token bucket, hãy đặt cả chuỗi đọc-refill-quyết định-ghi vào một Lua script. Redis chạy một script mà không xen các lệnh khác vào, nên nó nguyên tử trên mọi instance:"),
        code("lua", `
-- KEYS[1] = bucket key, ARGV = capacity, refill_per_ms, now_ms, cost
local capacity = tonumber(ARGV[1])
local rate     = tonumber(ARGV[2])
local now      = tonumber(ARGV[3])
local cost     = tonumber(ARGV[4])

local state  = redis.call("HMGET", KEYS[1], "tokens", "ts")
local tokens = tonumber(state[1]) or capacity
local ts     = tonumber(state[2]) or now

tokens = math.min(capacity, tokens + (now - ts) * rate)
local allowed = tokens >= cost
if allowed then tokens = tokens - cost end

redis.call("HSET", KEYS[1], "tokens", tokens, "ts", now)
redis.call("PEXPIRE", KEYS[1], math.ceil(capacity / rate) * 2)
return { allowed and 1 or 0, tostring(tokens) }`, "token_bucket.lua"),
        bullets([
            "**Một round trip** cho mỗi request: nạp script một lần bằng `SCRIPT LOAD` và gọi nó bằng `EVALSHA`.",
            "**Cho các bucket nhàn rỗi hết hạn.** Một bucket đầy không mang thông tin gì, nên `PEXPIRE` để Redis quên những key đã im lặng một thời gian.",
            "**Nguồn đồng hồ.** Chỉ truyền `now` từ ứng dụng nếu đồng hồ của các instance được đồng bộ tốt; nếu không, hãy đọc `redis.call(\"TIME\")` bên trong script để một đồng hồ duy nhất quyết định.",
            "**Quyết định kiểu thất bại.** Nếu Redis sập, phần lớn API thanh toán fail open (cho qua, kèm một cảnh báo) với thao tác đọc và lùi về một giới hạn cục bộ thận trọng với thao tác ghi.",
        ]),

        h2("6. Checklist"),
        bullets([
            "Chọn key giới hạn (người bán, API key, người dùng, IP) và một ngân sách cho mỗi route; thao tác đắt tốn nhiều token hơn.",
            "Tránh fixed window trần khi burst quan trọng: chúng cho phép tới 2x giới hạn quanh một ranh giới.",
            "Token bucket: `capacity` = burst được phép, `refillPerSecond` = tốc độ duy trì; refill kiểu lazy và đặt trần ở capacity.",
            "Từ chối bằng `429` và một `Retry-After` đã làm tròn lên; không bao giờ tiêu token cho một request bị từ chối.",
            "Giới hạn dùng chung giữa các instance cần cập nhật nguyên tử: một Lua script, hoặc INCR và EXPIRE trong cùng một script hay MULTI.",
            "Inject đồng hồ để các edge case của limiter được kiểm thử một cách tất định.",
        ]),
    ],
});
