// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "GROUP BY & hàm tổng hợp: tiến độ theo từng khóa học",
    description:
        "Trang \"Góc học tập của tôi\" mới giấu mất một khóa học người học vừa tham gia, hiện 4 trên 3 bài học đã xong và 0% cho gần như mọi khóa học. Bạn sẽ học GROUP BY biến các hàng thành nhóm như thế nào, COUNT(*), COUNT(column) và COUNT(DISTINCT column) thực sự đếm cái gì, NULL hành xử ra sao trong hàm tổng hợp, khi nào lọc bằng WHERE và khi nào bằng HAVING, và cách tính phần trăm trong SQLite mà không dính phép chia nguyên hay chia cho không.",

    scenario: {
        role: "Lập trình viên backend junior, nền tảng học CodeDev",
        problem:
            "Một release đã viết lại truy vấn phía sau trang \"Góc học tập của tôi\", trang hiển thị một thẻ cho mỗi khóa học đã đăng ký học kèm một thanh tiến độ. Từ đó, một người học tham gia Docker Basics hôm qua hoàn toàn không có thẻ Docker, một người học bấm \"Đánh dấu đã hoàn thành\" hai lần thấy \"4 trên 3 bài học\", và gần như mọi khóa học hiện 0% ngay cả khi phần lớn bài học đã xong. Không ai thay đổi dữ liệu; chỉ truy vấn thay đổi.",
    },

    content: [
        h2("1. Sự cố: một trang tiến độ không biết đếm"),
        p("Trang \"Góc học tập của tôi\" hiển thị một thẻ cho mỗi khóa học mà người học đã đăng ký học: tiêu đề, \"2 trên 3 bài học\" và một thanh tiến độ. Release đã thay code cũ bằng một truy vấn SQL, viết vội:"),
        code("sql", `
-- progress.sql (release 2026.10)
SELECT c.course_id,
       c.title,
       COUNT(lp.lesson_id) AS completed_lessons,
       (SELECT COUNT(*) FROM lessons WHERE lessons.course_id = c.course_id) AS total_lessons,
       COUNT(lp.lesson_id)
         / (SELECT COUNT(*) FROM lessons WHERE lessons.course_id = c.course_id) * 100 AS percent
FROM lesson_progress AS lp
JOIN lessons AS l ON l.lesson_id = lp.lesson_id
JOIN courses AS c ON c.course_id = l.course_id
WHERE lp.user_id = ?
GROUP BY c.course_id;`, "progress.sql"),
        p("Nó chạy, nó trả về hàng, và trang render được. Hôm sau có ba báo cáo lỗi gửi tới:"),
        bullets([
            "Một người học tham gia **Docker Basics** hôm qua và chưa xong bài học nào thì hoàn toàn không có thẻ Docker.",
            "Một người học bấm \"Đánh dấu đã hoàn thành\" hai lần trên cùng một bài học thấy **4 trên 3 bài học**.",
            "Gần như mọi khóa học hiện **0%**, kể cả khóa mà người học đã xong 2 trên 3 bài học. Chỉ những khóa học đã xong hoàn toàn mới hiện 100%.",
        ]),
        p("Mỗi triệu chứng có một nguyên nhân khác nhau, và cả ba đều liên quan tới cách SQL nhóm và đếm hàng. Để sửa chúng, bạn cần thấy những hàng mà truy vấn nhóm lại, không chỉ kết quả."),

        h2("2. Tái hiện với một tập dữ liệu nhỏ"),
        p("Lấy một người học, Mai (`user_id = 1`), và ba khóa học. SQL Basics có 3 bài học (101, 102, 103), Docker Basics có 4 (201 tới 204), và Kubernetes Basics vừa được tạo, chưa có bài học nào. Mai đăng ký học cả ba. Cô đã xong bài học 101 và 102, và bài học 102 được lưu hai lần vì cú double click."),
        code("sql", `
INSERT INTO enrollments (user_id, course_id, enrolled_at, status) VALUES
  (1, 10, '2026-09-01 10:00:00', 'active'),   -- SQL Basics
  (1, 20, '2026-10-20 18:30:00', 'active'),   -- Docker Basics
  (1, 40, '2026-10-21 09:00:00', 'active');   -- Kubernetes Basics, no lessons yet

INSERT INTO lesson_progress (user_id, lesson_id, completed_at) VALUES
  (1, 101, '2026-09-03 20:10:00'),
  (1, 102, '2026-09-05 21:00:00'),
  (1, 102, '2026-09-05 21:00:01');           -- the double click`, "seed.sql"),
        p("Chạy truy vấn của release với `user_id = 1`:"),
        code("text", `
course_id  title       completed_lessons  total_lessons  percent
10         SQL Basics  3                  3              100`, "sqlite3"),
        p("Một hàng. Docker và Kubernetes biến mất, SQL Basics ghi 3 trên 3 dù Mai mới xong 2 bài học khác nhau, và vì 3 / 3 là 1 nên thanh đầy. Chỉ cần bớt đi một cú double click, nó sẽ là 2 / 3 = 0, và thanh sẽ trống. Mọi triệu chứng trong các báo cáo lỗi đều có ở đây."),

        h2("3. GROUP BY biến các hàng thành nhóm như thế nào"),
        p("SQL đánh giá một truy vấn có nhóm theo một thứ tự logic cố định: `FROM` và các phép join dựng các hàng, `WHERE` loại hàng, `GROUP BY` xếp các hàng còn lại vào nhóm, hàm tổng hợp tính một giá trị cho mỗi nhóm, `HAVING` loại nhóm, và `SELECT` tạo ra **một hàng output cho mỗi nhóm**. Thói quen debug hữu ích nhất đi ra từ thứ tự đó: **nhìn vào các hàng trước khi nhóm chúng.** Bỏ `GROUP BY` và các hàm tổng hợp, rồi select các cột thô:"),
        code("sql", `
SELECT c.course_id, l.lesson_id, lp.lesson_id AS finished_lesson
FROM lesson_progress AS lp
JOIN lessons AS l ON l.lesson_id = lp.lesson_id
JOIN courses AS c ON c.course_id = l.course_id
WHERE lp.user_id = 1;

-- course_id  lesson_id  finished_lesson
-- 10         101        101
-- 10         102        102
-- 10         102        102     <- the duplicate progress row`, "the rows behind the result"),
        p("Giờ cả hai bug đều lộ ra. Các hàng xuất phát từ `lesson_progress`, nên một khóa học chỉ xuất hiện nếu Mai đã xong ít nhất một bài học của nó: Docker và Kubernetes chưa bao giờ có hàng nào để nhóm. Và hàng tiến độ trùng lặp là hàng thứ ba trong nhóm SQL Basics, nên một phép đếm hàng ra 3."),
        h3("Quy tắc cho danh sách SELECT"),
        p("Trong một truy vấn có nhóm, mỗi biểu thức được select phải có **một giá trị cho mỗi nhóm**: hoặc nó nằm trong `GROUP BY`, hoặc nó nằm trong một hàm tổng hợp như `COUNT`, `SUM` hay `MAX`."),
        bullets([
            "**PostgreSQL** cưỡng chế điều này. Select một cột không được nhóm cũng không được tổng hợp sẽ thất bại với một lỗi nói rằng nó phải xuất hiện trong mệnh đề GROUP BY hoặc được dùng trong một hàm tổng hợp. Một ngoại lệ: nếu bạn nhóm theo primary key (khóa chính) của một bảng, PostgreSQL cho bạn select các cột khác của bảng đó, vì chúng có một giá trị cho mỗi key.",
            "**SQLite** chấp nhận những cột \"trần\" như vậy và lấy giá trị từ một hàng nào đó của nhóm. Khi cột có cùng giá trị trên mọi hàng của nhóm (như `c.title` khi bạn nhóm theo `c.course_id`), điều đó vô hại. Khi không phải vậy, bạn nhận một giá trị tùy ý và không có lỗi nào.",
        ]),
        p("Để giữ cho truy vấn portable và dễ đọc, hãy nhóm theo mọi cột không được tổng hợp mà bạn select: `GROUP BY c.course_id, c.title`. Nó trả về cùng các nhóm, vì một course id có đúng một tiêu đề."),

        h2("4. COUNT thực sự đếm cái gì, và NULL làm gì với hàm tổng hợp"),
        p("Có ba dạng `COUNT`, và sự cố này cần phân biệt được cả ba:"),
        bullets([
            "`COUNT(*)` đếm **các hàng** trong nhóm, bất kể chúng chứa gì.",
            "`COUNT(column)` đếm các hàng mà cột đó **không NULL**.",
            "`COUNT(DISTINCT column)` đếm **các giá trị khác nhau không NULL** của cột đó.",
        ]),
        p("Khác biệt lộ ra ngay khi một phép join thêm NULL hoặc lặp lại một hàng. Lấy nhóm SQL Basics ở trên cộng thêm một hàng cho bài học 103, bài Mai chưa xong:"),
        code("text", `
lesson_id  finished_lesson
101        101
102        102
102        102
103        NULL

COUNT(*)                         -> 4   rows
COUNT(finished_lesson)           -> 3   rows with a value (the duplicate counts twice)
COUNT(DISTINCT finished_lesson)  -> 2   different lessons finished
COUNT(DISTINCT lesson_id)        -> 3   different lessons in the course`, "one group, four counts"),
        p("Các hàm tổng hợp khác theo cùng quy tắc NULL: `SUM`, `AVG`, `MIN` và `MAX` bỏ qua giá trị NULL. Điều đó có những hệ quả đáng nhớ:"),
        bullets([
            "`AVG(score)` trên các giá trị 80, NULL và 100 là 90, không phải 60: hàng NULL bị bỏ ra khỏi cả tổng lẫn số đếm.",
            "`SUM` trên một nhóm mà mọi giá trị đều NULL (hoặc trên không hàng nào) trả về **NULL**, không phải 0. `COUNT` trả về 0. SQLite còn có `TOTAL()`, trả về 0.0 thay vì NULL; PostgreSQL không có hàm này, nên `COALESCE(SUM(x), 0)` là dạng portable.",
            "Một LEFT JOIN không tìm thấy hàng khớp vẫn tạo ra **một hàng** cho phía bên trái, với NULL trong mọi cột của phía bên phải. `COUNT(*)` đếm hàng đó; `COUNT(right_table.column)` thì không.",
        ]),
        callout("warning", "COUNT(DISTINCT) là chốt chặn, không phải cách sửa",
            "COUNT(DISTINCT lp.lesson_id) làm cho trang đúng ngay cả khi một bài học được lưu hai lần. Nó không giải thích vì sao hàng trùng lặp tồn tại, và mọi truy vấn khác đọc lesson_progress vẫn đếm trùng. Cách sửa thật sự là một ràng buộc UNIQUE (user_id, lesson_id), được thêm ở bài 7, và xử lý cú double click mà không có race, là nội dung bài 9. Hãy dùng DISTINCT khi trùng lặp là hợp lệ trong các hàng đã join, không phải để che giấu dữ liệu xấu."),
        p("Trước khi đi tiếp, hãy kiểm tra xem các quy tắc này áp dụng thế nào vào hai kết quả từ sự cố:"),
        challenge("chal_quiz_sdm_231"),

        h2("5. Bắt đầu từ bảng xác định những hàng bạn muốn"),
        p("Trang hiển thị một thẻ cho mỗi **lượt đăng ký học**, nên truy vấn phải bắt đầu từ `enrollments`, không phải từ `lesson_progress`. Khi đó mọi khóa học đã đăng ký học có ít nhất một hàng, và các bảng khác được gắn vào bằng `LEFT JOIN` để khi thiếu hàng khớp thì hàng được giữ lại thay vì bị bỏ đi:"),
        bullets([
            "`enrollments` - một hàng cho mỗi khóa học người học đã tham gia. Bảng này quyết định những thẻ nào tồn tại.",
            "`courses` - luôn tồn tại cho một lượt đăng ký học, nên một `JOIN` thường là ổn (bài 7 bảo đảm điều đó bằng một foreign key).",
            "`lessons` - một khóa học có thể chưa có bài nào, nên dùng `LEFT JOIN`.",
            "`lesson_progress` - phần lớn bài học chưa xong, nên dùng `LEFT JOIN`.",
        ]),
        h3("Điều kiện trên bảng bên phải đặt trong ON, không phải trong WHERE"),
        p("Các hàng tiến độ phải thuộc về cùng người học. Bạn viết điều kiện đó ở đâu sẽ thay đổi kết quả hoàn toàn:"),
        code("sql", `
-- Keeps unfinished lessons: the condition is part of the match
LEFT JOIN lesson_progress AS lp
  ON lp.lesson_id = l.lesson_id
 AND lp.user_id = e.user_id

-- Loses them: WHERE runs after the join and NULL = 1 is not true
LEFT JOIN lesson_progress AS lp ON lp.lesson_id = l.lesson_id
WHERE lp.user_id = 1`, "ON versus WHERE"),
        p("Ở dạng thứ hai, những hàng mà LEFT JOIN đã giữ lại cho các bài học chưa xong có `lp.user_id` là NULL. `WHERE` chỉ giữ một hàng khi điều kiện của nó đúng, và `NULL = 1` là unknown, nên những hàng đó biến mất và LEFT JOIN hành xử như một inner join. Một khóa học chưa xong bài học nào lại biến mất. Điều tương tự áp dụng cho mọi bộ lọc trên `lesson_progress`, ví dụ một bộ lọc trên `completed_at`. Bài 5 trình bày chi tiết hơn về những hàng mà một phép join giữ lại và làm mất."),
        image("progress-group-by-rows", {
            alt: "Sơ đồ truy vấn tiến độ của Mai. Bên trái, các hàng sau khi join enrollments, courses, lessons và lesson_progress bằng LEFT JOIN: bốn hàng cho SQL Basics (bài học 101, 102 hai lần, 103 với tiến độ NULL), bốn hàng cho Docker Basics với tiến độ NULL, và một hàng toàn NULL cho Kubernetes Basics, khóa chưa có bài học. Bên phải, kết quả đã nhóm theo từng khóa học so sánh COUNT(*) với COUNT(DISTINCT lesson) và COUNT(DISTINCT finished lesson): SQL Basics 4 hàng, 3 bài học, 2 đã xong; Docker Basics 4 hàng, 4 bài học, 0 đã xong; Kubernetes Basics 1 hàng, 0 bài học, 0 đã xong. Một hàng phía dưới liệt kê ba phép kiểm tra: nhìn vào các hàng trước khi nhóm, so sánh số hàng kết quả với số lượt đăng ký học, đếm lại bằng tay một khóa học.",
            caption: "Nhóm những hàng bạn định tạo ra, rồi đếm giá trị, không đếm hàng.",
        }),

        h2("6. WHERE hay HAVING?"),
        p("Cả hai đều lọc, ở những thời điểm khác nhau. `WHERE` loại **hàng** trước khi chúng được nhóm; `HAVING` loại **nhóm** sau khi các hàm tổng hợp được tính, nên đó là nơi duy nhất đặt được một điều kiện trên `COUNT(...)` hay `SUM(...)`."),
        code("sql", `
-- Courses where more than 20 learners have finished at least one lesson
SELECT l.course_id, COUNT(DISTINCT lp.user_id) AS active_learners
FROM lesson_progress AS lp
JOIN lessons AS l ON l.lesson_id = lp.lesson_id
WHERE lp.completed_at IS NOT NULL            -- row condition: before grouping
GROUP BY l.course_id
HAVING COUNT(DISTINCT lp.user_id) > 20;      -- group condition: after grouping`, "WHERE and HAVING together"),
        bullets([
            "Một điều kiện trên các cột của một hàng đơn lẻ thuộc về `WHERE`. Nó loại hàng sớm, nên ít việc phải nhóm hơn, và người đọc thấy ngay đó là một bộ lọc hàng.",
            "Một điều kiện trên một hàm tổng hợp thuộc về `HAVING`. `WHERE COUNT(*) > 20` là một lỗi, vì số đếm chưa tồn tại khi `WHERE` chạy.",
            "Khi nào không dùng HAVING: với trang tiến độ, bạn muốn mọi khóa học đã đăng ký học, kể cả những khóa ở 0%. Một `HAVING COUNT(lp.lesson_id) > 0` được thêm vào \"để dọn output\" sẽ mang sự cố trở lại.",
        ]),

        h2("7. Một con số phần trăm đúng trong SQLite"),
        p("Triệu chứng cuối cùng là số học. Trong SQLite, khi cả hai toán hạng là số nguyên, `/` là **phép chia nguyên**: phần thập phân bị bỏ. `COUNT` trả về một số nguyên, nên `completed / total * 100` tính `2 / 3 = 0` trước rồi mới tính `0 * 100 = 0`. Ba lối ra, với kết quả khác nhau:"),
        code("sql", `
SELECT 2 / 3 * 100;                       -- 0      divides first, the fraction is already gone
SELECT 2 * 100 / 3;                       -- 66     multiplies first, then integer division
SELECT 2 * 100.0 / 3;                     -- 66.666...  a REAL operand makes it real division
SELECT ROUND(2 * 100.0 / 3);              -- 67.0   rounded to the nearest, as a REAL
SELECT CAST(2 * 100.0 / 3 AS INTEGER);    -- 66     CAST to INTEGER drops the fraction`, "sqlite3"),
        p("Hãy quyết định sản phẩm muốn con số nào trước khi chọn công thức. Một thanh làm tròn 199 trên 200 lên 100% nói với người học rằng họ đã xong trong khi chưa, nên trang tiến độ làm tròn xuống. Với các giá trị không âm, phép chia nguyên vốn đã làm tròn xuống, nên nhân với 100 trước là lựa chọn đúng và đơn giản nhất."),
        h3("Chia cho không: NULL trong SQLite, một lỗi trong PostgreSQL"),
        p("Kubernetes Basics không có bài học, nên tổng của nó là 0. SQLite trả về **NULL** cho mọi phép chia cho không, không có lỗi nào. Khi đó trang nhận `percent: null` và hiện một thanh trống hoặc `NaN%`. PostgreSQL thì báo lỗi `division by zero` và cả truy vấn thất bại. Hãy xử lý trường hợp này một cách tường minh, ở dạng cả hai engine đều chấp nhận:"),
        code("sql", `
-- NULLIF turns a zero divisor into NULL (no error in PostgreSQL),
-- COALESCE turns the NULL result into the value you decided on.
COALESCE(done * 100 / NULLIF(total, 0), 0)

-- The same decision with CASE, often easier to read in a review
CASE WHEN total = 0 THEN 0 ELSE done * 100 / total END`, "two equivalent guards"),
        callout("info", "Những khác biệt của PostgreSQL đáng lưu ý ở đây",
            "Trong PostgreSQL, COUNT trả về bigint và phép chia nguyên cũng cắt bỏ phần thập phân, nên ở đó 2 * 100 / 3 cũng là 66. Chia cho không là một lỗi, không phải NULL, nên chốt chặn NULLIF là bắt buộc, không phải tùy chọn. ROUND trên một giá trị numeric làm tròn nửa ra xa số không, giống ROUND của SQLite."),

        h2("8. Đến lượt bạn: viết truy vấn phía sau trang"),
        p("Giờ bạn có đủ mọi mảnh: bắt đầu từ các lượt đăng ký học của người dùng, gắn courses, lessons và các hàng tiến độ đã xong của người dùng bằng đúng loại join, nhóm theo khóa học, đếm các bài học khác nhau thay vì đếm hàng, và tính một con số phần trăm được làm tròn xuống và không bao giờ NULL. Dữ liệu test chứa từng cái bẫy của bài này: một lượt đăng ký học chưa xong gì, một khóa học không có bài học, các hàng trùng lặp trong cả `enrollments` lẫn `lesson_progress`, tiến độ của những người học khác và của những khóa học mà người học chưa từng tham gia, và các hàng tiến độ đã mở nhưng chưa xong (`completed_at` là NULL)."),
        challenge("chal_coding_sdm_232"),

        h2("9. Cách kiểm chứng các con số"),
        bullets([
            "**Nhìn vào các hàng trước khi nhóm.** Bỏ `GROUP BY` và các hàm tổng hợp, select các key dùng để join, và đọc chúng. Hàng trùng lặp và hàng bị thiếu hiện rõ ở đó và vô hình trong các con số tổng.",
            "**Đếm số hàng output so với nguồn dữ liệu gốc.** Trang phải có một hàng cho mỗi khóa học đã đăng ký học: so sánh với `SELECT COUNT(DISTINCT course_id) FROM enrollments WHERE user_id = 1`.",
            "**Đếm lại bằng tay một khóa học** bằng truy vấn đơn giản nhất có thể, ví dụ `SELECT COUNT(*) FROM lessons WHERE course_id = 10`, và so sánh nó với kết quả đã nhóm.",
            "**Tìm những hàng trùng lặp mà bạn đang đếm vòng qua**: `SELECT user_id, lesson_id, COUNT(*) FROM lesson_progress GROUP BY user_id, lesson_id HAVING COUNT(*) > 1`. Mọi hàng ở đây là một bug để bài 7 ngăn chặn.",
            "**Giữ các edge case làm fixture kiểm thử**: một khóa học không có bài học, một lượt đăng ký học chưa xong gì, một hàng tiến độ trùng lặp. Đó chính xác là những trường hợp mà một tài khoản demo tạo bằng tay không bao giờ có.",
        ]),

        h2("10. Lỗi thường gặp cần nhận ra khi review code"),
        bullets([
            "**Bắt đầu từ bảng con.** Một truy vấn bắt đầu từ `lesson_progress` hay `orders` chỉ hiện được những hàng cha có hàng con. Hãy bắt đầu từ bảng xác định những hàng mà kết quả phải chứa.",
            "**`COUNT(*)` sau một LEFT JOIN.** Nó đếm cả hàng toàn NULL, nên một khóa học trống báo 1 bài học. Hãy đếm một cột của bảng được join.",
            "**Bộ lọc trên bảng bên phải đặt trong WHERE.** Nó lặng lẽ biến LEFT JOIN thành inner join. Hãy chuyển nó vào mệnh đề `ON`.",
            "**Phép chia nguyên.** `a / b * 100` với các số đếm nguyên là 0 hoặc một bội số của 100. Hãy nhân trước, hoặc biến một toán hạng thành REAL và làm tròn có chủ đích.",
            "**Chia cho không được xử lý do tình cờ.** NULL của SQLite che giấu trường hợp này; lỗi của PostgreSQL phơi nó ra trên production. Hãy tự viết `NULLIF` hoặc `CASE`.",
            "**Cột trần trong SQLite.** Một cột được select mà không được nhóm cũng không được tổng hợp sẽ trả về giá trị từ một hàng nào đó. Nó chạy được nhờ may mắn trong SQLite và thất bại trong PostgreSQL.",
        ]),

        h2("11. Checklist"),
        bullets([
            "Bảng trong `FROM` xác định những hàng mà kết quả phải chứa; các quan hệ tùy chọn được gắn vào bằng `LEFT JOIN`.",
            "Điều kiện trên phía bên phải của một LEFT JOIN nằm trong mệnh đề `ON` của nó.",
            "Mọi cột được select hoặc nằm trong `GROUP BY` hoặc nằm trong một hàm tổng hợp.",
            "Số đếm dùng `COUNT(column)` hoặc `COUNT(DISTINCT column)` có chủ đích, không bao giờ dùng `COUNT(*)` theo thói quen sau một phép join.",
            "Kết quả `SUM` và `AVG` có thể NULL được bọc trong `COALESCE` ở nơi sản phẩm cần một con số.",
            "Phần trăm nhân trước khi chia (hoặc dùng một toán hạng REAL), làm tròn theo yêu cầu của sản phẩm, và chặn số chia bằng không.",
            "Bộ lọc hàng nằm trong `WHERE`, bộ lọc trên hàm tổng hợp nằm trong `HAVING`.",
            "Bạn đã so sánh kết quả với các hàng thô và với một lần đếm tay cho ít nhất một nhóm.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu SQLite, \"Built-in Aggregate Functions\" và \"SELECT\" (cột trần trong truy vấn tổng hợp) - sqlite.org",
            "Tài liệu SQLite, \"SQL Language Expressions\" (toán tử, phép chia nguyên, chia cho không) - sqlite.org",
            "Tài liệu PostgreSQL, \"Aggregate Functions\" và \"Table Expressions: The GROUP BY and HAVING Clauses\" - postgresql.org",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Mở rộng truy vấn tiến độ của bạn với hai cột: last_activity (completed_at mới nhất của người học trong khóa học đó, NULL khi không có) và next_lesson (position nhỏ nhất trong số các bài học người học chưa xong). Trước khi viết chúng, hãy quyết định mỗi cột nên là gì với một khóa học không có bài học và với một khóa học đã xong hoàn toàn, rồi kiểm tra cả hai trường hợp trên dữ liệu của chính bạn. Cuối cùng, viết một truy vấn liệt kê mọi người học có bảng tiến độ chứa hàng trùng lặp, và giải thích trong hai câu ràng buộc nào ở bài 7 sẽ khiến nó luôn không trả về gì."),
    ],
});
