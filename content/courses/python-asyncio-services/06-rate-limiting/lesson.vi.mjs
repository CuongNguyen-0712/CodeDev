// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Rate limit bằng token bucket",
    description:
        "Worker SMS của Rice Rocket bắn cả một lô tin giờ trưa vào một nhà cung cấp chỉ cho phép 20 request mỗi giây, nhận về một cơn bão 429 và bị chặn tài khoản. Bạn sẽ học vì sao một semaphore và một lệnh sleep trong từng task không giới hạn được rate, một token bucket dùng chung làm được điều đó như thế nào, và cách tôn trọng Retry-After cho cả worker.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Worker thông báo (một service asyncio chạy cạnh api FastAPI) nhắn tin cho khách khi tài xế lấy đơn của họ. Nhà cung cấp SMS cho phép 20 request mỗi giây với burst 40 và chặn tài khoản sau quá nhiều request bị từ chối. Lúc 12:05, một lô 400 tin nhắn được gửi đi trong chưa đầy một giây.",
    },

    content: [
        h2("Bối cảnh"),
        p("Worker đã dùng sẵn một semaphore, nên team tin rằng nó đã được \"giới hạn ở 20\":"),
        code("python", `
sem = asyncio.Semaphore(20)

async def send_one(sms):
    async with sem:
        return await client.post("/v1/sms", json=sms)   # about 50 ms each

async def send_batch(batch):
    async with asyncio.TaskGroup() as tg:
        for sms in batch:
            tg.create_task(send_one(sms))`, "worker/sms.py"),
        code("text", `
12:05:02.114 provider: 412 requests in the last second, limit 20/s (burst 40) -> 429
12:05:02.160 sms-1187 429 Retry-After: 1
12:05:02.161 sms-1188 429 Retry-After: 1
...
12:05:04.020 provider: account rate-limited for 10 minutes`, "worker log"),
        bullets([
            "Semaphore giữ 20 request đang bay (in flight); với 50 ms mỗi request thì đó là khoảng 400 request mỗi giây.",
            "Bản sửa đầu tiên thêm `await asyncio.sleep(1 / 20)` ở đầu `send_one`: mọi task ngủ cùng nhau và burst chỉ đơn giản bắt đầu muộn hơn 50 ms.",
            "Mọi task cùng lúc thử lại 429 của riêng nó, nên số lần bị từ chối nhân lên cho tới khi nhà cung cấp chặn tài khoản.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Concurrency không phải là rate.** Semaphore giới hạn bao nhiêu lời gọi chạy cùng một thời điểm; rate limit đếm bao nhiêu lời gọi bắt đầu trong một đơn vị thời gian. Response nhanh biến một concurrency nhỏ thành một rate lớn.",
            "**Token bucket mô hình hóa nhà cung cấp.** Nó chứa tối đa `capacity` token và nhận thêm `rate` token mỗi giây. Mỗi request lấy một token; khi không còn token nào, bên gọi chờ `(1 - tokens) / rate` giây cho token tiếp theo. Capacity là burst bạn được phép gửi sau một khoảng lặng, không bao giờ hơn.",
            "**Một limiter, dùng chung và tuần tự hóa.** Mọi task hỏi cùng một bucket, và một `asyncio.Lock` bao quanh bước lấy-hoặc-chờ khiến các bên gọi xếp hàng lần lượt từng cái. Một lệnh sleep bên trong từng task chỉ dời cả burst đi.",
            "**Đo thời gian bằng đồng hồ của loop.** `asyncio.get_running_loop().time()` là monotonic; giờ đồng hồ hệ thống (wall clock) có thể nhảy khi NTP chỉnh nó.",
            "**Retry-After nói về nhà cung cấp, không phải về một request.** Hãy ghi nó vào limiter dùng chung (`paused_until`) để mọi bên gửi dừng lại cho tới khi nó kết thúc, rồi gửi lại tin nhắn bị từ chối.",
            "**Các thư viện cũng làm như vậy.** `aiolimiter.AsyncLimiter(max_rate, time_period)` là một limiter kiểu leaky bucket, dùng dưới dạng `async with limiter:`; khi có nhiều worker process, bucket phải nằm trong một kho dùng chung (Redis) thay vì bộ nhớ.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
class TokenBucket:
    def __init__(self, rate, capacity):
        self.rate, self.capacity = rate, capacity
        self.tokens = float(capacity)
        self.updated = asyncio.get_running_loop().time()
        self.paused_until = 0.0
        self.lock = asyncio.Lock()

    def _refill(self, now):
        self.tokens = min(self.capacity, self.tokens + (now - self.updated) * self.rate)
        self.updated = now

    async def acquire(self):
        loop = asyncio.get_running_loop()
        async with self.lock:                      # callers take tokens one at a time
            while loop.time() < self.paused_until:
                await asyncio.sleep(self.paused_until - loop.time())
            self._refill(loop.time())
            if self.tokens < 1:
                await asyncio.sleep((1 - self.tokens) / self.rate)
                self._refill(loop.time())
            self.tokens -= 1


async def send_one(sms, bucket):
    loop = asyncio.get_running_loop()
    while True:
        await bucket.acquire()
        response = await client.post("/v1/sms", json=sms)
        if response.status_code != 429:
            return response
        retry_after = float(response.headers.get("Retry-After", "1"))
        bucket.paused_until = max(bucket.paused_until, loop.time() + retry_after)`, "worker/sms.py"),
        callout("info", "Chừa dư địa",
            "Hãy cấu hình bucket thấp hơn một chút so với giới hạn nhà cung cấp công bố (18 mỗi giây thay vì 20): đồng hồ của bạn và của họ không bao giờ khớp nhau tuyệt đối, và các lần thử lại cũng tiêu vào ngân sách của họ."),

        h2("Kiểm chứng"),
        code("bash", `
python -m worker.sms --dry-run --batch 400 --rate 20 --burst 40
# sent 400 in 18.0 s, busiest second 59 requests (burst 40 + 19 refilled), 429s: 0
python -m worker.sms --dry-run --batch 400 --simulate-429 "12:05:03,2s"
# paused 2.0 s after the first 429, 429s: 2, every message delivered`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Mỗi task hoặc mỗi request một limiter.** Tạo `TokenBucket(...)` bên trong `send_one` cho mỗi task một bucket đầy. Phát hiện nó bằng cách log số request mỗi giây ở client gọi nhà cung cấp; limiter phải được tạo một lần cho mỗi worker.",
            "**Refill mà không có mức trần.** Quên `min(capacity, ...)` cho phép một giờ yên ắng tích lại hàng nghìn token rồi gửi chúng trong một burst. Hãy kiểm thử một khoảng thời gian rảnh rồi tới một lô.",
            "**Nhiều process, một nhà cung cấp.** Ba pod worker, mỗi pod 20 mỗi giây, gửi tổng cộng 60. Hãy chia ngân sách giữa chúng hoặc chuyển bucket sang Redis.",
        ]),

        challenge("chal_quiz_pas_161"),
        p("Giờ hãy viết limiter. Trình soạn thảo chứa `sms_limiter.py` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại lỗi của các bản sửa đầu tiên. Chạy code phát các lô trên đồng hồ của asyncio, vốn nhảy tới timer tiếp theo thay vì chờ, với một nhà cung cấp mô phỏng."),
        challenge("chal_coding_pas_162"),
    ],
});
