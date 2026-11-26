// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Vì sao phần đuôi quan trọng: một lời gọi chậm mỗi trang",
    description:
        "Mọi service đứng sau trang tổng quan khóa học đều đạt mục tiêu, và p99 của nó chỉ là một lời gọi trong một trăm, vậy mà cứ bốn lần tải trang thì một lần mất gần một giây. Bạn sẽ học vì sao một trang phải chờ 30 lời gọi backend sẽ cảm nhận p99 của từng lời gọi ở khoảng 26% số lần tải (1 - 0.99^30), fan-out tăng theo dữ liệu thế nào, cách kiểm tra ước tính bằng một mô phỏng và bằng trace, và bản sửa nào đi trước: ít lời gọi hơn, phần đuôi ngắn hơn, deadline và, một cách thận trọng, hedged request.",

    scenario: {
        role: "Kỹ sư QA điều tra một trang chậm, nền tảng học CodeDev",
        problem:
            "Người học nói trang tổng quan khóa học trên https://app.codedev.test \"đôi khi mất một giây mới hiện tiến độ của tôi\". Số đo từ người dùng thật cũng nói vậy: request đứng sau trang, GET /api/courses/:id/overview, có p50 là 60 ms nhưng p75 là 820 ms. Team progress-service chỉ vào dashboard của họ: lời gọi trung vị của họ mất 40 ms, và chỉ 1% lời gọi chậm nhất mất 0,8 đến 1,2 s, trong các lần làm mới cache. Họ nói đúng về service của mình, và trang vẫn chậm ở một trong bốn lần tải. Bạn được yêu cầu giải thích vì sao cả hai điều cùng đúng, và nên sửa gì trước.",
    },

    content: [
        h2("1. Sự cố: mọi service đều ổn, còn trang thì không"),
        p("Hai dashboard, đọc trong cùng một buổi chiều, có vẻ mâu thuẫn với nhau:"),
        code("text", `
progress-service - GET /progress/:lessonId        (last 24 h, 2.4M calls, nearest-rank)
  p50  40 ms     p75  50 ms     p95  58 ms     p99  812 ms

API - GET /api/courses/:id/overview               (last 24 h, real user timings)
  p50  60 ms     p75  820 ms    p95  1.13 s    p99  1.19 s`, "two latency panels"),
        p("Với một lời gọi progress, 812 ms là trường hợp 1 trong 100. Với request overview, 820 ms đã là p75: trường hợp 1 trong 4. Không có gì hỏng ở cả hai service. Request overview chỉ đơn giản là thực hiện nhiều lời gọi progress, và nó không thể trả lời trước khi lời gọi cuối cùng trả về."),

        h2("2. Đọc trace"),
        p("Một trace của một request overview chậm cho thấy hình dạng. Khóa học có 24 bài học; API hỏi progress-service về từng bài riêng rẽ, tất cả cùng lúc, và còn gọi sáu thứ khác:"),
        code("text", `
GET /api/courses/:id/overview                                902 ms
  catalog.getCourse                                           31 ms
  enrollment.get                                              22 ms
  progress.get  lesson 1                                      38 ms
  progress.get  lesson 2                                      44 ms
  ...                                                     (20 more, 25-55 ms)
  progress.get  lesson 17                                    874 ms   <- one slow call
  ...
  progress.get  lesson 24                                     41 ms
  leaderboard.rankFor                                         47 ms
  recommendations.next                                        52 ms
  badges.list, streaks.get                                 29, 26 ms
-> 30 child calls, all started within 3 ms, the parent ends 4 ms after the slowest one`, "trace of one overview request"),
        p("Hai mươi chín lời gọi kết thúc trong khoảng 50 ms, và người học vẫn chờ 902 ms, vì một lời gọi rơi vào 1% chậm nhất của progress-service. Khi các lời gọi chạy song song, request mất thời gian bằng lời gọi **chậm nhất** của nó, không phải lời gọi điển hình. Khi chúng chạy lần lượt, nó mất **tổng** thời gian, tệ hơn cho request điển hình và chẳng tốt hơn cho phần đuôi."),

        h2("3. Phép tính của fan-out"),
        p("Gọi một request là \"nhanh\" khi nó không nằm trong 1% chậm nhất, vùng phía trên p99. Một lời gọi nhanh với xác suất 0,99. Nếu các lời gọi độc lập, cả n lời gọi của một trang đều nhanh với xác suất 0.99^n, do đó:"),
        code("text", `
P(page waits for at least one slow call)  =  1 - 0.99^n

 n calls    0.99^n    at least one slow
     1      0.990          1.0%
     5      0.951          4.9%
    10      0.904          9.6%
    24      0.786         21.4%
    30      0.740         26.0%     <- the overview page
   100      0.366         63.4%`, "one slow call per page"),
        p("Với 30 lời gọi, 26% số lần tải trang phải chờ một lời gọi chậm: đó là con số 1 trong 4 của sự cố, và là lý do p75 của trang nằm ở vùng 800 ms trong khi mỗi lời gọi riêng lẻ có p75 là 50 ms. p99 của từng lời gọi đã trở thành p74 của trang."),
        p("Cùng phép tính đó chạy ở mọi tầng phía trên. Một người học mở 10 trang như vậy trong một buổi học thực hiện 300 lời gọi progress; khả năng buổi học của họ có ít nhất một trang chậm là 1 - 0.99^300 = 95%. **Với người học, p99 của một lời gọi backend không phải sự kiện hiếm; nó là một phần của gần như mọi buổi học.**"),
        h3("Tính ngược lại: mỗi lời gọi phải đạt được gì"),
        p("Nếu request overview cần nhanh trong 99% trường hợp, thì cả 30 lời gọi của nó phải cùng nhanh với xác suất 0,99. Khi đó mỗi lời gọi cần nhanh với xác suất 0.99^(1/30) = 0,99967. Nói cách khác, p99 của trang được quyết định bởi khoảng **p99.97** của từng lời gọi. Đó là lý do các team chạy fan-out lớn nhìn vào p99.9 và xa hơn: ở quy mô của họ, đó là những con số người dùng cảm nhận."),
        callout("info", "Tính độc lập là một giả định",
            "1 - 0.99^n giả định các lời gọi chậm độc lập với nhau. Sự chậm trong thực tế thường co cụm: một lần tạm dừng do garbage collection hoặc một instance ốm làm chậm nhiều lời gọi của cùng một trang cùng lúc. Khi đó số trang bị ảnh hưởng ít hơn công thức dự đoán, nhưng những trang đó bị ảnh hưởng nặng hơn. Những nguyên nhân khác, như một database dùng chung đang ở giới hạn, làm mọi thứ chậm cùng nhau. Hãy dùng công thức để ước tính và để giải thích, rồi đo request cha để biết chắc."),
        h3("Khi phần đuôi không quan trọng lắm"),
        bullets([
            "**Một request chỉ thực hiện một lời gọi.** Khi đó p99 của lời gọi là p99 của request, và phép tính fan-out không thêm được gì.",
            "**Công việc không ai chờ.** Một báo cáo hằng đêm hoặc một job nền quan tâm tới tổng thông lượng và thời gian hoàn thành, không phải độ trễ của từng lời gọi nội bộ.",
            "**Các lời gọi nằm ngoài critical path.** Nếu trang render mà không cần phần gợi ý khóa học rồi điền vào sau, thì một lời gọi recommendations chậm không làm trễ thứ người học tìm đến.",
        ]),

        h2("4. Kiểm tra phép tính bằng một mô phỏng"),
        p("Trước khi tin một công thức, hãy kiểm tra nó với thứ gì đó bạn chạy được. Mô phỏng này rút các lời gọi từ một phân phối giống của progress-service (99% nằm giữa 20 và 60 ms, 1% chậm nhất nằm giữa 800 và 1.200 ms), dựng các trang từ 30 lời gọi mỗi trang, và so sánh các percentile. Nó dùng định nghĩa nearest-rank ở bài 1.2 và một seed cố định, nên lần nào cũng in ra cùng các con số:"),
        code("python", `
import math
import random


def nearest_rank(sorted_ms, p):
    return sorted_ms[math.ceil(p / 100 * len(sorted_ms)) - 1]


rng = random.Random(7)


def call_ms():
    # one progress-service call: usually 20-60 ms, the slowest 1% take 800-1200 ms
    if rng.random() < 0.01:
        return rng.uniform(800, 1200)
    return rng.uniform(20, 60)


FAN_OUT = 30
calls = sorted(call_ms() for _ in range(100_000))
pages = sorted(max(call_ms() for _ in range(FAN_OUT)) for _ in range(20_000))

print("        one call    page (slowest of 30)")
for p in (50, 75, 95, 99):
    print(f"p{p:<4} {nearest_rank(calls, p):8.1f} ms  {nearest_rank(pages, p):8.1f} ms")
print(f"pages that waited >= 800 ms: {sum(ms >= 800 for ms in pages) / len(pages):.1%}")
print(f"predicted 1 - 0.99**30:      {1 - 0.99 ** FAN_OUT:.1%}")`, "fan_out.py"),
        code("text", `
        one call    page (slowest of 30)
p50       40.2 ms      59.5 ms
p75       50.3 ms     824.1 ms
p95       58.4 ms    1132.1 ms
p99      812.4 ms    1185.3 ms
pages that waited >= 800 ms: 26.3%
predicted 1 - 0.99**30:      26.0%`, "output"),
        p("Mô phỏng tái hiện đúng sự cố: p50 của trang chỉ nhích một chút (lời gọi chậm nhất trong 30 lời gọi điển hình), nhưng p75 của nó nhảy từ 50 ms lên 824 ms, và 26,3% số trang phải chờ một lời gọi chậm, chỉ chênh với mức dự đoán 26,0% trong phạm vi nhiễu lấy mẫu. Hãy để ý p99 của lời gọi là 812 ms: với đúng 1% lời gọi chậm, p99 nằm ngay ở mép của nhóm chậm, thêm một lý do nữa để nhìn vào p99.9 với những service được gọi nhiều lần mỗi trang."),

        challenge("chal_quiz_qpr_131"),

        h2("5. Sửa gì trước"),
        p("Mỗi bản sửa dưới đây rẻ hơn và an toàn hơn bản sửa đứng sau nó. Hãy bắt đầu từ trên cùng và đo sau mỗi bước."),
        numbered([
            "**Thực hiện ít lời gọi hơn.** Request overview hỏi progress-service 24 lần về một người học và một khóa học. Một lời gọi gộp (`GET /progress?courseId=...`) hoặc một truy vấn làm cùng việc đó. Bảy lời gọi thay vì 30 cắt tỷ lệ trang dính một lời gọi chậm từ 26,0% xuống 1 - 0.99^7 = 6,8%, và bỏ được 23 round trip qua mạng. Nó còn chặn fan-out tăng theo dữ liệu: nếu không, một khóa học 60 bài sẽ thực hiện 66 lời gọi và dính một lời gọi chậm ở 48,5% số lần tải.",
            "**Rút ngắn phần đuôi tại nguyên nhân của nó.** 1% lời gọi progress chậm đến từ các lần làm mới cache. Nếu làm mới ở chế độ nền đưa tỷ lệ chậm từ 1% xuống 0,1%, thì một trang 30 lời gọi bị ảnh hưởng ở 1 - 0.999^30 = 3,0% số lần tải. Phần đuôi của một lời gọi thường có một nguyên nhân cụ thể: cache nguội, một lock, một lần tạm dừng do garbage collection, một instance hỏng. Hãy tìm nó trong các trace chậm trước khi bạn thiết kế vòng qua nó.",
            "**Đặt deadline cho các phần không bắt buộc.** Nếu phần gợi ý khóa học chưa về sau, chẳng hạn, 150 ms, hãy render trang không có nó và điền vào sau. Cách này chỉ dùng được cho những phần mà trang thiếu vẫn sống được; tiến độ của người học không nằm trong số đó.",
            "**Hedge, một cách thận trọng.** Một hedged request gửi bản sao thứ hai của một lời gọi tới một replica khác khi bản đầu chưa trả lời sau khoảng p95 của lời gọi, và dùng câu trả lời nào về trước. Nó cắt phần đuôi khi sự chậm là ngẫu nhiên và cục bộ ở một replica, với cái giá là thêm vài phần trăm tải. Chỉ hedge các thao tác đọc idempotent, đặt trần cho phần tải thêm, và nhớ rằng khi cả hệ thống chậm vì quá tải thì các bản sao thêm làm nó tệ hơn.",
        ]),
        callout("tip", "Đơn giản nhất trước",
            "Gộp các lời gọi theo từng bài học là bản sửa nhàm chán và thường là bản sửa tốt nhất. Hedging là bản sửa thông minh cần cẩn thận nhất. Đừng với tới nó trong khi một truy vấn duy nhất có thể thay cho 24 lời gọi."),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Đo request mà người dùng chờ.** Báo cáo percentile của request cha (span overview, hoặc số đo từ người dùng thật), không chỉ của từng lời gọi backend. Mục tiêu ở cấp trang là mục tiêu duy nhất cho bạn biết người học có phải chờ hay không.",
            "**Đếm fan-out từ trace, không phải từ code.** Số span con của mỗi request phụ thuộc vào dữ liệu: nó tăng theo số bài học, khóa học hoặc bạn bè. Hãy xem phân phối của nó (bao nhiêu lời gọi ở p50 và ở p99 của các request) trong trace của bạn.",
            "**So sánh dự đoán với phép đo.** Dự đoán tỷ lệ trang chậm bằng 1 - (1 - q)^n từ tỷ lệ chậm q của từng lời gọi, rồi đo nó. Chênh lệch lớn nghĩa là các lời gọi chậm có tương quan với nhau, và nguyên nhân nhiều khả năng là thứ dùng chung.",
            "**Chạy lại cùng load profile sau mỗi bản sửa.** So sánh p75, p95 và p99 của trang trước và sau dưới cùng mức tải, với đủ mẫu (bài 1.2), và kiểm tra rằng bản sửa không đẩy tải sang chỗ khác.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chỉ có mục tiêu theo từng service.** Mọi service đều xanh còn trang thì chậm. Cách nhận ra: không có dashboard hay SLO nào được định nghĩa trên request mà người dùng thực sự chờ.",
            "**Tin rằng lời gọi song song xóa được phần đuôi.** Chạy song song thay tổng bằng giá trị lớn nhất; giá trị lớn nhất của nhiều lời gọi bị phần đuôi của chúng chi phối. Cách nhận ra: trong các trace chậm, một span con duy nhất dài gần bằng span cha.",
            "**Fan-out tăng theo dữ liệu.** Một vòng lặp gọi một service một lần cho mỗi bài học hoặc mỗi phần tử. Cách nhận ra: các percentile độ trễ của request xấu đi với những khóa học lớn hơn trong khi mỗi lời gọi vẫn như cũ.",
            "**Hedge thao tác ghi hoặc hedge lúc bão hòa.** Một `POST` bị nhân đôi có thể được áp dụng hai lần (xem bài về thử lại trong khóa học HTTP), và các bản sao thêm tạo thêm tải đúng lúc hệ thống không còn dư địa. Cách nhận ra: hedge được bật trên các lời gọi không idempotent, hoặc không có mức trần cho tốc độ request thêm.",
            "**Đọc p99 thành \"1% người dùng\".** Nó là 1% lời gọi. Cách nhận ra: một câu kiểu \"chỉ 1% người học thấy chuyện này\" về một service mà trang nào cũng gọi nhiều lần.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Một request chờ n lời gọi sẽ dính ít nhất một lời gọi thuộc 1% chậm nhất với xác suất 1 - 0.99^n: 9,6% với 10 lời gọi, 26% với 30, 63% với 100. Phần đuôi của từng lời gọi trở thành trường hợp điển hình của trang.",
            "Mục tiêu phải đặt trên request mà người dùng chờ. Để giữ được p99 của một trang 30 lời gọi, mỗi lời gọi cần khoảng p99.97 của nó, và đó là lý do các fan-out lớn theo dõi p99.9 và xa hơn.",
            "Sửa theo thứ tự: ít lời gọi hơn (gộp), phần đuôi ngắn hơn tại nguyên nhân của nó, deadline cho các phần không bắt buộc, và chỉ sau đó mới đến hedged request cho các thao tác đọc idempotent. Kiểm chứng bằng percentile ở cấp trang dưới cùng mức tải.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Jeffrey Dean và Luiz Andre Barroso, \"The Tail at Scale\", Communications of the ACM 56(2), 2013 (fan-out, hedged request)",
            "Tài liệu Grafana k6: đo thời lượng ở cấp trang và cấp request - grafana.com/docs/k6/latest/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Sửa fan_out.py: mô hình hóa phiên bản gộp (7 lời gọi), rồi một tỷ lệ chậm 0,1% thay vì 1%, và so sánh p75 và p95 của trang cho từng trường hợp. Sau đó chọn một trang của một ứng dụng bạn biết, đếm các lời gọi backend của nó trong một trace, và ước tính nó phải chờ một lời gọi chậm thường xuyên đến mức nào."),
    ],
});
