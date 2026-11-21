// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Phát triển theo spec: spec, kế hoạch & task đủ nhỏ cho agent",
    description:
        "\"Thêm chứng chỉ khóa học\" đã thành một pull request 34 file mà không ai thực sự review nổi, và chứng chỉ được cấp cho người học đã trượt bài trắc nghiệm, cấp hai lần cho người học bấm đúp, và cấp cho một người học có kết quả đã bị thu hồi. Bạn sẽ học ba điểm kiểm soát của phát triển theo spec - một spec nói cái gì và vì sao, một kế hoạch nói làm thế nào để con người review trước khi có code, và các task đủ nhỏ cho một phiên agent, mỗi task có tiêu chí chấp nhận và một lệnh kiểm tra - rồi hiện thực task đầu tiên, phép kiểm tra điều kiện nhận chứng chỉ, đúng theo spec của nó.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Ba tuần sau khi chứng chỉ ra mắt trên https://app.codedev.test, bộ phận hỗ trợ có một danh sách: người học trượt phần lớn bài trắc nghiệm vẫn có chứng chỉ, vài người học có hai chứng chỉ cho cùng một khóa học, và một người học bị thu hồi kết quả trắc nghiệm vì chép đáp án vẫn tải được một chứng chỉ. Tính năng đến từ một yêu cầu duy nhất gửi coding agent, \"Add course certificates for completed courses\", và xuất hiện dưới dạng PR #517: 34 file, 2.480 dòng thêm vào, một migration, một API, một trình dựng PDF, một email và một trang admin. Các reviewer đọc phần mô tả, lướt qua diff và approve. Các quy tắc sản phẩm nằm trong ticket, nhưng agent chưa bao giờ được đưa ticket đó.",
    },

    content: [
        h2("1. Sự cố: một prompt, một pull request khổng lồ"),
        p("Yêu cầu chỉ có một dòng, vì tính năng nghe quen thuộc:"),
        code("text", `
> Add course certificates for completed courses. Learners should be able to
> download a PDF certificate from the course page.`, "the request"),
        p("Agent làm việc 40 phút và mở một pull request. Phần mô tả của nó tự tin và dài:"),
        code("text", `
PR #517  feat: course certificates

- New table learning.certificates and migration
- POST /api/certificates issues a certificate when the course is complete
- PDF rendering with the learner's name, course title and date
- "Certificate ready" email, admin page to list certificates
- 41 new tests, all passing

I assumed a course is complete when every lesson has been opened and every
quiz has at least one attempt.

 34 files changed, 2480 insertions(+), 112 deletions(-)`, "PR description, written by the agent"),
        p("Dòng quan trọng nhất trong cả pull request là dòng bắt đầu bằng \"I assumed\". Nó định nghĩa điều kiện nhận chứng chỉ, quy tắc duy nhất mà tính năng tồn tại để phục vụ, và nó sai: bài học đã mở thay vì đã hoàn thành, lượt làm trắc nghiệm thay vì lượt đạt. Nó nằm giữa một danh sách gạch đầu dòng và một bảng thống kê diff, và hai reviewer đã approve PR mà không bàn tới nó."),

        h2("2. Đọc bằng chứng"),
        p("Mỗi ticket hỗ trợ ứng với một quy tắc không ai nêu ra. Ba truy vấn trên production làm điều đó cụ thể:"),
        code("sql", `
-- certificates issued to learners below the course's quiz threshold
SELECT count(*) FROM learning.certificates c
JOIN learning.course_quiz_stats s USING (user_id, course_id)
WHERE s.passed * 100 < s.threshold_percent * s.total;
 count
-------
    31

-- the same learner and course more than once (double click on "Get certificate")
SELECT user_id, course_id, count(*) FROM learning.certificates
GROUP BY user_id, course_id HAVING count(*) > 1;
 user_id  | course_id               | count
----------+-------------------------+-------
 u_51a0e2 | typescript-foundations  |     2
 u_9c13f7 | web-http-fundamentals   |     2
 ...  (9 rows)

-- certificates for results that were revoked for academic integrity
SELECT count(*) FROM learning.certificates c
JOIN identity.integrity_flags f USING (user_id, course_id)
WHERE f.revoked;
 count
-------
     2`, "psql"),
        p("Ba quy tắc - đạt bài trắc nghiệm, mỗi khóa học một chứng chỉ, không có chứng chỉ sau khi bị thu hồi - đã được viết trong ticket. Agent chưa bao giờ thấy ticket, đưa ra một giả định nghe hợp lý, và viết 41 kiểm thử xác nhận giả định đó. Review 2.480 dòng không bắt được một giả định sai chôn trong một câu. Review một spec 15 dòng thì bắt được."),

        h2("3. Ý tưởng cốt lõi: ba điểm kiểm soát trước và giữa các phần code"),
        p("Khóa học trước đã cho thấy một spec ngắn và các kiểm thử chấp nhận lấp những khoảng trống mà agent sẽ lấp bằng phỏng đoán như thế nào. Cách đó hiệu quả với một hàm. Với một tính năng, xuất hiện thêm hai vấn đề: agent tự chọn thiết kế (code nằm ở đâu, database đảm bảo điều gì), và công việc đến dưới dạng một thay đổi quá lớn để review. Phát triển theo spec chia công việc thành ba sản phẩm, và mỗi sản phẩm là một điểm kiểm soát nơi con người có thể chỉnh hướng với chi phí thấp:"),
        bullets([
            "**Spec: cái gì và vì sao.** Ai làm gì, các quy tắc dưới dạng tiêu chí chấp nhận được đánh số, mỗi trường hợp thất bại trả về gì, cái gì nằm ngoài phạm vi, và các câu hỏi còn mở. Không có thiết kế. Reviewer đọc trong năm phút, và product owner có thể nói \"không, người học bị thu hồi không bao giờ được nhận\".",
            "**Kế hoạch: làm thế nào.** Code đặt ở đâu, dùng những module có sẵn nào, database đảm bảo gì và code kiểm tra gì, các rủi ro. Nửa trang. Đây là nơi bạn bắt được \"agent sẽ đặt điều kiện nhận chứng chỉ trong một truy vấn SQL mà không kiểm thử nào chạm tới\" trước khi có dòng code nào.",
            "**Task: theo những bước nào.** Một danh sách có thứ tự, mỗi task đủ nhỏ cho một phiên agent và một lần review, mỗi task có các file nó được chạm vào, tiêu chí chấp nhận gắn với spec, và một lệnh kiểm tra đỏ trước task và xanh sau đó.",
        ]),
        p("Mỗi sản phẩm cũng là ngữ cảnh: agent làm task T3 đọc spec, kế hoạch và T3, chứ không phải giữ cả tính năng trong đầu. Và mọi task kết thúc bằng một phép kiểm tra agent chạy được - quy tắc của bài 1.1, áp dụng cho từng bước."),
        h3("Nhỏ cỡ nào là đủ nhỏ"),
        bullets([
            "**Một mối quan tâm.** Các quy tắc điều kiện, hoặc bảng và tính duy nhất của nó, hoặc route. Không phải hai trong số đó.",
            "**Một phiên.** Agent làm xong mà ngữ cảnh không bị lấp đầy bởi các lần thử trước. Nếu một task cần nghỉ giữa chừng, đó là hai task.",
            "**Một lần review.** Một diff reviewer đọc kỹ được trong khoảng 15 phút - trên thực tế tối đa vài trăm dòng.",
            "**Một phép kiểm tra.** Một lệnh thất bại lúc này và chạy qua khi task xong. Nếu bạn không gọi tên được nó, task chưa sẵn sàng.",
        ]),
        h3("Khi nào không nên"),
        bullets([
            "**Một thay đổi nhỏ, đã hiểu rõ.** Một bản sửa lỗi kèm kiểm thử đang thất bại không cần kế hoạch và danh sách task; kiểm thử chính là spec.",
            "**Một spike.** Nếu bạn chưa biết một việc có khả thi không, hãy để agent khám phá trên một branch dùng xong bỏ, rồi viết spec từ những gì bạn học được.",
            "**Một spec phình thành tài liệu không ai đọc.** Một spec 20 trang bị con người bỏ qua và chỉ được agent làm theo một phần. Nếu spec dài hơn code nó mô tả, hãy cắt bớt.",
        ]),
        callout("info", "Công cụ cho phát triển theo spec",
            "Một số công cụ hiện đóng gói quy trình này: GitHub Spec Kit sinh ra các file spec, kế hoạch và task cùng prompt cho chúng, và một số IDE agentic như Kiro có sẵn các bước yêu cầu, thiết kế và task. Tên file, lệnh và các bước của chúng thay đổi giữa các phiên bản, nên hãy xem tài liệu hiện hành. Các điểm kiểm soát quan trọng hơn công cụ: file Markdown thông thường trong repository và một quy trình review có kỷ luật dùng được với mọi agent."),

        h2("4. Ví dụ minh họa: chứng chỉ, lần thứ hai"),
        p("Team bỏ PR #517 (giữ lại template PDF), và viết ba file ngắn trong `docs/specs/certificates/`. Đầu tiên là spec. Product owner trả lời các câu hỏi còn mở trước khi ai đó viết kế hoạch:"),
        code("text", `
# Course certificates v1 - spec

Why: learners who finish a premium course want proof. PR #517 issued
certificates to learners who had not earned them.

A learner asks for the certificate of one course. They are eligible when:
  AC1  every required lesson of the course is completed
  AC2  the share of the course's quiz challenges they passed is at least the
       course's threshold (quizzes of other courses do not count; a course
       without quizzes passes)
  AC3  every coding challenge of the course is passed
  AC4  their results for the course are not revoked (academic integrity)
  AC5  a certificate is issued once per learner and course; asking again
       returns the same certificate
  AC6  a learner record that is not well-formed is rejected as invalid_record,
       with no other reason
  AC7  a learner who is not eligible gets every reason that applies, in the
       order AC1, AC2, AC3, AC4, AC5

Out of scope for v1: email, sharing, an admin page.
Open questions: none (answered by product on 2026-10-20).`, "docs/specs/certificates/spec.md"),
        p("Sau đó là kế hoạch, được một lập trình viên senior review trong mười phút. Đây là nơi chứa các quyết định thiết kế, để agent không tự mình đưa ra chúng:"),
        code("text", `
# Certificates v1 - plan

- Eligibility is a pure function in lib/certificates/eligibility.ts: course
  rules + the learner's record in, { eligible, reasons } out. No I/O, so every
  rule is a fast unit test.
- The route loads the record with the existing query lib/progress/learnerRecord.ts
  (it already returns completed lessons, passed challenges and the revoked flag).
- "Issued once" is enforced by the database: UNIQUE (user_id, course_id) and
  INSERT ... ON CONFLICT DO NOTHING, then SELECT. A double click cannot create
  two rows, whatever the code does. The eligibility function only reports
  already_issued when the record already has an issue date.
- PDF: reuse the template from #517, rendered on demand from the stored row.

Risk: AC2 counts passed quiz challenges, not attempts (the #517 bug).`, "docs/specs/certificates/plan.md"),
        p("Hãy để ý quyết định ở gạch đầu dòng thứ ba. Spec nói \"cấp một lần\"; kế hoạch quyết định rằng database đảm bảo điều đó, vì một phép kiểm tra chỉ trong code không thể chặn hai request đồng thời. Đó là một quyết định thiết kế, giờ nó được nhìn thấy và được review, và các task kế thừa nó. Tiếp theo là danh sách task:"),
        code("text", `
# Certificates v1 - tasks

## T1  Eligibility check (pure function, no I/O)
Files: lib/certificates/eligibility.ts, tests/certificates/eligibility.test.ts
Acceptance:
  - AC1-AC7 each have at least one test named after the criterion (AC5: a record with an issue date gets already_issued)
  - a learner who breaks several rules gets every reason, in the AC7 order
Check: \`npx vitest run tests/certificates/eligibility.test.ts\`
Depends on: -

## T2  Certificates table and repository
Files: db/migrations/20261026_001_certificates.sql, lib/certificates/repository.ts, tests/certificates/repository.test.ts
Acceptance:
  - a second insert for the same learner and course returns the existing row and adds none (AC5)
  - two concurrent inserts for the same pair leave exactly one row
Check: \`npm run db:verify && npx vitest run tests/certificates/repository.test.ts\`
Depends on: -

## T3  POST /api/certificates
Files: app/api/certificates/route.ts, lib/certificates/issue.ts, tests/certificates/issue.test.ts
Acceptance:
  - eligible: 201 with the certificate; asking again: 200 with the same certificate id
  - not eligible: 403 with the reasons from T1, and no row inserted
Check: \`npx vitest run tests/certificates/issue.test.ts\`
Depends on: T1, T2

## T4  PDF download
Files: app/certificates/[id]/pdf/route.ts, lib/certificates/pdf.ts, tests/certificates/pdf.test.ts
Acceptance:
  - the PDF of a stored certificate contains the learner's name, the course title and the issue date
  - a certificate id of another learner returns 404
Check: \`npx vitest run tests/certificates/pdf.test.ts\`
Depends on: T3`, "docs/specs/certificates/tasks.md"),
        p("Mỗi dòng chấp nhận là một câu mà một kiểm thử phân định được. Mỗi phép kiểm tra là một lệnh. T1 và T2 không phụ thuộc nhau, nên hai phiên agent có thể làm chúng song song, mỗi phiên trên branch riêng. Và không task nào chạm vào quá ba file."),
        h3("Lint danh sách task"),
        p("Danh sách task mục nát như mọi tài liệu khác: ai đó thêm \"T5: polish the UI, make it work properly\" mà không có phép kiểm tra. Một script nhỏ trong CI giữ cho định dạng trung thực. Nó không đánh giá task có phải ý hay không, chỉ xem agent có thể biết khi nào task xong hay không:"),
        code("javascript", `
// scripts/check-tasks.mjs - usage: node scripts/check-tasks.mjs docs/specs/certificates/tasks.md
import fs from "node:fs";

const VAGUE = /\\b(correctly|properly|robust|clean|as expected|works|nicely|handles? errors)\\b/i;
const MAX_FILES = 5;
const problems = [];

for (const section of fs.readFileSync(process.argv[2], "utf8").split(/^## /m).slice(1)) {
    const lines = section.split("\\n");
    const id = lines[0].split(/\\s+/)[0];
    const value = (name) => lines.find((l) => l.startsWith(\`\${name}:\`))?.slice(name.length + 1).trim() ?? "";

    const files = value("Files").split(",").map((f) => f.trim()).filter(Boolean);
    const start = lines.findIndex((l) => l.startsWith("Acceptance:"));
    const acceptance = [];
    for (let i = start + 1; start >= 0 && /^\\s+-/.test(lines[i] ?? ""); i++) acceptance.push(lines[i].replace(/^\\s+-\\s*/, ""));
    const check = value("Check").match(/\`([^\`]+)\`/)?.[1];

    if (files.length === 0) problems.push(\`\${id}: no Files\`);
    if (files.length > MAX_FILES) problems.push(\`\${id}: \${files.length} files - split the task\`);
    if (acceptance.length === 0) problems.push(\`\${id}: no Acceptance criteria\`);
    for (const line of acceptance) if (VAGUE.test(line)) problems.push(\`\${id}: not checkable: "\${line}"\`);
    if (!check) problems.push(\`\${id}: no Check command in backticks\`);
}
for (const problem of problems) console.log(problem);
console.log(problems.length ? \`\${problems.length} problem(s)\` : "tasks OK");
process.exitCode = problems.length ? 1 : 0;`, "scripts/check-tasks.mjs"),
        code("bash", `
$ node scripts/check-tasks.mjs docs/specs/certificates/tasks.md
tasks OK

$ node scripts/check-tasks.mjs docs/specs/onboarding/tasks.md
T5: not checkable: "the wizard works correctly on mobile"
T5: no Check command in backticks
2 problem(s)`, "terminal"),

        challenge("chal_quiz_acp_121"),

        h2("5. Giao một task cho agent"),
        p("Khi ba file đã được commit, yêu cầu cho một task rất ngắn, và mỗi từ đều chỉ tới thứ đã được viết ra:"),
        code("text", `
Do task T1 from docs/specs/certificates/tasks.md.
Read spec.md and plan.md in the same folder first.

Only create or change the two files listed in T1. Do not start T2-T4.
Write the tests first, one per acceptance criterion, and show me the list of
test names before you implement. If the spec does not answer a question,
stop and ask; do not choose.

Done when the T1 check passes and  git diff --stat  lists only the T1 files.`, "the request for T1"),
        p("Ba thói quen tạo nên khác biệt ở đây. **Mỗi phiên một task**: một phiên mới cho T2, để ngữ cảnh từ các lần thử của T1 không lọt vào. **Tên kiểm thử trước code**: danh sách tên là một lần review hai phút cho thấy agent có hiểu mọi tiêu chí không. **Dừng lại và hỏi**: một câu hỏi từ agent là một lỗ hổng trong spec; câu trả lời đi vào `spec.md` và trở thành một tiêu chí chấp nhận, không chỉ là một câu trả lời trong chat."),
        callout("tip", "Đến lượt bạn",
            "Bài tập bên dưới là T1. Phần mô tả của nó chính là spec, viết chính xác như agent sẽ nhận được. Editor chứa module với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai, giống như lần thử đầu của agent thường vậy: đối chiếu từng mảnh với các tiêu chí trước khi đặt nó vào. Các ca kiểm thử ẩn kiểm tra mọi tiêu chí và các trường hợp biên mà spec nêu."),
        challenge("chal_coding_acp_122"),

        h2("6. Cách xác minh spec, kế hoạch và từng task"),
        numbered([
            "**Lần mỗi tiêu chí tới một kiểm thử.** Đặt danh sách AC cạnh tên các kiểm thử của task. Một tiêu chí không có kiểm thử là một quy tắc agent có thể bỏ qua; một kiểm thử không có tiêu chí là hành vi không ai yêu cầu.",
            "**Đỏ trước khi xanh.** Chạy phép kiểm tra của task trước khi agent bắt đầu. Nó phải thất bại, ở một assertion. Một phép kiểm tra đã chạy qua sẵn không thể cho bạn biết task đã xong.",
            "**So diff với Files của task.** `git diff --stat origin/main...HEAD` chỉ được liệt kê các file của task. Mọi thứ khác là một task sau được làm mà không có kế hoạch, hoặc phạm vi bị lan rộng.",
            "**Review các quyết định của kế hoạch trong code.** Với T2: tính duy nhất nằm trong migration (`UNIQUE (user_id, course_id)`), hay chỉ trong một câu `if` ở TypeScript? Grep để tìm.",
            "**Giữ spec đúng sự thật.** Khi câu trả lời cho một câu hỏi làm thay đổi hành vi, hãy sửa `spec.md` trong cùng pull request với code. Một spec mâu thuẫn với code sẽ đánh lừa phiên agent tiếp theo.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Task cỡ một tính năng.** \"Thêm chứng chỉ\" là một tính năng, không phải một task. Cách nhận ra: không có một lệnh duy nhất nào nói được là nó xong, và thống kê diff trải qua migration, route, UI và email.",
            "**Giả định nằm trong mô tả PR.** \"I assumed ...\" là một quyết định lẽ ra spec phải đưa ra. Cách nhận ra: tìm trong mô tả PR và session log của agent các cụm \"assumed\", \"I chose\", \"defaulting to\" rồi đưa từng cái vào spec hoặc bác bỏ nó.",
            "**Một kế hoạch không ai review.** Nếu kế hoạch được sinh ra và chấp nhận mà không đọc, agent đã tự mình thiết kế. Cách nhận ra: kế hoạch không có quyết định nào con người có thể phản đối, hoặc không có rủi ro nào.",
            "**Tiêu chí chấp nhận là tính từ.** \"Works correctly\", \"clean\", \"robust\". Cách nhận ra: bạn không viết được tên kiểm thử cho dòng đó. Script lint ở trên đánh dấu những từ phổ biến.",
            "**Các task dùng chung file.** Hai task sửa cùng một file trong các phiên song song tạo ra xung đột và các lần review lẫn lộn. Cách nhận ra: cùng một đường dẫn dưới Files trong hai task mà không có phụ thuộc giữa chúng.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Phát triển theo spec thêm ba điểm kiểm soát: một spec nói cái gì và vì sao với tiêu chí chấp nhận được đánh số, một kế hoạch nói làm thế nào để con người review trước khi có code, và một danh sách task.",
            "Một task đủ nhỏ khi nó có một mối quan tâm, vừa một phiên và một lần review, và kết thúc bằng một lệnh kiểm tra đỏ trước và xanh sau; mỗi dòng chấp nhận phải để một kiểm thử phân định được.",
            "Giao cho agent từng task một với spec và kế hoạch làm ngữ cảnh, yêu cầu tên kiểm thử trước và câu hỏi thay vì giả định, và xác minh bằng cách lần tiêu chí tới kiểm thử và diff tới các file của task.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "GitHub Spec Kit: quy trình spec, kế hoạch và task cho coding agent - github.com/github/spec-kit (xem tài liệu hiện hành; lệnh có thay đổi)",
            "Tài liệu Claude Code: common workflows, planning before editing - code.claude.com/docs/en/overview",
            "AGENTS.md: nơi agent tìm hướng dẫn của dự án, chẳng hạn vị trí của spec - agents.md",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một tính năng trong backlog của bạn cần một hai ngày để làm. Viết spec.md (tối đa 20 dòng, tiêu chí chấp nhận được đánh số, ngoài phạm vi, câu hỏi còn mở), plan.md (tối đa 10 gạch đầu dòng, ít nhất một quyết định và một rủi ro) và tasks.md theo định dạng ở trên, rồi chạy script lint lên nó. Sau đó giao T1 cho một coding agent với yêu cầu ở mục 5 và so tên kiểm thử của nó với các tiêu chí của bạn trước khi nó viết dòng code nào."),
    ],
});
