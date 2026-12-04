// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Loại bỏ unhandled rejection & rò rỉ",
    description:
        "Lời gọi fire-and-forget, forEach(async ...), event listener async và handler gắn quá muộn đều tạo ra những promise reject mà không ai lắng nghe. Bạn sẽ học khi nào runtime báo một lần reject là unhandled, cách chủ ý xử lý mọi promise chạy nền, dọn dẹp bằng finally, cài một lưới an toàn toàn cục, và để linter bắt các floating promise trước khi production bắt được.",

    scenario: {
        role: "Kỹ sư frontend, team checkout của một cửa hàng trực tuyến",
        problem:
            "Hóa đơn của dịch vụ theo dõi lỗi tăng gấp đôi, và hạn mức sự kiện hằng tháng cạn vào ngày 9. 1,8 triệu sự kiện mỗi ngày ghi \"Unhandled promise rejection: TypeError: Failed to fetch\", gần như toàn bộ đến từ một lời gọi analytics bị trình chặn quảng cáo chặn. Vì hạn mức, các lỗi thật giờ bị lấy mẫu bỏ đi - và suốt một tuần không ai nhận ra rằng một số đơn hàng được xác nhận dù việc giữ hàng trong kho đã thất bại, và một đơn hàng lỗi khiến spinner quay mãi.",
    },

    content: [
        h2("1. Sự cố"),
        p("Handler checkout trông gọn gàng. Mọi lời gọi quan trọng đều được await, còn những lời gọi không quan trọng thì chỉ được khởi động:"),
        code("javascript", `
submitButton.addEventListener("click", async () => {
    spinner.show();
    analytics.track("checkout_submitted");               // started, never awaited

    const order = await api.createOrder(cart);
    cart.items.forEach(async (item) => {                 // looks like a loop, is not awaited
        await api.reserveStock(order.id, item.sku);
    });

    spinner.hide();
    router.push(\`/orders/\${order.id}/thanks\`);
});`, "checkout.js"),
        p("Ba vấn đề khác nhau ẩn trong mười hai dòng, và tất cả đều chung một gốc: **một promise không ai quan sát**. Mọi lời gọi async đều trả về một promise; nếu không code nào gắn handler vào nó, lần reject của nó không có chỗ nào để đi."),
        bullets([
            "**Nhiễu**: mỗi `analytics.track()` bị chặn đều reject mà không có handler. Nhân lên với 600.000 lượt checkout mỗi ngày và ba lời gọi tracking cho mỗi lượt.",
            "**Bug dữ liệu thầm lặng**: `forEach` không chờ callback async. Trang cảm ơn hiện ra trước khi bất kỳ lần giữ hàng nào xong, và một lần giữ hàng thất bại chỉ là thêm một unhandled rejection lẫn trong nhiễu.",
            "**UI bị kẹt**: nếu `createOrder` throw, `spinner.hide()` không bao giờ chạy - và vì listener là async, lỗi thậm chí không tới được một try/catch bọc quanh `addEventListener`.",
        ]),
        challenge("chal_quiz_js_221"),

        h2("2. \"Unhandled\" thực sự có nghĩa là gì"),
        p("Một promise được **xử lý** (handled) khi đã có một handler cho lần reject gắn vào nó - bằng `.then(f, onRejected)`, `.catch()`, `.finally()` (chuyển tiếp lần reject cho promise mà nó trả về), `await`, hoặc bằng cách trao nó cho một combinator như `Promise.all`, combinator này tự gắn handler của nó. Runtime không quyết định ngay một lần reject có phải unhandled hay không. Nó chờ đến khi task hiện tại và các microtask của task đó xong, rồi xem xét mọi promise đã reject trong khoảng thời gian đó:"),
        flow("rejection", {
            alt: "Một dòng thời gian với ba làn. Hai promise reject trong cùng một task. Promise có handler catch được gắn trước khi task và các microtask của nó kết thúc thì được xử lý. Promise kia lúc đó chưa có, nên unhandledrejection được phát; handler gắn muộn chỉ thêm rejectionhandled.",
            caption: "Runtime cho bạn thời hạn đến cuối task hiện tại để gắn handler. Sau đó, lần reject bị báo cáo - kể cả khi bạn xử lý nó một giây sau.",
            poster: "promise-rejection-lifecycle",
            text: {
                title: "Khi một lần reject trở thành unhandled",
                "lanes.early": "catch sớm",
                "lanes.late": "catch muộn",
                "events.0.label": "reject",
                "events.1.label": "đã xử lý",
                "events.2.label": "reject",
                "spans.0.label": "task + microtask",
                "steps.0.caption": "Hai promise reject trong cùng một task. Promise đầu có handler trước khi task và các microtask của nó kết thúc, nên được tính là đã xử lý.",
                "steps.1.caption": "Promise thứ hai vẫn chưa có handler khi task và các microtask kết thúc. Runtime báo cáo nó: trình duyệt phát unhandledrejection.",
                "steps.2.caption": "Gắn handler muộn không hủy được báo cáo. Lần reject đã được báo cáo rồi, và bạn nhận thêm rejectionhandled.",
            },
        }),
        bullets([
            "**Trình duyệt** phát `unhandledrejection` trên `window` (hoặc global scope của worker) và log \"Uncaught (in promise)\" ra console. Các SDK theo dõi lỗi lắng nghe sự kiện này, đó là lý do mọi floating promise đều kết thúc trên hóa đơn của bạn.",
            "**Node.js** (từ 15 trở đi) coi một unhandled rejection như một uncaught exception và kết thúc tiến trình. Hậu quả phía server được bàn trong khóa Node.js High Performance (\"The event loop under server load\"); trong khóa này chúng ta ở lại trình duyệt, nơi không gì bị crash - mọi thứ chỉ lặng lẽ hỏng.",
            "**Xử lý muộn** vẫn bị tính: nếu bạn gắn handler sau khi task đã kết thúc, lần reject đã bị báo cáo rồi, và bạn còn nhận thêm một sự kiện `rejectionhandled`.",
        ]),
        callout("info", "Reject là giá trị, không phải exception",
            "Một lần throw đồng bộ tháo call stack ra cho đến khi có thứ bắt được nó. Một lần reject được lưu trong promise và chỉ đi theo các handler gắn vào promise đó. Nếu bạn bỏ rơi promise, bạn bỏ rơi luôn lỗi - không có stack nào để tháo ra."),

        h2("3. Bốn cách một promise bị thả trôi"),
        h3("Lời gọi fire-and-forget"),
        p("Telemetry, prefetch, \"đánh dấu đã đọc\", làm nóng cache: những lời gọi mà bạn thật sự không cần kết quả. Không await chúng thì không sao. Không **xử lý** chúng mới là bug. Hãy gắn handler ngay trong biểu thức tạo ra promise:"),
        code("javascript", `
analytics.track("checkout_submitted").catch(() => {});          // best-effort: ignore
api.markAsRead(threadId).catch((error) => reportNonFatal("mark-as-read", error));`),
        h3("forEach, map và các hàm tương tự"),
        p("`forEach` gọi callback của bạn và bỏ qua giá trị trả về, nên một callback async sinh ra một floating promise cho mỗi phần tử. `map` trả về các promise, nhưng chỉ có ích nếu bạn làm gì đó với chúng:"),
        code("javascript", `
// Floating: nobody waits, nobody handles.
items.forEach(async (item) => { await api.reserveStock(orderId, item.sku); });

// Joined: waits for all, and the first rejection reaches the caller.
await Promise.all(items.map((item) => api.reserveStock(orderId, item.sku)));

// Sequential on purpose (order matters, or the API cannot take parallel calls):
for (const item of items) await api.reserveStock(orderId, item.sku);`),
        h3("Callback async được truyền cho các API bỏ qua giá trị trả về"),
        p("`addEventListener`, `setTimeout`, `MutationObserver`, `emitter.on(...)` - không cái nào nhìn vào thứ mà callback của bạn trả về. Vì vậy một listener async trả một promise vào hư không. Quy tắc: **một callback mà giá trị trả về bị bỏ qua phải tự xử lý lỗi của mình**."),
        code("javascript", `
submitButton.addEventListener("click", () => {
    submitOrder().catch(showCheckoutError);    // the listener itself stays synchronous
});`),
        h3("Handler gắn quá muộn"),
        p("Khởi động request sớm rồi await sau là một mẹo giảm độ trễ hay - và là một nguồn unhandled rejection kinh điển. Nếu promise khởi động sớm reject trong khi hàm vẫn đang await thứ khác, nó không có handler vào cuối task đó:"),
        code("javascript", `
// Reported as unhandled when the template request fails during createOrder.
const templatePromise = api.loadReceiptTemplate();
const order = await api.createOrder(cart);
const template = await templatePromise;

// Fixed: the handler exists from the start.
const templatePromise = api.loadReceiptTemplate().catch(() => "plain");`),
        callout("warning", "new Promise(async (resolve, reject) => ...)",
            "Một executor async là cách thứ năm: nếu bất cứ thứ gì bên trong nó throw, lỗi sẽ reject promise của chính executor, thứ mà không ai quan sát, và promise bạn tạo ra không bao giờ settle. Hãy giữ executor đồng bộ và chỉ bọc API callback bên trong nó."),

        h2("4. Chủ ý xử lý: catch, finally và một helper"),
        p("Mọi promise trong code của bạn nên ở đúng một trong ba trạng thái: **được await** (lỗi của nó chảy về bên gọi), **được gộp** (trao cho một combinator được await), hoặc **được tách ra có chủ ý** với một handler rõ ràng. Hãy làm trạng thái thứ ba dễ thấy bằng một helper nhỏ, để người review phân biệt được chủ ý với vô tình:"),
        code("javascript", `
/** Runs a promise in the background. Failures are reported, never unhandled. */
function detach(promise, label) {
    promise.catch((error) => reportNonFatal(label, error));
}

detach(analytics.track("checkout_submitted"), "analytics");
detach(prefetch(\`/orders/\${id}/receipt\`), "receipt-prefetch");`, "detach.js"),
        h3("finally: dọn dẹp chạy trên mọi đường đi"),
        p("Một spinner, một nút bị vô hiệu hóa, một lock, một object URL, một transaction IndexedDB đang mở - mọi thứ bạn dựng lên trước một await đều phải được gỡ bỏ khi thành công **và** khi thất bại. `try/finally` (hoặc `.finally()`) là cấu trúc duy nhất đảm bảo điều đó:"),
        code("javascript", `
async function submitOrder() {
    submitButton.disabled = true;
    spinner.show();
    try {
        const order = await api.createOrder(cart);
        await Promise.all(cart.items.map((item) => api.reserveStock(order.id, item.sku)));
        return order;
    } finally {
        spinner.hide();                 // runs after return, after throw, after an await rejects
        submitButton.disabled = false;
    }
}`, "checkout.js"),
        p("Giờ hãy sửa checkout thật. Các bài kiểm thử đếm mọi lần reject mà runtime báo là unhandled - kể cả những lần bạn xử lý quá muộn - và kiểm tra thời điểm đơn hàng được xác nhận và spinner có dừng hay không."),
        challenge("chal_fix_202", "Đi qua mọi promise mà placeOrder tạo ra và quyết định: được await, được gộp bằng Promise.all, hay được tách ra với một handler gắn ngay trong cùng biểu thức. Giá trị dự phòng cho template được prefetch phải được gắn khi request bắt đầu, không phải khi bạn await nó. Đặt phần dọn dẹp trong finally."),
        h3("Rò rỉ kiểu khác: promise không bao giờ settle"),
        p("Mặt trái của một unhandled rejection là một promise không bao giờ settle - ví dụ chờ một phản hồi WebSocket không bao giờ tới. Nó không sinh ra lỗi nào, nhưng mọi thứ mà các callback của nó tham chiếu vẫn nằm trong bộ nhớ, và `finally` lẽ ra sẽ giải phóng spinner hay lock không bao giờ chạy. Mọi lần chờ một thứ bên ngoài đều cần một lối thoát: một timeout, một `AbortSignal`, hoặc một lần reject rõ ràng khi nguồn đóng lại. Rò rỉ do listener là chủ đề của bài 5.3."),

        h2("5. Một lưới an toàn toàn cục - không phải một chiến lược"),
        p("Dù có kỷ luật, một floating promise vẫn sẽ lọt vào một codebase lớn. Hãy cài một listener lúc ứng dụng khởi động để biến lỗi thành thứ nhìn thấy được và xử lý được:"),
        code("javascript", `
window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason instanceof Error ? event.reason : new Error(String(event.reason));
    errorTracker.capture(reason, { tags: { kind: "unhandled-rejection" } });
});

window.addEventListener("rejectionhandled", (event) => {
    // Handled after all: lower the severity instead of paging anyone.
    errorTracker.addBreadcrumb({ message: "late rejection handler", data: String(event.reason) });
});`, "errorReporting.js"),
        bullets([
            "**Chuẩn hóa reason.** `reject(\"timeout\")` hay `throw { code: 42 }` sinh ra reason không có stack trace; hãy luôn reject với object `Error` để báo cáo chỉ ra đúng chỗ code.",
            "**Đừng phục hồi ở đây.** Listener không biết thao tác nào đã lỗi hay nó để lại trạng thái gì; nó chỉ có thể báo cáo. `event.preventDefault()` chỉ giấu thông báo trên console.",
            "**Đừng lọc một cách mù quáng.** Bỏ mọi \"Failed to fetch\" sẽ giấu luôn các lần giữ hàng thất bại. Hãy sửa tận gốc - floating promise - thay vì tắt tiếng triệu chứng.",
            "**Dùng `reportError(error)`** khi bạn bắt được một lỗi mà bạn không xử lý được nhưng muốn nó được báo cáo giống như một lỗi không được bắt.",
        ]),

        h2("6. Để công cụ tìm floating promise"),
        p("Floating promise dễ viết và khó phát hiện khi review, nên chúng là đối tượng hoàn hảo cho phân tích tĩnh:"),
        bullets([
            "**`@typescript-eslint/no-floating-promises`** đánh dấu mọi promise không được await, không được return, cũng không được xử lý bằng `.catch` / `.then` hai đối số. Nó cần thông tin kiểu, nên cũng dùng được cho JavaScript được kiểm tra bằng `checkJs`.",
            "**`@typescript-eslint/no-misused-promises`** đánh dấu hàm async được truyền vào chỗ mong đợi một callback void (`addEventListener`, `forEach`) và promise bị dùng làm điều kiện (`if (isAllowed())` thiếu `await`).",
            "**`no-async-promise-executor`** (ESLint lõi) cấm `new Promise(async ...)`; `eslint-plugin-promise` thêm `catch-or-return` cho các codebase không có thông tin kiểu.",
            "**Test runner** báo các unhandled rejection xảy ra trong một bài kiểm thử; hãy cho chúng làm hỏng lần chạy thay vì in cảnh báo, để một floating promise làm vỡ CI chứ không phải production (bài 6.1 chỉ cách kiểm thử code async một cách tất định).",
        ]),
        callout("tip", "void là tín hiệu, không phải handler",
            "Khi bật no-floating-promises, `void promise` tắt quy tắc cho một lần fire-and-forget có chủ ý. Nó ghi lại ý định - nhưng vẫn không gắn handler nào. Hãy ưu tiên `detach(promise, label)` hoặc `.catch(...)`, chúng làm được cả hai."),

        h2("7. Checklist"),
        bullets([
            "Mọi promise đều được await, được gộp bằng một combinator được await, hoặc được tách ra với một handler gắn ngay trong cùng biểu thức.",
            "Không có `forEach(async ...)`: dùng `Promise.all(items.map(...))` hoặc một vòng `for...of` với `await`.",
            "Callback có giá trị trả về bị bỏ qua (event listener, timer, observer) là các wrapper đồng bộ tự xử lý lỗi của mình.",
            "Promise được khởi động sớm để giảm độ trễ có handler hoặc giá trị dự phòng ngay khi được tạo, không phải khi được await.",
            "Phần dọn dẹp (spinner, nút bị vô hiệu hóa, lock, object URL) nằm trong `finally`; mọi lần chờ bên ngoài đều có timeout hoặc abort signal.",
            "Một listener `unhandledrejection` toàn cục báo cáo lỗi đã chuẩn hóa; nó không bao giờ phục hồi và không bao giờ tắt tiếng cả một nhóm lỗi.",
            "`no-floating-promises` và `no-misused-promises` chạy trong CI, và unhandled rejection làm hỏng lần chạy kiểm thử.",
        ]),
    ],
});
