// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Chuẩn hóa: khi nào nên tách bảng và khi nào không",
    description:
        "Một khóa học được đổi tên, và suốt nhiều tuần người học vẫn thấy tiêu đề cũ: mỗi hàng đăng ký học mang một bản sao riêng, và báo cáo quản trị giờ tách một khóa học thành hai. Bạn sẽ học các bất thường khi cập nhật, thêm và xóa mà bản sao gây ra, dạng chuẩn một, hai và ba bằng lời lẽ đơn giản trên chính các bảng của nền tảng, cách bỏ một bản sao và chứng minh phép join rẻ bằng EXPLAIN QUERY PLAN, và khi nào một bản sao là sự đánh đổi hợp lý - một số đếm được cache có chủ sở hữu rõ ràng, một bảng báo cáo, một snapshot - cùng cái giá của nó.",

    scenario: {
        role: "Lập trình viên backend junior, nền tảng học CodeDev",
        problem:
            "Để đỡ một phép join trên trang Góc học tập của tôi, một phiên bản đầu của CodeDev đã sao chép tiêu đề khóa học vào mọi hàng đăng ký học: enrollments.course_title. Ngày 1 tháng 10, nhóm nội dung đổi tên khóa học 12 từ \"SQL Basics\" thành \"SQL & Data Modeling\". Catalog hiện tiêu đề mới, nhưng những người học đăng ký học trước đó vẫn thấy \"SQL Basics\" trên Góc học tập của tôi và hỏi liệu mình có đang ở đúng khóa học không. Báo cáo quản trị nhóm các lượt đăng ký học theo tiêu đề giờ hiện cùng một khóa học hai lần, và bản sửa nhanh của một đồng đội chỉ cập nhật các lượt đăng ký học đang active, nên những người học đã hoàn thành vẫn thấy tên cũ.",
    },

    content: [
        h2("1. Sự cố: một khóa học, hai tiêu đề"),
        p("Trang Góc học tập của tôi cần tiêu đề của từng khóa học bên cạnh ngày đăng ký học của người học. Một lập trình viên thời đầu đã quyết định bỏ qua phép join và lưu tiêu đề vào hàng đăng ký học khi người học đăng ký học:"),
        code("sql", `
CREATE TABLE enrollments (
  user_id      INTEGER NOT NULL REFERENCES users(id),
  course_id    INTEGER NOT NULL REFERENCES courses(id),
  course_title TEXT    NOT NULL,          -- copied from courses.title at enrollment
  enrolled_at  TEXT    NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'active',
  PRIMARY KEY (user_id, course_id)
);`, "schema.sql (before)"),
        p("Nó chạy ổn cho tới lần đổi tên đầu tiên. Ngày 1 tháng 10, khóa học 12 trở thành \"SQL & Data Modeling\" trong `courses`. Không gì báo cho các hàng đăng ký học. Ba tuần sau:"),
        bullets([
            "Những người học đăng ký học trước ngày 1 tháng 10 thấy **\"SQL Basics\"** trên Góc học tập của tôi và **\"SQL & Data Modeling\"** trong catalog, và mở ticket hỏi mình đang ở khóa nào.",
            "Báo cáo quản trị nhóm các lượt đăng ký học theo `course_title`, nên khóa học 12 xuất hiện thành **hai hàng**.",
            "Một đồng đội đã chạy một bản sửa nhanh: `UPDATE enrollments SET course_title = 'SQL & Data Modeling' WHERE course_id = 12 AND status = 'active'`. Những người học đã hoàn thành vẫn thấy tên cũ.",
        ]),

        h2("2. Tái hiện: tìm mọi bản sao đã sai lệch"),
        p("Bạn đo được thiệt hại bằng một truy vấn. Join từng bản sao với nguồn của nó và giữ lại những hàng mà hai bên không khớp:"),
        code("sql", `
SELECT e.course_id,
       e.course_title AS copied_title,
       c.title        AS current_title,
       COUNT(*)       AS rows
FROM enrollments AS e
JOIN courses     AS c ON c.id = e.course_id
WHERE e.course_title <> c.title
GROUP BY e.course_id, e.course_title, c.title;`, "drift.sql"),
        code("text", `
course_id | copied_title | current_title       | rows
----------+--------------+---------------------+-----
12        | SQL Basics   | SQL & Data Modeling | 412     <- completed learners the quick fix skipped`, "output"),
        p("Vấn đề của báo cáo quản trị là cùng một chuyện nhìn từ phía bên kia: `GROUP BY course_title` coi mỗi cách viết là một khóa học khác nhau. Nhóm theo key (`course_id`) và khóa học lại là một hàng."),
        p("Vấn đề sâu hơn không phải là 412 hàng. Mà là tiêu đề của khóa học 12 được lưu ở **hàng trăm chỗ**, và mỗi lần đổi tên, do bất kỳ ai, qua bất kỳ đường code nào, đều phải tìm và thay đổi tất cả. Một lệnh `UPDATE` bị quên, một `WHERE` không đầy đủ, và database chứa hai sự thật. Chuẩn hóa là kỷ luật lưu mỗi dữ kiện **một lần**."),

        h2("3. Ba bất thường mà một bản sao gây ra"),
        p("Hãy hình dung phiên bản cực đoan: một bảng rộng cho mọi thứ về đăng ký học, như thứ bạn có thể nhận được khi export từ một bảng tính."),
        code("text", `
enrollment_sheet
user_id | user_email       | course_id | course_title | course_level | enrolled_at
--------+------------------+-----------+--------------+--------------+------------
3       | anh@codedev.test | 12        | SQL Basics   | beginner     | 2026-09-01
4       | ben@codedev.test | 12        | SQL Basics   | beginner     | 2026-09-02
3       | anh@codedev.test | 13        | Web Basics   | beginner     | 2026-09-03`),
        bullets([
            "**Bất thường khi cập nhật.** Một dữ kiện (tiêu đề của khóa học 12, email của Anh) nằm trong nhiều hàng. Thay đổi nó nghĩa là thay đổi tất cả; sót một hàng là bảng tự mâu thuẫn với chính nó. Đây chính là sự cố.",
            "**Bất thường khi thêm.** Một khóa học mới chưa có người học không thể được ghi lại nếu không bịa ra một lượt đăng ký học giả, vì mọi hàng đều là một lượt đăng ký học.",
            "**Bất thường khi xóa.** Khi lượt đăng ký học của Ben là lượt cuối cùng trong một khóa học và nó bị xóa, tiêu đề và trình độ của khóa học biến mất theo.",
        ]),
        p("Mỗi bất thường có cùng một nguyên nhân: bảng trộn lẫn dữ kiện về **những thứ khác nhau** - người dùng, khóa học và lượt đăng ký học - nên một thay đổi ở thứ này chạm vào những hàng thuộc về thứ khác."),

        h2("4. Các dạng chuẩn bằng lời lẽ đơn giản"),
        p("Các dạng chuẩn là một checklist cho chính sự trộn lẫn đó. Ba dạng đầu bao quát gần như mọi bug bạn sẽ gặp trong schema của ứng dụng. Một câu tóm tắt nổi tiếng từ bài hướng dẫn năm 1983 của William Kent nói rằng mỗi cột không phải key phải phụ thuộc vào \"key, toàn bộ key, và không gì khác ngoài key\"."),
        h3("Dạng chuẩn một (1NF): một giá trị trên mỗi ô"),
        p("Mọi cột chứa một giá trị đơn, và bảng có một key. `courses.student_ids = '3,17,27,70'` ở bài 1 đã phá 1NF: một danh sách ẩn trong một ô. Các cột đánh số như `lesson_1_done`, `lesson_2_done` cũng vậy."),
        h3("Dạng chuẩn hai (2NF): phụ thuộc vào toàn bộ key"),
        p("Điều này quan trọng khi key có nhiều hơn một cột. `enrollments` có key là `(user_id, course_id)`. Hãy hỏi với từng cột còn lại: nó có cần **cả hai** phần của key không?"),
        bullets([
            "`enrolled_at` - có. Đó là một dữ kiện về người học này trong khóa học này.",
            "`status` - có, vì cùng lý do.",
            "`course_title` - **không**. Nó chỉ phụ thuộc vào `course_id`; mọi người học của khóa học 12 có cùng giá trị. Phụ thuộc một phần đó là vi phạm 2NF đứng sau sự cố.",
            "Một cột `user_email` cũng trượt theo cùng cách, vì chỉ phụ thuộc vào `user_id`.",
        ]),
        h3("Dạng chuẩn ba (3NF): không gì khác ngoài key"),
        p("Một cột không phải key không được phụ thuộc vào **một cột không phải key khác**. Giả sử `courses` có `instructor_id` và `instructor_name`. Tên phụ thuộc vào giảng viên, không phải vào khóa học: đổi tên giảng viên và mọi khóa học của người đó đều phải thay đổi. Hãy chuyển tên sang `users` (hoặc một bảng `instructors`) và chỉ giữ `instructor_id` trong `courses`."),
        callout("info", "Cách kiểm tra một cột trong mười giây",
            "Hãy hỏi: \"Nếu tôi biết key của hàng này, tôi có biết giá trị này không - và tôi có cần toàn bộ key, và không gì khác, để biết nó không?\" Nếu giá trị được quyết định bởi một phần của key (2NF) hoặc bởi một cột khác (3NF), nó thuộc về bảng mà ở đó phần ấy hoặc cột ấy là key."),
        challenge("chal_quiz_sdm_131"),

        h2("5. Cách sửa: join, đừng sao chép"),
        p("Tiêu đề có một chỗ ở: `courses.title`. Góc học tập của tôi đọc nó bằng một phép join trên primary key (khóa chính):"),
        code("sql", `
SELECT c.id, c.title, e.enrolled_at, e.status
FROM enrollments AS e
JOIN courses     AS c ON c.id = e.course_id
WHERE e.user_id = 3
ORDER BY e.enrolled_at DESC;`, "my_courses.sql"),
        p("Bản sao tồn tại để \"đỡ một phép join\". Hãy kiểm tra xem phép join đó có thực sự tốn kém gì không trước khi tin điều ấy:"),
        code("text", `
EXPLAIN QUERY PLAN <the query above>

SEARCH e USING INDEX sqlite_autoindex_enrollments_1 (user_id=?)
SEARCH c USING INTEGER PRIMARY KEY (rowid=?)`, "sqlite3"),
        p("Cả hai bước đều là `SEARCH`, không phải `SCAN`: SQLite tìm các lượt đăng ký học của người học qua index của primary key, rồi tra từng khóa học trực tiếp theo rowid. Join trên primary key là một trong những thao tác rẻ nhất mà database thực hiện. (Nếu không có index dùng được, bạn sẽ thấy `SCAN`: SQLite sẽ đọc cả bảng.)"),
        p("Bỏ cột một cách an toàn cần bốn bước, theo thứ tự này, vì code cũ có thể vẫn đang chạy trong lúc code mới được đưa lên:"),
        numbered([
            "Deploy code **đọc** tiêu đề qua phép join và không còn đọc `enrollments.course_title`. Nó vẫn ghi cột này.",
            "Nới lỏng cột để insert chạy được mà không cần nó: bỏ `NOT NULL` của cột. PostgreSQL làm việc này bằng `ALTER TABLE ... ALTER COLUMN ... DROP NOT NULL`; SQLite không thể thay đổi ràng buộc của một cột tại chỗ và cần dựng lại bảng (bài 10).",
            "Deploy code **ngừng ghi** cột đó.",
            "Drop cột: `ALTER TABLE enrollments DROP COLUMN course_title;` (SQLite 3.35.0 trở lên). Bài 10 trình bày chi tiết thứ tự này.",
        ]),
        p("Kiểm chứng kết quả theo đúng cách bug được tìm ra. Truy vấn tìm sai lệch không chạy được nữa, vì không còn gì để sai lệch. Đổi tên một khóa học trên một bản sao của database và tải lại Góc học tập của tôi: mọi người học thấy tiêu đề mới ngay lập tức. Nhóm báo cáo quản trị theo `course_id`, và join với `courses` để lấy nhãn."),
        image("normalize-title", {
            alt: "Trước và sau. Bên trái, màu đỏ: mỗi hàng enrollments mang một bản sao course_title; sau lần đổi tên ngày 1 tháng 10, 412 hàng vẫn ghi SQL Basics trong khi courses ghi SQL & Data Modeling, và báo cáo nhóm theo tiêu đề hiện khóa học 12 hai lần. Bên phải, màu xanh lá: tiêu đề được lưu một lần trong courses, enrollments chỉ giữ course_id, và Góc học tập của tôi join chúng lại; EXPLAIN QUERY PLAN cho thấy hai bước SEARCH. Một dải phía dưới cho thấy các loại bản sao hợp lý: một số đếm được cache do trigger duy trì và được kiểm tra bằng một truy vấn đối soát, một bảng báo cáo được dựng lại, và một snapshot chứng chỉ được cố ý không bao giờ cập nhật.",
            caption: "Lưu mỗi dữ kiện một lần. Một bản sao chỉ chấp nhận được khi nó có chủ sở hữu giữ cho nó đúng, hoặc khi nó được chủ ý giữ nguyên.",
        }),

        h2("6. Khi nào một bản sao là quyết định đúng"),
        p("Chuẩn hóa là mặc định, không phải tôn giáo. **Phi chuẩn hóa** - cố ý lưu một giá trị được suy ra hoặc bị lặp lại - là ổn khi ba điều đúng: một lý do đã được đo đạc, một chủ sở hữu duy nhất giữ cho bản sao đúng, và một cách để kiểm tra nó."),
        h3("Một số đếm được cache có chủ sở hữu rõ ràng"),
        p("Catalog hiển thị số người học trên mọi thẻ khóa học, cho mọi khách truy cập. Đếm `enrollments` cho từng thẻ ở mỗi lượt xem trang có thể chậm một cách đo được trên bảng lớn. Một `courses.enrollment_count` được cache là sự đánh đổi hợp lý - nếu chính database giữ cho nó đúng:"),
        code("sql", `
ALTER TABLE courses ADD COLUMN enrollment_count INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER enrollments_count_ins AFTER INSERT ON enrollments
BEGIN
  UPDATE courses SET enrollment_count = enrollment_count + 1 WHERE id = NEW.course_id;
END;

CREATE TRIGGER enrollments_count_del AFTER DELETE ON enrollments
BEGIN
  UPDATE courses SET enrollment_count = enrollment_count - 1 WHERE id = OLD.course_id;
END;`, "cached_count.sql"),
        p("Trigger chạy trong cùng transaction với lệnh insert hoặc delete, nên số đếm và các hàng thay đổi cùng nhau, bất kể đường code nào đã ghi chúng. Sau đó hãy chứng minh nó luôn đúng bằng một **truy vấn đối soát** do một job định kỳ hoặc một bài kiểm thử chạy; nó phải không trả về hàng nào:"),
        code("sql", `
SELECT c.id, c.enrollment_count, COUNT(e.user_id) AS actual
FROM courses AS c
LEFT JOIN enrollments AS e ON e.course_id = c.id
GROUP BY c.id
HAVING c.enrollment_count <> COUNT(e.user_id);`, "reconcile.sql"),
        h3("Bảng báo cáo"),
        p("Các truy vấn phân tích join năm bảng trên hàng triệu hàng có thể đọc từ một bảng riêng được dựng lại từ nguồn mỗi đêm. Nó là một bản sao, và ai cũng biết điều đó: nó chỉ đọc, được dựng lại chứ không được chỉnh sửa, và mang một cột `built_at` để bên đọc biết nó cũ đến mức nào."),
        h3("Snapshot không phải là bản sao"),
        p("Một chứng chỉ phải hiển thị tiêu đề khóa học **đúng như lúc người học hoàn thành**, ngay cả sau một lần đổi tên. Đó là một dữ kiện khác - một dữ kiện lịch sử - và nó nên được lưu. Hãy đặt tên đúng bản chất của nó, chẳng hạn `certificates.course_title_at_issue`, và không bao giờ \"đồng bộ\" nó. Cột trong sự cố thì ngược lại: nó giả vờ là tiêu đề hiện tại."),
        p("Cái giá của mọi bản sao thật đều như nhau: nhiều lần ghi hơn, thêm một thứ có thể sai lệch, và một truy vấn đối soát mà ai đó phải làm chủ. Nếu bạn không gọi tên được chủ sở hữu của một bản sao, đừng thêm nó."),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Sửa dữ liệu, không sửa thiết kế.** Một lệnh `UPDATE` một lần sửa được các hàng của hôm nay; lần đổi tên tiếp theo lại sai lệch. Hãy bỏ bản sao hoặc cho nó một chủ sở hữu.",
            "**Nhóm hoặc join theo tên thay vì theo key.** Tiêu đề và email thay đổi và trùng nhau. Hãy nhóm theo `course_id`, và hiển thị tiêu đề.",
            "**Phi chuẩn hóa theo linh cảm.** Hãy chạy `EXPLAIN QUERY PLAN` và đo thời gian truy vấn trước. Phần lớn các \"phép join tốn kém\" là do thiếu một index.",
            "**Bản sao chỉ được duy trì trong code ứng dụng.** Một đường code thứ hai, một migration hay một bản sửa thủ công sẽ bỏ sót nó. Hãy ưu tiên một trigger hoặc cùng một transaction, cộng thêm một truy vấn đối soát.",
            "**Tách quá mức.** Tách một bảng 1:1 hay tách mọi thuộc tính ra bảng riêng không chuẩn hơn; chỉ là nhiều phép join hơn. Hãy dừng lại khi mỗi dữ kiện có một chỗ ở.",
        ]),

        h2("8. Checklist"),
        bullets([
            "Mọi cột không phải key phụ thuộc vào key, toàn bộ key và không gì khác ngoài key.",
            "Báo cáo nhóm và join theo key, không bao giờ theo tên.",
            "Trước khi thêm một bản sao để tăng tốc, tôi đã đo truy vấn và kiểm tra plan của nó.",
            "Mọi bản sao có chủ đích đều có một chủ sở hữu (một trigger hoặc cùng một transaction) và một truy vấn đối soát không trả về hàng nào.",
            "Các giá trị lịch sử không được phép thay đổi được đặt tên là snapshot và không bao giờ được đồng bộ.",
        ]),
        callout("info", "Tự luyện tập (không chấm điểm)",
            "Lấy bảng này và đưa nó về 3NF: lesson_progress(user_id, lesson_id, completed_at, user_email, lesson_title, course_id, course_title). Với mỗi cột, hãy ghi ra key mà nó thực sự phụ thuộc vào. Tạo các bảng trong sqlite3, nạp năm hàng, và viết truy vấn dựng lại view rộng ban đầu bằng các phép join. Sau đó thêm một số đếm lessons_completed được cache vào enrollments, duy trì nó bằng một trigger, và viết truy vấn đối soát cho nó."),

        h2("Nguồn tham khảo"),
        bullets([
            "E. F. Codd, \"A Relational Model of Data for Large Shared Data Banks\", Communications of the ACM, 1970 (chuẩn hóa và dư thừa dữ liệu).",
            "William Kent, \"A Simple Guide to Five Normal Forms in Relational Database Theory\", Communications of the ACM, 1983.",
            "Tài liệu SQLite: \"EXPLAIN QUERY PLAN\", \"CREATE TRIGGER\" và \"ALTER TABLE\" (DROP COLUMN).",
        ]),
    ],
});
