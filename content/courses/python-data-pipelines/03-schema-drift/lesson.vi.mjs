// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Sai lệch schema: cột mới và cột bị đổi tên",
    description:
        "Một nhà cung cấp POS đã đổi tên và dời chỗ một cột trong file export thực đơn chỉ sau một đêm, và loader của Rice Rocket đưa giá vào cột tình trạng còn bán mà không có lấy một lỗi. Bạn sẽ học cách nạp file theo một contract về cột - khớp theo tên và alias, từ chối thứ bị thiếu, thêm thứ mới, cách ly các hàng xấu - rồi viết loader thực đơn.",

    scenario: {
        role: "Data engineer tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Các nhà hàng đối tác upload mỗi đêm một file export thực đơn từ hệ thống bán hàng (point-of-sale) của họ; warehouse dùng nó để phân tích thực đơn và kiểm tra giá. Một buổi sáng, mọi món của 340 nhà hàng hiện giá 0 hoặc 1 VND trên dashboard.",
    },

    content: [
        h2("Bối cảnh"),
        p("Ghi chú release của nhà cung cấp, được đọc quá muộn, và hai file đặt cạnh nhau:"),
        code("text", `
POS export v4.2: column "price" renamed to "unit_price"; new column "discount_vnd".

menu_2026-11-04.csv                                   menu_2026-11-05.csv
restaurant_id,item_code,item_name,price,available     restaurant_id,item_code,item_name,available,unit_price,discount_vnd
101,PHO-01,Pho bo tai,55000,true                      101,PHO-01,Pho bo tai,true,58000,5000`, "uploads"),
        p("Loader đọc cột theo vị trí, nên `available` đi vào `price_vnd` (thành 1) còn giá thật đi vào `available`:"),
        code("python", `
reader = csv.reader(f)
next(reader)                                       # skip the header
for row in reader:
    wh.execute("INSERT INTO stg_menu_items VALUES (?, ?, ?, ?, ?)", row[:5])   # position 3 = price`, "pipelines/load_menu.py"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Sai lệch schema là chuyện bình thường.** Những nguồn bạn không sở hữu sẽ thêm, đổi tên, đổi thứ tự và đổi kiểu cột. Loader quyết định chuyện gì xảy ra; âm thầm nạp bất cứ thứ gì rơi vào một vị trí là lựa chọn tệ nhất.",
            "**Viết contract ra.** Cho mỗi cột đích: kiểu của nó, nó có bắt buộc không, và các tên nguồn bạn chấp nhận cho nó (những alias bạn đã gặp, như `price` và `unit_price`). Khớp theo tên trong header, sau khi cắt khoảng trắng và chuyển về chữ thường.",
            "**Phân loại từng thay đổi.** Thiếu một cột bắt buộc là thay đổi phá vỡ: từ chối file và cảnh báo. Một cột mới là thay đổi bằng cách thêm vào: giữ nó lại (thêm một cột nullable, hoặc gác nó vào một cột JSON `extras`) và báo cáo để có người quyết định nó nghĩa là gì. Một cột bị đổi tên là một cột thiếu cộng một cột mới cho tới khi bạn thêm alias.",
            "**Hàng cũng có thể sai lệch.** Chuyển đổi từng giá trị theo contract; một hàng thất bại sẽ vào danh sách bị loại kèm số dòng và lý do. Hãy chọn một ngưỡng (ở đây là 5%): vượt ngưỡng đó thì nhiều khả năng cả file đã hỏng và không nên nạp chút nào.",
            "**Cùng ý tưởng đó ở nơi khác.** Model contract của dbt (`contract: { enforced: true }`), các tùy chọn schema evolution của BigQuery và Delta Lake, và các phép kiểm tra tương thích của Avro hay JSON Schema đều mã hóa quyết định này: thứ gì được phép thay đổi mà không cần con người nhìn vào.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
CONTRACT = {
    "restaurant_id": {"type": "int",  "required": True,  "aliases": []},
    "item_code":     {"type": "str",  "required": True,  "aliases": ["sku"]},
    "item_name":     {"type": "str",  "required": True,  "aliases": ["name"]},
    "price_vnd":     {"type": "int",  "required": True,  "aliases": ["price", "unit_price"]},
    "available":     {"type": "bool", "required": False, "aliases": []},
}

def resolve(header):
    names = {alias: col for col, spec in CONTRACT.items() for alias in [col, *spec["aliases"]]}
    return {i: names.get(h.strip().lower(), h.strip().lower()) for i, h in enumerate(header)}

def load_file(wh, header, rows):
    mapping = resolve(header)
    missing = [c for c, s in CONTRACT.items() if s["required"] and c not in mapping.values()]
    if missing:
        return {"status": "rejected", "reason": "missing required column: " + ", ".join(missing)}
    good, bad = split_rows(mapping, rows)            # convert by type, keep "line n: why"
    if rows and len(bad) / len(rows) > 0.05:
        return {"status": "rejected", "reason": f"{len(bad)} of {len(rows)} rows failed checks"}
    with wh:
        added = add_new_columns(wh, mapping)        # ALTER TABLE ... ADD COLUMN, nullable
        upsert(wh, good)                             # ON CONFLICT (restaurant_id, item_code)
    return {"status": "loaded", "loaded": len(good), "rejected_rows": bad, "new_columns": added}`, "pipelines/load_menu.py"),
        callout("info", "Cảnh báo dựa trên báo cáo, không chỉ khi thất bại",
            "Một file đã nạp có `new_columns: [\"discount_vnd\"]` là một lần thành công vẫn cần một người xem. Hãy gửi báo cáo nạp vào kênh data; một file bị từ chối thì gọi người trực."),

        h2("Kiểm chứng"),
        code("bash", `
python -m pipelines.load_menu uploads/menu_2026-11-05.csv
# {"status": "loaded", "loaded": 2911, "rejected_rows": [], "new_columns": ["discount_vnd"]}
sqlite3 warehouse.db "SELECT min(price_vnd), max(price_vnd) FROM stg_menu_items"
# 15000|420000        (no prices of 0 or 1)
python -m pipelines.load_menu uploads/menu_broken.csv
# {"status": "rejected", "reason": "missing required column: price_vnd"}`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`SELECT *` vào một bảng.** Nó buộc lần nạp vào thứ tự và số lượng cột; cột được thêm tiếp theo sẽ thất bại với lỗi sai số cột hoặc, tệ hơn, làm lệch chỗ các giá trị. Hãy nêu tên cột ở cả hai phía.",
            "**Alias đụng nhau.** Nếu một file trong tương lai có cả `price` lẫn `unit_price`, hai cột nguồn cùng ánh xạ tới `price_vnd` và cột sau cùng âm thầm thắng. Hãy từ chối file có hai cột phân giải về cùng một cột đích.",
            "**Kiểm tra kiểu quá dễ dãi.** Parse `\"45k\"` bằng một regex bỏ hết chữ cái sẽ nạp 45 VND. Hãy cho hàng đó thất bại và để danh sách bị loại hiện giá trị này.",
        ]),

        p("Giờ hãy viết loader thực đơn. Trình soạn thảo bắt đầu từ `pipelines/load_menu.py` nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại thói quen của loader đọc theo vị trí. Chạy code nạp một chuỗi file, gồm cả file export có cột bị đổi tên, dời chỗ và thêm mới, rồi in bảng sau mỗi file."),
        challenge("chal_coding_pdp_132"),
    ],
});
