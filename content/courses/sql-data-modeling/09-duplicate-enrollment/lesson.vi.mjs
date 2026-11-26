// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Chặn đăng ký học trùng lặp: race condition & ràng buộc unique",
    description:
        "Một người học chạm hai lần vào Đăng ký học và thành ra đăng ký học hai lần, và báo cáo tiến độ đếm họ hai lần. Bạn sẽ đi qua một bộ bằng chứng - một log API, code check-then-insert của handler và các hàng trùng lặp - để thấy vì sao các phép kiểm tra ở ứng dụng không thể chặn một race, rồi sửa nó ở nơi sửa được: một ràng buộc unique và INSERT ... ON CONFLICT, được kiểm chứng bằng một bài kiểm thử đan xen hai request.",

    scenario: {
        role: "Lập trình viên backend junior, team nền tảng CodeDev",
        problem:
            "Team phụ trách khóa học báo rằng SQL & Data Modeling có 129 người học đã đăng ký học, nhưng danh sách người học chỉ có 128 cái tên khác nhau: người học 1042 xuất hiện hai lần. Handler vốn đã kiểm tra xem có lượt đăng ký học nào tồn tại chưa trước khi insert, một đồng đội muốn sửa phép kiểm tra, và một người khác muốn vô hiệu hóa nút Đăng ký học trong ứng dụng Android. Chưa ai xếp log API ra để đối chiếu.",
    },

    content: [
        h2("1. Sự cố: một người học, hai lượt đăng ký học"),
        p("Sáng thứ Tư, người học 1042 chạm vào **Đăng ký học** ở khóa học 7 trong ứng dụng Android. Ứng dụng không vô hiệu hóa nút trong khi request đang bay (in flight), cú chạm được ghi nhận hai lần, và hai request `POST /enrollments` rời điện thoại cách nhau 12 ms. Cả hai nhận `201 Created`. Với người học, không có gì trông sai cả."),
        p("Hai ngày sau, team phụ trách khóa học hỏi vì sao dashboard ghi 129 người học trong khi danh sách người học có 128 người khác nhau. Handler có một phép kiểm tra cho đúng trường hợp này - nó tìm một lượt đăng ký học đã tồn tại trước khi insert - nên phản ứng đầu tiên trong team là \"chắc phép kiểm tra bị hỏng\". Trước khi ai đó sửa code, hãy thu thập bằng chứng."),

        h2("2. Bộ bằng chứng"),
        p("Đọc hết một lượt, từ trên xuống dưới, chưa vội rút ra kết luận. API chạy nhiều worker, mỗi worker có kết nối database riêng; hai request được xử lý bởi hai worker khác nhau."),
        code("text", `
2026-10-21 08:15:03.412 req=a71f POST /enrollments user_id=1042 course_id=7 client=android/3.4.0
2026-10-21 08:15:03.424 req=b902 POST /enrollments user_id=1042 course_id=7 client=android/3.4.0
2026-10-21 08:15:03.431 req=a71f check existing=0
2026-10-21 08:15:03.433 req=b902 check existing=0
2026-10-21 08:15:03.436 req=a71f insert enrollment_id=5531
2026-10-21 08:15:03.438 req=b902 insert enrollment_id=5532
2026-10-21 08:15:03.440 req=a71f 201 Created
2026-10-21 08:15:03.441 req=b902 201 Created`, "API log, filtered on user_id=1042"),
        code("python", `
def enroll(db, user_id, course_id, now):
    existing = db.execute(
        "SELECT count(*) FROM enrollments "
        "WHERE user_id = ? AND course_id = ? AND status <> 'cancelled'",
        (user_id, course_id)).fetchone()[0]
    log.info("check existing=%d", existing)
    if existing > 0:
        return 200, {"status": "already_enrolled"}
    cur = db.execute(
        "INSERT INTO enrollments (user_id, course_id, enrolled_at, status) VALUES (?, ?, ?, 'active')",
        (user_id, course_id, now))
    log.info("insert enrollment_id=%d", cur.lastrowid)
    return 201, {"status": "enrolled"}`, "api/enrollments.py"),
        code("sql", `
CREATE TABLE enrollments (
    enrollment_id INTEGER PRIMARY KEY,
    user_id       INTEGER NOT NULL REFERENCES users (user_id),
    course_id     INTEGER NOT NULL REFERENCES courses (course_id),
    enrolled_at   TEXT    NOT NULL,
    status        TEXT    NOT NULL CHECK (status IN ('active', 'cancelled', 'completed'))
);`, "schema"),
        code("text", `
SELECT * FROM enrollments WHERE user_id = 1042 AND course_id = 7;

enrollment_id | user_id | course_id | enrolled_at             | status
--------------+---------+-----------+-------------------------+-------
         5531 |    1042 |         7 | 2026-10-21 08:15:03.436 | active
         5532 |    1042 |         7 | 2026-10-21 08:15:03.438 | active

SELECT COUNT(*) AS learners, COUNT(DISTINCT user_id) AS distinct_learners
FROM enrollments WHERE course_id = 7 AND status IN ('active', 'completed');

learners | distinct_learners
---------+------------------
     129 |               128`, "the rows and the report"),
        p("Báo cáo tiến độ dùng `COUNT(*)` trên enrollments, nên mỗi hàng trùng lặp là thêm một \"người học\". Khi join với `lesson_progress`, các bài học đã hoàn thành của người học 1042 cũng bị đếm hai lần, mỗi hàng enrollment một lần (fan-out ở bài 5)."),

        h2("3. Các giả thuyết, và điều gì phân định từng cái"),
        p("Hãy viết ra các nguyên nhân có thể trước khi đối chiếu chúng với bằng chứng. Mỗi cái cần một mẩu bằng chứng sẽ xác nhận nó và một mẩu sẽ loại trừ nó:"),
        code("text", `
Hypothesis                                   Confirmed by                         Ruled out by
H1 The check's WHERE clause is wrong         a check that ran after an insert     every check ran before any
                                             of the same pair and still saw 0     insert of that pair
H2 The client sent the request twice         two request ids from one device      one request id
H3 Check and insert race with each other     both checks before both inserts,     a check that saw the row
   and nothing in the table stops it         no unique rule on the pair
H4 The driver re-sent one INSERT             two inserts under one request id     one insert per request id`),
        p("Giờ đối chiếu với log. **H1 bị loại trừ**: các phép kiểm tra chạy lúc .431 và .433, lệnh insert đầu tiên lúc .436. Tại thời điểm mỗi phép kiểm tra chạy, không có hàng nào để tìm, nên `existing=0` là câu trả lời đúng cả hai lần. **H4 bị loại trừ**: mỗi request id có đúng một lệnh insert. **H2 được xác nhận**, nhưng nó là tác nhân kích hoạt, không phải nguyên nhân: client gửi request trùng lặp suốt. **H3 là nguyên nhân gốc**: hai request đan xen nhau giữa phép kiểm tra và lệnh insert của chúng, và bảng không có quy tắc nào nói rằng một cặp chỉ được xuất hiện một lần."),

        h2("4. Vì sao ứng dụng không thể chặn race này"),
        p("Handler làm hai việc tách biệt: nó **đọc** (đã có hàng nào chưa?) rồi nó **ghi** (insert một hàng). Pattern này gọi là check-then-act, và giữa hai bước có một khoảng hở. Bất kỳ request nào khác tới cùng phép kiểm tra đó bên trong khoảng hở sẽ nhận cùng câu trả lời, và cả hai đi tiếp tới bước ghi. Sơ đồ đặt hai request trong log lên một dòng thời gian:"),
        image("check-then-insert-race", {
            alt: "Sơ đồ dòng thời gian của hai request đăng ký học cho người dùng 1042 và khóa học 7. Bên trái, màu đỏ, code hiện tại: request A kiểm tra và thấy 0, request B kiểm tra và thấy 0, A insert hàng 5531, B insert hàng 5532, và bảng kết thúc với hai hàng. Bên phải, màu xanh lá, với một ràng buộc unique trên user_id và course_id cùng INSERT ON CONFLICT: cả hai phép kiểm tra vẫn thấy 0, A insert một hàng, lệnh insert của B gặp conflict, thay đổi 0 hàng và trả lời already_enrolled, và bảng có một hàng. Một dòng phía dưới nói rằng phép kiểm tra là một đường nhanh và ràng buộc là sự bảo đảm.",
            caption: "Cả hai phép kiểm tra đều đúng tại lúc chúng chạy. Chỉ một quy tắc được kiểm tra tại thời điểm ghi mới thấy hàng của request kia.",
        }),
        p("Mỗi cách sửa nhanh mà team đề xuất đều để khoảng hở mở:"),
        bullets([
            "**Sửa SQL của phép kiểm tra.** Phép kiểm tra vốn đúng. Không mệnh đề `WHERE` nào tìm được một hàng chưa được insert.",
            "**Vô hiệu hóa nút trong ứng dụng Android.** Tốt cho client đó, nhưng cùng API ấy phục vụ ứng dụng web (hai tab), ứng dụng iOS, một HTTP client thử lại sau timeout, và script import của admin. Server không thể trông cậy vào việc mọi client đều cư xử đúng.",
            "**Kiểm tra lại sau một lần sleep ngắn.** Nó dời khoảng hở đi, không đóng khoảng hở lại. Hai request tới cùng một thời điểm đều qua cả hai phép kiểm tra, và mọi lượt đăng ký học đều chậm đi.",
            "**Bọc phép kiểm tra và lệnh insert trong một transaction.** Ở mức READ COMMITTED mặc định của PostgreSQL, phép kiểm tra của mỗi transaction chỉ thấy các hàng đã commit, nên cả hai vẫn không thấy hàng nào. SERIALIZABLE sẽ phát hiện xung đột và abort một transaction với một serialization failure, nhưng khi đó mọi bên gọi phải thử lại. Trong SQLite, `BEGIN IMMEDIATE` bao quanh phép kiểm tra và lệnh insert đúng là tuần tự hóa chúng, vì SQLite mỗi lúc chỉ có một writer - nhưng chỉ ở những đường code nhớ làm điều đó.",
        ]),
        p("Điểm chung của tất cả những cách này: quy tắc \"một lượt đăng ký học cho mỗi người học và khóa học\" sống trong code ứng dụng, và code ứng dụng chạy thành nhiều bản cùng lúc. Database là nơi duy nhất mà mọi lần ghi đều đi qua, và một **ràng buộc unique** được kiểm tra ở đó, tại thời điểm hàng được ghi, bất kể thời điểm nào và bất kể đường code nào đã ghi nó. Đó là lý do ràng buộc là sự bảo đảm, còn phép kiểm tra trong handler chỉ là một đường nhanh cho trường hợp phổ biến."),
        callout("info", "Chuyện gì xảy ra khi hai lệnh insert thực sự va chạm",
            "Trong PostgreSQL, nếu hai transaction insert cùng một key cùng lúc, transaction thứ hai chờ cho tới khi transaction thứ nhất commit hoặc rollback, rồi hoặc thất bại với một unique violation hoặc, với ON CONFLICT, đi vào nhánh conflict. Trong SQLite các lần ghi vốn đã được lock tuần tự hóa. Dù cách nào, đúng một hàng thắng."),

        h2("5. Cách sửa, trong ba bước"),
        h3("Bước 1: tìm và gỡ các hàng trùng lặp đang có"),
        p("Không thể tạo một unique index trong khi bảng vi phạm nó: `CREATE UNIQUE INDEX` thất bại với một lỗi ràng buộc. Hãy tìm các hàng trùng lặp trước, quyết định giữ hàng nào, rồi xóa các hàng còn lại:"),
        code("sql", `
-- which pairs are duplicated, and how often
SELECT user_id, course_id, COUNT(*) AS n
FROM enrollments
GROUP BY user_id, course_id
HAVING COUNT(*) > 1;

-- keep the first enrollment of each pair (smallest enrollment_id), delete the rest
DELETE FROM enrollments
WHERE enrollment_id NOT IN (
    SELECT MIN(enrollment_id) FROM enrollments GROUP BY user_id, course_id
);`, "clean-up, after a backup"),
        p("Giữ hàng cũ nhất là một lựa chọn, không phải một quy tắc. Nếu các hàng trùng lặp khác nhau (một active, một completed), hãy quyết định theo từng cặp, và trước tiên kiểm tra xem có bảng nào khác trỏ tới những hàng bạn sắp xóa không. Chạy phần dọn dẹp bên trong một transaction (bài 8), và chạy lại truy vấn `HAVING` trước khi commit: nó phải không trả về gì."),

        h3("Bước 2: biến quy tắc thành một phần của bảng"),
        code("sql", `
CREATE UNIQUE INDEX enrollments_user_course ON enrollments (user_id, course_id);`),
        p("Với một bảng mới, bạn sẽ viết `UNIQUE (user_id, course_id)` trong `CREATE TABLE`, hoặc lấy `(user_id, course_id)` làm khóa chính như ở bài 2. Index này tự nó cũng hữu ích: phép kiểm tra của handler và báo cáo tiến độ lọc theo đúng các cột này. Trên một bảng PostgreSQL lớn đang chạy, một `CREATE INDEX` đơn thuần chặn các lần ghi trong lúc nó dựng; bài 10 trình bày `CREATE UNIQUE INDEX CONCURRENTLY` và thứ tự của các bước này trên một hệ thống đang chạy."),

        h3("Bước 3: viết lệnh insert lường trước hàng trùng lặp"),
        p("Khi đã có ràng buộc, lệnh `INSERT` cũ sẽ gây ra một lỗi cho request thứ hai: dữ liệu an toàn, nhưng người học nhận một lỗi 500. Một lần đăng ký học trùng lặp là chuyện bình thường, nên lệnh insert phải xử lý nó. Cả SQLite (từ 3.24) lẫn PostgreSQL đều hỗ trợ cùng một mệnh đề:"),
        code("sql", `
INSERT INTO enrollments (user_id, course_id, enrolled_at, status)
VALUES (1042, 7, '2026-10-21 08:15:03.438', 'active')
ON CONFLICT (user_id, course_id) DO NOTHING;`),
        p("Conflict target `(user_id, course_id)` phải khớp với một unique index hoặc ràng buộc unique, nếu không câu lệnh sẽ bị từ chối. Sau đó handler đọc số hàng đã thay đổi - `cursor.rowcount` trong Python là 1 với một lượt đăng ký học mới và 0 với một hàng trùng lặp - và trả lời `enrolled` hoặc `already_enrolled`. Trong PostgreSQL bạn có thể thêm `RETURNING enrollment_id`: một hàng trùng lặp không trả về hàng nào. Lựa chọn còn lại là giữ lệnh `INSERT` thường và bắt unique violation (SQLSTATE `23505` trong PostgreSQL, `sqlite3.IntegrityError` trong Python); nó chạy được, nhưng trong PostgreSQL lỗi này cũng abort transaction bao quanh."),
        p("`DO NOTHING` không phải nhánh duy nhất. `ON CONFLICT ... DO UPDATE SET ...` thay đổi hàng đang có, `excluded` là tên của hàng bạn định insert, và một `WHERE` tùy chọn giới hạn những hàng đang có nào được phép thay đổi. Ví dụ, một lần đăng ký tài khoản chỉ cập nhật tên hiển thị của người dùng khi nó khác đi:"),
        code("sql", `
INSERT INTO users (user_id, email, name)
VALUES (1042, 'learner1042@example.com', 'Minh Tran')
ON CONFLICT (email) DO UPDATE
    SET name = excluded.name
    WHERE users.name <> excluded.name;`, "upsert with a condition (users.email is UNIQUE)"),
        p("Khi `WHERE` là false, không gì thay đổi và số hàng thay đổi là 0, y hệt `DO NOTHING`. Đến lượt bạn: thử thách có schema và lệnh insert mù của sự cố, cùng một runner phát lại các request theo đúng cách log cho thấy - mọi phép kiểm tra của một đợt trước, rồi tới các lệnh insert. Những lượt đăng ký học đã bị hủy phải được kích hoạt lại bởi một lần đăng ký học mới; những lượt active và completed phải giữ nguyên."),
        challenge("chal_coding_sdm_332"),

        h2("6. Kiểm chứng: tái hiện thứ tự đan xen, không phải đường suôn sẻ"),
        p("Gọi `enroll(1042, 7)` hai lần, lần này nối tiếp lần kia, không chứng minh được gì: phép kiểm tra cũ vốn đã từ chối lời gọi thứ hai, nên bài kiểm thử đó đạt cả trước lẫn sau khi sửa. Một bài kiểm thử cho một race phải ép đúng thứ tự trong log:"),
        code("python", `
def test_interleaved_enrolls_create_one_row(db):
    # both checks first, as at .431 and .433 ...
    a = check(db, 1042, 7)
    b = check(db, 1042, 7)
    assert a == 0 and b == 0
    # ... then both inserts, as at .436 and .438
    first = insert_enrollment(db, 1042, 7, "2026-10-21 08:15:03.436")
    second = insert_enrollment(db, 1042, 7, "2026-10-21 08:15:03.438")
    assert (first, second) == ("enrolled", "already_enrolled")
    assert count_rows(db, 1042, 7) == 1`, "a test that fails on the old code"),
        numbered([
            "**Chạy bài kiểm thử trên code cũ trước** và thấy nó thất bại với hai hàng. Một bài kiểm thử chưa từng thất bại thì chưa cho thấy nó bắt được bug.",
            "**Chạy nó trên code đã sửa**: một hàng, request thứ hai trả lời `already_enrolled`, không có lỗi.",
            "**Kiểm tra ràng buộc tồn tại trên production**, không chỉ trong file migration: `PRAGMA index_list('enrollments')` trong SQLite, `\\d enrollments` trong psql.",
            "**Theo dõi dữ liệu**: truy vấn `HAVING COUNT(*) > 1` ở bước 1 phải tiếp tục không trả về hàng nào, và `COUNT(*)` của dashboard phải bằng `COUNT(DISTINCT user_id)`.",
        ]),
        p("Giờ hãy tự kiểm tra trên bộ bằng chứng. Mỗi phát biểu là một bước của phương pháp:"),
        challenge("chal_quiz_sdm_331"),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Coi phép kiểm tra là sự bảo đảm.** Hãy giữ nó - nó trả lời phần lớn request trùng lặp mà không có lỗi - nhưng ràng buộc mới là thứ khiến hàng trùng lặp không thể xảy ra. Phát hiện khoảng hở bằng cách hỏi: nếu hai request tới dòng này cùng lúc thì sao?",
            "**Một unique index trên sai cột.** `UNIQUE (user_id)` chặn một người học tham gia khóa học thứ hai. Key là cặp `(user_id, course_id)`. Phát hiện nó bằng một bài kiểm thử đăng ký học cho một người học vào hai khóa học.",
            "**Thêm ràng buộc mà không đổi lệnh insert.** Dữ liệu an toàn, nhưng giờ mỗi cú chạm hai lần trở thành một lỗi 500. Hãy xử lý conflict: `ON CONFLICT`, hoặc bắt unique violation.",
            "**`DO UPDATE` mà không có `WHERE`.** Mọi request trùng lặp ghi đè hàng đang có, ví dụ đặt lại `enrolled_at` hoặc biến một lượt đăng ký học đã completed trở lại active. Hãy giới hạn lệnh update vào những hàng nên thay đổi.",
            "**Quên các hàng trùng lặp cũ.** Index mới không dựng được, hoặc ai đó vội vàng xóa nhầm bản sao. Hãy đếm chúng, quyết định, backup, rồi dọn dẹp trong một transaction.",
            "**Kiểm thử race bằng các lời gọi tuần tự.** Nó đạt trên code hỏng. Hãy ép thứ tự đan xen.",
        ]),

        h2("8. Checklist"),
        bullets([
            "Mọi quy tắc \"chỉ được có một\" trong domain (một lượt đăng ký học cho mỗi người học và khóa học, một tài khoản cho mỗi email) là một ràng buộc `UNIQUE` hoặc khóa chính, không chỉ là một phép kiểm tra ở ứng dụng.",
            "Các hàng trùng lặp đang có đã được đếm, giải quyết và gỡ bỏ trước khi tạo unique index.",
            "Những lệnh insert có thể lặp lại một cách chính đáng dùng `ON CONFLICT (...) DO NOTHING` hoặc một `DO UPDATE` có `WHERE`, và dựa vào số hàng thay đổi để báo có gì xảy ra hay không.",
            "Một conflict được trả lời như một kết cục bình thường (`already_enrolled`), không phải một lỗi 500.",
            "Một bài kiểm thử chạy cả hai phép kiểm tra trước cả hai lệnh insert và thất bại trên code cũ.",
            "Schema production được kiểm tra để xác nhận index tồn tại, và truy vấn tìm hàng trùng lặp là một phần của các phép kiểm tra dữ liệu định kỳ.",
        ]),
        callout("info", "Tự luyện tập (không chấm điểm)",
            "Viết một báo cáo nguyên nhân gốc ngắn cho sự cố này: triệu chứng, bốn giả thuyết và bằng chứng phân định từng cái, nguyên nhân gốc, cách sửa ba bước và bài kiểm thử thứ tự đan xen. Sau đó liệt kê hai quy tắc \"chỉ một\" khác trong schema của CodeDev (ví dụ một hàng lesson_progress cho mỗi người học và bài học) và kiểm tra xem mỗi quy tắc được cưỡng chế bằng một ràng buộc hay chỉ bằng code ứng dụng."),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu SQLite: \"UPSERT\" (ON CONFLICT ... DO NOTHING / DO UPDATE, bảng excluded) và \"CREATE INDEX\" (unique index).",
            "Tài liệu PostgreSQL: \"INSERT\" (mệnh đề ON CONFLICT), mục 5.5 \"Constraints\" (ràng buộc unique), và Phụ lục A \"PostgreSQL Error Codes\" (23505 unique_violation).",
            "Tài liệu PostgreSQL: mục 13.2 \"Transaction Isolation\" (READ COMMITTED và SERIALIZABLE bảo đảm gì cho các lệnh insert đồng thời).",
        ]),
    ],
});
