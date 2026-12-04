// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Lock chặn thao tác ghi: ALTER TABLE trong production",
    description:
        "Một migration chỉ cần 3 mili giây làm việc đã chặn mọi truy vấn trên bảng orders của Rice Rocket suốt hai phút, vì nó chờ lock của mình phía sau một báo cáo. Bạn sẽ học các mức lock mà DDL lấy, cách hàng đợi lock biến một statement đang chờ thành một sự cố ngừng dịch vụ, và dạng an toàn của các thay đổi phổ biến: lock_timeout, NOT VALID rồi VALIDATE, CREATE INDEX CONCURRENTLY và SET NOT NULL thông qua một ràng buộc CHECK.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Thứ Sáu lúc 11:40, ngay trước giờ cao điểm buổi trưa, một release thêm cột `tip_vnd` vào `orders`. Bản thân statement chỉ đụng metadata trên PostgreSQL 17, vậy mà trong hai phút không đơn hàng nào đặt, đọc hay cập nhật được.",
    },

    content: [
        h2("Bối cảnh"),
        p("Migration chỉ có một dòng. Báo cáo doanh thu hằng tuần, được nhóm tài chính khởi chạy một phút trước đó, vẫn đang đọc `orders`:"),
        code("sql", `
ALTER TABLE orders ADD COLUMN tip_vnd integer DEFAULT 0;`, "migrations/0051_orders_tip.sql"),
        code("text", `
  pid  | state  | wait_event_type | wait_event | duration | query
 50211 | active |                 |            | 00:02:04 | SELECT ... FROM orders JOIN ... -- weekly report
 50388 | active | Lock            | relation   | 00:01:58 | ALTER TABLE orders ADD COLUMN tip_vnd integer DEFAULT 0
 50401 | active | Lock            | relation   | 00:01:57 | SELECT * FROM orders WHERE id = $1
 50417 | active | Lock            | relation   | 00:01:57 | INSERT INTO orders (...) VALUES (...)
 ... 212 more rows waiting on relation orders`, "pg_stat_activity"),
        bullets([
            "Connection pool của api đầy các truy vấn đang chờ, và các health check bị timeout.",
            "Khi báo cáo chạy xong, `ALTER TABLE` chạy trong 3 ms và 214 truy vấn đang chờ đi qua cùng lúc.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Mọi statement đều lấy một table lock.** Một SELECT lấy ACCESS SHARE, thao tác ghi lấy ROW EXCLUSIVE, và phần lớn các dạng `ALTER TABLE` lấy ACCESS EXCLUSIVE, thứ xung đột với mọi thứ, kể cả thao tác đọc thường. Trang `ALTER TABLE` của tài liệu nêu lock của từng dạng.",
            "**Lock xếp hàng theo thứ tự.** Một yêu cầu chưa thể được cấp sẽ chờ, và các yêu cầu đến sau xung đột với nó sẽ chờ phía sau nó, dù chúng không xung đột với lock đang thực sự được giữ. Vì vậy một ACCESS EXCLUSIVE đang chờ chặn mọi truy vấn mới trên bảng.",
            "**`lock_timeout` biến chờ thành thất bại.** `SET lock_timeout = '3s'` khiến một statement bỏ cuộc khi nó không lấy được lock trong 3 giây (`canceling statement due to lock timeout`). Thử lại sau một lát: trường hợp xấu nhất giờ là 3 giây truy vấn xếp hàng, không phải độ dài của truy vấn chậm nhất.",
            "**Thay đổi chỉ đụng catalog thì ổn khi có timeout.** Từ PostgreSQL 11, `ADD COLUMN` không có default hoặc có default không volatile (một hằng số, `now()`) không đụng tới các hàng. Một default volatile (`clock_timestamp()`, `gen_random_uuid()`) ghi lại toàn bộ bảng dưới ACCESS EXCLUSIVE.",
            "**Tách việc kiểm tra khỏi lock gây chặn.** `ADD CONSTRAINT ... NOT VALID` chỉ ghi nhận ràng buộc (hàng mới được kiểm tra); sau đó `VALIDATE CONSTRAINT` quét các hàng hiện có dưới SHARE UPDATE EXCLUSIVE, thứ cho phép đọc và ghi tiếp tục. Từ PostgreSQL 12, `SET NOT NULL` bỏ qua lượt quét của nó khi một `CHECK (col IS NOT NULL)` đã validate chứng minh sẵn điều đó.",
            "**Index.** `CREATE INDEX` giữ một lock SHARE (thao tác ghi bị chặn) trong suốt quá trình dựng; `CREATE INDEX CONCURRENTLY` cho phép ghi tiếp tục, mất nhiều thời gian hơn, và không thể chạy bên trong một transaction block. Nếu thất bại, nó để lại một index INVALID cần drop rồi thử lại.",
            "**Ghi lại bảng và đổi tên.** Phần lớn các thay đổi `ALTER COLUMN ... TYPE` ghi lại toàn bộ bảng; một lệnh đổi tên làm hỏng code vẫn đang chạy. Cả hai đều đi qua expand và contract (bài 3).",
        ]),

        flow("queue", {
            alt: "Dòng thời gian tính bằng giây với ba làn. Báo cáo hằng tuần đọc orders từ giây 0 đến giây 125. ALTER TABLE xin lock lúc giây 6 và phải chờ, và 214 truy vấn xếp hàng phía sau cho tới khi báo cáo xong và mọi thứ chạy.",
            caption: "Một ALTER TABLE đang chờ đã chặn mọi truy vấn trên orders trong khoảng hai phút.",
            text: {
                "title": "ALTER TABLE chờ sau một báo cáo",
                "lanes.report": "báo cáo",
                "lanes.queries": "truy vấn",
                "events.3.label": "214 đi qua",
                "spans.0.label": "đang đọc orders",
                "spans.1.label": "chờ lock",
                "spans.2.label": "214 đang chờ",
                "steps.0.caption": "Báo cáo doanh thu hằng tuần đang đọc orders, nên nó giữ một ACCESS SHARE lock.",
                "steps.1.caption": "ALTER TABLE xin ACCESS EXCLUSIVE, xung đột với lệnh đọc của báo cáo. Nó phải chờ lock.",
                "steps.2.caption": "Mọi truy vấn đến sau trên orders đều chờ phía sau ALTER, kể cả SELECT thường. Connection pool của api đầy các truy vấn đang chờ và health check bị timeout.",
                "steps.3.caption": "Khi báo cáo chạy xong, ALTER chạy trong 3 ms và 214 truy vấn đang chờ đi qua cùng lúc. Khoảng hai phút gián đoạn cho 3 ms công việc.",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Runner migration đặt một lock timeout cho mọi migration và thử lại statement nào bị timeout; công việc chậm được đưa ra khỏi lock gây chặn:"),
        code("sql", `
SET lock_timeout = '3s';

-- catalog only: fine with the timeout
ALTER TABLE orders ADD COLUMN tip_vnd integer DEFAULT 0;

-- a foreign key in two steps: record now, check existing rows without blocking writes
ALTER TABLE orders ADD CONSTRAINT orders_courier_fk
  FOREIGN KEY (courier_id) REFERENCES couriers (id) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_courier_fk;

-- NOT NULL proved by a validated CHECK, so SET NOT NULL does not scan (PostgreSQL 12+)
ALTER TABLE orders ADD CONSTRAINT orders_restaurant_id_not_null
  CHECK (restaurant_id IS NOT NULL) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_restaurant_id_not_null;
ALTER TABLE orders ALTER COLUMN restaurant_id SET NOT NULL;
ALTER TABLE orders DROP CONSTRAINT orders_restaurant_id_not_null;`, "migrations/0052_orders_constraints.sql"),
        code("sql", `
-- its own migration file, run without a transaction (the runner's no-transaction flag)
CREATE INDEX CONCURRENTLY orders_courier_id_idx ON orders (courier_id);`, "migrations/0053_orders_courier_idx.sql"),
        callout("info", "Ai đang giữ lock mà bạn đang chờ",
            "`SELECT pid, pg_blocking_pids(pid), wait_event_type, query FROM pg_stat_activity WHERE wait_event_type = 'Lock';` liệt kê từng session đang chờ cùng các session đang chặn nó. Hãy chạy nó mỗi khi một migration có vẻ bị treo."),

        h2("Kiểm chứng"),
        code("bash", `
psql "$DATABASE_URL" -c "SHOW lock_timeout"            # in the migration session: 3s
psql "$DATABASE_URL" -c "SELECT conname, convalidated FROM pg_constraint WHERE conrelid = 'orders'::regclass"
#            conname            | convalidated
# ------------------------------+--------------
#  orders_courier_fk            | t
psql "$DATABASE_URL" -c "SELECT indexrelid::regclass, indisvalid FROM pg_index WHERE indrelid = 'orders'::regclass"
#  orders_courier_id_idx | t                             # f means the concurrent build failed: drop and retry`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một công cụ migration bọc mọi file trong một transaction.** Khi đó `CREATE INDEX CONCURRENTLY` thất bại với lỗi nói rằng nó không thể chạy bên trong một transaction block. Hãy đánh dấu migration đó là không dùng transaction; đừng bao giờ tự bọc nó.",
            "**Thử lại mà không có timeout.** Một vòng lặp thử lại không có `lock_timeout` vẫn bắt mọi người xếp hàng ngay ở lần thử đầu tiên. Kiểm tra log migration để tìm `canceling statement due to lock timeout`: dòng đó nghĩa là lớp bảo vệ đã hoạt động.",
            "**Quên bước thứ hai.** Một ràng buộc bị bỏ lại ở NOT VALID chỉ bảo vệ các hàng mới. Tìm những cái còn sót bằng `SELECT conname FROM pg_constraint WHERE NOT convalidated`.",
        ]),

        challenge("chal_quiz_pgp_141"),
        p("Giờ hãy sửa linter CI đã để lọt sự cố. Trình soạn thảo chứa linter với các khối quy tắc bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình là các quy tắc có bug của tháng trước. Chạy code lint các migration mẫu cho PostgreSQL 17 và 10 rồi so sánh từng phát hiện."),
        challenge("chal_coding_pgp_142"),
    ],
});
