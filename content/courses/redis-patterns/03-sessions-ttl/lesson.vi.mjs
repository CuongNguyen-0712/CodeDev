// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Session key với TTL: tạo, gia hạn & xóa",
    description:
        "Sau một lần refactor, session của CodeDev được ghi mà không có TTL: Redis phình lên 4,1 triệu session key cho 20.000 người học đang hoạt động, và \"Đăng xuất khỏi mọi thiết bị\" bị timeout khi quét chúng trong lúc session của kẻ tấn công vẫn sống. Bạn sẽ học cách lưu session dưới dạng hash có TTL, trượt thời hạn khi được dùng nhưng giới hạn bằng một vòng đời tuyệt đối, giữ một set chỉ mục theo người dùng để đăng xuất mọi nơi trở nên rẻ, dọn dẹp chỉ mục đó, và kiểm chứng tất cả bằng redis-cli cùng một đồng hồ giả.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev (NestJS API, PostgreSQL, Redis)",
        problem:
            "Một người học báo rằng có người đã dùng tài khoản của họ. Bộ phận hỗ trợ đặt lại mật khẩu và bấm \"Đăng xuất khỏi mọi thiết bị\"; request bị timeout sau 30 giây, và sáng hôm sau thiết bị lạ vẫn đang nộp code dưới tên người học đó. Cuộc điều tra phát hiện một lần refactor ba tháng trước đã thay SET ... EX bằng HSET cho session và bỏ mất TTL, nên không session nào từng hết hạn, và chức năng đăng xuất mọi nơi tìm session của một người dùng bằng cách quét mọi key sess:*.",
    },

    content: [
        h2("1. Sự cố: những session không bao giờ kết thúc"),
        p("Những gì cuộc điều tra thu thập được trên Redis primary và trong log của API:"),
        code("bash", `
$ redis-cli INFO keyspace
db0:keys=4187331,expires=212904,avg_ttl=402113
$ redis-cli --scan --pattern 'sess:*' --count 1000 | wc -l
4102786
$ redis-cli TTL sess:5b1e0c9a
(integer) -1                     # no expiry
$ redis-cli HGETALL sess:5b1e0c9a
1) "userId"     2) "u_31877"
3) "device"     4) "Chrome on Windows"
5) "createdAt"  6) "1784470200000"   # 19 Jul 2026, three months ago`, "terminal"),
        code("text", `
2026-10-24T09:12:44Z POST /auth/sign-out-all user=u_52210 -> 504 after 30001 ms
2026-10-24T09:12:44Z SessionService.signOutAll: SCAN sess:* scanned 1.9M keys, deleted 2, aborted (timeout)
2026-10-25T07:03:10Z POST /submissions user=u_52210 session=e40a71f3 device="Android 14" -> 201`, "api.log"),
        p("Hai sự thật giải thích mọi chuyện. `INFO keyspace` cho thấy 4,19 triệu key nhưng chỉ 213.000 key có TTL: các session hash không có TTL nào, nên mọi lần đăng nhập kể từ lần refactor vẫn còn đó - khoảng 200 lần số người học hoạt động trong một tháng. Và cách duy nhất để tìm session của một người học là quét tất cả, đọc `userId` của từng cái, việc mà không request nào làm xong được trong giới hạn timeout 30 giây."),
        p("Bản thân lần refactor trông vô hại. Code cũ là một lệnh, `SET sess:<id> <json> EX 1800`. Code mới lưu các trường riêng rẽ để guard đọc được `userId` mà không phải parse JSON - `HSET` không có tùy chọn `EX`, và không ai thêm `EXPIRE`."),

        h2("2. Một session trong Redis phải đảm bảo điều gì"),
        p("Session là trạng thái ngắn hạn: \"trình duyệt này đã chứng minh nó là người học u_31877, và vẫn đang ở đây\". Mất session chỉ tốn một lần đăng nhập, không mất dữ liệu, đó là lý do Redis là nơi tốt cho nó và PostgreSQL không cần `lastSeen` của mọi request. Nhưng session cũng là một thông tin xác thực. Từ đó có bốn quy tắc:"),
        numbered([
            "**Nó hết hạn khi không được dùng.** Một idle TTL (CodeDev: 30 phút) giới hạn thiệt hại của một session token bị bỏ lại trên máy tính dùng chung.",
            "**Việc sử dụng gia hạn nó, nhưng không mãi mãi.** Mỗi request đã xác thực đẩy thời hạn về phía trước (`EXPIRE` lần nữa), để người học đang hoạt động không bị đăng xuất giữa bài học. Một **vòng đời tuyệt đối** (CodeDev: 12 giờ sau khi đăng nhập) chặn trần việc trượt đó, để một token bị đánh cắp mà kẻ tấn công cứ dùng tiếp rồi cũng chết.",
            "**Nó có thể bị xóa theo yêu cầu.** Đăng xuất khỏi một thiết bị xóa một key; đăng xuất mọi nơi (sau khi đặt lại mật khẩu, hoặc từ trang \"Thiết bị của bạn\") xóa mọi session của một người dùng - nhanh chóng, không phải quét keyspace.",
            "**Mọi key nó tạo ra cũng hết hạn.** Các chỉ mục trỏ tới session không được sống lâu hơn chúng.",
        ]),
        callout("info", "Khi nào không nên tự làm",
            "Nếu framework của bạn đã lưu session trong Redis (ví dụ express-session với connect-redis), hãy dùng tùy chọn TTL của nó thay vì tự viết store, và kiểm tra nó xử lý đăng xuất mọi nơi thế nào - nhiều store không có chỉ mục theo người dùng. Một JWT stateless không có session phía server thì không thể thu hồi trước khi hết hạn: nếu bạn cần đăng xuất mọi nơi, bạn cần trạng thái phía server ở đâu đó."),

        h2("3. Bố cục: một hash cho mỗi session, một set cho mỗi người dùng"),
        code("bash", `
# sign-in at 2026-10-26 08:00:00 UTC (1793001600000 ms)
HSET   sess:7c2e19d4 userId u_31877 device "Chrome on Windows" createdAt 1793001600000
EXPIRE sess:7c2e19d4 1800                      # idle TTL
SADD   user:u_31877:sessions 7c2e19d4          # the user's index
EXPIRE user:u_31877:sessions 43200             # no session can outlive this

# every authenticated request
HGETALL sess:7c2e19d4                          # empty reply = signed out
EXPIRE  sess:7c2e19d4 <min(1800, seconds left until createdAt + 12 h)>

# sign out of this device
DEL  sess:7c2e19d4
SREM user:u_31877:sessions 7c2e19d4

# sign out everywhere
SMEMBERS user:u_31877:sessions                 # -> ids
DEL  sess:<id1> sess:<id2> ...                 # returns how many still existed
SREM user:u_31877:sessions <id1> <id2> ...     # the set disappears when it is empty`, "redis-cli"),
        bullets([
            "**Một hash cho mỗi session** lưu các trường riêng rẽ (`HGET sess:<id> userId` đọc một trường), giữ encoding listpack gọn ở kích thước này, và nhận TTL cho cả key. Trường của hash không thể có TTL riêng trước Redis 7.4 (`HEXPIRE`); TTL ở mức key là tất cả những gì bạn cần ở đây.",
            "**Session id là bí mật.** Hãy tạo nó bằng CSPRNG (`crypto.randomBytes(32).toString(\"base64url\")` trong Node.js), đặt nó trong một cookie `HttpOnly`, `Secure`, `SameSite`, và không bao giờ suy ra nó từ user id. Từ chối tạo session có key đã tồn tại: trùng id nghĩa là có bug hoặc có người đang phát lại một id.",
            "**Set chỉ mục** `user:<id>:sessions` trả lời \"người dùng này có những session nào\" trong một lệnh, nên đăng xuất mọi nơi tốn chi phí theo số session của người dùng đó, không theo số key trong Redis.",
        ]),
        h3("Chỉ mục sẽ bị cũ, và điều đó là bình thường"),
        p("Redis không có foreign key. Khi `sess:7c2e19d4` hết hạn, không có gì gỡ `7c2e19d4` khỏi `user:u_31877:sessions`. Vì vậy chỉ mục chứa lẫn id còn sống và id đã chết, và code phải coi nó là một gợi ý:"),
        bullets([
            "**Đăng xuất mọi nơi** xóa mọi key được liệt kê; `DEL` đơn giản bỏ qua những key đã mất và trả về số key nó thực sự xóa - đó là con số trung thực để hiển thị. Sau đó nó gỡ đúng những id đó khỏi chỉ mục.",
            "**Liệt kê thiết bị** đọc từng session được liệt kê; một `HGETALL` rỗng nghĩa là session đã hết hạn, nên tiện tay `SREM` nó khỏi chỉ mục.",
            "**Chỉ mục cũng cần TTL.** Hãy đặt cho nó vòng đời tuyệt đối ở mỗi lần đăng nhập: không session nào trong đó sống quá 12 giờ sau lần đăng nhập mới nhất, nên khi set hết hạn, mọi thứ nó trỏ tới đã biến mất rồi. Nếu không, một người học không bao giờ quay lại sẽ để lại một set mãi mãi.",
        ]),
        h3("Thời hạn trượt có giới hạn trần"),
        p("Ở mỗi request, hãy tính số giây còn lại tới hạn chót tuyệt đối, `floor((createdAt + 12 h - now) / 1000)`, và đặt TTL bằng giá trị nhỏ hơn giữa số đó và idle TTL. Làm tròn **xuống**, để session không bao giờ sống quá giới hạn trần. Khi không còn gì, xóa session và trả về `401`. Redis cũng có thể biểu diễn hạn chót trực tiếp: `EXPIREAT`/`PEXPIREAT` nhận một thời điểm Unix tuyệt đối, và Redis 7 thêm các tùy chọn `EXPIRE ... GT`/`LT` để chỉ kéo dài hoặc chỉ rút ngắn TTL - hãy xem tài liệu lệnh cho phiên bản server của bạn trước khi dựa vào chúng."),

        challenge("chal_quiz_rdp_131"),

        h2("4. Ví dụ chi tiết: SessionStore trong NestJS"),
        p("Store mà nhóm đã đưa lên, dùng ioredis. Những lần ghi đi cùng nhau được đặt trong một transaction `MULTI`, để một lần crash không thể để lại session thiếu TTL - đúng kiểu hỏng hóc của sự cố:"),
        code("typescript", `
import { Inject, Injectable } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import type { Redis } from "ioredis";
import { REDIS } from "../redis/redis.module";

const IDLE_TTL_SECONDS = 1800;            // 30 min without a request
const ABSOLUTE_LIFETIME_SECONDS = 43200;  // 12 h after sign-in, however active

export type Session = { id: string; userId: string; device: string; createdAt: number };

@Injectable()
export class SessionStore {
    constructor(@Inject(REDIS) private readonly redis: Redis, private readonly now: () => number = Date.now) {}

    async create(userId: string, device: string): Promise<string> {
        const id = randomBytes(32).toString("base64url");
        if (await this.redis.exists(\`sess:\${id}\`)) throw new Error("session id collision");   // a bug or a replayed id
        await this.redis
            .multi()
            .hset(\`sess:\${id}\`, { userId, device, createdAt: String(this.now()) })
            .expire(\`sess:\${id}\`, IDLE_TTL_SECONDS)
            .sadd(\`user:\${userId}:sessions\`, id)
            .expire(\`user:\${userId}:sessions\`, ABSOLUTE_LIFETIME_SECONDS)
            .exec();
        return id;
    }

    /** Called by the auth guard on every request. null = signed out (401). */
    async touch(id: string): Promise<Session | null> {
        const h = await this.redis.hgetall(\`sess:\${id}\`);
        if (!h.userId) return null;                        // ioredis returns {} for a missing key
        const createdAt = Number(h.createdAt);
        const left = Math.floor((createdAt + ABSOLUTE_LIFETIME_SECONDS * 1000 - this.now()) / 1000);
        if (left <= 0) {
            await this.remove(id, h.userId);
            return null;
        }
        await this.redis.expire(\`sess:\${id}\`, Math.min(IDLE_TTL_SECONDS, left));
        return { id, userId: h.userId, device: h.device, createdAt };
    }

    async remove(id: string, userId: string): Promise<void> {
        await this.redis.multi().del(\`sess:\${id}\`).srem(\`user:\${userId}:sessions\`, id).exec();
    }

    async removeAll(userId: string): Promise<number> {
        const index = \`user:\${userId}:sessions\`;
        const ids = await this.redis.smembers(index);
        if (ids.length === 0) return 0;
        const removed = await this.redis.del(...ids.map((id) => \`sess:\${id}\`));   // counts only keys that still existed
        await this.redis.srem(index, ...ids);                // only the ids we read: see below
        return removed;
    }
}`, "session.store.ts"),
        callout("info", "Khác biệt giữa các client",
            "ioredis nhận hset(key, object) và trả về {} từ hgetall cho key không tồn tại; node-redis v4+ dùng hSet(key, object), hGetAll và một multi() có exec() trả về các reply mà không kèm tuple lỗi. Hãy xem tài liệu của phiên bản client bạn dùng. Trong Redis Cluster, các key của một MULTI phải hash vào cùng một slot; sess:<id> và user:<id>:sessions thường không như vậy, nên hãy gửi chúng thành các lệnh riêng hoặc dùng hash tag."),
        p("Có hai chi tiết dễ bỏ sót. Guard gọi `touch` và không có gì khác động tới TTL: trang \"Thiết bị của bạn\" đọc session bằng `HGETALL` và không được gia hạn chúng, nếu không thì chỉ việc xem danh sách cũng giữ mọi thiết bị cũ ở trạng thái đăng nhập. Và `removeAll` chỉ gỡ khỏi chỉ mục những id nó đã đọc, thay vì xóa cả set: một lần đăng nhập chen vào giữa `SMEMBERS` và bước dọn dẹp vẫn giữ mục của nó trong chỉ mục, nên lần đăng xuất mọi nơi tiếp theo vẫn tìm thấy nó."),

        h2("5. Cách kiểm chứng"),
        numbered([
            "**Mọi session key đều có TTL.** `redis-cli --scan --pattern 'sess:*' --count 1000 | head -1000 | xargs -n1 redis-cli TTL | sort | uniq -c` không được có `-1` nào. Hãy cảnh báo khi tỉ lệ `expires / keys` từ `INFO keyspace` giảm - con số 213k trên 4,19M của sự cố lẽ ra đã kích hoạt cảnh báo ngay ngày đầu.",
            "**Trượt hoạt động và biết dừng.** Trên đồng hồ giả: đăng nhập, dùng session mỗi 25 phút; `TTL` giữ ở 1800 cho tới 30 phút cuối trước mốc 12 giờ, rồi co lại theo hạn chót, và request đầu tiên sau đó nhận `401`.",
            "**Session nhàn rỗi sẽ chết.** Đăng nhập, chờ 31 phút trên đồng hồ giả, gửi request: `401`, và `EXISTS sess:<id>` là `0`.",
            "**Đăng xuất mọi nơi rẻ và đầy đủ.** `SLOWLOG` không có lệnh quét nào; thời gian phản hồi không tăng theo tổng số key; sau đó mọi session của người dùng đó nhận `401`, và người dùng khác không bị ảnh hưởng.",
            "**Chỉ mục luôn nhỏ.** Sau khi liệt kê thiết bị, `SMEMBERS user:<id>:sessions` chỉ chứa những id có key còn tồn tại, và `TTL user:<id>:sessions` không bao giờ là `-1`.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**`HSET` mà không có `EXPIRE`.** Cách nhận ra: `TTL sess:<id>` trả về `-1`; `INFO keyspace` cho thấy `expires` thấp hơn nhiều so với `keys`; bộ nhớ tăng theo tổng số lần đăng nhập thay vì theo số người dùng đang hoạt động.",
            "**Trượt mà không có giới hạn tuyệt đối.** Cách nhận ra: `HGET sess:<id> createdAt` là một thời điểm nhiều ngày trước trên một key có `TTL` vẫn gần bằng idle TTL.",
            "**Tìm session của người dùng bằng `SCAN` hoặc `KEYS`.** Cách nhận ra: độ trễ của đăng xuất mọi nơi tăng theo kích thước Redis thay vì theo số thiết bị của người dùng.",
            "**Chỉ mục không bao giờ được dọn hoặc không bao giờ hết hạn.** Cách nhận ra: `SCARD user:<id>:sessions` lên tới hàng trăm với một người học có hai thiết bị, hoặc `TTL` của set là `-1`.",
            "**Việc đọc được tính là sử dụng.** Cách nhận ra: một trang admin hoặc trang \"Thiết bị của bạn\" gọi cùng hàm với auth guard; session cũ không bao giờ hết hạn với những người dùng hay xem danh sách thiết bị.",
        ]),

        challenge("chal_coding_rdp_132"),

        h2("7. Tóm tắt"),
        bullets([
            "Lưu session dưới dạng hash với TTL được đặt trong cùng transaction; trượt TTL khi có request đã xác thực, giới hạn bởi một vòng đời tuyệt đối tính từ lúc đăng nhập.",
            "Giữ một set chỉ mục theo người dùng để liệt kê và xóa session của một người dùng mà không phải quét; nó sẽ bị cũ, nên hãy dọn nó khi bạn đọc và cho nó một TTL riêng.",
            "Kiểm chứng bằng `TTL`, `INFO keyspace` và một đồng hồ giả: không key nào thiếu thời hạn, giới hạn nhàn rỗi và tuyệt đối được thực thi, và đăng xuất mọi nơi không phụ thuộc vào kích thước Redis.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis: EXPIRE (and its NX, XX, GT, LT options), EXPIREAT, TTL - redis.io/docs/latest/commands/expire/",
            "Tài liệu Redis: Understand Redis data types (hashes, sets) - redis.io/docs/latest/develop/data-types/",
            "OWASP Session Management Cheat Sheet: timeout khi không hoạt động và timeout tuyệt đối - cheatsheetseries.owasp.org",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm một trường lastSeen và một endpoint \"Thiết bị của bạn\" vào ứng dụng của bạn, hiển thị thiết bị và lần hoạt động gần nhất của mỗi session còn sống, với một nút \"Đăng xuất\" trên mỗi dòng. Sau đó viết cảnh báo: tỉ lệ key sess:* không có TTL, lấy mẫu bằng SCAN mỗi giờ, phải bằng không."),
    ],
});
