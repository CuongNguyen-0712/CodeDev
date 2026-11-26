// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "TaskGroup và structured concurrency",
    description:
        "Màn hình theo dõi đơn của Rice Rocket await ba service lần lượt từng cái, rồi chuyển sang `asyncio.gather` và bắt đầu rò rỉ những lời gọi vẫn chạy tiếp sau khi có lỗi. Bạn sẽ học structured concurrency với `asyncio.TaskGroup`: các task không bao giờ sống lâu hơn khối code của chúng, việc hủy các task anh em khi một task thất bại, và `except*` cho `ExceptionGroup` mà nó raise.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Màn hình theo dõi đơn của ứng dụng tài xế gọi các service đơn hàng, vị trí tài xế và nhà hàng. Nó chậm, và sau một lần viết lại bằng gather thì log đầy những dòng \"Task exception was never retrieved\" trong khi service tài xế vẫn tiếp tục nhận các lượt poll cho những màn hình đã hiện lỗi từ trước.",
    },

    content: [
        h2("Bối cảnh"),
        p("Hai phiên bản backend của màn hình, cách nhau một tuần:"),
        code("python", `
# v1: 0.2 + 0.3 + 0.25 = 0.75 s per screen
order = await api.order(order_id)
courier = await api.courier(order_id)
eta = await api.restaurant_eta(order_id)

# v2: fast, until the restaurant service went down
order, courier, eta = await asyncio.gather(
    api.order(order_id), api.courier(order_id), api.restaurant_eta(order_id))`, "app/tracking.py"),
        code("text", `
ERROR  tracking: restaurant service unavailable (order o1003) -> 503
ERROR  asyncio: Task exception was never retrieved
       future: <Task finished name='Task-5521' coro=<Api.courier() done> exception=NotAssigned()>
INFO   courier-svc: GET /couriers/by-order/o1003 200 (210 ms)   <- after the 503 was sent`, "logs"),
        bullets([
            "v1 cộng ba độ trễ của ba lời gọi lại với nhau: 0,75 s cho mọi màn hình.",
            "v2 trả về 503 ngay khi một lời gọi thất bại, nhưng hai lời gọi còn lại vẫn chạy tiếp và kết quả (hoặc lỗi) của chúng chẳng đi tới đâu.",
            "Một đơn mới chưa có tài xế raise `NotAssigned` và biến cả màn hình thành một lỗi.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Structured concurrency: task sống bên trong một khối.** `async with asyncio.TaskGroup() as tg:` khởi động các task bằng `tg.create_task(...)`, và khối không thoát cho tới khi từng task trong đó đã xong. Không task nào sống lâu hơn đoạn code đã khởi động nó.",
            "**Một lỗi hủy các task anh em.** Khi một task trong nhóm raise, TaskGroup hủy các task còn đang chạy, chờ chúng, rồi raise một `ExceptionGroup` chứa mọi lỗi (Python 3.11+). `asyncio.gather` không có `return_exceptions` raise lỗi đầu tiên nhưng để các awaitable còn lại chạy tiếp.",
            "**`except*` xử lý exception group.** `except* ApiError as group:` khớp các `ApiError` bên trong group (`group.exceptions`); các kiểu exception khác tiếp tục lan lên. Một `except ApiError:` thông thường không bao giờ khớp một `ExceptionGroup`.",
            "**Kết cục được lường trước không phải là lỗi.** \"Chưa có tài xế\" thuộc về dữ liệu (`None`), không thuộc về group: hãy bắt nó bên trong một coroutine bọc nhỏ để nó không bao giờ hủy các lời gọi khác.",
            "**Kết quả sau khối.** Mỗi `tg.create_task` trả về một Task; hãy đọc `task.result()` sau khối `async with`, khi tất cả đã xong.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
async def courier_or_none(api, order_id):
    try:
        return await api.courier(order_id)
    except NotAssigned:
        return None

async def load_tracking(order_id, api):
    failed = []
    try:
        async with asyncio.TaskGroup() as tg:
            order = tg.create_task(api.order(order_id))
            courier = tg.create_task(courier_or_none(api, order_id))
            eta = tg.create_task(api.restaurant_eta(order_id))
    except* ApiError as group:
        failed = sorted({error.service for error in group.exceptions})
    if failed:
        raise TrackingUnavailable(", ".join(failed))
    return {"status": order.result()["status"], "courier": courier.result(), "eta": eta.result()}`, "app/tracking.py"),
        p("Route FastAPI biến `TrackingUnavailable` thành một 503 kèm các service bị lỗi trong body, để ứng dụng hiển thị được phần nào của màn hình đang thiếu."),
        callout("info", "Vì sao lỗi được raise sau khối",
            "Một mệnh đề `except*` cũng có thể raise, nhưng khi group vẫn còn giữ lỗi thuộc kiểu khác thì Python gộp exception mới và các lỗi đó thành một `ExceptionGroup` mới. Ghi lại các service bị lỗi trong mệnh đề rồi raise một lần sau `try` giữ cho bước đó đơn giản: một lần raise, với danh sách đầy đủ đã sắp xếp."),

        h2("Kiểm chứng"),
        code("bash", `
pytest tests/test_tracking.py -q
# test_loads_in_parallel           PASSED   (elapsed < 0.35 s with fake 0.2/0.3/0.25 s services)
# test_failure_cancels_siblings    PASSED   (courier and order calls see CancelledError)
# test_no_courier_is_not_an_error  PASSED
PYTHONASYNCIODEBUG=1 uvicorn app.main:app &
curl -s localhost:8000/orders/o1003/tracking   # with the restaurant service stopped
# {"detail": "tracking unavailable: restaurant"}   and no "never retrieved" lines in the log`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`create_task` kiểu fire-and-forget.** `asyncio.create_task(send_push(...))` mà không giữ tham chiếu có thể bị garbage collection dọn giữa chừng, và exception của nó chỉ được log là \"never retrieved\". Hãy khởi động nó trong một TaskGroup, hoặc giữ task trong một set và gỡ nó ra trong `add_done_callback`.",
            "**Bắt `Exception` bên trong các task.** Một hàm bọc biến mọi lỗi thành `None` sẽ che giấu sự cố ngừng dịch vụ: màn hình render ra với những khoảng trống và không người trực nào được gọi. Chỉ bắt những kết cục bình thường đối với sản phẩm, như `NotAssigned`.",
            "**Một TaskGroup bao quanh những việc không liên quan.** Một lời gọi không bắt buộc bị lỗi (gợi ý món) sẽ hủy các lời gọi bắt buộc (đơn hàng). Hãy đặt các lời gọi không bắt buộc trong hàm bọc riêng trả về một giá trị dự phòng, hoặc bên ngoài group.",
        ]),

        p("Giờ hãy viết `load_tracking`. Trình soạn thảo bắt đầu với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại các lỗi của v2. Chạy code tải màn hình trên một đồng hồ mô phỏng với các service trả lời, bị lỗi hoặc chưa có tài xế, và báo cáo những lời gọi nào bị bỏ mặc chạy tiếp hoặc bị hủy."),
        challenge("chal_coding_pas_122"),
    ],
});
