// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Fan-out giới hạn bằng semaphore",
    description:
        "Lượt làm mới menu buổi sáng của Rice Rocket đi từ hai phút chạy lần lượt từng cái sang một đợt 300 lời gọi đồng thời mà gateway của đối tác đáp lại bằng các 429, và một nhà hàng bị lỗi làm hỏng cả lô. Bạn sẽ học fan-out có giới hạn với `asyncio.Semaphore`, xử lý lỗi theo từng phần tử, và cách chọn giới hạn dựa trên sức chịu của phía bên kia.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Lúc 09:30, một worker làm mới menu của 300 nhà hàng đối tác trước giờ cao điểm buổi trưa. Gateway của đối tác cho phép mỗi client 20 kết nối mở; vượt quá số đó nó trả 429.",
    },

    content: [
        h2("Bối cảnh"),
        code("python", `
# v1: 300 x 0.4 s = two minutes, menus still updating at 09:32
for rid in restaurant_ids:
    menus[rid] = await partners.menu(rid)

# v2: everything at once
menus = await asyncio.gather(*(partners.menu(rid) for rid in restaurant_ids))`, "app/menu_refresh.py"),
        code("text", `
09:30:00 menu_refresh  starting 300 restaurants
09:30:00 partner-gw    429 Too Many Requests (x 280)
09:30:00 menu_refresh  FAILED: PartnerError: HTTP 429 from the partner gateway (r021)
09:30:00 menu_refresh  0 menus updated`, "logs"),
        bullets([
            "v1 đúng nhưng quá chậm.",
            "v2 mở 300 lời gọi cùng lúc; mọi thứ vượt quá 20 đều nhận 429, và `gather` raise lỗi đầu tiên, nên ngay cả 20 menu tốt cũng không được lưu.",
            "Đợt dồn dập như vậy sẽ đụng mọi giới hạn: số file mở, pool của database, CPU trên server của một đối tác nhỏ.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Concurrency cần một giới hạn.** `asyncio.gather` và `TaskGroup` khởi động mọi coroutine cùng lúc. Khởi động task thì rẻ; thứ bị giới hạn nằm ở phía bên kia (giới hạn kết nối, rate limit, pool của database) và ở phía bạn (file descriptor, bộ nhớ).",
            "**`asyncio.Semaphore(n)` là một bộ đếm slot.** Tạo nó một lần và dùng chung; `async with slots:` bao quanh lời gọi sẽ chờ một slot trống và trả lại khi thoát, kể cả khi có lỗi. Một semaphore được tạo bên trong từng lời gọi không giới hạn được gì.",
            "**Chỉ giữ slot quanh phần khan hiếm.** Parse menu, ghi log và ghi vào cache của chính bạn không cần kết nối tới đối tác; hãy để chúng bên ngoài `async with`.",
            "**Một lỗi không được làm hỏng cả lô.** Bắt lỗi được lường trước theo từng phần tử và trả nó về dưới dạng dữ liệu, hoặc dùng `asyncio.gather(..., return_exceptions=True)` rồi tách kết quả khỏi exception sau đó. `gather` trả kết quả theo thứ tự các tham số của nó.",
            "**Chọn giới hạn theo phía bên kia.** Bắt đầu từ giới hạn được ghi trong tài liệu (ở đây là 20 lời gọi mở) trừ đi phần các worker khác dùng, và theo dõi độ trễ của lời gọi: khi nó tăng theo concurrency, phía bên kia đã bão hòa.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
async def refresh_menus(restaurant_ids, partners, limit=10):
    slots = asyncio.Semaphore(limit)

    async def fetch_one(restaurant_id):
        async with slots:
            return await partners.menu(restaurant_id)

    async def fetch_or_error(restaurant_id):
        try:
            return {"ok": await fetch_one(restaurant_id)}
        except PartnerError as error:
            return {"error": str(error)}

    results = await asyncio.gather(*(fetch_or_error(rid) for rid in restaurant_ids))
    return dict(zip(restaurant_ids, results))`, "app/menu_refresh.py"),
        p("Worker chạy hai replica, nên mỗi replica dùng `limit=10` để nằm dưới mức 20 của gateway. Với client httpx, giới hạn đó cũng nên nằm trong `httpx.Limits(max_connections=10)`, để một semaphore bị quên ở chỗ khác không thể mở nhiều hơn."),
        callout("info", "Semaphore hay hàng đợi?",
            "Semaphore hợp với một lô mà bạn biết kích thước và thu kết quả ở cuối. Khi các phần tử tới liên tục hoặc lô quá lớn để khởi động thành task cùng lúc (nhiều triệu hàng), hãy dùng một hàng đợi có giới hạn với số worker cố định: đó là bài tiếp theo."),

        h2("Kiểm chứng"),
        code("bash", `
python -m app.menu_refresh --dry-run
# 300 restaurants, limit 10: 30 rounds, max open 10, 12.1 s
# errors: r004 HTTP 503, r009 HTTP 503
# 298 menus updated
grep -c " 429 " /var/log/partner-gw/access.log   # 0 since the change`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`return_exceptions=True` rồi quên xem lại.** Danh sách kết quả trộn lẫn giá trị và đối tượng exception; code coi mọi phần tử là menu sẽ crash về sau hoặc lưu một exception làm menu. Hãy tách chúng ngay sau `gather` và log các lỗi.",
            "**Giữ slot trong lúc thử lại và backoff.** Ngủ bên trong `async with slots:` giữ một slot cỡ một kết nối bận mà chẳng làm gì. Hãy nhả slot giữa các lần thử.",
            "**Việc không giới hạn ẩn ở tầng dưới.** Mỗi lời gọi nhà hàng tự nó lại fan-out thành 30 request ảnh món ăn sẽ biến giới hạn 10 thành 300. Hãy dùng chung một semaphore (hoặc một client có `max_connections`) cho tài nguyên khan hiếm.",
        ]),

        p("Giờ hãy viết `refresh_menus`. Trình soạn thảo bắt đầu với các dòng chính bị thiếu, mỗi dòng được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại v1 và v2. Chạy code làm mới các nhà hàng trên một đồng hồ mô phỏng với một gateway trả 429 khi vượt quá 20 lời gọi mở."),
        challenge("chal_coding_pas_142"),
    ],
});
