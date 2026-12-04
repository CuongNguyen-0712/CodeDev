// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Event listener, subscription & rò rỉ bộ nhớ",
    description:
        "Trong một single-page app, không gì được dọn dẹp giúp bạn khi route thay đổi. Bạn sẽ học các listener, interval và subscription WebSocket bị bỏ quên giữ cả một view sống như thế nào, cách dọn dẹp bằng removeEventListener, once và AbortSignal, cách viết effect của framework không rò rỉ, và cách chứng minh một chỗ rò rỉ bằng heap snapshot.",

    scenario: {
        role: "Kỹ sư frontend, ứng dụng chat hỗ trợ khách hàng",
        problem:
            "Nhân viên hỗ trợ để ứng dụng chat mở suốt ca làm và chuyển qua lại giữa các cuộc hội thoại hàng trăm lần. Đến chiều, tab dùng 1,8 GB, gõ phím trễ nửa giây, và mỗi message đến được render nhiều lần - một lần cho mỗi cuộc hội thoại nhân viên đã mở trong ngày. Tải lại toàn trang sẽ khỏi, cho đến chiều hôm sau. Không có gì trong code cố ý \"rò rỉ\": mọi view đều gỡ DOM của nó khi đóng.",
    },

    content: [
        h2("1. Sự cố: những view không bao giờ chết"),
        p("Một website nhiều trang được làm mới hoàn toàn ở mỗi lần chuyển trang: trình duyệt vứt bỏ toàn bộ JavaScript heap. Một single-page app thì không bao giờ. Mọi listener, timer và subscription bạn đăng ký đều sống cho đến khi bạn gỡ nó - hoặc cho đến khi tab đóng. Trong ứng dụng chat, mở một cuộc hội thoại làm việc này:"),
        code("javascript", `
function openConversation(id, root) {
    const listEl = renderConversation(id, root);

    window.addEventListener("resize", () => layoutMessages(listEl));
    socket.addEventListener("message", (event) => {
        const msg = JSON.parse(event.data);
        if (msg.conversationId === id) appendMessage(listEl, msg);
    });
    presence.subscribe(id, (status) => renderPresence(listEl, status));
    const typingTimer = setInterval(() => refreshTyping(listEl), 3000);

    return function close() {
        root.replaceChildren();          // the DOM is gone...
        clearInterval(typingTimer);      // ...one timer is cleared, nothing else
    };
}`, "conversation.js"),
        p("Đóng cuộc hội thoại sẽ gỡ DOM của nó, nhưng `window`, `socket` dùng chung và store `presence` vẫn còn sống, và mỗi thứ giữ một closure tham chiếu tới `listEl`. Những closure đó giữ cả danh sách message trong bộ nhớ - và tiếp tục chạy ở mỗi lần resize và mỗi message của socket."),
        bullets([
            "**Bộ nhớ tăng** theo mỗi lần chuyển trang: mỗi view đã đóng vẫn còn reachable.",
            "**Công việc nhân lên**: 50 listener `message` cũ đều parse và xử lý mọi message đến.",
            "**Bug xuất hiện**: các handler cũ ghi vào những view không còn trên màn hình, hoặc vào state dùng chung.",
        ]),

        h2("2. Vì sao garbage collector không giúp được"),
        p("Garbage collector giải phóng các object không còn **reachable** (với tới được) từ một root (global object, call stack hiện tại, các timer đang hoạt động và các callback đang chờ). Một cây con DOM đã bị gỡ khỏi document nhưng vẫn được JavaScript tham chiếu sẽ trở thành một cây **detached**: vô hình, nhưng reachable, nên được giữ lại."),
        flow("retainers", {
            alt: "window và WebSocket dùng chung giữ các closure listener tham chiếu listEl. Sau khi cuộc hội thoại đóng, view bị detached nhưng vẫn bị giữ, và các handler cũ vẫn tiếp tục chạy. Một lần abort() gỡ mọi listener, nên không còn gì sống lâu trỏ tới view và nó có thể được giải phóng.",
            caption: "Bản thân view không tự rò rỉ. Nó bị giữ lại bởi một chuỗi bắt đầu từ một thứ sống lâu hơn nó.",
            poster: "listener-leak-retainers",
            text: {
                title: "Ai giữ một view đã đóng sống tiếp",
                "steps.0.caption": "Mở một cuộc hội thoại đăng ký các closure trên window và trên socket dùng chung. Cả hai đều tham chiếu listEl, danh sách tin nhắn.",
                "steps.1.caption": "Đóng cuộc hội thoại gỡ DOM của nó, nhưng các closure vẫn tham chiếu listEl: nó bị detached chứ chưa được giải phóng.",
                "steps.1.effect": "detached, vẫn bị giữ",
                "steps.2.caption": "Mỗi lần resize và mỗi message của socket vẫn chạy các closure cũ, nên công việc tăng lên theo từng view đã đóng.",
                "steps.2.effect": "handler cũ vẫn chạy",
                "steps.3.caption": "Với một signal trên mỗi listener, một lần abort() lúc teardown gỡ tất cả. Không còn gì sống lâu trỏ tới view nữa.",
                "steps.3.effect": "có thể được giải phóng",
            },
        }),
        p("Vì vậy một chỗ rò rỉ luôn là một **chuỗi retainer**: object sống lâu -> listener hoặc callback -> closure -> view của bạn. Dọn dẹp nghĩa là cắt mắt xích đầu tiên. Những thứ sống lâu thường giữ tham chiếu trong ứng dụng trình duyệt:"),
        bullets([
            "Listener trên `window` và `document` (`resize`, `scroll`, `keydown`, `visibilitychange`).",
            "Kết nối dùng chung: WebSocket, EventSource, BroadcastChannel, một channel của Pusher hay Firebase.",
            "Store và event bus sống ở cấp module.",
            "Timer: callback của `setInterval` chạy (và còn reachable) cho đến khi bị xóa.",
            "Observer: `ResizeObserver`, `IntersectionObserver` và `MutationObserver` giữ callback của chúng cho đến khi `disconnect()`.",
        ]),

        p("Trước khi đọc tiếp, hãy xem một đoạn dọn dẹp trông có vẻ đúng và dự đoán nó làm gì."),
        challenge("chal_quiz_js_531"),

        h2("3. Gỡ listener đúng cách"),
        p("`removeEventListener(type, listener, options)` gỡ đúng một lần đăng ký: lần đăng ký có cùng **type**, cùng **function object** và cùng **cờ capture**. Nếu bất kỳ điều nào trong ba điều đó khác đi, lời gọi lặng lẽ không làm gì cả."),
        code("javascript", `
// Matches nothing: a new arrow function is not the registered one.
window.addEventListener("resize", () => layoutMessages(listEl));
window.removeEventListener("resize", () => layoutMessages(listEl));

// Matches: keep the reference.
const onResize = () => layoutMessages(listEl);
window.addEventListener("resize", onResize);
window.removeEventListener("resize", onResize);

// Matches nothing: registered for the capture phase, removed for bubbling.
document.addEventListener("keydown", onKeyDown, { capture: true });
document.removeEventListener("keydown", onKeyDown);
document.removeEventListener("keydown", onKeyDown, { capture: true }); // this one works`),
        callout("warning", "Khi gỡ, chỉ capture được tính",
            "passive và once không thuộc về danh tính của một listener; capture thì có. Một listener được thêm với capture: true phải được gỡ với capture: true, nếu không nó vẫn còn được đăng ký."),
        h3("once: listener tự gỡ chính nó"),
        p("Với sự kiện chỉ xảy ra một lần - tương tác đầu tiên của người dùng, một `transitionend`, một `load` - hãy đăng ký với `{ once: true }`. Trình duyệt gỡ listener ngay sau lần gọi đầu tiên. Nó không giúp được khi sự kiện không bao giờ bắn, nên một view có thể đóng trước vẫn cần dọn dẹp."),

        h2("4. AbortSignal: một công tắc cho mọi việc dọn dẹp"),
        p("Tự theo dõi từng tham chiếu handler bằng tay là cách bug len lỏi vào. Vì mọi trình duyệt hiện đại đều hỗ trợ, pattern gọn gàng hơn là truyền một `signal` khi đăng ký và abort một controller lúc dỡ bỏ. Mọi listener được đăng ký với signal đó đều bị gỡ, bất kể cờ capture, và bạn không bao giờ cần đến tham chiếu hàm nữa:"),
        code("javascript", `
function openConversation(id, root) {
    const controller = new AbortController();
    const { signal } = controller;
    const listEl = renderConversation(id, root);

    window.addEventListener("resize", () => layoutMessages(listEl), { signal });
    document.addEventListener("keydown", onShortcut, { capture: true, signal });
    socket.addEventListener("message", onMessage, { signal });

    const unsubscribePresence = presence.subscribe(id, (s) => renderPresence(listEl, s));
    const typingTimer = setInterval(() => refreshTyping(listEl), 3000);
    const resizeObserver = new ResizeObserver(() => layoutMessages(listEl));
    resizeObserver.observe(listEl);

    // Things that do not take a signal are tied to it explicitly.
    signal.addEventListener("abort", () => {
        unsubscribePresence();
        clearInterval(typingTimer);
        resizeObserver.disconnect();
    });

    return () => {
        controller.abort();   // idempotent: a second call does nothing
        root.replaceChildren();
    };
}`, "conversation.js"),
        bullets([
            "**Mỗi instance đã mount một controller.** Một controller ở cấp module bị mọi instance dùng chung: unmount một instance sẽ giết các instance khác, và mọi thứ đăng ký sau lần abort đầu tiên sẽ không bao giờ được thêm vào.",
            "**Cùng một signal có thể hủy fetch.** Truyền nó cho `fetch(url, { signal })` và request cho một cuộc hội thoại đã đóng cũng bị abort - pattern của bài AbortController, giờ sở hữu toàn bộ vòng đời của view.",
            "**Subscription trả về hàm dọn dẹp của riêng nó.** Giữ lại hàm unsubscribe được trả về; gọi `subscribe` sẽ tạo một lần đăng ký mới, nó không cho bạn cách hoàn tác lần đăng ký cũ.",
        ]),
        challenge("chal_fix_js_532", "Có nhiều hơn một chỗ rò rỉ. Với mỗi thứ mountWidget đăng ký, kiểm tra rằng unmount() nhả đúng lần đăng ký đó - cùng tham chiếu, cùng cờ capture - hoặc chuyển sang một AbortController cho mỗi widget."),

        h2("5. Dọn dẹp trong effect của framework"),
        p("Framework cho bạn một chỗ để dỡ bỏ, nhưng không viết nó giúp bạn. Trong React, hàm được trả về từ `useEffect` chạy trước khi effect chạy lại và khi component unmount:"),
        code("javascript", `
useEffect(() => {
    const controller = new AbortController();
    const onMessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.conversationId === conversationId) setMessages((m) => [...m, msg]);
    };
    socket.addEventListener("message", onMessage, { signal: controller.signal });
    const unsubscribe = presence.subscribe(conversationId, setPresence);

    return () => {
        controller.abort();
        unsubscribe();
    };
}, [conversationId]);`, "Conversation.jsx"),
        bullets([
            "**Dependency rất quan trọng.** Khi `conversationId` thay đổi, subscription cũ phải được dỡ bỏ trước khi subscription mới bắt đầu - hàm cleanup làm đúng việc đó. Thiếu cleanup sẽ rò rỉ một subscription cho mỗi lần chuyển cuộc hội thoại.",
            "**Strict Mode giúp bạn.** Trong môi trường phát triển, React cố ý mount, unmount rồi mount lại mọi component thêm một lần. Nếu một handler bắn hai lần trong môi trường phát triển, phần cleanup của bạn chưa đầy đủ.",
            "**Vue và Svelte** có cùng hợp đồng: `onUnmounted` / `onBeforeUnmount` và hàm được trả về từ `onMount` hoặc một `$effect`.",
        ]),

        h2("6. Chứng minh rò rỉ bằng heap snapshot"),
        p("Biểu đồ bộ nhớ chỉ đi lên là một gợi ý; một heap snapshot là bằng chứng. Quy trình trong Chrome DevTools, panel Memory:"),
        numbered([
            "Tải trang, làm hành động một lần (mở và đóng một cuộc hội thoại) để làm nóng cache, rồi chụp **snapshot 1**.",
            "Lặp lại hành động một số lần biết trước, ví dụ 10 lần.",
            "Bấm biểu tượng thùng rác để ép garbage collection, rồi chụp **snapshot 2**.",
            "Chọn snapshot 2, chuyển sang **Comparison** so với snapshot 1 và sắp xếp theo **# Delta**. Các object có số lượng tăng khoảng 10 là những nghi phạm của bạn.",
            "Gõ `Detached` vào bộ lọc class để tìm các cây DOM detached, chọn một cây và đọc panel **Retainers** từ dưới lên: nó cho thấy chuỗi từ một GC root đến node.",
        ]),
        callout("tip", "Đếm listener trực tiếp",
            "Trong Console, getEventListeners(window) liệt kê mọi listener trên một object (một helper chỉ có trong DevTools). Panel Elements có tab Event Listeners cho node đang chọn. Performance monitor hiển thị trực tiếp kích thước JS heap, số node DOM và số listener trong lúc bạn click khắp nơi."),
        challenge("chal_quiz_js_533"),

        h2("7. Checklist"),
        bullets([
            "Mỗi lần mount có một lần dỡ bỏ tương ứng nhả listener, subscription, timer, observer và các request đang bay (in flight).",
            "Listener được gỡ với cùng tham chiếu hàm và cùng cờ capture - hoặc, tốt hơn, được đăng ký với một `AbortSignal` riêng cho mỗi instance.",
            "`once: true` cho sự kiện chỉ xảy ra một lần, nhưng không bao giờ là cách dọn dẹp duy nhất cho những sự kiện có thể không bắn.",
            "Hàm unsubscribe mà store và channel trả về được giữ lại và gọi; việc dỡ bỏ là idempotent.",
            "Effect của framework trả về một hàm cleanup, và effect có dependency dọn dẹp trước khi subscribe lại.",
            "Object sống lâu (window, socket, store, cache cấp module) không bao giờ giữ tham chiếu tới view sau khi dỡ bỏ.",
            "Kiểm tra rò rỉ là một phần của QA: lặp lại một lần chuyển trang 10 lần, so sánh heap snapshot, và tìm cây detached cùng số listener tăng dần.",
        ]),
    ],
});
