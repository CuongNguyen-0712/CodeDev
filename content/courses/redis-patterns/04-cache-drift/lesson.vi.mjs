// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cache bị sai lệch: cập nhật database, invalidate cache",
    description:
        "Một admin giảm giá một khóa học và trang khóa học vẫn giữ giá cũ suốt một giờ; sau khi một hotfix thêm lệnh DEL, một request chậm lại đưa giá cũ trở lại chỉ vài giây sau đó. Bạn sẽ học vì sao mọi đường ghi phải invalidate các key được suy ra từ dòng mà nó thay đổi, vì sao bạn xóa thay vì set, vì sao lệnh xóa phải chạy sau commit, và cách một phép kiểm tra phiên bản ngăn một reader đã nạp dữ liệu trước thay đổi cache lại dữ liệu cũ.",

    scenario: {
        role: "Lập trình viên backend, catalog API của CodeDev (NestJS, PostgreSQL, Redis)",
        problem:
            "Lúc 10:00, một admin giảm giá \"Redis Patterns\" từ 249.000 xuống 199.000 VND cho đợt khuyến mãi cuối tuần. PostgreSQL có giá mới ngay lập tức, nhưng https://app.codedev.test/courses/redis-patterns và trang danh mục Redis vẫn hiện 249.000 tới khoảng 11:00, và bộ phận hỗ trợ nhận khoảng một chục ticket từ những người học thấy một giá trên trang khóa học và một giá khác lúc thanh toán. Một hotfix thêm lệnh DEL key của khóa học vào endpoint admin. Hôm sau chuyện tương tự lại xảy ra ở quy mô nhỏ hơn: giá đúng trong vài giây sau khi chỉnh sửa, rồi giá cũ quay lại suốt một giờ.",
    },

    content: [
        h2("1. Sự cố: một đường ghi quên mất cache"),
        p("Catalog API đọc khóa học bằng cache-aside, pattern từ bài 1.2: `GET` key, và khi miss thì nạp dòng từ PostgreSQL rồi `SET` nó với TTL một giờ. Có hai họ key: `course:<id>` cho trang khóa học, và `courses:category:<category>` cho trang danh mục, chứa cả danh sách kèm giá. Đây là đường cập nhật đã được đưa lên:"),
        code("typescript", `
// catalog/catalog.service.ts (as shipped)
@Injectable()
export class CatalogService {
  constructor(private readonly db: CoursesRepository, private readonly redis: Redis) {}

  async updateCoursePrice(id: string, priceVnd: number): Promise<boolean> {
    if (!Number.isInteger(priceVnd) || priceVnd < 0) return false;
    const row = await this.db.updatePrice(id, priceVnd);   // UPDATE ... RETURNING *
    return row !== null;
  }
}`, "catalog.service.ts"),
        p("Không có gì trong method này nói chuyện với Redis. PostgreSQL đúng, cache giữ một bản sao lấy từ trước khi chỉnh sửa, và không ai báo cho cache biết bản sao của nó đã lỗi thời. Bản sao nằm đó cho tới khi TTL hết. Đó là **cache bị sai lệch**: cache và nguồn dữ liệu gốc không khớp nhau, và cache thắng vì reader hỏi nó trước."),
        p("Sai lệch không do Redis gây ra. Nó do một đường ghi không biết những key nào trong cache được suy ra từ dòng mà nó thay đổi. Mỗi cache bạn thêm vào tạo ra một nghĩa vụ cho mọi đường code ghi dữ liệu bên dưới: endpoint admin, script import hàng loạt, migration, công cụ hỗ trợ sửa giá bằng SQL."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Đặt hai nguồn cạnh nhau. Câu trả lời của database là sự thật; câu trả lời của Redis là thứ người học nhìn thấy:"),
        code("bash", `
$ psql "$DATABASE_URL" -c "SELECT id, price_vnd, updated_at FROM courses WHERE id = 'c1'"
 id | price_vnd |        updated_at
----+-----------+---------------------------
 c1 |    199000 | 2026-10-24 10:00:03+07

$ redis-cli GET course:c1
"{\\"id\\":\\"c1\\",\\"title\\":\\"Redis Patterns\\",\\"category\\":\\"redis\\",\\"priceVnd\\":249000}"
$ redis-cli TTL course:c1
(integer) 3187
$ redis-cli GET courses:category:redis
"[{\\"id\\":\\"c1\\",...,\\"priceVnd\\":249000},{\\"id\\":\\"c2\\",...}]"`, "terminal, 10:07"),
        p("`TTL` cho bạn biết câu trả lời sai sẽ kéo dài bao lâu: 3187 giây, tức là tới khoảng 10:00 cộng một giờ, tính từ lần nạp gần nhất. Hãy để ý key thứ hai: danh sách danh mục cũng nhúng giá. Một bản sửa chỉ xóa `course:c1` vẫn để trang danh mục sai."),
        h3("Sự cố thứ hai: giá cũ quay lại"),
        p("Sau hotfix, endpoint chạy `DEL course:c1` sau UPDATE. Ngày hôm sau, một lần chỉnh sửa đúng trong vài giây rồi bị hoàn tác. `MONITOR` stream mọi lệnh Redis nhận được; nó tốn kém, nên chỉ chạy vài giây trên một bản sao staging hoặc trong một lần tái hiện ngắn, không bao giờ dùng làm log thường trực. Ghép với log của PostgreSQL, nó cho thấy thứ tự này:"),
        code("text", `
10:00:00.000 [catalog-api-2] GET course:c1 -> (nil)
10:00:00.002 [catalog-api-2] SELECT * FROM courses WHERE id = 'c1'     -- slow: answers at .478 with 249000
10:00:00.120 [admin-api]     UPDATE courses SET price_vnd = 199000 ...; COMMIT
10:00:00.125 [admin-api]     DEL course:c1 -> (integer) 0
10:00:00.482 [catalog-api-2] SET course:c1 '{...,"priceVnd":249000}' EX 3600`, "MONITOR + PostgreSQL log"),
        p("Lệnh DEL chạy đúng lúc. Một reader bắt đầu *trước* lần chỉnh sửa đã nạp dòng cũ và ghi nó *sau* lệnh DEL. Xóa là cần thiết, nhưng tự nó không đủ: một reader chậm vẫn có thể nạp lại key bằng một giá trị nó đã đọc trước thay đổi."),

        h2("3. Ý tưởng cốt lõi: database quyết định, cache quên đi"),
        p("Ba quy tắc bao quát gần như mọi hệ thống cache-aside. Mỗi quy tắc có một lý do bạn kiểm thử được."),
        h3("Quy tắc 1: xóa, đừng set"),
        p("Rất dễ bị cám dỗ để đường cập nhật ghi giá trị mới vào Redis (write-through). Trông nó hiệu quả hơn: reader tiếp theo sẽ hit. Nhưng nó cũng kém an toàn hơn:"),
        bullets([
            "**Lệnh SET cuối cùng thắng, không phải giá trị mới nhất.** Hai lần chỉnh sửa có các lệnh SET tới Redis theo thứ tự ngược với các COMMIT của chúng sẽ để lại giá cũ hơn trong cache. SET của một reader chậm cũng có thể tới sau của bạn, đúng như trong trace.",
            "**Đường cập nhật phải dựng ra dạng dữ liệu được cache.** Với `course:<id>` thì dễ; với `courses:category:<c>` nghĩa là phải truy vấn lại cả danh sách bên trong đường ghi, cho một key có thể chẳng ai đọc.",
            "**Một key không tồn tại luôn an toàn.** Điều tệ nhất một lệnh DEL có thể gây ra là thêm một lần đọc database. Điều tệ nhất một lệnh SET sai có thể gây ra là phục vụ giá trị sai suốt cả một TTL.",
        ]),
        h3("Quy tắc 2: invalidate sau commit, và mọi key được suy ra"),
        p("Nếu bạn xóa trước khi UPDATE commit, một reader có thể miss, đọc dòng *cũ* đã commit, và cache nó trước khi transaction của bạn commit. Hãy xóa sau khi database đã trả lời. Nếu lần ghi diễn ra trong một transaction, hãy xóa sau khi transaction commit, không phải bên trong nó: một transaction bị rollback lẽ ra không được thay đổi gì, và một lệnh xóa bên trong nó có thể chạy trước khi các reader khác thấy được dòng mới."),
        p("\"Mọi key được suy ra\" nghĩa là mọi key có giá trị chứa dữ liệu từ dòng đó. Hãy viết danh sách ra cạnh tên key, theo từng entity, để reviewer kiểm tra được:"),
        code("typescript", `
// catalog/cache-keys.ts - one place that knows what a course row is copied into
export const courseKeys = (row: { id: string; category: string }) => [
  \`course:\${row.id}\`,                    // course page
  \`courses:category:\${row.category}\`,    // category page lists the price
];`, "cache-keys.ts"),
        p("Tránh xóa theo pattern kiểu `KEYS courses:*` rồi DEL trên production: `KEYS` duyệt cả keyspace trong một lời gọi chặn. Nếu bạn thực sự cần tìm key theo pattern, hãy dùng `SCAN` theo từng lô, nhưng một danh sách key đã biết đơn giản và nhanh hơn."),
        h3("Quy tắc 3: một lần nạp bắt đầu trước thay đổi không được thắng"),
        p("Race condition trong trace có ba cách sửa phổ biến, từ đơn giản nhất tới mạnh nhất:"),
        bullets([
            "**Chỉ dùng TTL ngắn.** Chấp nhận rằng một lần nạp dữ liệu cũ có thể sống trong khoảng TTL. Ổn với lượt xem hay danh sách \"phổ biến tuần này\"; không ổn với một mức giá người học sắp trả tiền.",
            "**Xóa kép có độ trễ.** Xóa sau commit, rồi xóa lần nữa sau một khoảng trễ dài hơn một lần đọc chậm (ví dụ 1-2 giây, dựa trên thời gian truy vấn p99 của bạn). Cách này loại bỏ phần lớn các lần nạp dữ liệu cũ, nhưng một lần đọc chậm hơn khoảng trễ vẫn thắng, và lần xóa thứ hai cần một timer hoặc một queue sống sót qua lần khởi động lại.",
            "**Kiểm tra phiên bản khi nạp.** Mỗi lần invalidate tăng một bộ đếm phiên bản cho key. Một lần nạp đọc phiên bản trước truy vấn và chỉ lưu kết quả nếu phiên bản không đổi sau đó. Một reader chồng lấn với một lần invalidate trả kết quả cho bên gọi của chính nó và không cache lại.",
        ]),
        callout("info", "Khi nào hoàn toàn không nên cache",
            "Invalidation là một chi phí phải trả ở mọi đường ghi, mãi mãi. Nếu một giá trị hiếm khi được đọc, hoặc phải chính xác tại thời điểm dùng, hãy đọc nó từ PostgreSQL. Endpoint thanh toán của CodeDev đọc giá từ database bên trong transaction thanh toán dù trang khóa học được cache: giá trong cache có thể được hiển thị, nhưng không bao giờ được dùng để tính tiền."),

        challenge("chal_quiz_rdp_211"),

        h2("4. Ví dụ chi tiết: hồ sơ giảng viên với kiểm tra phiên bản"),
        p("Cùng pattern trên một entity khác: hồ sơ giảng viên `instructor:<id>` và danh sách `courses:instructor:<id>`, cả hai đều suy ra từ dòng `instructors`. Phần nạp và phần invalidate đủ nhỏ để đọc một lượt:"),
        code("typescript", `
const TTL_SECONDS = 3600;

// Invalidate: bump the version first, then remove the value.
async function invalidate(redis: Redis, key: string): Promise<void> {
  await redis.multi().incr(\`\${key}:ver\`).del(key).exec();
}

// Fill on a miss: remember the version, query, store only if nobody invalidated meanwhile.
async function cached<T>(redis: Redis, key: string, load: () => Promise<T>): Promise<T> {
  const hit = await redis.get(key);
  if (hit !== null) return JSON.parse(hit) as T;
  const seen = (await redis.get(\`\${key}:ver\`)) ?? "";
  const value = await load();
  await redis.eval(FILL_IF_UNCHANGED, 2, key, \`\${key}:ver\`, seen, JSON.stringify(value), TTL_SECONDS);
  return value;   // the caller gets what it loaded either way
}

async function renameInstructor(id: string, name: string): Promise<void> {
  const row = await db.instructors.update({ where: { id }, data: { name } });  // commits here
  for (const key of [\`instructor:\${row.id}\`, \`courses:instructor:\${row.id}\`]) await invalidate(redis, key);
}`, "instructors.cache.ts (ioredis)"),
        p("Phép kiểm tra và lệnh SET phải diễn ra như một bước: giữa một `GET key:ver` riêng và `SET key`, một client khác có thể invalidate. Một Lua script chạy atomic trên Redis server, nên không gì chen được vào giữa các lệnh của nó:"),
        code("text", `
-- FILL_IF_UNCHANGED: KEYS[1] = key, KEYS[2] = key:ver
-- ARGV[1] = version seen before the query ("" when none), ARGV[2] = value, ARGV[3] = TTL seconds
local current = redis.call('GET', KEYS[2]) or ''
if current ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1`, "fill-if-unchanged.lua"),
        bullets([
            "`redis.call('GET', ...)` trả về `false` trong Lua cho key không tồn tại, vì vậy mới có `or ''`.",
            "Giữ các key phiên bản không có TTL, hoặc có TTL dài hơn nhiều so với TTL của giá trị. Nếu một key phiên bản hết hạn trong khi một lần nạp đang chạy, lần nạp sẽ thấy \"\" cả hai lần và có thể lưu một giá trị cũ.",
            "Trong Redis Cluster, cả hai key của một script phải nằm trong cùng một hash slot. Đặt phần chung trong dấu ngoặc nhọn: `{instructor:42}` và `{instructor:42}:ver`.",
            "Nếu Redis không truy cập được trong lúc invalidate, lần ghi database đã xảy ra rồi. Hãy log lại, cảnh báo, và để TTL giới hạn thiệt hại; những nhóm không chấp nhận được khoảng thời gian đó sẽ ghi việc invalidate vào một bảng outbox trong cùng transaction và xử lý nó sau.",
        ]),

        h2("5. Sửa catalog service"),
        p("Thử thách chứa catalog service với cả hai bug: đường cập nhật không bao giờ invalidate, và một helper `cached()` dùng chung để một reader chậm cache lại giá trị cũ. Database giả có thể giữ lại câu trả lời của một truy vấn, nên các bài kiểm thử phát lại đúng những thứ tự xen kẽ ở mục 2: một reader đã nạp trước lần chỉnh sửa, một UPDATE chậm, chỉnh sửa danh sách danh mục, giá không hợp lệ. Mỗi bài kiểm thử in ra mọi reader đã thấy gì và dữ liệu đến từ PostgreSQL hay Redis. Phần mô tả quy định chính xác giao thức phiên bản, nên các bài kiểm thử là tất định."),
        challenge("chal_coding_rdp_212"),

        h2("6. Cách kiểm chứng invalidation"),
        bullets([
            "**Một bài kiểm thử với database giả chậm.** Race condition chỉ xuất hiện khi một lần đọc chồng lấn với một lần ghi. Một bài kiểm thử chạy request lần lượt từng cái sẽ luôn qua. Hãy giữ một truy vấn lại, chạy lần chỉnh sửa, thả truy vấn ra, rồi đọc lại, như thử thách làm.",
            "**So sánh Redis với PostgreSQL sau một lần chỉnh sửa.** Một script nhỏ chạy UPDATE, chờ một giây, rồi so sánh `GET course:<id>` (hoặc một lần miss) với `SELECT` cho mọi key trong `courseKeys(row)`. Chạy nó trên staging sau mỗi lần deploy một đường ghi.",
            "**MONITOR trong lúc tái hiện.** Vài giây `redis-cli MONITOR | grep course:c1` cho thấy thứ tự GET, SET, INCR và DEL giữa các instance. Chính thứ tự đó, không phải thứ tự trong code, quyết định cái gì được cache.",
            "**Một metric sai lệch.** Lấy mẫu N key trong cache mỗi phút, so sánh chúng với database, và đếm số chỗ không khớp. Con số tăng lên sau một lần deploy nghĩa là có một đường ghi thiếu invalidation.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Một đường ghi không có invalidation.** Endpoint admin, import, script và SQL thủ công đều thay đổi dòng. Cách nhận ra: tìm trong code mọi UPDATE của bảng và kiểm tra từng cái có gọi invalidation không; với SQL thủ công, hãy có một bước trong runbook hoặc một job chạy bằng trigger.",
            "**SET từ đường cập nhật.** Cách nhận ra: method ghi dựng ra một giá trị để cache. Hãy hỏi chuyện gì xảy ra nếu SET của một writer chậm hơn tới sau của bạn.",
            "**Xóa trước commit, hoặc bên trong transaction.** Cách nhận ra: lệnh DEL nằm phía trên `await tx.commit()` hoặc bên trong callback của transaction.",
            "**Quên các key được suy ra.** Key khóa học bị xóa, danh sách danh mục thì không. Cách nhận ra: một họ key nhúng cột bị thay đổi nhưng không có trong danh sách key của entity.",
            "**Kiểm tra phiên bản không atomic.** `GET key:ver` rồi `SET key` thành hai lệnh để hở một khoảng trống. Cách nhận ra: không có Lua script, `WATCH`/`MULTI`, hay thứ tương đương bao quanh lệnh SET có điều kiện.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Cache bị sai lệch đến từ các đường ghi, không phải từ Redis: mọi lần ghi phải invalidate mọi key được suy ra từ dòng mà nó thay đổi.",
            "Ghi database trước, rồi DEL (không bao giờ SET) các key được suy ra sau commit; một key không tồn tại tốn một lần đọc, một key sai tốn cả một TTL.",
            "Một reader đã nạp trước thay đổi có thể cache lại dữ liệu cũ sau lệnh DEL của bạn; kiểm tra phiên bản khi nạp (atomic, trong một Lua script) hoặc một lần xóa thứ hai có độ trễ sẽ đóng khoảng trống đó, và một bài kiểm thử với database chậm chứng minh điều này.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Redis: data types and commands (GET, SET, DEL, INCR, EVAL, MONITOR, SCAN) - redis.io/docs/latest/develop/data-types/",
            "Tài liệu Redis: scripting with Lua (thực thi atomic, các key trong cùng một hash slot) - redis.io/docs/latest/develop/interact/programmability/eval-intro/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê mọi đường code trong dự án của bạn ghi vào một bảng được cache (endpoint, worker, script, migration) và, cạnh mỗi đường, các cache key nó phải invalidate. Sau đó viết một bài kiểm thử với một truy vấn database bị giữ lại để chứng minh một reader chậm không thể cache lại giá trị cũ, và chạy script kiểm tra sai lệch trên staging sau một lần chỉnh sửa."),
    ],
});
