// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Ngữ cảnh có ích: đúng file, quy ước & AGENTS.md / CLAUDE.md",
    description:
        "Một agent được bảo \"xem qua toàn bộ repo\" đã dựng chuỗi ngày học từ một tài liệu thiết kế năm 2024: nó truy vấn một bảng đã bị xóa từ một năm trước và đếm ngày theo UTC, nên người học ở Việt Nam mất chuỗi ngày học lúc 7 giờ sáng. Bạn sẽ học ngữ cảnh nào làm công việc của agent tốt hơn (các file sẽ thay đổi, một ví dụ có sẵn, các quy ước, bài kiểm thử đang thất bại và output chính xác của nó) và ngữ cảnh nào làm tệ đi (toàn bộ repository, tài liệu lỗi thời, một phiên cũ), và cách viết một file hướng dẫn ngắn, đúng sự thật - AGENTS.md, CLAUDE.md, copilot-instructions - cho repository CodeDev.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Thẻ \"chuỗi ngày học hiện tại\" mới trên https://app.codedev.test/profile thất bại trên staging với lỗi relation \"progress.lesson_completions\" does not exist, và sau một bản sửa nhanh nó lên production, nơi người học ở Thành phố Hồ Chí Minh báo rằng chuỗi ngày học của họ bị đặt lại dù họ học mỗi sáng. Tính năng do một coding agent viết. Cho chắc ăn, lập trình viên đã bảo nó đọc thư mục docs và xem qua toàn bộ repository. Agent đọc 37 file, gồm cả docs/archive/progress-v1.md từ năm 2024, nhưng không đọc migration đã thay thế bảng đó và cũng không đọc lib/time/learnerDay.ts, helper mà mọi tính năng theo ngày khác đều dùng. Không gì trong repository cho nó biết hai sự thật đó.",
    },

    content: [
        h2("1. Sự cố: nhiều ngữ cảnh hơn, code tệ hơn"),
        p("Yêu cầu trông rất hào phóng. Lập trình viên muốn agent có mọi thứ nó có thể cần:"),
        code("text", `
> Add a "current streak" card to the profile: the number of consecutive days,
> up to today, on which the learner completed at least one lesson.
> Read the docs/ folder first and look through the whole repo so you
> understand how progress works.`, "the request"),
        p("Agent đúng là đã đọc rất nhiều. Phần lõi của những gì nó viết:"),
        code("typescript", `
// lib/progress/streak.ts (first version)
export async function currentStreak(userId: string): Promise<number> {
  const rows = await db.query(
    "SELECT DISTINCT completed_on FROM progress.lesson_completions WHERE user_id = $1 ORDER BY completed_on DESC",
    [userId],
  );
  let streak = 0;
  let day = new Date().toISOString().slice(0, 10);       // today, as "YYYY-MM-DD"
  for (const row of rows) {
    if (row.completed_on !== day) break;
    streak++;
    day = previousDay(day);
  }
  return streak;
}`, "what the agent wrote"),
        p("Các bài kiểm thử của nó mock `db.query` với các dòng có hình dạng như trong tài liệu thiết kế, nên tất cả đều qua. Staging thất bại ngay ở truy vấn thật đầu tiên. Lập trình viên thay tên bảng, và thẻ được đưa lên production. Rồi bug thứ hai xuất hiện: `toISOString()` là UTC. Một người học ở Việt Nam (UTC+7) học lúc 6:30 sáng sẽ hoàn thành bài học vào ngày UTC hôm trước, nên \"hôm nay\" trong code không có lần hoàn thành nào cho tới 7:00 giờ địa phương và chuỗi ngày học hiện 0."),

        h2("2. Đọc bằng chứng"),
        p("Ba mẩu bằng chứng giải thích cả hai bug. Thứ nhất, log của staging:"),
        code("text", `
2026-10-08T03:12:44Z ERROR GET /api/profile/streak 500
  error: relation "progress.lesson_completions" does not exist
  at lib/progress/streak.ts:3`, "staging log"),
        p("Thứ hai, tên bảng từ đâu ra. Log phiên của agent liệt kê các file nó đã đọc; vài dòng đầu của một file trong số đó:"),
        code("text", `
# docs/archive/progress-v1.md
Last updated: 2024-03-02

Completions are stored in progress.lesson_completions
(user_id, lesson_id, completed_on date) ...

$ ls db/migrations | grep completion
20250910_004_lesson_progress_completed_at.sql   -- moves completions to
                                                 -- learning.lesson_progress.completed_at
                                                 -- and drops progress.lesson_completions`, "docs and migrations"),
        p("Tài liệu đó chính xác vào năm 2024. Một migration đã thay thế bảng vào tháng 9 năm 2025, và không ai cập nhật hay xóa tài liệu, vì không người nào đọc `docs/archive/`. Một agent được bảo đọc mọi thứ thì đọc, và nó không có cách nào biết nguồn nào trong hai nguồn mâu thuẫn là nguồn hiện hành, trừ khi có gì đó cho nó biết."),
        p("Thứ ba, vì sao agent không thể thấy bug múi giờ:"),
        code("bash", `
$ grep -rn "learnerDay(" lib app | wc -l
9
$ grep -rln "learnerDay\\|time zone\\|timezone" docs/ README.md
$                                   # nothing: the rule is written nowhere`, "terminal"),
        p("Chín chỗ trong codebase tính \"ngày của người học\" bằng `learnerDay()` từ `lib/time/learnerDay.ts`, hàm dùng múi giờ lưu trong hồ sơ của người học. Mọi người review trong nhóm đều biết quy tắc này. Nó không được viết ở đâu cả, nên agent phải tình cờ tìm thấy nó giữa 37 file, và nó đã không thấy."),

        h2("3. Ý chính: ngữ cảnh là một sự chọn lọc, không phải một đống"),
        p("Mọi thứ agent biết về repository của bạn cho một nhiệm vụ đều đến từ những gì nó đọc trong phiên đó: những gì bạn đưa vào yêu cầu, các file hướng dẫn nó nạp lúc bắt đầu, và các file nó quyết định mở. Agent có thể tự tìm kiếm trong repository, và chúng đang làm việc đó ngày càng tốt hơn, nhưng hai điều vẫn đúng: chúng không thể phân biệt tài liệu lỗi thời với tài liệu hiện hành trừ khi có gì đó nói vậy, và một quy tắc chỉ tồn tại trong đầu người ta thì hoàn toàn không thể tìm thấy."),
        h3("Ngữ cảnh có ích"),
        bullets([
            "**Các file sẽ thay đổi**, được nêu tên rõ ràng. Ở đây: `lib/progress/` và route hồ sơ.",
            "**Một ví dụ có sẵn của cùng pattern** - hàng xóm gần nhất. Biểu đồ hoạt động hàng tuần đã truy vấn lần hoàn thành theo ngày của người học; chỉ vào nó là dạy luôn một lúc bảng hiện hành, kiểu truy vấn và helper `learnerDay()`.",
            "**Các quy ước mà riêng code không tiết lộ**: múi giờ, helper truy vấn, định dạng lỗi, cách đặt tên. Được viết ra, không phải được nhớ.",
            "**Bài kiểm thử đang thất bại và output chính xác của nó**, khi có. `expected 3 to be 4` kèm file và dòng đáng giá hơn \"chuỗi ngày học bị sai\".",
            "**Lệnh quyết định thành công**: chạy bài kiểm thử nào, và chạy thế nào.",
        ]),
        h3("Ngữ cảnh gây hại"),
        bullets([
            "**Toàn bộ repository.** Nó thêm vào những bản sao chết, thư mục legacy, file được sinh tự động và tài liệu lưu trữ, mỗi thứ đều có thể trông như nơi cần sửa hay pattern cần theo. Ngữ cảnh dài cũng khiến các chi tiết quan trọng dễ bị bỏ sót hơn, và tốn thời gian lẫn tiền bạc.",
            "**Tài liệu lỗi thời.** Một tài liệu tự tin, viết tốt mà sai còn tệ hơn không có tài liệu. Hoặc xóa nó, cập nhật nó, hoặc đánh dấu rõ nó là tài liệu lịch sử ở chỗ agent sẽ đọc thấy dấu đó.",
            "**Một phiên cũ.** Một cuộc hội thoại đã chứa file, lỗi và quyết định của nhiệm vụ trước sẽ mang chúng vào nhiệm vụ mới. Hãy bắt đầu một phiên mới cho nhiệm vụ mới.",
            "**Secret.** Không bao giờ dán credential production, token hay dữ liệu khách hàng vào ngữ cảnh (bài 4.2).",
        ]),
        callout("info", "Khi nào nên cố ý đưa ít ngữ cảnh hơn",
            "Với một bản sửa bug hẹp, chỉ đưa bài kiểm thử đang thất bại, output của nó và một file mà nó bao phủ sẽ giữ cho agent không \"cải thiện\" vùng lân cận. Với một câu hỏi khám phá (\"chuỗi ngày học được tính ở đâu?\"), hãy để agent tự tìm. Thêm ngữ cảnh cho khớp với nhiệm vụ, không phải để thấy an tâm."),

        h2("4. File hướng dẫn: ngữ cảnh mà mọi phiên đều nhận"),
        p("Có những ngữ cảnh giống nhau cho mọi nhiệm vụ trong một repository: cách chạy kiểm thử, thứ gì nằm ở đâu, các quy ước, những gì không được động tới. Thay vì gõ chúng vào mọi yêu cầu, hãy đặt chúng vào một file hướng dẫn mà công cụ tự động nạp lúc bắt đầu phiên. Các file phổ biến:"),
        bullets([
            "**`AGENTS.md`** ở thư mục gốc của repository: một quy ước Markdown đơn giản mà ngày càng nhiều coding agent đọc (trong đó có Codex CLI). Công cụ nào hỗ trợ nó thay đổi nhanh, nên hãy xem tài liệu của các công cụ nhóm bạn dùng.",
            "**`CLAUDE.md`**: được Claude Code đọc lúc bắt đầu phiên. Claude Code cũng có thể tham chiếu để đưa một file khác vào từ CLAUDE.md; hãy xem tài liệu hiện hành của nó về memory file để biết cú pháp.",
            "**`.github/copilot-instructions.md`**: custom instructions cho toàn repository của GitHub Copilot.",
            "**Cursor** có project rules (trong thư mục `.cursor/` ở các phiên bản gần đây); xem tài liệu hiện hành của Cursor.",
        ]),
        p("Nếu nhóm bạn dùng nhiều công cụ, hãy giữ **một nguồn dữ liệu gốc**, thường là `AGENTS.md`, và để các file riêng của từng công cụ là những con trỏ ngắn tới nó hoặc bản sao được sinh ra từ nó. Hai file được duy trì bằng tay sẽ lệch nhau chỉ trong vài tuần."),
        h3("Ngắn và đúng"),
        p("Một file hướng dẫn được đọc ở mọi nhiệm vụ, toàn bộ, trước cả chính nhiệm vụ. Hai tính chất quan trọng hơn sự đầy đủ:"),
        bullets([
            "**Ngắn.** Lệnh, bố cục, vài quy ước không hiển nhiên từ code, những gì không được động tới, \"xong\" nghĩa là gì. Một hai trang. Không phải hướng dẫn style, không phải lịch sử kiến trúc, không phải mọi quyết định trong quá khứ. File càng dài, một dòng quan trọng càng dễ bị bỏ sót, và hai dòng càng dễ mâu thuẫn nhau.",
            "**Đúng.** Mọi lệnh trong đó đều chạy được. Mọi đường dẫn trong đó đều tồn tại. Một hướng dẫn sai còn tệ hơn một hướng dẫn bị thiếu, vì agent tin nó và bạn thôi kiểm tra. Hãy cập nhật file trong cùng pull request thay đổi một quy ước, và kiểm tra nó trong CI (mục 6).",
        ]),

        challenge("chal_quiz_aad_131"),

        h2("5. Ví dụ minh họa: file hướng dẫn của CodeDev và một yêu cầu tốt hơn"),
        p("Sau sự cố, nhóm đã viết `AGENTS.md` này. Nó vừa một màn hình, và mỗi dòng là thứ mà một lập trình viên mới lẽ ra phải học bằng cách vấp ngã:"),
        code("text", `
# AGENTS.md - CodeDev

## Commands
- Install: \`npm ci\`
- All tests: \`npm test\` (Vitest). One file: \`npx vitest run tests/progress/streak.test.ts\`
- Lint: \`npm run lint\`
- Local Postgres, Redis and the code runner: \`npm run services:up\`

## Layout
- \`app/\`: Next.js pages and API route handlers. Keep handlers thin; logic lives in \`lib/\`.
- \`lib/\`: domain logic by area (progress, ranking, challenges, ...). Prefer pure functions.
- \`db/migrations/\`: SQL migrations, named YYYYMMDD_NNN_description.sql. The newest
  migrations are the truth about the schema.

## Conventions
- Queries go through the helpers in \`lib/db.js\` with parameters; never build SQL from strings.
- "Today", streaks and daily goals use the learner's time zone: \`learnerDay()\` in
  \`lib/time/learnerDay.ts\`. Never \`toISOString().slice(0, 10)\`.
- Completions live in learning.lesson_progress.completed_at.

## Do not
- Edit an applied migration (add a new one), tests you were not asked to change,
  CI config, or dependency versions.
- Add a dependency without asking.
- Use anything in \`docs/archive/\`: it describes the 2024 schema.

## Done means
- \`npm test\` and \`npm run lint\` pass, and you show their output.
- The diff contains only the files the task needs.`, "AGENTS.md"),
        p("Để ý những gì không có trong đó: không giải thích chuỗi ngày học là gì, không quy tắc style React, không lịch sử schema. Mỗi dòng hoặc ngăn một sai lầm đã từng xảy ra, hoặc trả lời một câu hỏi mà mọi nhiệm vụ đều cần. Lời cảnh báo về archive và quy tắc múi giờ có mặt là vì sự cố này."),
        p("Khi đã có file hướng dẫn, yêu cầu cho chính nhiệm vụ có thể tập trung vào nhiệm vụ và chỉ đúng vào các file cần thiết:"),
        code("text", `
Add a "current streak" card to the profile.

Behavior: the number of consecutive learner days, ending today or yesterday
(learner's time zone), with at least one completed lesson. 0 if none.

Relevant files:
- lib/progress/weeklyActivity.ts - existing query of completions per learner day;
  follow its query and its use of learnerDay()
- lib/time/learnerDay.ts
- app/api/profile/route.ts - add the streak to this response
- tests/progress/weeklyActivity.test.ts - the fixture style to copy

Write tests in tests/progress/streak.test.ts first, including a learner in
Asia/Ho_Chi_Minh who completes a lesson at 06:30 local time. Show me the tests
before you implement. Then run  npx vitest run tests/progress  and  npm run lint.`, "the request, second attempt"),
        p("Yêu cầu nêu tên bốn file thay vì \"toàn bộ repo\": những file sẽ thay đổi, hàng xóm gần nhất và bài kiểm thử của nó. Nó nêu trường hợp múi giờ như một bài kiểm thử cần viết, vì đó là edge case phiên bản đầu đã bỏ sót. Và nó yêu cầu xem các bài kiểm thử trước phần cài đặt, chính là thói quen từ bài 1.2."),

        h2("6. Cách kiểm chứng ngữ cảnh"),
        numbered([
            "**Yêu cầu kế hoạch trước mọi chỉnh sửa.** \"Liệt kê các file bạn sẽ đọc và thay đổi, cùng kế hoạch của bạn, rồi chờ.\" Nhiều agent cũng có chế độ lập kế hoạch hoặc chỉ đọc cho việc này. Nếu kế hoạch không nhắc tới `learnerDay()` hoặc nhắc tới một file trong `docs/archive/`, hãy sửa ngữ cảnh ngay, trước khi có code.",
            "**Kiểm tra những gì nó thực sự đã đọc.** Phần lớn agent hiện các file chúng đã mở và các lệnh đã chạy. Một file bạn biết là lỗi thời trong danh sách đó là dấu hiệu cảnh báo, kể cả khi kết quả trông đúng.",
            "**Grep diff để tìm các quy ước.** `git diff | grep -n \"toISOString\\|learnerDay\"` mất hai giây và tìm ra đúng sai lầm của sự cố.",
            "**Kiểm tra chính file hướng dẫn trong CI.** Lệnh không chạy được và đường dẫn không tồn tại là cách phổ biến nhất khiến các file này mục ruỗng. Một script nhỏ bắt được cả hai:",
        ]),
        code("javascript", `
// scripts/check-agents-md.mjs - run in CI: node scripts/check-agents-md.mjs
// Fails when AGENTS.md mentions an npm script or a repository path that does not exist.
import fs from "node:fs";

const text = fs.readFileSync("AGENTS.md", "utf8");
const scripts = JSON.parse(fs.readFileSync("package.json", "utf8")).scripts ?? {};
const problems = [];

for (const [, name] of text.matchAll(/npm run ([\\w:-]+)/g)) {
    if (!(name in scripts)) problems.push(\`"npm run \${name}": no such script in package.json\`);
}
if (/\\bnpm test\\b/.test(text) && !scripts.test) problems.push(\`"npm test": no test script in package.json\`);

for (const [, file] of text.matchAll(/\`((?:app|lib|db|tests|docs|scripts)\\/[\\w./-]*)\`/g)) {
    if (!fs.existsSync(file)) problems.push(\`\${file}: path does not exist\`);
}

for (const problem of problems) console.log(problem);
console.log(problems.length ? \`\${problems.length} problem(s) in AGENTS.md\` : "AGENTS.md: commands and paths OK");
process.exitCode = problems.length ? 1 : 0;`, "scripts/check-agents-md.mjs"),
        p("Chạy nó một lần ngay bây giờ và một lần sau mỗi lần đổi tên script hay thư mục. Nó không chứng minh các quy ước là đúng, nhưng nó bảo đảm các phần máy móc của file không nói dối."),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**\"Đọc toàn bộ repo\" như một biện pháp an toàn.** Cách nhận ra: danh sách file agent đã đọc rất dài và gồm cả code lưu trữ, được sinh tự động hoặc trùng lặp. Thay vào đó hãy nêu tên các file sẽ thay đổi và một ví dụ.",
            "**Tài liệu lỗi thời để ở nơi agent có thể tìm thấy.** Cách nhận ra: một tài liệu mô tả các bảng hay endpoint mà migration hay route mới nhất không còn nữa. Xóa nó, cập nhật nó, hoặc đánh dấu nó là tài liệu lịch sử ngay trong tài liệu và trong file hướng dẫn.",
            "**Một quy tắc chỉ sống trong đầu người review.** Cách nhận ra: cùng một comment review lần thứ ba (\"dùng learnerDay()\"). Hãy viết nó vào file hướng dẫn, hoặc tốt hơn, thành một quy tắc lint hay một bài kiểm thử.",
            "**File hướng dẫn phình thành một wiki.** Cách nhận ra: bạn không đọc hết nó trong hai phút, hoặc hai dòng mâu thuẫn nhau (\"dùng npm\" ở một mục, \"dùng pnpm\" ở mục khác). Cắt nó xuống còn những gì mọi nhiệm vụ cần và trỏ tới tài liệu dài hơn bằng đường dẫn.",
            "**Tiếp tục một phiên cũ cho nhiệm vụ mới.** Cách nhận ra: agent nhắc tới file hay quyết định từ nhiệm vụ trước. Hãy bắt đầu phiên mới; file hướng dẫn mang lại những gì mọi nhiệm vụ cần.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Đưa agent một sự chọn lọc, không phải một đống: các file sẽ thay đổi, một ví dụ có sẵn, các quy ước, bài kiểm thử đang thất bại với output chính xác của nó và lệnh quyết định thành công.",
            "Tài liệu lỗi thời, toàn bộ repository và phiên cũ làm kết quả tệ đi: xóa hoặc đánh dấu những gì đã lỗi thời, và bắt đầu mỗi nhiệm vụ từ đầu.",
            "Giữ một file hướng dẫn ngắn, đúng sự thật (AGENTS.md, với CLAUDE.md hoặc copilot-instructions trỏ tới nó), cập nhật nó cùng với code, và kiểm tra lệnh và đường dẫn của nó trong CI.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Claude Code: memory và file CLAUDE.md - code.claude.com/docs/en/memory",
            "Tài liệu GitHub Copilot: repository custom instructions (.github/copilot-instructions.md) - docs.github.com/en/copilot",
            "AGENTS.md: định dạng mở và danh sách công cụ đọc nó - agents.md (hãy xem công cụ nào của bạn hỗ trợ nó)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết một AGENTS.md cho một repository bạn làm việc, tối đa 40 dòng, với năm mục ở mục 5. Với mỗi dòng, hỏi xem nó có ngăn một sai lầm thật hay trả lời một câu hỏi mọi nhiệm vụ đều cần không; xóa phần còn lại. Thêm script kiểm tra vào CI. Rồi giao cho một agent một nhiệm vụ thật chỉ với file hướng dẫn và bốn file được nêu tên, yêu cầu kế hoạch của nó trước, và so kế hoạch đó với những gì bạn sẽ làm."),
    ],
});
