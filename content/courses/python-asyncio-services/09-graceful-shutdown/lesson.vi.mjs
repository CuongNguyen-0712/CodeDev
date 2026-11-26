// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Graceful shutdown và xử lý signal",
    description:
        "Mỗi lần deploy worker vị trí tài xế của Rice Rocket làm mất vài giây dữ liệu vị trí, và sau bản sửa đầu tiên thì nó lại ghi trùng một số vị trí. Bạn sẽ học Kubernetes gửi gì khi dừng một pod, vì sao asyncio.run không xử lý SIGTERM giúp bạn, và cách ngừng lấy việc mới, drain (xả hết) trong một khoảng ân hạn (grace period), hủy phần còn lại và chỉ ack những việc đã xong.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Worker vị trí tài xế tiêu thụ các bản cập nhật vị trí từ một hàng đợi và ghi chúng vào Postgres, tối đa 8 cái cùng lúc. Nó chạy dưới dạng một Kubernetes Deployment và bị khởi động lại ở mỗi lần deploy, nhiều lần một ngày, ngay giữa giờ cao điểm buổi tối.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
12:31:00 wrote 50 locations
(pod stopped by deploy: no "stopped" line, 8 handlers were running)
12:31:03 courier 4471 jumped 2 km on the map: 3 s of points missing
-- after adding "ack as soon as fetched, so nothing is redelivered twice" --
12:52:10 SIGTERM handled, cancelling 8 handlers
12:52:10 courier 5120: 6 points acknowledged but never written`, "worker logs"),
        bullets([
            "Hành động mặc định của Python với SIGTERM là kết thúc process ngay lập tức: các handler đang chạy chết giữa lúc ghi, và không `finally` nào chạy.",
            "Ack trước khi ghi đã biến \"được phân phối lại một lần\" thành \"mất hẳn\".",
            "Chờ mọi handler mà không có giới hạn đã đụng vào khoảng ân hạn 30 giây và kết thúc bằng SIGKILL (exit code 137).",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Kubernetes dừng một pod như thế nào.** Pod bị gỡ khỏi các endpoint của Service, hook preStop chạy, container nhận SIGTERM, và sau `terminationGracePeriodSeconds` (mặc định 30) nó nhận SIGKILL, thứ không gì bắt được.",
            "**asyncio.run xử lý SIGINT, không xử lý SIGTERM.** Từ 3.11, Ctrl+C hủy task chính; với SIGTERM hãy cài `loop.add_signal_handler(signal.SIGTERM, stop.set)` (chỉ trên Unix) và giữ handler thật nhỏ: set một event, để vòng lặp chính phản ứng.",
            "**Ngừng nhận việc trước tiên.** Cho lần fetch tiếp theo chạy đua với `stop.wait()` bằng `asyncio.wait(..., return_when=FIRST_COMPLETED)`, và hủy lần fetch bị thua; nếu không, một worker bị chặn trong `get()` sẽ không bao giờ nhận ra lệnh dừng.",
            "**Drain với một deadline, rồi hủy.** `asyncio.wait(running, timeout=grace)` cho các handler chạy xong; sau đó hủy những handler còn chậm chân và `await asyncio.gather(*pending, return_exceptions=True)` để phần dọn dẹp của chúng chạy trước khi process thoát. Hãy chọn `grace` thấp hơn hẳn khoảng ân hạn của pod.",
            "**Ack sau side effect.** Một message chưa được ack sẽ được phân phối lại cho pod tiếp theo (at-least-once, nên handler phải idempotent); một message đã ack nhưng chưa ghi thì mất.",
            "**Web server sở hữu signal.** uvicorn (và gunicorn) tự xử lý SIGTERM, ngừng nhận kết nối, chờ các request đang mở tối đa `--timeout-graceful-shutdown`, rồi chạy phần shutdown trong lifespan của FastAPI. Hãy đặt phần dọn dẹp sau `yield`, không đặt trong signal handler của riêng bạn.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
async def main():
    loop = asyncio.get_running_loop()
    stop = asyncio.Event()
    loop.add_signal_handler(signal.SIGTERM, stop.set)
    loop.add_signal_handler(signal.SIGINT, stop.set)
    async with Queue.connect(QUEUE_URL) as source, Database.connect(DB_URL) as db:
        result = await run_worker(source, db.write_location, stop, concurrency=8, grace=20)
        log.info("worker stopped, %d handlers cancelled", len(result["cancelled"]))

asyncio.run(main())`, "worker/main.py"),
        code("python", `
async def run_worker(source, handle, stop, *, concurrency, grace):
    slots = asyncio.Semaphore(concurrency)
    in_flight, cancelled = set(), []
    stop_wait = asyncio.create_task(stop.wait())

    async def work(message):
        try:
            await handle(message)
            await source.ack(message["id"])        # only after the write
        except asyncio.CancelledError:
            cancelled.append(message["id"])
            raise
        finally:
            slots.release()

    while True:
        get = asyncio.ensure_future(source.get())
        finished, _ = await asyncio.wait({get, stop_wait}, return_when=asyncio.FIRST_COMPLETED)
        if get not in finished:
            get.cancel()
            break
        await slots.acquire()
        task = asyncio.create_task(work(get.result()))
        in_flight.add(task)
        task.add_done_callback(in_flight.discard)

    if in_flight:
        await asyncio.wait(set(in_flight), timeout=grace)
    leftovers = list(in_flight)
    for task in leftovers:
        task.cancel()
    await asyncio.gather(*leftovers, return_exceptions=True)
    stop_wait.cancel()
    return {"cancelled": sorted(cancelled)}`, "worker/consumer.py"),
        code("yaml", `
spec:
  template:
    spec:
      terminationGracePeriodSeconds: 30     # grace=20 in the worker leaves 10 s for the final flush`, "k8s/courier-worker.yaml"),
        callout("info", "Vì sao dùng event, chứ không làm việc trong handler",
            "Một signal handler được thêm bằng `add_signal_handler` chạy như một callback bình thường trên loop, nhưng nó không thể `await`. Set một event giữ logic shutdown trong code async thông thường mà bạn kiểm thử được bằng cách tự set event đó, và đó chính xác là điều thử thách làm."),

        h2("Kiểm chứng"),
        code("bash", `
kubectl -n rice-rocket rollout restart deployment/courier-worker
kubectl -n rice-rocket logs -f deploy/courier-worker --tail 3
# 13:10:02 SIGTERM received, draining 6 handlers
# 13:10:03 worker stopped, 0 handlers cancelled
kubectl -n rice-rocket get pod -l app.kubernetes.io/name=courier-worker \\
  -o jsonpath='{range .items[*]}{.status.containerStatuses[0].lastState.terminated.exitCode}{"\\n"}{end}'
# 0      (not 137: the worker exited before SIGKILL)`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một shell làm PID 1.** `CMD python -m worker` ở dạng shell chạy `/bin/sh -c`, thứ không chuyển tiếp SIGTERM cho Python. Hãy dùng dạng exec (`CMD [\"python\", \"-m\", \"worker\"]`) hoặc một init như `tini`; bài 1 của khóa học Docker cho thấy cùng vấn đề này.",
            "**Handler nuốt việc hủy.** Một `try/except BaseException` bên trong `handle` biến `task.cancel()` thành no-op và lượt drain đụng phải SIGKILL. Hãy để `CancelledError` lan lên sau khi dọn dẹp.",
            "**Grace bằng đúng khoảng ân hạn của pod.** `grace=30` với `terminationGracePeriodSeconds: 30` không chừa thời gian nào cho việc hủy và flush; hãy giữ một khoảng dự trữ và cảnh báo khi có exit code 137.",
        ]),

        challenge("chal_quiz_pas_191"),
        p("Giờ hãy viết consumer biết tắt đúng cách. Trình soạn thảo chứa `worker.py` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại lỗi của các bản sửa đầu tiên. Chạy code phát các lần deploy trên đồng hồ của asyncio: message tới, SIGTERM set `stop`, và Kubernetes kill process nếu nó chưa thoát kịp."),
        challenge("chal_coding_pas_192"),
    ],
});
