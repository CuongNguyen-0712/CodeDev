// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Transactional outbox: event nằm trong cùng commit",
    description:
        "Team ví áp dụng outbox và bảng xếp hạng bắt đầu hiện những số điểm mà không ví nào có: hàng outbox được lưu qua một repository gắn với một connection khác, nên nó tự commit riêng trong khi transaction của ví bị rollback. Bạn sẽ học \"cùng transaction\" nghĩa là gì trong code (một connection, một transaction handle), thiết kế bảng outbox (event id, aggregate, type, payload, thứ tự ghi, trạng thái), validate trước khi ghi, phát ra nhiều event từ một lệnh theo một thứ tự đáng tin cậy, và kiểm thử rằng một lệnh hoặc được commit đầy đủ cùng các event của nó hoặc không được commit gì cả.",

    scenario: {
        role: "Lập trình viên backend, team ví và điểm, nền tảng học CodeDev",
        problem:
            "Thứ Năm 29 tháng 10. Sau sự cố đăng ký học, service ví cũng chuyển sang transactional outbox: việc cộng điểm ghi số dư mới và một hàng points.awarded vào outbox, và relay publish nó tới bảng xếp hạng. Ba ngày sau, bảng xếp hạng tuần hiện 41 người học có nhiều điểm hơn số điểm trong ví của họ, đúng bằng một lần cộng điểm họ chưa bao giờ nhận. Mỗi lần cộng điểm đó đều gặp deadlock hoặc lỗi validate và đã bị rollback, vậy mà event points.awarded của nó vẫn được publish.",
    },

    content: [
        h2("1. Sự cố: một outbox tự commit riêng"),
        p("Service NestJS inject hai repository TypeORM và mở một transaction cho lần cộng điểm. Nó trông như một outbox trong sách giáo khoa:"),
        code("typescript", `
// wallet/points.service.ts (release 2026.10.26-4)
@Injectable()
export class PointsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(OutboxEvent) private readonly outbox: Repository<OutboxEvent>,
  ) {}

  async award(userId: string, amount: number, reason: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const wallet = await manager.findOneOrFail(Wallet, { where: { userId }, lock: { mode: "pessimistic_write" } });
      wallet.points += amount;
      await this.outbox.save({                        // <- the injected repository
        aggregateType: "wallet", aggregateId: userId,
        eventType: "points.awarded", payload: { userId, amount, reason, balance: wallet.points },
      });
      if (wallet.points > MAX_POINTS) throw new BadRequestException("balance cap reached");
      await manager.save(wallet);
    });
  }
}`, "points.service.ts"),
        p("Callback của transaction nhận `manager`, một `EntityManager` gắn với đúng connection đang chạy `BEGIN ... COMMIT`. `this.outbox` là một repository gắn với **data source**: mỗi lời gọi lấy connection riêng từ pool và chạy ở chế độ autocommit. Lần cập nhật ví và lần insert outbox trông như hàng xóm trong code; trong PostgreSQL chúng là hai transaction."),

        h2("2. Đọc bằng chứng"),
        p("Với `log_line_prefix = '%m [%p] xid=%x '` (thời gian, PID của backend, transaction id) và bật log câu lệnh cho database ví, một lần cộng điểm thất bại trông như sau:"),
        code("text", `
09:14:03.101 [41877] xid=0      LOG:  statement: BEGIN
09:14:03.103 [41877] xid=0      LOG:  statement: SELECT ... FROM wallets WHERE user_id = 'u_3121' FOR UPDATE
09:14:03.106 [41902] xid=0      LOG:  statement: INSERT INTO outbox (...) VALUES (..., 'points.awarded', ...)
09:14:03.107 [41877] xid=918244 LOG:  statement: UPDATE wallets SET points = 1300 WHERE user_id = 'u_3121'
09:14:04.108 [41877] xid=918244 ERROR:  deadlock detected
09:14:04.108 [41877] xid=918244 LOG:  statement: ROLLBACK`, "postgresql.log, wallet database"),
        bullets([
            "`BEGIN`, `SELECT ... FOR UPDATE`, `UPDATE` và `ROLLBACK` đều chạy trên backend **41877**. Đó là transaction.",
            "`INSERT INTO outbox` chạy trên backend **41902**, không có `BEGIN` nào trước nó: một transaction một câu lệnh đã commit ngay khi nó xong, một mili giây trước lần deadlock.",
            "Relay tìm thấy một hàng đang chờ, publish `points.awarded` với `balance: 1300`, và bảng xếp hạng áp dụng nó. Ví vẫn ghi 1000.",
        ]),
        code("sql", `
-- Outbox rows whose award never reached the wallet (wallet database)
SELECT o.id, o.aggregate_id AS user_id, (o.payload->>'balance')::int AS event_balance, w.points AS wallet_points
FROM   outbox o
JOIN   wallets w ON w.user_id = o.aggregate_id
WHERE  o.event_type = 'points.awarded'
  AND  o.created_at >= '2026-10-26'
  AND  NOT EXISTS (SELECT 1 FROM points_ledger l WHERE l.event_id = o.id);
-- 41 rows: one per ghost award`, "ghost-awards.sql"),
        p("Cùng lỗi này có một bộ mặt thứ hai. Nếu lần lưu outbox chạy **sau** transaction thay vì bên trong callback, một lần crash giữa chúng sẽ làm mất event: sự cố mất event của bài 1.2. Một outbox chỉ hoạt động khi thay đổi nghiệp vụ và hàng outbox được ghi bởi **cùng một transaction trên cùng một connection**."),

        h2("3. Ý tưởng cốt lõi: một transaction, một handle"),
        p("Transactional outbox thay \"ghi database, rồi nói chuyện với broker\" bằng \"ghi database hai lần, trong một commit\": các hàng nghiệp vụ và một hàng outbox cho mỗi event. Một relay (bài 2.1) publish outbox về sau. Mọi thứ làm nó đúng đều diễn ra bên trong lệnh:"),
        flow("atomic", {
            "alt": "Service ví ghi hàng ví và một hàng outbox vào PostgreSQL trong một transaction. Một lần kiểm tra thất bại rollback cả hai; kiểm tra đạt thì commit cả hai. Chỉ khi đó relay mới thấy hàng outbox đang chờ.",
            "caption": "Thay đổi ví và event của nó dùng chung một transaction: cả hai cùng có hoặc cả hai cùng không.",
            "text": {
                "title": "Một transaction, hai hàng",
                "nodes.svc": "Service ví",
                "links.svc-db": "một transaction",
                "links.db-relay": "hàng đang chờ",
                "steps.0.caption": "Lệnh cộng điểm mở một transaction và ghi mọi hàng qua cùng một handle.",
                "steps.1.caption": "Nó cập nhật ví và insert hàng outbox points.awarded trong transaction đó.",
                "steps.1.effect": "ví + hàng outbox",
                "steps.2.caption": "Nếu bước kiểm tra giới hạn số dư ném lỗi, cả hai hàng rollback cùng nhau. Không có event nào tồn tại.",
                "steps.3.caption": "Khi các bước kiểm tra đạt, cả hai hàng commit bằng một COMMIT.",
                "steps.3.effect": "cả hai hàng đã commit",
                "steps.4.caption": "Chỉ đến lúc này relay mới tìm thấy hàng outbox đang chờ và publish nó.",
                "steps.4.effect": "1 hàng outbox"
            }
        }),
        numbered([
            "**Mọi lần ghi đều đi qua transaction handle.** Với node-postgres đó là `PoolClient` đã chạy `BEGIN`; với TypeORM là `manager` được truyền vào callback (`manager.save`, `manager.getRepository(OutboxEvent)`); với Prisma là `tx` của `$transaction`; với Kysely là `trx`. Một repository được inject, một `pool.query` thứ hai hay một helper tự mở connection riêng đều là một transaction riêng, bất kể thụt lề nói gì.",
            "**Validate trước khi ghi, và từ chối bằng cách throw.** Một phép kiểm tra thất bại phải rollback mọi thứ lệnh đã làm. Return sớm khỏi callback sau một lần ghi dở dang sẽ commit lần ghi dở dang đó. Id được lấy sau khi validate; như mọi sequence của PostgreSQL, một id bị lấy bởi một transaction bị rollback sẽ mất luôn, nên id có thể có khoảng trống và không ai nên dựa vào việc chúng liên tiếp.",
            "**Một lệnh có thể phát ra nhiều event, theo một thứ tự xác định.** Hoàn thành bài học cuối cùng phát ra `lesson.completed` rồi `course.completed`. Consumer sẽ áp dụng chúng theo thứ tự relay publish, nên outbox cần một cột ghi lại thứ tự ghi. `created_at DEFAULT now()` **không** phải cột đó: `now()` trả về thời điểm bắt đầu của transaction, nên mọi hàng của một lệnh nhận cùng một timestamp. Hãy dùng một cột sequence `bigserial`.",
            "**Event mang theo những gì consumer cần.** Payload là một sự thật (\"đã cộng 300 điểm, số dư 1300\"), không phải một con trỏ buộc mọi consumer phải gọi ngược lại. Id của hàng outbox là event id truyền đi, id mà consumer dùng để khử trùng lặp.",
        ]),
        h3("Bảng"),
        code("sql", `
CREATE TABLE outbox (
  seq            bigserial   PRIMARY KEY,          -- write order, read by the relay
  id             uuid        NOT NULL UNIQUE,      -- event id = message id, consumers dedupe on it
  aggregate_type text        NOT NULL,             -- 'wallet', 'enrollment', 'course'
  aggregate_id   text        NOT NULL,             -- the partition / ordering key (lesson 3.1)
  event_type     text        NOT NULL,             -- 'points.awarded'
  payload        jsonb       NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  status         text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent')),
  sent_at        timestamptz
);
-- The relay only ever looks for pending rows, oldest first.
CREATE INDEX outbox_pending ON outbox (seq) WHERE status = 'pending';`, "outbox.sql"),
        callout("info", "Thứ tự ghi không phải thứ tự commit",
            "Trong một transaction, seq theo thứ tự của các lệnh INSERT. Giữa các transaction đồng thời, nó không theo thứ tự commit: một transaction có thể lấy seq 41, commit sau transaction đã lấy seq 42, và một relay đã đi qua 42 có thể bỏ sót 41. Thứ tự theo aggregate và relay an toàn là chủ đề của bài 2.1 và 3.1; hiện tại, đừng bao giờ giả định seq không có khoảng trống hay được commit theo thứ tự."),
        h3("Khi nào không nên dùng outbox"),
        bullets([
            "**Không ai bên ngoài database cần event.** Nếu phản ứng duy nhất với việc hoàn thành bài học là cập nhật một bảng tiến độ trong cùng database, hãy làm trong cùng transaction; một event chỉ thêm độ trễ và một bộ phận chuyển động mà không được gì.",
            "**Mất message cũng không sao.** Các thông báo best-effort (analytics, làm ấm cache) có thể được publish sau commit, kèm log lỗi.",
            "**Bạn đã chạy CDC trên bảng.** Nếu một connector stream các thay đổi hàng đã commit và consumer hài lòng với event có hình dạng của hàng, outbox có thể là thừa (bài 4.3 so sánh hai cách).",
        ]),
        p("Outbox không miễn phí: mỗi lệnh ghi thêm một hàng cho mỗi event, bảng phải được dọn dẹp (xóa hoặc partition các hàng đã gửi) và relay là một tiến trình phải chạy và giám sát. Đổi lại, một lệnh lại trở nên nguyên tử, kể cả các tác động của nó lên phần còn lại của nền tảng."),
        challenge("chal_quiz_dce_131"),

        h2("4. Ví dụ minh họa: hoàn thành một bài học"),
        p("Đây là một lệnh khác với thử thách, viết bằng node-postgres. Hoàn thành một bài học ghi lại tiến độ và phát ra `lesson.completed`; hoàn thành bài học **cuối cùng** của một khóa học còn phát ra `course.completed`, sau nó. Hãy để ý validate diễn ra ở đâu, mọi truy vấn đi qua đối tượng nào, và một lần từ chối không để lại gì như thế nào:"),
        code("typescript", `
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

export class Rejected extends Error {}

async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();          // one connection for the whole command
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");             // a Rejected, a deadlock or a bug: nothing stays
    throw err;
  } finally {
    client.release();
  }
}

async function addEvent(client: PoolClient, aggregateType: string, aggregateId: string,
                        eventType: string, payload: object): Promise<void> {
  await client.query(
    "INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, payload) VALUES ($1, $2, $3, $4, $5)",
    [randomUUID(), aggregateType, aggregateId, eventType, JSON.stringify(payload)],
  );
}

export function completeLesson(pool: Pool, userId: string, lessonId: string): Promise<void> {
  return withTransaction(pool, async (client) => {
    // 1. Validate, with the rows we depend on locked.
    const lesson = await client.query(
      "SELECT course_id FROM lessons WHERE id = $1", [lessonId]);
    if (lesson.rowCount === 0) throw new Rejected("unknown lesson");
    const courseId: string = lesson.rows[0].course_id;
    const enrolled = await client.query(
      "SELECT 1 FROM enrollments WHERE user_id = $1 AND course_id = $2 FOR UPDATE", [userId, courseId]);
    if (enrolled.rowCount === 0) throw new Rejected("not enrolled");

    // 2. The business change. ON CONFLICT: completing a lesson twice is not an error, and emits nothing.
    const inserted = await client.query(
      "INSERT INTO lesson_progress (user_id, lesson_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [userId, lessonId]);
    if (inserted.rowCount === 0) return;

    // 3. The events, in the order consumers must apply them.
    await addEvent(client, "enrollment", \`\${userId}:\${courseId}\`, "lesson.completed", { userId, courseId, lessonId });
    const left = await client.query(
      \`SELECT count(*)::int AS n FROM lessons l
       WHERE l.course_id = $1
         AND NOT EXISTS (SELECT 1 FROM lesson_progress p WHERE p.user_id = $2 AND p.lesson_id = l.id)\`,
      [courseId, userId]);
    if (left.rows[0].n === 0) {
      await addEvent(client, "enrollment", \`\${userId}:\${courseId}\`, "course.completed", { userId, courseId });
    }
  });
}`, "progress/complete-lesson.ts"),
        p("Ba chi tiết quyết định tính đúng đắn. Mọi truy vấn dùng `client`, không bao giờ dùng `pool`, nên `BEGIN ... COMMIT` bao cả hàng tiến độ lẫn hai hàng outbox. Trường hợp trùng lặp return **trước** mọi lần ghi, nên return ở đó là an toàn; mọi lỗi thật đều throw, nên `catch` rollback. Và hai event đến từ một transaction theo một thứ tự cố định, được relay đọc lại theo thứ tự `seq`."),

        h2("5. Thử thách"),
        p("Thử thách cài đặt hai lệnh của nền tảng với cùng các quy tắc, trên một database in-memory: `db.tx(fn)` chạy `fn` trên một bản sao của các bảng và chỉ commit nếu nó trả về mà không throw. `placeEnrollment` phát ra `enrollment.created` và, khi người học lấy chỗ cuối cùng, `course.full`. `awardPoints` phát ra `points.awarded` và một `level.reached` cho mỗi cấp vượt qua. Test runner làm tiến trình crash trước hoặc sau một số lần commit và in mọi bảng ở cuối, nên một lệnh được ghi dở dang, ghi event cho một lệnh bị từ chối hay làm mất event đều hiện ra trong output."),
        challenge("chal_coding_dce_132"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Cùng backend, cùng xid.** Trên một database staging, log các câu lệnh với `%p` và `%x` trong `log_line_prefix` và chạy mỗi lệnh một lần. `UPDATE` nghiệp vụ và `INSERT INTO outbox` phải có cùng PID và cùng transaction id; một PID khác là một transaction riêng.",
            "**Một bài kiểm thử rollback cho mỗi lệnh.** Ép từng đường lỗi xảy ra (validate, vi phạm ràng buộc, một exception được throw sau lần insert outbox) và assert rằng outbox không có hàng mới. Ép một lần crash sau COMMIT và assert rằng cả hàng nghiệp vụ lẫn các hàng outbox của nó đều tồn tại.",
            "**Một truy vấn bất biến.** Với một aggregate có sổ cái, mọi hàng `points.awarded` phải có hàng sổ cái của nó và ngược lại; truy vấn event ma ở mục 2 phải trả về không hàng nào, mỗi ngày.",
            "**Thứ tự trong một lệnh.** Assert chuỗi `event_type` của các hàng một lệnh đã ghi, sắp theo `seq`, không theo `created_at`.",
        ]),
        code("sql", `
-- Ledger entries without an event, and events without a ledger entry: both must be 0
SELECT count(*) FILTER (WHERE o.id IS NULL) AS awards_without_event,
       count(*) FILTER (WHERE l.event_id IS NULL) AS events_without_award
FROM   points_ledger l
FULL   JOIN (SELECT id FROM outbox WHERE event_type = 'points.awarded') o ON o.id = l.event_id;`, "invariant.sql"),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Một repository hay client không phải của transaction.** Repository được inject, một `pool.query` ở cấp module, một helper ghi log vào database: mỗi cái là một transaction riêng. Cách nhận ra: grep lệnh tìm `this.<repo>` và `pool.` bên trong callback; kiểm tra PID trong log.",
            "**Ghi trước, validate sau, return thay vì throw.** Một phép kiểm tra sau các lần ghi mà dùng `return` sẽ commit mọi thứ đã ghi. Cách nhận ra: mọi đường từ chối đều là một `throw`, và một bài kiểm thử assert outbox không đổi sau mỗi đường.",
            "**Sắp thứ tự theo `created_at`.** Với `DEFAULT now()`, mọi hàng của một transaction có chung một timestamp, nên hai event của một lệnh trở về theo thứ tự tùy ý. Cách nhận ra: một bài kiểm thử với hai event từ một lệnh, sắp theo `created_at`, thỉnh thoảng lại thất bại.",
            "**Payload trỏ tới thay vì chứa trạng thái.** Chỉ `{ userId }` buộc mọi consumer phải gọi API ví, mà lúc đó có thể đã hiện một số dư mới hơn. Cách nhận ra: hỏi xem consumer có xử lý được event khi service ví đang sập không.",
            "**Publish từ lệnh \"chỉ lần này thôi\".** Gọi broker trực tiếp sau commit cho một đường \"nhanh hơn\" sẽ đưa dual write quay lại. Cách nhận ra: code của lệnh không được chứa broker client nào cả.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Outbox chỉ hoạt động khi thay đổi nghiệp vụ và các hàng outbox được ghi qua cùng một transaction handle; một repository được inject hay một pool query thứ hai sẽ commit riêng và đưa event ma hoặc event bị mất quay lại.",
            "Validate trước và từ chối bằng cách throw để cả lệnh được rollback; lấy id sau khi validate và chấp nhận khoảng trống; sắp thứ tự nhiều event của một lệnh bằng một cột sequence, không phải `now()`.",
            "Kiểm chứng bằng log cùng PID/cùng xid, một bài kiểm thử rollback cho mọi đường lỗi, một bài kiểm thử crash sau commit và một truy vấn bất biến hằng ngày giữa hàng nghiệp vụ và hàng outbox.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Chris Richardson, Pattern: Transactional outbox - microservices.io/patterns/data/transactional-outbox.html",
            "Tài liệu PostgreSQL: Date/Time Functions, Current Date/Time (now() là thời điểm bắt đầu transaction, clock_timestamp() thì không) - postgresql.org/docs/current/functions-datetime.html",
            "Tài liệu node-postgres: Transactions (dùng cùng một client cho mọi truy vấn) - node-postgres.com/features/transactions",
        ]),
    ],
});
