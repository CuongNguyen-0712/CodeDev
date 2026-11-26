// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Nạp dữ liệu idempotent: upsert và natural key",
    description:
        "Một lần thử lại của Airflow đã nạp hai lần khoản chi trả cho nhà hàng của một đêm, và bộ phận tài chính trả gấp đôi cho một nhà hàng. Bạn sẽ học điều gì khiến một lần nạp an toàn khi chạy lại - một natural key, một upsert chỉ chạm vào các cột nó sở hữu, một chốt chặn phiên bản và một transaction - rồi sửa loader chi trả.",

    scenario: {
        role: "Data engineer tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Mỗi đêm một job tính số tiền Rice Rocket nợ từng nhà hàng đối tác cho ngày hôm trước và nạp vào restaurant_payouts; bộ phận tài chính trả tiền dựa trên bảng đó và ghi paid_at khi lệnh chuyển khoản ngân hàng được gửi đi. Sau một lần timeout và một lần thử lại tự động, 412 nhà hàng có hai hàng cho cùng một ngày.",
    },

    content: [
        h2("Bối cảnh"),
        p("Loader và bảng mà nó ghi vào:"),
        code("python", `
SCHEMA = """
CREATE TABLE restaurant_payouts (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    restaurant_id INTEGER NOT NULL,
    business_date TEXT    NOT NULL,
    amount_vnd    INTEGER NOT NULL,
    orders        INTEGER NOT NULL,
    computed_at   TEXT    NOT NULL,
    paid_at       TEXT
)"""

def load(wh, rows):
    for row in rows:
        wh.execute("INSERT INTO restaurant_payouts (restaurant_id, business_date, amount_vnd, orders, computed_at) "
                   "VALUES (:restaurant_id, :business_date, :amount_vnd, :orders, :computed_at)", row)
        wh.commit()`, "pipelines/load_payouts.py"),
        bullets([
            "Lần thử đầu đã commit cả 412 hàng, rồi chạm `execution_timeout` 30 giây; Airflow thử lại và insert chúng thêm lần nữa.",
            "Bản sửa nhanh, `INSERT OR REPLACE`, chặn được các bản trùng lặp nhưng xóa sạch `paid_at` ở mỗi lần thử lại sau khi tài chính đã trả tiền, nên chính những nhà hàng đó lại hiện là chưa được trả.",
            "Khi tài chính phát lại một file cũ để so sánh số liệu, nó ghi đè một lần điều chỉnh được thực hiện sau đó trong chính buổi sáng hôm ấy.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Idempotent nghĩa là chạy lại được.** Chạy một lần nạp hai lần với cùng input để lại cùng một bảng. Orchestrator thử lại khi timeout, worker chết sau commit, con người chạy lại bằng tay: hãy giả định mọi task đều chạy nhiều hơn một lần.",
            "**Đặt key cho hàng theo ý nghĩa của nó.** Một surrogate `id` biến mọi lần insert thành một hàng mới. Natural key của một khoản chi trả là `(restaurant_id, business_date)`; hãy khai báo nó là primary key hoặc một ràng buộc unique để chính database từ chối bản sao thứ hai.",
            "**Chỉ upsert các cột bạn sở hữu.** `INSERT ... ON CONFLICT (key) DO UPDATE SET col = excluded.col` cập nhật tại chỗ hàng đang có (SQLite 3.24+, PostgreSQL 9.5+). `INSERT OR REPLACE` xóa hàng cũ trước, nên các cột do người khác ghi (`paid_at`) bị mất.",
            "**Chặn dữ liệu cũ.** Thêm `WHERE excluded.computed_at > restaurant_payouts.computed_at` vào `DO UPDATE`: khi đó một lần phát lại hay một lần thử lại muộn của một phép tính cũ hơn không thay đổi gì, và các lần nạp có thể tới theo bất kỳ thứ tự nào.",
            "**Một transaction cho mỗi lần nạp.** Commit mọi hàng cùng nhau (`with conn:` trong sqlite3 của Python, một transaction trong client warehouse của bạn). Một lỗi giữa chừng để lại bảng như cũ, và lần thử lại bắt đầu từ một trạng thái sạch. Với cả một partition, delete-and-insert bên trong một transaction là pattern idempotent còn lại.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
SCHEMA = """
CREATE TABLE restaurant_payouts (
    restaurant_id INTEGER NOT NULL,
    business_date TEXT    NOT NULL,
    amount_vnd    INTEGER NOT NULL,
    orders        INTEGER NOT NULL,
    computed_at   TEXT    NOT NULL,
    paid_at       TEXT,                       -- owned by finance, never written here
    PRIMARY KEY (restaurant_id, business_date)
)"""

UPSERT = """
INSERT INTO restaurant_payouts (restaurant_id, business_date, amount_vnd, orders, computed_at)
VALUES (:restaurant_id, :business_date, :amount_vnd, :orders, :computed_at)
ON CONFLICT (restaurant_id, business_date) DO UPDATE SET
    amount_vnd  = excluded.amount_vnd,
    orders      = excluded.orders,
    computed_at = excluded.computed_at
WHERE excluded.computed_at > restaurant_payouts.computed_at
"""

def load(wh, rows):
    with wh:                                    # one transaction: all rows or none
        wh.executemany(UPSERT, list(rows))`, "pipelines/load_payouts.py"),
        p("Chuyển bảng đang có sang natural key đòi hỏi phải dọn các bản trùng lặp trước: giữ phép tính mới nhất cho mỗi key, rồi thêm ràng buộc."),
        code("sql", `
DELETE FROM restaurant_payouts
WHERE id NOT IN (
    SELECT max(id) FROM restaurant_payouts GROUP BY restaurant_id, business_date
);
CREATE UNIQUE INDEX uq_payouts_restaurant_day ON restaurant_payouts (restaurant_id, business_date);`, "migrations/2026-11-06-payouts-key.sql"),
        callout("info", "Trong DAG",
            "Trong Airflow, hãy giữ `retries` và `execution_timeout` trên task: với một lần nạp idempotent, chúng là lưới an toàn thay vì nguồn sinh ra bản trùng lặp. Hãy truyền ngày kinh doanh (`{{ ds }}`) vào task thay vì tính \"hôm qua\" bên trong nó, để một lần thử lại hay một backfill nạp đúng cùng ngày đó."),

        h2("Kiểm chứng"),
        code("bash", `
python -m pipelines.load_payouts --date 2026-11-04
python -m pipelines.load_payouts --date 2026-11-04      # run it again on purpose
sqlite3 warehouse.db "SELECT restaurant_id, business_date, count(*) FROM restaurant_payouts
                      GROUP BY 1, 2 HAVING count(*) > 1"
# (no rows)
sqlite3 warehouse.db "SELECT count(*) FROM restaurant_payouts WHERE paid_at IS NOT NULL"
# same count as before the rerun`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Upsert trên một key không unique.** `ON CONFLICT (restaurant_id, business_date)` thất bại với một lỗi trong SQLite và PostgreSQL khi không có ràng buộc unique hay primary key nào phủ đúng các cột đó. Hãy thêm ràng buộc trong cùng migration đưa upsert vào, và kiểm tra định nghĩa bảng chứ không chỉ câu lệnh.",
            "**Chặn theo thời điểm nạp.** `WHERE now() > ...` luôn đúng; chốt chặn phải so sánh một giá trị đi cùng với dữ liệu (`computed_at`, một số phiên bản, `updated_at` của nguồn).",
            "**Commit theo từng hàng.** Một vòng lặp có `commit()` bên trong để lại nửa ngày đã nạp khi nó thất bại, và báo cáo tiếp theo hiện các tổng dở dang. Phát hiện nó bằng cách đếm theo từng ngày kinh doanh rồi so với nguồn.",
        ]),

        challenge("chal_quiz_pdp_121"),
        p("Giờ hãy sửa loader. Trình soạn thảo bắt đầu từ `pipelines/load_payouts.py` nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình là code của loader cũ. Chạy code phát lại một lần thử lại, một lần trả tiền của tài chính, một lần điều chỉnh rồi tới một lần phát lại file cũ, và một lần nạp thất bại giữa chừng."),
        challenge("chal_coding_pdp_122"),
    ],
});
