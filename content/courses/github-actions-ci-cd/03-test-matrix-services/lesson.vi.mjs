// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Test matrix, fail-fast và một Postgres thật",
    description:
        "Test matrix tích hợp đầu tiên của Rice Rocket tự hủy sau một lỗi, tìm database ở một hostname không tồn tại trên runner, và chập chờn trong lúc Postgres đang khởi động. Bạn sẽ học cách matrix mở rộng với include, fail-fast và continue-on-error quyết định điều gì, và cách một job kết nối tới một service container Postgres.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Staging vẫn chạy Postgres 16, production chạy Postgres 17, và api phải chạy được trên Node 22 và 24 cho tới khi mọi server được nâng cấp. Các bài kiểm thử unit từ bài 1 và 2 không bao giờ đụng tới database, nên tháng trước một câu truy vấn chỉ Postgres 17 chấp nhận đã tới staging và hỏng ở đó.",
    },

    content: [
        h2("Bối cảnh"),
        p("Lần thử đầu tiên chạy kiểm thử tích hợp trong CI đã chép cấu hình database từ `compose.yaml`:"),
        code("yaml", `
jobs:
  integration:
    runs-on: ubuntu-24.04
    strategy:
      matrix:
        node: [22, 24]
        postgres: [16, 17]
    services:
      postgres:
        image: postgres:\${{ matrix.postgres }}
        env:
          POSTGRES_PASSWORD: test
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: \${{ matrix.node }}
      - run: npm ci
        working-directory: api
      - run: npm run test:integration
        working-directory: api
        env:
          DATABASE_URL: postgres://postgres:test@postgres:5432/postgres`, ".github/workflows/integration.yml"),
        bullets([
            "Mọi tổ hợp đều hỏng với `Error: getaddrinfo ENOTFOUND postgres`.",
            "Sau khi đổi host thành `localhost`, các lần chạy hỏng với `ECONNREFUSED 127.0.0.1:5432`, rồi khi đã publish một port, khoảng một trong năm lần chạy hỏng với `FATAL: the database system is starting up`.",
            "Khi một tổ hợp hỏng vì một lý do thật, ba tổ hợp còn lại hiện `cancelled`, nên không ai biết bug nằm ở Postgres 16 hay Node 22.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một matrix là một tích Descartes.** `node: [22, 24]` và `postgres: [16, 17]` khởi động bốn job, và mỗi job đọc giá trị của nó qua `matrix.node` và `matrix.postgres`, kể cả trong `runs-on`, image của service và input của step. `exclude` loại bỏ các tổ hợp khớp với mọi key của nó.",
            "**`include` ghép vào hoặc thêm mới.** Mỗi entry `include` được gộp vào mọi tổ hợp gốc mà nó ghép được mà không ghi đè một giá trị gốc; khi nó sẽ ghi đè một giá trị, nó trở thành một tổ hợp mới. `{node: 25, postgres: 17, experimental: true}` thêm job thứ năm, vì không tổ hợp gốc nào có Node 25.",
            "**`fail-fast` mặc định là `true`.** Job đầu tiên hỏng của một matrix hủy mọi job của matrix đó đang chờ hoặc đang chạy. `fail-fast: false` để mỗi tổ hợp báo kết quả riêng của nó, đó chính là mục đích của một matrix phiên bản.",
            "**`continue-on-error` trên job.** Một job có `continue-on-error: true` có thể hỏng mà không làm hỏng lần chạy và không kích hoạt fail-fast. Với một biểu thức như `${{ matrix.experimental == true }}`, nó chỉ áp dụng cho tổ hợp thử nghiệm.",
            "**Service container nằm ở đâu.** Service chạy trong Docker trên runner. Một job có `container:` dùng chung network với chúng và kết nối tới Postgres ở `postgres:5432`; một job không có nó chạy trên máy ảo runner và chỉ kết nối được qua một port được publish, `localhost:5432` với `ports: - 5432:5432`.",
            "**Runner có thể chờ một service.** `options:` truyền các flag của `docker create`; với `--health-cmd \"pg_isready -U postgres\"` và các thông số thời gian `--health-*`, runner chờ tới khi container healthy rồi mới bắt đầu step đầu tiên. Không có health check, nó bắt đầu các step ngay khi container tồn tại.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Workflow tích hợp, với Node 25 được thử sớm trên Postgres 17 mà không chặn việc merge:"),
        code("yaml", `
jobs:
  integration:
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    strategy:
      fail-fast: false
      matrix:
        node: [22, 24]
        postgres: [16, 17]
        include:
          - node: 25
            postgres: 17
            experimental: true
    continue-on-error: \${{ matrix.experimental == true }}
    services:
      postgres:
        image: postgres:\${{ matrix.postgres }}
        env:
          POSTGRES_PASSWORD: test
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U postgres"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 10
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: \${{ matrix.node }}
          cache: npm
          cache-dependency-path: api/package-lock.json
      - run: npm ci
        working-directory: api
      - run: npm run test:integration
        working-directory: api
        env:
          DATABASE_URL: postgres://postgres:test@localhost:5432/postgres`, ".github/workflows/integration.yml"),
        callout("info", "Vì sao dùng folded block cho options",
            "`>-` gộp các dòng thành một chuỗi phân cách bằng dấu cách, không có ký tự xuống dòng ở cuối: đúng một dòng lệnh duy nhất mà `docker create` cần, trong khi mỗi flag vẫn nằm trên một dòng riêng trong file."),

        h2("Kiểm chứng"),
        p("Mở lần chạy và đọc danh sách job cùng phần thiết lập của một job:"),
        code("text", `
integration (22, 16)                   passed  2m 04s
integration (22, 17)                   passed  2m 01s
integration (24, 16)                   passed  1m 58s
integration (24, 17)                   passed  1m 59s
integration (25, 17, true)             passed  2m 10s

Initialize containers
  Starting postgres service container
  Waiting for all services to be ready
  postgres service is healthy.`, "Actions run"),
        code("bash", `
# Run one combination locally, the way the job does
docker run -d --name pg16 -e POSTGRES_PASSWORD=test -p 5432:5432 postgres:16
until docker exec pg16 pg_isready -U postgres; do sleep 1; done
DATABASE_URL=postgres://postgres:test@localhost:5432/postgres npm run test:integration --prefix api`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`continue-on-error: true` cho cả job.** Khi đó mọi tổ hợp đều có thể hỏng trong khi lần chạy vẫn xanh, và branch protection để một câu truy vấn hỏng được merge. Phát hiện nó khi một lần chạy hiện một job hỏng dưới một dấu check xanh; hãy giới hạn nó cho tổ hợp thử nghiệm bằng một biểu thức matrix.",
            "**Image của service bỏ qua matrix.** `image: postgres:17` trong một matrix Postgres 16/17 kiểm thử phiên bản 17 hai lần. Phát hiện nó trong step \"Initialize containers\" của job, step này in ra image mà nó đã pull.",
            "**Check bắt buộc được đặt tên theo job của matrix.** Branch protection liệt kê `integration (22, 16)` và các job khác theo tên; sau một thay đổi matrix, một tên bắt buộc không còn tồn tại sẽ nằm ở pending mãi mãi. Phát hiện nó trong danh sách check của pull request; thay vào đó hãy bắt buộc một job tổng kết nhỏ có `needs` tới matrix.",
        ]),

        challenge("chal_quiz_gha_131"),
        p("Giờ hãy tự dựng matrix. Trình soạn thảo chứa workflow tích hợp nhưng thiếu các thiết lập matrix, service và kiểm thử, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của lần thử đầu tiên. Chạy code mở rộng matrix, phân giải kết nối database của từng tổ hợp và phát lại các lỗi dưới fail-fast."),
        challenge("chal_coding_gha_132"),
    ],
});
