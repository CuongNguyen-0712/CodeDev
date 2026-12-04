// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Phân trang bằng keyset cho bảng lớn",
    description:
        "Danh sách đơn hàng trong trang admin của Rice Rocket dùng OFFSET: các trang sâu mất vài giây, và đơn hàng mới khiến nhân viên thấy một số đơn hai lần và bỏ sót những đơn khác. Bạn sẽ học vì sao OFFSET đọc rồi bỏ đi các hàng, cách keyset pagination seek bằng một thứ tự duy nhất và một phép so sánh row-value, rồi dựng cursor và các truy vấn cho danh sách admin.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Quản lý nhà hàng lật từng trang đơn hàng của họ trong trang admin, mới nhất trước, 50 đơn mỗi trang. Một nhà hàng lớn có 400.000 đơn hàng. Trang 2.000 mất vài giây, và trong giờ trưa người quản lý thấy một đơn hàng trên hai trang liên tiếp trong khi một đơn khác không bao giờ xuất hiện.",
    },

    content: [
        h2("Bối cảnh"),
        code("sql", `
SELECT id, created_at, total_vnd FROM orders
WHERE restaurant_id = $1
ORDER BY created_at DESC
LIMIT 50 OFFSET $2;          -- $2 = (page - 1) * 50`, "api: GET /admin/orders?page=2000"),
        code("text", `
 Limit  (actual time=2210.4..2210.5 rows=50 loops=1)
   ->  Index Scan Backward using orders_restaurant_created on orders (actual rows=100000 loops=1)
         Index Cond: (restaurant_id = 17)
         Buffers: shared hit=41022 read=58321`, "EXPLAIN (ANALYZE, BUFFERS)"),
        bullets([
            "Để trả về các hàng từ 99.951 đến 100.000, database đọc 100.000 hàng đầu tiên rồi bỏ đi 99.950 hàng.",
            "Hai đơn hàng mới tới trong lúc người quản lý đọc trang 1: mọi hàng tụt xuống hai vị trí, nên hai đơn cuối của trang 1 xuất hiện lại ở đầu trang 2.",
            "Các đơn hàng được tạo trong cùng một giây không có thứ tự xác định giữa chúng, nên một lần chạy truy vấn có thể đặt một đơn ở trang 3 và lần chạy sau ở trang 4.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**OFFSET là công việc, không phải một cú nhảy.** `OFFSET n` vẫn sinh ra n hàng đầu tiên rồi loại bỏ chúng; chi phí tăng theo số thứ tự của trang.",
            "**Một thứ tự duy nhất, ổn định.** Riêng `created_at` thì không duy nhất. Hãy thêm primary key làm cột cuối: `ORDER BY created_at DESC, id DESC`. Giờ mỗi hàng có đúng một vị trí.",
            "**Seek thay vì bỏ qua.** Ghi nhớ hàng cuối của trang và lấy các hàng nằm hẳn sau nó: `WHERE (created_at, id) < ($last_created_at, $last_id)`. Một phép so sánh row-value so từng cột một, nên các giá trị `created_at` bằng nhau được phân định bằng `id`. Các hàng mới được insert phía trên cursor không bao giờ làm xê dịch trang tiếp theo.",
            "**Một index theo cùng thứ tự.** `(restaurant_id, created_at, id)` cho phép database nhảy tới nhà hàng, seek tới cursor và đọc 50 entry tiếp theo; PostgreSQL quét ngược nó cho thứ tự DESC. Mọi trang tốn như nhau.",
            "**Một cursor mờ.** Gửi cho trình duyệt `next=<base64 of {\"created_at\", \"id\"}>`, không phải giá trị cột thô hay một số trang. Client không thể tự tay dựng trang 2.000, và server có thể đổi nội dung cursor sau này. Hãy validate nó: cursor là dữ liệu do người dùng nhập.",
            "**Thứ bạn phải từ bỏ.** Không có \"nhảy tới trang 2.000\" và không có tổng số đếm với chi phí thấp. Danh sách admin cần nút tiếp và nút trước; với số đếm, hãy hiện một ước lượng hoặc một con số có mức trần.",
        ]),

        flow("pages", {
            alt: "Ba hàng đơn hàng. Bảng có o4 tới o1 và trang 1 đọc o4 và o3. Sau khi o5 và o6 tới, OFFSET 2 bỏ qua o6 và o5 rồi đọc lại o4 và o3, trong khi keyset seek sau o3 và đọc o2 và o1.",
            caption: "OFFSET đếm hàng từ trên xuống nên đơn mới làm lệch các trang của nó; keyset bắt đầu sau hàng cuối đã thấy.",
            text: {
                "title": "Phân trang OFFSET và keyset",
                "steps.0.caption": "Đơn mới nhất xếp trước, ở đây mỗi trang 2 đơn (bài học dùng 50). Bảng đang có o4, o3, o2 và o1.",
                "steps.1.caption": "Trang 1 trả về o4 và o3. Cho tới lúc này, cả hai cách phân trang đọc cùng các hàng.",
                "steps.1.beats.0.mark": "trang 1",
                "steps.1.beats.1.mark": "trang 1",
                "steps.2.caption": "Hai đơn mới tới: o5 và o6 nằm trên cùng và mọi hàng bị đẩy xuống hai vị trí (hàng OFFSET và keyset là cùng một bảng).",
                "steps.3.caption": "OFFSET 2 bỏ qua hai hàng đầu, o6 và o5, rồi trả về lại o4 và o3: hai đơn cuối của trang 1 hiện lần thứ hai.",
                "steps.3.beats.0.mark": "bị bỏ qua",
                "steps.3.beats.1.mark": "bị bỏ qua",
                "steps.3.beats.2.mark": "thấy hai lần",
                "steps.3.beats.3.mark": "thấy hai lần",
                "steps.4.caption": "Keyset seek từ hàng cuối của trang 1, o3: nó hỏi các hàng sau đó. Đơn mới phía trên cursor không đổi gì, và trang 2 là o2 và o1.",
                "steps.4.beats.1.mark": "trang kế",
                "steps.4.beats.2.mark": "trang kế",
            },
        }),

        h2("Áp dụng vào dự án"),
        code("sql", `
CREATE INDEX CONCURRENTLY orders_restaurant_created_id ON orders (restaurant_id, created_at, id);

-- first page
SELECT id, created_at, total_vnd FROM orders
WHERE restaurant_id = $1
ORDER BY created_at DESC, id DESC
LIMIT 50;

-- every next page: $2, $3 = created_at and id of the last row the client saw
SELECT id, created_at, total_vnd FROM orders
WHERE restaurant_id = $1
  AND (created_at, id) < ($2, $3)
ORDER BY created_at DESC, id DESC
LIMIT 50;`, "admin/orders.sql"),
        p("Api biến hàng cuối thành cursor `next` và ngược lại:"),
        code("python", `
def encode_cursor(row):
    data = json.dumps({"created_at": row["created_at"], "id": row["id"]}, separators=(",", ":"))
    return base64.urlsafe_b64encode(data.encode()).decode()


def decode_cursor(cursor):
    try:
        data = json.loads(base64.urlsafe_b64decode(cursor.encode()))
    except (binascii.Error, UnicodeDecodeError, ValueError):
        raise InvalidCursor("invalid cursor")          # -> HTTP 400
    if not isinstance(data, dict) or set(data) != {"created_at", "id"} \\
            or not isinstance(data["created_at"], str) or type(data["id"]) is not int:
        raise InvalidCursor("invalid cursor")
    return data`, "admin/order_pages.py"),
        callout("info", "Bộ lọc nằm trước phép seek",
            "Các bộ lọc như `status = 'cancelled'` hoặc một khoảng ngày đi vào WHERE cạnh `restaurant_id`, và cursor chỉ giữ sort key. Nếu một bộ lọc có tính chọn lọc cao và được dùng thường xuyên, hãy cho nó một index riêng cùng hình dạng: `(restaurant_id, status, created_at, id)`."),

        h2("Kiểm chứng"),
        code("sql", `
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, created_at, total_vnd FROM orders
WHERE restaurant_id = 17 AND (created_at, id) < ('2025-01-14 12:03:11+07', 812733)
ORDER BY created_at DESC, id DESC LIMIT 50;
--  Limit  (actual time=0.03..0.11 rows=50 loops=1)
--    ->  Index Scan Backward using orders_restaurant_created_id on orders (actual rows=50 loops=1)
--          Index Cond: ((restaurant_id = 17) AND (ROW(created_at, id) < ROW(...)))
--          Buffers: shared hit=54`, "psql"),
        p("Trang sâu đọc 50 entry của index, giống trang 1. Trong thử thách, cùng truy vấn đó chạy trên SQLite, với plan là `SEARCH orders USING INDEX orders_restaurant_created_id (restaurant_id=? AND (created_at,id)<(?,?))`."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Seek chỉ theo `created_at`.** `WHERE created_at < $2` bỏ qua mọi đơn hàng có cùng giây với hàng cuối nhưng chưa nằm trên trang. Phát hiện nó bằng một bài kiểm thử đặt ranh giới trang vào giữa một nhóm timestamp bằng nhau.",
            "**Một ORDER BY mà index không phục vụ được.** Trộn chiều sắp xếp (`created_at DESC, id ASC`) với một index một chiều buộc phải sort mọi hàng của nhà hàng ở mỗi trang. Hãy giữ các chiều giống nhau, hoặc dựng index với các chiều trộn đó.",
            "**Tin tưởng cursor.** Một cursor được decode mà không kiểm tra biến một giá trị bị sửa đổi thành một lỗi 500 hoặc một truy vấn kỳ lạ. Hãy validate hình dạng và kiểu của nó rồi trả về 400.",
        ]),

        p("Giờ hãy dựng phần phân trang. Trình soạn thảo chứa `admin/order_pages.py` với các mảnh chính bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code lật trang qua một nhà hàng trên SQLite trong khi đơn hàng mới tới giữa các trang, và báo cáo các id bị thấy hai lần, các id không bao giờ được hiện và plan của cả hai truy vấn."),
        challenge("chal_coding_pgp_162"),
    ],
});
