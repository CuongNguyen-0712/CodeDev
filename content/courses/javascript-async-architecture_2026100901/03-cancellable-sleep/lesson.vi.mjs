// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Sleep hủy được: timer dừng bằng AbortSignal",
    description:
        "Các trang đơn hàng vẫn tiếp tục polling rất lâu sau khi người dùng đã rời đi, và toast \"Delivered\" bật lên trên nhầm đơn hàng. Bạn sẽ học cách AbortController và AbortSignal mô hình hóa việc hủy, xây một hàm sleep(ms, { signal }) biết xóa timer và không bao giờ rò rỉ listener, rồi kết hợp nó với fetch, AbortSignal.timeout và AbortSignal.any.",

    scenario: {
        role: "Kỹ sư frontend, tính năng theo dõi đơn hàng trong một cửa hàng single-page",
        problem:
            "Từ khi màn hình \"Order history\" ra mắt, lưu lượng vào GET /orders/:id/status đã tăng 9 lần. Mỗi trang đơn hàng khởi động một vòng polling, và rời trang không làm nó dừng: một nhân viên hỗ trợ bấm qua 40 đơn hàng sẽ giữ 40 vòng lặp còn sống, và tab của một nhân viên được đo ở mức 240 request mỗi phút. Người dùng thấy toast \"Your order was delivered\" cho đơn #1 trong khi đang xem đơn #7. Bản vá đầu tiên thêm một cờ cancelled - lưu lượng giảm, nhưng các vòng lặp vẫn ngủ cho hết lượt, và các request đang bay (in flight) vẫn đổ dữ liệu vào nhầm trang.",
    },

    content: [
        h2("1. Sự cố: vòng lặp sống lâu hơn trang của nó"),
        p("Mỗi trang đơn hàng khởi động một vòng lặp khi mount. Không gì dừng nó khi trang biến mất:"),
        code("javascript", `
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function pollOrderStatus(orderId) {
    for (;;) {
        const res = await fetch(\`/api/orders/\${orderId}/status\`);
        const { status } = await res.json();
        renderStatus(status);                     // writes into whatever page is showing now
        if (status === "delivered") return showToast("Your order was delivered");
        await sleep(10_000);
    }
}

export function mountOrderPage(orderId) {
    pollOrderStatus(orderId);
    return function unmount() { /* nothing to stop */ };
}`, "order-page.js"),
        p("Bản vá đầu tiên tạo một `AbortController` cho mỗi trang, abort nó trong `unmount`, và đổi vòng lặp thành `while (!signal.aborted)`. Trông có vẻ đầy đủ. Trước khi đọc tiếp, hãy dự đoán nó thật sự dừng được những gì."),
        challenge("chal_quiz_js_131"),

        h2("2. AbortController và AbortSignal"),
        p("Việc hủy trên nền tảng web có hai nửa. **Controller** thuộc về bên quyết định hủy (trang, component, nút Cancel của người dùng). **Signal** được trao cho mọi thao tác cần dừng khi quyết định đó được đưa ra."),
        bullets([
            "`controller.abort(reason?)` abort signal một lần. Các lần gọi sau không làm gì. Không có đối số thì reason là một `DOMException` tên `\"AbortError\"`.",
            "`signal.aborted` và `signal.reason` cho bạn biết nó đã bị abort chưa và vì sao; `signal.throwIfAborted()` throw reason nếu đã bị abort.",
            "Signal phát một sự kiện `\"abort\"` duy nhất vào đúng lúc abort. Listener được thêm sau đó sẽ không bao giờ chạy - luôn kiểm tra `signal.aborted` trước.",
            "Các API của nền tảng đã nhận signal sẵn: `fetch(url, { signal })`, `addEventListener(type, fn, { signal })`, stream pipe và nhiều thư viện. Chúng reject với `signal.reason` khi signal bị abort.",
        ]),
        p("Một cờ chỉ có tác dụng ở nơi có người đọc nó. Một thao tác chỉ dừng kịp thời nếu nó **lắng nghe** sự kiện abort - và một `setTimeout` trần bên trong một promise thì không. Đó là lỗ hổng mà bản vá để lại: vòng lặp đọc `signal.aborted`, nhưng hàm sleep của nó không nghe được, nên mọi vòng lặp bị bỏ rơi đều ngồi chờ hết timer rồi mới nhận ra."),
        code("javascript", `
const controller = new AbortController();

fetch("/api/orders/42/status", { signal: controller.signal })
    .then((res) => res.json())
    .catch((err) => {
        if (controller.signal.aborted) return;     // we cancelled it - not an error
        reportError(err);
    });

controller.abort();                                // the request is cancelled now
console.log(controller.signal.reason.name);        // "AbortError"`, "abort-basics.js"),
        callout("info", "Abort là một quyết định, không phải một lỗi",
            "Khi code mà bạn đã hủy reject, không có gì sai cả - chính bạn yêu cầu điều đó. Hãy kiểm tra signal.aborted (hoặc so sánh lỗi với signal.reason) và return lặng lẽ. Hiện \"Something went wrong\" mỗi lần người dùng chuyển trang sẽ dạy họ phớt lờ thông báo lỗi của bạn."),

        h2("3. Xây sleep(ms, { signal })"),
        p("Một hàm sleep nhận signal phải xử lý ba lối ra, và không để lại gì ở bất kỳ lối nào:"),
        numbered([
            "**Đã bị abort sẵn.** Nếu `signal.aborted` là true khi `sleep` được gọi, reject ngay với `signal.reason`. Đừng khởi động timer: sự kiện abort đã phát rồi và sẽ không bao giờ phát lại.",
            "**Bị abort khi đang ngủ.** Xóa timer và reject với `signal.reason` - đúng giá trị đó, để bên gọi phân biệt được người dùng hủy với timeout hay một reason tùy chỉnh.",
            "**Timer kích hoạt.** Gỡ abort listener, rồi resolve. Một signal sống lâu - mỗi trang một cái, dùng chung cho một vòng lặp ngủ hàng trăm lần - không được tích lũy một listener cho mỗi vòng lặp.",
        ]),
        flow("sleep", {
            alt: "Một bên gọi await sleep(ms, { signal }), hàm này bật một timer và một abort listener. Khi timer kích hoạt trước, listener bị gỡ và sleep resolve. Khi signal bị abort trước, timer bị xóa và sleep reject với signal.reason.",
            caption: "Timer và abort listener được bật cùng lúc, và cái nào kích hoạt trước sẽ tắt cái còn lại.",
            poster: "cancellable-sleep-paths",
            text: {
                title: "sleep(ms, { signal }): cái nào kích hoạt trước sẽ tắt cái còn lại",
                "nodes.caller": "Bên gọi",
                "links.sleep-timer": "bật",
                "links.sleep-listener": "bật",
                "links.timer-sleep": "kích hoạt",
                "steps.0.caption": "Một bên gọi await sleep(ms, { signal }) với một signal chưa bị abort.",
                "steps.0.effect": "signal chưa abort",
                "steps.1.caption": "sleep bật một timer và một abort listener cùng lúc.",
                "steps.1.effect": "đã bật timer + listener",
                "steps.2.caption": "Timer kích hoạt trước: sleep gỡ abort listener, rồi resolve.",
                "steps.2.effect": "đã gỡ listener",
                "steps.3.caption": "Bên gọi nhận promise đã resolve. Không còn gì sót lại trên một signal sống lâu.",
                "steps.3.effect": "đã resolve",
                "steps.4.caption": "Ở một lần gọi khác, cả hai lại được bật, và lần này signal bị abort trước.",
                "steps.4.effect": "abort đã kích hoạt",
                "steps.5.caption": "sleep xóa timer và reject với signal.reason, để bên gọi phân biệt được hủy với timeout.",
                "steps.5.effect": "bị reject",
            },
        }),
        p("Không có signal, nó phải hành xử giống hệt hàm một dòng mà nó thay thế. Trong bài tập, timer được inject vào để các bài kiểm thử có thể chạy cả một phiên polling trên một đồng hồ giả và đếm số timer và listener còn sót lại ở cuối:"),
        code("javascript", `
function sleep(ms, { signal, timers = globalThis } = {}) {
    return new Promise((resolve, reject) => {
        // 1. already aborted?
        // 2. arm the timer and the abort listener
        // 3. whichever fires first cleans up the other
    });
}`, "sleep.js"),
        challenge("chal_coding_103", "Kiểm tra signal.aborted trước mọi thứ khác. Giữ id của timer và abort handler trong các biến mà cả hai callback đều với tới được, để abort handler có thể xóa timer và callback của timer có thể gỡ listener. Reject với chính signal.reason, không phải với một lỗi mới."),

        h2("4. Vòng polling, đã sửa"),
        p("Với một hàm sleep hủy được, một signal bao trọn cả hai chỗ mà vòng lặp phải chờ. Lệnh abort có hiệu lực trong vài mili giây dù vòng lặp đang chờ mạng hay đang ngủ, và lần reject tháo vòng lặp ra theo đường xử lý lỗi bình thường:"),
        code("javascript", `
async function pollOrderStatus(orderId, signal) {
    try {
        for (;;) {
            const res = await fetch(\`/api/orders/\${orderId}/status\`, { signal });
            const { status } = await res.json();
            renderStatus(status);
            if (status === "delivered") return showToast("Your order was delivered");
            await sleep(10_000, { signal });
        }
    } catch (err) {
        if (signal.aborted) return;               // the page went away - stop quietly
        showStatusError(err);
    }
}

export function mountOrderPage(orderId) {
    const controller = new AbortController();
    pollOrderStatus(orderId, controller.signal);
    return function unmount() {
        controller.abort(new DOMException("Order page closed", "AbortError"));
    };
}`, "order-page.js"),
        bullets([
            "**Mỗi vòng đời một controller.** Một signal chỉ abort được một lần; khi trang mount lại, hãy tạo controller mới.",
            "**Abort ở đúng một chỗ.** Chủ sở hữu của vòng đời (`unmount`) abort; vòng lặp, fetch và sleep chỉ lắng nghe.",
            "**Không render gì sau khi abort.** Vì mọi await đều reject ngay khi trang biến mất, không response muộn nào có thể ghi vào trang kế tiếp hay bật nhầm toast.",
        ]),

        h2("5. Timeout và kết hợp signal"),
        p("Hai helper tĩnh biến cùng cơ chế này thành hạn chót:"),
        bullets([
            "`AbortSignal.timeout(ms)` trả về một signal tự abort sau `ms`, với một `DOMException` tên `\"TimeoutError\"` - chính vì vậy mà reject với `signal.reason` mới quan trọng.",
            "`AbortSignal.any([a, b])` trả về một signal abort khi bất kỳ input nào abort, với reason của input đó. Dùng nó để kết hợp \"trang đã đóng\" với \"request này mất quá lâu\".",
        ]),
        code("javascript", `
async function fetchStatus(orderId, pageSignal) {
    const signal = AbortSignal.any([pageSignal, AbortSignal.timeout(8_000)]);
    try {
        const res = await fetch(\`/api/orders/\${orderId}/status\`, { signal });
        return await res.json();
    } catch (err) {
        if (signal.reason?.name === "TimeoutError") return { status: "unknown" }; // slow API: try next poll
        throw err;                                // page closed or a real network error
    }
}`, "order-status.js"),
        callout("tip", "Node.js có sẵn hàm sleep này",
            "Trong Node.js, import { setTimeout } from \"node:timers/promises\" cho bạn await setTimeout(ms, value, { signal }), hàm này reject với một AbortError khi signal bị abort. Tự viết lấy vẫn đáng công trong code trình duyệt và trong các thư viện phải chạy được ở cả hai môi trường."),
        p("Hàm sleep này là một viên gạch nền cho phần còn lại của khóa học. Bài 3.2 dùng cùng các signal đó để request tìm kiếm mới nhất thắng, và retry engine ở bài 3.3 chờ giữa các lần thử bằng `sleep(delay, { signal })` - nên hủy một thao tác cũng hủy luôn các lần thử lại đang chờ của nó."),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Rò rỉ listener trên signal sống lâu.** Một signal cấp ứng dụng hay cấp trang sống lâu hơn hàng nghìn thao tác. Mọi thao tác thêm abort listener phải gỡ nó khi kết thúc bình thường - Node thậm chí in ra MaxListenersExceededWarning khi chúng chồng chất.",
            "**Chỉ kiểm tra cờ giữa các bước.** `while (!signal.aborted)` chỉ nhận ra abort sau khi await hiện tại xong. Hãy truyền signal vào mọi await có thể kéo dài.",
            "**Coi abort là thất bại.** Toast lỗi, thử lại và theo dõi lỗi nên bỏ qua các lần reject do chính bạn abort gây ra.",
            "**Dùng lại một controller đã abort.** Một khi đã abort, mọi thao tác mới nhận signal của nó đều reject ngay. Hãy tạo controller mới cho mỗi vòng đời.",
            "**Rejection không ai quan sát.** Một hàm sleep hủy được mà không ai await (hoặc catch) sẽ biến một lần abort thành một unhandled rejection. Hãy await nó, hoặc gắn một catch.",
        ]),

        h2("7. Checklist"),
        bullets([
            "Mọi luồng async chạy lâu đều nhận một `AbortSignal`, và chủ sở hữu của nó abort khi công việc không còn cần nữa (unmount, chuyển trang, input mới).",
            "Mỗi await có thể kéo dài - fetch, sleep, hàng đợi - đều nhận signal; không await nào dựa vào một cờ được kiểm tra sau đó.",
            "`sleep(ms, { signal })` reject ngay với signal đã abort sẵn, xóa timer khi bị abort và gỡ listener khi resolve.",
            "Các lần reject mang nguyên `signal.reason`, để bên gọi phân biệt được việc hủy với một `TimeoutError` hay một reason tùy chỉnh.",
            "Code bắt lỗi return lặng lẽ khi `signal.aborted` là true, và báo cáo mọi thứ khác.",
            "Hạn chót dùng `AbortSignal.timeout`, kết hợp với signal của vòng đời thông qua `AbortSignal.any`.",
        ]),
    ],
});
