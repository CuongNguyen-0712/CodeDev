// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "MCP server cho dữ liệu nội bộ, trước hết chỉ cho đọc",
    description:
        "Prototype đầu tiên của MCP server nội dung của CodeDev có một tool duy nhất, run_sql, kết nối bằng user database của ứng dụng. Chỉ trong một ngày, agent gia sư đã cho một người học xem email và lời giải của những người học khác, và một kết quả 4 MB đã lấp đầy context window của nó. Bạn sẽ học cách thiết kế một MCP server cho dữ liệu nội bộ: trước hết chỉ cho đọc, tool hẹp như search_lessons và get_lesson thay vì một ngôn ngữ truy vấn, danh tính người dùng lấy từ kết nối đã xác thực và không bao giờ từ model, ủy quyền theo từng người dùng, phân trang và giới hạn kích thước, và một bản ghi audit cho mọi lời gọi.",

    scenario: {
        role: "Kỹ sư backend, nhóm nền tảng AI của CodeDev",
        problem:
            "Để agent gia sư trả lời câu hỏi về nội dung khóa học, nhóm đã đưa lên một MCP server prototype với một tool duy nhất, run_sql(query), kết nối tới PostgreSQL bằng chính role của ứng dụng. Một người học hỏi gia sư những người khác đã giải thử thách Two Sum ra sao; model viết một truy vấn join submissions với users và trả lời bằng code cùng địa chỉ email của 50 người học khác. Chiều cùng ngày, một phiên khác chạy SELECT * FROM progress, chờ 28 giây và đẩy 4 MB dữ liệu vào cuộc hội thoại. Bộ phận bảo mật yêu cầu gỡ tool ngay hôm nay, còn nhóm sản phẩm vẫn muốn gia sư tìm kiếm và đọc được bài học.",
    },

    content: [
        h2("1. Sự cố: một database đằng sau một tool chung chung"),
        p("Prototype được xây nhanh và rất ấn tượng trong buổi demo. Toàn bộ danh sách tool của nó chỉ có một mục:"),
        code("json", `
{
  "name": "run_sql",
  "description": "Run a SQL query against the CodeDev database and return the rows as JSON.",
  "inputSchema": {
    "type": "object",
    "properties": { "query": { "type": "string" } },
    "required": ["query"]
  }
}`, "tools-list (prototype).json"),
        p("Server kết nối bằng `codedev_app`, role mà web API dùng, có quyền đọc và ghi mọi bảng. Vào thứ Năm, một người học hỏi gia sư: \"Những người khác đã giải Two Sum thế nào? Tôi muốn so sánh.\" Log request của server cho thấy model đã làm gì với sự tự do đó:"),
        code("text", `
2026-10-22T14:03:11Z session=s_81f2 user=u_2207 tools/call run_sql
  query: SELECT u.email, s.code, s.passed_at FROM submissions s JOIN users u ON u.id = s.user_id
         WHERE s.challenge_id = 'chal_coding_two_sum' AND s.passed = true LIMIT 50
  rows: 50  bytes: 61,204  duration: 41 ms
2026-10-22T16:47:55Z session=s_9a03 user=u_3318 tools/call run_sql
  query: SELECT * FROM progress
  rows: 412,880  bytes: 4,193,027  duration: 28,412 ms`, "mcp-content.log"),
        p("Không có gì ở đây là model hoạt động sai. Model được hỏi về lời giải của người học khác, và tool cho phép nó đọc chúng. Nó được hỏi về tiến độ, và tool cho phép nó đọc toàn bộ. Role database, không phải người học, quyết định cái gì được nhìn thấy, và role đó thấy mọi thứ. Đây là OWASP LLM06, **Excessive Agency**: agent có nhiều chức năng và nhiều quyền hơn mức nhiệm vụ cần. Cùng role đó cũng có thể chạy `UPDATE` hay `DELETE`; chỉ là chưa ai thử."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Xác nhận role của server làm được gì, từ `psql` kết nối bằng thông tin xác thực của server. Các câu trả lời cho bạn biết phạm vi ảnh hưởng của bất kỳ truy vấn nào model viết:"),
        code("sql", `
SELECT current_user;                                  -- codedev_app
SELECT has_table_privilege('users', 'SELECT'),        -- t
       has_table_privilege('submissions', 'SELECT'),  -- t
       has_table_privilege('enrollments', 'UPDATE');  -- t
SHOW default_transaction_read_only;                   -- off`, "psql"),
        p("Rồi xem trong tuần qua gia sư thực sự cần gì, từ các transcript: câu hỏi về bài học nào giải thích một chủ đề, nội dung của một bài học trong khóa người học đã đăng ký, và tiến độ của chính người học. Không cái nào cần một ngôn ngữ truy vấn. Tất cả đều cần **danh tính của người học**, thứ mà `run_sql` chưa bao giờ có - SQL chạy với cùng quyền cho mọi người dùng."),

        h2("3. Ý tưởng cốt lõi: cung cấp nhiệm vụ, không cung cấp database"),
        p("Một tool là hợp đồng giữa dữ liệu của bạn và một model sẽ thử mọi thứ hợp đồng cho phép. Hãy thiết kế nó ngược từ các nhiệm vụ, với bốn quy tắc:"),
        numbered([
            "**Trước hết chỉ cho đọc.** Đưa các thao tác đọc lên, theo dõi chúng trong audit log một thời gian, và chỉ khi đó mới cân nhắc một tool ghi - đằng sau chính sách duyệt của bài 4.1. Một server chỉ đọc có thể làm lộ dữ liệu nhưng không phá hủy được nó, và sai lầm của nó dễ dọn dẹp hơn.",
            "**Tool hẹp cho các nhiệm vụ có tên.** `search_lessons(query)` và `get_lesson(lessonId)` thay vì `run_sql(query)`. Mỗi tool có một truy vấn cố định do bạn viết và review, các tham số model điền vào, và một dạng kết quả do bạn chọn. Model không còn bịa ra được một phép join tới `users`.",
            "**Danh tính từ host, ủy quyền trên server.** Người học là người mà host đã xác thực: người dùng đã đăng nhập vào support console, hoặc subject của OAuth access token trên một request streamable HTTP. Server đọc nó từ thông tin xác thực của request (hoặc, qua stdio, từ môi trường mà host dùng để khởi động nó) và kiểm tra mọi dòng theo danh tính đó. Một tham số `userId` do model điền chỉ là văn bản từ cuộc hội thoại.",
            "**Kết quả có giới hạn, lời gọi được audit.** Mọi kết quả có một giới hạn kích thước bạn phát biểu được trong một câu, danh sách dài được phân trang, và mọi lời gọi để lại một bản ghi ai đã gọi tool nào với gì (bài 2.3).",
        ]),
        h3("Khi nào một tool truy vấn chung chung chấp nhận được"),
        p("`run_sql` có chỗ của nó: một MCP server cục bộ của riêng lập trình viên qua stdio, trỏ tới một bản sao database dùng xong bỏ, không có dữ liệu người dùng thật, nơi người ngồi trước bàn phím review từng truy vấn. Nó là công cụ mạnh cho người vận hành, không phải tính năng cho người học. Ngay cả ở đó, hãy cho nó một role chỉ đọc trên một tập dữ liệu có lộ ra cũng không sao, và một statement timeout."),
        callout("warning", "Phòng thủ nhiều lớp, không phải một bức tường",
            "Tool hẹp là biện pháp kiểm soát chính, nhưng hãy giữ cả database cho đúng mực: server kết nối bằng một role chỉ SELECT được các bảng mà tool của nó dùng, với default_transaction_read_only bật và một statement_timeout. Nếu một bug trong handler dựng sai truy vấn, database vẫn từ chối ghi và vẫn dừng một lần quét chậm."),
        code("sql", `
CREATE ROLE mcp_content_reader LOGIN PASSWORD :'pw';
GRANT SELECT ON lessons, courses, enrollments, lesson_progress TO mcp_content_reader;
-- no users, no submissions, no orders: no tool needs them
ALTER ROLE mcp_content_reader SET default_transaction_read_only = on;
ALTER ROLE mcp_content_reader SET statement_timeout = '2s';`, "migration.sql"),

        h2("4. Ví dụ minh họa: server codedev-content"),
        p("Server mới cung cấp hai tool. Hãy đọc mô tả của chúng như model sẽ đọc: mỗi mô tả nói tool dùng để làm gì, trả về gì, không làm gì, và cách lấy trang tiếp theo."),
        code("json", `
{ "tools": [
  { "name": "search_lessons",
    "description": "Search lesson titles and text in courses the current learner can open (enrolled or free preview). Returns up to 20 matches per page: lessonId, courseId, title and a short snippet, never the full text. Pass nextCursor from the previous result to get more.",
    "inputSchema": { "type": "object",
      "properties": {
        "query":  { "type": "string", "minLength": 2, "maxLength": 200 },
        "limit":  { "type": "integer", "minimum": 1, "maximum": 20, "default": 10 },
        "cursor": { "type": "string", "description": "nextCursor from a previous search_lessons result" } },
      "required": ["query"], "additionalProperties": false },
    "annotations": { "readOnlyHint": true } },
  { "name": "get_lesson",
    "description": "Text of one lesson the current learner can open, up to 8000 characters per call. If truncated is true, call again with offset = nextOffset.",
    "inputSchema": { "type": "object",
      "properties": {
        "lessonId": { "type": "string", "description": "lessonId from search_lessons, for example lesson-pgp-2-1" },
        "offset":   { "type": "integer", "minimum": 0, "default": 0 } },
      "required": ["lessonId"], "additionalProperties": false },
    "annotations": { "readOnlyHint": true } }
] }`, "tools-list (codedev-content).json"),
        p("Không có `userId` ở bất kỳ đâu. Các handler nhận người học từ request đã xác thực. Bản phác thảo dưới đây được viết tay quanh một hàm dispatch nhỏ thay vì một SDK cụ thể, để bạn thấy mọi quyết định; với một SDK, các bước kiểm tra tương tự nằm bên trong tool handler của nó:"),
        code("typescript", `
type AuthedUser = { id: string };                     // from the verified access token / host session
type ToolResult = { resultType: "complete"; content: { type: "text"; text: string }[]; structuredContent?: unknown; isError?: boolean };

const MAX_LIMIT = 20;
const MAX_LESSON_CHARS = 8000;

const fail = (text: string): ToolResult => ({ resultType: "complete", content: [{ type: "text", text }], isError: true });
const ok = (value: unknown): ToolResult => ({ resultType: "complete", content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value });

async function callTool(user: AuthedUser, name: string, args: Record<string, unknown>): Promise<ToolResult> {
    switch (name) {
        case "search_lessons": {
            const query = typeof args.query === "string" ? args.query.trim() : "";
            if (query.length < 2) return fail("query must be at least 2 characters, for example \\"composite index\\".");
            const limit = Math.min(Math.max(Number(args.limit ?? 10) || 10, 1), MAX_LIMIT);
            const after = typeof args.cursor === "string" ? decodeCursor(args.cursor) : null;
            // visibleTo: only courses this learner is enrolled in or that offer a free preview
            const rows = await db.searchLessons({ query, visibleTo: user.id, after, take: limit + 1 });
            const items = rows.slice(0, limit).map((r) => ({
                lessonId: r.id, courseId: r.courseId, title: r.title, snippet: r.snippet.slice(0, 200),
            }));
            const nextCursor = rows.length > limit ? encodeCursor(rows[limit - 1]) : null;
            return ok({ items, nextCursor });
        }
        case "get_lesson": {
            const lesson = typeof args.lessonId === "string" ? await db.findLesson(args.lessonId) : null;
            // same answer for "does not exist" and "not yours": do not reveal which lessons exist
            if (!lesson || !(await db.canOpenLesson(user.id, lesson))) {
                return fail("Lesson not found or not available to this learner. Use a lessonId returned by search_lessons.");
            }
            const offset = Math.max(Number(args.offset ?? 0) || 0, 0);
            const text = lesson.body.slice(offset, offset + MAX_LESSON_CHARS);
            const end = offset + text.length;
            return ok({ lessonId: lesson.id, title: lesson.title, text,
                        truncated: end < lesson.body.length, nextOffset: end < lesson.body.length ? end : null });
        }
        default:
            throw new JsonRpcError(-32602, \`Unknown tool: \${name}\`);   // protocol error, not a tool result
    }
}`, "codedev-content/tools.ts"),
        bullets([
            "**Ủy quyền nằm trong truy vấn.** `visibleTo: user.id` và `canOpenLesson` chạy trên server ở mọi lời gọi. Một model đoán một `lessonId` từ khóa học khác nhận cùng câu \"not found\" như với một id không tồn tại, nên nó không dò được những bài học trả phí nào tồn tại.",
            "**Mọi kết quả có giới hạn được phát biểu rõ.** Một trang tìm kiếm có tối đa 20 mục với đoạn trích 200 ký tự; một trang bài học có tối đa 8000 ký tự. Model phải yêu cầu thêm một cách tường minh, và mỗi trang thêm là một lời gọi riêng, được audit.",
            "**Cursor không trong suốt và dựa trên keyset.** Nó mã hóa vị trí của mục cuối cùng đã gửi, không phải một offset, nên các trang vẫn đúng khi có bài học được thêm vào. Hãy coi cursor từ model là đầu vào không đáng tin: giải mã nó một cách phòng thủ và từ chối cursor không parse được.",
            "**Lỗi dạy cho model.** Mỗi thông báo `isError` nói một tham số hợp lệ trông như thế nào, để model tự sửa thay vì thử lại một cách mù quáng.",
        ]),
        h3("Danh tính đến từ đâu"),
        p("Qua streamable HTTP, host lấy một access token cho server qua cơ chế ủy quyền dựa trên OAuth của MCP, và server validate nó ở mọi request: chữ ký, thời hạn, và token được cấp **cho chính server này** (audience của nó), không phải cho một API nào khác. Subject của token là người học. Qua stdio, host khởi động tiến trình cho một người dùng và truyền thông tin xác thực qua môi trường. Dù theo cách nào, danh tính đến **bên cạnh** message JSON-RPC, không bao giờ bên trong `arguments`. Cũng đừng bao giờ chuyển tiếp token của người học sang service khác; nếu server gọi CodeDev API, nó dùng thông tin xác thực của chính nó và truyền user id một cách tường minh."),
        code("typescript", `
// HTTP entry point: the identity comes from the Authorization header, verified here
app.post("/mcp", async (req, res) => {
    const user = await verifyAccessToken(req.header("authorization"), { audience: "https://api.codedev.test/mcp" });
    if (!user) return res.status(401).set("WWW-Authenticate", 'Bearer resource_metadata="https://api.codedev.test/.well-known/oauth-protected-resource"').end();
    const message = req.body;                        // JSON-RPC request
    if (message.method === "tools/call") {
        const result = await audited(user, message.params.name, message.params.arguments ?? {}, () =>
            callTool(user, message.params.name, message.params.arguments ?? {}));
        return res.json({ jsonrpc: "2.0", id: message.id, result });
    }
    // server/discover, tools/list ... handled the same way; a 2026-07-28 server also rejects a request whose
    // MCP-Protocol-Version, Mcp-Method or Mcp-Name header does not match the body (400, HeaderMismatch)
});`, "codedev-content/http.ts"),
        p("`audited` là wrapper bạn sẽ viết ở bài tiếp theo: nó ghi lại session, người dùng, tool, bản tóm tắt đã che bớt của các tham số, kết quả và thời gian chạy của mọi lời gọi, dù lời gọi thành công, thất bại hay bị từ chối."),

        challenge("chal_quiz_aam_221"),

        h2("5. Cách kiểm chứng server"),
        bullets([
            "**Test ủy quyền với hai người dùng.** Seed người học A đã đăng ký học `postgres-performance` và người học B thì chưa. Gọi `get_lesson` cho một bài học trả phí dưới danh nghĩa từng người: A nhận được nội dung, B nhận thông báo not-found. Rồi gọi dưới danh nghĩa B với mọi tham số bạn nghĩ ra được (id của người dùng khác trong một trường, một id từ kết quả tìm kiếm của A): vẫn not found.",
            "**Test kích thước ở các giới hạn.** Gọi `search_lessons` với `limit: 5000` và khẳng định có 20 mục cùng một `nextCursor`; gọi `get_lesson` cho một bài học 50.000 ký tự và khẳng định có 8000 ký tự, `truncated: true` và một `nextOffset` dùng được.",
            "**Quyền trên database.** Dưới role của server, `INSERT`, `UPDATE` và `SELECT FROM users` phải fail với `permission denied`, và `SELECT pg_sleep(5)` phải fail với `canceling statement due to statement timeout`.",
            "**Một snapshot của `tools/list`.** Review mọi thay đổi về tên, mô tả và schema của tool như một thay đổi API; một tham số mới tên `userId` hay `sql` không bao giờ được qua review.",
            "**Audit log sau một ngày có traffic.** Đếm số lời gọi theo từng tool và từng người dùng, các kích thước kết quả lớn nhất và tỷ lệ lỗi. Kết quả lần nào cũng gần chạm giới hạn gợi ý kích thước trang quá nhỏ; nhiều lời gọi `isError` với cùng một tham số gợi ý một mô tả gây hiểu lầm.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Một ngôn ngữ truy vấn làm tool** (`run_sql`, `graphql`, `search(filter: any)`). Model diễn đạt được mọi thứ role cho phép. Cách nhận ra trong `tools/list`: một tool có tham số chính là code hoặc một biểu thức lọc.",
            "**Tin một user id từ tham số.** Một schema chứng minh được nó trông giống `u_1093`; nó không chứng minh được người gọi là u_1093. Cách nhận ra: grep các handler tìm `args.userId`, `args.email` hay `args.accountId` được dùng trong một truy vấn.",
            "**Chỉ đọc chỉ nhờ annotation.** `readOnlyHint: true` trên một handler chạy với một role có quyền ghi. Cách nhận ra: kiểm tra các quyền được cấp cho role database, không phải danh sách tool.",
            "**Kết quả không giới hạn.** Một tool `list_*` không có limit, hoặc một nội dung được trả về nguyên vẹn. Cách nhận ra trong audit log: kích thước kết quả tăng theo dữ liệu thay vì nằm dưới một giới hạn cố định.",
            "**Lỗi khác nhau cho \"không tồn tại\" và \"bị cấm\".** \"Bạn chưa đăng ký học lesson-pgp-2-1\" xác nhận bài học trả phí đó tồn tại và cho một model tò mò vẽ lại bản đồ danh mục. Cách nhận ra: so sánh hai thông báo trong các test ủy quyền của bạn.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Bắt đầu một MCP server cho dữ liệu nội bộ ở chế độ chỉ đọc, với tool hẹp cho những nhiệm vụ bạn thấy trong transcript (`search_lessons`, `get_lesson`), không bao giờ là một tool truy vấn chung chung cho người dùng cuối; đặt sau nó một role database chỉ đọc được những gì các tool đó cần.",
            "Lấy người dùng từ request đã xác thực (OAuth access token cho server này, hoặc môi trường của một tiến trình stdio) và ủy quyền mọi dòng trên server; một user id trong tham số là văn bản không đáng tin từ cuộc hội thoại.",
            "Giới hạn mọi kết quả (limit bị chặn, cursor không trong suốt, văn bản bị cắt kèm trang tiếp theo tường minh) và audit mọi lời gọi, để bạn nói chính xác được agent đã đọc gì và cho ai.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Đặc tả Model Context Protocol: tools, authorization và security best practices - modelcontextprotocol.io (hãy xem phiên bản hiện hành)",
            "OWASP Top 10 for LLM Applications 2025: LLM06 Excessive Agency, LLM02 Sensitive Information Disclosure - owasp.org/www-project-top-10-for-large-language-model-applications",
            "Tài liệu PostgreSQL: GRANT, default_transaction_read_only, statement_timeout",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy một tập dữ liệu nội bộ mà agent của bạn dùng. Liệt kê những câu hỏi chúng thực sự được hỏi tháng trước, rồi thiết kế tập tool chỉ đọc nhỏ nhất trả lời được các câu đó: tên, mô tả, input schema, giới hạn của mỗi kết quả, và quy tắc ủy quyền cho mỗi dòng. Viết các câu lệnh GRANT cho role mà server sẽ dùng và kiểm tra không tool nào cần một bảng bạn chưa cấp quyền."),
    ],
});
