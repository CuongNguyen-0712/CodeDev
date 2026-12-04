// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Statement timeout và idle transaction",
    description:
        "Một lần thanh toán lock một hàng đơn hàng, rồi chờ nhà cung cấp thanh toán ba phút trong khi mọi lần thanh toán khác cho đơn hàng đó xếp hàng phía sau; cùng ngày, một truy vấn analytics dài 40 phút chạy trên primary. Bạn sẽ học các timeout của PostgreSQL, cách đọc pg_stat_activity, và khác biệt giữa hủy một truy vấn và chấm dứt một session, rồi sửa watchdog cưỡng chế chúng.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Đơn hàng của một nhà hàng đông khách bị treo ba phút vào giờ ăn tối. Database không quá tải: một session giữ một row lock và không làm gì, và không thứ gì trong stack có giới hạn thời gian.",
    },

    content: [
        h2("Bối cảnh"),
        p("Handler thanh toán, đã rút gọn:"),
        code("ts", `
await db.query("BEGIN");
const order = await db.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
const payment = await paymentProvider.charge(order.rows[0]);   // hung for 3 minutes
await db.query("UPDATE orders SET status = 'paid', payment_id = $2 WHERE id = $1", [orderId, payment.id]);
await db.query("COMMIT");`, "api/src/checkout.ts"),
        p("Thứ database hiển thị trong lúc khách hàng chờ:"),
        code("text", `
rocket=# SELECT pid, usename, state, wait_event_type, now() - state_change AS in_state, left(query, 50)
         FROM pg_stat_activity WHERE backend_type = 'client backend' AND state <> 'idle';
  pid  |  usename  |        state        | wait_event_type | in_state |                 left
-------+-----------+---------------------+-----------------+----------+---------------------------------------
 31337 | api       | idle in transaction | Client          | 00:02:58 | SELECT * FROM orders WHERE id = $1 FOR
 31401 | api       | active              | Lock            | 00:02:50 | SELECT * FROM orders WHERE id = $1 FOR
 31402 | api       | active              | Lock            | 00:02:41 | SELECT * FROM orders WHERE id = $1 FOR
 31500 | analytics | active              |                 | 00:40:12 | SELECT date_trunc('hour', created_at),`, "terminal"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Đọc `state` trước.** `active` đang chạy một truy vấn; `idle` chờ truy vấn tiếp theo (bình thường với các kết nối trong pool); `idle in transaction` có một transaction đang mở và không chạy gì, vẫn giữ mọi lock nó đã lấy. `wait_event_type = Lock` nghĩa là đang chờ lock của người khác.",
            "**Ba đồng hồ.** `xact_start` là lúc transaction bắt đầu, `query_start` là lúc truy vấn hiện tại hoặc gần nhất bắt đầu, `state_change` là lúc trạng thái đổi lần cuối. Một session đã idle bao lâu là `now() - state_change`.",
            "**Mỗi kiểu lỗi một timeout.** `statement_timeout` hủy một statement chạy quá lâu; `lock_timeout` giới hạn thời gian chờ một lock; `idle_in_transaction_session_timeout` chấm dứt một session idle bên trong transaction; PostgreSQL 17 thêm `transaction_timeout` cho cả một transaction; `idle_session_timeout` kết thúc các session idle (hiếm khi cần phía sau một pool).",
            "**Đặt chúng đúng chỗ.** Theo role (`ALTER ROLE api SET statement_timeout = '5s'`) cho các giá trị mặc định, được áp dụng khi một session bắt đầu; theo transaction (`SET LOCAL statement_timeout = '10min'`) cho riêng báo cáo cần lâu hơn.",
            "**Hủy hay chấm dứt.** `pg_cancel_backend(pid)` dừng truy vấn đang chạy và giữ session; `pg_terminate_backend(pid)` kết thúc session và rollback transaction của nó. Một session idle trong transaction không chạy truy vấn nào, nên chỉ có chấm dứt nó mới nhả các lock của nó.",
            "**Không bao giờ chờ mạng bên trong transaction.** Gọi nhà cung cấp thanh toán trước (với một idempotency key), rồi mở một transaction ngắn để ghi lại kết quả.",
        ]),

        flow("idle", {
            alt: "Dòng thời gian tính bằng giây với ba làn. Session 31337 khóa một hàng order rồi nằm idle trong một transaction. Hai checkout khác xếp hàng phía sau lock của nó, ở giây 8 và giây 17. Ở giây 30, timeout idle-in-transaction terminate session và cả hai chạy tiếp.",
            caption: "Một session idle vẫn giữ lock của nó: chỉ timeout, bằng cách terminate nó, mới cho các session khác đi qua.",
            text: {
                "title": "Một transaction idle giữ lock",
                "events.3.label": "bị terminate",
                "events.4.label": "chạy tiếp",
                "events.5.label": "chạy tiếp",
                "spans.1.label": "chờ lock",
                "spans.2.label": "chờ lock",
                "steps.0.caption": "Một checkout khóa hàng order bằng SELECT ... FOR UPDATE, rồi chờ nhà cung cấp thanh toán. Session của nó ở trạng thái idle in transaction và vẫn giữ lock.",
                "steps.1.caption": "Các checkout khác của cùng đơn hàng xếp hàng phía sau: pid 31401 ở giây 8, pid 31402 ở giây 17. wait_event_type của chúng là Lock.",
                "steps.2.caption": "Với idle_in_transaction_session_timeout = '30s', database terminate session idle ở giây 30, rollback transaction của nó và giải phóng lock.",
                "steps.3.caption": "Các checkout đang chờ chạy tiếp. pg_cancel_backend sẽ không đổi được gì: session không chạy truy vấn nào, nên chỉ terminate mới giải phóng lock của nó.",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Luồng thanh toán không còn giữ lock trong lúc nói chuyện với nhà cung cấp, và bỏ cuộc nhanh trên một hàng đang bận:"),
        code("ts", `
const payment = await paymentProvider.charge({ orderId, idempotencyKey: \`order-\${orderId}\` });
await db.query("BEGIN");
await db.query("SET LOCAL lock_timeout = '2s'");
await db.query("UPDATE orders SET status = 'paid', payment_id = $2 WHERE id = $1 AND status = 'pending'", [orderId, payment.id]);
await db.query("COMMIT");`, "api/src/checkout.ts"),
        p("Và database cưỡng chế các giới hạn cho từng role, nên một bug trong một handler không thể giữ lock nhiều phút:"),
        code("sql", `
ALTER ROLE api       SET statement_timeout = '5s';
ALTER ROLE api       SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE api       SET lock_timeout = '3s';
ALTER ROLE analytics SET statement_timeout = '15min';   -- better: run it on a read replica`, "db/roles.sql"),
        callout("info", "Vì sao watchdog vẫn tồn tại",
            "Thiết lập của role chỉ tới một session khi nó kết nối, và pool giữ kết nối hàng giờ. Cho tới khi mọi kết nối đã được thay mới, và với những role chưa ai cấu hình, một watchdog nhỏ đọc `pg_stat_activity` bắt được những gì các thiết lập bỏ sót."),

        h2("Kiểm chứng"),
        code("bash", `
psql "host=pgbouncer.rice-rocket port=6432 dbname=rocket user=api" -c "SHOW idle_in_transaction_session_timeout;"
#  30s                          <- a fresh connection has the role settings
psql "host=db.internal.ricerocket.vn dbname=rocket user=api" <<'SQL'
BEGIN; SELECT 1;
\\! sleep 35
SELECT 2;
SQL
# FATAL:  terminating connection due to idle-in-transaction timeout   (the session sat idle in its transaction for 35s)
psql "host=db.internal.ricerocket.vn dbname=rocket user=api" -c "SELECT pg_sleep(10);"
# ERROR:  canceling statement due to statement timeout`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Trông chờ ALTER ROLE thay đổi các session đang sống.** Các kết nối trong pool giữ thiết lập cũ cho tới khi chúng kết nối lại. Kiểm tra bằng `SHOW statement_timeout` trên một kết nối mới, và thay mới pool (`RECONNECT` của PgBouncer, hoặc một lần rolling restart).",
            "**Một statement_timeout làm hỏng migration.** `CREATE INDEX` trên một bảng lớn chạy lâu hơn 5s và thất bại giữa chừng. Hãy cho role migration thiết lập riêng, hoặc `SET statement_timeout = 0` bên trong session của migration.",
            "**Hủy một session idle-in-transaction.** `pg_cancel_backend` trả về true và không thay đổi gì; lock vẫn còn. Theo dõi `state` sau lời gọi, và dùng `pg_terminate_backend` cho các session này.",
        ]),

        challenge("chal_quiz_pgp_121"),
        p("Giờ hãy sửa watchdog. Trình soạn thảo bắt đầu từ `watchdog.py` với các khối quyết định bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình là các phiên bản có bug của tuần trước. Chạy code đưa vào các snapshot của `pg_stat_activity`, gồm cả lần thanh toán bị kẹt và kết nối replication mà nó từng kill."),
        challenge("chal_coding_pgp_122"),
    ],
});
