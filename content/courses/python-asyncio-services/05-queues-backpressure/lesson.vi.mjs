// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Hàng đợi và backpressure",
    description:
        "Bộ nạp event đơn hàng của Rice Rocket đọc stream nhanh gấp mười lần tốc độ warehouse ghi được, đệm phần chênh lệch trong một hàng đợi không giới hạn và bị OOMKilled. Bạn sẽ học producer/consumer với `asyncio.Queue`: một buffer có giới hạn làm producer chậm lại, một nhóm worker cố định, `task_done` trong `finally`, và cách tắt theo kiểu drain (xả hết) rồi mới dừng, không làm mất gì và không để lại gì còn chạy.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Một worker sao chép event đơn hàng từ event stream vào kho dữ liệu phân tích (warehouse). Trong một đợt warehouse chậm, bộ nhớ của nó leo từ 200 MB lên 2 GB trong hai mươi phút và Kubernetes kill pod; sau một bản sửa, nó bị treo ngay ở event đầu tiên mà warehouse từ chối.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
$ kubectl -n rice-rocket describe pod event-loader-7c9d5-x2kq4 | grep -A3 "Last State"
    Last State:  Terminated
      Reason:    OOMKilled
      Exit Code: 137
$ kubectl -n rice-rocket logs event-loader-7c9d5-x2kq4 --previous | tail -2
queue size 184,220  written/s 40  read/s 400
queue size 186,950  written/s 38  read/s 410`, "terminal"),
        bullets([
            "Stream đưa tới khoảng 400 event mỗi giây; bốn writer chỉ xử lý được khoảng 40 trong lúc warehouse chậm.",
            "`asyncio.Queue()` không có giới hạn, nên mọi event đã đọc mà chưa ghi đều nằm lại trong bộ nhớ.",
            "Phiên bản tiếp theo chỉ gọi `queue.task_done()` sau một lần ghi thành công: event bị từ chối đầu tiên khiến `queue.join()` chờ mãi mãi.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Producer/consumer với một hàng đợi.** Một task đọc nguồn và `put` các phần tử; N task worker `get` và xử lý chúng. N là giới hạn concurrency của bạn, giống semaphore ở bài trước, nhưng dành cho một stream mà bạn không thể khởi động thành một lô.",
            "**Hàng đợi có giới hạn chính là backpressure.** `asyncio.Queue(maxsize=50)`: khi hàng đợi đầy, `await queue.put(item)` chờ cho tới khi một worker lấy đi một phần tử. Producer chậm lại theo nhịp của worker, và bộ nhớ giữ tối đa `maxsize` phần tử cộng thêm một phần tử cho mỗi worker.",
            "**`task_done` cho mọi `get`.** `queue.join()` chờ cho tới khi mọi phần tử đã put được đánh dấu là xong. Hãy gọi `queue.task_done()` trong `finally`, để một phần tử bị lỗi cũng được tính; ghi lại lỗi đó (danh sách hoặc topic dead-letter) thay vì làm mất nó.",
            "**Drain, rồi mới dừng.** Khi nguồn đã cạn, `await queue.join()` chờ các phần tử còn lại; sau đó hủy các worker (chúng chờ `get()` mãi mãi) và await chúng bằng `asyncio.gather(..., return_exceptions=True)`. Hủy trước sẽ làm rơi mọi thứ còn trong hàng đợi. Python 3.13 thêm `Queue.shutdown()` như một cách khác để kết thúc các worker.",
            "**Đo buffer.** Export kích thước hàng đợi cùng tốc độ đọc và tốc độ ghi. Hàng đợi luôn đầy nghĩa là consumer là nút cổ chai; nguồn chậm với hàng đợi rỗng nghĩa là ngược lại.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
async def run_pipeline(source, sink, workers=4, maxsize=50):
    queue = asyncio.Queue(maxsize=maxsize)
    written, dead = 0, []

    async def writer():
        nonlocal written
        while True:
            event = await queue.get()
            try:
                await sink.write(event)
                written += 1
            except SinkError:
                dead.append(event["id"])
            finally:
                queue.task_done()

    tasks = [asyncio.create_task(writer()) for _ in range(workers)]
    async for event in source:
        await queue.put(event)
    await queue.join()
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    return {"written": written, "dead": dead}`, "app/event_loader.py"),
        p("Với một stream consumer thật, backpressure đi xa thêm một bước: trong lúc hàng đợi đầy, bộ nạp ngừng lấy dữ liệu từ stream, và broker giữ các event chưa đọc thay cho bộ nhớ của pod."),
        callout("info", "maxsize nên lớn bao nhiêu?",
            "Đủ lớn để san phẳng các đợt dồn dập ngắn, để worker không bao giờ phải chờ một hàng đợi rỗng, và đủ nhỏ để một buffer đầy vẫn nằm thoải mái trong giới hạn bộ nhớ của pod. Vài giây của tốc độ ghi bình thường là điểm khởi đầu tốt; ở đây là 50 event với tốc độ 40 mỗi giây."),

        h2("Kiểm chứng"),
        code("bash", `
python -m app.event_loader --replay fixtures/lunch-peak.jsonl --warehouse slow
# read 24,000  written 23,998  dead 2 (e7, e40)
# queue size max 50  memory max 214 MB
kubectl -n rice-rocket top pod -l app=event-loader
# NAME                         CPU   MEMORY
# event-loader-6f8b9-kd2w1     120m  216Mi`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một worker chết vì lỗi bất ngờ.** Một exception thoát khỏi vòng lặp của worker sẽ kết thúc task đó trong im lặng và pipeline chạy thiếu một writer, rồi treo ở `join()` khi writer cuối cùng chết. Hãy bắt những gì bạn lường trước bên trong vòng lặp và để TaskGroup hoặc một supervisor đưa phần còn lại ra ánh sáng.",
            "**`put_nowait` để \"tránh blocking\".** Trên một hàng đợi đầy nó raise `QueueFull`; code bắt lỗi rồi bỏ phần tử đi sẽ biến backpressure thành mất dữ liệu trong im lặng. Hãy dùng `await queue.put` trừ khi việc bỏ dữ liệu là chính sách đã được ghi rõ.",
            "**Mỗi phần tử một task thay vì dùng worker.** `create_task(write(event))` cho mọi event đọc được sẽ đưa sự tăng trưởng không giới hạn quay lại, lần này dưới dạng task. Hãy giữ số worker cố định.",
        ]),

        p("Giờ hãy viết `run_pipeline`. Trình soạn thảo bắt đầu với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh lặp lại các phiên bản đã bị OOMKilled, bị treo hoặc làm rơi event. Chạy code stream các event trên một đồng hồ mô phỏng vào một warehouse chậm và báo cáo số event nhiều nhất bị giữ trong bộ nhớ cùng một lúc."),
        challenge("chal_coding_pas_152"),
    ],
});
