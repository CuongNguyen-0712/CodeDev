// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Reusable workflow cho nhiều repository",
    description:
        "Ba repository của Rice Rocket chép cùng một file CI và các bản sao dần lệch nhau. Bạn sẽ học cách một reusable workflow nhận input có kiểu, secret và output, mỗi phần được đọc những context nào, và cách bên gọi ghim phiên bản của nó - rồi viết workflow Node CI dùng chung mà cả ba repository đều gọi.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Rice Rocket giờ có ba repository: app (api và web), admin và courier-app. Mỗi repository bắt đầu từ cùng một ci.yml, và sáu tháng sau các bản sao không thống nhất về phiên bản Node, cache và giới hạn thời gian. Một bản sửa cho CI phải làm ba lần, và chẳng bao giờ được làm đủ.",
    },

    content: [
        h2("Bối cảnh"),
        p("Cùng một job, như nó đang được viết hôm nay trong ba repository:"),
        code("text", `
app/.github/workflows/ci.yml           node-version: 24   cache: npm   timeout-minutes: 15
admin/.github/workflows/ci.yml         node-version: 20   cache: npm   timeout-minutes: 15
courier-app/.github/workflows/ci.yml   node-version: 24   (no cache)   (no timeout: up to 360 min)`, "drift"),
        bullets([
            "admin vẫn kiểm thử trên Node 20 trong khi production chạy Node 24, nên một bug `structuredClone` đã tới staging mà không được kiểm thử.",
            "courier-app tải lại mọi dependency ở mỗi lần chạy: 3 phút `npm ci` cho mỗi pull request.",
            "Tuần trước, một bài kiểm thử tích hợp bị treo trong courier-app đã giữ một runner suốt sáu tiếng.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một reusable workflow là một workflow có `on: workflow_call`.** Nó nằm trong `.github/workflows/` của bất kỳ repository nào mà bên gọi truy cập được; ở đây là repository `rice-rocket/.github` của tổ chức. Bên gọi dùng nó như một job trọn vẹn: `jobs: { ci: { uses: rice-rocket/.github/.github/workflows/node-ci.yml@v1 } }`.",
            "**Input có kiểu.** Mỗi entry trong `on.workflow_call.inputs` có một `type` (`string`, `boolean` hoặc `number`), và `required: true` hoặc một `default`. Bên gọi truyền chúng bằng `with:`; GitHub từ chối một input không được khai báo hoặc thiếu một input bắt buộc trước khi bất kỳ job nào bắt đầu. Bên trong, đọc chúng bằng `inputs.<name>`; `github.event.inputs` thuộc về `workflow_dispatch` và ở đây thì rỗng.",
            "**Boolean vẫn là boolean.** `if: inputs.run-integration` là đủ. `inputs.run-integration == 'true'` so sánh một boolean với một chuỗi: ngôn ngữ biểu thức chuyển cả hai thành số (`true` là 1, `'true'` là NaN), nên phép so sánh luôn sai.",
            "**Secret được truyền có chủ đích.** Workflow được gọi không thấy secret nào của bên gọi, trừ khi bên gọi liệt kê chúng trong `secrets:` (mỗi secret được khai báo trong `on.workflow_call.secrets`) hoặc viết `secrets: inherit`.",
            "**Output đi từ step, qua job, tới workflow.** Một step ghi `name=value` vào `$GITHUB_OUTPUT`; job ánh xạ nó trong `outputs:` bằng `steps.<id>.outputs.<name>`; workflow ánh xạ output của job trong `on.workflow_call.outputs.<name>.value` bằng `jobs.<id>.outputs.<name>`. Context `steps` không tồn tại ở cấp workflow.",
            "**Bên gọi ghim một phiên bản.** `@v1` là một tag mà team platform dời đi khi một bản release đã sẵn sàng; `@main` thay đổi đồng loạt dưới chân mọi repository. Một SHA commit đầy đủ là cách ghim chặt nhất.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Workflow dùng chung, trong repository `.github` của tổ chức:"),
        code("yaml", `
name: node-ci

on:
  workflow_call:
    inputs:
      working-directory:
        type: string
        required: true
      node-version:
        type: string
        default: "24"           # a string: "24.1" or "lts/*" work too
      run-integration:
        type: boolean
        default: false
    secrets:
      NPM_TOKEN:
        required: false         # only callers with private packages pass it
    outputs:
      coverage:
        description: Line coverage of the tests, in percent
        value: \${{ jobs.test.outputs.coverage }}

permissions:
  contents: read

jobs:
  test:
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    outputs:
      coverage: \${{ steps.cov.outputs.pct }}
    defaults:
      run:
        working-directory: \${{ inputs.working-directory }}
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: \${{ inputs.node-version }}
          cache: npm
          cache-dependency-path: \${{ inputs.working-directory }}/package-lock.json
      - run: npm ci
        env:
          NODE_AUTH_TOKEN: \${{ secrets.NPM_TOKEN }}
      - run: npm run test:coverage
      - id: cov
        name: Read the coverage
        run: echo "pct=$(jq .total.lines.pct coverage/coverage-summary.json)" >> "$GITHUB_OUTPUT"
      - name: Integration tests
        if: inputs.run-integration
        run: npm run test:integration`, "rice-rocket/.github: .github/workflows/node-ci.yml"),
        p("Mỗi repository giữ một `ci.yml` ngắn quyết định khi nào CI chạy và truyền gì vào. Trong app:"),
        code("yaml", `
name: ci
on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  ci:
    uses: rice-rocket/.github/.github/workflows/node-ci.yml@v1
    with:
      working-directory: api
      run-integration: true
    secrets: inherit

  report:
    needs: ci
    runs-on: ubuntu-24.04
    steps:
      - run: echo "Coverage \${{ needs.ci.outputs.coverage }}%" >> "$GITHUB_STEP_SUMMARY"`, "app: .github/workflows/ci.yml"),
        callout("info", "Một repository .github private",
            "Nếu `rice-rocket/.github` là private, bên gọi nhận lỗi \"workflow was not found\" cho tới khi phần cài đặt của nó cho phép: Settings > Actions > General > Access > \"Accessible from repositories in the 'rice-rocket' organization\"."),

        h2("Kiểm chứng"),
        code("bash", `
# in rice-rocket/.github: release the workflow
git tag -a v1 -m "node-ci v1" && git push origin v1

# in app: open a pull request, then
gh run view --json jobs --jq '.jobs[].name'
# ci / test
# report
gh run view --log | grep -E 'setup-node|Integration tests' | head -3
# ci / test  Run actions/setup-node@v5 ... node-version: 24
gh run view --log --job <report job id> | grep Coverage
# Coverage 87.5%`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**So sánh một input boolean với một chuỗi.** `if: inputs.run-integration == 'true'` luôn sai, nên các bài kiểm thử tích hợp lặng lẽ không bao giờ chạy. Phát hiện nó khi step hiện là bị bỏ qua trong một lần chạy đã truyền `true`; hãy dùng `if: inputs.run-integration`.",
            "**Quên truyền secret.** Không có `secrets: inherit` hay một map `secrets:` tường minh, `secrets.NPM_TOKEN` bên trong sẽ rỗng và `npm ci` hỏng với `E401` ở package private. Phát hiện nó trong log của `npm ci`; hãy truyền secret từ bên gọi.",
            "**Gọi `@main`.** Một thay đổi được merge vào workflow dùng chung sẽ tới lần chạy tiếp theo của mọi repository, kể cả một thay đổi hỏng. Hãy gọi `@v1` (hoặc một SHA), kiểm thử thay đổi từ một branch bằng `@my-branch` trong một repository, rồi mới dời tag.",
        ]),

        p("Giờ hãy viết workflow dùng chung. Trình soạn thảo chứa `node-ci.yml` nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình sai. Chạy code gọi workflow theo cách app, admin và courier-app gọi nó và báo phiên bản Node, thư mục, các bài kiểm thử tích hợp và output coverage mà mỗi bên gọi nhận được."),
        challenge("chal_coding_gha_182"),
    ],
});
