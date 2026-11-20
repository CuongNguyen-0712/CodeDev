// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Vận hành Redis: bộ nhớ, eviction & persistence",
    description:
        "Người học bị đăng xuất ngẫu nhiên suốt một buổi chiều, rồi việc đăng nhập thất bại với lỗi OOM, sau khi một tính năng mới cache các lượt tìm kiếm danh mục mà không có TTL. Bạn sẽ học maxmemory và từng eviction policy có ý nghĩa gì với session và với cache, RDB và AOF giữ lại và mất gì khi khởi động lại, replication và failover không hứa hẹn điều gì, cần theo dõi những con số nào, và cách đặt tên key cùng thói quen giữ TTL giúp một Redis dùng chung luôn khỏe mạnh.",

    scenario: {
        role: "Lập trình viên backend trong nhóm platform, nền tảng học CodeDev",
        problem:
            "Thứ Năm 14:20. Bộ phận hỗ trợ báo người học bị đăng xuất khỏi https://app.codedev.test giữa chừng một bài học, rồi đăng nhập lại không gặp vấn đề gì. Lúc 16:45, chính việc đăng nhập bắt đầu thất bại: POST /auth/login trên https://api.codedev.test trả về 500 với \"OOM command not allowed when used memory > 'maxmemory'\" trong log. Thay đổi duy nhất tuần đó là tính năng tìm kiếm danh mục mới, cache từng trang kết quả tìm kiếm trong Redis. Session, bộ đếm rate limit, bảng xếp hạng và cache danh mục đều nằm trong cùng một instance Redis.",
    },

    content: [
        h2("1. Sự cố"),
        p("Redis nhanh vì nó giữ mọi thứ trong bộ nhớ, và bộ nhớ là ngân sách bạn phải vận hành. Mỗi bài học tới giờ đều thêm key vào cùng một instance: cache khóa học (1.2), session (1.3), bộ đếm rate limit (2.2), bảng xếp hạng và hash phiên bản của nó (chương 3 và bài 4.1). Không ai chịu trách nhiệm về tổng thể. Tính năng tìm kiếm danh mục được đưa lên hôm thứ Hai với dòng này:"),
        code("typescript", `
// catalog/search.ts
await redis.set(\`catalog:search:\${hash(query)}:p\${page}\`, JSON.stringify(result)); // no EX`, "search.ts"),
        p("Mỗi lượt tìm kiếm khác nhau, của mỗi người học, trên mỗi trang, giờ là một key sống mãi mãi."),

        h2("2. Đọc bằng chứng"),
        code("text", `
$ redis-cli INFO memory
used_memory_human:3.98G
maxmemory_human:4.00G
maxmemory_policy:volatile-lru
mem_fragmentation_ratio:1.12

$ redis-cli INFO keyspace
db0:keys=2140332,expires=61204,avg_ttl=402113

$ redis-cli INFO stats | grep -E 'evicted_keys|keyspace_(hits|misses)'
evicted_keys:48211
keyspace_hits:91822310
keyspace_misses:20411932

$ redis-cli --scan --pattern 'catalog:search:*' --count 1000 | head -3 | xargs -n1 redis-cli TTL
(integer) -1
(integer) -1
(integer) -1

$ redis-cli --memkeys    # run on the replica: it scans the whole keyspace
... Biggest string found "catalog:search:9f2c1e:p1" has 48211 bytes ...
... 2078114 strings with 3.61G bytes (97.09% of keys, avg size 1.82K) ...`, "redis-cli on the primary (INFO) and on the replica (scans), 16:50"),
        bullets([
            "Bộ nhớ đã chạm giới hạn, và gần như toàn bộ là string, phần lớn áp đảo là các key catalog:search.",
            "Chỉ 61.204 trong số 2,1 triệu key có TTL. Các key catalog:search không nằm trong số đó (TTL -1).",
            "Redis đã evict 48.211 key. Với volatile-lru, ứng viên duy nhất là các key **có** TTL: session, bộ đếm rate limit và các marker lb:seen. Đó là buổi chiều người học bị đăng xuất ngẫu nhiên.",
            "Khi không còn gì để evict, một policy volatile hoạt động như noeviction: các lần ghi cần bộ nhớ thất bại với OOM. Tạo session là một lần ghi như vậy. Đó là sự cố ngừng hoạt động lúc 16:45.",
        ]),

        h2("3. maxmemory và eviction policy"),
        p("maxmemory đặt ngân sách; maxmemory-policy quyết định chuyện gì xảy ra khi một lần ghi cần thêm bộ nhớ. Trong Redis mã nguồn mở, maxmemory mặc định trên hệ thống 64-bit là 0 (không giới hạn: hệ điều hành quyết định, thường là tệ) và policy mặc định là noeviction; các dịch vụ managed thường có mặc định khác, nên hãy đọc cấu hình của bạn bằng CONFIG GET hoặc console của nhà cung cấp. Các policy chia làm ba nhóm:"),
        bullets([
            "**noeviction**: không gì bị xóa; các lần ghi cần bộ nhớ thất bại với lỗi OOM, các lần đọc vẫn chạy. Phù hợp với dữ liệu bạn không thể để mất một cách âm thầm (session, bảng xếp hạng, bộ đếm rate limit), kèm một cảnh báo bộ nhớ ở mức thấp hơn nhiều so với giới hạn.",
            "**allkeys-lru, allkeys-lfu, allkeys-random**: key nào cũng có thể bị evict, theo least recently used, least frequently used hoặc ngẫu nhiên. Phù hợp với cache thuần, nơi một lần evict tốn một lần nạp lại. Sai với session: session của một người học đang không hoạt động chính là một key least recently used, và TTL của nó chỉ là giới hạn trên cho vòng đời của nó.",
            "**volatile-lru, volatile-lfu, volatile-random, volatile-ttl**: chỉ các key có thời hạn hết hạn mới có thể bị evict (volatile-ttl chọn những key sắp hết hạn nhất). Dành cho một instance trộn các cache key có TTL với các key vĩnh viễn không có TTL. Nó chỉ hoạt động nếu mọi cache key đều có TTL; các key được ghi mà không có TTL thì policy không nhìn thấy, như sự cố này cho thấy.",
        ]),
        p("LRU và LFU trong Redis là các phép xấp xỉ lấy mẫu vài key (maxmemory-samples) thay vì theo dõi thứ tự chính xác. Các bản phát hành mới hơn thêm policy: Redis 8.6 thêm allkeys-lrm và volatile-lrm (least recently modified, bỏ qua các lần đọc). Tài liệu của phiên bản bạn dùng là nguồn tham chiếu."),
        h3("Quy tắc thiết kế"),
        p("Dữ liệu nạp lại được và dữ liệu không nạp lại được không nên dùng chung một eviction policy. Cách bố trí bền vững đơn giản nhất cho CodeDev là hai instance (hoặc hai database trong một dịch vụ managed hỗ trợ policy riêng cho từng database):"),
        code("text", `
# redis-cache: course pages, catalog search, anything with a loader
maxmemory 3gb
maxmemory-policy allkeys-lru     # or allkeys-lfu for skewed popularity
appendonly no                    # a restart costs a warm-up, not data

# redis-state: sessions, rate limits, leaderboard, lb:seen / lb:version
maxmemory 2gb
maxmemory-policy noeviction      # fail loudly instead of logging users out
appendonly yes
appendfsync everysec`, "redis.conf excerpts"),
        p("Khi nào **không** nên tách: một hệ thống nhỏ mà mọi key đều vừa với dư chỗ. Một instance là ổn miễn là mọi cache key đều có TTL và có cảnh báo bật lên ở khoảng 75-80% maxmemory. Hãy tách khi cache có thể tăng không giới hạn, như kết quả tìm kiếm."),

        h2("4. Persistence: một lần khởi động lại giữ lại gì"),
        p("Redis có thể ghi dữ liệu xuống đĩa theo hai cách, và bạn có thể dùng cả hai, một trong hai, hoặc không cách nào:"),
        bullets([
            "**RDB snapshot.** Một tiến trình con được fork ra ghi toàn bộ dataset vào một file theo chu kỳ (các quy tắc save, hoặc BGSAVE). Gọn và nạp nhanh; một lần crash làm mất mọi lần ghi kể từ snapshot gần nhất, có thể là vài phút. Lần fork cần thêm bộ nhớ trong lúc các trang được copy-on-write, điều này quan trọng với một máy đang gần giới hạn.",
            "**AOF (append-only file).** Mỗi lần ghi được nối vào một log và phát lại lúc khởi động. appendfsync kiểm soát tần suất nó xuống tới đĩa: always (mỗi lần ghi, chậm), everysec (lựa chọn thông thường: một lần crash có thể mất khoảng giây cuối cùng), no (hệ điều hành quyết định). File được viết lại ở chế độ chạy nền để luôn gọn; các phiên bản gần đây chia nó thành nhiều file, với chi tiết thay đổi giữa các bản phát hành.",
            "**Không cách nào.** Một lần khởi động lại bắt đầu trống trơn. Hoàn toàn hợp lý với cache thuần, kèm một kế hoạch warm-up để cache trống không gây stampede cho database (bài 4.2).",
        ]),
        p("Sau đó hãy hỏi, với từng loại key, một lần khởi động lại tốn gì:"),
        bullets([
            "**Cache:** một lần warm-up. Không mất gì mà PostgreSQL không có.",
            "**Session:** không có persistence thì mọi người học đều bị đăng xuất. Với AOF everysec, nhiều nhất là các session được tạo trong giây cuối cùng.",
            "**Bộ đếm rate limit:** một window mới cho tất cả mọi người; thường chấp nhận được.",
            "**Bảng xếp hạng:** bất cứ thứ gì chưa được lưu xuống đĩa, đó là lý do bài 3.3 làm cho nó dựng lại được từ learner_score. Việc dựng lại mới là bản sao lưu thật sự, persistence chỉ khiến hiếm khi phải cần tới nó.",
        ]),

        h2("5. Replication và failover"),
        p("Một replica nhận các lần ghi của primary một cách **bất đồng bộ**. Primary xác nhận một lần ghi với client trước khi replica có nó. Khi primary hỏng và Sentinel (hoặc dịch vụ managed) nâng replica lên, các lần ghi đã được xác nhận nhưng chưa được replicate sẽ mất, bất kể cấu hình AOF của primary cũ. WAIT numreplicas timeout khiến một client chờ cho tới khi các replica xác nhận một lần ghi, giúp thu hẹp khoảng trống; nó không biến Redis thành một store nhất quán mạnh."),
        bullets([
            "**Client phải đi theo failover**: kết nối qua Sentinel hoặc endpoint của nhà cung cấp, không phải một IP cố định, và retry ngắn khi gặp lỗi kết nối trong lúc chuyển đổi.",
            "**Đọc từ replica thì dữ liệu hơi cũ.** Ổn với một trang khóa học, không ổn với câu hỏi \"bộ đếm rate limit của tôi vừa vượt giới hạn chưa\".",
            "**Theo dõi sức khỏe replication**: role, master_link_status:up và khoảng cách giữa master_repl_offset và offset của replica trong INFO replication.",
        ]),

        challenge("chal_quiz_rdp_431"),

        h2("6. Cần theo dõi gì"),
        p("Một danh sách ngắn, tất cả từ INFO, lẽ ra đã bắt được sự cố này ngay từ thứ Hai:"),
        bullets([
            "**used_memory so với maxmemory.** Cảnh báo ở khoảng 75-80%, gọi người trực ở 90%. Theo dõi xu hướng: một đường thẳng đi lên sau một bản phát hành là một TTL bị thiếu.",
            "**evicted_keys** (tốc độ). Trên một instance cache, một tốc độ đều đặn là bình thường; trên một instance trạng thái với noeviction, nó phải luôn bằng 0, và trên một instance volatile-*, bất kỳ lần evict nào cũng có nghĩa là một thứ có TTL mà bạn quan tâm đã bị xóa.",
            "**Hit rate** = keyspace_hits / (keyspace_hits + keyspace_misses), tính theo tốc độ trong vài phút, cho từng instance. Hit rate giảm sau một lần deploy thường có nghĩa là tên key đã đổi hoặc TTL đã bị rút ngắn.",
            "**expires so với keys** trong INFO keyspace. Trên một instance cache, hai con số nên gần nhau; khoảng cách ngày càng lớn là các key không có TTL.",
            "**Trạng thái persistence**: rdb_last_bgsave_status và aof_last_write_status phải là ok; ghi xuống đĩa thất bại nghĩa là lần khởi động lại tiếp theo sẽ mất nhiều hơn bạn nghĩ.",
            "**Độ trễ và lệnh chậm**: SLOWLOG và LATENCY (bài 4.2), cùng với connected_clients và rejected_connections.",
        ]),
        code("text", `
# alert rules (Prometheus redis_exporter metric names; adjust to your exporter and version)
redis_memory_used_bytes / redis_memory_max_bytes > 0.8                for 10m   -> warn
rate(redis_evicted_keys_total{instance="redis-state"}[5m]) > 0        for 1m    -> page
rate(redis_keyspace_hits_total[5m]) /
  (rate(redis_keyspace_hits_total[5m]) + rate(redis_keyspace_misses_total[5m])) < 0.8   for 15m -> warn
redis_rdb_last_bgsave_status != 1 or redis_aof_last_write_status != 1                          -> page`, "alerts.yaml (sketch)"),

        h2("7. Đặt tên key và thói quen giữ TTL"),
        p("Phần lớn sự cố Redis bắt đầu từ một key không ai biết là của ai hoặc một key không bao giờ hết hạn. Bốn thói quen ngăn được cả hai:"),
        numbered([
            "**Tên cho biết ai sở hữu nó**: <feature>:<entity>:<id>[:<part>], ví dụ course:detail:nodejs-api-security, session:7f3a..., rl:login:ip:203.0.113.7, lb:global. Khi đó một lần scan theo prefix cho bạn biết tính năng nào đang phình ra.",
            "**Một TTL trên mọi cache key, ngay lúc ghi.** Không phải một lời gọi EXPIRE sau đó mà một lần crash có thể bỏ qua: SET key value EX seconds trong một lệnh. Hãy làm cho việc quên trở nên khó bằng cách cho codebase một helper cache duy nhất có chữ ký bắt buộc phải có TTL.",
            "**Một phiên bản trong prefix khi định dạng thay đổi** (course:v3:detail:...), để các mục cũ bị bỏ qua và tự hết hạn thay vì bị xóa bằng một lần xóa hàng loạt đầy rủi ro.",
            "**Không bao giờ dùng KEYS trên production.** Nó chặn server trong lúc duyệt keyspace. Hãy dùng SCAN với MATCH và COUNT, tốt nhất là trên một replica.",
        ]),
        code("typescript", `
// ops/ttl-audit.ts - sample keys by prefix and report the ones without a TTL (run against a replica)
import Redis from "ioredis";

const redis = new Redis(process.env.REDIS_REPLICA_URL!);
const stats = new Map<string, { keys: number; noTtl: number; bytes: number }>();
let scanned = 0;

for await (const keys of redis.scanStream({ count: 1000 })) {
  for (const key of keys as string[]) {
    if (++scanned > 200_000) break;                           // a sample is enough
    const prefix = key.split(":").slice(0, 2).join(":");     // e.g. catalog:search
    const [ttl, bytes] = await Promise.all([redis.ttl(key), redis.memory("USAGE", key)]);
    const s = stats.get(prefix) ?? { keys: 0, noTtl: 0, bytes: 0 };
    s.keys++;
    if (ttl === -1) s.noTtl++;
    s.bytes += Number(bytes ?? 0);
    stats.set(prefix, s);
  }
  if (scanned > 200_000) break;
}
console.table([...stats].map(([prefix, s]) => ({ prefix, ...s })).sort((a, b) => b.bytes - a.bytes));
await redis.quit();`, "ttl-audit.ts"),
        p("Chạy nó hằng tuần hoặc sau mỗi bản phát hành đụng tới Redis; một prefix có keys bằng noTtl và bytes ngày càng tăng chính là sự cố tiếp theo."),

        h2("8. Cách kiểm chứng bản sửa"),
        bullets([
            "**Sau bản sửa (TTL cho catalog:search, rồi tách instance):** expires tiến gần tới keys trên instance cache, evicted_keys trên instance trạng thái giữ ở 0, used_memory chững lại, và lỗi OOM dừng hẳn. Xóa các key catalog:search hiện có bằng SCAN cộng UNLINK theo từng lô, không phải KEYS cộng DEL.",
            "**Một lần diễn tập khởi động lại trên staging.** Đếm các session key và ZCARD lb:global, khởi động lại instance trạng thái, đếm lại: chênh lệch chính là cái giá của một lần crash với cấu hình persistence của bạn. Sau đó khởi động lại instance cache khi đang chịu tải và theo dõi database trong lúc warm-up.",
            "**Một lần diễn tập failover.** Kích hoạt một lần failover (SENTINEL FAILOVER hoặc bài thử của nhà cung cấp) và kiểm tra rằng API kết nối lại trong vài giây và bước kiểm tra sai lệch bảng xếp hạng từ bài 4.1 sạch sẽ sau đó.",
        ]),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Cho rằng TTL bảo vệ một key.** Nó giới hạn một key sống bao lâu, không quyết định key đó có bị evict hay không. Dấu hiệu: session trên một instance allkeys-*.",
            "**Một policy volatile-* với các cache key không có TTL.** Cache phình ra, các key có TTL bị evict, rồi các lần ghi thất bại. Dấu hiệu: INFO keyspace với expires thấp hơn nhiều so với keys.",
            "**Coi AOF là \"không bao giờ mất gì\".** everysec mất khoảng một giây; failover mất các lần ghi chưa được replicate. Dấu hiệu: dữ liệu có bản sao duy nhất nằm trong Redis.",
            "**Không có cảnh báo bộ nhớ dưới maxmemory.** Tín hiệu đầu tiên là một sự cố ngừng hoạt động. Dấu hiệu: một danh sách cảnh báo không có used_memory / maxmemory.",
            "**Chạy KEYS, MONITOR hoặc --bigkeys trên một primary đang bận.** Chúng tiêu tốn thời gian thật của server. Dấu hiệu: các mục SLOWLOG cho KEYS; hãy chạy scan trên một replica.",
        ]),

        h2("10. Tóm tắt"),
        numbered([
            "maxmemory là ngân sách và policy quyết định ai trả giá: allkeys-* cho cache thuần, noeviction cho session và bảng xếp hạng, volatile-* chỉ khi mọi cache key đều có TTL. Hãy tách dữ liệu bạn nạp lại được khỏi dữ liệu không nạp lại được.",
            "RDB và AOF giảm lượng dữ liệu mất khi khởi động lại, và replication bất đồng bộ vẫn có thể làm mất các lần ghi đã được xác nhận khi failover: hãy giữ nguồn dữ liệu gốc trong PostgreSQL và giữ mọi thứ trong Redis ở dạng dựng lại được hoặc chấp nhận được việc mất.",
            "Theo dõi bộ nhớ so với maxmemory, eviction, hit rate, expires so với keys và trạng thái persistence, đồng thời giữ tên key truy được nguồn gốc và mọi cache key có TTL được đặt ngay trong cùng lệnh SET.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis: Key eviction (maxmemory and policies) - redis.io/docs/latest/develop/reference/eviction/",
            "Tài liệu Redis: Redis persistence (RDB and AOF) - https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/",
            "Tài liệu Redis: Replication and high availability with Sentinel - redis.io/docs/latest/operate/oss_and_stack/management/replication/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): bảng vận hành cho Redis của bạn",
            "Với một Redis bạn đang vận hành (hoặc một Redis local chứa các key CodeDev của khóa học này), hãy viết một trang: từng key prefix, chủ sở hữu, TTL của nó, nó có nạp lại được không; instance và policy nó thuộc về; một lần khởi động lại và một lần failover tốn gì với từng loại; và ba cảnh báo bạn sẽ đặt đầu tiên. Kiểm chứng từng dòng bằng một lệnh: CONFIG GET, INFO, TTL trên một key mẫu."),
    ],
});
