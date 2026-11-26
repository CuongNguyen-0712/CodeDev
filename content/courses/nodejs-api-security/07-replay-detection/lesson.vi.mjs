// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Phát hiện replay: refresh token cũ thu hồi cả family",
    description:
        "Một refresh token sao chép từ laptop của một người học đã bị kẻ tấn công dùng trước. Khi app của chính người học về sau đưa ra token cũ, API trả lời 401, người học đăng nhập lại, và chuỗi token được rotate của kẻ tấn công tiếp tục hoạt động trong chín ngày. Bạn sẽ học vì sao một refresh token bị dùng lại chứng minh rằng có hai bên đang giữ bản sao, vì sao câu trả lời an toàn duy nhất là thu hồi cả family và ghi lại một security event, và cách một khoảng ân hạn ngắn, gắn với thiết bị giúp các lần thử lại do mạng không làm người học bị đăng xuất.",

    scenario: {
        role: "Lập trình viên backend trong team đăng nhập, nền tảng học CodeDev",
        problem:
            "Bộ phận hỗ trợ chuyển lên một ticket từ người học u_4127: \"Tôi bị đăng xuất trên laptop vào ngày 20 tháng 10 và phải đăng nhập lại. Hôm nay hồ sơ của tôi hiện một liên kết GitHub mà tôi chưa từng thêm.\" Audit log cho thấy thay đổi hồ sơ đến từ một địa chỉ IP mà người học chưa từng dùng, thông qua một refresh token family đã rotate 15 phút một lần suốt chín ngày. Family đó bắt đầu trên laptop của người học. Từ bài 2.3, mỗi lần refresh đều rotate token và giữ lại hàng đã dùng, nhưng khi một token đã dùng quay lại thì API chỉ trả lời 401 và không làm gì khác.",
    },

    content: [
        h2("1. Sự cố: token cũ quay lại, và không ai lắng nghe"),
        p("Rotation (bài 2.3) cho mỗi lần refresh một token mới và đánh dấu hàng cũ là đã dùng. Điều đó khiến một refresh token bị đánh cắp có thời hạn ngắn theo một nghĩa: ngay khi một trong hai bên refresh, bản sao của bên kia đã thành token đã dùng. Nhưng phải có ai đó để ý khi một bản sao đã dùng quay lại. Đây là nhánh đã xử lý nó vào ngày 20 tháng 10:"),
        code("typescript", `
// auth/auth.service.ts (before this lesson)
async refresh(token: string, deviceId: string): Promise<RefreshResult> {
  const row = await this.tokens.findByHash(sha256(token));
  if (!row || row.revokedAt) throw new UnauthorizedException();
  if (this.clock.now() >= row.expiresAt) throw new UnauthorizedException();
  if (row.usedAt) throw new UnauthorizedException("refresh token already used");
  return this.rotate(row);
}`, "auth.service.ts"),
        p("Code không sai về token: một token đã dùng thì không được chấp nhận. Nó sai về ý nghĩa của sự kiện. Một token đã dùng được đưa ra lần nữa không phải là một bug của client để lặng lẽ từ chối; đó là khoảnh khắc duy nhất server biết được rằng một token đã bị sao chép. Bài này biến khoảnh khắc đó thành một báo động có phản ứng được định nghĩa rõ."),

        h2("2. Đọc bằng chứng"),
        p("Có ba bằng chứng được đính kèm ticket. Hãy đọc chúng theo thứ tự thời gian và ghi lại ai giữ token nào."),
        code("text", `
2026-10-19 21:02  laptop-4127  browser extension "PDF Tools Pro" installed (endpoint log, learner's laptop)
2026-10-20 02:13  POST /auth/refresh token_id=r_311 device=laptop-4127 ip=198.51.100.23 -> 200 issued=r_312
2026-10-20 02:28  POST /auth/refresh token_id=r_312 device=laptop-4127 ip=198.51.100.23 -> 200 issued=r_313
2026-10-20 08:05  POST /auth/refresh token_id=r_311 device=laptop-4127 ip=203.0.113.77  -> 401 refresh token already used
2026-10-20 08:06  POST /auth/login   user=u_4127 device=laptop-4127 ip=203.0.113.77     -> 200 family=f_9 (new)
...
2026-10-29 10:41  PATCH /me/profile user=u_4127 ip=198.51.100.23 github=... (family f_4, token r_1173)`, "api.codedev.test, filtered by user u_4127"),
        code("sql", `
SELECT id, device_id, used_at, revoked_at, replaced_by
FROM refresh_tokens WHERE family_id = 'f_4' ORDER BY created_at;

  id    | device_id   | used_at          | revoked_at | replaced_by
 r_311  | laptop-4127 | 2026-10-20 02:13 |            | r_312
 r_312  | laptop-4127 | 2026-10-20 02:28 |            | r_313
 ...
 r_1173 | laptop-4127 |                  |            |           -- live, held by 198.51.100.23`, "psql, production read replica"),
        bullets([
            "Extension đã sao chép cookie của trình duyệt vào tối ngày 19, gồm cả cookie refresh chứa `r_311` và cookie device id. Device id là một giá trị do client gửi, nên kẻ tấn công cũng gửi được nó.",
            "Lúc 02:13 kẻ tấn công refresh trước. Từ đó trở đi kẻ tấn công giữ đầu còn sống của family `f_4`, còn laptop của người học giữ một token đã dùng.",
            "Lúc 08:05 người học mở laptop. App đưa ra `r_311`, server trả lời 401, và app đưa người học tới trang đăng nhập. Người học đăng nhập và nhận một family mới, `f_9`. Không ai nhìn lại `f_4` nữa.",
            "Suốt chín ngày kẻ tấn công refresh 15 phút một lần, và mỗi lần refresh là một lần rotation hoàn toàn hợp lệ.",
        ]),
        p("Request lúc 08:05 chính là báo động. Nó mang một token mà server biết đã được dùng năm tiếng trước đó, từ một địa chỉ IP khác, và server đã vứt thông tin đó đi."),

        h2("3. Ý tưởng cốt lõi: một token bị dùng lại nghĩa là có hai bên giữ"),
        p("Với rotation, mỗi refresh token chỉ được đưa ra đúng một lần. Nếu một token đã dùng được đưa ra lần nữa, ít nhất hai bên đã giữ một bản sao của nó. Đó là một sự thật mà server dựa vào được. Điều server không thể biết là bên **nào** là người học thật:"),
        bullets([
            "Nếu kẻ tấn công refresh trước (như sự cố này), người học đưa ra token cũ và kẻ tấn công giữ token còn sống.",
            "Nếu người học refresh trước, kẻ tấn công đưa ra token cũ và người học giữ token còn sống.",
        ]),
        p("Từ phía server, cả hai trường hợp trông giống nhau: một hàng cũ của family quay lại, và ai đó đang giữ hàng mới nhất. Thu hồi token được đưa ra chẳng có tác dụng gì, vì nó đã được dùng rồi. Phản ứng duy nhất an toàn trong cả hai trường hợp là **thu hồi cả family**: mọi hàng, kể cả hàng còn sống, để bất kỳ ai đang giữ nó cũng bị đăng xuất ở lần refresh tiếp theo. Người học thật đăng nhập lại bằng mật khẩu hoặc passkey, thứ kẻ tấn công không có, và nhận một family mới. Tài liệu thực hành bảo mật tốt nhất của OAuth (RFC 9700) mô tả refresh token rotation với đúng lập luận này: server không thể biết bên nào đã gửi token bị vô hiệu hóa, nên nó thu hồi token đang hoạt động."),
        p("Chỉ thu hồi thôi thì chưa phải toàn bộ phản ứng. Hãy ghi lại một **security event** với family, hàng được đưa ra, device id, IP và thời gian. Event đó là thứ cho phép bộ phận hỗ trợ trả lời một ticket như của u_4127 trong vài phút, kích hoạt một cảnh báo khi cùng một người dùng hoặc IP xuất hiện lặp lại, và là đầu vào cho các chính sách mạnh hơn (một số team còn đăng xuất người dùng khỏi mọi thiết bị khi có replay; bài 4.1 chỉ cách làm)."),
        h3("Khi phát hiện replay không giúp được gì"),
        bullets([
            "**Client thật không bao giờ quay lại với token cũ.** Nếu người học không mở laptop trong hai tuần, sẽ không có lần dùng lại nào để phát hiện. Rotation chỉ phát hiện được việc đánh cắp khi cả hai bên cùng dùng family. Đó là lý do refresh token còn cần một thời gian sống tuyệt đối và một idle timeout (bài 2.3).",
            "**Các hàng đã dùng bị xóa.** Việc phát hiện cần hàng đã dùng và `family_id` của nó. Một rotation xóa hàng cũ khiến một token bị dùng lại trông như một token không xác định, và token không xác định chỉ nhận một 401 thông thường.",
            "**Các access token đã cấp.** Thu hồi một family chặn lần refresh tiếp theo. Một access token kẻ tấn công đã có vẫn hợp lệ cho tới khi nó hết hạn (15 phút trong khóa học này, bài 1.3). Hãy giữ access token ngắn hạn, và kiểm tra family ở những thao tác nhạy cảm như đổi email.",
            "**Đó không phải lý do để lưu token ở nơi script đọc được.** Phát hiện là tuyến phòng thủ thứ hai. Tuyến thứ nhất là giữ token ngoài tầm với: cookie HttpOnly (bài 1.2) và không có XSS (bài 3.3).",
        ]),

        h2("4. Báo động giả: response không bao giờ tới nơi"),
        p("Bật thu hồi lên và sáng hôm sau một ticket khác tới: người học dùng mạng di động chậm bị đăng xuất vài lần một ngày. Nguyên nhân rất bình thường. Điện thoại gửi `POST /auth/refresh`, server rotate token, và response bị mất hoặc timeout của client nổ trước. Client thử lại với token nó vẫn còn giữ, lúc này đã là token đã dùng. Nếu không cẩn thận, lần thử lại đó là một replay, và người học bị đăng xuất ở mọi nơi chỉ vì kết nối kém."),
        p("Bản sửa là một **khoảng ân hạn** (grace window) ngắn: một lần dùng lại được coi là một lần thử lại, không phải replay, khi **tất cả** những điều sau đúng:"),
        numbered([
            "Nó đến từ cùng thiết bị với hàng đó (`device_id`).",
            "Nó tới chưa đầy 10 giây sau `used_at` của hàng (hãy chọn giá trị dựa trên timeout và chính sách thử lại của client, và ghi nó thành tài liệu).",
            "Token kế nhiệm được ghi trong `replaced_by` chưa bị dùng hay bị thu hồi. Nếu token kế nhiệm đã được dùng, client giữ nó đã đi tiếp; một token cũ tới vào lúc này là một bên giữ thứ hai, không phải một lần thử lại.",
        ]),
        p("Trong khoảng ân hạn, server trả lời bằng **token kế nhiệm nó đã cấp**, không phải bằng một token mới. Cấp một token mới ở mỗi lần thử lại sẽ đặt hai token còn sống vào một family, và một family có hai nhánh còn sống chính là thứ cơ chế phát hiện replay phải ngăn chặn. Để trả lời bằng cùng token đó, server giữ plain text của token kế nhiệm chỉ trong đúng độ dài của khoảng ân hạn, ví dụ trong một key Redis `refresh:reply:<token_id>` với TTL 10 giây, được mã hóa bằng một key của server nếu instance Redis được dùng chung. Database vẫn chỉ lưu hash."),
        callout("warning", "Khoảng ân hạn là một sự đánh đổi, hãy giữ nó nhỏ",
            "Device id do client gửi, nên một kẻ tấn công đã sao chép nó có thể tự nhận là cùng thiết bị. Bên trong khoảng ân hạn, kẻ tấn công như vậy nhận cùng token kế nhiệm với client thật: không có rẽ nhánh, và lần rotation tiếp theo của một trong hai bên biến bản sao của bên kia thành một lần dùng lại phát hiện được. Cái giá của khoảng ân hạn là việc phát hiện bị trễ một lần rotation. Điều đó chấp nhận được với 10 giây và không chấp nhận được với 10 phút."),

        challenge("chal_quiz_nas_311"),

        h2("5. Ví dụ chi tiết: nhánh dùng lại trong NestJS và SQL"),
        p("Đường rotation giữ nguyên compare-and-swap từ bài 2.3: lệnh `UPDATE` chỉ thành công khi `used_at` vẫn còn là `NULL`, và `RETURNING` cho code biết nó có thắng hay không. Bài 3.2 chỉ ra vì sao điều đó quan trọng khi hai request tới cùng lúc. Phần mới là chuyện gì xảy ra với một hàng đã dùng. Ba câu lệnh SQL làm việc đó:"),
        code("sql", `
-- 1. claim the token (compare-and-swap): one row back = this request rotates it
UPDATE refresh_tokens
SET used_at = now()
WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL
RETURNING id;

-- 2. replay: revoke every row of the family, the live one included
UPDATE refresh_tokens
SET revoked_at = now()
WHERE family_id = $1 AND revoked_at IS NULL;

-- 3. replay: keep the evidence
INSERT INTO security_events (type, user_id, family_id, token_id, device_id, ip, created_at)
VALUES ('refresh_token_reuse', $1, $2, $3, $4, $5, now());`, "refresh-tokens.sql"),
        p("Rotation cũng phải từ chối insert một token kế nhiệm vào một family đã bị thu hồi, để một lần rotation chạy cùng lúc với một lần thu hồi không thể để sót lại một token còn sống. Trong SQL, đó là việc của transaction bao quanh rotation (bài 3.2 quay lại chuyện này); trong bài tập, `issue` của kho lưu trữ trả về `null` cho một family đã bị thu hồi."),
        p("Controller ánh xạ kết quả sang HTTP. Lưu ý rằng một replay xóa cookie refresh và trả lời như mọi token không hợp lệ khác: client không nên biết rằng nó đã kích hoạt một báo động, và kẻ tấn công không nên biết bản sao nào của chúng đã bị phát hiện."),
        code("typescript", `
// auth/auth.controller.ts
@Post("refresh")
@HttpCode(200)
async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
  const result = await this.auth.refresh({
    token: req.cookies["rt"] ?? "",
    deviceId: String(req.headers["x-device-id"] ?? ""),
    now: this.clock.now(),
  });
  switch (result.status) {
    case "rotated":
    case "grace":            // same successor as the first response: the cookie ends up identical
      res.cookie("rt", result.token, REFRESH_COOKIE);   // HttpOnly; Secure; SameSite=Strict; Path=/auth
      return { accessToken: result.accessToken };      // a new 15-minute access token (lesson 1.3)
    case "replay_detected":  // family revoked and event recorded inside the service
    case "revoked":
    case "expired":
    case "invalid":
      res.clearCookie("rt", REFRESH_COOKIE);
      throw new UnauthorizedException();
  }
}`, "auth.controller.ts"),
        p("Service quyết định trả về status nào. Thứ tự các phép kiểm tra rất quan trọng: token không xác định, bị thu hồi và hết hạn được trả lời trước phép kiểm tra used, nên một token từ một family đã bị thu hồi không ghi thêm event thứ hai, và một token hết hạn không bao giờ bị coi là replay. Với một hàng đã dùng, hãy kiểm tra các điều kiện ân hạn rẻ trước và để mọi thứ còn lại rơi xuống báo động:"),
        code("typescript", `
private async onReuse(row: RefreshTokenRow, req: RefreshRequest): Promise<RefreshResult> {
  // 1. same device, inside the window, successor still unused -> answer with the stored successor
  // 2. anything else -> revokeFamily(row.familyId), record the security event, "replay_detected"
}`, "auth.service.ts"),
        p("Hãy viết toàn bộ refresh, rotation và dùng lại cùng nhau, trên một bảng trong bộ nhớ có các method chính là những câu lệnh SQL ở trên. Thời gian lấy từ một đồng hồ giả, nên ranh giới của khoảng ân hạn kiểm thử được tới từng mili giây:"),
        challenge("chal_coding_nas_312"),

        h2("6. Cách kiểm chứng việc phát hiện replay"),
        bullets([
            "**Unit test với một đồng hồ giả, như trong bài tập.** Rotate, đưa ra token cũ từ một thiết bị khác, rồi assert ba điều: câu trả lời là một replay, mọi hàng của family đều có `revoked_at`, và token còn sống bị từ chối ở lần refresh tiếp theo. Một bài kiểm thử chỉ kiểm tra 401 vẫn đạt trên code ở mục 1.",
            "**Ranh giới của khoảng ân hạn.** Một bài kiểm thử ngay bên trong khoảng ân hạn (9.999 ms, cùng thiết bị, token kế nhiệm chưa dùng) và một bài tại đúng 10.000 ms. Khoảng ân hạn lệch một đơn vị là bug phổ biến nhất ở đây.",
            "**Database sau một cuộc tấn công dàn dựng trên staging.** Sao chép cookie `rt` từ DevTools > Application > Cookies, refresh trong app, rồi gửi cookie đã sao chép bằng curl. Sau đó chạy `SELECT id, used_at, revoked_at FROM refresh_tokens WHERE family_id = $1`: mọi hàng đều phải có `revoked_at`.",
            "**Security event và cảnh báo của nó.** `SELECT * FROM security_events WHERE type = 'refresh_token_reuse' ORDER BY created_at DESC LIMIT 20` phải cho thấy cuộc tấn công dàn dựng kèm thiết bị và IP, và hệ thống cảnh báo của bạn phải gọi người trực khi có một đợt dồn dập các event này.",
            "**Báo động giả trên production.** Sau release, đếm số event dùng lại mỗi ngày và xem khoảng cách giữa `used_at` và lần dùng lại. Nhiều lần dùng lại vài giây sau rotation, từ cùng thiết bị, nghĩa là khoảng ân hạn quá ngắn hoặc client thử lại quá chậm.",
        ]),
        code("bash", `
# staging: present a refresh cookie that was already rotated
curl -i -X POST https://api.codedev.test/auth/refresh \\
  -H "Cookie: rt=$OLD_RT" -H "X-Device-Id: laptop-4127"

HTTP/1.1 401 Unauthorized
Set-Cookie: rt=; Path=/auth; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Strict`, "terminal"),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chỉ thu hồi token được đưa ra.** Nó đã được dùng rồi, nên việc này không thay đổi gì, và đầu còn sống của family vẫn tiếp tục hoạt động. Cách nhận ra: sau một replay dàn dựng, hàng mới nhất của family không có `revoked_at`.",
            "**Xóa các hàng đã dùng trong lúc rotation.** Không có hàng cũ thì không có family nào để thu hồi và không có cách nào phân biệt một replay với dữ liệu rác. Cách nhận ra: mỗi family có đúng một hàng trong `refresh_tokens`, hoặc code rotation chứa `DELETE FROM refresh_tokens`.",
            "**Một khoảng ân hạn cấp token mới.** Khi đó mỗi lần thử lại thêm một nhánh còn sống vào family, và cơ chế phát hiện replay bị mù với family đó. Cách nhận ra: có hơn một hàng với `used_at IS NULL AND revoked_at IS NULL` trong một family.",
            "**Một khoảng ân hạn dài hoặc bỏ qua thiết bị.** Một khoảng ân hạn 10 phút, hoặc một khoảng ân hạn chấp nhận mọi thiết bị, biến một token bị đánh cắp thành giấy thông hành trong ngần ấy thời gian. Cách nhận ra: đọc điều kiện; một bài kiểm thử với một thiết bị khác bên trong khoảng ân hạn phải báo một replay.",
            "**Thu hồi trong im lặng.** Không event, không cảnh báo: ticket tiếp theo giống của u_4127 lại mất nhiều ngày. Cách nhận ra: một replay dàn dựng trên staging không để lại hàng nào trong `security_events`.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Với rotation, một refresh token đã dùng được đưa ra lần nữa chứng minh rằng có hai bên đang giữ bản sao, nhưng không cho biết bên nào là thật: hãy thu hồi cả family, ghi lại một security event, và để người học thật đăng nhập lại.",
            "Tách replay khỏi các lần thử lại do mạng bằng một khoảng ân hạn ngắn, được ghi thành tài liệu: cùng thiết bị, vài giây, token kế nhiệm chưa dùng, và trả lời bằng token kế nhiệm đã cấp, không bao giờ bằng một token mới.",
            "Kiểm chứng bằng một đồng hồ giả và database: mọi hàng của family đều bị thu hồi, token còn sống bị từ chối, event tồn tại, và ranh giới của khoảng ân hạn hoạt động đúng tới từng mili giây.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9700, Best Current Practice for OAuth 2.0 Security: bảo vệ refresh token, rotation và replay - datatracker.ietf.org/doc/html/rfc9700",
            "OWASP Session Management Cheat Sheet: hết hạn session, gia hạn và ghi log các bất thường - cheatsheetseries.owasp.org",
            "Tài liệu PostgreSQL: UPDATE ... RETURNING",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết quy tắc cảnh báo cho các event refresh_token_reuse: thế nào thì tính là một sự cố (theo từng family? theo từng người dùng mỗi giờ?), kỹ sư trực cần thấy những trường nào (người dùng, thiết bị, hai địa chỉ IP, khoảng cách giữa used_at và lần dùng lại), và khi nào một đợt dồn dập nên gọi người trực. Sau đó viết thông báo dài hai câu mà người học thấy sau khi một replay đăng xuất họ, mà không cho kẻ tấn công biết điều gì đã bị phát hiện."),
    ],
});
