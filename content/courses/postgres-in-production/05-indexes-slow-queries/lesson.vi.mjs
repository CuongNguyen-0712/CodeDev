// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Chọn index từ slow query log",
    description:
        "Bảng orders của Rice Rocket có một index trên mọi cột: insert chậm đi và các truy vấn chậm vẫn chậm. Bạn sẽ học cách xếp hạng truy vấn bằng pg_stat_statements, đọc EXPLAIN (ANALYZE, BUFFERS), sắp thứ tự cột của một composite index, dùng partial index và covering index, và thay bảy index bằng bốn index mà các truy vấn cần.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Giờ cao điểm buổi trưa đẩy database PostgreSQL 17 được quản lý lên 90% CPU. Bản sửa của một đồng đội là một index trên từng cột trong bảy cột của orders. CPU không giảm, mỗi insert giờ cập nhật bảy index, và tablet của các nhà hàng vẫn phải chờ danh sách đơn hàng.",
    },

    content: [
        h2("Bối cảnh"),
        p("`pg_stat_statements` ghi lại mọi truy vấn đã chuẩn hóa cùng số lần gọi và thời gian của nó. Sắp theo tổng thời gian, ba truy vấn đứng đầu trong một giờ cao điểm buổi trưa:"),
        code("sql", `
SELECT left(query, 60) AS query, calls,
       round(mean_exec_time::numeric, 2) AS mean_ms,
       round(total_exec_time::numeric) AS total_ms
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 3;`, "psql"),
        code("text", `
 query                                                        | calls   | mean_ms | total_ms
--------------------------------------------------------------+---------+---------+----------
 SELECT id, status, created_at FROM orders WHERE restaurant_i | 2104311 |    0.41 |   862768
 SELECT id, total_vnd, created_at FROM orders WHERE customer_ |  611204 |    0.96 |   586756
 SELECT id, status FROM orders WHERE public_code = $1         |  402118 |    0.37 |   148784`, "output"),
        bullets([
            "Truy vấn của nhà hàng (đơn hàng đang hoạt động, mới nhất trước, `LIMIT 20`) chạy hai triệu lần mỗi bữa trưa.",
            "Truy vấn lịch sử khách hàng lọc theo một khách hàng và một khoảng ngày.",
            "`orders` có `orders_restaurant_id_idx`, `orders_customer_id_idx`, `orders_courier_id_idx`, `orders_status_idx`, `orders_created_at_idx`, `orders_total_vnd_idx` và `orders_public_code_idx`.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Xếp hạng theo tổng thời gian.** `total_exec_time` = `calls` x `mean_exec_time` là nơi server tiêu thời gian của nó. Một truy vấn nhanh chạy liên tục có thể tốn hơn một báo cáo chậm.",
            "**Đọc plan, đừng đọc truy vấn.** `EXPLAIN (ANALYZE, BUFFERS)` chạy truy vấn và hiển thị từng bước: `Seq Scan` đọc cả bảng, `Index Scan` đi theo một index và lấy các hàng, `Bitmap Heap Scan` gom các kết quả khớp trước rồi mới đọc các page. `Index Cond` là phần index đã thu hẹp; `Filter` kèm `Rows Removed by Filter` là phần đã đọc rồi bỏ đi; `Buffers` đếm số page 8 kB đã chạm tới.",
            "**Thứ tự cột của composite index: so sánh bằng trước, rồi tới cột khoảng giá trị hoặc cột ORDER BY.** `(customer_id, created_at)` nhảy tới một khách hàng và đi qua một khoảng ngày theo thứ tự. `(created_at, customer_id)` đi qua cả khoảng ngày và lọc khách hàng. Một index cũng phục vụ `ORDER BY ... LIMIT` khi các cột của nó sau các cột so sánh bằng khớp với ORDER BY, nên không cần sort và lượt quét dừng sau 20 hàng.",
            "**Partial index cho một tập con nóng.** `CREATE INDEX ... WHERE status IN ('pending', 'cooking')` chỉ chứa các đơn hàng đang hoạt động, vài phần trăm của bảng. Planner chỉ dùng nó khi WHERE của truy vấn suy ra được đúng điều kiện đó.",
            "**Covering index.** `INCLUDE (status)` lưu thêm cột trong index để một `Index Only Scan` có thể bỏ qua bảng (khi visibility map cho phép). Hãy dùng nó cho truy vấn nóng nhất, không phải ở mọi nơi.",
            "**Mỗi index đều tốn thao tác ghi.** Mỗi INSERT, và mỗi UPDATE trên một cột có index, ghi vào mọi index của bảng; index còn tốn WAL, thời gian vacuum và bộ nhớ cache. `pg_stat_user_indexes.idx_scan` cho thấy index nào không bao giờ được dùng.",
            "**Trên production: `CREATE INDEX CONCURRENTLY`.** Một lệnh `CREATE INDEX` thường chặn thao tác ghi vào bảng cho tới khi nó xong; `CONCURRENTLY` thì không, mất nhiều thời gian hơn, không thể chạy bên trong một transaction và để lại một index INVALID nếu thất bại.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Kiểm tra xem các truy vấn thực sự dùng index nào trước khi drop bất cứ thứ gì:"),
        code("sql", `
SELECT indexrelname, idx_scan
FROM pg_stat_user_indexes WHERE relname = 'orders' ORDER BY idx_scan;
--  orders_total_vnd_idx      0
--  orders_status_idx         0
--  orders_created_at_idx    12
--  orders_restaurant_id_idx  3191022
--  orders_customer_id_idx    611290
--  orders_public_code_idx    402130
--  orders_courier_id_idx     981233`, "psql"),
        p("Migration dựng các index mới trước, rồi drop các index cũ; mỗi statement chạy riêng vì `CONCURRENTLY` từ chối một transaction block:"),
        code("sql", `
-- active orders of one restaurant, newest first (the tablet query)
CREATE INDEX CONCURRENTLY orders_active_by_restaurant
    ON orders (restaurant_id, created_at)
    WHERE status IN ('pending', 'cooking');

-- one customer's orders in a date range, newest first
CREATE INDEX CONCURRENTLY orders_by_customer_created ON orders (customer_id, created_at);

-- support's lookup; also enforces that a code is never reused
CREATE UNIQUE INDEX CONCURRENTLY orders_public_code_key ON orders (public_code);

DROP INDEX CONCURRENTLY orders_restaurant_id_idx;
DROP INDEX CONCURRENTLY orders_customer_id_idx;
DROP INDEX CONCURRENTLY orders_status_idx;
DROP INDEX CONCURRENTLY orders_created_at_idx;
DROP INDEX CONCURRENTLY orders_total_vnd_idx;
DROP INDEX CONCURRENTLY orders_public_code_idx;
-- orders_courier_id_idx stays: the courier app's query uses it`, "migrations/0042_orders_indexes.sql"),
        callout("info", "Trong thử thách: EXPLAIN QUERY PLAN của SQLite",
            "Thử thách chạy cùng các index đó trên SQLite. Plan của nó đọc khác nhưng trả lời cùng những câu hỏi: `SEARCH orders USING INDEX orders_by_customer_created (customer_id=? AND created_at>? AND created_at<?)` là `Index Cond` của PostgreSQL trên cả hai cột, `SCAN orders` là một `Seq Scan`, và `USE TEMP B-TREE FOR ORDER BY` là một node `Sort` riêng."),

        h2("Kiểm chứng"),
        code("sql", `
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, total_vnd, created_at FROM orders
WHERE customer_id = 42 AND created_at >= '2026-10-01' AND created_at < '2026-11-01'
ORDER BY created_at DESC;
--  Index Scan Backward using orders_by_customer_created on orders (actual time=0.02..0.09 rows=31 loops=1)
--    Index Cond: ((customer_id = 42) AND (created_at >= ...) AND (created_at < ...))
--    Buffers: shared hit=35
--  Execution Time: 0.12 ms

SELECT pg_stat_statements_reset();   -- then compare total_exec_time after the next lunch peak
SELECT indexrelname, idx_scan FROM pg_stat_user_indexes WHERE relname = 'orders';`, "psql"),
        p("Không có dòng `Filter`, không có node `Sort`, vài chục buffer thay vì hàng nghìn. Thời gian chính xác khác nhau trên mỗi máy; hình dạng của plan mới là thứ cần so sánh."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một partial index mà truy vấn không chứng minh được.** Trong mắt planner, `WHERE status <> 'delivered'` không bao phủ một truy vấn hỏi `status IN ('pending', 'cooking')`, nên index bị bỏ qua. Phát hiện nó trong EXPLAIN (index không bao giờ được nêu tên); hãy viết điều kiện của index đúng theo cách truy vấn viết.",
            "**Một lần dựng CONCURRENTLY bị gián đoạn.** Một `CREATE INDEX CONCURRENTLY` bị hủy hoặc thất bại để lại một index INVALID vẫn làm chậm thao tác ghi. Tìm nó bằng `SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;`, drop nó rồi dựng lại.",
            "**Drop một index mà một job hiếm khi chạy cần tới.** `idx_scan = 0` trong một tuần bỏ sót báo cáo cuối tháng. Kiểm tra giai đoạn thống kê (`pg_stat_database.stats_reset`) và các job được lên lịch trước khi drop.",
        ]),

        challenge("chal_quiz_pgp_151"),
        p("Giờ hãy viết migration. Trình soạn thảo chứa `migrations/0042_orders_indexes.py` với các mảnh SQL bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai: sai thứ tự cột, mỗi cột một index, một partial index mà truy vấn không dùng được. Chạy code dựng bảng orders trên SQLite với bảy index của nó, áp dụng các mảnh của bạn và in ra plan của từng truy vấn."),
        challenge("chal_coding_pgp_152"),
    ],
});
