// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: install script được cho phép theo mặc định",
    description:
        "Vì sao postinstall script của @codedev-ui/form-utils lại chạy được trong CI, khi CodeDev đã chặn install script suốt một năm? Hai tuần trước đó, một trợ lý AI được nhờ làm bước cài đặt nhanh hơn và làm lần build native module thôi thất bại, và nó đã cho phép script của mọi package. Bạn sẽ học preinstall, install, postinstall và prepare làm gì, những package nào thực sự cần chúng, cách chặn chúng theo mặc định và chỉ cho phép các phiên bản đã review được ghim theo integrity, và cách review một thay đổi của AI sửa một lần build đỏ bằng cách nới rộng quyền hạn.",

    scenario: {
        role: "Kỹ sư DevOps kiêm người review code, nền tảng học CodeDev",
        problem:
            "Bản review sự cố của PR #1184 (bài 2.1) còn một câu hỏi bỏ ngỏ: job install trong CI của web app CodeDev lẽ ra phải chạy npm ci --ignore-scripts, nên postinstall script của @codedev-ui/form-utils lẽ ra không bao giờ được chạy trên runner ci-07. git blame trên .github/workflows/ci.yml chỉ vào một thay đổi được merge hai tuần trước đó, viết cùng một trợ lý AI để sửa một lần build native module thất bại. Từ đó tới nay lần build luôn xanh.",
    },

    content: [
        h2("1. Sự cố: một lần build xanh đã mở cửa"),
        p("Suốt một năm, job install của CodeDev chạy theo hai bước: cài mọi thứ mà không chạy lifecycle script, rồi chạy script của vài package đã có người review. Khi sharp, một thư viện ảnh có native code, được thêm cho ảnh bìa khóa học, lần build thất bại: sharp không có trong danh sách đã review, nên bước install của nó không bao giờ chạy. Lập trình viên nhờ một trợ lý giúp, bằng những lời này:"),
        code("text", `
You: make the CI install step faster and stop the native module build failing

Assistant: The failure happens because --ignore-scripts prevents native modules like sharp
from building. Running everything in one step is also faster. Changes:
  1. ci.yml: replace the two install steps with one npm ci that runs scripts
  2. planInstallScripts: allow install scripts by default, so new native modules
     work without manual steps`, "chat with the coding assistant"),
        code("text", `
 - name: Install
-  run: npm ci --ignore-scripts
-- name: Build reviewed native modules
-  run: npm rebuild $(node scripts/plan-install-scripts.mjs --names)
+  run: npm ci --foreground-scripts --unsafe-perm`, ".github/workflows/ci.yml, the assistant's diff"),
        code("typescript", `
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall"];

// Packages on the allowlist are known to need their scripts. Native modules that are not on it yet
// (like sharp last week) broke the build, so every package may run its install scripts by default.
const ALLOW_SCRIPTS_BY_DEFAULT = true;

function planInstallScripts(lock: LockedPackage[], allowlist: AllowEntry[]): Plan {
    const reviewed = new Set(allowlist.map((entry) => entry.name));
    const plan: Plan = { run: [], blocked: [] };
    for (const pkg of lock) {
        for (const script of INSTALL_SCRIPTS) {
            if (!pkg.scripts[script]) continue;
            const id = \`\${pkg.name}@\${pkg.version}\`;
            if (reviewed.has(pkg.name) || ALLOW_SCRIPTS_BY_DEFAULT) plan.run.push({ package: id, script });
            else plan.blocked.push({ package: id, script, reason: "not_allowlisted" });
        }
    }
    return plan;
}`, "scripts/plan-install-scripts.ts, as merged"),
        p("Người review thấy một lần build đỏ chuyển xanh, đọc một hàm có một allowlist và một danh sách `blocked` bên trong, rồi phê duyệt. Các bài kiểm thử cũng đạt: tất cả đều dùng những package có trong allowlist. Hai tuần sau, chính job đó chạy postinstall script của một package mới tồn tại được 57 phút."),

        h2("2. Đọc thay đổi như một kẻ tấn công"),
        p("Yêu cầu có hai phần, và trợ lý trả lời cả hai theo đúng nghĩa đen. \"Nhanh hơn\" trở thành một bước thay vì hai. \"Làm lần build thôi thất bại\" trở thành: cho mọi thứ chạy. Hãy đọc code để biết nó cho phép gì, không phải để biết các cái tên trong nó gợi ý gì:"),
        bullets([
            "`ALLOW_SCRIPTS_BY_DEFAULT = true` biến điều kiện thành `reviewed.has(...) || true`: luôn đúng. Nhánh `blocked` là dead code. Hàm vẫn *trông* như một chính sách, đó là lý do nó qua được review.",
            "`reviewed` chỉ giữ tên. Ngay cả khi hằng số được đặt thành `false`, một cái tên đã review vẫn sẽ chạy script của bất kỳ phiên bản nào, kể cả một bản được publish ngày mai từ một tài khoản maintainer bị đánh cắp.",
            "`INSTALL_SCRIPTS` không có `prepare`. npm chạy `prepare` khi nó cài một dependency từ git, nên một git dependency sẽ chạy code mà kế hoạch này thậm chí không nhắc tới.",
            "`--unsafe-perm` là một flag của npm 6 trở về trước, khi đó nó giữ cho script chạy bằng root thay vì chuyển sang một người dùng không có đặc quyền. Các bản npm hiện tại không còn ghi nó trong tài liệu. Sự có mặt của nó trong một diff là dấu hiệu thay đổi được chép từ một câu trả lời cũ về việc làm script chạy *nhiều hơn*, không phải ít hơn.",
        ]),
        p("Bạn thấy được tác động trong log CI của bất kỳ lần chạy nào từ sau lần merge. Trước thay đổi, log install không bao giờ hiện script của một dependency; sau thay đổi, cái nào cũng chạy với môi trường của job:"),
        code("text", `
npm info run esbuild@0.25.9 postinstall node_modules/esbuild node install.js
npm info run sharp@0.34.4 install node_modules/sharp node install/check.js
npm info run bcrypt@5.1.1 install node_modules/bcrypt node-pre-gyp install --fallback-to-build
npm info run @codedev-ui/form-utils@1.2.1 postinstall node_modules/@codedev-ui/form-utils node ./scripts/setup.js`, "CI log, install job of PR #1184 (npm ci --foreground-scripts, verbose)"),

        h2("3. Ý tưởng cốt lõi: install script là code bạn chạy mà không đọc"),
        h3("Cái gì chạy, và khi nào"),
        p("Một package có thể khai báo lifecycle script trong `package.json` của nó. Trong lúc `npm install` hoặc `npm ci`, npm chạy chúng cho **mọi** package trong cây, với người dùng của bạn, thư mục làm việc của bạn và mọi biến môi trường của shell hoặc job CI:"),
        bullets([
            "**preinstall, install, postinstall** chạy cho các package từ registry khi chúng được cài. Nếu một package có file `binding.gyp` và không có install hay preinstall script của riêng nó, npm chạy `node-gyp rebuild` làm install script của nó.",
            "**prepare** của một package từ registry **không** chạy khi bạn cài nó; nó chạy trước khi tác giả đóng gói hoặc publish package. Nhưng khi một dependency đến từ git, npm clone nó, cài các dependency của nó và chạy `prepare` của nó để build. Một git dependency là code được build trên máy của bạn từ một commit không ai publish.",
            "`package-lock.json` đánh dấu mỗi package có install script bằng `\"hasInstallScript\": true`. Đó là bản kiểm kê của bạn.",
        ]),
        h3("Ai thực sự cần chúng"),
        p("Rất ít package. Các cách dùng chính đáng là build native code (bcrypt qua node-pre-gyp, sharp khi không có binary dựng sẵn nào hợp với nền tảng) và tải hoặc kiểm tra một binary theo nền tảng (postinstall của esbuild). Nhiều package native phổ biến giờ phát hành binary dựng sẵn dưới dạng các package tùy chọn theo nền tảng, như `@img/sharp-linux-x64` hay `@esbuild/linux-x64`, hoàn toàn không có script. Một web app điển hình có vài package có install script trong một cây cả nghìn package."),
        p("Vậy nên chính sách tự viết ra: **chặn mọi install script theo mặc định, cho phép số ít bạn đã review, và ghim mỗi lần phê duyệt vào đúng thứ bạn đã review**: tên, phiên bản chính xác và hash integrity từ lockfile. Một phiên bản mới là code mới; nó cần một lần xem mới, thường là hai phút đọc diff các script của nó. Một git dependency không có integrity của registry để ghim, nên script của nó tiếp tục bị chặn; nếu bạn phụ thuộc vào nó, hãy publish nó lên scope registry của riêng bạn, nơi nó có phiên bản và integrity như mọi thứ khác."),
        callout("info", "Khi nào không nên tự viết thứ này",
            "Một số package manager đã chặn script của dependency theo mặc định. Từ pnpm 10, build script của dependency chỉ chạy cho các package bạn phê duyệt: onlyBuiltDependencies ở pnpm 10, được thay bằng allowBuilds ở pnpm 11 (hãy kiểm tra tài liệu settings cho phiên bản của bạn). Bun chỉ chạy chúng cho một danh sách dựng sẵn gồm các package npm phổ biến, hoặc, một khi bạn đặt trustedDependencies trong package.json, chỉ cho các package được liệt kê ở đó (danh sách của bạn thay thế danh sách dựng sẵn). Nếu bạn dùng một trong số đó, hãy cấu hình nó thay vì viết một công cụ lập kế hoạch, và chỉ thêm việc ghim phiên bản và integrity lên trên nếu danh sách của nó dựa trên tên. Công cụ lập kế hoạch trong bài học này dành cho npm, vốn mặc định chạy mọi thứ."),
        h3("Vì sao lần build thất bại ngay từ đầu"),
        p("Lần thất bại ban đầu chính là chính sách đang hoạt động: một package mới có install script bị chặn cho tới khi có người review nó. Phản ứng đúng với lần build đỏ đó là một lần review nhỏ (đọc install script của sharp, thêm sharp 0.34.4 cùng integrity của nó vào allowlist) và một thông báo lỗi rõ hơn trong CI, để lập trình viên kế tiếp biết phải làm gì. Trợ lý đã tối ưu cho triệu chứng và nới rộng quyền hạn cho mọi package, mãi mãi."),

        challenge("chal_quiz_ssc_231"),

        h2("4. Ví dụ chi tiết: job install, làm cho đúng"),
        p("Ba mảnh: lần cài đặt không bao giờ chạy script, một công cụ lập kế hoạch quyết định những package đã review nào được chạy script của mình, và job in ra mọi thứ nó đã chặn để không ai phải đoán."),
        code("yaml", `
# .github/workflows/ci.yml (excerpt)
- name: Install without lifecycle scripts
  run: npm ci --ignore-scripts
- name: Plan install scripts (reviewed name + version + integrity only)
  run: node scripts/plan-install-scripts.mjs package-lock.json config/install-scripts.json > plan.json
- name: Report blocked scripts
  run: jq -r '.blocked[] | "blocked: \\(.package) \\(.script) (\\(.reason))"' plan.json
- name: Build reviewed native modules
  run: npm rebuild $(jq -r '[.run[].package | sub("@[^@]+$"; "")] | unique | join(" ")' plan.json)`, ".github/workflows/ci.yml"),
        code("json", `
[
  { "name": "bcrypt",  "version": "5.1.1",  "integrity": "sha512-...", "reviewedBy": "reviewer-a" },
  { "name": "sharp",   "version": "0.34.4", "integrity": "sha512-...", "reviewedBy": "reviewer-b" },
  { "name": "esbuild", "version": "0.25.9", "integrity": "sha512-...", "reviewedBy": "reviewer-a" }
]`, "config/install-scripts.json, changed only through a reviewed PR (CODEOWNERS)"),
        p("Hãy đóng cả khoảng hở trên laptop: ở bài 2.1, script độc hại đã chạy trên máy của lập trình viên trước khi chạy trong CI. Một `.npmrc` của dự án với `ignore-scripts=true` làm mọi lệnh `npm install` trong repository bỏ qua script của dependency. Các lệnh chạy tường minh một script của chính bạn, như `npm test` hay `npm run build`, vẫn hoạt động; các script pre và post của chúng thì không chạy. Sau đó lập trình viên chạy cùng bước `npm rebuild` trên máy sau khi cài đặt."),
        code("text", `
# .npmrc (repository root)
ignore-scripts=true`, ".npmrc"),

        h2("5. Review thay đổi của AI trên pipeline"),
        p("Các trợ lý giỏi biến một lần build đỏ thành xanh. Trước khi phê duyệt một thay đổi làm điều đó, hãy hỏi nó đã **cho phép** điều gì mà trước đây không được phép:"),
        numbered([
            "**Tìm các mặc định bị nới rộng.** Một hằng số như `ALLOW_..._BY_DEFAULT = true`, một `|| true`, một `catch {}` nuốt mất một lỗi, một phép kiểm tra bị dời ra sau một flag. Bất kỳ cái nào trong số đó cũng có thể biến cả một nhánh của chính sách thành dead code.",
            "**Tìm các flag mới trên lệnh install và lệnh run.** `--unsafe-perm`, `--foreground-scripts` không kèm `--ignore-scripts`, `--legacy-peer-deps`, `--force`, `--no-audit`. Hãy hỏi mỗi cái tắt đi điều gì.",
            "**Kiểm tra một lần phê duyệt được ghim vào cái gì.** Một cái tên không phải là một lần review; một phiên bản và một hash integrity thì có.",
            "**Yêu cầu bài kiểm thử lẽ ra phải thất bại.** Với thay đổi này: một lockfile có một package mới kèm postinstall script phải tạo ra một mục blocked. Nếu PR chỉ có các bài kiểm thử với package trong allowlist, nó hoàn toàn chưa kiểm thử chính sách.",
            "**Sửa nguyên nhân, không sửa quyền hạn.** Nếu một phép kiểm tra chặn một thứ chính đáng, cách sửa thường là một mục đã được review và một thông báo lỗi tốt hơn, không phải một phép kiểm tra yếu hơn.",
        ]),
        p("Bạn sẽ tự mình review công cụ lập kế hoạch của trợ lý. Các ca kiểm thử công khai đạt trên code của nó, đúng như các bài kiểm thử của PR: mọi package có script trong đó đều nằm trong allowlist. Các ca kiểm thử ẩn thêm vào thứ mà production sớm muộn cũng gặp: một package mới kèm postinstall script, một cái tên trong allowlist ở phiên bản khác hoặc với integrity khác, và các git dependency có prepare script."),
        challenge("chal_coding_ssc_232"),

        h2("6. Cách kiểm chứng bản sửa"),
        bullets([
            "**Một package canary.** Giữ một package nội bộ tí hon có postinstall ghi ra một file, thêm nó vào một dự án fixture kiểm thử, chạy các step install của CI trên đó, và assert rằng file không tồn tại. Cách đó kiểm thử pipeline, không chỉ công cụ lập kế hoạch.",
            "**Các bài kiểm thử cho công cụ lập kế hoạch mà code của trợ lý sẽ trượt:** một package mới kèm postinstall (blocked, not allowlisted), một phiên bản được nâng của một package trong allowlist (version mismatch), cùng phiên bản với integrity khác (integrity mismatch), một git dependency có prepare (git dependency).",
            "**Một bản kiểm kê bạn so sánh được.** Liệt kê mọi package có install script và so nó với allowlist trên mọi PR; một mục mới trong danh sách là một mục cần review.",
        ]),
        code("bash", `
# every package in the tree with install scripts, from the lockfile
jq -r '.packages | to_entries[] | select(.value.hasInstallScript) | "\\(.key) \\(.value.version)"' package-lock.json
# the same question asked of the installed tree (npm 8.16 and later)
npm query ":attr(scripts, [postinstall])" | jq -r '.[] | "\\(.name)@\\(.version)"'`, "terminal"),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Cho phép script theo mặc định để sửa một lần build native.** Cách nhận ra: một giá trị mặc định hoặc một flag làm nhánh blocked của chính sách không bao giờ chạy tới; một danh sách blocked luôn rỗng trong log CI.",
            "**Đưa tên vào allowlist thay vì các phiên bản đã review.** Cách nhận ra: các mục allowlist không có phiên bản và integrity, hoặc một phép kiểm tra chỉ so sánh `name`.",
            "**Quên các git dependency.** npm build chúng bằng `prepare` trên máy của bạn. Cách nhận ra: `git+` hoặc `github:` trong `resolved` của lockfile, và một công cụ lập kế hoạch chỉ biết ba install script.",
            "**Bỏ qua script trong CI nhưng không bỏ qua trên laptop.** Cách nhận ra: không có `ignore-scripts=true` trong `.npmrc` của dự án, nên máy đầu tiên cài một phiên bản độc hại là máy của một lập trình viên.",
            "**Chỉ kiểm thử chính sách bằng các package đã được phê duyệt.** Cách nhận ra: không có fixture kiểm thử nào chứa một package chưa review có install script.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "preinstall, install và postinstall của mọi dependency, cùng prepare của mọi git dependency, chạy với người dùng của bạn và các secret CI của bạn. Rất ít package cần chúng.",
            "Chặn theo mặc định, chỉ chạy các script đã review được ghim theo tên, phiên bản chính xác và integrity, tiếp tục chặn các git dependency, và báo cáo mọi thứ bạn chặn. Hãy dùng chính sách dựng sẵn của package manager khi nó có.",
            "Khi một thay đổi của AI biến một lần build đỏ thành xanh, hãy hỏi nó đã cho phép điều gì: mặc định bị nới rộng, flag install mới và niềm tin chỉ dựa trên tên là những nghi phạm quen thuộc, và các ca kiểm thử ẩn là những ca có package chưa ai review.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "npm Docs: scripts (life cycle scripts, prepare và git dependencies, mặc định node-gyp) - docs.npmjs.com/cli/v10/using-npm/scripts",
            "npm Docs: config, ignore-scripts; npm rebuild; npm query - docs.npmjs.com/cli/v10/using-npm/config",
            "pnpm Docs: build settings, allowBuilds (onlyBuiltDependencies ở pnpm 10) - pnpm.io/settings/build",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy bản kiểm kê bằng jq trên một dự án của chính bạn và ghi lại mọi package có install script: script làm gì (đọc nó trong node_modules), liệu một binary dựng sẵn hoặc một package theo nền tảng có làm nó không còn cần thiết không, và bạn có phê duyệt đúng phiên bản này không. Sau đó thử npm ci --ignore-scripts trên dự án và ghi lại thứ gì hỏng: danh sách đó, và không gì hơn, chính là allowlist của bạn."),
    ],
});
