// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Environment, phê duyệt và concurrency group",
    description:
        "Hai lần merge cách nhau một phút cùng deploy một lúc và lần cũ hơn xong sau cùng, nên phiên bản cũ của Rice Rocket lên production; ai merge cũng deploy luôn lên production mà không qua review. Bạn sẽ học cách environment (người review, quy tắc branch, secret theo phạm vi) và concurrency group (một job đang chạy, một job đang chờ) giúp các lần deploy có trật tự, và vì sao một group deploy không bao giờ được hủy lần deploy đang chạy.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Image giờ được build và push theo từng commit, và một workflow deploy đưa mọi lần push lên main tới VPS. Vào một ngày thứ Sáu bận rộn, hai lần merge deploy song song, lần deploy chậm hơn và cũ hơn xong sau cùng và đưa phiên bản cũ trở lại. Một bản sửa nhanh với `cancel-in-progress: true` sau đó đã giết một lần deploy giữa chừng một migration database.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là workflow deploy sau bài về image. Nó chạy tốt khi mỗi lần chỉ có một lần merge:"),
        code("yaml", `
on:
  push:
    branches: [main]

jobs:
  build:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v5
      - run: ./deploy/build-image.sh "\${{ github.sha }}"

  deploy:
    needs: build
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v5
      - run: ./deploy/ship.sh production "\${{ github.sha }}"
        env:
          SSH_KEY: \${{ secrets.SSH_KEY }}       # a repository secret`, ".github/workflows/deploy.yml"),
        bullets([
            "Merge `a1f3c2e` (kèm một migration chậm) và merge `b7d9e01` một phút sau: cả hai job deploy chạy cùng lúc, `b7d9e01` xong trước, rồi `a1f3c2e` xong và VPS chạy code cũ hơn.",
            "Mọi lập trình viên có quyền merge vào main đều deploy lên production; không ai review một release, và không có gì chạy trên server staging trước.",
            "Sau khi thêm `concurrency: { group: deploy, cancel-in-progress: true }`, một lần merge mới đã hủy lần deploy đang chạy ngay giữa `node dist/migrate.js`.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một environment là một đích deploy có tên kèm quy tắc.** Nó được tạo trong Settings > Environments; một job tham gia nó bằng `environment: { name: production, url: https://ricerocket.vn }`. Trước khi một job như vậy bắt đầu, GitHub áp dụng các quy tắc bảo vệ của environment: người review bắt buộc (ai đó bấm Approve), deployment branch (chỉ `main` được deploy) và một bộ đếm giờ chờ tùy chọn. `url` hiện trên lần chạy và trên trang Deployments.",
            "**Secret của environment có phạm vi.** Một secret lưu trên `production` chỉ tới được các job khai báo `environment: production`, và chỉ sau khi các quy tắc của nó đã được thỏa mãn. Mọi job khác đọc ra chuỗi rỗng, không có lỗi. Chuyển `SSH_KEY` từ repository sang environment nghĩa là không workflow nào khác đọc được nó.",
            "**Một concurrency group cho phép một job đang chạy và một job đang chờ.** `concurrency: { group: deploy-production }` trên một job xếp mọi job có cùng chuỗi group đó vào một hàng. Nếu một job đang chạy, job tiếp theo chờ ở trạng thái pending; nếu một job khác tới trong lúc đã có một job pending, job pending cũ hơn bị hủy và job mới hơn chờ thay nó. Với deploy của main, đó chính xác là điều đúng: commit mới nhất chứa mọi commit cũ hơn.",
            "**`cancel-in-progress` quyết định ai thua.** `true` hủy job đang chạy khi có job mới tới: đúng cho CI trên pull request (một lần chạy kiểm thử đã lỗi thời chẳng có giá trị gì), sai cho deploy (một migration áp dụng dở dang). Group deploy dùng `false`. Group CI đưa ref vào tên, `ci-${{ github.ref }}`, để các pull request không hủy lẫn nhau.",
            "**`needs` dựng nên đường release.** `deploy-production` với `needs: deploy-staging` chỉ bắt đầu sau khi staging thành công; một job staging hỏng hoặc bị bỏ qua sẽ khiến production bị bỏ qua. `if: github.ref == 'refs/heads/main'` trên job deploy đầu tiên ngăn một lần chạy `workflow_dispatch` thủ công từ một feature branch deploy bất cứ thứ gì.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Settings > Environments giờ có hai environment: `staging` (secret `STAGING_SSH_KEY`, mọi branch) và `production` (secret `PROD_SSH_KEY`, người review bắt buộc: tech lead, deployment branch: `main`). Workflow:"),
        code("yaml", `
name: deploy

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  build:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v5
      - run: ./deploy/build-image.sh "\${{ github.sha }}"

  deploy-staging:
    needs: build
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-24.04
    environment:
      name: staging
      url: https://staging.ricerocket.vn
    concurrency:
      group: deploy-staging
      cancel-in-progress: false
    steps:
      - uses: actions/checkout@v5
      - run: ./deploy/ship.sh staging "\${{ github.sha }}"
        env:
          SSH_KEY: \${{ secrets.STAGING_SSH_KEY }}

  deploy-production:
    needs: deploy-staging
    runs-on: ubuntu-24.04
    environment:
      name: production
      url: https://ricerocket.vn
    concurrency:
      group: deploy-production
      cancel-in-progress: false
    steps:
      - uses: actions/checkout@v5
      - run: ./deploy/ship.sh production "\${{ github.sha }}"
        env:
          SSH_KEY: \${{ secrets.PROD_SSH_KEY }}`, ".github/workflows/deploy.yml"),
        p("Phát lại các lần merge ngày thứ Sáu (`a1f3c2e` kèm một migration 5 phút, rồi `b7d9e01` và `c4e2a9b` cách nhau một phút):"),
        bullets([
            "Staging: `a1f3c2e` chạy; `b7d9e01` chờ; `c4e2a9b` tới, `b7d9e01` bị hủy khi đang pending và `c4e2a9b` chờ; `a1f3c2e` xong, rồi `c4e2a9b` deploy. Đang chạy: `c4e2a9b`.",
            "Production: cùng thứ tự, mỗi lần sau lần deploy staging của nó và sau khi người review phê duyệt. Không gì bị cắt ngang, và commit mới nhất là bản cuối cùng được đưa lên.",
        ]),
        callout("info", "Cấp job hay cấp workflow",
            "`concurrency:` ở đầu file áp dụng cho cả lần chạy, nên một lần chạy mới cũng phải chờ sau job build của một lần chạy cũ. Ở cấp job chỉ các job deploy xếp hàng, còn các bản build của commit mới vẫn chạy song song. Tên group được dùng chung giữa mọi workflow của repository, nên một workflow hotfix thủ công dùng `deploy-production` sẽ chờ trong cùng hàng."),

        h2("Kiểm chứng"),
        code("bash", `
gh run list --workflow deploy.yml --limit 4
# in_progress  ...  c4e2a9b  main  push
# cancelled    ...  b7d9e01  main  push
# completed    ...  a1f3c2e  main  push
gh run view <run id of b7d9e01> --log | grep -i canceling
# Canceling since a higher priority waiting request for deploy-staging exists
gh api repos/rice-rocket/app/deployments --jq '.[0] | {environment, sha}'
# { "environment": "production", "sha": "c4e2a9b..." }
curl -s https://ricerocket.vn/health
# {"status":"ok","version":"sha-c4e2a9b"}`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Tên group thay đổi theo từng commit.** `group: deploy-${{ github.sha }}` cho mỗi commit một group riêng, tức là chẳng khác gì không có group. Phát hiện nó trong danh sách lần chạy: hai job deploy cùng đang chạy. Hãy giữ tên group deploy cố định.",
            "**Tự phê duyệt release của chính mình.** Một người review bắt buộc đã merge thay đổi có thể phê duyệt lần deploy của nó, trừ khi environment bật \"Prevent self-review\". Phát hiện nó trên trang Deployments (người phê duyệt trùng với tác giả của lần merge); hãy bật tùy chọn này cho `production`.",
            "**Secret còn để ở cấp repository.** Nếu `PROD_SSH_KEY` cũng tồn tại dưới dạng secret của repository, mọi workflow (và mọi job không có `environment:`) vẫn đọc được nó. Hãy xóa bản sao ở repository sau khi chuyển nó sang environment.",
        ]),

        challenge("chal_quiz_gha_151"),
        p("Giờ hãy dựng lại workflow deploy. Trình soạn thảo chứa `.github/workflows/deploy.yml` nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của ngày thứ Sáu. Chạy code phát lại ba lần merge liên tiếp, một lần deploy staging thất bại và một lần chạy thủ công từ một feature branch trên cùng một đồng hồ, với các quy tắc của environment và concurrency group."),
        challenge("chal_coding_gha_152"),
    ],
});
