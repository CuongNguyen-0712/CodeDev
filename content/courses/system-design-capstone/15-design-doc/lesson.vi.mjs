// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Viết tài liệu thiết kế",
    description:
        "Tài liệu thiết kế nền tảng CodeDev quay về từ buổi review kiến trúc với 14 nhận xét, và mười trong số đó hỏi cùng một điều: làm sao chúng ta biết? Bạn sẽ học cách viết một tài liệu thiết kế mà người review kiểm tra được: bối cảnh, mục tiêu và phi mục tiêu, yêu cầu có con số, ước lượng kèm giả định, kiến trúc và luồng dữ liệu, mô hình dữ liệu, failure mode, chi phí, các phương án đã cân nhắc, một rollout có thể hoàn tác từng bước và một kế hoạch kiểm chứng gắn mỗi yêu cầu với một bài kiểm thử. Sau đó học cách review một tài liệu như vậy.",

    scenario: {
        role: "Tech lead viết tài liệu thiết kế nền tảng CodeDev cho hội đồng review kiến trúc",
        problem:
            "Team đã dành hai tuần cho \"CodeDev Platform v2 - design\", 23 trang mô tả mọi service, bảng và endpoint. Hội đồng review kiến trúc trả nó về sau một buổi họp với 14 nhận xét: \"'High traffic on exam day' (traffic cao vào ngày thi) không phải là một con số\", \"Tại sao là một sorted set của Redis mà không phải một bảng PostgreSQL? Không có gì được so sánh\", \"What happens to submissions when the queue is down?\" (chuyện gì xảy ra với bài nộp khi hàng đợi sập?), \"Mục 9 nói 'roll back if needed' (rollback nếu cần) - thay đổi này thêm một cột và backfill 40 triệu hàng tiến độ\", \"How will we know the launch worked?\" (làm sao chúng ta biết lần ra mắt đã thành công?). Không nhận xét nào nói thiết kế sai. Tất cả đều nói người review không thể biết nó có đúng hay không. Ngày ra mắt còn năm tuần nữa.",
    },

    content: [
        h2("1. Sự cố: một tài liệu dài mà không review được"),
        p("Các nhận xét của hội đồng, gom theo thứ chúng đòi hỏi:"),
        code("text", `
ARB review, CodeDev Platform v2 - design (v0.3)              14 comments

missing numbers (5)
  #1  "High traffic on exam day" - how high? Peak per second? For how long?
  #4  "Fast submission" - what is fast, at which percentile?
  #9  "Eventually consistent leaderboard" - how eventually? Seconds? Hours?
missing alternatives (3)
  #2  Why a Redis sorted set and not a PostgreSQL table at 200k learners?
  #7  Why a separate certificate service?
missing failure behaviour (3)
  #5  What happens to submissions when the queue is down?
  #11 What does a learner see when Redis is down?
missing rollout / verification (3)
  #12 "Roll back if needed": the migration backfills 40M progress rows. Back to what?
  #13 How will we know the launch worked? Which dashboard, which numbers?
  #14 Who decides to stop the rollout, using which signal?`, "arb-comments-v0.3.txt"),
        p("Hai mươi ba trang mô tả hệ thống **là gì**. Gần như không có gì nói **tại sao**, **bao nhiêu** hay **làm sao chúng ta biết**. Đó là cách thất bại phổ biến nhất của một tài liệu thiết kế: nó đọc như tài liệu của code chưa tồn tại, nên người review không tìm ra các quyết định, chứ đừng nói kiểm tra chúng. Bản sửa không phải là thêm trang. Bản v0.4 được hội đồng phê duyệt dài 11 trang."),

        h2("2. Tài liệu thiết kế dùng để làm gì, và khi nào không nên viết"),
        p("Một tài liệu thiết kế tồn tại để đưa ra một quyết định **trước khi** việc thay đổi nó trở nên đắt đỏ, và để người khác kiểm tra quyết định đó. Mọi thứ trong đó nên phục vụ một trong ba người đọc:"),
        bullets([
            "**Người review** lúc này: tôi có kiểm tra được mọi khẳng định không? Đằng sau nó có một con số, một ước lượng kèm giả định, hay một bài kiểm thử không?",
            "**Team** trong lúc xây dựng: chúng ta đang xây cái gì, cố ý không xây cái gì, và nó được đưa lên production theo thứ tự nào?",
            "**Người kỹ sư một năm sau**: tại sao nó lại như thế này, còn gì khác đã được cân nhắc, và điều gì phải thay đổi thì quyết định mới thay đổi?",
        ]),
        p("Khi nào **không** nên viết: một bản sửa bug, một thay đổi sau một flag có thể tắt trong một phút, hoặc một quyết định đảo ngược được với chi phí thấp. Ở đó một ADR ngắn hoặc một mô tả pull request tốt là đủ. Hãy viết tài liệu thiết kế khi thay đổi khó hoàn tác (một mô hình dữ liệu, một ranh giới service mới, một migration, một API công khai), khi nó đụng tới nhiều team, hoặc khi nó thay đổi điều nền tảng hứa với người dùng (độ khả dụng, độ trễ, thời gian lưu giữ dữ liệu)."),

        h2("3. Các mục, và mỗi mục phải chứa gì"),
        p("Mỗi mục bên dưới ứng với một bài học trong khóa này, nên bạn đã có sẵn chất liệu. Thứ tài liệu bổ sung là mối liên kết giữa chúng: mọi yêu cầu được đáp ứng bởi thứ gì đó trong kiến trúc, mọi thành phần xuất hiện trong failure mode và chi phí, và mọi khẳng định đều có cách để kiểm tra."),
        numbered([
            "**Bối cảnh và vấn đề.** Nửa trang: người dùng là ai, hôm nay cái gì đang sai hoặc thiếu, kèm bằng chứng (một sự cố, một metric, một số lượng yêu cầu hỗ trợ). Chưa có giải pháp.",
            "**Mục tiêu và phi mục tiêu (non-goal).** Mục tiêu là kết quả đạt được. Phi mục tiêu là những thứ người đọc có thể mong đợi nhưng bạn cố ý không làm (\"không multi-region trong v2\", \"không có bảng xếp hạng thời gian thực cho các khóa học dưới 50 người học\"). Phi mục tiêu ngăn được một nửa số tranh cãi khi review.",
            "**Yêu cầu.** Chức năng (hệ thống làm gì) và phi chức năng với con số, percentile và điều kiện: 200.000 người học đã đăng ký tài khoản, 20.000 người hoạt động mỗi ngày, mức đỉnh 340 bài nộp/giây vào ngày thi, p95 300 ms cho các lần đọc, p95 2 giây cho việc chấp nhận bài nộp (bài 1).",
            "**Ước lượng.** Traffic, lưu trữ, slot chấm bài, kết nối, với các giả định viết ngay bên cạnh (bài 2). Người review phải đổi được một giả định và tính lại.",
            "**Kiến trúc và luồng dữ liệu.** Các thành phần, mỗi thành phần sở hữu gì, và đường đi của hai hoặc ba request quan trọng nhất, từng bước một: nộp bài, chấm bài, cập nhật tiến độ và bảng xếp hạng (bài 3 và bài 10).",
            "**Mô hình dữ liệu.** Các bảng giữ nguồn dữ liệu gốc, các key của chúng và các ràng buộc cưỡng chế những bất biến (một bài nộp cho mỗi idempotency key, tiến độ không bao giờ đi lùi), cùng những kho nào là projection có thể dựng lại (bài 4, 6 và 11).",
            "**Failure mode.** Bảng từ bài 13, với cách phát hiện, phạm vi ảnh hưởng, biện pháp giảm thiểu và cách mỗi hàng đã được kiểm chứng.",
            "**Chi phí.** Bảng hằng tháng từ bài 14 và các yêu cầu chi phối những dòng lớn nhất của nó.",
            "**Các phương án đã cân nhắc.** Với mỗi quyết định lớn, ít nhất một phương án thay thế thật, được so sánh trên các yêu cầu, và lý do nó thua. \"Chuẩn của ngành\" không phải là một lý do.",
            "**Rollout.** Các giai đoạn, flag, migration theo thứ tự expand/contract, mỗi giai đoạn có thể rollback về đâu, và tín hiệu dừng nó.",
            "**Kiểm chứng.** Làm sao bạn biết nó hoạt động: bài kiểm thử tải, game day, dashboard và SLO, gắn với từng yêu cầu một.",
            "**Câu hỏi còn mở và nhật ký quyết định.** Cái gì chưa được quyết định, ai quyết định, trước khi nào; và sau buổi review, cái gì đã được quyết định và tại sao.",
        ]),
        callout("info", "Con số làm cho tài liệu review được",
            "Nhận xét #9 hỏi \"how eventually?\" (cuối cùng là bao lâu?). Câu trả lời của bản v0.4: \"Bảng xếp hạng phản ánh một bài nộp đã đạt trong vòng 10 giây ở p95 khi vận hành bình thường (R7), và được dựng lại từ PostgreSQL trong vòng 5 phút sau khi mất Redis; đo được: p99 1,8 giây trong bài kiểm thử tải, dựng lại 200.000 người học trong 3 phút 10 giây.\" Một câu như thế kết thúc một cuộc thảo luận. \"Eventually consistent\" (nhất quán cuối cùng) thì mở ra một cuộc."),

        h2("4. Ví dụ minh họa: những phần của tài liệu CodeDev mà hội đồng đã yêu cầu"),
        h3("Yêu cầu, với phép kiểm tra viết cạnh từng dòng"),
        code("text", `
ID     requirement                                                    check (section 11)
NF-1   Reads: p95 <= 300 ms at 20,000 DAU, normal day                 load test L1 + SLO dashboard "reads"
NF-2   Submit accepted: p95 <= 2 s at 340/s for 3 min (exam peak)     load test L2 (exam profile)
NF-3   Exam grading: graded <= 10 min after acceptance, exam day      load test L2: worst grading delay
NF-4   Leaderboard fresh within 10 s p95 (R7); rebuilt <= 5 min       load test L1; rebuild drill R1
NF-5   Learning path 99.95 % / month; works with Redis down           SLO dashboard; game day G1 (Redis stopped)
NF-6   No submission lost or graded twice into the score             idempotency tests; game day G2 (kill -9 grader)
NF-7   Cost <= $5,000 / month at current scale                       billing export by component tag, monthly`, "design-doc s3: requirements"),
        p("NF-2 và NF-3 lập kế hoạch cho một mức đỉnh ngày thi dài 3 phút, dài hơn mức đỉnh 1 phút của bài 2, và NF-3 chấp nhận 10 phút cho nó: mức giá mà buổi review chi phí đã chọn (bài 14). Mốc 5 phút của R2c (bài 1) vẫn đúng với mức đỉnh 1 phút, và nhật ký quyết định ghi rõ điều đó, để người review không thấy hai con số cho một lời hứa."),
        h3("Mô hình dữ liệu: nguồn dữ liệu gốc và các bất biến của nó"),
        code("sql", `
-- PostgreSQL is the source of truth; Redis holds a cache and a rebuildable leaderboard projection.
CREATE TABLE submissions (
    id               uuid PRIMARY KEY,
    user_id          uuid        NOT NULL REFERENCES users(id),
    challenge_id     text        NOT NULL,
    idempotency_key  text        NOT NULL,
    status           text        NOT NULL CHECK (status IN ('accepted', 'grading', 'passed', 'failed')),
    score            integer,
    accepted_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, idempotency_key)                 -- NF-6: a retried submit returns the first row
);

CREATE TABLE lesson_progress (
    user_id     uuid        NOT NULL REFERENCES users(id),
    lesson_id   text        NOT NULL,
    course_id   text        NOT NULL,                 -- new in v2: added nullable, backfilled, then NOT NULL (s10)
    percent     smallint    NOT NULL CHECK (percent BETWEEN 0 AND 100),
    version     integer     NOT NULL DEFAULT 0,       -- guards against lost updates (lesson 5)
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE outbox (                                  -- events published after commit (lesson 10)
    id          bigserial PRIMARY KEY,
    type        text        NOT NULL,                  -- SubmissionAccepted, ProgressUpdated, CourseCompleted
    key         text        NOT NULL,                  -- consumers deduplicate on it
    payload     jsonb       NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz
);`, "design-doc s6: data model"),
        h3("Các phương án đã cân nhắc: một quyết định, viết sao cho có thể bị chất vấn"),
        code("text", `
Decision D2: leaderboard storage

Option A  Redis sorted set, projection from ProgressUpdated events   (chosen)
Option B  PostgreSQL table leaderboard(user_id, points) + index on points

                        A                                   B
top 100 read            O(log n + 100), ~1 ms               index scan, ~2-5 ms (measured on a 200k-row copy)
"my rank"               ZREVRANK, O(log n)                  COUNT(*) WHERE points > mine: grows with rank
load on primary         none                                every read and every score change
extra component         no (Redis already runs the cache)   no
loss of data            rebuilt from PG in 3 min 10 s        none
consistency             fresh within 10 s (NF-4)             same transaction as progress

Why A: rank reads ("my rank" on every lesson page) would put ~150 queries/s on the primary at peak
for B; A keeps them off it. Revisit if: Redis is removed for another reason, or the board needs
filters (by country, by course) that a single sorted set does not serve.`, "design-doc s9: alternatives"),
        h3("Rollout: bước nào cũng hoàn tác được, và mỗi bước nói rõ cách làm"),
        code("text", `
phase  change                                              rollback                                stop signal
1      add column lesson_progress.course_id, nullable      nothing to undo; old code ignores it     lock_timeout 1 s hit
       (expand); new code fills it on every write
2      backfill course_id for 40M rows in batches of 10k,  stop the job; rows already filled are    primary CPU > 70 %, replica lag > 10 s
       throttled                                           valid for old and new code
3      new progress writes behind flag progress_v2,         turn the flag off (old path unchanged)   409 rate > 1 %, progress p95 > 300 ms
       5 % -> 25 % -> 100 % of learners
4      leaderboard projection from events, shadow mode:     disable the consumer                     shadow diff > 0.1 % of learners
       compare with the current board, not shown
5      switch leaderboard reads to the projection          flag back to the current board           NF-4 freshness alert
6      contract: SET NOT NULL on course_id, remove the     (none - only after 2 weeks clean)
       old progress path, two weeks after 100 %`, "design-doc s10: rollout"),
        p("Nhận xét #12 được trả lời bằng cột thứ hai. \"Rollback bản deploy\" không hoàn tác được một lần backfill hay dữ liệu đã ghi theo hình dạng mới; kế hoạch tránh việc phải hoàn tác chúng, vì mỗi giai đoạn để lại dữ liệu mà cả code cũ lẫn code mới đều đọc được (expand và contract, như các khóa API Design for Production và Data Consistency & Event-Driven Patterns mô tả)."),
        challenge("chal_quiz_sdc_531"),

        h2("5. Review một tài liệu thiết kế"),
        p("Một buổi review tốt là một bộ câu hỏi mà tài liệu lẽ ra đã phải trả lời. Hãy đọc nó theo thứ tự này, vì mỗi bước phụ thuộc vào bước trước:"),
        numbered([
            "**Yêu cầu trước tiên.** Mỗi yêu cầu phi chức năng có phải là một con số kèm percentile, mức tải và điều kiện không? Bạn có nêu tên được bài kiểm thử sẽ thất bại nếu nó không được đáp ứng không?",
            "**Từ yêu cầu tới thiết kế.** Với mỗi yêu cầu, thành phần hay cơ chế nào đáp ứng nó? Một yêu cầu không thành phần nào xử lý là một lỗ hổng; một thành phần không yêu cầu nào cần là một khoản chi phí.",
            "**Lượt đi qua các lỗi.** Chọn hai hành trình quan trọng nhất và trong đầu cho dừng từng thành phần trên đường đi của chúng. Câu trả lời có nằm trong bảng failure mode không, và nó đã được kiểm chứng chưa?",
            "**Quyết định.** Với mỗi quyết định khó đảo ngược, có một phương án thay thế thật được so sánh trên các yêu cầu không, và có một điều kiện mà khi xảy ra thì quyết định sẽ được xem xét lại không?",
            "**Rollout và kiểm chứng.** Mỗi giai đoạn có hoàn tác được không? Ai dừng nó, dựa trên tín hiệu nào? Dashboard nào cho thấy lần ra mắt đã thành công?",
        ]),
        p("Hãy viết những nhận xét trả lời được. \"Cái này sẽ không scale\" thì không trả lời được. \"Ở 340/giây với 4,5 giây mỗi job, khung giờ thi cần bao nhiêu slot chấm bài, và kế hoạch chấp nhận độ trễ chấm bài bao nhiêu?\" thì trả lời được. Hãy đánh dấu mỗi nhận xét là **blocking** (tài liệu không thể được phê duyệt nếu thiếu câu trả lời) hoặc **non-blocking** (một gợi ý), để tác giả biết điều gì quyết định kết quả."),
        p("Là tác giả, hãy trả lời mọi nhận xét ngay trong tài liệu, không chỉ trong thread: sửa mục đó, rồi ghi quyết định vào nhật ký quyết định kèm số của nhận xét. Người đọc tiếp theo sẽ không có thread review."),

        h2("6. Cách kiểm chứng tài liệu trước khi gửi"),
        bullets([
            "**Kiểm tra khả năng truy vết.** Mỗi yêu cầu NF có một hàng trong kế hoạch kiểm chứng với một bài kiểm thử, buổi diễn tập hoặc dashboard có tên. Mỗi thành phần trong kiến trúc xuất hiện trong bảng failure mode và trong bảng chi phí.",
            "**Kiểm tra con số.** Tìm trong tài liệu các từ \"fast\" (nhanh), \"high\" (cao), \"scalable\" (scale được), \"eventually\" (cuối cùng), \"robust\" (vững chắc) và \"if needed\" (nếu cần). Mỗi từ hoặc được thay bằng một con số hay điều kiện, hoặc bị xóa.",
            "**Phép thử người đọc lạ (cold reader).** Đưa tài liệu cho một kỹ sư ngoài team và hỏi năm câu: mức tải đỉnh là bao nhiêu, chuyện gì xảy ra khi Redis sập, tại sao chọn kho lưu bảng xếp hạng này, giai đoạn 3 được rollback thế nào, làm sao chúng ta biết lần ra mắt đã thành công. Mỗi câu trả lời họ không tìm thấy là một mục cần sửa.",
            "**Tính lại một ước lượng.** Đổi một giả định (ví dụ 8 bài nộp mỗi người học mỗi ngày thay vì 5) và kiểm tra tài liệu vẫn nói được những dòng nào của các ước lượng và bảng chi phí dịch chuyển.",
            "**Sau khi ra mắt, khép vòng lặp.** Điền vào bảng kiểm chứng các kết quả đo được và gắn link tới các dashboard. Một tài liệu có những con số chưa từng được đối chiếu với production là một kế hoạch, không phải một bản ghi.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Mô tả thay vì quyết định.** Cách nhận ra: những mục dài liệt kê endpoint và field, và không có câu nào bắt đầu bằng \"chúng tôi chọn ... vì ...\".",
            "**Tính từ thay vì con số.** Cách nhận ra: mục yêu cầu không có percentile nào, và người review hỏi \"bao nhiêu?\" hơn một lần.",
            "**Một phương án thay thế bù nhìn (straw man).** Cách nhận ra: phương án bị loại là thứ không ai sẽ xây, hoặc nó bị loại vì một lý do không xuất hiện trong các yêu cầu.",
            "**\"Roll back if needed\".** Cách nhận ra: thay đổi có migrate hoặc backfill dữ liệu mà mục rollout không có rollback cho từng giai đoạn và không có tín hiệu dừng.",
            "**Không có kế hoạch kiểm chứng.** Cách nhận ra: tài liệu kết thúc ở phần kiến trúc, và không ai nói được dashboard hay bài kiểm thử nào sẽ cho thấy lần ra mắt đã đáp ứng các yêu cầu của nó.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Một tài liệu thiết kế làm cho những quyết định khó đảo ngược kiểm tra được trước khi chúng được xây: bối cảnh, mục tiêu và phi mục tiêu, yêu cầu có con số, ước lượng kèm giả định, kiến trúc, mô hình dữ liệu, failure mode, chi phí, các phương án thay thế, rollout và kiểm chứng.",
            "Hãy nối các mục với nhau: mọi yêu cầu được một cơ chế đáp ứng và được một bài kiểm thử có tên kiểm tra, mọi thành phần xuất hiện trong failure mode và chi phí, và mọi quyết định lớn có một phương án thay thế thật cùng một điều kiện để xem xét lại nó.",
            "Hãy review bằng cách đòi bằng chứng theo một thứ tự cố định (yêu cầu, thiết kế, lỗi, quyết định, rollout), đánh dấu nhận xét là blocking hay không, và trả lời chúng trong tài liệu và nhật ký quyết định của nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Martin Fowler: Patterns of Distributed Systems - martinfowler.com/articles/patterns-of-distributed-systems",
            "Google SRE book: Addressing Cascading Failures (cho mục failure mode) - sre.google/sre-book",
            "Michael Nygard: Documenting Architecture Decisions (định dạng ADR dùng cho các quyết định nhỏ) - cognitect.com/blog",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết tài liệu thiết kế CodeDev",
            "Hãy viết tài liệu thiết kế cho nền tảng học CodeDev bạn đã xây trong khóa học này, theo mười hai mục ở trên, trong tối đa 12 trang. Tận dụng lại công sức của bạn: yêu cầu (bài 1), ước lượng (bài 2), kiến trúc (bài 3), bảng failure mode (bài 13) và bảng chi phí (bài 14). Đưa nó cho một người ngoài khóa học cùng năm câu hỏi dành cho người đọc lạ ở mục 6, rồi tự review nó với năm bước ở mục 5, đánh dấu mỗi nhận xét là blocking hay không. Chỉnh sửa nó và giữ nhật ký quyết định."),
    ],
});
