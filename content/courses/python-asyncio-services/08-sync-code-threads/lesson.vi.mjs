// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Code đồng bộ trong ứng dụng bất đồng bộ: thread, executor và free-threading",
    description:
        "Endpoint hóa đơn của Rice Rocket render PDF và upload chúng bằng một SDK blocking ngay bên trong `async def`, và độ trễ p99 của mọi endpoint đi từ 80 ms lên hai giây. Bạn sẽ học cách tìm lời gọi blocking trên event loop, khi nào một thread là đủ, khi nào bạn cần một process, các executor thực sự lớn cỡ nào, và bản build free-threaded thay đổi điều gì.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Api FastAPI bắt đầu tạo PDF hóa đơn (render thuần Python, khoảng 300 ms mỗi cái) và upload chúng lên S3 bằng boto3. Trong giờ cao điểm buổi tối, các request menu và trạng thái đơn hàng không hề đụng tới hóa đơn cũng chậm theo.",
    },

    content: [
        h2("Bối cảnh"),
        code("python", `
@app.post("/orders/{order_id}/receipt")
async def receipt(order_id: int):
    pdf = render_pdf(await load_order(order_id))                         # CPU, ~310 ms
    s3.put_object(Bucket="rr-receipts", Key=f"{order_id}.pdf", Body=pdf)  # boto3, ~400 ms
    return {"ok": True}`, "api/receipts.py"),
        code("text", `
p99 GET /menu           80 ms -> 1.9 s
p99 GET /orders/{id}    95 ms -> 2.1 s
PYTHONASYNCIODEBUG=1:
asyncio WARNING Executing <Task pending name='Task-91' coro=<receipt() running at api/receipts.py:4>> took 0.721 seconds`, "dashboard and debug log"),
        bullets([
            "Event loop chạy từng coroutine một; trong 0,7 s cho mỗi hóa đơn nó không chạy thứ gì khác.",
            "Chuyển công việc vào `asyncio.to_thread` làm menu nhanh trở lại, nhưng tám hóa đơn liên tiếp vẫn mất lâu gấp tám lần.",
            "Một lô webhook đi qua `run_in_executor(None, ...)` chạy tám lời gọi mỗi lượt, chứ không phải tất cả.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Lời gọi blocking làm loop đứng hình.** Bất cứ thứ gì không `await` (HTTP đồng bộ, boto3, file I/O, việc nặng CPU) đều chặn mọi task khác. Debug mode của `asyncio` (`PYTHONASYNCIODEBUG=1` hoặc `asyncio.run(..., debug=True)`) log các callback chậm hơn `loop.slow_callback_duration` (100 ms).",
            "**Thread cho I/O blocking.** `await asyncio.to_thread(fn, *args)` chạy `fn` trong executor mặc định của loop và await kết quả. FastAPI chạy endpoint `def` thông thường trong threadpool worker riêng của nó vì cùng lý do, nên một endpoint đồng bộ thì ổn; một lời gọi đồng bộ bên trong `async def` thì không.",
            "**Executor có giới hạn.** Executor mặc định là một `ThreadPoolExecutor` với `min(32, os.cpu_count() + 4)` worker. Hãy truyền executor của riêng bạn vào `loop.run_in_executor` khi cần kích thước khác, và ưu tiên một client async khi có hàng trăm lời gọi.",
            "**Process cho CPU.** Trên bản build chuẩn, GIL chỉ cho một thread chạy bytecode Python tại một thời điểm, nên việc nặng CPU trong thread không dùng thêm core nào. `loop.run_in_executor(ProcessPoolExecutor(), fn, arg)` thì có; tham số và kết quả được pickle, nên hãy gửi id và bytes, đừng gửi đối tượng ORM.",
            "**Free-threading.** CPython 3.13 phát hành một bản build thử nghiệm không có GIL (`python3.13t`), và 3.14 biến nó thành một tùy chọn được hỗ trợ. Khi đó các thread thuần Python có thể chạy song song, nhưng mọi C extension bạn dùng đều phải hỗ trợ nó; hãy kiểm tra `sys._is_gil_enabled()` trong pod trước khi dựa vào nó.",
            "**Đối tượng asyncio không thread-safe.** Từ một thread khác, hãy dùng `loop.call_soon_threadsafe` hoặc `asyncio.run_coroutine_threadsafe`, không bao giờ gọi trực tiếp `queue.put_nowait` trên một `asyncio.Queue`.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
from concurrent.futures import ProcessPoolExecutor
from contextlib import asynccontextmanager

pdf_pool = ProcessPoolExecutor(max_workers=4)        # one per core of the pod

@asynccontextmanager
async def lifespan(app):
    yield
    pdf_pool.shutdown(wait=True)                     # finish running renders on shutdown

app = FastAPI(lifespan=lifespan)

@app.post("/orders/{order_id}/receipt")
async def receipt(order_id: int):
    order = await load_order(order_id)
    loop = asyncio.get_running_loop()
    pdf = await loop.run_in_executor(pdf_pool, render_pdf, order.to_dict())   # CPU: a process
    await asyncio.to_thread(                                                   # blocking I/O: a thread
        s3.put_object, Bucket="rr-receipts", Key=f"{order_id}.pdf", Body=pdf)
    return {"ok": True}`, "api/receipts.py"),
        callout("info", "Hoặc đưa nó ra khỏi request",
            "Một hóa đơn không ai ngồi chờ thì hoàn toàn không thuộc về request: hãy enqueue id đơn hàng và để một worker render rồi upload nó. Các quy tắc về executor ở trên vẫn áp dụng bên trong worker đó."),

        h2("Kiểm chứng"),
        code("bash", `
PYTHONASYNCIODEBUG=1 uvicorn api.main:app --workers 1
# no "Executing <Task ...> took" warnings while receipts are generated
hey -z 30s -c 50 http://localhost:8000/menu &
python -m tools.receipts --count 8 --concurrency 8
# 8 receipts in 0.7 s (4 processes); GET /menu p99 stays near 80 ms`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`to_thread` cho việc nặng CPU.** Nó giữ loop phản hồi được nhưng không tăng thêm thông lượng trên bản build có GIL; hãy đo cả lô, đừng đo một lời gọi.",
            "**Tham số không pickle được gửi vào process pool.** Truyền một đối tượng SQLAlchemy hoặc một client đang mở sẽ thất bại với lỗi pickling, hoặc tệ hơn, gửi đi một đồ thị đối tượng khổng lồ. Hãy gửi dữ liệu thuần.",
            "**Thread pool bên trong thread pool.** Một endpoint `def` (vốn đã nằm trong threadpool của FastAPI) gọi `asyncio.run` hoặc khởi động executor riêng cho mỗi request sẽ nhân số thread lên. Hãy tạo executor một lần lúc khởi động.",
        ]),

        challenge("chal_quiz_pas_181"),
    ],
});
