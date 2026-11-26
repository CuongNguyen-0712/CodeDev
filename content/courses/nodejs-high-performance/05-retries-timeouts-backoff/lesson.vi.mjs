// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Timeout, ngân sách retry & circuit breaker",
    description:
        "Một dependency chậm kéo sập toàn bộ checkout. Bạn sẽ đặt một deadline cho mọi lệnh gọi đi ra và truyền nó xuống chuỗi lệnh gọi, giữ các lần thử lại trong một ngân sách để chúng không thể thành một cơn bão, và xây một circuit breaker thất bại nhanh trong lúc dependency hồi phục.",

    scenario: {
        role: "Lập trình viên backend, nền tảng thanh toán của một ví điện tử",
        problem:
            "Thứ Ba, 11:40. API chấm điểm gian lận của bên thứ ba bắt đầu trả lời trong 30 giây thay vì 80 ms. Wallet API gọi nó bằng một fetch() trần không có timeout, nên mọi lần nạp tiền và checkout đều treo. Connection pool đầy, event loop rảnh nhưng không có gì hoàn tất, và cả gateway lẫn ứng dụng mobile đều thử lại. Trong vòng bốn phút mọi endpoint của ví đều sập - kể cả những lần kiểm tra số dư không hề chạm tới việc chấm điểm gian lận.",
    },

    content: [
        h2("1. Sự cố"),
        p("API chống gian lận không sập. Nó trở nên chậm, điều còn tệ hơn: một dependency đã chết thì thất bại nhanh, một dependency chậm thì giữ chặt mọi thứ bạn đưa cho nó. Đây là lệnh gọi nằm ở trung tâm của sự cố ngừng dịch vụ:"),
        code("javascript", `
async function scoreTransaction(tx) {
    const res = await fetch(\`\${FRAUD_URL}/score\`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(tx),
    });
    if (!res.ok) throw Object.assign(new Error(\`fraud API \${res.status}\`), { status: res.status });
    return res.json();
}`, "src/clients/fraud.js"),
        p("Mỗi request đang chờ giữ một socket, một slot trong pool của HTTP agent, bộ nhớ cho context của request và - quan trọng nhất - một người dùng đang chờ ở trang checkout. Ở mức 400 lần checkout mỗi giây và 30 giây cho mỗi lệnh gọi, service giữ 12.000 request đang bay (in flight). Rồi các lần thử lại kéo tới."),
        callout("warning", "Chậm chính là sập kiểu mới",
            "Phần lớn các sự cố dây chuyền bắt đầu bằng độ trễ, không phải lỗi. Một dependency trả lời trong 30 giây biến service của bạn thành một hàng đợi. Timeout, giới hạn thử lại và circuit breaker tồn tại để biến 'chậm' trở lại thành một thất bại nhanh, tường minh mà bạn xử lý được."),

        h2("2. Mọi lệnh gọi mạng đều cần một timeout"),
        p("`fetch` dựng sẵn của Node (undici) mặc định chờ tới **5 phút** để nhận response header, và phần lớn các client database và HTTP cũng tương tự. Đừng bao giờ dựa vào mặc định: hãy cấp cho mọi lệnh gọi đi ra một deadline tường minh vừa với ngân sách thời gian dành cho người dùng."),
        p("Cách hiện đại là một `AbortSignal`. Abort không chỉ khiến bạn thôi chờ - nó đóng socket và nhả slot của pool:"),
        code("javascript", `
const res = await fetch(\`\${FRAUD_URL}/score\`, {
    method: "POST",
    body: JSON.stringify(tx),
    signal: AbortSignal.timeout(800), // rejects with a TimeoutError after 800 ms
});`),
        p("Không phải API nào cũng nhận một signal, nên bạn cũng sẽ gặp những wrapper viết tay dựng trên `Promise.race`. Chúng rất dễ sai một cách tinh vi: một race quyết định bạn **lắng nghe** promise nào, nó không dừng bên thua."),
        code("javascript", `
// Looks fine, leaks under load:
const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("ETIMEDOUT")), 800));
const result = await Promise.race([callDependency(), timeout]);
// 1. after a fast response, the 800 ms timer is still scheduled
// 2. after a timeout, callDependency() is still running and holding its socket`),
        callout("info", "Chọn timeout từ dữ liệu",
            "Đặt timeout dựa trên độ trễ quan sát được của dependency (cao hơn một chút so với p99 của nó khi tải bình thường) và dựa trên mức mà bên gọi chịu được. Một timeout dài hơn deadline của chính bên gọi là vô dụng: không còn ai chờ câu trả lời nữa."),
        challenge("chal_fix_nhp_212", "Giữ một tham chiếu tới timer để có thể clear nó dù bên nào thắng cuộc đua, và để deadline hủy request thông qua AbortController."),

        h2("3. Deadline, không chỉ timeout"),
        p("Một request checkout đi qua nhiều chặng: gateway, wallet API, fraud client, có thể cả một ledger service. Nếu mỗi chặng có timeout cố định 5 giây của riêng nó, một request đã tiêu 4,5 giây ở phía trước vẫn có thể bắt đầu một lệnh gọi 5 giây mới toanh ở phía sau - phần việc sẽ kết thúc rất lâu sau khi người dùng đã bỏ cuộc."),
        p("Thay vào đó, hãy đặt **một deadline ở rìa** và truyền phần ngân sách còn lại xuống dưới. Mỗi chặng tiêu một phần của nó và trao phần còn lại cho lệnh gọi kế tiếp:"),
        code("javascript", `
const DEADLINE_HEADER = "x-request-deadline"; // absolute epoch ms

app.use((req, res, next) => {
    const upstream = Number(req.get(DEADLINE_HEADER));
    req.deadline = Number.isFinite(upstream) ? upstream : Date.now() + 3000; // edge budget: 3 s

    // Abort downstream work when the client goes away before we answered.
    const disconnect = new AbortController();
    res.on("close", () => { if (!res.writableEnded) disconnect.abort(); });
    req.signal = disconnect.signal;
    next();
});

async function callWithDeadline(req, url, init = {}) {
    const remaining = req.deadline - Date.now();
    if (remaining < 50) {
        // Not enough time left to do anything useful: fail now instead of queueing work.
        throw Object.assign(new Error("DEADLINE_EXCEEDED"), { code: "DEADLINE_EXCEEDED" });
    }
    return fetch(url, {
        ...init,
        headers: { ...init.headers, [DEADLINE_HEADER]: String(req.deadline) },
        // Stop when the budget runs out OR when the client disconnects.
        signal: AbortSignal.any([AbortSignal.timeout(remaining), req.signal]),
    });
}`, "src/http/deadline.js"),
        bullets([
            "Truyền một deadline **tuyệt đối** (hoặc một khoảng thời gian còn lại, như `grpc-timeout` của gRPC) - không bao giờ là một timeout cố định mới cho mỗi chặng.",
            "Kiểm tra ngân sách còn lại **trước khi** bắt đầu phần việc đắt đỏ, và bỏ qua những lần thử lại không thể xong kịp.",
            "Deadline tuyệt đối giả định đồng hồ giữa các service được đồng bộ tương đối; khi nghi ngờ, hãy gửi số mili giây còn lại và trừ đi một biên an toàn.",
        ]),

        h2("4. Thử lại: chỉ thứ an toàn, chỉ thứ bạn kham nổi"),
        p("Một lần thử lại chỉ đáng làm khi thất bại là **tạm thời** (một `503`, một timeout, một connection bị reset, một `429` sau khi `Retry-After` đã qua) và thao tác là **idempotent** - một thao tác đọc, hoặc một thao tác ghi được bảo vệ bằng idempotency key. Một `400` hay `422` sẽ thất bại y hệt ở mọi lần."),
        p("Giãn các lần thử lại bằng exponential backoff có mức trần và full jitter, để hàng nghìn client cùng thất bại không cùng thử lại: chờ một khoảng thời gian ngẫu nhiên giữa 0 và `min(cap, base * 2^attempt)`."),
        code("javascript", `
const backoff = (attempt, baseMs = 100, capMs = 2000) =>
    Math.random() * Math.min(capMs, baseMs * 2 ** attempt);`),
        h3("Bão retry và ngân sách retry"),
        p("Backoff giãn các lần thử lại ra; nó không giới hạn số lượng của chúng. Trong một sự cố ngừng dịch vụ, mỗi lệnh gọi thất bại trở thành 3 hoặc 4 lệnh gọi, và khi nhiều tầng cùng thử lại, số lần thử nhân lên. Dependency đang chật vật nhận nhiều traffic nhất đúng vào lúc nó xử lý được ít nhất."),
        p("Một **ngân sách retry** đặt trần cho các lần thử lại theo một tỷ lệ của traffic bình thường, nên chúng không bao giờ có thể làm tải tăng quá một chút:"),
        code("javascript", `
// Allow retries only while they stay under 10% of recent requests.
function createRetryBudget({ ratio = 0.1, minPerSecond = 10 } = {}) {
    let requests = 0;
    let retries = 0;
    setInterval(() => { requests = 0; retries = 0; }, 1000).unref();

    return {
        onRequest() { requests++; },
        canRetry() {
            if (retries >= Math.max(minPerSecond, requests * ratio)) return false;
            retries++;
            return true;
        },
    };
}`, "src/http/retryBudget.js"),
        bullets([
            "Thử lại ở **một** tầng - thường là client gần dependency đang lỗi nhất - và để các tầng bên ngoài thất bại nhanh.",
            "Khi ngân sách đã tiêu hết, trả về lỗi ngay lập tức; một thất bại nhanh tốt hơn một thất bại chậm.",
            "Không bao giờ thử lại quá deadline của request ở mục 3.",
        ]),
        challenge("chal_quiz_nhp_211"),

        h2("5. Circuit breaker: thôi gõ vào một cánh cửa đã đóng"),
        p("Timeout làm cho mỗi lệnh gọi thất bại trong 800 ms thay vì 30 s. Nhưng nếu API chống gian lận sập mười phút, mọi lần checkout vẫn chờ 800 ms, giữ một socket cho nó, và dồn thêm tải lên một service đang cố hồi phục. Một **circuit breaker** nhận ra rằng dependency đang lỗi và ngừng gọi nó một thời gian."),
        image("circuit-breaker-states", {
            alt: "Máy trạng thái với CLOSED, OPEN và HALF-OPEN. Các thất bại liên tiếp mở circuit; sau reset timeout nó thành half-open; một lệnh gọi thử thành công đóng nó lại, một lệnh gọi thử thất bại mở nó ra lần nữa.",
            caption: "Closed đếm thất bại, open thất bại nhanh, half-open để vài lệnh gọi thử quyết định.",
        }),
        numbered([
            "**Closed** - các lệnh gọi đi qua. Breaker đếm các thất bại liên tiếp; một lần thành công đặt lại bộ đếm.",
            "**Open** - sau `failureThreshold` thất bại liên tiếp, các lệnh gọi bị từ chối ngay lập tức với một lỗi như `CIRCUIT_OPEN`, không chạm tới mạng.",
            "**Half-open** - sau `resetTimeoutMs`, một số lượng giới hạn các lệnh gọi thử được đi qua. Nếu một lệnh gọi thử thành công thì circuit đóng lại; nếu nó thất bại thì circuit mở lại thêm trọn một `resetTimeoutMs` nữa.",
        ]),
        p("Chuyện gì xảy ra khi gặp `CIRCUIT_OPEN` là một quyết định về sản phẩm. Với việc chấm điểm gian lận, ví có thể duyệt các lần nạp tiền nhỏ bằng một phép kiểm tra chỉ dùng quy tắc, đưa các lần lớn hơn vào hàng đợi để review thủ công và từ chối phần còn lại với một thông báo rõ ràng - tất cả trong vài mili giây."),
        callout("tip", "Quyết định điều gì được tính là thất bại",
            "Timeout, lỗi connection và response 5xx nên làm breaker ngắt. Một 400 hay 404 là vấn đề của bên gọi, không phải dấu hiệu cho thấy dependency không khỏe - hãy tính chúng là thành công đối với breaker. Dùng một breaker cho mỗi dependency (và cho mỗi endpoint nếu chúng lỗi độc lập với nhau), và export trạng thái của nó thành một metric."),
        challenge("chal_coding_nhp_213", "Suy ra half-open từ đồng hồ: circuit ở half-open khi nó đang open và resetTimeoutMs đã trôi qua kể từ lúc nó mở. Đếm các lệnh gọi thử đang bay và giảm bộ đếm trong một khối finally."),
        p("Trong production, bạn thường sẽ dùng một thư viện như `opossum`, thứ bổ sung các window trượt theo tỷ lệ lỗi, event và fallback - nhưng các trạng thái và lần chuyển trạng thái của nó chính là những thứ bạn vừa cài đặt."),

        h2("6. Checklist"),
        bullets([
            "Mọi lệnh gọi đi ra đều có một timeout tường minh qua `AbortSignal`; một wrapper `Promise.race` phải clear timer của nó và abort bên thua.",
            "Đặt một deadline ở rìa và truyền phần ngân sách còn lại đi; từ chối bắt đầu phần việc không thể xong kịp.",
            "Chỉ thử lại các thất bại tạm thời của những thao tác idempotent, với exponential backoff có mức trần và full jitter.",
            "Thử lại ở một tầng duy nhất và đặt trần cho các lần thử lại bằng một ngân sách retry để một sự cố ngừng dịch vụ không thể nhân traffic lên.",
            "Bọc mỗi dependency trong một circuit breaker; tính timeout và 5xx là thất bại, không tính 4xx.",
            "Có một fallback nhanh cho `CIRCUIT_OPEN`, và cảnh báo khi breaker đổi trạng thái và khi ngân sách cạn.",
        ]),
    ],
});
