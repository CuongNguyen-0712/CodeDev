// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Refresh đồng thời & token replay: hai request, một token",
    description:
        "Điện thoại của một người học thức dậy, gửi hai request POST /auth/refresh với cùng một token cách nhau 40 ms, nhận hai response 200, và 15 phút sau bị gắn cờ là replay rồi bị đăng xuất trên mọi thiết bị. Bạn sẽ đi qua sự cố như một kỹ sư trực: đọc log API, code refresh, statement log của PostgreSQL và các hàng của family, tìm ra race giữa thao tác đọc và thao tác ghi, loại trừ khả năng token bị đánh cắp và lệch đồng hồ, sửa nó bằng một lệnh UPDATE compare-and-swap cộng với câu trả lời grace hoặc retry cho bên thua, và chứng minh bằng một bài kiểm thử ép ra đúng thứ tự đan xen đó.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev",
        problem:
            "Thứ Năm, 09:31. Kênh bảo mật hiện một cảnh báo refresh_token_reuse cho người học u_8812, và chính sách đã đăng xuất họ trên điện thoại, laptop và máy tính bảng. Mười phút sau người học viết cho bộ phận hỗ trợ: \"Tôi chỉ mở app trên điện thoại mà bị đăng xuất khỏi mọi thứ.\" Một ticket thứ hai với cùng câu chuyện tới trước khi bạn đọc xong ticket đầu. Refresh token rotation (bài 2.3) và phát hiện replay (bài 3.1) đã được đưa lên production tuần trước; API chạy trên hai instance, api-1 và api-2, sau một load balancer.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là tình huống của khóa học. Cơ chế phát hiện replay đã hoạt động đúng như thiết kế: một refresh token đã dùng quay lại, family bị thu hồi và chính sách đăng xuất người học ở mọi nơi. Câu hỏi là vì sao một người học không làm gì bất thường lại đưa ra một token đã dùng. Trước khi ai đó chặn một địa chỉ IP hay rollback cơ chế phát hiện replay, hãy thu thập bằng chứng và để nó nói cho bạn biết."),
        p("Một lần rollback sẽ che vấn đề đi chứ không sửa nó. Tắt phát hiện replay sẽ đưa kiểu đánh cắp âm thầm ở bài 3.1 trở lại, và bug bạn sắp tìm ra vẫn nằm đó, chỉ là vô hình."),

        h2("2. Bộ bằng chứng"),
        p("Bốn bằng chứng được thu thập trong hai mươi phút đầu. Bài trắc nghiệm bên dưới gọi chúng bằng chữ cái."),
        h3("A. Log API"),
        code("text", `
09:14:03.118 client  app resumed: GET /me -> 401, GET /progress -> 401, each calls refreshSession()
09:14:03.120 api-1   POST /auth/refresh req=7f1a device=phone-8812 token_id=r_901 -> 200 issued=r_902 (212 ms)
09:14:03.160 api-2   POST /auth/refresh req=7f1b device=phone-8812 token_id=r_901 -> 200 issued=r_903 (131 ms)
09:29:05.004 api-2   POST /auth/refresh req=81c0 device=phone-8812 token_id=r_902 -> 401 replay_detected family=f_77
09:29:05.010 api-2   security_event refresh_token_reuse user=u_8812 family=f_77 token=r_902 device=phone-8812
09:29:05.012 api-2   policy sign_out_all user=u_8812 reason=refresh_token_reuse families_revoked=3`, "api.codedev.test, user u_8812; durations are until the response was sent"),
        h3("B. Code refresh đang chạy trên production"),
        code("typescript", `
async refresh(token: string, deviceId: string): Promise<RefreshResult> {
  const row = await this.tokens.findByHash(sha256(token));    // SELECT * FROM refresh_tokens WHERE token_hash = $1
  if (!row || row.revokedAt) throw new UnauthorizedException();
  if (this.clock.now() >= row.expiresAt) throw new UnauthorizedException();
  if (row.usedAt) return this.handleReuse(row, deviceId);      // replay detection (lesson 3.1)

  await this.tokens.retireLiveTokens(row.familyId);           // UPDATE ... SET used_at = now() WHERE family_id = $1 AND used_at IS NULL AND revoked_at IS NULL
  const next = await this.tokens.issue(row);                  // INSERT INTO refresh_tokens ...
  await this.tokens.recordSuccessor(row.id, next);            // UPDATE ... SET replaced_by = $2 WHERE id = $1
  return { status: "rotated", token: next.token };
}`, "auth/auth.service.ts"),
        h3("C. Statement log của PostgreSQL"),
        code("text", `
09:14:03.121 [7f1a] SELECT * FROM refresh_tokens WHERE token_hash = $1                 -> r_901, used_at NULL
09:14:03.162 [7f1b] SELECT * FROM refresh_tokens WHERE token_hash = $1                 -> r_901, used_at NULL
09:14:03.178 [7f1a] UPDATE refresh_tokens SET used_at = now()
                    WHERE family_id = 'f_77' AND used_at IS NULL AND revoked_at IS NULL -> UPDATE 1
09:14:03.183 [7f1a] INSERT INTO refresh_tokens (id, family_id, ...) VALUES ('r_902', 'f_77', ...)
09:14:03.186 [7f1a] UPDATE refresh_tokens SET replaced_by = 'r_902' WHERE id = 'r_901'
09:14:03.205 [7f1b] UPDATE refresh_tokens SET used_at = now()
                    WHERE family_id = 'f_77' AND used_at IS NULL AND revoked_at IS NULL -> UPDATE 1
09:14:03.209 [7f1b] INSERT INTO refresh_tokens (id, family_id, ...) VALUES ('r_903', 'f_77', ...)
09:14:03.212 [7f1b] UPDATE refresh_tokens SET replaced_by = 'r_903' WHERE id = 'r_901'`, "PostgreSQL statement log, request id (application_name) in brackets"),
        h3("D. Family sau sự cố"),
        code("sql", `
SELECT id, device_id, used_at, revoked_at, replaced_by
FROM refresh_tokens WHERE family_id = 'f_77' ORDER BY created_at;

 id    | device_id  | used_at      | revoked_at   | replaced_by
 r_901 | phone-8812 | 09:14:03.178 | 09:29:05.004 | r_903
 r_902 | phone-8812 | 09:14:03.205 | 09:29:05.004 |
 r_903 | phone-8812 |              | 09:29:05.004 |`, "psql"),

        h2("3. Đọc bằng chứng"),
        p("Với mỗi bằng chứng, hãy viết một dòng về điều nó **cho thấy**, trước khi bạn quyết định nó có nghĩa gì:"),
        bullets([
            "**A**: một thiết bị, một token, hai request refresh cách nhau 40 ms trên hai instance khác nhau, cả hai đều 200, mỗi cái kèm một token mới khác nhau. Mười lăm phút sau cùng thiết bị đó đưa ra `r_902` và bị gắn cờ. Hãy để ý thời lượng: 7f1a mất 212 ms và 7f1b mất 131 ms, nên response của 7f1b được gửi trước dù 7f1a bắt đầu trước.",
            "**B**: code đọc hàng, kiểm tra `usedAt` trong TypeScript, rồi mới ghi. Có ba await, tức ba round trip mạng tới database, giữa phép kiểm tra và lúc rotation kết thúc.",
            "**C**: thứ tự các câu lệnh đúng như database đã thực thi, theo đồng hồ của chính database. Cả hai SELECT đến trước UPDATE đầu tiên. Hai UPDATE giống hệt nhau, và mỗi cái báo một hàng bị thay đổi.",
            "**D**: `r_902` có `used_at` là 09:14:03.205, nhưng không request nào trong A đưa ra `r_902` vào lúc đó. `r_901` trỏ tới `r_903`, không phải `r_902`.",
        ]),
        p("Câu hỏi tiếp theo là chiếc điện thoại. Cả hai response đều mang một `Set-Cookie` cho refresh token. Điện thoại giữ cái nó xử lý sau cùng, và response chậm hơn, 7f1a với `r_902`, tới sau cùng."),

        h2("4. Giả thuyết: một phép kiểm tra và một thao tác ghi không phải là một bước"),
        p("Xếp C theo thứ tự và lần theo cả hai request:"),
        numbered([
            "7f1a đọc `r_901`: chưa dùng. 7f1b đọc `r_901`: chưa dùng. Cả hai qua được `if (row.usedAt)`, vì cả hai kiểm tra một bản sao được lấy trước khi có ai ghi.",
            "7f1a đánh dấu token còn sống của family (`r_901`) là đã dùng, insert `r_902` và liên kết nó.",
            "7f1b chạy cùng lệnh UPDATE \"đánh dấu token còn sống là đã dùng\" đó. Token còn sống của family lúc này là `r_902`, nên đó là hàng nó đánh dấu đã dùng. Nó insert `r_903` và ghi đè liên kết trên `r_901`.",
            "Cả hai trả lời 200. Điện thoại giữ `r_902`, thứ database đã coi là đã dùng.",
            "Mười lăm phút sau điện thoại refresh với `r_902`. Một token đã dùng nằm ngoài mọi khoảng ân hạn (grace window): cơ chế phát hiện replay kích hoạt.",
        ]),
        p("Đây là một **check-then-act race**: một quyết định dựa trên dữ liệu đọc từ trước, theo sau là một thao tác ghi không kiểm tra lại dữ liệu đó. Mệnh đề WHERE trên cả family đã biến nó thành một báo động giả, nhưng đó không phải nguyên nhân gốc. Ngay cả với WHERE trên `id`, cả hai request vẫn sẽ qua được phép kiểm tra và cả hai đều cấp một token kế nhiệm: hai token còn sống trong một family. Một bản sao bị đánh cắp của `r_901` chạy đua với chiếc điện thoại thật sẽ có nhánh còn sống của riêng nó, và cơ chế phát hiện replay sẽ không bao giờ thấy một lần dùng lại. Một race trong rotation âm thầm vô hiệu hóa cơ chế phát hiện bạn đã dựng ở bài 3.1."),
        h3("Loại trừ những giả thuyết sai nhưng hấp dẫn"),
        bullets([
            "**\"Ai đó đã đánh cắp token.\"** Mọi request trong A đều đến từ `phone-8812`, và không ai đưa ra `r_902` trước 09:29. `used_at` trên `r_902` là timestamp của lệnh UPDATE của 7f1b trong C. Báo động là bằng chứng cần kiểm tra, không phải một phán quyết.",
            "**\"Lệch đồng hồ giữa api-1 và api-2.\"** C được đóng dấu thời gian bằng đồng hồ của database server, nên đồng hồ của hai instance không thể đảo thứ tự của nó, và nó cho thấy 7f1b đọc trước khi 7f1a ghi. 40 ms nghe có vẻ dài, nhưng 7f1a mất 57 ms giữa thao tác đọc và thao tác ghi đầu tiên của nó. Hai request chỉ cần chồng lấn lên khoảng hở đó.",
            "**\"App không nên gửi hai lần refresh.\"** Đúng, và mục 7 sửa cả client. Như vậy vẫn chưa đủ: một người học có hai tab, một lần thử lại sau timeout hay một phiên bản app cũ sẽ lại gửi hai lần, và một kẻ tấn công sẽ gửi bao nhiêu tùy thích. Server phải đúng với mọi thứ tự đan xen.",
        ]),

        h2("5. Chọn bản sửa"),
        p("Trước hết hãy viết các yêu cầu ra từ bằng chứng:"),
        bullets([
            "Đúng một request rotate một token, dù các câu lệnh của những request đồng thời đan xen thế nào, trên bất kỳ số instance API nào.",
            "Một request thua cuộc đua, đến từ cùng thiết bị, bên trong khoảng ân hạn, nhận token kế nhiệm của bên thắng: điện thoại cuối cùng có một token còn sống, dù response nào tới sau cùng.",
            "Nếu bên thắng chưa ghi lại token kế nhiệm của nó, bên thua trả lời \"retry\" (409) thay vì bịa ra một token hay phát báo động.",
            "Một bên thua đến từ thiết bị khác, hoặc sau khoảng ân hạn, vẫn là một replay, và không token kế nhiệm nào được cấp vào một family đã bị thu hồi.",
        ]),
        p("Sau đó thử từng ứng viên với danh sách này:"),
        bullets([
            "**Một mutex trong process Node.js.** A cho thấy 7f1a ở api-1 và 7f1b ở api-2. Một lock trong bộ nhớ bảo vệ một process; race lại nằm giữa hai process.",
            "**`WHERE id = $1` thay cho `family_id`.** Loại bỏ báo động giả này và giữ nguyên chuyện cả hai cùng thành công: family rẽ nhánh.",
            "**`SELECT ... FOR UPDATE` bên trong một transaction.** Hoạt động: request thứ hai chờ request thứ nhất commit, rồi đọc `used_at` và đi theo đường dùng lại. Nó giữ một row lock suốt cả lần rotation, và mọi đường code đều phải nhớ lock.",
            "**Isolation `SERIALIZABLE`.** Hoạt động nếu mọi bên gọi đều thử lại khi gặp serialization failure (SQLSTATE 40001). Một công cụ nặng hơn cho một quyết định trên một hàng.",
            "**Một lệnh UPDATE compare-and-swap.** Biến chính thao tác ghi thành phép kiểm tra, và hành động theo kết quả của nó:",
        ]),
        code("sql", `
BEGIN;
-- the compare-and-swap: one row back means this request won
UPDATE refresh_tokens
SET used_at = now()
WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL
RETURNING id;
-- 0 rows: ROLLBACK, read the row again and handle it as a reuse (grace, retry or replay)
INSERT INTO refresh_tokens (id, family_id, user_id, device_id, token_hash, created_at, expires_at)
VALUES ($2, $3, $4, $5, $6, now(), now() + interval '14 days');
UPDATE refresh_tokens SET replaced_by = $2 WHERE id = $1;
COMMIT;`, "rotate.sql"),
        p("Trong PostgreSQL, lệnh UPDATE thứ hai trên cùng một hàng chờ transaction thứ nhất kết thúc rồi kiểm tra lại mệnh đề WHERE của nó với hàng đã commit, nên `used_at IS NULL` là sai và nó không trả về hàng nào. Không có khoảng nào mà cả hai cùng thấy `NULL`. Sau đó bên thua đọc lại hàng: nếu bên thắng chạy trong một transaction, nó thấy `replaced_by` đã được đặt và trả lời bằng token kế nhiệm đã lưu (bài 3.1). Nếu rotation chạy thành các câu lệnh riêng lẻ không có transaction, bên thua có thể tới vào giữa lệnh UPDATE và lúc liên kết, và đó là trường hợp `retry`: API trả lời `409 refresh_in_progress` và client thử lại sau 100 ms, lúc đó token kế nhiệm đã có."),
        callout("info", "Thêm một race nữa: thu hồi trong lúc rotation",
            "Một replay từ thiết bị khác có thể thu hồi family trong khi một lần rotation đang ở giữa UPDATE và INSERT của nó. Lệnh thu hồi UPDATE ... WHERE family_id = $1 không thấy một hàng được insert sau khi nó bắt đầu, nên token kế nhiệm mới sẽ vẫn còn sống trong một family đã bị thu hồi. Hãy để cả hai thao tác lấy cùng một lock trước, ví dụ SELECT 1 FROM refresh_token_families WHERE id = $1 FOR UPDATE, để chúng chạy lần lượt. Kho lưu trữ của bài tập mô phỏng kết quả đó: issue trả về null cho một family đã bị thu hồi, và bên thắng trả lời \"revoked\"."),

        challenge("chal_quiz_nas_321"),

        h2("6. Thử thách: một scheduler phát lại thứ tự đan xen"),
        p("Race khó kiểm thử vì chúng phụ thuộc vào thời điểm. Thử thách này loại bỏ yếu tố thời điểm. File chứa bảng `refresh_tokens` trong bộ nhớ từ bài 3.1, nơi mỗi method là một câu lệnh SQL nguyên tử, và một wrapper `Db` mà mỗi request dùng. Những điều quan trọng:"),
        bullets([
            "**Mọi câu lệnh đều bất đồng bộ**, như một truy vấn qua mạng, nên các request khác có thể chạy giữa hai câu lệnh bất kỳ của bạn.",
            "**Scheduler quyết định thứ tự.** Một bước kiểm thử liệt kê các request và một lịch chạy như `[[\"A\", \"findByHash\"], [\"B\", \"findByHash\"], [\"A\", \"end\"], [\"B\", \"end\"]]`: chạy request A cho tới khi nó hoàn tất `findByHash` tiếp theo, tạm dừng nó, chạy B tới `findByHash` của nó, rồi để A và B chạy xong. Đó chính là bằng chứng C dưới dạng một bài kiểm thử. Cùng một lịch chạy cho cùng một kết quả ở mọi lần chạy.",
            "**`markUsed` là compare-and-swap** ở mục 5. `retireLiveTokens` là câu lệnh trong bằng chứng B.",
            "**Output** có một dòng cho mỗi request rồi tới mọi hàng của bảng, nên một family bị rẽ nhánh hay một hàng bị đánh dấu đã dùng sai đều hiện ra, không chỉ các status.",
        ]),
        p("Chạy code khởi đầu trước và so sánh output của nó cho bài kiểm thử công khai đầu tiên với bằng chứng A và D: hai kết quả rotated, rồi một replay. Sau đó hãy sửa nó."),
        challenge("chal_coding_nas_322"),

        h2("7. Cách kiểm chứng bản sửa"),
        p("\"Nó chạy được khi tôi bấm refresh hai lần\" không phải là kiểm chứng: code trên production cũng chạy được mỗi khi hai request tình cờ không chồng lấn. Hãy kiểm chứng từng yêu cầu bằng thứ gì đó ép ra hoặc đếm được nó:"),
        bullets([
            "**Một bài kiểm thử đan xen tất định.** Tạm dừng request A ngay sau SELECT của nó, chạy SELECT của B, rồi cho cả hai chạy xong. Trên code đang chạy production: hai kết quả rotated với token khác nhau. Sau bản sửa: một rotated, một grace với cùng token. Thêm lịch chạy mà B chạy giữa UPDATE của A và lúc liên kết (`retry`) và lịch chạy mà B đến từ thiết bị khác (replay).",
            "**Một truy vấn bất biến trên database.** Một family không bao giờ được có hai token còn sống. Chạy nó trên staging sau một bài kiểm thử tải và làm phép kiểm tra hằng ngày trên production; câu trả lời phải là không có hàng nào:",
        ]),
        code("sql", `
SELECT family_id, count(*) AS live_tokens
FROM refresh_tokens
WHERE used_at IS NULL AND revoked_at IS NULL
GROUP BY family_id
HAVING count(*) > 1;`, "invariant.sql"),
        bullets([
            "**Một bài kiểm thử tải có request trùng lặp.** Gửi song song từng cặp refresh với cùng cookie vào staging có hai instance API (ví dụ bằng autocannon hoặc k6). Đếm các câu trả lời: với mỗi cặp, đúng một rotation và một grace hoặc retry, và không có event `refresh_token_reuse` nào.",
            "**Production sau lần deploy.** Số event `refresh_token_reuse` mỗi ngày giảm về lại vài cái có thật, số `409 refresh_in_progress` nhỏ và ổn định, và truy vấn bất biến vẫn rỗng.",
        ]),
        p("Sau đó sửa cả client, để server hiếm khi phải xử lý: mỗi app một lần refresh tại một thời điểm, dùng chung cho mọi request cần nó."),
        code("typescript", `
// app/auth/session.ts - single-flight refresh: concurrent callers share one request
let inFlight: Promise<string> | null = null;

export function refreshSession(): Promise<string> {
  inFlight ??= postRefresh().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function postRefresh(): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch("https://api.codedev.test/auth/refresh", { method: "POST", credentials: "include" });
    if (res.status === 409) {                               // another request is rotating: try again shortly
      await new Promise((r) => setTimeout(r, 100));
      continue;
    }
    if (!res.ok) throw new SessionExpiredError();
    return (await res.json()).accessToken;
  }
  throw new SessionExpiredError();
}`, "session.ts"),

        h2("8. Lỗi thường gặp trong một sự cố concurrency"),
        bullets([
            "**Tin vào nhãn của báo động.** Một cảnh báo replay trong lúc có race trông giống một vụ đánh cắp. Cách nhận ra: xếp log API và statement log cạnh nhau theo request id trước khi ai đó chặn một IP hay rollback cơ chế phát hiện.",
            "**Sửa hàng triệu chứng.** Đổi WHERE trên cả family thành `id` làm lần đăng xuất này biến mất và giữ nguyên chuyện cả hai cùng thành công. Cách nhận ra: truy vấn bất biến tìm thấy những family có hai token còn sống.",
            "**Kiểm tra trong code, ghi trong SQL.** Bất kỳ `if (row.x)` nào theo sau là một lệnh `UPDATE` không lặp lại điều kiện đều là một race. Cách nhận ra: lệnh UPDATE không có `AND used_at IS NULL` và code bỏ qua số hàng.",
            "**Một lock chỉ sống trong một process.** Một mutex, một `Map` các token đang bay (in flight) hay một hàng đợi Node.js chẳng làm được gì giữa api-1 và api-2. Cách nhận ra: lock là một object JavaScript, không phải một hàng database hay một key Redis.",
            "**Kiểm thử race bằng thời điểm thật.** Hai lời gọi `fetch` trong `Promise.all` chồng lấn ở vài lần chạy và không chồng lấn ở những lần khác, nên bài kiểm thử chập chờn. Cách nhận ra: một bài kiểm thử concurrency lúc đạt lúc không dù code không đổi; hãy thay nó bằng một thứ tự đan xen có lịch chạy.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Hai lần refresh với một token là traffic bình thường. Một thao tác đọc, một phép kiểm tra trong code và một thao tác ghi về sau để cả hai cùng thành công: family rẽ nhánh, một bản sao bị đánh cắp có nhánh còn sống của riêng nó, và một lệnh UPDATE kém may mắn biến thành một báo động replay giả.",
            "Biến thao tác ghi thành phép kiểm tra: UPDATE ... WHERE id = $1 AND used_at IS NULL RETURNING. Đúng một request thắng; một bên thua từ cùng thiết bị bên trong khoảng ân hạn nhận token kế nhiệm của bên thắng hoặc một retry gọn gàng, và mọi thứ khác vẫn là replay.",
            "Chứng minh bằng cách ép ra thứ tự đan xen trong một bài kiểm thử và bằng một bất biến trên dữ liệu: nhiều nhất một token còn sống cho mỗi family.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu PostgreSQL: Transaction Isolation, Read Committed (cách một lệnh UPDATE bị chặn kiểm tra lại mệnh đề WHERE của nó) và Explicit Locking (FOR UPDATE)",
            "Tài liệu PostgreSQL: UPDATE ... RETURNING",
            "RFC 9700, Best Current Practice for OAuth 2.0 Security: refresh token rotation - datatracker.ietf.org/doc/html/rfc9700",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): vẽ sequence diagram",
            "Vẽ sự cố thành một sequence diagram với năm lifeline: điện thoại, api-1, api-2, PostgreSQL và kho cookie của điện thoại. Đặt mọi câu lệnh từ bằng chứng C lên đó kèm thời gian của nó, đánh dấu khoảng hở từ đọc tới ghi của request 7f1a, và chỉ ra điện thoại giữ Set-Cookie nào. Sau đó vẽ cùng hai request đó sau bản sửa, mỗi lịch chạy trong bài tập một lần (grace, retry, thiết bị khác), và đánh dấu trên mỗi sơ đồ câu lệnh duy nhất quyết định ai thắng."),
    ],
});
