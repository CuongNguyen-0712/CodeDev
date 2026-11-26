// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Kiểm tra chất lượng dữ liệu dưới dạng code",
    description:
        "Một file export hỏng đã lọt tới dashboard tài chính của Rice Rocket: 30% đơn hàng đã giao có tổng tiền bằng 0, và một phép kiểm tra chỉ báo sau khi các hàng đã được publish (đưa ra bảng báo cáo). Bạn sẽ học những phép kiểm tra nào bắt được dữ liệu hỏng (key, giá trị, tham chiếu, khối lượng), cách mức độ nghiêm trọng quyết định thứ gì chặn một lần nạp, và cách write-audit-publish giữ một đêm xấu tránh xa các dashboard.",

    scenario: {
        role: "Data engineer tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "File export của hệ thống nhà hàng bị hỏng vào một đêm. Lần nạp chép nó vào bảng báo cáo, các dashboard hiện doanh thu giảm 30% lúc 08:00, và hai quản lý đã đẩy vấn đề lên trước khi có ai nhìn vào dữ liệu. Các test hiện có (not_null và unique trên các key) đều đạt.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
02:10  nightly_load: inserted 20,412 rows into orders (committed)
02:11  check delivered_total_positive: FAILED, 6,180 rows
02:11  check not_null(order_id): passed      check unique(order_id): passed
08:00  dashboard "Revenue by day": 2026-11-05  -30% vs last Thursday
08:40  finance escalates; data team starts looking at 09:15`, "pipeline log"),
        bullets([
            "Phép kiểm tra duy nhất thấy được vấn đề lại chạy sau commit, trên chính bảng mà các dashboard đọc.",
            "Các test về key đều đạt: một tổng tiền bằng 0 không phải là thiếu, cũng không phải là trùng lặp.",
            "Không có gì nói rõ một phép kiểm tra thất bại thì nên dừng lần nạp hay chỉ cảnh báo, nên lúc 02:11 chưa ai đưa ra quyết định đó.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một phép kiểm tra là một truy vấn đếm các hàng xấu.** 0 nghĩa là đạt. Viết phép kiểm tra bằng SQL (hoặc test của dbt, rule của Great Expectations / Soda) giữ chúng trong repository cạnh pipeline, được review và quản lý phiên bản như code.",
            "**Bốn nhóm bắt được phần lớn hỏng hóc.** Tính đầy đủ (các cột bắt buộc có mặt), tính duy nhất (không key nào lặp lại trong batch, và không key nào đã được publish), tính hợp lệ (giá trị nằm trong khoảng: một đơn hàng đã giao có tổng tiền dương; status thuộc một tập đã biết), và tham chiếu (mọi nhà hàng đều tồn tại trong `dim_restaurant`).",
            "**Khối lượng và phân phối bắt được thứ các rule theo hàng bỏ sót.** Một đêm chỉ có nửa số hàng thường lệ vẫn đạt mọi rule theo hàng. Hãy so sánh với một baseline vững, chẳng hạn trung vị của 7 ngày kinh doanh gần nhất, không phải với hôm qua: nếu không, một ngày khuyến mãi sẽ kích hoạt cảnh báo vào đêm kế tiếp.",
            "**Mức độ nghiêm trọng là một quyết định được đưa ra từ trước.** `error` chặn việc publish (dữ liệu sẽ sai); `warn` publish và cảnh báo (dữ liệu có lẽ đúng nhưng bất thường). Hãy quyết định cho từng phép kiểm tra, trước cái đêm nó báo.",
            "**Write, audit, publish.** Nạp vào staging (hoặc một partition chưa được đưa ra), chạy các phép kiểm tra ở đó, và chỉ publish một batch không có lỗi mức error. Vào một đêm thất bại, các dashboard giữ dữ liệu đúng của hôm qua, và cảnh báo giải thích vì sao thiếu hôm nay.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Phép kiểm tra là dữ liệu: một cái tên, một mức độ nghiêm trọng và một truy vấn. Lần nạp audit staging và publish trong một transaction:"),
        code("python", `
CHECKS = [
    {"name": "required-columns", "severity": "error", "sql": """
        SELECT COUNT(*) FROM staging_orders
        WHERE order_id IS NULL OR restaurant_id IS NULL OR placed_at IS NULL"""},
    {"name": "delivered-total", "severity": "error", "sql": """
        SELECT COUNT(*) FROM staging_orders
        WHERE status = 'delivered' AND (total_vnd IS NULL OR total_vnd <= 0)"""},
    # ... unique-order-id, known-restaurant, volume (warn)
]


def nightly_load(db, export_rows, batch_day):
    with db:
        db.execute("DELETE FROM staging_orders")
        db.executemany("INSERT INTO staging_orders VALUES (?, ?, ?, ?, ?)", export_rows)
    results = audit(db, batch_day)
    decision = decide(results)
    if decision["publish"]:
        with db:
            db.execute("INSERT INTO orders SELECT * FROM staging_orders")
    notify(decision)          # errors page the on-call engineer, warnings go to #data-alerts
    return decision`, "pipelines/order_checks.py"),
        p("Cùng các rule đó trong dbt, cho một warehouse chạy các model:"),
        code("yaml", `
models:
  - name: stg_orders
    columns:
      - name: order_id
        tests: [not_null, unique]
      - name: restaurant_id
        tests:
          - not_null
          - relationships: { to: ref('dim_restaurant'), field: restaurant_id }
      - name: total_vnd
        tests:
          - dbt_utils.expression_is_true:
              expression: "> 0"
              config: { where: "status = 'delivered'", severity: error }`, "models/staging/stg_orders.yml"),
        callout("info", "Cách ly hay chặn?",
            "Một số team publish các hàng tốt và chuyển các hàng thất bại sang một bảng cách ly. Cách đó ổn khi các hàng độc lập với nhau (event); với đơn hàng, publish 70% của một đêm làm mọi tổng theo ngày đều sai, nên chặn cả batch là mặc định an toàn hơn."),

        h2("Kiểm chứng"),
        code("bash", `
python -m pipelines.order_checks --day 2026-11-08 --export exports/orders-2026-11-08.csv
# required-columns   0
# unique-order-id    0
# delivered-total    6180   ERROR
# known-restaurant   0
# volume             0
# decision: NOT published (errors: delivered-total); dashboards keep 2026-11-07
sqlite3 warehouse.db "SELECT MAX(date(placed_at, '+7 hours')) FROM orders"
# 2026-11-07`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Chỉ kiểm tra trùng lặp trong batch.** Một file export gửi lại đơn hàng của hôm qua vẫn đạt `GROUP BY order_id HAVING COUNT(*) > 1` bên trong batch. Hãy tìm thêm từng order id trong bảng đã publish.",
            "**Cảnh báo mà lại chặn.** Nếu mọi lỗi đều dừng lần nạp, một đêm Chủ nhật yên ắng với khối lượng thấp sẽ để các dashboard trống vào thứ Hai. Hãy giữ các phép kiểm tra khối lượng và phân phối ở mức cảnh báo trừ khi mức sụt lớn tới nỗi dữ liệu chắc chắn sai.",
            "**Phép kiểm tra không ai sở hữu.** Một cảnh báo gửi tới một kênh không ai đọc lúc 02:11 thì cũng như không có phép kiểm tra. Hãy chuyển các lỗi mức error tới lịch trực, và review các cảnh báo hằng tuần để bỏ những cái gây nhiễu.",
        ]),

        challenge("chal_quiz_pdp_171"),
        p("Giờ hãy viết bước audit. Trình soạn thảo chứa module các phép kiểm tra nhưng thiếu các mảnh chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của pipeline cũ. Chạy code audit vài đêm trong SQLite (một đêm bình thường, file export hỏng, một đơn hàng bị gửi lại, một đêm thưa đơn, đêm sau một đợt khuyến mãi) rồi in từng phép kiểm tra, quyết định và số đơn hàng đã được publish."),
        challenge("chal_coding_pdp_172"),
    ],
});
