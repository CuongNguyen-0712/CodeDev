// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Timeout, rate limit & chuyển sang provider dự phòng",
    description:
        "Trong 45 phút provider bị chậm, nút Gợi ý của CodeDev quay tới cả phút, người học bấm đi bấm lại, và các lời gọi thêm đâm vào rate limit của provider. Bạn sẽ học cách cho mỗi lời gọi model một timeout và mỗi request gợi ý một deadline tổng, tôn trọng 429 và Retry-After mà không chờ quá deadline đó, ngừng gọi một provider đang lỗi bằng circuit breaker và chuyển sang một model dự phòng hoặc một gợi ý tĩnh, làm cho các lần thử lại và double click trở nên idempotent, và nói thật với người học chuyện gì đang xảy ra khi tính năng đang xuống cấp.",

    scenario: {
        role: "Lập trình viên backend của tính năng gợi ý AI trên CodeDev",
        problem:
            "Thứ Ba, 19:40-20:25, giờ đông nhất của lớp buổi tối. Trang status của provider model về sau gọi đó là \"độ trễ tăng cao\". Trên CodeDev, nút Gợi ý quay từ 30 đến 60 giây; người học bấm lại, hoặc tải lại bài học rồi bấm lại. Lưu lượng POST /hints tăng gấp ba, provider bắt đầu trả lời 429, và hint service, vốn giữ mọi lời gọi chậm ở trạng thái mở, hết socket và làm chậm luôn endpoint run-tests dùng chung process với nó. Suốt 45 phút không ai nhận được gợi ý, và không ai được cho biết vì sao.",
    },

    content: [
        h2("1. Sự cố: một dependency chậm không có giới hạn nào"),
        p("Route gợi ý sau bài 2.1 thử lại lỗi tạm thời, sửa output không hợp lệ và luôn kết thúc bằng một gợi ý hoặc một fallback. Nó vẫn chưa có khái niệm gì về thời gian:"),
        code("typescript", `
// hints/gateway.ts (current)
export function complete(messages: Message[]): Promise<Reply> {
  return provider.chat({ model: HINT_MODEL, messages });   // no timeout, no signal
}`, "gateway.ts"),
        p("Khi provider nhanh, không ai để ý. Khi nó chậm lại, mỗi request gợi ý đang mở giữ một socket, một ít bộ nhớ và một người học nhìn chằm chằm vào spinner, lâu đúng bằng thời gian provider cần. Nhiều SDK và HTTP client có timeout mặc định, nhưng nó thường dài tới vài phút và khác nhau giữa các thư viện và phiên bản: hãy kiểm tra xem cái bạn dùng làm gì thay vì giả định."),
        h3("Bằng chứng"),
        code("text", `
time    POST /hints  p50 hint   p99 hint   open provider calls  provider 429s  fallbacks
19:30   410/min      2.1 s      6.8 s       12                   0              4
19:45   1,240/min    31.0 s     58.2 s      470                  0              9
20:00   1,310/min    44.5 s     >60 s       512 (socket limit)   220/min        14
20:15   1,180/min    40.2 s     >60 s       512 (socket limit)   310/min        11
20:30   430/min      2.3 s      7.1 s       15                   0              5`, "hint service dashboard, Tuesday evening"),
        code("text", `
20:01:12.004 hint req=h_a1f0 user=u_2210 call=1 started
20:01:52.910 web  POST /hints req=h_a1f0 client closed the connection after 40 s
20:01:58.317 hint req=h_b77c user=u_2210 call=1 started          <- same learner, same challenge
20:02:41.660 hint req=h_a1f0 user=u_2210 call=1 status=200 after 89.6 s (nobody waiting)
20:02:44.120 hint req=h_b77c user=u_2210 call=1 status=429 error=rate_limit_exceeded retry-after=30`, "hint service log, one learner"),
        p("Ba bài học ẩn trong hai mẩu bằng chứng này:"),
        bullets([
            "**Chờ không miễn phí.** Số lời gọi provider đang mở tăng từ 12 lên giới hạn socket là 512. Hint service không crash; nó chỉ không còn chỗ, và endpoint run-tests trong cùng process chậm theo.",
            "**Người dùng thử lại hộ bạn.** POST /hints tăng gấp ba trong khi số người học online thì không: cùng một người học gửi `h_a1f0` rồi `h_b77c` cho cùng một thử thách. Mỗi lần bấm mới thêm một lời gọi provider trong khi lời gọi cũ vẫn đang chạy.",
            "**Tải biến thành rate limit.** Các lỗi 429 chỉ bắt đầu sau những lần bấm thêm. Provider giới hạn số request và số token mỗi phút cho tài khoản của bạn, và một đợt chậm cộng với request trùng lặp sẽ nhanh chóng chạm giới hạn đó.",
        ]),

        h2("2. Một timeout cho mỗi lời gọi, một deadline cho mỗi request"),
        p("Hai giới hạn khác nhau trả lời hai câu hỏi khác nhau:"),
        bullets([
            "**Timeout cho mỗi lời gọi** hỏi: một lời gọi model được kéo dài bao lâu trước khi ta coi nó là thất bại? Đặt nó dựa trên độ trễ đo được của các lời gọi khỏe mạnh, cao hơn trường hợp chậm nhưng bình thường. Với gợi ý này (một câu trả lời JSON ngắn, không streaming), p99 khoảng 7 s, nên 10 s là một giới hạn hợp lý. Một timeout thấp hơn các lời gọi chậm bình thường biến lời gọi khỏe mạnh thành lần thử lại và thêm tải.",
            "**Deadline tổng** hỏi: người học có thể chờ gợi ý này tối đa bao lâu, tính cả thử lại và fallback? Đó là một quyết định về sản phẩm. Với CodeDev là 8 s kể từ lúc bấm: sau đó một gợi ý tĩnh hữu ích hơn một spinner.",
        ]),
        p("Mỗi lần thử nhận giá trị nhỏ hơn trong hai giá trị: timeout của riêng nó, hoặc thời gian còn lại trước deadline. Và một lần thử lại không thể xong trước deadline thì hoàn toàn không được bắt đầu."),
        code("typescript", `
const HINT_DEADLINE_MS = 8_000;
const CALL_TIMEOUT_MS = 10_000;
const MIN_USEFUL_MS = 1_500;   // shorter than this, a call almost never succeeds: do not start it

function attemptSignal(deadlineAt: number, now: number): AbortSignal | null {
  const left = deadlineAt - now;
  if (left < MIN_USEFUL_MS) return null;                       // degrade instead
  return AbortSignal.timeout(Math.min(CALL_TIMEOUT_MS, left));
}`, "deadline.ts"),
        p("`AbortSignal.timeout(ms)` tự abort sau `ms` mili giây, và một `fetch` bị abort sẽ reject với một `DOMException` tên là `TimeoutError`. Hãy truyền signal xuống qua gateway của bạn tới bất kỳ HTTP client hay SDK nào bạn dùng; phần lớn nhận một signal hoặc một tùy chọn timeout. Trong kiểm thử, hãy inject đồng hồ và timeout thay vì chờ thời gian thật."),
        callout("warning", "Timeout dừng việc chờ của bạn, không dừng công việc của provider",
            "Khi bạn abort một lời gọi, request có thể đã đang chạy ở phía provider. Nó có thể chạy xong, và số token nó dùng có thể hiện lên trong usage của bạn và trên hóa đơn. Request bị hủy được tính thế nào tùy vào provider: hãy kiểm tra tài liệu của nó, và một lần so sánh log lời gọi của chính bạn với bản export usage của nó. Vì vậy một lần thử lại sau timeout không miễn phí."),

        h2("3. 429 và Retry-After: giới hạn của provider"),
        p("Provider giới hạn lượng mà một tài khoản (hoặc một API key, hoặc một project) được gửi: thường là số request mỗi phút và số token mỗi phút, đôi khi là số request mỗi ngày, thường khác nhau theo model. Khi bạn vượt quá, họ trả lời **429 Too Many Requests**. Response thường cho biết cần chờ bao lâu: header chuẩn `Retry-After` (một số giây, hoặc một ngày giờ HTTP) và, ở nhiều provider, các header thêm về hạn mức còn lại và thời điểm nó được đặt lại. Tên của chúng khác nhau giữa các provider: hãy đọc tên của provider bạn dùng từ API reference, không phải từ một bài blog."),
        code("typescript", `
/** Retry-After as milliseconds from now, or null when absent or unreadable. */
function retryAfterMs(header: string | null, nowMs: number): number | null {
  if (!header) return null;
  if (/^\\d+$/.test(header.trim())) return Number(header) * 1000;    // "20"
  const at = Date.parse(header);                                     // "Tue, 27 Oct 2026 19:02:41 GMT"
  return Number.isNaN(at) ? null : Math.max(0, at - nowMs);
}

// in the retry decision for a 429
const waitMs = retryAfterMs(res.headers.get("retry-after"), clock.now()) ?? backoffMs(attempt);
if (clock.now() + waitMs + MIN_USEFUL_MS > deadlineAt) return degrade("rate limited");
await clock.sleep(waitMs);`, "retryAfter.ts"),
        p("Tôn trọng Retry-After nghĩa là **không gọi trước** thời điểm đó. Nó không có nghĩa là người học phải chờ tới lúc đó: nếu khoảng chờ không vừa trong deadline, hãy chuyển sang chế độ xuống cấp ngay. Cứ gọi sớm hơn thì còn tệ hơn vô ích: thường nó nhận thêm một lỗi 429, và một số provider tính cả request bị từ chối vào giới hạn."),
        p("Phía bạn cũng cần một giới hạn. Một giới hạn concurrency nhỏ trên các lời gọi provider (ví dụ tối đa 50 lời gọi đang bay (in flight) cho hint service) giữ cho một phút chậm không lấp đầy mọi socket, và các giới hạn theo từng người dùng (bài 3.3) giữ cho một người học, hay một bug, không dùng hết hạn mức của cả tài khoản."),

        h2("4. Ngừng gọi một provider đang lỗi: circuit breaker"),
        p("Trong sự cố, mọi request gợi ý đều đi tới một provider đã lỗi suốt hai mươi phút, chờ hết timeout của nó rồi thất bại. Một **circuit breaker** ghi nhớ các lỗi gần đây và, sau quá nhiều lỗi, ngừng gửi lời gọi trong một lúc:"),
        bullets([
            "**Closed** (bình thường): lời gọi đi qua; lỗi được đếm.",
            "**Open**: sau, chẳng hạn, 5 lỗi tạm thời trong vòng 30 s, lời gọi hoàn toàn không được gửi đi trong một cool-down 60 s. Request đi thẳng tới lựa chọn tiếp theo, trong vài mili giây thay vì sau một timeout.",
            "**Half-open**: sau cool-down, một lời gọi thử được cho phép. Thành công thì đóng breaker; thất bại thì mở nó lại cho một cool-down nữa.",
        ]),
        code("typescript", `
type Clock = { now(): number };

export class CircuitBreaker {
  private failures: number[] = [];          // times of recent transient failures
  private openedAt: number | null = null;

  constructor(
    private readonly clock: Clock,
    private readonly threshold = 5,         // 5 failures ...
    private readonly windowMs = 30_000,     // ... within 30 s open the breaker
    private readonly coolDownMs = 60_000,   // then skip this provider for 60 s
  ) {}

  state(): "closed" | "open" | "half-open" {
    if (this.openedAt === null) return "closed";
    return this.clock.now() - this.openedAt < this.coolDownMs ? "open" : "half-open";
  }

  allows(): boolean {
    return this.state() !== "open";        // production: let only one trial call through when half-open
  }

  success(): void {
    this.failures = [];
    this.openedAt = null;
  }

  failure(): void {
    const now = this.clock.now();
    if (this.state() === "half-open") {     // the trial failed: open again
      this.openedAt = now;
      return;
    }
    this.failures = [...this.failures.filter((t) => now - t < this.windowMs), now];
    if (this.failures.length >= this.threshold) this.openedAt = now;
  }
}`, "circuitBreaker.ts"),
        p("Chỉ đếm những lỗi nói lên điều gì đó về sức khỏe của provider: timeout, 429, 5xx. Một lỗi 400 do một prompt quá khổ hay một lỗi 401 sau lần xoay vòng key không nên mở breaker cho tất cả mọi người (lỗi 401 thì cần một cảnh báo). Giữ một breaker cho mỗi provider và model, và đưa trạng thái của nó lên dashboard: \"breaker đã mở lúc 19:47\" là bản tóm tắt sự cố nhanh nhất bạn từng có."),
        callout("info", "Khi nào không cần bận tâm",
            "Một breaker đáng công khi một dependency có thể chậm hoặc sập trong nhiều phút và bạn có việc tốt hơn để làm thay vì chờ: một model dự phòng, một câu trả lời tĩnh. Với một provider và một deadline ngắn, riêng deadline đã giới hạn thiệt hại; hãy thêm breaker khi log cho thấy nhiều request chờ hết timeout của chúng trong một sự cố ngừng dịch vụ."),

        h2("5. Fallback: một model dự phòng, rồi một gợi ý tĩnh"),
        p("Khi breaker mở, request đi đâu? Một chuỗi, từ tốt nhất tới luôn-sẵn-có:"),
        numbered([
            "**Model chính**, nếu breaker của nó cho phép và deadline còn đủ thời gian.",
            "**Một model dự phòng**: một model khác của cùng provider (thường nhỏ hơn và nhanh hơn), hoặc một model của provider thứ hai. Chỉ đáng thêm nếu nó đã được kiểm thử: chạy cùng phiên bản prompt (bài 1.2) trên nó trong các eval của bạn, giữ cùng cổng chặn validateHint(), và chờ đợi những câu trả lời khác, chi phí mỗi token khác và giới hạn khác.",
            "**Gợi ý tĩnh** ở level hiện tại của người học từ `challenge.challenge_hints`. Nó luôn có sẵn, không tốn gì và không bao giờ timeout.",
        ]),
        code("typescript", `
async function hintWithFallback(req: HintRequest, deps: Deps): Promise<HintResult> {
  const deadlineAt = deps.clock.now() + HINT_DEADLINE_MS;
  for (const p of [deps.primary, deps.secondary]) {
    if (!p.breaker.allows()) continue;                         // open: skip in a millisecond
    const signal = attemptSignal(deadlineAt, deps.clock.now());
    if (!signal) break;                                        // no time left for a useful call
    try {
      const result = await p.getHint(req, signal);             // retry + repair from lesson 2.1
      p.breaker.success();
      return { ...result, provider: p.name };
    } catch (err) {
      if (isProviderHealthError(err)) p.breaker.failure();     // timeouts, 429, 5xx only
      deps.log.warn("hint provider failed", { req: req.id, provider: p.name, err: String(err) });
    }
  }
  return { source: "fallback", hint: await deps.staticHint(req.challengeId, req.level), provider: "static" };
}`, "hintWithFallback.ts"),
        callout("warning", "Provider thứ hai là một bên xử lý dữ liệu thứ hai",
            "Prompt gợi ý chứa code của người học. Gửi nó cho một công ty khác là một luồng dữ liệu mới: nó cần cùng lượt review như provider đầu tiên (điều khoản, thời hạn lưu giữ dữ liệu, khu vực, thông báo quyền riêng tư của bạn nói gì). \"Chúng tôi đã thêm một fallback trong một sự cố ngừng dịch vụ\" không phải lý do để bỏ qua lượt review đó."),

        h2("6. Idempotency: một lần bấm, một gợi ý"),
        p("Thử lại chỉ an toàn khi làm một việc hai lần có cùng tác động như làm một lần. Một lời gọi model thì không như thế: mỗi lời gọi là một câu trả lời mới và token mới. Vì vậy thay vào đó hãy làm cho **request gợi ý** idempotent, ở đúng tầng mà các bản trùng lặp phát sinh:"),
        bullets([
            "**Trình duyệt** vô hiệu hóa nút Gợi ý trong lúc một request đang bay và gửi kèm một idempotency key: mỗi lần bấm một key, được dùng lại cho các lần thử lại của chính client.",
            "**Hint service** giữ key cùng với request đang bay rồi cùng với kết quả trong vài phút. Một request thứ hai có cùng key sẽ chờ, hoặc trả về, kết quả đầu tiên thay vì gọi model lần nữa.",
            "**Hạn mức** (bài 3.3) bị trừ một lần cho mỗi key, và chỉ cho một gợi ý đến từ model.",
        ]),
        code("typescript", `
const inFlight = new Map<string, Promise<HintResult>>();

// shortcut: one process only; with several instances keep the key and the result in Postgres or Redis
export function hintOnce(key: string, run: () => Promise<HintResult>): Promise<HintResult> {
  const existing = inFlight.get(key);
  if (existing) return existing;                // the double click joins the first request
  const pending = run().finally(() => inFlight.delete(key));
  inFlight.set(key, pending);
  return pending;
}`, "hintOnce.ts"),
        p("Trong log của sự cố, `h_a1f0` và `h_b77c` là cùng một người học hỏi cùng một gợi ý. Với một key cho \"người học này, thử thách này, bài nộp này, level này\", lần bấm thứ hai sẽ nhập vào request đầu tiên thay vì thêm một lời gọi."),

        challenge("chal_quiz_nae_221"),

        h2("7. Người học thấy gì khi đang xuống cấp"),
        p("Xuống cấp là một trạng thái bình thường, không phải một lỗi. Hãy thiết kế nó có chủ đích:"),
        bullets([
            "**Một giới hạn nhìn thấy được.** Nút hiển thị tiến độ, và sau deadline người học nhận được một câu trả lời. Không spinner nào kéo dài hơn deadline.",
            "**Một nhãn trung thực.** \"Gợi ý AI hiện đang bận - đây là gợi ý chuẩn cho level này\" tốt hơn một lỗi chung chung và tốt hơn nhiều so với một lần tráo đổi lặng lẽ.",
            "**Không bị phạt.** Một gợi ý fallback không nên tiêu mất một gợi ý AI trong ngày, và không nên tính là mở một level gợi ý tĩnh theo quy tắc EXP: người học đã không chọn nó.",
            "**Một thông báo cho tất cả mọi người.** Khi breaker mở, route trả về `degraded: true` và trang bài học hiện một banner nhỏ, để người học thôi bấm đi bấm lại.",
        ]),

        h2("8. Cách kiểm chứng"),
        bullets([
            "**Bài kiểm thử deadline với đồng hồ giả.** Một provider giả không bao giờ trả lời: request phải kết thúc tại deadline bằng fallback, và số lời gọi phải khớp với kế hoạch của bạn. Một lỗi 429 với Retry-After 30 khi còn 3 s: không có lời gọi thứ hai, fallback ngay.",
            "**Bài kiểm thử breaker.** Năm timeout trong 30 s trên đồng hồ giả mở nó; một lời gọi trong lúc cool-down không được gửi đi; sau 60 s một lời gọi thử đi qua; một lần thành công đóng nó lại.",
            "**Một lần chạy chaos trên staging.** Đặt một khoảng trễ trước provider giả (hoặc chặn nó) rồi bấm Gợi ý ở hai tab: bạn nên thấy fallback trong vòng 8 s, một lời gọi provider cho mỗi key, banner, và trạng thái breaker thay đổi trên dashboard.",
            "**Dashboard production.** Độ trễ p99 của gợi ý không bao giờ vượt deadline, số lời gọi provider đang mở thấp hơn hẳn giới hạn socket, tỷ lệ fallback và trạng thái breaker là các panel riêng, và một cảnh báo khi tỷ lệ fallback ở mức cao suốt 10 phút.",
        ]),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Một timeout cho mỗi lời gọi mà không có deadline.** Ba lần thử 10 s cộng backoff là hơn 30 s. Cách nhận ra: trường hợp xấu nhất của vòng lặp thử lại dài hơn điều sản phẩm đã hứa.",
            "**Chờ hết Retry-After trong khi người học đang chờ.** Cách nhận ra: một lệnh sleep không kiểm tra thời gian còn lại.",
            "**Đếm mọi lỗi là lỗi của provider.** Một đợt lỗi 400 dồn dập từ một prompt hỏng mở breaker cho tất cả mọi người. Cách nhận ra: `catch (err) { breaker.failure(); }` mà không phân loại.",
            "**Một model dự phòng chưa ai kiểm thử.** Nó trả lời, nhưng ở một định dạng khác hoặc với gợi ý tệ hơn. Cách nhận ra: model dự phòng không có trong bộ eval hay các bài kiểm thử phiên bản prompt.",
            "**Không có idempotency key.** Double click và các lần thử lại của client trở thành những lời gọi thêm phải trả tiền. Cách nhận ra: trong log có hai lời gọi provider cho một người học và một thử thách trong vòng vài giây.",
        ]),

        h2("10. Tóm tắt"),
        numbered([
            "Mỗi lời gọi model có một timeout đặt theo độ trễ đo được, và mỗi request gợi ý có một deadline tổng; các lần thử nhận thời gian còn lại, và không lần thử lại nào bắt đầu nếu nó không thể xong.",
            "Tôn trọng 429 và Retry-After bằng cách không gọi sớm, chuyển sang chế độ xuống cấp khi khoảng chờ không vừa deadline, và dùng circuit breaker để ngừng gọi một provider đang lỗi rồi chuyển sang một model dự phòng đã kiểm thử hoặc gợi ý tĩnh.",
            "Làm cho request gợi ý idempotent bằng một key cho mỗi lần bấm, và thiết kế trạng thái xuống cấp mà người học nhìn thấy: một giới hạn, một nhãn trung thực, không bị phạt.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9110, HTTP Semantics: mục 10.2.3 (Retry-After) - rfc-editor.org/rfc/rfc9110",
            "RFC 6585, Additional HTTP Status Codes: mục 4 (429 Too Many Requests)",
            "MDN Web Docs: AbortSignal.timeout() và AbortSignal.any()",
            "OWASP Top 10 for Large Language Model Applications: unbounded consumption - owasp.org/www-project-top-10-for-large-language-model-applications",
            "API reference của provider bạn dùng: rate limit, các header rate limit, mã lỗi và cách tính các request bị hủy (kiểm tra phiên bản hiện hành)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết spec cho chế độ xuống cấp của nút Gợi ý trên CodeDev trong nửa trang: deadline, chuỗi fallback, nội dung chính xác của nhãn và banner, cái gì bị và không bị tính cho người học, và ba panel dashboard mà kỹ sư trực nhìn vào đầu tiên. Sau đó thêm vào CircuitBreaker ở trên một quy tắc half-open chỉ cho một lời gọi thử đi qua tại một thời điểm, kèm một bài kiểm thử với đồng hồ giả."),
    ],
});
