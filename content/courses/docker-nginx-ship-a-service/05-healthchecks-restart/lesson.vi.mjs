// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Healthcheck và restart policy báo đúng trạng thái",
    description:
        "api của Rice Rocket báo là healthy trong khi Postgres đã sập, và vào giờ cao điểm buổi trưa health check của nó treo cho tới khi Docker đánh dấu nó unhealthy và một watchdog restart nó liên tục. Bạn sẽ học healthcheck và restart policy của Docker thực sự phản ứng với điều gì, rồi viết lại health handler để nó kiểm tra database có timeout, chạy các bước kiểm tra song song và tách dependency thiết yếu khỏi dependency tùy chọn.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "api, Postgres và job migration chạy bằng Compose trên một VPS (bài 4). Hai sự cố trong một tuần: trong lúc Postgres ngừng hoạt động, /health vẫn trả 200, nên deploy gate và load balancer cứ gửi đơn hàng tới một api làm hỏng mọi đơn; vào giờ cao điểm buổi trưa, health handler chờ database 30 s, container chuyển sang unhealthy, và một watchdog autoheal restart nó hết lần này đến lần khác, mỗi lần làm rơi các đơn hàng đang xử lý.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là toàn bộ câu chuyện về health của api hiện nay, trong image và trong file compose:"),
        code("typescript", `
// src/health.ts
app.get("/health", async (_req, res) => {
    let db = "up";
    try { await pool.query("select 1"); } catch { /* log and keep serving */ }
    await queue.ping();
    res.status(200).json({ status: "ok", checks: { db } });
});`, "src/health.ts"),
        code("yaml", `
  api:
    image: rice-rocket/api:1.0.0
    restart: always
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
  autoheal:                     # restarts any container Docker marks unhealthy
    image: willfarrell/autoheal
    environment:
      AUTOHEAL_CONTAINER_LABEL: all
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock`, "compose.yaml (excerpt)"),
        p("Handler nuốt lỗi database, nên nó báo 200 trong khi đơn hàng thất bại. Khi pool bị bão hòa, `select 1` chờ 30 s, probe bị timeout, và watchdog restart một container đang bận phục vụ giờ cao điểm. Cả hai vấn đề nằm ở thứ mà bước kiểm tra đo và ai hành động dựa trên nó."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Docker tin vào exit code.** Một `healthcheck` chạy `test` bên trong container sau mỗi `interval`. Thoát với mã 0 là đạt, mọi mã khác (hoặc không trả lời trong `timeout`) là thất bại. Sau `retries` lần thất bại liên tiếp, trạng thái là `unhealthy`; các lần thất bại trong `start_period` không được tính. Mặc định: interval 30s, timeout 30s, 3 lần retry, không có start period.",
            "**Bước kiểm tra chỉ trung thực bằng /health.** Docker không nhìn thấy database của bạn. Nếu handler trả 200 mà không hỏi Postgres, `healthy` chỉ có nghĩa là \"HTTP server có trả lời\" và không gì hơn.",
            "**Thiết yếu và tùy chọn.** api không thể nhận đơn hàng nếu thiếu Postgres: db sập nghĩa là 503. Queue thông báo chỉ làm chậm tin nhắn push: queue sập nghĩa là 200 kèm `degraded`, để api vẫn ở trong vòng phân phối traffic.",
            "**Mỗi bước kiểm tra có một ngân sách thời gian, và các bước chạy cùng lúc.** Một lần ping không có timeout khiến /health chậm bằng dependency chậm nhất. Hãy cho mỗi lần ping chạy đua với một bộ đếm thời gian ngắn hơn `timeout` của probe, và bắt đầu tất cả cùng lúc để tổng thời gian bằng bước kiểm tra chậm nhất, không phải tổng của chúng.",
            "**Restart policy phản ứng với việc thoát, không phải với health.** `no` (mặc định), `on-failure[:N]` (chỉ khi thoát với mã khác 0), `always`, và `unless-stopped` (giống `always`, nhưng container bạn dừng bằng tay vẫn ở trạng thái dừng sau khi daemon restart). Docker thuần và Compose không bao giờ restart container vì nó unhealthy. Những bên đọc trạng thái health mới quyết định: `depends_on: service_healthy` của Compose, deploy gate ở bài 8, hoặc một watchdog bạn thêm vào.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Chia việc ra: handler nói thật với một ngân sách thời gian cho mỗi bước kiểm tra, Docker đọc nó, và chỉ việc tiến trình thoát mới kích hoạt restart. Handler giao việc cho một module `checkHealth(deps, opts)`, chính là thử thách bên dưới:"),
        code("typescript", `
// src/health.ts
import { checkHealth } from "./checkHealth.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms).unref());

app.get("/health", async (_req, res) => {
    const { status, body } = await checkHealth(
        { db: { ping: () => pool.query("select 1") }, queue: { ping: () => queue.ping() } },
        { timeoutMs: 1000, sleep },          // well under the 3 s probe timeout
    );
    res.status(status).json(body);
});`, "src/health.ts"),
        p("Các response mà deploy gate và healthcheck sẽ thấy:"),
        code("json", `
200 {"status":"ok","checks":{"db":"up","queue":"up"}}
200 {"status":"degraded","checks":{"db":"up","queue":"timeout"}}
503 {"status":"down","checks":{"db":"down","queue":"up"}}`, "GET /health"),
        p("Trong file compose, cho probe một timeout lớn hơn ngân sách của handler, một start period cho lúc khởi động, và chỉ restart khi tiến trình thoát. Watchdog autoheal bị bỏ đi: restart api không làm Postgres sống lại."),
        code("yaml", `
  db:
    restart: unless-stopped
    # healthcheck from lesson 4 (pg_isready)

  api:
    image: rice-rocket/api:1.0.0
    restart: unless-stopped
    healthcheck:
      # node:24-slim has no curl or wget; Node 24 has fetch built in
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
      interval: 10s
      timeout: 3s
      retries: 3
      start_period: 20s
      start_interval: 2s       # probe faster while booting (Docker Engine 25+)

  migrate:
    restart: "no"              # a one-shot job must not loop`, "compose.yaml (excerpt)"),
        callout("info", "Crash khi gặp lỗi không thể phục hồi",
            "Restart có ích khi tiến trình bị hỏng, không phải khi một dependency bị hỏng. Hãy để api thoát khi gặp lỗi nghiêm trọng (một unhandled rejection, một lỗi cấu hình lúc khởi động) và `unless-stopped` sẽ đưa nó trở lại; báo vấn đề của dependency qua /health và để những bên đọc trạng thái định tuyến vòng qua nó."),

        h2("Kiểm chứng"),
        code("bash", `
docker compose up -d
docker inspect --format '{{.State.Health.Status}}' rice-rocket-api-1     # healthy
curl -s -w ' %{http_code}\\n' 127.0.0.1:3000/health
# {"status":"ok","checks":{"db":"up","queue":"up"}} 200
docker compose stop db
curl -s -w ' %{http_code}\\n' 127.0.0.1:3000/health
# {"status":"down","checks":{"db":"down","queue":"up"}} 503   (within the 1 s budget, not 30 s)
# about 30 s later (3 failed probes, 10 s apart):
docker inspect --format '{{.State.Health.Status}} restarts={{.RestartCount}}' rice-rocket-api-1
# unhealthy restarts=0
docker compose start db                                                 # healthy again within one interval`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Ngân sách của handler dài hơn timeout của probe.** Với 5 s cho mỗi bước kiểm tra và `timeout: 3s`, Docker kill probe trước và bạn chỉ thấy `Health check exceeded timeout (3s)`, không bao giờ thấy 503 cho biết dependency nào thất bại. Đọc `.State.Health.Log` bằng `docker inspect`; giữ ngân sách của handler thấp hơn hẳn `timeout`.",
            "**`curl` trong healthcheck của một image slim.** `node:24-slim` không có cả curl lẫn wget, nên probe thất bại trước khi tới được api và container unhealthy ngay từ đầu. Lỗi nằm trong `.State.Health.Log`; hãy probe bằng `node -e` và fetch, hoặc một script nhỏ trong image.",
            "**Mọi dependency đều bị đánh dấu là thiết yếu.** Khi đó một service analytics hay queue chậm sẽ kéo cả api ra khỏi vòng phân phối traffic. Hãy liệt kê những gì mà thiếu nó thì request không thể được phục vụ; mọi thứ khác báo `degraded` với mã 200.",
        ]),

        challenge("chal_quiz_dkn_151"),
        p("Giờ hãy ghép health check lẽ ra phải có từ đầu. Trình soạn thảo bắt đầu từ handler hoàn chỉnh nhưng thiếu các khối chính; điền mỗi dòng `[ ]` bằng cách bấm vào một mảnh, hoặc kéo nó thả vào dòng đó trên máy tính. Các phiên bản có bug từ sự cố nằm lẫn trong các mảnh. Chạy code gọi nó với các dependency giả trên một đồng hồ giả và báo status, body và thời gian nó chạy."),
        challenge("chal_coding_dkn_152"),
    ],
});
