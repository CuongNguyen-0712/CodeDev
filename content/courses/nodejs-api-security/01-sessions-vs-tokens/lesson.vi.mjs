// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Session hay token: trạng thái đăng nhập nằm ở đâu",
    description:
        "Một người học đặt lại mật khẩu sau khi một token bị đánh cắp được dùng trên tài khoản của cô, và kẻ tấn công vẫn gọi API thêm một tuần nữa, vì token đó là một JWT đã ký có hiệu lực 30 ngày và không gì trên server thu hồi được nó. Bạn sẽ học trạng thái đăng nhập có thể nằm ở đâu (một session phía server hoặc một access token tự chứa), đăng xuất và đặt lại mật khẩu thực sự làm gì trong mỗi thiết kế, vì sao một access token 15 phút đi cùng một refresh token được rotate lưu trong PostgreSQL là một thỏa hiệp phổ biến, và mỗi giá trị được lưu ở đâu trong trình duyệt.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev (NestJS API, PostgreSQL)",
        problem:
            "Người học u_1042 báo có những bài nộp cô chưa từng gửi. Bộ phận hỗ trợ đề nghị cô đặt lại mật khẩu, và cô đã làm vào ngày 12 tháng 10 lúc 14:05 UTC. Access log của API cho thấy các request cho u_1042 từ một địa chỉ IP lạ vẫn tiếp tục thêm bảy ngày nữa, cho tới khi một kỹ sư rotate key ký JWT vào ngày 19 tháng 10, việc này đăng xuất mọi người dùng trên nền tảng cùng một lúc. Token mà kẻ tấn công dùng được cấp ngày 3 tháng 10 và có hiệu lực 30 ngày.",
    },

    content: [
        h2("1. Sự cố: một lần đặt lại mật khẩu không thay đổi được gì"),
        p("Phiên bản đăng nhập đầu tiên của CodeDev được viết vội và trông gọn gàng: API ký một JWT chứa user id, web app giữ nó, và mọi request gửi nó lại trong header `Authorization`. Không có bảng session, không có lookup. Đây là guard bảo vệ mọi route:"),
        code("typescript", `
// auth/jwt.guard.ts - the version that shipped
@Injectable()
export class JwtGuard implements CanActivate {
    constructor(private readonly jwt: JwtService) {}

    async canActivate(ctx: ExecutionContext): Promise<boolean> {
        const req = ctx.switchToHttp().getRequest<Request>();
        const token = req.headers.authorization?.replace(/^Bearer /, "");
        if (!token) throw new UnauthorizedException();
        // checks the signature and exp - and nothing else
        req.user = await this.jwt.verifyAsync<{ sub: string }>(token);
        return true;
    }
}

// auth/auth.service.ts
signIn(user: User): string {
    return this.jwt.sign({ sub: user.id }, { expiresIn: "30d" });   // "so learners stay signed in"
}`, "jwt.guard.ts"),
        p("Web app lưu token trong `localStorage` để nó sống sót qua một lần tải lại trang. Ngày 3 tháng 10, người học đăng nhập trên một máy tính dùng chung trong một phòng thực hành có cài một extension trình duyệt độc hại. Bất kỳ script nào chạy trong trang, kể cả extension, đều đọc được `localStorage`; extension đó đã sao chép token."),
        p("Đây là phần biến một token bị đánh cắp thành một sự cố kéo dài cả tuần. Handler đặt lại mật khẩu cập nhật hash mật khẩu và không làm gì khác. Guard không bao giờ nhìn vào database, nên nó không có cách nào biết có gì đã thay đổi. Chữ ký của token vẫn hợp lệ và `exp` của nó vẫn ở tương lai, nên với API nó là một token hoàn toàn tốt cho tới ngày 2 tháng 11."),

        h2("2. Đọc bằng chứng"),
        p("Bắt đầu với chính token. Một JWT là ba phần base64url ngăn cách bằng dấu chấm; phần giữa là payload JSON, ai cũng đọc được, nên decode nó không cần key:"),
        code("bash", `
$ echo "$TOKEN" | cut -d. -f2 | tr '_-' '/+' | base64 -d 2>/dev/null; echo
{"sub":"u_1042","iat":1791015120,"exp":1793607120}

$ date -u -d @1791015120; date -u -d @1793607120
Sat Oct  3 08:12:00 UTC 2026
Mon Nov  2 08:12:00 UTC 2026`, "terminal"),
        p("Sau đó đặt access log cạnh lần đặt lại mật khẩu. Các request của kẻ tấn công mang cùng một token trước và sau 14:05:"),
        code("text", `
2026-10-12T13:58:20Z GET  /me/progress            200 sub=u_1042 ip=185.220.101.7  tok=…f3Qk
2026-10-12T14:05:41Z POST /auth/password-reset    204 sub=u_1042 ip=113.161.44.20
2026-10-12T14:31:09Z POST /submissions            201 sub=u_1042 ip=185.220.101.7  tok=…f3Qk
2026-10-15T02:12:55Z GET  /me/certificates        200 sub=u_1042 ip=185.220.101.7  tok=…f3Qk
2026-10-19T10:40:00Z (deploy) JWT_SECRET rotated
2026-10-19T10:40:03Z GET  /me/progress            401 sub=-      ip=185.220.101.7  tok=…f3Qk`, "api access log"),
        p("Và kiểm tra xem lần đặt lại mật khẩu lẽ ra có thể thu hồi được gì. Không có bảng nào ghi các token đã cấp, nên câu trả lời trung thực là: không gì cả."),
        code("sql", `
SELECT id, password_changed_at FROM identity.users WHERE id = 'u_1042';
--   id    |  password_changed_at
-- u_1042  | 2026-10-12 14:05:41+00

SELECT count(*) FROM pg_tables WHERE tablename IN ('sessions', 'refresh_tokens');
-- 0`, "psql"),
        p("Đòn bẩy duy nhất còn lại là thứ team đã dùng ngày 19 tháng 10: rotate key ký. Việc đó vô hiệu hóa mọi token từng được ký bằng key này, nên 40.000 người học bị đăng xuất để chặn một kẻ tấn công. Khi cách duy nhất để thu hồi một token là thu hồi tất cả, thiết kế đó không có khả năng thu hồi."),

        h2("3. Trạng thái đăng nhập có thể nằm ở đâu?"),
        p("Sau một lần đăng nhập thành công, mọi request về sau phải trả lời một câu hỏi: đây là người dùng nào, và họ có còn được phép vào không? Có hai nơi câu trả lời có thể nằm."),
        h3("Một session phía server"),
        p("Server tạo một định danh ngẫu nhiên, vô nghĩa, lưu một hàng cho nó (user id, thời điểm tạo, lần cuối hoạt động, thời hạn) và chỉ đưa cho trình duyệt định danh đó, thường là trong một cookie. Mỗi request tra cứu định danh này. OWASP Session Management Cheat Sheet yêu cầu định danh có ít nhất 64 bit entropy từ một bộ sinh an toàn về mặt mật mã; 32 byte ngẫu nhiên là một lựa chọn phổ biến."),
        bullets([
            "**Đăng xuất** xóa hoặc đánh dấu hàng đó. Ngay request kế tiếp dùng định danh đó sẽ thất bại. Đăng xuất có đúng ý nghĩa mà người dùng nghĩ.",
            "**Đặt lại mật khẩu** xóa mọi hàng của người dùng: mọi thiết bị bị đăng xuất cùng lúc.",
            "**Chi phí:** một lần lookup cho mỗi request (một lần đọc primary key có index, hoặc một cache đặt phía trước nó), và mọi service cần biết người dùng đều phải với tới kho lưu trữ đó.",
        ]),
        h3("Một access token tự chứa"),
        p("Server ký những dữ kiện nó cần (user id, thời hạn, issuer, audience) vào một token, thường là một JWT, và client gửi token đó lại. Bất kỳ service nào có key đều xác minh được nó mà không cần lookup."),
        bullets([
            "**Đăng xuất** chỉ xóa được bản sao của client. Mọi bản sao khác, như bản mà extension đã đánh cắp, vẫn hợp lệ cho tới `exp`. Một token đã ký là một lời hứa server đã đưa ra; server không thể rút lại lời đó.",
            "**Đặt lại mật khẩu** không thay đổi gì với các token đã cấp, trừ khi bên xác minh tra cứu thứ gì đó, ví dụ một timestamp `tokens_valid_after` theo từng người dùng được so với `iat`. Nhưng một lần lookup ở mọi request chính là chi phí mà token sinh ra để tránh: lúc đó bạn có một session với thêm nhiều bước thừa.",
            "**Lợi ích:** việc xác minh diễn ra cục bộ và rẻ, điều này quan trọng khi nhiều service, hoặc API của một công ty khác, phải kiểm tra bên gọi mà không gọi ngược về một auth server.",
        ]),
        callout("info", "Khi nào hoàn toàn không nên dùng JWT",
            "Nếu một API và một web app trên cùng một site là hai bên duy nhất, một session phía server trong một cookie HttpOnly là thiết kế đơn giản nhất chạy được, và nó cho bạn đăng xuất tức thì mà không tốn thêm gì. Hãy tìm đến token tự chứa khi bạn thật sự cần xác minh cục bộ: nhiều service được deploy độc lập, client di động nói chuyện với nhiều API, hoặc bên thứ ba. \"JWT thì hiện đại\" không phải là một nhu cầu."),

        h2("4. Thỏa hiệp: một access token ngắn và một refresh token được rotate"),
        p("CodeDev quả thật có lý do để giữ access token: bộ chấm bài nộp và service bảng xếp hạng xác minh bên gọi mà không cần một round trip tới database. Vì vậy bản sửa giữ access token tự chứa nhưng tước đi khả năng sống lâu hơn một quyết định của chúng:"),
        numbered([
            "**Access token sống 15 phút.** Vẫn không thể thu hồi nó, nhưng giờ \"cho tới khi nó hết hạn\" nghĩa là vài phút, không phải vài tuần. Bài 1.3 ký và xác minh nó với một đồng hồ giả.",
            "**Một refresh token lấy access token mới.** Nó là một giá trị ngẫu nhiên mờ (opaque, không phải JWT), lưu trong PostgreSQL dưới dạng hash (bài 2.1), và được kiểm tra với database ở mỗi lần dùng. Một lần lookup mỗi 15 phút đó là nơi việc thu hồi diễn ra.",
            "**Mỗi lần refresh rotate refresh token.** Token cũ được đánh dấu đã dùng và một token mới được cấp trong cùng family. Một refresh token bị đánh cắp được dùng sau khi token thật đã rotate sẽ tự lộ diện (bài 2.3 và 3.1).",
        ]),
        p("RFC 9700, tài liệu OAuth 2.0 Security Best Current Practice, yêu cầu đúng điều này với các client không giữ được secret: refresh token phải được ràng buộc với bên gửi (sender-constrained) hoặc được rotate (mục 4.14), và authorization server có thể thu hồi chúng khi có sự kiện bảo mật như đổi mật khẩu hoặc đăng xuất. CodeDev là authorization server của chính nó, nhưng lập luận vẫn như vậy."),
        h3("Giờ đây đăng xuất và đặt lại mật khẩu nghĩa là gì"),
        bullets([
            "**Đăng xuất trên một thiết bị:** thu hồi family refresh token của thiết bị đó trong PostgreSQL và xóa cả hai cookie. Access token trên thiết bị đó tiếp tục dùng được nhiều nhất 15 phút nếu ai đó đã sao chép nó.",
            "**Đặt lại mật khẩu hoặc \"đăng xuất ở mọi nơi\":** thu hồi mọi family refresh token của người dùng. Mọi thiết bị mất quyền truy cập trong vòng 15 phút, mà không đụng tới ai khác.",
            "**Key ký bị lộ:** rotate nó vẫn đăng xuất tất cả mọi người, nhưng giờ việc đó chỉ dành cho trường hợp key bị xâm phạm, không phải cho một token bị đánh cắp.",
        ]),
        p("15 phút là một sự đánh đổi, không phải một con số thần kỳ. Ngắn hơn nghĩa là nhiều lưu lượng refresh hơn và nhiều cơ hội hơn cho race condition refresh đồng thời ở bài 3.2; dài hơn nghĩa là một khoảng thời gian dài hơn sau khi thu hồi. Nếu một hành động nào đó không chấp nhận được dù chỉ 15 phút của một session đã bị thu hồi (đổi địa chỉ email, thanh toán, xóa tài khoản), hãy kiểm tra session trong database chỉ riêng cho route đó, hoặc hỏi lại mật khẩu."),
        h3("Mỗi giá trị được lưu ở đâu"),
        bullets([
            "**Refresh token:** một cookie `HttpOnly; Secure` có `Path` giới hạn ở endpoint refresh, nên script không đọc được nó và các request API thông thường không mang nó theo. Bài 1.2 dựng các header này.",
            "**Access token:** với CodeDev, một cookie `HttpOnly; Secure` thứ hai, vì web app và API nằm trên cùng một site (app.codedev.test và api.codedev.test). Một app phải gửi nó tới một site khác thì giữ nó trong một biến JavaScript trong bộ nhớ và gửi nó trong header `Authorization`; nó mất khi tải lại trang và được lấy lại bằng cookie refresh.",
            "**Không bao giờ trong `localStorage` hay `sessionStorage`.** Mọi script trên origin đều đọc được chúng, và sự cố đã bắt đầu đúng như vậy. Cheat sheet của OWASP khuyến nghị không lưu định danh session ở đó vì lý do này.",
        ]),

        challenge("chal_quiz_nas_111"),

        h2("5. Ví dụ chi tiết: cấp, refresh, thu hồi"),
        p("Bảng làm cho việc thu hồi trở nên khả thi. Một refresh token chỉ được lưu dưới dạng hash SHA-256 của nó, nên một bản sao của bảng (một bản backup, một read replica, một log của truy vấn chậm) không thể bị replay:"),
        code("sql", `
CREATE TABLE auth.refresh_tokens (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid        NOT NULL REFERENCES identity.users (id) ON DELETE CASCADE,
    family_id   uuid        NOT NULL,             -- one family per sign-in on one device
    token_hash  bytea       NOT NULL UNIQUE,      -- sha256(token), never the token itself
    expires_at  timestamptz NOT NULL,             -- for example 30 days after sign-in
    used_at     timestamptz,                      -- set when it is rotated
    revoked_at  timestamptz,                      -- set by logout, reset or replay detection
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user_active ON auth.refresh_tokens (user_id) WHERE revoked_at IS NULL;`, "migration.sql"),
        p("Service cấp cả hai token lúc đăng nhập, và handler đặt lại mật khẩu giờ đã có thứ để thu hồi:"),
        code("typescript", `
// auth/auth.service.ts
const ACCESS_TTL_S = 15 * 60;
const REFRESH_TTL_S = 30 * 24 * 60 * 60;

async signIn(userId: string): Promise<IssuedTokens> {
    const now = this.clock.nowSeconds();                       // injected clock: testable
    const refreshToken = randomBytes(32).toString("base64url"); // 256 random bits, opaque
    await this.db.query(
        \`INSERT INTO auth.refresh_tokens (user_id, family_id, token_hash, expires_at)
         VALUES ($1, gen_random_uuid(), $2, to_timestamp($3))\`,
        [userId, sha256(refreshToken), now + REFRESH_TTL_S],
    );
    const accessToken = this.tokens.signAccess({ sub: userId, iat: now, exp: now + ACCESS_TTL_S });
    return { accessToken, refreshToken };
}

// called in the same transaction that updates the password hash
async revokeAllForUser(userId: string): Promise<number> {
    const { rowCount } = await this.db.query(
        \`UPDATE auth.refresh_tokens SET revoked_at = now()
         WHERE user_id = $1 AND revoked_at IS NULL\`,
        [userId],
    );
    return rowCount ?? 0;
}`, "auth.service.ts"),
        p("Hãy để ý những thứ không có ở đó: không có denylist cho access token, không có lookup trong guard. Guard vẫn xác minh access token cục bộ, giờ với `exp` 15 phút. Toàn bộ trạng thái nằm sau endpoint refresh, endpoint này được gọi vài lần mỗi giờ cho mỗi người dùng đang hoạt động thay vì ở mọi request."),
        callout("warning", "Thu hồi trong cùng transaction",
            "Hãy cập nhật hash mật khẩu và thu hồi các refresh token trong một transaction. Nếu việc thu hồi chạy sau commit và thất bại, mật khẩu đã mới nhưng mọi thiết bị cũ vẫn tiếp tục refresh trong 30 ngày, và không gì trong response cho bạn biết."),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Một bài kiểm thử end-to-end với đồng hồ giả.** Đăng nhập tại T, đặt lại mật khẩu tại T+5 phút, rồi: access token cũ vẫn dùng được tại T+14 phút, thất bại tại T+15 phút, và refresh token cũ thất bại tại T+6 phút. Bài này ghim chính xác khoảng thời gian bạn đang chấp nhận.",
            "**Một truy vấn sau khi đặt lại mật khẩu.** `SELECT count(*) FROM auth.refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL` phải trả về 0 ngay sau khi lần đặt lại commit.",
            "**Decode một token thật.** Payload của một access token do API cấp phải cho thấy `exp - iat = 900`. Một bài kiểm thử decode token, không tin vào các option của thư viện, sẽ bắt được một config âm thầm rơi về thời hạn mặc định.",
            "**Tìm trong code chỗ lưu trữ.** `localStorage.setItem` hoặc `sessionStorage.setItem` với một token ở bất kỳ đâu trong web app là một phát hiện cần xử lý, dù comment bên cạnh nói gì.",
        ]),

        h2("7. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Một JWT dài hạn làm toàn bộ session.** `expiresIn: \"30d\"` trên access token. Cách nhận ra: decode một token và lấy `exp` trừ `iat`.",
            "**Đăng xuất chỉ xóa bản sao của client.** Handler xóa một cookie hoặc `localStorage` và trả về 204, không có thao tác ghi database nào. Cách nhận ra: sao chép token trước khi đăng xuất rồi replay nó bằng `curl` sau đó.",
            "**Đặt lại mật khẩu mà không thu hồi.** Cách nhận ra: dùng truy vấn ở trên, hoặc refresh bằng một refresh token cũ sau khi đặt lại mật khẩu trong một bài kiểm thử.",
            "**Lookup denylist ở mọi request.** Kiểm tra từng access token với một bảng thu hồi là dựng lại một session phía server với nhiều bộ phận chuyển động hơn. Cách nhận ra: xem trong guard; nếu bạn cần điều đó, hãy dùng session.",
            "**Refresh token không bao giờ rotate và không bao giờ hết hạn.** Khi đó một refresh token bị đánh cắp là một session vĩnh viễn. Cách nhận ra: xem trong schema, không có `used_at`, không có `expires_at`, không có family.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một session phía server có thể bị thu hồi tức thì; một token tự chứa hoàn toàn không thể bị thu hồi trước `exp`. Hãy chọn theo việc ai cần xác minh, và ưu tiên session khi một API và một app là hai bên duy nhất.",
            "Nếu bạn dùng access token, hãy giữ chúng ngắn (vài phút) và đặt việc thu hồi sau một refresh token mờ, được hash trong PostgreSQL, được rotate ở mỗi lần dùng và bị thu hồi khi đăng xuất và đặt lại mật khẩu.",
            "Giữ token ngoài `localStorage`: refresh token trong một cookie `HttpOnly; Secure` giới hạn ở đường dẫn refresh, access token trong một cookie như vậy nữa hoặc trong bộ nhớ.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP Session Management Cheat Sheet: entropy của session ID, đăng xuất và hết hạn session, HTML5 Web Storage - cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html",
            "RFC 9700, Best Current Practice for OAuth 2.0 Security: mục 4.14, Refresh Token Protection - datatracker.ietf.org/doc/html/rfc9700",
            "RFC 7519, JSON Web Token (JWT): mục 4.1.4, claim exp",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Với một luồng đăng nhập bạn phụ trách, hãy viết ra trong một bảng: trạng thái đăng nhập nằm ở đâu, handler đăng xuất ghi gì vào database, một lần đặt lại mật khẩu thu hồi gì, và khoảng thời gian dài nhất một thông tin xác thực bị sao chép còn dùng được sau mỗi việc đó. Sau đó chứng minh một hàng bằng một bài kiểm thử replay một token đã sao chép trước khi đăng xuất."),
    ],
});
