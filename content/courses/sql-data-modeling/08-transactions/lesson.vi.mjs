// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Transaction: tất cả hoặc không gì cả",
    description:
        "Một lượt đăng ký học được lưu mà không có hàng event của nó: người học đã ở trong khóa học nhưng không bao giờ nhận được email chào mừng. Bạn sẽ học một transaction hứa điều gì (ACID bằng lời lẽ đơn giản), vì sao autocommit đã ghi một nửa lượt đăng ký học, BEGIN, COMMIT và ROLLBACK hành xử ra sao trong SQLite và PostgreSQL, vì sao transaction phải ngắn, và sơ lược về cách lock và tính cô lập hoạt động.",

    scenario: {
        role: "Lập trình viên backend junior, team nền tảng CodeDev",
        problem:
            "Ứng dụng iOS ra mắt hôm thứ Ba. Tới thứ Năm, bộ phận hỗ trợ có ba ticket từ người học dùng iOS: khóa học hiện trong Góc học tập của tôi, nhưng email chào mừng không bao giờ tới và phần analytics của khóa học không đếm họ. Handler đăng ký học ghi hai hàng - lượt đăng ký học và một event 'enrolled' mà job gửi email đọc - và log cho thấy một IntegrityError ở lệnh insert thứ hai với mọi request từ iOS.",
    },

    content: [
        h2("1. Sự cố: đã đăng ký học, nhưng không ai được báo"),
        p("Đăng ký học cho một người học trên CodeDev ghi hai hàng. Hàng đầu tiên vào `enrollments`; đó là thứ Góc học tập của tôi và trang tiến độ đọc. Hàng thứ hai vào `enrollment_events`; job gửi email chào mừng và nguồn cấp dữ liệu analytics chỉ đọc bảng đó. Hai hàng là một dữ kiện nghiệp vụ: \"người học 2 đã đăng ký học khóa học 10 từ web\". Một nửa dữ kiện đó là một bug."),
        p("Hôm thứ Năm, bộ phận hỗ trợ chuyển tiếp ba ticket từ người học dùng iOS. Ai cũng thấy khóa học trong Góc học tập của tôi, không ai nhận được email chào mừng. Trước khi đoán, hãy hỏi database xem có bao nhiêu lượt đăng ký học không có event `enrolled`:"),
        code("sql", `
SELECT e.user_id, e.course_id, e.enrolled_at
FROM enrollments e
LEFT JOIN enrollment_events ev
       ON ev.user_id = e.user_id
      AND ev.course_id = e.course_id
      AND ev.event_type = 'enrolled'
WHERE ev.event_id IS NULL
ORDER BY e.enrolled_at;`, "enrollments without their event (an anti-join, lesson 5)"),
        code("text", `
user_id | course_id | enrolled_at
--------+-----------+--------------------
   2    |    10     | 2026-10-20 09:01:30
   7    |    12     | 2026-10-20 14:22:05
  11    |    10     | 2026-10-21 08:47:51`, "result"),
        p("Mọi hàng đều từ thứ Ba trở đi, và log lỗi của handler có một dòng cho mỗi hàng:"),
        code("text", `
2026-10-20 09:01:30 ERROR POST /enrollments user_id=2 course_id=10 client=ios/1.0.0
sqlite3.IntegrityError: CHECK constraint failed: source IN ('web', 'android', 'admin')`, "handler log"),
        p("Có hai thứ đã sai. `CHECK` trên `source` của bảng chưa bao giờ được cập nhật cho ứng dụng iOS mới, nên lệnh insert event thất bại. Đó là một thay đổi schema, và bài 10 cho thấy cách làm nó an toàn. Nhưng vấn đề thứ hai mới là nội dung của bài này: **request thất bại, vậy mà một nửa của nó vẫn được lưu.** Một request thất bại phải để database y nguyên như trước."),

        h2("2. Tái hiện"),
        p("Đây là handler, rút gọn còn phần ghi dữ liệu. Nó mở kết nối ở chế độ autocommit và chạy hai lệnh insert nối tiếp nhau:"),
        code("python", `
import sqlite3

db = sqlite3.connect("codedev.db", isolation_level=None)   # autocommit: no implicit transactions
db.execute("PRAGMA foreign_keys = ON")

def enroll(user_id, course_id, source, now):
    db.execute(
        "INSERT INTO enrollments (user_id, course_id, enrolled_at, status) VALUES (?, ?, ?, 'active')",
        (user_id, course_id, now))
    db.execute(
        "INSERT INTO enrollment_events (user_id, course_id, event_type, source, created_at) "
        "VALUES (?, ?, 'enrolled', ?, ?)",
        (user_id, course_id, source, now))

enroll(2, 10, "ios", "2026-10-20 09:01:30")   # raises sqlite3.IntegrityError on the second insert`, "enroll.py (before the fix)"),
        p("Sau exception, `SELECT * FROM enrollments WHERE user_id = 2` trả về một hàng và `enrollment_events` không có gì cho người học đó. Bạn đã tái hiện sự cố trên máy của mình, và điều đó cũng cho bạn một bài kiểm thử: bản sửa hoàn tất khi script này không để lại hàng nào."),

        h2("3. Một transaction hứa điều gì: ACID bằng lời lẽ đơn giản"),
        p("Một **transaction** là một nhóm câu lệnh mà database coi như một đơn vị. Bốn lời hứa thường được liệt kê là ACID. Mỗi lời hứa dễ nhớ hơn khi đi kèm điều nó **không** có nghĩa:"),
        bullets([
            "**Atomicity (tính nguyên tử): tất cả hoặc không gì cả.** Hoặc mọi thay đổi trong transaction được lưu, hoặc không thay đổi nào được lưu. Nó không có nghĩa là transaction không thể thất bại; nó có nghĩa là một thất bại không để lại kết quả dở dang.",
            "**Consistency (tính nhất quán): các quy tắc đúng sau mỗi commit.** Những ràng buộc như `NOT NULL`, `UNIQUE`, `CHECK` và khóa ngoại (bài 7) đúng với dữ liệu đã commit. Database chỉ biết những quy tắc bạn đã khai báo: một quy tắc chỉ sống trong code ứng dụng thì không được bảo vệ.",
            "**Isolation (tính cô lập): người khác không thấy phần việc làm dở của bạn.** Một kết nối khác chỉ thấy các thay đổi của bạn sau khi bạn commit. Các transaction đồng thời ảnh hưởng tới nhau nhiều đến đâu tùy vào mức cô lập (mục 7).",
            "**Durability (tính bền vững): đã commit nghĩa là đã lưu.** Một khi `COMMIT` trả về, thay đổi sống sót qua một lần crash hoặc mất điện (với cài đặt mặc định). Trước khi `COMMIT` trả về, không có gì được hứa.",
        ]),
        image("autocommit-vs-transaction", {
            alt: "Sơ đồ so sánh hai cách chạy hai lệnh insert của việc đăng ký học. Bên trái, màu đỏ, autocommit: lệnh insert lượt đăng ký học tự commit, lệnh insert event với source ios thất bại ở ràng buộc CHECK, và lượt đăng ký học ở lại mà không có event của nó. Bên phải, màu xanh lá, một transaction: BEGIN, lệnh insert lượt đăng ký học, lệnh insert event thất bại, ROLLBACK, và không gì được giữ lại; khi thành công, COMMIT lưu cả hai hàng cùng nhau. Một hàng phía dưới giải thích tính nguyên tử, tính nhất quán, tính cô lập và tính bền vững, mỗi thứ trong một dòng.",
            caption: "Autocommit lưu từng câu lệnh ngay khi nó chạy. Một transaction lưu cả request hoặc không lưu gì.",
        }),

        h2("4. Autocommit: chế độ bạn đang dùng mà không biết"),
        p("SQLite không bao giờ đọc hay ghi bên ngoài một transaction. Nếu bạn không bắt đầu một transaction, mỗi câu lệnh có transaction tự động của riêng nó, và transaction này commit ngay khi câu lệnh chạy xong. Đó là **autocommit**, và đó là lý do lệnh insert đầu tiên đã được lưu khi lệnh thứ hai thất bại. PostgreSQL hành xử y hệt: một câu lệnh được gửi bên ngoài `BEGIN` sẽ tự commit."),
        p("Điều bất ngờ thường nằm ở driver, không phải database. Driver quyết định khi nào gửi `BEGIN` thay bạn:"),
        bullets([
            "**`sqlite3` của Python, cài đặt mặc định**: driver lặng lẽ gửi `BEGIN` trước lệnh `INSERT`, `UPDATE`, `DELETE` hoặc `REPLACE` đầu tiên, và không gì được lưu cho tới khi bạn gọi `commit()`. Quên `commit()` thì các thay đổi biến mất khi kết nối đóng.",
            "**`sqlite3` của Python với `isolation_level=None`**: driver không bao giờ gửi `BEGIN` hay `COMMIT`. Mỗi câu lệnh tự commit trừ khi bạn tự viết `BEGIN`. Đây là chế độ của handler ở trên và của runner trong thử thách. (Python 3.12 thêm thuộc tính `autocommit` điều khiển cùng thứ đó với một cái tên rõ ràng hơn.)",
            "**psycopg (PostgreSQL, Python)**: mặc định câu lệnh đầu tiên trên một kết nối mở một transaction, và bạn phải gọi `commit()`. Ngược lại, shell `psql` mặc định ở chế độ autocommit.",
        ]),
        callout("tip", "Kiểm tra, đừng giả định",
            "Trong Python, `db.in_transaction` cho bạn biết ngay lúc này có transaction nào đang mở không. Hãy in nó ra một lần sau mỗi câu lệnh của một handler, và bạn sẽ biết chính xác code của mình chạy ở chế độ nào."),

        h2("5. BEGIN, COMMIT và ROLLBACK"),
        p("Cách sửa là biến các lần ghi của một request thành một đơn vị. `BEGIN` mở một transaction, `COMMIT` lưu mọi thứ kể từ `BEGIN` trong một bước, và `ROLLBACK` vứt bỏ tất cả. Hoàn thành một khóa học có cùng hình dạng với đăng ký học - một thay đổi trên `enrollments`, một hàng event:"),
        code("sql", `
BEGIN;
UPDATE enrollments
SET status = 'completed'
WHERE user_id = 2 AND course_id = 10 AND status = 'active';
INSERT INTO enrollment_events (user_id, course_id, event_type, source, created_at)
VALUES (2, 10, 'completed', 'web', '2026-11-02 18:40:00');
COMMIT;      -- or ROLLBACK; to throw both changes away`, "completing a course in one transaction"),
        p("Thứ tự vẫn quan trọng bên trong một transaction. `enrollment_events` có một khóa ngoại tới `enrollments`, và SQLite kiểm tra nó khi hàng event được insert, nên một lượt đăng ký học phải tồn tại trước khi event đầu tiên của nó được ghi. Transaction không tắt các ràng buộc; nó chỉ quyết định khi nào kết quả trở nên nhìn thấy được và vĩnh viễn."),

        h3("Một câu lệnh thất bại không kết thúc transaction"),
        p("Đây là chi tiết khiến phần lớn mọi người mắc bẫy. Khi một câu lệnh bên trong transaction vi phạm một ràng buộc, SQLite **chỉ hoàn tác câu lệnh đó**. Transaction vẫn mở, và các hàng do những câu lệnh trước ghi vẫn nằm trong nó:"),
        code("python", `
db.execute("BEGIN")
db.execute("INSERT INTO enrollments ... VALUES (2, 10, ..., 'active')")      # ok
db.execute("INSERT INTO enrollment_events ... VALUES (2, 10, ..., 'ios', ...)")
# sqlite3.IntegrityError: CHECK constraint failed ...
db.in_transaction        # True - the enrollment row is still pending
db.execute("COMMIT")     # would save the half-written enrollment after all`, "what happens after the error"),
        p("Vì vậy phần xử lý lỗi phải tự kết thúc transaction, bằng `ROLLBACK`. PostgreSQL chặt hơn: sau bất kỳ lỗi nào, transaction bị đánh dấu là aborted, mọi câu lệnh tiếp theo thất bại với \"current transaction is aborted, commands ignored until end of transaction block\", và một `COMMIT` bị biến thành rollback. Hành vi khác nhau, cùng một quy tắc cho code của bạn: **khi có lỗi, hãy rollback một cách tường minh.**"),
        code("python", `
def enroll(user_id, course_id, source, now):
    db.execute("BEGIN")
    try:
        db.execute(INSERT_ENROLLMENT, (user_id, course_id, now))
        db.execute(INSERT_EVENT, (user_id, course_id, source, now))
        db.execute("COMMIT")
    except sqlite3.Error:
        if db.in_transaction:
            db.execute("ROLLBACK")
        raise                       # the caller still learns that the request failed`, "enroll.py (after the fix)"),
        p("Hãy để ý bản sửa làm gì và không làm gì. Một request từ iOS vẫn thất bại, vì `ios` vẫn chưa phải một source được phép. Nhưng giờ nó thất bại **một cách sạch sẽ**: không hàng nào bị bỏ lại, ứng dụng có thể hiện một lỗi, và cùng request đó có thể được gửi lại một khi schema cho phép `ios`. Tính nguyên tử biến một bug dữ liệu thầm lặng thành một lỗi nhìn thấy được và thử lại được."),
        p("Đến lượt bạn. Runner trong thử thách đóng vai phần xử lý lỗi: nó dừng một request ở câu lệnh thất bại đầu tiên và rollback nếu một transaction vẫn đang mở. Bạn chỉ viết danh sách các câu lệnh."),
        challenge("chal_coding_sdm_322"),

        h2("6. Giữ transaction ngắn, và không bao giờ chờ mạng bên trong nó"),
        p("Một transaction có ghi dữ liệu sẽ giữ lock cho tới khi nó kết thúc. Nó mở càng lâu, các request khác chờ nó càng lâu. Hai thói quen giữ cho transaction vô hại:"),
        bullets([
            "**Làm phần việc chậm trước `BEGIN` hoặc sau `COMMIT`.** Validate input, nạp những gì bạn cần, tính kết quả trước; chỉ mở transaction cho các lần ghi.",
            "**Không gọi mạng bên trong một transaction.** Một lời gọi HTTP tới dịch vụ email, nhà cung cấp thanh toán hay một API khác có thể mất vài giây, hoặc timeout sau ba mươi giây. Transaction giữ lock suốt thời gian đó, và nếu lời gọi thành công nhưng sau đó transaction rollback, email đã được gửi cho một lượt đăng ký học không tồn tại.",
        ]),
        code("python", `
# Bad: the write lock is held while the email service answers
db.execute("BEGIN")
db.execute(INSERT_ENROLLMENT, ...)
send_welcome_email(user_id, course_id)   # HTTP call, 200 ms on a good day, 30 s on a bad one
db.execute(INSERT_EVENT, ...)
db.execute("COMMIT")

# Good: write both rows quickly; the email job reads enrollment_events after the commit
db.execute("BEGIN")
db.execute(INSERT_ENROLLMENT, ...)
db.execute(INSERT_EVENT, ...)
db.execute("COMMIT")`),
        p("Đây chính là lý do ngay từ đầu CodeDev có bảng `enrollment_events`. Handler ghi nhận **rằng** phải gửi một email, bên trong cùng transaction với lượt đăng ký học. Một job riêng gửi nó sau và có thể thử lại nếu dịch vụ email bị sập. Hàng event và lượt đăng ký học được lưu cùng nhau hoặc không lưu gì, nên job gửi email không bao giờ thấy một event cho một lượt đăng ký học đã bị rollback."),

        h2("7. Sơ lược về concurrency: SQLite dùng lock, PostgreSQL dùng MVCC"),
        p("Tính cô lập là chỗ hai engine khác nhau nhiều nhất. Bạn chưa cần các chi tiết, nhưng cần bức tranh tổng thể, vì bài 9 nói về hai request chạy cùng lúc."),
        h3("SQLite: mỗi lúc một writer"),
        bullets([
            "Cả file database có **mỗi lúc một writer**. Một transaction đã ghi thứ gì đó giữ write lock cho tới khi nó commit hoặc rollback.",
            "Một `BEGIN` thường (`DEFERRED`) lấy write lock ở lần ghi đầu tiên. `BEGIN IMMEDIATE` lấy nó ngay lập tức, nên một transaction sắp ghi không thể bị một writer khác làm bất ngờ giữa chừng.",
            "Writer thứ hai chờ tối đa bằng **busy timeout** của nó (`sqlite3.connect` của Python mặc định chờ 5 giây), rồi thất bại với `database is locked`.",
            "Ở **chế độ WAL** (`PRAGMA journal_mode = WAL`), các reader tiếp tục đọc dữ liệu đã commit gần nhất trong khi một lần ghi đang diễn ra. Nó vẫn chỉ cho phép một writer.",
        ]),
        h3("PostgreSQL: nhiều phiên bản của một hàng"),
        bullets([
            "PostgreSQL dùng **MVCC** (multiversion concurrency control): một transaction đọc một snapshot, nên đọc không bao giờ chờ ghi và ghi không bao giờ chờ đọc.",
            "Hai transaction có thể ghi các hàng **khác nhau** cùng lúc. Nếu chúng ghi **cùng** một hàng, transaction thứ hai chờ cho tới khi transaction thứ nhất commit hoặc rollback.",
        ]),
        h3("Tên các mức cô lập"),
        code("text", `
Level              What a transaction sees                          Notes
READ UNCOMMITTED   in theory, other transactions' uncommitted data  PostgreSQL treats it as READ COMMITTED
READ COMMITTED     data committed before each statement started     PostgreSQL default
REPEATABLE READ    one snapshot for the whole transaction
SERIALIZABLE       the same result as running one after another     PostgreSQL may abort one with a
                                                                    serialization failure: retry it
SQLite             serializable between connections                 writes are serialized by the lock`, "the four standard levels, at a glance"),
        p("Mặc định trong PostgreSQL, READ COMMITTED, là đủ cho phần lớn handler, nhưng nó không ngăn hai transaction cùng đọc thấy \"chưa có hàng nào\" rồi cùng insert. Bài 9 cho thấy race đó trên bảng enrollments, và vì sao một ràng buộc sửa được nó trong khi chỉ riêng một mức cô lập thì không."),

        h2("8. Kiểm chứng bản sửa"),
        p("Một bản sửa về transaction được kiểm chứng bằng cách ép cho thất bại xảy ra, không phải bằng cách đăng ký học thành công cho một người học. Đường suôn sẻ vốn cũng ghi cả hai hàng từ trước khi sửa."),
        numbered([
            "**Ép lệnh insert thứ hai thất bại.** Gọi handler với `source = 'ios'` (hoặc bất kỳ giá trị nào ngoài `CHECK`). Kỳ vọng lỗi tới được bên gọi và `SELECT count(*) FROM enrollments WHERE user_id = 2 AND course_id = 10` trả về 0.",
            "**Kiểm tra kết nối sạch.** Sau lời gọi thất bại, `db.in_transaction` phải là `False`; request tiếp theo phải thành công thay vì thất bại với \"cannot start a transaction within a transaction\".",
            "**Thử lại cùng request với một source hợp lệ.** Nó phải thành công: một lần thử thất bại mà không để lại gì thì luôn thử lại được.",
            "**Theo dõi anti-join ở mục 1.** Chạy nó hằng ngày: sau bản sửa, không được có hàng mới nào xuất hiện. Ba hàng đang có cần một quyết định (insert các event còn thiếu của chúng để email được gửi đi, sau khi schema cho phép `ios`).",
        ]),
        p("Giờ hãy kiểm tra mức hiểu của bạn trên sự cố:"),
        challenge("chal_quiz_sdm_321"),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Tin vào mặc định của driver.** Driver này mở transaction cho bạn, driver kia commit từng câu lệnh. Phát hiện nó: in `in_transaction`, hoặc đọc tài liệu của driver về điều khiển transaction.",
            "**Bắt lỗi rồi vẫn commit.** Trong SQLite, transaction sống sót qua một câu lệnh thất bại; một `COMMIT` trong khối `finally` lưu nửa đã chạy được. Chỉ commit trên đường thành công.",
            "**Che lỗi bằng `INSERT OR IGNORE`.** Nó khiến lệnh insert event bỏ qua hàng xấu mà không có lỗi, nên lượt đăng ký học commit mà không có event của nó: cùng bug đó, thậm chí không có một dòng log.",
            "**`BEGIN` mà không có `COMMIT`.** Một transaction không bao giờ được commit sẽ bị rollback khi kết nối đóng hoặc quay về pool. Mọi lối ra khỏi handler phải kết thúc transaction.",
            "**Transaction dài.** Một lời gọi mạng, một vòng lặp lớn hay một lần chờ người dùng nhập bên trong transaction sẽ giữ lock; trong SQLite nó chặn mọi writer khác. Phát hiện nó bằng số đo thời gian trong log hoặc lỗi `database is locked`.",
        ]),

        h2("10. Checklist"),
        bullets([
            "Mọi request ghi nhiều hơn một hàng đều chạy các lần ghi của nó giữa `BEGIN` và `COMMIT`.",
            "Đường lỗi rollback một cách tường minh và raise lại; không gì commit sau một lỗi.",
            "Bạn biết driver của mình có ở chế độ autocommit hay không, và code không phụ thuộc vào một phỏng đoán.",
            "Không có lời gọi mạng, sleep hay tương tác người dùng giữa `BEGIN` và `COMMIT`; side effect đi qua một bảng được đọc sau commit.",
            "Các câu lệnh bên trong transaction được sắp thứ tự sao cho khóa ngoại được thỏa mãn khi từng hàng được ghi.",
            "Bản sửa được kiểm chứng bằng cách ép câu lệnh thứ hai thất bại, rồi thử lại cùng request.",
        ]),
        callout("info", "Tự luyện tập (không chấm điểm)",
            "Mở hai terminal với shell sqlite3 trên cùng một file database. Ở terminal thứ nhất, chạy BEGIN và một lệnh INSERT, và đừng commit. Ở terminal thứ hai, thử một lệnh INSERT và một lệnh SELECT, có và không có PRAGMA journal_mode = WAL, và ghi lại lệnh nào phải chờ. Sau đó lặp lại với hai session psql trên một PostgreSQL cục bộ và so sánh. Ghi lại mỗi engine cho bạn làm gì trong khi transaction thứ nhất đang mở."),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu SQLite: \"Transaction\" (BEGIN, COMMIT, ROLLBACK, DEFERRED và IMMEDIATE), \"The ON CONFLICT Clause\" (ABORT hoàn tác những gì) và \"Write-Ahead Logging\".",
            "Tài liệu PostgreSQL: Tutorial, mục 3.4 \"Transactions\", và chương 13 \"Concurrency Control\" (MVCC và transaction isolation).",
            "Tài liệu Python: module `sqlite3`, \"Transaction control\" (isolation_level, autocommit, in_transaction).",
        ]),
    ],
});
