// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Đóng gói API: Dockerfile multi-stage",
    description:
        "Image api của Rice Rocket nặng 1,5 GB, mang theo trình biên dịch TypeScript và source code, chạy dưới quyền root và bị kill ở mỗi lần deploy. Bạn sẽ học bốn điều một Dockerfile production phải làm đúng - stage, những gì vào image cuối, user và PID 1 - rồi viết lại Dockerfile của api thành một build multi-stage.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "api (Node 24, TypeScript biên dịch ra dist/) chuyển từ `npm start` trên laptop sang một VPS. Image đầu tiên chạy được, nhưng nó nặng 1,5 GB, mỗi lần pull trên VPS mất hai phút, một lần quét bảo mật liệt kê 900 package trong đó có cả trình biên dịch, và mỗi lần deploy phải chờ 10 giây trước khi Docker kill container cũ.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là Dockerfile được ship ngày đầu tiên. Dòng nào cũng hợp lệ, và container vẫn phục vụ traffic:"),
        code("dockerfile", `
FROM node:24
WORKDIR /app
COPY . .
RUN npm ci
RUN npm run build
EXPOSE 3000
CMD npm start`, "Dockerfile"),
        p("Bốn vấn đề ẩn trong đó: base `node:24` đầy đủ (cả một Debian kèm trình biên dịch), mọi devDependency và source TypeScript nằm trong image, user root, và một CMD không dừng gọn gàng. Bạn sửa cả bốn bằng một kỹ thuật và hai dòng."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Layer chỉ cộng thêm.** Mỗi `RUN`, `COPY` và `ADD` thêm một layer lên trên các layer trước. Xóa file ở một layer sau chỉ ẩn chúng đi, các byte vẫn được ship.",
            "**Chỉ stage cuối cùng là image.** Một Dockerfile có thể có nhiều dòng `FROM`. Các stage trước là vùng nháp; `COPY --from=<stage>` lấy ra từ đó những file bạn cần.",
            "**Build cần nhiều hơn run.** `npm run build` cần các devDependency (typescript). `node dist/server.js` chỉ cần `dist/`, `package.json` và `node_modules` production.",
            "**PID 1 nhận các signal.** `docker stop` gửi SIGTERM tới PID 1, rồi SIGKILL sau 10 giây. Với dạng shell `CMD npm start`, PID 1 là `/bin/sh`, vốn không chuyển tiếp signal. Dạng exec `CMD [\"node\", \"dist/server.js\"]` khiến node trở thành PID 1.",
            "**Các image node chính thức có sẵn user `node`.** `USER node` tốn một dòng và loại bỏ root khỏi container.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Repository api trông như sau. Build context là thư mục gốc của repository:"),
        code("text", `
api/
  Dockerfile
  package.json
  package-lock.json
  tsconfig.json
  src/server.ts        -> compiled to dist/server.js
  .env                 (local secrets, never in an image)
  .git/`, "tree"),
        p("Tách Dockerfile thành một build stage có mọi thứ, và một runtime stage chỉ nhận kết quả:"),
        code("dockerfile", `
# 1. Build stage: compiler and devDependencies live here only.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# 2. Runtime stage: a clean base plus three paths.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]`, "Dockerfile"),
        callout("warning", "Chỉ đặt NODE_ENV=production trong runtime stage",
            "npm ci bỏ qua devDependency khi NODE_ENV là production. Đặt nó trong build stage thì npm run build thất bại với \"tsc: not found\"."),

        h2("Kiểm chứng"),
        code("bash", `
docker build -t rice-rocket/api:dev .
docker image ls rice-rocket/api        # SIZE: about 250 MB instead of 1.5 GB
docker run --rm rice-rocket/api:dev whoami                          # node
docker run --rm rice-rocket/api:dev ls                              # dist  node_modules  package.json
docker run -d --name api rice-rocket/api:dev && time docker stop api  # well under 10 s`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`COPY --from=build /app ./` chép lại mọi thứ.** Bạn lại có source và `node_modules` dev. Hãy chép ba đường dẫn theo tên, rồi kiểm tra bằng `docker run --rm <image> ls`.",
            "**`npm prune` trước `npm run build`.** Trình biên dịch đã mất khi build cần đến nó. Hãy prune sau khi build, trong cùng stage.",
            "**Dạng exec với một tính năng của shell.** `CMD [\"node\", \"$ENTRY\"]` không mở rộng biến: không có shell nào cả. Hãy dùng một đường dẫn cố định, hoặc ENTRYPOINT với một script nhỏ kết thúc bằng `exec node ...`.",
        ]),

        challenge("chal_quiz_dkn_111"),
        p("Giờ hãy ghép Dockerfile của api. Trình soạn thảo bắt đầu từ file multi-stage hoàn chỉnh nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình sai, nên hãy chọn theo các quy tắc ở trên. Chạy code build kết quả bằng một trình mô phỏng và báo kết quả từng bước kiểm tra."),
        challenge("chal_coding_dkn_112"),
    ],
});
