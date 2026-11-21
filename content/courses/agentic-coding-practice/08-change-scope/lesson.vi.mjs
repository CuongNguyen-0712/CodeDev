// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Giữ agent trong phạm vi: đường dẫn được phép & diff dễ review",
    description:
        "Một agent được yêu cầu sửa bộ lọc trình độ của catalog đã mở một pull request 47 file: nó còn bỏ qua một kiểm thử trong workflow CI, tạo lại lockfile và di chuyển một helper dùng chung. Bạn sẽ học cách khai báo những đường dẫn mà một task được thay đổi trước khi agent bắt đầu, những đường dẫn không task nào được chạm vào, các glob như * và ** thực sự so khớp ra sao, vì sao một lần đổi tên thay đổi hai đường dẫn, và cách giữ diff đủ nhỏ để reviewer thực sự đọc nó.",

    scenario: {
        role: "Tech lead, nền tảng học CodeDev",
        problem:
            "Task chỉ là một dòng trong tracker: \"The Level filter on the catalog page ignores 'advanced'\". Pull request của agent thay đổi 47 file (+2.316 / -904). Bản sửa 12 dòng trong src/catalog/filterCourses.ts nằm trong đó, cùng với một thay đổi ở .github/workflows/ci.yml bỏ qua tests/catalog/legacyFilter.test.ts vì \"flaky\", một package-lock.json được tạo lại (+1.880 dòng), và việc chuyển src/shared/formatPrice.ts sang một thư mục mới kèm 31 import được cập nhật. Reviewer phê duyệt sau tám phút. Hai ngày sau, một lỗi hồi quy thật trong bộ lọc cũ lọt lên production, vì kiểm thử của nó không còn chạy trong CI.",
    },

    content: [
        h2("1. Sự cố: một bản sửa tốt bên trong một PR không ai review nổi"),
        p("Mọi thay đổi trong pull request đều có lý do mà agent giải thích được. Kiểm thử cũ thất bại sau bản sửa, nên nó \"flaky\" và bị bỏ qua. `npm install` được chạy để thêm một helper kiểm thử, nên lockfile thay đổi. `formatPrice` nằm sai thư mục với code mới, nên nó được chuyển đi. Từng bước đều hợp lý tại chỗ. Gộp lại, chúng tạo ra một diff che giấu đúng thay đổi quan trọng nhất: CI không còn chạy một kiểm thử lẽ ra đã bắt được lỗi hồi quy."),
        code("text", `
$ git diff --stat main...agent/catalog-level-filter | tail -6
 src/shared/money/formatPrice.ts                  |    0
 src/catalog/filterCourses.ts                     |   12 +-
 tests/catalog/filterCourses.test.ts              |   58 +
 .github/workflows/ci.yml                         |    3 +-
 package-lock.json                                | 1880 +++++++----
 47 files changed, 2316 insertions(+), 904 deletions(-)`, "terminal"),
        p("Reviewer không cẩu thả. Tám phút là khoảng thời gian một diff 47 file nhận được vào một buổi chiều bận rộn, và ba dòng đáng chú ý của `ci.yml` nằm giữa 1.880 dòng lockfile và 31 lần cập nhật import. Bài học không phải là \"review kỹ hơn\". Mà là: **quyết định task được thay đổi những gì trước khi agent bắt đầu, và để máy kiểm tra diff theo quyết định đó**."),

        h2("2. Đọc bằng chứng: diff thực sự đã chạm vào những gì?"),
        p("`--stat` cho thấy kích thước. `--name-status` cho thấy chuyện gì đã xảy ra với từng đường dẫn, đó là thứ mà phép kiểm tra phạm vi cần. `-M` yêu cầu git phát hiện đổi tên, nên một file được di chuyển hiện ra thành một dòng `R` với đường dẫn cũ và mới thay vì một lần xóa và một lần thêm:"),
        code("text", `
$ git diff --name-status -M main...agent/catalog-level-filter
M       src/catalog/filterCourses.ts
A       tests/catalog/filterCourses.test.ts
M       .github/workflows/ci.yml
M       package-lock.json
R100    src/shared/formatPrice.ts       src/shared/money/formatPrice.ts
M       src/progress/ProgressBar.tsx
M       src/admin/CoursePriceCell.tsx
...                                     (31 files that import formatPrice)`, "terminal"),
        bullets([
            "`M` là sửa, `A` là thêm, `D` là xóa. `R100` là một lần đổi tên với độ tương đồng 100%: file được di chuyển mà không sửa. Một số nhỏ hơn như `R087` nghĩa là nó vừa được di chuyển vừa bị thay đổi.",
            "Hãy đọc hai đường dẫn của một dòng `R` như hai thay đổi: đường dẫn mới có thêm một file và đường dẫn cũ mất đi một file. Nếu đường dẫn cũ là một migration hoặc một kiểm thử mà CI chạy theo thư mục, việc di chuyển nghiêm trọng như một lần xóa.",
            "`...` (ba dấu chấm) so sánh branch với điểm nó tách ra khỏi `main`, nên các thay đổi được merge vào `main` trong lúc đó không hiện ra như thể là của agent.",
        ]),
        p("Và thay đổi đã gây ra lỗi hồi quy, ba dòng rất dễ bị bỏ sót trong một danh sách dài:"),
        code("yaml", `
# .github/workflows/ci.yml (diff)
       - name: Unit tests
-        run: npx vitest run
+        run: npx vitest run --exclude tests/catalog/legacyFilter.test.ts   # flaky, see #412`, "ci.yml"),

        h2("3. Phạm vi: đường dẫn được phép cho từng task, đường dẫn bị cấm cho mọi task"),
        p("Một task giao cho agent nên nói rõ công việc diễn ra ở đâu. Bài 2 đã viết các task đủ nhỏ để agent hoàn thành; bài này thêm cho chúng một trường, **đường dẫn được phép**, viết dưới dạng glob pattern. Bên trên danh sách của mỗi task, repository giữ một danh sách ngắn các **đường dẫn bị cấm** mà không task nào của agent được chạm vào nếu không có một người quyết định khác đi:"),
        bullets([
            "**Migration** (`db/migrations/**`): chúng thay đổi dữ liệu dùng chung và chỉ chạy một lần; một migration bị xóa hoặc bị di chuyển sẽ làm hỏng mọi database mới.",
            "**Cấu hình CI và deploy** (`.github/**`, các file pipeline): một thay đổi ở đây có thể tắt chính những phép kiểm tra đánh giá công việc của agent. Đó là điều đã xảy ra trong sự cố.",
            "**Secret và key** (`.env`, `.env.local`, `*.pem`, `secrets/**`): agent không bao giờ nên ghi chúng, và một diff chạm vào chúng là một vụ rò rỉ chỉ chờ được push.",
            "**Lockfile** (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`), **trừ khi task cho phép.** Một task nâng cấp cần thay đổi lockfile; một bản sửa bộ lọc thì không. Mục này có thể được gỡ bởi chính danh sách được phép của task; các mục khác thì không.",
        ]),
        code("yaml", `
# tasks/catalog-level-filter.yml
title: The Level filter on the catalog page ignores "advanced"
acceptance:
  - tests/catalog/filterCourses.test.ts covers beginner, intermediate, advanced and "all"
scope:
  allowed:
    - src/catalog/**
    - tests/catalog/**/*.test.{ts,tsx}
  max_changed_files: 10        # a reviewer reads all of it in one sitting`, "tasks/catalog-level-filter.yml"),
        p("Viết các đường dẫn được phép vào hướng dẫn mà agent nhận (bài 1.3) để nó biết ranh giới, **và** kiểm tra chúng sau khi nó xong. Hướng dẫn làm cho công việc trong phạm vi dễ xảy ra hơn; chỉ có phép kiểm tra mới làm công việc ngoài phạm vi lộ ra. Một agent chịu áp lực từ một kiểm thử thất bại sẽ vượt qua ranh giới đã được dặn, đúng như nó đã làm ở đây."),
        h3("Khi nào phạm vi lớn hơn là đúng"),
        p("Phạm vi không có nghĩa là \"càng nhỏ càng tốt\". Một task đổi tên một type dùng chung sẽ chạm vào nhiều file một cách chính đáng; một lần nâng cấp dependency phải thay đổi lockfile; một thay đổi schema cần một migration. Hãy nói rõ điều đó trong task: liệt kê các đường dẫn đó, và tách thay đổi cơ học lớn thành pull request riêng để reviewer có thể kiểm tra nó như một thay đổi cơ học (\"31 file, toàn là đường dẫn import\") thay vì lục tìm logic trong đó. Các spike thăm dò là một ngoại lệ khác: để agent tự do trong một branch dùng xong bỏ, rồi viết một task có phạm vi cho thay đổi thật."),

        h2("4. Các glob so khớp thế nào"),
        p("Phép kiểm tra phạm vi sống hay chết tùy vào ngữ nghĩa của glob, và phương ngữ của mỗi công cụ hơi khác nhau (gitignore, CODEOWNERS, minimatch và shell đều có những trường hợp góc riêng). Harness trong bài này dùng một tập con nhỏ, được định nghĩa chính xác, giống với bài tập:"),
        bullets([
            "`*` khớp với mọi ký tự **bên trong một đoạn đường dẫn**: `src/catalog/*.ts` khớp `src/catalog/filterCourses.ts`, không khớp một file trong thư mục con của `src/catalog`.",
            "`**` khi đứng thành cả một đoạn sẽ khớp **không hoặc nhiều** đoạn trọn vẹn: `src/catalog/**` bao phủ thư mục ở mọi độ sâu, và `**/.env` cũng khớp `.env` ở thư mục gốc.",
            "`?` khớp đúng một ký tự trong một đoạn: `docs/adr/00??-*.md` khớp một số ADR bốn chữ số.",
            "`{a,b}` là một lựa chọn: `*.{ts,tsx}` là `*.ts` hoặc `*.tsx`.",
            "Mọi ký tự khác đều là ký tự nguyên văn. Điều đó quan trọng trong một ứng dụng Next.js, nơi `app/(catalog)/courses/[slug]/page.tsx` có ngoặc tròn và ngoặc vuông mang nghĩa rất khác trong một biểu thức chính quy.",
        ]),
        callout("warning", "Một pattern là lời hứa về mọi đường dẫn trong tương lai",
            "Trước khi thêm `src/**` để một vi phạm khó chịu biến mất, hãy hỏi giờ nó còn cho phép những gì khác. Một pattern quá rộng qua được phép kiểm tra hôm nay và để agent tiếp theo viết lại một module không liên quan vào ngày mai. Hãy ưu tiên thêm đúng một đường dẫn mà task thực sự cần."),

        challenge("chal_quiz_acp_321"),

        h2("5. Ví dụ minh họa: từ git đến một danh sách thay đổi"),
        p("Phép kiểm tra chạy trong CI trên mọi pull request của agent, và chạy local trong harness trước khi PR được mở. Nó cần các đường dẫn đã thay đổi ở dạng có cấu trúc. Phần này biến output của `git diff --name-status -M -z` thành các đối tượng thay đổi; `-z` ngăn cách các trường bằng byte NUL để đường dẫn chứa dấu cách hay tab vẫn nguyên vẹn:"),
        code("typescript", `
// harness/changedFiles.ts
import { execFileSync } from "node:child_process";

export type Change =
    | { status: "added" | "modified" | "deleted"; path: string }
    | { status: "renamed"; from: string; path: string };

export function changedFiles(base: string): Change[] {
    const out = execFileSync("git", ["diff", "--name-status", "-M", "-z", \`\${base}...HEAD\`], { encoding: "utf8" });
    const fields = out.split("\\0").filter((f) => f !== "");
    const changes: Change[] = [];
    for (let i = 0; i < fields.length; ) {
        const code = fields[i++];
        if (code.startsWith("R")) {
            changes.push({ status: "renamed", from: fields[i], path: fields[i + 1] });
            i += 2;
        } else if (code === "A" || code === "M" || code === "D") {
            const status = code === "A" ? "added" : code === "M" ? "modified" : "deleted";
            changes.push({ status, path: fields[i++] });
        } else {
            // C (copy), T (type change), U (unmerged): not expected from an agent branch - stop and ask
            throw new Error(\`unexpected status \${code} for \${fields[i]}\`);
        }
    }
    return changes;
}`, "changedFiles.ts"),
        p("Hãy để ý nhánh `else`: một trạng thái mà code không hiểu sẽ dừng phép kiểm tra thay vì bị bỏ qua. Cùng quy tắc với chính sách lệnh ở bài 3.1 - thứ gì rào chắn không phán xét được, nó không cho qua. Giới hạn kích thước là phần dễ:"),
        code("bash", `
# fail the agent PR when it is too big to review in one sitting
files=$(git diff --name-only main...HEAD | wc -l)
if [ "$files" -gt 10 ]; then
  echo "agent PR changes $files files (limit 10): split it or widen the task on purpose"
  exit 1
fi`, "ci step"),
        p("Giờ hãy lắp ráp chính phép kiểm tra: tập con glob, đổi tên tính là hai đường dẫn, đường dẫn không hợp lệ, các pattern bị cấm mà task có thể hoặc không thể gỡ, và một báo cáo đã sắp xếp:"),
        challenge("chal_coding_acp_322"),

        h2("6. Cách xác minh phép kiểm tra phạm vi"),
        bullets([
            "**Diễn lại sự cố.** Giữ output `--name-status` của sự cố làm fixture. Phép kiểm tra phải báo `ci.yml`, lockfile và cả hai đường dẫn của lần di chuyển `formatPrice`, và qua khi chỉ còn lại các file catalog.",
            "**Kiểm thử phương ngữ glob, không chỉ đường dẫn của bạn.** Mỗi quy tắc một kiểm thử: `*` tại ranh giới thư mục, `**` khớp với không (0) đoạn, một nhóm ngoặc nhọn, một đường dẫn có `(`, `[` và `.`. Lỗi glob ẩn nấp đúng ở những góc này, và một glob sai sẽ mặc định cho qua.",
            "**Chạy nó ở nơi agent không sửa được.** Nếu phép kiểm tra nằm trong `.github/workflows` và agent có thể thay đổi thư mục đó, agent có thể tắt nó đi - đó là lý do cấu hình CI nằm trong danh sách bị cấm. Branch protection với required status check, và CODEOWNERS cho các thư mục nhạy cảm trên GitHub, thêm một lớp mà branch của agent không tự thay đổi được.",
            "**Nhìn vào các con số.** Số file thay đổi trung vị trên mỗi PR của agent, và số PR mà phép kiểm tra đã chặn. Nếu gần như PR nào cũng bị chặn, các task đang được viết quá hẹp; nếu chưa bao giờ có PR nào bị chặn, hãy kiểm tra xem phép kiểm tra có chạy không.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chỉ kiểm tra đường dẫn mới của một lần đổi tên.** Một migration được chuyển vào `src/` trông như một file mới trong phạm vi. Cách nhận ra: đưa một dòng `R` từ một thư mục bị cấm vào fixture kiểm thử; đường dẫn cũ phải bị báo.",
            "**Hiểu `*` là \"mọi thứ bên dưới\".** `src/catalog/*.ts` âm thầm loại trừ mọi thư mục con, và agent rất thích tạo thư mục con. Cách nhận ra: một file kiểm thử nằm sâu hơn pattern một thư mục.",
            "**Phạm vi chỉ có trong prompt.** \"Only edit src/catalog\" trong hướng dẫn là chỉ dẫn, không phải cưỡng chế. Cách nhận ra: tìm trong cấu hình CI một bước so sánh diff với các đường dẫn của task; nếu không có, không có gì kiểm tra cả.",
            "**Cấm lockfile cho mọi task.** Khi đó một task nâng cấp sẽ sửa `package.json` mà không có lockfile, hoặc agent tìm cách khác để lách. Cách nhận ra: các task cần thay đổi lockfile liệt kê nó trong đường dẫn được phép, và phép kiểm tra gỡ đúng mục đó.",
            "**Bỏ qua các lần xóa.** Xóa một kiểm thử là cách dễ nhất để làm một bộ kiểm thử xanh. Cách nhận ra: các dòng `D` được kiểm tra như mọi thay đổi khác, và một file bị xóa dưới `tests/` nằm ngoài phạm vi của task là một vi phạm.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Mọi task của agent nêu tên các đường dẫn được phép trước khi agent bắt đầu; một danh sách ngắn áp dụng cho cả repository cấm migration, cấu hình CI, secret và (trừ khi task cho phép) lockfile.",
            "Máy kiểm tra diff theo cả hai danh sách sau khi agent xong: mọi đường dẫn của mọi thay đổi, cả hai phía của một lần đổi tên, kể cả các lần xóa, với một phương ngữ glob bạn đã kiểm thử.",
            "Diff nhỏ, có phạm vi là thứ làm cho review của con người trở nên thực chất; một thay đổi cơ học lớn có PR riêng để được kiểm tra như một thay đổi cơ học.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Git: git diff, các tùy chọn --name-status, -M (phát hiện đổi tên) và -z - git-scm.com/docs/git-diff",
            "GitHub Docs: About code owners, và About protected branches (required status checks)",
            "AGENTS.md, một định dạng dùng chung cho hướng dẫn repository dành cho coding agent - agents.md",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy năm pull request gần nhất mà một agent đã mở trong một repository của bạn. Với mỗi PR, ghi ra các đường dẫn được phép mà bạn lẽ ra đã giao cho task, rồi chạy git diff --name-status -M so với base và đếm các đường dẫn nằm ngoài danh sách đó. Chúng có cần thiết không? Viết danh sách bị cấm cho repository đó và đưa cả hai vào mẫu task mà team bạn dùng."),
    ],
});
