// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Chỉ áp dụng event mới hơn: cập nhật điểm số có phiên bản",
    description:
        "Một consumer worker chậm đã ghi một tổng điểm cũ hơn đè lên một tổng điểm mới hơn, và một người học đã ẩn mình khỏi bảng xếp hạng lại xuất hiện hai giây sau đó. Bạn sẽ học vì sao các cập nhật điểm số nên mang theo một tổng điểm và một phiên bản từ PostgreSQL, cách phân loại một cập nhật thành đã áp dụng, trùng lặp hay cũ, vì sao một lần xóa phải giữ lại phiên bản của nó, vì sao phiên bản được so sánh dưới dạng số, và cách làm cho bước kiểm tra và ghi trở thành atomic trong Redis bằng một Lua script.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (consumer của bảng xếp hạng)",
        problem:
            "Ticket #6120: \"Hồ sơ của tôi ghi 380 điểm nhưng bảng xếp hạng hiện tôi với 300, và từ lúc đó tôi đã vượt qua thêm hai thử thách.\" Ticket #6127: \"Tôi đã tắt 'Hiện tôi trên bảng xếp hạng' mà vẫn còn trên đó.\" Phần chấm bài ghi tổng điểm mới của người học vào PostgreSQL cùng một dòng outbox; một relay publish nó, và hai consumer worker áp dụng từng message lên bảng Redis bằng ZADD (hoặc ZREM khi người học ẩn mình). Relay retry một message khi worker không ack nó trong vòng 10 giây.",
    },

    content: [
        h2("1. Sự cố: message nào cũng thắng, kể cả message cũ"),
        p("Đây là consumer đúng như lúc được đưa lên. Mỗi message mang tổng điểm mới của người học, do PostgreSQL tính trong transaction chấm bài, hoặc `null` khi người học rời khỏi bảng:"),
        code("typescript", `
// src/leaderboard/score.consumer.ts - the version that shipped
async handle(msg: { learnerId: string; totalScore: number | null }) {
    if (msg.totalScore === null) await this.redis.zrem("lb:all", msg.learnerId);
    else await this.redis.zadd("lb:all", msg.totalScore, msg.learnerId);
}`, "score.consumer.ts"),
        p("Gửi tổng điểm thay vì phần chênh lệch là một quyết định đúng: áp dụng cùng một tổng điểm hai lần không gây hại, còn `ZINCRBY` hai lần sẽ cộng điểm hai lần. Nhưng một tổng điểm chỉ đúng nếu nó là tổng điểm **mới nhất**, và đoạn code này không có cách nào biết được điều đó. Message nào được xử lý sau cùng thì thắng."),

        h2("2. Đọc bằng chứng"),
        p("Consumer log mọi message kèm worker đã xử lý nó. Đặt các dòng của hai người học cạnh dữ liệu trong database:"),
        code("text", `
received      worker    learner  total  note
10:40:58.020  worker-1  u_2290   300    handler stuck on a slow Redis connection, no ack
10:41:07.112  worker-2  u_2290   340    -> ZADD
10:41:07.590  worker-2  u_2290   380    -> ZADD
10:41:08.031  worker-2  u_2290   300    relay redelivered the unacknowledged message -> ZADD
10:52:30.100  worker-2  u_4410   null   learner hid from the leaderboard -> ZREM
10:52:31.870  worker-1  u_4410   260    older message, delayed in worker-1's buffer -> ZADD`, "consumer log"),
        code("sql", `
SELECT learner_id, total, version, show_on_leaderboard FROM learner_score
WHERE learner_id IN ('u_2290', 'u_4410');

 learner_id | total | version | show_on_leaderboard
------------+-------+---------+---------------------
 u_2290     |   380 |      15 | t
 u_4410     |   260 |       8 | f`, "psql"),
        p("Hai lỗi khác nhau, một nguyên nhân. Message cho 300 được tạo ra trước, nhưng lại **được áp dụng sau cùng**, vì relay gửi lại nó sau một lần timeout. Message cho 260 cũ hơn lần xóa, nhưng một worker chậm hơn áp dụng nó hai giây sau đó và đưa u_4410 trở lại. Việc gửi qua queue là at least once và không đảm bảo thứ tự: hai worker, các lần retry và các buffer, mỗi thứ, tự thân nó, đã đủ làm hỏng thứ tự. Bảng xếp hạng phải tự quyết định cái gì mới hơn."),

        h2("3. Ý tưởng cốt lõi: database cho mỗi trạng thái một phiên bản"),
        p("PostgreSQL vốn đã biết thứ tự. Thêm một cột `version` vào `learner_score` và tăng nó trong cùng transaction thay đổi tổng điểm:"),
        code("sql", `
UPDATE learner_score
SET total = total + $2, version = version + 1
WHERE learner_id = $1
RETURNING total, version;          -- both go into the outbox row`, "grading transaction"),
        p("Khóa dòng khiến các phiên bản của một người học tăng nghiêm ngặt, theo đúng thứ tự của các tổng điểm mà chúng mô tả. Giờ mỗi message nói \"đây là tổng điểm của người học **tại phiên bản N**\", và consumer giữ phiên bản được áp dụng gần nhất của từng người học trong một hash cạnh bảng xếp hạng:"),
        bullets([
            "`lb:all` - sorted set, phần tử = id người học, score = tổng điểm.",
            "`lb:ver` - hash, field = id người học, giá trị = phiên bản được áp dụng gần nhất.",
        ]),
        p("Với mỗi message có đúng ba trường hợp, và đặt tên cho chúng khiến chúng kiểm thử được:"),
        numbered([
            "**Đã áp dụng:** phiên bản cao hơn phiên bản đã lưu (hoặc chưa có gì được lưu). Ghi tổng điểm (hoặc xóa phần tử) và lưu phiên bản.",
            "**Trùng lặp:** phiên bản bằng phiên bản đã lưu. Đó là cùng một trạng thái database được gửi lại; không cần làm gì. Hãy báo cáo nó, vì một loạt message trùng lặp cho bạn biết relay đang retry.",
            "**Cũ:** phiên bản thấp hơn. Một trạng thái mới hơn đã có trên bảng; bỏ message đó. Một loạt message cũ cho bạn biết có một worker đang chậm.",
        ]),
        p("Với quy tắc này, thứ tự đến không còn quan trọng: dù cùng các message đến theo thứ tự nào, mỗi người học đều kết thúc ở trạng thái của phiên bản cao nhất. Tính chất đó là thứ bạn kiểm thử."),

        h3("Một lần xóa cũng là một trạng thái"),
        p("Khi u_4410 ẩn mình, bảng xếp hạng phải quên phần tử đó - nhưng `lb:ver` **không** được quên phiên bản. Nếu lần xóa cũng xóa luôn `lb:ver u_4410`, message bị trễ với phiên bản 7 sẽ không thấy phiên bản nào được lưu, bị tính là mới, và đưa người học trở lại: lại là sự cố cũ, chỉ thêm vài bước. Phiên bản được lưu là một tombstone. Nó tốn vài byte cho mỗi người học, và chính nó khiến trạng thái \"đã ẩn\" được giữ nguyên. Khi người học hiện lại, database tăng phiên bản thêm một lần và tổng điểm mới thắng."),

        h3("Vì sao không dùng timestamp?"),
        p("`updatedAt` từ API server trông giống một phiên bản, nhưng đồng hồ của hai instance API có thể lệch nhau nhiều hơn khoảng cách giữa hai lần nộp bài, và hai cập nhật có thể trùng một mili giây. Một đồng hồ cho bạn biết khi nào một server *nghĩ* là chuyện gì đó đã xảy ra; một bộ đếm được tăng dưới khóa dòng cho bạn biết thứ tự database đã áp dụng nó. Hãy dùng bộ đếm."),
        callout("info", "Khi nào không nên xây dựng thứ này",
            "Nếu bảng xếp hạng được phép trễ một phút, một job chép các tổng điểm cao nhất từ PostgreSQL sang Redis mỗi phút (vào một key mới, rồi hoán đổi vào như ở bài tiếp theo) không cần consumer, không cần phiên bản và không cần tombstone. Consumer có phiên bản xứng đáng với độ phức tạp của nó khi bảng xếp hạng phải thay đổi trong vòng một giây sau một lần vượt qua thử thách và message có thể bị retry hoặc đảo thứ tự - tức là mọi queue có nhiều hơn một worker."),

        challenge("chal_quiz_rdp_321"),

        h2("4. Kiểm tra và ghi phải là một bước"),
        p("Mỗi lệnh Redis là atomic. Một chuỗi lệnh thì không. Nếu consumer chạy `HGET`, so sánh trong TypeScript, rồi gửi `ZADD` và `HSET`, một worker khác có thể chạy `HGET` của nó ở giữa, và cả hai đều tin mình là mới nhất. Khi đó lần ghi cũ thắng - và còn kéo phiên bản đã lưu lùi lại."),
        p("Redis cho bạn hai cách để biến chuỗi lệnh thành một bước:"),
        bullets([
            "**Một Lua script** (`EVAL`, hoặc `EVALSHA` sau `SCRIPT LOAD`; từ Redis 7 còn có Redis Functions với `FCALL`). Redis chạy toàn bộ script mà không chạy lệnh nào khác xen vào. Đây là lựa chọn thông thường: một round trip, không retry.",
            "**Optimistic locking:** `WATCH lb:ver`, đọc, rồi `MULTI ... EXEC`. Nếu một client khác thay đổi `lb:ver` sau WATCH, `EXEC` trả về null và bạn retry. Cách này chạy được, nhưng với nhiều người học trong một hash, mỗi lần ghi vào hash sẽ hủy transaction của những bên khác, nên tranh chấp tăng theo lưu lượng.",
        ]),
        p("Một script tối thiểu cho quy tắc \"chỉ khi mới hơn\" trông như thế này. Để ý `tonumber`: giá trị trong hash và `ARGV` là string, và Lua so sánh string từng ký tự một, nên thiếu nó thì \"9\" sẽ được tính là mới hơn \"10\":"),
        code("text", `
-- KEYS[1] = lb:all   KEYS[2] = lb:ver   ARGV[1] = learnerId   ARGV[2] = total   ARGV[3] = version
local stored = tonumber(redis.call('HGET', KEYS[2], ARGV[1]) or '0')
local incoming = tonumber(ARGV[3])
if incoming <= stored then
  return 0
end
redis.call('ZADD', KEYS[1], ARGV[2], ARGV[1])
redis.call('HSET', KEYS[2], ARGV[1], ARGV[3])
return 1`, "set_if_newer.lua"),
        code("typescript", `
// ioredis: define the script once, call it like a command
redis.defineCommand("setIfNewer", { numberOfKeys: 2, lua: readFileSync("set_if_newer.lua", "utf8") });
const changed = await redis.setIfNewer("lb:all", "lb:ver", msg.learnerId, msg.totalScore, msg.version);`, "score.consumer.ts"),
        p("Script này cố ý chưa đầy đủ: nó không phân biệt được message trùng lặp với message cũ, và nó không xử lý lần xóa. Cả hai đều quan trọng trên production - một cho việc giám sát, một cho tính đúng đắn - và cả hai đều là một phần của thử thách."),
        callout("warning", "Truyền mọi key qua KEYS",
            "Một script phải nhận mọi key mà nó đụng tới qua KEYS, không tự dựng tên key bên trong script. Redis Cluster dùng KEYS để định tuyến lời gọi, và cả hai key phải nằm trong cùng một hash slot: hãy đặt tên chúng là lb:{all} và lb:{all}:ver (một hash tag) nếu bảng xếp hạng có ngày chuyển sang cluster."),

        h2("5. Viết consumer"),
        p("Thử thách cho bạn model Redis in-memory, chạy từng lời gọi một, nên ở đó các lời gọi thông thường đều atomic; thứ được chấm điểm là giao thức. Runner của nó còn phát lại cùng các cập nhật theo vài thứ tự khác và kiểm tra rằng thứ tự nào cũng kết thúc với cùng bảng xếp hạng và cùng các phiên bản:"),
        challenge("chal_coding_rdp_322"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Tính độc lập với thứ tự, viết thành bài kiểm thử.** Lấy một danh sách cập nhật có retry và đảo thứ tự, áp dụng nó theo nhiều thứ tự xáo trộn, và assert rằng bảng xếp hạng và `lb:ver` cuối cùng giống hệt nhau. Một assertion bao quát cả một lớp bug. Hãy đảm bảo danh sách không bao giờ có hai payload khác nhau với cùng một phiên bản - database không thể tạo ra điều đó, và không giao thức nào làm nó độc lập với thứ tự được.",
            "**Phiên bản lớn hơn 9.** Bộ kiểm thử nào cũng cần một người học ở phiên bản 9 nhận phiên bản 10. So sánh string qua được mọi bài kiểm thử dưới 10.",
            "**Khớp với PostgreSQL.** `HGET lb:ver u_2290` phải bằng `learner_score.version`, và `ZSCORE lb:all u_2290` phải bằng tổng điểm, sau khi stream đã được xử lý hết. Một job hằng đêm lấy mẫu vài trăm người học sẽ bắt được sai lệch sớm.",
            "**Metric.** Đếm số lần đã áp dụng, trùng lặp và cũ mỗi phút. Số trùng lặp phản ánh các lần retry của relay; số message cũ phản ánh worker chậm. Cả hai nên nhỏ và thỉnh thoảng mới vọt lên, không phải một dòng chảy đều đặn.",
        ]),

        h2("7. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**So sánh phiên bản như string.** Trong Lua (`stored >= ARGV[3]`) hoặc trong TypeScript (`\"10\" < \"9\"`). Cách nhận ra: một người học bị đứng yên ở một tổng điểm khi phiên bản của họ chạm 10; hãy kiểm thử 9 -> 10.",
            "**Áp dụng phiên bản bằng nhau.** `version >= stored` giữ trạng thái đúng nhưng báo message trùng lặp là đã áp dụng và kích hoạt lại các side effect như thông báo \"bạn vừa lên hạng\". Cách nhận ra: số trùng lặp luôn bằng 0 ngay cả khi relay đang retry.",
            "**Quên tombstone.** Xóa phiên bản cùng với phần tử khiến một tổng điểm cũ hơn bị trễ đưa một người học đã ẩn trở lại. Cách nhận ra: một bài kiểm thử gửi lần xóa v8, rồi tổng điểm v7.",
            "**Coi 0 là một lần xóa.** `if (!total) zrem(...)` xóa một người học có lần vượt qua duy nhất bị thu hồi. Cách nhận ra: một bài kiểm thử với tổng điểm 0 mong đợi người học vẫn ở trên bảng với 0.",
            "**Kiểm tra trong ứng dụng, ghi trong Redis.** HGET, so sánh, ZADD từ TypeScript với hai worker. Cách nhận ra: một dòng thời gian hai worker trong một buổi review, hoặc thỉnh thoảng có tổng điểm cũ khi tải cao; hãy chuyển bước kiểm tra vào một script.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Gửi tổng điểm kèm một phiên bản mà PostgreSQL tăng trong cùng transaction; phần chênh lệch thì bị cộng hai lần, còn timestamp thì lệch nhau giữa các server.",
            "Chỉ áp dụng một cập nhật khi phiên bản của nó cao hơn phiên bản đã lưu, báo bằng nhau là trùng lặp và thấp hơn là cũ, giữ phiên bản ngay cả khi người học rời bảng, và so sánh phiên bản dưới dạng số.",
            "Kiểm tra và ghi trong một bước atomic (một Lua script), và chứng minh tính độc lập với thứ tự bằng cách phát lại cùng các cập nhật theo những thứ tự xáo trộn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis: Scripting with Lua (EVAL, EVALSHA) and Redis Functions - https://redis.io/docs/latest/develop/interact/programmability/",
            "Tài liệu Redis: Transactions (MULTI, EXEC, WATCH) - https://redis.io/docs/latest/develop/interact/transactions/",
            "Tài liệu Redis: Sorted sets - https://redis.io/docs/latest/develop/data-types/sorted-sets/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Mở rộng set_if_newer.lua để trả về 'applied', 'duplicate' hoặc 'stale' và xử lý lần xóa, rồi chạy nó trên một Redis local bằng redis-cli --eval với các danh sách cập nhật từ bài kiểm thử của bạn. Đo xem queue của chính bạn sinh ra bao nhiêu message cũ khi tải cao với hai worker."),
    ],
});
