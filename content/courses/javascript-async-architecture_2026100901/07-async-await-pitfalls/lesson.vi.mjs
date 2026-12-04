// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Cạm bẫy của async/await & các pattern return",
    description:
        "async/await đọc giống code đồng bộ, và chính vì thế mà các kiểu lỗi của nó lọt qua review. Bạn sẽ học khi nào return cần await, vì sao try/catch và finally chỉ thấy những gì bạn await, vòng lặp và forEach tuần tự hóa hay đánh mất công việc ra sao, cách khởi tạo một thứ bất đồng bộ đúng một lần, và cách bọc lỗi mà không mất nguyên nhân gốc.",

    scenario: {
        role: "Kỹ sư frontend, dashboard tài khoản của một sản phẩm billing SaaS",
        problem:
            "Release 4.2 của dashboard tài khoản được đưa lên vào thứ Hai. Tới thứ Tư: khi API profile trả về 503, người dùng gặp crash toàn trang thay vì profile trong cache mà code rõ ràng có dùng làm dự phòng; \"Export invoices\" báo \"Done\" trong khi các lượt upload vẫn đang chạy; dashboard mất 6 giây để tải dù mọi widget đều trả lời dưới 200 ms; và nhà cung cấp feature flag tính tiền gấp ba số kết nối dự kiến, trong khi Sentry đầy những dòng \"Client initialisation failed\" và không có gì khác. Mọi hàm kể trên đều đã qua code review.",
    },

    content: [
        h2("1. Sự cố: code đọc thì đúng, chạy thì sai"),
        p("Đây là phần liên quan của release 4.2. Hãy đọc nó như người review đã đọc - từ trên xuống dưới, như thể mỗi dòng xong trước khi dòng kế tiếp bắt đầu:"),
        code("javascript", `
async function loadProfile(userId) {
    showSpinner();
    try {
        return fetchProfile(userId);               // 503 -> should fall back to the cache
    } catch (error) {
        report(error);
        return readCachedProfile(userId);
    } finally {
        hideSpinner();
    }
}

async function exportInvoices(invoices) {
    invoices.forEach(async (invoice) => {
        await uploadPdf(invoice);                  // 40 uploads
    });
    toast("Export done");
}

async function loadDashboard(widgets) {
    const data = {};
    for (const widget of widgets) {
        data[widget.id] = await widget.load();     // 8 widgets x ~180 ms
    }
    return data;
}`, "dashboard.js"),
        p("Mỗi hàm đều có hình dạng của code đúng. Mỗi hàm đều sai theo cách chỉ lộ ra lúc chạy: khi có lỗi, khi có tải hoặc ở cuối một thao tác chậm. Trước khi đọc tiếp, hãy dự đoán hàm đầu tiên làm gì."),
        challenge("chal_quiz_301"),

        h2("2. return và return await"),
        p("Một hàm `async` luôn trả về một promise. Khi bạn `return somePromise` từ nó, promise bên ngoài đó chỉ đơn giản **nhận theo** (adopt) promise bên trong: nó settle theo cách promise bên trong settle, về sau, khi thân hàm đã chạy xong từ lâu. Khi bạn `return await somePromise`, thân hàm tạm dừng tại `await`, và nếu promise reject, lần reject được throw **tại đúng dòng đó** - bên trong `try`."),
        image("return-vs-return-await", {
            alt: "Hai dòng thời gian cho loadProfile khi fetchProfile reject sau 300 ms. Với return fetchProfile(), khối try và finally xong ở 0 ms, spinner ẩn ngay lập tức và lần reject tới bên gọi ở 300 ms mà không đi qua catch. Với return await fetchProfile(), hàm tạm dừng bên trong try, lần reject được bắt ở 300 ms, profile trong cache được trả về và finally chạy sau cùng.",
            caption: "try/catch/finally chỉ bao phủ khoảng thời gian hàm của bạn ở bên trong chúng. Không có await, khoảng thời gian đó bằng không.",
        }),
        flow("return-await", {
            alt: "Một dòng thời gian 450 ms. fetchProfile bị reject ở 300 ms. Với return, finally chạy ở 0 ms và lỗi reject bỏ qua catch. Với return await, hàm vẫn tạm dừng trong try đến 300 ms, sau đó catch chạy và finally chạy cuối cùng.",
            caption: "return await giữ hàm ở trong try cho đến khi request settle; return rời khỏi try ngay ở 0 ms.",
            text: {
                "title": "return và return await",
                "events.1.label": "bị reject",
                "events.2.label": "bỏ qua catch",
                "spans.1.label": "tạm dừng trong try",
                "steps.0.caption": "Với return fetchProfile(), hàm rời khỏi try ngay: finally chạy ở 0 ms và spinner ẩn đi trong khi request vẫn đang chạy.",
                "steps.1.caption": "fetchProfile bị reject sau 300 ms. return await ném lỗi bên trong try, nên catch trả về profile đã cache và finally chạy cuối. Không có await, catch không bao giờ thấy lỗi reject.",
                "steps.2.caption": "try/catch/finally chỉ bao phủ khoảng thời gian hàm của bạn ở bên trong chúng. Không có await, khoảng đó bằng không.",
            },
        }),
        p("Vậy nên `try/catch` và `finally` chỉ bảo vệ những gì bạn **await** bên trong chúng. Không có `await`, hàm rời khỏi khối `try` ngay khi promise được tạo: `catch` không bao giờ thấy lần reject và `finally` chạy trước khi request xong - spinner biến mất trong khi request vẫn đang bay (in flight)."),
        code("javascript", `
async function loadProfile(userId) {
    showSpinner();
    try {
        return await fetchProfile(userId);         // the rejection is thrown here, inside try
    } catch (error) {
        report(error);
        return readCachedProfile(userId);
    } finally {
        hideSpinner();                             // runs after the request has settled
    }
}`, "dashboard.js"),
        h3("Khi nào await có ý nghĩa"),
        bullets([
            "**Bên trong try/catch hoặc try/finally**: luôn `return await`. Đây là trường hợp đã làm hỏng release 4.2.",
            "**Bên trong một khối `using` / `await using`** (quản lý tài nguyên tường minh): tài nguyên được giải phóng khi rời khối - không có `await` thì việc đó xảy ra trong lúc promise vẫn đang chạy.",
            "**Bên ngoài mọi try**: cả hai dạng hành xử như nhau đối với bên gọi. `return await` tốn nhiều nhất một nhịp microtask và giữ hàm trong async stack trace, nên nhiều team dùng nó ở mọi nơi.",
        ]),
        callout("tip", "Để linter quyết định",
            "Quy tắc no-return-await cũ của ESLint đã bị deprecate vì nó đẩy mọi người về phía bug ở trên. Hãy dùng @typescript-eslint/return-await với tùy chọn \"in-try-catch\" (hoặc \"always\"): nó yêu cầu await đúng ở những chỗ mà bỏ await đi sẽ làm thay đổi hành vi."),

        h2("3. Await tuần tự: những thác nước bạn không hề yêu cầu"),
        p("`loadDashboard` đúng, chỉ là chậm: `await` bên trong một vòng `for...of` chỉ khởi động widget kế tiếp sau khi widget trước đã xong. Tám widget, mỗi cái khoảng 180 ms, mất 1,4 s thay vì 180 ms - và trên kết nối 3G với round trip 600 ms thì gần 5 s."),
        p("Nếu các vòng lặp không phụ thuộc nhau, hãy khởi động tất cả rồi chờ tất cả:"),
        code("javascript", `
async function loadDashboard(widgets) {
    const results = await Promise.allSettled(widgets.map((widget) => widget.load()));

    // One broken widget must not blank the whole dashboard.
    return Object.fromEntries(widgets.map((widget, i) => [
        widget.id,
        results[i].status === "fulfilled" ? results[i].value : { error: results[i].reason.message },
    ]));
}`, "dashboard.js"),
        bullets([
            "**`Promise.all`** khi mọi kết quả đều bắt buộc: nó reject ở lỗi đầu tiên (các request khác vẫn tiếp tục chạy, nên hãy truyền một `AbortSignal` nếu chúng tốn kém).",
            "**`Promise.allSettled`** khi kết quả từng phần vẫn hữu ích - dashboard, báo cáo theo batch.",
            "**Tuần tự có chủ ý** khi bước 2 cần kết quả của bước 1, khi thứ tự quan trọng (áp dụng migration), hoặc khi server chỉ cho bạn một request mỗi lúc. Với \"nhiều, nhưng không phải tất cả cùng lúc\", hãy dùng bộ giới hạn concurrency ở bài 2.3.",
        ]),
        callout("warning", "Khởi động sớm, await muộn",
            "const a = loadA(); const b = loadB(); await a; await b; chạy cả hai đồng thời - nhưng nếu b reject trong khi bạn vẫn đang await a, chưa có ai lắng nghe b cả. Trình duyệt log một unhandled rejection, và Node có thể làm crash tiến trình (bài 2.2). Hãy await các công việc đồng thời cùng nhau bằng Promise.all hoặc Promise.allSettled."),

        h2("4. forEach không chờ"),
        p("`Array.prototype.forEach` gọi callback và vứt giá trị trả về đi. Một callback `async` trả về một promise, nên `forEach` khởi động cả 40 lượt upload rồi return ngay - \"Export done\" hiện ra trước khi lượt upload đầu tiên xong. Tệ hơn, không ai giữ các promise đó: một lượt upload lỗi trở thành một unhandled rejection thay vì một lỗi mà lần export có thể báo cáo."),
        code("javascript", `
// Sequential, with the first error stopping the export:
for (const invoice of invoices) {
    await uploadPdf(invoice);
}

// Concurrent, waiting for all, reporting every failure:
const results = await Promise.allSettled(invoices.map((invoice) => uploadPdf(invoice)));
const failed = results.filter((r) => r.status === "rejected");
toast(failed.length ? \`\${failed.length} invoices failed\` : "Export done");`, "exportInvoices.js"),
        p("Cùng một cái bẫy ẩn trong các phương thức mảng dựa trên callback khác. Không cái nào hiểu promise:"),
        bullets([
            "`filter(async (x) => ...)` giữ lại **mọi** phần tử: một promise luôn truthy.",
            "`some`, `every` và `find` với callback async nhìn vào promise, không phải kết quả của nó.",
            "`reduce(async (acc, x) => ...)` chỉ chạy đúng nếu mỗi bước await `acc` trước - và khi đó nó là một vòng lặp tuần tự trá hình.",
            "`map(async ...)` thì ổn, miễn là bạn truyền mảng promise kết quả cho `Promise.all` hoặc `Promise.allSettled`.",
        ]),
        callout("info", "Dùng lint",
            "@typescript-eslint/no-misused-promises báo các callback async được truyền vào chỗ mong đợi một hàm void (forEach, event handler), và no-floating-promises báo các promise không ai await hay xử lý."),

        h2("5. Lỗi giữ được nguyên nhân gốc"),
        p("Khi một lỗi cấp thấp vượt qua ranh giới giữa các tầng, bạn thường muốn thay message của nó bằng một message có nghĩa ở tầng đó. Sai lầm phổ biến là throw một lỗi mới và bỏ lỗi gốc - các mục Sentry của dashboard ghi \"Client initialisation failed\" và không nói gì về API key đã hết hạn đằng sau."),
        code("javascript", `
try {
    await connectToFlagService(apiKey);
} catch (error) {
    // The original error - message, stack, status - travels along as error.cause.
    throw new Error("Client initialisation failed", { cause: error });
}`, "flags.js"),
        bullets([
            "`{ cause }` được hỗ trợ trong mọi trình duyệt hiện hành và Node 16.9+. Sentry, console của Chrome và `util.inspect` của Node đều in ra chuỗi nguyên nhân.",
            "Hãy bọc ở **ranh giới** (SDK sang ứng dụng, tầng dữ liệu sang UI), không phải ở mọi hàm, nếu không chuỗi nguyên nhân sẽ thành nhiễu.",
            "Không bao giờ bọc hay thử lại một `AbortError`: hãy throw lại nguyên vẹn, để bên gọi phân biệt được \"đã hủy\" với \"thất bại\" (bài tiếp theo).",
            "`Promise.any` reject với một `AggregateError` có mảng `errors` chứa từng lỗi riêng lẻ - hãy log cả mảng, không chỉ message.",
        ]),

        h2("6. Khởi tạo bất đồng bộ, đúng một lần"),
        p("Constructor không thể là `async`, và trả về một promise từ constructor tạo ra một object đã \"được dựng\" nhưng chưa sẵn sàng. Có hai pattern dùng được:"),
        numbered([
            "**Async factory**: quy ước constructor là private và cung cấp `static async create()`, hàm này làm phần việc bất đồng bộ rồi mới gọi `new`. Bên gọi không bao giờ cầm được một instance khởi tạo dở dang.",
            "**Initialiser lazy có memoize**: khi tài nguyên nên được tạo ở lần dùng đầu tiên - một SDK client, một WebSocket, một kết nối IndexedDB - hãy bọc việc tạo trong một hàm mà mọi bên gọi đều await.",
        ]),
        p("Dashboard đã dùng pattern thứ hai, và hóa đơn của nhà cung cấp cho thấy nó hỏng như thế nào. Ba widget xin flag client trong cùng một lần tải trang:"),
        code("javascript", `
let client = null;

async function getClient() {
    if (!client) client = await connect();   // widget 2 and 3 check before widget 1's connect finished
    return client;
}`, "flags.js"),
        p("Trong khi `connect()` đầu tiên còn đang chờ, `client` vẫn là `null`, nên mỗi bên gọi đồng thời đều tự khởi động kết nối riêng. Cách sửa là cache **promise**, không phải kết quả: bên gọi đầu tiên tạo ra nó, mọi bên gọi sau await cùng một promise đó. Sau đó hãy quyết định một lần lỗi có nghĩa là gì - một promise đã reject được cache lại sẽ biến một lần trục trặc mạng thành vĩnh viễn cho cả phần còn lại của phiên."),
        challenge("chal_fix_js_312", "Lưu promise đang bay một cách đồng bộ, trước await đầu tiên, để các bên gọi đồng thời dùng chung nó. Quên nó đi khi nó reject (chỉ khi đó), và bọc lỗi bằng { cause }. Hãy nhớ kiểu return nào cho phép một khối catch thấy được lần reject."),
        callout("success", "Sau khi sửa",
            "Đường dự phòng cho 503 render profile trong cache, lần export báo tên các hóa đơn lỗi, dashboard tải trong 210 ms, và mỗi tab mở đúng một kết nối tới service feature flag. Lỗi Sentry tiếp theo ghi \"Client initialisation failed\" - với nguyên nhân \"401 API key expired\" - và được sửa trong mười phút."),

        h2("7. Checklist"),
        bullets([
            "Bên trong try/catch hoặc try/finally, mọi promise được trả về đều dùng `return await`; lint bằng `@typescript-eslint/return-await`.",
            "Các công việc async độc lập được khởi động cùng nhau và await bằng `Promise.all` hoặc `Promise.allSettled`; vòng lặp tuần tự là một lựa chọn có chủ ý.",
            "Không promise nào được khởi động mà không có ai await hay xử lý nó - không `forEach`, `filter` hay `some` với callback async.",
            "Lỗi vượt qua ranh giới giữa các tầng được bọc bằng `{ cause }`; `AbortError` được throw lại nguyên vẹn.",
            "Tài nguyên async được tạo bởi một async factory hoặc một initialiser có memoize, cache promise và quên nó khi lỗi.",
            "Các quy tắc lint `no-floating-promises` và `no-misused-promises` được bật trong CI.",
        ]),
    ],
});
