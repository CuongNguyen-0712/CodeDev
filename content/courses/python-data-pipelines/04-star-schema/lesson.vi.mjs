// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Star schema: fact và dimension",
    description:
        "Các bảng báo cáo đầu tiên của Rice Rocket chép lại schema của ứng dụng, và dashboard doanh thu hiện con số gấp ba lần thực tế với những nhà hàng có đơn lớn. Bạn sẽ học cách mô hình hóa cho câu hỏi thay vì cho transaction - grain, fact, dimension, surrogate key và số đo cộng được - rồi bố trí star schema cho đơn hàng.",

    scenario: {
        role: "Data engineer tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Bộ phận vận hành và tài chính truy vấn warehouse mỗi sáng: doanh thu theo nhà hàng và quận, số món bán ra, thời gian giao hàng. Các bảng đầu tiên phản chiếu schema chuẩn hóa của ứng dụng, câu hỏi nào cũng cần sáu phép join, và hai trong số những con số được dùng nhiều nhất hóa ra lại sai.",
    },

    content: [
        h2("Bối cảnh"),
        p("Hai con số trong cuộc họp thứ Hai không khớp với nguồn:"),
        code("text", `
dashboard                                  source (app database)
revenue, Pho Ha Noi, 2026-11-04  14,950,000    5,380,000
avg delivery time, week 45        33.9 min     29.1 min`, "reconciliation"),
        p("Cả hai đều đến từ những truy vấn đúng về mặt SQL, chạy trên một mô hình không nói rõ một hàng nghĩa là gì."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Khai báo grain (mức chi tiết của một hàng) trước.** Một câu: \"một hàng cho mỗi dòng đơn hàng\". Mọi cột fact phải đúng ở grain đó, và mọi truy vấn join các fact khác grain đều có nguy cơ đếm hàng hai lần (fan-out).",
            "**Fact chứa các số đo.** Những con số bạn cộng lại: `quantity`, `line_total_vnd`, `delivery_minutes`. Hãy ưu tiên số đo cộng được (additive measure: tổng và số đếm); tính trung bình và tỷ lệ lúc truy vấn dưới dạng `SUM(...) / SUM(...)`, không bao giờ bằng cách lấy trung bình của các trung bình.",
            "**Dimension chứa ngữ cảnh.** Ai, cái gì, ở đâu, khi nào: `dim_restaurant` (tên, quận, loại ẩm thực, hoa hồng), `dim_customer`, `dim_menu_item`, `dim_date` (ngày, tuần, tháng, cờ ngày lễ). Chúng rộng, phi chuẩn hóa và nhỏ so với fact.",
            "**Surrogate key nối chúng lại.** Fact trỏ tới dimension qua key của warehouse (`restaurant_sk`), không phải id của ứng dụng, nên một dimension có thể giữ lịch sử (bài tiếp theo) và ứng dụng có thể đánh số lại mà không làm hỏng báo cáo. `dim_date` dùng một key đọc được như `20261104`.",
            "**Degenerate dimension.** Một định danh không có thuộc tính riêng, như `order_id`, nằm lại trên hàng fact để nhóm và drill-down thay vì có một bảng riêng.",
        ]),

        h2("Áp dụng vào dự án"),
        code("sql", `
CREATE TABLE dim_date (
    date_key    INTEGER PRIMARY KEY,          -- 20261104
    day         DATE NOT NULL,
    iso_week    INTEGER NOT NULL,
    month       INTEGER NOT NULL,
    is_holiday  BOOLEAN NOT NULL
);

CREATE TABLE dim_restaurant (
    restaurant_sk   INTEGER PRIMARY KEY,      -- warehouse key
    restaurant_id   INTEGER NOT NULL,         -- the app's id
    name            TEXT NOT NULL,
    district        TEXT NOT NULL,
    cuisine         TEXT NOT NULL
);

-- grain: one row per order line
CREATE TABLE fact_order_items (
    date_key        INTEGER NOT NULL REFERENCES dim_date,
    restaurant_sk   INTEGER NOT NULL REFERENCES dim_restaurant,
    customer_sk     INTEGER NOT NULL,
    item_sk         INTEGER NOT NULL,
    order_id        BIGINT  NOT NULL,         -- degenerate dimension
    quantity        INTEGER NOT NULL,
    line_total_vnd  BIGINT  NOT NULL,
    discount_vnd    BIGINT  NOT NULL
);

-- grain: one row per delivered order
CREATE TABLE fact_deliveries (
    date_key          INTEGER NOT NULL REFERENCES dim_date,
    restaurant_sk     INTEGER NOT NULL REFERENCES dim_restaurant,
    order_id          BIGINT  NOT NULL,
    delivery_minutes  INTEGER NOT NULL
);`, "warehouse/star_orders.sql"),
        p("Cả hai con số của thứ Hai, khi hỏi đúng grain:"),
        code("sql", `
-- revenue per restaurant and day: sum lines, no join to another fact
SELECT r.name, SUM(f.line_total_vnd - f.discount_vnd) AS revenue
FROM fact_order_items f JOIN dim_restaurant r USING (restaurant_sk)
WHERE f.date_key = 20261104
GROUP BY r.name;

-- weekly average delivery time: a ratio of sums
SELECT SUM(delivery_minutes) * 1.0 / COUNT(*) AS avg_minutes
FROM fact_deliveries f JOIN dim_date d USING (date_key)
WHERE d.iso_week = 45;`, "warehouse/queries.sql"),
        callout("info", "Trong dbt",
            "Mỗi bảng trở thành một model (`models/marts/fact_order_items.sql`) được dựng từ các model staging, kèm các test mã hóa grain: `unique` trên `(order_id, item_sk)` và `relationships` từ mọi key tới dimension của nó."),

        h2("Kiểm chứng"),
        code("bash", `
sqlite3 warehouse.db "SELECT order_id, item_sk, count(*) FROM fact_order_items GROUP BY 1, 2 HAVING count(*) > 1"
# (no rows: the grain holds)
sqlite3 warehouse.db "SELECT SUM(line_total_vnd - discount_vnd) FROM fact_order_items f
                      JOIN dim_restaurant r USING (restaurant_sk) WHERE r.restaurant_id = 101 AND date_key = 20261104"
# 5380000   (matches the source)`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Fact khác grain trong cùng một bảng.** Đặt phí giao hàng của đơn lên mọi dòng sẽ lặp lại nó theo từng món. Hãy giữ các số đo ở mức đơn hàng trong một fact có grain đơn hàng, hoặc phân bổ chúng cho các dòng theo một quy tắc được nêu rõ.",
            "**Snowflake theo thói quen.** Tách `dim_restaurant` thành các bảng nhà hàng, quận và thành phố tiết kiệm rất ít dung lượng mà thêm join vào mọi truy vấn. Hãy giữ dimension ở dạng phi chuẩn hóa trừ khi có cái nào khổng lồ.",
            "**Thành viên chưa biết.** Một hàng fact có khách hàng chưa nằm trong `dim_customer` sẽ biến mất khỏi các inner join. Hãy thêm một hàng `-1 Unknown` vào mỗi dimension và trỏ các key đến muộn hoặc bị thiếu vào đó, rồi sửa chúng sau.",
        ]),

        challenge("chal_quiz_pdp_141"),
    ],
});
