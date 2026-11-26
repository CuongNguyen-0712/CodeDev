// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Độ trễ, thông lượng & concurrency: ba con số khác nhau",
    description:
        "Một buổi tổng duyệt cho ngày thi đã chạy endpoint nộp bài với 50 rồi 200 người dùng ảo, và bản tóm tắt nói API \"chịu được gấp 4 lần số người dùng\". Không phải vậy: thông lượng vẫn ở mức 340 request mỗi giây và mỗi request phải chờ lâu gấp bốn lần. Bạn sẽ học độ trễ, thông lượng và concurrency mỗi thứ đo cái gì, chúng gắn với nhau thế nào trong một hệ thống ổn định, vì sao lỗi trả về nhanh thổi phồng thông lượng, và cách đối chiếu một bản tóm tắt kiểm thử tải với chính nó trước khi bạn tin nó.",

    scenario: {
        role: "Kỹ sư QA chuẩn bị bài kiểm thử tải cho ngày thi, nền tảng học CodeDev",
        problem:
            "Ngày thi trên CodeDev mang tới mức đỉnh khoảng 340 bài nộp mỗi giây cho POST /api/submissions trên https://api.codedev.test, và mục tiêu là một bài nộp được chấp nhận trong vòng 2 s. Team đã tổng duyệt bằng k6: một lần chạy với 50 người dùng ảo, một lần với 200. Tin nhắn đăng trong kênh release viết: \"Lần chạy 2: gấp 4 lần số người dùng, thông lượng 341 req/s, không có lỗi - chúng ta chịu được 200 người học đồng thời, muốn mở rộng thì thêm người dùng.\" Một product manager sắp lên lịch thi dựa trên câu đó. Trước khi ai làm vậy, bạn được yêu cầu nói rõ hai lần chạy thực sự cho thấy điều gì.",
    },

    content: [
        h2("1. Sự cố: \"gấp 4 lần số người dùng, và nó chịu được\""),
        p("Đây là hai bản tóm tắt k6 mà tin nhắn dựa vào, đã cắt bớt còn những dòng quan trọng. Cả hai lần chạy đều dùng vòng lặp kín (closed loop): mỗi người dùng ảo (VU) gửi một bài nộp, chờ response, rồi gửi ngay bài tiếp theo, không nghỉ ở giữa."),
        code("text", `
# run 1 - 50 VUs, no think time, 120 s steady state
http_req_duration....: avg=147.2ms med=140.3ms p(90)=171.0ms p(95)=183.6ms
http_req_failed......: 0.00%  0 out of 40620
http_reqs............: 40620  338.5/s
vus..................: 50     min=50   max=50

# run 2 - 200 VUs, no think time, 120 s steady state
http_req_duration....: avg=586.9ms med=584.8ms p(90)=640.2ms p(95)=662.5ms
http_req_failed......: 0.00%  0 out of 40920
http_reqs............: 40920  341.0/s
vus..................: 200    min=200  max=200`, "k6 end-of-test summaries"),
        p("Hãy đọc các con số thay vì dòng tiêu đề. Gấp bốn lần số người dùng ảo chỉ tạo ra **thêm 0,7%** request hoàn thành mỗi giây, và request trung vị mất **lâu gấp bốn lần**. API không nhận thêm tải ở lần chạy 2; nó nhận cùng lượng tải và bắt mọi người xếp hàng chờ. \"Không có lỗi\" là đúng nhưng lạc đề: một hàng đợi chưa phải là lỗi cho tới khi nó dài đến mức timeout."),
        callout("info", "Về định dạng output",
            "Bản tóm tắt ở trên theo dạng bản tóm tắt cuối bài kiểm thử của k6. Bố cục chính xác (các dấu chấm, threshold, cách in http_req_failed) thay đổi giữa các phiên bản k6 và các tùy chọn output, nên hãy kiểm tra tài liệu k6 hiện hành cho phiên bản của bạn. Lập luận trong bài này không phụ thuộc vào bố cục."),

        h2("2. Ba con số trả lời ba câu hỏi khác nhau"),
        p("Phần lớn nhầm lẫn trong kiểm thử tải đến từ việc dùng từ này thay cho từ kia. Mỗi từ trả lời câu hỏi riêng và có đơn vị riêng:"),
        bullets([
            "**Độ trễ** (latency, còn gọi là thời gian phản hồi): **một** request mất bao lâu, từ lúc client gửi nó đi cho tới khi nhận được byte cuối cùng của câu trả lời. Đơn vị: mili giây. Nó là thuộc tính của từng request, nên một lần chạy không có một độ trễ mà có hàng chục nghìn độ trễ: một phân phối (bài 1.2 chỉ cách tóm tắt nó).",
            "**Thông lượng** (throughput): bao nhiêu request **hoàn thành** trong một đơn vị thời gian. Đơn vị: request mỗi giây. Hãy nói rõ bạn đếm những request nào: mọi response, hay chỉ những response thành công. Tốc độ của các request thành công thường được gọi là **goodput**.",
            "**Concurrency**: bao nhiêu request **đang bay** (in flight) tại một thời điểm: đã gửi, chưa được trả lời. Đơn vị: một số đếm thuần túy. Trên một window, bạn báo cáo giá trị trung bình của nó.",
        ]),
        p("Bản thân độ trễ có hai phần quan trọng cho mọi thứ về sau trong khóa học này. **Thời gian phục vụ** (service time) là thời gian server thực sự xử lý request. **Thời gian chờ** (waiting time) là thời gian request nằm trong hàng đợi trước khi có ai xử lý nó: trong load balancer, trong connection pool, trong hàng đợi của worker. Client chỉ nhìn thấy tổng của hai phần. Khi một hệ thống bão hòa, thời gian phục vụ giữ nguyên còn thời gian chờ tăng lên."),
        h3("Ba con số gắn với nhau thế nào"),
        p("Trong một hệ thống đang ở steady state (tải không tăng dần và các hàng đợi không dài ra hay vơi đi), ba con số liên hệ với nhau bằng một hệ thức đơn giản, Little's Law, được bài 4.2 trình bày kỹ:"),
        code("text", `
average concurrency  =  throughput  x  average latency
       (requests)       (requests/s)      (seconds)

run 1:   338.5/s x 0.1472 s  =  49.8   ~ 50 VUs
run 2:   341.0/s x 0.5869 s  = 200.1   ~ 200 VUs`, "Little's Law on the two runs"),
        p("Trong một bài kiểm thử vòng lặp kín không có think time, mỗi VU luôn có đúng một request đang bay, nên concurrency chính là số VU. Cả hai lần chạy đều khớp: hai bản tóm tắt nhất quán với nhau. Và giờ câu chuyện đã rõ. API hoàn thành khoảng 340 bài nộp mỗi giây, bất kể có bao nhiêu bài đang chờ. Lần chạy 1 giữ 50 request đang bay; lần chạy 2 giữ 200. Khi thông lượng bị cố định ở năng lực xử lý của server, con số duy nhất có thể tăng khi concurrency tăng là độ trễ: 200 / 341 = 0,587 s."),
        callout("tip", "Dạng cần nhận ra",
            "Concurrency tăng, thông lượng đi ngang, độ trễ tăng theo tỷ lệ: hệ thống đang ở mức năng lực xử lý tối đa và các request dư ra đang xếp hàng. Bài 3.3 tìm điểm uốn bão hòa này trên một đường cong; ở đây chỉ cần thấy nó qua hai lần chạy là đủ."),
        h3("Khi hệ thức không đúng"),
        bullets([
            "**Trong lúc ramp-up và ramp-down**: các hàng đợi đang đầy lên hoặc vơi đi, nên window không ở steady state. Chỉ tính các con số này trên phần ổn định (bài 2.1).",
            "**Trên các window ngắn**: trong một window 1 giây, những request bắt đầu trước nó hoặc kết thúc sau nó làm méo số đếm. Hãy dùng các window dài so với độ trễ.",
            "**Khi trình tạo tải không theo kịp**: nếu CPU của chính trình tạo tải bị bão hòa, nó gửi ít hơn bạn nghĩ và đo thời gian kém chính xác (bài 2.3).",
        ]),

        h2("3. VU không phải là người học"),
        p("Tin nhắn nói \"200 người học đồng thời\". Một VU trong vòng lặp kín không có think time là một cỗ máy nộp lại ngay khoảnh khắc nó nhận được câu trả lời. Một người học thì đọc kết quả, sửa code và nộp sau đó một phút. Hai con số không so sánh được với nhau:"),
        code("text", `
learners online during the exam      20,000
average time between two submits     60 s    (reading, editing, thinking)
arrival rate                         20,000 / 60  =  333 submissions/s

200 VUs, no think time               341 submissions/s`, "two very different kinds of \"concurrent users\""),
        p("Hai mươi nghìn người học và 200 VU tạo ra tốc độ request gần như nhau, nhưng đó không phải cùng một bài kiểm thử. Người học thật không chờ nhau: khi server chậm lại, người học tiếp theo vẫn nộp, nên request tiếp tục đến ở mức 333 mỗi giây trong khi hàng đợi dài ra. 200 VU thì lịch sự chậm lại cùng server, vì mỗi VU chờ câu trả lời của chính nó trước khi gửi request tiếp theo. Đó là một mô hình **đóng** (closed); traffic thật gần với mô hình **mở** (open) hơn. Bài 2.1 chỉ cách thiết kế cả hai, và bài 2.3 cho thấy chuyện gì xảy ra khi một vòng lặp kín che giấu một lần khựng."),
        p("Vì vậy khi ai đó báo cáo một mức năng lực xử lý, hãy yêu cầu nó tính bằng request mỗi giây ở một độ trễ được nêu rõ, không phải bằng \"người dùng\". \"340 bài nộp/s với p95 dưới 200 ms\" thì kiểm tra được. \"200 người dùng\" thì không."),

        h2("4. Lỗi trả về nhanh thổi phồng thông lượng"),
        p("Một tuần sau, sau một thay đổi cấu hình, lần chạy thứ ba thoạt nhìn giống một thắng lợi lớn:"),
        code("text", `
# run 3 - 200 VUs, no think time, 100 s steady state
http_req_duration....: avg=384.6ms med=571.3ms p(90)=638.7ms p(95)=660.9ms
http_req_failed......: 35.00%  18200 out of 52000
http_reqs............: 52000   520.0/s`, "k6 summary, run 3"),
        p("520 request mỗi giây, nhanh hơn bao giờ hết, và thời lượng trung bình giảm từ 587 ms xuống 385 ms. Rồi hãy đọc dòng thứ hai: 35% request thất bại. Giờ API từ chối một phần tải bằng `503 Service Unavailable` sau vài mili giây. Những lần từ chối rẻ tiền đó được tính là request trong `http_reqs` và là những thời lượng rất ngắn trong `http_req_duration`. Goodput là 52.000 x 0,65 / 100 s = **338 bài nộp thành công mỗi giây**: cùng năng lực xử lý như trước, với một phần ba người học nhận về một lỗi."),
        p("Từ chối tải thật nhanh có thể là thiết kế đúng (nó bảo vệ server, bài 5.1), nhưng đó không phải là năng lực xử lý tăng thêm. Hãy báo cáo thông lượng và goodput riêng rẽ, và đừng bao giờ so sánh độ trễ của các lần chạy có tỷ lệ lỗi khác nhau mà không tách chúng theo status."),

        challenge("chal_quiz_qpr_111"),

        h2("5. Ví dụ chi tiết: ba con số từ một log request"),
        p("Các công cụ tạo tải in sẵn những con số này cho bạn, nhưng bạn nên tự tính được chúng từ các bản ghi thô, vì đó là cách bạn kiểm tra một công cụ và cách bạn phân tích những log chưa được công cụ nào tóm tắt. Mỗi bản ghi là một request: nó bắt đầu khi nào, kết thúc khi nào, và status của nó. Mọi thời điểm đều tính bằng mili giây."),
        code("python", `
def window_stats(requests, t0, t1):
    """requests: list of (start_ms, end_ms, status); window is [t0, t1) in ms."""
    seconds = (t1 - t0) / 1000
    # throughput counts requests that COMPLETED inside the window
    done = [r for r in requests if t0 <= r[1] < t1]
    ok = [r for r in done if 200 <= r[2] < 400]
    # concurrency: total time requests spent in flight inside the window, divided by its length
    busy_ms = sum(max(0, min(end, t1) - max(start, t0)) for start, end, _ in requests)
    return {
        "throughput_rps": len(done) / seconds,
        "goodput_rps": len(ok) / seconds,
        "avg_concurrency": busy_ms / (t1 - t0),
        "latencies_ms": sorted(end - start for start, end, _ in done),
    }


log = [
    (0, 400, 201), (100, 700, 201), (250, 980, 201),
    (300, 1300, 201), (600, 650, 503), (720, 1150, 201),
]
print(window_stats(log, 0, 1000))`, "window_stats.py"),
        code("text", `
{'throughput_rps': 4.0, 'goodput_rps': 3.0, 'avg_concurrency': 2.76, 'latencies_ms': [50, 400, 600, 730]}`, "output"),
        p("Hãy kiểm tra từng con số bằng tay một lần, vì mỗi con số đều có một cái bẫy:"),
        bullets([
            "**Thông lượng 4,0**: bốn request kết thúc trước 1000 ms. Request bắt đầu lúc 300 ms vẫn đang chạy khi window kết thúc, nên nó không được đếm, dù server đang xử lý nó.",
            "**Goodput 3,0**: `503` kết thúc trong window, nhưng nó không phải một bài nộp thành công.",
            "**Concurrency 2,76**: thời gian đang bay bên trong window là 400 + 600 + 730 + 700 + 50 + 280 = 2.760 ms, trên một window 1.000 ms. Hai request vắt qua điểm cuối của window chỉ được tính phần nằm bên trong nó.",
            "**Độ trễ**: một giá trị cho mỗi request đã hoàn thành. Giá trị nhanh nhất là `503` (50 ms): trộn nó với các request thành công thì nó kéo mọi con số tóm tắt xuống.",
        ]),
        p("Nhân thông lượng với độ trễ trung bình ở đây, bạn được 4 x 0,445 = 1,78, không phải 2,76. Đó là vấn đề window ngắn ở mục 2: hai request vẫn đang chạy ở cuối window, thời gian của chúng được tính vào concurrency nhưng độ trễ của chúng chưa xuất hiện. Trên hai phút steady state, những hiệu ứng ở rìa kiểu này co lại gần như bằng không và hệ thức đúng, và đó chính là lý do nó là một phép kiểm tra tính nhất quán tốt."),

        h2("6. Cách kiểm chứng một bản tóm tắt kiểm thử tải"),
        numbered([
            "**Đối chiếu nó với chính nó.** Trong vòng lặp kín không có think time, `VUs ~ http_reqs/s x avg duration`. Với think time T, `VUs ~ rate x (avg duration + T)`. Nếu các con số không khớp nhau trong phạm vi vài phần trăm thì có gì đó không ổn: lỗi, một trình tạo tải ở mức 100% CPU, một đoạn ramp bị tính vào window.",
            "**Tách theo status.** Hãy nhìn tỷ lệ thất bại trước mọi con số độ trễ. Trong k6 là tỷ lệ `http_req_failed`; trong Locust là cột failures; trong log thô là số đếm theo từng status code. Báo cáo goodput bên cạnh thông lượng.",
            "**Đếm cả từ phía server.** Access log hoặc bộ đếm request của API cho bạn thông lượng độc lập với trình tạo tải. Quy ước ngữ nghĩa HTTP của OpenTelemetry định nghĩa một metric về request đang bay cho server (kiểm tra spec hiện hành để biết tên chính xác trong SDK của bạn); giá trị trung bình của nó phải khớp với concurrency bạn đã tính.",
            "**So sánh độ trễ phía client với độ trễ phía server.** Nếu client thấy 585 ms còn span handler của server thấy 145 ms, thì khoảng 440 ms đã trôi qua trong lúc chờ trước khi handler chạy: trong một hàng đợi, không phải trong code của bạn.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Đọc số VU thành năng lực xử lý.** \"Chúng ta chịu được 200 người dùng\" nói có bao nhiêu request đang bay, không phải hệ thống hoàn thành được bao nhiêu. Cách nhận ra: thông lượng đi ngang giữa các lần chạy trong khi số VU tăng, và độ trễ tăng theo số VU.",
            "**Tính các thất bại nhanh vào thông lượng.** Những lỗi trả về trong vài mili giây làm tăng số request mỗi giây và làm giảm độ trễ trung bình. Cách nhận ra: một lần chạy \"nhanh hơn\" đúng lúc tỷ lệ thất bại của nó tăng.",
            "**Không nói độ trễ được đo ở đâu.** Độ trễ phía client gồm cả mạng và mọi hàng đợi; một span handler thì không. Cách nhận ra: hai team trích dẫn những con số chênh nhau ba lần cho cùng một endpoint.",
            "**Đếm request đã gửi thay vì request đã hoàn thành.** Một trình tạo tải gửi 500 request mỗi giây trong khi server hoàn thành 340 là đang xây một hàng đợi, không phải đang đo thông lượng. Cách nhận ra: số response mỗi giây thấp hơn tốc độ gửi, và số request đang bay cứ tăng.",
            "**Trộn các window.** Một tốc độ đo trên giây cao điểm bị đem so với một giá trị trung bình trên mười phút, hoặc một đoạn ramp-up bị tính vào các con số steady state. Cách nhận ra: hãy ghi window bên cạnh mọi con số bạn báo cáo.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Độ trễ tính theo từng request (một phân phối, bằng ms), thông lượng là số request hoàn thành mỗi giây (nói rõ bạn có chỉ đếm request thành công hay không), concurrency là số request đang bay. Chúng trả lời những câu hỏi khác nhau.",
            "Ở steady state, concurrency = thông lượng x độ trễ. Khi thông lượng ngừng tăng, concurrency dư ra chỉ biến thành thời gian chờ: hệ thống đang ở mức năng lực xử lý tối đa.",
            "Đối chiếu mọi bản tóm tắt với chính nó và tách nó theo status trước khi rút ra kết luận; báo cáo năng lực xử lý bằng request mỗi giây ở một độ trễ được nêu rõ, không bao giờ bằng \"người dùng\".",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Grafana k6: built-in metrics (http_reqs, http_req_duration, http_req_failed) và end-of-test summary - grafana.com/docs/k6/latest/",
            "Marc Brooker, \"Little's Law\" - brooker.co.za/blog/2018/06/20/littles-law.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Xuất kết quả thô của bất kỳ bài kiểm thử tải nào bạn có (k6 có thể ghi kết quả theo từng request bằng output JSON hoặc CSV; kiểm tra tài liệu cho phiên bản của bạn) và tính thông lượng, goodput và concurrency trung bình cho một phút steady state bằng window_stats. Sau đó kiểm tra Little's Law trên chính các con số của bạn và giải thích mọi chênh lệch lớn hơn vài phần trăm."),
    ],
});
