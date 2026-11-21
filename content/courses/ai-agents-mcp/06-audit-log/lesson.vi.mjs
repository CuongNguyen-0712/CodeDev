// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Ghi audit mọi lời gọi tool",
    description:
        "Một khoản hoàn tiền cho đơn hàng ord_8812 đã được thực hiện qua agent hỗ trợ, và không ai nói được ai đã yêu cầu nó: agent chỉ log các lời gọi thành công, log chúng kèm access token của người học trong tham số, và ghi chúng vào một bảng mà ai trong nhóm cũng sửa được. Bạn sẽ học một bản ghi audit của lời gọi tool phải chứa những gì (ai, phiên nào, tool nào, bản tóm tắt tham số đã che và có giới hạn kích thước, kết quả và thời gian chạy), vì sao bản ghi cũng được viết cho lời gọi bị từ chối và thất bại, cách một chuỗi hash làm lộ việc sửa và xóa, và điều mà riêng một chuỗi hash không chứng minh được.",

    scenario: {
        role: "Kỹ sư backend, nhóm nền tảng AI của CodeDev",
        problem:
            "Bộ phận tài chính phát hiện một khoản hoàn tiền 349.000 VND cho đơn hàng ord_8812 mà không người nào duyệt. Nhà cung cấp thanh toán cho thấy nó được thực hiện lúc 14:02:07 thứ Sáu qua API key của CodeDev. Agent hỗ trợ là bên duy nhất gọi refund_order, nhưng log của nó không có dòng nào cho lời gọi đó: tool bị crash sau khi nhà cung cấp trả lời, còn agent chỉ log lời gọi tool sau khi chúng trả về. Những dòng có trong log thì chứa toàn bộ tham số, gồm cả access token của một người học, và nằm trong một bảng thường mà cả nhóm kỹ sư hỗ trợ đều update được. Bộ phận tuân thủ yêu cầu danh sách mọi thao tác ghi agent đã làm tuần trước, nhân danh ai, và bằng chứng rằng không có gì bị xóa.",
    },

    content: [
        h2("1. Sự cố: một khoản hoàn tiền không có bản ghi"),
        p("Agent hỗ trợ có `refund_order` từ bài 1.2, đứng sau chính sách đọc tự do, ghi phải được duyệt mà bạn sẽ xây ở bài 4.1. Thứ Sáu, một khoản hoàn tiền được thực hiện mà không nhân viên nào nhớ đã duyệt. Dashboard của nhà cung cấp và log của chính CodeDev không thống nhất về việc nó có xảy ra hay không:"),
        code("text", `
# payment provider, request log (CodeDev API key)
2026-10-24T14:02:07.311Z POST /v1/refunds order=ord_8812 amount=349000 -> 200 refund_id=re_5521

# CodeDev API, application log
2026-10-24T14:02:07.402Z ERROR refund_order ord_8812: TypeError: Cannot read properties of undefined (reading 'status')

# agent_tool_log table, same minute
SELECT created_at, tool, args FROM agent_tool_log WHERE created_at >= '2026-10-24 14:01' ORDER BY created_at;
 2026-10-24 14:01:52 | lookup_order | {"orderId":"ord_8812","auth":{"accessToken":"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1XzMzMTgi..."}}
 (1 row)`, "evidence"),
        p("Có ba lỗi riêng biệt ẩn trong output đó, và lỗi nào cũng phổ biến:"),
        bullets([
            "**Lời gọi thất bại không để lại gì.** Khoản hoàn tiền đã được thực hiện, rồi handler crash khi đọc response của nhà cung cấp. Log tool được ghi sau khi tool trả về, nên lời gọi duy nhất làm dịch chuyển tiền không có dòng nào.",
            "**Dòng đang có lại là một rủi ro.** Nó chứa access token của một người học, chép nguyên văn từ tham số. Dấu vết audit đã thành nơi để đánh cắp thông tin xác thực, và không ai chia sẻ được nó với bộ phận tài chính mà không làm lộ chúng.",
            "**Không ai chứng minh được bảng là đầy đủ.** `agent_tool_log` là một bảng bình thường; role kỹ sư hỗ trợ có thể `UPDATE` và `DELETE` nó. Kể cả khi mọi dòng đều còn, không gì cho thấy một dòng chưa từng bị xóa hay sửa.",
        ]),
        p("Và câu hỏi cơ bản nhất - phiên của nhân viên nào đã yêu cầu agent hoàn tiền - không có câu trả lời, vì các dòng không có cột user hay session. Một log tool chưa phải là audit log cho tới khi nó trả lời được **ai đã làm gì, khi nào, với dữ liệu gì, và chuyện gì đã xảy ra**, cho mọi lời gọi, ở dạng làm lộ việc can thiệp."),

        h2("2. Đọc bằng chứng: một cuộc điều tra thực sự cần gì"),
        p("Trước khi thiết kế bản ghi, hãy viết ra các câu hỏi bộ phận tuân thủ đã hỏi, và đối chiếu từng câu với dữ liệu bạn có:"),
        numbered([
            "**Agent đã thực hiện những lời gọi nào cho nhân viên staff_09 tuần trước?** Cần user id và session id trên mọi bản ghi - lấy từ phiên đã xác thực của host, cùng quy tắc danh tính như bài 2.2.",
            "**Có ai thử một thao tác ghi họ không được phép làm không?** Cần bản ghi cho các lời gọi **bị từ chối**, không chỉ các lời gọi đã chạy.",
            "**Lời gọi nào thất bại, và sau bao lâu?** Cần kết quả (`ok`, `error`, `denied`), thông báo lỗi và thời gian chạy. Một khoản hoàn tiền mất 3 giây rồi thất bại là câu chuyện khác với một khoản bị từ chối trong 0 ms.",
            "**Chính xác thì cái gì đã được yêu cầu?** Cần tham số - nhưng đã che và có giới hạn kích thước, để log có thể được đọc bởi nhiều người hơn database mà nó mô tả.",
            "**Đây có phải toàn bộ danh sách không?** Cần các bản ghi được đánh số và liên kết với nhau, để một bản ghi bị thiếu hoặc bị sửa lộ ra.",
        ]),
        p("Bạn có thể xác nhận các lỗ hổng trong bảng hiện tại bằng hai truy vấn: `SELECT count(*) FROM agent_tool_log WHERE user_id IS NULL` (mọi dòng, vì cột này không tồn tại) và `SELECT has_table_privilege('support_eng', 'agent_tool_log', 'DELETE')` (true)."),

        h2("3. Ý tưởng cốt lõi: một wrapper, một bản ghi cho mỗi lời gọi"),
        p("Audit không phải việc mà từng tool tự nhớ để làm. Hãy đặt nó trong **một wrapper** mà mọi lời gọi tool đều đi qua - trong agent loop của bài 1.3, hoặc trong handler `tools/call` của MCP server ở bài 2.2 - và cho wrapper viết đúng một bản ghi cho mỗi lời gọi, trên mọi nhánh:"),
        bullets([
            "**Tool không tồn tại** (model bịa ra một tên): ghi nó là lỗi, không chạy gì.",
            "**Bị chính sách từ chối**: ghi nó là `denied`, kèm các tham số đã được thử, và không chạy tool. Các thao tác ghi bị từ chối là cảnh báo sớm của prompt injection (bài 4.2) và của một chính sách quá chặt.",
            "**Đã chạy và trả về**: ghi `ok` và thời gian chạy.",
            "**Đã chạy và throw**: ghi `error`, thông báo và thời gian chạy - rồi trả về hoặc throw lại như vòng lặp của bạn mong đợi. Bản ghi không được phụ thuộc vào việc tool chạy đúng.",
        ]),
        h3("Cái gì vào bản ghi, cái gì để ngoài"),
        bullets([
            "**Danh tính và tương quan:** số thứ tự, timestamp, session id và user id lấy từ host, và tên tool như được yêu cầu. Với session id, bạn có thể nối bản ghi với toàn bộ transcript khi cần.",
            "**Bản tóm tắt tham số, không phải bản sao.** Che mọi trường có tên cho thấy nó chứa thông tin xác thực (`password`, `token`, `secret`, `apiKey`, `authorization`, ở mọi kiểu chữ hoa thường hoặc với `_`/`-`), ở mọi độ sâu. Cắt các chuỗi dài và cả bản tóm tắt về một kích thước cố định: một model dán bài học 40 KB vào một tham số không nên làm bảng audit lớn thêm 40 KB.",
            "**Kết quả cuối, không phải dữ liệu trả về.** Lưu `ok`/`error`/`denied`, thông báo lỗi (cũng cắt bớt) và thời gian chạy. Dữ liệu tool trả về có thể lớn và đầy dữ liệu cá nhân; nếu cần chứng minh dữ liệu đó là gì, hãy lưu kích thước hoặc hash của nó, và giữ bản thân dữ liệu ở hệ thống nó xuất phát.",
        ]),
        callout("warning", "Che theo tên key là mức tối thiểu, không phải sự bảo đảm",
            "Che theo key bắt được những thông tin xác thực bạn đã nêu tên. Nó không bắt được một token dán vào trường văn bản tự do \"reason\", hay một địa chỉ email trong truy vấn. Hãy giữ bản tóm tắt ngắn, ngay từ đầu đừng để thông tin xác thực nằm trong tham số tool (danh tính đến từ kết nối, không phải từ tham số), và review các mẫu bản ghi thật."),
        h3("Làm lộ can thiệp: một chuỗi hash"),
        p("Một bảng chỉ cho thêm (không `UPDATE`, không `DELETE` cho ai ngoài một role khẩn cấp) chặn các lần sửa tùy tiện. Một **chuỗi hash** làm những lần sửa còn lại lộ ra. Mỗi bản ghi lưu hash của bản ghi trước nó, và hash của chính nó bao trùm liên kết đó cùng các trường của nó:"),
        code("text", `
hash(record n) = sha256( hash(record n-1) + "\\n" + canonicalJson(fields of record n) )
hash(record 0's predecessor) = GENESIS = "000...000" (64 zeros)

#1 prev=000000000000 hash=3f9a1c07d2e8   lookup_order  ok
#2 prev=3f9a1c07d2e8 hash=b82e55a0c914   refund_order  denied
#3 prev=b82e55a0c914 hash=0c7d3e9f61ab   refund_order  ok`, "chain"),
        bullets([
            "**Sửa các trường của một bản ghi** và hash đã lưu của nó không còn khớp với hash tính lại từ các trường đó.",
            "**Sửa các trường và tính lại hash của bản ghi đó** thì `prev` của bản ghi kế tiếp không còn khớp.",
            "**Xóa hoặc đổi thứ tự một bản ghi ở giữa** thì bản ghi sau chỗ trống trỏ tới một hash không phải của bản ghi liền trước.",
            "**JSON chuẩn hóa không phải là tùy chọn.** Hash bao trùm các byte, nên cùng một bản ghi phải luôn được serialize thành cùng một chuỗi: key được sắp xếp ở mọi độ sâu, không khoảng trắng. `JSON.stringify` giữ thứ tự chèn, và một bản ghi dựng lại từ một dòng database có thể trở về với các key theo thứ tự khác.",
        ]),
        p("Hãy biết các giới hạn trước khi hứa hẹn điều gì. Ai đó có thể viết lại **toàn bộ** bảng thì tính lại được mọi hash từ bản ghi bị sửa đầu tiên trở đi, và ai đó xóa các bản ghi **mới nhất** để lại một chuỗi ngắn hơn mà vẫn hợp lệ. Cách phòng vệ cho cả hai là một: định kỳ chép hash và số lượng mới nhất (phần đầu chuỗi) tới một nơi mà bên ghi không sửa được - object storage ghi một lần của một tài khoản riêng, một ticket, một message có chữ ký gửi tới nhóm khác - và đối chiếu bảng với các bản sao đó."),
        h3("Khi nào không nên xây cái này"),
        p("Một audit log có chuỗi hash đáng công sức với các agent đụng tới tiền, dữ liệu cá nhân hoặc quyền hạn, và với bất cứ thứ gì cơ quan quản lý hoặc khách hàng có thể hỏi tới. Với một bot tài liệu chỉ đọc, một log có cấu trúc bình thường với session, user, tool và kết quả là đủ - wrapper cho mỗi lời gọi vẫn là hình dạng đúng, còn chuỗi hash thì không cần. Và audit log không phải là observability: histogram độ trễ và trace (bài 5.3) trả lời \"hệ thống có khỏe không\", audit log trả lời \"ai đã làm gì\"."),

        challenge("chal_quiz_aam_231"),

        h2("4. Ví dụ minh họa: wrapper và bảng"),
        p("Điều quan trọng là hình dạng của wrapper: bản ghi được dựng trên mọi nhánh và được ghi ở một chỗ. Các chi tiết - quy tắc tóm tắt, JSON chuẩn hóa, hash và phép kiểm chứng - là phần bạn sẽ viết trong bài tập:"),
        code("typescript", `
async function audited<T>(ctx: CallContext, name: string, args: unknown, run: () => Promise<T>): Promise<T> {
    const start = clock.now();
    let outcome: "ok" | "error" | "denied" = "ok";
    let error: string | null = null;
    try {
        if (!policy.allows(ctx.userId, name)) {
            outcome = "denied";
            throw new PermissionDenied(name);
        }
        return await run();
    } catch (thrown) {
        if (outcome !== "denied") {
            outcome = "error";
            error = thrown instanceof Error ? thrown.message : String(thrown);
        }
        throw thrown;
    } finally {
        // runs on every path: returned, threw, denied
        await auditLog.append({ ctx, tool: name, args, outcome, error, durationMs: clock.now() - start });
    }
}`, "audited.ts"),
        p("`auditLog.append` tính bản tóm tắt, số thứ tự và hash. Nó phải tuần tự hóa các lần thêm - hai lời gọi đồng thời không được cùng đọc một hash trước đó - nên trong PostgreSQL nó lấy một lock (hoặc dùng một bên ghi duy nhất) quanh bước \"đọc bản ghi cuối, chèn bản ghi kế tiếp\". Bảng bổ sung bảo đảm của chính database:"),
        code("sql", `
CREATE TABLE agent_audit (
    seq         bigint PRIMARY KEY,
    at          timestamptz NOT NULL,
    session_id  text NOT NULL,
    user_id     text NOT NULL,
    tool        text NOT NULL,
    args        text NOT NULL,           -- redacted, bounded summary
    outcome     text NOT NULL CHECK (outcome IN ('ok', 'error', 'denied')),
    error       text,
    duration_ms integer NOT NULL,
    prev_hash   char(64) NOT NULL,
    hash        char(64) NOT NULL UNIQUE
);
REVOKE ALL ON agent_audit FROM PUBLIC;
GRANT INSERT, SELECT ON agent_audit TO agent_runtime;      -- append and read, never UPDATE or DELETE
GRANT SELECT ON agent_audit TO compliance_reader;`, "migration.sql"),
        p("Khi đã có những thứ đó, khoản hoàn tiền thứ Sáu sẽ tạo ra một bản ghi như thế này - được viết trong `finally`, sau `TypeError`, kèm phiên của nhân viên đã yêu cầu nó:"),
        code("json", `
{ "seq": 48211, "at": "2026-10-24T14:02:07.120Z", "sessionId": "s_77c1", "userId": "staff_09",
  "tool": "refund_order", "args": "{\\"orderId\\":\\"ord_8812\\",\\"reason\\":\\"duplicate purchase\\"}",
  "outcome": "error", "error": "Cannot read properties of undefined (reading 'status')", "durationMs": 282,
  "prevHash": "5be0c1...", "hash": "e41d07..." }`, "agent_audit row"),
        p("Bây giờ hãy viết phần lõi: một executor ghi lại mọi lời gọi - không tồn tại, bị từ chối, ok hoặc throw - theo các quy tắc che và cắt ở trên, nối các bản ghi thành chuỗi bằng SHA-256, và một hàm `verifyChain` báo bản ghi hỏng đầu tiên. Các bài kiểm thử chạy lại các lời gọi với tool giả và đồng hồ giả, rồi can thiệp vào bản sao các bản ghi của bạn."),
        challenge("chal_coding_aam_232"),

        h2("5. Cách kiểm chứng một audit log"),
        bullets([
            "**Một bản ghi cho mỗi lời gọi, trên mọi nhánh.** Trong bài kiểm thử, hãy cho một tool throw, từ chối một lời gọi, yêu cầu một tool không tồn tại, và khẳng định số bản ghi bằng số lời gọi. Trong production, so số request `tools/call` trong access log của server với số bản ghi audit trong cùng giờ đó.",
            "**Test việc che với các bí mật trông như thật.** Đưa vào `accessToken`, `refresh_token`, `API-Key` và một `password` lồng bên trong, rồi khẳng định không giá trị nào của chúng xuất hiện ở đâu trong bản tóm tắt đã lưu. Grep một ngày bản ghi thật tìm `eyJ` (phần đầu của hầu hết JWT) và `Bearer`.",
            "**Kiểm tra chuỗi hằng đêm.** Tính lại chuỗi trên bảng và so phần đầu của nó với các bản sao lưu ở nơi khác; báo động cho người trực khi một trong hai thất bại. Chạy nó một lần trên một bản sao mà bạn cố ý sửa một bản ghi, để chứng minh phép kiểm tra có thể fail.",
            "**Kiểm tra quyền.** Với role runtime, `UPDATE agent_audit` và `DELETE FROM agent_audit` phải thất bại với `permission denied`.",
            "**Trả lời các câu hỏi của sự cố bằng SQL.** \"Mọi thao tác ghi của staff_09 tuần trước\" và \"mọi lời gọi bị từ chối\" mỗi cái nên là một `SELECT`. Nếu không, đang thiếu một trường.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Ghi sau lời gọi thay vì trong `finally`.** Các lời gọi thất bại - thường là những cái đáng chú ý - biến mất. Cách nhận ra: cho một tool throw trong test rồi đếm số bản ghi.",
            "**Log tham số thô.** Token, mật khẩu và tài liệu được dán vào nằm trong một bảng có quyền truy cập rộng hơn các hệ thống mà chúng xuất phát. Cách nhận ra: tìm trong log `eyJ`, `Bearer` hoặc `password\":\"` theo sau bởi bất cứ thứ gì khác `[REDACTED]`.",
            "**Bỏ qua lời gọi bị từ chối.** Chính sách đã làm đúng việc, nhưng bằng chứng rằng ai đó - hoặc một chỉ dẫn bị chèn vào - đã thử hoàn tiền thì mất. Cách nhận ra: số lời gọi bị từ chối trong audit log là 0 trong khi bộ đếm của chính sách thì không.",
            "**Hash JSON không chuẩn hóa.** Một bản ghi đọc lại từ database serialize với thứ tự key khác và không qua kiểm chứng dù không ai đụng vào nó. Cách nhận ra: lỗi kiểm chứng xuất hiện sau khi nâng cấp driver hoặc xuất dữ liệu, trên những bản ghi không ai sửa.",
            "**Tin rằng chuỗi hash chứng minh được tính đầy đủ.** Xóa các bản ghi mới nhất để lại một chuỗi hợp lệ. Cách nhận ra: hỏi hash phần đầu mới nhất được lưu ở đâu ngoài bảng; nếu câu trả lời là không ở đâu cả, việc cắt bớt đuôi không thể phát hiện được.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Audit trong một wrapper bao quanh mọi lời gọi tool, và viết đúng một bản ghi trên mọi nhánh - tool không tồn tại, bị từ chối, ok, throw - với session, user, tool, kết quả, lỗi và thời gian chạy lấy từ một đồng hồ bạn kiểm soát.",
            "Lưu một bản tóm tắt tham số đã che, có giới hạn kích thước, cùng kết quả cuối, không lưu tham số hay dữ liệu trả về thô; đừng để thông tin xác thực nằm trong tham số chút nào.",
            "Làm log chỉ cho thêm và nối chuỗi hash trên JSON chuẩn hóa để việc sửa, xóa và đổi thứ tự lộ ra, và neo hash phần đầu ở ngoài bảng, vì riêng một chuỗi hash không phát hiện được phần đuôi bị cắt.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP Top 10 for LLM Applications 2025: LLM06 Excessive Agency (log và giám sát hành động của agent) - owasp.org/www-project-top-10-for-large-language-model-applications",
            "OWASP Logging Cheat Sheet: dữ liệu cần loại khỏi log và bảo vệ tính toàn vẹn của log - cheatsheetseries.owasp.org",
            "Tài liệu Node.js: crypto.createHash - nodejs.org/api/crypto.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết ra các câu hỏi mà trưởng bộ phận tuân thủ hoặc hỗ trợ của bạn sẽ hỏi về một agent của bạn, và câu SELECT trả lời từng câu từ bảng audit. Rồi thiết kế việc neo phần đầu chuỗi: hash mới nhất được đưa đi đâu, bao lâu một lần, ai ghi được ở đó, và phép kiểm tra chính xác mà job hằng đêm chạy. Thử nó bằng cách xóa bản ghi mới nhất của một bảng test và xác nhận phép kiểm tra fail."),
    ],
});
