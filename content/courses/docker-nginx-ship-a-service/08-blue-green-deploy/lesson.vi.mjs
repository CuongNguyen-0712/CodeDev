// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Deploy không downtime: blue-green phía sau Nginx",
    description:
        "Mỗi lần deploy của Rice Rocket đồng nghĩa với 20-40 giây lỗi 502, và một release hỏng mất 15 phút để rollback bằng tay. Bạn sẽ học cách chuyển blue-green trên một server: hai service api, một file upstream, một health gate, nginx -t trước mỗi lần reload, một bước drain trước khi màu cũ dừng, và rollback chỉ đơn giản là chuyển ngược lại. Sau đó viết kế hoạch deploy cùng các đường rollback của nó.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Deploy diễn ra vào giờ trưa vì đó là lúc các bản sửa sẵn sàng, cũng là lúc đơn hàng lên đỉnh. Mỗi lần deploy là `docker compose up -d api`; khách hàng thấy \"Đã có lỗi xảy ra\" trong nửa phút, và thứ Sáu tuần trước một release làm hỏng thanh toán vẫn chạy trên production suốt 15 phút trong khi cả nhóm build lại image trước đó.",
    },

    content: [
        h2("Tình huống"),
        p("Đây là toàn bộ quy trình deploy hiện nay, và những gì nginx ghi log trong lần deploy gần nhất:"),
        code("bash", `
docker compose pull api && docker compose up -d api`, "deploy.sh (before)"),
        code("text", `
12:04:10  api  | Recreating rice-rocket-api-1 ... (old container stopped)
12:04:11  nginx| connect() failed (111: Connection refused) while connecting to upstream ... 502
12:04:38  api  | listening on :3000 (migrations checked, pool ready)
12:04:39  nginx| 1,912 requests answered 502 in 28 s`, "logs"),
        p("Compose thay container tại chỗ: dừng cái cũ, khởi động cái mới. api cần khoảng 25 giây để sẵn sàng, và nginx không có nơi nào khác để gửi traffic. Rollback cũng gặp đúng vấn đề đó, cộng thêm việc phải tìm và pull image cũ trước."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Hai màu, một công tắc.** Chạy api thành hai service, `api-blue` và `api-green`. Chỉ một service được ghi tên trong upstream của nginx; service đó đang live. Một lần deploy khởi động image mới trên màu đang rảnh, cạnh màu đang live.",
            "**Chặn bằng health trước khi cho traffic vào.** `docker compose up -d --wait` chỉ trả về khi healthcheck của service (bài 5) báo healthy, và thất bại nếu không. Chưa có gì thay đổi với người dùng cho tới khi qua được gate này.",
            "**nginx phân giải tên khi nạp cấu hình.** Bản ứng viên phải đang chạy trước khi bạn viết và kiểm tra một upstream ghi tên nó, nếu không `nginx -t` thất bại với host not found.",
            "**Kiểm tra, rồi reload.** `nginx -t` nạp các file mới mà không đụng tới server đang chạy. `nginx -s reload` khởi động worker mới trên cấu hình mới và để các worker cũ hoàn thành những request đang xử lý trên cấu hình cũ. Nếu một lần reload không nạp được cấu hình, nginx giữ cấu hình cũ tiếp tục chạy.",
            "**Drain, rồi dừng.** Sau khi reload, các request đã ở trên màu cũ vẫn cần nó. Hãy chờ ít nhất bằng request chậm nhất (300 s cho việc xuất báo cáo, bài 6) trước khi dừng nó.",
            "**Rollback là chuyển ngược lại.** Cho tới khi màu cũ bị dừng, quay lại chỉ là: ghi upstream cũ, kiểm tra, reload, dừng bản ứng viên. Vài giây, không phải build lại.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Service api trở thành hai service với cùng cấu hình. Image của chúng nằm trong `.env`, file Compose đọc để thay thế biến, nên một lần `docker compose up -d` sau đó vẫn giữ mỗi màu trên image của nó:"),
        code("yaml", `
services:
  api-blue: &api
    image: \${API_BLUE_IMAGE}
    env_file: .env.api
    healthcheck:                       # the healthcheck from lesson 5
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
      interval: 5s
      timeout: 3s
      retries: 3
      start_period: 30s
    restart: unless-stopped
    depends_on:
      db: { condition: service_healthy }
  api-green:
    <<: *api
    image: \${API_GREEN_IMAGE}
  nginx:
    image: nginx:1.28-alpine
    ports: ["80:80", "443:443"]
    volumes:
      - ./nginx/conf.d:/etc/nginx/conf.d:ro     # the directory, not single files
      - ./nginx/certs:/etc/nginx/certs:ro
      - ./web/dist:/usr/share/nginx/html:ro`, "deploy/compose.yaml"),
        p("Upstream được chuyển ra khỏi default.conf vào file riêng, để quy trình deploy chỉ ghi lại một file nhỏ và không gì khác. `default.conf` giữ `proxy_pass http://api/;`:"),
        code("nginx", `
upstream api {
    server api-blue:3000;
}`, "deploy/nginx/conf.d/upstream.conf"),
        p("Script deploy chạy các gate theo thứ tự và có một lối thoát cho mỗi kiểu thất bại:"),
        code("bash", `
#!/bin/sh
# ./deploy.sh ricerocket/api:1.8.0
set -u
IMAGE="$1"
LIVE=$(grep -o 'api-[a-z]*' nginx/conf.d/upstream.conf | cut -d- -f2)
if [ "$LIVE" = blue ]; then NEXT=green; else NEXT=blue; fi
VAR="API_$(echo "$NEXT" | tr a-z A-Z)_IMAGE"

ngx() { docker compose exec -T nginx nginx "$@"; }
write_upstream() { printf 'upstream api {\\n    server api-%s:3000;\\n}\\n' "$1" > nginx/conf.d/upstream.conf; }
give_up() { echo "deploy failed: $1"; docker compose stop "api-$NEXT"; exit 1; }

sed -i "s|^$VAR=.*|$VAR=$IMAGE|" .env
docker compose up -d --no-deps --wait --wait-timeout 90 "api-$NEXT" || give_up "health gate"

write_upstream "$NEXT"
ngx -t           || { write_upstream "$LIVE"; give_up "nginx -t"; }
ngx -s reload    || { write_upstream "$LIVE"; give_up "reload"; }

if ! curl -fsS -o /dev/null "https://ricerocket.vn/api/restaurants?limit=1"; then
    write_upstream "$LIVE"; ngx -t && ngx -s reload
    give_up "smoke test"
fi

sleep 300                              # drain: the slowest request is a 4-minute export
docker compose stop "api-$LIVE"
echo "live: $NEXT ($IMAGE)"`, "deploy/deploy.sh"),
        callout("info", "Vì sao smoke test đi qua nginx",
            "Healthcheck chứng minh tiến trình có trả lời. Smoke test gửi một request thật qua các worker nginx mới tới màu mới, trong khi màu cũ vẫn đang chạy và chuyển ngược lại chỉ tốn một lần reload."),

        h2("Kiểm chứng"),
        code("bash", `
# terminal 1: hit the api 10 times a second, print anything that is not a 200
while true; do curl -s -o /dev/null -w "%{http_code}\\n" "https://ricerocket.vn/api/restaurants?limit=1"; sleep 0.1; done | grep -v "^200$"
# terminal 2
./deploy.sh ricerocket/api:1.8.0        # live: green (ricerocket/api:1.8.0)
cat nginx/conf.d/upstream.conf          # server api-green:3000;
docker compose ps -a api-blue api-green # api-green Up (healthy), api-blue Exited (0)
# terminal 1 stays silent across the switch
./deploy.sh ricerocket/api:1.7.2       # roll back = deploy the previous image to the idle colour`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Dừng màu cũ ngay sau khi reload.** Các request đang xử lý trên worker cũ vẫn đi tới nó và thất bại với 502. Phát hiện nó trong access log tại thời điểm dừng; hãy drain ít nhất bằng `proxy_read_timeout` dài nhất trước đã.",
            "**Mount `upstream.conf` dưới dạng một file đơn.** Một bind mount file bám theo inode ban đầu; các trình soạn thảo và `sed -i` thay thế file, nên nginx bên trong container vẫn đọc nội dung cũ. Hãy mount cả thư mục, và kiểm tra bằng `docker compose exec nginx cat /etc/nginx/conf.d/upstream.conf`.",
            "**Một migration chỉ màu mới hiểu được.** Blue và green dùng chung một Postgres, và blue phải tiếp tục hoạt động trong lúc chuyển và sau một lần rollback. Hãy thêm cột và bảng trước, xóa cái cũ ở một release sau; xóa hay đổi tên một cột trong cùng release sẽ làm hỏng rollback.",
        ]),

        challenge("chal_quiz_dkn_181"),
        p("Giờ hãy viết logic quyết định của quy trình deploy dưới dạng một hàm thuần: với màu đang live và kết quả của từng gate, trả về các bước theo thứ tự. Trình soạn thảo bắt đầu từ hàm với mọi gate bị thiếu; điền mỗi dòng `[ ]` bằng cách bấm vào một mảnh, hoặc kéo nó thả vào dòng đó trên máy tính. Hai trong số các mảnh làm sai rollback."),
        challenge("chal_coding_dkn_182"),
    ],
});
