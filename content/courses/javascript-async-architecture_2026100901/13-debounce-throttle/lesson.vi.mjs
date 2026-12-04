// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Debounce, throttle & điều tiết input của người dùng",
    description:
        "Sự kiện input, scroll và resize bắn hàng trăm lần mỗi giây, và các handler chạy ở từng sự kiện một sẽ dội vào API và làm trang khựng lại. Bạn sẽ học khi nào debounce, khi nào throttle, chuyện gì xảy ra với giá trị cuối cùng, và xây một debounce đủ chuẩn production với leading, trailing, maxWait, cancel và flush.",

    scenario: {
        role: "Kỹ sư frontend, dashboard dành cho người bán của một nền tảng thương mại điện tử",
        problem:
            "Sau khi trình soạn thảo sản phẩm mới được đưa lên, team API đã gọi người trực frontend: lưu lượng PUT /products/:id tăng gấp 40 lần. Ô mô tả tự động lưu ở mỗi sự kiện input, nên một người bán gõ một đoạn văn gửi khoảng 300 request, và một số request về không theo thứ tự, ghi đè văn bản mới bằng văn bản cũ. Trên cùng trang đó, header sticky tính lại layout ở mỗi sự kiện scroll và trang bị giật trên các laptop tầm trung. Và hai lần trong tuần này, một khách hàng bấm đúp \"Place order\" trên cửa hàng và nhận về hai đơn hàng.",
    },

    content: [
        h2("1. Sự cố: handler chạy hàng trăm lần"),
        p("Trình duyệt giao input của người dùng theo tốc độ phần cứng tạo ra nó. Một người gõ nhanh tạo 8-12 sự kiện `input` mỗi giây, cuộn bằng trackpad tạo một sự kiện `scroll` cho mỗi frame (60-120 mỗi giây), và kéo mép cửa sổ bắn `resize` liên tục. Không điều nào trong số này là vấn đề cho đến khi handler làm một việc tốn kém: một request mạng, một lần đọc layout, một lần render lại danh sách lớn."),
        p("Tính năng tự động lưu trong trình soạn thảo sản phẩm trông vô hại:"),
        code("javascript", `
const editor = document.querySelector("#description");

editor.addEventListener("input", () => {
    // One PUT per keystroke - about 300 per paragraph.
    api.put(\`/products/\${productId}\`, { description: editor.value });
});

window.addEventListener("scroll", () => {
    // Forces layout on every scroll event, many times per frame on some devices.
    header.classList.toggle("compact", window.scrollY > header.offsetHeight);
});`, "product-editor.js"),
        p("Có ba vấn đề riêng biệt ẩn ở đây, và mỗi vấn đề cần một công cụ khác nhau:"),
        bullets([
            "**Quá nhiều lời gọi cho một giá trị chỉ quan trọng ở cuối** (tự động lưu, typeahead, validate): chờ đến khi input lắng xuống - **debounce**.",
            "**Quá nhiều lời gọi cho một giá trị quan trọng liên tục** (vị trí scroll, kéo, resize, tiến trình): chạy với tốc độ đều đặn, có giới hạn - **throttle**.",
            "**Vô tình lặp lại một hành động chỉ làm một lần** (bấm đúp nút submit): chạy lần đầu và nuốt các tiếng vọng - một **leading-edge debounce**, có server idempotent đứng sau.",
        ]),
        callout("info", "Điều tiết tốc độ không phải là hủy",
            "Debounce và throttle quyết định handler của bạn bắt đầu bao nhiêu lần. Chúng không làm gì với các request đã đang bay (in flight). Hãy ghi nhớ sự phân biệt đó - mục 5 sẽ quay lại điều này."),

        h2("2. Debounce và throttle trên cùng một dòng thời gian"),
        p("Một **debounce** gom các lời gọi thành từng đợt. Một đợt bắt đầu với lời gọi đầu tiên và kết thúc khi `wait` mili giây trôi qua mà không có lời gọi nào khác. Một **throttle** đảm bảo handler chạy nhiều nhất một lần mỗi khoảng, bất kể dòng sự kiện kéo dài bao lâu."),
        image("debounce-throttle-timeline", {
            alt: "Dòng thời gian với một đợt sự kiện input ngắn và một đợt dài, cùng các lần gọi được tạo ra bởi trailing debounce, leading debounce, debounce có maxWait, và throttle.",
            caption: "Trailing debounce im lặng suốt cả đợt dài. maxWait giới hạn khoảng im lặng đó; throttle chạy theo một nhịp cố định.",
        }),
        flow("edges", {
            alt: "Một dòng thời gian 11 giây với cùng một chuỗi input và ba debounce có wait 1000 ms: trailing, leading, và một cái có maxWait 5 giây. Ở loạt ngắn, trailing và maxWait lưu một lần sau loạt còn leading lưu ở phím đầu tiên. Ở loạt dài, trailing im lặng, leading lưu một lần ở đầu loạt, và maxWait ép lưu ở 9000 ms.",
            caption: "Leading lưu ở đầu loạt; maxWait ép lưu giữa một loạt không bao giờ ngừng.",
            text: {
                "title": "Leading edge và maxWait",
                "events.12.label": "lưu",
                "events.13.label": "lưu",
                "events.14.label": "lưu",
                "events.15.label": "lưu",
                "events.16.label": "lưu",
                "events.17.label": "lưu",
                "events.18.label": "lưu",
                "spans.0.label": "bị bỏ qua",
                "spans.1.label": "bị bỏ qua",
                "steps.0.caption": "Một loạt ngắn ba phím, wait 1000 ms. Trailing lưu một lần, 1000 ms sau phím cuối. Leading lưu ở phím đầu tiên và bỏ qua phần còn lại của loạt.",
                "steps.1.caption": "Một loạt dài: cứ 700 ms một phím, không bao giờ có quãng nghỉ 1000 ms. Trailing im lặng. Leading đã lưu một lần ở 4000 ms. maxWait ép lưu với văn bản mới nhất ở 9000 ms, 5 giây sau khi loạt bắt đầu.",
                "steps.2.caption": "Loạt kết thúc ở 9600 ms. Trailing và maxWait đều lưu văn bản cuối cùng 1000 ms sau, ở 10600 ms; leading im lặng đến lúc đó.",
            },
        }),
        h3("Leading edge và trailing edge"),
        bullets([
            "**Trailing** (mặc định): chạy một lần, sau khi đợt kết thúc, với các đối số **mới nhất**. Đúng cho tự động lưu và tìm kiếm: bạn muốn văn bản cuối cùng, không phải chữ cái đầu tiên.",
            "**Leading**: chạy ngay ở lời gọi đầu tiên, rồi bỏ qua các lời gọi cho đến khi đợt kết thúc. Đúng cho chốt chặn cú click: người dùng nhận phản hồi tức thì và các tiếng vọng bị bỏ.",
            "**Cả hai**: chạy ở lời gọi đầu tiên và một lần nữa ở cuối đợt - nhưng chỉ khi có thêm lời gọi. Một cú click đơn không được chạy hai lần.",
        ]),
        h3("maxWait: đợt không bao giờ kết thúc"),
        p("Trailing debounce có một kiểu hỏng khó chịu: nếu đợt không bao giờ kết thúc, handler không bao giờ chạy. Một người bán dán và sửa suốt mười phút mà không ngừng 1 giây sẽ mất sạch nếu có crash. `maxWait` đặt trần cho điều đó: hễ `maxWait` mili giây đã trôi qua kể từ khi đợt bắt đầu (hoặc kể từ lần gọi gần nhất), hãy chạy với các đối số mới nhất dù người dùng vẫn đang gõ."),
        p("Điều này cũng cho thấy hai công cụ là một ý tưởng: throttle là một debounce với `leading: true` và `maxWait` bằng `wait`. Đó chính xác là cách lodash cài đặt `throttle`."),
        challenge("chal_quiz_js_511"),

        h2("3. Chuyện gì xảy ra với giá trị cuối cùng"),
        p("Phần lớn bug debounce không nằm ở thời gian - chúng nằm ở giá trị bị mất. Ba quy tắc giữ dữ liệu an toàn:"),
        numbered([
            "**Gọi với các đối số mới nhất.** Ghi nhớ đối số của mọi lời gọi và ghi đè chúng; một lần gọi trailing dùng đối số của lời gọi đầu tiên sẽ lưu `\"h\"` thay vì `\"hello\"`.",
            "**Đọc state hiện tại lúc gọi, hoặc truyền nó vào.** Một `save()` đã debounce đọc `editor.value` khi nó chạy thì ổn; một hàm closure giữ giá trị bắt được ở lần gõ phím đầu tiên thì không.",
            "**Quyết định việc rời đi nghĩa là gì.** Khi người dùng chuyển trang, đóng modal hoặc component unmount, có thể còn một lần gọi trailing đang chờ. Hoặc **flush** nó (tự động lưu: lưu ngay), hoặc **cancel** nó (typeahead: không ai còn muốn những kết quả đó nữa). Đừng bao giờ chỉ lặng lẽ bỏ nó đi.",
        ]),
        code("javascript", `
const saveDescription = debounce(
    (text) => api.put(\`/products/\${productId}\`, { description: text }),
    1000,
    { maxWait: 5000 },
);

editor.addEventListener("input", () => saveDescription(editor.value));

// Leaving the editor: the last keystrokes must not be lost.
editor.addEventListener("blur", () => saveDescription.flush());
window.addEventListener("pagehide", () => saveDescription.flush());

// Discarding the draft: whatever is pending must never reach the server.
discardButton.addEventListener("click", () => saveDescription.cancel());`, "product-editor.js"),
        callout("warning", "flush() khi pagehide chỉ là cố gắng hết mức",
            "Một fetch thông thường được khởi động trong lúc trang đang unload có thể bị bỏ. Với lần lưu cuối cùng, hãy truyền keepalive: true cho fetch (hoặc dùng navigator.sendBeacon) và giữ payload nhỏ - các request keepalive dùng chung một ngân sách khoảng 64 KB."),

        h2("4. Tự xây: một debounce bạn có thể tin cậy"),
        p("Debounce của thư viện vẫn ổn trong production, nhưng các tùy chọn tương tác với nhau theo những cách tinh vi, và bạn chỉ chọn đúng được nếu biết mỗi tùy chọn làm gì với dòng thời gian. State cốt lõi khá nhỏ:"),
        bullets([
            "**timer id** - khác null khi một đợt đang diễn ra. Một lời gọi khi không có timer nào đang chạy sẽ bắt đầu một đợt mới.",
            "**pending arguments** - lời gọi mới nhất chưa được thực thi. Các lần gọi leading tiêu thụ chúng; các lần gọi trailing và maxWait dùng bất cứ thứ gì đang có.",
            "**last call time** - đợt kết thúc tại `lastCallTime + wait`.",
            "**anchor time** - lúc đợt bắt đầu hoặc lần gọi gần nhất; `maxWait` được đo từ đây.",
        ]),
        p("Ở mỗi lời gọi bạn đẩy hạn chót lùi lại; khi timer chạy, bạn kiểm tra mình đã chạm hạn chót nào. Đây là bộ khung của quyết định đó - bản đầy đủ, với cancel và flush, là bài tập của bạn:"),
        code("javascript", `
function onTimer() {
    const time = timers.now();
    if (time >= lastCallTime + waitMs) {
        // The user paused: the burst is over.
        // trailing enabled and something pending? -> invoke with the latest args
    } else {
        // We got here because maxWait ran out mid-burst.
        // invoke the pending args (if any) and schedule the next deadline
    }
}`),
        callout("tip", "Inject đồng hồ",
            "Bài tập truyền một object timers có setTimeout, clearTimeout và now vào debounce. Trong ứng dụng, bạn bọc setTimeout/clearTimeout thật và performance.now(); trong bài kiểm thử, bạn truyền một đồng hồ giả và phát lại cả một phút gõ phím trong vài micro giây - cùng mẹo mà harness dùng."),
        challenge("chal_coding_js_512", "Chỉ dùng các timer được inject. Ghi đè pending arguments ở mọi lời gọi, và xóa chúng mỗi khi chúng được thực thi, để một lời gọi đơn với leading và trailing chỉ chạy một lần. cancel() phải xóa cả timer lẫn pending arguments."),

        h2("5. Throttle sự kiện scroll, và kết hợp với việc hủy"),
        h3("Throttle cập nhật giao diện theo frame"),
        p("Với UI chạy theo scroll và theo thao tác kéo, khoảng tự nhiên là frame hiển thị. Thay vì throttle theo thời gian, hãy gộp các sự kiện và làm việc một lần mỗi animation frame - và đọc giá trị layout trong frame đó, không phải trong event handler:"),
        code("javascript", `
let scheduled = false;

window.addEventListener("scroll", () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
        scheduled = false;
        header.classList.toggle("compact", window.scrollY > 64);
    });
}, { passive: true });`, "sticky-header.js"),
        p("`passive: true` báo cho trình duyệt rằng handler sẽ không bao giờ gọi `preventDefault()`, nên việc cuộn có thể bắt đầu mà không chờ JavaScript của bạn. Với những câu hỏi như \"phần tử này có đang hiển thị không?\", hãy bỏ hẳn scroll handler và dùng `IntersectionObserver`; với thay đổi kích thước, dùng `ResizeObserver`, vốn đã gom lại thành một lần mỗi frame."),
        h3("Debounce quyết định khi nào bắt đầu; AbortController quyết định giữ lại gì"),
        p("Một typeahead đã debounce gửi ít request hơn nhiều, nhưng hai request vẫn có thể chồng lấn: người dùng dừng ở \"lap\", gõ \"top\", rồi dừng lần nữa. Các response có thể về theo bất kỳ thứ tự nào. Cách sửa là pattern latest-request-wins từ bài AbortController, đặt bên dưới debounce:"),
        code("javascript", `
let inflight = null;

const runSearch = debounce(async (query) => {
    inflight?.abort();
    const controller = new AbortController();
    inflight = controller;
    try {
        const res = await fetch(\`/api/search?q=\${encodeURIComponent(query)}\`, { signal: controller.signal });
        renderResults(await res.json());
    } catch (err) {
        if (err.name !== "AbortError") showError(err);
    }
}, 250);

input.addEventListener("input", () => runSearch(input.value));`, "typeahead.js"),
        challenge("chal_quiz_js_513"),
        callout("success", "Quy tắc kinh nghiệm",
            "Hãy debounce quyết định bắt đầu công việc, throttle công việc bám theo một giá trị liên tục, và hủy công việc mà kết quả không còn ai cần nữa. Hầu hết input handler trong production cần hai trong ba điều này."),

        h2("6. Chọn con số"),
        bullets([
            "**Typeahead**: 150-300 ms trailing. Chờ ngắn hơn cho cảm giác nhanh nhạy hơn nhưng gửi nhiều request hơn; trên khoảng 400 ms người dùng sẽ nhận ra độ trễ.",
            "**Tự động lưu**: 800-2000 ms trailing với `maxWait` 5-10 s, cộng `flush()` khi blur và khi ẩn trang.",
            "**Thông báo validate**: khoảng 500 ms trailing để ô nhập không la lên \"invalid email\" ngay sau ký tự đầu tiên - nhưng validate ngay khi blur.",
            "**Scroll, kéo, di chuyển con trỏ**: một lần mỗi animation frame (requestAnimationFrame), không bao giờ dùng timer cố định 16 ms.",
            "**Layout chạy theo resize**: `ResizeObserver`, hoặc trailing debounce 100-200 ms cho các phép tính lại tốn kém như vẽ lại biểu đồ.",
            "**Nút submit**: chỉ leading, vài trăm mili giây - và một idempotency key trên request, vì mạng vẫn có thể nhân đôi nó.",
        ]),

        h2("7. Checklist"),
        bullets([
            "Phân loại mỗi handler nóng: giá trị ở cuối (debounce), giá trị liên tục (throttle / frame), hành động chỉ làm một lần (chốt chặn leading).",
            "Các lần gọi trailing dùng đối số mới nhất; leading + trailing không bao giờ chạy một lời gọi đơn hai lần.",
            "Các đợt dài được giới hạn bằng `maxWait` ở bất cứ đâu mà mất dữ liệu tệ hơn một lời gọi thừa.",
            "Mọi hàm đã debounce có lời gọi đang chờ đều được flush hoặc cancel khi unmount, chuyển trang hoặc ẩn trang.",
            "Debounce được kết hợp với abort-hoặc-bỏ-qua cho các request có response có thể chồng lấn.",
            "Handler scroll và con trỏ là passive và làm việc một lần mỗi frame; observer thay cho việc polling layout.",
            "Timer và đồng hồ inject được để hành vi có thể được kiểm thử một cách tất định.",
        ]),
    ],
});
