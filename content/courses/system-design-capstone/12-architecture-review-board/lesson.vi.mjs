// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Hội đồng review kiến trúc: cache ngừng hoạt động làm sập API",
    description:
        "Trong 9 phút, mọi lệnh gọi API của CodeDev đều thất bại trong khi PostgreSQL nằm ở mức 10% CPU: một thay đổi mạng khiến Redis không thể truy cập được, và các lần đọc session và catalog chờ nó 30 giây. Hội đồng review kiến trúc muốn có câu trả lời trước ngày thi. Hãy đi qua bộ bằng chứng như người kỹ sư trình bày nó: đọc dashboard, sơ đồ dependency và các thiết lập timeout, lập một giả thuyết, loại trừ \"thêm một replica\" và \"scale API\", chọn một bản sửa biến cache thành tùy chọn trên đường đọc, và chứng minh nó bằng một bài kiểm thử chaos vừa giết vừa làm treo Redis.",

    scenario: {
        role: "Kỹ sư backend trình bày sự cố trước hội đồng review kiến trúc, nền tảng học CodeDev",
        problem:
            "Thứ Năm 2026-10-22, 14:02 đến 14:11. Một thay đổi security group làm rơi mọi gói tin từ subnet của API tới subnet của Redis. Bản thân Redis vẫn khỏe, PostgreSQL vẫn khỏe, vậy mà 96% tổng số lệnh gọi API thất bại: người học không mở được khóa học, không lưu được tiến độ và không nộp được code. Còn hai tuần nữa là tới ngày thi, với mức đỉnh 340 bài nộp/giây. Hội đồng review kiến trúc đã đưa sự cố vào chương trình họp thứ Hai với bốn câu hỏi, và bạn là người trình bày.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là tình huống của khóa học. Bản thân bản sửa thì nhỏ; thứ hội đồng muốn là phần lập luận: bằng chứng nào cho thấy điều gì, những bản sửa hấp dẫn nào lẽ ra không giúp được gì, và bạn sẽ chứng minh bản sửa thật thế nào trước khi 20.000 người học phụ thuộc vào nó. Ghi chú sự cố đăng trong kênh chat lúc 14:15 rất ngắn:"),
        code("text", `
14:02  security group sg-redis updated (ticket NET-2291: "tighten Redis ingress")
14:02  API 5xx rises; on-call paged at 14:03 ("API error rate > 5%")
14:06  Redis healthy from the bastion: PING 0.4 ms, memory 61%, no errors
14:09  NET-2291 identified as the only change in the window
14:11  security group rolled back; API recovers within 40 s
impact 9 min, about 125,000 failed requests, 4,100 learners with a failed progress save (retried by the app later)`, "incident note"),
        p("Hãy đọc ghi chú đó theo cách hội đồng sẽ đọc: Redis ổn, PostgreSQL ổn, thay đổi mạng chỉ ảnh hưởng tới một đường đi. Vậy tại sao **mọi thứ** đều thất bại?"),

        h2("2. Bộ bằng chứng"),
        p("Bốn bằng chứng được gửi tới hội đồng. Bài trắc nghiệm bên dưới nhắc tới chúng bằng chữ cái."),
        h3("A. Dashboard của API"),
        code("text", `
time      req/s  5xx %  p95 ms   in-flight per instance (max 40)  Redis errors/s  PG CPU  PG p95
14:00     241    0.1      118     7                                0               34%     6 ms
14:02:30  236    38     30,002    40                               0               21%     5 ms
14:04     238    96     30,001    40                               8               11%     4 ms
14:08     240    97     30,001    40                               8               10%     4 ms
14:11:20  security group change rolled back
14:12     243    0.3      131     8                                0               35%     6 ms
(5xx at 14:04: 91% are 503 "server busy" returned at once by the in-flight limit, 9% are timeouts)`, "all 6 API instances"),
        h3("B. Sơ đồ dependency"),
        code("text", `
browser -> load balancer -> API (NestJS, 6 instances, 40 request slots each)
  every route except /health/live: AuthGuard -> SessionCache.get("session:<id>") -> Redis
                                   (no fallback; PostgreSQL has the sessions table but nothing reads it)
  GET /courses, /courses/:id, /lessons/:id: CatalogReader.get("course:<slug>") -> Redis -> on a miss PostgreSQL
  POST /lessons/:id/complete: AuthGuard, then progress service -> PostgreSQL (progress + outbox)
  GET /leaderboard: Redis sorted set (shows "unavailable" when Redis fails, lesson 9)
Redis: redis-main primary + 1 replica (Sentinel), both in subnet 10.20.8.0/24
Cause: at 14:02 a security group change dropped every packet from the API subnet to 10.20.8.0/24
       (no reset, no error: connections just hang)`, "as reviewed"),
        h3("C. Các thiết lập timeout"),
        code("yaml", `
redis:
  connectTimeoutMs: 30000
  commandTimeoutMs: 0           # 0 = wait for the reply forever
http:
  maxInFlightPerInstance: 40    # above that: 503 "server busy" at once
postgres:
  poolSize: 20                  # per instance
  statementTimeoutMs: 300`, "api/config/production.yaml"),
        h3("D. Các câu hỏi của hội đồng review"),
        numbered([
            "POST /lessons/:id/complete không đọc catalog. Tại sao nó thất bại?",
            "Một replica Redis thứ hai có ngăn được chuyện này không?",
            "Chúng ta có nên chạy 12 instance API thay vì 6 không?",
            "Bản sửa là gì, nó khiến PostgreSQL tốn thêm bao nhiêu, và bạn sẽ chứng minh nó thế nào trước ngày thi?",
        ]),

        h2("3. Đọc bằng chứng"),
        p("Mỗi bằng chứng một dòng, về điều nó **cho thấy**:"),
        bullets([
            "**A**: lỗi bắt đầu lúc 14:02:30 và dừng trong vòng một phút sau lần rollback. Số request đang bay (in flight) bị ghim ở 40 trên mọi instance, gần như mọi lỗi là 503 tức thì từ giới hạn đó, và những request giành được slot mất 30.001 ms. Lỗi Redis chỉ xuất hiện từ 14:04, nhỏ giọt đều đều. PostgreSQL trở nên **ít** bận hơn.",
            "**B**: mọi route trừ `/health/live` đều đọc session từ Redis mà không có fallback, và các lần đọc catalog đi tới Redis trước. Health check của load balancer dùng `/health/live`, nên nó vẫn giữ mọi instance trong vòng xoay trong lúc chúng thất bại. Primary và replica dùng chung một subnet.",
            "**C**: một kết nối chờ tối đa 30 giây và một lệnh chờ mãi mãi. Không có gì trên đường request thất bại nhanh.",
            "**D**: hội đồng hỏi về phạm vi ảnh hưởng (1), hai bản sửa mọi người đã đề xuất trong kênh chat (2, 3), và bản sửa cùng chi phí và bằng chứng của nó (4).",
        ]),
        p("Hãy để ý điều mà riêng A đã loại trừ: đây không phải quá tải. Traffic đi ngang ở khoảng 240 request/giây, PostgreSQL nhàn rỗi, và CPU của API (không hiển thị) thấp. Các request không làm việc; chúng đang **chờ**."),

        h2("4. Giả thuyết: cache là một điểm lỗi duy nhất"),
        p("Hãy xếp các dữ kiện theo thứ tự:"),
        numbered([
            "Lúc 14:02 các gói tin tới Redis bị làm rơi âm thầm, nên mọi lệnh gọi Redis đều chờ: 30 giây để kết nối, mãi mãi với một lệnh trên kết nối đang mở.",
            "Mọi route trừ liveness probe đều gọi Redis qua AuthGuard trước khi làm bất cứ việc gì khác.",
            "Mỗi instance có 40 slot. Ở khoảng 40 request/giây mỗi instance, giữ mỗi request 30 giây sẽ cần khoảng 1.200 slot; 40 slot đầy trong 1 giây (Little's Law: số đang bay = tốc độ đến x thời gian trong hệ thống).",
            "Khi các slot đã đầy, mọi request khác bị từ chối ngay với 503, bất kể nó định làm gì: đó là lý do việc lưu tiến độ thất bại (câu hỏi 1 của hội đồng).",
            "Những timeout 30 giây đầu tiên hết hạn vào khoảng 14:03 và giải phóng vài slot, chúng lập tức bị lấp đầy lại bởi những request chờ thêm 30 giây nữa: đó là dòng lỗi Redis nhỏ giọt trong A.",
        ]),
        p("Một giả thuyết tốt giải thích được toàn bộ bằng chứng, kể cả lúc phục hồi: khi các gói tin chảy lại, các request đang chờ hoàn tất trong vài mili giây và các slot được giải phóng hết, chính là 40 giây phục hồi trong ghi chú. Giả thuyết này làm được điều đó. Nguyên nhân gốc không phải \"Redis bị sập\" (nó không sập) mà là một thiết kế trong đó **API không thể trả lời nếu thiếu cache và chờ cache không giới hạn**. Một cache bắt buộc phải có thì không còn là cache nữa: nó là một điểm lỗi duy nhất (single point of failure) đứng trước nguồn dữ liệu gốc."),
        h3("Loại trừ những phương án sai hấp dẫn"),
        bullets([
            "**\"Thêm một replica Redis thứ hai.\"** B: primary và replica đều nằm sau các gói tin bị làm rơi, và Redis vẫn khỏe, nên Sentinel không có gì để failover. Replica bảo vệ trước việc một node Redis chết. Chúng không làm được gì trước một thay đổi mạng, một lệnh chậm, một connection pool đầy ở phía client, hay một client cấu hình sai, và ngay cả một lần failover thành công cũng mất vài giây, trong khi các slot đầy trong chưa tới một giây.",
            "**\"Chạy 12 instance API.\"** A: traffic bình thường. Gấp đôi số slot thì đầy trong 2 giây thay vì 1 giây, với chi phí gấp đôi. Năng lực tải không sửa được một request chờ 30 giây vô ích.",
            "**\"Đằng nào PostgreSQL cũng không gánh nổi tải.\"** A cho thấy PostgreSQL ở 34% CPU khi cache hoạt động và 10% khi không có nó. Một lần tra cứu session là một lần đọc theo khóa chính; bài kiểm thử tải chạy cho buổi review này đo được khoảng 1.500 lần đọc như vậy mỗi giây ở p95 4 ms. Nó còn dư địa, và bản sửa bên dưới giới hạn những gì nó nhận.",
        ]),

        h2("5. Chọn bản sửa"),
        p("Trước hết hãy viết ra các yêu cầu, từ bằng chứng và từ các SLO của bài 1 (p95 300 ms cho các lần đọc):"),
        bullets([
            "Khi Redis từ chối **hoặc bị treo**, các lần đọc catalog và session vẫn trả lời, trong mức p95 300 ms.",
            "PostgreSQL nhận lượng tải thêm có giới hạn: không quá một truy vấn cho mỗi key tại một thời điểm, và thấp hơn hẳn pool 20 kết nối mỗi instance.",
            "Khi Redis quay lại, kể cả ở trạng thái trống, các lần đọc chuyển về nó mà không cần deploy.",
            "Khi Redis khỏe, không có gì chậm đi.",
        ]),
        p("Sau đó là bản sửa, từng phần một, mỗi phần gắn với một yêu cầu:"),
        bullets([
            "**Một timeout 50 ms trên mọi lệnh gọi Redis trên đường request**, cùng budget mà bài 9 đặt cho đường tiến độ: khoảng bốn mươi lần p99 lúc khỏe của Redis (khoảng 1,2 ms), thấp hơn nhiều so với budget đọc 300 ms. Một lần treo trở thành một lỗi nhanh.",
            "**Một fallback sang PostgreSQL** cho cả catalog lẫn bảng sessions, nhờ đó cache là tùy chọn trên đường đọc. Một lần miss đọc PostgreSQL và ghi giá trị trở lại Redis **mà không chờ** lần ghi đó.",
            "**Một circuit breaker cho mỗi Redis client**: sau 3 lần thất bại liên tiếp, bỏ qua Redis trong 1 giây, rồi thử lại. Không có nó thì mọi request vẫn trả 50 ms trong suốt sự cố ngừng dịch vụ; có nó thì sự cố gần như không tốn gì sau vài request đầu tiên.",
            "**Single-flight theo từng key** đứng trước PostgreSQL: khi trang khóa học của kỳ thi được yêu cầu 300 lần mỗi giây, các lần miss đồng thời dùng chung một truy vấn thay vì gửi 300 truy vấn.",
            "**Một readiness probe phản ánh các dependency thật** nằm ngoài phạm vi ở đây: bài 13 bàn về nó. Hãy ghi nó lại như một việc cần làm tiếp.",
        ]),
        callout("info", "Tại sao không chỉ bắt lỗi thôi?",
            "Pull request đầu tiên cho sự cố này bọc redis.get trong try/catch và fallback sang PostgreSQL. Nó sẽ chẳng thay đổi được gì vào hôm thứ Năm: một gói tin bị làm rơi không phải là một lỗi, nó là sự im lặng, và catch chỉ chạy khi timeout 30 giây hết hạn. Một dependency chỉ là tùy chọn khi bạn giới hạn thời gian mình chờ nó."),

        challenge("chal_quiz_sdc_431"),

        h2("6. Thử thách: làm cho đường đọc sống sót khi mất cache"),
        p("Thử thách chứa `CatalogReader.get` đúng như lúc nó được đưa lên production: nó await Redis với timeout mặc định của client, rồi PostgreSQL khi miss, rồi await lần ghi trở lại cache. File cũng chứa hai helper mà team đã có sẵn, `withTimeout` và `CircuitBreaker` (đúng, nhưng chưa được nối vào), cùng các fake với một đồng hồ giả: Redis trả lời trong 2 ms khi hoạt động, từ chối trong 1 ms khi sập và treo tới 30 giây khi bị treo; PostgreSQL trả lời trong 20 ms. Runner gửi các request trong lúc Redis sập, quay lại ở trạng thái trống rồi bị treo, và in kết quả cùng độ trễ của từng request và số lần load từ PostgreSQL mà mỗi key gây ra."),
        p("`CircuitBreaker` này đơn giản hơn cái bạn đã xây ở bài 9: khi hết 1 giây của nó, nó cho mọi request đi qua trở lại thay vì chỉ một lệnh gọi thử ở half-open, và 3 lần thất bại liên tiếp mới sẽ mở nó lần nữa. Với một lần đọc cache tốn nhiều nhất 50 ms, vài lệnh gọi thử dư ra là rẻ, nên team giữ nguyên nó như vậy."),
        p("Hãy chạy code khởi đầu trước: bạn sẽ thấy mọi request thất bại trong lúc Redis sập, và độ trễ 30.000 ms trong lúc nó bị treo, cùng một bức tranh với bằng chứng A."),
        challenge("chal_coding_sdc_432"),

        h2("7. Cách kiểm chứng bản sửa"),
        p("Câu hỏi 4 của hội đồng đòi bằng chứng trước ngày thi. \"Các unit test đều đạt\" là cần, chưa phải đủ. Kế hoạch:"),
        bullets([
            "**Unit test với một đồng hồ giả**, như trong thử thách: từ chối, treo, quay lại ở trạng thái trống, một key nóng trong lúc sự cố ngừng dịch vụ. Chúng chứng minh logic trong vài mili giây và chạy ở mọi commit.",
            "**Một bài kiểm thử chaos trên staging ở mức tải ngày thi** (340 bài nộp/giây cộng khoảng 250 lần đọc API/giây), ở hai chế độ: dừng tiến trình Redis (kết nối bị từ chối) và làm rơi các gói tin của nó bằng một rule firewall (kết nối bị treo, như hôm thứ Năm). Mỗi chế độ 10 phút, rồi khôi phục Redis ở trạng thái trống.",
            "**Tiêu chí đạt mà hội đồng kiểm tra được**: tỷ lệ đọc thành công >= 99,9%, p95 đọc <= 300 ms, số kết nối PostgreSQL đang dùng dưới 20 mỗi instance, và sau khi khôi phục thì tỷ lệ hit của cache trở lại trên 90% trong vòng 2 phút.",
            "**Theo dõi đúng tín hiệu**: trạng thái breaker theo từng instance, số timeout Redis mỗi giây, số truy vấn PostgreSQL mỗi giây tách theo fallback của cache và bình thường, số lần ghép vào single-flight. Sự cố lẽ ra đã lộ ra lúc 14:02:01 dưới dạng \"breaker mở\" thay vì lúc 14:03 dưới dạng một tỷ lệ lỗi.",
        ]),
        code("bash", `
# staging chaos run, hang mode: drop packets to Redis for 10 minutes
sudo iptables -I OUTPUT -d 10.20.8.0/24 -p tcp --dport 6379 -j DROP
k6 run --env PROFILE=exam-day load/exam-day.js        # reads + submissions, 10 min
sudo iptables -D OUTPUT -d 10.20.8.0/24 -p tcp --dport 6379 -j DROP
redis-cli -h redis-main.staging FLUSHALL               # come back empty, then watch the hit rate recover`, "chaos-redis-hang.sh"),

        h2("8. Lỗi thường gặp trong một buổi review như thế này"),
        bullets([
            "**Gọi tên tác nhân kích hoạt là nguyên nhân gốc.** \"Thay đổi security group\" sẽ lại xảy ra dưới một hình thức khác. Cách nhận ra: các đầu việc chỉ sửa tác nhân kích hoạt (\"review các thay đổi security group\") và không có gì thay đổi trong cách API phụ thuộc vào Redis.",
            "**Thêm dự phòng cho thành phần thay vì gỡ bỏ dependency.** Cách nhận ra: một bản sửa thêm node, replica hay instance trong khi đường request vẫn không thể trả lời nếu thiếu cache.",
            "**Một fallback không có giới hạn thời gian, hoặc không có giới hạn cho chính fallback.** Cái đầu không làm được gì trước một lần treo; cái sau chuyển sự cố ngừng dịch vụ sang PostgreSQL. Cách nhận ra: try/catch bọc quanh một lệnh gọi có timeout 30 giây, hoặc một truy vấn fallback cho mỗi request mà không có single-flight hay giới hạn concurrency.",
            "**Chỉ kiểm thử kiểu lỗi dễ.** Dừng Redis là kiểm thử trường hợp kết nối bị từ chối, vốn thất bại trong 1 ms. Cách nhận ra: một kế hoạch chaos không có chế độ treo hay mất gói tin.",
            "**Health check không nhìn thấy được lỗi.** `/health/live` vẫn xanh, nên không có gì bị đưa ra khỏi vòng xoay và từ phía load balancer không ai nhận ra. Cách nhận ra: một endpoint health duy nhất không có dependency nào, được dùng cho cả liveness lẫn readiness.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Một cache mà đường request không thể thiếu, kết hợp với timeout dài, là một điểm lỗi duy nhất: các slot request dùng chung lan một dependency chậm sang mọi route trong chưa tới một giây.",
            "Hãy dùng bằng chứng để loại trừ các bản sửa: replica không giúp gì khi đường tới mọi node đều hỏng, và thêm instance không giúp gì khi các request đang chờ chứ không làm việc.",
            "Hãy biến cache thành tùy chọn trên đường đọc (timeout 50 ms, fallback sang PostgreSQL, một breaker, single-flight theo từng key) và chứng minh nó bằng một bài kiểm thử chaos vừa giết vừa làm treo Redis, đối chiếu với các tiêu chí đạt dựa trên SLO.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Google SRE book: Addressing Cascading Failures - sre.google/sre-book/addressing-cascading-failures/",
            "AWS Builders' Library: Using load shedding to avoid overload - aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/",
            "Martin Fowler: CircuitBreaker - martinfowler.com/bliki/CircuitBreaker.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): trình bày thiết kế trước một hội đồng review",
            "Hãy chuẩn bị một bài trình bày 10 phút về sự cố này và bản sửa của nó cho một hội đồng review, rồi trình bày với một đồng nghiệp đóng vai hội đồng. Dùng tối đa năm slide: người học đã thấy gì và trong bao lâu; bằng chứng (A đến C) và giả thuyết trong một câu; hai bản sửa bạn đã loại trừ và lý do; bản sửa cùng chi phí của nó đối với PostgreSQL bằng con số; và bài kiểm thử chaos cùng các tiêu chí đạt của nó. Nhờ đồng nghiệp ngắt lời bằng bốn câu hỏi trong D và bằng câu \"chuyện gì xảy ra nếu chính PostgreSQL mới là thứ bị treo?\". Mọi câu trả lời nên chỉ vào một bằng chứng hoặc một con số."),
    ],
});
