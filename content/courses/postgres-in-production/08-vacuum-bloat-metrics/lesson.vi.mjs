// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Vacuum, bloat và các metric cần theo dõi",
    description:
        "courier_locations, một bảng nhỏ được cập nhật vài giây một lần cho mỗi tài xế, phình từ 200 MB lên 9 GB trong khi các dashboard chỉ theo dõi CPU. Bạn sẽ học cách MVCC để lại các hàng chết, khi nào autovacuum bắt đầu, thứ gì kìm việc dọn dẹp lại, vì sao VACUUM không làm file nhỏ đi, rồi sửa health check vacuum đã báo \"ok\" suốt một tháng.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Mỗi ứng dụng tài xế gửi vị trí của nó vài giây một lần, và api cập nhật một hàng cho mỗi tài xế trong courier_locations. Bảng chứa khoảng 120.000 hàng, vậy mà nó lên tới 9 GB, bản đồ tài xế chậm tới vài giây mỗi lần làm mới, và phép kiểm tra vacuum của job giám sát vẫn xanh suốt thời gian đó.",
    },

    content: [
        h2("Bối cảnh"),
        code("sql", `
SELECT relname, n_live_tup, n_dead_tup, last_autovacuum,
       pg_size_pretty(pg_total_relation_size(relid)) AS size
FROM pg_stat_user_tables WHERE relname = 'courier_locations';
--      relname       | n_live_tup | n_dead_tup |        last_autovacuum        |  size
-- -------------------+------------+------------+-------------------------------+---------
--  courier_locations |     120034 |    4796210 | 2026-11-03 10:41:02.18+07     | 9012 MB`, "psql"),
        bullets([
            "Autovacuum vừa chạy vài phút trước, vậy mà vẫn còn 4,8 triệu hàng chết.",
            "Một session từ laptop của một nhà phân tích đã ở trạng thái `idle in transaction` ba ngày: một BEGIN, một SELECT, và một chiếc laptop gập lại.",
            "Một replication slot cũ `old_replica`, sót lại từ một replica bị xóa tháng trước, vẫn nằm trong `pg_replication_slots`.",
            "Health check so sánh số hàng chết với một ngưỡng nó tính sai, và không bao giờ nhìn vào session hay slot.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**MVCC để lại các hàng chết.** Một UPDATE ghi một phiên bản hàng mới và đánh dấu phiên bản cũ là chết; một DELETE đánh dấu nó là chết. Các bên đọc có snapshot cũ hơn có thể vẫn cần phiên bản cũ, nên nó ở lại cho tới khi vacuum xóa nó.",
            "**Khi nào autovacuum bắt đầu.** Một bảng được vacuum khi `n_dead_tup > autovacuum_vacuum_threshold + autovacuum_vacuum_scale_factor * reltuples` (mặc định 50 và 0,2; `reltuples` là ước lượng số hàng trong `pg_class`). Các storage parameter riêng của bảng (`ALTER TABLE ... SET (...)`) ghi đè thiết lập của server. PostgreSQL 18 còn thêm `autovacuum_vacuum_max_threshold`, một mức trần cho các bảng rất lớn.",
            "**Xmin horizon.** Vacuum chỉ được xóa những phiên bản đã chết trước snapshot cũ nhất còn đang dùng. Một transaction bị bỏ mở, một replication slot không hoạt động với `xmin` cũ, hoặc một prepared transaction bị quên sẽ kìm horizon đó lại: autovacuum chạy và báo các hàng là \"dead but not yet removable\".",
            "**VACUUM giải phóng không gian bên trong file.** Không gian của các hàng đã xóa được các hàng mới dùng lại; file chỉ nhỏ đi khi có các page trống nằm ở cuối file. Thu nhỏ một bảng bị bloat cần ghi lại toàn bộ bảng: `VACUUM FULL` (lock bảng suốt quá trình ghi lại) hoặc `pg_repack` (online, lock ngắn).",
            "**Wraparound.** Transaction id là số 32 bit; vacuum đóng băng (freeze) các hàng cũ để id có thể được dùng lại. Một horizon bị giữ nhiều ngày cũng chặn việc đóng băng; hãy theo dõi `age(datfrozenxid)` theo từng database.",
            "**Cần theo dõi gì.** `n_dead_tup` so với ngưỡng kích hoạt và `last_autovacuum` theo từng bảng, `age(backend_xmin)` của các session, `age(xmin)` của các slot, và kích thước bảng theo thời gian. CPU không nói gì về bất kỳ thứ nào trong số đó.",
        ]),

        flow("vacuum", {
            alt: "Một file tám slot chứa bốn hàng của tài xế. Bốn lần cập nhật thêm các phiên bản hàng mới và đánh dấu bản cũ là đã chết. Vacuum giải phóng các slot đã chết, hai phiên bản mới dùng lại chúng, và file giữ nguyên kích thước.",
            caption: "Vacuum làm cho chỗ do hàng chết để lại dùng lại được bên trong file; nó không trả chỗ đó lại.",
            text: {
                "title": "Hàng đã chết, vacuum và file",
                "steps.0.caption": "File của bảng giữ một phiên bản hàng cho mỗi tài xế trong 4 tài xế. Tám slot là đủ cho câu chuyện này.",
                "steps.1.caption": "Mỗi lần cập nhật vị trí ghi một phiên bản hàng mới và đánh dấu bản cũ là đã chết. Các bên đọc có snapshot cũ hơn có thể vẫn cần nó, nên nó còn đó.",
                "steps.1.beats.0.mark": "đã chết",
                "steps.1.beats.1.mark": "đã chết",
                "steps.1.beats.2.mark": "đã chết",
                "steps.1.beats.3.mark": "đã chết",
                "steps.2.caption": "Vacuum xóa các phiên bản đã chết và đánh dấu slot của chúng là dùng lại được. Nó không xóa được khi một transaction cũ hoặc replication slot đang giữ horizon lại.",
                "steps.3.caption": "Các phiên bản mới dùng lại các slot đã giải phóng, nên file không cần phình ra.",
                "steps.3.beats.0.mark": "đã chết",
                "steps.3.beats.1.mark": "đã chết",
                "steps.4.caption": "File giữ nguyên kích thước: vacuum giải phóng chỗ bên trong nó. Thu nhỏ một bảng bị bloat cần ghi lại toàn bộ, VACUUM FULL hoặc pg_repack.",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Kết thúc thứ đang giữ horizon, cho bảng nóng một ngưỡng kích hoạt riêng, và để truy vấn giám sát đọc cả ba nguồn:"),
        code("sql", `
-- 1. What holds the horizon (oldest first)
SELECT pid, state, now() - xact_start AS open_for, age(backend_xmin) AS xmin_age
FROM pg_stat_activity WHERE backend_xmin IS NOT NULL ORDER BY xmin_age DESC LIMIT 3;
SELECT slot_name, active, age(xmin) AS xmin_age FROM pg_replication_slots ORDER BY 3 DESC NULLS LAST;

SELECT pg_terminate_backend(4242);            -- the laptop session
SELECT pg_drop_replication_slot('old_replica'); -- the replica is gone

-- 2. Stop sessions from parking in a transaction (lesson 2) and vacuum the hot table early
ALTER ROLE analyst SET idle_in_transaction_session_timeout = '5min';
ALTER TABLE courier_locations SET (
  autovacuum_vacuum_scale_factor = 0.01,
  autovacuum_vacuum_threshold = 1000
);

-- 3. Clean up now, then shrink the file online
VACUUM (VERBOSE) courier_locations;
-- pg_repack --table=courier_locations --no-superuser-check rice_rocket   (extension installed by the provider)`, "fix_bloat.sql"),
        callout("info", "Vì sao là tổng, không phải tích",
            "Ngưỡng kích hoạt là một mức sàn cố định cộng với một phần của bảng. Với courier_locations: 1.000 + 0,01 x 120.000 = 2.200 hàng chết. Nhân hai thiết lập với nhau thì ra 1.200.000, một con số bảng không bao giờ đạt tới, và phép kiểm tra cứ xanh mãi."),

        h2("Kiểm chứng"),
        code("sql", `
VACUUM (VERBOSE) courier_locations;
-- tuples: 4796210 removed, 120034 remain, 0 are dead but not yet removable
SELECT n_dead_tup, last_autovacuum FROM pg_stat_user_tables WHERE relname = 'courier_locations';
--  n_dead_tup |        last_autovacuum
-- ------------+-------------------------------
--        1873 | 2026-11-03 16:02:11.40+07          (a few minutes later, autovacuum keeps up)
SELECT pg_size_pretty(pg_total_relation_size('courier_locations'));
--  31 MB                                            (after pg_repack)
SELECT datname, age(datfrozenxid) FROM pg_database ORDER BY 2 DESC LIMIT 1;
--  rice_rocket | 61234510                           (far below the 200 million autovacuum_freeze_max_age)`, "psql"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Coi `n_live_tup` là kích thước bảng.** Ngưỡng kích hoạt dùng `pg_class.reltuples`; các bộ đếm trong `pg_stat_user_tables` chỉ là xấp xỉ và bị đặt lại sau một lần crash. Hãy tính ngưỡng từ `reltuples`.",
            "**Slot không ai làm chủ.** Một slot logic hoặc vật lý của một replica đã ngừng sử dụng giữ WAL và xmin horizon mãi mãi. Hãy cảnh báo khi một slot ở `active = false` quá một giờ.",
            "**`VACUUM FULL` vào giờ trưa.** Nó lấy một lock ACCESS EXCLUSIVE suốt quá trình ghi lại: mọi cập nhật của tài xế và mọi lần đọc bản đồ đều phải chờ. Hãy dùng `pg_repack`, hoặc chạy `VACUUM FULL` trong một khung giờ bảo trì.",
        ]),

        challenge("chal_quiz_pgp_181"),
        p("Giờ hãy sửa health check. Trình soạn thảo bắt đầu từ `vacuum_check.py` với các hàm bị thiếu, mỗi hàm được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình là bug của tháng trước. Chạy code đưa vào các hàng mà job giám sát đọc từ `pg_stat_user_tables`, `pg_stat_activity` và `pg_replication_slots`."),
        challenge("chal_coding_pgp_182"),
    ],
});
