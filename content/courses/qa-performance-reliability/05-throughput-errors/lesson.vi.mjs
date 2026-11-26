// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Thông lượng & tỷ lệ lỗi từ log kiểm thử tải",
    description:
        "Một báo cáo kiểm thử tải ghi 341,8 request mỗi giây và 0,41% lỗi, PASS. Cùng log đó, đọc lại, cho thấy thực tế chỉ 321 bài nộp mỗi giây được chấp nhận, 5% bị rate limiter từ chối và một script kiểm thử gửi token đã hết hạn. Bạn sẽ học cách tính thông lượng và tỷ lệ lỗi từ log thô của một bài kiểm thử tải: window nào, timestamp nào, thông lượng đưa vào so với thông lượng được phục vụ, và vì sao 5xx, timeout, 429 và các 4xx khác là bốn tín hiệu khác nhau phải được đếm riêng và theo từng endpoint.",

    scenario: {
        role: "Kỹ sư QA / hiệu năng, nền tảng học CodeDev",
        problem:
            "Sau buổi tổng duyệt theo mô hình mở (bài 2.1), script báo cáo in ra \"POST /api/submissions: 341.8 req/s, error rate 0.41%, PASS\". Release manager đã phê duyệt. Trong buổi tổng duyệt tiếp theo với người học thật, nút Nộp bài hiện \"Quá nhiều yêu cầu, vui lòng thử lại\" với khoảng một trong hai mươi người học, và worker nộp bài chấp nhận ít bài nộp mỗi phút hơn báo cáo đã hứa. Log thô của bài kiểm thử tải vẫn còn trên máy tạo tải.",
    },

    content: [
        h2("1. Sự cố: hai con số trả lời sai câu hỏi"),
        p("Script báo cáo dài 15 dòng. Phần lõi của nó:"),
        code("python", `
rows = [r for r in read_log("run-2026-10-20.jsonl") if r["status"]]      # skip rows without a status
rows = [r for r in rows if WINDOW_START <= r["done_ms"] < WINDOW_END]   # steady state, 900 s
throughput = len(rows) / 900
error_rate = sum(1 for r in rows if r["status"] >= 500) / len(rows)`, "report.py (before)"),
        p("Từng dòng trông hợp lý. Gộp lại, chúng trả lời một câu hỏi không ai hỏi: bao nhiêu response đã đến trong window, với các request không bao giờ nhận được response bị vứt đi và mọi status dưới 500 được coi là ổn. Đọc lại với window steady state và mọi nhóm status, cùng log đó nói:"),
        code("text", `
POST /api/submissions, steady-state window 10:05:00-10:20:00 (900 s), requests SENT in the window
 status              requests      share
 201 Created          289,350     93.90%
 429 Too Many Req.     15,120      4.91%
 401 Unauthorized       1,890      0.61%
 503 Unavailable        1,260      0.41%
 0 (no response)          540      0.18%
 total                308,160
offered throughput:  308,160 / 900 = 342.4 requests/s
served throughput:   289,350 / 900 = 321.5 submissions/s accepted
server error rate:   (1,260 + 540) / 308,160 = 0.58%`, "the same log, re-analysed"),
        p("Ba điều báo cáo đã che giấu. Rate limiter từ chối gần 5% bài nộp: hành vi bảo vệ đúng đắn, nhưng không phải năng lực xử lý. 1.890 request thất bại với 401 vì 400 trong số 5.000 tài khoản kiểm thử có token hết hạn trong lúc chạy: một bài kiểm thử hỏng, không phải một API hỏng. Và 540 request hoàn toàn không nhận được response đã bị `if r[\"status\"]` lặng lẽ bỏ đi, vì trình tạo tải ghi status 0 cho chúng."),

        h2("2. Đọc bằng chứng: một log kiểm thử tải chứa những gì"),
        p("Bạn cần một hàng cho mỗi request, và các công cụ đưa nó cho bạn theo những cách khác nhau: k6 ghi các hàng theo từng request bằng output CSV và JSON, các file CSV của Locust chứa số liệu thống kê tổng hợp (muốn có hàng theo từng request thì cần một listener trên request event của nó), còn wrk2 chỉ in số liệu tổng hợp; hãy kiểm tra tài liệu hiện hành để biết chính xác các cột, nhưng bạn cần bốn thứ cho mỗi request, và bạn nên biết mình đang có timestamp nào:"),
        code("json", `
{"sent_ms": 305012, "endpoint": "POST /api/submissions", "status": 201, "duration_ms": 412}
{"sent_ms": 305014, "endpoint": "GET /api/leaderboard",  "status": 200, "duration_ms": 37}
{"sent_ms": 305019, "endpoint": "POST /api/submissions", "status": 429, "duration_ms": 4}
{"sent_ms": 295871, "endpoint": "POST /api/submissions", "status": 0,   "duration_ms": 10000}`, "run-2026-10-20.jsonl, rows in completion order"),
        p("Hàng cuối được gửi sớm hơn gần 10 s so với các hàng quanh nó: log được ghi khi một request hoàn thành, và request đó đã chờ hết timeout 10 s của client. Timestamp của một công cụ là thời điểm gửi hay thời điểm hoàn thành có ý nghĩa với mọi window bạn cắt; nếu tài liệu không rõ, hãy kiểm tra một request chậm: timestamp của nó trừ đi thời lượng của nó phải rơi đúng vào lịch."),

        h2("3. Ý tưởng cốt lõi: một tốc độ là một số đếm, một window và một định nghĩa"),
        h3("Window"),
        p("Thông lượng là số request trong một window chia cho độ dài của window. Với một bài kiểm thử có profile, window là **steady state** (bài 2.1): các đoạn ramp chạy ở tốc độ thấp hơn theo thiết kế, nên tính cả chúng là đo profile chứ không phải đo hệ thống. Hãy chia cho độ dài của window, không phải cho khoảng thời gian giữa hàng đầu tiên và hàng cuối cùng."),
        h3("Timestamp nào quyết định window"),
        p("Hãy đếm một request vào window khi nó được **gửi** bên trong window. Trong một bài kiểm thử mô hình mở, thời điểm gửi chính là lượt đến: đó là thứ profile kiểm soát. Đếm theo thời điểm hoàn thành đẩy các request chậm sang những window sau: khi hệ thống chậm lại, số lượt hoàn thành tụt lại sau số lượt đến, nên một thông lượng tính theo thời điểm hoàn thành trông mượt mà trong khi một hàng đợi đang dài ra, và các request bị timeout ở cuối window trôi sang ramp-down. Chỉ dùng thời điểm hoàn thành cho câu hỏi \"hệ thống làm xong việc nhanh đến đâu\", và nói rõ điều đó."),
        h3("Thông lượng đưa vào và thông lượng được phục vụ"),
        bullets([
            "**Thông lượng đưa vào (offered throughput)** = mọi request được gửi trong window / số giây của window. Nó kiểm tra rằng trình tạo tải đã chạy đúng profile (nó phải khớp với tốc độ target).",
            "**Thông lượng được phục vụ (served throughput, goodput)** = số request thành công / số giây của window. Đây là con số năng lực xử lý: vào ngày thi, đó là số bài nộp được chấp nhận mỗi giây.",
        ]),
        p("Hãy báo cáo cả hai. Khi chúng tách xa nhau, phần chênh lệch gồm các request bị từ chối, thất bại và timeout, và bước tiếp theo là nói rõ loại nào."),
        h3("Bốn nhóm \"không OK\""),
        bullets([
            "**5xx: server thất bại.** 500, 502, 503, 504. Được đếm là lỗi.",
            "**Không có response (timeout, lỗi kết nối): server thất bại, một cách vô hình.** Nhiều công cụ ghi status 0. Được đếm là lỗi, và còn được đếm riêng: số timeout tăng dần là dấu hiệu rõ nhất của một hàng đợi không bao giờ vơi. Đừng bao giờ bỏ những hàng này.",
            "**429: hệ thống tự bảo vệ.** Rate limiter hoặc load shedder đã từ chối công việc. Không phải server thất bại, và cũng không phải năng lực xử lý: hãy đếm riêng nó là throttled. Tỷ lệ 429 tăng theo tốc độ cho bạn biết limiter nằm ở đâu; mức đó có chấp nhận được hay không là một quyết định sản phẩm.",
            "**Các 4xx khác: nhiều khả năng bài kiểm thử sai.** 401 do token hết hạn, 404 do dữ liệu kiểm thử bị xóa, 422 do một payload API không còn chấp nhận. Hãy đếm chúng là client_errors và sửa bài kiểm thử: những request này bị từ chối trong vài micro giây và làm cả thông lượng lẫn độ trễ trông đẹp hơn thực tế.",
        ]),
        callout("info", "Mặc định của công cụ trộn lẫn các nhóm này",
            "http_req_failed của k6, theo mặc định, tính một request là thất bại khi không có response nào đến hoặc status của nó nằm ngoài 200-399, nên 429 và 401 được tính là thất bại ở đó; bạn có thể đổi quy tắc bằng một response callback (kiểm tra tài liệu hiện hành). Mặc định đó là một chuông báo động hợp lý, không phải một báo cáo: hãy tự tính bốn nhóm trước khi viết kết luận."),
        h3("Theo từng endpoint, rồi mới đến tổng"),
        p("Một con số tổng là một trung bình có trọng số. Bảng xếp hạng phục vụ 120 request rẻ mỗi giây không có lỗi nào trong cùng bài kiểm thử; trộn vào một con số tổng, nó pha loãng 0,58% của endpoint nộp bài xuống còn khoảng 0,4%. Hãy tính mọi con số theo từng endpoint trước; con số tổng dùng để kiểm tra trình tạo tải, không phải để kết luận."),
        p("Khi nào **không** nên báo cáo một window duy nhất: nếu tỷ lệ lỗi hoặc độ trễ có xu hướng trong giai đoạn giữ tải (tăng từng phút), con số tổng của window sẽ lấy trung bình và xóa mất xu hướng. Hãy báo cáo chuỗi số liệu theo từng phút bên cạnh nó, như trong ví dụ chi tiết bên dưới."),

        challenge("chal_quiz_qpr_221"),

        h2("4. Ví dụ chi tiết: tốc độ theo từng phút cho một endpoint"),
        p("Con số tổng của window trả lời \"nó có đạt không\"; một chuỗi số liệu theo từng phút trả lời \"nó có ổn định không\". Script này đọc log dạng JSON-lines, giữ lại một endpoint, chia request vào các bucket theo phút mà chúng được **gửi**, và in tốc độ đưa vào và tốc độ được phục vụ cùng với tỷ lệ lỗi server:"),
        code("python", `
import json
from collections import defaultdict

def per_minute(path, endpoint, start_ms, end_ms):
    buckets = defaultdict(lambda: {"sent": 0, "ok": 0, "server_errors": 0, "throttled": 0})
    with open(path) as log:
        for line in log:
            row = json.loads(line)
            if row["endpoint"] != endpoint or not start_ms <= row["sent_ms"] < end_ms:
                continue
            b = buckets[(row["sent_ms"] - start_ms) // 60_000]
            b["sent"] += 1
            status = row["status"]
            if 200 <= status <= 399:
                b["ok"] += 1
            elif status == 429:
                b["throttled"] += 1
            elif status == 0 or status >= 500:
                b["server_errors"] += 1
    for minute in sorted(buckets):
        b = buckets[minute]
        print(f"min {minute:2d}  offered {b['sent'] / 60:6.1f}/s  served {b['ok'] / 60:6.1f}/s  "
              f"5xx+timeouts {b['server_errors'] / b['sent']:6.2%}  429 {b['throttled'] / b['sent']:6.2%}")

per_minute("run-2026-10-20.jsonl", "POST /api/submissions", 300_000, 1_200_000)`, "per_minute.py"),
        code("text", `
min  0  offered  342.3/s  served  328.9/s  5xx+timeouts  0.02%  429  3.86%
min  1  offered  342.5/s  served  328.6/s  5xx+timeouts  0.03%  429  4.02%
...
min 12  offered  342.4/s  served  315.2/s  5xx+timeouts  1.21%  429  5.73%
min 13  offered  342.4/s  served  311.0/s  5xx+timeouts  1.64%  429  6.11%
min 14  offered  342.5/s  served  309.8/s  5xx+timeouts  1.80%  429  6.32%`, "output (shortened)"),
        p("Tốc độ đưa vào giữ ở 342/s: trình tạo tải đã chạy đúng profile. Thông lượng được phục vụ giảm và lỗi server tăng suốt giai đoạn giữ tải: hệ thống không ổn định ở tốc độ này, điều mà con số tổng 0,58% của 900 giây không cho thấy. Xu hướng đó là đầu vào cho các bài về nút thắt cổ chai ở chương 3."),

        h2("5. Cách kiểm chứng các con số"),
        numbered([
            "**Đối soát số đếm giữa các hệ thống.** Số request trình tạo tải gửi trong window, số request API gateway ghi log trong cùng window, và số hàng được tạo trong bảng submissions phải khớp nhau, chỉ chênh đúng bằng số request thất bại trước khi tới từng tầng. Một chênh lệch bạn không giải thích được nghĩa là một log hỏng hoặc một nhóm bị bỏ sót.",
            "**Tốc độ đưa vào khớp với profile.** Thông lượng đưa vào trong giai đoạn giữ tải phải bằng tốc độ target; nếu thấp hơn, trình tạo tải đã làm rơi iteration (bài 2.1) và mọi con số khác đều đáng ngờ.",
            "**Hàng nào cũng thuộc một nhóm.** Số đếm của các nhóm cộng lại phải bằng số request; phần dư nghĩa là có những status bạn không lường trước.",
            "**Kiểm tra nhanh timestamp.** Với các request chậm nhất, thời điểm gửi cộng thời lượng phải bằng thời điểm hoàn thành trong output khác của công cụ; điều đó xác nhận window của bạn dùng timestamp nào.",
            "**Sửa bài kiểm thử trước khi báo cáo.** Mọi tỷ lệ lỗi client vượt quá vài request đều là một khiếm khuyết của bài kiểm thử: làm mới token, seed lại dữ liệu, chạy lại.",
        ]),
        p("Thử thách cài đặt phần tóm tắt window: theo từng endpoint và tính tổng, thông lượng đưa vào và được phục vụ, tỷ lệ lỗi, timeout, throttled và lỗi client, cho các request được gửi bên trong window steady state."),

        challenge("chal_coding_qpr_222"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Bỏ các hàng không có response.** Cách nhận ra: số hàng của phần phân tích thấp hơn số request của trình tạo tải, và tỷ lệ lỗi không có timeout nào trong đó.",
            "**Tính 429 là được phục vụ, hoặc là lỗi server.** Cách nhận ra: thông lượng được phục vụ cao hơn con số database ghi nhận, hoặc một cảnh báo về \"lỗi\" mà thực ra là rate limiter đang làm việc của nó.",
            "**Chia cho cả lần chạy, hoặc cho khoảng từ timestamp đầu tới timestamp cuối.** Cách nhận ra: thông lượng đưa vào thấp hơn tốc độ target của giai đoạn giữ tải, khoảng bằng tỷ lệ thời gian nằm trong các đoạn ramp.",
            "**Đếm theo thời điểm hoàn thành.** Cách nhận ra: các request chậm nhất hoặc các timeout của window xuất hiện trong ramp-down, và chuỗi thông lượng mượt hơn lịch đến.",
            "**Một con số tổng cho mọi endpoint.** Cách nhận ra: có một endpoint đọc rẻ trong cùng bài kiểm thử; hãy tính riêng endpoint nộp bài và so sánh.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Thông lượng là một số đếm trong window steady state chia cho độ dài của nó; đếm một request theo nơi nó được gửi, và báo cáo thông lượng đưa vào và thông lượng được phục vụ cạnh nhau.",
            "5xx và timeout là server thất bại, 429 là sự bảo vệ, các 4xx khác thường là một bài kiểm thử hỏng: đếm riêng từng nhóm, đừng bao giờ bỏ các hàng không có response.",
            "Tính theo từng endpoint trước, xem xu hướng theo từng phút trước khi tin một con số tổng của window, và đối soát số đếm với API và database.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Grafana k6: built-in metrics (http_reqs, http_req_failed, dropped_iterations), results output, setResponseCallback - https://grafana.com/docs/k6/latest/",
            "RFC 9110, HTTP Semantics: các nhóm status code; RFC 6585: 429 Too Many Requests",
            "wrk2 README: đo ở một thông lượng không đổi - https://github.com/giltene/wrk2",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Xuất kết quả thô theo từng request của bài kiểm thử tải gần nhất của bạn. Từ tài liệu của công cụ và từ một request chậm, hãy tìm hiểu timestamp của nó là thời điểm gửi hay thời điểm hoàn thành. Sau đó tính, chỉ cho giai đoạn giữ tải và theo từng endpoint: thông lượng đưa vào và được phục vụ, và số đếm của 5xx, timeout, 429 và các 4xx khác. So sánh chúng với những gì bản tóm tắt của công cụ và báo cáo gần nhất của bạn đã nói."),
    ],
});
