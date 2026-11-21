// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Một job deploy có health gate và rollback",
    description:
        "Job deploy của Rice Rocket báo xanh trong khi image 1.4.0 crash-loop suốt mười phút, và health check của nó vẫn qua với một lỗi 502. Bạn sẽ học điều gì làm một step thất bại, cách chờ phiên bản mới tự chứng minh nó ổn, cách rollback mà vẫn làm lần chạy thất bại, và cách một step chuyển kết quả cho các job sau; rồi ghép health gate mà job deploy chạy.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Job deploy từ bài 5 SSH vào VPS, pull ghcr.io/rice-rocket/api và chạy `docker compose up -d`. Bản release 1.4.0 đọc một biến mà production không đặt, crash khi khởi động và restart suốt mười phút, trong khi lần chạy Actions hiện dấu check xanh và không người trực nào được gọi.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là job deploy đã đưa 1.4.0 lên. Mọi step đều qua:"),
        code("yaml", `
  deploy:
    needs: build
    runs-on: ubuntu-24.04
    environment: production
    steps:
      - name: Roll out
        run: |
          ssh deploy@vps.ricerocket.vn "cd /srv/rice-rocket \\
            && TAG=\${{ github.sha }} docker compose pull api \\
            && TAG=\${{ github.sha }} docker compose up -d api"
      - name: Check health
        run: curl -s -o /dev/null -w '%{http_code}\\n' https://api.ricerocket.vn/health`, ".github/workflows/deploy.yml"),
        bullets([
            "`docker compose up -d` trả về ngay khi container mới được tạo; nó không chờ api lắng nghe, nên Roll out qua trong bốn giây.",
            "Check health in ra `502` (Nginx không có upstream nào trả lời) mà vẫn qua.",
            "Container 1.3.2 cũ đã biến mất, nên đơn hàng hỏng suốt mười phút cho tới khi ai đó mở app và thấy trang lỗi.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một step chỉ thất bại khi exit code khác 0.** Runner không đọc output. `curl -s` thoát với 0 cho mọi câu trả lời HTTP, kể cả 502; `curl -fsS` (hoặc `--fail-with-body`) thoát với 22 khi gặp 4xx hoặc 5xx. Một script phát hiện ra vấn đề phải thoát với mã khác 0.",
            "**Healthy nghĩa là phiên bản mới, nhiều lần liên tiếp.** Ngay sau `up -d`, container cũ vẫn có thể trả lời, Nginx có thể trả 502, và một container đang crash có thể trả lời một lần giữa hai lần restart. Hãy đếm số câu trả lời liên tiếp có status 200 *và* đúng phiên bản bạn đã đưa lên (api báo phiên bản đó ở `/health`, bài 5 của khóa Docker); mọi câu trả lời khác, một kết nối bị từ chối hay một timeout đều đặt lại bộ đếm.",
            "**Poll theo chu kỳ và có hạn chót.** Kiểm tra vài giây một lần cho tới khi đủ chuỗi liên tiếp hoặc quá hạn chót; chính hạn chót biến \"vẫn đang khởi động\" thành \"thất bại\".",
            "**Rollback, rồi thất bại.** Khi thất bại, đưa tag trước đó trở lại bằng cùng lệnh, rồi thoát với mã khác 0 để lần chạy chuyển đỏ, deployment được đánh dấu thất bại và cảnh báo được bắn ra. Một lần rollback thoát với 0 sẽ che giấu sự cố.",
            "**`$GITHUB_OUTPUT` và `$GITHUB_STEP_SUMMARY`.** Một step ghi các dòng `name=value` vào `$GITHUB_OUTPUT` (sau đó đọc dưới dạng `steps.<id>.outputs.name`) và Markdown vào `$GITHUB_STEP_SUMMARY` (hiện trên trang lần chạy). Các job khác chỉ thấy những gì job khai báo trong `outputs:`.",
            "**Các step sau một lỗi bị bỏ qua.** Một step không có `if:` chạy như `if: success()`. Một step dọn dẹp phải chạy sau lỗi cần `if: failure()`; đặt rollback bên trong script gate sẽ tránh được câu hỏi này.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Gate là một module Node nhỏ nằm cạnh file compose. Các side effect của nó đi vào qua `io`, nên cùng một code chạy được trên VPS và trong bài kiểm thử với đồng hồ giả:"),
        code("text", `
rice-rocket/app/
  deploy/
    gate.js         gateDeploy(): roll out, wait for health, roll back
    run-gate.mjs    wires io to ssh, fetch, $GITHUB_OUTPUT and $GITHUB_STEP_SUMMARY
  .github/workflows/deploy.yml`, "tree"),
        code("javascript", `
async function gateDeploy({ release, previous, policy }, io) {
    await io.rollout(release);
    const deadline = io.now() + policy.timeoutMs;
    let streak = 0;
    let checks = 0;
    while (streak < policy.okInARow && io.now() < deadline) {
        checks++;
        const answer = await io.health().catch(() => null);   // refused = down
        if (answer && answer.status === 200 && answer.version === release) streak++;
        else streak = 0;
        if (streak < policy.okInARow) await io.sleep(policy.intervalMs);
    }
    if (streak >= policy.okInARow) {
        io.output("deployed", release);
        return { status: "deployed", version: release, checks, exitCode: 0 };
    }
    await io.rollout(previous);
    io.output("rolled_back", "true");
    return { status: "rolled_back", version: previous, checks, exitCode: 1 };
}`, "deploy/gate.js (outline)"),
        p("`run-gate.mjs` biến các lời gọi `io` thành tác động thật và biến kết quả thành exit code. Trong repository, `gate.js` kết thúc bằng `export { gateDeploy };` (trình soạn thảo của thử thách bỏ dòng đó, vì trình chấm nạp hàm trực tiếp):"),
        code("javascript", `
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { gateDeploy } from "./gate.js";

const ssh = (cmd) => execFileSync("ssh", ["deploy@vps.ricerocket.vn", cmd], { stdio: "inherit" });
const io = {
    rollout: async (tag) => ssh(\`cd /srv/rice-rocket && TAG=\${tag} docker compose up -d api\`),
    health: async () => {
        const res = await fetch("https://api.ricerocket.vn/health", { signal: AbortSignal.timeout(3000) });
        return { status: res.status, version: res.ok ? (await res.json()).version : null };
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
    output: (name, value) => appendFileSync(process.env.GITHUB_OUTPUT, \`\${name}=\${value}\\n\`),
    summary: (line) => appendFileSync(process.env.GITHUB_STEP_SUMMARY, \`\${line}\\n\`),
};
const result = await gateDeploy({
    release: process.env.RELEASE,
    previous: process.env.PREVIOUS || null,
    policy: { intervalMs: 5000, timeoutMs: 120000, okInARow: 3 },
}, io);
process.exitCode = result.exitCode;`, "deploy/run-gate.mjs"),
        p("Job deploy chạy nó trong một step và công bố output của nó cho các job sau:"),
        code("yaml", `
  deploy:
    needs: build
    runs-on: ubuntu-24.04
    environment: production
    outputs:
      deployed: \${{ steps.gate.outputs.deployed }}
      rolled_back: \${{ steps.gate.outputs.rolled_back }}
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 24
      - name: Read the running tag
        id: current
        run: echo "tag=$(ssh deploy@vps.ricerocket.vn 'cat /srv/rice-rocket/TAG')" >> "$GITHUB_OUTPUT"
      - name: Roll out behind a health gate
        id: gate
        env:
          RELEASE: \${{ github.sha }}
          PREVIOUS: \${{ steps.current.outputs.tag }}
        run: node deploy/run-gate.mjs`, ".github/workflows/deploy.yml"),
        callout("info", "Vì sao rollback nằm trong script",
            "Một step rollback riêng cần `if: failure()`, và khi đó nó cũng chạy cả khi bản build hay SSH key hỏng và chưa có gì được đưa lên. Bên trong gate, rollback chạy đúng khi phiên bản mới đã được đưa lên mà không tự chứng minh được nó ổn, và step vẫn thoát với 1."),

        h2("Kiểm chứng"),
        code("bash", `
# Ship a release that crashes on boot (unset a required variable on staging first)
gh workflow run deploy.yml --ref main
gh run watch --exit-status        # exits non-zero: the run is red
# X deploy  Roll out behind a health gate
#   1.4.0 failed its health gate after 24 checks; rolled back to 1.3.2
#   Error: Process completed with exit code 1.
curl -fsS https://api.ricerocket.vn/health
# {"status":"ok","version":"1.3.2"}
gh run view --log | grep -E 'deployed=|rolled_back='`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Coi mọi 200 là healthy.** Trong vài giây sau `up -d`, container cũ hoặc một response được cache vẫn có thể trả 200, và gate đưa lên một phiên bản chưa bao giờ khởi động được. Phát hiện nó bằng cách log phiên bản của mọi câu trả lời; sửa bằng cách so `version` với release.",
            "**Timeout ngắn hơn một lần khởi động nguội.** Migration hay quá trình làm nóng JIT có thể lâu hơn hạn chót ở lần khởi động đầu tiên sau một thay đổi schema, và mọi lần deploy đều rollback. Hãy đọc thời gian khởi động từ `docker compose logs api` trên staging và đặt `timeoutMs` gấp hai hoặc ba lần con số đó.",
            "**Một lần rollback màu xanh.** Một gate khôi phục tag cũ rồi thoát với 0 để lại một lần chạy xanh, một deployment được đánh dấu thành công và không có cảnh báo nào. Hãy kiểm tra rằng một gate thất bại làm lần chạy chuyển đỏ trên staging trước khi dựa vào nó.",
        ]),

        challenge("chal_quiz_gha_171"),
        p("Giờ hãy ghép gate. Trình soạn thảo chứa `deploy/gate.js` nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình sai. Chạy code chấm module với một server chạy theo kịch bản và một đồng hồ giả: một vòng crash-loop, một container cũ vẫn trả lời, một lần restart chập chờn và một lần deploy đầu tiên."),
        challenge("chal_coding_gha_172"),
    ],
});
