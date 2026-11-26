// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Build trong vài giây: layer cache và .dockerignore",
    description:
        "Image api của Rice Rocket giờ đã nhỏ, nhưng mỗi lần build lại cài lại mọi dependency và gửi đi nửa gigabyte build context, nên một bản sửa một dòng mất sáu phút trên CI. Bạn sẽ học cách BuildKit quyết định một bước có được cache hay không, sắp xếp build stage theo tần suất thay đổi của input, viết một .dockerignore, và mang cache sang một CI runner khởi đầu trống trơn.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Mỗi pull request phải chờ khoảng sáu phút cho image api, kể cả khi chỉ sửa một lỗi chính tả trong README.md. Cả nhóm merge ít hơn để tránh phải chờ, và hotfix trong giờ cao điểm buổi trưa mất thời gian ngang với làm tính năng.",
    },

    content: [
        h2("Bối cảnh"),
        p("Dockerfile multi-stage từ bài 1 tạo ra một image tốt, nhưng build stage của nó bắt đầu như sau, và repository không có .dockerignore:"),
        code("dockerfile", `
FROM node:24-slim AS build
WORKDIR /app
COPY . .
RUN npm ci
RUN npm run build && npm prune --omit=dev`, "Dockerfile (build stage)"),
        p("Một lần build trên CI sau khi sửa một dòng trong `src/orders.ts` in ra như sau (đã rút gọn):"),
        code("text", `
#4 [internal] load build context
#4 transferring context: 468.20MB 23.6s done
#6 [build 3/5] COPY . .
#6 DONE 4.1s
#7 [build 4/5] RUN npm ci
#7 DONE 92.4s
#8 [build 5/5] RUN npm run build && npm prune --omit=dev
#8 DONE 19.0s`, "docker build --progress=plain"),
        p("Hai vấn đề riêng biệt: context mang theo `node_modules` và `.git` của máy host (468 MB gửi đi ở mỗi lần build), và `COPY . .` đặt mọi file trước `npm ci`, nên bất kỳ chỉnh sửa nào cũng cài lại mọi dependency."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Mỗi bước có một cache key.** Với `COPY` và `ADD`, đó là checksum của nội dung và quyền của các file được chép (thời điểm sửa đổi bị bỏ qua). Với `RUN`, đó là chuỗi lệnh: Docker không nhìn vào những gì lệnh tải về.",
            "**Lần miss đầu tiên build lại phần còn lại của stage.** Một layer nằm trên layer trước nó, nên một bước chỉ được dùng lại nếu mọi bước phía trên nó trong stage đều được dùng lại. Hãy sắp xếp các bước từ \"hiếm khi thay đổi\" đến \"thay đổi ở mọi commit\".",
            "**`npm ci` đọc hai file.** Nó cài đúng những gì `package-lock.json` ghi, thất bại nếu `package.json` và lock file không khớp, và bắt đầu từ một `node_modules` trống. Hãy chép hai file đó, chạy nó, rồi mới chép source.",
            "**Build context là những gì builder nhìn thấy.** `docker build .` gửi thư mục đi, trừ các đường dẫn khớp với `.dockerignore`. Một file bị ignore không thể được chép, không thể làm thay đổi cache key, và gửi đi không tốn gì.",
            "**Cache nằm trong builder.** BuildKit (builder mặc định từ Docker Engine 23) giữ các layer trên máy đã build chúng. Một CI runner mới tinh không có layer nào cho tới khi bạn nhập chúng vào bằng `--cache-from`.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Trước hết, giữ mọi thứ image không cần ra khỏi context. Thêm `.dockerignore` cạnh Dockerfile:"),
        code("text", `
# Built or installed inside the image, never copied from the host
node_modules
dist
# Not needed to build, and must never reach a layer
.git
.env
# Docs and build files: editing them should not rebuild anything
*.md
Dockerfile
.dockerignore`, ".dockerignore"),
        p("Sau đó sắp xếp lại build stage để bước cài đặt tốn kém chỉ phụ thuộc vào lock file. Runtime stage từ bài 1 không thay đổi:"),
        code("dockerfile", `
# 1. Build stage, ordered by how often the inputs change.
FROM node:24-slim AS build
WORKDIR /app
# Changes when a dependency changes; npm ci stays cached until then.
COPY package.json package-lock.json ./
RUN npm ci
# Changes rarely.
COPY tsconfig.json ./
# Changes on every commit, so it comes last.
COPY src ./src
RUN npm run build && npm prune --omit=dev

# 2. Runtime stage: unchanged from lesson 1.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]`, "Dockerfile"),
        p("Cuối cùng, đưa cho CI runner các layer của lần build trước. Push cache lên registry cạnh image và pull về ở lần chạy sau. Việc export cache cần một builder BuildKit với driver docker-container (driver docker mặc định không export được; `docker/setup-buildx-action` tạo sẵn một builder như vậy trên GitHub Actions):"),
        code("bash", `
docker buildx create --use --driver docker-container
docker buildx build \\
  --cache-from type=registry,ref=registry.example.com/rice-rocket/api:buildcache \\
  --cache-to type=registry,ref=registry.example.com/rice-rocket/api:buildcache,mode=max \\
  -t registry.example.com/rice-rocket/api:$GIT_SHA --push .`, "ci/build.sh"),
        callout("info", "Vì sao dùng mode=max",
            "Export cache mặc định (mode=min) chỉ chứa các layer của image cuối. npm ci chạy trong build stage, nên thiếu mode=max thì layer bạn muốn dùng lại nhất sẽ không được export. Trên GitHub Actions, type=gha làm cùng việc đó mà không cần registry."),

        h2("Kiểm chứng"),
        code("bash", `
docker build -t rice-rocket/api:dev .                       # first build: every step runs
echo "// lunch-rush fix" >> src/orders.ts
docker build --progress=plain -t rice-rocket/api:dev .      # rebuild after a source edit`, "terminal"),
        p("Kết quả mong đợi ở lần build thứ hai: context chỉ vài kilobyte, `CACHED` cho tới bước chép source, và chỉ bước biên dịch chạy:"),
        code("text", `
#4 transferring context: 318.52kB 0.0s done
#6 [build 3/7] COPY package.json package-lock.json ./
#6 CACHED
#7 [build 4/7] RUN npm ci
#7 CACHED
#8 [build 5/7] COPY tsconfig.json ./
#8 CACHED
#9 [build 6/7] COPY src ./src
#9 DONE 0.0s
#10 [build 7/7] RUN npm run build && npm prune --omit=dev
#10 DONE 15.2s`, "expected output (trimmed)"),
        p("Sau đó sửa `README.md` và build lại: mọi bước phải là `CACHED`. Đổi một phiên bản trong `package.json`, chạy `npm install` để cập nhật lock file, rồi build: `RUN npm ci` phải chạy lại."),

        h2("Lỗi thường gặp"),
        bullets([
            "**`COPY *.json ./` trước `npm ci`.** Trông gọn gàng, nhưng nó cũng chép cả `tsconfig.json`, nên đổi một tùy chọn của trình biên dịch sẽ cài lại mọi dependency. Phát hiện bằng cách sửa tsconfig.json và xem `RUN npm ci` có báo `CACHED` không.",
            "**`COPY package.json ./` rồi `RUN npm install`.** Lock file không nằm trong cache key, nên một bản cập nhật chỉ đổi lock file vẫn giữ layer cũ, và một lần build nguội lại phân giải phiên bản thay vì cài đúng các phiên bản đã khóa. Hãy chép cả hai file và dùng `npm ci`, lệnh này báo lỗi rõ ràng khi chúng không khớp.",
            "**`*.md` chỉ khớp ở thư mục gốc.** Pattern của `.dockerignore` neo vào thư mục gốc của context: `*.md` ignore README.md nhưng không ignore docs/setup.md. Hãy dùng `**/*.md` cho mọi cấp, và theo dõi kích thước `transferring context` trong log build sau khi sửa file.",
        ]),

        challenge("chal_quiz_dkn_121"),
        p("Giờ hãy sửa Dockerfile của api. Trình soạn thảo bắt đầu từ file hoàn chỉnh nhưng thiếu các bước của build stage, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình sai: hãy chọn những mảnh giữ cho `npm ci` được cache. Chạy code build lại kết quả bằng một trình mô phỏng layer cache sau các thay đổi mà từng bước kiểm tra mô tả, và báo những bước nào đã chạy lại."),
        challenge("chal_coding_dkn_122"),
    ],
});
