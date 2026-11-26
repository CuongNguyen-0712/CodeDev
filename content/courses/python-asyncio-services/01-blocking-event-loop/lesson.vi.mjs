// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Coroutine so với lời gọi blocking trong event loop",
    description:
        "Một endpoint `async def` gọi `requests.get`, ngủ bằng `time.sleep` và render PDF ngay tại chỗ đã làm mọi request trên pod API của Rice Rocket chậm đi, kể cả health check. Bạn sẽ học event loop là gì, thứ gì chặn nó, cách tìm ra dòng code blocking, và ba cách sửa: một client async, một lệnh sleep được await và một worker pool cho việc nặng CPU.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Service hóa đơn là một ứng dụng FastAPI chạy trên Kubernetes. Vào giờ cao điểm buổi trưa, độ trễ p99 của request tăng từ 80 ms lên hơn 2 s trên mọi route, liveness probe (timeout 1 s) fail và Kubernetes khởi động lại các pod đang khỏe mạnh, khiến hàng đợi request càng tệ hơn.",
    },

    content: [
        h2("Bối cảnh"),
        p("Endpoint được đưa lên production một tuần trước sự cố:"),
        code("python", `
@app.get("/orders/{order_id}/receipt")
async def receipt(order_id: str):
    order = await orders.get(order_id)
    for attempt in range(3):
        try:
            eta = requests.get(f"{MAPS}/eta", params={"to": order.address}, timeout=5).json()["minutes"]
            break
        except requests.HTTPError:
            time.sleep(0.2)                     # the maps API answers 429 at peak
    pdf = render_receipt(order, eta)            # reportlab, ~0.8 s of CPU
    await receipts.save(order_id, pdf)
    return Response(pdf, media_type="application/pdf")`, "app/receipts.py"),
        bullets([
            "`GET /health` trả lời sau 1,8 s, `GET /menu/42` sau 2,4 s: những route không hề đụng tới hóa đơn cũng chậm theo.",
            "Event của Kubernetes: `Liveness probe failed: Get \"http://10.8.1.14:8000/health\": context deadline exceeded`.",
            "CPU của pod ở mức 100% của một core, ba core còn lại rảnh.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một thread chạy mọi coroutine.** Một ứng dụng asyncio (kể cả FastAPI trên uvicorn) có một event loop cho mỗi worker process. Nó chạy từng task một cho tới khi task đó gặp một `await` phải chờ; chỉ khi ấy task khác mới được chạy.",
            "**`await` là chỗ duy nhất task khác có thể chạy.** `await asyncio.sleep(0.2)` và `await client.get(...)` trả loop lại trong lúc chờ. `time.sleep(0.2)`, `requests.get(...)` và một hàm nặng CPU giữ thread bận, và mọi request khác trên worker phải chờ sau chúng.",
            "**`async def` không làm code hết blocking.** FastAPI chạy endpoint `async def` trên loop và endpoint `def` thông thường trong một thread pool. Một lời gọi blocking nằm trong endpoint `def` an toàn hơn nằm trong endpoint `async def`.",
            "**Ba cách sửa.** Dùng client async cho I/O (`httpx.AsyncClient`, `asyncpg`, `redis.asyncio`). Await lệnh sleep (`asyncio.sleep`). Đưa việc nặng CPU ra khỏi loop: `await asyncio.to_thread(fn, ...)` cho việc ngắn hoặc code có nhả GIL, một `ProcessPoolExecutor` qua `loop.run_in_executor` cho việc nặng viết thuần Python.",
            "**Tìm dòng code blocking.** Debug mode (`PYTHONASYNCIODEBUG=1` hoặc `asyncio.run(main(), debug=True)`) log mọi bước của task giữ loop lâu hơn `loop.slow_callback_duration` (mặc định 0,1 s), kèm coroutine và số dòng. Trên production, hãy đo độ trễ event loop: một task ngủ 50 ms thức dậy muộn bao nhiêu.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Handler sau khi sửa: mọi lần chờ đều được await và việc render chạy trong một process pool được tạo một lần lúc khởi động:"),
        code("python", `
import asyncio
from concurrent.futures import ProcessPoolExecutor
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Response

@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.maps = httpx.AsyncClient(base_url=MAPS, timeout=5)
    app.state.pool = ProcessPoolExecutor(max_workers=2)
    yield
    await app.state.maps.aclose()
    app.state.pool.shutdown()

app = FastAPI(lifespan=lifespan)

@app.get("/orders/{order_id}/receipt")
async def receipt(order_id: str):
    order = await orders.get(order_id)
    eta = None
    for attempt in range(3):
        response = await app.state.maps.get("/eta", params={"to": order.address})
        if response.status_code != 429:
            eta = response.json()["minutes"]
            break
        await asyncio.sleep(0.2)
    loop = asyncio.get_running_loop()
    pdf = await loop.run_in_executor(app.state.pool, render_receipt, order, eta)
    await receipts.save(order_id, pdf)
    return Response(pdf, media_type="application/pdf")`, "app/receipts.py"),
        callout("info", "Một metric độ trễ event loop chỉ tốn mười dòng",
            "Một task nền ngủ 50 ms rồi ghi lại nó thức dậy muộn bao nhiêu (`loop.time()` trước và sau) biến câu \"pod bị chậm\" thành một con số cho từng pod. Hãy export nó dưới dạng gauge bên cạnh độ trễ request; độ trễ event loop tăng theo traffic nghĩa là có thứ gì đó đang chặn loop."),

        h2("Kiểm chứng"),
        code("bash", `
PYTHONASYNCIODEBUG=1 uvicorn app.main:app --port 8000 &
hey -z 20s -c 40 http://localhost:8000/orders/9/receipt
# before: WARNING asyncio: Executing <Task ... coro=<receipt() running at app/receipts.py:11>> took 0.812 seconds
# after:  no slow-callback warnings
curl -s -o /dev/null -w '%{time_total}\\n' http://localhost:8000/health
# before: 1.83   after: 0.004`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một coroutine được gọi mà không có `await`.** `receipts.save(order_id, pdf)` tạo ra một đối tượng coroutine rồi bỏ nó đi: không có gì được lưu và Python chỉ in `RuntimeWarning: coroutine ... was never awaited` lúc garbage collection. Hãy coi cảnh báo đó là lỗi trong các bài kiểm thử (`-W error::RuntimeWarning`).",
            "**Lời gọi blocking ẩn trong thư viện.** Driver database đồng bộ, `boto3`, `open().read()` trên file lớn và việc tra cứu DNS trong một số client cũng blocking. Debug mode chỉ ra coroutine và số dòng; thứ gì không có phiên bản async thì bọc trong `asyncio.to_thread`.",
            "**Mỗi request một process pool.** Tạo `ProcessPoolExecutor` bên trong endpoint sẽ khởi động process mới ở mỗi lần gọi. Hãy tạo nó một lần trong lifespan của ứng dụng và tắt nó ở đó.",
        ]),

        challenge("chal_quiz_pas_111"),
        p("Giờ hãy sửa handler. Trình soạn thảo bắt đầu từ `build_receipt` đã được sửa nhưng thiếu các dòng chính, mỗi dòng được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Các mảnh sai chính là những dòng đã gây ra sự cố. Chạy code phục vụ đồng thời một lô đơn hàng trên một đồng hồ mô phỏng và báo cáo độ trễ event loop mà một task heartbeat thấy được."),
        challenge("chal_coding_pas_112"),
    ],
});
