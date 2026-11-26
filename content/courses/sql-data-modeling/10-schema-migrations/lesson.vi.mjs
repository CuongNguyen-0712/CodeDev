// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Cách thay đổi schema đang chạy một cách an toàn",
    description:
        "Một release đã đổi tên enrollments.status thành state. Migration mất vài mili giây, và trong bảy phút tiếp theo mọi request do phiên bản cũ còn đang chạy phục vụ đều thất bại với \"no such column: status\" - và rollback còn làm mọi thứ tệ hơn. Bạn sẽ học migration như những script có phiên bản, thêm một cột NOT NULL có default, backfill theo lô thay vì một lock dài, các bước expand-contract cho một lần đổi tên, test một migration trên bản sao, viết kế hoạch rollback, và những gì ALTER TABLE của SQLite không làm được nếu không có quy trình dựng lại bảng 12 bước.",

    scenario: {
        role: "Lập trình viên backend, team nền tảng CodeDev",
        problem:
            "Release v42 đã đổi tên enrollments.status thành state cho khớp với cách đặt tên của API. Script deploy chạy migration trước, rồi khởi động lại lần lượt bốn worker của ứng dụng. Migration xong trong vài mili giây. Trong khoảng bảy phút, mọi request Góc học tập của tôi và Đăng ký học tới một worker còn chạy v41 đều thất bại với \"no such column: status\". Khi kỹ sư trực rollback về v41 để chặn lỗi, cả bốn worker đều thất bại, vì cột đã bị đổi tên rồi. Quý tới team còn phải thêm một cột NOT NULL vào bảng enrollments 3,2 triệu hàng và điền giá trị cho các hàng cũ, và không ai muốn chuyện này lặp lại.",
    },

    content: [
        h2("1. Sự cố: một migration nhanh, bảy phút chậm chạp"),
        p("Release v42 chứa một migration và phần code dùng tên mới:"),
        code("sql", `
-- migrations/0042_rename_enrollment_status.sql
ALTER TABLE enrollments RENAME COLUMN status TO state;`, "0042_rename_enrollment_status.sql"),
        p("Log deploy kể phần còn lại:"),
        code("text", `
10:02:00  migrate   0042_rename_enrollment_status.sql ... ok (4 ms)
10:02:03  worker-1  restarting on v42
10:02:04  worker-3  v41  GET /my-courses   500  SqliteError: no such column: status
10:02:04  worker-2  v41  POST /enroll      500  SqliteError: no such column: status
...
10:09:31  worker-4  restarting on v42
10:09:33  errors stop
10:14:10  rollback to v41 requested
10:14:40  worker-1  v41  GET /my-courses   500  SqliteError: no such column: status`, "deploy.log"),
        p("Câu SQL không có gì sai, và nó nhanh. Vấn đề là nó chạy **khi nào**: giữa migration và lần khởi động lại cuối cùng, database đã có hình dạng mới trong khi ba, rồi hai, rồi một worker vẫn chạy code mong đợi hình dạng cũ. Và một khi việc đổi tên đã xong, phiên bản cũ không thể quay lại."),

        h2("2. Tái hiện: hai phiên bản, một schema"),
        code("sql", `
-- what v41 runs on every My courses request
SELECT course_id, enrolled_at FROM enrollments WHERE user_id = ? AND status = 'active';

ALTER TABLE enrollments RENAME COLUMN status TO state;

SELECT course_id, enrolled_at FROM enrollments WHERE user_id = 3 AND status = 'active';
-- Error: no such column: status`, "sqlite3 codedev-copy.db"),
        p("Từ SQLite 3.25.0, `RENAME COLUMN` cũng viết lại các tham chiếu bên trong schema - index, trigger và view giờ ghi `state`. Nó không thể viết lại SQL bên trong ứng dụng của bạn. Trong PostgreSQL, truy vấn cũ thất bại theo cùng cách (`column \"status\" does not exist`)."),
        p("Quy tắc mà bài này dựa trên: **trong mọi lần deploy, phiên bản cũ và phiên bản mới của code cùng chạy trên một database.** Với rolling deploy, điều đó kéo dài nhiều phút; với deploy kiểu dừng-rồi-khởi-động thì ngắn hơn nhưng vẫn có, và một lần rollback đưa phiên bản cũ trở lại. Vì vậy mọi thay đổi schema phải chạy được với **cả** code trước nó lẫn code sau nó."),

        h2("3. Migration là những script có phiên bản"),
        p("Một migration là một script SQL nhỏ, được commit vào repository, đưa schema từ một phiên bản sang phiên bản kế tiếp. Những quy tắc giữ cho chúng đáng tin:"),
        bullets([
            "**Được đánh số và có thứ tự.** `0041_...sql`, `0042_...sql`. Mọi môi trường - laptop của bạn, CI, staging, production - áp dụng cùng các file theo cùng thứ tự.",
            "**Được ghi nhận.** Database nhớ những migration nào đã chạy, trong một bảng `schema_migrations` hoặc, trong SQLite, trong `PRAGMA user_version`. Một runner chỉ áp dụng những gì còn thiếu.",
            "**Áp dụng một lần, không bao giờ chỉnh sửa.** Một khi migration đã chạy ở bất kỳ nơi dùng chung nào, hãy sửa sai bằng một migration mới. Chỉnh sửa một file cũ khiến các môi trường lặng lẽ khác nhau.",
            "**Mỗi migration một transaction, ở nơi database cho phép.** SQLite và PostgreSQL chạy được phần lớn thay đổi schema bên trong một transaction, nên một migration thất bại không để lại gì dở dang. (Một số lệnh PostgreSQL, như `CREATE INDEX CONCURRENTLY`, không chạy được bên trong transaction.)",
        ]),
        code("sql", `
BEGIN;
-- the runner checks first: PRAGMA user_version must be 42
ALTER TABLE enrollments ADD COLUMN source TEXT NOT NULL DEFAULT 'web';
PRAGMA user_version = 43;
COMMIT;      -- on any error: ROLLBACK, and both the column and the version stay as they were`, "applying 0043 in SQLite"),

        h2("4. Thêm một cột mà không làm hỏng gì"),
        p("Thêm một cột là thay đổi an toàn nhất có thể có - code cũ không biết nó tồn tại và vẫn chạy tiếp - miễn là các hàng đang có nhận một giá trị hợp lệ. SQLite khắt khe về những gì nó chấp nhận:"),
        code("sql", `
ALTER TABLE enrollments ADD COLUMN source TEXT NOT NULL;
-- Error: Cannot add a NOT NULL column with default value NULL      (the table has rows)

ALTER TABLE enrollments ADD COLUMN created_at TEXT DEFAULT CURRENT_TIMESTAMP;
-- Error: Cannot add a column with non-constant default

ALTER TABLE enrollments ADD COLUMN source TEXT NOT NULL DEFAULT 'web';
-- ok`, "add_column.sql"),
        bullets([
            "Một cột `NOT NULL` cần một `DEFAULT` là hằng số và khác NULL, để mọi hàng đang có đều có một giá trị hợp lệ ngay lúc cột xuất hiện. Code cũ insert mà không có cột này cũng nhận default.",
            "**Nó nhanh.** `ADD COLUMN` của SQLite chỉ thay đổi định nghĩa bảng lưu trong schema; nó không đụng tới các hàng đang có, những hàng này đơn giản là đọc ra default. Thời gian không tăng theo kích thước bảng. PostgreSQL 11 trở lên cũng bỏ qua việc ghi lại toàn bộ bảng với một default hằng số; một default volatile như `clock_timestamp()` vẫn ghi lại mọi hàng.",
            "SQLite cũng từ chối thêm một cột `PRIMARY KEY` hoặc `UNIQUE` theo cách này. Hãy thêm cột, rồi tạo một unique index - lệnh này thất bại nếu các hàng đang có đã chứa giá trị trùng lặp, nên hãy kiểm tra trước.",
        ]),
        p("Khi giá trị đúng cho các hàng cũ **không** phải một hằng số - ví dụ một `source` được suy ra từ lịch sử của từng lượt đăng ký học - hãy thêm cột ở dạng nullable (hoặc với một default giữ chỗ), và điền nó bằng một lần **backfill**."),

        h2("5. Backfill theo lô, không phải trong một lock dài"),
        p("Cách backfill hiển nhiên là một câu lệnh:"),
        code("sql", `
UPDATE enrollments SET state = status;     -- 3.2 million rows, one transaction`, "backfill_naive.sql"),
        p("Trên một bản sao của production, lệnh này mất 41 giây. SQLite cho phép **mỗi lúc một writer** cho cả file database, và một câu lệnh đơn là một transaction đơn. Trong 41 giây, mọi lượt đăng ký học, mọi bài học được hoàn thành, mọi lần đăng nhập có ghi bất cứ thứ gì đều phải chờ. Một kết nối có `busy_timeout` đặt là 5.000 ms bỏ cuộc sau 5 giây với `database is locked`. Ở chế độ WAL, các reader vẫn đọc tiếp trong lúc ghi; ở chế độ rollback-journal mặc định, các reader cũng bị chặn trong khi thay đổi đang được commit."),
        p("PostgreSQL có lock mịn hơn, nhưng vấn đề có cùng hình dạng: phần lớn các dạng `ALTER TABLE` lấy một lock `ACCESS EXCLUSIVE` chặn cả đọc lẫn ghi trên bảng đó. Ngay cả một `ALTER` tức thời cũng phải chờ mọi transaction đang mở đã dùng bảng, kể cả transaction chỉ đọc từ nó, và mọi truy vấn trên bảng đó tới sau nó đều chờ phía sau `ALTER`. Hãy đặt `lock_timeout` cho các migration để chúng bỏ cuộc thay vì làm đông cứng bảng, và dựng index bằng `CREATE INDEX CONCURRENTLY`."),
        p("Cách sửa ở cả hai database là giữ cho mỗi transaction ghi thật ngắn. Xử lý một lô nhỏ, commit, tạm nghỉ, lặp lại:"),
        code("sql", `
-- run in a loop, each statement in its own transaction, with a short pause in between,
-- until it reports 0 changed rows
UPDATE enrollments
SET    state = status
WHERE  rowid IN (SELECT rowid FROM enrollments WHERE state IS NULL LIMIT 1000);`, "backfill_batch.sql"),
        bullets([
            "Mỗi lô giữ write lock trong vài mili giây, và các writer khác được tới lượt giữa các lô.",
            "Nó **idempotent**: nó chỉ đụng tới những hàng còn `NULL`, nên bạn có thể dừng và chạy lại nó bất cứ lúc nào.",
            "`UPDATE ... LIMIT` của SQLite chỉ có trong các bản build được biên dịch với một tùy chọn đặc biệt; subquery trên `rowid` thì chạy ở mọi nơi.",
            "Chứng minh nó đã xong: `SELECT COUNT(*) FROM enrollments WHERE state IS NULL OR state <> status;` phải trả về 0.",
        ]),

        h2("6. Expand-contract: đổi tên mà không làm hỏng phiên bản nào"),
        p("Một lần đổi tên thực chất là \"ngừng dùng một cột, bắt đầu dùng một cột khác\". Làm nó trong một bước buộc code cũ và code mới phải bất đồng. **Expand-contract** (còn gọi là parallel change) tách nó ra để tại mọi thời điểm, code đang chạy và schema đều khớp nhau:"),
        image("expand-contract-rename", {
            alt: "Phía trên, màu đỏ: release v42 đổi tên status thành state lúc 10:02; các worker còn ở v41 thất bại với no such column: status cho tới 10:09, và một lần rollback về v41 thất bại trên mọi worker. Phía dưới, màu xanh lá: sáu bước expand-contract trên một dòng thời gian. 1 expand: thêm cột state nullable. 2 deploy code ghi cả hai cột và đọc status. 3 backfill state theo lô 1.000 hàng. 4 deploy code đọc state và vẫn ghi cả hai. 5 deploy code chỉ ghi state. 6 contract: backup, rồi drop status. Dưới mỗi bước là phiên bản cũ hơn nào vẫn là một điểm rollback an toàn; sau bước 6, đường lui duy nhất là khôi phục bản backup.",
            caption: "Mỗi bước tương thích với code trước nó và code sau nó. Bước cuối là bước duy nhất không có đường lui dễ dàng, nên nó nằm sau cùng.",
        }),
        numbered([
            "**Expand.** Migration: `ALTER TABLE enrollments ADD COLUMN state TEXT;` và một index trên nó nếu `status` có index (dựng một index cũng là một transaction ghi, nên hãy đo thời gian trên một bản sao). Code cũ bỏ qua cột mới.",
            "**Ghi cả hai.** Deploy code ghi `status` **và** `state` ở mọi lệnh insert và update, và vẫn đọc `status`. Chờ cho tới khi không còn worker nào chạy phiên bản cũ.",
            "**Backfill.** Sao chép `status` vào `state` cho các hàng cũ hơn theo lô (mục 5), và chạy truy vấn kiểm tra cho tới khi nó trả về 0. Làm việc này sau bước 2 là quan trọng: những hàng do phiên bản cũ ghi trong lúc deploy cũng được bao phủ.",
            "**Chuyển phần đọc.** Deploy code đọc `state` và vẫn ghi cả hai. Nếu nó chạy sai, rollback về code của bước 2 là an toàn: `status` vẫn đầy đủ.",
            "**Ngừng ghi cột cũ.** Deploy code chỉ ghi `state`. Từ giờ `status` cũ dần đi, nên rollback về code của bước 2 sẽ đọc ra các giá trị cũ.",
            "**Contract.** Một khi bạn chắc các phiên bản trước sẽ không quay lại, hãy tạo một bản backup, drop index trên `status`, rồi `ALTER TABLE enrollments DROP COLUMN status;` (SQLite 3.35.0 trở lên; nó từ chối khi còn một index dùng cột đó).",
        ]),
        p("Như vậy là nhiều release hơn một lệnh `RENAME`, và release nào cũng nhàm chán. Nhàm chán chính là mục tiêu: không bước nào có thời điểm mà một phần code đang chạy thấy một schema nó không hiểu."),
        challenge("chal_quiz_sdm_341"),

        h2("7. Test migration trên một bản sao, rồi lên kế hoạch đường lui"),
        p("Một migration chạy được trên 50 hàng ở laptop của bạn nói rất ít về 3,2 triệu hàng và nhiều năm dữ liệu kỳ quặc. Hãy test trên một bản sao của dữ liệu production:"),
        code("sql", `
-- make a consistent copy while the app keeps running (SQLite 3.27.0+)
VACUUM INTO '/backups/codedev-2026-10-24.db';

-- then, on the copy:
.timer on
.read migrations/0044_add_state.sql
PRAGMA integrity_check;          -- ok
PRAGMA foreign_key_check;        -- no rows
SELECT COUNT(*) FROM enrollments; -- same as before the migration`, "sqlite3 /backups/codedev-2026-10-24.db"),
        bullets([
            "**Đo thời gian.** `.timer on` cho thấy mỗi câu lệnh giữ database bao lâu. Bất cứ thứ gì dài hơn busy timeout của bạn đều cần chia lô hoặc một khung giờ bảo trì.",
            "**Chạy các bài kiểm thử của cả hai phiên bản trên bản sao đã migrate.** Bộ kiểm thử của phiên bản **đang chạy trên production** vẫn phải đạt trên schema mới. Chỉ riêng phép kiểm tra đó đã bắt được lần đổi tên của v42 trước khi nó lên production.",
            "**Kiểm tra dữ liệu, không chỉ lỗi.** Số hàng trước và sau, và truy vấn chứng minh một lần backfill đã hoàn tất.",
        ]),
        h3("Viết kế hoạch rollback trước khi bắt đầu"),
        p("Với mỗi bước, hãy ghi lại cách hoàn tác nó và cái giá phải trả. Expand-contract khiến phần lớn kế hoạch này ngắn gọn:"),
        bullets([
            "**Các bước expand và ghi cả hai:** rollback bằng cách deploy code trước đó. Cột mới ở lại và vô hại.",
            "**Backfill:** dừng vòng lặp; nó có thể chạy tiếp sau. Không có gì phải hoàn tác.",
            "**Chuyển phần đọc:** rollback về phiên bản ghi cả hai.",
            "**Contract (drop):** không có cách rollback bằng code. Đường lui duy nhất là khôi phục bản backup tạo ngay trước đó, và việc này cũng làm mất mọi lần ghi từ lúc ấy. Đó là lý do nó nằm sau cùng, sau một khoảng thời gian chờ, với một bản backup mới.",
        ]),
        callout("warning", "\"Down migration\" không phải là kế hoạch rollback",
            "Nhiều công cụ cho bạn viết một script đảo ngược (thêm lại cột). Sau một lệnh DROP, nó trả lại cho bạn cột mà không có dữ liệu. Hãy lập kế hoạch rollback theo hướng phiên bản code nào chạy được với schema nào, và giữ bước không thể đảo ngược tách riêng, nằm sau cùng và có backup."),

        h2("8. Những gì ALTER TABLE của SQLite không làm được"),
        p("`ALTER TABLE` của SQLite hỗ trợ bốn việc: `RENAME TO` (đổi tên bảng), `RENAME COLUMN`, `ADD COLUMN` và `DROP COLUMN`. Mọi thứ khác - đổi kiểu của một cột, thêm hoặc bỏ `NOT NULL` hay một `CHECK` trên một cột đang có, đổi một khóa ngoại hoặc hành động `ON DELETE` của nó - cần tới việc dựng lại bảng mà tài liệu SQLite mô tả như một quy trình 12 bước. Tóm tắt:"),
        code("sql", `
PRAGMA foreign_keys = OFF;                 -- outside the transaction
BEGIN;
CREATE TABLE enrollments_new (             -- the new definition
  user_id     INTEGER NOT NULL REFERENCES users(id),
  course_id   INTEGER NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  enrolled_at TEXT    NOT NULL,
  state       TEXT    NOT NULL DEFAULT 'active',
  PRIMARY KEY (user_id, course_id)
);
INSERT INTO enrollments_new (user_id, course_id, enrolled_at, state)
  SELECT user_id, course_id, enrolled_at, state FROM enrollments;
DROP TABLE enrollments;
ALTER TABLE enrollments_new RENAME TO enrollments;
-- recreate the table's indexes, triggers and views here
PRAGMA foreign_key_check;                  -- must return no rows
COMMIT;
PRAGMA foreign_keys = ON;`, "rebuild_enrollments.sql"),
        p("Việc dựng lại sao chép mọi hàng bên trong một transaction ghi, nên trên một bảng lớn nó chính là lock dài ở mục 5. Hãy đo thời gian trên một bản sao, và chạy nó trong một khung giờ bảo trì nếu nó mất nhiều thời gian hơn mức người dùng của bạn chờ được. Hãy đọc quy trình chính thức trước khi chạy: thứ tự các bước, kể cả việc lưu và tạo lại index, trigger và view, là quan trọng."),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Đổi tên hoặc drop trong cùng release với thay đổi code.** Code cũ vẫn đang chạy. Hãy dùng expand-contract.",
            "**Backfill trong một câu lệnh.** Một transaction nghĩa là một lock dài. Hãy chia lô, và làm cho nó chạy tiếp được.",
            "**Backfill trước khi mọi worker ghi cả hai cột.** Những hàng do phiên bản cũ ghi trong lúc deploy bị bỏ sót. Hãy backfill sau bước 2.",
            "**Chỉ test trên một database rỗng hoặc tí hon.** Lỗi ràng buộc trên dữ liệu cũ và lock dài chỉ lộ ra với khối lượng thật. Hãy dùng một bản sao.",
            "**Chỉnh sửa một migration đã chạy ở đâu đó.** Các môi trường dần sai lệch nhau. Hãy thêm một migration mới.",
            "**Drop mà không có bản backup mới.** Lệnh drop là bước duy nhất mà code không hoàn tác được.",
        ]),

        h2("10. Checklist"),
        bullets([
            "Migration là các file được đánh số trong repository, được ghi nhận trong database, áp dụng một lần, mỗi cái trong một transaction.",
            "Các cột NOT NULL mới có một default hằng số, hoặc được thêm ở dạng nullable rồi backfill.",
            "Các lần backfill chạy theo lô nhỏ, idempotent, và kết thúc bằng một truy vấn kiểm tra trả về 0.",
            "Đổi tên và drop tuân theo expand-contract; ở mọi bước cả phiên bản đang chạy lẫn phiên bản trước đó đều chạy được.",
            "Migration đã được đo thời gian trên một bản sao, và các bài kiểm thử của phiên bản đang chạy trên production đã đạt trên bản sao đã migrate.",
            "Kế hoạch rollback nêu tên bước không thể đảo ngược, và một bản backup được tạo ngay trước nó.",
        ]),
        callout("info", "Tự luyện tập (không chấm điểm)",
            "Lập kế hoạch đổi lesson_progress.completed_at từ text sang một Unix timestamp dạng số nguyên trong SQLite, trong khi vẫn giữ ứng dụng online. Viết mỗi bước expand-contract thành một file migration và một thay đổi code, vòng lặp backfill kèm truy vấn kiểm tra của nó, và cách rollback cho từng bước. Sau đó tạo một bản sao 1 triệu hàng bằng một CTE đệ quy, đo thời gian lần backfill một câu lệnh so với lần chia lô, và chạy PRAGMA integrity_check ở cuối."),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu SQLite: \"ALTER TABLE\" (RENAME COLUMN, các hạn chế của ADD COLUMN, DROP COLUMN, và \"Making Other Kinds Of Table Schema Changes\", quy trình 12 bước), \"PRAGMA user_version\" và \"VACUUM INTO\".",
            "Tài liệu PostgreSQL: \"ALTER TABLE\" (các mức lock và khi nào một bảng bị ghi lại), \"Explicit Locking\" (ACCESS EXCLUSIVE) và cài đặt lock_timeout.",
            "Danilo Sato, \"Parallel Change\", bliki martinfowler.com (pattern expand, migrate và contract).",
        ]),
    ],
});
