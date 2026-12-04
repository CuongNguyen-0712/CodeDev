// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Replay event từ một offset mà không nhân đôi",
    description:
        "Để lấy lại số điểm bị mất do một lỗi, một kỹ sư đã đặt lại consumer bảng xếp hạng về thứ Hai và mọi điểm số kiếm được từ thứ Hai đều bị nhân đôi. Bạn sẽ học vì sao replay là thao tác bình thường với một read model, cách làm nó an toàn bằng việc lưu offset đã áp dụng cuối cùng của mỗi partition trong cùng transaction với trạng thái, vì sao cách đó chỉ hiệu quả khi xử lý theo thứ tự, làm sao một lần replay chồng lên việc tiêu thụ trực tiếp vẫn đúng, và cách dựng lại một projection thành version mới rồi chỉ chuyển sang nó khi nó đã bắt kịp.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Từ thứ Hai tới thứ Năm, consumer bảng xếp hạng âm thầm bỏ qua các event điểm do ứng dụng di động gửi (một trường đã bị đổi tên trong event của ứng dụng). Thứ Năm, handler được sửa và, để lấy lại số điểm bị thiếu, consumer group được đặt lại về 00:00 thứ Hai rồi khởi động lại. Điểm từ di động đã quay lại - và mọi điểm kiếm được trên web từ thứ Hai bị tính lần thứ hai. Tới sáng thứ Sáu, top 10 tuần, vốn được thưởng 200 điểm, do những người học chỉ đơn giản là hoạt động nhiều trên web dẫn đầu, và người học đăng ảnh chụp điểm số đã nhân đôi chỉ sau một đêm.",
    },

    content: [
        h2("1. Sự cố: một lần replay nhân đôi mọi điểm số"),
        p("Bảng xếp hạng là một **read model**: một bảng được dựng từ topic `points-events` (4 partition, key là learner id) cho các truy vấn xếp hạng nhanh. Nguồn dữ liệu gốc của điểm là bảng `points_ledger` trong service điểm. Handler đơn giản hết mức:"),
        code("typescript", `
// leaderboard/leaderboard.consumer.ts - the handler on Thursday
async handle(e: PointsAwarded) {
  await this.db.query(
    \`INSERT INTO leaderboard (learner_id, score) VALUES ($1, $2)
     ON CONFLICT (learner_id) DO UPDATE SET score = leaderboard.score + EXCLUDED.score\`,
    [e.learnerId, e.points]);
}`, "leaderboard.consumer.ts"),
        p("Và đây là cách các event bị thiếu được lấy lại, sau khi dừng các consumer của group:"),
        code("bash", `
kafka-consumer-groups.sh --bootstrap-server kafka.codedev.test:9092 \\
  --group leaderboard --topic points-events \\
  --reset-offsets --to-datetime 2026-10-19T00:00:00.000 --execute`, "terminal"),
        p("Đặt lại group đã đưa vị trí của consumer lùi về. Nó không đưa **bảng** lùi về. Handler không thể phân biệt một event nó chưa từng thấy với một event nó đã áp dụng hôm thứ Ba, nên nó cộng cả hai."),

        h2("2. Đọc bằng chứng"),
        p("So sánh read model với nguồn dữ liệu gốc của nó. Số điểm được cộng từ thứ Hai, theo từng người học, so với mức tăng của bảng xếp hạng trong cùng khoảng thời gian (từ một snapshot hằng đêm chụp hôm Chủ nhật):"),
        code("sql", `
SELECT l.learner_id,
       l.score - s.score                         AS leaderboard_gain,
       coalesce(sum(pl.points), 0)               AS ledger_points,
       coalesce(sum(pl.points) FILTER (WHERE pl.source = 'web'), 0) AS web_points
FROM leaderboard l
JOIN leaderboard_snapshot_2026_10_18 s USING (learner_id)
LEFT JOIN points_ledger pl ON pl.learner_id = l.learner_id AND pl.created_at >= '2026-10-19'
GROUP BY l.learner_id, l.score, s.score
ORDER BY (l.score - s.score) - coalesce(sum(pl.points), 0) DESC
LIMIT 3;

 learner_id | leaderboard_gain | ledger_points | web_points
------------+------------------+---------------+-----------
 u_2291     |             2410 |          1205 |       1205
 u_17       |             1630 |          1020 |        610
 u_42       |              980 |           760 |        220`, "psql"),
        p("Phần chênh lệch đúng bằng số điểm web: những event đó được áp dụng vào ngày chúng tới và lần nữa trong lúc replay. Điểm chỉ từ di động (410 điểm còn lại của u_17) được áp dụng một lần, đúng như dự định. Bằng chứng cũng cho bạn biết một bản sửa phải bảo đảm điều gì: **mỗi event được tính nhiều nhất một lần cho mỗi read model, dù nó được phân phối bao nhiêu lần.**"),

        h2("3. Ý tưởng cốt lõi: replay là bình thường, nên hãy làm nó an toàn"),
        p("Một read model là một phép fold trên một log: bắt đầu từ rỗng, áp dụng mọi event theo thứ tự. Điều đó khiến replay là thao tác hằng ngày, không phải thao tác khẩn cấp: bạn replay để sửa lỗi handler, để thêm một cột vào projection, để dựng một projection mới, và - ở mức nhỏ - sau mỗi lần crash, vì một consumer at-least-once phân phối lại những gì nó chưa commit. Một projection hỏng khi thấy một event hai lần thì vốn đã hỏng; lần replay chỉ làm lộ ra điều đó ở quy mô lớn."),
        p("Có ba cách làm cho việc áp dụng một event trở nên idempotent. Hãy chọn theo cách các event của bạn được sắp thứ tự và thứ projection lưu:"),
        bullets([
            "**Tính lại từ nguồn.** Nếu projection là một hàm thuần của một bảng nguồn (score = tổng của sổ cái), hãy tính lại các hàng bị ảnh hưởng thay vì cộng các phần chênh lệch. Đơn giản nhất khi nguồn truy vấn được và đủ rẻ.",
            "**Inbox theo event id** (bài 2.2). Lưu mọi event id đã áp dụng cùng với thay đổi; bỏ qua các id đã biết. Hiệu quả với mọi thứ tự, đổi lại mỗi event một hàng.",
            "**Một high-water mark cho mỗi partition.** Lưu offset đã áp dụng cuối cùng của mỗi partition **trong cùng transaction** với thay đổi trạng thái; bỏ qua mọi event bằng hoặc thấp hơn nó. Mỗi partition một hàng, và nó cho bạn biết chính xác nơi tiếp tục.",
        ]),
        flow("mark", {
            "alt": "Một partition chứa các event o101 đến o106 và projection_offsets cho biết offset đã áp dụng cuối cùng là 103. Sau một lần replay từ đầu, consumer bỏ qua o101 đến o103, áp dụng o104, o105 và o106, rồi dời mốc lên 106.",
            "caption": "Khi mốc được lưu trong cùng transaction với điểm số, một lần replay từ đầu áp dụng mỗi event đúng một lần. Các offset chỉ là ví dụ.",
            "text": {
                "title": "Replay với high-water mark",
                "links.part-consumer": "đọc",
                "steps.0.caption": "Leaderboard đọc một partition. Bảng projection_offsets đã ghi offset áp dụng cuối cùng là 103.",
                "steps.1.caption": "Sau một lần replay, group được reset về đầu. Các event ở hoặc dưới mốc bị bỏ qua: câu claim không trả về hàng nào.",
                "steps.1.beats.0.effect": "bỏ qua",
                "steps.1.beats.1.effect": "bỏ qua",
                "steps.1.beats.2.effect": "bỏ qua",
                "steps.2.caption": "o104 nằm trên mốc. Claim thành công và điểm số thay đổi trong cùng transaction.",
                "steps.2.beats.1.effect": "điểm + mốc 104",
                "steps.3.caption": "o105 và o106 đi theo cách tương tự. Mỗi event được áp dụng một lần, dù replay bắt đầu từ đầu.",
                "steps.3.beats.2.effect": "mốc 106"
            }
        }),
        callout("warning", "High-water mark cần xử lý theo thứ tự",
            "\"Bỏ qua mọi thứ bằng hoặc thấp hơn offset cuối cùng\" giả định rằng các offset được áp dụng theo thứ tự trong một partition. Nếu một consumer xử lý đồng thời một partition (bài 3.1) và offset 105 xong trước 104, mốc nhảy lên 105 và 104 bị bỏ qua mãi mãi. Khi có xử lý đồng thời bên trong một partition, hãy dùng inbox theo event id thay thế."),
        p("Dù bạn chọn cách nào, hãy giữ **side effect bên ngoài projection**. Một handler đồng thời gửi email \"Bạn đã vào top 10\" hay trả thưởng tuần sẽ làm lại việc đó ở mỗi lần replay. Projection chỉ ghi vào các bảng của chính nó; các job hành động dựa trên chúng thì đọc projection."),

        h2("4. Ví dụ minh họa: offset được lưu cùng trạng thái"),
        p("Mỗi version projection có các hàng của nó trong hai bảng. Cột `projection` cho phép sau này dựng một version mới bên cạnh version cũ:"),
        code("sql", `
CREATE TABLE leaderboard_scores (
  projection text   NOT NULL,           -- 'leaderboard_v1', 'leaderboard_v2', ...
  learner_id text   NOT NULL,
  score      bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (projection, learner_id)
);

CREATE TABLE projection_offsets (
  projection  text   NOT NULL,
  partition   int    NOT NULL,
  last_offset bigint NOT NULL,
  PRIMARY KEY (projection, partition)
);

CREATE VIEW leaderboard AS
  SELECT learner_id, score FROM leaderboard_scores WHERE projection = 'leaderboard_v1';`, "migration"),
        p("Áp dụng một event là một transaction. Trước hết nó **claim** offset bằng một upsert có điều kiện, và chỉ thay đổi điểm số nếu lần claim thành công:"),
        code("typescript", `
const CLAIM = \`
  INSERT INTO projection_offsets (projection, partition, last_offset) VALUES ($1, $2, $3)
  ON CONFLICT (projection, partition) DO UPDATE SET last_offset = EXCLUDED.last_offset
  WHERE projection_offsets.last_offset < EXCLUDED.last_offset
  RETURNING last_offset\`;

async apply(projection: string, partition: number, offset: string, e: PointsAwarded) {
  await this.db.transaction(async (tx) => {
    const claim = await tx.query(CLAIM, [projection, partition, offset]);
    if (claim.rowCount === 0) return;                    // at or below the mark: already applied
    await tx.query(
      \`INSERT INTO leaderboard_scores (projection, learner_id, score) VALUES ($1, $2, $3)
       ON CONFLICT (projection, learner_id) DO UPDATE SET score = leaderboard_scores.score + EXCLUDED.score\`,
      [projection, e.learnerId, e.points]);
  });                                                    // both rows or neither
}`, "leaderboard.repository.ts"),
        p("Khi khởi động, consumer đọc `projection_offsets` và seek mỗi partition tới `last_offset + 1`. Offset group đã commit của broker vẫn hữu ích như một gợi ý, nhưng database mới là nơi quyết định: đó là nơi duy nhất mà vị trí và trạng thái được bảo đảm khớp nhau."),

        challenge("chal_quiz_dce_321"),

        h2("5. Một lần replay chồng lên việc tiêu thụ trực tiếp"),
        p("Lần khôi phục hôm thứ Năm nếu làm đúng sẽ không dừng consumer trực tiếp. Một job replay đọc partition 2 từ offset của thứ Hai trong khi consumer trực tiếp vẫn tiếp tục áp dụng các event mới vào cùng projection. Hai bên phân phối, một projection, các offset chồng lên nhau: lần replay tới cuối partition (phần mới nhất) và áp dụng các event mà consumer trực tiếp chưa tới; sau đó consumer trực tiếp phân phối chúng lần nữa."),
        p("Upsert có điều kiện xử lý được điều này vì phép kiểm tra và lần claim là **một câu lệnh trên một hàng**. Nếu hai transaction cùng lúc claim cùng một partition, PostgreSQL bắt transaction thứ hai chờ row lock của transaction thứ nhất; khi transaction thứ nhất commit, transaction thứ hai kiểm tra lại `WHERE` của nó với hàng mới, thấy offset không còn mới hơn, và không trả về hàng nào. Thay nó bằng một `SELECT` theo sau là một `UPDATE`, hoặc đặt phép kiểm tra trong một transaction và lần ghi trong transaction khác, thì cả hai bên phân phối đều có thể qua phép kiểm tra trước khi bên nào kịp ghi."),

        h2("6. Dựng lại thành version mới, rồi chuyển sang"),
        p("Đôi khi vá projection hiện có là công cụ sai: handler đã thay đổi cách tính điểm, hoặc dữ liệu cũ sai theo những cách bạn không liệt kê hết được. Thay vào đó, hãy dựng một version mới bên cạnh version cũ:"),
        numbered([
            "**Khởi tạo `leaderboard_v2`** không có hàng nào và một job dựng lại đọc topic từ đầu rồi áp dụng vào projection `leaderboard_v2`. Nó có offset riêng, nên các mốc của v1 không khiến nó bỏ qua gì.",
            "**Giữ v1 tiếp tục phục vụ** và tiêu thụ event trực tiếp. Bên đọc không nhận ra gì.",
            "**Chờ tới khi v2 đã bắt kịp**: với mọi partition, offset cuối cùng của v2 ít nhất bằng của v1. Đi trước ở một partition không bù được cho việc đi sau ở partition khác.",
            "**Chuyển trong một transaction** với phép kiểm tra đó, bằng cách trỏ view sang v2. Consumer của v2 tiếp tục làm consumer trực tiếp; dừng consumer của v1.",
            "**Giữ v1 thêm một thời gian** để bạn có thể chuyển ngược lại, rồi xóa các hàng của nó.",
        ]),
        code("sql", `
BEGIN;
-- partitions where v2 is still behind v1; the switch happens only if there are none
SELECT v1.partition, v1.last_offset AS v1_offset, v2.last_offset AS v2_offset
FROM projection_offsets v1
LEFT JOIN projection_offsets v2
  ON v2.projection = 'leaderboard_v2' AND v2.partition = v1.partition
WHERE v1.projection = 'leaderboard_v1'
  AND (v2.last_offset IS NULL OR v2.last_offset < v1.last_offset);

-- zero rows: switch
CREATE OR REPLACE VIEW leaderboard AS
  SELECT learner_id, score FROM leaderboard_scores WHERE projection = 'leaderboard_v2';
COMMIT;`, "switch.sql"),
        callout("info", "Dựng lại cần toàn bộ lịch sử",
            "Đọc một topic từ offset 0 chỉ dựng lại được mọi thứ nếu topic vẫn còn giữ mọi thứ. Kafka xóa các segment cũ sau thời hạn lưu giữ của topic trừ khi retention không giới hạn (retention.ms = -1); một topic compacted chỉ giữ record mới nhất của mỗi key, nên nó cũng không giữ mọi event. Nếu topic không giữ toàn bộ lịch sử, hãy dựng lại từ nguồn dữ liệu gốc (sổ cái điểm) tới một offset đã biết, rồi tiếp tục từ topic. Hãy kiểm tra cấu hình lưu giữ của topic của topic trước khi lên kế hoạch replay."),
        p("Trong bài tập, bạn lắp ráp store bảng xếp hạng đứng sau tất cả những điều này: điểm số có version, offset theo version và partition được giữ nguyên tử cùng với điểm số, một thao tác chuyển từ chối version chưa bắt kịp, tất cả trên một database in-memory có transaction. Runner trộn việc tiêu thụ trực tiếp, các lần replay từ một offset, một lần dựng lại và các lần crash ngay sau commit, rồi in offset và điểm số cuối cùng. Một projection ngây thơ sẽ nhân đôi chúng."),

        challenge("chal_coding_dce_322"),

        h2("7. Cách kiểm chứng một lần replay là an toàn"),
        bullets([
            "**Áp dụng log hai lần.** Bài kiểm thử idempotency rẻ nhất có thể: trạng thái sau `apply(log)` phải bằng trạng thái sau `apply(log + log)` và sau `apply(log)` tiếp theo là replay một đoạn cuối bất kỳ.",
            "**Crash giữa mọi bước.** Trong bài kiểm thử, crash ngay sau mỗi commit và khởi động lại từ vị trí đã commit cuối cùng; trạng thái cuối cùng không được thay đổi. Một thiết kế với hai transaction trượt bài này ngay lập tức.",
            "**Đối soát với nguồn.** Trước và sau một lần replay, so sánh projection với sổ cái (truy vấn ở mục 2, không cần snapshot): `sum(points_ledger.points)` của mỗi người học phải bằng điểm số của projection.",
            "**Diff các version trước khi chuyển.** Đếm số người học có điểm số khác nhau giữa v1 và v2 và xem một mẫu. Một version mới chỉ nên khác ở những chỗ bạn chủ đích.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Dùng việc đặt lại consumer group làm replay.** Cách nhận ra: một runbook ghi `--reset-offsets` cho một handler cộng các phần chênh lệch mà không có bảng offset hay inbox.",
            "**Offset và trạng thái ở hai transaction khác nhau** - hoặc offset chỉ nằm trong offset group đã commit của broker. Cách nhận ra: hai câu lệnh autocommit, hoặc một lần commit tới broker sau lần commit database, mà không có gì trong database ghi lại vị trí.",
            "**Một high-water mark khi xử lý đồng thời trong một partition.** Cách nhận ra: `Promise.all` hoặc một worker pool đứng trước một handler bỏ qua theo offset.",
            "**Một hàng offset dùng chung cho mọi version projection.** Cách nhận ra: `projection_offsets` không có cột projection; một lần dựng lại không áp dụng gì cả.",
            "**Chuyển trước khi version mới bắt kịp**, hoặc projection gửi email và trả thưởng. Cách nhận ra: một thao tác chuyển chỉ kiểm tra một partition, hoặc một mailer được inject vào handler của projection.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Replay, dựng lại và phân phối lại là bình thường; một projection phải tính mỗi event nhiều nhất một lần cho mỗi version, dù nó được phân phối thế nào.",
            "Lưu offset đã áp dụng cuối cùng của mỗi partition trong cùng transaction với trạng thái, claim nó bằng một lệnh update có điều kiện, và tiếp tục từ đó - cách này cần xử lý theo thứ tự trong mỗi partition; nếu không, hãy dùng inbox.",
            "Dựng lại thành version mới với offset riêng, chỉ chuyển khi nó đã bắt kịp trên mọi partition, và giữ side effect bên ngoài projection.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Apache Kafka: consumer position và committed offset, kafka-consumer-groups.sh, log retention và compaction - kafka.apache.org/documentation",
            "Tài liệu PostgreSQL: INSERT ... ON CONFLICT DO UPDATE, CREATE VIEW - postgresql.org/docs/current",
            "microservices.io: Transactional outbox pattern",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết runbook cho lần khôi phục hôm thứ Năm nếu làm đúng: job nào replay cái gì, vào version projection nào, bạn kiểm tra nó đã bắt kịp ra sao, chuyển thế nào và chuyển ngược lại thế nào. Sau đó thêm truy vấn chứng minh, sau khi chuyển, rằng bảng xếp hạng khớp với sổ cái điểm cho mọi người học."),
    ],
});
