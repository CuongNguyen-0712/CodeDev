// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "File tĩnh, cache và rate limit trong Nginx",
    description:
        "Web app của Rice Rocket hiện trang trắng sau mỗi lần deploy, deep link trả 404, và một đợt credential stuffing đã gửi 2.000 lần thử đăng nhập mỗi phút tới api. Bạn sẽ học try_files và SPA fallback, header cache cho bundle có hash và cho HTML shell, cái bẫy kế thừa của add_header, gzip_types, và limit_req với burst và nodelay, rồi sửa default.conf.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "nginx phục vụ bản build Vite của web app từ /usr/share/nginx/html và proxy /api/ tới api. Sau mỗi lần deploy, bộ phận hỗ trợ nhận ticket \"app chỉ là màn hình trắng\" cho tới khi người dùng xóa cache; các link chia sẻ trong chat như /orders/42 mở ra 404; và tối thứ Bảy, một botnet đã thử 2.000 mật khẩu mỗi phút vào /api/login, tất cả đều tới được api và database.",
    },

    content: [
        h2("Bối cảnh"),
        p("Phần tĩnh của default.conf được viết trong năm phút. Nó phục vụ file, và đó là việc duy nhất nó làm tốt:"),
        code("nginx", `
server {
    root /usr/share/nginx/html;
    gzip on;
    expires 1d;
    add_header X-Content-Type-Options nosniff;

    location / {
        try_files $uri =404;
    }

    location /api/ {
        proxy_pass http://api/;
    }
}`, "nginx/conf.d/default.conf"),
        p("Vite ghi ra `index.html` cùng các bundle có content hash trong tên, `assets/index-4f9a2c.js`. Một lần deploy thay các file có hash, nhưng `expires 1d` cho phép trình duyệt giữ index.html của hôm qua trong một ngày, và nó đòi `index-9d01ab.js`, file không còn tồn tại. `try_files $uri =404` không biết gì về các route phía client, và không có gì đứng giữa `/api/login` và một botnet."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**try_files kiểm tra file theo thứ tự, rồi fallback.** `try_files $uri $uri/ /index.html;` phục vụ file, nếu không thì index của thư mục, nếu không nữa thì thực hiện một **internal redirect** tới `/index.html`. Trình duyệt nhận 200 và giữ nguyên URL, nên router của app render `/orders/42`. Một tham số cuối `=404` thì trả 404 thay vào đó.",
            "**Cache những gì có hash, revalidate những gì không có.** Một file có hash không bao giờ đổi nội dung, nên `expires 1y;` (Cache-Control: max-age=31536000) là an toàn. `index.html` trỏ tới các hash hiện tại: `expires -1;` gửi Cache-Control: no-cache, nên trình duyệt revalidate ở mỗi lần tải (một 304 rẻ khi không có gì thay đổi).",
            "**expires và add_header chỉ tác động lên response thành công.** 200, 201, 204, 206, 301-304, 307 và 308 nhận được chúng; 404 hay 429 thì không, trừ khi add_header có tham số `always`.",
            "**add_header là được cả hoặc mất cả ở mỗi cấp.** Một location chỉ kế thừa các dòng `add_header` của server nếu nó không có dòng nào của riêng mình. `add_header Cache-Control ...` trong `/assets/` âm thầm bỏ `X-Content-Type-Options` của server ở đó. `expires` là một directive khác và không gây ra điều này.",
            "**gzip chỉ nén các type được liệt kê.** Riêng `gzip on;` chỉ nén text/html. Hãy thêm `gzip_types` cho CSS, JavaScript, JSON và SVG; bỏ qua PNG, JPEG và WOFF2, vốn đã được nén.",
            "**limit_req là một leaky bucket theo từng key.** `limit_req_zone $binary_remote_addr zone=login:10m rate=10r/m;` cho mỗi IP client 10 request mỗi phút (một request mỗi 6 s). `burst=5` cho phép 5 request thêm xếp hàng; `nodelay` phục vụ chúng ngay thay vì giãn cách. Mọi request vượt quá burst bị từ chối với `limit_req_status`, mặc định 503 trừ khi bạn đặt 429.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Bản build Vite được đưa vào container nginx ở chế độ chỉ đọc; tên file thay đổi ở mỗi release:"),
        code("text", `
/usr/share/nginx/html/
  index.html
  favicon.ico
  robots.txt
  assets/index-4f9a2c.js
  assets/index-b81e07.css
  assets/logo-9c1d2e.svg
  assets/hero-77aa01.png`, "web/dist (mounted)"),
        p("Cho mỗi loại file một location riêng, và đặt giới hạn đăng nhập lên đúng một endpoint:"),
        code("nginx", `
upstream api {
    server api:3000;
}

# http level: 10 login attempts a minute per client IP; 10 MB holds about 160,000 IPs.
limit_req_zone $binary_remote_addr zone=login:10m rate=10r/m;

server {
    listen 80;
    server_name ricerocket.vn;
    root /usr/share/nginx/html;

    gzip on;
    gzip_types text/css application/javascript text/javascript application/json image/svg+xml;
    add_header X-Content-Type-Options nosniff;
    # (proxy_set_header lines from the previous lesson stay here)

    location / {
        try_files $uri $uri/ /index.html;    # /orders/42 -> the app shell, URL unchanged
    }

    location = /index.html {
        expires -1;                          # Cache-Control: no-cache, nosniff still inherited
    }

    location /assets/ {
        try_files $uri =404;                 # a missing bundle is a 404, never HTML
        expires 1y;
    }

    location /api/ {
        proxy_pass http://api/;
    }

    location = /api/login {
        limit_req zone=login burst=5 nodelay;
        limit_req_status 429;
        proxy_pass http://api/login;
    }
}`, "nginx/conf.d/default.conf"),
        p("`/` và fallback đều kết thúc ở `location = /index.html`: file index và fallback của try_files đều là internal redirect, và mỗi internal redirect lại chọn location một lần nữa. Đó là lý do shell luôn nhận no-cache, dù nó được truy cập theo đường nào."),
        callout("info", "application/javascript hay text/javascript?",
            "Type mà nginx gán cho .js đến từ file mime.types đi kèm phiên bản của bạn. Liệt kê cả hai trong gzip_types không tốn gì; hãy kiểm tra kết quả bằng curl -sI và dòng Content-Type."),

        h2("Kiểm chứng"),
        code("bash", `
docker compose exec nginx nginx -t && docker compose exec nginx nginx -s reload
curl -sI https://ricerocket.vn/ | grep -i -E "^(HTTP|cache-control)"
# HTTP/1.1 200 OK / Cache-Control: no-cache
curl -s -D - -o /dev/null -H "Accept-Encoding: gzip" https://ricerocket.vn/assets/index-4f9a2c.js | grep -i -E "cache-control|content-encoding|nosniff"
# Cache-Control: max-age=31536000 / Content-Encoding: gzip / X-Content-Type-Options: nosniff
curl -s -o /dev/null -w "%{http_code}\\n" https://ricerocket.vn/orders/42             # 200
curl -s -o /dev/null -w "%{http_code}\\n" https://ricerocket.vn/assets/index-0ld000.js # 404
for i in $(seq 1 12); do curl -s -o /dev/null -w "%{http_code} " -X POST https://ricerocket.vn/api/login; done
# 401 401 401 401 401 401 429 429 429 429 429 429
# (the first 6 reach the api, which rejects the empty body; nginx answers the rest itself)`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một header cache trong location làm mất các header bảo mật.** Phát hiện bằng `curl -sI` trên một file của mỗi location; sửa bằng `expires` thay cho `add_header Cache-Control`, hoặc lặp lại các header trong location đó.",
            "**SPA fallback trong `/assets/`.** `try_files $uri /index.html` ở đó trả lời một bundle đã bị xóa bằng HTML và status 200; trình duyệt từ chối nó vì không phải JavaScript và trang vẫn trắng. Các path có hash phải trả 404.",
            "**Giới hạn theo IP phía sau một proxy khác.** `$binary_remote_addr` là địa chỉ đã kết nối tới nginx. Ở đây nginx là edge, nên đó là client. Đặt một CDN hay load balancer phía trước thì mọi người dùng chung vài IP: khi đó hãy đặt IP thật của client trước (`set_real_ip_from` và `real_ip_header`).",
        ]),

        challenge("chal_quiz_dkn_171"),
        p("Giờ hãy sửa file thật. Trình soạn thảo bắt đầu từ default.conf hoàn chỉnh nhưng thiếu các khối chính; điền mỗi dòng `[ ]` bằng cách bấm vào một mảnh, hoặc kéo nó thả vào dòng đó trên máy tính. Một số mảnh lặp lại các lỗi thường gặp ở trên. Chạy code trả lời từng request bằng một trình mô phỏng các quy tắc ở trên và báo status, file được phục vụ, loại Cache-Control, gzip, rate limit và nosniff."),
        challenge("chal_coding_dkn_172"),
    ],
});
