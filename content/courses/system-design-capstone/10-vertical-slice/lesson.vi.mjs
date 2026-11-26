// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Một vertical slice: từ API đến bảng xếp hạng, idempotent từ đầu đến cuối",
    description:
        "Slice từ đầu đến cuối đầu tiên của CodeDev qua được mọi buổi demo, rồi lần đối soát hằng đêm tìm thấy 37 người học có điểm trên bảng xếp hạng không khớp với tiến độ của họ: người bị đếm hai lần, người bị thiếu. Bạn sẽ học vì sao một vertical slice là cách rẻ nhất để kiểm thử một kiến trúc, tìm ra chặng nào nhân đôi hay làm mất ứng với từng loại sai lệch, và làm cho mọi chặng idempotent: một idempotency key được lưu cùng response, một transactional outbox cho event, và một consumer khử trùng lặp trong cùng bước nguyên tử với lần ghi của nó. Sau đó chứng minh nó hội tụ bằng các lần crash theo kịch bản.",

    scenario: {
        role: "Kỹ sư backend xây vertical slice đầu tiên, nền tảng học CodeDev",
        problem:
            "Slice POST /lessons/:lessonId/complete -> service tiến độ -> event bus -> consumer của bảng xếp hạng đi vào hoạt động hôm thứ Hai. Đến thứ Năm, job đối soát hằng đêm, vốn so sánh điểm của mỗi người học trong PostgreSQL với điểm của họ trên bảng xếp hạng tuần trong Redis, báo 37 trường hợp không khớp trên 20.112 người học hoạt động: 21 người học có điểm trên bảng nhiều hơn trong tiến độ, 16 người có ít hơn. Bộ phận hỗ trợ cũng có 9 ticket từ người học dùng mobile, những người thấy \"Đã xảy ra lỗi\" ở một bài học đã hoàn thành, chạm lại và nhận được \"Đã hoàn thành, +0 điểm\". Không có gì trong log là một lỗi mà code chưa xử lý.",
    },

    content: [
        h2("1. Sự cố: một slice chỉ chạy được trên đường suôn sẻ"),
        p("Slice được xây theo cách của phần lớn các phiên bản đầu tiên: mỗi tầng làm việc của mình rồi gọi tầng kế tiếp. Mọi unit test đều đạt và buổi demo trông hoàn hảo, vì trong một buổi demo không có gì crash giữa hai dòng code:"),
        code("typescript", `
// progress.controller.ts + progress.service.ts (release 2026.10.19)
@Post("lessons/:lessonId/complete")
async complete(@User() user: AuthUser, @Param("lessonId") lessonId: string) {
  const progress = await this.db.transaction((tx) => tx.progress.addLesson(user.id, lessonId));
  await this.bus.publish({ type: "LessonCompleted", userId: user.id, lessonId, points: progress.added });
  return { lessonId, newlyCompleted: progress.added > 0, totalPoints: progress.points };
}

// leaderboard.consumer.ts
async onLessonCompleted(e: LessonCompleted) {
  await this.redis.zincrby(\`lb:weekly:\${isoWeek()}\`, e.points, e.userId);
}`, "release 2026.10.19"),
        p("Báo cáo đối soát là bằng chứng đầu tiên. Nó là một truy vấn đơn giản trên PostgreSQL cộng với một `ZSCORE` cho mỗi người học, và là bài kiểm thử hữu ích nhất mà slice này có, vì nó kiểm tra bất biến của cả đường đi: **bảng là một projection của tiến độ, nên hai bên phải khớp nhau**."),
        code("text", `
reconciliation 2026-10-22 03:00  week 2026-W43
learners checked            20,112
board > progress               21   (e.g. u_3307: progress 120, board 140, diff +20 = one lesson)
board < progress               16   (e.g. u_4410: progress 90, board 70, diff -20 = one lesson)
every diff is exactly the points of one lesson`, "nightly reconciliation"),

        h2("2. Đọc bằng chứng: mỗi chặng một loại sai lệch"),
        p("Một chênh lệch đúng bằng điểm của một bài học nghĩa là một event đã được đếm hai lần hoặc không được đếm lần nào. Hãy ghép từng triệu chứng với log của chặng nơi nó có thể xảy ra:"),
        code("text", `
# u_3307 (+20): the consumer pod was killed during a deploy
10-21 18:02:11.402 consumer lb-5d8: LessonCompleted u_3307 l_118 -> ZINCRBY +20
10-21 18:02:11.405 consumer lb-5d8: SIGTERM, shutting down (message not acked)
10-21 18:02:41.019 consumer lb-77a: LessonCompleted u_3307 l_118 -> ZINCRBY +20   (redelivery)

# u_4410 (-20): the API pod was stopped between commit and publish
10-21 09:14:03.118 api-7c9f: tx COMMIT user=u_4410 lesson=l_212
10-21 09:14:03.121 api-7c9f: SIGTERM received, shutting down

# mobile ticket #5521: the response was lost, the retry is a new request
10-21 12:40:07.880 api-2b1e: POST /lessons/l_305/complete u_1975 200 newlyCompleted=true  (client: timeout after 10 s)
10-21 12:40:19.311 api-2b1e: POST /lessons/l_305/complete u_1975 200 newlyCompleted=false`, "logs, filtered by learner"),
        bullets([
            "**Bảng quá cao** là do bus làm đúng việc của nó: việc phân phối là ít nhất một lần, nên một event bị mất ack sẽ quay lại. Một consumer cộng điểm một cách mù quáng sẽ đếm nó hai lần.",
            "**Bảng quá thấp** là một dual write (ghi kép): PostgreSQL đã commit và tiến trình dừng trước `publish`. Không có gì ghi nhớ rằng event vẫn còn nợ, nên nó mất hẳn. Service chứng chỉ lắng nghe cùng các event đó, nên cùng khoảng hở này có thể làm mất một chứng chỉ.",
            "**Lần thử lại gây bối rối** là ở chặng API: service tiến độ vốn đã đơn điệu (lần hoàn thành thứ hai không cộng thêm gì, bài 4), nên dữ liệu đúng, nhưng client hỏi cùng một câu hai lần và nhận hai câu trả lời khác nhau.",
        ]),
        p("Không cái nào trong số này là lỗi của một thành phần. Mỗi cái nằm **giữa** hai thành phần, đó chính là lý do unit test và một buổi demo trên đường suôn sẻ không thể tìm ra chúng, và là lý do khóa học này xây một vertical slice trước khi xây bất cứ thứ gì theo chiều rộng."),

        h2("3. Ý tưởng cốt lõi: một slice mỏng, idempotent ở mọi chặng"),
        h3("Vì sao là vertical slice, và khi nào thì không"),
        p("Một vertical slice là một hành động của người dùng được hiện thực xuyên qua mọi tầng của kiến trúc bạn đã chọn ở bài 3: API, service, database, event bus, consumer, projection. Nó cố ý mỏng: một endpoint, một loại event, một projection. Nhiệm vụ của nó là kiểm thử những quyết định tốn kém để thay đổi về sau: ranh giới transaction, các bảo đảm phân phối, các id chạy giữa các thành phần, cách bạn sẽ quan sát và đối soát chúng. Xây mọi tầng theo chiều rộng trước (tất cả endpoint, rồi tất cả consumer) sẽ đẩy đúng những phát hiện đó về cuối."),
        p("Khi nào thì không: slice là công cụ sai khi yêu cầu và ước lượng chưa tồn tại (bài 1 và 2), vì bạn sẽ kiểm thử một kiến trúc cho một bài toán bạn chưa nêu ra; và nó là công cụ sai cho một thành phần không có rủi ro tương tác, như một trang khóa học tĩnh. Hãy giữ nó mỏng: slice không phải là nơi để trau chuốt các trang lỗi hay thêm một projection thứ hai."),
        h3("Ba chặng, ba kiểu trùng lặp, ba bản sửa"),
        p("Hãy viết đường đi ra và, với mỗi chặng, hỏi hai câu: **bước này có thể chạy hai lần không?** và **tiến trình có thể dừng ngay sau nó không?** Với CodeDev, các câu trả lời dẫn tới ba cơ chế, mỗi cơ chế đã được dạy kỹ trong một khóa học trước đó của lộ trình này:"),
        bullets([
            "**Client tới API: một idempotency key.** Client sinh một `requestId` một lần cho mỗi lần chạm và gửi lại nó ở mọi lần thử lại. API lưu response dưới `<userId>/<requestId>` **trong cùng transaction** với tiến độ, nên một lần thử lại sẽ tìm thấy câu trả lời đã lưu và trả về nguyên vẹn. Key có phạm vi theo từng người học vì mỗi client tự chọn key của mình. (API Design for Production trình bày contract của header.)",
            "**Tiến độ tới bus: một transactional outbox.** Event là một hàng trong bảng `outbox`, được insert trong cùng transaction với tiến độ. Một relay publish các hàng chưa được publish rồi đánh dấu chúng đã publish sau đó. Nếu nó chết ở giữa, nó publish hàng đó lần nữa: ít nhất một lần, không bao giờ là không lần nào. Cùng outbox đó chở `CourseCompleted` cho service chứng chỉ và các event bài nộp cho hàng đợi của trình chấm bài, nên một relay bảo vệ tất cả. (Data Consistency & Event-Driven Patterns.)",
            "**Bus tới bảng xếp hạng: khử trùng lặp theo event id, một cách nguyên tử.** Consumer giữ các id nó đã áp dụng và kiểm tra, đánh dấu rồi tăng điểm trong **một** bước nguyên tử (một script Lua trong Redis). Sắp thứ tự hai lệnh riêng rẽ không sửa được việc này: thứ tự này làm mất điểm, thứ tự kia đếm hai lần. (Background Jobs & Messaging, Redis Patterns.)",
        ]),
        callout("info", "Idempotent không đồng nghĩa với exactly once",
            "Không chặng nào ở đây được phân phối đúng một lần (exactly once): client có thể gửi hai lần, relay có thể publish hai lần, bus có thể phân phối hai lần. Thứ chúng ta xây là xử lý effectively-once (hiệu quả như một lần): mọi bản trùng lặp đều được nhận ra nhờ một id được tạo một lần, tại nguồn, và đi cùng dữ liệu. Nếu một id được sinh lại ở lần thử lại (một UUID mới cho mỗi lần thử, một event id tạo từ timestamp), bản trùng lặp không còn nhận ra được nữa và cả chuỗi sẽ hỏng."),
        p("Thiết kế đơn giản nhất chạy được trước đã: một database PostgreSQL, một bảng `outbox`, một relay poll nó mỗi 200 ms, một script Lua trong Redis. Ở quy mô của CodeDev (20.000 người học hoạt động hằng ngày, khoảng 120.000 lần hoàn thành bài học mỗi ngày, vài chục lần mỗi giây lúc đỉnh), một relay dùng polling còn cách xa mọi giới hạn. Change data capture từ write-ahead log chỉ đáng với chi phí vận hành của nó khi polling trở thành một vấn đề đo được."),

        challenge("chal_quiz_sdc_411"),

        h2("4. Ví dụ minh họa: slice, từng chặng một"),
        p("Schema giữ ba dữ kiện mà slice cần trong một database, nên một transaction có thể ghi chúng cùng nhau. `version` là cột concurrency lạc quan từ bài 5:"),
        code("sql", `
CREATE TABLE lesson_progress (
  user_id      text   NOT NULL,
  lesson_id    text   NOT NULL,
  points       int    NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)                -- a lesson completes once per learner
);
CREATE TABLE learner_points (user_id text PRIMARY KEY, points int NOT NULL, version int NOT NULL);

CREATE TABLE idempotency_key (
  user_id    text  NOT NULL,
  request_id text  NOT NULL,
  lesson_id  text  NOT NULL,
  response   jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),  -- purged after 24 h
  PRIMARY KEY (user_id, request_id)
);
CREATE TABLE outbox (
  seq          bigserial PRIMARY KEY,
  event_id     text  NOT NULL UNIQUE,              -- "lesson-completed:<userId>:<lessonId>"
  type         text  NOT NULL,
  payload      jsonb NOT NULL,
  published_at timestamptz                         -- NULL = still owed
);
CREATE INDEX outbox_unpublished ON outbox (seq) WHERE published_at IS NULL;`, "schema.sql"),
        p("Handler thực hiện mọi lần ghi của nó bên trong một transaction và trả về thứ nó đã lưu. Điểm lấy từ catalog của server, không bao giờ từ body của request:"),
        code("typescript", `
async complete(userId: string, requestId: string, lessonId: string): Promise<CompleteResponse> {
  return this.db.transaction(async (tx) => {
    const saved = await tx.idempotency.find(userId, requestId);       // SELECT ... FOR UPDATE
    if (saved) {
      if (saved.lessonId !== lessonId) throw new UnprocessableEntity("request_id_reused");
      return saved.response;                                          // same answer, nothing changes
    }
    const lesson = await tx.catalog.lesson(lessonId);                 // 404 if unknown, nothing saved
    const added = await tx.progress.addLesson(userId, lesson.id, lesson.points); // 0 if already done
    const total = await tx.points.total(userId);
    if (added > 0) {
      await tx.outbox.add({
        eventId: \`lesson-completed:\${userId}:\${lesson.id}\`,
        type: "LessonCompleted",
        payload: { userId, lessonId: lesson.id, points: added, completedAt: await tx.now() },
      });
    }
    const response = { lessonId, newlyCompleted: added > 0, totalPoints: total };
    await tx.idempotency.save(userId, requestId, lessonId, response);
    return response;
  });                                                                 // one COMMIT for all four writes
}`, "progress.service.ts"),
        p("Hai request đồng thời có cùng key sẽ cùng trượt ở `find` và đua nhau lưu. Khóa chính trên `idempotency_key` làm lệnh insert thứ hai thất bại; hãy bắt unique violation đó, rollback và đọc lại response đã lưu. Relay claim một lô bằng `SKIP LOCKED` để hai instance relay không bao giờ publish cùng các hàng tại cùng một thời điểm, dù một lần crash vẫn có thể khiến nó publish một hàng hai lần:"),
        code("sql", `
-- relay, every 200 ms, in its own transaction
SELECT seq, event_id, type, payload FROM outbox
WHERE published_at IS NULL ORDER BY seq LIMIT 500
FOR UPDATE SKIP LOCKED;
-- publish each row to the bus, then:
UPDATE outbox SET published_at = now() WHERE seq = ANY($1);`, "relay.sql"),
        p("Consumer chạy kiểm tra, đánh dấu và tăng điểm như một script Lua duy nhất, nên Redis áp dụng tất cả hoặc không gì cả. Tập đã xử lý hết hạn cùng với bảng tuần:"),
        code("typescript", `
const APPLY_ONCE = \`
  if redis.call("SADD", KEYS[1], ARGV[1]) == 0 then return 0 end
  redis.call("ZINCRBY", KEYS[2], ARGV[2], ARGV[3])
  return 1\`;

async onLessonCompleted(e: LessonCompleted) {
  const week = isoWeek(e.completedAt);   // from the event, not from the consumer's clock
  await this.redis.eval(APPLY_ONCE, 2, \`lb:processed:\${week}\`, \`lb:weekly:\${week}\`, e.eventId, e.points, e.userId);
}`, "leaderboard.consumer.ts"),

        h2("5. Mọi điểm crash, và vì sao nó hội tụ"),
        p("Một thiết kế từ đầu đến cuối chỉ idempotent nếu bạn nêu tên được mọi chỗ tiến trình có thể dừng và nói được lần thử kế tiếp sẽ làm gì. Hãy làm việc đó dưới dạng một bảng và giữ nó trong tài liệu thiết kế:"),
        code("text", `
crash point                          what exists afterwards           what the retry / replay does
before the commit                    nothing                          client retries: a fresh, complete attempt
after the commit, before response    progress + outbox + saved answer client retries same requestId: saved answer
relay: before the message is sent    unpublished outbox row           next relay run publishes it
relay: after send, before mark       message on the bus, row unmarked next run publishes it again: duplicate
consumer: after Lua, before ack      board updated, message unacked   redelivered: SADD says seen, nothing changes
consumer: before Lua                 nothing in Redis                 redelivered: applied once`, "crash table"),
        p("Hãy để ý sự bất đối xứng ở relay: **publish, rồi đánh dấu** chỉ có thể tạo ra bản trùng lặp, thứ mà consumer loại bỏ; **đánh dấu, rồi publish** có thể làm mất một event, thứ mà không gì ở phía sau cứu lại được. Khi không thể có cả hai, hãy chọn kiểu thất bại mà chặng kế tiếp sửa được."),

        h2("6. Thử thách: slice trong một file"),
        p("Thử thách đưa cho bạn slice dưới dạng các thành phần trong bộ nhớ với những lần crash theo kịch bản: một `ProgressStore` có transaction commit mọi lần ghi cùng nhau, một `EventBus` phân phối lại bất cứ thứ gì chưa được ack, và một `Leaderboard` với method `atomically` hoạt động như một script Lua. Kịch bản làm crash tiến trình trước và sau các commit, giữa chừng relay và trước các ack của consumer, rồi chạy một lần phát lại cuối cùng. Bạn lắp ráp handler, relay và consumer sao cho các response ổn định qua các lần thử lại và tiến độ, outbox cùng bảng cuối cùng khớp nhau."),
        challenge("chal_coding_sdc_412"),

        h2("7. Cách kiểm chứng"),
        bullets([
            "**Truy vấn đối soát là bài kiểm thử nghiệm thu của slice.** Hãy chạy nó trong CI trên slice trong bộ nhớ sau mỗi kịch bản crash, và hằng đêm trên production. Bất biến: với mọi người học, điểm trên bảng của tuần bằng tổng `lesson_progress.points` hoàn thành trong tuần đó. Không có trường hợp không khớp nào là kết quả đạt duy nhất.",
            "**Kill tiến trình tại từng điểm crash.** Trên staging, một cờ chèn lỗi (ví dụ `CRASH_AFTER=commit`) khiến API hoặc relay gọi `process.exit(1)` tại một dòng được nêu tên. Thử lại request và chạy relay, rồi đối soát. Mỗi hàng của bảng crash một kịch bản.",
            "**Theo dõi độ trễ, không chỉ lỗi.** Xuất tuổi của hàng outbox chưa publish lâu nhất và cảnh báo khi trên 60 giây: một relay chết không làm mất gì, nhưng bảng ngừng nhúc nhích. Đếm số lần phát lại response đã lưu và số bản trùng lặp consumer đã bỏ qua; một đợt tăng đột ngột chỉ ra một cơn bão retry hoặc một vòng lặp khởi động lại của consumer.",
            "**Kiểm thử lần thử lại với cùng id, không phải id mới.** Một bài kiểm thử client thử lại với một UUID mới sẽ đạt trên bất kỳ server nào. Hãy assert rằng response thứ hai bằng response thứ nhất, từng field một.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Publish sau commit rồi gọi đó là nhất quán cuối cùng.** Đó là mất mát cuối cùng. Cách nhận ra: bất kỳ `await bus.publish` nào (hoặc lệnh gọi HTTP tới service khác) sau khi một transaction kết thúc, mà không có thứ gì bền vững ghi lại rằng nó còn nợ.",
            "**Lưu response idempotent trong một transaction thứ hai.** Một lần crash giữa hai transaction để lại tiến độ mà không có câu trả lời đã lưu, và lần thử lại trả lời khác đi. Cách nhận ra: hai lệnh gọi `transaction(...)` trong một handler, hoặc một idempotency middleware ghi sau khi controller trả về.",
            "**Một idempotency key toàn cục.** App của hai người học cùng gửi `requestId: 1` sau khi cài lại và người học thứ hai nhận câu trả lời của người thứ nhất. Cách nhận ra: một unique index chỉ trên `request_id`.",
            "**Khử trùng lặp bằng hai lệnh.** `SADD` rồi `ZINCRBY` (hoặc `GET` rồi `SET`) làm mất hoặc nhân đôi điểm khi crash ở giữa. Cách nhận ra: một phép kiểm tra trùng lặp mà kết quả của nó quyết định một lần ghi riêng rẽ.",
            "**Id được sinh theo từng lần thử.** Một event id dựng từ `Date.now()` hoặc một UUID tạo trong relay sẽ thay đổi ở mỗi lần publish lại, nên consumer không thể nhận ra bản trùng lặp. Cách nhận ra: grep nơi `eventId` được tạo; nó phải nằm trong transaction tạo ra dữ kiện.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Một vertical slice kiểm thử sớm các quyết định giữa các thành phần (transaction, phân phối, id); một lần đối soát projection với nguồn dữ liệu gốc là bài kiểm thử nghiệm thu của nó.",
            "Mỗi chặng cần tính idempotent của riêng nó: một request key theo từng người học được lưu cùng response, một transactional outbox được publish ít nhất một lần, và một consumer khử trùng lặp và ghi trong một bước nguyên tử.",
            "Hãy liệt kê mọi điểm crash cùng với những gì còn lại và việc lần thử lại làm; khi một thứ tự có thể làm mất dữ liệu còn thứ tự kia chỉ có thể nhân đôi nó, hãy chọn bản trùng lặp và để chặng kế tiếp loại bỏ nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Martin Fowler, Patterns of Distributed Systems: Idempotent Receiver - martinfowler.com/articles/patterns-of-distributed-systems/",
            "Microservices.io: Transactional outbox pattern - microservices.io/patterns/data/transactional-outbox.html",
            "Tài liệu Redis: Scripting with Lua (EVAL), việc thực thi script một cách nguyên tử - redis.io/docs/latest/develop/programmability/eval-intro/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): mở rộng slice",
            "Hãy thêm event kế tiếp vào slice của bạn: khi một người học hoàn thành bài học cuối của một khóa học, cùng transaction đó cũng insert một hàng outbox CourseCompleted (event id \"course-completed:<userId>:<courseId>\") cho service chứng chỉ. Viết hàng của nó trong bảng crash, quyết định consumer chứng chỉ dùng gì để khử trùng lặp, và thêm một phép kiểm tra đối soát: mọi người học đã hoàn thành tất cả bài học có đúng một chứng chỉ."),
    ],
});
