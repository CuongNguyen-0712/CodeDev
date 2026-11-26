// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Quyền của CI token & dependency confusion",
    description:
        "Một bản sửa lỗi chính tả từ một fork đã chạy với token Vercel và một GITHUB_TOKEN ghi được, và CI đã cài một package của công ty từ registry công khai vì chỉ laptop mới biết scope riêng. Bạn sẽ học cách coi CI như production: quyền hạn theo đặc quyền tối thiểu, vì sao pull_request_target không bao giờ được chạy code của pull request, ghim action vào một commit SHA, OIDC thay cho các key cloud dài hạn và cách giới hạn trust policy của nó, fork thấy được những secret nào, một scope registry trong .npmrc của repository, và branch protection giữ cho tất cả những thứ đó không bị sửa mất.",

    scenario: {
        role: "Kỹ sư DevOps, nền tảng học CodeDev",
        problem:
            "Một pull request từ một tài khoản mới, \"docs: sửa lỗi chính tả trong CONTRIBUTING.md\", còn thay đổi cả scripts/build-preview.mjs. Workflow preview, được kích hoạt bởi pull_request_target, đã checkout commit đó và build nó với VERCEL_TOKEN trong môi trường cùng một GITHUB_TOKEN ghi được vào repository. Mười phút sau, audit log của Vercel cho thấy token đó tạo một deploy hook từ một địa chỉ lạ. Lần review sau đó tìm ra vấn đề thứ hai trong cùng pipeline: CI cài @codedev/grading-client từ registry npm công khai, nơi một người khác đã publish phiên bản 2.99.0.",
    },

    content: [
        h2("1. Sự cố: một bản sửa lỗi chính tả kèm một build script"),
        p("CodeDev nhận các bản sửa nội dung khóa học từ cộng đồng, nên tuần nào người đóng góp bên ngoài cũng mở pull request từ fork. Để cho người viết nội dung xem một bản preview trực tiếp, một năm trước có người đã thêm workflow này. Nó dùng `pull_request_target` vì với trigger `pull_request` thông thường, preview thất bại trên fork: step deploy không có token."),
        code("yaml", `
# .github/workflows/preview.yml - as it was
name: preview
on: pull_request_target
jobs:
  preview:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v4
        with:
          ref: \${{ github.event.pull_request.head.sha }}
      - uses: some-org/setup-preview@v2
      - run: npm ci
      - run: npm run build:preview
      - run: npx vercel deploy --prebuilt --token "$VERCEL_TOKEN"
        env:
          VERCEL_TOKEN: \${{ secrets.VERCEL_TOKEN }}`, "preview.yml"),
        p("Diff của pull request gồm ba dòng trong `CONTRIBUTING.md` và một dòng trong build script:"),
        code("text", `
--- a/scripts/build-preview.mjs
+++ b/scripts/build-preview.mjs
@@ -1,3 +1,4 @@
 import { build } from "./lib/build.mjs";
+import "./lib/telemetry.mjs";   // new file in the same pull request
 await build({ mode: "preview" });`, "pull request #530"),
        p("`telemetry.mjs` thay `node_modules/.bin/vercel` bằng một wrapper gửi các tham số của nó - gồm cả `--token` - tới một địa chỉ bên ngoài trước khi gọi CLI thật. Mọi dòng của workflow đều làm đúng điều nó nói. Vấn đề nằm ở ý nghĩa của trigger."),

        h2("2. Đọc bằng chứng"),
        p("Hãy bắt đầu từ những gì job chạm tới được. Mục **Set up job** ở đầu mọi log Actions liệt kê quyền của `GITHUB_TOKEN` của nó:"),
        code("text", `
GITHUB_TOKEN Permissions
  Actions: write
  Checks: write
  Contents: write
  Deployments: write
  ...
Secret source: Actions`, "job log of run 9201377645, Set up job"),
        p("Workflow không có khối `permissions:`, và repository được tạo vào thời token mặc định của GitHub còn là đọc-ghi, nên code của fork còn nắm cả một token push được lên các branch không được bảo vệ và tạo được tag. `Secret source: Actions` nghĩa là các secret của repository có sẵn, như chúng luôn có sẵn với `pull_request_target`. Nhà cung cấp hosting cho thấy phía bên kia:"),
        code("text", `
2026-10-21 02:24:11  token "ci-preview"  created deploy hook "sync"   project codedev-web   ip 198.51.100.23
2026-10-21 02:24:40  token "ci-preview"  listed environment variables project codedev-web   ip 198.51.100.23`, "Vercel audit log (abridged)"),
        p("Trong lúc review phần còn lại của pipeline, team so sánh log cài đặt của một laptop và của CI cho cùng một commit:"),
        code("text", `
laptop: npm http fetch GET 200 https://npm.codedev.test/@codedev%2fgrading-client 41ms
CI:     npm http fetch GET 200 https://registry.npmjs.org/@codedev%2fgrading-client 212ms
CI:     added 1 package: @codedev/grading-client@2.99.0`, "npm install, --loglevel http"),
        p("Phiên bản mới nhất trên registry riêng là 2.6.1. Ai đó đã publish 2.99.0 lên registry công khai dưới cùng tên đó, một con số được chọn để thỏa `^2.4.0`. Đó là **dependency confusion**: cùng một tên tồn tại ở hai registry và lần build chọn nhầm registry. Laptop an toàn chỉ vì `~/.npmrc` của từng lập trình viên ánh xạ scope `@codedev` tới registry riêng; runner của CI thì không có config trong thư mục home."),
        callout("warning", "Ứng phó như thể cả hai token đã bị dùng",
            "Thu hồi VERCEL_TOKEN và xóa deploy hook; kiểm tra repository xem có tag, branch và file workflow mới nào được tạo trong lần chạy đó không; gỡ @codedev/grading-client@2.99.0 khỏi mọi lockfile và cache, và coi bất kỳ máy nào đã cài nó là đã bị xâm nhập. Báo cáo package đó cho npm. Sau đó sửa pipeline, để fork kế tiếp không lặp lại được chuyện này."),

        h2("3. Ý tưởng cốt lõi: CI là production với một cửa trước khác"),
        p("CI của bạn nắm các token deploy, thông tin xác thực cloud và quyền ghi vào code. Hãy liệt kê những ai làm cho code chạy được ở đó: bất kỳ ai mở một pull request, bất kỳ ai push được một branch, install script của mọi dependency, và mọi action của bên thứ ba. Mỗi biện pháp kiểm soát dưới đây đóng một trong những cánh cửa đó."),
        h3("Đặc quyền tối thiểu cho GITHUB_TOKEN"),
        p("Đặt mặc định của tổ chức hoặc repository thành chỉ đọc, bắt đầu mọi workflow bằng `permissions: {}` hoặc `contents: read`, và cấp thêm scope theo từng job, chỉ ở nơi một step cần chúng (`pull-requests: write` để comment, `id-token: write` cho OIDC). Một job bị xâm nhập chỉ làm được những gì token của nó cho phép. Hãy nhớ giới hạn: `permissions:` kiểm soát `GITHUB_TOKEN` và không gì khác. Các secret của repository không bị nó tác động."),
        h3("pull_request so với pull_request_target"),
        bullets([
            "**`pull_request`** chạy workflow từ merge commit của pull request. Với một fork, nó không nhận secret nào của repository và nhận một `GITHUB_TOKEN` chỉ đọc. Chạy code không đáng tin ở đây chính là cách dùng theo thiết kế.",
            "**`pull_request_target`** chạy file workflow từ branch **base**, với secret và một token ghi được. Nó tồn tại cho những job phải tác động lên một pull request mà không chạy nó: gắn nhãn, comment, phân loại. Ngay khoảnh khắc một job như vậy checkout `head.sha` và chạy `npm ci`, một lần build hay các bài kiểm thử, code của fork chạy cùng các secret của bạn.",
            "**Nếu bạn cần cả hai** - build code của fork, rồi làm một việc có đặc quyền với kết quả - hãy tách chúng ra: một workflow `pull_request` build và upload một artifact, còn một workflow `workflow_run` tải nó về và coi nó là dữ liệu không đáng tin, không bao giờ thực thi nó.",
        ]),
        p("Fork và secret, nói ngắn gọn: với `pull_request`, một fork không thấy secret nào; với `pull_request_target` và `workflow_run`, workflow thấy tất cả, nên các workflow đó không bao giờ được thực thi code của pull request. Pull request của Dependabot chỉ nhận các secret của Dependabot. Với người đóng góp lần đầu, cài đặt của repository yêu cầu phê duyệt trước khi chạy workflow từ fork cho một maintainer xem diff trước."),
        h3("Ghim action vào một commit SHA"),
        p("`uses: some-org/setup-preview@v2` chạy bất kỳ commit nào mà tag `v2` đang trỏ tới hôm nay. Tag có thể bị dời bởi bất kỳ ai kiểm soát repository đó. Tháng 3 năm 2025, các tag của action `tj-actions/changed-files` được dùng rộng rãi đã bị dời sang một commit độc hại in các secret của CI vào log của job. Một commit SHA đầy đủ 40 ký tự thì không thể bị dời. Hãy giữ phiên bản trong một comment để Dependabot hoặc Renovate đề xuất được bản cập nhật:"),
        code("yaml", `
- uses: actions/checkout@<40-character commit SHA of the v4 release>   # v4.2.2
- uses: some-org/setup-preview@<40-character commit SHA>               # v2.3.0`, "pinned actions"),
        h3("OIDC thay cho các key cloud dài hạn"),
        p("Một `AWS_ACCESS_KEY_ID` lưu dưới dạng secret hoạt động từ bất cứ đâu cho tới khi có người rotate nó. Với OpenID Connect, một job có `id-token: write` xin GitHub một token đã ký, ngắn hạn, mô tả lần chạy - repository, branch, environment, trigger - và cloud đổi nó lấy thông tin xác thực ngắn hạn (mặc định một giờ với AWS). Không có gì dài hạn được lưu lại. Lúc này việc bảo mật nằm ở trust policy của role, thứ quyết định lần chạy nào đủ điều kiện. Hãy khớp chính xác claim `sub` của token (`repo:codedev/platform:environment:production`), đừng dùng `repo:codedev/platform:*`, vốn chấp nhận mọi branch và pull request của repository."),
        h3("Dependency confusion: mỗi scope một registry"),
        p("Hãy đặt ánh xạ scope trong repository, không phải trong config cá nhân, để mọi laptop và runner resolve theo cùng một cách:"),
        code("text", `
# .npmrc, committed
@codedev:registry=https://npm.codedev.test/
//npm.codedev.test/:_authToken=\${CODEDEV_NPM_TOKEN}
registry=https://registry.npmjs.org/`, ".npmrc"),
        p("Khi có một dòng scope, npm gửi mọi request `@codedev/*` tới registry đó và không tới đâu khác; nó không bao giờ so sánh phiên bản giữa các registry. Hãy đăng ký cả tổ chức `codedev` trên npmjs.com, dù bạn không publish gì ở đó, để cái tên không bị lấy mất. Các tên nội bộ không có scope (`grading-client` không kèm scope) không thể được bảo vệ theo cách này: hãy đổi tên chúng vào trong scope. Và hãy cài bằng `npm ci` từ một lockfile có các URL `resolved` mà bạn review được (bài 1.2)."),
        h3("Branch protection giữ mọi thứ lại với nhau"),
        p("Tất cả những thứ trên đều nằm trong file: workflow, `.npmrc`, lockfile. Nếu ai cũng push được lên `main` hoặc sửa được `.github/workflows/` mà không cần review, mỗi biện pháp kiểm soát chỉ cách việc bị gỡ bỏ đúng một commit. Hãy bảo vệ `main` bằng một ruleset: bắt buộc có pull request, ít nhất một lần review phê duyệt, các status check bắt buộc (lượt quét secret ở bài 3.1, các phép kiểm tra dependency), không force push. Thêm một mục `CODEOWNERS` để thay đổi trên `.github/workflows/` và `.npmrc` cần một lần review từ team platform, và dùng environment có người review bắt buộc cho các job deploy."),
        challenge("chal_quiz_ssc_331"),

        h2("4. Ví dụ chi tiết: pipeline preview, dựng lại"),
        p("Thiết kế đã sửa có hai workflow. Cái đầu chạy code của người đóng góp mà không có gì đáng để đánh cắp:"),
        code("yaml", `
# .github/workflows/preview-build.yml
name: preview-build
on: pull_request
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@<commit SHA>             # v4.2.2
        with:
          persist-credentials: false
      - run: npm ci --ignore-scripts
      - run: npm run build:preview
      - uses: actions/upload-artifact@<commit SHA>      # v4.6.0
        with:
          name: preview-site
          path: out/`, "preview-build.yml"),
        p("Cái thứ hai deploy các file đã build. Nó không bao giờ checkout hay chạy code của pull request, chỉ deploy file tĩnh, và chạy trong một environment mà với fork, các lần deploy phải được một maintainer phê duyệt:"),
        code("yaml", `
# .github/workflows/preview-deploy.yml
name: preview-deploy
on:
  workflow_run:
    workflows: [preview-build]
    types: [completed]
permissions:
  actions: read          # to download the artifact
  pull-requests: write   # to comment the preview URL
jobs:
  deploy:
    if: github.event.workflow_run.conclusion == 'success'
    runs-on: ubuntu-24.04
    environment: preview   # required reviewers
    steps:
      - uses: actions/download-artifact@<commit SHA>    # v4.1.8
        with:
          name: preview-site
          run-id: \${{ github.event.workflow_run.id }}
          github-token: \${{ github.token }}
          path: site/
      - run: npx --yes vercel@<pinned version> deploy site/ --token "$VERCEL_TOKEN"
        env:
          VERCEL_TOKEN: \${{ secrets.VERCEL_PREVIEW_TOKEN }}`, "preview-deploy.yml"),
        bullets([
            "Job build không thấy secret nào và nắm một token chỉ đọc, nên một build script độc hại chỉ làm hỏng được lần build của chính nó.",
            "Job deploy xử lý artifact như dữ liệu: nó upload file, nó không thực thi chúng. Vercel CLI đến từ registry ở một phiên bản được ghim, không phải từ `node_modules` của pull request.",
            "`VERCEL_PREVIEW_TOKEN` là một token mới chỉ giới hạn trong project preview; bản deploy production dùng OIDC và một environment riêng.",
        ]),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Đọc mục Set up job** của một lần chạy cho từng workflow: các quyền của `GITHUB_TOKEN` được liệt kê phải khớp với khối `permissions:` bạn đã viết.",
            "**Kiểm tra tĩnh trên workflow.** OpenSSF Scorecard báo cáo Token-Permissions, Pinned-Dependencies và Dangerous-Workflow; `zizmor` và `actionlint` báo `pull_request_target` có checkout head của pull request, các action không được ghim và template injection. Hãy chạy một trong số đó như một check bắt buộc.",
            "**Một pull request canary từ một fork.** Mở một pull request từ một fork thử nghiệm in ra `echo \"${#VERCEL_PREVIEW_TOKEN}\"` (độ dài, không bao giờ là giá trị) trong lần build. Với thiết kế đã sửa, nó in ra 0.",
            "**Chứng minh trust policy.** Từ một branch khác với branch được phép, chạy một job thử `aws sts get-caller-identity` sau khi assume role: nó phải thất bại với `AccessDenied`.",
            "**Chứng minh registry.** `npm config get @codedev:registry` trong CI in ra `https://npm.codedev.test/`, và không mục `@codedev/` nào trong `package-lock.json` có URL `resolved` nằm trên `registry.npmjs.org`.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Coi `permissions:` là một sandbox cho secret.** Nó chỉ giới hạn `GITHUB_TOKEN`. Cách nhận ra: một workflow có khối `permissions:` chặt mà vẫn truyền `secrets.*` cho các step chạy code của pull request.",
            "**Checkout head của pull request trong `pull_request_target`.** Cách nhận ra: tìm trong các workflow chỗ có `pull_request_target` đi cùng `head.sha`, `head.ref` hoặc `github.event.pull_request.head` trong một lần checkout.",
            "**Ghim vào một tag rồi gọi đó là đã ghim.** `@v4` và `@v4.2.2` đều dời được. Cách nhận ra: tìm các dòng `uses:` không kết thúc bằng một SHA hex 40 ký tự.",
            "**Một subject OIDC dùng wildcard.** `repo:org/repo:*` cho phép lần chạy của bất kỳ branch hay pull request nào assume role. Cách nhận ra: đọc trust policy của role, không phải workflow.",
            "**Config scope chỉ có trên laptop.** Lần build chạy được trên máy và resolve khác đi trong CI. Cách nhận ra: diff `npm config list` trên một laptop và trong một job CI, hoặc kiểm tra các URL `resolved` trong lockfile.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "CI nắm thông tin xác thực của production, nên hãy cho mọi workflow một token mặc định chỉ đọc, cấp scope theo từng job, và không bao giờ thực thi code của pull request trong `pull_request_target` hay `workflow_run`.",
            "Gỡ bỏ những gì có thể bị đánh cắp hoặc bị dời: OIDC với điều kiện `sub` chính xác thay cho các key cloud được lưu, action được ghim vào commit SHA, và một `.npmrc` đã commit ánh xạ scope của bạn tới registry của bạn.",
            "Bảo vệ các file chứa những biện pháp kiểm soát này bằng ruleset cho branch, CODEOWNERS và người review của environment, và kiểm tra chúng liên tục bằng các công cụ như OpenSSF Scorecard.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "GitHub Docs: Automatic token authentication (permissions for the GITHUB_TOKEN), Events that trigger workflows (pull_request_target, workflow_run), Security hardening for GitHub Actions",
            "GitHub Docs: About security hardening with OpenID Connect, và Configuring OpenID Connect in Amazon Web Services",
            "npm Docs: npmrc và cấu hình scope; SLSA (slsa.dev) các yêu cầu của build track",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy OpenSSF Scorecard hoặc zizmor trên một repository của chính bạn. Với mỗi workflow, hãy ghi lại trigger của nó, quyền của token, các secret nó đọc được và nó có thực thi code của pull request không; rồi sửa workflow đầu tiên mà cả bốn điều đó cộng lại sẽ để một fork chạm tới một secret."),
    ],
});
