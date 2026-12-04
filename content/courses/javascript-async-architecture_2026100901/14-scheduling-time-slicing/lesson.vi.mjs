// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Lập lịch công việc: độ ưu tiên & time slicing",
    description:
        "Một cú click bộ lọc chạy liền một mạch 400 ms JavaScript khiến cả trang có cảm giác hỏng. Bạn sẽ học long task làm hại INP thế nào, cách nhường main thread bằng scheduler.yield, setTimeout và MessageChannel, khi nào dùng requestAnimationFrame hay requestIdleCallback, và xây một scheduler theo độ ưu tiên chia công việc thành lát cắt theo hạn chót.",

    scenario: {
        role: "Kỹ sư frontend, team dashboard analytics",
        problem:
            "Real-user monitoring gắn cờ trang Reports: Interaction to Next Paint là 640 ms ở p75, và người dùng trên laptop tầm trung nói nút \"Apply filter\" \"không làm gì trong một giây\". Click handler lọc 20.000 hàng, dựng lại bảng pivot và render lại các biểu đồ trong một lần chạy đồng bộ. Trong lúc nó chạy, spinner không bao giờ hiện ra, các phím gõ vào ô tìm kiếm bị bỏ và một lần prefetch dữ liệu tháng sau ở chế độ nền tranh giành cùng một thread.",
    },

    content: [
        h2("1. Sự cố: một cú click, một long task"),
        p("Mọi thứ trang của bạn làm bằng JavaScript đều chạy trên main thread, và main thread cũng là nơi trình duyệt xử lý input, chạy style và layout, và paint. Trình duyệt chỉ có thể làm những việc đó giữa các task. Handler bộ lọc là một task:"),
        code("javascript", `
applyButton.addEventListener("click", () => {
    spinner.hidden = false;
    const rows = filterRows(allRows, criteria); // ~250 ms
    const pivot = buildPivot(rows);             // ~100 ms
    renderTable(pivot);                         // ~50 ms
    spinner.hidden = true;
});`, "reports-page.js"),
        p("Trong 400 ms tiếp theo, trình duyệt không thể chạy các handler `keydown` của ô tìm kiếm hay bất cứ thứ gì khác đang xếp hàng sau task này. Với người dùng, trang bị đơ."),
        bullets([
            "Một **long task** là bất kỳ task nào dài hơn **50 ms**. DevTools đánh dấu chúng bằng góc đỏ trong panel Performance, và Long Animation Frames API báo cáo chúng trong production.",
            "**Interaction to Next Paint (INP)** đo thời gian từ một tương tác (click, chạm, nhấn phím) đến khi frame kế tiếp được paint, cho tương tác gần như tệ nhất của một lượt truy cập. Dưới **200 ms** là tốt, trên **500 ms** là kém.",
            "INP là tổng của input delay (main thread đang bận khi cú click đến), thời gian xử lý (các handler của bạn) và presentation delay (style, layout, paint). Long task thổi phồng cả ba.",
        ]),
        callout("info", "Bài này xây tiếp trên kiến thức cơ bản về event loop",
            "Bạn đã chia một vòng lặp dài thành các phần trong bài event loop. Ở đây trọng tâm là lập lịch trong production: đo ngân sách, chọn cách nhường lượt, và quyết định công việc nào đi trước."),

        h2("2. Nhường lượt cho main thread"),
        p("**Nhường lượt** (yield) nghĩa là chủ động kết thúc task hiện tại và tiếp tục trong một task mới, để input và việc render có thể chạy ở khoảng trống. Có ba cách lập lịch phần tiếp theo, và chúng hành xử khác nhau:"),
        bullets([
            "**`scheduler.yield()`** - trả về một promise resolve trong một task mới. Phần tiếp theo được **ưu tiên**: nó chạy trước các task khác đang xếp hàng có cùng độ ưu tiên, nên công việc của bạn không bị đẩy ra sau mọi script khác trên trang. Có trong các trình duyệt dựa trên Chromium; hãy feature-detect nó.",
            "**`setTimeout(resolve, 0)`** - chạy ở mọi nơi, nhưng phần tiếp theo đi xuống cuối hàng đợi, và sau năm timer lồng nhau, trình duyệt kẹp độ trễ ở mức tối thiểu 4 ms. Nhường lượt 200 lần có thể tốn gần một giây chỉ để chờ.",
            "**`MessageChannel`** - `port.postMessage()` xếp hàng một task mà không bị kẹp 4 ms. Scheduler của React dùng cách này đúng vì lý do đó.",
        ]),
        code("javascript", `
const channel = new MessageChannel();
const pending = [];
channel.port1.onmessage = () => pending.shift()?.();

export function yieldToMain() {
    if (globalThis.scheduler?.yield) return scheduler.yield();
    return new Promise((resolve) => {
        pending.push(resolve);
        channel.port2.postMessage(null);
    });
}`, "yield-to-main.js"),
        callout("warning", "Microtask không nhường lượt",
            "await Promise.resolve() hay queueMicrotask() trả quyền điều khiển cho microtask queue, không phải cho trình duyệt. Việc render và input phải chờ đến khi microtask queue rỗng, nên một vòng lặp await một promise đã resolve giữa các phần tử vẫn là một long task."),
        h3("Chia lát cắt theo hạn chót, không theo số phần tử"),
        p("Nhường lượt sau mỗi phần tử thì phản hồi tốt nhưng chậm: mỗi lần nhường tốn một lần chuyển task, và các phần tử có chi phí rất khác nhau. Nhường sau mỗi N phần tử thì mong manh: 100 hàng nhẹ mất 2 ms, 100 hàng có biểu đồ mất 300 ms. Cách vững chắc là một **ngân sách thời gian**: chạy các phần tử cho đến khi lát cắt đã dùng hết ngân sách, rồi nhường lượt và bắt đầu một lát cắt mới."),
        image("time-slicing-main-thread", {
            alt: "Hai dòng thời gian của main thread. Trước: một long task 400 ms làm click handler và paint bị trễ khoảng 365 ms. Sau: cùng công việc được chia thành các lát cắt 45 ms cho phép cú click chạy và paint trong khoảng 50 ms.",
            caption: "Chia lát cắt không làm công việc nhanh hơn. Nó tạo chỗ cho input và frame giữa các lát cắt.",
        }),
        flow("slices", {
            alt: "Một dòng thời gian 450 ms. Một cú click đến ở 35 ms. Một task 400 ms duy nhất chỉ chạy cú click ở 400 ms. Cùng công việc đó chia thành các lát 45 ms kết thúc lát đầu ở 45 ms và cú click chạy trong khoảng trống.",
            caption: "Chia lát không làm công việc nhanh hơn. Nó tạo chỗ cho cú click giữa các lát.",
            text: {
                "title": "Một cú click trong lúc task 400 ms",
                "lanes.task": "một task",
                "lanes.slices": "lát 45 ms",
                "events.1.label": "click chạy",
                "events.2.label": "click chạy",
                "steps.0.caption": "Ở 35 ms, người dùng bấm Apply filter. Công việc chia lát kết thúc lát 45 ms đầu tiên, và cú click chạy trong khoảng trống.",
                "steps.1.caption": "Một task 400 ms không thể bị ngắt: cú click chờ đến 400 ms, trễ khoảng 365 ms. Các lát liên tục nhường lượt.",
                "steps.2.caption": "Cả hai xong gần như cùng lúc. Chia lát không làm công việc nhanh hơn, nó tạo chỗ cho input và frame giữa các lát.",
            },
        }),
        code("javascript", `
async function processRows(rows) {
    const BUDGET_MS = 40;
    let sliceStart = performance.now();
    for (const row of rows) {
        processRow(row);
        if (performance.now() - sliceStart >= BUDGET_MS) {
            // give input and rendering a chance, then start a new slice
        }
    }
}`),
        p("Ngân sách 30-50 ms giữ mỗi task dưới ngưỡng long task trong khi chi phí chuyển task vẫn nhỏ. Truyền đồng hồ và hàm nhường lượt vào dưới dạng tham số và vòng lặp trở nên dễ kiểm thử - đó là cách bài tập tiếp theo hoạt động."),
        challenge("chal_fix_js_521", "Hai việc phải xảy ra tại một điểm nhường lượt: vòng lặp phải thực sự chờ task kế tiếp, và lát cắt kế tiếp phải được một ngân sách mới."),

        h2("3. requestAnimationFrame, requestIdleCallback và postTask"),
        p("Nhường lượt trả lời câu \"làm sao để trình duyệt chen vào?\". Câu hỏi tiếp theo là \"phần công việc này nên chạy khi nào?\" - và trình duyệt cung cấp một khe thời gian cho từng loại công việc:"),
        bullets([
            "**`requestAnimationFrame(cb)`** chạy ngay trước lần paint kế tiếp. Dùng nó cho các cập nhật giao diện phải có mặt trong frame kế tiếp: bám theo con trỏ, chạy animation, áp dụng một lô thao tác ghi DOM. Nó bị tạm dừng ở các tab nền, nên đừng bao giờ dùng nó cho công việc bắt buộc phải xong.",
            "**`requestIdleCallback(cb, { timeout })`** chạy khi trình duyệt không còn việc gì khác trong một frame, và cho bạn `deadline.timeRemaining()` (tối đa 50 ms). Dùng nó cho công việc giá trị thấp: các lô analytics, prefetch, làm nóng cache. Luôn truyền một `timeout`, nếu không một trang bận rộn có thể không bao giờ chạy nó - và hãy kiểm tra hỗ trợ, vì không phải trình duyệt nào cũng có.",
            "**`scheduler.postTask(cb, { priority })`** xếp hàng một task với một trong ba độ ưu tiên: `\"user-blocking\"`, `\"user-visible\"` (mặc định) và `\"background\"`. Nó cũng nhận một `signal` từ một `TaskController`, nên bạn có thể abort hoặc đổi độ ưu tiên của công việc đang xếp hàng.",
        ]),
        code("javascript", `
applyButton.addEventListener("click", async () => {
    spinner.hidden = false;
    await yieldToMain();                       // let the spinner paint first

    const rows = await filterRowsSliced(allRows, criteria);
    requestAnimationFrame(() => renderTable(buildPivot(rows)));

    requestIdleCallback(() => analytics.flush(), { timeout: 2000 });
});`, "reports-page.js"),
        challenge("chal_quiz_js_522"),

        h2("4. Độ ưu tiên: một scheduler của riêng bạn"),
        p("Khi nhiều công việc đã được chia lát cắt, chúng cạnh tranh với nhau. Một phím gõ trong ô tìm kiếm quan trọng hơn bảng pivot, và bảng pivot quan trọng hơn lần prefetch ở chế độ nền. Một **scheduler hợp tác** (cooperative) giữ một hàng đợi cho mỗi độ ưu tiên và quyết định, trước mỗi đơn vị công việc, thứ gì chạy tiếp:"),
        numbered([
            "**Mỗi độ ưu tiên một hàng đợi**, FIFO bên trong mỗi hàng. `user-blocking` (phản hồi trực tiếp với input), `user-visible` (thứ người dùng đang chờ xem), `background` (không ai đang chờ).",
            "**Task có thể tiếp tục.** Một task làm một đơn vị công việc và trả về một continuation cho phần còn lại. Continuation giữ nguyên vị trí của nó, nên một công việc đã bắt đầu sẽ xong trước công việc kế tiếp có cùng độ ưu tiên.",
            "**Chọn lại trước mỗi đơn vị.** Công việc đến trong một lượt - ví dụ công việc khẩn do một task sinh ra - chạy ở ranh giới đơn vị kế tiếp, không phải sau cả công việc nền.",
            "**Mỗi lúc một lượt của host.** Scheduler xin host một lượt (MessageChannel, postTask hoặc `scheduler.yield`) và chạy các đơn vị cho đến khi tiêu hết ngân sách của lát cắt. Rồi nó xin lượt kế tiếp và return, để input và paint chen vào.",
        ]),
        p("Đây là phần lõi của scheduler trong React và của `scheduler.postTask`. Tự viết nó giúp các đánh đổi hiện rõ: một lát cắt lớn bao nhiêu, thứ gì chen trước thứ gì, và điều gì xảy ra khi hàng đợi cạn rồi công việc mới đến sau đó."),
        code("javascript", `
// A resumable task: one unit per call, returns the rest of the work.
function indexRows(rows, start = 0) {
    return function step() {
        const end = Math.min(start + 200, rows.length);
        for (let i = start; i < end; i++) searchIndex.add(rows[i]);
        start = end;
        return start < rows.length ? step : undefined;
    };
}

scheduler.schedule(indexRows(allRows), "background");
searchInput.addEventListener("input", () => {
    scheduler.schedule(() => renderSuggestions(searchInput.value), "user-blocking");
});`),
        challenge("chal_coding_js_523", "Giữ một cờ pending để mỗi lúc chỉ một lượt của host được xin, và xóa nó khi lượt bắt đầu. Chọn task kế tiếp từ đầu trước mỗi đơn vị, và khi một task trả về một hàm, thay task đó tại chỗ thay vì xếp lại nó xuống cuối hàng."),

        h2("5. Lỗi thường gặp"),
        bullets([
            "**Bỏ đói.** Độ ưu tiên nghiêm ngặt có thể bỏ đói công việc `background` mãi mãi trên một trang bận rộn. Scheduler production thêm timeout để nâng hạng các task cũ, hoặc đảm bảo cho công việc nền một phần tối thiểu.",
            "**Continuation cũ.** Nếu người dùng đổi bộ lọc giữa chừng, công việc cũ nên dừng. Hãy kiểm tra một `AbortSignal` (hoặc dùng `TaskController`) ở mọi điểm nhường lượt thay vì làm xong công việc mà không ai muốn.",
            "**Nhường lượt quá thường xuyên.** Mỗi lần nhường tốn một lần chuyển task, và với `setTimeout` là ít nhất 4 ms khi đã lồng nhau. Chia lát cắt theo ngân sách giữ chi phí này ở mức vài phần trăm.",
            "**Layout thrashing trong lát cắt.** Đọc `offsetHeight` sau khi ghi style sẽ ép một lần layout đồng bộ ở mọi đơn vị. Gom các lần đọc, rồi các lần ghi, tốt nhất trong một `requestAnimationFrame`.",
            "**Công việc vốn không nên nằm trên main thread.** Tính toán thuần trên dữ liệu lớn (parse, sắp xếp, tổng hợp) có thể chuyển sang một Web Worker; chia lát cắt dành cho công việc phải chạm vào DOM hoặc state dùng chung.",
        ]),
        callout("tip", "Đo trước và sau",
            "Ghi lại tương tác trong panel Performance của DevTools với CPU throttling 4x, tìm các long task, và xác nhận rằng sau khi thay đổi không còn task nào trên 50 ms trong tương tác. Trong production, theo dõi INP bằng thư viện web-vitals, vốn quy các tương tác chậm về những script đã gây ra chúng."),

        h2("6. Checklist"),
        bullets([
            "Không task nào do một tương tác kích hoạt chạy lâu hơn khoảng 50 ms; công việc dài được chia lát cắt theo ngân sách thời gian.",
            "Phản hồi giao diện (spinner, trạng thái đã nhấn) được áp dụng, rồi code nhường lượt để nó được paint trước khi công việc nặng bắt đầu.",
            "Nhường lượt dùng `scheduler.yield()` khi có và MessageChannel hoặc setTimeout làm phương án dự phòng - không bao giờ dùng microtask.",
            "Cập nhật giao diện đặt trong `requestAnimationFrame`; công việc trì hoãn được đặt trong `requestIdleCallback` có timeout hoặc một task `background`.",
            "Công việc được ưu tiên: phản hồi input trước, kết quả hiển thị tiếp theo, công việc nền cuối cùng, có biện pháp chống bỏ đói.",
            "Công việc đã chia lát cắt có thể bị hủy ở mọi điểm nhường lượt khi kết quả của nó không còn được cần.",
            "Đồng hồ và hàm nhường lượt inject được, nên việc chia lát cắt và độ ưu tiên được kiểm thử một cách tất định.",
        ]),
    ],
});
