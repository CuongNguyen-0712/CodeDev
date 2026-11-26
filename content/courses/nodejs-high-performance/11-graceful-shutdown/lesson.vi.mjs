// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Graceful shutdown & health check",
    description:
        "Mỗi lần deploy làm hỏng vài giao dịch thanh toán. Theo chân một pod từ SIGTERM tới lúc thoát, xây một quy trình shutdown ngừng nhận traffic, drain (xả hết) các request đang bay (in flight) trong một deadline rồi mới đóng các pool, và nối các probe readiness và liveness sao cho chúng giúp ích thay vì gây hại.",

    scenario: {
        role: "Lập trình viên backend, team nền tảng của một ví điện tử",
        problem:
            "API thanh toán được deploy lên Kubernetes mười lần mỗi ngày. Sau mỗi rolling update, bộ phận hỗ trợ nhận vài ticket: \"Tôi nạp tiền thất bại nhưng tiền đã rời khỏi ngân hàng của tôi\". Log lần nào cũng cho thấy cùng một mẫu - một loạt \"Error: Cannot use a pool after calling end on the pool\" và vài lỗi 502 từ ingress trong đúng giây mà các pod cũ nhận SIGTERM. Bản thân lần deploy được báo là thành công.",
    },

    content: [
        h2("1. Sự cố"),
        p("Handler SIGTERM hiện tại trông có trách nhiệm - nó thậm chí còn đóng server trước:"),
        code("javascript", `
process.on("SIGTERM", async () => {
    server.close();      // returns immediately - it does not wait for anything
    await db.end();      // in-flight requests still need the pool
    process.exit(0);     // whatever is still running is cut off mid-flight
});`, "src/server.js"),
        p("`server.close()` chỉ ngăn server chấp nhận connection **mới**. Nó trả về ngay lập tức; các request đang chạy vẫn tiếp tục chạy nền. Một dòng sau đó, pool database bị đóng ngay dưới chân chúng, và `process.exit(0)` giết nốt những gì còn sống sót. Một lần nạp tiền đã trừ tiền thẻ ngân hàng nhưng chưa cộng tiền vào ví bị mất giữa chừng."),
        callout("error", "Thanh toán làm dở tệ hơn thanh toán thất bại",
            "Một request chưa hề bắt đầu có thể được thử lại an toàn. Một request bị cắt giữa hai side effect (thẻ đã bị trừ tiền, ví chưa được cộng tiền) cần đối soát thủ công. Graceful shutdown là một phần của tính đúng đắn, không phải phần trau chuốt."),

        h2("2. Chuyện gì xảy ra khi một pod bị kết thúc"),
        p("Trong một rolling update, Kubernetes đánh dấu pod cũ là Terminating và rồi, **song song**:"),
        bullets([
            "gỡ pod khỏi các endpoint của Service, để kube-proxy, ingress và mọi load balancer ngừng gửi traffic mới cho nó - việc này mất vài giây để lan truyền;",
            "chạy hook `preStop` nếu có, rồi gửi `SIGTERM` tới PID 1 của container;",
            "chờ `terminationGracePeriodSeconds` (mặc định 30 s) rồi gửi `SIGKILL`, tín hiệu không thể bắt được.",
        ]),
        p("Có hai hệ quả. Thứ nhất, request vẫn có thể tới trong vài giây **sau** SIGTERM, vì việc cập nhật routing chạy đua với tín hiệu. Thứ hai, toàn bộ quá trình shutdown của bạn phải xong trong khoảng ân hạn (grace period)."),
        h3("Bảo đảm Node.js thật sự nhận được tín hiệu"),
        code("dockerfile", `
# Bad: npm becomes PID 1 and does not forward SIGTERM reliably to node
CMD ["npm", "start"]

# Good: node is PID 1 and receives the signal itself
CMD ["node", "src/server.js"]

# Also good: a tiny init forwards signals and reaps zombies (or docker run --init)
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "src/server.js"]`, "Dockerfile"),
        callout("warning", "PID 1 bỏ qua những tín hiệu mà nó không có handler",
            "Kernel Linux không áp dụng hành động mặc định 'terminate' cho PID 1. Một tiến trình Node.js chạy với vai trò PID 1 mà không có listener SIGTERM sẽ cứ chạy tiếp cho tới khi SIGKILL tới sau 30 giây - khi đó mỗi lần deploy mất 30 s cho mỗi pod và vẫn kết thúc bằng một lần kill cứng."),

        h2("3. Trình tự shutdown"),
        p("Một graceful shutdown là một thứ tự các bước cố định. Mỗi bước chỉ bắt đầu khi không còn thứ gì đứng trước nó có thể vẫn cần tới tài nguyên mà nó giải phóng."),
        image("shutdown-sequence", {
            alt: "Dòng thời gian sau SIGTERM: chuyển sang không sẵn sàng, chờ vài giây, server.close, drain các request đang bay với deadline 20 giây, đóng các pool database và Redis, exit 0 - tất cả trước SIGKILL ở giây thứ 30.",
            caption: "Ngừng nhận việc mới, làm xong việc cũ, rồi giải phóng tài nguyên - và xong trước khi khoảng ân hạn kết thúc.",
        }),
        code("javascript", `
const { setTimeout: sleep } = require("node:timers/promises");

let shuttingDown = false;
const isShuttingDown = () => shuttingDown; // read by the /readyz handler (section 5)

async function onSignal(signal) {
    if (shuttingDown) return;           // second SIGTERM / Ctrl+C: already on it
    shuttingDown = true;
    logger.info({ signal }, "shutdown: started");

    await sleep(5_000);                 // 1-2. unready, let routing catch up

    const { drained } = await drainHttp(server, { deadlineMs: 20_000 }); // 3-4. close + drain
    logger.info({ drained }, "shutdown: http drained");

    await Promise.allSettled([db.end(), redis.quit()]); // 5. pools last
    logger.info("shutdown: done");
    process.exitCode = 0;               // 6. let the loop empty, or process.exit(0) after flushing logs
}

process.on("SIGTERM", onSignal);
process.on("SIGINT", onSignal);`, "src/shutdown.js"),
        p("`drainHttp` là trái tim của nó và là phần dễ làm sai - bạn sẽ sửa một phiên bản hỏng ở mục kế tiếp. Hãy tính ngân sách thời gian một cách tường minh: 5 s chờ + 20 s drain + dọn dẹp pool phải nằm dưới khoảng ân hạn 30 s."),
        callout("tip", "Sleep trong preStop hoặc trong app - đừng vô tình làm cả hai",
            "Một hook preStop như sleep 5 làm trễ chính SIGTERM, và thời gian của nó bị tính vào khoảng ân hạn. Hãy đặt khoảng chờ hoặc trong preStop (hữu ích khi không sửa được app) hoặc trong handler, và tính nó vào terminationGracePeriodSeconds."),

        h2("4. Drain các request đang bay với một deadline"),
        p("`server.close(callback)` là primitive để drain trong `node:http`: nó ngừng chấp nhận connection mới và gọi callback khi mọi connection hiện có đã kết thúc. Chờ callback đó chính là điều giữ pool sống cho các request vẫn đang chạy."),
        p("Có hai thứ có thể khiến callback đó không bao giờ được gọi:"),
        bullets([
            "**Connection keep-alive.** Một socket keep-alive rỗi vẫn được tính là một connection đang mở. Từ Node.js 19, `server.close()` cũng đóng các socket rỗi; trên Node.js 18 hãy tự gọi `server.closeIdleConnections()`. Các socket keep-alive đang bận sẽ đóng sau response hiện tại của chúng - đặt header `Connection: close` trong lúc shutdown bảo client đừng tái sử dụng chúng.",
            "**Request bị kẹt.** Một lệnh gọi upstream bị treo có thể giữ một request sống trong nhiều phút. Đó là lý do việc drain cần một **deadline**: khi nó hết hạn, `server.closeAllConnections()` destroy những gì còn lại, callback của close được gọi và quá trình shutdown tiếp tục.",
        ]),
        code("javascript", `
// While shutting down, ask clients not to reuse the connection for the next request.
app.use((req, res, next) => {
    if (isShuttingDown()) res.setHeader("Connection", "close");
    next();
});

// Behind an AWS ALB (idle timeout 60 s): keep sockets open longer than the LB does,
// otherwise Node closes a socket the LB is about to reuse -> sporadic 502s.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;`, "src/server.js"),
        p("Bản thân timer của deadline cũng cần cẩn thận: khi việc drain xong sớm, hãy clear nó - một timer bị bỏ quên giữ tiến trình sống và gọi `closeAllConnections()` rất lâu sau khi quá trình shutdown đã hoàn tất."),
        challenge("chal_fix_nhp_412", "server.close() trả về trước khi bất cứ thứ gì được drain. Biến callback của nó thành thứ bạn có thể await, và giữ db.end() ở phía sau nó."),

        h2("5. Probe readiness và liveness"),
        p("Kubernetes hỏi hai câu hỏi khác nhau, và lẫn lộn chúng gây ra sự cố ngừng dịch vụ:"),
        bullets([
            "**Readiness** - pod này có nên nhận traffic ngay lúc này không? Khi nó fail, pod bị gỡ khỏi Service, không có gì bị restart. Hãy cho nó fail trong lúc khởi động, trong lúc shutdown và trong lúc một dependency bắt buộc không truy cập được.",
            "**Liveness** - tiến trình này có hỏng tới mức không cứu được không? Khi nó fail, container bị restart. Chỉ kiểm tra những thứ mà một lần restart sửa được: tiến trình có trả lời, event loop không bị kẹt.",
        ]),
        code("javascript", `
// Liveness: the process is up and its event loop answers. No dependencies here.
app.get("/livez", (req, res) => res.status(200).send("ok"));

// Readiness: can this pod serve a payment right now?
app.get("/readyz", async (req, res) => {
    if (isShuttingDown()) return res.status(503).send("shutting down");
    try {
        await withTimeout(db.query("SELECT 1"), 500); // short timeout: a probe must answer fast
        res.status(200).send("ready");
    } catch {
        res.status(503).send("database unavailable");
    }
});`, "src/health.js"),
        code("yaml", `
spec:
  terminationGracePeriodSeconds: 30
  containers:
    - name: payments-api
      image: registry.example.com/payments-api:1.42.0
      ports:
        - containerPort: 3000
      readinessProbe:
        httpGet: { path: /readyz, port: 3000 }
        periodSeconds: 2
        failureThreshold: 1
      livenessProbe:
        httpGet: { path: /livez, port: 3000 }
        periodSeconds: 10
        failureThreshold: 3      # restart only after ~30 s of no answer
      startupProbe:
        httpGet: { path: /livez, port: 3000 }
        failureThreshold: 30     # up to 60 s to boot before liveness takes over
        periodSeconds: 2`, "k8s/deployment.yaml"),
        callout("warning", "Một dependency trong liveness sẽ restart toàn bộ dàn pod",
            "Nếu /livez ping database, một lần failover của database khiến mọi pod fail liveness cùng một lúc. Kubernetes restart tất cả, chúng kết nối lại cùng lúc và database hứng một thundering herd đúng lúc nó yếu nhất."),
        challenge("chal_quiz_nhp_411"),

        h2("6. Checklist"),
        bullets([
            "Chạy `node` với vai trò PID 1 (hoặc sau tini / `--init`) và đăng ký handler cho SIGTERM và SIGINT.",
            "Khi có SIGTERM: cho readiness fail, chờ vài giây để routing bắt kịp, rồi `server.close()`.",
            "Await callback của close trước khi đụng tới các pool; cắt các request bị kẹt bằng `closeAllConnections()` sau một deadline, và clear timer đó khi drain sạch.",
            "Đóng các pool DB và Redis sau cùng, rồi thoát với code 0 - tất cả nằm gọn trong `terminationGracePeriodSeconds`.",
            "Xử lý keep-alive: đóng các socket rỗi, `Connection: close` trong lúc shutdown, `keepAliveTimeout` cao hơn idle timeout của load balancer.",
            "Readiness kiểm tra các dependency với timeout ngắn; liveness chỉ kiểm tra tiến trình. Biến SIGTERM thứ hai thành một no-op.",
        ]),
    ],
});
