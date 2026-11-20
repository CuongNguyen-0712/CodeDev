// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Bảng xếp hạng với sorted set: top N & thứ hạng của một người học",
    description:
        "Bảng xếp hạng Redis mới trả lời trong 2 ms thay vì 2.4 s, rồi hai người học giỏi nhất trên CodeDev thấy ô \"Quanh bạn\" trống trơn. Bạn sẽ học vì sao sorted set hợp với top N và thứ hạng, Redis sắp xếp các điểm số bằng nhau thế nào và nên cam kết quy tắc xếp hạng nào, index âm và top bằng 0 gây lỗi ra sao, cách đặt tên và cho hết hạn bảng tuần theo tuần ISO, và khi nào một truy vấn PostgreSQL vẫn là bảng xếp hạng tốt hơn.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (bảng xếp hạng)",
        problem:
            "Sprint trước, bảng xếp hạng chuyển từ một truy vấn window của PostgreSQL (2.4 s vào giờ cao điểm sáng thứ Hai) sang sorted set của Redis. Thời gian phản hồi giảm còn vài mili giây, nhưng ngay ngày đầu đã có hai ticket. u_0815, hạng nhất trên bảng mọi thời đại, viết: \"Ô 'Quanh bạn' trên hồ sơ của tôi trống trơn. Bạn tôi đứng thứ ba thì thấy năm người.\" Người học thứ hai trên bảng cũng báo điều tương tự. Và một buổi review vận hành phát hiện 52 key tên lb:week:* trong Redis, key cũ nhất từ một năm trước, không key nào có thời hạn hết hạn.",
    },

    content: [
        h2("1. Sự cố: nhanh, nhưng sai với chính những người xem nhiều nhất"),
        p("Đây là endpoint phía sau trang hồ sơ, đúng như lúc được đưa lên. Bảng mọi thời đại là sorted set `lb:all`: phần tử = id người học, score = điểm. Service hỏi Redis vị trí của người học và hai người học ở trên và ở dưới:"),
        code("typescript", `
// src/leaderboard/leaderboard.service.ts - the version that shipped (ioredis)
async me(learnerId: string) {
    const rank = await this.redis.zrevrank("lb:all", learnerId);
    const flat = await this.redis.zrevrange("lb:all", rank - 2, rank + 2, "WITHSCORES");
    return { rank, around: toEntries(flat) };      // [member, score, member, score, ...] -> entries
}`, "leaderboard.service.ts"),
        p("Nó compile được (client khai báo kiểu của `rank` khá lỏng) và chạy đúng với gần như mọi người: với người học ở vị trí 300, nó hỏi các vị trí từ 298 đến 302. Nó hỏng đúng với những người học xem thứ hạng của mình thường xuyên nhất - hai người đứng đầu - và nó hiện thứ hạng bắt đầu từ 0 cho tất cả mọi người. Các bảng tuần có một vấn đề âm thầm hơn: không gì xóa chúng cả."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Bạn không cần đến ứng dụng. `redis-cli` trên một bản sao staging cho thấy từng mảnh:"),
        code("bash", `
$ redis-cli ZCARD lb:all
(integer) 4812
$ redis-cli ZREVRANK lb:all u_0815
(integer) 0
$ redis-cli ZREVRANGE lb:all -2 2 WITHSCORES
(empty array)
$ redis-cli ZREVRANK lb:all u_1001
(integer) 2
$ redis-cli ZREVRANGE lb:all 0 4 WITHSCORES
 1) "u_0815"   2) "4380"   3) "u_2040"   4) "3720"   5) "u_1001"
 6) "3600"     7) "u_7781" 8) "3410"     9) "u_3310" 10) "3395"`, "redis-cli, staging"),
        p("ZREVRANK **bắt đầu từ 0**: người học giỏi nhất ở index 0. Service trừ đi 2 và gửi `-2` cho ZREVRANGE. Trong các lệnh range của Redis, index âm không phải lỗi và cũng không phải số 0: nó đếm từ cuối set, nên `-2` nghĩa là \"phần tử áp chót\", vị trí 4810. Một range từ 4810 đến 2 có điểm đầu nằm sau điểm cuối, và Redis trả về một danh sách rỗng. Với người học thứ hai, request là từ 4811 đến 3: lại rỗng. Với người học thứ ba, `0..4`: năm mục mà u_1001 đã thấy."),
        p("Giờ đến các key tuần:"),
        code("bash", `
$ redis-cli --scan --pattern 'lb:week:*' | wc -l
52
$ redis-cli TTL lb:week:2025-W44
(integer) -1                 # exists, no expiry
$ redis-cli MEMORY USAGE lb:week:2025-W44
(integer) 187344`, "redis-cli, staging"),
        p("Một bảng tuần được đọc trong một hai tuần rồi không bao giờ được đọc lại, vậy mà mỗi bảng nằm trong bộ nhớ mãi mãi. Với 52 key thì chưa gấp; nó trở nên gấp khi ai đó thêm bảng theo ngày hoặc bảng theo từng khóa học bằng cùng đoạn code đó."),

        h2("3. Vì sao dùng sorted set, và khi nào không nên"),
        p("Sorted set luôn giữ các phần tử theo thứ tự score. Nhờ vậy ba câu hỏi mà một bảng xếp hạng đặt ra đều rẻ, dù bảng lớn đến đâu:"),
        bullets([
            "**Cộng điểm:** `ZINCRBY lb:all 40 u_1001` - O(log N). Lệnh này tạo phần tử với giá trị 0 nếu nó chưa có. (`ZADD` đặt score; hãy dùng nó khi bạn có tổng điểm, như ở bài tiếp theo.)",
            "**Top N:** `ZREVRANGE lb:all 0 9 WITHSCORES` - O(log N + M) với M mục được trả về. Từ Redis 6.2, lệnh tương đương là `ZRANGE lb:all 0 9 REV WITHSCORES`; tài liệu Redis đánh dấu ZREVRANGE là deprecated để ưu tiên lệnh này, nhưng nó vẫn chạy và các thử thách trong khóa học này dùng tên của nó.",
            "**Thứ hạng của một người học:** `ZREVRANK lb:all u_1001` - O(log N), bắt đầu từ 0, trả về `nil` khi phần tử không có trong set. `ZSCORE` cho biết score.",
        ]),
        p("So sánh với phiên bản PostgreSQL mà nó thay thế: để xếp hạng một người học, database sort tổng điểm của mọi người học bằng một window function ở mỗi request. Có index trên tổng điểm thì đỡ hơn, nhưng \"có bao nhiêu người học đứng trên tôi\" vẫn là một phép đếm trên một khoảng ngày càng lớn."),
        callout("info", "Khi nào không nên dùng Redis cho việc này",
            "Một bảng vài nghìn người học được đọc vài lần mỗi phút chạy ổn trên PostgreSQL: một bảng learner_totals có index trên (total DESC) trả lời top 10 trong chưa tới một mili giây, và một thứ hạng là một COUNT(*) trên index đó. Hãy dùng EXPLAIN ANALYZE trước khi thêm một store thứ hai. Sorted set cũng chỉ cho bạn đúng một cách sắp xếp: bảng lọc theo quốc gia, khóa học hay nhóm học cần mỗi bảng một sorted set, và mỗi bảng thêm vào là thêm lần ghi và thêm bộ nhớ. Dù bạn chọn gì, PostgreSQL vẫn giữ các event điểm số: sorted set là một bản sao nhanh, dựng lại được (bài 3.3)."),

        h3("Điểm số bằng nhau: quyết định quy tắc, rồi ghi nó ra"),
        p("Redis không biết ai đạt một điểm số trước. Các phần tử có score bằng nhau được sắp theo byte của chúng: ZRANGE liệt kê `u_1001` trước `u_2040`, còn ZREVRANGE đảo ngược toàn bộ thứ tự, nên `u_2040` đứng trước. Thứ tự các lần gọi ZADD không ảnh hưởng gì. Sau đó bạn phải chọn in ra con số nào:"),
        bullets([
            "**Thứ hạng tuần tự (1, 2, 3, 4):** vị trí theo thứ tự của Redis. Mỗi người học có một thứ hạng riêng, và ZREVRANK + 1 là câu trả lời. Đây là điều bảng xếp hạng của CodeDev cam kết, và là quy tắc thử thách sử dụng.",
            "**Thứ hạng đồng hạng (1, 2, 2, 4):** các điểm số bằng nhau chung một thứ hạng. Trông công bằng, nhưng Redis không đưa trực tiếp cho bạn được: bạn cần số phần tử có score cao hơn hẳn (`ZCOUNT lb:all (score +inf`), thêm một lệnh cho mỗi người học.",
            "**Ai trước thắng:** mã hóa thời gian vào score, ví dụ `points * 1e10 + (9999999999 - unixSeconds)`. Score là số double 64-bit, chỉ chính xác tới 2^53, nên hãy kiểm tra giá trị lớn nhất bạn có thể tạo ra trước khi tin vào nó.",
        ]),
        p("Không cách nào trong số này là \"đúng\". Điều quan trọng là API, trang web và các bài kiểm thử dùng cùng một quy tắc. Hãy ghi nó vào tài liệu API, như cách thử thách ghi nó trong phần mô tả."),

        challenge("chal_quiz_rdp_311"),

        h2("4. Bảng tuần: key đến từ thời điểm của event"),
        p("Một bảng tuần là một sorted set cho mỗi tuần. Key phải tính được từ một timestamp, bởi mọi service, theo cùng một cách. CodeDev dùng tuần ISO 8601: tuần bắt đầu vào thứ Hai, và tuần 1 là tuần chứa ngày thứ Năm đầu tiên của năm. Từ đó có hai quy tắc, và cả hai đều đã làm khổ nhiều nhóm thật:"),
        bullets([
            "**Năm ISO không phải năm dương lịch.** Nó là năm của ngày thứ Năm trong tuần đó. Thứ Hai 30 tháng 12 năm 2024 thuộc 2025-W01, và thứ Sáu 1 tháng 1 năm 2027 thuộc 2026-W53. Code định dạng `new Date(ts).getUTCFullYear()` cạnh số tuần sẽ ghi những ngày cuối tháng 12 vào tuần đầu tiên của *cùng* năm dương lịch - một bảng từ mười hai tháng trước, và vì không có thời hạn hết hạn nên nó vẫn còn tồn tại.",
            "**Dùng thời điểm của event, theo UTC.** Một event đạt được lúc 23:59 Chủ nhật nhưng được xử lý lúc 00:01 thứ Hai thuộc về tuần nó được đạt. Và \"thứ Hai\" phải là thứ Hai theo một múi giờ đã thống nhất; một server định dạng theo giờ local sẽ đặt người học gần nửa đêm vào sai bảng.",
        ]),
        p("Key được viết với số tuần hai chữ số để chúng sắp xếp và dễ đọc: `lb:week:2026-W05`, `lb:week:2026-W44`."),

        h3("Hết hạn: một mốc cố định, không phải thời hạn trượt"),
        p("Mỗi bảng tuần nên tự biến mất khi không còn ai đọc nó. CodeDev giữ một bảng 7 ngày sau khi tuần của nó kết thúc, để người học vẫn xem được tuần trước. Đoạn code hấp dẫn là `EXPIRE key 1209600` (14 ngày) sau mỗi lần ghi. Đó là thời hạn **trượt**: mỗi lần cộng điểm mới đẩy mốc kết thúc ra xa hơn, và một event đến muộn cho một tuần cũ làm một bảng sống lại. Mốc kết thúc thời gian lưu giữ của một tuần là một thời điểm cố định, nên hãy tính nó từ tuần đó rồi đặt nó:"),
        code("bash", `
# week 2026-W44 starts Monday 2026-10-26 00:00 UTC; next week starts 2026-11-02;
# retention ends 7 days later, 2026-11-09 00:00 UTC = 1794182400
$ redis-cli EXPIREAT lb:week:2026-W44 1794182400
(integer) 1
$ redis-cli TTL lb:week:2026-W44
(integer) 1177200`, "redis-cli"),
        p("`EXPIREAT` nhận thời gian Unix tuyệt đối, cách rõ ràng nhất để nói \"bảng này kết thúc vào đúng thời điểm đó\". Model in-memory trong thử thách chỉ có `EXPIRE`, nên ở đó bạn chuyển đổi: số giây còn lại = `Math.ceil((retentionEnd - now) / 1000)`. Đặt lại cùng một mốc kết thúc ở mỗi lần ghi không gây hại gì. Thêm một quy tắc: nếu mốc kết thúc thời gian lưu giữ đã qua khi một event đến (bài nộp của một người học được chấm sau một đợt ngừng hoạt động dài), hãy bỏ qua hẳn bảng tuần. Bảng mọi thời đại vẫn tính số điểm đó."),

        h2("5. Ví dụ chi tiết: đọc bảng xếp hạng bằng ioredis"),
        p("Đường đọc ngắn gọn khi các quy tắc đã cố định. ioredis trả về reply `WITHSCORES` dưới dạng một mảng string phẳng, nên hãy chuyển đổi một lần:"),
        code("typescript", `
type Entry = { rank: number; learnerId: string; score: number };

// [member, score, member, score, ...] -> entries with ordinal ranks starting at firstRank
function toEntries(flat: string[], firstRank: number): Entry[] {
    const entries: Entry[] = [];
    for (let i = 0; i < flat.length; i += 2) {
        entries.push({ rank: firstRank + i / 2, learnerId: flat[i], score: Number(flat[i + 1]) });
    }
    return entries;
}

async function top(redis: Redis, key: string, n: number): Promise<Entry[]> {
    if (!Number.isInteger(n) || n < 1) return [];      // ZRANGE key 0 -1 would return the whole board
    const flat = await redis.zrange(key, 0, n - 1, "REV", "WITHSCORES");
    return toEntries(flat, 1);
}`, "leaderboard.read.ts"),
        p("Hai chi tiết gánh phần lớn sức nặng. Guard trên `n` không phải để trang trí: với `n = 0`, index cuối là `-1`, nghĩa là \"tới phần tử cuối cùng\", nên một request lấy không mục nào lại trả về cả 4.812 mục. Và thứ hạng được tính từ vị trí (`firstRank + i / 2`), không bao giờ gõ tay - đó cũng là cách ô \"Quanh bạn\" hoạt động: hỏi ZREVRANK index của người học, bắt đầu cửa sổ từ hai vị trí phía trên nhưng **không thấp hơn index 0**, và đánh số các mục từ điểm bắt đầu bạn thực sự dùng."),
        p("Ghép phần còn lại. Thử thách cho bạn một model in-memory của các lệnh Redis (cùng tên và ngữ nghĩa, kể cả index âm và hết hạn trên một đồng hồ giả) và yêu cầu key tuần, ghi một điểm số lên cả hai bảng theo quy tắc lưu giữ, top N, và thứ hạng của một người học cùng những người xung quanh:"),
        challenge("chal_coding_rdp_312"),

        h2("6. Cách kiểm chứng một bảng xếp hạng"),
        bullets([
            "**Các trường hợp biên, làm bằng tay.** Trong redis-cli, xem người học đầu tiên, thứ hai, cuối cùng và một người học không có trong bảng: `ZREVRANK` trả về `0`, `1`, `ZCARD - 1` và `(nil)`. API của bạn nên hiện thứ hạng 1, 2, kích thước bảng, và \"chưa xếp hạng\" - không bao giờ là 0 và không bao giờ là lỗi.",
            "**Unit test với fake.** Bảng 5 người học có điểm số bằng nhau chốt quy tắc đồng điểm; timestamp lúc 23:59:59 UTC Chủ nhật, 00:00:00 UTC thứ Hai, ngày 30 tháng 12 và ngày 1 tháng 1 chốt key tuần. Các bài kiểm thử của thử thách là một danh sách tốt để sao chép.",
            "**Khớp với nguồn dữ liệu gốc.** Một job chạy hằng đêm so sánh top 100 của `lb:all` với `SELECT learner_id, total FROM learner_totals ORDER BY total DESC, learner_id DESC LIMIT 100`. Để ý tiêu chí phụ `learner_id DESC`: thiếu nó, PostgreSQL có thể sắp các tổng điểm bằng nhau khác Redis và job sẽ báo sai lệch giả.",
            "**Hết hạn.** `redis-cli --scan --pattern 'lb:week:*'` nên liệt kê một ít key, và `TTL` trên mỗi key nên dương và giảm dần theo ngày - không bao giờ là `-1`.",
        ]),

        h2("7. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Hiện ZREVRANK làm thứ hạng.** Người học giỏi nhất là \"#0\". Dấu hiệu: một bài kiểm thử cho người học đứng đầu mong đợi thứ hạng 1.",
            "**Index bắt đầu âm.** `rank - 2` với hai người học đứng đầu đếm từ cuối bảng và không trả về gì (hoặc trả về sai người). Dấu hiệu: một cửa sổ rỗng hoặc kỳ lạ cho thứ hạng 1 và 2 trong một bài kiểm thử; chặn dưới bằng `Math.max(0, ...)`.",
            "**Top bằng 0 trả về tất cả.** `ZREVRANGE key 0 n-1` với `n = 0` là `0 -1`. Dấu hiệu: một cảnh báo về kích thước response, hoặc một bài kiểm thử với `n = 0` mong đợi danh sách rỗng.",
            "**Năm dương lịch trong key tuần ISO.** Những ngày cuối tháng 12 rơi vào bảng của đầu năm đó. Dấu hiệu: một bài kiểm thử với 2024-12-30 và 2027-01-01 mong đợi 2025-W01 và 2026-W53.",
            "**Không có thời hạn hết hạn, hoặc thời hạn trượt.** `TTL` bằng `-1`, hoặc một TTL nhảy lên lại sau mỗi event, và các tuần cũ xuất hiện trở lại sau một event đến muộn. Dấu hiệu: scan `lb:week:*` và kiểm tra TTL; phát lại một event đến muộn trong một bài kiểm thử.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Sorted set trả lời \"cộng điểm\", \"top N\" và \"thứ hạng của tôi\" với O(log N); PostgreSQL vẫn là nguồn dữ liệu gốc, và một bảng nhỏ có thể không cần Redis chút nào.",
            "Điểm số bằng nhau được sắp theo byte của phần tử, không theo thời gian. Hãy chọn một quy tắc xếp hạng (CodeDev: tuần tự, theo thứ tự của Redis), ghi nó ra, và kiểm thử các trường hợp biên: đầu tiên, thứ hai, cuối cùng, không có trong bảng, và n = 0.",
            "Bảng tuần có key theo tuần ISO của thời điểm event (năm ISO của ngày thứ Năm) và hết hạn tại một mốc cố định sau khi tuần kết thúc; event đến muộn không được làm một bảng cũ sống lại.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis: Sorted sets - https://redis.io/docs/latest/develop/data-types/sorted-sets/",
            "Tham chiếu lệnh Redis: ZRANGE (REV, negative indexes), ZREVRANK, ZINCRBY, EXPIREAT",
            "Tuần theo ISO 8601: tuần bắt đầu vào thứ Hai; tuần 1 chứa ngày thứ Năm đầu tiên của năm",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm thứ hạng đồng hạng (1, 2, 2, 4) cạnh thứ hạng tuần tự bằng ZCOUNT, và đo chi phí: thêm một lệnh cho mỗi người học trong cửa sổ. Sau đó viết truy vấn đối chiếu hằng đêm cho bảng xếp hạng của chính bạn và chạy nó trên một bản sao staging của Redis."),
    ],
});
