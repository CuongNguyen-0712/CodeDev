// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cache bị sai lệch & event trùng lặp: khi event đến muộn ghi đè điểm số mới",
    description:
        "Trong lần deploy sáng thứ Hai, người học thấy điểm số của mình trên bảng xếp hạng CodeDev đi lùi trong khi PostgreSQL vẫn giữ tổng điểm đúng. Hãy xử lý sự cố như kỹ sư trực: đọc log của consumer, API bảng xếp hạng, learner_score, Redis MONITOR và code của consumer, đưa ra một giả thuyết, loại trừ \"Redis mất dữ liệu\" và lệch đồng hồ, chọn một bản sửa chịu được việc gửi lại, đảo thứ tự và khởi động lại, rồi chứng minh nó bằng một bài kiểm thử phát lại và một bước kiểm tra sai lệch so với nguồn dữ liệu gốc.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev",
        problem:
            "Thứ Hai, 10:07 UTC. Bộ phận hỗ trợ chuyển tiếp ba ticket trong năm phút: \"điểm của tôi tự giảm\". Một người học, u_2041, đính kèm hai ảnh chụp màn hình của https://app.codedev.test/leaderboard: 1310 điểm và thứ hạng 212 lúc 10:00:04, 1240 điểm và thứ hạng 231 hai giây sau đó, không có bài nộp mới nào ở giữa. Trang admin, vốn đọc learner_score trong PostgreSQL, vẫn hiện 1310. Bảng xếp hạng là một sorted set Redis được cập nhật bởi một queue consumer, và consumer vừa được deploy lại lúc 10:00.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là kịch bản của khóa học. Nó kết hợp những gì bạn đã xây dựng ở chương 3: một bảng xếp hạng bằng sorted set (bài 3.1), các event điểm số có phiên bản (bài 3.2) và event log mà bạn có thể dựng lại từ đó (bài 3.3). Điểm khác là lần này không ai viết bước kiểm tra phiên bản, và bug chỉ lộ ra khi queue làm một việc mà nó được phép làm."),
        p("Pipeline là pipeline đơn giản từ các bài trước. Khi một bài nộp đạt, API cập nhật dòng của người học trong PostgreSQL và ghi một dòng outbox trong cùng transaction; một relay publish nó dưới dạng message **score.updated**; các worker **lb-consumer** (có ba worker) đọc queue và cập nhật Redis:"),
        code("sql", `
-- in the submission transaction (PostgreSQL is the source of truth)
UPDATE learner_score
   SET total = total + $2, version = version + 1, updated_at = now()
 WHERE user_id = $1
RETURNING total, version;

INSERT INTO outbox (event_id, type, payload)
VALUES ($3, 'score.updated', jsonb_build_object('userId', $1, 'total', $4, 'version', $5));`, "api: award points"),
        p("Trước khi thay đổi bất cứ thứ gì, hãy **chứng minh** chuyện gì đã xảy ra. Khi trực, bằng chứng cho bạn biết một bản sửa phải giữ nguyên những gì và làm sao bạn biết nó đã hiệu quả. Mục tiêu của bài này là phương pháp, áp dụng cho một loại bug mà mọi cache chạy theo event sớm muộn đều gặp."),

        h2("2. Bộ bằng chứng"),
        p("Bốn mảnh bằng chứng được thu thập trong hai mươi phút đầu. Bài trắc nghiệm nhắc tới chúng theo chữ cái."),
        h3("A. Log của consumer"),
        code("text", `
# learner u_2041
10:00:01.204 consumer-1 recv evt_a91 user=u_2041 total=1180 v=16 attempt=1
10:00:01.209 consumer-1 ZADD lb:global 1180 u_2041, ack evt_a91
10:00:01.958 consumer-1 recv evt_b07 user=u_2041 total=1240 v=17 attempt=1
10:00:01.962 consumer-1 ZADD lb:global 1240 u_2041
10:00:01.963 consumer-1 SIGTERM (deploy 2026.10.26-2): exiting, not acked: evt_b07
10:00:03.115 consumer-2 recv evt_c55 user=u_2041 total=1310 v=18 attempt=1
10:00:03.118 consumer-2 ZADD lb:global 1310 u_2041, ack evt_c55
10:00:05.401 consumer-2 recv evt_b07 user=u_2041 total=1240 v=17 attempt=2 (redelivered: ack deadline 3 s passed)
10:00:05.405 consumer-2 ZADD lb:global 1240 u_2041, ack evt_b07

# learner u_3307
10:00:03.402 consumer-3 recv evt_e40 user=u_3307 total=1025 v=10 published=10:00:03.390 (api-2) attempt=1
10:00:03.420 consumer-3 ZADD lb:global 1025 u_3307, ack evt_e40
10:00:03.588 consumer-2 recv evt_e31 user=u_3307 total=990 v=9 published=10:00:02.731 (api-1) attempt=1
10:00:03.591 consumer-2 ZADD lb:global 990 u_3307, ack evt_e31`, "lb-consumer, 2026-10-26, times in UTC"),
        h3("B. API bảng xếp hạng và PostgreSQL"),
        code("text", `
10:00:04.010 GET /leaderboard/me (u_2041) -> {"score":1310,"rank":212}
10:00:06.230 GET /leaderboard/me (u_2041) -> {"score":1240,"rank":231}

SELECT user_id, total, version FROM learner_score WHERE user_id IN ('u_2041', 'u_3307');
 user_id | total | version
 u_2041  |  1310 |      18
 u_3307  |  1025 |      10`, "api.codedev.test access log, then psql"),
        h3("C. Redis MONITOR và INFO"),
        code("text", `
1793008801.209000 [0 10.0.3.21:51022] "ZADD" "lb:global" "1180" "u_2041"
1793008801.962000 [0 10.0.3.21:51022] "ZADD" "lb:global" "1240" "u_2041"
1793008803.118000 [0 10.0.3.22:40318] "ZADD" "lb:global" "1310" "u_2041"
1793008803.420000 [0 10.0.3.23:38804] "ZADD" "lb:global" "1025" "u_3307"
1793008803.591000 [0 10.0.3.22:40318] "ZADD" "lb:global" "990" "u_3307"
1793008805.405000 [0 10.0.3.22:40318] "ZADD" "lb:global" "1240" "u_2041"

$ redis-cli INFO server | grep uptime_in_seconds
uptime_in_seconds:1843215`, "redis-cli MONITOR on the primary, captured for 60 s by the deploy check from 10:00:00, filtered on lb:global"),
        h3("D. Consumer"),
        code("typescript", `
// workers/leaderboard-consumer.ts
queue.consume("score.updated", { prefetch: 10, ackDeadlineSeconds: 3 }, async (msg) => {
  const event = JSON.parse(msg.body) as ScoreUpdated; // { eventId, userId, total, version }
  await redis.zadd("lb:global", event.total, event.userId);
  await msg.ack();
});`, "leaderboard-consumer.ts"),

        h2("3. Đọc bằng chứng"),
        p("Đọc mỗi mảnh theo những gì nó **cho thấy**, không theo những gì bạn chờ đợi. Mỗi mảnh một dòng:"),
        bullets([
            "**A** cho thấy hai câu chuyện riêng biệt. Với u_2041, consumer-1 ghi phiên bản 17, bị lần deploy kill trước khi kịp ack, và queue gửi lại cùng message đó (attempt=2) cho consumer-2 *sau khi* phiên bản 18 đã được ghi. Với u_3307, hai consumer nhận hai event khác nhau song song và event cũ hơn (phiên bản 9) xong sau cùng.",
            "**B** cho thấy triệu chứng (1310 rồi 1240) và nguồn dữ liệu gốc: PostgreSQL giữ 1310 ở phiên bản 18 và 1025 ở phiên bản 10. Database đúng; cache bị sai lệch.",
            "**C** cho thấy Redis thực thi đúng các lần ghi trong A, theo đúng thứ tự đó, đóng dấu thời gian bằng đồng hồ của chính nó. Uptime khoảng 21 ngày cho thấy bản thân Redis không khởi động lại.",
            "**D** cho thấy một consumer không bao giờ so sánh gì cả. Nó ghi bất cứ thứ gì đến và ack sau khi ghi.",
        ]),
        callout("warning", "MONITOR là công cụ chẩn đoán, không phải dashboard",
            "MONITOR stream mọi lệnh server thực thi và tốn một phần đáng kể throughput trong lúc chạy. Bước kiểm tra deploy chạy nó một phút rồi dừng; đừng bao giờ để nó chạy mãi, và hãy lọc dữ liệu thu được trước khi chia sẻ, vì nó chứa mọi giá trị được ghi, kể cả dữ liệu session. Với số liệu production thường trực, hãy dùng INFO, SLOWLOG và metric của riêng bạn (bài 4.3)."),

        h2("4. Giả thuyết: last write wins trên một stream không có thứ tự"),
        p("Ghép các dữ kiện lại và bạn có một cơ chế với hai tác nhân kích hoạt. Queue hứa hẹn gửi **at-least-once** và, với nhiều consumer, **không có thứ tự**. Consumer áp dụng event theo kiểu **last write wins**. Lần theo nó với u_2041:"),
        numbered([
            "consumer-1 nhận evt_b07 (phiên bản 17) và chạy ZADD 1240. Lần deploy gửi SIGTERM trước khi ack.",
            "consumer-2 nhận evt_c55 (phiên bản 18) và chạy ZADD 1310. Bảng xếp hạng đúng trong hai giây.",
            "Hạn ack của evt_b07 trôi qua. Queue làm đúng điều nó hứa và gửi lại message đó.",
            "consumer-2 chạy ZADD 1240. ZADD trên một phần tử đã tồn tại sẽ thay score của nó, nên giờ phiên bản 17 nằm đè lên phiên bản 18.",
        ]),
        p("u_3307 thì không cần gửi lại chút nào: hai event khác nhau, mỗi event được gửi một lần, xong sai thứ tự vì hai consumer làm việc song song. Một giả thuyết tốt giải thích **toàn bộ** bằng chứng: id lặp lại trong A, thứ tự ghi trong C, thứ hạng tụt trong B, dòng đúng trong PostgreSQL và thời điểm của lần deploy. Giả thuyết này làm được. Ghi một tổng điểm là idempotent, nên riêng một message trùng lặp thì không gây hại; thứ làm hỏng nó là một message trùng lặp, hay bất kỳ event nào, đến *sau* một event mới hơn."),
        h3("Loại trừ những giả thuyết sai nhưng hấp dẫn"),
        bullets([
            "**\"Redis mất dữ liệu.\"** Một lần khởi động lại nạp lại một snapshot cũ sẽ cho thấy uptime nhỏ và sẽ đưa nhiều key về trạng thái cũ cùng lúc. C cho thấy uptime 21 ngày và một lệnh ZADD 1240 rõ ràng lúc 10:00:05.405 từ địa chỉ của consumer-2. Redis lưu đúng những gì nó được bảo. Persistence là một rủi ro có thật (bài 4.3), chỉ là không phải lần này.",
            "**\"Lệch đồng hồ giữa các server.\"** api-1 và api-2 hoàn toàn có thể lệch nhau vài trăm mili giây, nhưng không gì trong pipeline đọc các đồng hồ đó: consumer bỏ qua published, và Redis thực thi lệnh theo thứ tự đến, không theo timestamp nào của client. Đồng bộ NTP sẽ không thay đổi gì. Sắp thứ tự theo giờ đồng hồ chính là điều bạn phải *tránh* trong bản sửa, chính vì đồng hồ bị lệch.",
            "**\"Queue bị hỏng.\"** Gửi lại sau khi thiếu ack là hợp đồng của queue, và gửi song song khi có nhiều consumer cũng vậy. Chuyển sang một queue \"đảm bảo exactly once\" thường chỉ dời việc khử trùng lặp sang chỗ khác chứ không xóa bỏ nhu cầu đó.",
        ]),

        h2("5. Chọn bản sửa"),
        p("Viết ra các yêu cầu từ bằng chứng và từ tính năng, trước khi viết code:"),
        bullets([
            "Một message được gửi hai lần thay đổi bảng xếp hạng nhiều nhất một lần.",
            "Một event cũ hơn event đã được áp dụng cho người học đó không bao giờ thay đổi điểm số.",
            "Một event mới hơn vẫn được áp dụng ngay cả khi tổng điểm của nó **thấp hơn**: một lần hiệu chỉnh của admin sau khi xem xét đạo văn là một lần giảm hợp lệ.",
            "Cơ chế bảo vệ sống sót qua lần khởi động lại consumer và hoạt động trên cả ba consumer.",
            "Bộ nhớ Redis dành cho cơ chế bảo vệ có giới hạn.",
        ]),
        p("Kiểm tra từng phương án với danh sách này, không chỉ với \"u_2041 đã được sửa\":"),
        bullets([
            "**Chỉ khử trùng lặp theo eventId.** Sửa được u_2041, không sửa được u_3307: evt_e31 và evt_e40 là hai event khác nhau. Không đạt yêu cầu 2.",
            "**Chỉ cho điểm số tăng (ZADD với cờ GT, hoặc max(current, total)).** Trông đúng với sự cố này và âm thầm bỏ mọi lần hiệu chỉnh. Không đạt yêu cầu 3.",
            "**Giữ một Set các id đã thấy trong tiến trình consumer.** Mỗi consumer chỉ thấy phần của riêng nó, và chính lần deploy gây ra sự cố xóa sạch nó. Không đạt yêu cầu 4.",
            "**So sánh timestamp published.** Hai host API, hai đồng hồ. Nó chạy được cho tới khi độ lệch lớn hơn khoảng cách giữa hai lần nộp bài. Phiên bản từ learner_score là bộ đếm của một dòng trong một database: nó sắp thứ tự các event của một người học mà không cần đồng hồ nào.",
            "**Một consumer, hoặc chia partition queue theo userId.** Giảm việc đảo thứ tự giữa các consumer và đáng để làm, nhưng một lần khởi động lại vẫn gửi lại một message cũ sau khi một message mới hơn đã được xử lý. Có ích, nhưng không đủ.",
        ]),
        p("Bản sửa đáp ứng cả năm yêu cầu kết hợp hai bước kiểm tra trả lời hai câu hỏi khác nhau, với toàn bộ trạng thái nằm trong Redis:"),
        numbered([
            "**Đây có phải lại cùng một message không?** Giữ một marker **lb:seen:<eventId>** cho mỗi event đã xử lý, với TTL dài hơn khoảng thời gian dài nhất mà queue có thể gửi lại một message. Queue của chúng ta giữ một message chưa được ack tối đa 24 giờ, nên marker sống 48 giờ. Không có TTL, bạn giữ một key cho mỗi event mãi mãi; với TTL ngắn hơn khoảng thời gian gửi lại, một lần gửi lại muộn sẽ lọt qua.",
            "**Message này có cũ hơn thứ tôi đã có không?** Giữ phiên bản được áp dụng gần nhất của từng người học (một hash **lb:version**, field userId) và chỉ áp dụng một event nếu phiên bản của nó cao hơn. Bằng hoặc thấp hơn là cũ: để yên điểm số.",
            "Đánh dấu event là đã xử lý dù nó được áp dụng hay bị coi là cũ, và đếm cả hai kết quả trong metric: số trùng lặp vọt lên khi deploy, số event cũ cho thấy mức đảo thứ tự.",
        ]),
        p("Khi đã có bước kiểm tra phiên bản, riêng một bản trùng lặp của tổng điểm không thể gây hại. Marker id vẫn đáng giá: nó phân biệt việc gửi lại với việc đảo thứ tự trong metric của bạn, và nó bảo vệ mọi side effect không idempotent của consumer, như một lệnh ZINCRBY trên bảng tuần hay một thông báo \"bạn vừa lên hạng\"."),
        p("Các bước kiểm tra và ghi không được xen kẽ với một consumer khác đang xử lý cùng người học, nên trên production chúng chạy như một Lua script, được Redis thực thi atomic:"),
        code("typescript", `
// workers/apply-score.ts (ioredis)
const APPLY_SCORE = \`
-- KEYS[1] lb:seen:<eventId>  KEYS[2] lb:version  KEYS[3] lb:global
-- ARGV[1] userId  ARGV[2] version  ARGV[3] total  ARGV[4] seen TTL (seconds)
if redis.call("EXISTS", KEYS[1]) == 1 then return "duplicate" end
local stored = tonumber(redis.call("HGET", KEYS[2], ARGV[1]) or "0")
local outcome = "stale"
if tonumber(ARGV[2]) > stored then
  redis.call("ZADD", KEYS[3], ARGV[3], ARGV[1])
  redis.call("HSET", KEYS[2], ARGV[1], ARGV[2])
  outcome = "applied"
end
redis.call("SET", KEYS[1], "1", "EX", ARGV[4])
return outcome\`;

const SEEN_TTL_SECONDS = 48 * 60 * 60; // queue redelivers for up to 24 h

redis.defineCommand("applyScore", { numberOfKeys: 3, lua: APPLY_SCORE });

queue.consume("score.updated", { prefetch: 10, ackDeadlineSeconds: 3 }, async (msg) => {
  const event = parseScoreUpdated(msg.body); // validates eventId, userId, total, version
  if (event === null) return msg.deadLetter();
  const outcome: string = await (redis as any).applyScore(
    \`lb:seen:\${event.eventId}\`, "lb:version", "lb:global",
    event.userId, event.version, event.total, SEEN_TTL_SECONDS,
  );
  metrics.increment("lb_events_total", { outcome }); // applied | duplicate | stale
  await msg.ack();
});`, "apply-score.ts"),
        callout("info", "Redis Cluster và script",
            "Khi Redis chạy dạng cluster, một script chỉ được đụng tới các key trong một hash slot. Nếu bạn chuyển sang Cluster, hãy cho ba key một hash tag chung, ví dụ {lb}:seen:<eventId>, {lb}:version và {lb}:global. Trên một primary duy nhất có replica, như ở đây, các tên thông thường vẫn chạy được."),
        p("Còn hai việc thuộc về bản sửa. Việc **dựng lại** từ bài 3.3 phải dựng lại lb:version cùng với lb:global, từ cùng các dòng của learner_score, nếu không event đầu tiên sau lần dựng lại sẽ được so sánh với một phiên bản không còn tồn tại. Và các marker tốn bộ nhớ: với khoảng 100 byte cho mỗi key nhỏ (đo bằng MEMORY USAGE trên phiên bản của bạn), 300.000 event mỗi ngày được giữ 48 giờ là cỡ 60 MB."),

        challenge("chal_quiz_rdp_411"),

        h2("6. Thử thách: phát lại sự cố"),
        p("Code runner không có Redis, nên file thử thách mang theo model Redis in-memory được dùng xuyên suốt khóa học này. Những gì quan trọng với thử thách này:"),
        bullets([
            "**FakeRedis** cài đặt các lệnh bạn cần với ngữ nghĩa của Redis: SET với ex và nx, EXISTS, HSET và HGET, ZADD (thay score), ZSCORE, ZREVRANGE. Giá trị là string. Việc hết hạn là lazy và theo một **đồng hồ giả**, nên 48 giờ trôi qua trong một micro giây.",
            "**Runner** chạy một chuỗi gửi message theo kịch bản: các lần gửi, các lần khởi động lại consumer (một object ScoreConsumer mới trên cùng Redis) và các lần nhảy đồng hồ. Trùng lặp, đảo thứ tự và một lần gửi lại muộn đều có trong các kịch bản.",
            "**Output** là thứ một kỹ sư trực muốn có: khi bật trace, kết quả và ZSCORE sau mỗi bước; sau đó là số lượng theo từng kết quả, top 10, độ sai lệch so với PostgreSQL và số marker lb:seen còn sống.",
        ]),
        p("Hãy chạy code khởi đầu trước và đọc trace của nó: bạn sẽ thấy ZSCORE giảm, cùng bằng chứng như MONITOR. Script là một hàm, nên không có Lua: một runner đơn luồng cho bạn tính atomic mà một Lua script mang lại trên production."),
        challenge("chal_coding_rdp_412"),

        h2("7. Cách kiểm chứng bản sửa"),
        p("\"Bảng xếp hạng giờ trông đúng rồi\" không phải là kiểm chứng: nó cũng trông đúng trong hai giây trong lúc sự cố. Hãy kiểm chứng so với nguồn dữ liệu gốc, bằng thứ gì đó đếm được:"),
        bullets([
            "**Một bài kiểm thử phát lại.** Đưa các lần gửi đã ghi log trong A cho consumer, theo đúng thứ tự trong log, với một lần khởi động lại ở chỗ lần deploy xảy ra, trên một Redis rỗng. Assert rằng ZSCORE bằng learner_score.total với mỗi người học. Nó thất bại với consumer đã được đưa lên, qua sau bản sửa, và cũng thất bại với một bản sửa giữ trạng thái trong bộ nhớ tiến trình.",
            "**Một bước kiểm tra sai lệch trên production.** Cứ vài phút, một job lấy mẫu người học, đọc ZSCORE lb:global và learner_score.total, và báo cáo những chỗ không khớp. Cho phép một độ trễ ngắn với các event đang trên đường đi; cảnh báo với những chỗ không khớp kéo dài. Đây là bước kiểm tra lẽ ra đã phát hiện sự cố trước bộ phận hỗ trợ.",
            "**Metric theo kết quả.** lb_events_total theo kết quả: duplicate nên vọt lên trong lúc deploy rồi trở về gần 0, stale cho thấy các consumer gặp bao nhiêu lần đảo thứ tự. Một đợt applied tăng vọt mà không có lưu lượng tương ứng trong API là một dấu hiệu đáng ngờ riêng.",
            "**Thói quen giữ TTL cho marker.** TTL lb:seen:<some id> trả về một số dương (không bao giờ là -1), và số marker chững lại sau hai ngày thay vì tăng mãi.",
        ]),
        code("sql", `
-- drift check: learners whose cached score differs from the database
-- (run the Redis side with ZMSCORE lb:global <ids...> for the same sample)
SELECT user_id, total, version
  FROM learner_score
 WHERE user_id = ANY($1)   -- the sampled ids
 ORDER BY user_id;`, "drift-check.sql"),
        p("Cuối cùng, sửa chữa thiệt hại. Sửa consumer chặn được sai lệch mới; nó không sửa lại những người học đã bị lùi điểm. Cách sửa chữa là việc dựng lại từ bài 3.3, chạy một lần sau khi bản sửa được deploy, rồi chạy bước kiểm tra sai lệch."),

        h2("8. Lỗi thường gặp với event trùng lặp và event đến muộn"),
        bullets([
            "**Cho rằng việc gửi là exactly-once.** Hầu hết queue hứa at-least-once, và chỉ cần một lần deploy là đủ. Cách nhận ra: tìm trong log của consumer attempt=2 hoặc một cờ gửi lại quanh mỗi lần deploy.",
            "**Coi khử trùng lặp là sắp thứ tự.** Một marker id chặn cùng một message hai lần, không chặn một message cũ hơn một lần. Cách nhận ra: một bài kiểm thử với hai event khác nhau cho một người học được gửi theo thứ tự mới nhất trước.",
            "**Sửa triệu chứng bằng \"điểm số chỉ tăng\".** Nó che giấu sự cố này và làm mất mọi lần hiệu chỉnh. Cách nhận ra: một bài kiểm thử trong đó phiên bản mới hơn có tổng điểm thấp hơn.",
            "**Giữ trạng thái khử trùng lặp trong tiến trình consumer.** Nó riêng cho từng instance và mất đi sau mỗi lần khởi động lại. Cách nhận ra: chạy bài phát lại với một lần khởi động lại ở giữa.",
            "**Marker không có TTL, hoặc có TTL ngắn hơn thời gian gửi lại.** Trường hợp đầu làm bộ nhớ Redis tăng mãi, trường hợp sau để các bản trùng lặp muộn lọt qua. Cách nhận ra: TTL trên một marker, và tuổi gửi lại tối đa của queue trong cấu hình của nó.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Gửi at-least-once cộng với các consumer song song nghĩa là event trùng lặp và event sai thứ tự là chuyện bình thường; một consumer ghi theo last write wins biến chúng thành một bảng xếp hạng đi lùi.",
            "Hai bước kiểm tra, cả hai trong Redis và trong một bước atomic: một marker id với TTL dài hơn khoảng thời gian gửi lại, và một phiên bản cho từng người học lấy từ nguồn dữ liệu gốc. Chỉ áp dụng phiên bản mới hơn, ngay cả khi tổng điểm thấp hơn.",
            "Kiểm chứng so với PostgreSQL: một bài kiểm thử phát lại có khởi động lại, một bước kiểm tra sai lệch trên production, và metric theo kết quả; sau đó dựng lại một lần để sửa cho những người học đã bị sai lệch.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis: Sorted sets (ZADD and its NX, XX, GT, LT options) - https://redis.io/docs/latest/develop/data-types/sorted-sets/",
            "Tài liệu Redis: Scripting with Lua (thực thi atomic, các key nằm trong một slot khi chạy cluster) - redis.io/docs/latest/develop/interact/programmability/eval-intro/",
            "Tài liệu Redis: MONITOR (và cái giá của nó) - redis.io/docs/latest/commands/monitor/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết runbook dựng lại bảng xếp hạng",
            "Viết runbook mà một kỹ sư trực sẽ làm theo lúc 3 giờ sáng khi bước kiểm tra sai lệch báo có chỗ không khớp, trong tối đa một trang: cách xác nhận sai lệch (truy vấn nào, lệnh Redis nào), cách tạm dừng hoặc giữ consumer chạy trong lúc dựng lại, cách dựng lb:global và lb:version vào key mới từ learner_score rồi hoán đổi chúng vào bằng RENAME để reader không bao giờ thấy một bảng mới dựng một nửa, làm gì với các event đến trong lúc dựng lại (bước kiểm tra phiên bản là bạn của bạn), cách kiểm chứng kết quả, và báo cho ai. Gắn mỗi bước với một lệnh hoặc một truy vấn bạn đã thử trên staging."),
    ],
});
