// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Compose: API, Postgres và migration",
    description:
        "Lần deploy Compose đầu tiên của Rice Rocket bị crash-loop vì ECONNREFUSED 127.0.0.1:5432, mất database sau `docker compose down` và để Postgres mở ra internet. Bạn sẽ học năm quy tắc Compose đứng sau ba sự cố đó - tên service, điều kiện khởi động, named volume, port được publish và secret - rồi sửa file compose cho api, Postgres và một job migration chạy một lần.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Image api từ bài 1-3 giờ chạy cạnh Postgres trên một VPS bằng Docker Compose. Lần deploy đầu tiên hỏng theo ba cách: api crash-loop khi khởi động, một lần `docker compose down` thường lệ quay lại với database trống, và một lần quét port thấy Postgres trả lời trên IP public dù ufw chỉ cho phép SSH và web.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là file compose của lần deploy đầu tiên. Nó hợp lệ, `docker compose up -d` khởi động cả ba container, vậy mà:"),
        code("yaml", `
services:
  db:
    image: postgres:17
    environment:
      POSTGRES_USER: rocket
      POSTGRES_DB: rocket
      POSTGRES_PASSWORD: rocket-dev-2024
    ports:
      - "5432:5432"

  migrate:
    image: rice-rocket/api:1.0.0
    command: ["node", "dist/migrate.js"]
    environment:
      DATABASE_URL: postgres://rocket:rocket-dev-2024@localhost:5432/rocket
    depends_on:
      - db

  api:
    image: rice-rocket/api:1.0.0
    restart: always
    environment:
      NODE_ENV: production
      DATABASE_URL: postgres://rocket:rocket-dev-2024@localhost:5432/rocket
      JWT_SECRET: change-me
    ports:
      - "3000:3000"
    depends_on:
      - db
      - migrate`, "compose.yaml"),
        bullets([
            "api khởi động lại vài giây một lần với `Error: connect ECONNREFUSED 127.0.0.1:5432`.",
            "Sau `docker compose down` rồi `up`, `select count(*) from orders` trả về 0.",
            "`nc -zv <public ip> 5432` thành công từ một laptop ở nhà, trong khi ufw chỉ cho phép 22, 80 và 443.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Tên service là hostname.** Compose đặt mọi service của project lên một network (`<project>_default`), nơi `db` phân giải tới container db. Bên trong một container, `localhost` là chính container đó, nên `@localhost:5432` từ api không tới được đâu cả.",
            "**`depends_on` chờ container start, không chờ nó sẵn sàng.** Dạng list chỉ sắp thứ tự khởi động container. Dạng map nhận một `condition` cho mỗi dependency: `service_started`, `service_healthy` (cần một `healthcheck` trên service đó) hoặc `service_completed_successfully` (một job chạy một lần phải thoát với mã 0).",
            "**Postgres tự báo khi nó sẵn sàng.** `pg_isready` có sẵn trong image postgres và thoát với mã 0 khi server đã nhận kết nối; hãy dùng nó làm healthcheck của db.",
            "**Container dùng xong là bỏ, volume thì không.** Image postgres khai báo một VOLUME cho `/var/lib/postgresql/data`, nên không có mount thì Docker tạo một anonymous volume mà container tiếp theo không dùng lại. Một named volume (khai báo dưới `volumes:` cấp cao nhất) được gắn lại theo tên. `docker compose down` giữ nó; `docker compose down -v` xóa nó.",
            "**`ports:` dành cho traffic từ bên ngoài Docker.** `\"5432:5432\"` bind mọi interface của host (0.0.0.0), và các rule iptables riêng của Docker chuyển tiếp traffic đó trước khi rule của ufw kịp thấy. Các service trên cùng network không cần `ports:` chút nào. `\"127.0.0.1:3000:3000\"` chỉ publish trên interface loopback.",
            "**Secret dưới dạng file.** Một mục `secrets:` cấp cao nhất có `file:` được mount vào mỗi service liệt kê nó, tại `/run/secrets/<name>`. Image postgres đọc `POSTGRES_PASSWORD_FILE`; api đọc các biến `*_FILE` theo cùng cách như `JWT_SECRET_FILE` ở bài 3.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Thư mục deploy trên VPS chứa file compose và hai file secret không bao giờ vào git:"),
        code("text", `
/srv/rice-rocket/
  compose.yaml
  secrets/
    db_password.txt    (chmod 644, readable by the container users)
    jwt_secret.txt`, "tree"),
        p("Viết lại file compose. db có một named volume, một healthcheck và không publish port nào; migrate chạy khi db đã healthy; api chờ cả hai và nói chuyện với `db` qua tên:"),
        code("yaml", `
services:
  db:
    image: postgres:17
    environment:
      POSTGRES_USER: rocket
      POSTGRES_DB: rocket
      POSTGRES_PASSWORD_FILE: /run/secrets/db_password
    secrets:
      - db_password
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U rocket -d rocket"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 10s

  migrate:                      # one-shot: runs the migrations, exits 0
    image: rice-rocket/api:1.0.0
    command: ["node", "dist/migrate.js"]
    environment:
      DATABASE_URL: postgres://rocket@db:5432/rocket
      DATABASE_PASSWORD_FILE: /run/secrets/db_password
    secrets:
      - db_password
    depends_on:
      db:
        condition: service_healthy
    restart: "no"

  api:
    image: rice-rocket/api:1.0.0
    restart: always             # lesson 5 looks at restart policies
    environment:
      NODE_ENV: production
      DATABASE_URL: postgres://rocket@db:5432/rocket
      DATABASE_PASSWORD_FILE: /run/secrets/db_password
      JWT_SECRET_FILE: /run/secrets/jwt_secret
    secrets:
      - db_password
      - jwt_secret
    ports:
      - "127.0.0.1:3000:3000"   # Nginx on this host proxies to it (module 3)
    depends_on:
      db:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully

volumes:
  pgdata:

secrets:
  db_password:
    file: ./secrets/db_password.txt
  jwt_secret:
    file: ./secrets/jwt_secret.txt`, "compose.yaml"),
        callout("info", "Vì sao migration có service riêng",
            "Chạy migration bên trong lệnh khởi động của api nghĩa là hai replica api tranh nhau migrate, và một migration thất bại trông giống như api bị crash. Một service `migrate` dạng one-shot chỉ chạy một lần cho mỗi lần `up`, và `service_completed_successfully` giữ api ở trạng thái dừng khi nó thoát với mã khác 0."),

        h2("Kiểm chứng"),
        code("bash", `
docker compose config --quiet             # no output: the file is valid
docker compose up -d
docker compose ps -a --format 'table {{.Service}}\\t{{.Status}}'
# SERVICE   STATUS
# api       Up 15 seconds
# db        Up 32 seconds (healthy)
# migrate   Exited (0) 18 seconds ago
curl -s 127.0.0.1:3000/health             # answers on the VPS itself
sudo ss -tlnp | grep -E ':(5432|3000) '   # only 127.0.0.1:3000, no 5432
docker compose down && docker compose up -d
docker compose exec db psql -U rocket -d rocket -tc 'select count(*) from orders'   # same count as before
docker volume ls                          # local  rice-rocket_pgdata`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Dạng list của `depends_on` khi lần khởi động đầu tiên chậm.** Postgres khởi tạo thư mục dữ liệu ở lần start đầu tiên, và api kết nối trước khi nó lắng nghe: `ECONNREFUSED db:5432` một lần, rồi ổn sau khi restart. Phát hiện nó trong `docker compose logs api` ngay sau một lần `up` mới; sửa bằng `condition: service_healthy`.",
            "**`docker compose down -v` thành thói quen.** `-v` xóa các named volume, kể cả `pgdata`. Hãy kiểm tra `docker volume ls` và chạy một `pg_dump` trước mọi lệnh có `-v`.",
            "**Đổi mật khẩu qua `POSTGRES_PASSWORD_FILE`.** Image postgres chỉ đọc nó khi thư mục dữ liệu trống. Với một volume đã có, file mới không thay đổi gì trong Postgres và api thất bại với `password authentication failed`. Hãy đổi mật khẩu bằng `ALTER ROLE` trước, rồi mới cập nhật file.",
        ]),

        challenge("chal_quiz_dkn_141"),
        p("Giờ hãy sửa file compose của lần deploy đầu tiên. Trình soạn thảo bắt đầu từ file đã sửa nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của lần deploy đầu tiên. Chạy code khởi động kết quả trong một trình mô phỏng Compose, chạy `down` và `up`, rồi liệt kê mọi port được publish."),
        challenge("chal_coding_dkn_142"),
    ],
});
