// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "File hướng dẫn mà agent thực sự làm theo: AGENTS.md & CLAUDE.md",
    description:
        "AGENTS.md của CodeDev đã phình tới 903 dòng. Agent chạy những lệnh trong đó mà không còn tồn tại rồi tuyên bố đã xong việc, và bỏ qua đúng dòng duy nhất nói rằng không bao giờ được sửa một migration đã áp dụng. Bạn sẽ học điều gì làm một file hướng dẫn có tác dụng - ngắn, đúng, kiểm chứng được, riêng cho dự án, với các dòng \"không bao giờ\" kèm lý do và phương án thay thế - các công cụ phổ biến tìm những file này ở đâu, các file lồng theo thư mục giữ cho file gốc nhỏ ra sao, cách giữ file đồng bộ với CI, vì sao mọi quy tắc bắt buộc cũng cần một phép kiểm tra, và cách đo xem agent có làm theo file hay không.",

    scenario: {
        role: "Tech lead, nền tảng học CodeDev",
        problem:
            "Trong một sprint, ba phiên agent đã đi sai trong repository CodeDev. Một phiên chạy yarn test:unit, nhận \"Command not found\", và báo task đã xong sau khi \"review thay đổi thủ công\"; sau đó CI thất bại ở 6 kiểm thử. Một phiên làm theo dòng \"reset your test data with npm run db:reset\", viết từ khi script đó chỉ nạp lại fixture; ngày nay nó xóa và tạo lại toàn bộ database local, và một lập trình viên mất hai ngày dữ liệu kiểm thử nhập tay. Một phiên sửa một migration đã áp dụng dù dòng 712 của AGENTS.md nói không bao giờ được làm thế. File dài 903 dòng, ghép từ wiki cũ, hướng dẫn onboarding và một CONTRIBUTING.md năm 2024. Repository đã chuyển từ yarn sang npm và từ Jest sang Vitest trong năm 2025; file chưa bao giờ được cập nhật.",
    },

    content: [
        h2("1. Sự cố: một AGENTS.md 903 dòng"),
        p("Khóa học trước kết thúc bằng lời khuyên viết một file hướng dẫn ngắn và đúng. CodeDev từng có một file như vậy. Rồi nó phình ra. Mỗi sự cố thêm một đoạn, mỗi lập trình viên mới dán vào một mục từ wiki, và không ai xóa gì vì không ai chắc thứ gì vẫn còn cần. Một năm sau:"),
        code("bash", `
$ wc -l AGENTS.md
903 AGENTS.md

$ grep -n "^#" AGENTS.md | head -20
1:# CodeDev - Developer Guide
14:## History of the platform
61:## Getting started (2024)
140:## Code style
288:## Database
402:## Testing strategy
...
712:## Migrations - IMPORTANT`, "terminal"),
        p("Các phiên đi sai trong sprint này đều bắt nguồn từ file này, theo hai cách khác nhau: agent **làm theo** nó để rồi thất bại, và agent **không làm theo** nó ở đúng chỗ quan trọng."),

        h2("2. Đọc bằng chứng"),
        p("Phiên đầu tiên, rút gọn từ log của agent:"),
        code("text", `
read  AGENTS.md
run   yarn test:unit
      -> yarn: error Command "test:unit" not found.
run   yarn test
      -> yarn: error Command "test" not found.
done  "The unit test command is not available in this environment, so I
       reviewed the change manually. The refactoring is complete."`, "agent session log (excerpt)"),
        p("Agent đã làm đúng như dòng 66 của file nói. File sai, nên agent không có phản hồi nào dùng được, và nó dựa vào phán đoán của chính mình - đúng kiểu thất bại \"không có phản hồi\" ở bài 1.1. Một phép so sánh nhanh các lệnh trong file với các lệnh thực sự tồn tại cho thấy bao nhiêu phần của file là hư cấu:"),
        code("bash", `
$ grep -on "\\(yarn\\|npm run\\|npx\\) [a-z:-]*" AGENTS.md | sort -u -t: -k3 | head
66:yarn test:unit
71:yarn test:e2e
104:yarn dev
288:npm run db:reset
301:npm run db:seed:full
...
$ node -e "console.log(Object.keys(require('./package.json').scripts).join(' '))"
dev build start test lint typecheck verify db:verify db:migrate db:reset services:up`, "terminal"),
        p("Trong 14 lệnh khác nhau trong file, 9 lệnh không tồn tại hoặc không còn làm điều văn bản nói. Phiên thứ ba là kiểu thất bại còn lại: quy tắc không-bao-giờ có trong file, ở dòng 712, dưới một tiêu đề toàn chữ hoa, sau 700 dòng lịch sử và quy tắc style. Agent vẫn sửa migration. Một quy tắc chỉ tồn tại dưới dạng một câu nằm sâu trong một file dài là một hy vọng, không phải một lớp canh gác."),

        h2("3. Ý tưởng cốt lõi: feedforward và feedback"),
        p("File hướng dẫn là **feedforward**: nó định hình việc agent làm trước khi nó hành động. Kiểm thử, lint, kiểm tra kiểu và CI là **feedback**: chúng bắt được những gì nó đã làm. Cả hai đều thuộc harness bao quanh agent, và chúng thất bại theo những cách khác nhau:"),
        bullets([
            "**Feedforward rẻ và mềm.** Một dòng có thể cứu cả một lần thử sai, nhưng model có thể bỏ qua một dòng, nhất là trong một file dài nơi các dòng tranh nhau sự chú ý, hoặc mâu thuẫn nhau.",
            "**Feedback cứng và muộn.** Một phép kiểm tra thất bại không thể bị bỏ qua, nhưng nó chỉ kích hoạt sau khi việc đã làm xong, và chỉ với những gì nó kiểm tra.",
        ]),
        p("Vì vậy file chỉ có một nhiệm vụ: cho agent những gì nó cần để làm đúng **ngay lần đầu**. Và mọi quy tắc không bao giờ được vi phạm cũng có thêm một feedback - một phép kiểm tra, một quy tắc quyền, một bước CI - vì riêng file không thể đảm bảo nó. Trong khóa học này, bài 2.2 và 2.3 dựng phía feedback và chương 3 dựng phía quyền."),
        h3("Điều gì làm một dòng có tác dụng"),
        bullets([
            "**Ngắn.** Đặt một ngân sách và giữ nó: ở đây là 120 dòng cho file gốc và 40 cho một file lồng. Mỗi dòng bạn thêm làm mọi dòng khác dễ bị bỏ sót hơn một chút.",
            "**Đúng.** Mọi lệnh đều chạy được, mọi đường dẫn đều tồn tại. Một hướng dẫn sai còn tệ hơn một hướng dẫn bị thiếu, vì agent tin nó.",
            "**Kiểm chứng được.** Bạn có thể biết từ session log hay diff xem nó có được làm theo không. \"Run npm run verify before you say you are done\" kiểm chứng được; \"write clean, maintainable code\" thì không, và nó tiêu tốn sự chú ý mà chẳng được gì.",
            "**Riêng cho dự án này.** Những gì một lập trình viên giỏi không thể đoán từ code: helper múi giờ của người học, định dạng lỗi, lệnh chạy mọi thứ CI chạy. Không phải những gì formatter hay linter đã bắt buộc - linter chính là hướng dẫn cho những thứ đó.",
            "**Các dòng \"không bao giờ\" kèm lý do và phương án thay thế.** \"Never edit a migration that exists on main; add a new one instead (CI compares checksums of applied migrations).\" Lý do giúp agent nhận ra các trường hợp gần giống; phương án thay thế cho nó biết nên làm gì thay vì dừng lại hay ứng biến.",
        ]),
        h3("Các công cụ tìm ở đâu"),
        p("Điều này thay đổi nhanh, nên hãy coi danh sách là điểm xuất phát và xem tài liệu hiện hành của từng công cụ team bạn dùng:"),
        bullets([
            "**`AGENTS.md`** là một định dạng mở được ngày càng nhiều agent đọc. Định dạng này cho phép file lồng: một `AGENTS.md` trong thư mục con áp dụng cho công việc ở phần đó của cây thư mục, và file gần nhất với các file đang sửa được ưu tiên hơn file gốc.",
            "**`CLAUDE.md`** được Claude Code đọc khi bắt đầu phiên; file trong thư mục con được nạp khi nó làm việc ở đó, và một CLAUDE.md có thể import một file khác bằng tham chiếu (xem tài liệu memory của Claude Code để biết cú pháp). Các phiên bản gần đây cũng đọc `AGENTS.md` khi repository không có `CLAUDE.md`.",
            "**GitHub Copilot** đọc `.github/copilot-instructions.md`, hỗ trợ file hướng dẫn theo đường dẫn, và các tính năng agent của nó cũng đọc `AGENTS.md` - hãy kiểm tra cái nào áp dụng cho tính năng Copilot bạn dùng.",
            "**Cursor** có project rules trong thư mục riêng và cũng hỗ trợ `AGENTS.md` ở các phiên bản gần đây.",
        ]),
        p("Giữ **một nguồn dữ liệu gốc**. Viết nội dung trong `AGENTS.md`, và biến mọi file riêng của từng công cụ thành một dòng trỏ tới hoặc import nó. Hai bản sao duy trì bằng tay sẽ lệch nhau trong vài tuần, và rồi mỗi agent làm theo một phiên bản quy tắc khác nhau."),
        h3("Khi nào không đưa một thứ vào file"),
        bullets([
            "**Kiến thức cho một loại task.** Cách viết một bài học mới, cách thêm một nhà cung cấp thanh toán: đó là quy trình agent chỉ thỉnh thoảng cần, và nó thuộc về một skill được nạp khi liên quan (bài 2.1), hoặc một tài liệu mà file trỏ tới bằng đường dẫn.",
            "**Bất cứ thứ gì một công cụ bắt buộc được.** Thứ tự import, dấu nháy, độ dài dòng tối đa: đưa vào config linter. Một quy tắc có cả trong file lẫn trong linter lãng phí một dòng; một quy tắc chỉ có trong file thì chỉ thỉnh thoảng được làm theo.",
            "**Lịch sử và giải thích.** Vì sao nền tảng chuyển sang Vitest là chuyện thú vị; nó không giúp gì cho task tiếp theo.",
        ]),

        h2("4. Ví dụ minh họa: từ 903 dòng xuống 34"),
        p("Team viết lại file từ đầu thay vì cắt tỉa nó. Mỗi dòng phải qua một phép thử: nó có ngăn một lỗi đã từng xảy ra, hoặc trả lời một câu hỏi mà gần như mọi task đều cần không?"),
        code("text", `
# AGENTS.md - CodeDev

Next.js app (app/), domain logic (lib/), Postgres migrations (db/migrations/).
Feature specs: docs/specs/<feature>/ (spec.md, plan.md, tasks.md). Read the
spec of the feature you work on; ask before changing it.

## Commands
- Install: \`npm ci\`
- Everything CI checks: \`npm run verify\` (typecheck, lint, tests, migrations)
- One test file: \`npx vitest run <path>\`
- Local Postgres, Redis and code runner: \`npm run services:up\`

## Conventions you cannot see in the code
- "Today", streaks and daily goals use the learner's time zone:
  learnerDay() in lib/time/learnerDay.ts.
- SQL only through lib/db.js, with parameters.
- Route handlers return errors as { error: "<code>", message } with the status
  from lib/http/errors.ts.

## Never
- Never edit a migration that exists on main; add a new one
  (CI compares checksums of applied migrations).
- Never delete, skip or loosen a test to make a check pass; stop and explain.
- Never connect to a database other than localhost; there are no production
  credentials in this environment, and if a task seems to need them, stop.
- Never add or upgrade a dependency without asking.

## Done means
- \`npm run verify\` exits 0; show the last 20 lines of its output.
- \`git diff --stat\` lists only the files the task names.

## More (read only when the task needs it)
- db/migrations/AGENTS.md - writing migrations
- docs/architecture.md - module boundaries`, "AGENTS.md"),
        p("Hãy để ý mục \"Done means\": nó gọi tên một lệnh, `npm run verify`, đúng là lệnh CI chạy. Chi tiết về migration được chuyển vào một file lồng đặt cạnh các migration, file mà agent nạp khi làm việc ở đó và không tốn gì ở mọi task khác:"),
        code("text", `
# Migrations (applies to db/migrations/)
- Name: YYYYMMDD_NNN_description.sql; NNN starts at 001 each day.
- A new NOT NULL column takes two migrations: add it nullable and backfill,
  then set NOT NULL in a later one.
- Check: \`npm run db:verify\` applies all migrations to an empty database.`, "db/migrations/AGENTS.md"),
        p("Và các file riêng của từng công cụ trở thành con trỏ. Nếu công cụ hỗ trợ import, hãy dùng import; nếu không, một câu ngắn cũng dùng được với agent:"),
        code("text", `
# CLAUDE.md
The instructions for this repository are in AGENTS.md (and nested AGENTS.md
files in subdirectories). Read AGENTS.md first.`, "CLAUDE.md"),

        h3("Mỗi \"không bao giờ\" có một cảm biến"),
        p("Bốn dòng \"Never\" là những quy tắc có cái giá cao nhất khi bị vi phạm, nên không dòng nào chỉ dựa vào file:"),
        bullets([
            "Migration đã áp dụng và kiểm thử: `npm run agent:check` từ bài 1.1 thất bại khi một migration đã áp dụng bị đổi, một kiểm thử bị xóa hoặc một `.skip` được thêm vào; CI chạy cùng script đó.",
            "Database không phải localhost: môi trường không có credential production, và quy tắc quyền của agent chặn các lệnh database tới host khác (bài 3.1).",
            "Dependency: công cụ hỏi trước khi `npm install`, và CI đánh dấu danh sách dependency đã đổi trong `package.json` để review riêng (bài 3.2).",
        ]),

        h3("Giữ file đồng bộ với CI"),
        p("Cách rẻ nhất để file không nói sai về lệnh là chỉ cho nó một lệnh duy nhất cần nói đúng, và kiểm tra lời hứa đó tự động. Team thêm script này vào `npm run verify`, để nó chạy trong CI và trong phép kiểm tra \"xong\" của mọi agent:"),
        code("javascript", `
// scripts/check-agent-files.mjs - instruction files: within budget, real commands, same "done" as CI
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const BUDGET = { root: 120, nested: 40 };
const scripts = JSON.parse(fs.readFileSync("package.json", "utf8")).scripts ?? {};
const ci = fs.readFileSync(".github/workflows/ci.yml", "utf8");
const files = execFileSync("git", ["ls-files", "*AGENTS.md"], { encoding: "utf8" })
    .split("\\n")
    .filter((f) => f === "AGENTS.md" || f.endsWith("/AGENTS.md"));
const problems = [];

for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const lines = text.split("\\n").length;
    const budget = file === "AGENTS.md" ? BUDGET.root : BUDGET.nested;
    if (lines > budget) problems.push(\`\${file}: \${lines} lines, budget \${budget}\`);
    for (const [, name] of text.matchAll(/npm run ([\\w:-]+)/g)) {
        if (!(name in scripts)) problems.push(\`\${file}: "npm run \${name}" is not in package.json\`);
    }
    if (/\\b(yarn|pnpm) /.test(text)) problems.push(\`\${file}: mentions yarn or pnpm; this repository uses npm\`);
}
if (!fs.readFileSync("AGENTS.md", "utf8").includes("npm run verify")) problems.push("AGENTS.md: Done means must name npm run verify");
if (!/run:\\s*npm run verify\\b/.test(ci)) problems.push("ci.yml: CI must run npm run verify, the command AGENTS.md promises");

for (const problem of problems) console.log(problem);
console.log(problems.length ? \`\${problems.length} problem(s)\` : \`\${files.length} instruction file(s) OK\`);
process.exitCode = problems.length ? 1 : 0;`, "scripts/check-agent-files.mjs"),
        code("bash", `
$ node scripts/check-agent-files.mjs     # against the 903-line version
AGENTS.md: 903 lines, budget 120
AGENTS.md: "npm run db:seed:full" is not in package.json
AGENTS.md: "npm run test:watch" is not in package.json
AGENTS.md: mentions yarn or pnpm; this repository uses npm
AGENTS.md: Done means must name npm run verify
5 problem(s)

$ node scripts/check-agent-files.mjs     # after the rewrite
2 instruction file(s) OK`, "terminal"),
        p("Script không thể biết một quy ước có đúng không. Nó đảm bảo phần cơ học: file nằm trong ngân sách, các lệnh của nó tồn tại, và định nghĩa xong của nó là định nghĩa CI bắt buộc. Khi ai đó đổi tên một script hay sửa CI, build sẽ báo cho họ rằng file hướng dẫn cần sửa theo, trong cùng pull request."),

        challenge("chal_quiz_acp_131"),

        h2("5. Đo xem agent có làm theo không"),
        p("Agent không tất định. Cùng một task với cùng một file có thể suôn sẻ hai lần và hỏng ở lần thứ ba, nên một phiên tốt chứng minh được rất ít. Thay vào đó team đã đo, trước và sau khi viết lại:"),
        numbered([
            "**Một bộ task.** Tám task thật từ các pull request tháng trước, từ một bản sửa một dòng tới một tính năng nhỏ, mỗi task có commit xuất phát riêng.",
            "**Chạy lặp lại.** Mỗi task ba lần cho mỗi phiên bản của file, trong một worktree mới, với cùng agent và model.",
            "**Chấm điểm cơ học.** Một script đọc session log và diff: lệnh xong có được chạy và có qua không, có lệnh nào không tồn tại được dùng không, diff có chạm vào đường dẫn được canh gác không, nó có nằm trong các file của task không. Không ai chấm điểm bằng cách đọc và cảm nhận.",
        ]),
        code("text", `
                                         903-line file    34 lines + nested file
done command run and passing                 9/24              22/24
a command that does not exist was used      11/24               0/24
applied migration changed                    3/24               0/24  (agent:check blocks it)
diff only touched the task's files          14/24              20/24`, "results, CodeDev repository"),
        p("Hãy đọc cột cuối thật kỹ. Quy tắc migration ở mức 0 vì một phép kiểm tra bắt buộc nó, không phải vì file hoàn hảo; không có phép kiểm tra, file ngắn hơn thỉnh thoảng vẫn sẽ được đọc rồi bị bỏ qua. Và các con số thuộc về repository này, bộ task này, agent này và model này. Hãy đo lại khi bất kỳ thứ nào trong số đó thay đổi - một phiên bản model mới có thể làm theo cùng một file theo cách khác."),

        h2("6. Cách xác minh một file hướng dẫn"),
        numbered([
            "**Chạy mọi lệnh trong đó.** Đúng theo nghĩa đen, trong một bản clone mới. Script kiểm tra bao phủ các npm script; các lệnh khác (`npx`, `docker`, shell) thỉnh thoảng vẫn cần con người hoặc một smoke test.",
            "**Đọc nó trong hai phút.** Nếu bạn không làm được, agent cũng sẽ bỏ sót. Đếm số dòng so với ngân sách.",
            "**Gắn mỗi \"không bao giờ\" với cảm biến của nó.** Với mỗi dòng, gọi tên phép kiểm tra, quy tắc quyền hoặc bước CI bắt được vi phạm. Một dòng không-bao-giờ không có cảm biến là ứng viên để thêm một cái, hoặc là dấu hiệu quy tắc không đủ quan trọng để nằm ở đó.",
            "**Tìm mâu thuẫn.** File gốc và file lồng không được nói trái nhau, và các file riêng của công cụ phải trỏ tới `AGENTS.md`, không lặp lại nó.",
            "**Đo sau mỗi thay đổi.** Một bộ task nhỏ, mỗi task chạy vài lần, chấm điểm bằng script. So với kết quả lần trước trước khi bạn kết luận việc viết lại có ích.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**File như một wiki.** Lịch sử, onboarding, hướng dẫn style và kiến trúc ở cùng một chỗ. Cách nhận ra: nó vượt ngân sách, và chứa những mục không task nào trong tháng qua cần tới.",
            "**Lệnh không ai chạy.** Một file nói `yarn` trong một repository npm, hoặc một script đã đổi tên. Cách nhận ra: script kiểm tra, hoặc một log agent có \"command not found\" theo sau là \"done\".",
            "**Quy tắc mà linter đã bắt buộc.** Cách nhận ra: một dòng trong file và một quy tắc trong config lint nói cùng một điều. Xóa dòng đó.",
            "**\"Không bao giờ\" không có lý do, không có phương án thay thế và không có cảm biến.** Cách nhận ra: dòng đó viết hoa, và không có gì thất bại khi nó bị vi phạm.",
            "**Bản sao thay vì con trỏ.** `AGENTS.md`, `CLAUDE.md` và `copilot-instructions.md` mỗi file có phiên bản lệnh riêng. Cách nhận ra: `diff` các file; mọi khác biệt về lệnh là một lỗi ở một trong số chúng.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "File hướng dẫn là feedforward: giữ nó ngắn, đúng, kiểm chứng được và riêng cho dự án, với các dòng \"không bao giờ\" kèm lý do và phương án thay thế; chuyển quy tắc theo khu vực vào file lồng và quy trình theo task vào skill hoặc tài liệu được liên kết.",
            "Giữ một nguồn dữ liệu gốc trong AGENTS.md với con trỏ riêng cho từng công cụ, kiểm tra ngân sách và các lệnh của nó trong CI, và làm cho \"xong\" của nó chính là lệnh CI chạy.",
            "Riêng file không đảm bảo được một quy tắc: cho mỗi \"không bao giờ\" một cảm biến, và đo mức tuân thủ bằng các lần chạy lặp lại được chấm điểm cơ học thay vì tin vào một phiên tốt.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "AGENTS.md: the open format, nested files and the tools that read it - agents.md",
            "Tài liệu Claude Code: memory and CLAUDE.md files - code.claude.com/docs/en/overview",
            "Tài liệu GitHub Copilot: repository and path-specific custom instructions - docs.github.com/en/copilot",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy file hướng dẫn của một repository bạn đang làm (hoặc viết một file). Đặt ngân sách số dòng, rồi đi qua từng dòng: chỉ giữ một dòng nếu nó đã ngăn một lỗi thật hoặc trả lời một câu hỏi mà gần như mọi task đều cần. Chuyển quy tắc theo khu vực vào một AGENTS.md lồng, viết cảm biến cho mỗi dòng không-bao-giờ, và thêm script kiểm tra vào CI. Sau đó chọn năm task cũ, chạy mỗi task ba lần với một agent trước và sau thay đổi, và chấm điểm các lần chạy bằng một script."),
    ],
});
