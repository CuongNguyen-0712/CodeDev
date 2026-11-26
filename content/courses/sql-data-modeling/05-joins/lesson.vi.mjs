// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Join: inner, left & những hàng bạn làm mất hoặc nhân đôi",
    description:
        "Dashboard khóa học báo SQL & Data Modeling có 5 người học; danh sách đăng ký học có 3, và khóa học mới Docker Basics thì vắng mặt. Bạn sẽ học inner join giữ lại và bỏ đi những gì, left join giữ mọi hàng như thế nào, vì sao một bộ lọc trong WHERE vô hiệu hóa left join, và vì sao join hai bảng một-nhiều làm nhân số hàng lên - rồi sửa một truy vấn báo cáo do AI sinh ra bị đếm trùng.",

    scenario: {
        role: "Lập trình viên backend junior, team nền tảng CodeDev",
        problem:
            "Một đồng đội nhờ một trợ lý AI \"đếm người học và số bài học đã hoàn thành theo từng khóa học\" cho dashboard của giảng viên, kiểm tra kết quả trên một khóa học nhỏ rồi đưa lên production. Giảng viên của \"SQL & Data Modeling\" giờ thấy 5 người học trong khi danh sách đăng ký học hiện 3, và khóa học mới \"Docker Basics\", chưa có người học nào, hoàn toàn không xuất hiện trên dashboard.",
    },

    content: [
        h2("1. Sự cố: 5 người học trên dashboard, 3 trong danh sách"),
        p("Thứ Tư, giảng viên của **SQL & Data Modeling** so sánh hai màn hình. Dashboard ghi **5 người học, 5 bài học đã hoàn thành**. Danh sách đăng ký học của cùng khóa học hiện ba cái tên: Mai, Tom và Ana. Trong khi đó, team vừa xuất bản **Docker Basics** hỏi vì sao khóa học của họ hoàn toàn không có trên dashboard."),
        p("Truy vấn của dashboard do một trợ lý AI viết. Đây là yêu cầu và thứ được trả về:"),
        code("text", `
Prompt: "SQLite. Tables: courses(course_id, title, level),
lessons(lesson_id, course_id, position, title),
enrollments(user_id, course_id, enrolled_at, status),
lesson_progress(user_id, lesson_id, completed_at).
For the instructors' dashboard, count learners and completed lessons
per course. Cancelled enrollments do not count."`),
        code("sql", `
-- generated, checked on one course, shipped on Tuesday
SELECT c.course_id,
       c.title,
       COUNT(e.user_id)        AS learners,
       COUNT(lp.completed_at)  AS completed_lessons
FROM courses c
JOIN enrollments e      ON e.course_id = c.course_id
JOIN lessons l          ON l.course_id = c.course_id
JOIN lesson_progress lp ON lp.lesson_id = l.lesson_id AND lp.user_id = e.user_id
WHERE e.status <> 'cancelled'
  AND lp.completed_at IS NOT NULL
GROUP BY c.course_id, c.title
ORDER BY c.course_id;`, "dashboard/course_stats.sql"),
        p("Nó đọc lên trôi chảy, chạy không lỗi, và trên **Web Application Fundamentals** (một người học, một bài học đã xong) nó cho câu trả lời đúng. Chính phép kiểm tra đó là vấn đề: một khóa học mà thứ gì cũng chỉ có một thì không thể làm lộ hai bug trong truy vấn này."),

        h2("2. Tái hiện: nhìn vào các hàng trước GROUP BY"),
        p("Đây là một bản sao nhỏ của dữ liệu, trên các bảng từ bài 4 cộng thêm `lessons` và `lesson_progress` (schema đầy đủ nằm ở cuối file thử thách). Khóa học 1 có ba người học đang active: Mai đã xong cả bốn bài học, Tom xong một bài và đã bắt đầu một bài khác, Ana chưa bắt đầu. Khóa học 2 có Mai (active, xong một bài học) và Raj (đã hủy). Khóa học 3 còn mới: có bài học, chưa có người học."),
        code("sql", `
INSERT INTO users VALUES (1, 'mai@example.com', 'Mai Nguyen'), (2, 'tom@example.com', 'Tom Becker'),
    (3, 'ana@example.com', 'Ana Lopez'), (4, 'raj@example.com', 'Raj Patel');
INSERT INTO courses VALUES (1, 'SQL & Data Modeling', 'beginner'),
    (2, 'Web Application Fundamentals', 'beginner'), (3, 'Docker Basics', 'beginner');
INSERT INTO lessons VALUES (101, 1, 1, 'Entities'), (102, 1, 2, 'Keys'), (103, 1, 3, 'Normalization'),
    (104, 1, 4, 'CRUD'), (201, 2, 1, 'Requests'), (202, 2, 2, 'Status codes'), (203, 2, 3, 'CORS'),
    (301, 3, 1, 'Images'), (302, 3, 2, 'Containers');
INSERT INTO enrollments VALUES (1, 1, '2026-09-01', 'active'), (2, 1, '2026-09-02', 'active'),
    (3, 1, '2026-09-03', 'active'), (1, 2, '2026-09-04', 'active'), (4, 2, '2026-09-05', 'cancelled');
INSERT INTO lesson_progress VALUES (1, 101, '2026-10-01'), (1, 102, '2026-10-02'), (1, 103, '2026-10-03'),
    (1, 104, '2026-10-04'), (2, 101, '2026-10-05'), (2, 102, NULL), (1, 201, '2026-10-06');`, "sample data"),
        p("Hàm tổng hợp che mất chuyện đã xảy ra. Bỏ `GROUP BY` và các số đếm, giữ các phép join và WHERE, rồi select những cột định danh từng hàng:"),
        code("text", `
SELECT c.course_id, e.user_id, lp.lesson_id FROM ... (same joins and WHERE) ORDER BY 1, 2, 3;

course_id  user_id  lesson_id
1          1        101
1          1        102
1          1        103
1          1        104
1          2        101
2          1        201`, "rows before GROUP BY"),
        p("Sáu hàng, và chúng giải thích mọi thứ. **Mai xuất hiện bốn lần** trong khóa học 1, mỗi bài học đã xong một lần, nên `COUNT(e.user_id)` đếm cô bốn lần. **Ana hoàn toàn không có ở đó**: cô chưa xong bài học nào, nên phép join tới `lesson_progress` không tìm thấy gì cho cô. **Khóa học 3 cũng hoàn toàn không có ở đó**. 4 + 1 + 0 = 5 \"người học\". Một bug thổi phồng con số, bug kia làm nó hụt đi, và trên dữ liệu nhỏ chúng thậm chí có thể triệt tiêu nhau, khiến truy vấn trông như đúng."),

        h2("3. Inner join: chỉ những hàng khớp ở cả hai phía"),
        p("`JOIN` (viết tắt của `INNER JOIN`) trả về một hàng cho mỗi cặp hàng thỏa điều kiện `ON`. Một hàng không có đối tác ở phía bên kia thì **không tạo ra gì cả**. Đó chính xác là điều bạn muốn khi đối tác bắt buộc phải tồn tại - một lượt đăng ký học luôn có một khóa học - và hoàn toàn sai khi bạn muốn liệt kê những thứ có thể chưa có đối tác: khóa học chưa có người học, người học chưa có tiến độ."),
        bullets([
            "**Những hàng bạn làm mất:** mọi hàng cha không có hàng con nào đều biến mất. Báo cáo không ghi \"0\"; hàng đó đơn giản là vắng mặt, và sự vắng mặt thì dễ bị bỏ sót.",
            "**Mỗi inner join là một bộ lọc.** Join tới `lesson_progress` đã lặng lẽ thêm điều kiện \"đã xong ít nhất một bài học\" vào số đếm người học. Không ai yêu cầu điều đó.",
            "**Cách phát hiện:** so sánh số hàng trong báo cáo với `SELECT COUNT(*) FROM courses`. Mọi chênh lệch là một khóa học đã bị các phép join loại đi.",
        ]),

        h2("4. Left join: giữ mọi hàng của bảng bên trái"),
        p("`LEFT JOIN` giữ mọi hàng của bảng bên trái nó. Khi một hàng không có hàng nào khớp, nó được giữ lại một lần, và mọi cột của bảng bên phải là `NULL`:"),
        code("sql", `
SELECT c.course_id, c.title, e.user_id, e.status
FROM courses c
LEFT JOIN enrollments e ON e.course_id = c.course_id
WHERE c.course_id = 3;
-- 3 | Docker Basics | NULL | NULL      (kept, with NULLs)`),
        p("Hai chi tiết quyết định một left join có cho số đếm đúng hay không:"),
        bullets([
            "**Đếm một cột, không đếm hàng.** `COUNT(*)` đếm cả hàng toàn NULL đó, nên Docker Basics sẽ hiện 1 người học. `COUNT(e.user_id)` bỏ qua NULL và cho 0.",
            "**Hàm tổng hợp trên tập rỗng trả về NULL.** `SUM(...)` trên toàn NULL là `NULL`, không phải 0. Hãy bọc những giá trị như vậy trong `COALESCE(..., 0)` khi báo cáo phải hiện số không.",
        ]),
        p("SQLite cũng hỗ trợ `RIGHT JOIN` và `FULL JOIN` từ phiên bản 3.39.0, nhưng bạn hiếm khi cần chúng: hãy đặt bảng mà mọi hàng của nó phải xuất hiện ở bên trái và dùng `LEFT JOIN`."),

        h3("ON hay WHERE: vị trí đặt bộ lọc làm thay đổi câu trả lời"),
        p("Với inner join, một điều kiện trong `ON` và cùng điều kiện đó trong `WHERE` cho ra cùng các hàng. Với left join thì không:"),
        code("sql", `
-- filter in WHERE: runs after the join, removes the NULL row -> Docker Basics disappears again
FROM courses c
LEFT JOIN enrollments e ON e.course_id = c.course_id
WHERE e.status <> 'cancelled'

-- filter in ON: decides which enrollments match -> Docker Basics stays, with NULLs
FROM courses c
LEFT JOIN enrollments e ON e.course_id = c.course_id AND e.status <> 'cancelled'`),
        p("Với Docker Basics, `e.status` là `NULL`, và `NULL <> 'cancelled'` không đúng - nó là NULL - nên `WHERE` vứt hàng đó đi. Một điều kiện trên bảng **bên phải** của left join thuộc về `ON`. Một điều kiện trên bảng **bên trái** (ví dụ, chỉ các khóa học cho người mới bắt đầu) thuộc về `WHERE`."),

        h2("5. Join một-nhiều làm nhân số hàng"),
        p("Trước khi tổng hợp sau một phép join, hãy hỏi một câu: **bây giờ một hàng là gì?** Đây là grain (mức chi tiết của một hàng) của kết quả."),
        bullets([
            "Riêng `courses`: một hàng cho mỗi khóa học.",
            "`courses JOIN enrollments`: một hàng cho mỗi lượt đăng ký học. Đếm người học ở đây vẫn ổn.",
            "`... JOIN lessons ON l.course_id = c.course_id`: một hàng cho mỗi cặp **(lượt đăng ký học, bài học)**. Ba người học và bốn bài học giờ là mười hai hàng.",
            "`... JOIN lesson_progress`: một hàng cho mỗi bài học đã xong của mỗi người học. Một người học bị lặp lại một lần cho mỗi bài học đã xong.",
        ]),
        p("Mỗi phép join tới một bảng có **nhiều** hàng trên mỗi key sẽ nhân các hàng ở phía bên kia lên. Join hai bảng \"nhiều\" không liên quan với nhau qua cùng một hàng cha - enrollments và lessons, đều là con của một khóa học - sẽ nhân chúng với nhau. Hiện tượng đó gọi là **fan-out**, và nó là lý do `COUNT` và `SUM` ra quá cao. Bài 6 xây tiếp trên điều này với GROUP BY và tiến độ theo từng khóa học."),
        image("join-fan-out", {
            alt: "Sơ đồ so sánh hai cách đếm theo từng khóa học. Bên trái, màu đỏ, truy vấn của AI join enrollments và lesson progress qua khóa học: Mai xuất hiện bốn lần, Tom một lần, Ana và Docker Basics vắng mặt, và số đếm ghi 5 người học. Bên phải, màu xanh lá, enrollments và lesson progress mỗi bảng được đếm riêng về một hàng cho mỗi khóa học, rồi left join với courses: SQL and Data Modeling hiện 3 người học và 5 bài học đã hoàn thành, Docker Basics hiện 0 và 0. Một hàng phía dưới liệt kê ba quy tắc: hỏi một hàng là gì, tổng hợp riêng từng bảng con, rồi left join với bộ lọc trong ON và COALESCE.",
            caption: "Đếm riêng từng bảng con, một hàng cho mỗi khóa học, rồi mới join các kết quả với courses.",
        }),

        h2("6. Cách sửa: tổng hợp riêng từng bảng con"),
        p("Pattern đáng tin cậy: thu gọn mỗi bảng \"nhiều\" về **một hàng cho mỗi khóa học trước**, rồi join các kết quả đó với `courses` bằng left join. Mỗi số đếm được tính ở grain mà nó có nghĩa, và không gì có thể bị nhân lên."),
        code("sql", `
WITH learner_counts AS (                  -- one row per course
    SELECT course_id, COUNT(*) AS learners
    FROM enrollments
    WHERE status = 'active'
    GROUP BY course_id
)
SELECT c.course_id, c.title, COALESCE(lc.learners, 0) AS active_learners
FROM courses c
LEFT JOIN learner_counts lc ON lc.course_id = c.course_id
ORDER BY c.course_id;`, "one child table, done right"),
        p("Hãy để ý bộ lọc status nằm ở đâu: bên trong CTE, trước phép join. Khi đó left join chỉ quyết định một khóa học có số đếm hay nhận 0. Một correlated subquery trong danh sách SELECT - `(SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.course_id AND ...)` - là một cách đúng khác để viết một số đếm cho mỗi khóa học."),
        h3("Khi nào COUNT(DISTINCT ...) là đủ, và khi nào không"),
        p("`COUNT(DISTINCT e.user_id)` cũng sẽ cho số người học đúng, vì key `(user_id, course_id)` nghĩa là một người dùng là một người học của một khóa học. Nhưng nó chỉ loại trùng lặp sau khi database đã dựng xong mọi hàng bị nhân lên, nó vẫn cần left join với điều kiện `ON` đúng để giữ các khóa học trống, và nó chỉ hoạt động khi thứ bạn đếm có một cột định danh duy nhất. Một bài học đã xong là một cặp `(user_id, lesson_id)`, và `SUM(DISTINCT ...)` loại các **giá trị** bằng nhau, không phải các hàng bị lặp. Hãy dùng DISTINCT khi bạn nói được vì sao mỗi giá trị được đếm xuất hiện một lần cho mỗi thứ có thật; nếu không, hãy tổng hợp trước."),
        p("Nhiệm vụ của bạn: sửa truy vấn dashboard của AI. Mọi khóa học phải xuất hiện, người học và bài học đã hoàn thành mỗi thứ phải được đếm một lần, và khóa học không có gì để đếm thì hiện 0."),
        challenge("chal_coding_sdm_222"),

        h2("7. Kiểm chứng: đối soát báo cáo với các bảng"),
        p("Một truy vấn báo cáo được kiểm chứng khi các con số của nó cộng lại khớp với những số đếm độc lập, và khi nó sống sót qua dữ liệu được thiết kế để làm nó vỡ. Hãy chạy những truy vấn này bên cạnh truy vấn đã sửa:"),
        code("sql", `
-- every course appears exactly once
SELECT COUNT(*) FROM courses;                                    -- = number of report rows

-- the learner column adds up to the enrollments it claims to count
SELECT COUNT(*) FROM enrollments WHERE status <> 'cancelled';    -- = SUM(learners) of the report

-- the completed column adds up to the finished progress rows
SELECT COUNT(*) FROM lesson_progress WHERE completed_at IS NOT NULL;  -- = SUM(completed_lessons)`, "reconciliation checks"),
        bullets([
            "**Dữ liệu test làm vỡ phép join:** một người học có vài bài học đã xong, một người học không có bài nào, một khóa học không có lượt đăng ký học, một khóa học mà lượt đăng ký học duy nhất đã bị hủy, một bài học đã bắt đầu với `completed_at` NULL.",
            "**Kiểm tra tay một khóa học:** với SQL & Data Modeling, truy vấn đã sửa phải ghi 3 người học và 5 bài học đã hoàn thành; Docker Basics phải ghi 0 và 0.",
            "**Đọc các hàng trước khi tin một số đếm:** khi một con số làm bạn ngạc nhiên, hãy bỏ GROUP BY và xem một hàng là gì.",
        ]),
        p("Giờ hãy tự kiểm tra với hai phép join trên cùng dữ liệu:"),
        challenge("chal_quiz_sdm_221"),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Kiểm tra một báo cáo trên một ví dụ nhỏ.** Một người học với một bài học không thể làm lộ fan-out hay các hàng bị mất. Phát hiện nó bằng cách kiểm thử với vài hàng con cho mỗi hàng cha và với những hàng cha không có hàng con nào.",
            "**Đếm hàng sau một LEFT JOIN.** `COUNT(*)` đếm hàng toàn NULL của một hàng cha trống là 1. Hãy đếm một cột của bảng bên phải.",
            "**Bộ lọc trên bảng bên phải đặt trong WHERE.** Nó lặng lẽ biến left join trở lại thành inner join. Phát hiện nó bằng cách so sánh số hàng của báo cáo với `SELECT COUNT(*)` của bảng bên trái.",
            "**Hai phép join một-nhiều trong một truy vấn.** Nếu truy vấn join hai bảng \"nhiều\" qua cùng một hàng cha rồi tổng hợp, hãy mặc định là các số đếm đã bị nhân lên cho tới khi bạn kiểm tra xong grain.",
            "**DISTINCT như một miếng vá.** `SELECT DISTINCT` hoặc `COUNT(DISTINCT ...)` được thêm vào cho tới khi con số trông đúng sẽ che giấu vấn đề grain thật sự và thất bại với các phép tổng. Hãy tổng hợp từng bảng trước.",
            "**Tin SQL được sinh ra vì nó chạy được.** Một truy vấn chạy được không phải là một truy vấn đúng. Hãy đọc nó từng phép join một và kiểm chứng nó bằng các phép đối soát, đúng như bạn làm với truy vấn của một đồng đội.",
        ]),

        h2("9. Checklist"),
        bullets([
            "Với mọi phép join, bạn nói được một hàng của kết quả là gì.",
            "Những bảng mà mọi hàng phải xuất hiện nằm bên trái của LEFT JOIN; inner join chỉ được dùng ở nơi đối tác bắt buộc phải tồn tại.",
            "Điều kiện trên bảng bên phải của LEFT JOIN nằm trong ON, không phải WHERE.",
            "Mỗi bảng con một-nhiều được tổng hợp về một hàng cho mỗi hàng cha trước khi được join.",
            "Số đếm sau left join dùng `COUNT(column)` hoặc `COALESCE(..., 0)`, để hàng cha trống hiện 0, không phải 1 hay NULL.",
            "Số hàng và tổng các cột của báo cáo đối soát khớp với những số đếm độc lập trên các bảng gốc.",
        ]),
        callout("info", "Tự luyện tập (không chấm điểm)",
            "Mở rộng dashboard đã sửa với một con số thứ ba: số bài học trong mỗi khóa học. Hãy viết nó theo cách sai trước (thêm một phép join tới lessons) và ghi lại hai cột kia thay đổi thế nào, rồi viết theo cách đúng. Kết thúc bằng một ghi chú ngắn gửi người đồng đội đã đưa truy vấn của AI lên production: bug là gì, dữ liệu nào lẽ ra đã bắt được nó, và các truy vấn đối soát cần giữ cạnh báo cáo."),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu SQLite: câu lệnh SELECT (xử lý join, các phép join LEFT, RIGHT và FULL, mệnh đề WITH) và các hàm tổng hợp count(X) và count(*).",
            "Tài liệu PostgreSQL, mục 7.2.1.1 \"Joined Tables\": outer join, và vì sao một điều kiện giới hạn trong ON khác với cùng điều kiện đó trong WHERE.",
            "Tài liệu PostgreSQL, mục 7.8 \"WITH Queries (Common Table Expressions)\".",
        ]),
    ],
});
