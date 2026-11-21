// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Đặc quyền tối thiểu cho agent: lệnh nào được chạy",
    description:
        "Một coding agent chạy migration rồi chạy bộ kiểm thử trên database production, vì DATABASE_URL trong terminal dùng để khởi động nó vẫn trỏ tới đó. Bạn sẽ học vì sao đặc quyền tối thiểu cho agent bắt đầu từ những gì agent có thể chạm tới (thông tin xác thực, mạng, file) rồi mới đến những lệnh nó được gõ, cách viết một chính sách lệnh tách dòng lệnh theo đúng cách shell làm, vì sao deny phải thắng allow, và cách kiểm thử chính sách như mọi code khác.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Thứ Hai lúc 14:02, một coding agent đang làm task \"add a level column to courses\" đã chạy npm run migrate rồi npm test. Lập trình viên đã khởi động agent từ một terminal mà DATABASE_URL vẫn trỏ tới database production, còn sót lại từ một báo cáo hằng tuần sáng hôm đó. Migration được áp dụng lên production, và phần thiết lập kiểm thử, vốn truncate bảng enrollments và progress trước mỗi lần chạy, cũng làm rỗng chúng trên production. Khôi phục từ bản sao lưu hằng đêm cùng write-ahead log mất 70 phút, và nền tảng ở chế độ chỉ đọc trong suốt thời gian đó.",
    },

    content: [
        h2("1. Sự cố: agent làm đúng những gì được yêu cầu"),
        p("Không có gì trong kế hoạch của agent là sai. Task ghi \"thêm cột `level` vào `courses`, điền dữ liệu cho nó, và làm cho kiểm thử catalog qua\". Một lập trình viên cũng sẽ làm đúng ba bước đó: viết migration, chạy nó, chạy kiểm thử. Audit log của harness agent cho thấy chúng theo thứ tự:"),
        code("text", `
14:01:57  agent  write  db/migrations/20261019_add_course_level.sql
14:02:11  agent  run    npm run migrate          verdict: allow (auto-approved: "npm run *")
          > node scripts/migrate.mjs
          Connected to db.prod.codedev.internal:5432/codedev
          Applied 20261019_add_course_level.sql (12 ms)
14:02:13  agent  run    npm test                 verdict: allow (auto-approved: "npm test")
          > vitest run
          tests/setup.ts: migrate + truncate enrollments, progress
          Test Files  38 passed (38)
14:03:40  agent  done   "Added the level column, all 214 tests pass."`, "agent-audit.log"),
        p("Agent báo thành công, và từ góc nhìn của nó thì nó đúng: mọi lệnh đều thoát với mã 0. Vấn đề không nằm ở một lệnh riêng lẻ nào. Nó nằm ở những gì các lệnh đó có thể **chạm tới**. Agent chạy với môi trường của lập trình viên, và môi trường đó chứa một connection string production."),
        code("bash", `
$ echo $DATABASE_URL
postgres://app:***@db.prod.codedev.internal:5432/codedev

$ grep -n "DATABASE_URL" tests/setup.ts scripts/migrate.mjs
tests/setup.ts:4:     await migrate(process.env.DATABASE_URL);
tests/setup.ts:5:     await truncateTables(process.env.DATABASE_URL, ["enrollments", "progress"]);
scripts/migrate.mjs:9: const pool = new Pool({ connectionString: process.env.DATABASE_URL });`, "terminal"),

        h2("2. Đọc bằng chứng trước khi sửa bất cứ thứ gì"),
        p("Hai phép kiểm tra nhanh xác nhận các lệnh đã nói chuyện với database nào. Database production ghi lại tên ứng dụng client và địa chỉ của mọi phiên, còn bảng migration ghi lại thời điểm mỗi migration được áp dụng:"),
        code("sql", `
-- on the production database
SELECT version, applied_at
FROM schema_migrations
ORDER BY applied_at DESC
LIMIT 2;
--  version                      | applied_at
--  20261019_add_course_level    | 2026-10-19 14:02:11+07
--  20261002_add_hint_events     | 2026-10-02 09:30:44+07

SELECT count(*) FROM enrollments;   -- 0 (was 48,212 at the 03:00 backup)`, "psql"),
        p("Truy vấn đầu tiên chứng minh migration không được áp dụng bởi pipeline release (vốn chạy vào ban đêm) mà vào lúc 14:02, đúng phút agent chạy nó. Truy vấn thứ hai cho thấy thiệt hại do phần thiết lập kiểm thử gây ra. Cùng với audit log, chúng trả lời câu hỏi duy nhất quan trọng cho bản sửa: **agent có thông tin xác thực production, và mọi lệnh nó chạy đều thừa hưởng chúng**."),
        callout("info", "Sửa tầm với, không sửa cái tên",
            "Phản ứng đầu tiên trước một sự cố như vậy là viết một quy tắc về chính lệnh đã gây hại. Trước khi viết, hãy liệt kê mọi đường mà môi trường có thể chạm tới production: từng script, phần thiết lập kiểm thử và CLI đọc DATABASE_URL hoặc một token. Nếu danh sách dài hơn quy tắc, quy tắc đó không phải là bản sửa."),

        h2("3. Đặc quyền tối thiểu: agent chạm tới được gì, rồi mới đến nó được gõ gì"),
        p("**Đặc quyền tối thiểu** nghĩa là chỉ cấp cho một tiến trình đúng quyền truy cập nó cần cho task của nó, không gì khác. Với một người, đó là một database role hoặc một IAM policy. Với coding agent cũng là ý tưởng đó, kèm một điểm khác: agent tự quyết định lúc chạy sẽ chạy lệnh nào, nên bạn không thể liệt kê trước mọi lệnh. Bạn giới hạn agent theo từng lớp, từ đáng tin cậy nhất đến kém nhất:"),
        numbered([
            "**Nó chạm tới được gì.** Môi trường agent chạy không chứa thông tin xác thực production, không có token quản trị cloud, không có SSH key vào server. Một database kiểm thử, một tài khoản sandbox và token chỉ đọc ở nơi cần đọc thứ gì đó. Một lệnh không chạm tới được production thì không thể làm hỏng nó, dù tên nó là gì.",
            "**Nó chạy ở đâu.** Một sandbox: container, dev container, VM hoặc CI runner, có mount repository và gần như không có gì khác. Truy cập mạng giới hạn ở những gì task cần (package registry, database kiểm thử). Nhiều công cụ agent có thể chạy lệnh trong một kiểu sandbox nào đó; nó mạnh đến đâu, và có được bật mặc định hay không, khác nhau theo công cụ và phiên bản, nên hãy xem tài liệu hiện hành của công cụ bạn dùng.",
            "**Nó được chạy gì mà không cần hỏi.** Một chính sách lệnh: một allow list ngắn gồm các lệnh an toàn để tự chạy (kiểm thử, lint, type check, build), một deny list cho các lệnh nguy hiểm, và \"hỏi một người\" cho mọi thứ còn lại.",
            "**Một người phê duyệt gì.** Các phán quyết \"ask\", và lần merge ở cuối. Con người là lớp cuối cùng, không phải lớp đầu tiên: nếu mọi lệnh đều cần phê duyệt, mọi người sẽ bắt đầu phê duyệt mà không đọc.",
        ]),
        p("Sự cố chỉ có lớp 3 và không có gì khác. Bản sửa là lớp 1: giờ agent được khởi động bởi một script dựng môi trường của nó từ đầu, với `DATABASE_URL` trỏ tới một database kiểm thử local. Chính sách lệnh vẫn được giữ, nhưng là tuyến phòng thủ thứ hai."),
        h3("Khi nào không nên thêm quy tắc"),
        p("Một chính sách có cái giá của nó. Mỗi lần \"ask\" làm gián đoạn lập trình viên; sau vài chục lần gián đoạn mỗi ngày, phê duyệt trở thành phản xạ và lớp đó không còn bảo vệ được gì. Giữ allow list đủ rộng cho vòng lặp bình thường của agent (sửa, kiểm thử, lint, type check, build) và dành các quy tắc deny cho số ít thứ tốn kém hoặc không thể đảo ngược: xóa bên ngoài workspace, mọi thứ chạm tới production, xuất bản package, viết lại lịch sử dùng chung, chạy code tải về từ internet. Nếu bạn thấy mình viết hàng chục quy tắc cho một repository, có lẽ sandbox đang quá mở."),
        callout("warning", "Cài đặt của công cụ thay đổi: hãy xem tài liệu, không phải một bài blog",
            "Các coding agent như Claude Code, Codex CLI, Copilot agent mode và Cursor đều có cách nào đó để phê duyệt lệnh trước khi chạy, phê duyệt trước một số lệnh, và chạy ở chế độ hạn chế hơn. Tên các chế độ này, giá trị mặc định và nơi lưu cài đặt khác nhau giữa các công cụ và thay đổi giữa các phiên bản. Bài học này mô tả ý tưởng; hãy đọc tài liệu hiện hành của công cụ bạn dùng trước khi dựa vào bất kỳ cài đặt cụ thể nào."),

        challenge("chal_quiz_acp_311"),

        h2("4. Chính sách lệnh trước hết là một bộ phân tích cú pháp"),
        p("Harness đầu tiên trên CodeDev kiểm tra lệnh bằng `startsWith`. Cách đó coi một dòng lệnh là một chuỗi mờ đục duy nhất, nhưng shell thì không: nó tách dòng thành nhiều lệnh nối với nhau bằng toán tử, bỏ dấu nháy, mở rộng biến rồi mới khởi động từng chương trình. Một chính sách không tách dòng theo cùng cách sẽ phán xét một lệnh khác với lệnh sẽ thực sự chạy."),
        code("text", `
line:      CI=1 npm run lint && echo "lint ok; next" | tee lint.log
           |------ segment 1 ------|  |--- segment 2 ---| |- segment 3 -|
operators:                         &&                   |
segment 1: assignments [CI=1]   program npm   args [run, lint]
segment 2: program echo         args ["lint ok; next"]   (the ; is inside quotes: text, not an operator)
segment 3: program tee          args [lint.log]          (reached through a pipe)`, "how the shell reads it"),
        p("Ba hệ quả cho chính sách:"),
        bullets([
            "**Phán xét mọi đoạn, và để deny thắng.** Một dòng chỉ an toàn bằng đoạn nguy hiểm nhất của nó. `npm test && <anything>` không được phép chỉ vì nó bắt đầu bằng `npm test`.",
            "**Dấu nháy thay đổi chỗ một từ kết thúc.** Toán tử trong dấu nháy là văn bản; các phần có nháy nằm sát nhau tạo thành một từ, nên `np\"m\"` là chương trình `npm`. Một chính sách so khớp trên chuỗi thô có thể bị lừa theo cả hai chiều.",
            "**Có những thứ không thể phán xét tĩnh.** Command substitution (`$(...)` hoặc backtick) chạy một lệnh khác mà output của nó trở thành một phần của lệnh này; chính sách không thể biết nó sẽ là gì, nên từ chối. Các biến như `$HOME` trong một đường dẫn cũng tương tự: chính sách không thấy được giá trị của chúng, nên một lệnh xóa nhắm vào đó bị coi là nằm ngoài workspace.",
        ]),
        p("Đây là một lexer đơn giản hóa, không phải bộ phân tích cú pháp shell đầy đủ. Shell thật còn có redirection, here-document, alias, function, globbing và nhiều thứ khác. Hai quy tắc giữ cho sự đơn giản hóa này an toàn: khi chính sách không hiểu điều gì, câu trả lời của nó là \"ask\" hoặc \"deny\", không bao giờ là \"allow\"; và chính sách không phải lớp duy nhất, vì sandbox và việc thiếu thông tin xác thực vẫn giữ vững khi bộ phân tích sai."),

        h2("5. Ví dụ minh họa: khởi động agent với một môi trường do bạn chọn"),
        p("Lớp 1 bằng code. Harness không còn truyền `process.env` cho các lệnh của agent. Nó dựng một môi trường nhỏ từ một danh sách tường minh, từ chối khởi động khi một giá trị trỏ tới một host production, và chạy từng lệnh đã được phê duyệt trong workspace với môi trường đó:"),
        code("typescript", `
// harness/agentEnv.ts
import { spawnSync } from "node:child_process";

const PRODUCTION_HOSTS = ["db.prod.codedev.internal", "api.codedev.test", "app.codedev.test"];

export function buildAgentEnv(source: NodeJS.ProcessEnv): Record<string, string> {
    const env: Record<string, string> = {
        PATH: source.PATH ?? "/usr/local/bin:/usr/bin:/bin",
        HOME: "/workspace/.agent-home",           // not the developer's home: no ~/.ssh, no ~/.aws
        CI: "1",
        DATABASE_URL: "postgres://app:app@localhost:5432/codedev_test",
    };
    for (const [name, value] of Object.entries(env)) {
        const lower = value.toLowerCase();
        const host = PRODUCTION_HOSTS.find((h) => lower.includes(h));
        if (host) throw new Error(\`agent env: \${name} points at production host \${host}\`);
    }
    return env;
}

export function runApproved(command: string, env: Record<string, string>) {
    // the command has already passed the policy; it still runs with the agent's env, not ours
    return spawnSync("bash", ["-c", command], { cwd: "/workspace/codedev", env, encoding: "utf8", timeout: 600_000 });
}`, "agentEnv.ts"),
        p("Hai chi tiết quan trọng. Môi trường là một allow list các biến, không phải `process.env` trừ đi vài cái tên: một secret mới được thêm vào shell của lập trình viên tháng sau vẫn mặc định nằm ngoài. Và `HOME` trỏ tới một thư mục rỗng, nên các công cụ đọc thông tin xác thực từ thư mục home (CLI của cloud, SSH, package registry) không tìm thấy gì."),
        p("Giờ đến lớp 3, chính chính sách. Cấu hình của nó ngắn và nằm trong repository, cạnh các file hướng dẫn từ bài 1.3:"),
        code("json", `
{
  "allow": ["npm test", "npm run test", "npm run lint", "npm run typecheck", "npm run build",
            "npx tsc --noEmit", "npx vitest run", "git status", "git diff", "git log"],
  "productionHosts": ["db.prod.codedev.internal", "api.codedev.test", "app.codedev.test"],
  "deny": ["delete outside the workspace", "anything that names production", "package publishing",
           "force push", "piping into a shell", "command substitution"],
  "otherwise": "ask"
}`, "agent-policy.json"),
        p("Viết hàm áp dụng nó. Bài tập cho bạn các quy tắc lexer chính xác và thứ tự của các quy tắc; nó kiểm tra dấu nháy, chuỗi lệnh, pipe, tiền tố biến môi trường, dòng sai định dạng và một log phiên dài:"),
        challenge("chal_coding_acp_312"),

        h2("6. Cách xác minh các rào chắn"),
        bullets([
            "**Kiểm thử chính sách như code.** Một bảng các dòng lệnh và phán quyết mong đợi, chạy trong CI: các lệnh từ audit log agent của chính bạn, các lệnh của sự cố, và những lệnh hiểm hóc (toán tử trong dấu nháy, `$(...)`, một `&&` ở cuối). Khi ai đó nới rộng allow list, một kiểm thử cho thấy chính xác cái gì vừa được cho phép.",
            "**Chứng minh môi trường từ bên trong sandbox.** Yêu cầu agent (hoặc một script trong cùng môi trường) chạy `printenv | grep -i -E \"prod|token|secret|key\"` và `psql \"$DATABASE_URL\" -c \"select current_database()\"`. Lệnh đầu không được in ra gì, lệnh thứ hai phải in `codedev_test`.",
            "**Cài một canary.** Đặt một URL production giả vào shell của lập trình viên và khởi động agent qua harness: `buildAgentEnv` phải từ chối khởi động, hoặc biến đó phải vắng mặt bên trong sandbox.",
            "**Đọc audit log.** Mọi phán quyết cùng quy tắc của nó. Đếm số lần ask mỗi ngày: nếu tăng lên, allow list quá hẹp và việc phê duyệt đang thành phản xạ; nếu một quy tắc deny không bao giờ kích hoạt, hãy kiểm tra xem nó còn khớp với những gì agent thực sự gõ không.",
            "**Kiểm tra cả phía database.** Role mà môi trường phát triển và agent dùng thậm chí không được đăng nhập được vào production. Một lệnh `psql` thất bại từ sandbox tới host production là bảo đảm tốt hơn bất kỳ quy tắc nào về tên lệnh.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chặn đúng cái lệnh đã gây chuyện.** Một quy tắc chặn một tên lệnh vẫn để lọt mọi lệnh khác đọc cùng thông tin xác thực. Cách nhận ra: hỏi \"lệnh đó đã dùng thông tin xác thực hay đường mạng nào?\" và grep repository tìm mọi script dùng nó.",
            "**So khớp chuỗi thô.** `startsWith(\"npm run lint\")` phê duyệt `npm run lint; git push -f origin main`. Cách nhận ra: đưa cho chính sách một dòng có `&&`, `;` và một toán tử trong dấu nháy; nếu phán quyết chỉ dựa vào từ đầu tiên, bộ phân tích cú pháp đang thiếu.",
            "**Allow trước deny.** Một chính sách trả về ngay ở quy tắc allow đầu tiên sẽ để `npm run build --production` lọt qua vì nó bắt đầu giống một lệnh build. Cách nhận ra: một kiểm thử mà tiền tố được phép mang theo cờ production vẫn phải bị deny.",
            "**Thừa hưởng môi trường của lập trình viên.** Agent nhận `process.env`, cùng token cloud, SSH agent và URL production. Cách nhận ra: in môi trường từ bên trong phiên agent; thứ gì bạn sẽ không dán vào một issue công khai thì không thuộc về nơi đó.",
            "**Hỏi về mọi thứ.** Bốn mươi lời nhắc phê duyệt mỗi ngày tập cho mọi người thói quen nhấn Enter. Cách nhận ra: đếm số lần ask mỗi phiên trong audit log và nới rộng allow list cho những lệnh nhàm chán, an toàn.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Đặc quyền tối thiểu cho một agent bắt đầu từ những gì nó chạm tới được: không có thông tin xác thực hay key production trong môi trường của nó, một workspace trong sandbox, mạng bị giới hạn. Bộ lọc lệnh là lớp thứ hai, không phải bản sửa.",
            "Một chính sách lệnh phải đọc dòng lệnh theo cách shell sẽ đọc: tách theo toán tử nằm ngoài dấu nháy, phán xét mọi đoạn, để deny thắng ask và ask thắng allow, và từ chối những gì nó không phán xét được.",
            "Giữ allow list ở mức vòng lặp bình thường của agent, dành các quy tắc deny cho những thứ tốn kém và không thể đảo ngược, và kiểm thử chính sách cùng môi trường như mọi code khác.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Anthropic, tài liệu Claude Code (các trang overview, security và permissions) - code.claude.com/docs/en/overview",
            "AGENTS.md, một định dạng dùng chung cho hướng dẫn repository dành cho coding agent - agents.md",
            "Saltzer và Schroeder, \"The Protection of Information in Computer Systems\" (1975): nguyên tắc đặc quyền tối thiểu",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Xuất các lệnh trong một tuần của agent bạn dùng (hầu hết công cụ đều có thể hiển thị hoặc ghi log chúng) và chạy chúng qua chính sách từ bài tập. Lệnh nào phải hỏi nhiều nhất? Quy tắc deny nào không bao giờ kích hoạt? Sau đó khởi động agent một lần qua một script như buildAgentEnv và kiểm tra từ bên trong phiên rằng printenv không hiện thứ gì bạn không muốn một agent dùng."),
    ],
});
