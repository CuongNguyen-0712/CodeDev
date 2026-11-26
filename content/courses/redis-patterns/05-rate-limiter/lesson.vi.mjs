// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Rate limit với Redis: fixed window & sliding window",
    description:
        "Một giới hạn đăng nhập \"5 lần mỗi phút\" vẫn để lọt 9 lần đoán mật khẩu trong chưa đầy một giây, vì kẻ tấn công canh loạt request quanh ranh giới của window. Bạn sẽ học nên đặt giới hạn theo key nào, fixed window (INCR + EXPIRE) hoạt động ra sao và rò rỉ ở đâu, sliding window log và ước lượng sliding window hai window sửa nó thế nào, cách trả về 429 kèm Retry-After, và cách giữ các bộ đếm atomic và tự dọn dẹp.",

    scenario: {
        role: "Lập trình viên backend, auth API của CodeDev (NestJS, Redis)",
        problem:
            "Dashboard bảo mật của https://api.codedev.test cho thấy những loạt đăng nhập thất bại trên POST /auth/login: một IP thử một mật khẩu, chờ gần một phút, rồi gửi chín lần đoán trong chưa đầy một giây, rồi lại chờ. Endpoint được bảo vệ bởi rate limit 5 lần mỗi 60 giây cho mỗi IP, và log cho thấy nó đã trả về 401 (sai mật khẩu), chứ không phải 429, cho cả chín lần đoán. Qua một đêm, kẻ tấn công đã thử hàng nghìn mật khẩu với một danh sách email của người học, và tìm ra hai mật khẩu yếu.",
    },

    content: [
        h2("1. Sự cố: một giới hạn được đặt lại sai thời điểm"),
        p("Guard đăng nhập được viết trong một buổi chiều và đã chống chọi tốt với các script cẩu thả suốt nhiều tháng:"),
        code("typescript", `
// auth/login-rate-limit.guard.ts (as shipped)
@Injectable()
export class LoginRateLimitGuard implements CanActivate {
  constructor(private readonly redis: Redis) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const ip = ctx.switchToHttp().getRequest<Request>().ip;
    const key = \`rl:login:\${ip}\`;
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 60);
    if (count > 5) throw new HttpException("Too many login attempts", 429);
    return true;
  }
}`, "login-rate-limit.guard.ts"),
        p("Đây là một **fixed window**: request đầu tiên tạo một bộ đếm sống 60 giây, mỗi request tăng nó lên, và khi key hết hạn thì hạn mức bắt đầu lại từ không. Nó hứa \"tối đa 5 request mỗi window\". Nó không hứa \"tối đa 5 request trong bất kỳ 60 giây nào\", và kẻ tấn công đã tìm ra sự khác biệt đó."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Access log của một IP tấn công, kèm TTL của bộ đếm lấy từ `redis-cli TTL rl:login:203.0.113.7` ở mỗi bước (TTL làm tròn tới giây gần nhất, nên 400 ms cuối của window hiện là 0; `PTTL` cho kết quả theo mili giây):"),
        code("text", `
10:00:00.000 POST /auth/login 401   counter 1, TTL 60  (window opens)
10:00:59.600 POST /auth/login 401   counter 2, TTL 0
10:00:59.700 POST /auth/login 401   counter 3, TTL 0
10:00:59.800 POST /auth/login 401   counter 4, TTL 0
10:00:59.900 POST /auth/login 401   counter 5, TTL 0
10:01:00.050 POST /auth/login 401   counter 1, TTL 60  (key expired at 10:01:00.000: new window)
10:01:00.150 POST /auth/login 401   counter 2
10:01:00.250 POST /auth/login 401   counter 3
10:01:00.350 POST /auth/login 401   counter 4
10:01:00.450 POST /auth/login 401   counter 5
10:01:00.550 POST /auth/login 429`, "access log, one IP"),
        p("Chín lần đoán giữa 10:00:59.600 và 10:01:00.450, tất cả đều được limiter chấp nhận. Code không hỏng gì cả: kẻ tấn công mở một window bằng một request, chờ tới lúc nó sắp đóng, tiêu hết phần hạn mức còn lại, rồi tiêu toàn bộ hạn mức tiếp theo ngay sau khi đặt lại. Trong trường hợp xấu nhất, fixed window để lọt khoảng **2 x giới hạn** request trong một loạt ngắn quanh mỗi ranh giới."),
        p("Bạn có thể quan sát điều tương tự chỉ với `redis-cli`, một thói quen tốt trước khi sửa một limiter:"),
        code("bash", `
$ redis-cli INCR rl:login:test
(integer) 1
$ redis-cli EXPIRE rl:login:test 60
(integer) 1
$ redis-cli TTL rl:login:test
(integer) 57
# ...wait until the TTL is 1, run INCR four times, then wait two more seconds:
$ redis-cli GET rl:login:test
(nil)                              # a fresh budget, whatever happened a second ago`, "terminal"),

        h2("3. Ý tưởng cốt lõi: bạn đếm cái gì, và trên window nào"),
        h3("Đặt key của giới hạn theo thứ kẻ tấn công phải tiêu"),
        p("Rate limit là một hạn mức cho mỗi key. Chọn key là một quyết định bảo mật trước khi là một quyết định về Redis:"),
        bullets([
            "**Theo IP** ngăn một máy làm ngập endpoint. Nó cũng giới hạn mọi người đứng sau một địa chỉ dùng chung (NAT của trường đại học, nhà mạng di động), nên giới hạn phải đủ rộng rãi cho họ.",
            "**Theo tài khoản** (`user:<id>` hoặc email đã chuẩn hóa đang bị thử) ngăn một cuộc tấn công phân tán nhắm vào một tài khoản từ nhiều IP. Nếu dùng riêng lẻ, nó cho phép kẻ tấn công khóa một người học thật bằng cách cố tình đăng nhập sai, nên hãy kết hợp với giới hạn theo IP và ưu tiên làm chậm thay vì khóa cứng.",
            "**Cả hai** là câu trả lời thường thấy cho đăng nhập: một request chỉ được cho qua nếu mọi giới hạn áp dụng cho nó đều cho phép.",
        ]),
        callout("warning", "Rate limit là một lớp, không phải toàn bộ hàng phòng thủ",
            "Giới hạn làm chậm việc đoán mật khẩu; chúng không làm mật khẩu yếu trở nên an toàn. Hãy dùng chúng cùng với kiểm tra mật khẩu đã bị lộ, xác thực đa yếu tố và cảnh báo khi số lần đăng nhập thất bại tăng vọt. Và hãy quyết định trước chuyện gì xảy ra khi không truy cập được Redis: fail open giữ cho đăng nhập vẫn hoạt động trong lúc sự cố, fail closed bảo vệ tài khoản; với đăng nhập, nhiều nhóm chọn fail open kèm một giới hạn nhỏ hơn nhiều ngay trong tiến trình làm phương án dự phòng."),
        h3("Ba thuật toán và cái giá của mỗi cái"),
        bullets([
            "**Fixed window** - một bộ đếm cho mỗi key: `INCR`, và `EXPIRE` khi bộ đếm được tạo. Một key, hai lệnh, đọc rất dễ. Rò rỉ tới 2 x giới hạn ở ranh giới.",
            "**Sliding window log** - một sorted set cho mỗi key với một phần tử cho mỗi request, score là timestamp của nó: `ZREMRANGEBYSCORE` bỏ các mục cũ hơn window, `ZCARD` đếm phần còn lại, `ZADD` ghi nhận request mới. Chính xác, nhưng nó lưu mọi request: 1.000 request được phép mỗi window nghĩa là 1.000 phần tử mỗi key.",
            "**Ước lượng sliding window** - hai bộ đếm fixed window căn theo đồng hồ, window hiện tại và window trước đó. Số đếm ước lượng là bộ đếm hiện tại cộng bộ đếm trước đó nhân với trọng số là phần của window trước còn chồng lên W giây gần nhất. Hai key nhỏ cho mỗi bên gọi, không có loạt request ở ranh giới, và chỉ sai lệch khi lưu lượng trong một window rất không đều.",
        ]),
        p("Ước lượng tính bằng con số, với giới hạn 5 lần mỗi 60 giây. Lúc 10:01:00.050, kẻ tấn công mới vào window mới được 50 ms, window này đang trống; window trước giữ 5 request, và 59,95 trong 60 giây của nó vẫn chồng lên phút vừa qua:"),
        code("text", `
estimate = previous * (W - elapsed) / W + current
         = 5 * (60000 - 50) / 60000 + 0  =  4.996
allowed only if estimate + 1 <= 5            ->  5.996 > 5: denied

At 10:01:15.000 (elapsed = 15000):
estimate = 5 * 45000 / 60000 + 0  =  3.75   ->  4.75 <= 5: allowed`, "sliding estimate"),
        p("Ước lượng giả định các request của window trước được rải đều trong nó. Khi chúng dồn về cuối window, như ở đây, số request thực tế trong 60 giây vừa qua cao hơn ước lượng, nên ước lượng nghiêng về phía cho qua. Ngay sau ranh giới, window trước vẫn có trọng số gần bằng 1, nên loạt request vẫn bị chặn; một giới hạn phải chính xác ở mọi thời điểm thì cần đến log. Các bản cài đặt production so sánh số nguyên (nhân cả hai vế với W) để số thực dấu phẩy động không bao giờ quyết định một request có được qua hay không."),
        callout("info", "Token bucket",
            "Một token bucket nạp lại N token mỗi giây tới một mức tối đa, và mỗi request lấy đi một token. Nó cố ý cho phép một loạt request tới kích thước của bucket rồi sau đó là một tốc độ đều, điều này hợp với API hơn là với đăng nhập. Nó cần thời điểm nạp lại gần nhất và số token cho mỗi key, được cập nhật atomic, thường là trong một Lua script."),

        challenge("chal_quiz_rdp_221"),

        h2("4. Ví dụ chi tiết: bộ đếm atomic và tự dọn dẹp"),
        p("Guard đã đưa lên còn một bug thứ hai, âm thầm hơn. `INCR` và `EXPIRE` là hai lượt đi về. Nếu tiến trình crash hoặc kết nối rớt giữa chúng, bộ đếm tồn tại mà không có TTL và không bao giờ hết hạn: IP hoặc người dùng đó bị từ chối mãi mãi, và không ai để ý cho tới khi một người học viết thư cho bộ phận hỗ trợ. Có ba cách để bịt khoảng hở này:"),
        bullets([
            "Gửi cả hai trong một transaction `MULTI`/`EXEC` hoặc trong một Lua script, để Redis chạy chúng cùng nhau.",
            "Dùng `EXPIRE key seconds NX` (Redis 7.0 trở lên), lệnh này chỉ đặt thời hạn nếu key chưa có. Chạy sau mỗi INCR, nó sửa một bộ đếm bị bỏ lại không có TTL và không bao giờ dịch chuyển một thời hạn đã có.",
            "Kiểm tra `TTL key` sau INCR và đặt thời hạn khi nó trả về -1. Đây là cách thử thách làm, vì model in-memory không có transaction.",
        ]),
        code("text", `
-- fixed-window.lua: KEYS[1] = counter, ARGV[1] = limit, ARGV[2] = window seconds
local count = redis.call('INCR', KEYS[1])
if redis.call('TTL', KEYS[1]) == -1 then
  redis.call('EXPIRE', KEYS[1], ARGV[2])
end
if count > tonumber(ARGV[1]) then
  return {0, 0, redis.call('TTL', KEYS[1])}      -- denied: allowed, remaining, retry-after
end
return {1, tonumber(ARGV[1]) - count, 0}`, "fixed-window.lua"),
        p("Đừng bao giờ gọi `EXPIRE` vô điều kiện ở mọi request. Nó đẩy điểm kết thúc của window về phía trước mỗi lần, nên một client cứ gửi request, dù chậm, sẽ giữ bộ đếm sống mãi và số đếm của nó chỉ tăng lên."),
        h3("Trả lời như một API tốt"),
        p("Một request bị từ chối nên nhận `429 Too Many Requests` và một header `Retry-After` với số giây cần chờ (RFC 9110 cho phép số giây hoặc một HTTP date; số giây dễ hơn cho client). Retry-After phải trung thực: với fixed window, đó là TTL của bộ đếm; với ước lượng sliding window, đó là thời gian cho tới khi ước lượng giảm đủ, có thể dài hơn thời điểm kết thúc window hiện tại nếu window hiện tại đã đầy."),
        code("typescript", `
// auth/login-rate-limit.guard.ts (sketch of the new version)
async canActivate(ctx: ExecutionContext): Promise<boolean> {
  const req = ctx.switchToHttp().getRequest<Request>();
  const res = ctx.switchToHttp().getResponse<Response>();
  const decisions = await Promise.all([
    this.limiter.sliding(\`ip:\${req.ip}\`, 20, 60),                        // generous: shared IPs
    this.limiter.sliding(\`user:\${normaliseEmail(req.body.email)}\`, 5, 60),
  ]);
  const denied = decisions.filter((d) => !d.allowed);
  if (denied.length === 0) return true;
  res.setHeader("Retry-After", String(Math.max(...denied.map((d) => d.retryAfter))));
  throw new HttpException("Too many login attempts", 429);
}`, "login-rate-limit.guard.ts"),
        p("Các bộ đếm sliding window cần thêm một chi tiết để giữ nhỏ: mỗi key window nhận thời hạn bằng hai window khi được tạo, đúng bằng khoảng thời gian nó còn có thể là window \"trước đó\". Sau đó Redis xóa nó, nên những bên gọi không hoạt động không để lại gì."),

        h2("5. Xây cả hai limiter"),
        p("Thử thách cho bạn model Redis in-memory và một đồng hồ giả. Hãy viết `fixedWindow` và `slidingWindow` theo đúng các quy tắc trong phần mô tả: tên key, lúc nào đặt thời hạn, phép tính số nguyên của ước lượng và công thức Retry-After. Test runner gửi cùng một dòng thời gian request tới cả hai limiter và in quyết định của chúng cạnh nhau, để bạn thấy loạt request ở ranh giới lọt qua một limiter và bị chặn ở limiter kia. Các bài kiểm thử phát lại loạt request đó, lưu lượng đều, nhiều key, một bộ đếm bị crash bỏ lại không có TTL và các cấu hình không hợp lệ, và cuối cùng kiểm tra rằng không key nào còn lại sau hai window kể từ request cuối cùng."),
        challenge("chal_coding_rdp_222"),

        h2("6. Cách kiểm chứng một limiter"),
        bullets([
            "**Phát lại dòng thời gian trên đồng hồ giả.** Một danh sách thời điểm request và các quyết định mong đợi chính là toàn bộ đặc tả của một limiter. Hãy đưa vào request ngay trước và ngay sau mỗi ranh giới, và một request bị từ chối theo sau bởi một request đúng vào thời điểm Retry-After của nó.",
            "**Đối chiếu Retry-After với thực tế.** Với mỗi request bị từ chối trong bài kiểm thử, gửi cùng request đó lúc `now + retryAfter` và mong nó qua, và sớm hơn một giây thì mong nó bị từ chối.",
            "**Nhìn vào các key.** Trên staging, `redis-cli --scan --pattern 'rl:*' | head` và `redis-cli TTL <key>` trên vài key: mọi key rate limit phải có TTL. Một key có TTL -1 là một vụ khóa vĩnh viễn đang chờ xảy ra.",
            "**Kiểm thử tải ở ranh giới.** Một script gửi đủ số request bằng giới hạn ngay trước khi window kết thúc và thêm chừng đó ngay sau phải thấy nhóm thứ hai bị từ chối với một limiter sliding window.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**EXPIRE ở mọi request.** Cách nhận ra: một lời gọi `expire` không có điều kiện ngay cạnh `incr`. Lưu lượng đều đặn không bao giờ để key hết hạn.",
            "**INCR và EXPIRE không atomic.** Cách nhận ra: hai lệnh await liên tiếp mà không có gì ràng buộc chúng; hãy tìm các key rate limit có TTL -1.",
            "**Giới hạn theo từng tiến trình.** Một bộ đếm in-memory trong mỗi instance của 6 instance API cho phép 6 x giới hạn. Cách nhận ra: một `Map` bộ đếm trong guard, và một load balancer đứng trước.",
            "**Chỉ một key cho đăng nhập.** Chỉ theo IP thì bỏ sót việc đoán mật khẩu phân tán; chỉ theo tài khoản thì cho phép kẻ tấn công khóa người học. Cách nhận ra: một limiter ở chỗ mà mô hình mối đe dọa cần hai.",
            "**Một Retry-After nói dối.** Trả về thời điểm kết thúc window hiện tại khi ước lượng sliding window vẫn vượt giới hạn khiến các client lịch sự retry vào thêm một lỗi 429 nữa. Cách nhận ra: retry-after được tính mà không tính tới window trước.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Chọn key theo thứ kẻ tấn công phải tiêu (IP, tài khoản, hoặc cả hai) và quyết định chuyện gì xảy ra khi Redis sập trước khi chọn thuật toán.",
            "Fixed window là một INCR và một EXPIRE cho mỗi bộ đếm mới, được làm cho atomic; nó để lọt khoảng gấp đôi giới hạn quanh một ranh giới.",
            "Sliding window (một log trong sorted set, hoặc ước lượng hai window) loại bỏ loạt request ở ranh giới; trả về 429 với một Retry-After trung thực và để mọi bộ đếm tự hết hạn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis: INCR (pattern rate limiter), EXPIRE (các tùy chọn NX/XX/GT/LT từ Redis 7.0), sorted set - redis.io/docs/latest/develop/data-types/",
            "RFC 6585, mục 4: 429 Too Many Requests; RFC 9110, mục 10.2.3: Retry-After",
            "OWASP Authentication Cheat Sheet: protect against automated attacks (rate limit, đánh đổi khi khóa tài khoản)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Cài đặt sliding window log bằng một sorted set (ZREMRANGEBYSCORE, ZCARD, ZADD trong một Lua script) và chạy cùng các dòng thời gian qua nó; so sánh quyết định và bộ nhớ trên mỗi key của nó với ước lượng hai window. Sau đó ghi ra các giới hạn đăng nhập của bạn (theo IP và theo tài khoản), client hiển thị gì khi nhận 429, và API làm gì khi không truy cập được Redis."),
    ],
});
