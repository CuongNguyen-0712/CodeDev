// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách chọn cấu trúc dữ liệu Redis theo access pattern",
    description:
        "Bảng xếp hạng của CodeDev nằm trong một chuỗi JSON: mỗi lần điểm số thay đổi đều phải đọc, parse, sửa và ghi lại 2 MB. Bạn sẽ học cách bắt đầu từ access pattern - những thao tác đọc và ghi nào diễn ra, bao lâu một lần, trên bao nhiêu dữ liệu - rồi chọn string, hash, set, sorted set, list hay stream cho khớp, cách đo bộ nhớ và tìm key lớn bằng redis-cli, và vì sao Redis giữ bản sao còn PostgreSQL giữ dữ liệu gốc.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev (NestJS API, PostgreSQL, Redis)",
        problem:
            "Trong cuộc thi lập trình tháng Mười, API tại https://api.codedev.test chậm như rùa mỗi khi có người học vượt qua một thử thách. p95 của POST /submissions tăng từ 180 ms lên 2,4 s, lưu lượng mạng ra của Redis lên tới 90 MB/s, và hai người học báo rằng số điểm họ rõ ràng đã đạt được bị thiếu trên bảng xếp hạng. Bảng xếp hạng là một string Redis, leaderboard:global, chứa một object JSON khoảng 40.000 người học: mỗi lần điểm số thay đổi lại đọc toàn bộ giá trị 2 MB, parse nó trong Node.js, đổi một con số rồi ghi 2 MB trở lại.",
    },

    content: [
        h2("1. Sự cố: một key, 2 MB cho mỗi lần ghi"),
        p("Ticket mà kỹ sư trực mở vào tối diễn ra cuộc thi, rút gọn:"),
        code("text", `
INC-2026-1014  Leaderboard writes saturate Redis during the contest
Impact   POST /submissions p95 180 ms -> 2.4 s (19:00-20:10), 2 learners missing points
Signals  Redis network out 90 MB/s (normal: 3 MB/s); Node.js event loop lag up to 600 ms
         SLOWLOG: GET/SET leaderboard:global 9-14 ms each
Size     STRLEN leaderboard:global = 2,097,152 bytes (~40,000 learners)
Rate     ~22 score changes/s at peak -> ~44 MB/s read + ~44 MB/s written`, "incident"),
        p("Và đây là đoạn code ghi mọi điểm số:"),
        code("typescript", `
// leaderboard.service.ts - the version that shipped
async addPoints(userId: string, points: number): Promise<void> {
    const raw = await this.redis.get("leaderboard:global");          // 2 MB over the network
    const board: Record<string, number> = raw ? JSON.parse(raw) : {}; // ~15 ms of CPU, event loop blocked
    board[userId] = (board[userId] ?? 0) + points;                    // the only real change: one number
    await this.redis.set("leaderboard:global", JSON.stringify(board)); // 2 MB back
}`, "leaderboard.service.ts"),
        p("Không có gì ở đây là bug của Redis. Redis làm đúng những gì được yêu cầu: lưu và trả về một string 2 MB. Thiết kế đã coi Redis là chỗ để gửi một document JSON, và document đó lớn dần theo số người học. Mỗi lần ghi phải trả giá cho cả bảng xếp hạng, và trang top 10 lại trả giá đó thêm một lần ở mỗi lần đọc."),
        p("Hai điểm số bị mất là một bug thứ hai, âm thầm hơn: hai instance API đọc cùng một phiên bản của string, mỗi bên cộng điểm của mình rồi ghi đè toàn bộ, và lần ghi thứ hai lặng lẽ thay thế lần ghi thứ nhất. Mục 4 sẽ chỉ ra vì sao."),

        h2("2. Đọc bằng chứng với redis-cli"),
        p("Trước khi thay đổi bất cứ thứ gì, hãy đo xem trong Redis có gì. Các lệnh này an toàn trên một replica production và trên hầu hết primary (mỗi lệnh là O(1) hoặc chỉ đọc một key), với một cảnh báo được ghi chú bên dưới:"),
        code("bash", `
$ redis-cli TYPE leaderboard:global
string
$ redis-cli STRLEN leaderboard:global
(integer) 2097152
$ redis-cli MEMORY USAGE leaderboard:global
(integer) 2105400            # bytes, including Redis's own overhead for the key
$ redis-cli OBJECT ENCODING leaderboard:global
"raw"
$ redis-cli --bigkeys        # samples every key with SCAN; run it on a replica if you can
...
Biggest string found "leaderboard:global" has 2097152 bytes`, "terminal"),
        bullets([
            "`TYPE` cho bạn biết một key thực sự là cấu trúc nào. `STRLEN` (với string) và `HLEN`, `SCARD`, `ZCARD`, `LLEN`, `XLEN` (với các cấu trúc còn lại) cho biết kích thước tính bằng số phần tử.",
            "`MEMORY USAGE key` ước lượng số byte một key chiếm, tính cả overhead. Với key tổng hợp lớn, lệnh này lấy mẫu các phần tử; `MEMORY USAGE key SAMPLES 0` đo mọi phần tử (chậm hơn).",
            "`redis-cli --bigkeys` duyệt keyspace bằng `SCAN` và báo cáo key lớn nhất của mỗi kiểu. Các phiên bản redis-cli mới hơn còn có `--memkeys` (theo bộ nhớ) - hãy xem `redis-cli --help` trên phiên bản của bạn. Cả hai đều thêm tải, nên ưu tiên chạy trên replica.",
            "`SLOWLOG GET 10` liệt kê các lệnh chậm nhất gần đây cùng thời gian chạy tính bằng micro giây. Một lệnh `GET` thông thường cho key nhỏ mất vài micro giây; 9-14 ms nghĩa là payload mới là vấn đề.",
        ]),
        callout("warning", "Không bao giờ chạy KEYS * trên production",
            "KEYS duyệt toàn bộ keyspace trong một lệnh chặn. Với vài triệu key, nó làm mọi client khác đứng hình nhiều giây. Hãy dùng SCAN với một pattern MATCH và một COUNT, lệnh này trả về một cursor và mỗi lần một lô nhỏ."),

        h2("3. Bắt đầu từ access pattern, không phải từ dữ liệu"),
        p("Trong PostgreSQL, bạn mô hình hóa dữ liệu trước và để query planner tìm cách trả lời mọi truy vấn. Redis không có planner: mỗi cấu trúc trả lời rẻ một vài thao tác và đắt với phần còn lại. Vì vậy bạn bắt đầu từ đầu bên kia và ghi ra, cho từng tính năng, **những thao tác nào chạy, bao lâu một lần, và trên bao nhiêu dữ liệu**. Sau đó chọn cấu trúc có các thao tác rẻ đúng là những thao tác đó."),
        p("Đây là năm tính năng dùng Redis của CodeDev, được viết theo cách đó:"),
        bullets([
            "**Cache trang khóa học.** Đọc cả khóa học theo id, hàng nghìn lần mỗi giây; hiếm khi ghi (khi admin chỉnh sửa). Luôn được đọc và thay thế nguyên khối. **String** chứa JSON, key `course:<id>`, có TTL: `GET`, `SET ... EX`. Bài 2.",
            "**Session.** Đọc ở mọi request đã xác thực; vài trường nhỏ (userId, device, createdAt) đôi khi được đọc hoặc cập nhật riêng lẻ; phải biến mất sau một thời gian không hoạt động. Một **hash** cho mỗi session, key `sess:<id>`, có TTL: `HGETALL`, `HSET`, `EXPIRE`. Bài 3.",
            "**Người học đang online.** \"Ai đã hoạt động trong 5 phút qua\", số lượng và tư cách thành viên. Một **set** trả lời tư cách thành viên (`SISMEMBER`) và số lượng (`SCARD`) với O(1), nhưng một phần tử của set không thể tự hết hạn. Vì \"gần đây\" là chuyện thời gian, một **sorted set** với score là thời điểm thấy lần cuối hợp hơn: `ZADD online <ts> <userId>`, `ZREMRANGEBYSCORE online -inf <ts-300000>`, `ZCARD online`.",
            "**Bảng xếp hạng.** Cộng điểm cho một người học (nhiều lần mỗi giây), đọc top N, đọc thứ hạng của một người học. Một **sorted set**: `ZINCRBY`, `ZRANGE ... REV`, `ZREVRANK` - mỗi lệnh O(log N) cộng với kích thước phần bạn đọc. Chương 3.",
            "**Activity feed.** \"20 việc gần nhất đã xảy ra trong khóa học này\", được thêm vào liên tục, đọc mới nhất trước, bỏ các mục cũ. Một **list** có giới hạn (`LPUSH` + `LTRIM`) là đơn giản nhất; một **stream** (`XADD ... MAXLEN ~ 1000`, `XREVRANGE ... COUNT 20`) thêm id kèm timestamp và cho phép nhiều consumer đọc độc lập.",
        ]),
        callout("info", "String không chỉ dành cho văn bản",
            "Một string Redis là một mảng byte tối đa 512 MB. Đó là cấu trúc phù hợp cho một giá trị bạn luôn đọc và ghi nguyên khối: một blob JSON, một bộ đếm (INCR), một lock token (SET NX EX). Sai lầm trong sự cố không phải là dùng string; mà là nhét vào một string thứ được cập nhật từng mục một."),
        h3("Khi nào hoàn toàn không nên đưa vào Redis"),
        p("Mọi cấu trúc ở trên đều giữ một **bản sao** hoặc một sự kiện **ngắn hạn**. Redis giữ dữ liệu trong bộ nhớ và ghi xuống đĩa theo cấu hình persistence: với RDB snapshot bạn có thể mất các lần ghi kể từ snapshot gần nhất, với `appendfsync everysec` khoảng một giây ghi, và với replication một lần failover có thể làm rơi các lần ghi mà primary cũ đã xác nhận nhưng chưa kịp gửi đi. Với `maxmemory` và một eviction policy `allkeys-*`, Redis còn có thể chủ động xóa key để lấy chỗ. Điều đó ổn với cache, vốn dựng lại được, và với session, vốn tạo lại được bằng cách đăng nhập lại. Nó không ổn với số điểm người học đã đạt được. CodeDev lưu mọi thay đổi điểm số trong một bảng PostgreSQL; sorted set được suy ra từ đó và có thể dựng lại (bài 6 và 9)."),
        p("Và có những dữ liệu chưa cần đến Redis. Nếu PostgreSQL trả lời trang khóa học trong 3 ms nhờ một index và database đang ở mức 15% CPU, một lớp cache chỉ thêm một bản sao cần giữ cho đúng mà không mang lại gì đo được. Hãy thêm Redis khi một phép đo cho thấy bạn cần nó."),

        h2("4. Ví dụ chi tiết: bảng xếp hạng dưới dạng sorted set"),
        p("Cùng tính năng, cấu trúc được chọn từ access pattern. Mỗi người học là một phần tử, score là số điểm của người học:"),
        code("bash", `
$ redis-cli ZINCRBY lb:contest:2026-10 30 u_1042      # add 30 points, atomically, on the server
"1290"
$ redis-cli ZRANGE lb:contest:2026-10 0 9 REV WITHSCORES   # top 10 (Redis 6.2+; older: ZREVRANGE ... WITHSCORES)
 1) "u_77"
 2) "2410"
 3) "u_1042"
 4) "1290"
 ...
$ redis-cli ZREVRANK lb:contest:2026-10 u_1042         # 0-based rank from the top
(integer) 1
$ redis-cli ZCARD lb:contest:2026-10
(integer) 40112
$ redis-cli OBJECT ENCODING lb:contest:2026-10
"skiplist"`, "terminal"),
        p("Giờ một lần đổi điểm số chỉ gửi vài chục byte và tốn O(log N) trên server. Truy vấn top 10 đọc mười phần tử, không phải 40.000. Trong NestJS với ioredis, service trở thành:"),
        code("typescript", `
import { Inject, Injectable } from "@nestjs/common";
import type { Redis } from "ioredis";
import { REDIS } from "../redis/redis.module";

@Injectable()
export class LeaderboardService {
    constructor(@Inject(REDIS) private readonly redis: Redis) {}

    // Called after the score change is committed in PostgreSQL (the source of truth).
    async addPoints(contestId: string, userId: string, points: number): Promise<void> {
        await this.redis.zincrby(\`lb:contest:\${contestId}\`, points, userId);
    }

    async top(contestId: string, n: number): Promise<Array<{ userId: string; points: number }>> {
        const flat = await this.redis.zrevrange(\`lb:contest:\${contestId}\`, 0, n - 1, "WITHSCORES");
        const rows: Array<{ userId: string; points: number }> = [];
        for (let i = 0; i < flat.length; i += 2) rows.push({ userId: flat[i], points: Number(flat[i + 1]) });
        return rows;
    }
}`, "leaderboard.service.ts"),
        callout("info", "ioredis hay node-redis",
            "ioredis nhận tham số theo thứ tự của Redis (zincrby(key, increment, member); zrevrange(key, start, stop, \"WITHSCORES\") trả về một mảng phẳng). node-redis v4+ dùng method camelCase và object tùy chọn (zIncrBy, zRangeWithScores(key, 0, 9, { REV: true })). Tên method và dạng giá trị trả về khác nhau giữa các phiên bản lớn: hãy xem tài liệu của phiên bản trong package.json của bạn."),
        h3("Vì sao phiên bản cũ làm mất điểm"),
        p("Redis chạy từng lệnh một, nên mỗi lệnh đơn lẻ là atomic. Một **chuỗi** lệnh từ một client thì không: lệnh của các client khác có thể chen vào giữa. Với hai instance API:"),
        code("text", `
instance A: GET leaderboard:global        -> {..., "u_88": 400, "u_91": 120}
instance B: GET leaderboard:global        -> {..., "u_88": 400, "u_91": 120}
instance A: SET leaderboard:global {..., "u_88": 430, "u_91": 120}   OK
instance B: SET leaderboard:global {..., "u_88": 400, "u_91": 150}   OK   <- A's +30 is gone`, "lost update"),
        p("`ZINCRBY` (hoặc `HINCRBY`, `INCRBY`) đưa thao tác đọc-sửa-ghi vào trong Redis, nơi nó chạy như một lệnh duy nhất. Khi bạn thực sự cần nhiều lệnh hoạt động như một, hãy dùng transaction `MULTI`/`EXEC` với `WATCH`, hoặc một Lua script - bài 4 và chương 3 sẽ quay lại chuyện này."),
        h3("Key lớn và encoding nhỏ"),
        bullets([
            "**Key lớn là vấn đề độ trễ, không chỉ là vấn đề bộ nhớ.** Đọc, ghi, xóa hay migrate nó đều chặn Redis trong suốt thời gian đó. Dùng `UNLINK` thay cho `DEL` để giải phóng một key lớn ở background (Redis 4+).",
            "**Collection lớn lên không giới hạn trừ khi bạn đặt giới hạn cho nó.** Một feed list cần `LTRIM`, một stream cần `MAXLEN` hoặc `MINID`, một sorted set theo cuộc thi cần một key cho mỗi cuộc thi và một TTL hoặc một job dọn dẹp khi cuộc thi kết thúc.",
            "**Hash, set và sorted set nhỏ được lưu gọn.** Dưới một ngưỡng (trong Redis 7 và 8, mặc định là 512 phần tử với hash, 128 với set và sorted set, và giá trị 64 byte: `hash-max-listpack-entries` và các cấu hình tương tự) chúng dùng encoding `listpack`, tốn ít bộ nhớ hơn nhiều so với cấu trúc đầy đủ. `OBJECT ENCODING` cho biết một key đang dùng encoding nào. Đó là lý do một hash cho mỗi session lại rẻ.",
            "**Tên key cũng tốn bộ nhớ.** Hàng triệu key với prefix dài sẽ cộng dồn lại; prefix ngắn, nhất quán (`sess:`, `course:`, `lb:`) dễ scan hơn và rẻ hơn.",
        ]),

        challenge("chal_quiz_rdp_111"),

        h2("5. Cách kiểm chứng thiết kế mới"),
        numbered([
            "**Kích thước mỗi thao tác.** Chạy `redis-cli --stat` hoặc theo dõi `INFO stats` (`total_net_input_bytes`, `total_net_output_bytes`) trong khi phát lại một phút lưu lượng cuộc thi trên staging. Số byte cho mỗi lần đổi điểm số phải giảm từ megabyte xuống dưới một trăm.",
            "**Độ trễ của lệnh.** `SLOWLOG RESET`, phát lại, rồi `SLOWLOG GET 10`: không được có lệnh bảng xếp hạng nào xuất hiện. `redis-cli --latency` chạy song song phải nằm trong khoảng dưới một mili giây.",
            "**Tính đúng đắn khi chạy đồng thời.** Một bài kiểm thử bắn 1.000 lời gọi `addPoints(..., 1)` đồng thời cho cùng một người học từ nhiều connection phải kết thúc với đúng 1.000 điểm cộng thêm. Phiên bản JSON trượt bài này; `ZINCRBY` vượt qua.",
            "**Bộ nhớ.** `MEMORY USAGE lb:contest:2026-10` và `INFO memory` (`used_memory`) trước và sau. Sorted set tốn nhiều hơn cho mỗi phần tử so với JSON gọn - hãy chờ đợi tổng số byte nhiều hơn, được chi cho cấu trúc giúp mỗi thao tác trở nên rẻ.",
            "**Khả năng dựng lại.** Xóa key trên staging và chạy việc dựng lại từ PostgreSQL (bài 9). Nếu bạn không dựng lại được, Redis đã trở thành nguồn dữ liệu gốc của bạn.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Một collection được serialize vào một string.** Cách nhận ra: `GET` + `JSON.parse` + sửa một mục + `JSON.stringify` + `SET` trong cùng một hàm, hoặc một key string có `STRLEN` cứ tăng theo số người dùng.",
            "**Đọc-sửa-ghi qua nhiều lệnh.** Cách nhận ra: một giá trị được đọc bằng `GET`/`HGET`, sửa trong Node.js rồi ghi lại. Khi chạy đồng thời, nó làm mất cập nhật. Hãy dùng lệnh atomic (`INCRBY`, `HINCRBY`, `ZINCRBY`) hoặc một transaction.",
            "**Dùng set hoặc hash cho thứ có thứ tự.** Cách nhận ra: `HGETALL` hoặc `SMEMBERS` rồi sort trong code ứng dụng để lấy top N. Cách đó đọc toàn bộ collection mỗi lần; sorted set chỉ đọc phần bạn trả về.",
            "**Collection không có giới hạn.** Cách nhận ra: `LPUSH` hoặc `XADD` không có `LTRIM` hay `MAXLEN`, hoặc key không có TTL mà không ai xóa. `--bigkeys` sẽ tìm ra chúng vài tháng sau.",
            "**Redis là bản duy nhất.** Cách nhận ra: một tính năng có dữ liệu không tồn tại ở đâu khác, và không có script dựng lại. Hãy hỏi chuyện gì xảy ra sau `FLUSHALL` hoặc một lần failover; nếu câu trả lời là \"chúng ta mất nó\", nó thuộc về PostgreSQL.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Ghi ra các thao tác, tần suất và kích thước của chúng trước; rồi chọn cấu trúc Redis có các lệnh rẻ chính là những thao tác đó - string cho giá trị nguyên khối, hash cho bản ghi nhỏ, sorted set cho xếp hạng và cửa sổ thời gian, list hoặc stream cho feed.",
            "Đo bằng `TYPE`, `MEMORY USAGE`, `OBJECT ENCODING`, `--bigkeys` và `SLOWLOG`; một key có kích thước tăng theo số người dùng và bị ghi lại nguyên khối là một sự cố đang chờ xảy ra.",
            "Redis giữ bản sao và các sự kiện ngắn hạn. PostgreSQL giữ những gì bạn không thể để mất, và mọi thứ trong Redis đều có thể dựng lại từ đó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis: Understand Redis data types - redis.io/docs/latest/develop/data-types/",
            "Tài liệu Redis: Sorted sets - redis.io/docs/latest/develop/data-types/sorted-sets/",
            "Tài liệu Redis: Redis persistence - redis.io/docs/latest/operate/oss_and_stack/management/persistence/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy Redis ở local (docker run -p 6379:6379 redis:7), ghi 40.000 người học vào một chuỗi JSON và vào một sorted set, rồi so sánh MEMORY USAGE, OBJECT ENCODING và thời gian của một lần đổi điểm số ở mỗi cách (redis-cli --latency trong khi một script cập nhật điểm số). Sau đó viết một bảng một trang cho dự án của bạn: tính năng, thao tác, tần suất, cấu trúc được chọn, TTL, và nguồn dữ liệu gốc nằm ở đâu."),
    ],
});
