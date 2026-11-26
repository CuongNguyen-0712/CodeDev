// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Slowly changing dimension (loại 2)",
    description:
        "Bộ phận tài chính tính lại hoa hồng nhà hàng của tháng 9 bằng mức của tháng 10 vì dimension nhà hàng bị ghi đè mỗi đêm. Bạn sẽ học cách giữ lịch sử trong một dimension - các phiên bản có ngày hiệu lực, thuộc tính được theo dõi và không được theo dõi, snapshot idempotent và tra cứu theo thời điểm - rồi viết bước SCD loại 2 chạy hằng đêm.",

    scenario: {
        role: "Data engineer tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Hoa hồng của Rice Rocket là một tỷ lệ phần trăm trên mỗi đơn hàng, khác nhau theo từng nhà hàng. Ngày 1 tháng 10, 40 nhà hàng chuyển từ 15% lên 18%. Khi tài chính chạy lại báo cáo quyết toán tháng 9 trong tháng 10, nó tính các nhà hàng đó 18% cho cả tháng 9, và ba nhà hàng trong số đó nhận ra trước cả tài chính.",
    },

    content: [
        h2("Bối cảnh"),
        p("Job hằng đêm thay hàng của mỗi nhà hàng bằng các giá trị hiện tại của ứng dụng (loại 1):"),
        code("sql", `
UPDATE dim_restaurant
SET name = :name, district = :district, commission_pct = :commission_pct
WHERE restaurant_id = :restaurant_id;`, "pipelines/dim_restaurant.sql"),
        code("text", `
settlement 2026-09, Pho Ha Noi (101)
  run on 2026-09-30:  orders 4,812  gross 1,203,000,000  commission 15% = 180,450,000
  run on 2026-10-06:  orders 4,812  gross 1,203,000,000  commission 18% = 216,540,000`, "finance report"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Loại 1 ghi đè, loại 2 giữ lịch sử.** Một thuộc tính loại 1 (sửa lỗi gõ sai tên) được sửa ở mọi nơi. Một thuộc tính loại 2 (mức hoa hồng, quận) nhận một hàng mới, tức một phiên bản, mỗi lần nó thay đổi, nên một fact có thể được đọc với giá trị có hiệu lực vào ngày của nó.",
            "**Mỗi phiên bản có một khoảng hiệu lực.** `valid_from` (bao gồm) và `valid_to` (không bao gồm, `'9999-12-31'` cho phiên bản đang mở), cộng thêm `is_current` cho các truy vấn \"hôm nay\" nhanh. Khoảng nửa mở nghĩa là phiên bản kết thúc ngày 1 tháng 10 và phiên bản bắt đầu ngày 1 tháng 10 không bao giờ chồng lấn.",
            "**Mỗi phiên bản có surrogate key riêng.** `restaurant_sk` định danh một phiên bản; `restaurant_id` (key của ứng dụng) nhóm các phiên bản của một nhà hàng. Fact lưu `restaurant_sk` có hiệu lực vào ngày của đơn hàng, hoặc được tra cứu theo ngày lúc truy vấn.",
            "**Đóng bằng ngày hiệu lực, không phải ngày nạp.** Snapshot nói điều gì đúng vào một ngày nhất định; đóng một phiên bản bằng ngày hôm nay khi bạn nạp một snapshot cũ hơn (một backfill, một file đến muộn) làm các khoảng chồng lấn nhau.",
            "**Idempotent nhờ so sánh.** So sánh các thuộc tính được theo dõi vừa đến với phiên bản hiện tại; bằng nhau nghĩa là không có gì phải làm. Khi đó áp dụng lại một snapshot không tạo ra phiên bản trùng lặp nào.",
        ]),

        h2("Áp dụng vào dự án"),
        code("sql", `
CREATE TABLE dim_restaurant (
    restaurant_sk  INTEGER PRIMARY KEY,           -- one per version
    restaurant_id  INTEGER NOT NULL,              -- the app's id
    name           TEXT    NOT NULL,              -- type 1
    district       TEXT    NOT NULL,              -- type 2
    commission_pct NUMERIC NOT NULL,              -- type 2
    valid_from     DATE    NOT NULL,
    valid_to       DATE    NOT NULL DEFAULT '9999-12-31',
    is_current     BOOLEAN NOT NULL
);
CREATE INDEX ix_dim_restaurant_lookup ON dim_restaurant (restaurant_id, valid_from);`, "warehouse/dim_restaurant.sql"),
        code("python", `
def apply_snapshot(wh, snapshot_date, rows):
    with wh:
        for row in rows:
            cur = current_version(wh, row["restaurant_id"])
            if cur is None:
                insert_version(wh, row, valid_from=snapshot_date)
                continue
            if row["name"] != cur.name:                        # type 1: fix every version
                wh.execute("UPDATE dim_restaurant SET name = ? WHERE restaurant_id = ?",
                           (row["name"], row["restaurant_id"]))
            if (row["district"], row["commission_pct"]) != (cur.district, cur.commission_pct):
                wh.execute("UPDATE dim_restaurant SET valid_to = ?, is_current = 0 WHERE restaurant_sk = ?",
                           (snapshot_date, cur.restaurant_sk))
                insert_version(wh, row, valid_from=snapshot_date)

def restaurant_sk_at(wh, restaurant_id, day):
    return wh.execute("SELECT restaurant_sk FROM dim_restaurant "
                      "WHERE restaurant_id = ? AND valid_from <= ? AND ? < valid_to",
                      (restaurant_id, day, day)).fetchone()`, "pipelines/dim_restaurant_scd2.py"),
        callout("info", "Trong dbt",
            "Snapshot của dbt cài đặt cùng pattern này: một `snapshot` với `strategy: check` và `check_cols: ['district', 'commission_pct']` (hoặc `strategy: timestamp` trên một cột `updated_at`) thêm các cột `dbt_valid_from` và `dbt_valid_to`. Khi đó các thuộc tính loại 1 được join từ nguồn hiện tại thay vì từ snapshot."),

        h2("Kiểm chứng"),
        code("bash", `
sqlite3 warehouse.db "SELECT restaurant_sk, commission_pct, valid_from, valid_to, is_current
                      FROM dim_restaurant WHERE restaurant_id = 101 ORDER BY valid_from"
# 1|15|2026-08-01|2026-10-01|0
# 4|18|2026-10-01|9999-12-31|1
# No restaurant has two current versions, and no ranges overlap:
sqlite3 warehouse.db "SELECT restaurant_id FROM dim_restaurant GROUP BY 1 HAVING sum(is_current) <> 1"
sqlite3 warehouse.db "SELECT a.restaurant_id FROM dim_restaurant a JOIN dim_restaurant b
                      ON a.restaurant_id = b.restaurant_id AND a.restaurant_sk < b.restaurant_sk
                      AND a.valid_from < b.valid_to AND b.valid_from < a.valid_to"
# (no rows for either)`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Theo dõi mọi cột.** So sánh mọi thuộc tính biến một lần sửa lỗi gõ hay một số điện thoại mới thành một phiên bản mới, và dimension phình ra một cách vô nghĩa. Hãy quyết định theo từng cột, và viết quyết định đó cạnh định nghĩa bảng.",
            "**Join fact với `is_current = 1`.** Dễ và sai với lịch sử: mọi đơn hàng trong quá khứ nhận thuộc tính của hôm nay. Hãy dùng `restaurant_sk` lưu trên fact, hoặc một phép join theo khoảng ngày.",
            "**So sánh số float.** `15.0 != 15.000000001` sau một phép quy đổi tiền tệ tạo ra mỗi đêm một phiên bản. Hãy lưu các mức dưới dạng số fixed-point (`NUMERIC`, hoặc basis point dạng số nguyên) và so sánh chúng.",
        ]),

        p("Giờ hãy viết bước chạy hằng đêm. Trình soạn thảo bắt đầu từ `pipelines/dim_restaurant_scd2.py` nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình sai. Chạy code áp dụng một loạt snapshot, gồm cả một snapshot lặp lại và một lần sửa tên, rồi tính tiền các đơn hàng vào những ngày quanh mỗi lần thay đổi."),
        challenge("chal_coding_pdp_152"),
    ],
});
