// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Phục hồi: dựng lại bảng xếp hạng sau khi mất cache",
    description:
        "Redis khởi động lại ở trạng thái trống và kéo theo bảng xếp hạng của CodeDev. Lần dựng lại đầu tiên đọc mọi event tiến độ trong một truy vấn: các lần ghi tiến độ chậm xuống 2,8 giây, người học nhìn thứ hạng của mình tụt xuống #812 trong lúc bảng được nạp lại, và 6.912 event được ghi trong lúc dựng lại không bao giờ tới được bảng. Bạn sẽ học cách dựng lại một projection từ nguồn dữ liệu gốc theo từng lô có chừa chỗ cho các lần ghi, vào các key mới, trong khi người đọc nhận snapshot gần nhất kèm status \"rebuilding\", rồi bắt kịp vượt qua watermark và chuyển đổi bằng một lần ghi.",

    scenario: {
        role: "Kỹ sư backend trực (on-call) cho bảng xếp hạng, nền tảng học CodeDev",
        problem:
            "Chủ nhật, 10:02. Instance Redis giữ bảng xếp hạng chạm giới hạn bộ nhớ trong một đợt migration key, bị supervisor của nó khởi động lại và quay lại ở trạng thái trống: persistence bị tắt vì \"nó chỉ là một cache\". Bảng tuần và bảng toàn thời gian trên https://app.codedev.test trống trơn. Runbook ghi \"dựng lại từ PostgreSQL\", nên kỹ sư trực đã chạy script rebuild-leaderboard.ts. Trong ba phút tiếp theo, các lần lưu tiến độ mất tới 2,8 giây, người học đăng ảnh chụp màn hình thứ hạng của họ rơi từ #3 xuống #812, và hôm thứ Hai lần đối soát hằng đêm tìm thấy 6.912 event được đếm trong PostgreSQL nhưng không có trên bảng.",
    },

    content: [
        h2("1. Sự cố: lần dựng lại gây hại nhiều hơn cả việc mất dữ liệu"),
        p("Việc mất bảng xếp hạng được kỳ vọng là vô hại. Thiết kế ở bài 6 nói rằng bảng là một **projection**: mọi điểm trên đó đều đến từ một event tiến độ trong PostgreSQL, nên nó luôn có thể được tính lại. Vấn đề nằm ở script tính lại nó:"),
        code("typescript", `
// scripts/rebuild-leaderboard.ts (runbook version)
const rows = await db.query("SELECT user_id, week, points FROM progress_event ORDER BY seq"); // 9.8 M rows
const pipeline = redis.pipeline();
for (const r of rows) {
  pipeline.zincrby("lb:alltime", r.points, r.user_id);
  pipeline.zincrby(\`lb:weekly:\${r.week}\`, r.points, r.user_id);
}
await pipeline.exec();`, "rebuild-leaderboard.ts"),
        p("Nó đọc cả log, rồi ghi vào đúng các key mà API đang đọc. Ba dashboard trong 3 phút 10 giây nó chạy kể nốt phần còn lại:"),
        code("text", `
time      PG CPU  progress write p95  leaderboard reads (alltime top 3)             API memory (rebuild pod)
10:02:30  31%     45 ms               (empty board)                                 0.4 GB
10:03:10  94%     2,810 ms            u_2203 1,210 / u_0815 1,050 / u_1290 980      3.9 GB
10:04:40  88%     2,350 ms            u_0815 11,400 / u_2203 10,960 / u_4471 10,020  4.1 GB
10:05:40  33%     47 ms               u_0815 18,920 / u_2203 18,450 / u_4471 17,990  0.4 GB
Monday reconciliation: 6,912 events with seq > 9,812,440 are missing from the board (all written 10:02:05 - 10:05:15)`, "dashboards, Sunday"),

        h2("2. Đọc bằng chứng: ba thất bại riêng biệt"),
        bullets([
            "**Nó chặn các lần ghi.** Một truy vấn trên 9,8 triệu hàng cộng với việc sắp xếp theo `seq` đẩy PostgreSQL lên 94% CPU, và người học đang lưu tiến độ dùng chung CPU đó: p95 của lần ghi đi từ 45 ms lên 2,8 giây. Lần dựng lại là một background job; nó đã cạnh tranh với hành trình quan trọng nhất trên nền tảng như thể nó quan trọng hơn.",
            "**Nó phục vụ một bảng dựng dở.** Người đọc dùng `lb:alltime` trong lúc script vẫn đang nạp nó. Một người học có 18.000 điểm hiển thị 1.210 vì phần lớn event của họ chưa được đọc tới. Một bảng mới nhưng chưa đầy đủ là sai, và với người học nó trông như mất dữ liệu.",
            "**Nó làm mất các event được ghi trong lúc dựng lại.** Truy vấn nhìn thấy log ở trạng thái lúc 10:02:05 (seq tới 9.812.440). Runbook dừng consumer của bảng xếp hạng trong lúc script chạy (để nó không ghi vào một bảng đang được nạp lại) và khởi động lại nó sau đó, subscribe từ vị trí mới nhất của stream. Các event được ghi giữa truy vấn và lần khởi động lại không tới được script lẫn consumer. Đó chính là con số 6.912.",
        ]),
        p("Cột bộ nhớ là lời cảnh báo thứ tư: load mọi hàng vào tiến trình API chạy được với 9,8 triệu hàng và thất bại với 40 triệu. Một quy trình phục hồi phải chạy được ở kích thước mà hệ thống sẽ có khi bạn cần đến nó, không phải kích thước lúc runbook được viết."),

        h2("3. Ý tưởng cốt lõi: dựng lại bên cạnh, bắt kịp, chuyển đổi một lần"),
        p("Một projection chỉ dựng lại được khi ba điều đúng: nguồn dữ liệu gốc giữ mọi dữ kiện (log `progress_event` với một `seq` đơn điệu), việc áp dụng các dữ kiện là tất định, và bạn có một quy trình làm việc đó **mà không gây hại cho hệ thống đang chạy**. Quy trình có năm phần:"),
        numbered([
            "**Các lô với một cursor.** Đọc `WHERE seq > :cursor ORDER BY seq LIMIT 5000` (keyset pagination trên khóa chính: mỗi lô là một index range scan, không bao giờ là một `OFFSET`). Mỗi lô đủ nhỏ để các lần ghi giữ được độ trễ của chúng; hãy tạm dừng giữa các lô nếu CPU của PostgreSQL vượt một ngưỡng.",
            "**Key mới.** Ghi vào `lb:v9:alltime` và `lb:v9:weekly:<week>`, không ghi vào các key người đọc đang dùng. Không ai thấy chúng cho tới khi chúng hoàn chỉnh.",
            "**Một fallback có gắn nhãn cho người đọc.** Cho tới lúc chuyển đổi, `GET /leaderboard` trả lời từ snapshot hằng giờ (top 100 của mỗi bảng, lưu vào PostgreSQL cùng `asOfSeq` của nó) và nói `status: \"rebuilding\"`, nhờ đó web app hiển thị \"Bảng xếp hạng đang được làm mới\" phía trên một bảng nhất quán, hơi cũ.",
            "**Một watermark và một lượt bắt kịp (catch-up).** Đầu log (head) lúc lần dựng lại bắt đầu (W) là nơi lượt sao chép hàng loạt kết thúc, không phải nơi lần dựng lại kết thúc. Hãy tiếp tục đọc từ cursor cho tới khi nó chạm tới head **ở thời điểm hiện tại**, vì người học vẫn tiếp tục ghi.",
            "**Một lần chuyển đổi nguyên tử, rồi cập nhật trực tiếp từ đúng chỗ.** `SET lb:current v9` chuyển mọi người đọc cùng một lúc. Consumer trực tiếp sau đó chỉ áp dụng các event có `seq` lớn hơn event cuối cùng mà lần dựng lại đã áp dụng, và bỏ qua các lần phân phối lại ở mức đó trở xuống.",
        ]),
        h3("Khi nào thì không nên"),
        p("Dựng lại là tuyến phòng thủ cuối cùng, không phải đầu tiên. Nếu một lần dựng lại 3 phút với một bảng cũ là không chấp nhận được, hãy giữ cho Redis không mất dữ liệu ngay từ đầu: AOF persistence hoặc một replica tốn thêm một chút bộ nhớ và tiền, và biến phần lớn các lần khởi động lại thành chuyện không đáng kể. Điều ngược lại cũng đúng: với một projection có vài nghìn hàng, một lần dựng lại đồng bộ trong một transaction đơn giản hơn tất cả những thứ ở trên. Hãy đo thời gian dựng lại trong một buổi diễn tập, so nó với mức sản phẩm chịu được (bài 14 đặt mục tiêu của bảng xếp hạng ở 99% và cho phép nó cũ), rồi mới quyết định nó cần bao nhiêu cơ chế."),
        callout("info", "Phát lại các event, hay tổng hợp chúng?",
            "Bảng xếp hạng cũng có thể được dựng lại từ các giá trị tổng hợp: SELECT user_id, sum(points) ... WHERE seq <= :W GROUP BY user_id, theo từng lô user id. Cách đó đọc cùng các hàng nhưng ghi 200.000 lệnh ZADD thay vì 19,6 triệu lệnh ZINCRBY. Cách nào cũng dùng được với năm phần ở trên: watermark W vẫn tách lượt sao chép hàng loạt khỏi lượt bắt kịp. Phát lại event thì dễ làm cho giống hệt consumer trực tiếp hơn (một hàm apply cho cả hai), đó là lý do bài học này dùng nó."),

        challenge("chal_quiz_sdc_421"),

        h2("4. Ví dụ minh họa: job dựng lại"),
        p("Job chạy như một background worker, không nằm trong một request của API. Trạng thái của nó (version, cursor, status) nằm trong PostgreSQL để một job bị crash chạy tiếp thay vì bắt đầu lại từ đầu, miễn là các key mới vẫn còn tồn tại trong Redis:"),
        code("typescript", `
async function rebuild(version: number) {
  const watermark = await db.one("SELECT max(seq) AS w FROM progress_event");      // for the logs
  let cursor = 0;
  for (;;) {
    const batch = await db.query(
      "SELECT seq, user_id, week, points FROM progress_event WHERE seq > $1 ORDER BY seq LIMIT 5000", [cursor]);
    const pipeline = redis.pipeline();
    for (const e of batch) apply(pipeline, version, e);                             // same function as the consumer
    await pipeline.exec();
    if (batch.length) cursor = batch[batch.length - 1].seq;
    await jobs.saveCursor(version, cursor);

    const head = await db.one("SELECT max(seq) AS h FROM progress_event");
    if (cursor >= head.h) break;                                                    // caught up, past the watermark
    if ((await pgCpu()) > 0.6) await sleep(200);                                    // leave room for writes
  }
  await redis.set("lb:current", \`v\${version}\`);                                 // the switch: one write
  await jobs.markLive(version, cursor);                                             // consumer resumes after cursor
  log.info({ version, watermark: watermark.w, appliedSeq: cursor }, "leaderboard rebuilt");
}

function apply(p: ChainableCommander, version: number, e: ProgressEvent) {
  p.zincrby(\`lb:v\${version}:alltime\`, e.points, e.user_id);
  p.zincrby(\`lb:v\${version}:weekly:\${e.week}\`, e.points, e.user_id);
}`, "leaderboard-rebuild.worker.ts"),
        p("Đường đọc kiểm tra con trỏ và fallback sang snapshot. Lưu ý rằng một Redis bị mất cũng làm mất `lb:current`, nên một con trỏ bị thiếu nghĩa là \"rebuilding\" (đang dựng lại), không bao giờ là \"empty board\" (bảng trống):"),
        code("typescript", `
async function readBoard(board: string, n: number): Promise<BoardRead> {
  const live = await redis.get("lb:current");                // null after Redis was lost
  if (live) return { status: "ready", top: await redis.zrevrange(\`lb:\${live}:\${board}\`, 0, n - 1, "WITHSCORES") };
  const snap = await db.one("SELECT as_of_seq, top FROM leaderboard_snapshot WHERE board = $1", [board]);
  return { status: "rebuilding", asOfSeq: snap.as_of_seq, top: snap.top.slice(0, n) };
}`, "leaderboard.reader.ts"),

        h2("5. Watermark trên một trục thời gian"),
        p("Đây là lần dựng lại hôm Chủ nhật được làm đúng cách, với cùng log và cùng các lần ghi:"),
        code("text", `
seq:   1 ............................. 9,812,440 (W, head at start) ...... 9,819,352 (head at switch)
       |---- bulk copy: 1,963 batches of 5,000 ---|--- catch-up: 2 batches ---|
time:  10:02:05                                   10:05:12                    10:05:15  SET lb:current v9
live consumer:  until 10:05:15 -> ignores events (the rebuild will read them from the log)
                after 10:05:15 -> applies seq > 9,819,352, skips seq <= 9,819,352 (redeliveries)`, "rebuild #2, with catch-up"),
        p("Bước bàn giao là phần tinh tế. Nếu consumer tiếp tục áp dụng các event trực tiếp vào các key mới trong lúc dựng lại, lượt bắt kịp sẽ đọc chúng từ log lần nữa và đếm chúng hai lần. Nếu nó áp dụng chúng vào các key cũ, hoặc bị tạm dừng rồi khởi động lại từ vị trí mới nhất như hôm Chủ nhật, chúng sẽ bị mất ở lần chuyển đổi. Chọn một chủ sở hữu cho mỗi dải `seq` (lần dựng lại cho tới lúc chuyển đổi, consumer sau đó) loại bỏ cả hai thất bại."),

        h2("6. Thử thách: dựng lại mà không chặn, rồi chuyển đổi"),
        p("Thử thách đưa cho bạn một event log chỉ ghi thêm (append-only), một Redis giả có sorted set và một snapshot hằng giờ. Runner cho các bước dựng lại đan xen với các lần ghi của người học, các lần phân phối lại, các lần đọc, và một lần mất Redis thứ hai giữa chừng một lần dựng lại. Bạn viết `LeaderboardService`: các lô qua một cursor, key mới, đọc snapshot kèm một status, bắt kịp tới head đang di chuyển, một lần chuyển đổi, và các cập nhật trực tiếp bỏ qua mọi thứ đã được áp dụng."),
        challenge("chal_coding_sdc_422"),

        h2("7. Cách kiểm chứng"),
        bullets([
            "**Một buổi diễn tập dựng lại, có bấm giờ, trên staging với dữ liệu cỡ production.** Flush Redis của bảng xếp hạng rồi chạy job. Ghi lại thời gian tới lúc chuyển đổi (buổi diễn tập gần nhất của CodeDev: 200.000 người học, 3 phút 10 giây) và đưa nó vào bảng failure mode ở bài 13. Một buổi diễn tập không ai bấm giờ không cho bạn biết khoảng thời gian bảng bị cũ có chấp nhận được hay không.",
            "**Độ trễ ghi trong buổi diễn tập.** Chạy bài kiểm thử tải bình thường cho các lần ghi tiến độ cùng lúc. Đạt nếu p95 của lần ghi giữ trong vòng 10% so với baseline của nó (45 ms); nếu không, hãy giảm kích thước lô hoặc tăng khoảng tạm dừng.",
            "**Đối soát sau khi chuyển đổi.** Cùng truy vấn như bài 10: điểm của mọi người học bằng tổng các event tiến độ của họ. Sau đó cố ý ghi trong lúc dựng lại và kiểm tra riêng những người học đó: họ chính là những người mà một lượt bắt kịp bị thiếu sẽ làm mất.",
            "**Người đọc không bao giờ thấy một bảng dở dang.** Poll GET /leaderboard mỗi giây trong buổi diễn tập: mỗi câu trả lời hoặc là `rebuilding` với `asOfSeq` của snapshot, hoặc là `ready` với bảng hoàn chỉnh, không bao giờ là một bảng ready có các điểm top thấp hơn của snapshot.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Dựng lại vào các key đang dùng.** Người đọc thấy bảng được lấp đầy dần từ số không. Cách nhận ra: script dựng lại ghi vào đúng các tên key mà reader dùng.",
            "**Dừng ở watermark.** Các event được ghi trong lúc dựng lại bị mất. Cách nhận ra: vòng lặp kết thúc ở một `max(seq)` được đọc một lần, trước vòng lặp.",
            "**Vừa đưa event trực tiếp vào các key mới vừa bắt kịp từ log.** Mọi event được ghi trong lúc dựng lại bị đếm hai lần. Cách nhận ra: consumer có một nhánh \"đang dựng lại\" ghi vào version mới.",
            "**Một truy vấn khổng lồ, hoặc phân trang bằng OFFSET.** Cả hai đều làm PostgreSQL bão hòa, cách thứ hai càng nặng hơn sau mỗi trang. Cách nhận ra: `LIMIT ... OFFSET`, hoặc hoàn toàn không có `LIMIT`, trong một script phục hồi.",
            "**Cho rằng lần dựng lại chỉ cần hoàn tất một lần.** Redis có thể hỏng lần nữa trong lúc dựng lại. Cách nhận ra: một job chạy tiếp từ cursor của nó mà không kiểm tra rằng các key nó đang nạp vẫn còn tồn tại.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Một projection chỉ phục hồi được tốt ngang với quy trình dựng lại của nó: hãy dựng lại theo các lô có giới hạn từ nguồn dữ liệu gốc, vào các key mới, và đo nó trong một buổi diễn tập.",
            "Trong lúc dựng lại, người đọc nhận snapshot gần nhất kèm một status \"rebuilding\" tường minh; một bảng mới nhưng dở dang là sai, một bảng cũ có gắn nhãn là trung thực.",
            "Watermark kết thúc lượt sao chép hàng loạt, không kết thúc lần dựng lại: hãy bắt kịp tới head đang di chuyển, chuyển đổi bằng một lần ghi, và để consumer trực tiếp sở hữu mọi seq sau lần chuyển đổi.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Martin Fowler, Patterns of Distributed Systems: Write-Ahead Log và High-Water Mark - martinfowler.com/articles/patterns-of-distributed-systems/",
            "Tài liệu Redis: Redis persistence (RDB và AOF) - redis.io/docs/latest/operate/oss_and_stack/management/persistence/",
            "Tài liệu PostgreSQL: LIMIT and OFFSET (vì sao OFFSET vẫn đọc các hàng bị bỏ qua) - postgresql.org/docs/current/queries-limit.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết runbook phục hồi",
            "Hãy viết lại mục runbook \"Mất bảng xếp hạng\" của CodeDev trong tối đa 15 dòng: bạn phát hiện nó bằng cách nào (thiếu lb:current, cảnh báo đối soát), người đọc thấy gì trong lúc đó, lệnh khởi động lần dựng lại, hai con số bạn theo dõi (p95 của lần ghi, cursor so với head), làm sao bạn biết nó đã chuyển đổi, và lần đối soát bạn chạy sau đó. Rồi quyết định, bằng các con số từ một buổi diễn tập, xem có đáng bật AOF persistence trên Redis của bảng xếp hạng hay không."),
    ],
});
