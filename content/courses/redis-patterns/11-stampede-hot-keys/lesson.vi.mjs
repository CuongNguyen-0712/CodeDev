// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cache stampede & hot key",
    description:
        "Vào giờ cao điểm buổi tối, trang chi tiết đã được cache của khóa học phổ biến nhất CodeDev hết hạn, và 1.900 request đổ vào PostgreSQL trong một giây. Bạn sẽ học vì sao cache-aside gây ra stampede, cách đo nó, và các cách sửa theo thứ tự chi phí: single-flight trong tiến trình, một lock ngắn với SET NX EX, làm mới sớm với stale-while-revalidate, và TTL jitter. Sau đó tìm hot key và key lớn trước khi chúng tìm đến bạn, bằng INFO, SLOWLOG, LATENCY và số liệu thống kê của chính database.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Thứ Ba 19:00, mười phút sau một email marketing về khóa học Node.js API Security. GET /courses/nodejs-api-security trên https://api.codedev.test đi từ p99 41 ms lên 6,8 s, API trả về 503 trong khoảng bốn giây, và PostgreSQL cho thấy 100 kết nối đang hoạt động trên tổng số 100. Redis trông vẫn khỏe: CPU ở mức 30%, không có lệnh chậm. Không có gì được deploy. Lúc 19:00:00, cache key course:detail:nodejs-api-security chạm hết TTL một giờ của nó.",
    },

    content: [
        h2("1. Sự cố"),
        p("Endpoint chi tiết khóa học dùng cache-aside từ bài 1.2, đúng như cách viết ở đó: đọc key, khi miss thì nạp từ PostgreSQL, lưu kết quả với một TTL, rồi trả về."),
        code("typescript", `
// courses/course-detail.ts (ioredis) - the version in production
export async function getCourseDetail(slug: string): Promise<CourseDetail> {
  const key = \`course:detail:\${slug}\`;
  const cached = await redis.get(key);
  if (cached !== null) return JSON.parse(cached);

  const data = await db.loadCourseDetail(slug); // joins course, lessons, ratings: about 180 ms
  await redis.set(key, JSON.stringify(data), "EX", 3600);
  return data;
}`, "course-detail.ts"),
        p("Đoạn code này đúng với một request. Sự cố nằm ở chỗ nó làm gì với hai nghìn request đến trong cùng một giây, và đó là một tính chất mà không unit test nào của hàm này cho bạn thấy được."),

        h2("2. Đọc bằng chứng"),
        code("text", `
18:59:59.990 cache hit  course:detail:nodejs-api-security  (TTL left 0.01 s)
19:00:00.004 cache miss course:detail:nodejs-api-security -> load from PostgreSQL
19:00:00.006 cache miss course:detail:nodejs-api-security -> load from PostgreSQL
... 1,897 "cache miss" lines for this key between 19:00:00.000 and 19:00:01.000 ...
19:00:01.412 cache miss course:detail:nodejs-api-security -> load failed: timeout acquiring a connection (pool 20/20)

INFO stats, delta 19:00:00-19:00:01:   keyspace_misses +1912   keyspace_hits +2210
pg_stat_statements, same second:       SELECT ... FROM course c JOIN lesson l ... WHERE c.slug = $1
                                       calls +100   mean_exec_time 182 ms
pg_stat_activity:                      100 active, 0 idle (9 active before 19:00)`, "API log (5 instances, pool of 20 connections each), Redis and PostgreSQL"),
        bullets([
            "Gần như mọi lần miss trong giây đó đều là của **một key**: đây không phải cache nguội, mà là một hot key đã hết hạn.",
            "PostgreSQL chạy **cùng một truy vấn** 100 lần cùng lúc: mỗi kết nối có sẵn một lần. 1.800 request còn lại xếp hàng chờ kết nối và nhiều request bị timeout.",
            "Redis không sao cả. Nó trả lời mọi lệnh GET nhanh chóng; các lần miss là câu trả lời đúng.",
        ]),
        p("Một ước lượng đơn giản cho bạn biết một key có thể gây stampede hay không: **số lần nạp đồng thời lúc hết hạn = tốc độ request x thời gian nạp**. Ở đây 1.900 request mỗi giây x 0,18 s là khoảng 340 lần nạp đang chạy trước khi lần đầu tiên xong và lưu giá trị, nhiều hơn cả pool. Một key được đọc 5 lần mỗi giây với thời gian nạp 20 ms cho ra 0,1: không thể có stampede, và không cơ chế nào bên dưới đáng với độ phức tạp của nó."),

        h2("3. Vì sao cache-aside gây ra stampede"),
        p("Cache-aside không ghi nhớ công việc đang diễn ra. Giữa lúc một key hết hạn và lúc lần nạp đầu tiên lưu giá trị mới, mọi reader đều thấy cùng một lần miss và đưa ra cùng một quyết định. Cache vốn đang gánh tải; trong suốt thời gian của một lần nạp, nó không gánh gì cả, và toàn bộ lưu lượng của key nóng nhất hệ thống đổ vào thành phần chậm nhất hệ thống."),
        p("Có ba tình huống gây ra nó, và cách sửa khác nhau:"),
        bullets([
            "**Một hot key hết hạn** (sự cố này): sửa bằng single-flight, một lock hoặc làm mới sớm.",
            "**Nhiều key hết hạn cùng lúc**, vì chúng được ghi cùng lúc (một lần warm-up sau deploy, một job chạy hằng đêm) với cùng TTL: sửa bằng TTL jitter.",
            "**Cache trống** sau khi Redis khởi động lại hoặc bị flush: mọi key đều nguội cùng lúc. Sửa bằng warm-up dần dần, giới hạn tốc độ nạp, và một kế hoạch khởi động lại (bài 4.3).",
        ]),
        p("Khi nào **không** cần bận tâm: các key có lưu lượng thấp hoặc nạp rẻ (dùng ước lượng ở trên), và dữ liệu vốn có thể phục vụ bản cũ trong vài giây, khi đó một TTL dài hơn một chút là cách sửa đơn giản nhất. Mỗi kỹ thuật bên dưới đều thêm một kiểu lỗi của riêng nó."),

        h2("4. Các cách sửa, từ rẻ nhất đến mạnh nhất"),
        h3("Single-flight trong tiến trình"),
        p("Bên trong một instance API, để request đầu tiên cho một key bắt đầu lần nạp và để mọi request khác cho cùng key đó await **cùng một promise**. Với 5 instance, tối đa 5 lần nạp đến được PostgreSQL thay vì 340. Cách này không cần lệnh Redis nào, và thường tự nó đã đủ."),
        h3("Một lock ngắn với SET NX EX"),
        p("Giữa các instance, lấy một lock trước khi nạp: SET lock:<key> <token> NX EX <seconds>. NX khiến lệnh chỉ thành công với đúng một bên gọi; EX khiến lock biến mất nếu bên gọi đó crash. Những bên còn lại chờ giá trị một chút thay vì tự nạp. Hai quy tắc: TTL của lock phải dài hơn lần nạp chậm nhất bạn chấp nhận, nếu không một lần nạp thứ hai sẽ bắt đầu trong khi lần đầu vẫn đang chạy; và giải phóng nó bằng một script so sánh rồi xóa, để một bên giữ lock mà lock đã hết hạn không thể xóa lock của người khác."),
        h3("Làm mới sớm: stale-while-revalidate"),
        p("Tốt hơn nữa, đừng để một hot key hết hạn khi đang chịu tải. Lưu giá trị kèm một thời hạn **mềm** (\"còn mới tới lúc\") bên trong nó và một TTL **cứng** dài hơn trên key. Sau thời hạn mềm, reader tiếp theo kích hoạt một lần làm mới chạy nền và mọi reader tiếp tục nhận giá trị hơi cũ cho tới khi giá trị mới được lưu. Reader không bao giờ phải chờ PostgreSQL trừ khi key thực sự không còn. Một biến thể làm mới theo xác suất ngay trước khi hết hạn (thường gọi là XFetch); hiệu quả là như nhau: một lần nạp lại sớm thay vì một đám đông ở hạn chót."),
        h3("TTL jitter"),
        p("Với nhiều key được ghi cùng lúc, cộng thêm một lượng ngẫu nhiên vào mỗi TTL, ví dụ EX 3600 cộng 0-300 giây. Số lần nạp lại mỗi giờ không đổi; số lần mỗi giây thì có, và đó là thứ database cảm nhận được."),
        code("typescript", `
// courses/course-detail.ts (ioredis) - after the incident
import { randomUUID } from "node:crypto";

type Cached = { data: CourseDetail; freshUntil: number };
const SOFT_TTL_MS = 5 * 60_000;   // served as fresh for 5 minutes
const HARD_TTL_S = 60 * 60;       // a stale copy is kept for an hour
const LOCK_TTL_S = 10;            // longer than the slowest load we accept (2 s)
const RELEASE_IF_OWNER =
  'if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end';

const inflight = new Map<string, Promise<CourseDetail>>();

export async function getCourseDetail(slug: string): Promise<CourseDetail> {
  const key = \`course:detail:\${slug}\`;
  const raw = await redis.get(key);
  if (raw !== null) {
    const cached = JSON.parse(raw) as Cached;
    if (Date.now() >= cached.freshUntil) void refresh(slug, key).catch(logRefreshError); // in the background
    return cached.data; // fresh or slightly stale: nobody waits for PostgreSQL
  }
  return refresh(slug, key); // truly missing: someone has to wait
}

// Single-flight: one load per key per process.
function refresh(slug: string, key: string): Promise<CourseDetail> {
  let pending = inflight.get(key);
  if (!pending) {
    pending = loadAndStore(slug, key).finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return pending;
}

// Lock: one load per key across all instances.
async function loadAndStore(slug: string, key: string): Promise<CourseDetail> {
  const lockKey = \`lock:\${key}\`;
  const token = randomUUID();
  const locked = (await redis.set(lockKey, token, "EX", LOCK_TTL_S, "NX")) === "OK";
  if (!locked) {
    const value = await waitForCachedValue(key, { everyMs: 50, maxMs: 1000 });
    if (value !== null) return value;
    // the holder is slow or gone: load anyway rather than fail the request
  }
  try {
    const data = await db.loadCourseDetail(slug);
    const ttl = HARD_TTL_S + Math.floor(Math.random() * 300); // jitter: 0-5 minutes
    await redis.set(key, JSON.stringify({ data, freshUntil: Date.now() + SOFT_TTL_MS }), "EX", ttl);
    return data;
  } finally {
    if (locked) await redis.eval(RELEASE_IF_OWNER, 1, lockKey, token);
  }
}`, "course-detail.ts"),
        p("Đọc nó đối chiếu với sự cố: lúc 19:00 key *cũ*, chứ không mất, nên cả 1.900 reader nhận trang cũ với tốc độ của Redis, mỗi instance bắt đầu tối đa một lần làm mới, và chỉ instance giành được lock mới truy vấn PostgreSQL. Một truy vấn thay vì 340. Cái giá là một khóa học được chỉnh sửa lúc 18:59 có thể hiện phiên bản cũ trong tối đa một khoảng TTL mềm; invalidation khi ghi (bài 2.1) vẫn xóa key khi admin thay đổi khóa học, và request đầu tiên sau đó chờ một lần nạp, được bảo vệ bởi cùng lock đó."),

        challenge("chal_quiz_rdp_421"),

        h2("5. Hot key và key lớn"),
        p("Stampede là chuyện xảy ra khi một hot key bị *miss*. Một hot key gây rắc rối ngay cả khi nó hit:"),
        bullets([
            "**Hot key.** Một key nhận một phần lớn trong tổng số request. Redis thực thi lệnh trên một thread chính, và trong cluster một key nằm trên một shard, nên CPU và mạng của shard đó gánh toàn bộ tải trong khi các shard khác ngồi không. Cách sửa, đơn giản nhất trước: một cache nhỏ trong tiến trình đặt trước Redis cho key đó (1-5 giây là quá đủ cho một trang khóa học); vài bản sao của key (course:detail:<slug>:0 ... :7, đọc ngẫu nhiên một bản, ghi tất cả) để chúng trải ra các shard; đọc từ replica ở những chỗ chấp nhận được dữ liệu hơi cũ.",
            "**Key lớn.** Một giá trị hoặc collection có kích thước lớn: một chuỗi JSON 2 MB, một hash có một triệu field, một sorted set chứa mọi người học từng có. Đọc nó tốn mạng và CPU ở mỗi request, và các lệnh đụng tới toàn bộ nó (HGETALL, ZRANGE 0 -1, DEL cả key) chặn server trong lúc chạy. Cách sửa: lưu đúng thứ một request cần (bài 1.1), phân trang qua collection (ZREVRANGE với một range, HSCAN), và xóa key lớn bằng UNLINK, lệnh giải phóng bộ nhớ ở chế độ chạy nền.",
        ]),
        callout("info", "Đo trước khi chia shard",
            "Phần lớn các báo cáo \"Redis chậm\" hóa ra là do một hot key hoặc một key lớn. Hãy tìm ra nó trước khi thêm node: cluster trải các key ra, không trải lưu lượng của một key."),

        h2("6. Cách đo"),
        p("Dùng các con số mà mỗi thành phần tự ghi lại về chính nó, trước và sau một thay đổi, với cùng lưu lượng:"),
        code("bash", `
# hit rate and misses (take two readings and subtract)
redis-cli INFO stats | grep -E 'keyspace_(hits|misses)'
# which commands run most and how long they take
redis-cli INFO commandstats | grep -E 'cmdstat_(get|set|hgetall|zrevrange)'
# slow commands (threshold: slowlog-log-slower-than, in microseconds)
redis-cli SLOWLOG GET 10
# latency spikes by event (needs latency-monitor-threshold > 0)
redis-cli LATENCY LATEST
# biggest keys per type, and memory of one key (scan the keyspace: run it on a replica)
redis-cli --bigkeys
redis-cli MEMORY USAGE course:detail:nodejs-api-security
# most frequently used keys (only with an LFU maxmemory-policy)
redis-cli --hotkeys`, "redis-cli"),
        code("sql", `
-- the database side of a stampede: same query, many calls, all at once
SELECT calls, mean_exec_time, left(query, 60) AS query
  FROM pg_stat_statements ORDER BY calls DESC LIMIT 5;

SELECT state, count(*) FROM pg_stat_activity GROUP BY state;`, "psql"),
        p("Tùy chọn và định dạng output của các công cụ này thay đổi giữa các phiên bản Redis; hãy xem redis-cli --help và trang tài liệu của từng lệnh cho phiên bản bạn đang chạy. Trên dịch vụ managed, một số lệnh (MONITOR, CONFIG, DEBUG) có thể bị tắt; metric của nhà cung cấp thường có hit, miss, eviction và CPU theo từng shard."),

        h2("7. Cách kiểm chứng bản sửa"),
        bullets([
            "**Một bài load test vượt qua một lần hết hạn.** Đặt TTL mềm của key là 10 giây trên staging, chạy tải đều lên endpoint (autocannon hoặc k6) trong một phút, và đếm số lần nạp: số calls trong pg_stat_statements cho truy vấn chi tiết nên tăng khoảng một lần cho mỗi lần làm mới, không phải hàng trăm. p99 không nên nhích lên ở lần làm mới.",
            "**Một unit test với loader giả.** Khởi chạy 1.000 lời gọi getCourseDetail đồng thời trên một key không tồn tại với một loader giả trả kết quả sau 100 ms, và assert rằng loader chạy một lần cho mỗi tiến trình. Thêm một bài kiểm thử trong đó bên giữ lock không bao giờ lưu giá trị và assert rằng các bên đang chờ vẫn trả về sau giới hạn thời gian chờ.",
            "**Production sau khi deploy.** Ở mỗi mốc tròn giờ, tỉ lệ miss của key vẫn gần 0 và pg_stat_activity vẫn phẳng.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Lock không có EX.** Một lần crash để lại một lock không bao giờ biến mất, và key không bao giờ được dựng lại. Cách nhận ra: SET ... NX không có EX hay PX, hoặc TTL bằng -1 trên một lock key.",
            "**TTL của lock ngắn hơn lần nạp.** Lock hết hạn giữa lúc nạp và một lần nạp thứ hai bắt đầu. Cách nhận ra: so sánh TTL của lock với p99 của truy vấn nạp, không phải giá trị trung bình.",
            "**Giải phóng bằng DEL đơn thuần.** Một bên giữ lock mất quá nhiều thời gian sẽ xóa lock của bên giữ tiếp theo. Cách nhận ra: một lệnh DEL trên lock key mà không so sánh token.",
            "**Bên chờ poll trong một vòng lặp dày đặc.** 1.800 request gọi GET mỗi mili giây chuyển stampede từ PostgreSQL sang Redis. Cách nhận ra: số lệnh GET tăng vọt trong INFO commandstats lúc hết hạn; hãy poll mỗi 50-100 ms với một giới hạn thời gian.",
            "**Sửa stampede bằng một connection pool lớn hơn.** Càng nhiều truy vấn giống hệt nhau cùng lúc thì mỗi truy vấn càng chậm. Cách nhận ra: pg_stat_statements cho thấy cùng một truy vấn với số calls bằng kích thước pool.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Stampede xảy ra khi một key được nhiều request đọc không còn nằm trong cache trong suốt thời gian của một lần nạp; hãy ước lượng nó bằng tốc độ request x thời gian nạp trước khi thêm bất kỳ cơ chế nào.",
            "Sửa theo thứ tự chi phí: single-flight trong tiến trình, một lock SET NX EX ngắn giữa các instance, làm mới sớm để hot key không bao giờ hết hạn khi đang chịu tải, và TTL jitter cho các key được ghi cùng lúc.",
            "Hot key và key lớn gây hại ngay cả khi hit: tìm chúng bằng INFO, SLOWLOG, LATENCY, --bigkeys và MEMORY USAGE, và xác nhận ở phía database bằng pg_stat_statements và pg_stat_activity.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis: SET (các tùy chọn NX, EX) và pattern distributed lock - redis.io/docs/latest/commands/set/",
            "Tài liệu Redis: Diagnosing latency issues, SLOWLOG and LATENCY - redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/",
            "Tài liệu PostgreSQL: pg_stat_statements - postgresql.org/docs/current/pgstatstatements.html",
        ]),
    ],
});
