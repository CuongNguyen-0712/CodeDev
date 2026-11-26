// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Một image, mọi môi trường: cấu hình từ env",
    description:
        "Một giá trị mặc định được nướng sẵn vào image api của Rice Rocket đã đẩy traffic staging vào database production, và một lỗi gõ trong PORT khiến api lắng nghe sai port mà không có lấy một lỗi nào. Bạn sẽ học cách build một image cho mọi môi trường, truyền cấu hình và secret lúc chạy, và khiến api từ chối khởi động khi môi trường của nó sai.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Hai sự cố trong một tuần. Một lần deploy staging ghi đơn hàng thử nghiệm vào database production, và một lần deploy production trông có vẻ khỏe mạnh trong khi Nginx trả về 502 suốt hai mươi phút giữa giờ cao điểm buổi trưa.",
    },

    content: [
        h2("Bối cảnh"),
        p("Sự cố thứ nhất: runtime stage của Dockerfile api có một giá trị mặc định \"tiện lợi\", và file compose staging thiếu `DATABASE_URL` sau một lần đổi tên. api khởi động không một lời phàn nàn và kết nối tới production:"),
        code("dockerfile", `
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
ENV DATABASE_URL=postgres://rice:Pr0d-pass@prod-db.internal:5432/rice_rocket`, "Dockerfile (runtime stage, before)"),
        p("Sự cố thứ hai: ai đó gõ `PORT=30OO` (chữ O) trong môi trường production. api đọc nó bằng `parseInt`, hàm này dừng ở ký tự không phải chữ số đầu tiên, và ghi log `listening on 30`. Nginx vẫn gọi port 3000 và nhận về connection refused."),
        p("Cả hai bug có cùng hình dạng: cấu hình sai, được chấp nhận trong im lặng. Cách sửa cũng giống nhau: image không mang giá trị riêng của môi trường nào, và api kiểm tra toàn bộ môi trường của nó trước khi mở port."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Build một lần, cấu hình lúc chạy.** Cùng một image đi từ CI sang staging rồi production; chỉ môi trường thay đổi. Mọi thứ khác nhau giữa chúng (database, secret, URL bên ngoài) đến từ bên ngoài image.",
            "**`ENV` và `ARG` được lưu trong image.** `docker image inspect` liệt kê mọi `ENV`, và `docker history` cho thấy các build argument mà các bước `RUN` dùng. Một giá trị đặt lúc chạy chỉ che giá trị đã nướng sẵn trong container đó.",
            "**Các nguồn lúc chạy.** `environment:` và `env_file:` của Compose, hoặc `docker run -e` và `--env-file`. Giá trị đặt ở đó thắng `ENV` của image. Trong file compose, `${DATABASE_URL:?message}` chặn `docker compose up` khi biến chưa đặt hoặc rỗng.",
            "**Mọi thứ trong môi trường đều là chuỗi.** Hãy parse và kiểm tra nó một lần, lúc khởi động, rồi thoát với mã khác 0 kèm danh sách mọi vấn đề. Một container từ chối khởi động hiện ra trong vài giây; một port hay database sai thì không.",
            "**Secret dưới dạng file.** Một Compose secret được mount thành file tại `/run/secrets/<name>`, không phải thành biến. Quy ước (image postgres chính thức dùng) là một biến thứ hai chứa đường dẫn: `JWT_SECRET_FILE=/run/secrets/jwt_secret`. Biến môi trường hiện ra trong `docker inspect` và được mọi tiến trình con kế thừa; file thì không.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Xóa giá trị mặc định khỏi runtime stage. Chỉ giữ những giá trị đúng ở mọi môi trường:"),
        code("dockerfile", `
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]`, "Dockerfile (runtime stage)"),
        p("Cấp cho mỗi môi trường giá trị của nó lúc chạy. File compose staging bắt buộc có database URL và mount khóa ký dưới dạng secret:"),
        code("yaml", `
services:
  api:
    image: registry.example.com/rice-rocket/api:1.4.0
    environment:
      PORT: "3000"
      LOG_LEVEL: info
      DATABASE_URL: \${DATABASE_URL:?set DATABASE_URL for staging}
      JWT_SECRET_FILE: /run/secrets/jwt_secret
    secrets:
      - jwt_secret

secrets:
  jwt_secret:
    file: ./secrets/jwt_secret.txt   # on the server only, never in git`, "compose.staging.yml"),
        p("Trong api, `src/config.ts` export `loadConfig(env, files)`, hàm bạn sẽ viết trong thử thách bên dưới. `src/server.ts` gọi nó trước mọi thứ khác và thoát khi nó throw:"),
        code("typescript", `
import { existsSync, readFileSync } from "node:fs";
import { loadConfig } from "./config.js";

// Read only the secret file the environment points to.
const secretPath = process.env.JWT_SECRET_FILE;
const files = secretPath && existsSync(secretPath) ? { [secretPath]: readFileSync(secretPath, "utf8") } : {};

let config;
try {
  config = loadConfig(process.env, files);
} catch (error) {
  console.error(\`config: \${(error as Error).message}\`);
  process.exit(1);
}
startServer(config);`, "src/server.ts"),
        callout("warning", "Giá trị đã lộ thì vẫn là đã lộ",
            "Xóa ENV DATABASE_URL khỏi Dockerfile chỉ sửa được image tiếp theo. Mọi image đã push vẫn mang mật khẩu production, nên hãy đổi mật khẩu và xóa các tag cũ khỏi registry."),

        h2("Kiểm chứng"),
        code("bash", `
docker build -t rice-rocket/api:dev .
docker image inspect --format '{{json .Config.Env}}' rice-rocket/api:dev | grep -c -E 'DATABASE_URL|JWT_SECRET'
# 0

docker compose -f compose.staging.yml run --rm -e PORT=80a api; echo "exit $?"
# config: PORT must be an integer from 1 to 65535, got "80a"
# exit 1

docker compose -f compose.staging.yml up -d
docker compose -f compose.staging.yml exec api ls /run/secrets      # jwt_secret
docker compose -f compose.staging.yml exec api printenv JWT_SECRET  # prints nothing`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Secret truyền dưới dạng build argument.** `ARG NPM_TOKEN` được một bước `RUN` dùng sẽ bị ghi vào lịch sử image. Kiểm tra bằng `docker history --no-trunc <image>`; với secret lúc build, hãy dùng `RUN --mount=type=secret`, cách này không bao giờ ghi chúng vào layer.",
            "**Giá trị mặc định chỉ đúng ở một nơi.** `process.env.DATABASE_URL ?? \"postgres://localhost/rice\"` biến một biến bị quên thành một kết nối sai. Chỉ đặt mặc định cho những giá trị đúng ở mọi nơi, và kiểm thử điều đó: `docker run --rm <image>` không có môi trường nào phải thoát với mã 1 và nêu tên DATABASE_URL.",
            "**Dấu xuống dòng ở cuối file secret.** `echo key > secrets/jwt_secret.txt` ghi `key` cộng một dấu xuống dòng, và api ký token bằng một khóa khác với service đọc cùng giá trị đó từ biến môi trường. Xem bằng `od -c secrets/jwt_secret.txt`, ghi bằng `printf '%s'`, và bỏ dấu xuống dòng ở cuối khi đọc.",
        ]),

        challenge("chal_quiz_dkn_131"),
        p("Giờ hãy ghép bộ nạp cấu hình của api. Trình soạn thảo bắt đầu từ `loadConfig` hoàn chỉnh nhưng thiếu các khối, mỗi chỗ được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình sai, theo kiểu `parseInt` hay một `throw` quá sớm, nên hãy đối chiếu từng mảnh với các quy tắc ở trên trước khi bấm Chạy code."),
        challenge("chal_coding_dkn_132"),
    ],
});
