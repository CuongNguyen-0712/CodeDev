// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Call stack, task queue & thứ tự thực thi",
    description:
        "Một lần nạp tiền thành công, và modal xác nhận ghi \"New balance: $0.00\". Bạn sẽ học cách call stack, task queue, microtask queue và bước render quyết định cái gì chạy khi nào, vì sao setTimeout(fn, 0) không có nghĩa là \"ngay sau dòng này\", và tự xây một event loop tất định để chứng minh điều đó.",

    scenario: {
        role: "Kỹ sư frontend, ứng dụng web ví điện tử cho người dùng cuối",
        problem:
            "Hai ngày sau khi refactor wallet store, bộ phận hỗ trợ có 1.240 ticket với cùng một ảnh chụp màn hình: modal \"Transaction succeeded\" màu xanh ghi \"New balance: $0.00\". Tiền vẫn ở đó - tải lại trang thấy 250 USD - nhưng 312 người dùng tưởng nạp tiền thất bại và đã trả lần thứ hai, còn bộ phận tài chính đang hoàn 18.400 USD bằng tay. QA không tái hiện được trên staging, nơi lời gọi analytics đi qua mạng và mất khoảng 80 ms.",
    },

    content: [
        h2("1. Sự cố: một modal đọc dữ liệu quá khứ"),
        p("Lần refactor đã chuyển phần render ra khỏi store. Để \"giữ store nhanh\", mọi subscriber giờ render trong một callback bị trì hoãn. Luồng nạp tiền thì không ai đụng tới:"),
        code("javascript", `
// wallet-store.js - after the refactor
export function subscribe(listener) {
    listeners.add((state) => {
        // "Don't block the caller - render right after this."
        setTimeout(() => listener(state), 0);
    });
}

subscribe((state) => {
    balanceEl.textContent = formatMoney(state.balance);
});

// top-up.js - unchanged for a year
async function confirmTopUp(txId) {
    const { newBalance } = await api.confirmTopUp(txId);
    store.set({ balance: newBalance });
    await analytics.track("topup_success");     // production SDK: buffers locally, resolves at once
    showModal(\`Transaction succeeded. New balance: \${balanceEl.textContent}\`);
}`, "wallet.js"),
        p("Đọc từ trên xuống, code trông như \"set số dư, render nó, rồi hiện modal\". Runtime thực thi theo một thứ tự khác, và sự khác biệt đó không ngẫu nhiên: nó tuân theo một thuật toán chính xác, giống nhau trên mọi trình duyệt. Trước khi đọc tiếp, hãy dự đoán code này làm gì."),
        challenge("chal_quiz_101"),

        h2("2. Một thread, một call stack"),
        p("JavaScript của bạn chạy trên một thread, với một **call stack**. Khi một hàm được gọi, một frame được đẩy vào; khi hàm return, frame bị lấy ra. Mọi thứ khác - timer, mạng, input của người dùng - do **host** (trình duyệt hoặc Node.js) xử lý bên ngoài code của bạn. Host không bao giờ ngắt JavaScript đang chạy. Khi một timer hết hạn hoặc một response về tới, host đưa một callback vào hàng đợi, và callback đó chỉ chạy khi stack trống."),
        p("Quy tắc này gọi là **run to completion** (chạy đến khi xong), và nó giải thích bất ngờ đầu tiên: một timer có độ trễ bằng 0 không thể chạy khi code đồng bộ vẫn đang bận."),
        code("javascript", `
const start = performance.now();
setTimeout(() => {
    console.log(\`timer ran after \${Math.round(performance.now() - start)} ms\`);
}, 0);

// 200 ms of synchronous work: the timer expires at once, but has to wait.
while (performance.now() - start < 200) {}
// -> "timer ran after 200 ms" (or a little more)`, "run-to-completion.js"),
        callout("info", "Hàm async bắt đầu chạy đồng bộ",
            "Gọi một hàm async sẽ chạy thân hàm một cách đồng bộ, trên stack của bên gọi, cho tới await đầu tiên. Chỉ phần code sau một await mới bị trì hoãn. Đó là lý do riêng chữ \"async\" không bao giờ biến code chậm thành không chặn - bài 1.2 cho thấy hậu quả."),

        h2("3. Task, microtask và bước render"),
        p("Host giữ callback trong hai loại hàng đợi, và **event loop** là thuật toán làm rỗng chúng. Một vòng của loop trông như sau:"),
        numbered([
            "**Chạy một task.** Lấy task cũ nhất có thể chạy (một callback timer, một handler click, một sự kiện mạng, một message `MessageChannel`) và chạy nó cho tới khi call stack trống.",
            "**Microtask checkpoint.** Chạy mọi microtask trong microtask queue, theo thứ tự FIFO. Microtask được đưa vào hàng đợi trong lúc checkpoint sẽ được thêm vào cuối và chạy trong cùng checkpoint đó. Checkpoint chỉ kết thúc khi hàng đợi trống.",
            "**Có thể render.** Nếu đã đến lúc cho một frame mới (thường mỗi 16,7 ms ở 60 Hz), chạy các callback `requestAnimationFrame`, rồi style, layout và paint.",
            "Quay lại bước 1.",
        ]),
        flow("queues", {
            alt: "Call stack chạy confirmTopUp. store.set xếp một task render và await xếp một microtask showModal. Microtask chạy trước và đọc số dư cũ; task render chạy sau đó và ghi $250.",
            caption: "Microtask luôn chạy trước task kế tiếp. Trong sự cố, showModal là một microtask và render là một task.",
            poster: "event-loop-queues",
            text: {
                title: "Phát lại sự cố nạp tiền",
                "links.tasks-stack": "task kế tiếp",
                "steps.0.caption": "Task mạng đang chạy trên call stack: confirmTopUp đã nhận phản hồi của API.",
                "steps.1.caption": "store.set gọi wrapper của subscriber, wrapper này chỉ xếp một task vào hàng: setTimeout(render, 0).",
                "steps.2.caption": "await analytics.track(...) nhận một promise đã resolve sẵn, nên phần còn lại của hàm được xếp thành một microtask.",
                "steps.3.caption": "Task kết thúc và microtask checkpoint chạy trước task kế tiếp: showModal đọc balanceEl.textContent, vốn vẫn giữ văn bản cũ.",
                "steps.3.effect": "đọc số dư cũ",
                "steps.4.caption": "Chỉ ở một task sau đó render mới ghi $250 vào phần tử số dư đang nằm sau modal.",
                "steps.4.effect": "render ghi $250",
            },
        }),
        h3("Cái gì vào đâu"),
        bullets([
            "**Task (macrotask)**: callback của `setTimeout` / `setInterval`, sự kiện UI (click, keydown, input), callback mạng và I/O, message `MessageChannel` và `postMessage`.",
            "**Microtask**: phản ứng của promise (`then`, `catch`, `finally`), phần tiếp theo của một hàm async sau `await`, `queueMicrotask(fn)` và callback `MutationObserver`.",
            "**Bước render**: callback `requestAnimationFrame`, rồi tính lại style, layout và paint. Thay đổi DOM thực hiện trong một task chỉ hiện ra ở đây.",
        ]),
        p("Vì vậy `setTimeout(fn, 0)` nghĩa là \"chạy `fn` trong một **task nào đó về sau**\": sau task hiện tại, sau mọi microtask mà nó sinh ra, và có thể sau một frame và sau các task khác đang chờ sẵn. Trình duyệt còn kẹp các timer lồng nhau sâu hơn năm cấp ở mức tối thiểu 4 ms. Đó là cách nói \"để sau\", không bao giờ là cách nói \"ngay tiếp theo\"."),
        callout("warning", "Checkpoint không dừng cho tới khi hàng đợi trống",
            "Một microtask luôn đưa thêm một microtask khác vào hàng đợi (ví dụ một chuỗi promise đệ quy không bao giờ await thứ gì thật) sẽ giữ bước 2 chạy mãi. Không task nào chạy, không frame nào được paint, và trang bị treo y như một vòng lặp vô hạn."),

        h2("4. Tái hiện sự cố"),
        p("Một `await` là một phản ứng promise trá hình. Hai hàm sau lên lịch nửa sau của chúng theo cùng một cách, dưới dạng microtask:"),
        code("javascript", `
async function a() {
    await analytics.track("topup_success");
    showModal();
}

function b() {
    return Promise.resolve(analytics.track("topup_success")).then(() => showModal());
}`),
        p("Giờ hãy lần theo `confirmTopUp` sau khi response của API đã về. Phần tiếp theo của nó chạy như một microtask của task mạng:"),
        numbered([
            "`store.set({ balance: 250 })` gọi wrapper của subscriber, wrapper này chỉ **đưa một task vào hàng đợi**: `setTimeout(render, 0)`.",
            "`await analytics.track(...)` nhận một promise đã resolve sẵn và **đưa một microtask vào hàng đợi** cho phần còn lại của hàm.",
            "Microtask hiện tại return. Checkpoint chưa xong - microtask mới chạy ngay lập tức: `showModal` đọc `balanceEl.textContent`, vẫn đang chứa text cũ.",
            "Checkpoint kết thúc, trình duyệt paint modal, và chỉ trong một task về sau `render` mới ghi 250 USD vào phần tử số dư bị che sau modal.",
        ]),
        p("Trên staging, `analytics.track` chờ mạng khoảng 80 ms. Trong lúc chờ đó task render chạy, nên tới khi phần tiếp theo đọc DOM thì DOM đã được cập nhật và modal trông đúng. Ở production, SDK đệm sự kiện và resolve ngay, phần tiếp theo trở thành microtask kế tiếp, và bug xuất hiện với mọi người dùng. Code vốn luôn sai; chỉ có thời điểm che giấu bug là thay đổi."),

        h2("5. Sửa lỗi thứ tự cho đúng nghĩa"),
        p("Cách sửa hấp dẫn là thêm một timer nữa: `setTimeout(showModal, 10)`. Nó chạy được trên laptop của lập trình viên và hỏng trên một chiếc điện thoại đang bận, vì không gì đảm bảo timer nào trong hai timer từ hai nơi gọi khác nhau chạy trước khi có việc khác xen vào. Cách sửa thật là bỏ sự phụ thuộc ngầm vào thứ tự hàng đợi:"),
        bullets([
            "**Suy ra, đừng đọc lại.** Dựng thông báo từ giá trị bạn vừa ghi (`newBalance`), không phải từ `balanceEl.textContent`. DOM là đầu ra, không phải nguồn dữ liệu gốc.",
            "**Chờ sự việc, đừng chờ thời gian.** Nếu code phải chạy sau một lần render, hãy cho hàm render trả về một promise hoặc gọi một callback - rồi `await` nó. Đừng bao giờ ngủ rồi cầu may.",
            "**Gộp bằng microtask, paint bằng rAF.** Nếu bạn muốn gộp nhiều lần cập nhật store thành một lần render, hãy lên lịch lần flush bằng `queueMicrotask` (chạy trước lần paint kế tiếp, nên màn hình không bao giờ hiện trạng thái cập nhật dở) hoặc bằng `requestAnimationFrame` (chạy ngay trước lần paint kế tiếp). `setTimeout(0)` để lọt một frame có dữ liệu cũ.",
        ]),
        code("javascript", `
// wallet-store.js - batched, ordered notifications
let pending = false;

export function set(patch) {
    state = { ...state, ...patch };
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
        pending = false;
        for (const listener of listeners) listener(state); // before the next paint
    });
}

// top-up.js
async function confirmTopUp(txId) {
    const { newBalance } = await api.confirmTopUp(txId);
    store.set({ balance: newBalance });
    showModal(\`Transaction succeeded. New balance: \${formatMoney(newBalance)}\`);
    analytics.track("topup_success").catch(reportError); // fire and forget, never unhandled
}`, "wallet.js"),
        callout("tip", "Node.js có thêm hai hàng đợi",
            "Callback của process.nextTick chạy trước microtask của promise, và callback của setImmediate chạy trong pha check sau I/O, khiến chúng là bản tương đương trong Node của \"một task mới, càng sớm càng tốt\". Quy tắc vẫn vậy: code đồng bộ, rồi mọi microtask, rồi task kế tiếp."),

        h2("6. Tự xây: một event loop tất định"),
        p("Cách tốt nhất để nhớ chắc các quy tắc này là tự cài đặt chúng. Bài tập là một event loop nhỏ với đồng hồ ảo riêng: `setTimeout` và `clearTimeout`, một microtask queue, và `run(main, onError)`. Các bài kiểm thử đưa vào chương trình dưới dạng dữ liệu và so sánh đúng từng dòng log - sự cố ở mục 1 là bài kiểm thử đầu tiên."),
        p("Phần lõi là hai vòng lặp: một vòng trong làm rỗng microtask cho tới khi hàng đợi trống, và một vòng ngoài chọn timer kế tiếp theo thời điểm đến hạn. Hai chi tiết quyết định nó có hành xử như trình duyệt hay không:"),
        bullets([
            "**Thứ tự của các timer bằng nhau.** Hai timer đến hạn cùng một thời điểm chạy theo thứ tự chúng được lên lịch, nên mỗi timer cần một số thứ tự, không chỉ thời điểm đến hạn.",
            "**Cô lập lỗi.** Một exception trong một callback được báo lại (trình duyệt phát `error` / `unhandledrejection`) và loop chạy tiếp. Một callback analytics bị hỏng không được làm dừng phần còn lại của trang.",
        ]),
        code("javascript", `
function checkpoint(onError) {
    // Keep going while there is anything left - microtasks may queue more microtasks.
    // Run each one guarded, so one exception does not end the checkpoint.
}`),
        callout("info", "Bạn sẽ dùng lại mô hình này",
            "Fake timer trong các framework kiểm thử chính là thứ này: một đồng hồ ảo cộng các hàng đợi mà bạn có thể đi qua từng bước. Bài 6.1 dùng chúng để kiểm thử việc thử lại và debounce mà không phải chờ thời gian thật."),
        challenge("chal_coding_js_112", "Gán cho mỗi timer một số thứ tự tăng dần và chọn timer kế tiếp theo (thời điểm đến hạn, số thứ tự). Làm rỗng microtask bằng một vòng while kiểm tra lại độ dài hàng đợi, và bọc mọi callback trong try/catch có gọi onError."),

        h2("7. Checklist"),
        bullets([
            "Code đồng bộ chạy đến khi xong; không gì - không timer, không response, không click - ngắt được nó.",
            "Sau mỗi task, mọi microtask chạy (phản ứng promise, code sau `await`, `queueMicrotask`), rồi trình duyệt có thể render, rồi task kế tiếp chạy.",
            "`setTimeout(fn, 0)` nghĩa là \"một task nào đó về sau\", không bao giờ là \"ngay sau dòng này\"; nó không phải công cụ đồng bộ hóa.",
            "Không code nào đọc lại DOM hoặc state dùng chung mà một task khác được kỳ vọng đã cập nhật; hãy suy ra giá trị từ state bạn đang giữ, hoặc await thao tác tạo ra chúng.",
            "Các lần cập nhật gộp được flush bằng `queueMicrotask` hoặc `requestAnimationFrame`, nên không frame nào hiện trạng thái áp dụng dở.",
            "Chuỗi microtask luôn chạm tới một ranh giới bất đồng bộ thật; một chuỗi microtask vô tận làm treo trang như một vòng lặp vô hạn.",
            "Lời gọi fire-and-forget (analytics, logging) không được await trên đường đi mà người dùng nhìn thấy.",
        ]),
    ],
});
