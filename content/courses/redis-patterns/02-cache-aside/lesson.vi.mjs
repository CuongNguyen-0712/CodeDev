// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cache-aside với TTL: đọc, miss, nạp, lưu",
    description:
        "Vào ngày chiến dịch đăng ký học, PostgreSQL chạy ở 92% CPU chỉ để trả lời đi trả lời lại cùng những lần tra cứu khóa học, một scraper gửi mọi id không tồn tại thẳng xuống database, và lớp cache đầu tiên còn làm mọi thứ tệ hơn với một đợt tăng vọt mỗi năm phút. Bạn sẽ học cache-aside từng bước: đọc Redis, nạp từ PostgreSQL khi miss, lưu với TTL và jitter, cache \"không tìm thấy\" trong thời gian ngắn, không bao giờ cache lỗi, và kiểm chứng hit rate cùng độ cũ của dữ liệu bằng con số.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev (NestJS API, PostgreSQL, Redis)",
        problem:
            "Sáng ngày chiến dịch đăng ký học, p95 của GET /courses/:id tại https://api.codedev.test tăng từ 40 ms lên 1,8 s và CPU của PostgreSQL đứng ở 92%. pg_stat_statements cho thấy truy vấn tra cứu khóa học chạy 2.400 lần mỗi giây, 38% trong số đó là cho id khóa học không tồn tại: một scraper đang dò khắp dải id. Một bản sửa nhanh cache khóa học trong Redis đúng 300 giây; database dịu xuống, rồi lại tăng vọt mỗi năm phút, và trong một lần failover database 5 giây, nó cache \"không tìm thấy khóa học\" cho những khóa học có thật, khiến chúng trả về 404 suốt năm phút.",
    },

    content: [
        h2("1. Sự cố: cùng một truy vấn, 2.400 lần mỗi giây"),
        p("Bằng chứng kỹ sư trực thu thập trước khi động vào bất kỳ dòng code nào:"),
        code("sql", `
-- pg_stat_statements, top statement by total time during the campaign
SELECT calls, round(mean_exec_time::numeric, 2) AS mean_ms, rows, query
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 1;

  calls   | mean_ms |  rows   | query
----------+---------+---------+-----------------------------------------------
 8640312  |   11.84 | 5356993 | SELECT ... FROM course c JOIN ... WHERE c.id = $1`, "psql"),
        p("8,6 triệu lời gọi trong một giờ, nhưng chỉ 5,4 triệu dòng được trả về: khoảng 38% lần tra cứu không tìm thấy gì. Access log giải thích lý do - một scraper request `/courses/c_100001`, `/courses/c_100002`, ... và mỗi request nhận `404` sau một vòng đi về database đầy đủ. 62% còn lại là người học thật mở đi mở lại cùng vài trăm trang khóa học. Dữ liệu thay đổi vài lần mỗi ngày; nó được đọc 2.400 lần mỗi giây."),
        p("Đó là trường hợp kinh điển cho cache: **đọc nhiều lần cùng một dữ liệu, ít ghi, và chấp nhận được một độ trễ ngắn trước khi một chỉnh sửa hiện ra**. Lần thử đầu tiên đúng ý tưởng nhưng sai ba chi tiết, và mỗi chi tiết gây ra một sự cố riêng. Bài học này dựng pattern sao cho không chi tiết nào trong ba chi tiết đó có thể xảy ra."),

        h2("2. Cache-aside trong bốn bước"),
        p("Với **cache-aside** (còn gọi là lazy loading), ứng dụng làm việc với cả hai nơi lưu trữ. Redis không bao giờ nói chuyện với PostgreSQL; nó chỉ giữ những gì ứng dụng đã đặt vào:"),
        numbered([
            "**Đọc** key từ Redis: `GET course:<id>`.",
            "**Hit**: deserialize và trả về. Không đụng đến PostgreSQL.",
            "**Miss**: nạp từ PostgreSQL, nguồn dữ liệu gốc.",
            "**Lưu** kết quả vào Redis kèm TTL, rồi trả về: `SET course:<id> <json> EX <seconds>`.",
        ]),
        p("Chỉ dữ liệu thực sự được request mới được cache, cache có thể bị xóa sạch bất cứ lúc nào mà không mất gì, và nếu Redis sập thì ứng dụng vẫn trả lời được từ PostgreSQL (chậm hơn). Cái giá phải trả: request đầu tiên sau một lần miss phải trả giá cho cả hai nơi lưu trữ, và cache có thể trả về một giá trị mà PostgreSQL đã thay đổi - tối đa trong khoảng TTL, trừ khi bạn còn invalidate khi ghi (bài 4)."),
        h3("Chọn TTL"),
        p("TTL là một quyết định nghiệp vụ được viết bằng giây: **người học được phép thấy giá trị cũ bao lâu sau khi admin chỉnh sửa?** Với mô tả khóa học, năm phút là ổn. Với giá trong đợt giảm giá, có thể là 30 giây, cộng thêm invalidation khi chỉnh sửa. Với tiến độ của chính người học, có khi cache chẳng đáng: họ nhận ra ngay khi dữ liệu cũ."),
        bullets([
            "**Không bao giờ cache mà không có TTL**, trừ khi bạn có một đường xóa khác mà bạn tin cậy. Một key không có TTL sẽ cũ mãi mãi sau lần chỉnh sửa đầu tiên mà bạn quên invalidate, và nó không bao giờ rời khỏi bộ nhớ.",
            "**TTL dài hơn** nghĩa là hit rate cao hơn và dữ liệu cũ lâu hơn. **TTL ngắn hơn** nghĩa là dữ liệu mới hơn và nhiều lần đọc database hơn. Hãy đo hit rate (mục 5) trước khi tinh chỉnh.",
            "**Đừng cache thứ vốn đã rẻ.** Một lần tra cứu theo primary key mất 1 ms trên một database nhàn rỗi không cần cache. Truy vấn tra cứu của CodeDev mất 11,8 ms trên một database bận rộn, có join.",
        ]),

        h2("3. Ba chi tiết đã gây ra sự cố"),
        h3("Hết hạn đồng loạt: thêm jitter"),
        p("Bản sửa nhanh lưu mọi khóa học với `EX 300`. Một lần deploy lúc 10:00:00 làm ấm cache với 500 khóa học được xem nhiều nhất trong vòng một giây, nên tất cả hết hạn trong cùng một giây lúc 10:05:00, rồi lại lúc 10:10:00, và cứ thế. Mỗi lần như vậy, hàng trăm lần miss cùng lúc dội xuống PostgreSQL:"),
        code("bash", `
$ redis-cli --scan --pattern 'course:*' --count 100 | head -4 | xargs -n1 redis-cli TTL
(integer) 42
(integer) 42
(integer) 42
(integer) 42`, "terminal"),
        p("Cách sửa là **jitter**: cộng thêm một số giây ngẫu nhiên vào mỗi TTL, để các key được ghi cùng lúc hết hạn rải rác trong một khoảng thời gian. Với `300 + random 0..60`, những lần miss trước kia đến như một bức tường lúc 10:05:00 giờ trải ra trong một phút và database chỉ thấy một con dốc thoai thoải. Hãy giữ phần ngẫu nhiên có thể inject được (một tham số `random()`) để bài kiểm thử luôn tất định. Jitter tách nhiều key ra xa nhau; nó không bảo vệ một key rất nóng khỏi một loạt miss đồng thời - đó là stampede, bài 11."),
        h3("Id không tồn tại: cũng cache \"không tìm thấy\", trong thời gian ngắn"),
        p("Một cache chỉ lưu những khóa học tìm thấy chẳng làm được gì với scraper: `c_100001` không bao giờ có trong Redis, nên mọi request đều xuống PostgreSQL. **Negative caching** lưu cả việc không tồn tại - một dấu hiệu như JSON `null` - với **TTL ngắn hơn** dữ liệu thật. Ngắn hơn, vì một khóa học có thể được tạo sau khi có người hỏi đến nó: admin publish `c_207` ngay sau khi một người học mở đường link không nên phải chờ năm phút để nó hiện ra. 30 giây biến 1.000 request mỗi giây của scraper cho cùng một id thành một truy vấn database mỗi 30 giây cho mỗi id, và giữ cho khoảng chờ của nội dung mới nhỏ."),
        h3("Lỗi không phải là câu trả lời: không bao giờ cache chúng"),
        p("Bản sửa nhanh bắt lỗi database, coi nó là \"không tìm thấy\" và cache lại:"),
        code("typescript", `
// the quick fix - do not copy
let course: Course | null = null;
try {
    course = await this.courses.findById(id);
} catch (err) {
    this.logger.warn(\`course \${id}: \${err}\`);   // a failover error becomes "no such course"...
}
await this.redis.set(\`course:\${id}\`, JSON.stringify(course), "EX", 300);  // ...for 300 seconds`, "course-catalog.service.ts"),
        p("Trong 5 giây failover, mọi lần miss đều lưu `null` cho các khóa học có thật. PostgreSQL trở lại sau 5 giây; người học nhận `404 Course not found` thêm năm phút nữa. Một lỗi nghĩa là \"tôi không biết\", và \"tôi không biết\" không bao giờ được lưu như một câu trả lời. Hãy để lỗi đi tới bên gọi (một 503 kèm retry là trung thực), không ghi gì vào cache, và request tiếp theo sau khi hệ thống hồi phục sẽ nạp khóa học thật."),

        challenge("chal_quiz_rdp_121"),

        h2("4. Ví dụ chi tiết: service NestJS"),
        p("Service mà nhóm đã đưa lên sau sự cố, dùng ioredis. Logic cache thì nhỏ; các quyết định nằm ở những hằng số và ở những gì khối `catch` không làm:"),
        code("typescript", `
import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Redis } from "ioredis";
import { REDIS } from "../redis/redis.module";
import { CoursesRepository, type CourseDto } from "./courses.repository";

const COURSE_TTL_SECONDS = 300;        // how stale a course page may be (admins were asked)
const COURSE_TTL_JITTER_SECONDS = 60;  // spread expiry of keys written together
const NOT_FOUND_TTL_SECONDS = 30;      // new courses appear within 30 s

@Injectable()
export class CourseCatalogService {
    private readonly logger = new Logger(CourseCatalogService.name);

    constructor(
        @Inject(REDIS) private readonly redis: Redis,
        private readonly courses: CoursesRepository,
        private readonly random: () => number = Math.random,   // injectable for tests
    ) {}

    async getCourse(id: string): Promise<CourseDto | null> {
        const key = \`course:\${id}\`;
        const cached = await this.readCache(key);
        if (cached !== undefined) return cached;

        const course = await this.courses.findById(id);   // throws on DB errors: nothing is cached
        if (course === null) {
            await this.writeCache(key, "null", NOT_FOUND_TTL_SECONDS);
        } else {
            const ttl = COURSE_TTL_SECONDS + Math.floor(this.random() * (COURSE_TTL_JITTER_SECONDS + 1));
            await this.writeCache(key, JSON.stringify(course), ttl);
        }
        return course;
    }

    /** undefined = miss (or unreadable), null = cached "not found", else the course. */
    private async readCache(key: string): Promise<CourseDto | null | undefined> {
        try {
            const raw = await this.redis.get(key);
            return raw === null ? undefined : (JSON.parse(raw) as CourseDto | null);
        } catch (err) {
            this.logger.warn(\`cache read \${key} failed, using the database: \${err}\`);
            return undefined;   // Redis down or a value we cannot parse: behave like a miss
        }
    }

    private async writeCache(key: string, value: string, ttlSeconds: number): Promise<void> {
        try {
            await this.redis.set(key, value, "EX", ttlSeconds);   // node-redis: set(key, value, { EX: ttlSeconds })
        } catch (err) {
            this.logger.warn(\`cache write \${key} failed: \${err}\`);   // the answer is still correct
        }
    }
}`, "course-catalog.service.ts"),
        p("Hãy để ý mỗi khối `try` bảo vệ điều gì. Lỗi của Redis được nuốt đi có chủ đích: cache là một tối ưu hóa, và một request không dùng được cache vẫn nên thành công nhờ PostgreSQL. Lỗi database thì **không** bị bắt ở đây: chúng lan lên NestJS, nơi trả về 500 (hoặc 503 từ exception filter của bạn), và không có gì được ghi vào Redis."),
        h3("Serialize là một phần của hợp đồng"),
        bullets([
            "**`JSON.parse` trả về dữ liệu thuần.** Một `Date` trong DTO quay về thành string, một `Map` thành `{}`, một `bigint` làm `JSON.stringify` ném lỗi. Hãy cache một DTO dựng từ kiểu dữ liệu thuần (chuỗi ISO cho ngày tháng, số cho giá tiền VND), không phải một entity ORM có method.",
            "**Dạng dữ liệu được cache thay đổi theo code của bạn.** Sau một lần deploy đổi tên một trường, các giá trị cũ trong Redis vẫn mang dạng cũ cho tới khi hết hạn. Hoặc đưa phiên bản vào key (`course:v2:<id>`) khi dạng dữ liệu thay đổi, hoặc coi một giá trị không đọc được là miss, như `readCache` đang làm.",
            "**`null` phải sống sót qua vòng đi về.** `JSON.stringify(null)` là `\"null\"` và `JSON.parse(\"null\")` là `null`, đó là lý do JSON `null` là một dấu hiệu \"không tìm thấy\" gọn gàng - khác với một key không tồn tại, thứ mà `GET` trả về là `null` trước khi parse.",
        ]),
        callout("info", "SET kèm EX, không phải SET rồi EXPIRE",
            "SET key value EX 300 lưu giá trị và TTL của nó trong một lệnh. SET rồi EXPIRE là hai lệnh: nếu tiến trình chết giữa chừng, key sống mãi mãi. Điều tương tự áp dụng cho SETEX, một cách viết cũ hơn của SET ... EX."),

        h2("5. Cách kiểm chứng"),
        numbered([
            "**Hit rate.** `redis-cli INFO stats` cho thấy `keyspace_hits` và `keyspace_misses` của toàn bộ instance; hit rate = hits / (hits + misses). Với một tính năng, hãy đếm trong service (một metric cho mỗi hit, miss và not-found) - số liệu của instance trộn mọi tính năng với nhau.",
            "**Tải database.** `pg_stat_statements.calls` của truy vấn tra cứu khóa học trước và sau, trên cùng một lưu lượng. Bản phát lại chiến dịch trên staging giảm từ 2.400 xuống khoảng 60 lời gọi mỗi giây.",
            "**TTL và jitter.** `redis-cli TTL course:c_12` trên nhiều key được ghi cùng lúc phải cho các giá trị khác nhau giữa 300 và 360; một key not-found cho tối đa 30.",
            "**Giới hạn độ cũ.** Chỉnh sửa một khóa học trên staging, rồi gọi liên tục `GET /courses/:id`: tiêu đề mới phải xuất hiện trong khoảng TTL. Hãy ghi lại con số đó - đó là lời hứa bạn đã đưa ra với các admin.",
            "**Hành vi khi lỗi.** Dừng PostgreSQL trên staging 10 giây trong khi request một khóa học chưa được cache: bạn nhận lỗi, và `redis-cli EXISTS course:<id>` vẫn là `0`. Khởi động lại: request tiếp theo trả về khóa học. Thay vào đó dừng Redis: request vẫn thành công, chậm hơn.",
            "**Kiểm thử với fake.** Một Redis giả trên đồng hồ giả và một repository giả đếm số lời gọi chứng minh được tất cả những điều trên trong vài mili giây - đó là bài tập bên dưới.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Không có TTL.** Cách nhận ra: `redis-cli TTL course:<id>` trả về `-1`, hoặc `SET` không có `EX` trong code. Key bị cũ sau lần chỉnh sửa đầu tiên và không bao giờ rời khỏi bộ nhớ.",
            "**Cùng một TTL cho mọi key.** Cách nhận ra: biểu đồ database có các đỉnh với chu kỳ cố định bằng TTL, và `TTL` cho cùng một giá trị trên các key được ghi cùng lúc.",
            "**Cache lỗi thành \"không tìm thấy\".** Cách nhận ra: một khối `catch` đặt kết quả thành `null` (hoặc `[]`) rồi tiếp tục ghi cache. Triệu chứng là một lỗi 404 kéo dài hơn sự cố database đúng bằng TTL.",
            "**Không có negative caching, hoặc dùng TTL đầy đủ cho nó.** Cách nhận ra: một scraper hoặc một link hỏng đẩy tải database lên trong khi hit rate trông vẫn ổn; hoặc một khóa học mới publish trả về 404 trong nhiều phút.",
            "**Tin tưởng dạng dữ liệu được cache.** Cách nhận ra: `JSON.parse(raw) as CourseDto` mà không có phương án cho các giá trị do bản release trước ghi, và method của `Date` được gọi trên các trường lấy từ cache.",
        ]),

        challenge("chal_coding_rdp_122"),

        h2("7. Tóm tắt"),
        bullets([
            "Cache-aside: đọc Redis, khi miss thì nạp từ PostgreSQL và lưu bằng `SET ... EX`; Redis chỉ giữ bản sao, nên có thể bị xóa sạch hoặc hỏng mà không mất dữ liệu.",
            "TTL là độ cũ tối đa bạn chấp nhận; thêm jitter để các key được ghi cùng lúc không hết hạn cùng lúc, và cache \"không tìm thấy\" với TTL ngắn hơn.",
            "Không bao giờ cache lỗi, coi giá trị cache không đọc được là miss, và kiểm chứng bằng hit rate, `pg_stat_statements` và `TTL`, không phải bằng cảm giác trang đã nhanh hơn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis: SET command (các tùy chọn EX, PX, NX, XX) và EXPIRE - redis.io/docs/latest/commands/set/",
            "Tài liệu Redis: Understand Redis data types - redis.io/docs/latest/develop/data-types/",
            "Tài liệu PostgreSQL: pg_stat_statements - postgresql.org/docs/current/pgstatstatements.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm ba bộ đếm vào getCourse của riêng bạn (hit, miss, not-found) và xuất chúng thành metric. Phát lại một log request thật lên một Redis local với TTL 30, 300 và 3.000 giây, rồi vẽ hit rate theo độ cũ của dữ liệu. Ghi lại TTL bạn sẽ chọn cho trang khóa học, giá tiền và tiến độ của người học, và vì sao."),
    ],
});
