// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Khử trùng lặp event stream",
    description:
        "Báo cáo doanh thu của Rice Rocket cao hơn thực tế 6%: điện thoại gửi lại những event mà nó tưởng đã mất, và điện thoại offline gửi event của hôm qua vào tối nay. Bạn sẽ học điều gì khiến hai hàng là cùng một event, cách giữ một bản sao bên trong một file và qua nhiều đêm, và cách đặt một event đến muộn vào đúng ngày kinh doanh mà nó xảy ra.",

    scenario: {
        role: "Data engineer tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Ứng dụng khách hàng và ứng dụng tài xế gửi các event đơn hàng tới một API ingestion, API này ghi mỗi đêm một file. Lần nạp hằng đêm append mọi hàng nó tìm thấy. Tài chính phát hiện tổng tiền đã thanh toán cao hơn 6% so với bản quyết toán của nhà cung cấp dịch vụ thanh toán, và khi team phát lại một đêm bị lỗi, lần nạp thất bại giữa chừng.",
    },

    content: [
        h2("Bối cảnh"),
        p("Hai truy vấn team đã chạy khi đi tìm 6% đó:"),
        code("sql", `
-- the same paid event, loaded twice
SELECT event_id, COUNT(*) AS copies, MIN(ingested_at), MAX(ingested_at)
FROM events WHERE event_type = 'order_paid'
GROUP BY event_id HAVING COUNT(*) > 1 LIMIT 3;
-- e-88412-paid | 2 | 2026-10-14T05:02:11Z | 2026-10-14T05:02:41Z
-- e-88907-paid | 3 | 2026-10-14T11:40:03Z | 2026-10-14T11:41:33Z
-- e-90021-paid | 2 | 2026-10-15T16:55:09Z | 2026-10-16T01:12:40Z

-- revenue grouped by the night the file was loaded
SELECT load_date, SUM(amount_vnd) FROM events WHERE event_type = 'order_paid' GROUP BY load_date;`, "warehouse"),
        bullets([
            "Một chiếc điện thoại không nhận được acknowledgement của API sẽ gửi lại event với cùng `event_id`, vài giây sau: hai hoặc ba bản sao trong một file.",
            "Một tài xế mất sóng gửi các event lúc 23:50 vào sáng hôm sau: bản sao rơi vào file của đêm kế tiếp, đôi khi sau khi bản sao đầu tiên đã được nạp.",
            "Doanh thu được nhóm theo đêm mà file được nạp, nên các event đến muộn chuyển doanh thu sang sai ngày.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**At-least-once là trường hợp bình thường.** Client di động, hàng đợi và webhook đều thử lại; một pipeline append bất cứ thứ gì nó nhận được sẽ đếm một số event hai lần. Bản sửa thuộc về bước nạp, không phải từng báo cáo.",
            "**Khử trùng lặp theo event id của producer.** Ứng dụng sinh `event_id` một lần và dùng lại nó ở mọi lần thử lại. Một business key như `(order_id, event_type)` không phải là danh tính: một đơn hàng có một event `item_added` cho mỗi tô, và hai tô giống hệt nhau là hai event. Một hash của payload thì hỏng ngay khi một bản sao mang `ingested_at` khác.",
            "**Bên trong một file: giữ một hàng cho mỗi id.** `ROW_NUMBER() OVER (PARTITION BY event_id ORDER BY ingested_at)` đánh số các bản sao; giữ số 1, bản sao đến trước tiên.",
            "**Qua nhiều đêm: để key từ chối bản sao.** Với `event_id` là primary key, `INSERT ... ON CONFLICT (event_id) DO NOTHING` bỏ qua một event đã được nạp ở một đêm trước, và phát lại cả một file không thay đổi gì. Một `INSERT` thường sẽ thất bại khi phát lại; `INSERT OR REPLACE` âm thầm đổi bản sao đầu tiên lấy một bản đến sau.",
            "**Thời điểm event xảy ra, không phải thời điểm nạp, quyết định ngày.** Nhóm theo thời điểm event xảy ra, đã đổi sang múi giờ kinh doanh (TP. Hồ Chí Minh là UTC+7 quanh năm), để 23:50 ngày 5 vẫn thuộc ngày 5 dù nó đến vào đêm nào.",
            "**Trí nhớ về các id đã thấy tốn dung lượng lưu trữ.** Giữ mọi id mãi mãi là cách đơn giản nhất ở khối lượng này; các stream rất lớn giữ một cửa sổ (ví dụ 7 ngày) và chấp nhận rằng một bản sao cũ hơn cửa sổ đó sẽ lọt qua, hoặc khử trùng lặp theo từng partition.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Lần nạp hằng đêm đưa file vào staging, giữ một bản sao cho mỗi event và chỉ insert các event mới, trong một transaction:"),
        code("python", `
Q_BATCH_UNIQUE = """
SELECT event_id, order_id, event_type, amount_vnd, event_time, ingested_at
FROM (
    SELECT s.*, ROW_NUMBER() OVER (PARTITION BY event_id ORDER BY ingested_at, rowid) AS copy
    FROM staging s
)
WHERE copy = 1
"""

Q_INSERT_NEW = """
INSERT INTO events (event_id, order_id, event_type, amount_vnd, event_time, ingested_at)
""" + Q_BATCH_UNIQUE + """
ON CONFLICT (event_id) DO NOTHING
"""


def load_night(db, rows):
    with db:                                   # one transaction: all of tonight's file or nothing
        db.execute("DELETE FROM staging")
        db.executemany("INSERT INTO staging VALUES (?, ?, ?, ?, ?, ?)", rows)
        db.execute(Q_INSERT_NEW)`, "pipelines/order_events.py"),
        p("Các báo cáo đọc ngày kinh doanh từ thời điểm event xảy ra:"),
        code("sql", `
SELECT date(event_time, '+7 hours') AS day, SUM(amount_vnd) AS revenue_vnd
FROM events
WHERE event_type = 'order_paid'
GROUP BY day
ORDER BY day;
-- PostgreSQL / warehouses: (event_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`, "reports/daily_revenue.sql"),
        callout("info", "Vì sao SQLite parse được câu INSERT này",
            "SQLite cần một mệnh đề WHERE trong phần SELECT của một `INSERT ... SELECT ... ON CONFLICT`, nếu không nó không phân biệt được mệnh đề upsert với một ràng buộc join. `WHERE copy = 1` của truy vấn khử trùng lặp đã cung cấp sẵn điều đó."),

        h2("Kiểm chứng"),
        code("bash", `
python -m pipelines.order_events --night 2026-11-05
python -m pipelines.order_events --night 2026-11-05     # replay: no error, no new rows
sqlite3 warehouse.db "SELECT COUNT(*), COUNT(DISTINCT event_id) FROM events"
# 48211|48211
sqlite3 warehouse.db "SELECT day, revenue_vnd FROM daily_revenue WHERE day >= '2026-11-04'"
# 2026-11-04|412650000
# 2026-11-05|398120000      (matches the provider's settlement report for the 5th)`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Khử trùng lặp theo một business key.** `(order_id, event_type)` lặng lẽ gộp mất các lần lặp hợp lệ (nhiều `item_added` cho một đơn hàng, nhiều lần thanh toán từng phần). Phát hiện nó bằng cách so sánh `COUNT(*)` với hệ thống nguồn cho một đơn hàng có món lặp lại.",
            "**Giữ bản sao cuối thay vì bản đầu.** `INSERT OR REPLACE` hoặc `ORDER BY ingested_at DESC` khiến thời điểm đến được lưu dịch chuyển mỗi lần điện thoại thử lại, làm hỏng các metric về độ trễ ingestion và về dữ liệu đến muộn. Hãy kiểm tra rằng `ingested_at` của một event đã biết không bao giờ thay đổi giữa các lần nạp.",
            "**Nhóm theo UTC hoặc theo ngày nạp.** Các đơn hàng thanh toán từ 00:00 đến 07:00 giờ địa phương rơi vào ngày UTC hôm trước, còn event đến muộn rơi vào đêm mà chúng đến. Hãy đối soát một ngày với bản quyết toán của nhà cung cấp dịch vụ thanh toán, vốn dùng ngày kinh doanh theo giờ địa phương.",
        ]),

        p("Giờ hãy viết bước nạp. Trình soạn thảo chứa module nhưng thiếu các mảnh chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của bước nạp cũ. Chạy code nạp vài đêm vào SQLite, gồm cả một lần phát lại và một chiếc điện thoại gửi muộn, rồi in số event theo từng loại, doanh thu theo từng ngày kinh doanh và bản sao nào của một event đã được giữ lại."),
        challenge("chal_coding_pdp_162"),
    ],
});
