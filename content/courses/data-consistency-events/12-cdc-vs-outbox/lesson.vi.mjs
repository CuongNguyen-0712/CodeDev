// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Change data capture hay outbox?",
    description:
        "Một spike kéo dài một tuần đã thay outbox của lượt đăng ký học bằng change data capture trên bảng enrollments. Nó hoạt động, cho tới khi connector ngừng chạy cả cuối tuần làm đầy ổ đĩa của primary bằng WAL bị giữ lại, và một lần đổi tên cột âm thầm làm ngừng việc cấp chứng chỉ. Bạn sẽ học CDC dựa trên log (logical decoding của PostgreSQL, Debezium) bảo đảm điều gì và transactional outbox bảo đảm điều gì, mỗi cách ràng buộc bạn vào cái gì ở đâu, mỗi cách tốn gì để vận hành, mỗi cách cho thứ tự thế nào, và vì sao câu trả lời thông dụng là cả hai: một bảng outbox, được capture bằng CDC.",

    scenario: {
        role: "Lập trình viên backend trong team platform, nền tảng học CodeDev",
        problem:
            "Team dữ liệu đề xuất xóa code outbox: \"Debezium đã đọc mọi thay đổi từ PostgreSQL rồi, ta có thể stream trực tiếp bảng enrollments.\" Một spike chạy trong một tuần, với service chứng chỉ tiêu thụ topic CDC của enrollments. Thứ Bảy, cluster Kafka Connect ngừng hoạt động 31 giờ sau khi một chứng chỉ hết hạn; tối Chủ nhật, ổ đĩa của database primary đạt 92% và gọi kỹ sư trực. Thứ Hai, một pull request đổi tên enrollments.status thành state; người review phê duyệt nó như một thay đổi nội bộ. Service chứng chỉ không cấp chứng chỉ nào trong sáu giờ, và không có lỗi nào trong log của nó.",
    },

    content: [
        h2("1. Sự cố: không còn dual write, thêm ba vấn đề mới"),
        p("Đề xuất này hợp lý. Outbox (bài 1.3 và 2.1) yêu cầu mọi đường ghi insert một hàng event trong cùng transaction, và một publisher chuyển các hàng đó tới broker. Change data capture hứa hẹn cùng bảo đảm đó mà không cần chút code nào: database vốn đã ghi lại mọi thay đổi đã commit trong write-ahead log của nó, nên một connector có thể đọc log đó và publish từng thay đổi. Không dual write, không event bị quên, ngay cả SQL chạy tay cũng được capture."),
        p("Spike đã làm được điều đó. Nó cũng mang tới ba thứ mà đề xuất không nhắc tới: ổ đĩa database đầy dần trong lúc connector ngừng chạy, một lần đổi tên cột trở thành một thay đổi API phá vỡ tương thích, và các consumer thấy thay đổi trên hai bảng theo một thứ tự chưa từng xảy ra trong database. Không cái nào là lỗi của connector. Chúng chính là bản chất của CDC."),

        h2("2. Đọc bằng chứng"),
        p("Chủ nhật, 21:40. PostgreSQL giữ mọi WAL segment mà một logical replication slot chưa xác nhận. Khi connector ngừng chạy, không ai xác nhận gì trong 31 giờ:"),
        code("sql", `
SELECT slot_name, plugin, active,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn)) AS retained_wal
FROM pg_replication_slots
WHERE slot_type = 'logical';

   slot_name    |  plugin  | active | retained_wal
----------------+----------+--------+--------------
 debezium_codedev | pgoutput | f      | 187 GB`, "psql on the primary, Sunday 21:40"),
        p("Thứ Hai, 14:05. Lần đổi tên được merge như một lần refactor nội bộ. Các event CDC đổi hình dạng ngay lập tức, và service chứng chỉ đọc một trường không còn tồn tại:"),
        code("json", `
{
  "op": "u",
  "before": { "id": "e_9931", "state": "active",    "completed_at": null },
  "after":  { "id": "e_9931", "state": "completed", "completed_at": "2026-10-26T14:07:51Z" },
  "source": { "table": "enrollments", "lsn": 91827364 }
}`, "codedev.public.enrollments, a change event after the rename (simplified)"),
        code("text", `
certificate-service 14:00-20:00  certificates_issued_total +0   (same hours last week: +236)
certificate-service logs since 14:05: 0 WARN, 0 ERROR`, "metrics and logs"),
        p("Consumer kiểm tra `msg.after.status === \"completed\"`. Sau lần đổi tên, `status` là `undefined`, điều kiện là false, và không có gì phàn nàn. Team đăng ký học không thay đổi event nào: theo góc nhìn của họ, họ chỉ đổi tên một cột trong bảng của chính mình."),

        h2("3. Mỗi cách thực sự bảo đảm điều gì"),
        h3("Change data capture dựa trên log"),
        p("PostgreSQL ghi mọi thay đổi vào write-ahead log (WAL) trước khi commit. Với `wal_level = logical`, nó có thể **decode** log đó thành các thay đổi theo hàng và stream chúng qua một **replication slot** tới một client; plugin dựng sẵn `pgoutput` là thứ logical replication sử dụng. PostgreSQL connector của Debezium là một client thông dụng như vậy: nó chạy trong Kafka Connect và ghi các thay đổi vào topic Kafka (hãy xem tài liệu Debezium hiện hành để biết chính xác cấu hình và giá trị mặc định). Những gì bạn nhận được:"),
        bullets([
            "**Mọi thay đổi đã commit, và chỉ những thay đổi đã commit**, được decode theo thứ tự commit cho mỗi slot. Một transaction bị rollback không tạo ra gì. Không có dual write ở đâu cả.",
            "**Mọi bên ghi đều được bao phủ**: ứng dụng, một migration, một lệnh `UPDATE` chạy tay của kỹ sư hỗ trợ. Đó là một lợi thế thật cho audit, search index và analytics.",
            "**Không cần code ứng dụng**, và đó cũng là điểm vướng: không ai trong ứng dụng quyết định message mang ý nghĩa gì.",
            "**Phân phối at-least-once tới broker.** Sau khi connector khởi động lại, nó có thể gửi lại các thay đổi đã publish. Consumer vẫn cần inbox của bài 2.2.",
        ]),
        h3("Transactional outbox"),
        p("Ứng dụng insert một hàng event tường minh trong cùng transaction với thay đổi nghiệp vụ (bài 1.3), và một publisher gửi nó đi (bài 2.1). Những gì bạn nhận được:"),
        bullets([
            "**Một event được thiết kế cho bên đọc của nó**: `EnrollmentCompleted { enrollmentId, userId, courseId, completedAt, version }`, có tài liệu và có version (bài 5.1), độc lập với hình dạng của bảng.",
            "**Ý định, không chỉ là một diff.** \"Lượt đăng ký học bị hủy vì thanh toán đã được hoàn tiền\" là một event có lý do. Một thay đổi hàng chỉ nói rằng một cột đã chuyển từ `active` sang `cancelled`.",
            "**Một key và một topic do bạn chọn**, ví dụ mọi event của một lượt đăng ký học có key là id của nó trên cùng một topic.",
            "**Chỉ các lần ghi đi qua code.** Một lệnh `UPDATE` chạy tay không phát ra gì. Đó là khoảng hở mà đối soát (bài 4.2) bao phủ.",
        ]),

        h2("4. Ràng buộc, chi phí, thứ tự"),
        h3("Ràng buộc schema"),
        p("Với CDC trên các bảng nghiệp vụ, **bảng chính là API**. Mọi consumer phụ thuộc vào tên cột, kiểu và ý nghĩa, và vào cả những cột mà nó không bao giờ nên thấy (ghi chú nội bộ, giá, dữ liệu cá nhân giờ chảy tới mọi bên đăng ký nhận). Một lần refactor trong service sở hữu trở thành một thay đổi phá vỡ tương thích giữa các team, và team sở hữu thường còn không biết ai đọc bảng của mình. Với outbox, bảng vẫn riêng tư và event là hợp đồng."),
        h3("Chi phí vận hành"),
        bullets([
            "**CDC**: `wal_level = logical` trên primary, một replication slot cho mỗi connector, một cluster Kafka Connect phải chạy, nâng cấp và giám sát. Slot là chỗ sắc cạnh: trong lúc connector ngừng hoặc chậm, primary giữ WAL cho nó, và một slot bị bỏ quên sẽ làm đầy ổ đĩa. Từ PostgreSQL 13, `max_slot_wal_keep_size` đặt trần cho lượng WAL bị giữ lại; vượt quá mức trần, slot bị vô hiệu hóa và connector cần một snapshot mới - một lựa chọn giữa an toàn ổ đĩa và mất vị trí của bạn. Slot và failover cũng cần cẩn thận: trước PostgreSQL 17, một standby được promote không có logical slot, nên connector phải bắt đầu lại từ một snapshot mới; từ PostgreSQL 17, một slot được tạo với `failover = true` được đồng bộ tới một standby đặt `sync_replication_slots = on` (cùng với `hot_standby_feedback` và một physical slot tới primary). Hãy kiểm tra managed service của bạn hỗ trợ gì trước khi dựa vào nó.",
            "**Outbox**: thêm một bảng và thêm một lệnh `INSERT` cho mỗi lần ghi nghiệp vụ, một tiến trình publisher, và việc dọn các hàng đã publish (một bảng outbox bận rộn cần delete và vacuum đều đặn, nếu không nó sẽ phình to). Một publisher kiểu polling thêm tải truy vấn và một chút độ trễ.",
        ]),
        h3("Thứ tự"),
        p("Logical decoding đưa ra các thay đổi theo thứ tự commit, nhưng mặc định một connector CDC ghi mỗi bảng vào topic riêng của nó, với key là primary key. Khi đó thứ tự chỉ được giữ theo từng hàng, trong một partition. Giữa hai bảng - một lượt đăng ký học được insert, rồi thanh toán của nó được hoàn tiền - một consumer đọc cả hai topic có thể thấy lần hoàn tiền trước. Với outbox, bạn đặt cả hai event trên một topic với enrollment id làm key, và thứ tự theo aggregate (bài 3.1) được giữ nguyên."),

        h2("5. Câu trả lời thông dụng: một outbox, được capture bằng CDC"),
        p("Hai cách này không phải đối thủ. Outbox quyết định **cái gì** được publish (một event tường minh, một key được chọn, một version); CDC có thể quyết định nó rời database **thế nào** (đọc các lần insert vào bảng outbox từ WAL thay vì polling nó). Debezium có sẵn một outbox event router đúng cho việc này. Mặc định nó mong đợi các cột `id`, `aggregatetype`, `aggregateid`, `type` và `payload`, dùng `aggregateid` làm message key và định tuyến theo `aggregatetype` tới topic `outbox.event.<aggregatetype>`; với các tên cột bên dưới, hãy ánh xạ chúng trong cấu hình router (hãy kiểm tra tài liệu của phiên bản bạn chạy). Cấu hình của CodeDev sau spike:"),
        code("sql", `
-- the outbox stays the contract; CDC only reads this one table
CREATE TABLE outbox (
    id             uuid PRIMARY KEY,
    aggregate_type text        NOT NULL,          -- 'enrollment'
    aggregate_id   text        NOT NULL,          -- becomes the message key: order per enrollment
    event_type     text        NOT NULL,          -- 'EnrollmentCompleted'
    payload        jsonb       NOT NULL,          -- the versioned event, not the row
    created_at     timestamptz NOT NULL DEFAULT now()
);

-- publish only the outbox table, inserts only, to the logical decoding client
CREATE PUBLICATION codedev_outbox FOR TABLE outbox WITH (publish = 'insert');

-- the slot must not take the primary down with it
ALTER SYSTEM SET max_slot_wal_keep_size = '50GB';
SELECT pg_reload_conf();`, "migration"),
        p("Vì chỉ các lần insert được publish, ứng dụng có thể xóa các hàng outbox ngay sau khi chúng được ghi (WAL đã giữ chúng), điều này loại bỏ vấn đề dọn dẹp của publisher kiểu polling. Các bảng nghiệp vụ vẫn riêng tư, hợp đồng event là tường minh, và publisher không có vòng lặp polling."),
        callout("info", "Khi nào CDC thuần trên một bảng là công cụ đúng",
            "Sao chép dữ liệu vào một warehouse, một search index hay một cache, khi bên đọc thực sự muốn \"các hàng hiện tại của bảng này\" và do cùng team sở hữu hoặc chấp nhận bảng làm hợp đồng của nó. Một ứng dụng legacy mà bạn không thể sửa để ghi outbox. Trong những trường hợp đó, hãy coi các bảng được capture là một schema đã công bố: liệt kê các consumer, review migration dựa trên chúng, và chỉ đưa ra những cột bạn định chia sẻ."),
        h3("Lựa chọn, trong một danh sách"),
        bullets([
            "**Event giữa các service, mang ý nghĩa nghiệp vụ** (một bước saga, một tác nhân kích hoạt cấp chứng chỉ): outbox. Vận chuyển bằng polling hoặc bằng CDC trên bảng outbox.",
            "**Sao chép trạng thái bảng sang analytics, tìm kiếm hay cache**: CDC trên các bảng, với schema được coi là một hợp đồng.",
            "**Bạn không thể sửa bên ghi**: CDC, cộng với một bước chuyển đổi biến thay đổi hàng thành event trước khi các team khác tiêu thụ chúng.",
            "**Một database nhỏ, một consumer, lưu lượng thấp**: một outbox publisher kiểu polling chạy đơn giản hơn một cluster Connect.",
        ]),

        challenge("chal_quiz_dce_431"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Sức khỏe slot, liên tục.** Cảnh báo theo `pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn)` của mỗi logical slot, theo `active = false` quá vài phút, và theo `wal_status` chuyển thành `unreserved` (WAL sắp bị xóa) hoặc `lost` (`max_slot_wal_keep_size` đã vô hiệu hóa slot).",
            "**Kill connector trên staging.** Dừng nó một giờ khi có tải, theo dõi lượng WAL bị giữ lại tăng lên, khởi động lại nó và đếm bản trùng ở phía consumer: inbox phải hấp thụ được chúng.",
            "**Thay đổi schema so với consumer.** Với CDC trên bảng nghiệp vụ, cho mọi migration của các bảng đó đi qua một phép kiểm tra liệt kê các cột mà consumer đọc. Với outbox, một contract test trên payload của event (bài 5.1) là đủ, và migration bảng được tự do.",
            "**Thứ tự theo aggregate.** Tạo một event create và một event cancel cho cùng một lượt đăng ký học cách nhau vài mili giây, nhiều lần, và assert rằng consumer không bao giờ thấy cancel trước. Nó đạt với một topic và một key cho mỗi aggregate; với một topic cho mỗi bảng, sớm muộn nó sẽ thất bại.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Coi bảng nghiệp vụ là riêng tư trong khi CDC publish chúng.** Cách nhận ra: một lần review migration không biết topic nào mang bảng này, hoặc một consumer đọc `after.<column>` của bảng thuộc team khác.",
            "**Một replication slot không ai theo dõi.** Cách nhận ra: `pg_replication_slots` cho thấy một logical slot không hoạt động, hoặc không có cảnh báo nào về WAL bị giữ lại; slot bị bỏ lại từ một spike cũ là sự cố đầy ổ đĩa kinh điển.",
            "**Giả định thứ tự commit giữa các topic.** Cách nhận ra: một consumer join event từ hai topic của hai bảng và \"chờ cái còn lại\" với một timeout, hoặc code hỏng khi một lần hoàn tiền tới trước lượt đăng ký học.",
            "**Tin rằng CDC nghĩa là exactly once.** Cách nhận ra: các consumer không khử trùng lặp vì \"Debezium đọc WAL\"; connector gửi lại sau khi khởi động lại.",
            "**Bỏ outbox để tiết kiệm một lệnh INSERT.** Bạn mất hợp đồng tường minh, ý định và quyền chọn key, đổi lại một ràng buộc schema. Cách nhận ra: một quyết định kiến trúc chỉ so sánh số dòng code.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Cả hai đều đóng khoảng hở dual-write. CDC capture mọi thay đổi hàng đã commit từ log, từ bất kỳ bên ghi nào, không cần code ứng dụng; outbox publish một event tường minh, có version, mang ý định và một key do bạn chọn.",
            "CDC trên bảng nghiệp vụ biến schema của bảng thành một hợp đồng công khai và chỉ cho thứ tự theo bảng và key; nó còn cần một replication slot có thể làm đầy ổ đĩa của primary. Outbox cần thêm một lệnh insert cho mỗi lần ghi, một publisher và việc dọn dẹp.",
            "Với event giữa các service, hãy giữ outbox và để CDC (hoặc một poller) chuyển nó đi; dùng CDC ở mức bảng để sao chép trạng thái sang analytics, tìm kiếm và cache, và coi các bảng đó là schema đã công bố.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu PostgreSQL: Logical Replication - https://www.postgresql.org/docs/current/logical-replication.html; Logical Decoding và replication slot; max_slot_wal_keep_size (PostgreSQL 13 trở lên).",
            "Chris Richardson, Pattern: Transactional outbox - https://microservices.io/patterns/data/transactional-outbox.html (polling publisher và transaction log tailing).",
            "Tài liệu Debezium: PostgreSQL connector và outbox event router (hãy xem tài liệu của phiên bản hiện hành về cấu hình, cách đặt tên topic và bảo đảm phân phối).",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết một ADR dài một trang cho CodeDev: \"Event lượt đăng ký học: outbox, dùng CDC để vận chuyển\". Liệt kê các consumer, hợp đồng event, các cảnh báo slot và mức trần WAL bị giữ lại, và bạn sẽ làm gì nếu slot bị vô hiệu hóa (connector tiếp tục thế nào, và đối soát ở bài 4.2 tìm ra những gì bị bỏ sót ra sao)."),
    ],
});
