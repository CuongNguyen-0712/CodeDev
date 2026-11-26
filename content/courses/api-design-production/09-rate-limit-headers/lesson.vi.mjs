// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Header rate limit & Retry-After",
    description:
        "Một lớp 42 người học trong một phòng máy của trường chạm phải rate limit theo IP sau năm phút làm một bài tập có giới hạn thời gian: web client thử lại liên tục trong vòng lặp còn ứng dụng mobile crash vì một 429 dạng HTML. Bạn sẽ học khi nào nên giới hạn theo người dùng và khi nào theo IP, cách trả 429 với Retry-After và một body problem+json như mọi lỗi khác, client đọc được những header rate limit nào (và vì sao tên của chúng vẫn là bản nháp), cách ghi lại các giới hạn trong OpenAPI, và client nên lùi lại như thế nào.",

    scenario: {
        role: "Lập trình viên backend, nền tảng CodeDev API",
        problem:
            "Lúc 15:00 thứ Sáu, một lớp 42 người học trong phòng máy của một trường đại học bắt đầu một bài tập có giới hạn thời gian trên CodeDev. Lúc 15:03, các bài nộp bắt đầu thất bại với gần như tất cả mọi người. Access log cho thấy cùng một IP client cho mọi người học - địa chỉ NAT của trường - và rate limit của nginx được thêm sau một sự cố scraping cho phép 60 request mỗi phút trên mỗi IP với /submissions. Web client coi mỗi 429 là có thể thử lại và gửi lại ngay lập tức, nên cả phòng máy tiêu hết ngân sách nhanh hơn. Ứng dụng mobile crash: nginx trả 429 bằng một trang HTML, còn parser lỗi của ứng dụng kỳ vọng JSON. Người học ngoài phòng máy không gặp vấn đề gì cả.",
    },

    content: [
        h2("1. Sự cố: 42 người học, một địa chỉ IP"),
        p("Truy vấn đầu tiên của kỹ sư trực sự cố nhóm các request bị từ chối theo IP và theo người dùng:"),
        code("text", `
15:03:11.402  POST /submissions  ip=203.0.113.24  user=u_311  -> 429  (nginx)
15:03:11.418  POST /submissions  ip=203.0.113.24  user=u_287  -> 429  (nginx)
15:03:11.420  POST /submissions  ip=203.0.113.24  user=u_311  -> 429  (nginx)   <- retried after 18 ms
15:03:11.455  POST /submissions  ip=203.0.113.24  user=u_402  -> 429  (nginx)

rejected 15:03-15:10: 3,912 requests, 1 ip, 42 users`, "edge access log"),
        p("Không người học riêng lẻ nào làm gì sai. Mỗi người nộp vài lần một phút, điều bình thường trong một bài tập; gộp lại họ là 42 người sau một địa chỉ. Giới hạn đó nhằm chặn một scraper, và nó được tính theo danh tính duy nhất mà nginx biết: IP. Rồi hai hành vi của client biến một lần chậm lại thành một sự cố ngừng dịch vụ:"),
        bullets([
            "**Web client thử lại 429 ngay lập tức.** Mỗi request bị từ chối quay lại 18 ms sau và lại bị từ chối, tiêu hết ngân sách mà người học kế tiếp cần.",
            "**Ứng dụng mobile crash.** nginx gửi trang lỗi HTML của riêng nó cho 429, không có `Retry-After`. `ApiError.fromResponse` của ứng dụng gọi `res.json()` trên mọi response lỗi, và nó throw `SyntaxError: JSON Parse error: Unexpected character: '<'`.",
        ]),
        p("Rate limit là một phần của API contract, giống như status code hay body lỗi. Bài học này sửa ba thứ: **ai** được đếm, **429 nói gì**, và **client phản ứng thế nào** với nó."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Từ một máy, với token của hai người học khác nhau, gửi request cho tới khi giới hạn lên tiếng. `curl -i` cho thấy chính xác những gì client nhận được:"),
        code("bash", `
for i in $(seq 1 61); do
  curl -s -o /dev/null -w "%{http_code} " -X POST https://api.codedev.test/submissions \\
    -H "Authorization: Bearer $([ $((i % 2)) = 0 ] && echo $LAN || echo $MINH)" \\
    -H "Content-Type: application/json" -d '{"challengeId":"c_17","language":"typescript","code":"..."}'
done; echo
201 201 201 ... 201 429

curl -i -X POST https://api.codedev.test/submissions -H "Authorization: Bearer $LAN" ...
HTTP/1.1 429 Too Many Requests
Server: nginx
Content-Type: text/html

<html><head><title>429 Too Many Requests</title></head>...`, "terminal"),
        p("Hai người học, một ngân sách: request thứ 61 bị từ chối bất kể nó mang token của ai. Response không có `Retry-After`, nên client không biết phải chờ bao lâu, và không có body JSON, nên một client đọc `code` từ mọi lỗi không có gì để đọc."),

        h2("3. Ai được đếm: theo người dùng, theo IP, theo client"),
        p("Một rate limit bảo vệ một thứ gì đó: database khỏi một trận lũ request, bộ chấm bài khỏi một người học nộp bài trong vòng lặp, endpoint đăng nhập khỏi việc dò mật khẩu. Key bạn dùng để đếm nên khớp với thứ bạn muốn chặn."),
        bullets([
            "**Theo người dùng** cho các endpoint cần xác thực. `POST /submissions` nên cho mỗi người học một lượng hợp lý, không phụ thuộc vào việc ai dùng chung mạng với họ. Trường học, văn phòng, khách sạn và nhà mạng di động (carrier-grade NAT) đặt nhiều người sau một địa chỉ IPv4.",
            "**Theo IP** ở những chỗ bạn chưa biết người dùng: `POST /auth/login`, đăng ký tài khoản, đặt lại mật khẩu, các trang danh mục ẩn danh. Với IPv6, hãy đếm theo prefix (một /64 thường là một khách hàng), nếu không một client có thể xoay vòng qua hàng triệu địa chỉ.",
            "**Cả hai, cho đăng nhập.** Theo IP chặn một máy thử nhiều tài khoản; theo tài khoản (email) chặn nhiều máy thử một tài khoản.",
            "**Theo ứng dụng client hoặc API key** cho các tích hợp đối tác, với các giới hạn được ghi trong thỏa thuận.",
            "**Một giới hạn thô theo IP ở edge chỉ để chống lũ request**, đặt cao hơn hẳn mức một lớp học đầy đủ có thể tạo ra (ở đây: hàng trăm request mỗi giây, không phải 60 mỗi phút). Nó bảo vệ server; nó không phải nơi quyết định sự công bằng giữa các người học.",
        ]),
        callout("warning", "Sau một load balancer, req.ip có thể là load balancer",
            "Express báo địa chỉ của phía TCP bên kia. Sau một proxy thì đó là proxy, nên một giới hạn theo IP trong API sẽ dồn mọi người dùng trên thế giới vào một bucket. Đặt cài đặt trust proxy của Express bằng số proxy bạn chạy (app.set(\"trust proxy\", 1) trên một NestExpressApplication) để req.ip lấy từ X-Forwarded-For - và chỉ khi đó thôi, vì client có thể tự viết header đó khi không có proxy nào ghi đè nó."),
        h3("Khi nào không nên thêm giới hạn"),
        p("Không phải endpoint nào cũng cần giới hạn riêng. Một giới hạn theo người dùng trên một `GET /courses` rẻ và đã được cache chủ yếu tạo ra ticket hỗ trợ; giới hạn chống lũ ở edge và caching đã bảo vệ nó rồi. Hãy bắt đầu với các endpoint tốn kém (bộ chấm bài, tìm kiếm, xuất dữ liệu) hoặc dễ bị lạm dụng (đăng nhập, đăng ký tài khoản, bất cứ thứ gì gửi email), đo lưu lượng bình thường theo từng người dùng, và đặt giới hạn cao hơn mức đó vài lần."),

        h2("4. 429 nói gì"),
        p("`429 Too Many Requests` được định nghĩa trong RFC 6585. Một 429 hữu ích trả lời ba câu hỏi cho client: **đây có phải rate limit không**, **tôi nên chờ bao lâu**, và **tôi còn lại bao nhiêu**."),
        numbered([
            "**Cùng error contract với mọi lỗi khác.** `Content-Type: application/problem+json` (RFC 9457) với các field của khóa học: `type`, `title`, `status`, một `code` ổn định như `rate_limited`, một `detail` mà con người đọc được và `traceId`. Khi đó đường xử lý lỗi sẵn có của client sẽ lo nó.",
            "**`Retry-After`.** Được định nghĩa trong RFC 9110 cho 429 và 503: một số giây (`Retry-After: 30`) hoặc một HTTP-date. Đây là header rate limit duy nhất mà có thể kỳ vọng mọi thư viện HTTP client đều hiểu. Hãy gửi nó trong mọi 429.",
            "**Hạn mức, cho những client muốn chậm lại trước khi đụng tường.** Phần này chưa được chuẩn hóa; xem callout bên dưới.",
        ]),
        code("text", `
HTTP/1.1 429 Too Many Requests
Content-Type: application/problem+json
Retry-After: 30
RateLimit-Policy: "submissions";q=20;w=60
RateLimit: "submissions";r=0;t=30

{
  "type": "https://api.codedev.test/problems/rate-limited",
  "title": "Too many requests",
  "status": 429,
  "code": "rate_limited",
  "detail": "You can send 20 submissions per minute. Retry in 30 seconds.",
  "traceId": "4bf92f3577b34da6"
}`, "the 429 after the fix"),
        callout("info", "Tên header rate limit là bản nháp: hãy kiểm tra trước khi sao chép",
            "Các field RateLimit-Policy và RateLimit ở trên theo bản nháp IETF HTTPAPI draft-ietf-httpapi-ratelimit-headers (q = hạn mức, w = window tính bằng giây, r = còn lại, t = số giây đến khi hạn mức được đặt lại). Bản nháp này chưa phải RFC tại thời điểm viết bài và tên field cùng cú pháp của nó đã thay đổi giữa các phiên bản: các phiên bản trước dùng RateLimit-Limit, RateLimit-Remaining và RateLimit-Reset, và nhiều API gửi header X-RateLimit-* của riêng họ, trong đó Reset khi thì là số giây khi thì là Unix timestamp. Hãy kiểm tra phiên bản hiện tại trên datatracker.ietf.org, ghi rõ trong tài liệu API của bạn chính xác những tên và đơn vị bạn gửi, và trong mọi trường hợp vẫn giữ Retry-After - client không được phải cần đến bản nháp mới biết khi nào thử lại."),

        challenge("chal_quiz_adp_331"),

        h2("5. Ví dụ minh họa: giới hạn trong NestJS, problem+json ở edge"),
        p("Sự công bằng giữa các người học chuyển vào API, nơi biết người dùng là ai. `@nestjs/throttler` cung cấp một guard và một decorator `@Throttle()`; một subclass nhỏ đổi key từ IP sang người dùng:"),
        code("typescript", `
// rate-limit/user-throttler.guard.ts
import { Injectable } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";

@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
    // signed-in requests are counted per learner, the rest per client IP (with trust proxy set)
    protected async getTracker(req: Record<string, any>): Promise<string> {
        return req.user?.id ? \`user:\${req.user.id}\` : \`ip:\${req.ip}\`;
    }
}

// app.module.ts: a generous default for every route (ttl is in milliseconds)
ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 300 }]);

// submissions.controller.ts: the grader is expensive, so a tighter limit here
@UseGuards(JwtAuthGuard, UserThrottlerGuard)          // auth first, so req.user is set
@Throttle({ default: { limit: 20, ttl: 60_000 } })
@Post()
create(@CurrentUser() user: User, @Body() dto: CreateSubmissionDto) {
    return this.submissions.create(user.id, dto);
}`, "user-throttler.guard.ts"),
        p("Thứ tự guard rất quan trọng: nếu throttler chạy như một guard toàn cục trước auth guard, `req.user` vẫn còn rỗng và mọi người học rơi về key IP - lại là sự cố. Khi chạm giới hạn, guard throw một `ThrottlerException` (status 429). Các phiên bản gần đây của `@nestjs/throttler` cũng đặt các header `Retry-After` và `X-RateLimit-*` trên response; tên header đã thay đổi giữa các phiên bản, nên hãy kiểm tra phiên bản bạn cài gửi gì bằng `curl -i`. Body của 429 đến từ exception filter toàn cục mà bạn đã xây ở bài 3, với một nhánh thêm:"),
        code("typescript", `
// errors/problem-details.filter.ts (excerpt)
if (exception instanceof ThrottlerException) {
    const retryAfter = Number(res.getHeader("Retry-After") ?? 60);
    res.setHeader("Retry-After", String(retryAfter));
    return sendProblem(res, {
        type: "https://api.codedev.test/problems/rate-limited",
        title: "Too many requests",
        status: 429,
        code: "rate_limited",
        detail: \`Too many requests. Retry in \${retryAfter} seconds.\`,
        traceId,
    });
}`, "problem-details.filter.ts"),
        p("Edge vẫn giữ một giới hạn chống lũ, giờ được đặt cao hơn hẳn lưu lượng của một lớp học, và trả lời theo cùng định dạng. nginx có thể trả về một body cố định từ một named location:"),
        code("text", `
limit_req_zone $binary_remote_addr zone=flood:10m rate=50r/s;

server {
    location / {
        limit_req zone=flood burst=200 nodelay;
        limit_req_status 429;
        error_page 429 = @rate_limited;
        proxy_pass http://codedev_api;
    }
    location @rate_limited {
        default_type application/problem+json;
        add_header Retry-After 1 always;
        return 429 '{"type":"https://api.codedev.test/problems/rate-limited","title":"Too many requests","status":429,"code":"rate_limited","detail":"Too many requests from this network. Retry in 1 second."}';
    }
}`, "nginx.conf"),
        h3("Ghi lại các giới hạn trong OpenAPI"),
        p("Một giới hạn mà client không đọc được ở đâu là một giới hạn nó sẽ phát hiện trên production. Hãy mô tả 429 một lần dưới dạng một response tái sử dụng được, tham chiếu nó từ mọi operation có giới hạn, và nêu các con số trong description của operation:"),
        code("yaml", `
components:
  headers:
    Retry-After:
      description: Seconds to wait before sending another request.
      schema: { type: integer, minimum: 0 }
    RateLimit:
      description: >
        Remaining quota and seconds until it resets, as in draft-ietf-httpapi-ratelimit-headers
        (the draft version we follow is listed in the API changelog). Informational; rely on Retry-After.
      schema: { type: string }
      example: '"submissions";r=0;t=30'
  responses:
    TooManyRequests:
      description: Rate limit exceeded. Wait for Retry-After seconds before retrying.
      headers:
        Retry-After: { $ref: "#/components/headers/Retry-After" }
        RateLimit: { $ref: "#/components/headers/RateLimit" }
      content:
        application/problem+json:
          schema: { $ref: "#/components/schemas/Problem" }
paths:
  /submissions:
    post:
      summary: Submit code for grading
      description: Limited to 20 requests per minute per learner.
      responses:
        "201": { $ref: "#/components/responses/SubmissionCreated" }
        "429": { $ref: "#/components/responses/TooManyRequests" }`, "openapi.yaml"),

        h2("6. Client nên lùi lại thế nào"),
        p("Nửa phần việc của server là một 429 rõ ràng. Nửa phần của client là tin vào nó:"),
        code("typescript", `
// api/retry-delay.ts - how long to wait after a 429 or 503, or null to stop and tell the user
export function retryDelayMs(res: Response, attempt: number, now = Date.now(), random = Math.random): number | null {
    const header = res.headers.get("Retry-After");
    if (header !== null) {
        const ms = /^\\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now;
        if (Number.isFinite(ms)) return ms > 60_000 ? null : Math.max(0, ms);
    }
    if (attempt >= 3) return null;
    return random() * Math.min(10_000, 500 * 2 ** attempt);   // full jitter when the server gave no hint
}`, "retry-delay.ts"),
        bullets([
            "**Retry-After trước tiên.** Khi server nói 30 giây, không request nào được gửi đi trong 30 giây. Backoff chỉ là phương án dự phòng khi không có header.",
            "**Jitter.** Bốn mươi hai client bị từ chối cùng một lúc không được cùng quay lại vào cùng một lúc.",
            "**Một mức trần, rồi đến người dùng.** Một lần chờ lâu không phải là việc làm âm thầm ở chế độ nền: hãy hiện \"Bạn đang nộp bài quá nhanh - hãy thử lại sau 30 s\", vô hiệu hóa nút Chạy code kèm bộ đếm ngược, và giữ lại code của người học.",
            "**Chậm lại trước khi đụng tường.** Một client đọc hạn mức còn lại có thể giãn các request chạy nền (tự động lưu, polling) khi hạn mức xuống thấp, và giữ ngân sách cho những request mà người học đang chờ.",
            "**Chỉ thử lại những gì an toàn để thử lại.** Một 429 nghĩa là request chưa được xử lý, nên thử lại một `POST` sau nó là an toàn; với mọi lỗi không chắc chắn khác, idempotency key từ bài 7 mới là thứ làm cho một lần thử lại an toàn.",
        ]),

        h2("7. Cách kiểm chứng"),
        bullets([
            "**Hai người dùng, một IP.** Lặp lại vòng lặp ở mục 2 với hai token từ một máy: mỗi người học phải nhận 20 request mỗi phút của riêng mình, và request thứ 21 của một người học không được ảnh hưởng đến người kia.",
            "**Dạng của mọi 429.** `curl -i` vào API và vào edge: `application/problem+json`, `code: rate_limited`, một header `Retry-After`. Thêm cùng phép kiểm tra đó vào bộ kiểm thử e2e với một test module có giới hạn là 2, để bài kiểm thử chạy trong vài mili giây.",
            "**req.ip trên production.** Ghi log `req.ip` cho vài request sau khi deploy: nó phải hiện địa chỉ của client, không phải của load balancer.",
            "**Client.** Một bài kiểm thử unit với một response giả mang `Retry-After: 30` và một đồng hồ giả: client không được gửi gì trong 30 giây, và phải dừng và hiện thông báo khi header lớn hơn mức trần của nó.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Giới hạn theo IP trên các endpoint cần xác thực.** Một lớp học, một văn phòng hay một nhà mạng di động dùng chung một ngân sách. Cách nhận ra: trong log 429, một IP với nhiều user id.",
            "**Đếm load balancer.** Không có trust proxy, req.ip giống nhau với mọi người và giới hạn trở thành toàn cục. Cách nhận ra: mọi dòng log hiện cùng một địa chỉ private.",
            "**Một 429 ở định dạng khác.** HTML từ proxy, text thuần từ một thư viện, problem+json từ API. Cách nhận ra: `curl -i` 429 của từng tầng và so sánh Content-Type với các lỗi khác của bạn.",
            "**Không có Retry-After, hoặc client phớt lờ nó.** Client đoán, thử lại quá sớm, và cứ chạm giới hạn mãi. Cách nhận ra: các loạt 429 từ cùng một người dùng cách nhau chưa đến một giây.",
            "**Giới hạn và đơn vị không được ghi lại.** Một header tên Reset mà ở API này là số giây còn ở API khác là timestamp sẽ làm hỏng những client phải đoán. Cách nhận ra: không có response 429 và không có con số nào trong tài liệu OpenAPI.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Đếm theo danh tính mà bạn muốn giới hạn: theo người dùng cho các endpoint cần xác thực, theo IP (và theo tài khoản) trước khi đăng nhập, và chỉ một giới hạn chống lũ rộng rãi ở edge.",
            "Một 429 tuân theo cùng contract problem+json như mọi lỗi khác, luôn mang Retry-After, và có thể thêm các header hạn mức với tên lấy từ một bản nháp mà bạn ghi lại chính xác.",
            "Client chờ theo Retry-After, thêm jitter, đặt trần cho thời gian chờ rồi báo cho người dùng; hãy ghi lại mọi giới hạn và response 429 của nó trong OpenAPI.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 6585, Additional HTTP Status Codes: mục 4 (429 Too Many Requests)",
            "RFC 9110, HTTP Semantics: mục 10.2.3 (Retry-After) - rfc-editor.org/rfc/rfc9110",
            "RFC 9457, Problem Details for HTTP APIs - rfc-editor.org/rfc/rfc9457",
            "Nhóm làm việc IETF HTTPAPI: RateLimit header fields for HTTP (draft-ietf-httpapi-ratelimit-headers) - kiểm tra phiên bản và trạng thái hiện tại trên datatracker.ietf.org",
            "OpenAPI Specification 3.1: Response Object và Header Object - spec.openapis.org/oas/v3.1.0",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm UserThrottlerGuard vào một app NestJS của riêng bạn, với một giới hạn theo tài khoản và một giới hạn theo IP cho đăng nhập, và viết bài kiểm thử e2e với hai người dùng sau một IP. Sau đó xây phía client: một nút Chạy code hiện bộ đếm ngược từ Retry-After và một bài kiểm thử unit cho retryDelayMs với đồng hồ giả."),
    ],
});
