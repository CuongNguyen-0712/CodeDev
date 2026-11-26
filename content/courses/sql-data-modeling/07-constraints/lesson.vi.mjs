// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Ràng buộc: NOT NULL, UNIQUE, CHECK & khóa ngoại",
    description:
        "Một đợt audit dữ liệu tìm thấy những lượt đăng ký học trỏ tới một khóa học đã bị xóa, hai tài khoản cho cùng một email và những status không ai định nghĩa, dù form đăng ký tài khoản validate mọi thứ. Bạn sẽ học vì sao những quy tắc phải luôn đúng thuộc về database, NOT NULL, UNIQUE, CHECK, DEFAULT, PRIMARY KEY và FOREIGN KEY hành xử ra sao trong SQLite (kể cả với NULL), vì sao SQLite cần PRAGMA foreign_keys = ON, type affinity và bảng STRICT thay đổi điều gì, và cách kiểm chứng rằng một schema thực sự từ chối dữ liệu xấu.",

    scenario: {
        role: "Lập trình viên backend junior, nền tảng học CodeDev",
        problem:
            "Trước khi ra mắt tính năng chứng chỉ, team audit database của CodeDev. Họ tìm thấy những lượt đăng ký học trỏ tới một khóa học mà một script admin đã xóa tháng trước, hai tài khoản cho mai@codedev.test viết khác kiểu chữ hoa thường, những người dùng có email là chuỗi rỗng, và những lượt đăng ký học có status 'Active' và 'done', những giá trị mà ứng dụng không biết. Form đăng ký tài khoản và API đăng ký học validate tất cả các trường này. Các hàng xấu đến từ một script import CSV và một công cụ admin ghi thẳng vào database.",
    },

    content: [
        h2("1. Sự cố: form có validate, dữ liệu vẫn sai"),
        p("Job cấp chứng chỉ sẽ đọc `enrollments` và cấp một chứng chỉ cho mỗi hàng `completed`. Trước khi ai đó chạy nó, team đếm xem trong các bảng có gì:"),
        code("sql", `
-- Enrollments whose course no longer exists
SELECT COUNT(*) FROM enrollments AS e
LEFT JOIN courses AS c ON c.course_id = e.course_id
WHERE c.course_id IS NULL;

-- Emails that exist more than once if you ignore case
SELECT lower(email), COUNT(*) FROM users GROUP BY lower(email) HAVING COUNT(*) > 1;

-- Emails that are not emails, and statuses the app does not know
SELECT COUNT(*) FROM users WHERE email IS NULL OR instr(email, '@') = 0;
SELECT status, COUNT(*) FROM enrollments GROUP BY status;`, "audit.sql"),
        p("Truy vấn nào cũng trả về thứ gì đó. Truy vấn cuối liệt kê `active`, `completed` và `cancelled`, và cả `Active` lẫn `done`. Không gì trong số này có thể đi qua form đăng ký tài khoản hay API đăng ký học, vốn validate mọi trường. Chúng đến từ những lối vào khác:"),
        bullets([
            "Một **script import CSV** đã sao chép người dùng từ nền tảng cũ và ghi email đúng như trong file, kể cả ô trống và chữ hoa thường lẫn lộn.",
            "Một **công cụ admin** cho nhân viên hỗ trợ sửa một status bằng cách gõ nó vào.",
            "Một **script dọn dẹp** đã xóa một khóa học cũ mà không nhìn tới các lượt đăng ký học của nó.",
        ]),
        p("Ứng dụng có quy tắc. Database thì không có quy tắc nào, nên mọi bên ghi bỏ qua ứng dụng cũng bỏ qua luôn các quy tắc."),

        h2("2. Tái hiện: một schema chấp nhận mọi thứ"),
        p("Đây là schema đã dùng để tạo các bảng. Nó đặt tên các cột và kiểu của chúng, ngoài ra không có gì khác:"),
        code("sql", `
CREATE TABLE users (
    user_id  INTEGER PRIMARY KEY,
    email    TEXT,
    name     TEXT
);
CREATE TABLE enrollments (
    user_id      INTEGER,
    course_id    INTEGER,
    enrolled_at  TEXT,
    status       TEXT
);

-- All of these succeed:
INSERT INTO users (user_id, email, name) VALUES (7, '', NULL);
INSERT INTO users (user_id, email, name) VALUES (8, 'Mai@CodeDev.test', 'Mai');
INSERT INTO enrollments VALUES (8, 999, '2026-10-01', 'done');   -- course 999 does not exist
INSERT INTO enrollments VALUES (8, 999, '2026-10-01', 'done');   -- and again`, "schema.sql"),
        p("SQLite chấp nhận mọi hàng. Mỗi hàng là một trong các phát hiện của đợt audit. Mỗi hàng cũng là một quy tắc bạn phát biểu được trong một câu, và mỗi câu ứng với một loại ràng buộc."),

        h2("3. Vì sao các quy tắc thuộc về database"),
        p("Ràng buộc là một quy tắc mà database kiểm tra ở **mọi** lệnh insert, update và delete, từ **mọi** client. Đó là điều mà việc validate ở ứng dụng không thể cho bạn:"),
        bullets([
            "**Có nhiều hơn một cánh cửa.** Script import, công cụ admin, migration, một service thứ hai, một lập trình viên với console SQL. Validate trong một đường code chỉ bảo vệ đường đó.",
            "**Các phép kiểm tra trong code chạy đua với nhau.** Hai request cùng hỏi \"email này còn trống không?\" có thể cùng nhận \"có\" và cùng insert. Một ràng buộc UNIQUE quyết định ngay tại thời điểm ghi, nên đúng một bên thắng. Bài 9 nói về race này.",
            "**Code thay đổi, dữ liệu ở lại.** Một lần refactor có thể làm rơi một dòng validate; những hàng xấu nó để lọt vẫn còn đó rất lâu sau khi dòng ấy được khôi phục.",
        ]),
        p("Hãy giữ cả phần validate ở ứng dụng. Nó chạy trước lần ghi và có thể hiện một thông báo thân thiện cạnh trường nhập. Ràng buộc là tuyến phòng thủ cuối cùng, và nó biến một bug dữ liệu thầm lặng thành một lỗi bạn thấy được trong log."),
        callout("info", "Khi nào không nên dùng ràng buộc",
            "Một ràng buộc nên phát biểu điều luôn đúng về một hàng, với mọi bên ghi. Những quy tắc cần tới các hàng khác hoặc các bảng khác (\"mỗi người học có tối đa 5 lượt đăng ký học đang hoạt động\"), phụ thuộc vào ai đang hỏi, hoặc bị nghiệp vụ thay đổi hằng tháng thì nên giữ trong code ứng dụng, hoặc trong một trigger nếu buộc phải cưỡng chế trong database. Biểu thức CHECK không được chứa subquery, trong SQLite lẫn PostgreSQL."),

        h2("4. NOT NULL, DEFAULT và chuỗi rỗng"),
        p("`NOT NULL` từ chối một giá trị bị thiếu. Không có nó, mọi cột đều chấp nhận NULL, kể cả khi ứng dụng không bao giờ gửi NULL. `DEFAULT` cung cấp một giá trị khi một lệnh insert bỏ cột đó ra:"),
        code("sql", `
status TEXT NOT NULL DEFAULT 'active'

INSERT INTO enrollments (user_id, course_id, enrolled_at)
VALUES (8, 10, '2026-10-01');            -- ok, status = 'active'

INSERT INTO enrollments (user_id, course_id, enrolled_at, status)
VALUES (8, 11, '2026-10-01', NULL);      -- NOT NULL constraint failed: enrollments.status`, "NOT NULL with a DEFAULT"),
        bullets([
            "`DEFAULT` chỉ áp dụng khi cột bị **bỏ ra**. Một NULL tường minh không phải là \"không có giá trị\", nên default không thay thế nó, và `NOT NULL` từ chối nó.",
            "`NOT NULL` không từ chối **chuỗi rỗng**. `''` là một giá trị. Nếu một email rỗng là sai, hãy nói điều đó bằng một CHECK, như ở các mục tiếp theo.",
        ]),

        h2("5. UNIQUE và PRIMARY KEY"),
        p("`UNIQUE` từ chối hàng thứ hai có cùng giá trị; `PRIMARY KEY` là key bạn dùng để định danh các hàng (bài 2), và nó cũng là duy nhất. Cả hai đều có thể phủ nhiều cột, và đó là cách bạn nói \"một lượt đăng ký học cho mỗi người học và khóa học\":"),
        code("sql", `
CREATE TABLE enrollments (
    user_id    INTEGER NOT NULL,
    course_id  INTEGER NOT NULL,
    ...
    PRIMARY KEY (user_id, course_id)       -- the same pair at most once
);`, "a composite key"),
        p("Ba chi tiết quyết định UNIQUE có làm đúng điều bạn muốn hay không:"),
        bullets([
            "**Các NULL không bằng nhau.** Một cột UNIQUE chấp nhận nhiều giá trị NULL, trong SQLite lẫn PostgreSQL. Hãy thêm `NOT NULL` khi cũng không cho phép thiếu giá trị.",
            "**Trong một bảng SQLite thông thường, một PRIMARY KEY composite chấp nhận NULL.** Đây là một điểm kỳ quặc mang tính lịch sử mà SQLite giữ lại để tương thích: `(NULL, 10)` được lưu mà không phàn nàn gì. Hãy viết `NOT NULL` trên từng cột của key. Bảng STRICT và WITHOUT ROWID, cũng như PostgreSQL, tự từ chối NULL trong khóa chính.",
            "**Text được so sánh theo collation của cột.** Mặc định là BINARY, nên `'Mai@CodeDev.test'` và `'mai@codedev.test'` là hai giá trị khác nhau. Khai báo cột là `TEXT NOT NULL COLLATE NOCASE` khiến ràng buộc UNIQUE bỏ qua chữ hoa thường. NOCASE chỉ quy về chữ thường 26 chữ cái ASCII, đủ cho các địa chỉ email thông thường nhưng không đủ cho tên viết bằng các bảng chữ cái khác.",
        ]),
        callout("info", "Cùng ý tưởng đó trong PostgreSQL",
            "PostgreSQL mặc định không có collation NOCASE. Các cách thường dùng là một unique index trên một biểu thức, CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email)), hoặc kiểu citext từ extension. SQLite hỗ trợ cùng loại index trên biểu thức, nên CREATE UNIQUE INDEX ... ON users (lower(email)) cũng chạy được ở đó."),

        h2("6. CHECK, và NULL lọt qua nó như thế nào"),
        p("`CHECK (expression)` từ chối một hàng khi biểu thức là **false**. Đây là ràng buộc cho các giá trị được phép, các khoảng và các định dạng mà một hàng tự nó quyết định được:"),
        code("sql", `
level   TEXT NOT NULL CHECK (level IN ('beginner', 'intermediate', 'advanced')),
email   TEXT NOT NULL CHECK (instr(email, '@') > 0),
position INTEGER NOT NULL CHECK (position >= 1)`, "typical CHECK constraints"),
        p("Từ quan trọng là **false**. Một phép so sánh với NULL không phải false mà là unknown (NULL), và CHECK chỉ từ chối false. Vì vậy một CHECK trên cột nullable để NULL lọt qua, và chính `NOT NULL` bên cạnh nó mới từ chối giá trị bị thiếu. CHECK cũng so sánh chính xác: `'Active'` không nằm trong `('active', 'completed', 'cancelled')`, đúng là điều bạn muốn với một status mà code dùng để so khớp."),
        h3("Đặt tên cho các ràng buộc"),
        p("Một ràng buộc có thể có tên: `CONSTRAINT enrollments_status_check CHECK (...)`. Cái tên là thứ bạn đọc trong thông báo lỗi lúc 3 giờ sáng, và là thứ một migration sau này dùng để drop hoặc thay thế nó (bài 10)."),
        code("text", `
SQLite, named CHECK:       CHECK constraint failed: enrollments_status_check
SQLite, foreign key:       FOREIGN KEY constraint failed
PostgreSQL, named CHECK:   new row for relation "enrollments" violates check constraint
                           "enrollments_status_check"`, "what the errors look like"),
        p("Lỗi khóa ngoại của SQLite không nói khóa nào thất bại, nên một cái tên rõ ràng càng quan trọng hơn ở phần còn lại của schema. PostgreSQL tự sinh tên khi bạn không đặt, chẳng hạn `enrollments_pkey`, `users_email_key` và `enrollments_course_id_fkey`. Theo cùng pattern đó trong SQLite giúp cả hai engine đều dễ đọc."),

        h2("7. Khóa ngoại: bật lên, và có quy tắc cho lệnh xóa"),
        p("Một khóa ngoại nói rằng một giá trị phải tồn tại trong một bảng khác: `course_id INTEGER NOT NULL REFERENCES courses (course_id)`. Nó được kiểm tra khi bạn insert hoặc update hàng con, và khi bạn delete hoặc update hàng cha."),
        callout("warning", "SQLite không cưỡng chế khóa ngoại trừ khi bạn yêu cầu",
            "Để tương thích ngược, việc cưỡng chế khóa ngoại trong SQLite mặc định bị tắt và phải được bật cho từng kết nối bằng PRAGMA foreign_keys = ON. Mệnh đề REFERENCES vẫn được lưu trong schema dù bật hay tắt, nên bảng trông như được bảo vệ trong khi mọi lần ghi đều phớt lờ nó. Pragma này không làm gì bên trong một transaction đang mở, nên hãy chạy nó ngay sau khi kết nối. PostgreSQL luôn cưỡng chế khóa ngoại."),
        p("Mệnh đề `ON DELETE` quyết định chuyện gì xảy ra với các hàng con khi hàng cha bị xóa. Hãy chọn nó cho từng quan hệ, dựa trên ý nghĩa của dữ liệu:"),
        bullets([
            "`NO ACTION` (mặc định) và `RESTRICT` - từ chối xóa một hàng cha vẫn còn hàng con. RESTRICT từ chối ngay; NO ACTION kiểm tra ở cuối câu lệnh, hoặc lúc commit với một ràng buộc deferred.",
            "`CASCADE` - xóa các hàng con cùng với hàng cha. Đúng cho những hàng chẳng còn ý nghĩa gì khi không có hàng cha, như các lượt đăng ký học của một tài khoản đã bị xóa. Nguy hiểm với bất cứ thứ gì bạn muốn giữ lại.",
            "`SET NULL` / `SET DEFAULT` - giữ hàng con và xóa tham chiếu. Cột phải cho phép NULL, hoặc có một default tồn tại trong bảng cha.",
        ]),
        p("Với CodeDev: xóa một người dùng sẽ gỡ các lượt đăng ký học của họ (`ON DELETE CASCADE` trên `user_id`), và việc xóa một khóa học mà người học vẫn đang đăng ký học bị từ chối (`ON DELETE RESTRICT` trên `course_id`). Chỉ riêng quy tắc thứ hai đó đã đủ chặn script dọn dẹp trong sự cố."),
        bullets([
            "Hãy đánh index cho cột con. Các cột khóa con không được đánh index tự động, và tài liệu SQLite lưu ý rằng một index trên chúng gần như luôn có lợi, vì mỗi lần xóa một hàng cha phải tìm trong bảng con. `PRIMARY KEY (user_id, course_id)` đã phủ các lần tra cứu theo `user_id`; hãy thêm `CREATE INDEX enrollments_course_id_idx ON enrollments (course_id)` cho các lần xóa khóa học. PostgreSQL cũng không tạo index này cho bạn.",
            "Kiểm tra các khóa ngoại: `PRAGMA foreign_key_list(enrollments)` liệt kê chúng, và `PRAGMA foreign_key_check` liệt kê mọi hàng hiện đang vi phạm một khóa, đó là cách bạn tìm ra các hàng mồ côi còn sót lại từ trước khi việc cưỡng chế được bật.",
        ]),
        image("constraints-refuse-bad-rows", {
            alt: "Sơ đồ nối từng phát hiện của đợt audit dữ liệu CodeDev với ràng buộc từ chối nó. Một người dùng có name là NULL bị NOT NULL từ chối. Tài khoản thứ hai Mai@CodeDev.test bị UNIQUE với COLLATE NOCASE từ chối. Một email rỗng bị CHECK (instr(email, '@') > 0) từ chối. Status 'done' bị CHECK status IN (...) từ chối. Một lượt đăng ký học cho khóa học 999 bị khóa ngoại từ chối, và việc xóa một khóa học còn lượt đăng ký học bị ON DELETE RESTRICT từ chối. Một hàng phía dưới cho thấy cách kiểm chứng: PRAGMA foreign_keys trả về 1, một lệnh insert xấu trong bài kiểm thử thất bại, PRAGMA foreign_key_check không trả về hàng nào.",
            caption: "Mỗi phát hiện của đợt audit là một câu, và mỗi câu là một ràng buộc.",
        }),

        h2("8. Type affinity, và sơ lược về bảng STRICT"),
        p("SQLite coi kiểu khai báo của một cột là một ưu tiên, gọi là **type affinity**, chứ không phải một quy tắc. Một cột khai báo `INTEGER` chuyển `'12'` thành số 12, nhưng nó lưu `'abc'` dưới dạng text mà không có lỗi. `typeof(column)` cho thấy thứ thực sự được lưu:"),
        code("sql", `
CREATE TABLE t (n INTEGER);
INSERT INTO t VALUES ('abc');           -- ok
SELECT n, typeof(n) FROM t;             -- abc | text

CREATE TABLE s (n INTEGER) STRICT;
INSERT INTO s VALUES ('abc');           -- cannot store TEXT value in INTEGER column s.n`, "affinity versus STRICT"),
        p("Từ SQLite 3.37.0, thêm `STRICT` sau dấu ngoặc đóng biến kiểu khai báo thành một quy tắc: một giá trị không chuyển đổi được mà không mất mát sẽ bị từ chối. Bảng STRICT chỉ chấp nhận các kiểu `INT`, `INTEGER`, `REAL`, `TEXT`, `BLOB` và `ANY`, và các cột khóa chính của chúng là NOT NULL. PostgreSQL luôn cưỡng chế kiểu của cột, nên đây là một trong những chỗ mà một schema chỉ được test trên SQLite có thể lỏng hơn production."),

        h2("9. Đến lượt bạn: một schema từ chối dữ liệu xấu"),
        p("Trước khi viết một schema, hãy kiểm tra hai hành vi khiến phần lớn mọi người bất ngờ ở lần đầu:"),
        challenge("chal_quiz_sdm_311"),
        p("Giờ hãy lắp ráp schema cho `users`, `courses` và `enrollments` sao cho chính SQLite từ chối mọi loại hàng xấu trong đợt audit. Runner áp dụng schema của bạn, bật khóa ngoại, rồi phát lại từng lệnh insert và delete: các hàng hợp lệ vẫn phải được chấp nhận, và mỗi hàng xấu phải bị đúng loại ràng buộc từ chối."),
        challenge("chal_coding_sdm_312"),

        h2("10. Thêm ràng buộc vào một bảng đã có dữ liệu"),
        p("Một ràng buộc mới được kiểm tra với các lần ghi mới, và các hàng đang có cũng phải thỏa mãn nó. Hãy dọn dữ liệu trước, dùng các truy vấn audit ở mục 1: gộp các tài khoản trùng lặp, sửa hoặc gỡ các status lạ, quyết định làm gì với các lượt đăng ký học mồ côi. Sau đó mới thêm ràng buộc."),
        bullets([
            "`ALTER TABLE` của SQLite có thể đổi tên một bảng hoặc một cột và thêm hoặc drop một cột, nhưng nó không thể thêm một ràng buộc CHECK, UNIQUE, NOT NULL hay khóa ngoại vào những cột đã tồn tại. Bạn tạo một bảng mới với các ràng buộc, sao chép các hàng, rồi hoán đổi tên. Unique index là ngoại lệ: `CREATE UNIQUE INDEX` chạy được trên một bảng đang có và thất bại nếu tồn tại hàng trùng lặp.",
            "PostgreSQL có thể `ALTER TABLE ... ADD CONSTRAINT`, và với bảng lớn nó có thể thêm một CHECK hoặc khóa ngoại ở dạng `NOT VALID` trước rồi validate các hàng đang có sau.",
            "Bài 10 cho thấy cách thực hiện những thay đổi này một cách an toàn trên một database đang chạy.",
        ]),

        h2("11. Cách kiểm chứng rằng schema từ chối dữ liệu xấu"),
        bullets([
            "**Đọc schema mà database đang có**, không phải file bạn nghĩ đã được áp dụng: `.schema enrollments` trong shell sqlite3, hoặc `SELECT sql FROM sqlite_schema WHERE name = 'enrollments'`.",
            "**Kiểm tra việc cưỡng chế trên chính kết nối mà ứng dụng của bạn dùng**: `PRAGMA foreign_keys` phải trả về 1 ở đó, không chỉ trong console của bạn.",
            "**Viết một lệnh insert thất bại cho mỗi quy tắc trong các bài kiểm thử**: một name là NULL, một email trùng lặp viết khác kiểu chữ hoa thường, một status ngoài danh sách, một khóa học không tồn tại, một lệnh xóa khóa học còn lượt đăng ký học. Mỗi cái phải gây ra một lỗi integrity, và các hàng hợp lệ bên cạnh chúng vẫn phải vào được.",
            "**Tìm các vi phạm cũ**: `PRAGMA foreign_key_check` và các truy vấn audit ở mục 1 phải không trả về hàng nào.",
            "**Kiểm tra các kiểu đã lưu** bằng `typeof()` khi một bảng không phải STRICT.",
        ]),

        h2("12. Lỗi thường gặp cần nhận ra khi review code"),
        bullets([
            "**Một CHECK không kèm NOT NULL.** CHECK liệt kê các giá trị được phép mà NULL vẫn lọt vào.",
            "**Một PRIMARY KEY composite không kèm NOT NULL** trong một bảng SQLite thông thường. `(NULL, 10)` được chấp nhận, và hai hàng như vậy không bị coi là trùng lặp.",
            "**Tính duy nhất phân biệt chữ hoa thường cho dữ liệu không phân biệt chữ hoa thường**, như email. Hãy dùng `COLLATE NOCASE`, hoặc một unique index trên `lower(email)`, và lưu một giá trị đã chuẩn hóa.",
            "**Khóa ngoại được khai báo nhưng không được cưỡng chế**: một kết nối, script hay công cụ không bao giờ chạy `PRAGMA foreign_keys = ON`.",
            "**`ON DELETE CASCADE` ở khắp nơi \"để lệnh xóa chạy được\".** Một lệnh xóa cascade qua khóa học, bài học, tiến độ và chứng chỉ chỉ cách việc mất dữ liệu đúng một lỗi gõ. Mặc định hãy từ chối; chỉ cascade những hàng con chẳng có ý nghĩa gì khi đứng một mình.",
            "**Ràng buộc mang tên tự sinh trong log lỗi.** Hãy đặt tên cho chúng, để thông báo cho bạn biết quy tắc nào bị vi phạm.",
        ]),

        h2("13. Checklist"),
        bullets([
            "Mọi cột phải luôn có giá trị đều là `NOT NULL`, kể cả từng cột của một khóa chính composite.",
            "Default được khai báo ở nơi ứng dụng dựa vào nó, và NULL tường minh vẫn bị từ chối.",
            "Những giá trị phải duy nhất có một ràng buộc hoặc index UNIQUE với đúng collation hoặc biểu thức.",
            "Các giá trị và khoảng được phép là ràng buộc CHECK, kết hợp với NOT NULL, và có tên.",
            "Mọi tham chiếu là một khóa ngoại với quy tắc `ON DELETE` được chọn cho quan hệ đó, và cột con được đánh index.",
            "Mọi kết nối SQLite đều chạy `PRAGMA foreign_keys = ON`, và có một bài kiểm thử chứng minh điều đó.",
            "Bạn đã cân nhắc bảng STRICT, hoặc kiểm tra các kiểu đã lưu bằng `typeof()`.",
            "Dữ liệu cũ đã được audit và dọn sạch trước khi thêm ràng buộc, và `PRAGMA foreign_key_check` không trả về gì.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu SQLite, \"CREATE TABLE\" (NOT NULL, UNIQUE, CHECK, PRIMARY KEY, DEFAULT) và \"SQLite Foreign Key Support\" - sqlite.org",
            "Tài liệu SQLite, \"Datatypes In SQLite\" (type affinity) và \"STRICT Tables\" - sqlite.org",
            "Tài liệu PostgreSQL, \"Constraints\" (chương 5, Data Definition) - postgresql.org",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm lesson_progress(user_id, lesson_id, completed_at) vào schema của bạn với những ràng buộc bạn nghĩ nó cần: cột nào là bắt buộc, điều gì khiến một hàng là trùng lặp, chuyện gì nên xảy ra với tiến độ khi một bài học, một khóa học hoặc một người dùng bị xóa, và completed_at có được nằm ở tương lai hay không. Viết một câu cho mỗi quy tắc trước khi viết SQL, rồi một lệnh insert thất bại cho mỗi quy tắc, và chạy chúng trên schema của bạn với PRAGMA foreign_keys = ON. So sánh lựa chọn quy tắc ON DELETE của bạn với của một đồng đội và ghi lại những chỗ hai người không đồng ý cùng lý do."),
    ],
});
