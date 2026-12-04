// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Nhất quán cuối cùng mà người dùng chấp nhận được",
    description:
        "Người học hoàn thành một khóa học, mở trang chứng chỉ và đọc thấy \"Bạn chưa có chứng chỉ nào\" - chứng chỉ tới 20 giây sau, khi bộ phận hỗ trợ đã cấp bản trùng bằng tay. Bạn sẽ học nhất quán cuối cùng có nghĩa là gì với người dùng, cách cho người vừa thực hiện thay đổi đọc được chính dữ liệu mình vừa ghi (read-your-writes), cách hiển thị trạng thái đang chờ thay vì một trạng thái sai, cách giới hạn và đo độ cũ của dữ liệu từ đầu tới cuối, và dữ liệu nào không bao giờ được nhất quán cuối cùng: thanh toán, số dư và tính duy nhất của lượt đăng ký học.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Sau khi một chiến dịch marketing làm số lượt hoàn thành khóa học tăng gấp đôi, bộ phận hỗ trợ nhận 61 ticket chỉ trong một buổi chiều: \"Tôi đã hoàn thành khóa học nhưng không có chứng chỉ.\" Mỗi người học trong số đó đều có chứng chỉ chỉ vài giây tới một phút sau. Trước đó, 14 người học đã được cấp chứng chỉ bằng tay qua công cụ admin, rồi nhận thêm một chứng chỉ thứ hai, với số khác, từ hệ thống. Nhiều người học bấm \"Đánh dấu đã hoàn thành\" ở bài cuối hết lần này tới lần khác. Không có gì trong pipeline bị lỗi.",
    },

    content: [
        h2("1. Sự cố: không có gì lỗi, mà người dùng vẫn thấy lỗi"),
        p("Cấp chứng chỉ là một chuỗi: service tiến độ đánh dấu lượt đăng ký học là đã hoàn thành, outbox của nó publish `enrollment.completed`, service chứng chỉ tiêu thụ event đó và cấp chứng chỉ. Sau các bài trước, mỗi bước đều đúng và idempotent. Đây là buổi chiều của một người học, ghép lại từ log theo trace id:"),
        code("text", `
14:02:07.112  web         POST /lessons/l_12/complete u_17            -> 200 {"progress":100}
14:02:07.130  progress    enrollment e_9001 completed_at set (commit)
14:02:07.950  outbox      enrollment.completed e_9001 published (p2 offset 4410)
14:02:08.300  web         GET /me/certificates u_17                   -> 200 []
                          page: "You have no certificates yet"
14:02:15.020  support     ticket #5512 "completed the course but no certificate"
14:02:31.004  certificates consumer received p2#4410 (consumer lag 23 s at peak)
14:02:31.420  certificates CRT-2026-08812 issued for e_9001`, "trace 7b1e..., learner u_17"),
        p("Hệ thống đã làm đúng những gì nó được thiết kế để làm: chứng chỉ tồn tại 24 giây sau lúc hoàn thành. Lỗi nằm ở điều trang web **nói** lúc 14:02:08. \"Bạn chưa có chứng chỉ nào\" là sai - người học đã đạt được một chứng chỉ - và nó đẩy người dùng bấm lại, viết cho bộ phận hỗ trợ, rồi bộ phận hỗ trợ hành động theo đó."),

        flow("lag", {
            "alt": "Một dòng thời gian tính bằng giây với bốn làn. Service progress commit việc hoàn thành và outbox publish event. Ở giây 1,3 trang web hiển thị chưa có chứng chỉ. Consumer certificates, chậm 23 s, nhận event ở giây 24 và cấp chứng chỉ 24 giây sau khi hoàn thành.",
            "caption": "Không có gì thất bại, nhưng trang đã báo \"chưa có\" trong khi chứng chỉ vẫn đang trên đường tới.",
            "text": {
                "title": "Một trang đọc quá sớm",
                "events.0.label": "đã hoàn thành",
                "events.1.label": "đã publish",
                "events.2.label": "chưa có chứng chỉ",
                "events.3.label": "đã nhận",
                "events.4.label": "đã cấp",
                "spans.0.label": "độ trễ",
                "steps.0.caption": "Số giây sau 14:02:07. Service progress commit việc hoàn thành và outbox publish enrollment.completed.",
                "steps.1.caption": "Người học mở trang ở giây 1,3: \"You have no certificates yet\". Điều đó sai, nhưng chưa có gì thất bại.",
                "steps.2.caption": "Consumer certificates chậm 23 s. Nó nhận event ở giây 24 và cấp chứng chỉ 24 giây sau khi hoàn thành."
            }
        }),
        h2("2. Nhất quán cuối cùng có nghĩa là gì với người dùng"),
        p("Một hệ thống nhất quán cuối cùng khi, nếu không có lần ghi mới nào tới, mọi bản sao và mọi read model đều hội tụ về cùng một trạng thái. Định nghĩa đó thiếu hai điều, và người dùng nhận ra cả hai:"),
        bullets([
            "**Không có giới hạn thời gian.** \"Cuối cùng\" có thể là 50 ms hoặc 40 phút. Giới hạn chỉ tồn tại nếu bạn đặt nó, đo nó và cảnh báo theo nó.",
            "**Nó không nói gì về những gì người dùng thấy trong lúc đó.** Trong lúc đó, một read model có thể hiển thị một giá trị **chưa** có ở đó (chứng chỉ bị thiếu), một giá trị **đi lùi** (một lần tải lại được phục vụ bởi một replica còn chậm hơn replica trước), hoặc thiếu **chính thay đổi** của người dùng (một người học đã đổi tên mà vẫn thấy tên cũ).",
        ]),
        p("Nhất quán cuối cùng là một tính chất của dữ liệu. Nó có chấp nhận được hay không là một tính chất của **trải nghiệm**: một bảng xếp hạng cũ 30 giây vẫn ổn nếu nó nói rõ điều đó; một trang chứng chỉ ghi \"không có\" trong 30 giây thì không ổn, vì người học đọc nó như một sự thật về những gì họ đã đạt được."),

        h2("3. Dữ liệu phải luôn nhất quán mạnh"),
        p("Trước khi thiết kế trải nghiệm khi có độ trễ, hãy quyết định chỗ nào hoàn toàn không được phép trễ. Một quy tắc hiệu quả: **một bất biến mà tiền, quyền truy cập hay tính duy nhất phụ thuộc vào phải được kiểm tra ở nơi lần ghi xảy ra, trong một transaction - không bao giờ dựa trên một read model.**"),
        bullets([
            "**Thanh toán**: một thanh toán đã được capture hay chưa là do service thanh toán và nhà cung cấp quyết định, không bao giờ do một projection của các event thanh toán.",
            "**Tính duy nhất của lượt đăng ký học**: mỗi người học và khóa học chỉ một lượt đăng ký học là một ràng buộc `UNIQUE (learner_id, course_id)` trên bảng enrollments, được chính lệnh `INSERT` kiểm tra. Một search index hay cache nói \"chưa đăng ký học\" có thể chậm vài giây.",
            "**Số dư có giới hạn**: một ví điểm không được xuống dưới 0 sẽ bị trừ bằng một lệnh update có điều kiện (`UPDATE wallets SET balance = balance - $1 WHERE learner_id = $2 AND balance >= $1`) và số hàng được kiểm tra.",
            "**Quyền truy cập ngay sau khi mua**: người học vừa trả tiền phải mở được khóa học. Đó là read-your-writes cho người thực hiện (mục tiếp theo), được phục vụ từ nguồn.",
        ]),
        p("Mọi thứ được suy ra để hiển thị - bảng xếp hạng, dashboard, danh sách chứng chỉ, tìm kiếm, gợi ý, bộ đếm - đều có thể trễ, miễn là người dùng được cho biết sự thật trong lúc đó."),
        callout("info", "Đơn giản trước đã",
            "Nếu người thực hiện cần kết quả ngay lập tức và nó nằm trong cùng database, hãy làm nó trong cùng transaction và bỏ qua event. Chỉ làm một bước thành bất đồng bộ khi nó thuộc về một service hay read model khác, và độ trễ là chấp nhận được với những người sẽ thấy nó."),

        h2("4. Read-your-writes cho người thực hiện"),
        p("Người vừa thực hiện một thay đổi là người có khả năng tìm nó nhất, ngay lập tức. Ba kỹ thuật, từ đơn giản nhất tới tổng quát nhất:"),
        numbered([
            "**Trả lời command bằng trạng thái mới.** `POST /lessons/l_12/complete` đã biết khóa học đã hoàn thành; nó trả về `{ progress: 100, certificate: { status: \"pending\" } }` và trang hiển thị đúng điều đó, không cần đọc lại từ read model.",
            "**Gộp nguồn dữ liệu gốc vào view cho chủ sở hữu của nó.** Danh sách chứng chỉ kết hợp các chứng chỉ đã cấp (read model) với các lượt đăng ký học đã hoàn thành nhưng chưa được cấp chứng chỉ (nguồn). Nhóm thứ hai được hiển thị là đang chờ.",
            "**Mang theo một version.** Lần ghi trả về một version - số thứ tự của event, hoặc với một replica PostgreSQL là vị trí commit từ `pg_current_wal_lsn()` - và client gửi nó kèm lần đọc tiếp theo. Server chỉ trả lời từ replica hay read model nếu nó đã đạt tới version đó (`pg_last_wal_replay_lsn()` trên một replica), nếu không thì từ primary hoặc nguồn. Một cửa sổ thời gian cố định (\"đọc từ primary trong 5 s sau một lần ghi\") rẻ hơn, và chỉ đúng khi độ trễ còn dưới cửa sổ đó.",
        ]),
        code("typescript", `
// certificates.controller.ts - GET /me/certificates
@Get("me/certificates")
async list(@CurrentLearner() learnerId: string): Promise<CertificateView[]> {
  const [issued, completed] = await Promise.all([
    this.certificates.findByLearner(learnerId),          // read model: eventually consistent
    this.enrollments.findCompleted(learnerId),           // source of truth: committed with the progress
  ]);
  const certified = new Set(issued.map((c) => c.enrollmentId));
  const pending = completed
    .filter((e) => !certified.has(e.id))
    .map((e): CertificateView => ({
      enrollmentId: e.id,
      courseId: e.courseId,
      status: Date.now() - e.completedAt.getTime() > 10 * 60_000 ? "delayed" : "pending",
    }));
  return [...issued.map((c): CertificateView => ({ ...c, status: "issued" })), ...pending];
}`, "certificates.controller.ts"),
        p("Giờ trang có ba trạng thái trung thực: **issued** (hiển thị và tải về), **pending** (\"Chứng chỉ của bạn đang được cấp - việc này thường mất chưa tới một phút\", được cập nhật bằng một push event hoặc poll có backoff), và **delayed** (\"Việc này đang lâu hơn bình thường; chúng tôi đã được thông báo\") khi vượt quá giới hạn. Không ai cần mở ticket, và bộ phận hỗ trợ không có lý do gì để cấp chứng chỉ bằng tay."),
        callout("warning", "Đang chờ là một lời hứa",
            "Hiển thị \"đang chờ\" ràng buộc bạn vào kết quả. Chỉ hiển thị nó khi nguồn dữ liệu gốc nói chứng chỉ đã đạt được, và cảnh báo khi một mục ở trạng thái đang chờ quá giới hạn - nếu không, trang chỉ chuyển câu nói sai từ \"không có\" thành \"sắp có\"."),

        h2("5. Giới hạn độ cũ, và đo nó từ đầu tới cuối"),
        p("Hãy viết giới hạn ra dưới dạng một mục tiêu mà người dùng nhận ra được, ví dụ: **95% chứng chỉ được cấp trong vòng 60 s sau khi hoàn thành khóa học, 99,9% trong vòng 10 phút.** Rồi đo nó từ sự kiện ở nguồn tới kết quả nhìn thấy được, không đo từng chặng:"),
        code("sql", `
SELECT percentile_cont(0.50) WITHIN GROUP (ORDER BY lag_s) AS p50_s,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY lag_s) AS p95_s,
       max(lag_s)                                          AS max_s,
       avg((lag_s > 60)::int)                              AS share_over_60s
FROM (
  SELECT extract(epoch FROM c.issued_at - e.completed_at) AS lag_s
  FROM enrollments e
  JOIN certificates c ON c.enrollment_id = e.id
  WHERE e.completed_at >= now() - interval '1 day'
) t;

-- completed, not certified, older than the bound: the alert (and the input of reconciliation, lesson 4.2)
SELECT e.id, e.learner_id, e.course_id, now() - e.completed_at AS waiting
FROM enrollments e
LEFT JOIN certificates c ON c.enrollment_id = e.id
WHERE e.completed_at < now() - interval '10 minutes' AND c.id IS NULL;`, "certificate freshness (run where both tables are visible, e.g. the analytics replica)"),
        p("Truy vấn thứ hai quan trọng hơn truy vấn thứ nhất: một phép kiểm tra từ đầu tới cuối còn bắt được những gì metric từng chặng bỏ sót. Mỗi chặng vẫn đáng có con số riêng, vì nó cho bạn biết thời gian đã đi **đâu** khi mục tiêu bị trượt:"),
        bullets([
            "**Outbox**: các hàng chưa được publish và tuổi của hàng lâu nhất (bài 2.1).",
            "**Broker**: consumer lag theo partition, tính bằng số message và, hữu ích hơn, bằng thời gian (bây giờ trừ timestamp của message tiếp theo cần tiêu thụ).",
            "**Consumer**: thời gian chạy của handler và lỗi, cùng các message bị gửi vào dead-letter queue - đã được tiêu thụ, mà vẫn chưa được áp dụng.",
            "**Read model**: timestamp của event được áp dụng cuối cùng, hiển thị cho người dùng ở chỗ có ích (\"Bảng xếp hạng được cập nhật 12 s trước\").",
        ]),

        challenge("chal_quiz_dce_331"),

        h2("6. Cách kiểm chứng trải nghiệm"),
        bullets([
            "**Kiểm thử với một consumer chậm.** Trong một bài kiểm thử tích hợp, giữ consumer chứng chỉ lại, hoàn thành một khóa học và assert rằng GET /me/certificates trả về khóa học ở trạng thái pending; sau đó thả nó ra và assert issued. Lặp lại với clock đã vượt giới hạn và assert delayed.",
            "**Một người học tổng hợp.** Cứ năm phút một lần, một tài khoản kiểm thử hoàn thành một khóa học kiểm thử một bài trên production và ghi lại chứng chỉ của nó mất bao lâu. Nó đo đúng những gì người dùng trải nghiệm, kể cả lúc 3 giờ sáng khi không có người học thật nào ở đó để nhận ra.",
            "**Kiểm tra read-your-writes.** Đổi tên một người học kiểm thử và đọc hồ sơ 100 lần trong một vòng lặp qua API thông thường; đếm số lần đọc trả về tên cũ. Với một version token, con số phải bằng 0; với một cửa sổ thời gian, hãy chạy nó trong lúc độ trễ replica tăng vọt.",
            "**Bộ phận hỗ trợ là một tín hiệu.** Gắn tag cho các ticket về dữ liệu \"bị thiếu\". Số ticket đó giảm sau khi trạng thái đang chờ được triển khai là bằng chứng thay đổi đã hiệu quả.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Hiển thị \"không có\" từ một read model.** Cách nhận ra: một thông báo trạng thái rỗng trên một trang chỉ được cấp dữ liệu từ một projection, không xem tới nguồn cho dữ liệu của chính người dùng.",
            "**Quyết định một bất biến bằng một read model.** Cách nhận ra: một phép kiểm tra \"đã đăng ký học chưa?\" hay \"đủ số dư chưa?\" dựa trên cache hay search index trước một lần ghi tốn tiền.",
            "**Đo một chặng rồi gọi đó là độ mới.** Cách nhận ra: metric độ mới duy nhất là consumer lag; không có gì so sánh completed_at với issued_at.",
            "**Một trạng thái đang chờ không có giới hạn.** Cách nhận ra: các mục có thể ở trạng thái \"pending\" mãi mãi mà không có cảnh báo và không có trạng thái delayed.",
            "**Sửa độ trễ bằng sleep.** Cách nhận ra: một `setTimeout` hay một độ trễ chuyển hướng cố định \"để dữ liệu kịp có\". Nó làm chậm mọi người dùng mà vẫn thất bại vào lúc tệ nhất.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Nhất quán cuối cùng không có giới hạn sẵn và không nói gì về những gì người dùng thấy trong lúc chờ: hãy thiết kế các trạng thái trung gian (đang chờ, bị chậm, \"tính đến lúc\") để trang không bao giờ nói điều sai.",
            "Cho người thực hiện read-your-writes: trả lời command bằng trạng thái mới, gộp nguồn dữ liệu gốc cho dữ liệu của chính người dùng, hoặc so sánh version - không dùng bộ hẹn giờ.",
            "Giữ thanh toán, số dư và tính duy nhất của lượt đăng ký học nhất quán mạnh ở nơi lần ghi xảy ra; giới hạn mọi thứ khác bằng một mục tiêu mà bạn đo từ đầu tới cuối và cảnh báo theo nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu PostgreSQL: system administration functions (pg_current_wal_lsn, pg_last_wal_replay_lsn, pg_last_xact_replay_timestamp) và hot standby - postgresql.org/docs/current",
            "microservices.io: Transactional outbox và Saga patterns",
            "Werner Vogels, \"Eventually Consistent\" (Communications of the ACM, 2009): read-your-writes, monotonic reads và session guarantees",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê mọi trang của ứng dụng web CodeDev được cấp dữ liệu từ một read model hướng sự kiện. Với mỗi trang, hãy viết người dùng thấy gì khi nó trễ, câu đó có thể sai hay không, mục tiêu độ mới bạn sẽ đặt, và truy vấn hay metric đo nó."),
    ],
});
