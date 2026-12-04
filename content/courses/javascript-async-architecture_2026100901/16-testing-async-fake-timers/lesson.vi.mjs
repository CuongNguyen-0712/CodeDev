// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Kiểm thử code bất đồng bộ một cách tất định",
    description:
        "Bài kiểm thử async kiểu ngủ rồi cầu may vừa chậm vừa flaky. Bạn sẽ học cách điều khiển thời gian bằng fake timer, hiểu vì sao đẩy đồng hồ tới không giống với xả hết promise, điều khiển thứ tự bằng deferred promise, kiểm thử việc hủy và rejection - và xây chiếc đồng hồ giả làm cho tất cả những điều đó hoạt động.",

    scenario: {
        role: "Kỹ sư frontend, team dashboard analytics",
        problem:
            "Tầng dữ liệu của dashboard - polling tự làm mới, thử lại với backoff, hủy request - có 140 bài kiểm thử chạy mất bốn phút và lỗi khoảng một trong hai mươi lần chạy CI. Ai cũng đã quen bấm \"Re-run\". Sprint trước, một lỗi hồi quy thật đã lọt qua theo cách đó: một thay đổi khiến vòng lặp thử lại bắn mỗi 50 ms thay vì lùi dần, và bài kiểm thử bị lỗi đã bị gạt đi là \"lại cái bài flaky đó\". Bạn được giao làm cho bộ kiểm thử nhanh và tất định đến mức nhàm chán.",
    },

    content: [
        h2("1. Vì sao bài kiểm thử async flaky"),
        p("Đây là bài kiểm thử cứ lỗi trên CI. Trên laptop, nó gần như lần nào cũng qua:"),
        code("javascript", `
import { test, expect, vi } from "vitest";
import { createPoller } from "../src/poller.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("refreshes every 20 ms", async () => {
    const load = vi.fn().mockResolvedValue({ visitors: 42 });
    const poller = createPoller(load, { intervalMs: 20 });

    poller.start();
    await sleep(50);           // "should be enough for 3 calls"
    poller.stop();

    expect(load).toHaveBeenCalledTimes(3);
});`, "poller.test.js"),
        p("Bài kiểm thử giả định rằng 50 ms thời gian thực tế (wall time) chứa đúng ba nhịp 20 ms cộng lời gọi đầu tiên. Trên một runner CI đang tải nặng, timer bắn muộn, một lần dừng để garbage collection ngốn 15 ms, và số lần gọi là 2. Tăng sleep lên 500 ms thì nó trở nên chậm thay vì flaky - và vẫn sai, vì giờ số lần gọi phụ thuộc vào việc timer trôi muộn bao nhiêu."),
        p("Gần như mọi bài kiểm thử async flaky đều có một trong những nguyên nhân sau:"),
        bullets([
            "**Dùng thời gian thực làm công cụ đồng bộ**: `await sleep(n)` nghĩa là \"tôi hy vọng đến lúc đó công việc đã xong\". Hy vọng không mở rộng được cho 140 bài kiểm thử trên một runner dùng chung.",
            "**Giả định về thứ tự**: hai request độc lập được kỳ vọng xong theo thứ tự chúng bắt đầu, vì trên máy của lập trình viên thì chúng như vậy.",
            "**Công việc rò rỉ**: một timer hay promise đang chờ từ bài kiểm thử trước bắn trong bài kiểm thử sau và thay đổi state của nó.",
            "**Rejection không được quan sát**: một promise reject sau khi bài kiểm thử đã xong, nên lỗi bị báo cho một bài kiểm thử khác - hoặc không ở đâu cả.",
        ]),
        p("Cách sửa giống nhau cho cả bốn: bài kiểm thử, chứ không phải đồng hồ hay mạng, quyết định khi nào mọi việc xảy ra."),

        h2("2. Fake timer: điều khiển thời gian thay vì chờ nó"),
        p("Fake timer thay `setTimeout`, `setInterval`, các hàm `clear*` của chúng và `Date` bằng các phiên bản chạy theo một đồng hồ ảo. Không gì bắn cho đến khi bài kiểm thử đẩy đồng hồ đó tới, và việc đẩy là tức thì - một giờ backoff chỉ mất vài micro giây."),
        code("javascript", `
import { afterEach, beforeEach, expect, test, vi } from "vitest";

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-16T09:00:00Z")); // Date.now() is now deterministic too
});

afterEach(() => {
    vi.useRealTimers(); // never leak fake time into the next test file
});

test("refreshes every 20 ms", async () => {
    const load = vi.fn().mockResolvedValue({ visitors: 42 });
    const poller = createPoller(load, { intervalMs: 20 });

    poller.start();                          // call 1 happens immediately
    await vi.advanceTimersByTimeAsync(60);   // exactly three intervals, no matter how slow the runner is
    poller.stop();

    expect(load).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);      // stop() really cleared its timer
});`, "poller.test.js"),
        p("Các hàm tương đương trong Jest là `jest.useFakeTimers()`, `jest.advanceTimersByTimeAsync(ms)`, `jest.setSystemTime()` và `jest.getTimerCount()`. Cả hai runner dùng cùng một engine bên dưới (`@sinonjs/fake-timers`), nên hành vi mô tả trong bài này áp dụng cho cả hai."),
        callout("info", "Cái gì được làm giả - và cái gì không",
            "Mặc định Vitest làm giả các hàm timer và Date, nhưng để queueMicrotask và process.nextTick là thật trừ khi bạn chủ động bật bằng tùy chọn toFake. Promise không bao giờ bị làm giả: callback của một promise đã resolve vẫn chạy dưới dạng microtask. Đó chính là lý do mục tiếp theo quan trọng."),
        p("Các nút điều khiển chính bạn sẽ dùng:"),
        bullets([
            "`advanceTimersByTime(ms)` / `advanceTimersByTimeAsync(ms)` - đẩy đồng hồ tới thêm `ms`, bắn mọi thứ đến hạn.",
            "`advanceTimersToNextTimer()` - nhảy thẳng đến timer được lập lịch kế tiếp; hữu ích cho backoff khi bạn không muốn tính độ trễ trong bài kiểm thử.",
            "`runOnlyPendingTimers()` - bắn những gì đang được lập lịch lúc này, nhưng không bắn các timer mà các callback đó tạo ra; an toàn với interval.",
            "`runAllTimers()` / `runAllTimersAsync()` - tiếp tục bắn cho đến khi hàng đợi rỗng; với một interval không bao giờ bị xóa, việc này dừng ở một giới hạn vòng lặp và throw.",
        ]),

        h2("3. Timer và microtask là hai hàng đợi khác nhau"),
        p("Fake timer điều khiển hàng đợi timer. Chúng không điều khiển microtask queue, nơi các callback của promise và code sau mỗi `await` chạy. Nhầm lẫn hai thứ này sinh ra hai kiểu lỗi fake timer khó hiểu nhất."),

        h3("Lỗi 1: await trước khi đẩy đồng hồ"),
        p("Một helper thử lại chờ 1 giây giữa các lần thử. Team đã chuyển bài kiểm thử của nó sang fake timer - và nó bắt đầu timeout thay vì qua."),
        challenge("chal_quiz_js_611"),
        p("Hình dạng an toàn cho mọi bài kiểm thử mà code được kiểm thử chờ một timer luôn là ba bước giống nhau: bắt đầu, đẩy đồng hồ, rồi await."),
        code("javascript", `
test("retries once after 1 s", async () => {
    const api = vi.fn()
        .mockRejectedValueOnce(new Error("503"))
        .mockResolvedValueOnce("ok");

    const pending = fetchWithRetry(api, { delayMs: 1000 }); // 1. start, do not await yet
    await vi.advanceTimersByTimeAsync(1000);                // 2. let time pass
    await expect(pending).resolves.toBe("ok");              // 3. now await the result

    expect(api).toHaveBeenCalledTimes(2);
});`),

        h3("Lỗi 2: đẩy đồng hồ đồng bộ băng qua một await"),
        p("Phần lớn code thực tế không lập lịch mọi timer ngay từ đầu. Nó await một thứ gì đó - một request, một lần kiểm tra trạng thái - và chỉ sau đó mới lập lịch timer kế tiếp. Hãy dự đoán một đồng hồ giả làm gì với loại code đó."),
        challenge("chal_quiz_js_613"),
        p("`advanceTimersByTime` đồng bộ chạy từ đầu đến cuối mà không nhường lượt, nên các phần tiếp theo (continuation) của promise không thể chạy giữa chừng - và các timer mà chúng sẽ tạo ra chưa tồn tại. Biến thể async tạm dừng sau mỗi timer và để microtask queue xả hết trước khi tìm timer kế tiếp."),
        image("fake-timers-sync-vs-async", {
            alt: "Hai làn. Ở làn đồng bộ, đồng hồ nhảy từ 0 đến 3000 ms trong khi phần tiếp theo của promise lẽ ra lập lịch lần poll kế tiếp phải chờ đến sau lần đẩy đồng hồ. Ở làn async, lần đẩy đồng hồ tạm dừng sau mỗi timer, microtask chạy và lập lịch timer kế tiếp, và bốn lần poll xảy ra.",
            caption: "advanceTimersByTime bắn timer nhưng không bao giờ nhường lượt; advanceTimersByTimeAsync để các callback của promise chạy giữa các timer.",
        }),
        flow("advance", {
            alt: "Một dòng thời gian 3000 ms với hai làn. Ở làn sync, đồng hồ nhảy đến 3000 ms mà không nhường lượt, nên phần tiếp theo của promise chỉ chạy sau khi advance kết thúc. Ở làn async, advance dừng lại sau mỗi timer, microtask lên lịch timer kế tiếp, và có bốn lần poll.",
            caption: "Advance đồng bộ không bao giờ nhường lượt; bản async để callback của promise chạy giữa các timer.",
            text: {
                "title": "Tiến đồng hồ giả 3000 ms",
                "lanes.sync": "advance đồng bộ",
                "lanes.async": "advance bất đồng bộ",
                "events.1.label": "microtask chạy",
                "steps.0.caption": "Cả hai test đều tiến đồng hồ giả 3000 ms. Advance đồng bộ không bao giờ nhường lượt; bản async dừng sau mỗi timer để callback của promise chạy.",
                "steps.1.caption": "Ở làn async, phần tiếp theo sau mỗi lần poll chạy và lên lịch timer kế tiếp, nên các lần poll đến ở 1000 và 2000 ms. Làn sync không có timer mới.",
                "steps.2.caption": "Advance async kết thúc với bốn lần poll. Ở làn sync, phần tiếp theo chỉ chạy sau khi advance kết thúc, quá muộn cho mọi timer trong khoảng đó.",
            },
        }),
        callout("tip", "Mặc định dùng các biến thể async",
            "Ưu tiên advanceTimersByTimeAsync, runAllTimersAsync và runOnlyPendingTimersAsync trong code dùng promise. Các biến thể đồng bộ chỉ an toàn khi mọi callback của timer hoàn toàn đồng bộ - và điều đó không còn đúng vào ngày ai đó thêm một await."),

        h2("4. Bên trong một đồng hồ giả"),
        p("Một đồng hồ giả ít phép màu hơn vẻ ngoài của nó. Nó giữ một `now` ảo và một danh sách timer, mỗi timer có thời điểm đến hạn và một id. Đẩy thời gian tới là một vòng lặp:"),
        numbered([
            "Tìm timer có thời điểm đến hạn nhỏ nhất mà không sau thời điểm đích. Nếu hai timer đến hạn cùng lúc, lấy timer được tạo trước (id nhỏ nhất) - điều đó khớp với cách trình duyệt và Node sắp thứ tự các timeout bằng nhau, và giữ cho bài kiểm thử tái lập được.",
            "Đặt `now` bằng thời điểm đến hạn của timer đó, rồi gỡ nó - hoặc, với interval, đặt lại nó cho lần đến hạn kế tiếp - **trước khi** gọi nó, để callback có thể tự xóa chính nó.",
            "Gọi nó. Callback có thể lập lịch timer mới; vì vòng lặp tìm lại ở mỗi lượt, một timer mới rơi vào trong khoảng sẽ bắn trong cùng lần đẩy đồng hồ.",
            "Khi không còn gì đến hạn, đặt `now` bằng thời điểm đích.",
        ]),
        p("`runAll` là cùng vòng lặp đó nhưng không có thời điểm đích. Nó cần một chốt chặn: một interval không bao giờ bị xóa sẽ giữ vòng lặp bận mãi và làm đơ worker kiểm thử. Các thư viện thật dừng lại sau một giới hạn vòng lặp (`loopLimit` của Vitest mặc định là 10.000 timer) và throw một lỗi nêu rõ vấn đề."),
        p("Tự xây một cái là cách nhanh nhất để thôi đoán thư viện làm gì - và bản thân nó cũng hữu ích: một đồng hồ giả bạn inject vào code (xem mục 6) chạy được với mọi test runner và thậm chí trong một bản demo trên trình duyệt."),
        challenge("chal_coding_js_612", "Giữ một vòng lặp duy nhất luôn tìm timer đến hạn sớm nhất (bằng nhau thì lấy id nhỏ nhất) và kiểm tra lại sau mỗi callback. Cập nhật đồng hồ thành thời điểm đến hạn của timer trước khi gọi nó, và đặt lại interval trước lời gọi để clearInterval bên trong callback được ưu tiên."),

        h2("5. Điều khiển thứ tự bằng deferred promise"),
        p("Timer chỉ là một nửa của code async; nửa còn lại là chờ những thứ như request. Một mock resolve ngay lập tức sẽ che giấu bug về thứ tự, vì mọi thứ xong theo thứ tự chúng bắt đầu. Để kiểm thử \"request đầu tiên chậm trả lời sau request thứ hai nhanh\", bài kiểm thử phải giữ từng promise và chủ động settle nó. Một **deferred** là một promise cộng với các hàm resolve và reject của nó:"),
        code("javascript", `
// Promise.withResolvers() does this natively in Node 22+ and current browsers.
export function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}`, "test/deferred.js"),
        code("javascript", `
test("a slow, older response never replaces a newer one", async () => {
    const calls = [];
    const search = vi.fn(() => {
        const d = deferred();
        calls.push(d);
        return d.promise;
    });
    const store = createSearchStore(search);

    const first = store.query("re");      // request 1
    const second = store.query("react");  // request 2

    calls[1].resolve(["react", "react-dom"]);   // the newer request answers first...
    await second;
    expect(store.results).toEqual(["react", "react-dom"]);

    calls[0].resolve(["redux", "regex"]);       // ...then the stale one arrives
    await first;
    expect(store.results).toEqual(["react", "react-dom"]);
});`, "searchStore.test.js"),
        p("Giờ bài kiểm thử nêu rõ thứ tự xen kẽ mà nó quan tâm, và tạo ra đúng thứ tự xen kẽ đó ở mọi lần chạy trên mọi máy."),

        h3("Kiểm thử việc hủy"),
        p("Với việc hủy, hãy assert ba điều: thao tác reject với một `AbortError`, dependency đã thấy lệnh abort, và không gì bị bỏ lại."),
        code("javascript", `
test("abort stops the backoff and leaves no timers", async () => {
    const controller = new AbortController();
    const api = vi.fn().mockRejectedValue(new Error("503"));

    const pending = fetchWithRetry(api, { delayMs: 1000, signal: controller.signal });
    const assertion = expect(pending).rejects.toHaveProperty("name", "AbortError");

    await vi.advanceTimersByTimeAsync(500);  // in the middle of the first backoff
    controller.abort();

    await assertion;
    expect(api).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);      // the pending backoff timer was cleared
});`),

        h3("Kiểm thử rejection"),
        p("Hãy để ý rằng `assertion` được tạo **trước khi** đồng hồ chạy. Nếu promise reject trong lúc chưa có handler nào được gắn, Node báo cáo một unhandled rejection - đôi khi làm lỗi một bài kiểm thử khác. Hãy gắn kỳ vọng `rejects` (hoặc một `.catch`) trước, đẩy thời gian tới, rồi await nó."),
        callout("warning", "Đừng nuốt rejection để bài kiểm thử xanh",
            "pending.catch(() => {}) làm im lặng cảnh báo nhưng cũng làm im lặng luôn bug. Hãy giữ rejection quan sát được và assert trên nó - name, message, cause - để một lỗi hồi quy trong xử lý lỗi làm bài kiểm thử thất bại."),

        h2("6. Thay thế await sleep(50)"),
        p("Mỗi lần sleep thật trong bài kiểm thử che giấu một câu hỏi mà bài kiểm thử nên trả lời tường minh. Hãy chuyển chúng:"),
        bullets([
            "**\"Chờ đến khi timer đã bắn\"** - fake timer cộng `advanceTimersByTimeAsync(exactMs)` hoặc `advanceTimersToNextTimerAsync()`.",
            "**\"Chờ đến khi request đã xong\"** - một deferred bạn resolve, rồi `await` chính thao tác đó hoặc trạng thái quan sát được kế tiếp của nó.",
            "**\"Chờ đến khi chuỗi promise bắt kịp\"** - await promise mà code được kiểm thử trả về, như bài kiểm thử tìm kiếm ở trên. Nếu nó không trả về gì, đó là một dấu hiệu khó kiểm thử: hãy trả về promise, hoặc cung cấp một `whenIdle()`.",
            "**\"Chờ đến khi một thứ ngoài tầm kiểm soát của tôi xảy ra\"** (một lần render DOM thật, một worker) - `vi.waitFor` / `waitFor` của Testing Library, vốn polling một điều kiện có timeout thay vì sleep một khoảng cố định.",
        ]),
        p("Code đọc trực tiếp đồng hồ toàn cục khó kiểm thử hơn code nhận đồng hồ vào. Nhận đồng hồ làm một dependency chỉ tốn một tham số và khiến code kiểm thử được với bất kỳ bản giả nào - kể cả bản bạn vừa xây:"),
        code("javascript", `
export function createPoller(load, { intervalMs, clock = globalThis }) {
    let timer = null;
    let running = false;

    async function run() {
        if (!running) return;
        await load();
        if (running) timer = clock.setTimeout(run, intervalMs); // stop() may have run during load()
    }

    return {
        start() { running = true; run(); },
        stop() { running = false; clock.clearTimeout(timer); timer = null; },
    };
}

// In a test, without any test-runner magic:
const clock = createFakeClock();
const poller = createPoller(load, { intervalMs: 20, clock });`, "src/poller.js"),
        callout("success", "Kết quả cho bộ kiểm thử của dashboard",
            "Sau khi thay các lần sleep bằng fake timer và deferred, 140 bài kiểm thử chạy trong 9 giây thay vì bốn phút, và 500 lần chạy CI liên tiếp đều xanh. Bài kiểm thử backoff giờ assert đúng các độ trễ - 1000, 2000, 4000 ms - nên cơn bão thử lại 50 ms kia hẳn đã khiến nó thất bại ngay từ lần chạy đầu tiên."),

        h2("7. Checklist"),
        bullets([
            "Không có `await sleep(n)` trong bài kiểm thử: fake timer cho thời gian, deferred cho thứ tự, `waitFor` chỉ cho những sự kiện thực sự đến từ bên ngoài.",
            "Bật fake timer trong `beforeEach` và tắt lại trong `afterEach`; ghim `Date` bằng `setSystemTime`.",
            "Bắt đầu thao tác, đẩy đồng hồ tới, rồi mới await - không bao giờ await một thao tác đang chờ chính đồng hồ mà bạn chưa đẩy.",
            "Ưu tiên các nút điều khiển timer `...Async` bất cứ khi nào callback của promise lập lịch timer.",
            "Chủ động resolve deferred không theo thứ tự để chứng minh kết quả cũ bị bỏ qua.",
            "Với việc hủy, assert `AbortError`, số lần gọi dependency và `getTimerCount() === 0`.",
            "Gắn kỳ vọng `rejects` trước khi đẩy thời gian tới; không bao giờ làm im lặng một rejection để có bài kiểm thử xanh.",
            "Inject đồng hồ vào code lập lịch công việc, để bất kỳ bản giả nào - của thư viện hay tự viết - đều điều khiển được nó.",
        ]),
    ],
});
