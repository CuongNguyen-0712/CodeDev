// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Backup và một lần khôi phục bạn đã thử",
    description:
        "Một migration có WHERE sai đã xóa 9.000 đơn hàng đã giao lúc 14:05, và backup duy nhất team biết cách khôi phục là bản pg_dump đêm qua: 12 giờ đơn hàng sẽ mất theo nó. Bạn sẽ học backup logic và backup vật lý, WAL archiving và point-in-time recovery, RPO và RTO, rồi viết công cụ lập kế hoạch khôi phục mà kỹ sư trực chạy sau một lần ghi sai.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Database PostgreSQL 17 được quản lý của Rice Rocket lưu đơn hàng, tài xế và nhà hàng. Toàn bộ chuyện backup là một bản pg_dump hằng đêm mà chưa ai từng khôi phục. Rồi một migration dọn dẹp xóa 9.000 đơn hàng đã giao ngay giữa buổi chiều.",
    },

    content: [
        h2("Bối cảnh"),
        p("Migration này nhằm xóa các đơn hàng thử nghiệm. Mệnh đề WHERE của nó đã mất một điều kiện trong lúc review:"),
        code("sql", `
-- migrations/0142_cleanup_orders.sql
DELETE FROM orders
WHERE status = 'delivered'
  AND created_at < now() - interval '30 days';
-- intended: ... AND customer_id IN (SELECT id FROM customers WHERE is_test)`, "migrations/0142_cleanup_orders.sql"),
        code("text", `
2026-11-03 14:05:12 migration 0142_cleanup_orders: DELETE 9000
2026-11-03 14:31:40 support: restaurants report missing payouts for October
$ ls -lh /backup
-rw-r----- 1 backup backup 40G Nov  3 02:18 rice_rocket-2026-11-03.dump`, "terminal"),
        bullets([
            "File duy nhất team biết là bản `pg_dump` lúc 02:00. Khôi phục nó sẽ mang 9.000 hàng trở lại và làm mất mọi đơn hàng được ghi từ 02:00 đến 14:05.",
            "Không ai biết một lần khôi phục 40 GB mất bao lâu; phỏng đoán đầu tiên là \"có lẽ một giờ\".",
            "Console của nhà cung cấp dịch vụ được quản lý có mục \"restore to a point in time\", và không ai trong team nói được nó được xây trên cái gì.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Backup logic.** `pg_dump` xuất một database thành SQL hoặc một archive định dạng custom từ một snapshot nhất quán, lấy tại lúc nó bắt đầu. Nó khôi phục được ở bất cứ đâu (một phiên bản khác, một máy khác) bằng `pg_restore`, nhưng chỉ về đúng thời điểm đó, và việc khôi phục dựng lại mọi index, nên chậm với database lớn.",
            "**Backup vật lý.** Một base backup (`pg_basebackup`, hoặc snapshot của nhà cung cấp) sao chép các file dữ liệu của cả cluster trong khi nó vẫn chạy. Tự nó không nhất quán: những thay đổi diễn ra trong lúc nó chạy nằm trong WAL.",
            "**WAL archiving.** PostgreSQL ghi mọi thay đổi vào write-ahead log trước. Với `archive_mode = on` và một `archive_command` (hoặc thứ tương đương của nhà cung cấp), mỗi WAL segment đã hoàn tất được sao chép sang nơi lưu backup. Một base backup cộng với mọi WAL segment kể từ lúc nó **bắt đầu** có thể được phát lại tới bất kỳ thời điểm nào sau đó.",
            "**Point-in-time recovery (PITR).** Khôi phục base backup lên một instance mới, để nó lấy WAL bằng `restore_command`, và dừng ở `recovery_target_time`. Các commit đúng tại thời điểm đích được bao gồm theo mặc định, nên hãy dừng một giây trước commit sai. Tính năng \"restore to a point in time\" của dịch vụ được quản lý chính là cơ chế này, do nhà cung cấp chạy, và nó luôn tạo một instance mới.",
            "**RPO và RTO.** Recovery point objective là bạn được phép mất bao nhiêu dữ liệu (khoảng cách giữa điểm đích và sự cố); recovery time objective là lần khôi phục được phép kéo dài bao lâu (sao chép base backup cộng với phát lại nhiều giờ WAL). Một WAL archive có lỗ hổng sẽ dừng việc phát lại tại lỗ hổng đó; một base backup nằm ngoài thời hạn lưu giữ thì đã mất.",
            "**Một backup là một lần khôi phục bạn đã bấm giờ.** Cho tới khi một buổi diễn tập khôi phục đã chạy từ đầu đến cuối và được đo, RTO là một phỏng đoán và RPO là một hy vọng.",
        ]),

        flow("pitr", {
            alt: "Dòng thời gian từ 0 đến 15 giờ. Lúc 02:00 có một pg_dump, trong khi WAL được archive liên tục và có một base backup mỗi ngày. DELETE lỗi xóa 9.000 đơn xảy ra lúc 14:05:12, và một lần restore replay base backup cộng WAL tới 14:05:11.",
            caption: "Một base backup cộng WAL sau nó có thể replay tới bất kỳ thời điểm nào, ở đây là một giây trước DELETE.",
            text: {
                "title": "Dump, WAL và replay tới một thời điểm",
                "lanes.restore": "khôi phục",
                "events.0.label": "dump 40 GB",
                "spans.0.label": "archive liên tục",
                "steps.0.caption": "Lúc 02:00, pg_dump hằng đêm chạy. Database được quản lý cũng lấy một base backup mỗi ngày và archive WAL liên tục.",
                "steps.1.caption": "Một base backup cộng WAL sau nó có thể replay tới thời điểm tùy chọn: một giây trước commit lỗi, 14:05:11. DELETE đến sau đó một giây, nên trên trục này hai dấu gần như chạm nhau.",
                "steps.2.caption": "Lúc 14:05:12, lệnh DELETE xóa 9.000 đơn. Chỉ restore bản dump thì mất mọi đơn từ 02:00; replay tới 14:05:11 không mất đơn nào trước DELETE.",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Database được quản lý vốn đã archive WAL liên tục và lấy một base backup mỗi ngày. Rice Rocket khôi phục sang một instance mới tại một giây trước lệnh DELETE, tạm dừng ở đó, và sao chép các hàng trở lại:"),
        code("bash", `
# 1. New instance from the provider's PITR (same mechanism as below, run for you)
#    or, self-managed: base backup + WAL archive on a fresh server
cat >> /var/lib/postgresql/17/restore/postgresql.auto.conf <<'EOF'
restore_command = 'cp /backup/wal/%f %p'
recovery_target_time = '2026-11-03 14:05:11+07'
recovery_target_action = 'pause'
EOF
touch /var/lib/postgresql/17/restore/recovery.signal
pg_ctl -D /var/lib/postgresql/17/restore start`, "restore.sh"),
        code("sql", `
-- 2. On the restored instance: the rows as they were at 14:05:11
\\copy (SELECT * FROM orders WHERE status = 'delivered' AND created_at < '2026-10-04') TO 'orders_0142.csv' CSV HEADER

-- 3. On production: put them back without touching anything written since
CREATE TEMP TABLE orders_restore (LIKE orders INCLUDING DEFAULTS);
\\copy orders_restore FROM 'orders_0142.csv' CSV HEADER
INSERT INTO orders SELECT * FROM orders_restore ON CONFLICT (id) DO NOTHING;
-- INSERT 0 9000`, "restore_rows.sql"),
        callout("info", "Chạy buổi diễn tập theo lịch, không phải trong lúc có sự cố",
            "Mỗi tháng một lần, khôi phục base backup đêm qua sang một instance tạm với điểm đích 23:59, chạy một phép đếm hàng để so với các con số của production, và ghi lại nó mất bao nhiêu phút. Con số đó là RTO của bạn; khoảng cách thời gian bạn với tới được là RPO của bạn."),

        h2("Kiểm chứng"),
        code("bash", `
psql "$RESTORE_URL" -c "SELECT pg_is_in_recovery(), now()"
#  pg_is_in_recovery |              now
# -------------------+-------------------------------
#  t                 | 2026-11-03 15:12:40.1+07       (paused at the target)
psql "$RESTORE_URL" -tc "SELECT count(*) FROM orders WHERE status = 'delivered' AND created_at < '2026-10-04'"
#   9000
psql "$DATABASE_URL" -tc "SELECT count(*) FROM orders WHERE created_at > '2026-11-03 14:05:12+07'"
#   612        (written after the incident, still there)
psql "$DATABASE_URL" -c "SELECT archived_count, failed_count, last_failed_time FROM pg_stat_archiver"   # self-managed: failed_count stays 0`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một `archive_command` thất bại trong im lặng.** Khi archiving thất bại, WAL dồn đống trên server và archive có một lỗ hổng; một lần PITR sau này sẽ dừng tại lỗ hổng đó. Theo dõi `pg_stat_archiver.failed_count` và `last_failed_time`, và đặt cảnh báo trên chúng.",
            "**Các thời hạn lưu giữ không chồng lấn.** Base backup giữ 7 ngày với WAL giữ 3 ngày cho bạn một khoảng khôi phục nhiều nhất là 3 ngày. Hãy giữ WAL từ lúc bắt đầu của base backup cũ nhất mà bạn dựa vào.",
            "**Khôi phục đè lên production.** Đưa instance production lùi về 14:05 sẽ vứt bỏ mọi thao tác ghi kể từ đó. Hãy khôi phục sang một instance mới, so sánh, sao chép trở lại; chỉ chuyển hẳn sang khi chính database đã mất.",
        ]),

        challenge("chal_quiz_pgp_171"),
        p("Giờ hãy viết công cụ lập kế hoạch mà kỹ sư trực chạy trước khi đụng vào bất cứ thứ gì. Trình soạn thảo bắt đầu từ `restore_plan.py` với các helper bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại những sai lầm mắc phải dưới áp lực. Chạy code đưa vào các catalog backup và WAL archive từ những sự cố trông như thật, gồm cả lỗ hổng và backup trễ."),
        challenge("chal_coding_pgp_172"),
    ],
});
