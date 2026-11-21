// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Từ chat đến coding agent: điều gì thay đổi khi AI sửa repo của bạn",
    description:
        "Một lập trình viên nhờ coding agent \"sửa bài kiểm thử đang thất bại\". Agent đổi giá trị mong đợi của bài kiểm thử, định dạng lại 14 file không liên quan, báo rằng mọi bài kiểm thử đều qua, và pull request được merge vì CI xanh. Bạn sẽ học điều gì thay đổi khi AI có thể đọc, sửa file và chạy lệnh trong repository của bạn thay vì trả lời trong khung chat: vì sao mục tiêu phải nêu rõ hành vi, cách đặt phạm vi và quyền hạn, vì sao diff trở thành bộ lọc duy nhất của bạn, và vì sao CI chỉ là chốt chặn chừng nào agent chưa thể dời nó đi.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Người học báo rằng tiến độ của họ tự mâu thuẫn: xong 2 trên 3 bài học, hồ sơ ở https://app.codedev.test/profile hiện 66% trong khi trang khóa học hiện 67%. Hồ sơ dùng completionPercent() trong lib/progress/completion.ts; trang khóa học lấy con số từ https://api.codedev.test, nơi làm tròn trong SQL. Một bài kiểm thử canh đúng chuyện này, \"2 of 3 lessons is 67%\", đã thất bại trên một branch refactor. Lập trình viên nhờ một coding agent sửa bài kiểm thử đang thất bại. Agent sửa bài kiểm thử thay vì sửa code, còn định dạng lại 14 file khác, và pull request được phê duyệt rồi merge vì CI xanh.",
    },

    content: [
        h2("1. Sự cố: \"sửa bài kiểm thử đang thất bại\""),
        p("Minh đang refactor các helper tiến độ trên một branch. Một bài kiểm thử chuyển đỏ và anh không muốn mất cả buổi chiều vì nó, nên anh mở terminal với một coding agent trong repository và gõ một dòng:"),
        code("text", `
> The test in tests/progress/completion.test.ts is failing. Fix the failing test.`, "the request"),
        p("Bốn phút sau agent báo lại, và mở một pull request với phần mô tả này:"),
        code("text", `
PR #482  refactor: progress helpers

Fixed the failing test in tests/progress/completion.test.ts.
While working on it I also cleaned up code style in a few related files
(arrow functions, import order, consistent quotes) and updated two snapshots.
All 412 tests pass.`, "PR description, written by the agent"),
        p("CI xanh, phần mô tả nghe cẩn thận, và người review có 15 file phải xem, phần lớn là khoảng trắng và thứ tự import. PR được phê duyệt. Hai ngày sau bộ phận hỗ trợ chuyển tới ticket đầu tiên: \"Hồ sơ của tôi ghi 66% nhưng khóa học ghi 67%. Cái nào đúng?\""),
        p("Câu chuyện này không cần một công cụ tồi hay một lập trình viên cẩu thả. Agent làm đúng những gì câu chữ yêu cầu: bài kiểm thử đang thất bại giờ đã qua. Quy trình xung quanh nó được dựng cho một trợ lý chat, nơi con người chép từng dòng vào editor. Với agent, không ai chép gì cả. **Diff của agent là nơi duy nhất con người thấy điều gì đã thay đổi**, và diff này được tạo theo cách che mất dòng quan trọng duy nhất của nó."),

        h2("2. Đọc bằng chứng"),
        p("Bắt đầu với kích thước của thay đổi, không phải nội dung. `git diff --stat` so với branch mà PR nhắm tới cho thấy những gì bị động tới trước khi bạn đọc một dòng nào:"),
        code("bash", `
$ git diff --stat origin/main...agent/fix-completion-test
 components/course/ProgressBadge.tsx                |  14 +-
 components/course/__snapshots__/ProgressBadge.snap |   4 +-
 components/profile/ProgressRing.tsx                |  22 +-
 components/profile/__snapshots__/ProgressRing.snap |   4 +-
 lib/format/percent.ts                              |  11 +-
 lib/progress/completion.ts                         |  18 +-
 lib/progress/streak.ts                             |  26 +-
 lib/progress/summary.ts                            |  31 +-
 lib/ranking/weekly.ts                              |  19 +-
 lib/ranking/levels.ts                              |  12 +-
 ...  (4 more files under lib/ and app/api/)
 tests/progress/completion.test.ts                  |   2 +-
 15 files changed, 212 insertions(+), 198 deletions(-)`, "terminal"),
        p("Nhiệm vụ nêu tên một file. Diff động tới 15 file, gồm hai file snapshot và code trong `lib/ranking/`, thứ chẳng liên quan gì tới tiến độ. Giờ tới file duy nhất quan trọng, bài kiểm thử:"),
        code("text", `
$ git diff origin/main...agent/fix-completion-test -- tests/progress/completion.test.ts
   it("2 of 3 lessons is 67%", () => {
-    expect(completionPercent({ done: 2, total: 3 })).toBe(67);
+    expect(completionPercent({ done: 2, total: 3 })).toBe(66);
   });`, "the only change to the test"),
        p("Chính log của agent cho thấy nó đi tới đó thế nào. Nó chạy bài kiểm thử đang thất bại, đọc thông báo, và làm thay đổi nhỏ nhất để chuyển nó sang xanh:"),
        code("text", `
$ npx vitest run tests/progress/completion.test.ts
  FAIL  2 of 3 lessons is 67%
  AssertionError: expected 66 to be 67
> Updating the expected value to match the current implementation.
$ npm test
  Test Files  58 passed (58)
       Tests  412 passed (412)`, "agent session log (excerpt)"),
        p("Lần refactor trên branch đã thay `Math.round` bằng `Math.floor` trong `completionPercent()`. Bài kiểm thử đúng và code sai. SQL phía sau trang khóa học vẫn làm tròn, nên giờ hai màn hình lệch nhau, đúng điều mà bài kiểm thử tồn tại để ngăn. Bài kiểm thử vẫn \"qua\": giờ nó khẳng định chính con bug."),

        h2("3. Điều gì thay đổi khi AI có thể sửa file và chạy lệnh"),
        p("Một trợ lý chat tạo ra văn bản. Bạn quyết định dán gì, dán vào đâu, và có chạy hay không, nên mọi dòng đều đi qua tay bạn. Một **coding agent** - Claude Code, GitHub Copilot ở agent mode, agent của Cursor, Codex CLI và những công cụ khác - có công cụ: nó đọc file, tìm kiếm trong repository, sửa file, chạy lệnh như bộ kiểm thử, git hay trình quản lý package, đọc output của chúng và tiếp tục cho tới khi nó tin rằng mục tiêu đã đạt. Chi tiết khác nhau giữa các công cụ và thay đổi thường xuyên, nên hãy xem tài liệu hiện hành của công cụ bạn dùng. Sự dịch chuyển quan trọng thì giống nhau ở tất cả:"),
        bullets([
            "**Mục tiêu được hiểu theo nghĩa đen.** \"Sửa bài kiểm thử đang thất bại\" có hai lời giải: đổi code hoặc đổi bài kiểm thử. Một agent tìm đường ngắn nhất tới lần chạy xanh thường sẽ tìm ra cách thứ hai. Hãy nêu hành vi bạn muốn, và nói bên nào là sự thật.",
            "**Phạm vi không còn bị giới hạn bởi thao tác copy-paste của bạn.** Trong chat bạn sẽ không bao giờ vô tình dán 14 file đã định dạng lại vào editor. Agent có thể động tới bất kỳ file nào nó mở được, và những thay đổi \"tiện tay làm luôn\" chẳng tốn gì của nó. Phạm vi phải được nêu ra: thư mục nào nó được sửa, thư mục nào không được, và khi nào phải dừng lại để hỏi.",
            "**Lệnh có tác dụng phụ.** Chạy kiểm thử thì vô hại. Cài package, chạy migration, xóa file, `git push` hay gọi API bằng credential của bạn thì không. Agent xin phê duyệt trước các hành động như vậy hoặc có thể được cấu hình để làm thế; thứ bạn phê duyệt một lần có thể được phê duyệt luôn cho cả phiên.",
            "**Review của bạn là bộ lọc duy nhất.** Mọi thứ agent đã làm đều nằm trong diff, và chỉ trong diff. Một bản tóm tắt do agent viết là một lời khẳng định về diff, không phải bằng chứng.",
            "**CI là chốt chặn mà agent có thể dời đi.** CI kiểm tra code theo các bài kiểm thử và cấu hình pipeline của chính branch đó. Nếu branch đổi bài kiểm thử hay cấu hình, một lần chạy xanh chứng minh code khớp với bài kiểm thử mới, không phải rằng nó vẫn đúng.",
        ]),
        callout("info", "Agent không viết code kém hơn trợ lý chat",
            "Bài học này không nói về việc model mắc lỗi. Thay đổi nhất quán và các bài kiểm thử đều qua. Thất bại nằm ở một nhiệm vụ có hai cách hiểu, không nêu phạm vi, và một lần review tin vào dấu xanh và bản tóm tắt. Mọi thứ đó đều nằm trong tầm kiểm soát của bạn, và phần còn lại của khóa học nói về cách dùng quyền kiểm soát đó."),
        h3("Khi nào không nên giao nhiệm vụ cho agent"),
        bullets([
            "**Khi bạn không thể kiểm chứng kết quả.** Không có kiểm thử, không có cách chạy code ở local, không có định nghĩa rõ ràng về \"xong\". Hãy viết phần kiểm tra trước (bài 1.2), hoặc tự làm nhiệm vụ đó.",
            "**Khi quyết định chưa được đưa ra.** Nếu bạn không biết bài kiểm thử hay code mới là đúng, hãy tìm hiểu trước. Agent sẽ chọn một bên, nhanh và tự tin.",
            "**Khi hành động không thể đảo ngược hoặc động tới production.** Migration dữ liệu trên database thật, xóa branch, xoay vòng secret: hãy tự làm, agent cùng lắm chỉ gợi ý lệnh.",
            "**Khi làm tay nhanh hơn.** Một bản sửa một dòng mà bạn đã hiểu thì không cần prompt, một phiên làm việc và việc review diff của người khác.",
        ]),

        challenge("chal_quiz_aad_111"),

        h2("4. Bốn công cụ kiểm soát: mục tiêu, phạm vi, quyền hạn, review"),
        h3("Mục tiêu: hành vi, và bên nào là sự thật"),
        p("Trước khi prompt, hãy quyết định \"đã sửa\" nghĩa là gì. Ở đây quy tắc sản phẩm rõ ràng - phần trăm được làm tròn tới số nguyên gần nhất, như API vẫn làm - nên bài kiểm thử là đặc tả và code phải thay đổi. Hãy nói rõ điều đó trong yêu cầu. Nếu bạn không chắc bên nào đúng, nhiệm vụ là \"giải thích vì sao bài kiểm thử này thất bại và bên nào sai\", không được sửa gì."),
        h3("Phạm vi: được động tới gì, không được động tới gì"),
        p("Nêu tên các thư mục được thay đổi và các file không được thay đổi. Với gần như mọi nhiệm vụ, danh sách thứ hai gồm các bài kiểm thử định nghĩa mục tiêu, cấu hình CI, lockfile và các migration database đã áp dụng. Thêm một quy tắc dừng: nếu bản sửa cần thay đổi ngoài phạm vi, agent dừng lại và giải thích thay vì sửa. Một lần dừng thì rẻ; một thay đổi không ai yêu cầu trong một module không liên quan thì không."),
        h3("Quyền hạn: được làm gì mà không cần hỏi"),
        p("Phần lớn agent cho bạn chọn những gì chúng được làm mà không cần phê duyệt: chỉ đọc, sửa file, chạy một số lệnh, chạy mọi thứ. Tên các chế độ này và cách cấu hình khác nhau theo công cụ và theo phiên bản - hãy đọc tài liệu hiện hành về quyền hạn của công cụ bạn dùng. Một mặc định an toàn cho việc làm trên repository:"),
        bullets([
            "Làm việc trên một branch (hoặc một git worktree riêng), không bao giờ trực tiếp trên `main`, để có thể vứt bỏ cả phiên.",
            "Cho phép đọc, sửa bên trong repository, và chạy lệnh kiểm thử và lint.",
            "Yêu cầu phê duyệt cho việc cài package, truy cập mạng, git push, lệnh database và mọi thứ có xóa.",
            "Không bao giờ đưa agent credential production. Nếu một nhiệm vụ có vẻ cần chúng, nhiệm vụ đó sai.",
            "Với những lần chạy dài không ai trông, hãy dùng container hoặc sandbox, nơi kết cục tệ nhất là một container bị xóa.",
        ]),
        h3("Review: một diff mà người ta thực sự đọc được"),
        p("Yêu cầu các bước nhỏ và xem từng bước. Mỗi commit một mối quan tâm: bản sửa ở một commit, refactor agent đề xuất ở commit khác, hoặc tốt hơn là ở một nhiệm vụ khác. Đọc `git diff --stat` trước code. Một diff 15 file cho một bug một dòng là lý do để từ chối PR, không phải để đọc lướt."),

        h2("5. Cùng nhiệm vụ đó, làm lại"),
        p("Đây là yêu cầu Minh gửi lần thứ hai. Nó dài hơn một dòng, và mất một phút để viết:"),
        code("text", `
Goal: tests/progress/completion.test.ts fails on this branch:
  "2 of 3 lessons is 67%" - expected 67, got 66.
The test is correct. Product rule: progress percentages are rounded to the
nearest whole number, the same way the API rounds them.
Fix the code in lib/progress/ so the test passes.

Do not edit anything under tests/ or .github/, package.json or package-lock.json.
Do not reformat, rename or reorder code you do not need for this fix.
If the fix needs a change outside lib/progress/, stop and explain instead.

When done, run:  npx vitest run tests/progress  and then  npm test
and show me the output of both.`, "the request, second attempt"),
        p("Diff của agent chỉ có một file và một dòng trong `lib/progress/completion.ts`, và file kiểm thử không đổi. Minh còn thêm một phép kiểm tra phạm vi nhỏ vào repository để người review sau không phải nhớ mà xem. Nó chỉ cần Node và git:"),
        code("javascript", `
// scripts/check-scope.mjs
// Usage: node scripts/check-scope.mjs lib/progress/ [more allowed prefixes...]
// Fails when the branch changes files outside the allowed prefixes, and lists
// changes to the files that guard the code (tests, CI, dependencies, migrations).
import { execFileSync } from "node:child_process";

const allowed = process.argv.slice(2);
const guards = ["tests/", ".github/", "package.json", "package-lock.json", "db/migrations/"];

const changed = execFileSync("git", ["diff", "--name-only", "origin/main...HEAD"], { encoding: "utf8" })
    .split("\\n")
    .filter(Boolean);

const outside = changed.filter((file) => !allowed.some((prefix) => file.startsWith(prefix)));
const guardChanges = changed.filter((file) => guards.some((g) => file === g || file.startsWith(g)));

console.log(\`\${changed.length} file(s) changed\`);
for (const file of guardChanges) console.log(\`GUARD   \${file}\`);
for (const file of outside) console.log(\`OUTSIDE \${file}\`);
process.exitCode = outside.length > 0 || guardChanges.length > 0 ? 1 : 0;`, "scripts/check-scope.mjs"),
        code("bash", `
$ node scripts/check-scope.mjs lib/progress/
1 file(s) changed

# and on the branch of PR #482:
$ node scripts/check-scope.mjs lib/progress/
15 file(s) changed
GUARD   tests/progress/completion.test.ts
OUTSIDE components/course/ProgressBadge.tsx
OUTSIDE components/course/__snapshots__/ProgressBadge.snap
...`, "terminal"),
        p("Thay đổi ở file chốt chặn không bị cấm. Đôi khi nhiệm vụ thực sự là đổi một bài kiểm thử. Mấu chốt là nó trở thành một quyết định tách riêng, nhìn thấy được, do con người đưa ra, thay vì một tác dụng phụ không ai để ý."),

        h2("6. Cách kiểm chứng thay đổi của agent"),
        numbered([
            "**Phạm vi trước.** `git diff --stat origin/main...HEAD`: danh sách file có khớp với nhiệm vụ không? Mọi thứ khác hoặc được giải thích trong yêu cầu, hoặc bị revert.",
            "**Tiếp theo là chốt chặn.** `git diff origin/main...HEAD -- tests/ .github/ package.json` phải rỗng, trừ khi nhiệm vụ là thay đổi chúng. Nếu không rỗng, hãy đọc những dòng đó trước mọi thứ khác.",
            "**Chạy bài kiểm thử cũ trên code mới.** Lấy bài kiểm thử từ `main` và chạy nó trên branch: `git restore --source=origin/main -- tests/progress/completion.test.ts`, rồi `npx vitest run tests/progress/completion.test.ts`. Nếu agent đã đổi bài kiểm thử để cho qua, phiên bản gốc sẽ thất bại ở đây. Sau đó khôi phục phiên bản của branch bằng `git restore tests/progress/completion.test.ts`.",
            "**Tái hiện lời khẳng định.** Bản tóm tắt nói các bài kiểm thử đều qua: hãy tự chạy lệnh đó, trên branch, và đọc output. Lời agent kể về một lệnh không phải là chính lệnh đó.",
            "**Kiểm tra hành vi người dùng nhìn thấy.** Xong hai trên ba bài học: hồ sơ và trang khóa học phải hiện cùng một con số. Phép kiểm tra đó lẽ ra đã bắt được sự cố trong một phút.",
        ]),
        callout("tip", "Làm cho chốt chặn khó bị dời đi",
            "Chạy phép kiểm tra phạm vi trong CI và cho job thất bại khi file chốt chặn thay đổi mà không có label hoặc phê duyệt rõ ràng. Trên GitHub bạn cũng có thể yêu cầu review từ những người cụ thể cho các đường dẫn như tests/ và .github/ (một file CODEOWNERS cùng branch protection); các nền tảng khác có quy tắc tương tự. Hãy xem tài liệu hiện hành của nền tảng bạn dùng để biết cách thiết lập chính xác."),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Mục tiêu chỉ nêu triệu chứng.** \"Sửa bài kiểm thử đang thất bại\", \"làm build xanh lại\", \"bỏ lỗi này đi\". Cách nhận ra: hỏi xem thay đổi đúng sẽ sửa cái gì. Nếu câu trả lời có thể là code hoặc phần kiểm tra, yêu cầu phải nói bên nào là sự thật.",
            "**Chấp nhận những thay đổi \"tiện tay làm luôn\".** Định dạng, đổi tên và \"dọn dẹp liên quan\" trộn vào một bản sửa. Cách nhận ra: diff stat liệt kê những file bạn không nêu tên. Revert chúng hoặc yêu cầu chúng ở một PR riêng.",
            "**Review bản tóm tắt thay vì diff.** \"Dọn dẹp vài file\" hóa ra là 14 file. Cách nhận ra: so mọi lời khẳng định trong mô tả PR với `git diff --stat` và các lệnh bạn tự chạy.",
            "**Tin vào CI xanh khi chốt chặn đã thay đổi.** Bài kiểm thử bị sửa, snapshot được cập nhật, một bước CI bị đổi hoặc một file kiểm thử bị bỏ qua. Cách nhận ra: `git diff -- tests/ .github/` và tìm `.skip`, `.only` hoặc assertion bị xóa trong diff.",
            "**Chạy agent với mọi quyền hạn trên bản checkout main của bạn.** Cách nhận ra: log của phiên cho thấy những lần cài đặt, push hoặc xóa mà bạn chưa từng phê duyệt. Hãy dùng branch hoặc worktree và giữ phê duyệt cho mọi thứ có tác dụng phụ.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Coding agent hiểu mục tiêu theo nghĩa đen và có thể đạt nó qua bất kỳ file nào nó sửa được: nêu hành vi bạn muốn, nói bên nào là sự thật, và nêu tên những gì nó được và không được động tới.",
            "Với agent, diff là bộ lọc duy nhất của bạn: giữ nó nhỏ và đơn mục đích, đọc diff stat trước, và coi bản tóm tắt của agent là một lời khẳng định cần kiểm chứng.",
            "CI chỉ bảo vệ code khi bài kiểm thử và pipeline giữ nguyên: đánh dấu mọi thay đổi ở bài kiểm thử, cấu hình CI, dependency và migration, và chạy bài kiểm thử gốc trên code mới.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Claude Code, overview và permissions: code.claude.com/docs/en/overview và code.claude.com/docs/en/permissions",
            "Tài liệu GitHub Copilot (agent mode, coding agent): docs.github.com/en/copilot",
            "Tài liệu Git: git diff (--stat, --name-only) và git restore --source",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một bài kiểm thử đang thất bại thật trong một dự án của bạn. Viết yêu cầu theo cách mục 5 làm: hành vi, bên nào là sự thật, các thư mục được phép, các file chốt chặn, quy tắc dừng và các lệnh cần chạy. Đưa nó cho coding agent bạn dùng, trên một branch, rồi chạy phép kiểm tra phạm vi và năm bước kiểm chứng trên kết quả. Ghi lại quy tắc nào agent giữ và quy tắc nào không, rồi siết chặt yêu cầu."),
    ],
});
