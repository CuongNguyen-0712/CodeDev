// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Cách mô hình hóa một domain: thực thể, quan hệ & cardinality",
    description:
        "Người học 7 mở Góc học tập của tôi và thấy một khóa học mình chưa từng tham gia, một khóa học trống lại báo có một người học, và một người học được admin thêm vào lặng lẽ biến mất. Cả ba đều đến từ một cột: courses.student_ids, một danh sách id người dùng ngăn cách bằng dấu phẩy. Bạn sẽ học cách tìm thực thể và thuộc tính trong user story, phân biệt một-một, một-nhiều và nhiều-nhiều, mô hình hóa quan hệ nhiều-nhiều bằng một bảng nối, đọc cardinality và optionality trên sơ đồ crow's foot, và chuyển danh sách đó sang một bảng enrollments mà bạn kiểm chứng được.",

    scenario: {
        role: "Lập trình viên backend junior, nền tảng học CodeDev",
        problem:
            "Phiên bản đầu tiên của CodeDev lưu ai đang học một khóa học trong một cột text, courses.student_ids, ví dụ '3,17,27,70'. Ba ticket đến trong cùng một tuần: người học 7 thấy \"SQL & Data Modeling\" trên trang Góc học tập của tôi dù họ chỉ tham gia \"Web Application Fundamentals\"; dashboard quản trị báo khóa học mới tinh \"Python Basics\" có 1 người học trong khi chưa ai tham gia; và hai admin cùng thêm người học vào một khóa học tại cùng một thời điểm đã làm mất một trong hai lần thêm. Nhóm sản phẩm còn muốn biết ai đã đăng ký học trong tuần này, mà schema không có chỗ nào để lưu ngày đó.",
    },

    content: [
        h2("1. Sự cố: một cột, ba bug"),
        p("Ở phiên bản đầu tiên của CodeDev, không ai vẽ mô hình. Bảng `courses` cần biết người học của nó, nên nó được thêm một cột cho việc đó:"),
        code("sql", `
CREATE TABLE courses (
  id          INTEGER PRIMARY KEY,
  title       TEXT NOT NULL,
  student_ids TEXT NOT NULL DEFAULT ''   -- '3,17,27,70'
);

INSERT INTO courses (id, title, student_ids) VALUES
  (12, 'SQL & Data Modeling',          '3,17,27,70'),
  (13, 'Web Application Fundamentals', '7,8'),
  (14, 'Python Basics',                '');`, "schema v1 (SQLite)"),
        p("Nó chạy được cho buổi demo. Rồi ba ticket đến:"),
        bullets([
            "**\"Tôi thấy một khóa học mình chưa từng tham gia.\"** Người học 7 chỉ đăng ký học khóa học 13, nhưng trang Góc học tập của tôi còn liệt kê cả khóa học 12.",
            "**\"Một khóa học trống lại có một người học.\"** Dashboard quản trị báo khóa học 14, vừa tạo sáng nay, có 1 người học.",
            "**\"Người học của tôi biến mất.\"** Hai admin thêm một người học vào khóa học 13 cùng lúc. Chỉ một trong hai lần thêm được lưu.",
        ]),
        p("Và một yêu cầu thứ tư không phải bug, nhưng không trả lời được: nhóm sản phẩm muốn một biểu đồ số lượt đăng ký học theo tuần. Schema không lưu ai đăng ký học lúc nào."),

        h2("2. Tái hiện trong SQLite"),
        p("Dán schema ở trên vào `sqlite3` (hoặc bất kỳ SQLite playground nào) và chạy hai truy vấn mà ứng dụng dùng:"),
        code("sql", `
-- My courses for learner 7
SELECT id, title FROM courses WHERE student_ids LIKE '%7%';

-- learners per course, as the dashboard computes it
SELECT id,
       LENGTH(student_ids) - LENGTH(REPLACE(student_ids, ',', '')) + 1 AS learners
FROM courses;`, "reproduce.sql"),
        code("text", `
id | title
---+-----------------------------
12 | SQL & Data Modeling            <- wrong: '3,17,27,70' contains the character 7
13 | Web Application Fundamentals

id | learners
---+---------
12 | 4
13 | 2
14 | 1                              <- wrong: an empty string has no comma, so 0 + 1 = 1`, "output"),
        p("`LIKE '%7%'` khớp ký tự 7 ở bất kỳ đâu trong text: trong 17, 27 và 70. Đếm dấu phẩy thì giả định có ít nhất một id. Bạn có thể vá cả hai truy vấn bằng những mẹo xử lý chuỗi khéo hơn, và truy vấn tiếp theo lại cần mẹo mới. Người học bị mất còn tệ hơn: để thêm một người, ứng dụng đọc `'7,8'`, nối thêm một id rồi ghi cả chuỗi trở lại. Hai admin cùng đọc `'7,8'` sẽ mỗi người ghi phiên bản của riêng mình, và lần ghi cuối cùng thắng."),
        p("Cả ba bug có chung một nguyên nhân gốc. Cột này lưu **nhiều dữ kiện trong một giá trị**: danh sách những ai đang học khóa học. Database không thể đánh index một phần tử trong đó, không thể kiểm tra một id có thuộc về một người dùng thật hay không, cũng không thể thay đổi một phần tử mà không ghi lại các phần tử khác. Cách sửa không phải là một định dạng chuỗi tốt hơn. Đó là một **mô hình** tốt hơn."),

        h2("3. Thực thể và thuộc tính"),
        p("Mô hình hóa bắt đầu từ những gì sản phẩm phải làm, viết thành user story, chứ không bắt đầu từ các bảng. Hãy lấy các story phía sau tính năng này:"),
        bullets([
            "Một **người học** có thể **đăng ký học** một **khóa học** và xem các khóa học của mình trên một trang.",
            "Một khóa học có các **bài học**; người học có thể đánh dấu một bài học là đã hoàn thành.",
            "Admin xem được mỗi khóa học có bao nhiêu người học và họ đăng ký học lúc nào.",
        ]),
        p("Hai câu hỏi biến các story thành mô hình đầu tiên:"),
        bullets([
            "**Hệ thống cần ghi nhớ những thứ gì, mỗi thứ có danh tính riêng?** Đó là các **thực thể**: user (người học), course, lesson. Mỗi thực thể sẽ thành một bảng, và mỗi hàng là một thể hiện có key riêng (bài 2).",
            "**Những dữ kiện nào mô tả một thể hiện?** Đó là các **thuộc tính**: tiêu đề của một khóa học, email của một người dùng, vị trí của một bài học trong khóa học. Mỗi thuộc tính thành một cột chứa **một giá trị** trên mỗi hàng.",
        ]),
        p("Một phép thử hữu ích cho thuộc tính: bạn có nói được \"X của hàng này\" và nhận đúng một giá trị không? \"Tiêu đề của khóa học 12\" thì được. \"Người học của khóa học 12\" thì không - có tới bốn. Khi câu trả lời trung thực là \"một danh sách các\", bạn không đang nhìn vào một thuộc tính. Bạn đang nhìn vào một **quan hệ** với một thực thể khác."),
        callout("info", "Động từ thường che giấu quan hệ",
            "Trong câu \"người học đăng ký học một khóa học\", các danh từ là thực thể và động từ là quan hệ. Khi động từ mang theo dữ kiện của riêng nó - họ đăng ký học lúc nào, lượt đăng ký học còn hiệu lực không - quan hệ đó cần một bảng riêng. Đó chính xác là chuyện đã xảy ra ở đây."),

        h2("4. Quan hệ và cardinality"),
        p("**Cardinality** cho biết bao nhiêu thể hiện ở một phía có thể được liên kết với một thể hiện ở phía kia. Có ba dạng, và mỗi dạng có một cách lưu chuẩn:"),
        bullets([
            "**Một-nhiều (1:N).** Một khóa học có nhiều bài học; mỗi bài học thuộc về một khóa học. Lưu nó bằng một foreign key (khóa ngoại) ở phía **nhiều**: `lessons.course_id`. Không bao giờ lưu thành danh sách ở phía một.",
            "**Nhiều-nhiều (M:N).** Một người học đăng ký học nhiều khóa học, và một khóa học có nhiều người học. Không một cột đơn lẻ nào chứa nổi điều này. Hãy lưu nó trong một **bảng nối** (còn gọi là associative table hay junction table) với một hàng cho mỗi cặp: `enrollments(user_id, course_id)`.",
            "**Một-một (1:1).** Một người dùng có nhiều nhất một hàng cài đặt thông báo. Lưu nó bằng một foreign key kèm quy tắc duy nhất, hoặc đơn giản là thêm cột vào `users`. Chỉ tách một quan hệ 1:1 thành hai bảng khi có lý do, chẳng hạn dữ liệu hiếm khi dùng hoặc nhạy cảm.",
        ]),
        p("Bảng nối là cách sửa cho sự cố này, và nó mang lại một phần thưởng: những dữ kiện thuộc về **cặp** cuối cùng cũng có chỗ ở. Ngày đăng ký học không phải là dữ kiện về người học (họ đăng ký học nhiều lần) hay về khóa học (nó có nhiều người học). Nó mô tả một người học trong một khóa học, nên nó là một cột của `enrollments`, bên cạnh `status` của lượt đăng ký học. Tiến độ cũng hoạt động như vậy: `lesson_progress(user_id, lesson_id, completed_at)` là bảng nối giữa users và lessons."),
        code("sql", `
CREATE TABLE users (
  id    INTEGER PRIMARY KEY,
  email TEXT NOT NULL
);

CREATE TABLE courses (
  id    INTEGER PRIMARY KEY,
  title TEXT NOT NULL
);

CREATE TABLE lessons (
  id        INTEGER PRIMARY KEY,
  course_id INTEGER NOT NULL REFERENCES courses(id),   -- 1:N, key on the many side
  position  INTEGER NOT NULL,
  title     TEXT NOT NULL
);

CREATE TABLE enrollments (                              -- M:N users <-> courses
  user_id     INTEGER NOT NULL REFERENCES users(id),
  course_id   INTEGER NOT NULL REFERENCES courses(id),
  enrolled_at TEXT    NOT NULL,                         -- fact about the pair
  status      TEXT    NOT NULL DEFAULT 'active',
  PRIMARY KEY (user_id, course_id)
);

CREATE TABLE lesson_progress (                          -- M:N users <-> lessons
  user_id      INTEGER NOT NULL REFERENCES users(id),
  lesson_id    INTEGER NOT NULL REFERENCES lessons(id),
  completed_at TEXT    NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
);`, "schema v2 (SQLite)"),
        p("Key và mệnh đề `REFERENCES` là chủ đề của bài 2. Còn bây giờ, hãy đọc `PRIMARY KEY (user_id, course_id)` là \"một hàng cho mỗi người học và khóa học\"."),
        challenge("chal_quiz_sdm_111"),

        h2("5. Optionality: không có, hay ít nhất một?"),
        p("Cardinality cho biết mức **tối đa** (một hay nhiều). **Optionality** (tính tùy chọn) cho biết mức **tối thiểu** (không hay một). Cả hai đều quan trọng, vì chúng trở thành những quy tắc khác nhau:"),
        bullets([
            "**Mỗi bài học thuộc về đúng một khóa học.** Tối thiểu một, tối đa một. Trong schema: `lessons.course_id` là `NOT NULL` và tham chiếu tới `courses`.",
            "**Một khóa học có thể không có người học nào.** Khóa học 14 còn mới. Không gì ngăn một hàng khóa học tồn tại mà không có hàng đăng ký học nào, và đó là điều ta muốn.",
            "**Một người học có thể không có lượt đăng ký học nào.** Người ta đăng ký tài khoản trước khi chọn khóa học.",
            "**Một khóa học phải có ít nhất một bài học** trước khi được xuất bản. Mức tối thiểu này nằm ở phía nhiều, và một ràng buộc cột thông thường không diễn đạt được nó. Nó trở thành một quy tắc của ứng dụng, được kiểm tra khi xuất bản, bên trong một transaction (bài 8).",
        ]),
        p("Hiểu sai optionality sẽ lộ ra về sau dưới dạng dữ liệu xấu hoặc dữ liệu tốt bị từ chối. Biến một liên kết bắt buộc thành tùy chọn và bạn có những bài học không thuộc khóa học nào. Biến một liên kết tùy chọn thành bắt buộc và form đăng ký tài khoản bỗng cần một khóa học trước khi tài khoản có thể tồn tại."),

        h2("6. Đọc sơ đồ crow's foot"),
        p("Một **sơ đồ thực thể-quan hệ (ERD)** vẽ ra mô hình trước khi ai đó viết `CREATE TABLE`. Ký hiệu phổ biến nhất trong các công cụ là **crow's foot** (chân quạ): mỗi đầu của một đường mang hai dấu. Dấu sát hộp là mức tối đa, dấu xa hơn là mức tối thiểu."),
        image("crows-foot-erd", {
            alt: "Trước và sau. Bên trái, màu đỏ, bảng courses cũ với cột text student_ids chứa '3,17,27,70' và ba bug nó gây ra: LIKE '%7%' khớp cả 17, 27 và 70, một danh sách rỗng được đếm là 1 người học, và hai lần chỉnh sửa đồng thời làm mất một người học. Bên phải, màu xanh lá, một sơ đồ crow's foot: users một-và-chỉ-một tới không-hoặc-nhiều enrollments, courses một-và-chỉ-một tới không-hoặc-nhiều enrollments, courses một-và-chỉ-một tới một-hoặc-nhiều lessons, và users cùng lessons mỗi bảng một-và-chỉ-một tới không-hoặc-nhiều lesson_progress. Một chú giải giải thích bốn loại dấu ở đầu đường.",
            caption: "Đọc mỗi đầu từ phía xa: \"một khóa học có không hoặc nhiều lượt đăng ký học\", \"mỗi lượt đăng ký học thuộc về đúng một khóa học\".",
        }),
        bullets([
            "Hai vạch - **đúng một**: tối thiểu một, tối đa một. Viết là `||` trong dạng text bên dưới.",
            "Vòng tròn và vạch - **không hoặc một**. Viết là `o|` hoặc `|o`.",
            "Vạch và chân quạ - **một hoặc nhiều**. Viết là `|{` hoặc `}|`.",
            "Vòng tròn và chân quạ - **không hoặc nhiều**. Viết là `o{` hoặc `}o`.",
        ]),
        p("Đọc một đường theo từng chiều một. Giữa `courses` và `enrollments`: sát `enrollments` có một vòng tròn và một chân quạ, nên **một khóa học có không hoặc nhiều lượt đăng ký học**. Sát `courses` có hai vạch, nên **mỗi lượt đăng ký học thuộc về đúng một khóa học**. Nhiều công cụ còn chấp nhận một dạng text mà bạn có thể giữ trong repository cạnh các migration:"),
        code("text", `
erDiagram
  users   ||--o{ enrollments     : "enrolls"
  courses ||--o{ enrollments     : "has"
  courses ||--|{ lessons         : "contains"
  users   ||--o{ lesson_progress : "records"
  lessons ||--o{ lesson_progress : "tracked by"`, "model.mmd (Mermaid ER syntax)"),
        callout("tip", "Một quan hệ nhiều-nhiều luôn trở thành hai đường một-nhiều",
            "Trên một ERD hoàn chỉnh, bạn sẽ không thấy đường nào có chân quạ ở cả hai đầu. Bảng nối nằm ở giữa, và mỗi phía có một đường một-nhiều thông thường nối tới nó. Nếu bạn vẫn thấy nhiều-nhiều, tức là còn thiếu bảng nối - đúng như nó đã thiếu trong schema v1."),

        h2("7. Cách sửa: chuyển danh sách sang enrollments"),
        p("Tạo các bảng v2, rồi chuyển từng id ra khỏi chuỗi thành một hàng riêng. `json_each` của SQLite tách được một danh sách khi nó trông giống một mảng JSON, nên trước hết hãy kiểm tra rằng mọi giá trị thực sự như vậy:"),
        code("sql", `
-- 1. find lists that will not split cleanly (trailing commas, spaces in odd places, letters)
SELECT id, student_ids
FROM courses
WHERE json_valid('[' || student_ids || ']') = 0;

-- 2. one row per learner and course
INSERT INTO enrollments (user_id, course_id, enrolled_at, status)
SELECT DISTINCT j.value, c.id, '2026-10-01 00:00:00', 'active'
FROM courses AS c, json_each('[' || c.student_ids || ']') AS j;`, "migrate_student_ids.sql"),
        p("Thiết kế cũ chưa bao giờ ghi lại ai đăng ký học lúc nào, nên lịch sử đó đã mất. Migration đóng dấu các hàng được import bằng ngày chạy migration; hãy ghi điều đó vào ghi chú migration để không ai đọc nó như một ngày đăng ký học thật. `DISTINCT` bỏ đi một người học bị liệt kê hai lần trong cùng một chuỗi, trường hợp mà nếu không thì primary key (khóa chính) sẽ từ chối."),
        p("Sau đó hãy chứng minh việc chuyển không làm mất gì, trước khi bất kỳ code nào đọc từ bảng mới:"),
        code("sql", `
-- learners per course from the new table: course 14 now shows 0
SELECT c.id, COUNT(e.user_id) AS learners
FROM courses AS c
LEFT JOIN enrollments AS e ON e.course_id = c.id
GROUP BY c.id;

-- My courses for learner 7: an exact match on a key, no text search
SELECT c.id, c.title
FROM enrollments AS e
JOIN courses AS c ON c.id = e.course_id
WHERE e.user_id = 7;

-- ids that do not exist in users (should be zero rows)
SELECT e.user_id FROM enrollments AS e
LEFT JOIN users AS u ON u.id = e.user_id
WHERE u.id IS NULL;`, "verify.sql"),
        p("So sánh truy vấn đầu tiên với cách đếm dấu phẩy cũ: chúng phải khớp nhau ở mọi khóa học trừ các khóa học trống, giờ đã hiện đúng là 0. Truy vấn thứ hai chỉ trả về khóa học 13. Truy vấn thứ ba tìm ra những id trong các chuỗi cũ chưa từng thuộc về một người dùng thật - cột chuỗi không thể bắt được chúng, và bài 2 cho thấy một foreign key ngăn chúng từ nay về sau như thế nào."),
        p("Thêm một người học giờ là một lệnh `INSERT` một hàng. Hai admin thêm hai người học khác nhau sẽ ghi hai hàng khác nhau, và không hàng nào ghi đè hàng nào. (Hai request cùng thêm **cùng một** người học cùng lúc là một race khác, và bài 9 nói về nó.)"),

        h2("8. Khi nào một mô hình đơn giản hơn là ổn"),
        p("Mô hình hóa không phải là \"tạo một bảng cho mỗi danh từ\". Vài lối tắt trung thực:"),
        bullets([
            "**Dữ liệu bạn không bao giờ truy vấn vào bên trong.** Tùy chọn giao diện của một người học (theme, cỡ chữ của trình soạn thảo), được một màn hình đọc và ghi như một khối, có thể nằm trong một cột JSON hoặc text. Ngay khi bạn cần `WHERE` trên một field của nó, một phép join, hay một tham chiếu tới bảng khác, nó đã trở thành một phần của mô hình.",
            "**Một tập giá trị cố định và rất nhỏ.** `status` của lượt đăng ký học là `'active'`, `'completed'` hoặc `'cancelled'` thì không cần bảng riêng; một ràng buộc `CHECK` (bài 7) là đủ. Hãy nâng nó thành bảng khi các giá trị có thêm thuộc tính riêng, chẳng hạn một nhãn hoặc một thứ tự sắp xếp hiển thị trên giao diện.",
            "**Tách một-một.** Giữ dữ liệu 1:1 trong một bảng trừ khi bạn có lý do để tách: những cột rất lớn mà phần lớn truy vấn bỏ qua, hoặc dữ liệu nhạy cảm cần quy tắc truy cập khác.",
        ]),
        p("Quy tắc kinh nghiệm: nếu database phải **tìm, đếm, join hoặc kiểm tra** từng mảnh, hãy mô hình hóa từng mảnh. Nếu nó chỉ lưu và trả về cả khối, một giá trị đơn là ổn."),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Danh sách trong một cột** (`'3,17,27'`, một mảng JSON các id, `tag1;tag2`). Cách nhận ra: tìm trong schema các tên cột ở dạng số nhiều và các truy vấn dùng `LIKE '%...%'` trên id.",
            "**Dữ kiện của quan hệ nằm sai thực thể.** `users.enrolled_at` chứa được một ngày, nhưng một người học đăng ký học nhiều khóa học. Hãy hỏi \"đăng ký học lúc nào - ở khóa học nào?\" Nếu bạn cần thực thể kia để trả lời, cột đó thuộc về bảng nối.",
            "**Cột đánh số** (`course_1`, `course_2`, `course_3`). Vẫn là danh sách đó, trải theo chiều ngang, và nó vỡ ở khóa học thứ tư.",
            "**Bỏ qua optionality.** Hãy ghi mức tối thiểu lên sơ đồ cho mọi đường. Một mức tối thiểu bị thiếu sẽ thành một `NOT NULL` chặn dữ liệu hợp lệ, hoặc một cột nullable để lọt các hàng mồ côi.",
            "**Mô hình hóa màn hình, không phải domain.** Trang Góc học tập của tôi hiển thị tiêu đề, tiến độ và ngày đăng ký học cùng nhau. Đó là một truy vấn join ba bảng, không phải lý do để có một bảng chứa cả ba.",
        ]),

        h2("10. Checklist"),
        bullets([
            "Tôi đã liệt kê các thực thể từ user story, và mọi thuộc tính chứa một giá trị trên mỗi hàng.",
            "Với mọi quan hệ, tôi đã ghi cardinality (1:1, 1:N, M:N) và optionality ở cả hai đầu.",
            "Mọi quan hệ 1:N là một foreign key ở phía nhiều; mọi quan hệ M:N có một bảng nối.",
            "Dữ kiện về một cặp (enrolled_at, status, completed_at) nằm trên bảng nối.",
            "Sau một migration, tôi đã so sánh số đếm cũ và mới theo từng hàng cha và kiểm tra các id không khớp với gì cả.",
        ]),
        callout("info", "Tự luyện tập (không chấm điểm)",
            "Thêm phần thảo luận vào mô hình: một người học có thể đăng bình luận trên một bài học, và những người học khác có thể trả lời một bình luận. Hãy viết các user story, liệt kê thực thể và thuộc tính, vẽ sơ đồ crow's foot với mức tối thiểu và tối đa ở mỗi đầu, và quyết định \"đăng lúc\" và \"sửa lúc\" thuộc về đâu. Sau đó viết các câu lệnh CREATE TABLE và một truy vấn liệt kê các bình luận của một bài học kèm tác giả."),

        h2("Nguồn tham khảo"),
        bullets([
            "Peter Pin-Shan Chen, \"The Entity-Relationship Model - Toward a Unified View of Data\", ACM Transactions on Database Systems, 1976 (thực thể, quan hệ và thuộc tính của chúng).",
            "Tài liệu SQLite: \"JSON Functions And Operators\" (json_valid và hàm trả về bảng json_each).",
            "Tài liệu PostgreSQL, chương \"Data Definition\", mục \"Constraints\" (foreign key và ví dụ nhiều-nhiều với một bảng nối).",
        ]),
    ],
});
