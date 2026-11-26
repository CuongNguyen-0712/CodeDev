// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "CRUD trong SQL: insert, select, update & delete an toàn",
    description:
        "Bộ phận hỗ trợ được yêu cầu hủy một khóa học của một người học, và công cụ quản trị đã hủy cả bốn. Bạn sẽ học bốn câu lệnh CRUD cùng câu hỏi quan trọng với từng câu lệnh - nó chạm vào những hàng nào? - gọi tên các cột, bind tham số thay vì dán giá trị vào SQL, kiểm tra số hàng, dùng RETURNING, và chọn giữa soft delete và hard delete.",

    scenario: {
        role: "Lập trình viên backend junior, team nền tảng CodeDev",
        problem:
            "Người học 1042 nhờ bộ phận hỗ trợ hủy lượt đăng ký học của cô ở \"SQL & Data Modeling\" (khóa học 7). Bộ phận hỗ trợ dùng công cụ quản trị, lỡ để trống ô khóa học không bắt buộc, và công cụ dựng UPDATE enrollments SET status = 'cancelled' WHERE user_id = 1042 bằng cách nối chuỗi. Log ghi \"4 rows updated\" và không ai đọc nó. Hôm sau cô mất quyền truy cập vào mọi khóa học, kể cả \"Docker Basics\", khóa cô đã hoàn thành.",
    },

    content: [
        h2("1. Sự cố: một cú click, bốn khóa học biến mất"),
        p("Thứ Hai lúc 10:05, người học `1042`, Mai, viết cho bộ phận hỗ trợ: \"Tôi đăng ký học nhầm SQL & Data Modeling, làm ơn hủy giúp.\" Bộ phận hỗ trợ mở công cụ quản trị, gõ user id của cô, quên chọn khóa học, và bấm **Hủy đăng ký học**. Thứ Ba Mai viết lại: Trang chủ của cô trống trơn. Ba khóa học đang học và một khóa học đã hoàn thành đều bị đánh dấu `cancelled`."),
        p("Đây là hàm phía sau nút bấm:"),
        code("python", `
def cancel_enrollment(db, user_id, course_id=""):
    sql = "UPDATE enrollments SET status = 'cancelled' WHERE user_id = " + user_id
    if course_id:
        sql += " AND course_id = " + course_id
    cur = db.execute(sql)
    db.commit()
    log.info("cancel_enrollment: %s rows updated", cur.rowcount)`, "admin/enrollments.py (before)"),
        code("text", `
2026-10-19 10:05:12 INFO cancel_enrollment: 4 rows updated`, "admin tool log"),
        p("Ba thứ đã sai, và chỉ riêng mỗi thứ thôi cũng đã đủ:"),
        bullets([
            "**Mệnh đề WHERE phụ thuộc vào input không bắt buộc.** Không có khóa học, điều kiện co lại thành `user_id = 1042`, khớp mọi lượt đăng ký học của người học đó.",
            "**Giá trị được dán vào text SQL.** Bất cứ thứ gì bộ phận hỗ trợ gõ đều trở thành một phần của câu lệnh. Chính đoạn code đó cũng hở cho SQL injection, như mục 4 cho thấy.",
            "**Không ai kiểm tra bao nhiêu hàng đã thay đổi.** Hủy một lượt đăng ký học phải thay đổi đúng một hàng. Công cụ đã log `4` và vẫn commit.",
        ]),

        h2("2. Tái hiện trong SQLite"),
        p("Trước khi sửa bất cứ thứ gì, hãy tái hiện sự cố trên một database dùng một lần. Mở `sqlite3` không kèm tên file (một database trong bộ nhớ) và dán đoạn này vào. `PRIMARY KEY (user_id, course_id)` là key đã chọn ở bài 2: một hàng cho mỗi người học ở mỗi khóa học."),
        code("sql", `
CREATE TABLE users       (user_id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
CREATE TABLE courses     (course_id INTEGER PRIMARY KEY, title TEXT NOT NULL, level TEXT NOT NULL);
CREATE TABLE enrollments (
    user_id     INTEGER NOT NULL REFERENCES users (user_id),
    course_id   INTEGER NOT NULL REFERENCES courses (course_id),
    enrolled_at TEXT    NOT NULL,
    status      TEXT    NOT NULL,          -- 'active', 'completed' or 'cancelled'
    PRIMARY KEY (user_id, course_id)
);
INSERT INTO users   VALUES (1042, 'mai@example.com', 'Mai Nguyen');
INSERT INTO courses VALUES (3, 'Web Application Fundamentals', 'beginner'), (7, 'SQL & Data Modeling', 'beginner'),
                           (12, 'Docker Basics', 'beginner'), (15, 'Git for Teams', 'beginner');
INSERT INTO enrollments VALUES
    (1042, 3,  '2026-09-01 10:00:00', 'active'),    (1042, 7,  '2026-09-03 18:20:00', 'active'),
    (1042, 12, '2026-08-15 07:45:00', 'completed'), (1042, 15, '2026-10-02 21:10:00', 'active');

-- the statement the tool built when the course field was empty
UPDATE enrollments SET status = 'cancelled' WHERE user_id = 1042;
SELECT changes();                          -- 4
SELECT course_id, status FROM enrollments; -- every row is now 'cancelled'`, "sqlite3 :memory:"),
        p("`changes()` trả về số hàng bị thay đổi bởi lệnh INSERT, UPDATE hoặc DELETE gần nhất. Đó là con số công cụ đã log - và là con số lẽ ra nó phải kiểm tra."),

        h2("3. Bốn câu lệnh, một câu hỏi: những hàng nào?"),
        p("CRUD là viết tắt của Create, Read, Update, Delete: `INSERT`, `SELECT`, `UPDATE` và `DELETE` trong SQL. Câu lệnh nào cũng dễ viết. Kỹ năng nằm ở chỗ biết, trước khi chạy, chính xác nó sẽ chạm vào những hàng nào."),

        h3("INSERT: gọi tên các cột"),
        code("sql", `
INSERT INTO enrollments (user_id, course_id, enrolled_at, status)
VALUES (1042, 21, '2026-10-20 08:30:00', 'active');`),
        p("`INSERT INTO enrollments VALUES (...)` không có danh sách cột hôm nay cũng chạy được, nhưng nó phụ thuộc vào thứ tự cột. Khi một migration về sau thêm một cột (bài 10), nó thất bại với `table enrollments has 5 columns but 4 values were supplied`. Tệ hơn, nếu có lúc bảng được dựng lại với các cột theo thứ tự khác, nó có thể đặt giá trị vào sai cột mà không có lỗi nào. Gọi tên các cột làm cho câu lệnh nói đúng điều nó muốn."),
        p("Khi database sinh ra một giá trị, bạn thường cần lấy lại nó. `RETURNING` trả về hàng vừa insert ngay trong cùng câu lệnh. SQLite hỗ trợ nó từ phiên bản 3.35.0 (kiểm tra phiên bản của bạn bằng `SELECT sqlite_version();`), và PostgreSQL đã hỗ trợ nó từ lâu:"),
        code("sql", `
INSERT INTO users (email, name)
VALUES ('lea@example.com', 'Lea Martin')
RETURNING user_id;       -- the id SQLite chose for the INTEGER PRIMARY KEY`),
        p("Không có `RETURNING`, bạn sẽ gọi `last_insert_rowid()` trong SQLite (hoặc đọc `cursor.lastrowid` trong Python) ngay sau lệnh insert. `RETURNING` cũng dùng được với `UPDATE` và `DELETE`, và mục 7 dùng nó để kiểm chứng các thay đổi."),

        h3("SELECT: gọi tên các cột, lọc, và sắp xếp"),
        code("sql", `
SELECT c.course_id, c.title, e.status
FROM enrollments e
JOIN courses c ON c.course_id = e.course_id
WHERE e.user_id = 1042
ORDER BY c.title, c.course_id;`),
        p("Một lệnh SELECT không làm hỏng được dữ liệu, nhưng nó vẫn có thể sai. `SELECT *` trả về bất kỳ cột nào đang tồn tại hôm nay, nên một cột mới sẽ thay đổi thứ ứng dụng nhận được. Và không có `ORDER BY`, cả SQLite lẫn PostgreSQL đều không hứa thứ tự nào: các hàng thường trả về theo thứ tự key trên bảng nhỏ và theo thứ tự khác sau khi một index hoặc một bảng lớn hơn làm thay đổi plan. Nếu hai hàng có thể bằng nhau ở cột sắp xếp - hai khóa học cùng tiêu đề - hãy thêm một cột thứ hai để thứ tự được xác định hoàn toàn."),

        h3("UPDATE và DELETE: mệnh đề WHERE là phạm vi ảnh hưởng"),
        code("sql", `
UPDATE enrollments SET status = 'cancelled'
WHERE user_id = 1042 AND course_id = 7 AND status = 'active';

DELETE FROM lesson_progress
WHERE user_id = 1042 AND lesson_id = 703;`),
        p("`UPDATE` và `DELETE` thay đổi **mọi hàng mà mệnh đề WHERE khớp**. Không có mệnh đề WHERE nghĩa là mọi hàng của bảng, và SQLite không hỏi \"bạn có chắc không?\". Bốn thói quen giữ phạm vi ảnh hưởng ở mức một hàng:"),
        numbered([
            "**Xem trước.** Chạy `SELECT COUNT(*) FROM enrollments WHERE <the same condition>` và đọc con số trước khi thay đổi bất cứ thứ gì.",
            "**Gọi tên toàn bộ key.** Key của `enrollments` là `(user_id, course_id)`, nên một câu lệnh dành cho một lượt đăng ký học phải nêu cả hai cột. Nửa composite key sẽ khớp nhiều hàng.",
            "**Chặn theo trạng thái.** `AND status = 'active'` nghĩa là một khóa học đã hoàn thành không bao giờ bị hủy nhầm, và hủy hai lần thì lần thứ hai thay đổi 0 hàng thay vì giả vờ thành công.",
            "**Kiểm tra số đếm sau đó.** Nếu ý định là một hàng mà số đếm không phải 1, hãy rollback (transaction là bài 8).",
        ]),
        callout("info", "UPDATE ... LIMIT không phải là lưới an toàn",
            "SQLite chỉ chấp nhận LIMIT trên UPDATE và DELETE khi nó được biên dịch với SQLITE_ENABLE_UPDATE_DELETE_LIMIT, còn PostgreSQL hoàn toàn không hỗ trợ. Ngay cả ở nơi nó chạy được, LIMIT 1 chọn một hàng tùy ý trong một tập khớp quá rộng. Hãy sửa mệnh đề WHERE."),
        image("crud-where-blast-radius", {
            alt: "Sơ đồ so sánh hai câu lệnh hủy. Bên trái, màu đỏ, sự cố: WHERE user_id = 1042 khớp cả bốn lượt đăng ký học của người học, kể cả một khóa học đã hoàn thành, và công cụ log 4 rows updated. Bên phải, màu xanh lá, cách sửa: WHERE user_id = :user_id AND course_id = :course_id AND status = 'active' khớp đúng một hàng, và số đếm được kiểm tra trước khi commit. Một hàng phía dưới cho thấy trình tự an toàn: xem trước bằng SELECT, BEGIN, UPDATE, kiểm tra số đếm, rồi COMMIT hoặc ROLLBACK.",
            caption: "Mệnh đề WHERE quyết định bao nhiêu hàng thay đổi. Gọi tên toàn bộ key, chặn theo trạng thái, và kiểm tra số đếm trước khi commit.",
        }),

        h2("4. Tham số, không nối chuỗi"),
        p("Nối chuỗi gây thiệt hại nhiều hơn là chuyện thiếu khóa học. Giả sử ô khóa học chứa `7 OR 1=1`. Công cụ dựng ra:"),
        code("sql", `
UPDATE enrollments SET status = 'cancelled' WHERE user_id = 1042 AND course_id = 7 OR 1=1`),
        p("`AND` liên kết chặt hơn `OR`, nên câu này được đọc là `(user_id = 1042 AND course_id = 7) OR 1=1`, đúng với **mọi lượt đăng ký học của mọi người học**. Đó là SQL injection: input làm thay đổi cấu trúc của câu lệnh thay vì là một giá trị trong đó. Nó không cần kẻ tấn công; một giá trị được dán vào có dấu nháy hay một chữ `OR` lạc chỗ là đủ."),
        p("Cách sửa là giữ text SQL cố định và gửi các giá trị riêng, dưới dạng **tham số được bind**. Database phân tích câu lệnh trước, rồi điền vào mỗi placeholder một giá trị mà mãi mãi chỉ có thể là giá trị:"),
        code("python", `
CANCEL = """
UPDATE enrollments
SET status = 'cancelled'
WHERE user_id = :user_id AND course_id = :course_id AND status = 'active'
"""

def cancel_enrollment(db, user_id, course_id):
    cur = db.execute(CANCEL, {"user_id": user_id, "course_id": course_id})
    if cur.rowcount != 1:
        db.rollback()
        raise ValueError(f"expected 1 active enrollment, matched {cur.rowcount}")
    db.commit()`, "admin/enrollments.py (after)"),
        p("Giờ `\"7 OR 1=1\"` được so sánh với `course_id` như một chuỗi và không khớp gì cả. Và vì câu lệnh luôn nêu `:course_id`, một giá trị bị thiếu là một lỗi (`sqlite3.ProgrammingError`) chứ không phải một mệnh đề WHERE lặng lẽ rộng ra."),
        bullets([
            "**Các kiểu placeholder.** SQLite chấp nhận `?`, `?NNN`, `:name`, `@name` và `$name`. Prepared statement của riêng PostgreSQL dùng `$1`, `$2`; các thư viện client thì khác nhau (psycopg dùng `%s` và `%(name)s`, node-postgres dùng `$1`). Ý tưởng ở đâu cũng giống nhau.",
            "**Điều tham số không làm được.** Chúng chỉ thay thế giá trị, không bao giờ thay tên bảng, tên cột hay từ khóa như `ASC`/`DESC`. Nếu người dùng chọn cột sắp xếp, hãy ánh xạ lựa chọn của họ sang một trong vài chuỗi SQL cố định (một allowlist); đừng bao giờ dán nó vào.",
            "**Escape bằng tay không phải là cách sửa.** Nhân đôi dấu nháy xử lý được trường hợp bạn đã nghĩ tới. Tham số xử lý cả những trường hợp bạn chưa nghĩ tới.",
        ]),

        h2("5. Soft delete hay hard delete"),
        p("Hủy là đặt `status = 'cancelled'` thay vì xóa hàng. Đó là **soft delete**: hàng vẫn ở lại, được đánh dấu là đã mất. **Hard delete** thì gỡ nó đi bằng `DELETE`. Không cách nào lúc nào cũng đúng."),
        bullets([
            "**Soft delete hợp khi lịch sử quan trọng.** Một lượt đăng ký học liên kết với tiến độ, chứng chỉ và hoàn tiền; bộ phận hỗ trợ cần thấy rằng Mai đã đăng ký học và vào lúc nào. Nó cũng giúp hoàn tác được: một lệnh UPDATE trở về `'active'`.",
            "**Hard delete hợp khi giữ hàng lại là sai hoặc vô giá trị.** Một người dùng yêu cầu bạn xóa dữ liệu cá nhân của họ, các hàng test do một script tạo ra, hoặc những hàng không báo cáo nào đọc tới.",
            "**Soft delete có giá phải trả ở mọi lần đọc.** Mỗi truy vấn mang nghĩa \"hiện tại\" phải thêm `status <> 'cancelled'`. Quên một lần và một báo cáo đếm cả những người học đã rời đi.",
            "**Soft delete và unique key tương tác với nhau.** Hàng đã hủy vẫn giữ key `(1042, 7)`. Nếu Mai đăng ký học lại, một lệnh `INSERT` thứ hai thất bại với `UNIQUE constraint failed`; ứng dụng phải cập nhật hàng hiện có (bài 9 trình bày việc này với upsert).",
            "**Hard delete gặp foreign key.** Với `PRAGMA foreign_keys = ON`, xóa một khóa học vẫn còn lượt đăng ký học sẽ thất bại với `FOREIGN KEY constraint failed` trừ khi key nói rõ điều gì nên xảy ra (bài 7).",
        ]),
        p("Thêm một bài học nữa từ sự cố: một cột `status` duy nhất chỉ giữ trạng thái mới nhất. Để sửa dữ liệu của Mai, team cần bản backup hằng đêm mới biết được Docker Basics từng là `completed`, không phải `active`. Nếu bạn dựa vào soft delete để hoàn tác, hãy giữ cả trạng thái trước đó - ví dụ một timestamp `cancelled_at` cộng với một bảng lịch sử."),

        h2("6. Cách sửa: ba truy vấn mà công cụ tin cậy được"),
        p("Công cụ quản trị cần ba truy vấn: liệt kê các khóa học của một người học, đăng ký học cho một người học, và hủy một lượt đăng ký học. Mỗi truy vấn nhận tham số có tên, và mỗi truy vấn chạm đúng những hàng nó cần chạm. Các yêu cầu và định dạng output nằm trong thử thách."),
        challenge("chal_coding_sdm_212"),

        h2("7. Kiểm chứng: đếm trước, kiểm tra sau"),
        p("Chạy hàm đã sửa một lần trên đường suôn sẻ chứng minh được rất ít. Hãy tái hiện các input của sự cố và kiểm tra bằng chứng:"),
        code("sql", `
-- 1. preview: how many rows will the statement touch?
SELECT COUNT(*) FROM enrollments
WHERE user_id = 1042 AND course_id = 7 AND status = 'active';     -- expect 1

-- 2. change and see exactly which rows changed
BEGIN;
UPDATE enrollments SET status = 'cancelled'
WHERE user_id = 1042 AND course_id = 7 AND status = 'active'
RETURNING user_id, course_id, status;                              -- one row: 1042 | 7 | cancelled
SELECT changes();                                                  -- 1
COMMIT;      -- or ROLLBACK if the count or the returned rows are not what you meant

-- 3. the same call again must change nothing
UPDATE enrollments SET status = 'cancelled'
WHERE user_id = 1042 AND course_id = 7 AND status = 'active';
SELECT changes();                                                  -- 0`, "sqlite3"),
        bullets([
            "**Thiếu khóa học:** gọi `cancel_enrollment(db, 1042, None)`. Kỳ vọng một lỗi và 0 hàng thay đổi, không phải 4.",
            "**Input injection:** gọi nó với `course_id = \"7 OR 1=1\"`. Kỳ vọng 0 hàng thay đổi và mọi lượt đăng ký học khác không bị đụng tới.",
            "**Khóa học đã hoàn thành:** hủy `(1042, 12)`. Kỳ vọng 0 hàng thay đổi và `status` vẫn là `completed`.",
            "**Log:** công cụ giờ từ chối commit bất cứ thứ gì khác 1 hàng, nên một dòng `rows updated: 4` không thể xuất hiện nữa.",
        ]),
        p("Giờ hãy kiểm tra cách bạn đọc thêm hai bằng chứng nữa từ công cụ quản trị:"),
        challenge("chal_quiz_sdm_211"),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Mệnh đề WHERE dựng bằng các câu lệnh if.** Mỗi mảnh không bắt buộc là một cách để điều kiện rộng ra. Phát hiện nó bằng cách tìm trong code những câu SQL dựng bằng `+` hoặc f-string; thay nó bằng các câu lệnh cố định và tham số.",
            "**Nửa composite key.** `WHERE user_id = :user_id` trên một bảng có key là `(user_id, course_id)` khớp nhiều hàng. Phát hiện nó bằng cách so sánh các cột trong WHERE với primary key (khóa chính).",
            "**Dấu nháy kép quanh chuỗi.** SQLite chấp nhận `status = \"cancelled\"` như một chuỗi khi không có cột nào mang tên đó; PostgreSQL từ chối nó với `column \"cancelled\" does not exist`. Hãy dùng nháy đơn cho giá trị, nháy kép chỉ cho định danh.",
            "**Bỏ danh sách cột.** `INSERT INTO enrollments VALUES (...)` và `SELECT *` đều phụ thuộc vào các cột hiện tại và thứ tự của chúng. Hãy phát hiện chúng khi review; chúng vỡ ở lần thay đổi schema đầu tiên.",
            "**Dựa vào thứ tự hàng mà không có ORDER BY.** Kết quả trông như đã sắp xếp trong một bài kiểm thử có thể đổi thứ tự trên production. Mọi danh sách người dùng nhìn thấy đều cần một ORDER BY tường minh, không có giá trị bằng nhau.",
            "**Hàng đã soft delete trong báo cáo.** Sau khi đưa vào một cột `status` hoặc `deleted_at`, hãy tìm trong mọi chỗ đọc bảng xem có thiếu bộ lọc không, hoặc đọc qua một view đã áp dụng bộ lọc.",
        ]),

        h2("9. Checklist"),
        bullets([
            "Mọi lệnh INSERT gọi tên các cột; các id được sinh ra được lấy lại bằng RETURNING hoặc `last_insert_rowid()`.",
            "Mọi lệnh SELECT gọi tên các cột và có một ORDER BY không thể có giá trị bằng nhau.",
            "Mọi lệnh UPDATE và DELETE dành cho một hàng nêu toàn bộ key và trạng thái mà hàng phải đang có.",
            "Text SQL cố định; mọi giá trị là tham số được bind, và định danh lấy từ một allowlist.",
            "Số hàng bị ảnh hưởng được kiểm tra trước khi commit, và một số đếm sai sẽ rollback.",
            "Soft delete là một quyết định: các lần đọc lọc bỏ hàng đã xóa, unique key và việc kích hoạt lại được xử lý, và trạng thái trước đó khôi phục được.",
        ]),
        callout("info", "Tự luyện tập (không chấm điểm)",
            "Lấy một đường ghi từ một dự án của bạn (một form cập nhật hoặc xóa hàng). Ghi ra chính xác mệnh đề WHERE mà nó tạo ra với input bình thường, với một ô không bắt buộc bị để trống và với một giá trị chứa dấu nháy. Sau đó viết lại nó với tham số được bind và một phép kiểm tra số hàng, và viết một ghi chú ngắn về việc bảng đó nên dùng soft delete hay hard delete, và vì sao."),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu SQLite: các câu lệnh INSERT, UPDATE và DELETE, mệnh đề RETURNING (thêm vào từ 3.35.0), hàm changes(), và \"Quirks of SQLite\" (chuỗi ký tự trong nháy kép).",
            "Tài liệu Python, module sqlite3: cách dùng placeholder để bind giá trị trong truy vấn SQL.",
            "Tài liệu PostgreSQL, chương 6 \"Data Manipulation\", mục 6.4 \"Returning Data from Modified Rows\".",
            "OWASP SQL Injection Prevention Cheat Sheet: prepared statement với truy vấn tham số hóa.",
        ]),
    ],
});
