// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Tác vụ nặng CPU: worker thread, cluster & chia nhỏ tác vụ",
    description:
        "Một endpoint chấm điểm gian lận làm đóng băng mọi request khác trên instance. Đo xem event loop bị chặn bao lâu, rồi sửa theo ba cách - chia nhỏ tác vụ bằng setImmediate, một pool worker_threads và nhiều tiến trình - và học cách nào hợp với loại tải nào.",

    scenario: {
        role: "Lập trình viên backend, team rủi ro & thanh toán của một sàn thương mại điện tử",
        problem:
            "Mỗi đêm lúc 23:00, dashboard rủi ro chấm điểm lại các giao dịch thẻ trong ngày bằng cách gọi POST /fraud/score-batch một lần cho mỗi nhóm người bán - khoảng 300 lệnh gọi, mỗi lệnh tốn ~400 ms CPU. Endpoint này nằm trong cùng service Node.js với checkout. Trong hai phút tiếp theo, p99 của POST /payments nhảy từ 40 ms lên hơn 2 giây, load balancer đánh dấu instance là unhealthy vì /healthz ngừng trả lời, và khách hàng ở một múi giờ khác thấy \"Payment failed, please retry\". CPU trên VM 4 core hiển thị 25% - một core bị ghim ở 100%, ba core rỗi.",
    },

    content: [
        h2("1. Sự cố"),
        p("Trong handler chấm điểm không có I/O nào chậm. Nó nạp các giao dịch một lần, rồi chạy một model chấm điểm trên chúng trong một vòng lặp thường:"),
        code("javascript", `
app.post("/fraud/score-batch", async (req, res) => {
    const transactions = await txRepo.findByDay(req.body.day); // I/O: fine, the loop is free
    const scores = transactions.map((tx) => model.score(tx));   // CPU: ~400 ms per batch
    await scoreRepo.saveMany(scores);
    res.json({ scored: scores.length });
});`, "src/routes/fraud.js"),
        p("`transactions.map(...)` là đồng bộ. Trong lúc nó chạy, thread JavaScript duy nhất không thực thi gì khác: không connection mới nào được chấp nhận, không kết quả database nào được xử lý, không timer nào chạy. Mọi request khác trên instance đó - checkout, health check, webhook - chờ trong hàng đợi cho tới khi vòng lặp kết thúc."),
        callout("warning", "25% CPU không có nghĩa là còn 75% dư địa",
            "Một tiến trình Node.js chạy JavaScript của bạn trên một core. Trên máy 4 core, một tiến trình bị ghim ở 100% hiện ra là 25% tổng CPU. Hãy nhìn CPU theo từng tiến trình và độ trễ event loop, không chỉ nhìn mức trung bình của cả máy."),

        h2("2. Đo việc chặn trước đã"),
        p("Trước khi sửa bất cứ thứ gì, hãy chứng minh thời gian đi đâu. Probe rẻ nhất là một timer lẽ ra phải chạy mỗi 100 ms: nếu nó chạy trễ, có thứ gì đó đã giữ event loop trong đúng khoảng chênh lệch ấy."),
        code("javascript", `
const { performance } = require("node:perf_hooks");

const INTERVAL_MS = 100;
let expected = performance.now() + INTERVAL_MS;

setInterval(() => {
    const now = performance.now();
    const lagMs = now - expected;
    if (lagMs > 50) {
        console.warn(JSON.stringify({ msg: "event loop blocked", lagMs: Math.round(lagMs) }));
    }
    expected = now + INTERVAL_MS;
}, INTERVAL_MS).unref(); // unref: the probe never keeps the process alive`, "src/lagProbe.js"),
        p("Tái hiện sự cố trên máy: dồn tải vào endpoint rẻ và cùng lúc đó bắn một batch."),
        code("bash", `
# terminal 1: steady checkout traffic
npx autocannon -c 20 -d 20 -m POST http://localhost:3000/payments/quote

# terminal 2: one scoring batch while the load test runs
curl -X POST localhost:3000/fraud/score-batch -H 'content-type: application/json' -d '{"day":"2026-10-15"}'

# find the hot function: writes a .cpuprofile you can open in Chrome DevTools
node --cpu-prof --cpu-prof-dir=./profiles src/server.js`),
        p("Probe ghi log một độ trễ event loop gần bằng thời lượng của batch, bảng độ trễ request của autocannon cho thấy một cái đuôi dài, và CPU profile chỉ thẳng vào `model.score`. Bài 4.3 cho thấy cách biến probe này thành một metric đàng hoàng bằng `monitorEventLoopDelay`."),
        image("event-loop-blocking", {
            alt: "Ba dòng thời gian của cùng một job chấm điểm 400 ms và hai lần thanh toán: một vòng lặp chặn khiến cả hai lần thanh toán phải chờ tới mốc 400 ms; chia nhỏ tác vụ cho mỗi lần thanh toán chạy xen giữa các chunk; một worker pool chạy việc chấm điểm trên core khác nên các lần thanh toán được phục vụ ngay khi tới.",
            caption: "Cùng một lượng việc CPU, ba cách xếp lịch. Chỉ có thời gian các request khác phải chờ là thay đổi.",
        }),

        h2("3. Chia nhỏ tác vụ: nhường lượt cho event loop"),
        p("Nếu công việc có thể tách thành những phần nhỏ độc lập, bạn có thể giữ nó trên main thread và chỉ cần thôi giữ thread quá lâu. Xử lý một lát cắt, rồi để event loop chạy mọi thứ đã xếp hàng trong lúc đó, rồi tiếp tục."),
        p("Việc nhường lượt phải đi qua hàng đợi **macrotask**. `setImmediate` xếp lịch phần tiếp theo sau các callback I/O đang chờ, nên các request đang chờ chen vào được. `process.nextTick` và `await Promise.resolve()` chạy trước khi event loop đi tiếp - chúng trông giống một lần nhường lượt, nhưng không có I/O nào được xử lý ở giữa."),
        code("javascript", `
const yieldToLoop = () => new Promise((resolve) => setImmediate(resolve));

// Time-sliced variant: run until the slice budget is used up, then yield.
async function mapWithTimeBudget(items, fn, budgetMs = 10) {
    const out = [];
    let sliceStart = performance.now();
    for (const item of items) {
        out.push(fn(item));
        if (performance.now() - sliceStart >= budgetMs) {
            await yieldToLoop();
            sliceStart = performance.now();
        }
    }
    return out;
}`, "src/lib/yield.js"),
        p("Một ngân sách thời gian tự thích ứng với độ đắt của từng phần tử. Một **kích thước chunk** cố định thì dễ suy luận và dễ kiểm thử hơn, và ổn khi chi phí mỗi phần tử gần như không đổi. Dù theo cách nào, thời gian chờ thêm tệ nhất của một request khác là một lát cắt."),
        bullets([
            "Tổng thời gian CPU không giảm - batch xong muộn hơn trước một chút.",
            "Nó chỉ hiệu quả nếu công việc tách được. Một lần `JSON.parse` khổng lồ, một regex duy nhất trên chuỗi 5 MB hay một lần hash `bcrypt` thì không chia nhỏ được.",
            "Chọn lát cắt khoảng ~5-20 ms: lát cắt nhỏ hơn phí thời gian vào việc xếp lịch, lát cắt lớn hơn sẽ hiện ra trong p99 của bạn.",
        ]),
        challenge("chal_coding_nhp_402", "Đếm số phần tử trong mỗi chunk, không phải số vòng lặp tính từ đầu. Chỉ await lần nhường lượt giữa các chunk, và chỉ yieldToLoop được truyền vào mới thật sự nhường thread."),

        h2("4. Worker thread: đưa CPU ra khỏi event loop"),
        p("Khi công việc nặng hoặc không tách được, hãy chạy nó trên một thread khác. `worker_threads` cho mỗi worker một V8 isolate và event loop riêng bên trong cùng tiến trình, nên main thread vẫn rảnh cho traffic HTTP còn các core rỗi lo việc chấm điểm."),
        p("Đừng tạo một `Worker` cho mỗi request: khởi động một worker tốn vài mili giây và vài MB bộ nhớ. Hãy dùng một pool. `piscina` là lựa chọn phổ biến:"),
        code("javascript", `
// src/workers/scoreBatch.js - runs inside a worker thread
const { loadModel } = require("../risk/model");
const model = loadModel(); // loaded once per worker, reused for every task

module.exports = function scoreBatch({ transactions }) {
    return transactions.map((tx) => model.score(tx));
};`, "src/workers/scoreBatch.js"),
        code("javascript", `
// src/routes/fraud.js
const path = require("node:path");
const os = require("node:os");
const Piscina = require("piscina");

const pool = new Piscina({
    filename: path.resolve(__dirname, "../workers/scoreBatch.js"),
    maxThreads: Math.max(1, os.availableParallelism() - 1), // leave a core for the event loop
    maxQueue: 50,                                         // bounded: reject instead of piling up
});

app.post("/fraud/score-batch", async (req, res) => {
    const transactions = await txRepo.findByDay(req.body.day);
    try {
        const scores = await pool.run({ transactions });
        await scoreRepo.saveMany(scores);
        res.json({ scored: scores.length });
    } catch (err) {
        if (err.message.includes("queue is at limit")) return res.status(503).json({ error: "SCORING_BUSY" });
        throw err;
    }
});`, "src/routes/fraud.js"),
        callout("info", "Dữ liệu được sao chép, không được chia sẻ",
            "Tham số và kết quả vượt qua ranh giới thread bằng thuật toán structured clone. Gửi 40.000 object tốn thời gian thật ở cả hai phía. Hãy gửi id hoặc typed array gọn nhẹ, transfer các ArrayBuffer thay vì sao chép chúng, hoặc để worker tự nạp dữ liệu của nó từ database."),
        callout("tip", "Một số API 'async' vốn đã dùng thread",
            "crypto.pbkdf2, crypto.scrypt, zlib.gzip và fs chạy trên thread pool của libuv (mặc định 4 thread, UV_THREADPOOL_SIZE). Luôn dùng phiên bản async của chúng trên đường xử lý request - các biến thể *Sync chặn event loop y hệt một vòng lặp viết tay."),

        h2("5. Cluster và tiến trình: thêm event loop để tăng thông lượng"),
        p("Worker thread sửa được một job nặng. Khi cả service đều ngốn CPU - nhiều JSON, templating, TLS - bạn muốn có thêm event loop phục vụ request. `node:cluster` fork một tiến trình cho mỗi core; primary phân phối các connection đi vào trên port dùng chung."),
        code("javascript", `
const cluster = require("node:cluster");
const os = require("node:os");

if (cluster.isPrimary) {
    const workers = os.availableParallelism();
    for (let i = 0; i < workers; i++) cluster.fork();

    cluster.on("exit", (worker, code, signal) => {
        console.error(JSON.stringify({ msg: "worker died", pid: worker.process.pid, code, signal }));
        cluster.fork(); // keep capacity
    });
} else {
    require("./server"); // each process runs the full app with its own heap and event loop
}`, "src/cluster.js"),
        bullets([
            "Các tiến trình không chia sẻ gì: cache trong bộ nhớ, rate limiter và lock đều là của riêng từng tiến trình. Trạng thái dùng chung thuộc về Redis hoặc database (bài 1.1).",
            "Cluster nhân thông lượng lên, nhưng một job 400 ms vẫn chặn mọi request rơi vào cùng tiến trình.",
            "Trong Kubernetes, nên dùng một tiến trình Node.js cho mỗi container và scale bằng replica và CPU request; khi đó nền tảng sẽ restart, cân bằng tải và drain từng tiến trình giúp bạn. Trên một VM thường, cluster hoặc PM2 làm cùng việc đó.",
        ]),

        h2("6. Chọn đúng công cụ"),
        numbered([
            "**Có thật là CPU không?** Profile trước đã. Truy vấn chậm và lệnh gọi HTTP chậm là I/O - chúng không chặn event loop và không công cụ nào ở đây giúp được.",
            "**Việc nhỏ, tách được, thỉnh thoảng mới chạy** (một báo cáo trên vài nghìn hàng): chia nhỏ nó bằng `setImmediate` và giữ nó trên main thread.",
            "**Việc nặng hoặc không tách được** (model chấm điểm, resize ảnh, tạo PDF, JSON lớn): một pool `worker_threads` với hàng đợi có giới hạn.",
            "**Cả service bị nặng CPU khi chịu tải**: thêm tiến trình - cluster trên VM, replica trong Kubernetes.",
            "**Job rất nặng hoặc chạy lâu** (hàng phút): đưa chúng hẳn ra khỏi đường xử lý request - đặt một job vào hàng đợi và để các service worker riêng xử lý nó.",
        ]),
        challenge("chal_quiz_nhp_401"),

        h2("7. Checklist"),
        bullets([
            "Theo dõi độ trễ event loop theo từng instance và đặt cảnh báo cho nó; mức CPU trung bình của máy che mất một core bị ghim.",
            "Profile bằng `--cpu-prof` trước khi chọn cách sửa, và giữ các API *Sync ngoài đường xử lý request.",
            "Chia nhỏ việc tách được bằng một lần nhường lượt qua macrotask (`setImmediate`), không bao giờ dùng `process.nextTick` hay một promise đã resolve.",
            "Chạy việc nặng CPU trong một worker pool tái sử dụng được, có kích thước theo số core còn rảnh, với hàng đợi có giới hạn và thất bại nhanh.",
            "Giữ payload gửi tới worker nhỏ; transfer buffer thay vì clone các đồ thị object lớn.",
            "Scale thông lượng bằng tiến trình (cluster hoặc replica) và giữ trạng thái dùng chung bên ngoài tiến trình.",
        ]),
    ],
});
