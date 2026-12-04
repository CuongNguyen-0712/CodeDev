// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Review thiết kế: luồng đăng ký học, thanh toán & chứng chỉ",
    description:
        "Một ticket hỗ trợ chạm tới mọi service: một người học thanh toán trong đợt giảm giá, được đăng ký học 40 phút sau, nhận điểm bảng xếp hạng gấp đôi cho một bài và không bao giờ nhận được chứng chỉ. Hãy review toàn bộ luồng - thanh toán, đăng ký học, tiến độ, bảng xếp hạng, chứng chỉ - từng mũi tên một: cơ chế nào đem lại từng bảo đảm (một transaction cục bộ, outbox, inbox, một saga với bước bù trừ, đối soát), mỗi mũi tên hỏng thế nào, bạn sẽ nhận ra bằng cách nào, và checklist cần chạy trước khi luồng tiếp theo được deploy.",

    scenario: {
        role: "Lập trình viên backend senior dẫn dắt buổi review thiết kế, nền tảng học CodeDev",
        problem:
            "Ticket #4471, mở hôm thứ Hai. Một người học mua khóa Nhất quán dữ liệu lúc 23:58 đêm giảm giá; nhà cung cấp thanh toán xác nhận ngay lập tức, nhưng khóa học chỉ xuất hiện trên Trang chủ của họ lúc 00:39. Trong tuần, họ nhận +100 thay vì +50 điểm bảng xếp hạng cho bài 7. Chủ nhật, họ đạt 15 trên 15 bài và không có chứng chỉ nào tới. Mỗi team nhìn vào service của mình và thấy nó \"hoạt động đúng thiết kế\". Engineering manager yêu cầu một buổi review toàn bộ luồng trước đợt giảm giá tiếp theo: với mỗi mũi tên giữa các service, ai bảo đảm điều gì, và làm sao ta biết khi nó hỏng?",
    },

    content: [
        h2("1. Sự cố: ba triệu chứng, một luồng"),
        p("Ticket #4471 là một ca review tốt vì mỗi triệu chứng nằm trên một mũi tên khác nhau:"),
        bullets([
            "**Được đăng ký học trễ 41 phút.** Giữa lần commit thanh toán và lượt đăng ký học.",
            "**Điểm gấp đôi cho một bài.** Giữa service tiến độ và bảng xếp hạng.",
            "**Không có chứng chỉ.** Giữa service tiến độ và service chứng chỉ.",
        ]),
        p("Không service đơn lẻ nào bị hỏng. Toàn bộ luồng không có chủ sở hữu, nên không ai nói được bảo đảm nào lẽ ra phải giữ trên mỗi mũi tên. Đó là thứ một buổi review thiết kế tạo ra: một bản đồ từ mỗi mũi tên tới cơ chế bảo vệ nó, các cách nó hỏng, và tín hiệu cho bạn biết nó đã hỏng."),

        h2("2. Đọc bằng chứng"),
        code("text", `
23:58:09  payments       COMMIT payment pay_812 succeeded + outbox ob_88120 PaymentSucceeded
23:58:09  payments       webhook evt_pp_7731 payment.succeeded pay_812 -> 200
23:58:10  outbox-pub     oldest_pending_age_seconds=2214  pending=96412      (sale peak)
00:39:02  outbox-pub     published ob_88120 PaymentSucceeded key=pay_812
00:39:03  enrollment     enrollment enr_5512 created for pay_812

Wed 10:02:03  outbox-pub    published ob_90017 ProgressRecorded as broker msg m-5521
Wed 10:02:03  outbox-pub    process killed before marking ob_90017 published
Wed 10:02:04  leaderboard   inbox insert message_id=m-5521 -> new; +50 points u_77 lesson 7
Wed 10:02:09  outbox-pub    restart; published ob_90017 ProgressRecorded as broker msg m-5530
Wed 10:02:10  leaderboard   inbox insert message_id=m-5530 -> new; +50 points u_77 lesson 7

Sun 18:20:41  certificate   handler error: connection to template-renderer refused (attempt 3/3)
Sun 18:20:41  certificate   moved evt ob_93311 ProgressRecorded(percent=100) to certificate.dlq
              certificate.dlq depth=37, oldest=19 days, no alert configured`, "logs collected for ticket #4471"),
        p("Hãy đọc từng mũi tên một. Lần commit thanh toán và hàng outbox của nó là nguyên tử, và event không bị mất, chỉ bị trễ: outbox đã làm đúng việc của nó còn publisher không theo kịp vào đỉnh giảm giá, và không ai được cảnh báo về điều đó. Điểm bị nhân đôi đến từ việc bảng xếp hạng khử trùng lặp theo **message id của broker**, vốn mới ở mỗi lần publish, thay vì event id, chính là hàng outbox và không bao giờ đổi. Chứng chỉ bị thiếu nằm trong một dead-letter queue đã đầy dần suốt 19 ngày, không có chủ sở hữu và không có phép kiểm tra đối soát nào phía sau."),

        h2("3. Một bảo đảm trên mỗi mũi tên"),
        p("Mỗi cơ chế trong khóa học này đem lại một bảo đảm cụ thể, và không cơ chế nào đem lại nhiều hơn thế. Một buổi review thiết kế chủ yếu là gọi tên chúng một cách chính xác:"),
        bullets([
            "**Một transaction cục bộ** (bài 1.1): các thay đổi trong một database cùng commit hoặc không commit gì. Không có gì vượt ra ngoài database đó.",
            "**Outbox** (bài 1.3 và 2.1): nếu thay đổi nghiệp vụ commit, event sẽ được publish ít nhất một lần, rồi sẽ tới lúc. Không phải đúng một lần, và không phải ngay lập tức.",
            "**Inbox** (bài 2.2 và 2.3): một event được phân phối lại không thay đổi gì ở lần thứ hai, miễn là key là id của chính event và lệnh insert vào inbox dùng chung transaction với tác động.",
            "**Thứ tự theo key** (bài 3.1): các event của một aggregate tới theo thứ tự chúng được publish. Không có thứ tự giữa các aggregate.",
            "**Một saga** (bài 4.1): một luồng nhiều bước kết thúc ở một trạng thái chấp nhận được, hoặc hoàn tất hoặc đã bù trừ. Các trạng thái trung gian hiện ra với mọi người trong lúc nó chạy.",
            "**Đối soát** (bài 4.2): những chênh lệch mà mọi cơ chế trên bỏ sót được tìm ra và sửa, trong chu kỳ chạy của job.",
            "**Giám sát** (bài 5.2): ai đó biết về một bảo đảm bị phá vỡ từ một biểu đồ thay vì từ một ticket.",
        ]),
        callout("info", "Thiết kế đơn giản nhất trước",
            "Bảo đảm rẻ nhất vẫn là một transaction. Nếu thanh toán và lượt đăng ký học nằm trong cùng một database PostgreSQL (một modular monolith, như nhiều nền tảng lúc khởi đầu), hãy xác nhận thanh toán và tạo lượt đăng ký học trong một transaction, và sẽ không có mũi tên nào cần bảo vệ. Chỉ tách chúng vì một lý do bạn gọi tên được, như team riêng, scale riêng hay một ranh giới tuân thủ thanh toán riêng. Mỗi mũi tên bạn thêm cần các cơ chế bên dưới, và mỗi cơ chế cần giám sát."),

        h2("4. Luồng, từng mũi tên một"),
        code("text", `
  Payment provider
        | (A) webhook, retried by the provider
        v
  payments DB --(B) outbox + publisher--> PaymentSucceeded
                                                | (C) inbox + saga step
                                                v
                                         enrollment DB --(C') failure: RefundRequested --> payments
  progress DB --(D) outbox, key = enrollmentId--> ProgressRecorded
                                                |                     |
                                  (E) inbox + ledger           (F) inbox + unique certificate
                                                v                     v
                                          leaderboard           certificate DB --outbox--> email
  (G) reconciliation jobs compare: provider vs payments, payments vs enrollments,
      progress vs certificates, points ledger vs leaderboard`, "the flow under review"),
        flow("arrows", {
            "alt": "Payment provider, payments, broker, enrollments, progress và certificates. Một webhook cập nhật payment và hàng outbox của nó, event đi qua broker tới enrollments với một inbox, và một event progress với hàng outbox đi qua broker tới certificates với một inbox.",
            "caption": "Mỗi mũi tên có cơ chế riêng: update có điều kiện, outbox, inbox, key và ràng buộc unique.",
            "text": {
                "title": "Một đảm bảo trên mỗi mũi tên",
                "steps.0.caption": "Mũi tên A: webhook của provider cập nhật payment bằng một UPDATE có điều kiện, nên webhook bị gửi lại không thay đổi gì.",
                "steps.1.caption": "Mũi tên B: hàng outbox PaymentSucceeded commit cùng payment, và publisher gửi nó ít nhất một lần.",
                "steps.2.caption": "Mũi tên C: service enrollment lấy một hàng inbox theo eventId trong cùng transaction với enrollment.",
                "steps.3.caption": "Mũi tên D: progress ghi một hàng outbox theo key enrollmentId, nên các event của một người học giữ đúng thứ tự.",
                "steps.4.caption": "Mũi tên F: service certificate dùng inbox và unique (user_id, course_id), nên một bản trùng không cấp thêm gì."
            }
        }),
        h3("(A) Nhà cung cấp thanh toán tới payments: một webhook"),
        bullets([
            "**Cơ chế**: xác minh chữ ký; cập nhật hàng thanh toán bằng một lệnh `UPDATE ... WHERE status = 'pending'` có điều kiện, để một webhook được gửi lại hoặc bị trùng không thay đổi gì; payment id của nhà cung cấp là duy nhất trong `payment`.",
            "**Các kiểu hỏng**: webhook không bao giờ tới (endpoint ngừng hoạt động lâu hơn thời gian nhà cung cấp thử lại), tới hai lần, hoặc tới sau khi trình duyệt của người học đã poll trạng thái.",
            "**Phát hiện**: đối soát báo cáo quyết toán hoặc API của nhà cung cấp với `payment` (nhà cung cấp là nguồn dữ liệu gốc về tiền).",
        ]),
        h3("(B) payments tới broker: outbox và publisher"),
        bullets([
            "**Cơ chế**: hàng outbox `PaymentSucceeded` được insert trong cùng transaction với lần cập nhật thanh toán; publisher publish ít nhất một lần và đánh dấu các hàng sau khi broker ack.",
            "**Các kiểu hỏng**: publisher ngừng chạy hoặc quá chậm (41 phút kia), một hàng poison, một lần crash giữa publish và đánh dấu (một bản trùng, mà (C) phải hấp thụ).",
            "**Phát hiện**: `outbox_oldest_pending_age_seconds` gọi người trực ở mức 5 phút. Đêm giảm giá, tuổi đã là 2.214 giây lúc 23:58, nên nó sẽ gọi người trực từ trước nửa đêm khá lâu, chứ không phải qua một ticket hôm thứ Hai.",
        ]),
        h3("(C) PaymentSucceeded tới đăng ký học, và (C') bước bù trừ"),
        bullets([
            "**Cơ chế**: một inbox có key là eventId trong cùng transaction với lệnh insert lượt đăng ký học; một ràng buộc unique `(user_id, course_id)` trên enrollment làm tuyến phòng thủ thứ hai; trạng thái của saga lưu trong một bảng, không phải trong bộ nhớ.",
            "**Các kiểu hỏng**: một lỗi tạm thời (thử lại với backoff), một lỗi vĩnh viễn (khóa học đã lưu trữ, người học bị cấm): saga chuyển sang bù trừ và yêu cầu payments hoàn tiền. Một lần hoàn tiền cũng có thể thất bại, nên saga tiếp tục thử lại nó và cảnh báo nếu nó vẫn bị kẹt.",
            "**Phát hiện**: các saga ở trạng thái chưa kết thúc lâu hơn một khoảng thời gian đã thống nhất; phép kiểm tra đối soát đã-thanh-toán-nhưng-chưa-đăng-ký-học.",
        ]),
        h3("(D) progress tới broker: outbox có key"),
        bullets([
            "**Cơ chế**: mỗi bài đã hoàn thành một hàng outbox, có key là enrollmentId để event của một người học giữ đúng thứ tự; payload mang giá trị tuyệt đối (`completedLessons: 11`, `percent: 73`), không phải delta, nên một bản trùng hay một lần replay không thể cộng hai lần.",
            "**Các kiểu hỏng**: giống (B), cộng thêm các thay đổi schema làm hỏng bên đọc (bài 5.1).",
            "**Phát hiện**: cùng các metric outbox; metric consumer theo version sau khi producer deploy.",
        ]),
        h3("(E) ProgressRecorded tới bảng xếp hạng"),
        bullets([
            "**Cơ chế**: lệnh insert **eventId** vào inbox và lệnh insert vào sổ cái điểm trong một transaction; điểm trên bảng xếp hạng là một read model suy ra từ sổ cái và có thể dựng lại từ nó.",
            "**Các kiểu hỏng**: khử trùng lặp theo id của tầng vận chuyển (lần +50 bị nhân đôi), áp dụng điểm bên ngoài transaction của inbox, phân phối sai thứ tự giữa các partition sau khi đổi key.",
            "**Phát hiện**: tỷ lệ trùng lặp của inbox (ở đây vẫn bằng 0, vì key sai làm mọi bản trùng trông như mới); đối soát sổ cái với bảng xếp hạng.",
        ]),
        h3("(F) ProgressRecorded tới service chứng chỉ"),
        bullets([
            "**Cơ chế**: cấp khi event báo 15 trên 15; một ràng buộc unique `(user_id, course_id)` trên certificate biến lần cấp thứ hai thành no-op; email đi qua outbox riêng của service chứng chỉ, nên \"chứng chỉ đã lưu\" và \"email sẽ được gửi\" commit cùng nhau.",
            "**Các kiểu hỏng**: một dependency ngừng hoạt động đủ lâu để dùng hết số lần thử lại (DLQ), một event tới trước khi lượt đăng ký học được biết ở phía cục bộ, một thay đổi schema phá vỡ về ngữ nghĩa (5.1).",
            "**Phát hiện**: tuổi của DLQ, có chủ sở hữu; phép kiểm tra đối soát đã-hoàn-thành-mà-không-có-chứng-chỉ.",
        ]),
        h3("(G) Đối soát, tấm lưới dưới mọi mũi tên"),
        p("Mỗi phép kiểm tra so sánh một nguồn dữ liệu gốc với những gì được suy ra từ nó, sửa chênh lệch qua đường bình thường (publish event bị thiếu, hoặc gọi cùng handler idempotent) và đếm những gì nó đã sửa:"),
        code("sql", `
-- paid but not enrolled for more than 15 minutes
SELECT p.id AS payment_id, p.user_id, p.course_id, p.succeeded_at
FROM payment p
LEFT JOIN enrollment e ON e.user_id = p.user_id AND e.course_id = p.course_id
WHERE p.status = 'succeeded'
  AND p.succeeded_at < now() - interval '15 minutes'
  AND e.id IS NULL;

-- points ledger versus leaderboard read model
SELECT l.user_id, l.ledger_points, b.score
FROM (SELECT user_id, sum(points) AS ledger_points FROM points_ledger GROUP BY user_id) l
JOIN leaderboard b ON b.user_id = l.user_id
WHERE b.score <> l.ledger_points;`, "reconciliation checks"),
        p("Trong một cấu hình tách database, các phép kiểm tra này chạy trên replica hoặc snapshot được xuất ra từ dữ liệu của mỗi service, không phải bằng một phép join xuyên database trên production; các truy vấn cho thấy cái gì được so sánh, không phải nó chạy ở đâu."),

        challenge("chal_quiz_dce_531"),

        h2("5. Sửa ticket #4471"),
        p("Có bản đồ rồi, mỗi triệu chứng có một cách sửa chính xác và một bài kiểm thử chính xác:"),
        numbered([
            "**Đăng ký học trễ (B)**: gọi người trực theo tuổi của hàng outbox chờ lâu nhất; cho publisher một batch size và mức song song theo partition mà một bài kiểm thử tải ở mức gấp 3 lần đỉnh của đợt giảm giá trước chịu được. Kiểm chứng: phát lại khối lượng outbox của đêm giảm giá trên staging và theo dõi tuổi luôn dưới một phút.",
            "**Điểm gấp đôi (E)**: khử trùng lặp theo eventId mang trong message (id của hàng outbox), không bao giờ theo message id hay offset của broker. Kiểm chứng: một bài kiểm thử publish cùng một hàng outbox hai lần thành hai message broker và mong đợi một hàng sổ cái.",
            "**Thiếu chứng chỉ (F)**: giao `certificate.dlq` cho một chủ sở hữu và một cảnh báo ticket ở mức một giờ; thêm phép kiểm tra đối soát đã-hoàn-thành-mà-không-có-chứng-chỉ; redrive 37 event bị gác lại (an toàn, vì việc cấp là idempotent). Kiểm chứng: số lần sửa của đối soát cho lần redrive bằng 37, rồi giữ ở 0.",
        ]),
        code("typescript", `
// before: the transport id changes on every publish of the same outbox row
await tx.query("INSERT INTO inbox (consumer, event_id) VALUES ('leaderboard', $1) ON CONFLICT DO NOTHING", [msg.brokerMessageId]);

// after: the event's own id, written once by the producer into the outbox row and the envelope
await tx.query("INSERT INTO inbox (consumer, event_id) VALUES ('leaderboard', $1) ON CONFLICT DO NOTHING", [msg.envelope.eventId]);`, "leaderboard/handler.ts"),

        h2("6. Checklist review thiết kế"),
        p("Hãy chạy nó cho mọi luồng mới, và chạy lại mỗi khi thêm một mũi tên. Mỗi câu hỏi cần một câu trả lời cụ thể: một tên bảng, một key, một metric, một link runbook."),
        bullets([
            "**Ranh giới.** Những thay đổi nào phải nguyên tử? Chúng có nằm trong một database không? Nếu có, dùng một transaction và dừng ở đây.",
            "**Publish.** Mọi event có được ghi trong cùng transaction với thay đổi mà nó mô tả không (outbox hoặc CDC, bài 4.3)? Chuyện gì xảy ra nếu tiến trình chết ngay sau commit?",
            "**Định danh.** Mọi event có mang một eventId ổn định do producer tạo ra không? Đó có phải là id mà mọi consumer dùng để khử trùng lặp không?",
            "**Consumer.** Lệnh insert vào inbox có nằm trong cùng transaction với tác động không? Tác động có an toàn khi replay không (giá trị tuyệt đối hoặc một sổ cái có key theo event)? Có một ràng buộc unique làm tuyến phòng thủ thứ hai không?",
            "**Thứ tự.** Partition key là gì? Những consumer nào cần thứ tự, và chuyện gì xảy ra nếu hai event có key khác nhau tới theo thứ tự này hoặc thứ tự ngược lại?",
            "**Thất bại.** Với mỗi bước của một luồng nhiều service: bước bù trừ là gì, nó có thể thất bại không, và người dùng thấy trạng thái nào trong lúc nó chạy?",
            "**Tiến hóa.** Có version trong envelope, một golden example cho mỗi version, và một tolerant reader trong mọi consumer không?",
            "**Phát hiện.** Với mỗi mũi tên: metric nào thay đổi đầu tiên khi nó hỏng, cảnh báo nào kích hoạt, nó dẫn tới runbook nào, và phép kiểm tra đối soát nào sửa phần còn sót?",
            "**Lời hứa.** Người dùng chấp nhận độ trễ bao nhiêu cho mỗi view suy ra (bài 3.3), và các ngưỡng cảnh báo có lấy từ đó không?",
        ]),

        h2("7. Cách kiểm chứng thiết kế"),
        bullets([
            "**Mỗi mũi tên một bài kiểm thử thất bại.** Kill tiến trình sau commit và trước publish (B, D); phân phối mọi message hai lần (C, E, F); replay một topic từ offset 0 (E); làm bước đăng ký học thất bại vĩnh viễn (C'). Mỗi cái là một bài kiểm thử bạn đã viết trong các thử thách của khóa học này, giờ chạy trên các service thật ở staging.",
            "**Đối soát làm oracle.** Sau mỗi bài kiểm thử thất bại, chạy mọi phép kiểm tra: số lần sửa của chúng phải bằng 0 khi hệ thống đã phục hồi, nếu không thì bài kiểm thử đã tìm ra một lỗ hổng.",
            "**Một game day trước đợt giảm giá.** Phát lại lưu lượng đỉnh với publisher bị giới hạn tốc độ, theo dõi cảnh báo nào kích hoạt đầu tiên và runbook có đủ cho một người không viết ra nó hay không.",
        ]),

        h2("8. Lỗi thường gặp khi review"),
        bullets([
            "**\"Broker bảo đảm việc đó.\"** Broker bảo đảm việc phân phối giữa chính nó và các client của nó, không bảo đảm database và event của bạn khớp nhau. Cách nhận ra: một mũi tên mà cơ chế duy nhất được liệt kê là tên broker.",
            "**Tuyên bố exactly-once từ đầu tới cuối.** Thứ bạn xây được là phân phối at-least-once cộng với tác động idempotent. Cách nhận ra: hỏi chuyện gì xảy ra khi publisher crash sau publish và trước khi đánh dấu; nếu câu trả lời là \"không thể xảy ra\", buổi review chưa xong.",
            "**Dùng id của tầng vận chuyển làm định danh.** Message id của broker, offset và receipt handle thay đổi giữa các lần publish hoặc phân phối lại. Cách nhận ra: grep các consumer tìm key được truyền vào lệnh insert vào inbox.",
            "**Coi bước bù trừ như rollback.** Một lần hoàn tiền là một hành động nghiệp vụ mới mà người học nhìn thấy, với các kiểu hỏng riêng của nó. Cách nhận ra: buổi review không có câu trả lời cho \"nếu hoàn tiền thất bại thì sao\" hay \"người học đã thấy gì trong khoảng giữa\".",
            "**Lưới an toàn không có chủ sở hữu.** Một DLQ hay job đối soát không ai đọc. Cách nhận ra: mọi queue và mọi phép kiểm tra trên bản đồ phải ghi tên một team và một cảnh báo.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Mỗi cơ chế đem lại một bảo đảm: transaction nguyên tử ở mức cục bộ, outbox publish ít nhất một lần, inbox làm các lần lặp lại trở nên vô hại, saga kết thúc ở hoàn tất hoặc đã bù trừ, đối soát sửa những gì lọt qua.",
            "Review một luồng từng mũi tên một: cơ chế, cách nó hỏng, và metric, cảnh báo cùng phép kiểm tra đối soát cho bạn biết nó đã hỏng.",
            "Thiết kế đơn giản nhất vẫn là một transaction; mỗi mũi tên bạn thêm phải xứng đáng với outbox, inbox, giám sát và đối soát của nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Transactional outbox pattern - microservices.io/patterns/data/transactional-outbox.html",
            "Saga pattern - microservices.io/patterns/data/saga.html",
            "Tài liệu PostgreSQL: logical replication (cho phương án CDC của bài 4.3) - postgresql.org/docs/current/logical-replication.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Vẽ luồng thanh toán -> đăng ký học -> tiến độ -> bảng xếp hạng -> chứng chỉ trên một trang, bằng các hộp và mũi tên. Trên mỗi mũi tên, ghi ba thứ: cơ chế bảo vệ nó (transaction, outbox, inbox, bước saga, ràng buộc unique), kiểu hỏng bạn sợ nhất ở đó, và metric hoặc phép kiểm tra đối soát sẽ báo cho bạn. Rồi làm tương tự cho một luồng trong hệ thống của bạn và mang bản vẽ tới buổi review thiết kế tiếp theo."),
    ],
});
