// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Cách chọn khóa chính và khóa ngoại",
    description:
        "Một admin xóa một khóa học đã ngừng mở và database đồng ý, dù người học vẫn đang đăng ký học: trang Góc học tập của tôi của họ bị hỏng và báo cáo đăng ký học không còn khớp số. Schema có mệnh đề REFERENCES, và SQLite đã bỏ qua nó. Bạn sẽ học điều gì làm nên một primary key (khóa chính) tốt, natural key so với surrogate key và vì sao email là một lựa chọn tồi, INTEGER PRIMARY KEY và rowid trong SQLite, đánh đổi của UUID và ULID, composite key cho bảng nối, và foreign key (khóa ngoại) với ON DELETE RESTRICT, CASCADE và SET NULL - được bật lên và chứng minh bằng một lệnh DELETE thất bại.",

    scenario: {
        role: "Lập trình viên backend junior, nền tảng học CodeDev",
        problem:
            "Trong lúc dọn dẹp nội dung cũ, một admin đã xóa khóa học đã ngừng mở \"Docker Basics\" (id 21) từ trang quản trị. Lệnh DELETE thành công. Từ đó, 38 người học vẫn đang đăng ký học khóa này gặp lỗi trên trang Góc học tập của tôi, báo cáo đăng ký học đếm 38 lượt đăng ký học không thuộc về khóa học nào, và một đồng đội hỏi làm sao chuyện này xảy ra được: enrollments.course_id được khai báo với REFERENCES courses(id). Ứng dụng nói chuyện với SQLite, và chưa ai kiểm tra xem foreign key có được cưỡng chế trên kết nối của nó hay không.",
    },

    content: [
        h2("1. Sự cố: một khóa học bị xóa ngay dưới chân người học"),
        p("Trang quản trị có nút Xóa trên mỗi khóa học. Một admin đã dùng nó với \"Docker Basics\", khóa học đã ngừng mở từ nhiều tháng trước. Sáng hôm sau, có hai ticket:"),
        bullets([
            "**\"Góc học tập của tôi bị hỏng.\"** Những người học đã đăng ký học Docker Basics thấy một trang lỗi. Log của server hiện cùng một dòng cho từng người: `TypeError: Cannot read properties of undefined (reading 'title')` - code tìm thấy một lượt đăng ký học rồi không thấy khóa học nào cho nó.",
            "**\"Các con số không khớp.\"** Tổng trong báo cáo đăng ký học cao hơn 38 so với tổng các hàng theo từng khóa học.",
        ]),
        p("Người đồng đội đã thiết kế schema rất ngạc nhiên. Bảng nói rõ, bằng SQL thuần, rằng mọi lượt đăng ký học đều trỏ tới một khóa học:"),
        code("sql", `
CREATE TABLE enrollments (
  user_id     INTEGER NOT NULL REFERENCES users(id),
  course_id   INTEGER NOT NULL REFERENCES courses(id),
  enrolled_at TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'active',
  PRIMARY KEY (user_id, course_id)
);`, "schema.sql"),

        h2("2. Tái hiện: hỏi SQLite xem nó cưỡng chế những gì"),
        p("Mở một bản sao của database bằng `sqlite3` và lặp lại thao tác của admin:"),
        code("sql", `
sqlite> PRAGMA foreign_keys;
0
sqlite> DELETE FROM courses WHERE id = 21;
sqlite> SELECT changes();
1
sqlite> SELECT COUNT(*) FROM enrollments WHERE course_id = 21;
38`, "sqlite3 codedev-copy.db"),
        p("`PRAGMA foreign_keys` trả về `0`: việc cưỡng chế đang **tắt**. SQLite phân tích mệnh đề `REFERENCES` và lưu nó lại, nhưng chỉ kiểm tra khi hỗ trợ foreign key được bật - và để tương thích ngược, nó mặc định tắt, trên **mọi kết nối mới**, trừ khi SQLite được biên dịch với một mặc định khác. Ứng dụng chưa bao giờ bật nó. Hai truy vấn cho thấy thiệt hại:"),
        code("sql", `
-- enrollments whose course no longer exists ("orphans")
SELECT e.user_id, e.course_id
FROM enrollments AS e
LEFT JOIN courses AS c ON c.id = e.course_id
WHERE c.id IS NULL;

-- SQLite's own check: one row per violating child row (table, rowid, parent, fk index)
PRAGMA foreign_key_check(enrollments);`, "find_orphans.sql"),
        p("Cả hai đều liệt kê 38 lượt đăng ký học của khóa học 21. Phần còn lại của bài này nói về việc chọn những key khiến các liên kết như vậy khả thi, rồi bắt database canh giữ chúng."),

        h2("3. Primary key dùng để làm gì"),
        p("Một **primary key** (khóa chính) định danh một hàng, để các hàng khác có thể trỏ tới nó. Mọi tham chiếu tới một khóa học, trong mọi bảng, mọi URL và mọi dòng log, đều mang giá trị đó. Từ đó có ba yêu cầu:"),
        bullets([
            "**Duy nhất và không bao giờ NULL.** Hai hàng có cùng key thì không phân biệt được.",
            "**Ổn định.** Nếu một key thay đổi, mọi hàng trỏ tới nó cũng phải thay đổi, trong cùng transaction, nếu không liên kết sẽ gãy.",
            "**Nhỏ và đơn giản.** Nó được sao chép vào mọi bảng tham chiếu tới nó và mọi index trên các bảng đó.",
        ]),
        h3("Natural hay surrogate?"),
        p("Một **natural key** là một giá trị đã tồn tại sẵn trong domain: email của người dùng, tiêu đề của khóa học. Một **surrogate key** là một giá trị database tạo ra chỉ để định danh hàng: `id = 21`."),
        p("Email trông như một natural key hoàn hảo cho người dùng: nó duy nhất và người dùng gõ nó khi đăng nhập. Nó trượt quy tắc ổn định. Người ta đổi việc, sửa lỗi gõ, và chuyển từ địa chỉ của trường sang địa chỉ cá nhân. Với `users.email` làm primary key, một lần đổi email nghĩa là phải cập nhật `enrollments`, `lesson_progress` và mọi bảng khác lưu nó - và bảng nào bị quên sẽ tiếp tục trỏ tới địa chỉ cũ. Tính duy nhất cũng mong manh: `Anh@Example.com` có phải cùng một người dùng với `anh@example.com` không?"),
        p("Câu trả lời thường gặp: cho mỗi thực thể một surrogate primary key, và giữ định danh tự nhiên như một cột bình thường có quy tắc duy nhất riêng (`email TEXT NOT NULL UNIQUE`, bài 7). Khi đó email có thể thay đổi trong một hàng, và không gì khác phải dịch chuyển. Natural key chỉ hợp lý khi giá trị thực sự không bao giờ thay đổi và do một cơ quan đáng tin cấp; ngay cả khi đó, nhiều team vẫn dùng surrogate vì join trên nó rẻ hơn."),

        h2("4. Surrogate key trong SQLite: INTEGER PRIMARY KEY và rowid"),
        p("Mọi bảng SQLite thông thường đều có một key số nguyên 64 bit ẩn gọi là **rowid**. Một cột được khai báo chính xác là `INTEGER PRIMARY KEY` trở thành một **alias** của rowid: không có index phụ, và SQLite tự chọn giá trị khi bạn insert mà không đưa giá trị nào. Cách viết rất quan trọng:"),
        code("sql", `
CREATE TABLE a (id INTEGER PRIMARY KEY, title TEXT);
CREATE TABLE b (id INT PRIMARY KEY,     title TEXT);

INSERT INTO a (title) VALUES ('x');
INSERT INTO b (title) VALUES ('x');

SELECT rowid, id FROM a;   -- 1 | 1      id is the rowid
SELECT rowid, id FROM b;   -- 1 | NULL   id is a separate column, and it is NULL`, "rowid_alias.sql"),
        p("`INT PRIMARY KEY` **không phải** là alias, và do một điểm kỳ quặc có từ lâu của SQLite, bất kỳ cột primary key nào không phải alias của rowid thậm chí còn có thể chứa NULL trừ khi bạn viết thêm `NOT NULL`. Hãy viết `INTEGER PRIMARY KEY` và kiểm tra nó bằng truy vấn ở trên."),
        bullets([
            "Không có `AUTOINCREMENT`, một hàng mới nhận giá trị lớn hơn một đơn vị so với rowid lớn nhất trong bảng, nên sau khi xóa hàng mới nhất, id của nó có thể được cấp lại. Chỉ thêm `AUTOINCREMENT` khi id không bao giờ được phép dùng lại (ví dụ vì chúng xuất hiện trong các file export cũ); ngoài trường hợp đó, tài liệu SQLite khuyên không nên dùng vì nó tốn thêm công ở mỗi lần insert.",
            "Trong PostgreSQL, thứ tương đương là `id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY` (hoặc các kiểu `serial` cũ hơn).",
        ]),
        h3("UUID và ULID trong nháy mắt"),
        p("Đôi khi id phải được tạo bên ngoài database: bởi một ứng dụng di động làm việc offline, hoặc bởi vài service gộp dữ liệu của chúng lại. Khi đó **UUID** (128 bit, được chuẩn hóa trong RFC 9562) hoặc **ULID** (128 bit, một đặc tả của cộng đồng) là lựa chọn thường gặp."),
        bullets([
            "**Ưu điểm:** id có thể được tạo ở bất kỳ đâu mà không cần hỏi database; chúng không để lộ có bao nhiêu hàng tồn tại; các hàng từ những database khác nhau không va chạm nhau.",
            "**Nhược điểm:** 16 byte ở dạng nhị phân, 36 ký tự ở dạng text, so với nhiều nhất 8 byte cho một số nguyên - trong mọi cột tham chiếu và mọi index. Các id hoàn toàn ngẫu nhiên (UUID phiên bản 4) rơi vào những vị trí ngẫu nhiên trong index của primary key, khiến insert trên bảng lớn chậm hơn so với nối vào cuối.",
            "**Giải pháp trung gian:** id sắp theo thời gian - UUID phiên bản 7 hoặc ULID - bắt đầu bằng một timestamp, nên các hàng mới vẫn rơi gần cuối index.",
            "Trong SQLite, một primary key kiểu `TEXT` hoặc `BLOB` là một unique index riêng nằm cạnh rowid ẩn. Với một dự án cho người mới bắt đầu có một database, `INTEGER PRIMARY KEY` là lựa chọn đúng và đơn giản nhất.",
        ]),

        h2("5. Composite key cho bảng nối"),
        p("Một bảng nối vốn đã có danh tính tự nhiên: cặp giá trị. Một người học, một khóa học, một lượt đăng ký học. Lấy cặp đó làm primary key là phát biểu quy tắc ấy ngay trong schema:"),
        code("sql", `
-- PRIMARY KEY (user_id, course_id) from the schema above
INSERT INTO enrollments (user_id, course_id, enrolled_at) VALUES (3, 12, '2026-10-01 09:00:00');
INSERT INTO enrollments (user_id, course_id, enrolled_at) VALUES (3, 12, '2026-10-01 09:00:01');
-- Error: UNIQUE constraint failed: enrollments.user_id, enrollments.course_id`, "composite_key.sql"),
        bullets([
            "Index của key được sắp theo `user_id` trước, nên \"các khóa học của người học 3\" chạy nhanh. \"Người học của khóa học 12\" thì không được nó bao phủ: hãy thêm `CREATE INDEX idx_enrollments_course ON enrollments(course_id);`. Tài liệu SQLite khuyên đánh index các cột key con vì mỗi lần xóa một hàng cha đều phải tìm trong chúng.",
            "Một `id` surrogate trên bảng nối cũng ổn, ví dụ khi các bảng khác phải trỏ tới một lượt đăng ký học. Khi đó hãy giữ cả `UNIQUE (user_id, course_id)`, nếu không thì chẳng gì ngăn được hàng trùng lặp.",
            "Chuyện gì xảy ra khi hai request insert cùng một cặp tại cùng một thời điểm là chủ đề của bài 9.",
        ]),

        h2("6. Foreign key: biến liên kết thành quy tắc"),
        p("`course_id INTEGER NOT NULL REFERENCES courses(id)` nói rằng: mọi giá trị trong cột **con** này phải tồn tại dưới dạng `id` trong bảng **cha**. Khi việc cưỡng chế được bật, database kiểm tra điều đó ở mỗi lần insert và update hàng con, và ở mỗi lần xóa và cập nhật key của hàng cha."),
        code("sql", `
PRAGMA foreign_keys = ON;      -- per connection, outside any transaction
PRAGMA foreign_keys;           -- 1: now enforced

INSERT INTO enrollments (user_id, course_id, enrolled_at) VALUES (3, 999, '2026-10-01');
-- Error: FOREIGN KEY constraint failed        (no course 999)

DELETE FROM courses WHERE id = 12;
-- Error: FOREIGN KEY constraint failed        (course 12 still has enrollments)`, "enforced.sql"),
        bullets([
            "Pragma này là một thiết lập **theo từng kết nối**. Hãy chạy nó mỗi khi ứng dụng mở một kết nối, ở chính nơi mở kết nối, và trong phần setup của kiểm thử. Phần lớn driver và ORM cho SQLite có một tùy chọn hoặc một hook cho việc này; hãy kiểm tra cái bạn dùng thay vì mặc định là có.",
            "Bên trong một transaction đang mở, pragma này không làm gì cả. Hãy đặt nó trước `BEGIN`.",
            "Bật nó lên **không** kiểm tra các hàng đã có sẵn. Hãy chạy `PRAGMA foreign_key_check;` để tìm các vi phạm hiện có.",
            "PostgreSQL luôn cưỡng chế các foreign key đã khai báo; không có công tắc nào. Giống SQLite, nó không tự tạo index trên cột con cho bạn.",
        ]),

        h2("7. ON DELETE: các hàng con sẽ ra sao?"),
        p("Khi một hàng cha bị xóa trong lúc các hàng con vẫn trỏ tới nó, hành động `ON DELETE` của foreign key quyết định chuyện gì xảy ra. Đây là một quyết định nghiệp vụ, không phải quyết định kỹ thuật:"),
        image("on-delete-actions", {
            alt: "Xóa khóa học 21, khóa vẫn còn lượt đăng ký học. Trên cùng, màu đỏ: khi PRAGMA foreign_keys tắt, lệnh DELETE thành công và 38 lượt đăng ký học không trỏ tới gì cả. Bên dưới, bốn kết cục khi việc cưỡng chế được bật: NO ACTION hoặc RESTRICT từ chối lệnh DELETE với FOREIGN KEY constraint failed, và các lượt đăng ký học được giữ lại; CASCADE xóa khóa học và 38 lượt đăng ký học của nó; SET NULL cố đặt course_id thành NULL và thất bại vì cột là NOT NULL; cách sửa được khuyến nghị, màu xanh lá, giữ RESTRICT và lưu trữ khóa học thay vì xóa nó.",
            caption: "Chỉ hàng đầu tiên là bug. Bốn hàng còn lại là lựa chọn: hãy quyết định cái nào khớp với thứ mà nghiệp vụ muốn giữ.",
        }),
        bullets([
            "**NO ACTION** (mặc định khi bạn không viết gì) và **RESTRICT** - từ chối lệnh xóa khi còn hàng con. Hai hành động chỉ khác nhau với ràng buộc deferred: RESTRICT từ chối ngay lập tức, NO ACTION kiểm tra ở cuối câu lệnh (hoặc lúc commit, nếu deferred).",
            "**CASCADE** - xóa luôn các hàng con. Đúng khi các hàng con không có ý nghĩa nếu thiếu hàng cha và sau đó không ai cần chúng: các bài học của một khóa học nháp chưa từng có người học.",
            "**SET NULL** - giữ các hàng con và xóa trắng tham chiếu. Đúng cho các quan hệ **tùy chọn**: `courses.instructor_id` khi tài khoản của một giảng viên bị gỡ. Nó thất bại trên cột `NOT NULL`, như sẽ xảy ra với `enrollments.course_id` (`NOT NULL constraint failed`).",
            "**SET DEFAULT** - giống SET NULL, nhưng dùng giá trị mặc định của cột, và chính giá trị đó phải tồn tại trong bảng cha.",
        ]),
        p("Với enrollments, CASCADE sẽ \"sửa\" trang lỗi bằng cách xóa các lượt đăng ký học của 38 người học, cơ sở cho chứng chỉ của họ và chỗ của họ trong mọi báo cáo - một cách lặng lẽ. Lịch sử mới là phần có giá trị. Quy tắc đúng là RESTRICT, và một khóa học đã ngừng mở được **lưu trữ** (`status = 'archived'`, ẩn khỏi catalog), không bị xóa."),
        challenge("chal_quiz_sdm_121"),

        h2("8. Cách sửa, và cách chứng minh nó"),
        numbered([
            "**Bật việc cưỡng chế** trong đoạn code mở mọi kết nối: chạy `PRAGMA foreign_keys = ON` ngay sau khi kết nối, và thêm một phép kiểm tra lúc khởi động đọc `PRAGMA foreign_keys` và từ chối khởi động nếu nó trả về 0.",
            "**Sửa dữ liệu hiện có.** Khôi phục hàng khóa học từ bản backup gần nhất với id gốc 21 và `status = 'archived'`, để 38 lượt đăng ký học lại trỏ tới một khóa học thật. Sau đó `PRAGMA foreign_key_check;` phải không trả về hàng nào.",
            "**Làm cho quy tắc tường minh.** Khai báo `REFERENCES courses(id) ON DELETE RESTRICT` trên `enrollments.course_id` và `lesson_progress.lesson_id`. Trong SQLite, thay đổi một foreign key trên bảng đã có nghĩa là phải dựng lại bảng; bài 10 cho thấy cách làm việc đó an toàn.",
            "**Đổi hành động của admin** từ Xóa thành Lưu trữ cho những khóa học đã từng có người học.",
        ]),
        p("Sau đó viết bằng chứng thành một bài kiểm thử chạy trên một database mới tinh với đúng phần thiết lập kết nối thật của ứng dụng:"),
        code("sql", `
-- test: a course with enrollments cannot be deleted
INSERT INTO courses (id, title) VALUES (900, 'Test course');
INSERT INTO users (id, email) VALUES (900, 'test900@codedev.test');
INSERT INTO enrollments (user_id, course_id, enrolled_at) VALUES (900, 900, '2026-10-01');
DELETE FROM courses WHERE id = 900;
-- expected: Error: FOREIGN KEY constraint failed`, "fk_enforced.test.sql"),
        p("Nếu có lúc nào bài kiểm thử này để lệnh DELETE chạy qua, tức là việc cưỡng chế đã bị tắt ở đâu đó - một connection pool mới, một driver mới, một công cụ migration tự mở kết nối riêng - và bạn biết điều đó trong CI, không phải từ người học."),
        callout("info", "Tự luyện tập (không chấm điểm)",
            "Ghi ra hành động ON DELETE bạn sẽ chọn cho từng foreign key trong nền tảng: lessons.course_id, lesson_progress.user_id, lesson_progress.lesson_id, courses.instructor_id và enrollments.user_id (một người học yêu cầu xóa tài khoản của mình). Với mỗi cái, hãy nói nghiệp vụ muốn giữ lại điều gì. Sau đó dựng schema trong sqlite3 với PRAGMA foreign_keys = ON và kiểm tra từng lựa chọn bằng một lệnh DELETE."),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Tin vào REFERENCES trong SQLite mà không có pragma.** Hãy kiểm tra bằng `PRAGMA foreign_keys;` trên chính kết nối của ứng dụng, không phải trong phiên terminal của bạn.",
            "**Natural key có thể thay đổi.** Email, username hay tiêu đề làm primary key biến một lần chỉnh sửa thành một lần cập nhật nhiều bảng. Hãy dùng một surrogate key và một cột UNIQUE.",
            "**`INT PRIMARY KEY` thay vì `INTEGER PRIMARY KEY`.** Nó không phải alias của rowid. Hãy insert một hàng không có id và xem thử.",
            "**CASCADE theo phản xạ.** Nó làm lỗi biến mất bằng cách xóa dữ liệu. Trước khi chọn nó, hãy hỏi các hàng con có ý nghĩa gì khi thiếu hàng cha.",
            "**Bảng nối không có quy tắc duy nhất.** Chỉ một `id` surrogate thôi sẽ để cùng một người học đăng ký học hai lần. Hãy giữ cho cặp giá trị là duy nhất.",
            "**Không có index trên cột con.** Các lệnh xóa và join từ phía cha sẽ quét cả bảng con.",
        ]),

        h2("10. Checklist"),
        bullets([
            "Mọi bảng có một primary key ổn định, không NULL; các định danh tự nhiên là cột UNIQUE, không phải key.",
            "Surrogate key trong SQLite được viết là `INTEGER PRIMARY KEY`.",
            "Bảng nối dùng cặp giá trị làm key (hoặc giữ nó UNIQUE bên cạnh một id surrogate).",
            "`PRAGMA foreign_keys` trả về 1 trên các kết nối của ứng dụng, và một bài kiểm thử chứng minh không thể xóa một hàng cha đang được tham chiếu.",
            "Mọi foreign key có một hành động ON DELETE được chọn có chủ đích, và `PRAGMA foreign_key_check` không trả về hàng nào.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu SQLite: \"SQLite Foreign Key Support\" (bật hỗ trợ bằng PRAGMA foreign_keys, các hành động ON DELETE và ON UPDATE, đánh index các key con).",
            "Tài liệu SQLite: \"CREATE TABLE\", mục \"ROWIDs and the INTEGER PRIMARY KEY\", và \"SQLite Autoincrement\".",
            "Tài liệu PostgreSQL: \"Constraints\" (foreign key và các referential action) và RFC 9562, \"Universally Unique IDentifiers (UUIDs)\" (phiên bản 4 và 7).",
        ]),
    ],
});
