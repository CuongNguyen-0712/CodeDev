// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Timeout và hủy tác vụ",
    description:
        "Luồng thanh toán của Rice Rocket đã chờ 90 giây trước một nhà cung cấp thanh toán bị treo, sau đó được gắn timeout cho từng bước nhưng cộng lại thành 6 giây, và để lại các món bị giữ mỗi khi khách đóng ứng dụng. Bạn sẽ học việc hủy lan qua asyncio như thế nào, một deadline cho mỗi request với `asyncio.timeout`, phần dọn dẹp chạy ở mọi lối thoát, và `asyncio.shield` cho đúng một thao tác ghi bắt buộc phải xong.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Trong một sự cố của nhà cung cấp thanh toán, các request thanh toán bị treo 90 giây và worker cạn kết nối. Hai tuần sau, ứng dụng của bếp hiển thị các món là \"reserved\" cho những đơn chưa từng được trả tiền: khách đã đóng ứng dụng giữa lúc thanh toán.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
14:02:11 checkout o2004  reserve ok (0.1 s)
14:02:11 checkout o2004  charge ... (provider not answering)
14:03:41 checkout o2004  charge failed: ReadTimeout after 90.0 s
14:03:41 uvicorn  499 client closed request /checkout   <- the app gave up after 10 s
SELECT count(*) FROM stock_reservations WHERE created_at < now() - interval '1 hour';
 count: 37`, "logs"),
        bullets([
            "Read timeout mặc định của client httpx đã bị nâng lên 90 s cho một job export chậm và luồng thanh toán dùng chung client đó.",
            "Những khách đã đóng ứng dụng không hề bị trừ tiền, nhưng món của họ vẫn bị giữ.",
            "Một số lần trừ tiền thành công ở phía nhà cung cấp trong khi hàng trong sổ cái không bao giờ được ghi: request bị hủy ở giữa hai bước.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Hủy là một exception được ném vào task.** `task.cancel()` (client ngắt kết nối trong uvicorn, một task anh em trong TaskGroup thất bại, một timeout) raise `asyncio.CancelledError` tại `await` mà task đang chờ. Từ Python 3.8 nó kế thừa từ `BaseException`, nên `except Exception` không bắt được nó.",
            "**Một deadline cho mỗi request.** `async with asyncio.timeout(2.0):` (Python 3.11+) hủy bất cứ thứ gì đang chạy bên trong khi hết giờ và raise `TimeoutError` ở cuối khối. Hãy đặt khối bao quanh mọi bước dùng chung ngân sách, hoặc tính deadline một lần rồi dùng `asyncio.timeout_at(deadline)` ở tầng sâu hơn.",
            "**Dọn dẹp ở mọi lối thoát, rồi để nó lan lên.** `try/finally` chạy khi thành công, khi có lỗi, khi timeout và khi bị hủy. Nếu bạn cần `except asyncio.CancelledError` để dọn dẹp, hãy kết thúc nó bằng `raise`: nuốt một lần hủy sẽ làm hỏng `asyncio.timeout` và TaskGroup, vốn dựa vào việc thấy nó quay trở lại.",
            "**`asyncio.shield` cho bước bắt buộc phải xong.** `await asyncio.shield(ledger.record(...))` giữ cho thao tác ghi bên trong chạy tiếp khi task bên ngoài bị hủy; bên gọi vẫn nhận `CancelledError` ngay lập tức. Chỉ dùng nó cho việc ngắn, bắt buộc phải xong, và giữ một tham chiếu để task được shield không bị mất.",
            "**`asyncio.wait_for` là dạng cũ hơn.** Nó dùng được cho một awaitable đơn lẻ; `asyncio.timeout` dễ đọc hơn khi nhiều await dùng chung một ngân sách.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
async def checkout(order, deps):
    reservation = None
    paid = False
    try:
        async with asyncio.timeout(2.0):
            reservation = await deps.stock.reserve(order["id"])
            charge = await deps.payments.charge(order["id"], order["amount"])
        paid = True
        await asyncio.shield(deps.ledger.record(order["id"], charge))
        return {"status": "paid", "charge": charge}
    except TimeoutError:
        return {"status": "timeout"}
    except PaymentDeclined:
        return {"status": "declined"}
    finally:
        if reservation is not None and not paid:
            await deps.stock.release(reservation)`, "app/checkout.py"),
        p("Client thanh toán cũng có timeout riêng (`httpx.Timeout(connect=1.0, read=1.5)`), nên một job export chậm không còn làm đổi hành vi của luồng thanh toán; `asyncio.timeout` là ngân sách của cả request, nằm bên trên các timeout đó."),
        callout("info", "Một lần trừ tiền bị timeout vẫn có thể đã xảy ra",
            "Chạm deadline chỉ là ngừng chờ. Nhà cung cấp vẫn có thể capture khoản tiền sau khi Rice Rocket đã bỏ cuộc, nên lời gọi thanh toán gửi kèm một idempotency key, và một job đối soát so sánh các lần capture của nhà cung cấp với các hàng trong sổ cái vài phút một lần."),

        h2("Kiểm chứng"),
        code("bash", `
pytest tests/test_checkout.py -q
# test_shared_deadline                PASSED  (fake provider 1.95 s -> timeout at 2.0 s)
# test_disconnect_releases_stock      PASSED  (task.cancel() during charge -> CancelledError, stock released)
# test_ledger_written_after_cancel    PASSED  (cancel during record -> row still written)
psql -c "SELECT count(*) FROM stock_reservations WHERE created_at < now() - interval '1 hour'"
#  count: 0`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Await bên trong `finally` sau một lần hủy thứ hai.** Nếu task bị hủy lần nữa trong lúc phần dọn dẹp đang await, chính phần dọn dẹp bị ngắt giữa chừng. Hãy giữ phần dọn dẹp ngắn, hoặc shield nó khi nó bắt buộc phải hoàn tất; theo dõi trong metric những lượt giữ món không bao giờ được nhả.",
            "**Shield mọi thứ.** Một lời gọi được shield vẫn chạy tiếp sau khi bên gọi đã rời đi, nên shield việc chậm sẽ biến các lần hủy thành tải ẩn. Chỉ shield những thao tác ghi ngắn giữ cho dữ liệu nhất quán.",
            "**Timeout chỉ đặt ở HTTP client.** Read timeout của client bao một lần đọc mạng, không bao cả request: các lần thử lại và nhiều lời gọi liên tiếp vẫn có thể cộng lại thành nhiều phút. Hãy giữ một deadline cho mỗi request bên trên các timeout của client.",
        ]),

        challenge("chal_quiz_pas_131"),
        p("Giờ hãy viết luồng thanh toán. Trình soạn thảo bắt đầu từ `checkout` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh lặp lại những bản sửa trước đây đã không hiệu quả. Chạy code phát một lượt thanh toán trên một đồng hồ mô phỏng: một nhà cung cấp chậm, một thẻ bị từ chối, hoặc một client ngắt kết nối ở một giây cho trước."),
        challenge("chal_coding_pas_132"),
    ],
});
