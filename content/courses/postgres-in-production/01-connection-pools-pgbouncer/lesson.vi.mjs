// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Connection pool và các chế độ của PgBouncer",
    description:
        "Vào giờ cao điểm buổi trưa, autoscaler cấp cho Rice Rocket 12 pod api với 20 kết nối mỗi pod, và PostgreSQL trả lời `too many clients`. Bạn sẽ học một kết nối tốn gì của server, cách lập ngân sách kết nối theo mức tối đa của autoscaler, và các chế độ session, transaction và statement của PgBouncer giữ lại gì và làm hỏng gì, rồi viết công cụ lập kế hoạch mà team chạy trước khi scale.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Api chạy trên Kubernetes với một HPA từ 3 đến 12 pod, và mỗi pod mở một pool node-postgres tối đa 20 kết nối tới PostgreSQL 17 được quản lý (max_connections 100). Bữa trưa đông khách đầu tiên đã scale api lên 12 pod và đơn hàng bị lỗi suốt 20 phút.",
    },

    content: [
        h2("Bối cảnh"),
        p("Log của api lúc 11:52, khi HPA đang thêm những pod cuối cùng:"),
        code("text", `
error: sorry, too many clients already
    at Parser.parseErrorMessage (node_modules/pg-protocol/dist/parser.js)
code: '53300', severity: 'FATAL'

$ kubectl -n rice-rocket get hpa api
NAME   REFERENCE        TARGETS   MINPODS   MAXPODS   REPLICAS
api    Deployment/api   91%/70%   3         12        12`, "terminal"),
        p("Một bản sửa nhanh đặt PgBouncer ở phía trước với chế độ transaction. Lỗi biến mất, và một tuần sau báo cáo multi-tenant bắt đầu thỉnh thoảng đọc nhầm schema."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một kết nối PostgreSQL là một process của server.** Mỗi kết nối tốn bộ nhớ và công xếp lịch ngay cả khi idle, đó là lý do các gói được quản lý đặt trần cho `max_connections`. Trong số đó, `superuser_reserved_connections` (mặc định 3) được giữ cho superuser, và các job migration, exporter metric và session `psql` cũng chiếm phần của chúng.",
            "**Lập ngân sách theo mức tối đa của autoscaler.** Pool của mọi pod đều có thể đầy, nên trường hợp xấu nhất là `max_pods x pool_max`, không phải số pod bạn thường chạy. Con số đó phải vừa trong `max_connections - reserved - other clients`.",
            "**PgBouncer ghép nhiều client lên ít kết nối server.** Client kết nối tới PgBouncer (tối đa `max_client_conn`); PgBouncer giữ nhiều nhất `default_pool_size` kết nối server cho mỗi cặp database và user, và xếp phần còn lại vào hàng đợi. Hàng đợi thì chậm hơn chứ không hỏng.",
            "**`pool_mode` quyết định một client giữ một kết nối server bao lâu.** `session`: suốt cả kết nối của client (không tiết kiệm được gì với các pool sống lâu của ứng dụng). `transaction`: trong một transaction, lựa chọn thông thường. `statement`: trong một statement, nên các transaction nhiều statement bị từ chối.",
            "**Chế độ transaction làm hỏng trạng thái session.** Một lệnh `SET` thường, `LISTEN`/`NOTIFY`, advisory lock theo session (`pg_advisory_lock`), bảng tạm dùng qua nhiều transaction và cursor `WITH HOLD` sống trong một session của server mà transaction tiếp theo có thể không nhận được. `SET LOCAL` và `pg_advisory_xact_lock` sống bên trong transaction và vẫn hoạt động. Các phiên bản PgBouncer gần đây (1.21 trở lên) còn có thể theo dõi prepared statement ở mức giao thức khi `max_prepared_statements` lớn hơn 0.",
        ]),

        flow("pool", {
            alt: "Mười hai pod api với pool 20 kết nối đi thẳng tới PostgreSQL, vốn chỉ cho phép 90, và nó trả lời too many clients. Khi có PgBouncer ở giữa, 240 kết nối client dùng chung 40 kết nối server và phần còn lại xếp hàng.",
            caption: "PgBouncer biến 240 kết nối client thành 40 kết nối server; phần còn lại chờ trong hàng đợi.",
            text: {
                "title": "Pod, pool và PgBouncer",
                "nodes.pods": "pod api",
                "steps.0.caption": "HPA mở rộng api lên 12 pod, và mỗi pod mở một pool tối đa 20 kết nối: 12 x 20 = 240 trong trường hợp xấu nhất.",
                "steps.1.caption": "PostgreSQL có max_connections 100: sau 3 kết nối dành riêng và 7 client khác, còn 90 cho api.",
                "steps.1.effect": "90 khả dụng",
                "steps.2.caption": "Lúc cao điểm bữa trưa, các pod xin nhiều hơn 90 và PostgreSQL trả lời too many clients already.",
                "steps.3.caption": "Bản sửa nhanh: PgBouncer ở chế độ transaction. Các pod kết nối tới nó thay vì tới database.",
                "steps.4.caption": "PgBouncer nhận mọi kết nối của client, tối đa max_client_conn 400.",
                "steps.4.effect": "tối đa 240 client",
                "steps.5.caption": "Nó chỉ giữ default_pool_size 40 kết nối server và cho một client mượn một kết nối trong một transaction. Phần còn lại xếp hàng: chậm hơn, không hỏng.",
                "steps.5.effect": "40 kết nối server",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Lập ngân sách trước: 100 - 3 dành riêng - 7 client khác = 90 kết nối server. Với PgBouncer ở chế độ transaction, server chỉ thấy các transaction đang chạy lúc cao điểm (khoảng 6 mỗi pod, 72 ở 12 pod), đặt trần ở 40:"),
        code("ini", `
[databases]
rocket = host=db.internal.ricerocket.vn port=5432 dbname=rocket

[pgbouncer]
listen_addr = 0.0.0.0
listen_port = 6432
auth_type = scram-sha-256
auth_file = /etc/pgbouncer/userlist.txt
pool_mode = transaction
default_pool_size = 40        ; server connections per database/user pair
max_client_conn = 400         ; 12 pods x 20 = 240 with room for jobs
max_prepared_statements = 200 ; protocol-level prepared statements in transaction mode
server_idle_timeout = 600`, "pgbouncer.ini"),
        p("Api trỏ tới PgBouncer thay vì database, và báo cáo giữ schema của nó bên trong transaction của chính nó:"),
        code("sql", `
BEGIN;
SET LOCAL search_path TO tenant_42, public;   -- ends with this transaction
SELECT count(*) FROM orders WHERE created_at >= now() - interval '1 day';
COMMIT;`, "reports/tenant-orders.sql"),
        callout("info", "Vì sao không chỉ tăng max_connections",
            "Mỗi kết nối server thêm vào tốn bộ nhớ trên máy chủ database, và phần lớn trong 240 kết nối sẽ nằm idle trong pool của các pod. Một pool ở phía trước biến nhiều kết nối client idle thành vài kết nối server bận rộn."),

        h2("Kiểm chứng"),
        code("bash", `
psql "host=db.internal.ricerocket.vn dbname=rocket user=admin" -c "
  SELECT usename, application_name, count(*)
  FROM pg_stat_activity WHERE backend_type = 'client backend'
  GROUP BY 1, 2 ORDER BY 3 DESC;"
#  usename   | application_name | count
#  pgbouncer | rocket-api       |    40      <- capped by default_pool_size
#  metrics   | postgres_exporter|     2
psql "host=pgbouncer.rice-rocket port=6432 dbname=pgbouncer user=admin" -c "SHOW POOLS;"
#  cl_active | cl_waiting | sv_active | sv_idle | maxwait | pool_mode
#        40  |         12 |        40 |       0 |       0 | transaction`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Lập ngân sách theo số pod của hôm nay.** `maxReplicas` của HPA quyết định trường hợp xấu nhất; hãy tính lại ngân sách mỗi khi có người tăng nó. Phát hiện nó bằng `count(*)` từ `pg_stat_activity` trong một bài kiểm thử tải ở quy mô tối đa.",
            "**Trạng thái session phía sau pooling theo transaction.** Code chạy `SET`, `LISTEN` hoặc `pg_advisory_lock` bên ngoài transaction hoạt động trong các bài kiểm thử nối thẳng tới database và hỏng trên production phía sau PgBouncer. Hãy grep tìm chúng trước khi đổi chế độ, và chạy integration test qua PgBouncer.",
            "**Một pool lớn hơn mức server chịu được.** Ở chế độ session, PgBouncer cần một kết nối server cho mỗi client; một `default_pool_size` vượt ngân sách chỉ chuyển lỗi `too many clients` từ các pod sang PgBouncer.",
        ]),

        challenge("chal_quiz_pgp_111"),
        p("Giờ hãy viết công cụ lập kế hoạch. Trình soạn thảo bắt đầu từ `pool_planner.py` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại những sai lầm đầu tiên của team. Chạy code đưa vào sự cố ngừng dịch vụ, các cấu hình PgBouncer mà team đã thử, và hai kịch bản bạn chưa thấy."),
        challenge("chal_coding_pgp_112"),
    ],
});
