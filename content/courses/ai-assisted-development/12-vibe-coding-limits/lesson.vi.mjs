// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Vibe coding: khi nào nên dùng, khi nào dừng & cách ghi nhật ký dùng AI",
    description:
        "Cùng một lập trình viên đã vibe code một bản demo khiến nhóm sản phẩm thích thú và một migration dữ liệu ghi đè ngày hoàn thành của 18.000 người học. Bạn sẽ học vibe coding là gì, nó là công cụ đúng ở đâu (prototype, script dùng một lần), nó phải dừng ở đâu (xác thực, thanh toán, migration dữ liệu, dữ liệu của người dùng), cognitive debt tốn kém thế nào, những tín hiệu cho biết bạn nên ngừng prompt để tự debug, và một nhật ký dùng AI trung thực giúp pull request của bạn dễ review hơn ra sao.",

    scenario: {
        role: "Lập trình viên và tech lead, nền tảng học CodeDev",
        problem:
            "Thứ Sáu, một lập trình viên dựng một bài quiz bấm được \"Tôi nên học khóa nào tiếp theo?\" cho buổi demo sản phẩm trong hai giờ, hoàn toàn bằng prompt, và nó thành công lớn. Thứ Hai, cùng lập trình viên đó dùng đúng cách ấy cho việc backfill cột mới progress_percent trên learning.enrollments: một prompt, chấp nhận, chạy. Script còn ghi đè cả completed_at. 18.000 người học đã hoàn thành khóa học bị nhận ngày thứ Hai làm ngày hoàn thành, chứng chỉ hiển thị sai ngày, và EXP thưởng hoàn thành khóa học bị tính lại cho một số người. Không ai giải thích được vì sao script đụng tới completed_at, vì không ai đã đọc nó.",
    },

    content: [
        h2("1. Sự cố: cùng một thói quen, khác mức rủi ro"),
        p("Bản demo thứ Sáu và migration thứ Hai được viết theo cùng một cách. Cả hai lần, lập trình viên mô tả mục tiêu, chấp nhận thứ trợ lý tạo ra, chạy nó, và đánh giá kết quả bằng việc nó có vẻ chạy được hay không. Bản demo thành công vì không có gì phụ thuộc vào nó: nó chạy trên dữ liệu giả, không ai bảo trì nó, và nó bị xóa sau buổi họp. Migration thất bại vì đúng lý do đó theo chiều ngược lại: nó chạy trên dữ liệu production, không dễ hoàn tác, và tính chất duy nhất quan trọng (\"chỉ thay đổi progress_percent\") chưa bao giờ được kiểm tra."),
        p("Bài học này nói về việc phân biệt hai tình huống đó trước khi bạn bắt đầu, và về việc nhận ra sớm khi tình huống này đã biến thành tình huống kia."),

        h2("2. Đọc bằng chứng"),
        p("Migration đã chạy trên production, đúng như khi được sinh ra:"),
        code("sql", `
-- 20261026_backfill_progress_percent.sql (AI-generated, accepted without edits)
UPDATE learning.enrollments e
SET progress_percent = round(100.0 * p.done / p.total),
    completed_at = CASE WHEN p.done = p.total THEN now() ELSE NULL END
FROM (
  SELECT enrollment_id,
         count(*) FILTER (WHERE completed) AS done,
         count(*) AS total
  FROM learning.lesson_progress
  GROUP BY enrollment_id
) p
WHERE p.enrollment_id = e.id;`, "the migration"),
        p("Yêu cầu đã nói \"backfill progress_percent from lesson_progress\". Trợ lý còn \"giữ completed_at nhất quán\", nghe có vẻ hữu ích nhưng sai hai lần: người học đã hoàn thành khóa học nhận `now()` thay vì ngày hoàn thành thật, và người học có khóa học được thêm bài học từ sau khi họ hoàn thành thì mất luôn trạng thái hoàn thành. Lần chạy local trông hoàn hảo:"),
        code("text", `
$ psql codedev_local -f 20261026_backfill_progress_percent.sql
UPDATE 40

$ psql codedev_prod -f 20261026_backfill_progress_percent.sql
UPDATE 2104388`, "terminal"),
        p("Bốn mươi dòng dữ liệu seed, không lỗi, không có lý do để nhìn kỹ hơn. Câu hỏi lẽ ra đã bắt được lỗi chỉ cần một truy vấn: bao nhiêu dòng thay đổi `completed_at`?"),
        code("sql", `
-- dry run: what would the UPDATE change, column by column?
SELECT count(*) FILTER (WHERE e.completed_at IS DISTINCT FROM
         CASE WHEN p.done = p.total THEN now() ELSE NULL END) AS completed_at_changes,
       count(*) AS rows_touched
FROM learning.enrollments e
JOIN (SELECT enrollment_id, count(*) FILTER (WHERE completed) AS done, count(*) AS total
      FROM learning.lesson_progress GROUP BY enrollment_id) p ON p.enrollment_id = e.id;`, "dry run"),
        p("Với một migration lẽ ra chỉ thêm một tỉ lệ phần trăm, bất kỳ giá trị `completed_at_changes` khác 0 nào cũng là biển báo dừng. Việc sửa chữa mất một ngày: khôi phục `completed_at` từ bản sao lưu hằng đêm, tính lại EXP thưởng cho những người học bị ảnh hưởng, và cấp lại chứng chỉ."),

        h2("3. Ý chính: vibe coding là một chế độ làm việc, không phải một trình độ"),
        p("Andrej Karpathy đặt tên cho cách làm này vào tháng 2 năm 2025: bạn mô tả thứ mình muốn, chấp nhận code mà không đọc, dán lỗi trở lại cho tới khi nó chạy, và gần như quên rằng code đó tồn tại. Thuật ngữ lan nhanh tới mức Collins chọn \"vibe coding\" làm Từ của năm 2025. Đặc điểm cốt lõi không phải là dùng AI; mà là **không đọc kết quả** và chỉ đánh giá nó qua hành vi trên những trường hợp bạn tình cờ thử."),
        h3("Khi nào nó là công cụ đúng"),
        bullets([
            "**Prototype và demo** để trả lời một câu hỏi (\"người học có dùng một bài quiz gợi ý khóa học không?\") rồi bị bỏ đi hoặc viết lại.",
            "**Script dùng một lần** có kết quả nhìn thấy được: đổi tên 200 file ảnh, chuyển một file CSV sang JSON một lần, vẽ một biểu đồ cho buổi họp.",
            "**Khám phá một API hay thư viện chưa quen** trong một dự án nháp, để nắm hình dạng của nó trước khi bạn viết phiên bản thật.",
            "**Công cụ cá nhân** chỉ mình bạn chạy, trên dữ liệu của chính bạn, nơi một lỗi chỉ làm bạn mất vài phút.",
        ]),
        p("Điểm chung của chúng: code sẽ không được bảo trì, không có dữ liệu của người khác đi qua nó, và nếu nó sai bạn sẽ thấy ngay và thiệt hại nhỏ."),
        h3("Nó phải dừng ở đâu"),
        bullets([
            "**Xác thực và phân quyền**: một phép kiểm tra \"chạy được\" với tài khoản của bạn và cho mọi tài khoản đi qua trông y hệt nhau trong một buổi demo.",
            "**Thanh toán và mọi thứ dính tới tiền hoặc phần thưởng EXP**: trừ tiền hai lần và thưởng hai lần chỉ xuất hiện khi có thử lại và xử lý đồng thời, những thứ bạn sẽ không thử bằng tay.",
            "**Migration và backfill dữ liệu**: chúng chạy một lần, trên mọi thứ, và khó hoàn tác. Sự cố trên là ví dụ kinh điển.",
            "**Mọi thứ có dữ liệu của người dùng**: dữ liệu cá nhân, bài nộp, tiến độ. Sai sót trở thành sự cố quyền riêng tư.",
            "**Code người khác sẽ bảo trì**: nếu không ai hiểu nó lúc được merge, sẽ không ai hiểu nó lúc nó hỏng.",
        ]),
        p("Với những trường hợp này, hãy dùng AI theo cách phần còn lại của khóa học dạy: spec và acceptance test trước (bài 2), bước nhỏ, đọc mọi diff trước khi chấp nhận (bài 4), và một lượt review kiểm tra các phần nguy hiểm (bài 7-9)."),
        h3("Cognitive debt"),
        p("Mỗi thay đổi đã chấp nhận mà bạn không giải thích được là một khoản vay. Code chạy hôm nay, nhưng sự hiểu biết lẽ ra đi kèm với nó thì không có, và tiền lãi sẽ trả sau: trong một sự cố lúc nửa đêm, trong một lượt review mà không ai trả lời được \"sao cái này lại ở đây?\", hoặc khi thay đổi tiếp theo phá vỡ một giả định không ai biết là có tồn tại. Các nhà nghiên cứu ở MIT Media Lab dùng thuật ngữ **cognitive debt** (nợ nhận thức) trong một nghiên cứu năm 2025 về những người viết bài luận với trợ lý AI, những người sau đó nhớ và làm chủ ít hơn nhiều so với những gì họ đã viết ra. Điều tương tự xảy ra với code. Prototype gánh được khoản nợ này vì chúng bị xóa đi; code production thì không."),
        callout("info", "Một phép thử nhanh trước khi chấp nhận diff",
            "Bạn có giải thích được từng dòng thay đổi cho một người review, và nói được thứ gì sẽ hỏng nếu bỏ nó đi không? Nếu không, bạn đang vibe coding, dù công cụ được gọi là gì. Điều đó ổn với bản demo thứ Sáu và không ổn với migration thứ Hai."),

        h2("4. Khi nào nên ngừng prompt để tự debug"),
        p("Cách khác khiến vibe coding đi sai là vòng lặp: một bài kiểm thử thất bại, bạn dán lỗi, trợ lý sửa một thứ gì đó, bài kiểm thử vẫn thất bại, bạn lại dán. Mỗi vòng chồng thêm thay đổi lên các thay đổi. Những tín hiệu sau cho thấy vòng lặp không hội tụ:"),
        bullets([
            "**Lần thử thất bại thứ ba cho cùng một vấn đề.** Hai lần thử là bình thường; lần thứ ba không tiến triển nghĩa là trợ lý không có thông tin nó cần, và thêm prompt sẽ không tạo ra thông tin đó.",
            "**Bạn không giải thích được diff hiện tại.** Nếu bạn không thể dẫn một đồng đội đi qua những gì đã thay đổi kể từ commit xanh gần nhất, bạn không còn biết trạng thái code của chính mình.",
            "**Các bản sửa nhắm vào bằng chứng.** Trợ lý sửa giá trị mong đợi của bài kiểm thử, xóa một assertion, hoặc bọc lỗi trong một `try/catch` trả về giá trị mặc định. Triệu chứng biến mất còn bug thì ở lại.",
            "**Lỗi cứ chạy lòng vòng.** Mỗi lần thử thất bại một kiểu khác, ở những file khác. Các thay đổi không thu hẹp được vấn đề.",
        ]),
        p("Việc nên làm thay vào đó là debug bình thường, và nó nhanh vì vấn đề thường nhỏ:"),
        numbered([
            "**Dừng lại và quay về chỗ vững chắc.** Commit hoặc stash thử nghiệm, và quay về commit gần nhất mà các bài kiểm thử còn pass.",
            "**Tái hiện bằng trường hợp thất bại nhỏ nhất.** Một bài kiểm thử, ít input nhất. Với bug chuỗi ngày học: hai timestamp và một múi giờ.",
            "**Tự đọc code trên đường đi đó.** Thêm một dòng log hoặc một breakpoint ở chỗ giá trị bắt đầu sai. Viết ra một giả thuyết trước khi bạn thay đổi bất cứ thứ gì.",
            "**Rồi mới đưa AI trở lại, với một câu hỏi chính xác.** \"streakDay() dùng getDate() trên một Date theo múi giờ của server; làm sao lấy ngày lịch theo một múi giờ IANA cho trước bằng Intl?\" nhận được câu trả lời đúng thường xuyên hơn nhiều so với \"sửa bài kiểm thử đang thất bại\".",
        ]),

        challenge("chal_quiz_aad_431"),

        h2("5. Nhật ký dùng AI"),
        p("Người review cần biết nên nhìn vào đâu. Một nhật ký ngắn, trung thực ở cuối phần mô tả pull request cho họ biết điều đó, và chỉ tốn hai phút để viết khi phiên làm việc còn mới. Mẫu của CodeDev:"),
        code("text", `
AI usage log
- Tool: <assistant / agent>, <how many sessions>
- Main prompts: <the 2-4 prompts that shaped the code, summarised>
- Where the AI was wrong: <wrong assumptions, invented APIs or packages, edits outside the task>
- Fixed by hand: <what you rewrote, and why>
- Verified: <tests added or run, manual checks, queries>
- Not verified: <what you did not check, so the reviewer can decide>`, "PULL_REQUEST_TEMPLATE.md (excerpt)"),
        p("Ba quy tắc giữ cho nhật ký hữu ích:"),
        bullets([
            "**Nói cụ thể về các sai sót.** \"Dùng giờ local của server thay vì múi giờ của người học\" đưa người review tới đúng hàm; \"vài bản sửa\" không đưa họ tới đâu cả.",
            "**Tách phần được sinh ra khỏi phần đã hiểu.** Những phần bạn tự viết lại bằng tay và những phần được bao bởi acceptance test bạn viết trước cần ít sự chú ý hơn một khối lớn được chấp nhận nguyên trạng. Hãy nói rõ phần nào là phần nào.",
            "**Đừng dùng nó như một lời miễn trừ.** \"Được AI sinh ra\" không chuyển trách nhiệm đi đâu cả. Bạn là tác giả của thứ bạn merge; nhật ký giúp người khác kiểm tra công việc của bạn, nó không bào chữa cho công việc đó.",
        ]),
        p("Theo thời gian, các nhật ký cũng dạy cả nhóm vài điều: trợ lý làm tốt những việc nào, nó lặp lại sai sót nào (và file hướng dẫn hay bài kiểm thử nào sẽ ngăn được chúng), và ở đâu không nên tin gợi ý của nó chút nào."),

        h2("6. Cách kiểm chứng rằng bạn vẫn ở đúng phía"),
        bullets([
            "**Trước khi bắt đầu**, phân loại việc cần làm: dùng một lần hay sẽ được merge? Có dữ liệu của người dùng, tiền, xác thực hay migration đi qua nó không? Ghi câu trả lời vào issue.",
            "**Trước khi chấp nhận một diff**, áp dụng phép thử giải thích từng dòng ở mục 3.",
            "**Trước khi chạy một migration**, chạy truy vấn dry run đếm thay đổi theo từng cột, tạo bản sao lưu hoặc viết down migration, và thử nó trên một bản sao dữ liệu có kích thước như production.",
            "**Trước khi mở pull request**, điền nhật ký dùng AI, kể cả những gì bạn chưa kiểm chứng.",
            "**Khi một vòng lặp bắt đầu**, đếm số lần thử. Tới lần thứ ba, dừng lại và debug.",
        ]),

        h2("7. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Đưa prototype lên production.** Cách nhận ra: một branch demo được merge \"vì nó đã chạy rồi\", không có bài kiểm thử và không có spec. Viết lại nó theo quy trình bình thường, dùng prototype làm spec.",
            "**Tin vào bản tóm tắt của trợ lý về chính code của nó.** Cách nhận ra: câu \"migration này idempotent và an toàn\" được trích trong một pull request làm bằng chứng. Bản tóm tắt là một lời khẳng định; dry run và các bài kiểm thử mới là bằng chứng.",
            "**Prompt xuyên qua một lỗi suốt một giờ.** Cách nhận ra: một phiên làm việc có mười phiên bản của câu \"vẫn lỗi, sửa đi\". Dừng ở lần thứ ba.",
            "**Chấp nhận một bản sửa chỉnh bài kiểm thử.** Cách nhận ra: một diff mà giá trị mong đợi thay đổi trong cùng commit với code. Hỏi xem hành vi đúng là gì trước khi chấp nhận bên nào.",
            "**Nhật ký dùng AI trống rỗng hoặc chỉ để trang trí.** Cách nhận ra: \"AI đã giúp với PR này\". Một nhật ký hữu ích nêu tên các sai sót và các phép kiểm tra.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Vibe coding nghĩa là chấp nhận code mà không đọc. Nó là công cụ đúng cho prototype, demo và script dùng một lần, và là công cụ sai cho xác thực, thanh toán, migration dữ liệu và mọi thứ có dữ liệu của người dùng.",
            "Code không được đọc là cognitive debt. Ngừng prompt ở lần thử thất bại thứ ba hoặc khi bạn không giải thích được diff, quay về commit xanh gần nhất và debug từ trường hợp thất bại nhỏ nhất.",
            "Kết thúc mọi pull request có AI hỗ trợ bằng một nhật ký dùng AI trung thực: các prompt chính, AI đã sai ở đâu, bạn đã sửa gì bằng tay, và những gì đã và chưa được kiểm chứng.",
        ]),
        callout("tip", "Tiếp theo: điều khiển coding agent",
            "Khóa học này giữ AI trong vòng kiểm soát chặt: bạn prompt, bạn đọc, bạn quyết định. Khóa Agentic Coding (E7 trong lộ trình CodeDev) đi xa hơn: chạy coding agent trên những việc dài hơn với quyền hạn, sandbox, hook, subagent và các phép kiểm tra tự động giữ chúng trong khuôn khổ."),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một tính năng nhỏ trong một dự án phụ. Dựng nó một lần dưới dạng prototype vibe coding trong một branch nháp và bấm giờ. Rồi dựng lại nó thật sự: spec và bài kiểm thử trước, đọc mọi diff, và một nhật ký dùng AI ở cuối. So sánh hai bản: prototype đã sai ở đâu mà bạn sẽ không nhận ra nếu không có bài kiểm thử?"),
    ],
});
