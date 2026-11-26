// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách đăng xuất một thiết bị hoặc mọi thiết bị",
    description:
        "Laptop của một người học bị trộm. Cô ấy đổi mật khẩu và bấm \"Đăng xuất khỏi mọi thiết bị\", và chiếc laptop vẫn tải được các khóa học của cô thêm 14 phút nữa. Bạn sẽ học việc thu hồi một session thực sự chặn được gì, vì sao một lần đổi mật khẩu phải thu hồi mọi refresh token family, cách liệt kê các session của một người dùng kèm thiết bị và lần dùng cuối, và cách khiến access token của một session đã bị thu hồi thất bại trước khi chúng hết hạn bằng một session version và một deny list có kích thước bạn giới hạn được.",

    scenario: {
        role: "Lập trình viên backend của auth service CodeDev",
        problem:
            "Ticket hỗ trợ #4471: laptop của một người học bị trộm ở một quán cà phê lúc 13:50 trong khi cô ấy đang đăng nhập vào https://app.codedev.test. Lúc 14:01 cô đổi mật khẩu từ điện thoại, và lúc 14:02 cô bấm \"Đăng xuất khỏi mọi thiết bị\" trong Cài đặt. Log API của https://api.codedev.test cho thấy các request từ session của laptop sau cả hai hành động: một lần refresh token lúc 14:01:30, rồi tiến độ khóa học và các lượt tải chứng chỉ lúc 14:06 và 14:12, tất cả đều được trả lời 200. Laptop chỉ nhận 401 lúc 14:16. Cô ấy hỏi một câu chính đáng: \"Vậy cái nút đó làm gì?\"",
    },

    content: [
        h2("1. Sự cố: \"Đăng xuất khỏi mọi thiết bị\" mất 14 phút"),
        p("Tính năng Sessions được dựng trong một sprint. Ở đây có hai handler quan trọng. Lần đổi mật khẩu chỉ thay hash; nút đăng xuất tất cả thì thu hồi các refresh token:"),
        code("typescript", `
// auth/password.service.ts - as shipped
async changePassword(userId: string, newPassword: string) {
  const hash = await argon2.hash(newPassword);
  await this.db.query("UPDATE users SET password_hash = $1 WHERE id = $2", [hash, userId]);
}

// auth/sessions.service.ts - as shipped
async revokeAll(userId: string) {
  await this.db.query(
    "UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
    [userId],
  );
}`, "as shipped"),
        p("Cả hai trông hợp lý khi review. Đặt chúng cạnh log của session trên laptop (`fam_812`) và bạn thấy hai lỗ hổng riêng biệt:"),
        code("text", `
13:58:31 POST /auth/refresh          200  sid=fam_812 device=laptop   (before the theft)
14:01:02 POST /me/password           204  sid=fam_907 device=phone
14:01:30 POST /auth/refresh          200  sid=fam_812 device=laptop   <- password change revoked nothing
14:02:15 POST /sessions/revoke-all   204  sid=fam_907                 (3 rows revoked)
14:06:40 GET  /courses/42/progress   200  sid=fam_812 iat=14:01:30 exp=14:16:30
14:12:10 GET  /me/certificates       200  sid=fam_812 iat=14:01:30 exp=14:16:30
14:16:40 GET  /me/certificates       401  token_expired
14:16:41 POST /auth/refresh          401  refresh_token_revoked`, "api.codedev.test access log, user u_5521"),
        bullets([
            "**Lỗ hổng 1, lần đổi mật khẩu.** Đổi mật khẩu không đụng tới `refresh_tokens`, nên refresh token của tên trộm vẫn tiếp tục hoạt động. Một lần đổi mật khẩu là lúc người dùng nói với bạn \"có thể người khác đang có thông tin xác thực của tôi\"; mọi session hiện có đều phải kết thúc.",
            "**Lỗ hổng 2, access token.** Đăng xuất tất cả đã thu hồi các hàng lúc 14:02:15, việc này chặn lần refresh tiếp theo. Nhưng laptop đã giữ một access token được cấp lúc 14:01:30, hợp lệ tới 14:16:30, và guard chỉ kiểm tra chữ ký và `exp`. Trong 14 phút server không có cách nào để nói không.",
        ]),

        h2("2. Đọc bằng chứng"),
        p("Bắt đầu với bảng. Mỗi lần đăng nhập trên một thiết bị bắt đầu một **family**; mỗi lần rotation thêm một hàng vào đó (bài 2.3). Nhóm theo family cho thấy các session của người dùng và việc thu hồi đã làm gì với chúng:"),
        code("sql", `
SELECT family_id, device_id,
       min(created_at)                                   AS signed_in_at,
       max(created_at)                                   AS last_refresh_at,
       count(*) FILTER (WHERE revoked_at IS NULL)        AS live_rows
  FROM refresh_tokens
 WHERE user_id = 'u_5521'
 GROUP BY family_id, device_id
 ORDER BY last_refresh_at DESC;

 family_id | device_id | signed_in_at | last_refresh_at | live_rows
-----------+-----------+--------------+-----------------+-----------
 fam_907   | phone     | 09:12:44     | 14:00:51        | 0
 fam_812   | laptop    | 08:03:10     | 14:01:30        | 0
 fam_655   | tablet    | (3 days ago) | (yesterday)     | 0`, "psql"),
        p("Cả ba family đều đã bị thu hồi, đúng như ý định. Giờ hãy decode access token cuối cùng của laptop (payload là JSON base64url; đừng bao giờ dán một token production vào một website, hãy decode nó ở máy local):"),
        code("bash", `
node -e 'const [, p] = process.argv[1].split("."); console.log(JSON.parse(Buffer.from(p, "base64url")))' "$TOKEN"

{ sub: 'u_5521', sid: 'fam_812', ver: 3, iat: 1793023290, exp: 1793024190 }`, "terminal"),
        p("`exp - iat` là 900 giây: 15 phút. Không gì trong token này, và không gì guard kiểm tra, thay đổi vào lúc 14:02. Toàn bộ bug nằm ở đó: việc thu hồi được ghi vào một nơi mà đường xử lý request không bao giờ đọc."),

        h2("3. Ý tưởng cốt lõi: việc thu hồi phải tới được đường xử lý request"),
        p("Người dùng mong đợi ba thao tác, và mỗi thao tác phải chặn cả hai loại token:"),
        bullets([
            "**Đăng xuất thiết bị này.** Kết thúc một family: family nằm trong claim `sid` của access token.",
            "**Đăng xuất một session trong danh sách.** Tương tự, cho một family được chọn từ trang Sessions. Handler phải kiểm tra rằng family thuộc về bên gọi; nếu không, bất kỳ người dùng đã đăng nhập nào cũng có thể kết thúc session của người khác bằng cách đoán id.",
            "**Đăng xuất khỏi mọi thiết bị**, và làm đúng việc đó sau một lần đổi mật khẩu, đặt lại mật khẩu hoặc admin khóa tài khoản: kết thúc mọi family của người dùng.",
        ]),
        p("Kết thúc phía refresh thì dễ: đặt `revoked_at` trên các hàng của family, và handler refresh vốn đã từ chối các hàng bị thu hồi. Phía access mới là phần khó, vì một access token đã ký tự nó hợp lệ cho tới `exp`. Bạn có bốn lựa chọn, từ đơn giản nhất tới nhiều việc nhất:"),
        numbered([
            "**Chấp nhận khoảng trễ.** Nếu access token sống 5 phút và không gì đằng sau chúng là nhạy cảm, \"đăng xuất trong vòng 5 phút\" có thể ổn. Hãy ghi nó lại thành một quyết định. CodeDev phục vụ các khóa học trả phí, chứng chỉ và cài đặt tài khoản, nên 15 phút truy cập của một tên trộm là không ổn.",
            "**Tra cứu session ở mọi request.** Đọc trạng thái của family từ Postgres trong guard. Đúng và đơn giản, nhưng tốn một truy vấn cho mỗi lời gọi API, đúng thứ mà token ngắn hạn được sinh ra để tránh (bài 1.1).",
            "**Một session version cho mỗi người dùng.** `users.session_version` là một bộ đếm. Access token mang giá trị tại thời điểm cấp dưới dạng `ver`. Đăng xuất tất cả tăng nó lên, và guard từ chối `ver` thấp hơn giá trị hiện tại. Một bộ đếm thu hồi mọi token của người dùng cùng lúc, không cần mục nào cho từng token.",
            "**Một deny list các family đã bị thu hồi.** Với một thiết bị, thêm family id vào một danh sách ngắn mà guard kiểm tra. Mẹo giữ cho nó nhỏ: một mục chỉ phải sống lâu bằng các access token mà nó chặn.",
        ]),
        p("CodeDev dùng 3 và 4 cùng nhau. Quy tắc gói gọn trong bốn dòng, và bạn sẽ cài đặt nó trong thử thách:"),
        code("text", `
on every request:      now >= exp                      -> 401 expired
                       ver <  session_version(sub)     -> 401 revoked   (sign out all)
                       sid in deny list                -> 401 revoked   (sign out one)
deny-list entry:       added at revocation time T, dropped at T + access token lifetime`, "the rule"),
        h3("Vì sao T + 15 phút là đủ"),
        p("Sau khi các hàng của family bị thu hồi tại thời điểm T, nó không bao giờ refresh được nữa, nên không access token mới nào được cấp cho nó. Mọi access token nó đang có đều được cấp tại hoặc trước T và hết hạn nhiều nhất 15 phút sau khi được cấp, nên tới T + 15 phút tất cả chúng đều tự trượt phép kiểm tra `exp`. Mục đó có thể bỏ đi. Điều này giới hạn deny list theo số lượt đăng xuất một thiết bị trong 15 phút gần nhất, không phải theo số người dùng hay session bạn từng có."),
        callout("warning", "Lệch đồng hồ và cache nới rộng khoảng thời gian đó",
            "Nếu guard của bạn chấp nhận token tới 30 giây sau exp để dung thứ lệch đồng hồ (bài 1.3), hãy giữ mục đó trong 15 phút cộng với 30 giây ấy. Nếu mỗi instance API cache deny list hoặc các session version và tải lại chúng 10 giây một lần, một lần thu hồi mất tới 10 giây để tới được mọi instance: độ trễ đó là một phần câu trả lời của bạn cho câu hỏi \"đăng xuất có tác dụng nhanh cỡ nào\", nên hãy đo và ghi nó thành tài liệu."),
        h3("Khi nào không nên dựng thứ này"),
        p("Nếu API của bạn là một process duy nhất với một bảng session vốn đã được đọc ở mọi request (một session phía server kinh điển, bài 1.1), bạn không cần version hay deny list: xóa hàng session chính là thu hồi. Và nếu bạn không thể giữ cho một kho lưu trữ dùng chung luôn sẵn sàng, một deny list âm thầm ngừng hoạt động còn tệ hơn một thời gian sống ngắn và trung thực của access token. Hãy chọn thiết kế đơn giản nhất mà bạn nêu được trường hợp xấu nhất của nó trong một câu."),

        challenge("chal_quiz_nas_411"),

        h2("4. Ví dụ chi tiết: module Sessions trong NestJS"),
        p("Schema cần một cột trên `users` và một index khớp với cách các session được đọc:"),
        code("sql", `
ALTER TABLE users ADD COLUMN session_version integer NOT NULL DEFAULT 0;

-- GET /sessions and sign-out-all read the user's live rows
CREATE INDEX refresh_tokens_user_live_idx
    ON refresh_tokens (user_id, family_id)
 WHERE revoked_at IS NULL;`, "migration"),
        p("Thu hồi một family kiểm tra quyền sở hữu ngay trong cùng câu lệnh, nên không có khoảng hở giữa \"nó có phải của bạn không\" và \"thu hồi nó\". Mục deny list được ghi kèm một thời hạn, nên Redis tự bỏ nó đi:"),
        code("typescript", `
// sessions/sessions.service.ts
const ACCESS_TTL_MS = 15 * 60_000;
const SKEW_MS = 30_000;

@Injectable()
export class SessionsService {
  constructor(private readonly db: Pool, private readonly redis: RedisClientType) {}

  /** Returns false when the family does not exist or is not the caller's: the controller answers 404. */
  async revokeFamily(userId: string, familyId: string): Promise<boolean> {
    const owned = await this.db.query(
      "SELECT 1 FROM refresh_tokens WHERE family_id = $1 AND user_id = $2 LIMIT 1", [familyId, userId]);
    if (owned.rowCount === 0) return false;
    const { rowCount } = await this.db.query(
      "UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND user_id = $2 AND revoked_at IS NULL",
      [familyId, userId]);
    if (rowCount > 0) {
      await this.redis.set(\`deny:\${familyId}\`, "1", { PX: ACCESS_TTL_MS + SKEW_MS });
    }
    return true;
  }

  /** Sign out of all devices. Also called by changePassword and resetPassword, in their transaction. */
  async revokeAll(client: PoolClient, userId: string): Promise<void> {
    await client.query("UPDATE users SET session_version = session_version + 1 WHERE id = $1", [userId]);
    await client.query(
      "UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [userId]);
  }

  /** After the commit: copy the new version to where the guard reads it. */
  async cacheVersion(userId: string): Promise<number> {
    const { rows } = await this.db.query("SELECT session_version FROM users WHERE id = $1", [userId]);
    await this.redis.set(\`ver:\${userId}\`, String(rows[0].session_version));
    return rows[0].session_version;
  }
}`, "sessions.service.ts"),
        p("Lần đổi mật khẩu giờ kết thúc mọi session trong cùng transaction thay hash: nếu một việc thất bại thì cả hai đều không xảy ra. (Nhiều sản phẩm sau đó đăng nhập lại thiết bị hiện tại bằng một family mới, để người dùng vừa đổi mật khẩu không bị đẩy ra; đó là một lựa chọn sản phẩm, thực hiện sau việc thu hồi, không phải thay cho nó.)"),
        code("typescript", `
// auth/password.service.ts - fixed
async changePassword(userId: string, newPassword: string) {
  const hash = await argon2.hash(newPassword);
  await this.db.transaction(async (client) => {
    await client.query("UPDATE users SET password_hash = $1 WHERE id = $2", [hash, userId]);
    await this.sessions.revokeAll(client, userId);
  });
  await this.sessions.cacheVersion(userId);
}`, "password.service.ts"),
        p("Guard làm hai phép kiểm tra rẻ sau chữ ký và `exp`. Đọc `session_version` từ Postgres ở mọi request sẽ đưa truy vấn theo từng request trở lại, nên nó được cache trong Redis bên cạnh deny list. Một key bị thiếu không phải là \"version 0\": một key bị evict sẽ cho các token đã bị thu hồi quay lại, nên một lần miss sẽ tải lại giá trị từ Postgres:"),
        code("typescript", `
// auth/access.guard.ts (after verifying the signature and exp, lesson 1.3)
const [version, denied] = await this.redis.mGet([\`ver:\${claims.sub}\`, \`deny:\${claims.sid}\`]);
const current = version !== null ? Number(version) : await this.sessions.cacheVersion(claims.sub);
if (claims.ver < current) throw new UnauthorizedException("session_revoked");
if (denied !== null) throw new UnauthorizedException("session_revoked");`, "access.guard.ts"),
        p("Một round trip, hai key, chi phí hằng định cho mỗi request. Trang Sessions đọc các family bằng truy vấn ở mục 2, chỉ giữ những family có một hàng còn sống (chưa dùng, chưa bị thu hồi, chưa hết hạn) và đánh dấu `sid` của chính bên gọi là \"thiết bị này\". `last_refresh_at` là thời điểm của lần rotation cuối; như vậy đủ chính xác cho \"hoạt động lần cuối 3 giờ trước\" và không tốn thao tác ghi nào cho mỗi lời gọi API."),
        code("typescript", `
// sessions/sessions.controller.ts
@Get()               list(@Claims() c: AccessClaims)                       { return this.sessions.list(c.sub, c.sid); }
@Delete("current")   @HttpCode(204) async signOut(@Claims() c: AccessClaims) { await this.sessions.revokeFamily(c.sub, c.sid); }
@Delete(":familyId") @HttpCode(204) async signOutOne(@Claims() c: AccessClaims, @Param("familyId") id: string) {
  if (!(await this.sessions.revokeFamily(c.sub, id))) throw new NotFoundException();
}
@Post("revoke-all")  @HttpCode(204) async signOutAll(@Claims() c: AccessClaims) {
  await this.db.transaction((client) => this.sessions.revokeAll(client, c.sub));
  await this.sessions.cacheVersion(c.sub);
}`, "sessions.controller.ts"),
        callout("info", "404, không phải 403, cho session của người khác",
            "Trả lời 403 cho DELETE /sessions/fam_123 cho bên gọi biết rằng fam_123 tồn tại và thuộc về ai đó. 404 nói đúng điều mà một id chưa từng tồn tại nhận được, và handler không thay đổi gì trong cả hai trường hợp."),

        h2("5. Dựng nó với một đồng hồ giả"),
        p("Thử thách cho bạn bảng refresh token trong bộ nhớ, phần đăng nhập, và rotation kèm phát hiện replay từ chương 3 (một token bị replay sẽ gọi `revokeFamily` của bạn). Bạn lắp ráp năm hàm mà tính năng Sessions cần: `revokeFamily`, `signOutAll`, `checkAccess`, `pruneDenyList` và `listSessions`. Các bài kiểm thử chạy một ngày theo kịch bản trên một đồng hồ giả tính bằng phút: đăng nhập trên vài thiết bị, các lần refresh, các lời gọi API với access token cũ và mới, các lần đăng xuất, đổi mật khẩu, và deny list khi nó đầy lên rồi vơi đi."),
        challenge("chal_coding_nas_412"),

        h2("6. Cách kiểm chứng việc thu hồi"),
        bullets([
            "**Unit test với một đồng hồ giả.** Đăng nhập trên hai thiết bị, đăng xuất một cái, rồi gọi API với cả hai access token ngay lập tức, tại +14 phút và tại +15 phút. Token đã đăng xuất phải thất bại ngay; token kia phải tiếp tục hoạt động. Không có đồng hồ giả thì không ai chờ 15 phút trong một bài kiểm thử, và đó là cách sự cố lọt lên production.",
            "**Một phép kiểm tra end-to-end bằng curl.** Giữ access token của thiết bị A trong một biến, đăng xuất khỏi mọi thiết bị từ thiết bị B, rồi lặp lại một request với token của A: nó phải trả lời 401 ngay lập tức, không phải tại `exp`.",
            "**SQL sau một lần đổi mật khẩu.** `SELECT count(*) FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL` phải là 0 (hoặc 1, nếu bạn đăng nhập lại thiết bị hiện tại).",
            "**Một metric cho deny list.** Export kích thước của nó (với Redis, đếm các key `deny:*` bằng SCAN trong một job nền, đừng bao giờ dùng KEYS trên production). Nó phải lên xuống theo các lượt đăng xuất trong vòng 15 phút. Một đường chỉ đi lên nghĩa là các mục không bao giờ hết hạn.",
            "**Một bài kiểm thử quyền sở hữu.** Người dùng A xóa một family của người dùng B: 404, và request tiếp theo của B vẫn thành công.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chỉ thu hồi các refresh token rồi gọi đó là đăng xuất.** Access token vẫn hoạt động cho tới `exp`. Cách nhận ra: một bài kiểm thử gọi API ngay sau khi đăng xuất bằng access token cũ nhận 200.",
            "**Một lần đổi mật khẩu không kết thúc các session.** Cách nhận ra: handler mật khẩu không có truy vấn nào trên `refresh_tokens` và không tăng version; log cho thấy một lần refresh từ thiết bị khác sau lần đổi.",
            "**Đăng xuất một thiết bị bằng cách tăng version của người dùng.** Nó hoạt động, nhưng nó đăng xuất mọi thiết bị: người học bấm Đăng xuất trên chiếc máy tính bảng cũ và chiếc điện thoại trong tay cô cũng bị đăng xuất. Cách nhận ra: đăng xuất một thiết bị ghi vào `users`.",
            "**Các mục deny list sống lâu bằng refresh token, hoặc mãi mãi.** Danh sách lớn dần theo mỗi lượt đăng xuất và mọi request đều phải trả giá cho nó. Cách nhận ra: một TTL của deny list bằng thời gian sống của refresh token, hoặc hoàn toàn không có TTL, và một metric kích thước chỉ đi lên.",
            "**Không kiểm tra quyền sở hữu trên DELETE /sessions/:id.** Bất kỳ người dùng đã đăng nhập nào cũng có thể kết thúc session của người khác. Cách nhận ra: một lệnh UPDATE với `WHERE family_id = $1` và không có điều kiện `user_id`.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Thu hồi các hàng refresh token chặn lần refresh tiếp theo; nó không chặn các access token đã cấp. Việc thu hồi phải tới được thứ gì đó mà đường xử lý request đọc.",
            "Một session version cho mỗi người dùng kết thúc mọi session cùng lúc (đăng xuất tất cả, đổi mật khẩu, đặt lại mật khẩu); một deny list các family kết thúc một session, và mỗi mục chỉ cần sống trong một thời gian sống của access token cộng với độ lệch đồng hồ.",
            "Kiểm tra quyền sở hữu khi một family id đến từ client, liệt kê các session theo family kèm thiết bị và lần refresh cuối, và chứng minh tất cả bằng các bài kiểm thử dùng đồng hồ giả với một access token cũ ngay sau khi đăng xuất.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9700, Best Current Practice for OAuth 2.0 Security: mục 4.14 (bảo vệ refresh token: rotation và thu hồi) - datatracker.ietf.org/doc/html/rfc9700",
            "OWASP Session Management Cheat Sheet: hết hạn session và đăng xuất - cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết ra trường hợp xấu nhất của cơ chế đăng xuất của chính bạn trong một câu (\"một thiết bị đã đăng xuất vẫn gọi được API trong nhiều nhất N giây vì ...\") và đo nó: đăng xuất, rồi phát lại access token cũ mỗi giây cho tới khi nó thất bại. Sau đó thêm hành vi \"đăng nhập lại thiết bị hiện tại sau một lần đổi mật khẩu\" và một bài kiểm thử chứng minh mọi thiết bị khác vẫn đang bị đăng xuất."),
    ],
});
