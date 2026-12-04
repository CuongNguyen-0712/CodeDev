// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Event loop bị chặn: tìm và chia nhỏ long task",
    description:
        "Một lần audit 500.000 dòng log ngay trong trình duyệt làm treo tab 7 giây: không thanh tiến trình, không nút Cancel, chỉ có hộp thoại \"Page Unresponsive\". Bạn sẽ học một long task chặn những gì, cách tìm ra nó, cách chia nó thành các phần nhỏ thật sự nhường lượt cho trình duyệt, và khi nào nên chuyển việc sang một Web Worker.",

    scenario: {
        role: "Kỹ sư frontend, công cụ nội bộ cho bộ phận tuân thủ",
        problem:
            "Công cụ audit cho phép team tuân thủ thả log API của một ngày (khoảng 500.000 dòng, 60 MB) vào trình duyệt và nhận bản tóm tắt lỗi và request chậm. Trên laptop của lập trình viên, tab treo 7 giây; trên laptop do công ty quản lý của nhóm, con số là 19 giây, Chrome hiện \"Page Unresponsive\", và một nửa người dùng bấm \"Exit page\" rồi mất hết bộ lọc. Thanh tiến trình không bao giờ nhúc nhích và nút Cancel không làm gì cho tới khi audit xong.",
    },

    content: [
        h2("1. Sự cố: thanh tiến trình không bao giờ nhúc nhích"),
        p("Lần audit là một vòng lặp đơn giản. Nhìn qua thì nó có báo tiến độ và có thể hủy:"),
        code("javascript", `
let cancelled = false;
cancelButton.addEventListener("click", () => { cancelled = true; });

runButton.addEventListener("click", () => {
    const lines = fileText.split("\\n");                  // ~500,000 lines
    const summary = { total: lines.length, errors: 0, warnings: 0, slowestMs: 0 };

    for (let i = 0; i < lines.length; i++) {
        if (cancelled) return;
        tally(summary, JSON.parse(lines[i]));             // ~14 µs per line
        progressBar.value = (i + 1) / lines.length;
    }
    renderSummary(summary);
});`, "audit-tool.js"),
        p("Không phần nào hoạt động khi vòng lặp đang chạy. Cờ `cancelled` chỉ có thể được set bởi một handler click, handler click chỉ chạy được khi vòng lặp đã xong, và `progressBar.value` thay đổi 500.000 lần trong bộ nhớ nhưng chỉ được paint một lần, ở cuối. Một đồng nghiệp mở pull request biến handler thành `async` và thêm một `await` sau mỗi 5.000 dòng. Trước khi đọc tiếp, hãy quyết định xem cách đó có giúp được không."),
        challenge("chal_quiz_js_121"),

        h2("2. Một long task chặn những gì"),
        p("Bài 1.1 đã cho thấy trình duyệt chỉ render và phân phát input **giữa các task**. Một handler click chạy 7 giây là một task, và trong 7 giây đó main thread không làm được gì khác:"),
        bullets([
            "**Input**: click, nhấn phím và cuộn được đưa vào hàng đợi như task và phải chờ. Một cú click vào Cancel ở giây thứ 1 sẽ chạy ở giây thứ 7.",
            "**Render**: style, layout và paint diễn ra trong bước render. Các lần ghi DOM trong lúc task chạy chỉ hiện ra sau khi nó xong - thanh tiến trình nhảy thẳng từ 0% lên 100%.",
            "**Timer và callback mạng**: mọi `setTimeout`, response `fetch` và sự kiện `message` cũng phải chờ, nên polling, websocket và tự động lưu đều đứng hình.",
            "**Sự kiên nhẫn của trình duyệt**: sau vài giây không phản hồi input, Chrome đề nghị tắt trang.",
        ]),
        p("Một task dài hơn **50 ms** là một **long task**. Con số này đến từ cảm nhận \"tức thì\" của người dùng: phản hồi trong khoảng 100 ms cho cảm giác ngay lập tức, và nếu task của bạn có thể mất 50 ms vào lúc một input tới, trình duyệt vẫn còn 50 ms kia để xử lý nó và paint."),
        callout("warning", "async và microtask không tạo ra khoảng trống",
            "Đánh dấu một hàm là async, bọc công việc trong một promise hay await một giá trị đã resolve sẵn chỉ lên lịch microtask. Microtask checkpoint chạy hết chúng trước khi trình duyệt tới lượt, nên công việc vẫn là một long task. Chỉ một task mới - một timer, một message, scheduler.yield() - mới cho trình duyệt chen vào."),

        h2("3. Đo trước khi cắt"),
        p("Bắt đầu với panel **Performance** của DevTools: ghi lại tương tác với CPU throttling ở mức 4x (gần với laptop của team tuân thủ hơn) và tìm các task có góc đỏ. Chế độ xem bottom-up cho thấy hàm nào tốn thời gian - ở đây là `JSON.parse` và `tally`."),
        p("Ở production, trình duyệt báo các long task cho một `PerformanceObserver`, nên bạn có thể thấy chúng trên máy của người dùng thật:"),
        code("javascript", `
new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
        // entry.duration in ms; "long-animation-frame" entries also list the scripts involved
        monitoring.track("long_frame", {
            duration: Math.round(entry.duration),
            scripts: entry.scripts?.map((s) => s.sourceURL + ":" + s.sourceFunctionName),
        });
    }
}).observe({ type: "long-animation-frame", buffered: true });   // or type: "longtask"`, "long-task-monitor.js"),
        p("Sau đó đo chi phí của một đơn vị công việc, vì nó quyết định kích thước mỗi phần. Bấm giờ một mẫu các dòng bằng `performance.now()`: với khoảng 14 µs mỗi dòng trên laptop nhanh và 40 µs trên máy chậm, một phần **1.000 dòng** mất 14-40 ms - dưới ngưỡng 50 ms trên cả hai. 500.000 dòng trở thành 500 task."),
        callout("tip", "Profile máy chậm, không phải máy của bạn",
            "Một vòng lặp mất 30 ms trên laptop của lập trình viên sẽ mất 100 ms trên điện thoại giá rẻ hoặc một laptop đầy agent bảo mật endpoint. Hãy chọn kích thước phần theo thiết bị chậm nhất mà bạn hỗ trợ, hoặc dùng một ngân sách thời gian thay cho số lượng cố định - bài 5.2 xây đúng thứ đó."),

        h2("4. Chia vòng lặp thành nhiều phần"),
        p("Cách sửa giữ nguyên công việc nhưng chủ động kết thúc task sau mỗi phần, để input và render có thể chạy xen giữa. Ba việc phải diễn ra ở mỗi ranh giới giữa các phần:"),
        numbered([
            "**Công bố tiến độ** - cập nhật thanh tiến trình sau mỗi phần, để bước render kế tiếp paint nó.",
            "**Nhường lượt bằng một ranh giới task thật** - await một promise resolve trong một task về sau. `scheduler.yield()` làm việc này và giữ phần tiếp theo của bạn gần đầu hàng đợi; `setTimeout(resolve, 0)` chạy được ở mọi nơi.",
            "**Thôi nhường khi công việc đã xong** - sau phần cuối cùng, trả kết quả ngay thay vì chờ sau các task khác thêm một lần nữa.",
        ]),
        code("javascript", `
export function yieldToMain() {
    if (globalThis.scheduler?.yield) return scheduler.yield();
    return new Promise((resolve) => setTimeout(resolve, 0));
}

async function runAudit(lines, chunkSize = 1000) {
    const summary = { total: lines.length, errors: 0, warnings: 0, slowestMs: 0 };
    for (let start = 0; start < lines.length; start += chunkSize) {
        const end = Math.min(start + chunkSize, lines.length);
        for (let i = start; i < end; i++) tally(summary, JSON.parse(lines[i]));
        progressBar.value = end / lines.length;
        // ...yield here, unless this was the last chunk
    }
    return summary;
}`, "audit-tool.js"),
        image("long-task-three-ways", {
            alt: "Ba dòng thời gian trong 8 giây. Một vòng lặp: một long task duy nhất dài 7 giây, một cú click Cancel phải chờ 6 giây. Chia phần và nhường lượt: hai mươi task ngắn với các lần paint xen giữa, cú click được xử lý trong vòng một phần. Web Worker: main thread vẫn rảnh với các lần paint đều đặn trong khi một worker thread làm 7 giây công việc.",
            caption: "Chia phần không làm audit nhanh hơn - nó tốn thêm vài phần trăm - nhưng nó tạo ra khoảng trống cho input và frame. Một worker đưa hẳn công việc ra khỏi main thread.",
        }),
        flow("click-wait", {
            alt: "Một dòng thời gian 8 giây với ba làn. Một cú click Cancel đến ở giây thứ 1. Ở làn một vòng lặp, long task 7 giây khiến cú click chỉ chạy ở giây thứ 7. Ở làn chunks, cú click chạy trong một khoảng trống ở giây thứ 1 và audit kết thúc muộn hơn một chút.",
            caption: "Cùng một cú click ở giây thứ 1: với một vòng lặp nó chờ 6 giây, với chunks nó chạy ngay.",
            text: {
                "title": "Một cú click trong lúc audit 7 giây",
                "lanes.click": "click",
                "lanes.loop": "một vòng lặp",
                "lanes.chunks": "chunks",
                "events.0.label": "Cancel",
                "events.1.label": "click chạy",
                "events.2.label": "click chạy",
                "spans.0.label": "long task",
                "spans.1.label": "chunks",
                "steps.0.caption": "Ở giây thứ 1, người dùng bấm Cancel. Audit chia phần nhường lượt giữa các chunk 14-40 ms, nên cú click chạy ngay.",
                "steps.1.caption": "Vòng lặp đơn là một task dài 7 giây: cú click phải chờ trong hàng đợi đến khi task kết thúc ở giây thứ 7.",
                "steps.2.caption": "Audit chia chunk kết thúc muộn hơn một chút, vì mỗi lần nhường lượt tốn thêm vài phần trăm. Chia chunk không làm audit nhanh hơn, nó tạo chỗ cho cú click.",
            },
        }),
        p("Lần thử chia phần đầu tiên của team được đưa lên kèm hai bug mà team tuân thủ phát hiện chỉ trong một ngày. Chúng là bài tập của bạn: harness đóng vai trình duyệt, gõ vào trang trong khi audit đang chạy, và kiểm tra rằng mọi lần gõ phím đều được xử lý giữa các phần."),
        challenge("chal_fix_102", "Một microtask không phải ranh giới task: hãy dùng yieldToMain được inject vào. Sau đó kiểm tra điều gì xảy ra với tiến độ khi số mục không phải bội số của chunkSize, và hàm có chờ thêm một lần sau phần cuối cùng hay không."),

        h2("5. Hủy tại các điểm nhường lượt"),
        p("Khi vòng lặp đã nhường lượt, cú click Cancel cuối cùng cũng được chạy - nhưng vòng lặp phải xem kết quả. Hãy kiểm tra việc hủy ngay sau mỗi lần nhường: đó là nơi duy nhất mà một thứ gì đó có thể đã thay đổi. Cùng phép kiểm tra đó bảo vệ khỏi lần chạy thứ hai: nếu người dùng thả một file mới khi lần audit cũ vẫn đang chạy, lần cũ phải dừng thay vì ghi bản tóm tắt của nó đè lên bản mới."),
        code("javascript", `
let currentRun = 0;

async function startAudit(lines) {
    const run = ++currentRun;                 // a newer run makes this one stale
    const summary = await runAudit(lines, {
        // the chunk loop calls this right after every yield and returns null if it says stop
        shouldStop: () => run !== currentRun,
    });
    if (summary) renderSummary(summary);
}

cancelButton.addEventListener("click", () => {
    currentRun++;                             // the running audit stops at its next yield
    progressBar.value = 0;
});`, "audit-tool.js"),
        callout("info", "Một cách chuẩn để nói \"dừng lại\"",
            "Một bộ đếm lần chạy dùng được bên trong một module. Để hủy xuyên qua các API - vòng lặp, một fetch, một timer - nền tảng có AbortController và AbortSignal. Bài 1.3 xây một hàm sleep hủy được dựa trên chúng, và cùng một signal có thể dừng vòng lặp này tại các điểm nhường lượt."),

        h2("6. Hoặc chuyển công việc ra khỏi main thread"),
        p("Chia phần giữ công việc trên main thread, dùng chung với input và render. Khi công việc là tính toán thuần - parse, tổng hợp, sắp xếp, hash - và không đụng tới DOM, một **Web Worker** chạy nó trên một thread riêng, và main thread hoàn toàn rảnh:"),
        code("javascript", `
// audit-worker.js
self.onmessage = async ({ data: file }) => {
    const lines = (await file.text()).split("\\n");
    const summary = { total: lines.length, errors: 0, warnings: 0, slowestMs: 0 };
    for (let i = 0; i < lines.length; i++) {
        tally(summary, JSON.parse(lines[i]));
        if (i % 10000 === 0) self.postMessage({ type: "progress", value: i / lines.length });
    }
    self.postMessage({ type: "done", summary });
};

// audit-tool.js
const worker = new Worker(new URL("./audit-worker.js", import.meta.url), { type: "module" });
worker.onmessage = ({ data }) => {
    if (data.type === "progress") progressBar.value = data.value;
    else renderSummary(data.summary);
};
runButton.addEventListener("click", () => worker.postMessage(fileInput.files[0]));
cancelButton.addEventListener("click", () => worker.terminate());   // stops it mid-loop`, "audit-worker.js"),
        bullets([
            "**Gửi input với chi phí thấp.** Gửi 500.000 object đã parse tốn một lần structured clone mà bản thân nó có thể là một long task. Hãy gửi `File` (rẻ) hoặc một `ArrayBuffer` transferable, và gửi về bản tóm tắt nhỏ.",
            "**Worker không có DOM.** Mọi thứ phải đọc hoặc ghi trang vẫn ở trên main thread - hãy chia phần cho đoạn đó.",
            "**Hủy rất dễ.** `worker.terminate()` dừng thread ngay lập tức, kể cả khi đang giữa một vòng lặp đồng bộ.",
        ]),
        callout("success", "Chọn giữa hai cách",
            "Tính toán thuần trên dữ liệu lớn: dùng worker. Công việc cần DOM hoặc state dùng chung của trang (dựng các hàng, đo layout, cập nhật một store lớn): chia phần với các lần nhường lượt thật. Nhiều công cụ production làm cả hai - parse trong worker, render kết quả theo từng phần."),

        h2("7. Checklist"),
        bullets([
            "Không task nào bắt đầu từ input của người dùng chạy lâu hơn khoảng 50 ms trên thiết bị chậm nhất được hỗ trợ.",
            "Long task được tìm bằng panel Performance và được theo dõi ở production bằng một observer long-task hoặc long-animation-frame.",
            "Vòng lặp chia phần nhường lượt bằng một ranh giới task thật (`scheduler.yield()`, `setTimeout`, `MessageChannel`), không bao giờ bằng `await Promise.resolve()` hay `queueMicrotask`.",
            "Tiến độ được công bố sau mỗi phần, kể cả phần cuối nhỏ hơn, và vòng lặp không nhường lượt thêm lần nào sau phần cuối cùng.",
            "Mỗi điểm nhường lượt kiểm tra việc hủy và kiểm tra có lần chạy mới hơn hay không, để công việc cũ dừng lại thay vì ghi đè kết quả mới.",
            "Tính toán thuần trên input lớn chạy trong một Web Worker, với input rẻ để chuyển và output nhỏ.",
        ]),
    ],
});
