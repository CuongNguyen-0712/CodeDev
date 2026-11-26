// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: trình tạo tải bị coordinated omission",
    description:
        "Một trợ lý AI đã viết script báo cáo cho bài kiểm thử tải tốc độ cố định. Nó đo mỗi request từ lúc request được gửi đi, và báo cáo ghi p99 30 ms trong khi API khựng 2,4 s mỗi 30 giây. Bạn sẽ học coordinated omission là gì, vì sao một công cụ vòng lặp kín bỏ sót các mẫu chậm còn một công cụ tốc độ cố định đo từ thời điểm gửi thực tế thì che giấu chúng, vì sao độ trễ phải được đo từ thời điểm gửi dự kiến, vì sao các phép hiệu chỉnh sau khi chạy chỉ là xấp xỉ, và cách review code đo lường do AI viết bằng một lần khựng được chèn vào.",

    scenario: {
        role: "Kỹ sư QA / hiệu năng kiêm người review code, nền tảng học CodeDev",
        problem:
            "Bài kiểm thử tải tốc độ cố định của POST /api/submissions ở 340 request mỗi giây trả về màu xanh: p99 29,8 ms, 480 request vượt 2 s trên tổng số 306.000. Một tuần sau, trong một buổi tổng duyệt với 300 giám thị đóng vai người học, vài người trong số họ báo rằng nút Nộp bài \"treo hai ba giây cứ mỗi nửa phút\". Log của API cho thấy job tính lại bảng xếp hạng giữ một lock trên bảng scores trong 2,4 s mỗi 30 s. Bài kiểm thử tải đã chạy với cùng job đó được bật. Script báo cáo tính ra những con số xanh do một trợ lý AI viết.",
    },

    content: [
        h2("1. Sự cố: một báo cáo nhất quán với chính nó"),
        p("Trình tạo tải là một công cụ nhỏ tự viết với lịch cố định (một mô hình mở, bài 2.1): request seq đến hạn tại start + seq x interval, nó dùng một pool 16 kết nối, và nó ghi một hàng cho mỗi request khi response đến. Lập trình viên nhờ một trợ lý viết phần phân tích:"),
        code("text", `
Write analyze(run) in Python for the log of our fixed-rate load test. The generator sends
request seq (0, 1, 2, ...) at start_ms + seq * interval_ms and logs [seq, sent_ms, done_ms]
for each request when its response arrives. Report the number of requests, p50, p95, p99
and max latency in ms (nearest-rank percentiles, rounded to 1 decimal), and how many
requests took longer than target_ms. Reject an interval_ms or target_ms that is not > 0.`, "prompt to the AI assistant"),
        p("Câu trả lời gọn gàng, có docstring cho hàm percentile và một phép validate mà prompt yêu cầu:"),
        code("python", `
def latencies_ms(run):
    # Latency of a request = when its response arrived - when it was sent.
    return [done_ms - sent_ms for _seq, sent_ms, done_ms in run["requests"]]


def analyze(run):
    if run["interval_ms"] <= 0 or run["target_ms"] <= 0:
        return {"error": "interval_ms and target_ms must be > 0"}
    values = sorted(latencies_ms(run))
    return {
        "requests": len(values),
        "p50": one_decimal(percentile(values, 50)),
        "p95": one_decimal(percentile(values, 95)),
        "p99": one_decimal(percentile(values, 99)),
        "max": one_decimal(values[-1] if values else None),
        "over_target": sum(1 for v in values if v > run["target_ms"]),
    }`, "AI-generated report script (excerpt)"),
        p("Người review đã đối chiếu hàm percentile với định nghĩa của khóa học, chạy script trên hai log cũ, so sánh p50 với histogram của chính API rồi phê duyệt. Mọi phép kiểm tra đều đạt vì mọi phép kiểm tra đều nhìn vào những lần chạy không có lần khựng nào. Comment ở hàm đầu tiên nói thẳng ra sai lầm, và nó đọc lên như một định nghĩa."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Lần chạy: 340 request mỗi giây trong 15 phút (306.000 request), 16 kết nối, và job bảng xếp hạng làm mọi bài nộp tạm dừng 2,4 s mỗi 30 s. Đây là báo cáo, và cùng log đó được phân tích từ thời điểm mỗi request **đến hạn**:"),
        code("text", `
                     requests    p50       p95         p99        max        over 2 s
done - sent          306,000   21.0 ms    29.1 ms     29.8 ms   2,429.9 ms      480
done - intended      306,000   22.5 ms  1,596.2 ms  2,259.6 ms  2,429.9 ms    7,825`, "same log, two clocks"),
        p("Giá trị max giống hệt nhau: những request đang bay (in flight) khi lock được lấy thực sự đã mất 2,4 s. Mọi thứ nằm giữa p50 và max đều khác, và kết luận lật từ \"thấp hơn nhiều so với mục tiêu 2 s\" thành \"p99 vượt mục tiêu\". Để thấy vì sao, hãy nhìn vài hàng quanh một lần tạm dừng (interval 2,94 ms, tạm dừng từ 12.000 đến 14.400 ms):"),
        code("text", `
  seq | due (intended) |  sent_ms  |  done_ms  | done - sent | done - due
 4080 |      12000.0   |  12000.0  |  14418.3  |    2418.3   |   2418.3   <- 16 of these: every connection is stuck
 4096 |      12047.1   |  14411.6  |  14431.0  |      19.4   |   2383.9   <- due during the pause, sent after it
 4500 |      13235.3   |  14931.6  |  14953.3  |      21.7   |   1718.0
 4900 |      14411.8   |  15462.5  |  15484.9  |      22.4   |   1073.1   <- due after the pause, still in the backlog`, "excerpt of the log, with the due time added"),
        p("Một khi 16 kết nối bị kẹt, trình tạo tải không thể gửi. Khi lock được nhả, nó gửi lượng tồn đọng nhanh hết mức các kết nối rảnh ra, và server trả lời mỗi request trong khoảng 20 ms. Đo từ thời điểm gửi, hàng trăm request đó trông nhanh. Một người học bấm Nộp bài lúc 12.047 ms đã chờ tới 14.431 ms: 2,4 s."),

        h2("3. Ý tưởng cốt lõi: coordinated omission"),
        p("Gil Tene đặt tên cho hiệu ứng này là **coordinated omission**: hệ thống đo phối hợp với hệ thống được kiểm thử và bỏ sót đúng những phép đo lẽ ra cho thấy vấn đề. Nó có hai dạng."),
        bullets([
            "**Công cụ vòng lặp kín bỏ sót các mẫu.** wrk, ab, một vòng lặp VU: mỗi kết nối chỉ gửi request tiếp theo sau response trước đó. Trong một lần khựng không ai gửi gì, nên công cụ ghi một nhúm mẫu chậm (một mẫu mỗi kết nối) thay vì hàng trăm request mà người dùng thật hẳn đã gửi và phải chờ. Các percentile của nó mô tả trải nghiệm của công cụ, không phải của người dùng.",
            "**Công cụ tốc độ cố định bấm đồng hồ muộn thì che giấu việc xếp hàng.** Lịch đúng, các mẫu có đủ, nhưng đồng hồ của mỗi request bắt đầu khi công cụ xoay xở gửi được nó. Thời gian chờ một kết nối rảnh là độ trễ xếp hàng mà một người dùng thật sẽ cảm nhận, và nó biến mất khỏi các con số. Đó chính là script của trợ lý.",
        ]),
        p("Bản sửa giống nhau cho cả hai: **đo mỗi request từ thời điểm gửi dự kiến của nó**, thời điểm mà lịch (quá trình đến) nói rằng nó tồn tại. Trong một mô hình mở, request là một người học đã bấm Nộp bài; thời gian chờ của người học đó bắt đầu từ cú bấm, dù connection pool của công cụ có rảnh hay không."),
        h3("Các công cụ làm gì (kiểm tra tài liệu hiện hành)"),
        bullets([
            "**wrk2** giữ một tốc độ request không đổi và ghi độ trễ từ thời điểm mỗi request lẽ ra phải được gửi, và đó là lý do nó được fork từ wrk.",
            "**Các executor arrival-rate của k6** bắt đầu iteration đúng lịch chừng nào còn một VU rảnh. Khi không còn VU nào, iteration không được chạy muộn: nó được đếm vào dropped_iterations. Một dropped_iterations khác không nghĩa là thiếu mẫu, nên hãy coi đó là một lần chạy không hợp lệ, không phải một chú thích cuối trang.",
            "**HdrHistogram** cung cấp một phép hiệu chỉnh sau khi chạy (ghi với một interval kỳ vọng), thêm các mẫu tổng hợp cho những khoảng trống. Nó giả định một tốc độ không đổi và một kiểu vòng lặp kín, nên nó là một xấp xỉ; ghi lại thời điểm dự kiến thì chính xác.",
        ]),
        callout("info", "Khi done - sent là con số trung thực",
            "Trong một hệ thống thực sự đóng, client đúng là có chờ trước khi gửi thêm: các worker chấm bài của CodeDev lấy một job, chạy nó, rồi lấy job tiếp theo. Với chúng, thời gian mỗi job tính từ lúc job được lấy là metric đúng, còn độ trễ hàng đợi thuộc về một metric riêng (tuổi của job tại thời điểm được lấy, bài 3.2). Sai lầm là áp đồng hồ của hệ thống đóng vào một hệ thống mở gồm những người học độc lập."),

        challenge("chal_quiz_qpr_231"),

        h2("4. Ví dụ chi tiết: ghi thời điểm dự kiến ở nơi biết nó"),
        p("Bản sửa đáng tin cậy nhất nằm ở trình tạo tải: nó biết lịch, nên nó có thể ghi thời điểm đến hạn bên cạnh thời điểm gửi. Một bộ gửi tốc độ cố định tối giản bằng asyncio (một ví dụ, không thay thế cho một công cụ thật):"),
        code("python", `
import asyncio, time

async def fixed_rate(send, rate_per_s, duration_s, connections):
    pool = asyncio.Semaphore(connections)
    t0 = time.monotonic()
    rows, tasks = [], []

    async def one(seq, due):
        async with pool:                      # may wait here: that wait is part of the latency
            sent = time.monotonic()
            status = await send()
            done = time.monotonic()
        rows.append({"seq": seq, "due_ms": (due - t0) * 1000, "sent_ms": (sent - t0) * 1000,
                     "done_ms": (done - t0) * 1000, "status": status})

    for seq in range(int(rate_per_s * duration_s)):
        due = t0 + seq / rate_per_s
        await asyncio.sleep(max(0.0, due - time.monotonic()))
        tasks.append(asyncio.create_task(one(seq, due)))   # never waits for earlier responses
    await asyncio.gather(*tasks)
    return rows`, "fixed_rate.py"),
        p("Hai chi tiết gánh cả ý tưởng. Vòng lặp xếp lịch mỗi request vào thời điểm đến hạn của nó và không bao giờ chờ response, nên một lần khựng không thể làm chậm lịch. Và hàng giữ lại thời điểm đến hạn, nên mọi phép phân tích đều có thể bấm đồng hồ từ đó. Khoảng chênh sent_ms - due_ms đáng được vẽ riêng: nó cho thấy khi nào chính trình tạo tải là nút thắt cổ chai."),

        h2("5. Review code đo lường do AI viết"),
        p("Một script phân tích không bao giờ thất bại ầm ĩ: nó luôn in ra những con số nghe hợp lý. Hãy review nó bằng danh sách này:"),
        numbered([
            "**Đồng hồ bắt đầu ở đâu?** Tìm phép trừ định nghĩa độ trễ. Với một bài kiểm thử mô hình mở, điểm bắt đầu phải là thời điểm dự kiến (đến hạn), không phải thời điểm gửi thực tế và không phải thời điểm hàng được ghi log.",
            "**Những field đầu vào nào bị bỏ qua?** Trợ lý đã validate interval_ms, rồi không hề dùng nó trong độ trễ. Một đầu vào được prompt mô tả nhưng bị code bỏ qua là một câu hỏi cần đặt ra.",
            "**Nó có giả định một thứ tự không?** Log được ghi khi request hoàn thành, nên các hàng không theo thứ tự seq. Code dùng vị trí của hàng làm số thứ tự chỉ chạy đúng trên những lần chạy không có request chậm.",
            "**Kiểm thử nó trên một lần chạy có lần khựng đã biết.** Các lần chạy khỏe mạnh không phân biệt được hai đồng hồ. Hãy chèn một lần tạm dừng và kiểm tra rằng báo cáo cho thấy nó: với một lần tạm dừng P giây ở tốc độ r mỗi giây, khoảng r x P request đến hạn trong lúc đó, và chúng chờ trung bình khoảng P / 2 hoặc hơn.",
            "**Đếm đối chiếu với lịch.** Số hàng phải bằng tốc độ x thời lượng; ít hơn nghĩa là có mẫu bị bỏ sót (vòng lặp kín hoặc iteration bị rơi), và không percentile nào tính từ chúng là hợp lệ.",
        ]),
        p("Thử thách đưa cho bạn script của trợ lý. Các ca kiểm thử công khai của nó là những lần chạy mà mọi request được gửi đúng giờ, và chúng đạt. Các ca kiểm thử ẩn phát lại những lần chạy đã ghi sẵn có lần khựng: một kết nối đứng sau một response chậm, một lần server tạm dừng 1,2 s với 8 kết nối, và một lần chạy có các hàng được ghi theo thứ tự hoàn thành với thời điểm bắt đầu khác 0."),

        challenge("chal_coding_qpr_232"),

        h2("6. Cách kiểm chứng cách sửa"),
        bullets([
            "**Một lần khựng được chèn vào trên staging.** Cố ý giữ lock (ví dụ một transaction giữ lock trên bảng scores trong 2 s, hoặc một lỗi độ trễ chèn vào ở một proxy như Toxiproxy) vào một thời điểm đã biết, và kiểm tra rằng báo cáo đã sửa đặt khoảng tốc độ x thời gian tạm dừng request lên trên mức độ trễ bình thường.",
            "**Hai đồng hồ cạnh nhau.** Báo cáo done - sent và done - due cùng nhau cho một lần chạy. Trên một lần chạy khỏe mạnh chúng khớp nhau; khi chúng tách xa, phần chênh lệch là thời gian xếp hàng phía trình tạo tải mà người dùng hẳn đã cảm nhận.",
            "**Đối chiếu chéo với server.** Histogram độ trễ của chính API cũng không thấy thời gian chờ phía client, nên nó khớp với done - sent. Một chênh lệch giữa các con số phía client đã hiệu chỉnh và các con số phía server là điều được lường trước khi có lần khựng, và nó cho bạn biết độ trễ xảy ra trước khi request tới API: trong trình tạo tải, load balancer hoặc connection pool.",
            "**Số hàng so với lịch, và dropped_iterations bằng không,** trước khi bất kỳ percentile nào đi vào báo cáo.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Bấm đồng hồ từ thời điểm gửi thực tế trong một bài kiểm thử mô hình mở.** Cách nhận ra: p99 gần với p50 trong khi max tính bằng giây, và log của server cho thấy các lần tạm dừng.",
            "**Tin percentile của một công cụ vòng lặp kín cho độ trễ mà người dùng cảm nhận.** Cách nhận ra: số request thấp hơn hẳn tốc độ x thời lượng, hoặc số request mỗi giây tụt xuống đúng trong các lần khựng.",
            "**Dùng vị trí của hàng làm số thứ tự.** Cách nhận ra: log được ghi khi request hoàn thành; sắp xếp một lần chạy có khựng theo thời điểm done và các vị trí không còn khớp với cột seq.",
            "**Vá các con số sau khi chạy.** Cách nhận ra: các mẫu tổng hợp thêm vào một histogram làm đổi số request; hãy ưu tiên ghi thời điểm đến hạn, và nếu buộc phải hiệu chỉnh thì nói rõ trong báo cáo.",
            "**Chỉ review code đo lường trên những lần chạy khỏe mạnh.** Cách nhận ra: không bài kiểm thử nào trong buổi review chứa một lần khựng, nên hai đồng hồ chưa bao giờ khác nhau.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Coordinated omission là một hệ thống đo chậm lại cùng với hệ thống được kiểm thử: công cụ vòng lặp kín bỏ sót các mẫu chậm, công cụ tốc độ cố định bấm đồng hồ từ thời điểm gửi thực tế thì che giấu độ trễ xếp hàng.",
            "Trong một bài kiểm thử mô hình mở, hãy đo mỗi request từ thời điểm gửi dự kiến của nó; giữ thời điểm đến hạn trong log, giữ số iteration bị rơi bằng không, và coi các phép hiệu chỉnh sau khi chạy là xấp xỉ.",
            "Review code đo lường do AI viết bằng cách tìm xem đồng hồ bắt đầu ở đâu, nó bỏ qua đầu vào nào và giả định thứ tự nào, và bằng cách chạy nó trên một log có lần khựng đã biết được chèn vào.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "wrk2 README: thông lượng không đổi và độ trễ đo từ thời điểm bắt đầu dự kiến - https://github.com/giltene/wrk2",
            "Gil Tene: How NOT to Measure Latency (bài nói), và tài liệu HdrHistogram về việc ghi với một interval kỳ vọng",
            "Tài liệu Grafana k6: các executor arrival-rate và dropped_iterations - https://grafana.com/docs/k6/latest/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy công cụ tạo tải mà team của bạn dùng và tìm hiểu, từ tài liệu của nó và từ một bài kiểm thử, đồng hồ độ trễ của nó bắt đầu ở đâu. Chạy nó với một endpoint cục bộ sleep 2 s cứ mỗi 20 s một lần, ở một tốc độ cố định, và so sánh p99 của nó với mức bạn kỳ vọng từ tốc độ x thời gian tạm dừng. Nếu nó hụt, hãy thêm thời điểm đến hạn vào log và làm lại phần phân tích, hoặc chuyển sang một công cụ đo từ thời điểm dự kiến."),
    ],
});
