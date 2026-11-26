// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Sửa lỗi: refresh token lưu dưới dạng plain text",
    description:
        "Token service đứng sau bản backup bị rò rỉ lưu refresh token dưới dạng plain text, so sánh chúng bằng !== và không bao giờ rotate chúng, nên một token được sao chép từ tháng 4 vẫn dùng được vào tháng 10. Bạn sẽ đọc code và bảng như một người review sự cố, tách riêng ba khiếm khuyết, thu hồi những gì đã rò rỉ, và chuyển một bảng đang chạy sang hash bằng một migration expand/contract giữ cho người học vẫn đăng nhập trong lúc rolling deploy: hash khi ghi, đọc cả hai cột trong một thời gian, chuyển đổi một hàng legacy ngay lúc nó được đưa ra, backfill, rồi drop cột.",

    scenario: {
        role: "Lập trình viên backend sửa token service của CodeDev sau sự cố SEC-214",
        problem:
            "Bản backup auth bị rò rỉ (bài 2.1) được tạo ngày 2026-10-15. Trong lúc kiểm tra những token nào trong đó còn dùng được, team phát hiện một điều tệ hơn: refresh token rt_2231 của người học u_minh được tạo ngày 2026-04-03 và từ đó đã được refresh 1.206 lần, luôn với cùng một token, và expires_at của nó vẫn còn 30 ngày ở tương lai. Một bản sao của token đó từ bất kỳ bản backup nào trong bảy tháng qua đều đăng nhập được dưới danh nghĩa u_minh hôm nay. Bạn phụ trách bản sửa, và team sản phẩm có một điều kiện: những người học đã đăng nhập sau bản backup không được bị đăng xuất bởi lần deploy.",
    },

    content: [
        h2("1. Sự cố: ba khiếm khuyết trong bốn mươi dòng"),
        p("Đây là code refresh mà release 41 đang chạy. Nó ngắn, nó qua các bài kiểm thử của mình, và mọi người học đã dùng nó hàng trăm lần:"),
        code("typescript", `
// src/auth/token.service.ts (release 41)
async refresh(presented: string): Promise<RefreshResult> {
    if (!TOKEN_FORMAT.test(presented)) return { ok: false, reason: "malformed" };
    const row = await this.tokens.findByPlainToken(presented);     // SELECT ... WHERE token = $1
    if (!row || row.token !== presented) return { ok: false, reason: "unknown" };
    if (row.revokedAt !== null) return { ok: false, reason: "revoked" };
    if (row.usedAt !== null) return { ok: false, reason: "used" };
    if (this.clock.now() >= row.expiresAt) return { ok: false, reason: "expired" };
    // keep the session alive: the same refresh token, valid for another 30 days
    const expiresAt = this.clock.now() + TTL_MS;
    await this.tokens.update(row.id, { expiresAt });
    return { ok: true, token: presented, id: row.id, familyId: row.familyId, expiresAt };
}`, "token.service.ts"),
        p("Hãy đọc nó như người review sự cố, từng câu hỏi một: cái gì được lưu, nó được so sánh thế nào, và một lần refresh thành công để lại gì? Mỗi câu trả lời là một khiếm khuyết riêng, và mỗi cái cần bằng chứng riêng và bản sửa riêng."),

        h2("2. Bằng chứng"),
        h3("A. Bảng"),
        code("sql", `
SELECT id, user_id, left(token, 10) || '...' AS token, created_at, expires_at, used_at
FROM auth.refresh_tokens WHERE id = 'rt_2231';

   id    | user_id |     token     |     created_at      |     expires_at      | used_at
---------+---------+---------------+---------------------+---------------------+---------
 rt_2231 | u_minh  | kU3vQ0wZ8b... | 2026-04-03 19:12:07 | 2026-11-25 07:58:41 |`, "psql, production read replica"),
        h3("B. Access log của hàng đó"),
        code("text", `
2026-04-03T19:12:07Z POST /auth/login    200 user=u_minh device=phone  rt=rt_2231
2026-04-03T19:27:10Z POST /auth/refresh  200 rt=rt_2231 expires_at=2026-05-03T19:27:10Z
2026-04-03T19:42:13Z POST /auth/refresh  200 rt=rt_2231 expires_at=2026-05-03T19:42:13Z
... 1,203 more lines ...
2026-10-26T07:58:41Z POST /auth/refresh  200 rt=rt_2231 expires_at=2026-11-25T07:58:41Z`, "auth log, filtered by rt=rt_2231"),
        h3("C. Kế hoạch deploy"),
        code("text", `
release 42: rolling deploy over 6 api instances, ~25 minutes
during the rollout, release 41 and release 42 serve traffic side by side
the database migration runs before the first release 42 instance starts`, "RUNBOOK-auth-deploy.md"),
        p("Bằng chứng A cho thấy **cách lưu trữ**: cột chứa chính thông tin xác thực. Bằng chứng B cho thấy **thời gian sống**: một token, không bao giờ được thay, thời hạn của nó bị đẩy về phía trước ở mỗi lần dùng, nên mọi bản backup từ tháng 4 đều giữ một token vẫn dùng được. Bằng chứng C là ràng buộc đối với bản sửa: trong khoảng 25 phút, các instance cũ sẽ tiếp tục ghi những hàng plain text mà các instance mới phải hiểu được."),
        p("Khiếm khuyết thứ ba nằm ở phép so sánh: `row.token !== presented` dừng ở ký tự khác nhau đầu tiên, một side channel về thời gian. Nó là một khiếm khuyết thật, nhưng khác với cách bản backup bị rò rỉ. Hãy tách riêng ba cái: mỗi cái có bằng chứng riêng, bản sửa riêng và bài kiểm thử riêng."),

        h2("3. Ý tưởng cốt lõi: sửa dữ liệu, không chỉ sửa code"),
        p("Một bản sửa code thay đổi những gì xảy ra từ giờ trở đi. Sự cố thì liên quan tới dữ liệu đã tồn tại ở hai nơi: bảng đang chạy, và mọi bản backup, snapshot của replica và WAL archive được tạo từ tháng 4. Hãy lập kế hoạch cho cả hai."),
        numbered([
            "**Thu hồi những gì đã rò rỉ.** Mọi hàng đã tồn tại lúc bản backup được tạo phải ngừng dùng được, dù code làm gì tiếp theo. Vì release 41 không bao giờ rotate, đó là mọi hàng được tạo trước bản dump. Những người học đó đăng nhập lại một lần; không có cách an toàn nào để tránh điều đó.",
            "**Ngừng ghi secret.** Các hàng mới chỉ có `token_hash` (bài 2.1).",
            "**Rotate ở mỗi lần refresh.** Token được đưa ra bị đánh dấu đã dùng và được thay bằng một token mới trong cùng family, nên một bản sao của token cũ vô giá trị sau lần refresh tiếp theo. RFC 9700 (mục 4.14.2) liệt kê refresh token rotation là một trong hai cách để phát hiện và hạn chế refresh token bị đánh cắp với các public client.",
            "**Migrate các hàng được ghi giữa lúc dump và lúc deploy mà không đăng xuất ai.** Đây là phần cần cẩn thận.",
        ]),
        callout("info", "Bản sửa đơn giản nhất trước",
            "Nếu đăng xuất mọi người học một lần là chấp nhận được, hãy bỏ qua migration: thu hồi mọi hàng, đưa release 42 chỉ đọc theo hash lên production, và drop cột. Như vậy ít bộ phận chuyển động hơn và ít bug hơn. CodeDev không làm được thế, vì app di động không lưu mật khẩu và việc buộc đăng xuất mọi người đã đăng nhập sau bản backup sẽ ảnh hưởng tới những người học đang giữa các thử thách tính giờ. Chỉ chọn migration khi bạn nêu được tên ai sẽ bị thiệt bởi bản sửa đơn giản."),

        challenge("chal_quiz_nas_221"),

        h2("4. Migration: expand, migrate, contract"),
        p("Thay đổi một cột mà traffic thật đang đọc là một migration expand/contract kinh điển: thêm dạng mới cạnh dạng cũ, chuyển bên đọc và bên ghi sang theo từng bước, và chỉ gỡ dạng cũ khi không còn gì dùng nó."),
        code("sql", `
-- step 0 (incident response, before anything else): the dump was taken at 2026-10-15 02:00 UTC
UPDATE auth.refresh_tokens
SET    revoked_at = now()
WHERE  created_at <= '2026-10-15 02:00:00+00' AND revoked_at IS NULL;

-- step 1 (expand): runs before the first release 42 instance starts
ALTER TABLE auth.refresh_tokens
    ADD COLUMN token_hash text UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    ALTER COLUMN token DROP NOT NULL;`, "migrations/2026_10_26_001_refresh_token_hash.sql"),
        p("Bước 2 chính là release 42, và nó tuân theo bốn quy tắc:"),
        bullets([
            "**Chỉ ghi dạng mới.** `login` và mọi lần rotation insert `token = NULL, token_hash = sha256(token)`.",
            "**Đọc dạng mới trước, dạng cũ sau.** Tra cứu token bằng hash của nó. Chỉ khi không tìm thấy gì mới tra cứu trong cột legacy - đây là đường dành cho các hàng do release 41 ghi trong lúc rollout và do bất kỳ ai đăng nhập giữa lúc dump và lúc deploy.",
            "**Chuyển đổi một hàng legacy ngay lúc nó được đưa ra.** Trước khi kiểm tra nó đã bị thu hồi, đã dùng hay đã hết hạn, hãy ghi `token_hash = sha256(token), token = NULL` trên hàng đó. Giá trị plain text rời khỏi bảng ngay lần chạm đầu tiên, dù câu trả lời cho request là gì.",
            "**Sau đó áp dụng các phép kiểm tra bình thường và rotate.** Một token legacy hợp lệ được chấp nhận một lần và được thay bằng một token đã hash trong cùng family; đưa nó ra lần nữa sẽ tìm thấy hàng đã chuyển đổi bằng hash của nó, đã ở trạng thái đã dùng.",
        ]),
        p("Hình dạng của đường đọc, không kèm những chi tiết mà bài tập yêu cầu bạn làm đúng:"),
        code("typescript", `
async refresh(presented: unknown): Promise<RefreshResult> {
    // 1. format check, then hash = sha256(presented)
    // 2. row = findByHash(hash)                      - compare the digests with timingSafeEqual
    // 3. no row: legacy = findByPlainToken(presented)
    //      found: update legacy row -> token_hash = hash, token = NULL   (before any other check)
    // 4. revoked? used? expired?
    // 5. insert the next token of the family (hash only), mark the presented row used + replaced_by
}`),
        p("Bước 3 và 4 diễn ra sau khi instance release 41 cuối cùng đã biến mất:"),
        code("sql", `
-- step 3 (migrate): rows nobody presented during the window; run in batches of 5,000
UPDATE auth.refresh_tokens
SET    token_hash = encode(sha256(convert_to(token, 'UTF8')), 'hex'),
       token      = NULL
WHERE  id IN (SELECT id FROM auth.refresh_tokens WHERE token IS NOT NULL LIMIT 5000);

-- step 4 (contract): release 43 removes the legacy read path, then
ALTER TABLE auth.refresh_tokens
    DROP COLUMN token,
    ALTER COLUMN token_hash SET NOT NULL;`, "migrations/2026_10_27_001_refresh_token_contract.sql"),
        callout("warning", "NULL trong bảng không có nghĩa là đã biến mất khỏi đĩa",
            "Sau UPDATE ... SET token = NULL, PostgreSQL giữ phiên bản hàng cũ cho tới khi VACUUM thu hồi nó, và WAL archive cùng các bản backup cũ hơn vẫn chứa giá trị đó. Đó là lý do bước 0 thu hồi các hàng thay vì tin vào việc xóa: một token plain text đã bị thu hồi hoặc đã dùng thì vô hại dù một bản sao của nó còn sống ở đâu. Hãy kiểm tra cả chính sách lưu giữ backup - bucket bị rò rỉ giữ 90 ngày các bản dump."),

        h2("5. Vì sao thứ tự của đường legacy quan trọng"),
        p("Mỗi quy tắc trong đường đọc đóng một kẽ hở cụ thể. Hãy đi qua những gì hỏng khi thiếu một quy tắc:"),
        bullets([
            "**Chỉ lookup theo hash, không đọc legacy:** mọi người học đã đăng nhập trên một instance release 41 trong lúc rollout nhận `invalid_grant` ở lần refresh tiếp theo. Trên CodeDev, đó là mọi lần đăng nhập do một instance cũ xử lý trong một khoảng 25 phút.",
            "**Đọc legacy, nhưng hàng vẫn giữ token plain text:** lần refresh rotate đúng và giá trị cũ được đánh dấu đã dùng, nên nó không refresh được nữa. Nó vẫn quan trọng: bản backup tiếp theo giữ nó, và bài 3.1 khiến một token bị dùng lại thu hồi cả family, nên bất kỳ ai có bản backup đó đều có thể đăng xuất người học tùy ý.",
            "**Chỉ chuyển đổi khi thành công:** một hàng legacy đã hết hạn hoặc bị thu hồi thì bị từ chối và giữ token plain text của nó cho tới lúc backfill. Không ai dùng được nó, nhưng nó đúng là loại hàng mà lẽ ra không còn cần tới backfill, và phép kiểm tra sau migration bên dưới sẽ không về 0.",
            "**Chuyển đổi sau các phép kiểm tra thay vì trước:** code đúng với các token hợp lệ, và mọi lệnh `return` sớm âm thầm bỏ qua việc chuyển đổi. Hãy đặt lệnh update lên đầu, ngay sau khi tìm thấy hàng.",
        ]),

        h2("6. Cách kiểm chứng bản sửa và migration"),
        numbered([
            "**Dump kho lưu trữ sau mỗi thao tác trong các bài kiểm thử.** Sau `login`, cột `token` của hàng mới là NULL và `token_hash` là digest của token được trả về. Sau `refresh`, hàng cũ có `used_at` và `replaced_by`, và có một hàng mới trong cùng family. Sau khi đưa ra một token legacy, hàng đó không còn giá trị plain text nào nữa - dù lần refresh có thành công hay không.",
            "**Theo dõi migration hội tụ.** Chạy truy vấn này vài phút một lần trong lúc rollout và sau backfill:",
        ]),
        code("sql", `
SELECT count(*) FILTER (WHERE token IS NOT NULL)                         AS plain,
       count(*) FILTER (WHERE token_hash IS NOT NULL)                    AS hashed,
       count(*) FILTER (WHERE token IS NOT NULL AND created_at > now() - interval '10 minutes') AS plain_new
FROM auth.refresh_tokens;`, "migration progress"),
        p("`plain_new` phải giảm về 0 khi instance release 41 cuối cùng dừng - nếu không, một instance cũ vẫn đang phục vụ. `plain` phải về 0 sau backfill, trước khi bước contract chạy."),
        bullets([
            "**Replay một token từ bản backup cũ.** Nó phải bị từ chối (`revoked` sau bước 0, hoặc `used` khi đã được rotate).",
            "**Kiểm tra rotation trong log.** Sau lần deploy, không id `rt=` nào được xuất hiện trong hơn một lần refresh thành công: một token, một lần dùng.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chỉ đổi `!==` thành `timingSafeEqual`.** Nó đóng một side channel và không thay đổi gì về cách lưu trữ hay thời gian sống. Cách nhận ra: bảng vẫn có một cột `token` khác NULL sau bản sửa.",
            "**`timingSafeEqual(Buffer.from(a), Buffer.from(b))` trên các chuỗi thô.** Nó throw `RangeError: Input buffers must have the same byte length` khi client gửi một giá trị dài hơn. Cách nhận ra: các response 500 trên `/auth/refresh` với dữ liệu rác. Hãy so sánh hai digest SHA-256 (luôn 32 byte), hoặc kiểm tra độ dài trước.",
            "**Rotate mà không đánh dấu hàng cũ.** Một token mới được cấp, nhưng hàng được đưa ra không bao giờ được cập nhật, nên cả hai token đều dùng được và family bị rẽ nhánh. Cách nhận ra: một family có hai hàng không có cả `used_at` lẫn `revoked_at`.",
            "**Một migration kiểu big-bang.** Hash cột trong cùng lần deploy thay đổi code để lại một khoảng thời gian các instance cũ đọc một cột không còn chứa thứ chúng mong đợi. Cách nhận ra: một file migration vừa thêm `token_hash`, vừa điền nó, vừa drop `token`.",
            "**Quên các bản backup.** Bản sửa hash bảng đang chạy và bản dump bị rò rỉ vẫn dùng được. Cách nhận ra: không có bước thu hồi nào trong dòng thời gian của sự cố.",
        ]),

        h2("8. Bài tập: sửa token service"),
        p("Code khởi đầu là token service của release 41 với một kho lưu trữ trong bộ nhớ có cả hai cột. Hãy sửa `login` và `refresh` để chỉ hash được ghi, token được so sánh trong thời gian hằng định và được rotate ở mỗi lần refresh, và các hàng plain text legacy được chấp nhận một lần và được chuyển đổi ngay lúc chúng được đưa ra. Các bài kiểm thử seed các hàng legacy, chạy các lần đăng nhập và refresh, và in ra toàn bộ kho lưu trữ sau mỗi thao tác."),
        challenge("chal_coding_nas_222"),

        h2("9. Tóm tắt"),
        bullets([
            "Tách riêng các khiếm khuyết: lưu plain text làm rò rỉ qua mọi bản sao của dữ liệu, không rotate khiến mỗi bản sao bị rò rỉ có hiệu lực hàng tháng, và `!==` là một side channel về thời gian. Sửa một cái không sửa được những cái còn lại.",
            "Sự cố trước, migration sau: thu hồi những gì đã rò rỉ, rồi expand (thêm `token_hash`), migrate (ghi hash, đọc cả hai, chuyển đổi một hàng legacy ngay lần chạm đầu tiên, backfill), và contract (drop cột).",
            "Kiểm chứng bằng dữ liệu, không phải bằng review code: dump kho lưu trữ sau mỗi thao tác trong các bài kiểm thử, theo dõi `plain` và `plain_new` về 0 trong lúc rollout, và replay một token từ bản backup cũ.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9700, Best Current Practice for OAuth 2.0 Security, mục 4.14.2 (refresh token rotation) - datatracker.ietf.org/doc/html/rfc9700",
            "OWASP Session Management Cheat Sheet (xử lý và ghi log session ID) - cheatsheetseries.owasp.org",
            "Tài liệu PostgreSQL: ALTER TABLE, sha256() và encode(), routine vacuuming",
            "Tài liệu Node.js: crypto.timingSafeEqual (throw khi độ dài khác nhau)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết runbook cho migration này như cách team của bạn sẽ chạy nó: SQL chính xác của các bước 0 tới 4, ai chạy từng bước, truy vấn phải trả về 0 trước khi bước tiếp theo bắt đầu, và cách rollback bước 2 nếu release 42 chạy sai (gợi ý: release 41 không đọc được những hàng chỉ có token_hash - điều đó có nghĩa gì với một lần rollback sau một giờ?)."),
    ],
});
