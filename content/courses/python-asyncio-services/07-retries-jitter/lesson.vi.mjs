// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Retry với backoff và jitter",
    description:
        "Một sự cố ngừng dịch vụ năm phút của payment gateway kéo dài thành hai mươi phút vì 300 poller của Rice Rocket thử lại đồng loạt mỗi giây một lần. Bạn sẽ học lỗi nào đáng được thử lại, exponential backoff với full jitter, Retry-After, deadline, và vì sao một vòng lặp thử lại không bao giờ được nuốt việc hủy.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Poller trạng thái đơn hàng kiểm tra các khoản thanh toán thẻ đang chờ với gateway vài giây một lần, mỗi đơn một coroutine. Khi gateway sập lúc 19:02, mọi poller thử lại mỗi giây một lần; khi nó hoạt động trở lại, 300 request tới trong cùng một mili giây và nó lại sập, bốn lần liên tiếp.",
    },

    content: [
        h2("Bối cảnh"),
        p("Helper mà mọi poller dùng:"),
        code("python", `
async def call_with_retry(call):
    for _ in range(5):
        try:
            return await call()
        except Exception:
            await asyncio.sleep(1)`, "poller/retry.py"),
        code("text", `
19:07:00.004 gateway: 503 x 300   (all pollers, same second)
19:07:01.006 gateway: 503 x 300
19:07:02.009 gateway: back up -> 300 requests in 12 ms -> overloaded -> 503 x 300
19:07:02.011 poller: order 81723 failed: HTTP 400 order not found (attempt 5/5)
19:09:40.120 poller: request for order 80111 cancelled by client ... still calling gateway`, "logs"),
        bullets([
            "Khoảng chờ cố định một giây giữ cả 300 poller đồng bộ với nhau: mỗi lần thử lại là một đợt sóng.",
            "`except Exception` thử lại `400 order not found` thêm bốn lần nữa; nó sẽ không bao giờ thành công.",
            "Không thứ gì nhìn đồng hồ: những request mà bên gọi đã bỏ cuộc từ lâu vẫn thử lại.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Chỉ thử lại thứ có thể thành công về sau.** Timeout, connection reset và 429/502/503/504 là lỗi tạm thời; 400, 401, 403, 404 và 422 là câu trả lời. Thử lại một POST chỉ an toàn khi có idempotency key (header `Idempotency-Key` của gateway).",
            "**Exponential backoff với full jitter.** Chờ `random.uniform(0, min(cap, base * 2 ** attempt))`. Phần hàm mũ lùi lại trước một service đang chật vật; phần ngẫu nhiên tách các client ra xa nhau để chúng thôi tới theo từng đợt sóng (bài viết \"Exponential Backoff and Jitter\" của AWS so sánh các biến thể).",
            "**Retry-After thắng.** Một 429 hoặc 503 kèm `Retry-After` cho bạn biết khi nào quay lại; hãy dùng nó làm thời gian chờ tối thiểu.",
            "**Một deadline chặn trên mọi thứ.** Tính thời điểm bỏ cuộc một lần; trước mỗi lần ngủ, kiểm tra xem khoảng chờ còn vừa không. Một lần thử lại tới sau khi bên gọi đã bỏ cuộc chỉ thuần là tải.",
            "**Không bao giờ thử lại việc hủy.** `asyncio.CancelledError` kế thừa từ `BaseException`, nên `except Exception` để nó đi qua; `except BaseException` hoặc một `except:` trần nuốt nó và task vẫn chạy tiếp sau khi request của nó đã bị hủy.",
            "**Thư viện.** `tenacity` (`stop_after_delay`, `wait_random_exponential`, `retry_if_exception_type`) và các transport của httpx cài đặt cùng những quy tắc này; hãy nắm chúng trước khi cấu hình một thư viện.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
RETRYABLE_STATUS = {429, 502, 503, 504}

async def call_with_retry(call, *, attempts, base, cap, deadline, rng=random):
    loop = asyncio.get_running_loop()
    give_up_at = loop.time() + deadline
    last = None
    for attempt in range(attempts):
        try:
            return await call()
        except (TimeoutError, ConnectionError) as error:
            last, retry_after = error, None
        except HTTPError as error:
            if error.status not in RETRYABLE_STATUS:
                raise                              # an answer, not a failure
            last, retry_after = error, error.retry_after
        if attempt == attempts - 1:
            break
        delay = rng.uniform(0, min(cap, base * 2 ** attempt))
        if retry_after is not None:
            delay = max(delay, retry_after)
        if loop.time() + delay > give_up_at:
            break
        await asyncio.sleep(delay)
    raise last`, "poller/retry.py"),
        callout("info", "Truyền bộ sinh số ngẫu nhiên vào",
            "Nhận `rng` làm tham số cho phép các bài kiểm thử dùng `random.Random(seed)` và assert chính xác thời điểm thử lại, trong khi production dùng bộ sinh ở cấp module."),

        h2("Kiểm chứng"),
        code("bash", `
python -m poller.simulate --clients 300 --outage 5s
# all 300 orders confirmed in 12.4 s; 92 calls in the first second after recovery (was 300)
python -m poller.simulate --status 400
# order 81723: HTTP 400 order not found after 1 call`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Thử lại ở mọi tầng.** Thư viện client thử lại 3 lần, helper 5 lần và job runner 3 lần: 45 lời gọi cho mỗi lỗi. Phát hiện nó bằng cách đếm số lời gọi gateway theo từng id đơn hàng; chỉ thử lại ở một tầng.",
            "**Jitter với seed dùng chung.** `random.Random(42)` tạo riêng cho từng poller cho mọi poller cùng một dãy số: chúng vẫn đồng loạt với nhau. Hãy đặt seed theo từng client, hoặc dùng bộ sinh dùng chung của module.",
            "**Deadline tính từ sai đồng hồ.** `time.time()` nhảy theo các lần NTP hiệu chỉnh; hãy dùng `loop.time()` (monotonic) cho deadline.",
        ]),

        p("Giờ hãy sửa helper. Trình soạn thảo chứa `retry.py` với helper đã được sửa nhưng thiếu các khối chính, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Các mảnh sai chính là code của helper cũ. Chạy code phát các lời gọi đơn lẻ, một sự cố ngừng dịch vụ với 300 poller và một request bị hủy trên đồng hồ của asyncio."),
        challenge("chal_coding_pas_172"),
    ],
});
