// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Nginx làm reverse proxy: upstream, header, timeout",
    description:
        "Rice Rocket đặt nginx trước api và bốn thứ hỏng cùng lúc: mọi client đều là 172.18.0.5, /api/orders trả 404, redirect trỏ về http:// và việc xuất báo cáo chết sau 60 s. Bạn sẽ học cách nginx chọn một location, viết lại path trong proxy_pass, chuyển tiếp thông tin client và tính timeout, rồi sửa default.conf của site.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "nginx giờ terminate HTTPS trên VPS, phục vụ web app và proxy /api/ tới container api. Từ khi chuyển đổi, bộ rate limit đăng nhập chặn cả văn phòng (mọi client đều là 172.18.0.5), app nhận 404 ở /api/orders, link đặt lại mật khẩu bắt đầu bằng http://, và việc xuất báo cáo tháng thất bại với 504 sau đúng 60 giây.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là default.conf đã lên production. nginx nhận traffic và web app tải được, nhưng mọi lời gọi api đều sai một cách khó thấy:"),
        code("nginx", `
server {
    listen 80;
    listen 443 ssl;
    server_name ricerocket.vn;
    root /usr/share/nginx/html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://api:3000;
    }
}`, "nginx/conf.d/default.conf"),
        code("text", `
api  | GET /api/orders 404 ip=172.18.0.5 proto=http host=api:3000
api  | POST /login 302 Location: http://ricerocket.vn/account ip=172.18.0.5
nginx| upstream timed out (110: Connection timed out) while reading response header from upstream ... "GET /api/reports/monthly?month=2026-10"`, "docker compose logs"),
        p("api không có lỗi gì. Từ phía nó, mọi request đến từ IP container của nginx, qua http thường, tới host `api:3000`, với một prefix `/api` mà nó chưa bao giờ định nghĩa. Mỗi triệu chứng ứng với một quy tắc proxy."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Cách nginx chọn một location.** Khớp chính xác `=` thắng ngay. Nếu không, prefix khớp dài nhất được ghi nhớ; nếu nó được đánh dấu `^~` thì nó được dùng, ngược lại các location regex (`~`, `~*`) được thử theo thứ tự trong file và location khớp đầu tiên thắng, và chỉ khi không location nào khớp thì prefix dài nhất mới được dùng. Vì vậy `/api/reports/x` rơi vào `location /api/reports/`, không phải `location /api/`.",
            "**proxy_pass chỉ viết lại path nếu nó có phần URI.** `proxy_pass http://api:3000;` (không có gì sau port) chuyển nguyên URI của request: `/api/orders`. `proxy_pass http://api/;` thay phần khớp với location (`/api/`) bằng `/`: api nhận `/orders`, query string được giữ nguyên.",
            "**Một khối upstream đặt tên cho backend một lần.** `upstream api { server api:3000; }` cho phép mọi location viết `proxy_pass http://api/;`. Khi đã định nghĩa upstream, `proxy_pass http://api:3000/` là lỗi cấu hình: port thuộc về upstream.",
            "**api chỉ biết những gì nginx nói với nó.** Mặc định nginx gửi `Host: $proxy_host` (ở đây là `api` hoặc `api:3000`) và không gửi gì về client. `X-Real-IP $remote_addr`, `X-Forwarded-For $proxy_add_x_forwarded_for`, `X-Forwarded-Proto $scheme` và `Host $host` mang IP của client, scheme và tên host public.",
            "**proxy_set_header là được cả hoặc mất cả ở mỗi cấp.** Một location chỉ kế thừa các dòng `proxy_set_header` bên ngoài nếu nó không có dòng nào của riêng mình. Thêm một header trong một location sẽ âm thầm bỏ mọi header khác ở đó.",
            "**Timeout tính theo mỗi lần đọc, mặc định 60 s.** `proxy_read_timeout` là khoảng trống dài nhất giữa hai lần đọc từ api, không phải tổng thời gian response. Một báo cáo không gửi gì trong 4 phút cần một giá trị lớn hơn, và chỉ trong location riêng của nó.",
        ]),

        h2("Áp dụng vào dự án"),
        p("nginx chạy trong cùng Compose project với api, nên nó tới được api qua tên service. Cấu hình nằm cạnh file compose và được mount ở chế độ chỉ đọc:"),
        code("text", `
deploy/
  compose.yaml           -> services: nginx, api, db
  nginx/conf.d/default.conf
  nginx/certs/           (fullchain.pem, privkey.pem)
web/dist/                -> mounted at /usr/share/nginx/html`, "tree"),
        p("Viết lại default.conf: đặt tên api một lần, đặt các header chuyển tiếp ở cấp server để mọi location kế thừa chúng, bỏ prefix, và cho việc xuất báo cáo timeout riêng:"),
        code("nginx", `
upstream api {
    server api:3000;
}

server {
    listen 80;
    listen 443 ssl;
    server_name ricerocket.vn;
    ssl_certificate     /etc/nginx/certs/fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/privkey.pem;

    root /usr/share/nginx/html;

    # Server level: inherited by every location that sets no proxy_set_header itself.
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://api/;            # /api/orders -> /orders
    }

    location /api/reports/ {
        proxy_pass http://api/reports/;    # /api/reports/monthly -> /reports/monthly
        proxy_read_timeout 300s;           # exports take up to 4 minutes
    }
}`, "nginx/conf.d/default.conf"),
        p("Header mới chỉ là một nửa: api phải tin chúng. Trong một api Express, đó là `app.set(\"trust proxy\", 1)`, khiến `req.ip` là địa chỉ cuối cùng trong X-Forwarded-For và `req.protocol` theo X-Forwarded-Proto. Chỉ tin đúng một hop: nginx là proxy duy nhất, và mọi thứ phía trước trong header là do client viết."),
        callout("warning", "Đừng bao giờ publish port của api cạnh nginx",
            "Nếu compose.yaml vẫn map \"3000:3000\" cho api, bất kỳ ai cũng có thể bỏ qua nginx và gửi X-Forwarded-For của riêng họ. Hãy xóa mapping ports khỏi service api; nginx tới được nó qua network của Compose."),

        h2("Kiểm chứng"),
        code("bash", `
docker compose exec nginx nginx -t        # ... syntax is ok / test is successful
docker compose exec nginx nginx -s reload
curl -s https://ricerocket.vn/api/orders -o /dev/null -w "%{http_code}\\n"   # 200, not 404
docker compose logs --tail=3 api
# api | GET /orders 200 ip=203.0.113.7 proto=https host=ricerocket.vn
time curl -s -o /dev/null -w "%{http_code}\\n" "https://ricerocket.vn/api/reports/monthly?month=2026-10"
# 200 after about 4 minutes, no 504 at 60 s`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một `proxy_set_header` trong location làm mất bộ header được kế thừa.** Phát hiện bằng cách ghi log `X-Forwarded-Proto` trong api cho một request tới từng location; sửa bằng cách giữ mọi header ở cấp server hoặc lặp lại đủ cả bộ.",
            "**`location /api` thiếu dấu gạch chéo ở cuối.** Nó cũng khớp `/apiary`, và với `proxy_pass http://api/` thì path `/api/orders` trở thành `//orders`. Hãy giữ dấu gạch chéo ở cả hai bên, hoặc bỏ ở cả hai.",
            "**nginx phân giải `api` một lần, khi nó nạp cấu hình.** Sau khi container api được tạo lại với IP mới, nginx vẫn gửi tới IP cũ và trả 502 cho tới khi `nginx -s reload`. Vì lý do này, quy trình deploy ở bài 8 reload ở mỗi lần chuyển.",
        ]),

        challenge("chal_quiz_dkn_161"),
        p("Giờ hãy sửa file thật. Trình soạn thảo bắt đầu từ default.conf hoàn chỉnh nhưng thiếu các khối chính; điền mỗi dòng `[ ]` bằng cách bấm vào một mảnh, hoặc kéo nó thả vào dòng đó trên máy tính. Một số mảnh lặp lại các lỗi trong bài này. Chạy code kiểm tra từng request bằng một trình mô phỏng định tuyến: nginx gửi nó đi đâu, path và header mà api nhận được, và read timeout."),
        challenge("chal_coding_dkn_162"),
    ],
});
