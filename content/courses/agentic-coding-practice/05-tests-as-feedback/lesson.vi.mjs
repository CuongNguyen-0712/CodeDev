// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Vòng phản hồi: kiểm thử, lint & chọn kiểm thử nào để chạy",
    description:
        "Một coding agent đổi cách làm tròn tiến độ, chạy các kiểm thử trong test/progress, thấy chúng qua trong hai giây và báo thành công; 14 phút sau CI thất bại ở các kiểm thử bảng xếp hạng và chứng chỉ, và một lỗi kiểu chưa từng được kiểm tra. Bạn sẽ học điều gì làm một vòng phản hồi hữu ích với agent (nhanh, liên quan, ngắn gọn, đáng tin), typecheck và lint đứng cạnh kiểm thử ra sao, cách chọn kiểm thử để chạy từ đồ thị import, khi nào nên bỏ việc chọn và chạy tất cả, và cách kiểm tra rằng vòng lặp bắt được lỗi thật.",

    scenario: {
        role: "Lập trình viên backend phụ trách quy trình agent, nền tảng học CodeDev",
        problem:
            "Người học phàn nàn rằng trang khóa học hiện 100% trong khi vẫn còn một bài học chưa xong (199 trên 200 bài học làm tròn thành 100). Một coding agent nhận task \"round progress percentages down instead of to the nearest integer\". Nó sửa src/progress/percent.ts, chạy npx vitest run test/progress (2 file, 1,9 s, xanh) và viết \"Done, all tests pass.\" Sau đó nó nhận thêm hai task tiếp theo và push thêm ba commit trên cùng branch. Mười bốn phút sau lần push đầu tiên, bộ kiểm thử đầy đủ trong CI thất bại ở test/leaderboard/rank.test.ts và test/certificates/eligibility.test.ts, và một reviewer chạy tsc tìm ra một lỗi kiểu trong src/api/progressRoute.ts mà CI không kiểm tra. Gỡ rối xem commit nào trong bốn commit làm hỏng cái gì mất một giờ.",
    },

    content: [
        h2("1. Sự cố: xanh trong hai giây, đỏ mười bốn phút sau"),
        p("Bản thân thay đổi nhỏ và đúng với module của nó. `percent()` giờ làm tròn xuống, và trả về `null` khi khóa học chưa có bài học nào, thay vì chia cho không:"),
        code("typescript", `
// src/progress/percent.ts (after the agent's change)
export function percent(completed: number, total: number): number | null {
  if (total === 0) return null;
  return Math.floor((completed / total) * 100);
}`, "percent.ts"),
        p("Agent đã làm đúng như hướng dẫn của nó yêu cầu: \"run the tests after every change\". Nó chọn kiểm thử theo thư mục của file nó sửa, điều mà một người đang vội cũng thường làm:"),
        code("text", `
$ git diff --name-only
src/progress/percent.ts
$ npx vitest run test/progress
 ✓ test/progress/percent.test.ts (6 tests)
 ✓ test/progress/summary.test.ts (4 tests)
 Test Files  2 passed (2)
   Duration  1.9s
Agent: "Done, all tests pass."`, "agent session"),
        p("CI chạy bộ kiểm thử đầy đủ trên mỗi lần push. Nó bắt đầu muộn vì hàng đợi và kết thúc mười bốn phút sau lần push đầu tiên, lúc đó đã có thêm ba commit nằm bên trên:"),
        code("text", `
 FAIL  test/leaderboard/rank.test.ts > ties are broken by progress
   AssertionError: expected [ 'u_17', 'u_4' ] to deeply equal [ 'u_4', 'u_17' ]
 FAIL  test/certificates/eligibility.test.ts > 100% progress unlocks the certificate
   AssertionError: expected false to be true
 Test Files  2 failed | 36 passed (38)
      Tests  2 failed | 212 passed (214)
   Duration  6m 41s`, "CI, full suite"),
        p("Vòng lặp của agent **nhanh nhưng mù**: nó đưa ra một câu trả lời xanh đầy tự tin về hai file kiểm thử nó nhìn vào, và không nói gì về 36 file nó không nhìn. Mỗi phút giữa một lỗi và tín hiệu để lộ ra nó là một phút agent tiếp tục xây trên lỗi đó."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Hãy hỏi câu mà agent đã không hỏi: những file kiểm thử nào có thể quan sát một thay đổi ở `percent.ts`? Lần ngược theo các import. Một lần tìm kiếm đơn giản cho thấy cấp đầu tiên:"),
        code("bash", `
$ grep -rl "progress/percent" src test
src/progress/summary.ts
src/leaderboard/rank.ts
test/progress/percent.test.ts

$ grep -rl "leaderboard/rank" src test
src/certificates/eligibility.ts
test/leaderboard/rank.test.ts`, "terminal"),
        p("Vậy `rank.ts` dùng `percent()` để phân định các trường hợp bằng nhau, và `eligibility.ts` dùng `rank.ts`. Cả hai kiểm thử thất bại đều nằm ở cuối một chuỗi import bắt đầu từ file đã đổi, trong những thư mục agent chưa từng nhìn tới. Phần lớn test runner có thể đi chuỗi này giúp bạn. Với Vitest, `vitest related` chạy các kiểm thử import các file được chỉ định, trực tiếp hoặc qua module khác (tương đương của Jest là `--findRelatedTests`); hãy xem tài liệu CLI của phiên bản bạn dùng để biết chính xác các flag:"),
        code("bash", `
$ npx vitest related src/progress/percent.ts --run
 ✓ test/progress/percent.test.ts (6 tests)
 ✓ test/progress/summary.test.ts (4 tests)
 ✗ test/leaderboard/rank.test.ts (5 tests | 1 failed)
 ✗ test/certificates/eligibility.test.ts (3 tests | 1 failed)
 ✓ test/api/routes.test.ts (9 tests)
 Test Files  2 failed | 3 passed (5)
   Duration  3.2s`, "the same change, related tests"),
        p("Năm file, 3,2 giây, và cả hai lỗi. Cùng vòng lặp đó còn bỏ sót một thứ mà không kiểm thử nào thấy được. Script `test` của dự án chạy Vitest, mặc định chỉ lột bỏ kiểu TypeScript mà không kiểm tra chúng; trình kiểm tra kiểu là một lệnh riêng, và CI không bao giờ chạy nó:"),
        code("bash", `
$ npx tsc --noEmit
src/api/progressRoute.ts:22:5 - error TS2322: Type 'number | null' is not assignable to type 'number'.`, "terminal"),

        h2("3. Ý tưởng cốt lõi: agent chỉ tốt bằng phản hồi của nó"),
        p("Agent làm việc trong một vòng lặp: lập kế hoạch, sửa, chạy một thứ gì đó, đọc kết quả, quyết định (bài 1.1). Bước \"chạy một thứ gì đó\" là nơi duy nhất thực tế lên tiếng đáp lại. Nếu nó không nói được gì hữu ích, quyết định tiếp theo của agent là một phỏng đoán được trình bày như sự thật. Một vòng phản hồi hữu ích có bốn đặc tính:"),
        bullets([
            "**Nhanh.** Tính bằng giây, để có thể chạy sau mỗi lần sửa. Một phép kiểm tra mất mười phút chỉ được chạy một lần ở cuối, nếu có.",
            "**Liên quan.** Nó bao phủ những gì lần sửa có thể làm hỏng, không phải những gì tình cờ nằm gần đó. Một lần chạy nhanh các kiểm thử sai còn tệ hơn không chạy, vì nó tạo ra một câu \"all tests pass\" đầy tự tin.",
            "**Ngắn gọn.** Agent đọc toàn bộ output vào ngữ cảnh của nó. Một log 5.000 dòng có một lỗi ở giữa vừa phí ngữ cảnh vừa che mất tín hiệu; hãy ưu tiên reporter chỉ in lỗi.",
            "**Đáng tin.** Không có kiểm thử chập chờn và không có cảnh báo mà ai cũng phớt lờ. Một agent thấy một kiểm thử thất bại rồi qua khi chạy lại sẽ học được rằng đỏ nghĩa là \"thử lại\".",
        ]),
        h3("Các lớp, từ vài giây tới vài phút"),
        p("Không phép kiểm tra đơn lẻ nào là đủ. Hãy xếp chồng chúng để phép kiểm tra rẻ chạy thường xuyên và phép kiểm tra đắt chạy ở nơi cần:"),
        numbered([
            "**Typecheck** (`tsc --noEmit`, vài giây): sai kiểu, thiếu kiểm tra null, chữ ký hàm bị đổi. Kiểm thử vẫn vui vẻ chạy qua những lỗi này khi không có kiểm thử nào tình cờ chạy qua đường code đó.",
            "**Lint trên các file đã đổi** (`eslint --max-warnings 0`, vài giây): những lỗi mà quy tắc tìm ra được, ví dụ một promise không bao giờ được await (`@typescript-eslint/no-floating-promises`). Hãy làm cho cảnh báo khiến lần chạy thất bại, nếu không agent sẽ phớt lờ chúng như con người vẫn làm.",
            "**Kiểm thử liên quan** (vài giây): các kiểm thử có thể quan sát thay đổi, được chọn từ đồ thị import.",
            "**Bộ kiểm thử đầy đủ trong CI** (vài phút): mọi thứ, trên mỗi lần push, làm chốt chặn cuối. Việc chọn lọc là để tăng tốc vòng lặp trong, không bao giờ thay thế được bước này.",
            "**Mutation testing trên các file đã đổi** (vài phút, bài 2.3): kiểm thử có nhận ra khi code sai không?",
        ]),
        h3("Khi nào không nên tin một lựa chọn"),
        p("Chọn kiểm thử từ import chỉ đúng khi import mô tả được các phụ thuộc. Một số thay đổi chạm tới mọi kiểm thử mà không qua import nào, nên việc chọn lọc phải quay về chạy tất cả:"),
        bullets([
            "**Config và lockfile:** `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `.env.test`. Một phiên bản dependency mới hay một flag compiler có thể thay đổi bất kỳ kiểm thử nào.",
            "**Hạ tầng kiểm thử:** file setup, fixture toàn cục và helper mà runner nạp theo cấu hình, không qua import.",
            "**Nạp động:** `import(path)` với đường dẫn được tính toán, file đọc lúc chạy (`readFileSync(\"fixtures/...\")`), snapshot. Phân tích import tĩnh không thấy được những thứ này; tài liệu của Vitest cũng nói như vậy về `related`.",
        ]),
        p("Và dù việc chọn lọc nói gì, hãy báo cáo những gì nó **không** bao phủ được. Một file đã đổi mà không kiểm thử nào chạm tới không phải là \"đã kiểm thử và chạy qua\"; nó chưa được kiểm thử, và agent nên nói vậy thay vì viết \"all tests pass\"."),
        challenge("chal_quiz_acp_221"),

        h2("4. Ví dụ minh họa: phép kiểm tra agent của CodeDev"),
        p("CodeDev biến các lớp thành một lệnh duy nhất mà agent chạy sau mỗi lần sửa, cùng một câu trong AGENTS.md bảo nó làm vậy:"),
        code("bash", `
#!/usr/bin/env bash
# scripts/agent-check.sh - the agent's inner loop: seconds, not minutes
set -euo pipefail

npx tsc --noEmit

changed=$(git diff --name-only HEAD --diff-filter=d -- '*.ts' '*.tsx')
if [ -n "$changed" ]; then
  npx eslint --max-warnings 0 $changed
fi

# selection: which test files to run, as JSON { all, tests, untested }
node scripts/select-tests.mjs > .agent/selection.json
node scripts/run-selected.mjs .agent/selection.json --reporter=dot`, "scripts/agent-check.sh"),
        code("text", `
## Checks
After every change, run \`scripts/agent-check.sh\` and fix what it reports before you continue.
Say "done" only when it passes. If it lists untested files, name them in your summary.
Never skip, delete or weaken a test to make the check pass; ask instead.`, "AGENTS.md (excerpt)"),
        p("Vì sao lại tự viết bộ chọn thay vì chỉ dùng `vitest related`? Runner đi đồ thị rất tốt, nhưng CodeDev còn muốn hai quy tắc mà runner không biết: chạy **tất cả** khi một file config hoặc lockfile thay đổi, và liệt kê các file đã đổi mà **không** kiểm thử nào chạm tới. Bộ chọn đọc ba thứ:"),
        bullets([
            "các file đã đổi và trạng thái của chúng, từ `git diff --name-status` (thêm, sửa, xóa);",
            "đồ thị import của repository sau thay đổi - file nào import file nào - được xuất ra bởi một công cụ phân tích phụ thuộc như madge hay dependency-cruiser, hoặc bởi bundler;",
            "các import của mỗi file kiểm thử, và danh sách các đường dẫn buộc phải chạy đầy đủ.",
        ]),
        p("File bị xóa đáng để dừng lại một chút. Sau khi `src/progress/legacyRound.ts` bị xóa, nó không còn là một nút của đồ thị mới, nhưng `summary.ts` có thể vẫn import nó. Các kiểm thử chạm tới nó phải được chạy: chúng thất bại với lỗi thiếu module, đúng là phản hồi agent cần. Còn một file kiểm thử bị xóa thì không còn gì để chạy."),
        p("Đồ thị cũng có thể chứa chu trình - `a.ts` import `b.ts`, file này lại import `a.ts` - điều thường gặp trong code thật. Một lần đi trên đồ thị phải nhớ những gì đã ghé qua, nếu không nó sẽ quay vòng mãi mãi. Giờ hãy lắp ráp bộ chọn."),
        challenge("chal_coding_acp_222"),
        p("Khi đã có bộ chọn, sự cố diễn ra lại theo cách khác: phép kiểm tra đầu tiên sau lần sửa chạy năm file kiểm thử và tsc, in ra hai kiểm thử thất bại và một lỗi kiểu trong khoảng năm giây, và agent sửa `rank.ts`, `eligibility.ts` và `progressRoute.ts` trước khi push bất cứ thứ gì. CI vẫn chạy bộ kiểm thử đầy đủ, và nó xanh."),

        h2("5. Cách xác minh vòng lặp bắt được lỗi"),
        bullets([
            "**Cố tình cài một lỗi.** Trên một branch nháp, đổi `Math.floor` trở lại `Math.round` (hoặc `>=` thành `>` ở đâu đó) và chạy phép kiểm tra agent. Nó phải thất bại trong vài giây. Nếu nó qua, việc chọn lọc hoặc kiểm thử của bạn có lỗ hổng.",
            "**Đếm các lần lọt lưới.** Ghi log lựa chọn trên mỗi lần push (\"5 of 38 test files\") và so với CI. Một lần push mà lựa chọn xanh còn bộ đầy đủ đỏ là một lần lọt lưới; hãy xem vì sao đồ thị bỏ sót (một import động, một fixture, thiếu một mục runAll).",
            "**Đo thời gian.** Nếu phép kiểm tra agent mất hơn một phút, cả agent lẫn con người sẽ bắt đầu bỏ qua nó. Hãy đo, và chuyển các kiểm thử chậm sang CI thay vì bỏ phép kiểm tra.",
            "**Đối chiếu bản tóm tắt của agent với output.** \"All tests pass\" phải khớp với một phép kiểm tra thực sự đã chạy các kiểm thử liên quan và không in ra file nào chưa được kiểm thử.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Chọn kiểm thử theo thư mục hoặc tên file.** Nơi gọi module đã đổi nằm ở chỗ khác. Cách nhận ra: vòng lặp trong xanh còn CI thất bại ở một thư mục khác.",
            "**Coi \"kiểm thử chạy qua\" là \"kiểu đúng\".** Nhiều thiết lập kiểm thử TypeScript không typecheck. Cách nhận ra: không có `tsc --noEmit` (hay tương đương) trong phép kiểm tra agent hay trong CI.",
            "**Cảnh báo không bao giờ làm thứ gì thất bại.** Agent đọc \"12 warnings\" rồi đi tiếp. Cách nhận ra: thiếu `--max-warnings`, và số cảnh báo chỉ tăng lên.",
            "**Chọn lọc mà không có phương án dự phòng.** Một lần cập nhật lockfile chỉ chạy ba kiểm thử. Cách nhận ra: không có danh sách đường dẫn buộc chạy đầy đủ, và có các lần lọt lưới sau khi cập nhật dependency.",
            "**Làm phép kiểm tra qua bằng cách sửa kiểm thử.** `it.skip`, một assertion bị nới lỏng, một file kiểm thử bị xóa, `--passWithNoTests`. Cách nhận ra: review mọi thay đổi dưới `test/` trong diff của agent trước tiên, và ghi trong AGENTS.md rằng việc này cần con người.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Vòng phản hồi của agent phải nhanh, liên quan, ngắn gọn và đáng tin: typecheck và lint trong vài giây, kiểm thử liên quan sau mỗi lần sửa, bộ kiểm thử đầy đủ trong CI làm chốt chặn cuối.",
            "Chọn kiểm thử liên quan bằng cách đi đồ thị import từ các file đã đổi (với một tập đã-ghé-qua cho chu trình), chạy tất cả khi config hoặc lockfile thay đổi, và báo cáo các file đã đổi mà không kiểm thử nào chạm tới.",
            "Xác minh vòng lặp bằng cách cài lỗi và đếm các lần lọt lưới; một lần chạy xanh nhìn vào sai kiểm thử là kết quả nguy hiểm nhất có thể có.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Vitest: CLI (vitest related, --changed, reporters) và Testing Types (typecheck mode) - vitest.dev",
            "Tài liệu Jest: CLI options --findRelatedTests và --onlyChanged - jestjs.io",
            "Tài liệu TypeScript: tsc CLI options (--noEmit) - typescriptlang.org",
            "typescript-eslint: quy tắc no-floating-promises; ESLint CLI --max-warnings",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết phép kiểm tra agent cho một dự án của bạn: tsc, lint trên các file đã đổi với --max-warnings 0, kiểm thử liên quan. Đo thời gian, rồi cài ba lỗi ở ba module khác nhau và ghi lại lỗi nào nó bắt được trong chưa tới một phút. Thêm các đường dẫn cần buộc chạy đầy đủ, và một dòng vào AGENTS.md nói khi nào agent được phép nói \"done\"."),
    ],
});
