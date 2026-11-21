// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Build và push một image truy vết được",
    description:
        "Image của Rice Rocket được build trên laptop và push dưới tag `latest`, nên không ai biết commit nào đang chạy trên VPS và rollback nghĩa là build lại code cũ. Bạn sẽ học cách GHCR, token của job, docker/metadata-action và docker/build-push-action biến mỗi commit thành một image gắn tag bằng chính SHA của nó, build trên pull request mà không push, và dùng lại layer cache giữa các lần chạy.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "CI giờ đã kiểm thử mọi pull request, nhưng image tới được VPS vẫn đến từ người chạy `docker push` gần nhất. Tuần trước api trả về lỗi 500 sau một lần deploy, và không ai nói được `rice-rocket/api:latest` được build từ commit nào. Workflow đầu tiên được viết để sửa chuyện này lại push cả từ pull request, và hỏng ngay ở pull request đầu tiên từ một fork.",
    },

    content: [
        h2("Bối cảnh"),
        p("Cho tới giờ, image tới VPS theo cách này, từ một laptop:"),
        code("bash", `
cd api
docker build -t ghcr.io/rice-rocket/api:latest .
docker push ghcr.io/rice-rocket/api:latest
ssh deploy@203.0.113.10 'cd /srv/rice-rocket && docker compose pull && docker compose up -d'`, "terminal"),
        p("Sau đó một đồng nghiệp viết workflow đầu tiên, và nó trục trặc ngay trong ngày bận rộn đầu tiên:"),
        code("yaml", `
on: [push, pull_request]
jobs:
  image:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v5
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: lan-nguyen
          password: \${{ secrets.GHCR_PAT }}       # Lan's personal token
      - uses: docker/build-push-action@v6
        with:
          context: api
          push: true
          tags: ghcr.io/rice-rocket/api:latest`, ".github/workflows/image.yml"),
        bullets([
            "`docker inspect` trên VPS hiện `ghcr.io/rice-rocket/api:latest`, một cái tên không chỉ ra commit nào. Rollback nghĩa là checkout một commit cũ hơn và build lại nó, với bất kỳ phiên bản nào mà base image có vào hôm đó.",
            "Mọi pull request đều push `latest`, nên trong chốc lát một branch chưa merge đã là image mà lần `docker compose pull` tiếp theo sẽ tải về.",
            "Một pull request từ fork hỏng ở step đăng nhập: `Error: Password required`. Secret của repository không được cấp cho các workflow được kích hoạt từ fork.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**GHCR và token của job.** Image nằm ở `ghcr.io/<owner>/<name>`. `docker/login-action` đăng nhập với `username: ${{ github.actor }}` và `password: ${{ secrets.GITHUB_TOKEN }}`, token mà GitHub tạo cho mỗi job. Nó chỉ push được khi workflow cấp `permissions: packages: write`; không cần token cá nhân nào, và cũng không có token nào ra đi theo một đồng nghiệp.",
            "**Một tag chỉ ra nguồn gốc.** `sha-1a2b3c4` trỏ tới một commit mãi mãi; VPS chạy tag đó, và rollback là deploy một tag `sha-` cũ hơn, không phải build lại. Tag di động (`main`, `latest`) ổn khi làm nhãn cho người đọc, nhưng không bao giờ là thứ production chạy.",
            "**`docker/metadata-action` tính tag từ event.** Mỗi dòng trong input `tags:` của nó là một quy tắc: `type=sha` luôn cho `sha-<7 chars>`, `type=ref,event=branch` cho tên branch khi push branch, `type=ref,event=pr` cho `pr-42`, và `type=semver,pattern={{version}}` / `pattern={{major}}.{{minor}}` cho `1.4.0` / `1.4` khi có git tag `v1.4.0`. Với mặc định `latest=auto`, nó thêm `latest` cho một bản release như vậy. Nó cũng xuất ra các nhãn OCI như `org.opencontainers.image.revision=<full sha>`.",
            "**Build trên pull request, push từ main và tag.** `push: ${{ github.event_name != 'pull_request' }}` trên `docker/build-push-action` vẫn build image trên pull request (một Dockerfile hỏng làm check thất bại) nhưng không upload gì, và step đăng nhập nhận cùng điều kiện đó trong `if:` của nó. Một pull request từ fork nhận token chỉ đọc bất kể `permissions:` ghi gì, nên dù sao nó cũng không bao giờ push được.",
            "**Layer cache giữa các lần chạy.** Mỗi lần chạy bắt đầu trên một máy mới. `cache-from: type=gha` và `cache-to: type=gha,mode=max` lưu layer cache của BuildKit trong cache của GitHub Actions; `mode=max` giữ cả các layer của build stage trong một Dockerfile multi-stage. Nó cần `docker/setup-buildx-action` chạy trước.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Một workflow build image của `api/` cho mọi pull request vào main và push nó cho main và cho các tag release:"),
        code("yaml", `
name: image

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]
    tags: ["v*.*.*"]

permissions:
  contents: read
  packages: write

jobs:
  image:
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v5
      - uses: docker/setup-buildx-action@v3
      - uses: docker/login-action@v3
        if: github.event_name != 'pull_request'
        with:
          registry: ghcr.io
          username: \${{ github.actor }}
          password: \${{ secrets.GITHUB_TOKEN }}
      - id: meta
        uses: docker/metadata-action@v5
        with:
          images: ghcr.io/rice-rocket/api
          tags: |
            type=sha
            type=ref,event=branch
            type=ref,event=pr
            type=semver,pattern={{version}}
            type=semver,pattern={{major}}.{{minor}}
      - uses: docker/build-push-action@v6
        with:
          context: api
          push: \${{ github.event_name != 'pull_request' }}
          tags: \${{ steps.meta.outputs.tags }}
          labels: \${{ steps.meta.outputs.labels }}
          cache-from: type=gha
          cache-to: type=gha,mode=max`, ".github/workflows/image.yml"),
        p("Mỗi event tạo ra gì:"),
        bullets([
            "Pull request #42: build `pr-42` và `sha-9f8e7d6`, không push gì, không đăng nhập vào đâu.",
            "Push lên main ở `1a2b3c4...`: push `main` và `sha-1a2b3c4`.",
            "Git tag `v1.4.0`: push `1.4.0`, `1.4`, `latest` và `sha-4c5d6e7`.",
            "Push lên `feature/momo-pay`: workflow không khởi động (`branches: [main]`).",
        ]),
        p("VPS thôi pull `latest`. File compose đọc tag từ môi trường, và một lần deploy nêu rõ commit:"),
        code("yaml", `
  api:
    image: ghcr.io/rice-rocket/api:\${API_TAG:?set API_TAG to a sha- tag}`, "compose.yaml (api service)"),
        callout("info", "Vì sao lần push đầu tiên tạo ra một package private",
            "Lần push đầu tiên lên `ghcr.io/rice-rocket/api` tạo package ở chế độ private và liên kết nó với repository đã push. Một package được push lần đầu từ laptop không được liên kết với `rice-rocket/app`, và khi đó token của job nhận `denied`; hãy kết nối repository một lần trong phần cài đặt \"Manage Actions access\" của package."),

        h2("Kiểm chứng"),
        code("bash", `
gh run list --workflow image.yml --limit 3
# completed  success  Merge pull request #42 ...  main  push
docker buildx imagetools inspect ghcr.io/rice-rocket/api:sha-1a2b3c4 | head -3
# Name:      ghcr.io/rice-rocket/api:sha-1a2b3c4
docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' \\
  ghcr.io/rice-rocket/api:sha-1a2b3c4
# 1a2b3c4d5e6f708192a3b4c5d6e7f80912345678
ssh deploy@203.0.113.10 'cd /srv/rice-rocket && API_TAG=sha-1a2b3c4 docker compose up -d api'
ssh deploy@203.0.113.10 'docker compose -f /srv/rice-rocket/compose.yaml images api'
# rice-rocket-api-1  ghcr.io/rice-rocket/api  sha-1a2b3c4  ...`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Chạy `latest` trên production.** Bất kỳ lần `docker compose pull` nào (một script khởi động lại, một đồng nghiệp) cũng lặng lẽ đổi phiên bản. Phát hiện nó khi `docker compose images` hiện `latest`; hãy deploy một tag `sha-`.",
            "**`cache-to: type=gha` mà không có Buildx.** Driver `docker` mặc định không xuất được cache: `Cache export is not supported for the docker driver`. Hãy thêm `docker/setup-buildx-action` trước step build.",
            "**`denied: installation not allowed to Write organization package`.** Workflow thiếu `packages: write`, hoặc package được tạo từ laptop và không được liên kết với repository. Kiểm tra `permissions:` của workflow trước, rồi tới quyền truy cập Actions của package.",
        ]),

        p("Giờ hãy viết workflow image. Trình soạn thảo chứa `.github/workflows/image.yml` nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của workflow đầu tiên. Chạy code cho một pull request, một lần push lên main, một tag release và một pull request từ fork đi qua một trình mô phỏng các trigger và ba action Docker."),
        challenge("chal_coding_gha_142"),
    ],
});
