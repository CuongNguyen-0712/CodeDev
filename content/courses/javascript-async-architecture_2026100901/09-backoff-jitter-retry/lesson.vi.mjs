// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Exponential backoff, jitter & một retry engine",
    description:
        "Một vòng lặp thử lại với độ trễ cố định biến một sự cố ngừng dịch vụ 40 giây thành 14 phút. Bạn sẽ học vì sao các client lỗi cùng lúc thì cũng thử lại cùng lúc, cách exponential backoff có mức trần cùng full jitter giãn chúng ra, lỗi nào đáng để thử lại, cách tôn trọng Retry-After, và xây một retry engine retry(fn, options) dùng lại được, dừng ngay khi người dùng hủy.",

    scenario: {
        role: "Kỹ sư frontend, phần thanh toán của một trang bán vé hòa nhạc",
        problem:
            "Đợt mở bán sớm cho một tour diễn sân vận động, 10:00. Lúc 10:02, cổng thanh toán khởi động lại trong 40 giây và trả về 503. Khoảng 120.000 tab thanh toán đang mở, và mỗi tab thử lại \"confirm payment\" mỗi giây cho đến khi thành công. Cổng thanh toán quay lại và đón 120.000 request mỗi giây ập đến thành từng đợt đồng bộ, sập lần nữa, và chỉ hồi phục sau 14 phút, khi phần lớn người mua đã bỏ cuộc. Bản post-mortem còn phát hiện những thẻ bị từ chối năm lần liên tiếp - ngân hàng phát hành đã đánh dấu chúng là gian lận - và những người mua đã bấm \"Cancel\" trong khi tab của họ vẫn tiếp tục thử lại ở chế độ nền.",
    },

    content: [
        h2("1. Sự cố: một vòng lặp thử lại giữ cho sự cố kéo dài"),
        p("Code thanh toán thử lại bước xác nhận thanh toán như thế này. Nó qua được review vì nó ngắn, dễ hiểu và chạy hoàn hảo với một cổng thanh toán đang hoạt động:"),
        code("javascript", `
async function confirmPayment(orderId) {
    while (true) {
        try {
            return await api.post(\`/orders/\${orderId}/confirm\`);
        } catch (error) {
            await sleep(1000);                // try again in a second
        }
    }
}`, "checkout.js"),
        p("Ba quyết định ẩn trong mấy dòng đó: **khi nào** thử lại (luôn luôn, mỗi 1000 ms), **cái gì** được thử lại (mọi lỗi, kể cả thẻ bị từ chối) và **đến khi nào** (mãi mãi, kể cả sau khi người dùng đã hủy). Cả ba đều sai. Hãy bắt đầu với quyết định đầu tiên."),
        challenge("chal_quiz_js_331"),

        h2("2. Vì sao độ trễ cố định đồng bộ hóa các client"),
        p("Các client lỗi cùng một thời điểm - vì server mà chúng gọi tới lỗi đúng lúc đó - sẽ thử lại cùng một thời điểm nếu tất cả chờ cùng một khoảng. Độ trễ cố định 1 giây không giãn 120.000 client ra; nó giữ chúng theo đội hình. Mỗi đợt ập vào cổng thanh toán đúng lúc nó đang làm nóng pool kết nối và cache, và quật ngã nó lần nữa. Đây là **thundering herd**."),
        image("retry-thundering-herd", {
            alt: "Ba biểu đồ số request mỗi 100 ms sau một sự cố ở thời điểm 0. Độ trễ cố định 1 s: các đỉnh cao giống hệt nhau mỗi giây. Exponential backoff không jitter: ít đỉnh hơn nhưng cao y như vậy ở giây 1, 3 và 7. Exponential backoff với full jitter: cùng số lần thử lại được trải ra thành một dải thấp, đều.",
            caption: "Backoff giảm tần suất client thử lại. Chỉ jitter mới ngăn chúng thử lại cùng một lúc.",
        }),
        flow("herd", {
            alt: "Một dòng thời gian 5 giây của cùng hai client, A và B, với độ trễ cố định 1 giây và với jitter. Với độ trễ cố định, chúng retry cùng lúc ở 1000, 2000, 3000, 4000 và 5000 ms. Với jitter, chúng retry ở những thời điểm ngẫu nhiên khác nhau và không bao giờ trùng nhau.",
            caption: "Client có độ trễ cố định retry cùng nhịp; với jitter, chúng không bao giờ xếp hàng.",
            text: {
                "title": "Các lần retry sau sự cố",
                "lanes.fixedA": "A cố định",
                "lanes.fixedB": "B cố định",
                "steps.0.caption": "Sau sự cố ở 0 ms, các client có độ trễ cố định 1 giây cùng retry đúng ở 1000 ms. Với jitter, các lần retry rơi vào những thời điểm ngẫu nhiên khác nhau, ví dụ B ở 280 ms và A ở 620 ms.",
                "steps.1.caption": "Độ trễ cố định giữ cả đàn đi cùng đội hình: A và B lại retry cùng nhau ở 2000 và 3000 ms. Các lần retry có jitter vẫn tách nhau.",
                "steps.2.caption": "Thời gian chờ có jitter tăng dần (đến 2 giây, rồi 4 giây) nhưng vẫn ngẫu nhiên, nên các client không bao giờ xếp hàng. Backoff làm retry thưa hơn; chỉ jitter mới ngăn chúng đến cùng lúc.",
            },
        }),
        p("**Exponential backoff** nhân đôi thời gian chờ sau mỗi lần lỗi: 1 s, 2 s, 4 s, 8 s. Client lỗi liên tục sẽ lùi lại nhanh, nên một server đang chật vật nhận ít lần thử lại hơn theo thời gian. Nhưng tự nó vẫn giữ cả đàn đi cùng nhau - mọi client vẫn chờ đúng 1 s, rồi đúng 2 s. Các đỉnh trở nên thưa hơn, chứ không nhỏ hơn."),

        h2("3. Exponential backoff có mức trần với full jitter"),
        p("**Jitter** thêm tính ngẫu nhiên để cả đàn giãn ra. Biến thể tốn ít tổng công việc nhất trong bài so sánh nổi tiếng của AWS Architecture Blog là **full jitter**: chờ một khoảng ngẫu nhiên từ 0 đến độ trễ exponential, mà bản thân độ trễ này có mức trần để không tăng vô hạn."),
        code("javascript", `
// Delay before retry number \`attempt\` (1 = the first retry).
function backoffDelay(attempt, { baseMs = 500, maxDelayMs = 30_000, random = Math.random } = {}) {
    const exponential = Math.min(maxDelayMs, baseMs * 2 ** (attempt - 1));
    return withJitter(exponential, random);
}

// Full jitter: anywhere between 0 and the exponential delay.
function withJitter(delayMs, random = Math.random) {
    return Math.floor(random() * delayMs);
}`, "backoff.js"),
        bullets([
            "**Base**: thang đo của lần chờ đầu tiên. 200-500 ms cho request tương tác, vài giây cho đồng bộ ở chế độ nền.",
            "**Mức trần** (`maxDelayMs`): không có nó, lần thử thứ 10 với base 500 ms phải chờ hơn 4 phút. Đặt trần ở mức người dùng chịu được - 10-30 s trong UI.",
            "**Số lần thử tối đa**: 3-5 cho người dùng đang chờ một spinner. Công việc chạy nền có thể thử lại lâu hơn, nhưng không bao giờ mãi mãi mà không báo cho ai.",
            "**Inject `random`** (và các timer): khi đó bài kiểm thử có thể assert độ trễ chính xác thay vì một khoảng.",
        ]),
        callout("info", "Các chiến lược jitter khác",
            "Equal jitter chờ một nửa độ trễ exponential cộng một nửa ngẫu nhiên, nhờ đó giữ một thời gian chờ tối thiểu. Decorrelated jitter tính độ trễ kế tiếp từ độ trễ trước (ngẫu nhiên giữa base và 3 lần độ trễ trước). Tất cả đều hơn hẳn việc không có jitter; full jitter là cách đơn giản nhất để cài đặt và kiểm thử."),

        h2("4. Chỉ thử lại những gì có thể thành công"),
        p("Một thẻ bị từ chối sẽ lỗi y như nhau ở lần thử thứ năm cũng như lần đầu - và năm lần từ chối trong một phút trông giống hành vi dò thẻ trong mắt ngân hàng phát hành. Hãy phân loại mọi lỗi trước khi thử lại:"),
        code("javascript", `
function isRetryable(error) {
    if (error.name === "AbortError") return false;           // the user cancelled: stop
    if (typeof error.status === "number") {
        return error.status >= 500 || error.status === 408 || error.status === 429;
    }
    return true;   // no status: network failure (TypeError) or TimeoutError - transient
}`, "isRetryable.js"),
        bullets([
            "**Thử lại**: lỗi mạng (`fetch` reject với một `TypeError`), timeout, `408`, `429` và `5xx`. Chúng mô tả trạng thái của server hay của mạng, không phải của request.",
            "**Không thử lại**: `400`, `401`, `402`, `403`, `404`, `409`, `422`. Cùng một request sẽ lỗi cùng một kiểu; hãy hiện lỗi hoặc sửa request (làm mới token, rồi thử lại một lần).",
            "**Không bao giờ thử lại một lần hủy.** Một `AbortError` (hay bất kỳ lỗi nào trong lúc signal của người dùng đã bị abort) nghĩa là \"dừng\", không phải \"thử lại\".",
        ]),
        h3("Retry-After"),
        p("Một response `429 Too Many Requests` hoặc `503 Service Unavailable` có thể kèm header `Retry-After` - tính bằng giây hoặc dưới dạng một HTTP date (ngày giờ). Server đang cho bạn biết khi nào nó sẽ nhận bạn lại; backoff bạn tự tính chỉ là phỏng đoán. Hãy parse nó ở rìa HTTP và gắn vào lỗi, để retry engine có thể dùng:"),
        code("javascript", `
function parseRetryAfter(header, now = Date.now()) {
    if (!header) return undefined;
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(header);                 // "Wed, 21 Oct 2026 07:28:00 GMT"
    return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

if (!res.ok) {
    throw Object.assign(new Error(\`HTTP \${res.status}\`), {
        status: res.status,
        retryAfterMs: parseRetryAfter(res.headers.get("Retry-After")),
    });
}`, "http.js"),
        callout("warning", "Thử lại một thanh toán cần idempotency key",
            "Thử lại chỉ an toàn nếu thực hiện thao tác hai lần có cùng tác động như thực hiện một lần. Thao tác đọc vốn idempotent; một lần xác nhận thanh toán thì không - trừ khi client gửi cùng một header Idempotency-Key ở mọi lần thử và server khử trùng lặp theo nó. Dự án cuối khóa (bài 6.3) xây tiếp trên ý này; khóa Node.js High Performance đề cập phía server, với retry budget và circuit breaker."),

        h2("5. Tự xây: một retry engine dùng lại được"),
        p("Đặt các quyết định vào một chỗ thay vì rải các vòng `while` khắp codebase. Engine nhận thao tác và chính sách, và sở hữu vòng lặp:"),
        code("javascript", `
const order = await retry(
    ({ attempt, signal }) => api.post(\`/orders/\${orderId}/confirm\`, {
        headers: { "Idempotency-Key": order.idempotencyKey },
        signal,                                      // cancel the attempt itself, too
    }),
    {
        maxAttempts: 4,
        baseMs: 500,
        maxDelayMs: 8_000,
        signal: checkoutController.signal,           // "Cancel" stops everything
    },
);`, "checkout.js"),
        p("Hợp đồng của nó, theo thứ tự vòng lặp áp dụng:"),
        numbered([
            "Trước mỗi lần thử, nếu signal đã bị abort, reject với `signal.reason` - không bao giờ gọi thao tác cho một lượt thanh toán đã bị hủy.",
            "Gọi thao tác với `{ attempt, signal }`. Có kết quả thì kết thúc vòng lặp.",
            "Khi lỗi: nếu signal đã bị abort, reject với `signal.reason`. Nếu lỗi không thể thử lại hoặc đây là lần thử cuối, reject với lỗi **gốc** - không bọc lại, để UI vẫn đọc được `status`.",
            "Nếu không thì chờ: `error.retryAfterMs` nếu server có gửi, ngược lại dùng backoff full jitter. Bản thân lần chờ cũng hủy được - abort sẽ xóa timer và reject ngay, giống sleep hủy được ở bài 1.3.",
        ]),
        challenge("chal_coding_303", "Viết một sleep hủy được dùng các timer được inject: resolve khi timer chạy, hoặc khi abort thì xóa timer và reject với signal.reason (kể cả khi signal đã bị abort từ trước). Kiểm tra signal.aborted trước mỗi lần thử và một lần nữa trong catch, trước khi phân loại lỗi."),
        p("Bài 6.2 gắn engine này vào một máy trạng thái request mà không sửa gì: máy trạng thái quyết định có được thử lại không, engine quyết định khi nào thử."),

        h2("6. Những lần thử lại người dùng nhìn thấy được"),
        p("Một retry engine không có UI biến lỗi thành một spinner quay suốt 30 giây. Hãy cho thấy nó đang làm gì - hầu hết engine nhận một callback `onRetry` cho việc này:"),
        bullets([
            "**Nói rõ chuyện gì đang xảy ra**: \"Payment service is busy - retrying in 4 s\" kèm nút \"Try now\", thay vì một spinner vô tận.",
            "**Giới hạn tổng thời gian**, không chỉ số lần thử: kết hợp signal của người dùng với một deadline bằng `AbortSignal.any([userSignal, AbortSignal.timeout(20_000)])`.",
            "**Chỉ thử lại ở một tầng.** Nếu SDK thử lại 3 lần, engine của bạn 3 lần và người dùng bấm \"Try again\" 3 lần, một lần lỗi thành 27 request. Tắt thử lại ở các tầng bên trong hoặc đừng thêm một tầng nữa.",
            "**Tôn trọng trạng thái offline**: khi `navigator.onLine` là false, hãy chờ sự kiện `online` thay vì đốt các lần thử - và chỉ coi `onLine === true` là một gợi ý.",
            "**Đo lường**: log số lần thử, kết quả cuối cùng và tổng thời gian chờ. Tỷ lệ thử lại tăng thường là dấu hiệu đầu tiên của một sự cố.",
        ]),
        callout("success", "Đợt mở bán sớm tiếp theo",
            "Với full jitter (base 500 ms, trần 8 s, 4 lần thử), Retry-After được tôn trọng và các lần từ chối thẻ không bao giờ được thử lại, một lần khởi động lại cổng thanh toán 30 giây trong đợt mở bán sớm tiếp theo chỉ tạo ra tải thử lại êm, khoảng 15% lưu lượng bình thường. Cổng thanh toán hồi phục sau 34 giây, và không thẻ nào bị từ chối quá một lần."),

        h2("7. Checklist"),
        bullets([
            "Không có vòng lặp thử lại với độ trễ cố định: độ trễ tăng theo cấp số nhân, có mức trần và dùng full jitter.",
            "Mọi vòng lặp thử lại có số lần thử tối đa và giới hạn tổng thời gian.",
            "Chỉ lỗi tạm thời mới được thử lại: lỗi mạng, timeout, 408, 429 và 5xx; lỗi phía client và việc hủy thì không bao giờ.",
            "`Retry-After` được parse ở rìa HTTP và ghi đè backoff tự tính.",
            "Thao tác không idempotent chỉ được thử lại kèm một idempotency key mà server dùng để khử trùng lặp.",
            "`AbortSignal` của người dùng dừng cả thao tác đang bay (in flight) lẫn lần chờ giữa các lần thử, và không để lại timer nào.",
            "Đúng một tầng thử lại; UI hiện tiến trình thử lại và có \"Try now\" và \"Cancel\".",
            "Engine nhận `random` và các timer làm tùy chọn để độ trễ của nó được kiểm thử một cách tất định.",
        ]),
    ],
});
