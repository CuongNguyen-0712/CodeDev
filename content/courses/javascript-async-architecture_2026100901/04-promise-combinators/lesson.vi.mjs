// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Promise combinator trong thực tế",
    description:
        "Một lỗi HTTP 500 từ widget ưu đãi vốn không bắt buộc đã đánh sập toàn bộ dashboard tài khoản, vì bốn request được gộp bằng Promise.all. Bạn sẽ học chính xác khi nào all, allSettled, any và race settle, tách dữ liệu thành bắt buộc và không bắt buộc, cho mỗi lời gọi một timeout riêng, và render những gì bạn đang có thay vì một trang lỗi.",

    scenario: {
        role: "Kỹ sư frontend, cổng tài khoản khách hàng của một nhà mạng viễn thông",
        problem:
            "Thứ Hai, 09:05 - giờ bận rộn nhất trong tuần. Service ưu đãi của team marketing bắt đầu trả HTTP 500 sau một lần deploy lỗi. Trong vòng hai phút bộ phận hỗ trợ có 400 ticket: khách hàng không xem được số dư, gói cước hay lượng sử dụng của mình, vì cả trang tài khoản chỉ hiện \"Something went wrong\". Banner ưu đãi là thứ ít quan trọng nhất trên trang. Vào ngày bình thường trang cũng chậm: nó chờ activity feed, có độ trễ p99 là 9 giây.",
    },

    content: [
        h2("1. Sự cố"),
        p("Trang tài khoản cần bốn thứ trước khi render được, nên code ban đầu fetch chúng song song rồi gộp lại - một phiên bản đầu tiên hợp lý:"),
        code("javascript", `
async function loadAccountPage(customerId) {
    const [profile, loyalty, activity, offers] = await Promise.all([
        api.getProfile(customerId),     // name, plan, balance   (p50 120 ms)
        api.getLoyalty(customerId),     // points                (p50 300 ms)
        api.getActivity(customerId),    // last 20 events        (p50 450 ms, p99 9 s)
        api.getOffers(customerId),      // marketing banner      (p50 200 ms)
    ]);
    return { profile, loyalty, activity, offers };
}

loadAccountPage(id).then(renderPage, renderErrorPage);`, "accountPage.js"),
        p("Chạy song song là đúng: các request độc lập với nhau, và await lần lượt từng cái sẽ cộng dồn độ trễ của chúng (khoảng 1.070 ms thay vì 450 ms). Vấn đề nằm ở phép **gộp**. `Promise.all` mã hóa một chính sách - \"mọi kết quả đều bắt buộc, và bất kỳ lỗi nào cũng làm hỏng tất cả\" - và không ai chủ ý chọn chính sách đó. Nó còn mã hóa \"chờ cái chậm nhất\", nên đuôi 9 giây của activity quyết định khi nào số dư hiện ra."),
        bullets([
            "**Phạm vi ảnh hưởng**: service ít quan trọng nhất lại có quyền đánh sập trang quan trọng nhất. 100% lượt xem trang thất bại trong 47 phút.",
            "**Công sức bị phí**: ba response khỏe mạnh đã về tới và bị vứt đi.",
            "**Độ trễ đuôi**: với bốn lời gọi song song, trang chậm bằng lời gọi chậm nhất, nên p99 của nó ít nhất bằng p99 tệ nhất trong các thành phần - và thường còn tệ hơn.",
        ]),
        p("Trước khi đọc tiếp, hãy dự đoán các combinator thực sự làm gì trong tình huống này:"),
        challenge("chal_quiz_201"),

        h2("2. Bốn combinator, bốn chính sách"),
        p("Mỗi combinator nhận một iterable gồm các promise (hoặc giá trị thường) và trả về một promise. Chúng chỉ khác nhau ở chỗ promise đó settle **khi nào** và **với giá trị gì**:"),
        bullets([
            "**`Promise.all`** - fulfil với một mảng tất cả các giá trị, theo thứ tự input, khi mọi input đã fulfil. Reject với lần reject **đầu tiên**, ngay lập tức. \"Tôi cần tất cả.\"",
            "**`Promise.allSettled`** - không bao giờ reject. Chờ mọi input và fulfil với `{ status: \"fulfilled\", value }` hoặc `{ status: \"rejected\", reason }` cho từng input, theo thứ tự input. \"Cho tôi biết chuyện gì đã xảy ra với từng cái.\"",
            "**`Promise.any`** - fulfil với giá trị **fulfil đầu tiên**. Chỉ reject khi mọi input đều reject, với một `AggregateError` có mảng `errors` chứa tất cả các reason. \"Tôi cần một cái, cái nào cũng được.\"",
            "**`Promise.race`** - settle giống **input đầu tiên settle**, dù fulfil hay reject. \"Ai về trước thì lấy, kể cả lỗi đầu tiên.\"",
        ]),
        image("combinators-dashboard-timeline", {
            alt: "Bốn lời gọi service trên một dòng thời gian: offers reject với HTTP 500 ở 80 ms, profile resolve ở 120 ms, loyalty ở 300 ms và activity mất 9 giây. Promise.all reject ở 80 ms. Promise.allSettled chỉ resolve ở 9 giây. Promise.race reject ở 80 ms với lỗi của offers. Chính sách bắt buộc/không bắt buộc với timeout cho từng lời gọi render ở 1,5 giây với giá trị dự phòng cho offers và activity.",
            caption: "Cùng bốn lời gọi, bốn thời điểm phán quyết khác nhau. Chỉ một chính sách bắt buộc/không bắt buộc rõ ràng với timeout cho từng lời gọi mới render sớm và sống sót qua sự cố của offers.",
        }),
        flow("settle", {
            alt: "Một dòng thời gian 9 giây với một làn cho bốn lời gọi và mỗi combinator một làn. Offers lỗi HTTP 500 ở 80 ms, profile xong ở 120 ms, loyalty ở 300 ms và activity ở 9 giây. all và race reject ở 80 ms, any fulfil với profile ở 120 ms, còn allSettled chỉ settle ở 9 giây.",
            caption: "Cùng bốn lời gọi, mỗi combinator settle ở một thời điểm khác nhau.",
            text: {
                "title": "Bốn lời gọi, bốn chính sách",
                "lanes.calls": "lời gọi",
                "events.4.label": "reject",
                "events.5.label": "cả bốn",
                "events.6.label": "reject",
                "spans.0.label": "activity đang chạy",
                "steps.0.caption": "Dịch vụ offers trả HTTP 500 ở 80 ms. Promise.all reject ngay, Promise.race cũng vậy: input đầu tiên settle là một lỗi.",
                "steps.1.caption": "Profile xong ở 120 ms và loyalty ở 300 ms. Promise.any fulfil với profile, giá trị fulfilled đầu tiên; allSettled vẫn chờ.",
                "steps.2.caption": "Promise.allSettled chỉ settle khi lời gọi activity 9 giây xong, rồi báo cả bốn kết quả. Ba phản hồi tốt nằm không dùng suốt chín giây.",
            },
        }),
        h3("Điều mà không combinator nào làm"),
        p("Không combinator nào hủy bất cứ thứ gì. Khi `Promise.all` reject, các request khác vẫn tiếp tục chạy - trình duyệt vẫn tải response về, server vẫn làm việc, và kết quả của chúng bị lặng lẽ bỏ qua. Việc hủy là một cơ chế riêng (`AbortController`), và mục 4 sẽ nối nó vào."),
        code("javascript", `
// Promise.any: first successful mirror wins, failures are ignored until all fail.
try {
    const manifest = await Promise.any(mirrors.map((url) => fetchJson(url + "/manifest.json")));
    boot(manifest);
} catch (error) {
    if (error instanceof AggregateError) {
        console.error("all mirrors failed", error.errors);   // one reason per mirror
    }
    throw error;
}`, "loadManifest.js"),
        callout("warning", "Promise.race gần như không bao giờ là một timeout",
            "`Promise.race([fetch(url), sleep(5000).then(() => { throw new Error(\"timeout\") })])` thôi chờ sau 5 s, nhưng request vẫn chạy tiếp, timer giữ closure sống nếu fetch thắng, và một lỗi nhanh thắng cuộc đua dễ dàng y như một thành công nhanh. Hãy dùng nó như một viên gạch nền, cùng với việc hủy và dọn dẹp."),

        h2("3. Bắt buộc hay không bắt buộc: quyết định chính sách cho từng nguồn"),
        p("Cách sửa bắt đầu bằng một quyết định sản phẩm, không phải một combinator. Hãy đi qua từng mẩu dữ liệu trên trang và hỏi: **trang có còn hữu ích khi thiếu nó không?**"),
        numbered([
            "**Bắt buộc**: thiếu nó thì trang vô nghĩa hoặc gây hiểu lầm. Profile (tên, gói cước, số dư) là bắt buộc - nếu nó lỗi, hãy hiện một thông báo lỗi tử tế kèm nút thử lại.",
            "**Không bắt buộc, có giá trị dự phòng**: trang vẫn hoạt động khi thiếu nó, với một thứ thay thế hợp lý. Điểm loyalty có thể hiện \"-\", ưu đãi có thể không hiện gì cả.",
            "**Không bắt buộc, có placeholder**: widget tự render trạng thái \"Could not load activity - retry\" của riêng nó trong khi phần còn lại của trang vẫn hoạt động.",
        ]),
        p("`Promise.allSettled` là primitive tự nhiên cho dữ liệu không bắt buộc: nó không bao giờ vứt một kết quả đi vì lỗi của kẻ khác. Hãy biến các kết quả của nó thành một view model ở một chỗ duy nhất, và báo cáo các lỗi mà không làm hỏng trang:"),
        code("javascript", `
const [profileR, loyaltyR, activityR, offersR] = await Promise.allSettled([
    api.getProfile(id), api.getLoyalty(id), api.getActivity(id), api.getOffers(id),
]);

if (profileR.status === "rejected") throw profileR.reason;      // required

const valueOr = (result, fallback) => (result.status === "fulfilled" ? result.value : fallback);

for (const [name, result] of Object.entries({ loyalty: loyaltyR, activity: activityR, offers: offersR })) {
    if (result.status === "rejected") reportNonFatal(\`account-page/\${name}\`, result.reason);
}

renderPage({
    profile: profileR.value,
    loyalty: valueOr(loyaltyR, { points: null }),   // shows "-"
    activity: valueOr(activityR, null),             // widget shows its retry state
    offers: valueOr(offersR, []),                   // banner disappears
});`, "accountPage.js"),
        p("Cách này sống sót qua sự cố của offers, nhưng vẫn còn hai khuyết điểm. Nó chờ lời gọi chậm nhất - theo định nghĩa allSettled là \"chờ tất cả\". Và khi profile **bắt buộc** lỗi ở 250 ms, nó vẫn chờ activity feed 9 giây rồi mới hiện lỗi. Một lỗi bắt buộc nên thất bại nhanh; sự chậm chạp của phần không bắt buộc nên bị cắt bỏ."),
        callout("info", "Batch phía server dùng cùng công cụ này",
            "Khóa Node.js High Performance dùng `Promise.allSettled` cho các batch job phải báo cáo mọi kết quả (bài \"The event loop under server load\"). Ở client câu hỏi khác đi - không phải \"chuyện gì đã xảy ra với từng job\" mà là \"tôi render được gì ngay bây giờ\" - đó là lý do chính sách ở đây trộn allSettled với một đường thất bại nhanh."),

        h2("4. Mỗi lời gọi một timeout, và một combinator do bạn tự ghép"),
        p("Mỗi lời gọi mạng cần một hạn chót tương xứng với tầm quan trọng của nó: lời gọi bắt buộc được hạn rộng rãi, widget không bắt buộc được hạn ngắn. Trong code ứng dụng, timeout tốt nhất là timeout cũng **hủy luôn request**, nên hãy truyền một `AbortSignal` vào `fetch`:"),
        code("javascript", `
async function getJson(url, { timeoutMs, signal } = {}) {
    // Cancel on timeout OR when the page itself is torn down (navigation, unmount).
    const signals = [AbortSignal.timeout(timeoutMs)];
    if (signal) signals.push(signal);

    const res = await fetch(url, { signal: AbortSignal.any(signals) });
    if (!res.ok) throw new Error(\`HTTP \${res.status}\`);
    return res.json();
}

// AbortSignal.timeout rejects the fetch with a DOMException named "TimeoutError",
// a page-level abort with "AbortError" - log the first, ignore the second.`, "getJson.js"),
        p("Khi đã có hạn chót, bạn có thể diễn đạt toàn bộ chính sách của trang bằng một combinator: chạy mọi thứ song song, để một lỗi bắt buộc reject ngay lập tức, để lỗi và timeout của phần không bắt buộc rơi về giá trị dự phòng, và resolve khi mọi nguồn đã trả lời hoặc đã hết giờ. Phần thất bại nhanh là một mẹo nhỏ đáng nhớ - cho kết quả allSettled đua với một promise chỉ biết reject:"),
        code("javascript", `
const attempts = sources.map(start);                 // already running, in parallel

// Rejects as soon as one REQUIRED attempt rejects; never resolves to anything useful.
const requiredFailure = Promise.all(
    sources.map((s, i) => (s.required ? attempts[i] : null)),
);

// Either the first required failure, or every outcome.
const [outcomes] = await Promise.all([Promise.allSettled(attempts), requiredFailure]);`),
        p("Giờ hãy xây nó cho đúng. Các bài kiểm thử dùng một đồng hồ giả được inject vào thay cho `AbortSignal.timeout`, nên timeout của mỗi nguồn là một timer bạn lên lịch và - quan trọng không kém - xóa đi khi nguồn trả lời trước. Một dashboard tải 50 lần mỗi phiên không được để lại 200 timer."),
        challenge("chal_coding_js_212", "Bọc mỗi lần tải trong một promise cũng reject với \"timeout\" từ một timer mà bạn xóa trong finally - new Promise((resolve) => resolve(source.load())) biến một lần throw đồng bộ thành một lần reject. Sau đó kết hợp allSettled (cho các nguồn không bắt buộc) với một Promise.all trên các lần thử bắt buộc (để thất bại nhanh)."),

        h2("5. Những lỗi trông như bug của combinator"),
        h3("Input rỗng"),
        bullets([
            "`Promise.all([])` và `Promise.allSettled([])` fulfil ngay với `[]` - không sao.",
            "`Promise.any([])` reject ngay với một `AggregateError` - \"không cái nào trong số không cái thành công\".",
            "`Promise.race([])` **không bao giờ settle**. Một cuộc đua trên một danh sách đã lọc mà tình cờ rỗng sẽ treo UI của bạn mãi mãi.",
        ]),
        h3("Tuần tự do vô tình, song song do vô tình"),
        code("javascript", `
// Sequential: each request starts after the previous one finished (sum of latencies).
for (const id of widgetIds) widgets.push(await api.getWidget(id));

// Parallel: map starts every request at once, all() only joins them.
const widgets = await Promise.all(widgetIds.map((id) => api.getWidget(id)));`),
        p("Dạng thứ hai là thứ bạn muốn cho bốn lời gọi. Với 4.000 lời gọi, nó mở 4.000 request cùng lúc, vì `map` khởi động mọi promise trước khi `Promise.all` kịp nhìn thấy chúng - combinator gộp công việc, chúng không lên lịch công việc. Giới hạn lượng việc chạy cùng lúc là nhiệm vụ của một bộ giới hạn concurrency, chủ đề của bài 2.3."),
        h3("Những lần reject không ai thấy"),
        p("Khi `Promise.all` reject sớm, các lần reject về sau của các input khác được xử lý nội bộ rồi bị bỏ - bạn sẽ không bao giờ nghe tin về chúng. Với trang thì đó thường là điều bạn muốn, nhưng nó có nghĩa là những lỗi bạn có thể quan tâm (một service thứ hai lỗi cùng lúc) không bao giờ tới được công cụ theo dõi lỗi, trừ khi bạn báo cáo theo từng nguồn như phiên bản allSettled. Những lần reject không được gắn với handler nào là một vấn đề khác và nguy hiểm hơn - bài 2.2."),
        callout("tip", "Đặt tên cho chính sách trong code",
            "Một helper tên loadDashboard({ profile: { required: true, timeoutMs: 3000 }, offers: { fallback: [], timeoutMs: 800 } }) ghi lại một quyết định sản phẩm ở một chỗ. Một Promise.all trần giấu cùng quyết định đó trong một chi tiết cài đặt - cho tới ngày nó hỏng."),

        h2("6. Checklist"),
        bullets([
            "Các request độc lập chạy song song; các request phụ thuộc nhau được await theo thứ tự - không bao giờ do vô tình.",
            "Mỗi phép gộp có một chính sách được chọn: `all` cho tất cả hoặc không gì cả, `allSettled` cho kết quả từng phần, `any` cho các nguồn dư thừa, `race` chỉ như một viên gạch nền.",
            "Mỗi nguồn dữ liệu được phân loại là bắt buộc, không bắt buộc có giá trị dự phòng, hoặc không bắt buộc có placeholder - do sản phẩm quyết định, không phải do đoạn code tình cờ fetch nó.",
            "Một lỗi bắt buộc thất bại nhanh; lỗi không bắt buộc render giá trị dự phòng và được báo cáo như lỗi không nghiêm trọng.",
            "Mỗi lời gọi có hạn chót riêng có thể hủy request (`AbortSignal.timeout`, kết hợp với signal của trang qua `AbortSignal.any`), và timer được xóa khi lời gọi thắng.",
            "Input rỗng được xử lý: không có `Promise.race([])`, và bên gọi `Promise.any` bắt `AggregateError`.",
            "Các đợt fan-out lớn đi qua một bộ giới hạn concurrency thay vì một `Promise.all` khổng lồ.",
        ]),
    ],
});
