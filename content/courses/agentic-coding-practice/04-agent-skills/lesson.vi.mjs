// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Agent Skills: đóng gói kinh nghiệm vào SKILL.md",
    description:
        "Một coding agent viết một migration lock bảng enrollments suốt 40 giây, dù team có sẵn một skill giải thích chính xác cách tránh chuyện đó: agent chưa bao giờ mở skill. Bạn sẽ học Agent Skill là gì (một thư mục có SKILL.md: name, description, hướng dẫn, script và tài liệu tham chiếu tùy chọn), agent nạp skill từng bước ra sao, vì sao description quyết định skill có được dùng hay không, khi nào skill là công cụ sai, và cách validate mọi SKILL.md trong CI.",

    scenario: {
        role: "Lập trình viên backend phụ trách thiết lập agent, nền tảng học CodeDev",
        problem:
            "Thứ Hai 12 tháng 10 lúc 10:04, các request đăng ký học và tiến độ tới https://api.codedev.test bắt đầu thất bại với 504 Gateway Timeout trong khoảng 40 giây, ngay sau một lần deploy. Lần deploy đó chạy migration 20261012_add_enrollment_source.sql, do một coding agent viết cho task \"add a source column to enrollments\". Nó backfill toàn bộ 2,1 triệu hàng trong một câu UPDATE rồi đặt cột thành NOT NULL, chặn mọi thao tác ghi vào enrollments trong lúc chạy. Repository có một skill write-migration cấm đúng việc này, viết từ hai tháng trước sau một sự cố tương tự. Phiên của agent cho thấy skill nằm trong danh sách skill có sẵn, nhưng SKILL.md chưa bao giờ được mở.",
    },

    content: [
        h2("1. Sự cố: kinh nghiệm có sẵn, agent chưa từng đọc"),
        p("Đây là migration agent đã viết và một reviewer đã approve. Mỗi câu lệnh đều là SQL đúng, và trên laptop của reviewer với 300 lượt đăng ký học nó chạy trong vài mili giây:"),
        code("sql", `
-- db/migrations/20261012_add_enrollment_source.sql (as merged)
ALTER TABLE enrollments ADD COLUMN source text;

UPDATE enrollments
SET source = CASE WHEN referrer LIKE 'mobile:%' THEN 'mobile' ELSE 'web' END;

ALTER TABLE enrollments ALTER COLUMN source SET NOT NULL;`, "20261012_add_enrollment_source.sql"),
        p("Trên production, câu `UPDATE` chạm vào 2,1 triệu hàng trong một transaction và giữ lock trên từng dòng cho tới khi commit; các cập nhật tiến độ cho những lượt đăng ký đó phải chờ sau nó. Sau đó `SET NOT NULL` quét toàn bộ bảng trong khi giữ một lock chặn mọi thao tác đọc và ghi. Log của Postgres cho thấy các request đang chờ:"),
        code("text", `
10:04:12 LOG:  process 48211 still waiting for ShareLock on transaction 99120334 after 1000.112 ms
10:04:12 DETAIL:  Process holding the lock: 47990. Wait queue: 48211, 48215, 48230.
10:04:12 STATEMENT:  UPDATE enrollments SET progress = $1, updated_at = now() WHERE id = $2
...
10:04:51 LOG:  process 48211 acquired ShareLock on transaction 99120334 after 39876.402 ms`, "postgres.log"),
        p("Điều đau lòng là team đã biết chuyện này. Sau một sự cố tương tự hồi tháng 8, họ đã viết quy trình thành một skill: thêm cột ở dạng nullable, backfill theo lô từ một job, thêm ràng buộc sau, và chạy một script kiểm tra trước khi mở pull request. Skill nằm trong repository. Đây là frontmatter của nó:"),
        code("text", `
.claude/skills/write-migration/SKILL.md
---
name: Write Migration
description: Database things.
---
# Write a database migration
...`, "SKILL.md (before)"),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Mở phiên của agent cho task đó (hầu hết agent giữ một transcript mà bạn cuộn xem hoặc xuất ra được). Các dòng liên quan rất ngắn:"),
        code("text", `
> Task: add a source column to enrollments ("web" or "mobile", from referrer)
> Skills available: Write Migration - Database things.
> Reading db/schema.sql
> Reading db/migrations/20260830_add_course_tags.sql
> Creating db/migrations/20261012_add_enrollment_source.sql
> Running npm test ... 214 passed`, "agent session (excerpt)"),
        p("Agent thấy một dòng về skill và quyết định nó không hợp với task. Hãy đọc dòng đó như agent đọc, không có gì khác: \"Database things\" không nói skill làm gì cũng không nói khi nào áp dụng. Task nói \"add a column\"; không gì trong description nối hai thứ đó với nhau. Sau đó agent làm điều agent vẫn làm khi không có hướng dẫn: nó chép style của migration mới nhất trong thư mục, mà tình cờ lại là một bảng nhỏ, nơi backfill một bước chẳng gây hại gì."),
        p("Còn một vấn đề thứ hai. Thư mục là `write-migration` nhưng name là `Write Migration`, có chữ hoa và dấu cách. Định dạng mở Agent Skills yêu cầu một name ngắn, chữ thường, nối bằng gạch ngang và trùng với tên thư mục. Không phải công cụ nào cũng phản ứng giống nhau với một name phạm quy: công cụ này có thể bỏ qua skill kèm cảnh báo, công cụ khác vẫn nạp nó, công cụ khác nữa lặng lẽ phớt lờ nó. Bạn không thấy được điều nào xảy ra trong pull request, nên đừng phụ thuộc vào bất kỳ cách nào. Hãy tự kiểm tra các file, trong CI."),
        p("Để xác nhận chẩn đoán, chạy lại cùng task trong một phiên mới trên một branch dùng xong bỏ, một lần với skill cũ và một lần với skill đã sửa (mục 4), rồi so sánh: agent có mở SKILL.md không, có chạy script kiểm tra không, migration có theo đúng quy trình không?"),

        h2("3. Ý tưởng cốt lõi: skill là kinh nghiệm agent nạp khi cần"),
        p("Một **Agent Skill** là một thư mục dạy agent một quy trình. Anthropic công bố định dạng này cuối năm 2025 dưới dạng một đặc tả mở, và nhiều coding agent hiện đọc được nó; công cụ của bạn có hỗ trợ skill không, và nó tìm skill trong những thư mục nào, là điều cần kiểm tra trong tài liệu hiện hành của nó (ví dụ Claude Code đọc skill của dự án từ `.claude/skills/<name>/SKILL.md`). Thư mục trông như sau:"),
        code("text", `
write-migration/
  SKILL.md                  required: frontmatter (name, description) + instructions
  scripts/check-migration.sh    optional: code the agent runs instead of re-deriving it
  reference/naming.md           optional: long material the agent reads only if needed`, "a skill folder"),
        p("`SKILL.md` bắt đầu bằng frontmatter YAML nằm giữa hai dòng `---`. Hai key quan trọng với mọi skill: `name` (chữ thường, chữ số và gạch ngang, giống tên thư mục) và `description` (skill làm gì và khi nào dùng nó). Định dạng cũng cho phép vài key tùy chọn; hãy xem đặc tả hiện hành trước khi dựa vào một key nào. Sau frontmatter là phần thân: hướng dẫn markdown thông thường."),
        h3("Nạp theo từng bước, nên description là ngòi kích hoạt"),
        p("Skill được thiết kế cho **tiết lộ dần dần** (progressive disclosure). Agent không thể đọc trọn mọi skill trong mọi task, nên định dạng chia một skill thành các cấp:"),
        numbered([
            "**Luôn luôn:** name và description của mọi skill đã cài, mỗi skill một hai dòng. Đây là tất cả những gì agent biết về một skill khi nó đọc task của bạn.",
            "**Khi skill hợp với task:** phần thân của SKILL.md. Agent quyết định điều này chỉ dựa vào description.",
            "**Khi phần thân trỏ tới chúng:** các file trong thư mục, như `reference/naming.md` hay `scripts/check-migration.sh`. Một file tham chiếu dài không tốn gì ở những task không bao giờ cần nó; một script thì được chạy, nên code của nó thậm chí không cần được đọc.",
        ]),
        p("Đó là lý do description không phải tài liệu, nó là **ngòi kích hoạt**. Một description tốt nói skill làm *gì* và *khi nào* dùng nó, bằng những từ khớp với cách task được viết: \"Writes a safe Postgres migration ... Use when a task adds, changes or drops a table, column or index.\" Description mơ hồ (\"Database things\", \"Helper for the API\") bị bỏ qua; description nhận mọi thứ (\"Use for any backend task\") bị nạp vào những task không phù hợp và làm chật ngữ cảnh."),
        h3("Skill, file hướng dẫn và công cụ: khi nào dùng cái nào"),
        p("Bài 1.3 giữ AGENTS.md ngắn và đúng, vì nó được nạp vào mọi phiên. Skill là nửa còn lại của cùng ý tưởng đó:"),
        bullets([
            "**AGENTS.md / CLAUDE.md** - quy tắc áp dụng cho gần như mọi task: cách chạy kiểm thử, thư mục nào là code sinh ra, \"never edit a merged migration\". Luôn được nạp, nên mỗi dòng đều có cái giá.",
            "**Một skill** - một quy trình cần cho một số task: viết migration, thêm khóa học vào seed catalog, cắt một release. Chỉ được nạp khi phù hợp.",
            "**Một công cụ hoặc một phép kiểm tra** - bất cứ thứ gì cưỡng chế được: một quy tắc lint, một job CI, một pre-commit hook, một script thất bại. Nếu một quy tắc máy kiểm tra được, hãy kiểm tra nó; đừng chỉ nhờ agent một cách lịch sự.",
        ]),
        callout("warning", "Khi skill là câu trả lời sai",
            "Đừng viết skill cho một quy tắc mọi task đều cần (nó thuộc về AGENTS.md), cho thứ linter hay CI cưỡng chế được (hãy để chúng cưỡng chế), cho một task làm một lần (đưa nó vào task), hay để chứa secret (thư mục skill là file thường trong repository, ai và agent nào cũng đọc được). Và hãy đối xử với skill của bên thứ ba như một dependency: script của nó chạy với quyền của agent, nên hãy đọc chúng trước khi cài."),
        challenge("chal_quiz_acp_211"),

        h2("4. Ví dụ minh họa: skill write-migration, đã sửa"),
        p("Bản sửa gồm ba phần: một name khớp với thư mục, một description gọi tên task và ngòi kích hoạt, và một phần thân biến quy trình thành các bước ngắn cùng một script, để agent chạy phép kiểm tra thay vì đọc về nó."),
        code("text", `
---
name: write-migration
description: Writes a safe Postgres migration for the CodeDev API (expand/contract, batched backfill, constraints added later). Use when a task adds, changes or drops a table, column or index.
---

# Write a database migration

Tables over 100k rows in production: enrollments, progress_events, submissions, leaderboard_entries.

1. Create the file with \`npm run db:new -- <short-name>\`. Never edit a migration that is already merged.
2. New column: add it as nullable, with no backfill in the same migration.
3. Backfill: write a job in \`jobs/backfill/\` that updates 5000 rows per transaction (see jobs/backfill/example.ts).
4. NOT NULL: in a later migration, add \`CHECK (col IS NOT NULL) NOT VALID\`, then \`VALIDATE CONSTRAINT\`.
5. For new column and index names, read reference/naming.md.
6. Before you finish, run \`scripts/check-migration.sh <file>\` and paste its output in the pull request.
   If it reports a problem, fix the migration; do not change the script.`, ".claude/skills/write-migration/SKILL.md (after)"),
        p("Script là phần không phụ thuộc vào phán đoán của agent. Nó cố tình ngắn: nó thất bại với đúng các pattern đã gây ra hai sự cố."),
        code("bash", `
#!/usr/bin/env bash
# scripts/check-migration.sh <migration.sql> - fails on patterns that lock large tables
set -euo pipefail
file="$1"
big='enrollments|progress_events|submissions|leaderboard_entries'
status=0
if grep -Eiq "UPDATE[[:space:]]+($big)" "$file"; then
  echo "FAIL: backfill of a large table inside a migration (use a batched job)"; status=1
fi
if grep -Eiq "SET NOT NULL" "$file"; then
  echo "FAIL: SET NOT NULL scans the table under an exclusive lock (use CHECK ... NOT VALID)"; status=1
fi
[ "$status" -eq 0 ] && echo "OK: $file"
exit "$status"`, "scripts/check-migration.sh"),
        p("Chạy lại task trong một phiên mới và transcript thay đổi đúng ở chỗ quan trọng: skill được mở, migration chỉ thêm một cột nullable, một job backfill xuất hiện trong `jobs/backfill/`, và mô tả pull request có dòng `OK: db/migrations/...`. Dòng cuối đó là bằng chứng mà reviewer kiểm tra được mà không cần tin agent."),

        h2("5. Kiểm tra mọi SKILL.md trong CI"),
        p("Sự cố do một file skill sai theo cách không ai để ý gây ra. Một file mà agent phụ thuộc vào xứng đáng được đối xử như code: một phép kiểm tra chạy trên mọi pull request. Phép kiểm tra của CodeDev cố tình nghiêm ngặt và tường minh, để mức dễ dãi của từng công cụ không còn quan trọng:"),
        bullets([
            "File bắt đầu bằng một dòng `---` và frontmatter được đóng bằng một dòng `---` khác.",
            "`name` là chữ thường và chữ số nối bằng từng gạch ngang đơn, tối đa 64 ký tự, và bằng tên thư mục.",
            "`description` có mặt, tối đa 1024 ký tự, và chứa cụm \"use when\" - quy ước của team để nói khi nào skill áp dụng.",
            "Phần thân không rỗng.",
        ]),
        callout("info", "Quy tắc của bạn, khớp với đặc tả",
            "Giới hạn 64 và 1024 ký tự cùng name chữ thường nối gạch ngang là các ràng buộc mà định dạng đã công bố ghi lại tại thời điểm viết bài; hãy xem đặc tả hiện hành khi bạn dựng phép kiểm tra của riêng mình. Cụm \"use when\" không thuộc định dạng: nó là quy ước của team, và một phép kiểm tra là cách duy nhất để một quy ước sống sót qua nhiều tác giả và nhiều agent."),
        p("Phép kiểm tra chỉ cần một phần rất nhỏ của YAML (các dòng `key: value`, có thể có dấu nháy), nên nó không cần thư viện nào và chạy trong vài mili giây. Nối nó vào CI cạnh lint:"),
        code("yaml", `
# .github/workflows/ci.yml (excerpt)
- run: npm ci
- run: node scripts/check-skills.mjs .claude/skills
- run: npm run lint
- run: npm test`, "ci.yml"),
        p("Giờ hãy lắp ráp trình kiểm tra. Test runner truyền vào tên một thư mục skill và toàn bộ nội dung SKILL.md của nó, rồi in ra các lỗi bạn trả về, theo một thứ tự cố định."),
        challenge("chal_coding_acp_212"),

        h2("6. Cách xác minh một skill hoạt động"),
        bullets([
            "**Phép kiểm tra CI chạy qua** với mọi thư mục skill, và thất bại khi bạn cố tình làm hỏng một name hoặc làm rỗng một description.",
            "**Lần chạy thuận:** giao cho agent một task mà skill được viết cho, trong một phiên mới. Trong transcript, SKILL.md được đọc và script được chạy; trong diff, quy trình được làm theo.",
            "**Lần chạy nghịch:** giao cho nó một task không liên quan (\"fix the typo in the leaderboard title\"). Skill không nên được mở. Nếu có, description quá rộng.",
            "**Bằng chứng trong pull request:** yêu cầu output của script trong mô tả PR, như skill yêu cầu. Reviewer kiểm tra output, không phải bản tóm tắt của agent.",
            "**Kiểm tra lại sau khi sửa:** khi ai đó đổi description hoặc di chuyển file, chạy lại hai phiên đó. Skill là code được một model thực thi; nó có thể bị hồi quy.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Description không nói khi nào.** \"Database things\" không bao giờ được chọn. Cách nhận ra: skill xuất hiện trong danh sách của phiên nhưng SKILL.md của nó không bao giờ được đọc ở những task nó được viết cho.",
            "**Mọi thứ đều nằm trong SKILL.md.** Một phần thân 900 dòng được nạp trọn mỗi lần skill được dùng. Cách nhận ra: phần thân chứa bảng hoặc văn bản tham chiếu mà chỉ một số lần chạy cần; chuyển chúng vào `reference/` và trỏ tới.",
            "**Văn xuôi ở chỗ một script làm được.** \"Make sure there is no UPDATE of a large table\" là một lời nhờ; một script thất bại là một phép kiểm tra. Cách nhận ra: những bước một lệnh xác minh được nhưng chỉ được mô tả.",
            "**Name và thư mục lệch nhau.** Đổi tên thư mục mà không đổi name (hoặc ngược lại) làm hỏng các công cụ dựa vào chúng. Cách nhận ra: phép kiểm tra CI, hoặc một `name` có chữ hoa hay dấu cách.",
            "**Cài một skill bạn chưa đọc.** Script của skill chạy với quyền của agent. Cách nhận ra: một thư mục skill trong pull request có script mà không ai trong team viết hay review.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một Agent Skill là một thư mục có SKILL.md (name, description, hướng dẫn) cùng script và tài liệu tham chiếu tùy chọn, được nạp theo từng bước: description luôn luôn, phần thân khi task phù hợp, các file khi phần thân trỏ tới chúng.",
            "Description là ngòi kích hoạt: nói skill làm gì và khi nào dùng nó. Dùng AGENTS.md cho quy tắc mọi task cần, skill cho quy trình một số task cần, và phép kiểm tra cho bất cứ thứ gì máy cưỡng chế được.",
            "Đối xử với skill như code: validate mọi SKILL.md trong CI, xác minh bằng một phiên thuận và một phiên nghịch, và yêu cầu output của script làm bằng chứng trong pull request.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Anthropic: Agent Skills overview and best practices (platform.claude.com/docs), và đặc tả mở Agent Skills mà nó liên kết tới - xem phiên bản hiện hành để biết quy tắc frontmatter chính xác",
            "Tài liệu Claude Code: skills in a project - code.claude.com/docs/en/skills",
            "agents.md - định dạng AGENTS.md (bài 1.3)",
            "Tài liệu PostgreSQL: ALTER TABLE (ADD CONSTRAINT ... NOT VALID, VALIDATE CONSTRAINT) và thiết lập log_lock_waits",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một quy trình mà team bạn giải thích đi giải thích lại trong các lần review (một release, một migration, thêm một feature flag). Viết nó thành một skill: một description có \"Use when\", phần thân dưới 60 dòng, và một script kiểm tra kết quả. Chạy trình validate của bạn từ bài tập lên nó, rồi chạy hai phiên agent - một task nó nên kích hoạt, một task nó không nên - và giữ các transcript làm bằng chứng."),
    ],
});
