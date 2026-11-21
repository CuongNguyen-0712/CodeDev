// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Workflow, trigger và job cho mọi pull request",
    description:
        "Workflow CI đầu tiên của Rice Rocket, chép từ một bài blog, chạy hai lần cho mỗi pull request, trên mọi branch và cả với thay đổi chỉ sửa tài liệu, với một token write-all và không giới hạn thời gian. Bạn sẽ học cách một file workflow được đọc - event và bộ lọc của chúng, job trên runner mới tinh, step, needs, token và timeout - rồi viết workflow pull request mà team giữ lại.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Trước đây deploy là một script chạy tay qua SSH (khóa Docker & Nginx). Giờ team muốn mọi pull request vào main được kiểm tra trước khi merge. Workflow đầu tiên chạy được, nhưng nó đốt phút runner trên mọi branch, khởi động hai lần cho mỗi pull request, chạy cả khi chỉ sửa lỗi chính tả trong README và có lần treo sáu tiếng vì một bài kiểm thử bị kẹt.",
    },

    content: [
        h2("Bối cảnh"),
        p("Repository `rice-rocket/app` chứa api trong `api/` (phiên bản Node trong `api/.nvmrc`, dependency được khóa trong `api/package-lock.json`), trang tĩnh trong `web/` và các runbook trong `docs/`. Đây là workflow một đồng nghiệp đã chép vào:"),
        code("yaml", `
name: ci
on: [push, pull_request]
permissions: write-all

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
      - run: cd api && npm install && npm run lint && npm test`, ".github/workflows/ci.yml"),
        bullets([
            "Mỗi lần push lên một pull request đang mở hiện hai lần chạy, một `push` và một `pull_request`.",
            "Một lần push lên bất kỳ branch nào, kể cả branch không có pull request, cũng khởi động một lần chạy; một pull request chỉ sửa lỗi chính tả trong `docs/` cũng vậy.",
            "Một lần chạy treo ở một bài kiểm thử chờ socket và bị kill sau 6 tiếng.",
            "`npm install` ghi lại `package-lock.json` trên runner, nên CI kiểm thử những phiên bản không ai khóa.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một workflow là một file YAML trong `.github/workflows/`.** `on:` cho biết event nào khởi động nó, `jobs:` cho biết cái gì chạy. GitHub đọc file từ commit mà event trỏ tới.",
            "**Event và bộ lọc.** `pull_request` kích hoạt khi một pull request được mở, nhận commit mới hoặc được mở lại; `branches:` bên dưới nó lọc theo branch **đích** (nơi nó sẽ merge vào). `push` kích hoạt với commit và tag được push; `branches:` lọc theo branch được push. Khi chỉ đặt `branches:`, push tag không khởi động workflow. `paths-ignore:` bỏ qua lần chạy khi mọi file thay đổi đều khớp (`docs/**`, `**/*.md`).",
            "**Một lần chạy pull request kiểm thử cái gì.** `actions/checkout` lấy `refs/pull/<n>/merge`: branch đã được merge vào main hiện tại, đúng thứ sẽ được đưa vào. Đó là lý do CI chạy trên `pull_request`, còn `push` chỉ giữ cho `main`.",
            "**Các job chạy song song trên runner mới tinh.** Mỗi job có máy ảo riêng và một workspace trống: nó checkout code và cài những gì nó cần. `needs: lint` bắt một job chờ `lint` thành công; nó không chia sẻ file nào.",
            "**Các step chạy theo thứ tự bên trong một job** và dùng chung workspace của job đó. Một step hoặc là `uses:` (một action, `owner/repo@version`) hoặc là `run:` (một lệnh shell). `defaults.run.working-directory` đặt thư mục cho mọi step `run:`.",
            "**Token và đồng hồ.** Mỗi job nhận một `GITHUB_TOKEN`; `permissions:` đặt những gì nó được làm, và một map chỉ cấp các scope mà nó nêu tên (`contents: read` là đủ để checkout và kiểm thử). `timeout-minutes:` đặt trần thời gian cho một job; mặc định là 360 phút.",
            "**`npm ci`, không phải `npm install`.** `npm ci` cài đúng những gì `package-lock.json` ghi và báo lỗi khi nó không khớp với `package.json`; `npm install` có thể cập nhật lock file.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Thay file đã chép. Pull request vào main và push lên main sẽ chạy nó, thay đổi chỉ sửa tài liệu thì không, token chỉ được đọc, và `test` chờ `lint`:"),
        code("yaml", `
name: ci

on:
  pull_request:
    branches: [main]
    paths-ignore:
      - "docs/**"
      - "**/*.md"
  push:
    branches: [main]
    paths-ignore:
      - "docs/**"
      - "**/*.md"

permissions:
  contents: read

defaults:
  run:
    working-directory: api

jobs:
  lint:
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version-file: api/.nvmrc
      - run: npm ci
      - run: npm run lint

  test:
    needs: lint
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version-file: api/.nvmrc
      - run: npm ci
      - run: npm test`, ".github/workflows/ci.yml"),
        callout("info", "Vì sao ghim image runner",
            "`ubuntu-latest` chuyển sang bản Ubuntu mới theo lịch của GitHub, và một bản build đạt hôm qua có thể hỏng vì các package hệ thống mới. `ubuntu-24.04` chỉ đổi khi bạn sửa file."),

        h2("Kiểm chứng"),
        code("bash", `
git switch -c chore/ci && git add .github/workflows/ci.yml
git commit -m "ci: run lint and tests on pull requests" && git push -u origin chore/ci
gh pr create --fill --base main
gh pr checks --watch
# ci / lint   pass   41s
# ci / test   pass   1m12s
gh run list --branch chore/ci --limit 3   # one run per push, event pull_request
gh run view --log | grep -m1 "refs/pull"  # the merge ref was checked out`, "terminal"),
        p("Push một commit chỉ sửa `docs/deploy.md`: `gh run list` không hiện lần chạy mới nào. Push một branch không có pull request: cũng không có lần chạy nào."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một check bắt buộc nằm sau bộ lọc path.** Khi branch protection yêu cầu `ci / test` và một pull request chỉ đụng tới `docs/`, workflow bị bỏ qua và check nằm mãi ở \"Expected - Waiting for status to be reported\", chặn việc merge. Hoặc đừng bắt buộc check đó, hoặc chuyển bộ lọc vào trong job (một step đầu tiên quyết định và các step sau dùng `if:`).",
            "**Các job dựa vào file của nhau.** Một job `test` có `needs: install` mà không checkout sẽ hỏng với `ENOENT ... package.json`. Mỗi job tự checkout và cài đặt, hoặc tải về một artifact mà job kia đã upload.",
            "**Pattern khớp ít hơn bạn nghĩ.** Trong bộ lọc, `*` không vượt qua `/`: `docs/*` bỏ sót `docs/runbooks/db.md`, và `*.md` bỏ sót `api/README.md`. Hãy dùng `docs/**` and `**/*.md`.",
        ]),

        challenge("chal_quiz_gha_111"),
        p("Giờ hãy viết workflow pull request. Trình soạn thảo bắt đầu từ file đã sửa nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của workflow đã chép. Chạy code kiểm tra file với pull request, push branch và tag, và thay đổi chỉ sửa tài liệu, rồi liệt kê các step của từng job."),
        challenge("chal_coding_gha_112"),
    ],
});
