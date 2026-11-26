// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Đánh đổi chi phí: mỗi thành phần tốn bao nhiêu",
    description:
        "Hóa đơn cloud tháng Mười của CodeDev là 47.569 USD so với budget 5.000 USD, và 96% trong đó là các worker chấm bài được định cỡ cho một mức đỉnh ngày thi chỉ kéo dài vài phút. Bạn sẽ học cách dựng một bảng chi phí hằng tháng từ số đơn vị và đơn giá, thấy mỗi kiểu tăng trưởng làm dịch chuyển dòng nào, so sánh managed với tự host trên tổng chi phí thay vì hóa đơn, tính giá một số chín của độ khả dụng trước khi mua nó, và nhận ra khi nào một thiết kế đơn giản hơn đáp ứng được các yêu cầu với một phần nhỏ chi phí.",

    scenario: {
        role: "Kỹ sư backend phụ trách budget hạ tầng của CodeDev",
        problem:
            "Sau kỳ thi tháng Mười, kết quả chấm bài trễ 25 phút, và bản sửa được đưa ra ngay trong đêm đó là đặt số replica tối thiểu của deployment trình chấm bài thành 1.530, số slot cần để chấm mức đỉnh ngày thi 340 bài nộp/giây mà không hề có tồn đọng. Không ai đặt lại nó. Giờ bộ phận tài chính chuyển tiếp hóa đơn tháng Mười: 47.569 USD cho một nền tảng có budget 5.000 USD mỗi tháng. Cũng trong tuần đó, một kỹ sư đề xuất chuyển sang một region thứ hai active-active \"để đạt 99,99%\" với khoảng 3.000 USD thêm mỗi tháng. Trưởng nhóm yêu cầu một trang: mỗi thành phần tốn bao nhiêu, cái gì đáng trả tiền, và cái gì không.",
    },

    content: [
        h2("1. Sự cố: một bản sửa tốn 45.000 USD mỗi tháng"),
        p("Hóa đơn, gom theo thành phần (tài khoản cloud của nền tảng gắn tag thành phần cho mọi tài nguyên):"),
        code("text", `
CodeDev production, October 2026          USD
api (6 x 1 vCPU) + load balancer            205
postgresql (HA, 500 GB, backups)          1,000
redis (cache + leaderboard, 2 nodes)        220
submission queue (requests)                   9
grader workers (1,530 x 1 vCPU)          45,900
certificate worker                           15
logs + traces (400 GB ingested)             200
object storage + email                       20
-----------------------------------------------
total                                    47,569`, "billing export, by component tag"),
        p("Có hai điều nổi bật. Một dòng chiếm 96% hóa đơn. Và đó là dòng của một workload có mức đỉnh kéo dài vài phút trong một số ít ngày mỗi tháng: các trình chấm bài được định cỡ cho phút tồi tệ nhất rồi bị tính tiền cho mọi phút. Bản sửa tháng Mười đã giải quyết một vấn đề có thật (điểm trễ) bằng công cụ đắt nhất có thể. Bài học này nói về việc nhìn ra điều đó trước khi hóa đơn làm thay bạn."),
        callout("info", "Về các mức giá trong bài học này",
            "Các đơn giá bên dưới là những con số lập kế hoạch đã làm tròn, được chọn cho bài tập, không phải báo giá của nhà cung cấp nào: 1 vCPU-tháng compute cho container = 30 USD, hàng đợi managed = 0,40 USD mỗi triệu request, thu nhận log = 0,50 USD mỗi GB, một giờ kỹ sư = 50 USD tính đủ mọi chi phí. Hãy thay chúng bằng công cụ tính giá của nhà cung cấp của bạn và mức lương của chính bạn. Phương pháp không đổi; các kết luận thường cũng không đổi, vì chúng đến từ những tỷ lệ 10x tới 100x, không phải từ chữ số thứ ba."),

        h2("2. Đọc bằng chứng: chi phí = số đơn vị x đơn giá"),
        p("Mỗi dòng của một hóa đơn cloud là một số lượng thứ gì đó nhân với một mức giá. Hãy viết số lượng đó ra cùng nguồn của nó, giống cách bài 2 viết ra các ước lượng năng lực tải, và hóa đơn trở nên dự đoán được:"),
        code("text", `
line              units (how we got them)                                     price            monthly
api               6 vCPU: 6 instances x 1 vCPU, sized for p95 300 ms reads     $30/vCPU          $180
                  + 1 load balancer                                                              $25
postgresql        primary + standby, 4 vCPU / 16 GB each; 500 GB; backups       (managed plan)  $1,000
redis             primary + replica, 6 GB                                       (managed plan)    $220
queue             100k submissions/day x 3 requests x 30 days = 9M; + polling   $0.40 / 1M        $9
graders           slots x 1 vCPU each (see section 3)                           $30/vCPU          ???
certificates      0.5 vCPU                                                      $30/vCPU          $15
logs + traces     400 GB/month at 10% trace sampling                            $0.50/GB          $200
storage + email   ~1 GB of PDFs, ~150k emails                                   (plans)            $20`, "cost-sheet.txt"),
        p("Con số 100.000 bài nộp mỗi ngày là một giả định cho bảng này: 20.000 người học hoạt động mỗi ngày, mỗi người khoảng 5 bài nộp. Thói quen hữu ích là mọi con số đều có lý do đặt cạnh nó, nhờ đó khi một đầu vào thay đổi (nhiều người học hơn, nhiều bài nộp hơn mỗi người học, một trình chấm bài chậm hơn) bạn biết dòng nào dịch chuyển và dịch chuyển bao nhiêu."),

        h2("3. Định cỡ dòng đắt tiền theo hình dạng tải thật"),
        p("Trình chấm bài là thành phần duy nhất có chi phí đi theo mức đỉnh. Theo Little's Law, số slot bận = tốc độ đến x thời gian mỗi job. Với việc chấm bài mất 1 đến 8 giây (lấy trung bình 4,5 giây):"),
        code("text", `
load                               arrivals     busy slots (x 4.5 s)
average day                        1.2 /s          ~5
busiest hour of a normal day       4 /s            ~18
exam peak (first minutes)          340 /s          ~1,530`, "grader-load.txt"),
        p("Mức đỉnh ngày thi gấp khoảng 280 lần mức trung bình. Trả tiền cho nó cả tháng chính là điều bản sửa tháng Mười đã làm. Ba phương án thay thế, tính giá với cùng đơn giá (30 USD mỗi slot-tháng, khoảng 0,041 USD mỗi slot-giờ):"),
        numbered([
            "**Năng lực tải cho mức đỉnh luôn bật**: 1.530 slot = **45.900 USD/tháng**. Không bao giờ có tồn đọng, và 99,7% trong đó nhàn rỗi vào một ngày bình thường.",
            "**Baseline cộng scale theo lịch cho các khung giờ thi**: 40 slot luôn bật (1.200 USD) và 400 slot trong 4 khung giờ thi dài 3 giờ mỗi tháng (360 slot thêm x 12 giờ = 4.320 slot-giờ, khoảng 180 USD) = **khoảng 1.380 USD/tháng**. Giờ thi được biết trước, nên việc scale lên bắt đầu 15 phút trước kỳ thi thay vì phản ứng sau khi hàng đợi đã phình ra.",
            "**Như trên, với 800 slot trong khung giờ thi**: thêm khoảng 200 USD mỗi tháng.",
        ]),
        p("Phương án 2 khiến người học phải trả giá gì? 400 slot chấm khoảng 89 job/giây. Nếu mức đỉnh 340/giây kéo dài 3 phút, khoảng 61.000 bài nộp đến và 16.000 được chấm, nên một lượng tồn đọng khoảng 45.000 tích lại. Bài nộp cuối cùng của mức đỉnh chờ khoảng 45.000 / 89 = 8,5 phút để có điểm. Việc chấp nhận vẫn đạt mục tiêu 2 giây chỉ khi hàng đợi có giới hạn của bài 8 còn chỗ cho lượng tồn đọng đó: bài 8 định cỡ giới hạn bằng thông lượng x thời gian chờ đã hứa, nên một lời hứa 10 phút ở 89 job/giây cần khoảng 53.000 chỗ, không phải 5.000 chỗ của kỳ thi thử. Với 800 slot, thời gian chờ tệ nhất giảm xuống dưới 3 phút. Với mức đỉnh 1 phút mà bài 2 đã lập kế hoạch, 400 slot đáp ứng R2c (kết quả trong vòng 5 phút, bài 1); một mức đỉnh 3 phút thì không, nên tài liệu thiết kế phải nói rõ nó lập kế hoạch cho mức đỉnh nào."),
        p("Giờ quyết định là một câu hỏi sản phẩm có gắn giá: \"điểm thi trong vòng 10 phút\" tốn khoảng 1.400 USD mỗi tháng, \"trong vòng 3 phút\" khoảng 1.600 USD, \"ngay lập tức, luôn luôn\" 45.900 USD. Trước khi chọn, hãy kiểm tra nút thắt cổ chai tiếp theo: 800 slot ghi kết quả nghĩa là khoảng 180 lần ghi kết quả mỗi giây vào PostgreSQL, nằm gọn trong mức primary xử lý được, nhưng hãy viết phép kiểm tra đó ra."),
        callout("warning", "Autoscaling không phải là năng lực tải miễn phí",
            "Autoscaling phản ứng khởi động các pod chấm bài mới sau khi hàng đợi đã phình ra, và pod cần thời gian để được schedule và khởi động. Với một mức đỉnh đến trong phút đầu tiên của kỳ thi, hãy scale theo lịch, giữ scale phản ứng làm phương án dự phòng cho tải ngoài kế hoạch, và đặt một mức tối đa để một bug hay một cuộc tấn công không thể scale hóa đơn lên không giới hạn. Các rate limit theo từng người dùng của bài 7 cũng là một cơ chế kiểm soát chi phí."),

        h2("4. Scale mỗi thành phần tốn bao nhiêu"),
        p("Các thành phần không đắt lên theo cùng một cách. Biết hình dạng đường chi phí của từng thành phần cho bạn biết tăng trưởng sẽ gây đau ở đâu trước:"),
        bullets([
            "**API (stateless)**: tuyến tính và rẻ. Traffic gấp đôi thì số instance khoảng gấp đôi; thêm một instance mất vài phút. Hiếm khi là dòng phải lo.",
            "**PostgreSQL**: một hàm bậc thang. Một instance lớn hơn làm giá tăng khoảng gấp đôi mỗi bậc; một read replica thêm nguyên một instance; scale các lần ghi vượt quá một primary (partitioning, sharding) tốn nhiều tháng kỹ sư, không phải tiền. Đó là lý do thiết kế giữ các lần đọc nóng trong cache và bảng xếp hạng trong Redis: chúng bảo vệ thứ đắt nhất khi phải scale.",
            "**Redis**: tính giá theo bộ nhớ. Bảng xếp hạng cho 200.000 người học là vài chục megabyte; nó sẽ không chi phối hóa đơn. Bộ nhớ cache tăng theo những gì bạn chọn để cache, nên hãy đo tỷ lệ hit trước khi mua thêm.",
            "**Hàng đợi**: tính theo request, và tí hon ở quy mô này: 9 triệu request là khoảng 4 USD. Tiền không bao giờ nằm ở đó.",
            "**Trình chấm bài**: tuyến tính theo số slot và do mức đỉnh chi phối. Đây là dòng cần đầu tư kỹ thuật.",
            "**Observability**: tăng theo traffic nhân với độ chi tiết. Log debug để bật, hoặc trace ở mức sampling 100%, có thể sánh ngang dòng API. Hãy lấy mẫu trace, giữ các trace lỗi, và đặt thời gian lưu giữ theo từng loại tín hiệu (khóa Observability with OpenTelemetry nói về sampling).",
            "**Dịch vụ bên thứ ba**: thanh toán là một tỷ lệ phần trăm trên mỗi giao dịch bán do hợp đồng với nhà cung cấp ấn định, email tính theo từng thư. Chúng scale theo doanh thu và người dùng hơn là theo tải; hãy đưa chúng vào bảng để tổng số trung thực.",
        ]),

        h2("5. Managed hay tự host: so sánh tổng chi phí, không phải hóa đơn"),
        p("Hóa đơn chỉ là một phần chi phí của một thành phần. Có người vá nó, nâng cấp nó, thiết lập failover, kiểm thử việc khôi phục và bị gọi dậy giữa đêm. Hãy đưa thời gian đó vào bảng:"),
        code("text", `
                         invoice   engineer time / month          total     risk the sheet does not show
redis, managed            $220     ~1 h  (upgrades click-through)  $270      provider's failover, tested by them
redis, 2 VMs self-run     $120     ~6 h  (patching, Sentinel,      $420      our failover, tested when we test it
                                          monitoring, upgrades)
postgresql, managed     $1,000     ~2 h                          $1,100      PITR restore is a button; still drill it
postgresql, self-run      $340     ~12 h (HA, backups, PITR,     $940      a restore nobody has practised
                                          upgrades, on-call)`, "managed-vs-self-hosted.txt"),
        bullets([
            "**Managed thường thắng ở quy mô của CodeDev.** Khoản tiết kiệm trên Redis biến mất một khi tính cả số giờ của team; với PostgreSQL các con số sát nhau và rủi ro của một lần khôi phục chưa được kiểm thử là thứ quyết định.",
            "**Tự host thắng** khi phần phụ phí của managed đã lớn hơn số người cần để vận hành nó cho tốt (một dàn máy lớn hơn nhiều), khi bạn cần thứ mà dịch vụ managed không hỗ trợ (một extension, một phiên bản, một cấu hình), hoặc khi các quy định về nơi lưu trú dữ liệu (data residency) đòi hỏi điều đó.",
            "**Có những thành phần không mua được.** Sandbox chấm bài là sản phẩm của chính CodeDev. Thời gian kỹ sư dành cho nó trước tiên, và đó là thêm một lý lẽ để mua những phần phổ thông.",
        ]),

        h2("6. Chi phí của một số chín"),
        p("Mục tiêu về độ khả dụng dễ viết ra và đắt khi phải đạt. Hãy bắt đầu với những gì mỗi con số cho phép trong một tháng 30,4 ngày:"),
        code("text", `
target     downtime allowed / month    what it usually takes
99.5 %     3 h 39 min                  one instance per component, backups, manual restore by a human
99.9 %     43.8 min                    multi-zone: managed HA database, 2+ API instances, automatic failover
99.95 %    21.9 min                    + no single point of failure on the critical path, failover drills,
                                         degrade instead of fail (lesson 9)
99.99 %    4.4 min                     + no human in the recovery loop: 4 minutes is less than the time to
                                         page someone and open a laptop; often multi-region`, "nines.txt"),
        p("Hai sự thật thay đổi cách bạn chi tiền cho độ khả dụng:"),
        bullets([
            "**Các dependency nối tiếp thì nhân với nhau.** Một request cần API (99,99%), PostgreSQL (99,95%) và Redis (99,9%) khả dụng nhiều nhất là 0,9999 x 0,9995 x 0,999 = khoảng 99,84%. Mua một database tốt hơn không thể nâng con số đó vượt quá dependency yếu nhất còn nằm trên đường đi.",
            "**Số chín rẻ nhất là gỡ một dependency ra khỏi đường đi.** Cơ chế suy giảm của bài 9 (tiến độ vẫn hoạt động khi bảng xếp hạng và cache thì không) đưa Redis ra khỏi phép nhân: khi đó đường học chỉ cần API và PostgreSQL. Việc đó tốn code và một game day, không phải một region thứ hai.",
        ]),
        p("Và các mục tiêu không nhất thiết phải giống nhau cho mọi hành trình. Tài liệu thiết kế của CodeDev có thể nói: đường học 99,95% (cao hơn vào ngày thi, được bảo vệ bởi việc scale theo lịch ở trên), bảng xếp hạng 99% và được phép cũ, chứng chỉ đo bằng độ mới (được cấp trong vòng 1 giờ), thanh toán tốt đến mức nhà cung cấp thanh toán cho phép. Khi đó mỗi mục tiêu là thứ bạn có thể chi trả và đo được."),
        challenge("chal_quiz_sdc_521"),

        h2("7. Khi một thiết kế đơn giản hơn thắng"),
        p("Một thành phần xứng đáng có chỗ của nó khi đáp ứng một yêu cầu mà thiết kế đơn giản hơn không đáp ứng được, với mức giá doanh nghiệp chấp nhận. Hãy hỏi về mọi ô trong kiến trúc: **phương án đơn giản hơn có đạt được các con số trong yêu cầu không?** Nếu có, phương án phức tạp phải nêu tên thứ nó mua được. Ba ví dụ của CodeDev:"),
        bullets([
            "**Service chứng chỉ là một service được deploy riêng, hay là thêm một loại job trên worker pool sẵn có?** Ở mức vài trăm chứng chỉ mỗi ngày, loại job đó đáp ứng mọi yêu cầu; một service riêng thêm một pipeline deploy, các dashboard, một lịch trực on-call và các lệnh gọi qua mạng. Hãy tách nó ra khi nó cần một runtime, cách scale hoặc ranh giới bảo mật khác, không phải trước đó.",
            "**Region thứ hai, active-active?** Nó làm hạ tầng tăng gần gấp đôi (khoảng 3.000 USD mỗi tháng trên bảng đã chỉnh lại khoảng 3.050 USD) và biến mọi lần ghi thành một câu hỏi về tính nhất quán giữa các region cho tiến độ và bài nộp. Một region duy nhất trải trên nhiều zone đạt 99,9 đến 99,95% nếu đường quan trọng không có SPOF. Hãy mua region đó khi một yêu cầu (một hợp đồng, một cơ quan quản lý, một chi phí đo được của sự cố ngừng dịch vụ cấp region) đòi hỏi nó.",
            "**Bảng xếp hạng trong Redis, hay một bảng PostgreSQL?** Một bảng có index sẽ phục vụ được top 100 cho 200.000 người học. Thiết kế giữ sorted set của Redis vì Redis đã có sẵn cho cache và việc tra cứu thứ hạng vẫn rẻ khi bảng lớn lên, nhưng đó là một nhận định mà tài liệu phải nêu ra cùng phương án thay thế của nó, không phải một mặc định của ngành.",
        ]),
        callout("tip", "Quyết định đảo ngược được thì có thể làm rẻ ngay bây giờ",
            "Bắt đầu với phương án đơn giản hơn là an toàn nhất khi nó dễ thay đổi về sau. Chuyển job chứng chỉ sang service riêng của nó về sau là vài ngày làm việc. Gỡ bỏ một mô hình dữ liệu đa region thì không. Hãy dành công sức thiết kế và tiền bạc cho những lựa chọn khó đảo ngược."),

        h2("8. Cách kiểm chứng một ước lượng chi phí"),
        bullets([
            "**Gắn tag thành phần cho mọi tài nguyên** và so sánh bản xuất hóa đơn với bảng mỗi tháng. Một dòng lệch quá khoảng 20% phải có một lời giải thích bằng văn bản.",
            "**Đặt cảnh báo budget theo từng thành phần** ở giá trị kỳ vọng, không chỉ một cảnh báo trên tổng số. Dòng trình chấm bài của tháng Mười lẽ ra đã cảnh báo ngay ngày đầu tiên.",
            "**Đo mức sử dụng** của dòng đắt tiền: số slot chấm bài bận theo thời gian so với số slot được cấp. Năng lực tải nhàn rỗi lớn vào những ngày bình thường là tiền có thể lấy lại.",
            "**Tổng duyệt mức đỉnh** trên staging bằng một bài kiểm thử tải ở 340 bài nộp/giây trên cấu hình scale theo lịch, và ghi lại lượng tồn đọng cùng độ trễ chấm bài tệ nhất. Đó là bằng chứng cho quyết định \"điểm trong vòng 10 phút\".",
            "**Tính giá yêu cầu, không phải thành phần.** Với mỗi yêu cầu phi chức năng trong tài liệu thiết kế, hãy viết ra nó chi phối những dòng nào của bảng. Nếu không dòng nào thay đổi khi bỏ một yêu cầu, thì yêu cầu đó không phải thứ chi phối chi phí.",
        ]),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Định cỡ cho mức đỉnh và trả tiền cho nó cả tháng.** Cách nhận ra: mức sử dụng trung bình của một thành phần chỉ ở một chữ số trong khi mức sử dụng lúc đỉnh gần 100%.",
            "**So sánh hóa đơn thay vì tổng chi phí.** Cách nhận ra: một đề xuất tự host không có dòng nào cho việc vá, nâng cấp, kiểm thử failover và trực on-call.",
            "**Mua một số chín cho một thành phần.** Cách nhận ra: đề xuất cải thiện độ khả dụng của database trong khi một dependency khác có con số thấp hơn vẫn nằm trên cùng đường request.",
            "**Tối ưu dòng rẻ.** Cách nhận ra: một tuần dành để thay một hàng đợi 9 USD trong khi dòng chiếm 96% hóa đơn không đổi.",
            "**Autoscaling không có mức trần.** Cách nhận ra: không có số replica tối đa, nên một cơn bão retry hay một lần lạm dụng endpoint nộp bài bằng script cũng là một sự cố về hóa đơn.",
        ]),

        h2("10. Tóm tắt"),
        bullets([
            "Hãy dựng bảng hằng tháng dưới dạng số đơn vị nhân đơn giá với một lý do cạnh mỗi con số, tìm dòng chi phối, và định cỡ nó theo hình dạng tải thật: baseline cộng các mức đỉnh theo lịch, với độ trễ nó gây ra được tính giá như một quyết định sản phẩm.",
            "Hãy so sánh managed với tự host trên hóa đơn cộng thời gian kỹ sư cộng rủi ro; ở quy mô của CodeDev managed thường thắng, và thời gian kỹ sư dành cho những gì không mua được.",
            "Hãy tính giá từng số chín trước khi mua nó: các dependency nối tiếp nhân với nhau, nên gỡ một dependency ra khỏi đường quan trọng thường là số chín rẻ nhất, và một thiết kế đơn giản hơn thắng mỗi khi nó đáp ứng các yêu cầu đã viết ra.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Google SRE book: Embracing Risk (chi phí của mỗi số chín thêm vào, error budget) - sre.google/sre-book",
            "AWS Builders' Library: Using load shedding to avoid overload - aws.amazon.com/builders-library",
            "Công cụ tính giá của nhà cung cấp cloud của bạn để có đơn giá hiện hành; các mức giá trong bài học này là những con số lập kế hoạch.",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Hãy điền bảng chi phí cho thiết kế CodeDev của bạn với giá thật từ công cụ tính giá của một nhà cung cấp: mỗi thành phần một dòng, số đơn vị kèm lý do, đơn giá và tổng hằng tháng. Sau đó trả lời ba câu hỏi trong một ghi chú ngắn: dòng nào chi phối, thay đổi một yêu cầu nào sẽ cắt giảm hóa đơn nhiều nhất, và đường quan trọng của bạn có thể đạt độ khả dụng bao nhiêu từ các con số của những dependency trên đó."),
    ],
});
