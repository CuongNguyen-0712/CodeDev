// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Projection bảng xếp hạng từ event tiến độ",
    description:
        "Sau khi một lần deploy khởi động lại consumer của bảng xếp hạng, broker phân phối lại hai giờ event và điểm tuần tăng gấp đôi; các event được xử lý sau nửa đêm rơi vào sai tuần; và những người học bằng điểm nhau được xếp hạng theo user id. Bạn sẽ học cách xây bảng xếp hạng như một projection của các dữ kiện lưu trong PostgreSQL: quy tắc tính điểm được nêu rõ, idempotent theo event id, số thứ tự theo từng người học để giữ lại các event đến sai thứ tự, các bảng lấy tuần của event làm key, một quy tắc khi bằng điểm mà Redis không cho sẵn, và các phép kiểm tra chứng minh bảng khớp với nguồn dữ liệu gốc.",

    scenario: {
        role: "Kỹ sư backend sở hữu bảng xếp hạng của CodeDev",
        problem:
            "Thứ Hai, 08:10, tuần sau kỳ thi: bảng xếp hạng tuần tại https://app.codedev.test/leaderboard hiển thị Minh đứng đầu với 1.240 điểm; sổ cái điểm trong PostgreSQL ghi 620. Một lần deploy lúc 07:55 đã khởi động lại consumer của bảng xếp hạng trước khi nó ack hai giờ event, và broker phân phối lại tất cả. Cùng buổi sáng đó, hai người học báo rằng điểm họ kiếm được vào Chủ nhật lúc 23:58 lại được tính cho tuần mới, và một người học đạt 400 điểm trước Anh một giờ lại bị xếp dưới Anh. Yêu cầu R7 nói rằng thứ hạng có thể trễ tối đa 10 giây nhưng điểm không bao giờ được đếm hai lần.",
    },

    content: [
        h2("1. Sự cố: một consumer cộng bất cứ thứ gì nó nhận được"),
        p("Consumer chỉ dài vài dòng. Nó đọc event từ bus và cộng điểm vào hai sorted set của Redis:"),
        code("typescript", `
// leaderboard/consumer.ts (current)
bus.subscribe(["challenge.passed", "progress.updated"], async (event) => {
  const points = pointsFor(event);                              // challenge points, +10 lesson, +50 course
  if (points === 0) return;
  const week = isoWeek(new Date());                             // the week when we process it
  await redis.zincrby("lb:all-time", points, event.userId);
  await redis.zincrby(\`lb:week:\${week}\`, points, event.userId);
});`, "the consumer"),
        p("Và đây là bằng chứng, từ ba nguồn lẽ ra phải khớp nhau nhưng lại không khớp:"),
        code("text", `
consumer log, 07:55-07:57
  07:55:02 consumer restarted (deploy leaderboard@4.12.0), 2h of unacknowledged events
  07:55:03 redelivering 18,402 events from offset 3,118,200

redis> ZSCORE lb:week:2026-W45 u_minh          -> "1240"

SELECT sum(points) FROM points_ledger
 WHERE user_id = 'u_minh' AND week = '2026-W45'; -> 620

event e_88120  challenge.passed  u_lan  occurredAt=2026-11-08T23:58:41+07:00 (W45)  processed 2026-11-09T00:00:07 (W46)

redis> ZREVRANGE lb:week:2026-W45 0 2 WITHSCORES
1) "u_minh" 2) "1240"  3) "u_anh" 4) "400"  5) "u_alex" 6) "400"    <- u_alex reached 400 at 14:02, u_anh at 15:10`, "evidence"),

        h2("2. Đọc bằng chứng: bốn lỗi riêng biệt"),
        numbered([
            "**Đếm trùng.** Việc phân phối là at-least-once (ít nhất một lần): một consumer bị crash hoặc khởi động lại trước khi ack sẽ nhận lại đúng các event đó. `ZINCRBY` không idempotent, nên mỗi event được phân phối lại đã cộng điểm của nó thêm một lần nữa. Con số 1.240 của Minh đúng bằng 2 × 620.",
            "**Sai tuần.** Tuần được lấy từ đồng hồ lúc event được xử lý, không phải từ lúc người học kiếm được điểm. Bất kỳ sự chậm trễ nào (một lượng tồn đọng, một lần khởi động lại, một lần phát lại) đều đẩy điểm qua ranh giới tuần. Một lần dựng lại vào tháng sau sẽ đặt mọi event vào tuần hiện tại.",
            "**Bằng điểm thì xếp theo user id.** Redis sắp xếp các score bằng nhau theo chuỗi member (giảm dần với `ZREVRANGE`), nên `u_minh`, `u_anh` và `u_alex` được xếp theo tên, không phải theo ai tới đích trước.",
            "**Event đến sai thứ tự, hiện chưa lộ ra.** Các event của một người học có thể đến theo thứ tự khác với thứ tự chúng xảy ra (khác partition, một lần thử lại, một publisher chậm). Với điểm cộng dồn thì tổng cuối cùng vẫn ra đúng, nhưng bất kỳ quy tắc nào dựa vào thứ tự (\"chỉ áp dụng cái mới hơn\") đều hỏng, như mục tiếp theo cho thấy.",
        ]),

        h2("3. Ý tưởng cốt lõi: bảng xếp hạng là một projection"),
        p("Bảng xếp hạng là một **projection** (một read model): một cấu trúc được suy ra từ các dữ kiện nằm ở nơi khác, được tối ưu cho một truy vấn. Dữ kiện của CodeDev là các lượt vượt qua thử thách và các tài liệu tiến độ trong PostgreSQL (bài 3); projection biến các event của chúng thành những sorted set trả lời \"top 10 tuần này\" và \"thứ hạng của tôi là bao nhiêu\" trong vài micro giây. Vì là thứ dẫn xuất, nó có thể trễ (R7 cho phép 10 giây) và có thể bị vứt đi rồi dựng lại (bài 11). Điều nó không được làm là bịa ra điểm."),
        h3("Khi nào bạn không cần đến nó"),
        p("Ở quy mô nhỏ, hãy bỏ qua nó. `SELECT user_id, sum(points) FROM points_ledger WHERE week = $1 GROUP BY user_id ORDER BY 2 DESC LIMIT 10` với một index và một cache 10 giây trả lời top 10 với chi phí thấp. Projection xứng đáng có chỗ đứng với câu hỏi \"thứ hạng của tôi trong 200.000 người\" ở mỗi lượt xem trang, và với tải đọc sau một kỳ thi (bài 2), nơi một sorted set trả lời `ZREVRANK` trong O(log n) mà không chạm tới PostgreSQL."),
        h3("Quy tắc 1: nêu rõ quy tắc tính điểm"),
        p("Hãy viết chúng ra, vì projection, lần dựng lại và truy vấn đối soát đều phải tính ra cùng một thứ: một event `challenge.passed` có giá trị bằng `points` của nó (trình chấm bài ghi nhận một lượt vượt qua một lần cho mỗi người học và mỗi thử thách, bài 3); một event `progress.updated` có giá trị 10 khi `lessonPercent` là 100 và thêm 50 khi `coursePercent` là 100. Vì service tiến độ publish một event cho mỗi thay đổi thật và phần trăm không bao giờ giảm (bài 4), mỗi lần hoàn thành bài học và mỗi lần hoàn thành khóa học tạo ra đúng một event như vậy."),
        h3("Quy tắc 2: idempotent theo event id"),
        p("Mỗi event có một `eventId` duy nhất (id của hàng outbox). Projection ghi nhớ các id nó đã chấp nhận và bỏ qua lần phân phối thứ hai của cùng một id. Đây là khử trùng lặp ở phía consumer; nó xử lý việc phân phối lại, và chỉ phân phối lại mà thôi: ba event khác nhau mô tả cùng một thay đổi thì không thể sửa ở đây (đó là việc của producer trong bài 4)."),
        h3("Quy tắc 3: thứ tự theo từng người học bằng một số thứ tự"),
        p("Outbox đóng dấu mọi event của một người học bằng `learnerSeq`, một version theo từng người học: 1, 2, 3, ... không có khoảng hở. Projection giữ, cho mỗi người học, số thứ tự đã áp dụng gần nhất, và:"),
        bullets([
            "`learnerSeq` = số gần nhất + 1: áp dụng nó, rồi áp dụng mọi event đang chờ nối tiếp dãy số.",
            "`learnerSeq` > số gần nhất + 1: một event trước đó vẫn đang bay (in flight). Chấp nhận nó và **giữ nó lại** cho tới khi khoảng hở được lấp.",
            "`learnerSeq` <= số gần nhất, hoặc đã nằm trong hàng chờ: nó đã cũ hoặc xung đột. Bỏ qua nó vì đã cũ (stale).",
        ]),
        p("Vì sao không đơn giản là \"áp dụng nếu mới hơn\"? Quy tắc đó đúng khi mỗi event mang toàn bộ trạng thái mới (lần ghi cuối thắng). Event điểm thì mang delta. Nếu event 7 được áp dụng trước event 6 và high-water mark (mốc cao nhất) nhảy lên 7, event 6 khi đó trông như đã cũ và điểm của nó bị bỏ đi vĩnh viễn. Giữ event 7 lại giúp ý nghĩa của high-water mark luôn chính xác: mọi thứ cho tới mốc đó đều đã được tính. Sự chính xác đó được đền đáp hai lần: một khoảng hở còn mở trong nhiều phút là một cảnh báo chính xác (một người học cụ thể, một số thứ tự cụ thể bị thiếu), và một lần dựng lại có thể bắt đầu lại từ một điểm đã biết (bài 11). Chỉ giữ thứ tự theo từng người học: một thứ tự toàn cục sẽ tuần tự hóa cả consumer, còn thứ tự theo từng người học cho phép bạn chia partition luồng event theo `userId` và chạy các consumer song song."),
        h3("Quy tắc 4: các bảng lấy tuần của event làm key"),
        p("Tuần thuộc về dữ kiện, không thuộc về consumer: producer tính nó từ `occurredAt` (tuần ISO, theo múi giờ của nền tảng) và đặt nó vào event. Projection cộng điểm vào `all-time` và vào bảng của `event.week`. Một event đến muộn cập nhật bảng của tuần trước, điều đó là đúng; bảng của tuần hiện tại không bị ảnh hưởng."),
        h3("Quy tắc 5: nêu rõ thứ tự khi bằng điểm, rồi mới hiện thực nó"),
        p("Quy tắc sản phẩm của CodeDev: khi bằng điểm, người học có điểm trên bảng đó thay đổi sớm hơn sẽ xếp cao hơn. Redis sẽ không làm việc này cho bạn, vì các member có score bằng nhau được sắp xếp theo tên. Có hai cách hiện thực: sắp xếp các trường hợp bằng điểm trong ứng dụng sau khi đọc một dải, hoặc gộp tiêu chí phân định vào score để sorted set tự làm việc đó:"),
        code("text", `
score = points * 10^10 + (10^10 - 1 - tick)       tick = a counter that goes up each time an event is applied

points 400, tick 1,882   ->  4,009,999,998,117
points 400, tick 2,054   ->  4,009,999,997,945     (lower: reached 400 later)
displayed points = floor(score / 10^10)`, "a composite score"),
        p("Hãy kiểm tra phạm vi trước khi dựa vào nó: score của sorted set là số thực 64-bit, chính xác với số nguyên tới 2^53 (khoảng 9 × 10^15), nên cách mã hóa này chính xác tới 900.000 điểm và 10^10 tick. Hãy ghi giới hạn đó vào code ngay cạnh công thức."),

        challenge("chal_quiz_sdc_231"),

        h2("4. Ví dụ minh họa: áp dụng một event một cách nguyên tử trong Redis"),
        p("Trên production, trạng thái theo từng người học phải nằm cạnh các bảng, nếu không một lần crash giữa \"cập nhật bảng\" và \"ghi nhớ số thứ tự\" sẽ đưa lỗi đếm trùng quay lại. Một script Lua chạy nguyên tử trong Redis, nên phép kiểm tra và các lần cập nhật diễn ra cùng nhau. Nó chỉ áp dụng một event khi đó là event kế tiếp của người học; consumer giữ lại các event báo có khoảng hở và thử lại chúng khi event bị thiếu đã được áp dụng:"),
        code("javascript", `
// apply-event.lua, loaded with SCRIPT LOAD and called with EVALSHA
// KEYS[1] lb:seq:{userId}   KEYS[2] lb:all-time   KEYS[3] lb:week:{week}   KEYS[4] lb:tick
// ARGV[1] learnerSeq        ARGV[2] points        ARGV[3] userId
const script = \`
local last = tonumber(redis.call('GET', KEYS[1]) or '0')
local seq = tonumber(ARGV[1])
if seq <= last then return 'stale' end
if seq > last + 1 then return 'gap' end
redis.call('SET', KEYS[1], seq)
local points = tonumber(ARGV[2])
if points > 0 then
  local tick = redis.call('INCR', KEYS[4])
  for i = 2, 3 do
    local old = tonumber(redis.call('ZSCORE', KEYS[i], ARGV[3]) or '0')
    local total = math.floor(old / 1e10) + points
    redis.call('ZADD', KEYS[i], total * 1e10 + (1e10 - 1 - tick), ARGV[3])
  end
end
return 'applied'\`;

// consumer: dedup by sequence in Redis, hold back gaps in memory (and alert when one stays open)
async function onEvent(e) {
  const result = await redis.evalsha(sha, 4, \`lb:seq:\${e.userId}\`, "lb:all-time", \`lb:week:\${e.week}\`, "lb:tick",
                                     e.learnerSeq, pointsFor(e), e.userId);
  if (result === "gap") waiting.hold(e);                       // re-tried after the previous learnerSeq is applied
  else if (result === "applied") await waiting.releaseNext(e.userId, onEvent);
  // "stale": a redelivery of something already applied, or a conflicting duplicate; ack and move on
}`, "apply-event.lua and the consumer"),
        p("Hãy để ý rằng phép kiểm tra số thứ tự cũng khử trùng lặp: một event được phân phối lại có `learnerSeq` đã được áp dụng, nên nó trả về `stale` mà không cần một tập event id riêng. Giữ thêm một tập id (với TTL dài hơn cửa sổ phân phối lại của broker) sẽ bắt được trường hợp còn lại, khi một lần phân phối lại đến trong lúc bản gốc vẫn đang chờ trong bộ đệm khoảng hở. Trong Redis Cluster, mọi key của một lệnh gọi phải hash vào cùng một slot; hãy dùng một hash tag như `{lb}` trong tên key, hoặc giữ bảng xếp hạng trên một instance (vài chục MB, bài 2). Redis Patterns trình bày sâu về sorted set và score có version."),
        p("Trong thử thách, bạn xây cùng projection đó trong bộ nhớ, không có Redis, để mọi quy tắc đều do bạn làm cho đúng: validate các event không đáng tin, khử trùng lặp theo id, số thứ tự theo từng người học với một bộ đệm chờ, quy tắc tính điểm, bảng tuần và bảng toàn thời gian, và thứ tự khi bằng điểm. Runner đưa vào các lô event (có phân phối lại, khoảng hở và event không hợp lệ) và in ra top N cùng thứ hạng của vài người học sau mỗi lô."),
        challenge("chal_coding_sdc_232"),

        h2("5. Cách kiểm chứng projection"),
        bullets([
            "**Bài kiểm thử phát lại.** Áp dụng một ngày event đã ghi lại, rồi áp dụng tất cả thêm lần nữa: các bảng phải giống hệt. Đây là bài kiểm thử lẽ ra đã bắt được sự cố hôm thứ Hai.",
            "**Bài kiểm thử xáo trộn.** Xáo trộn các event (giữ cả bản trùng lặp) rồi áp dụng chúng: các bảng cuối cùng phải giống như khi áp dụng đúng thứ tự, và `waiting` phải bằng 0 ở cuối.",
            "**Đối soát với nguồn dữ liệu gốc.** Một job theo lịch so sánh một mẫu người học (và luôn gồm top 100) với sổ cái điểm trong PostgreSQL và báo cáo sai lệch (Data Consistency & Event-Driven Patterns, phần đối soát):",
        ]),
        code("sql", `
-- expected weekly points for the top 100 shown on the board (user ids passed from Redis)
SELECT user_id, sum(points) AS expected
FROM points_ledger
WHERE week = '2026-W45' AND user_id = ANY($1)
GROUP BY user_id;
-- compare with floor(ZSCORE(lb:week:2026-W45, user_id) / 1e10); any difference is drift: alert and rebuild`, "reconciliation"),
        bullets([
            "**Độ trễ và khoảng hở dưới dạng metric.** `leaderboard_lag_seconds` (thời điểm hiện tại trừ `occurredAt` của event được áp dụng gần nhất, R7: dưới 10 giây ở p95) và `leaderboard_waiting_events` (bị giữ lại vì một khoảng hở). Một khoảng hở mở quá vài phút nghĩa là có một event bị mất hoặc bị kẹt: hãy tìm nó trong outbox theo người học và số thứ tự, hoặc dựng lại người học đó từ PostgreSQL.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Phép tăng không idempotent trên một luồng at-least-once.** Cách nhận ra: `ZINCRBY` (hoặc `UPDATE ... SET points = points + $1`) trong một consumer không có kiểm tra event id hay số thứ tự; score là bội số chính xác của sổ cái sau một lần khởi động lại.",
            "**\"Chỉ áp dụng cái mới hơn\" với event delta.** Cách nhận ra: một phép kiểm tra version đẩy high-water mark nhảy tới event mới nhất, và điểm bị thiếu đúng bằng các event đến muộn.",
            "**Dùng thời điểm xử lý thay cho thời điểm của event.** Cách nhận ra: `new Date()` trong một consumer đang quyết định một dữ kiện thuộc tuần, ngày hay bucket nào; điểm gần nửa đêm bị tính vào sai kỳ, và một lần dựng lại đặt mọi thứ vào tuần hiện tại.",
            "**Cho rằng Redis xếp các trường hợp bằng điểm theo cách sản phẩm muốn.** Cách nhận ra: yêu cầu không có quy tắc khi bằng điểm, hoặc có nhưng không được kiểm thử bằng cách đảo thứ tự hai người học đạt cùng một score.",
            "**Một projection không có đường quay về sự thật.** Cách nhận ra: không có job đối soát, không có quy trình dựng lại, và không có metric cho độ trễ hay khoảng hở; sai lệch do người học phát hiện, như hôm thứ Hai.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Bảng xếp hạng là một projection của các dữ kiện trong PostgreSQL: nó có thể trễ (R7: 10 giây) và có thể được dựng lại, nhưng nó phải tính đúng theo quy tắc tính điểm đã nêu và không bao giờ đếm một dữ kiện hai lần.",
            "Hãy làm cho nó idempotent theo event id, áp dụng event của mỗi người học theo thứ tự learnerSeq (giữ lại khi có khoảng hở thay vì nhảy cóc), lấy tuần của event làm key cho bảng tuần, và hiện thực quy tắc khi bằng điểm một cách tường minh (sắp xếp trong ứng dụng hoặc một score tổng hợp).",
            "Hãy chứng minh nó bằng bài kiểm thử phát lại và xáo trộn, đối soát nó với sổ cái điểm, và theo dõi độ trễ cùng các event đang chờ để sai lệch và khoảng hở được phát hiện bằng cảnh báo chứ không phải bởi người học.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis, Sorted sets và ZRANGE (thứ tự của các score bằng nhau) - redis.io/docs/latest/develop/data-types/sorted-sets/",
            "Martin Fowler, Patterns of Distributed Systems - martinfowler.com/articles/patterns-of-distributed-systems/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Hãy lấy một event consumer bạn biết và chạy bài kiểm thử phát lại: đưa cho nó cùng một giờ event hai lần trong môi trường staging rồi diff kết quả. Sau đó, với từng phần trạng thái nó giữ, hãy viết ra các lần cập nhật của nó có idempotent không, đồng hồ nào quyết định bucket thời gian của nó, và bạn sẽ dựng lại nó từ nguồn dữ liệu gốc bằng cách nào."),
    ],
});
