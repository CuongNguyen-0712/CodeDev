// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Rà soát mối đe dọa cho luồng đăng nhập",
    description:
        "Trong một dịp cuối tuần, 37 tài khoản CodeDev bị chiếm qua một form đăng nhập mà các rate limit không hề bị chạm tới, và không ai nhận ra cho tới thứ Hai. Bạn sẽ học cách thực hiện một buổi rà soát mối đe dọa thực tế cho cả một luồng đăng nhập: đi qua từng bước, hỏi điều gì có thể hỏng, cái gì chặn nó và làm sao bạn biết. Bài học bao gồm việc token bị đánh cắp từ log, backup và XSS, replay, brute force và credential stuffing, session fixation, khôi phục tài khoản như mắt xích yếu nhất, và các event đáng giám sát: refresh replay và các lần đăng nhập từ thiết bị mới.",

    scenario: {
        role: "Lập trình viên backend dẫn dắt buổi review bảo mật cho phần đăng nhập của CodeDev",
        problem:
            "Sáng thứ Hai, bộ phận hỗ trợ có 14 ticket từ những người học không đăng nhập được: địa chỉ email của họ đã bị đổi vào đêm thứ Bảy, và thư đặt lại mật khẩu được gửi tới một địa chỉ không phải của họ. Hai người học nữa nói rằng một nhân viên hỗ trợ đã \"giúp\" ai đó khôi phục tài khoản của họ qua chat. Các dashboard của https://api.codedev.test xanh suốt cuối tuần: tỷ lệ lỗi và độ trễ bình thường, endpoint đăng nhập trả lời 401 và 200 đúng như thiết kế. Từng mảnh riêng lẻ đều hoạt động; cả luồng thì không. Team được yêu cầu làm một buổi rà soát mối đe dọa cho phần đăng nhập trước release tiếp theo.",
    },

    content: [
        h2("1. Sự cố: mọi biện pháp kiểm soát đều đạt, các tài khoản vẫn bị mất"),
        p("Dựng lại từ bảng event của auth, dịp cuối tuần trông như sau:"),
        code("text", `
Sat 02:00-05:00  41,200 failed logins (a normal night: about 900), 3,912 source IPs
                 max 6 failures per IP per 15 min (limit: 20), max 2 per account (limit: 10)
                 37 successful logins from an IP and device never seen for that account
Sat 05:10-06:30  9 of those accounts: PATCH /me/email   200   (no password asked, no mail to the old address)
                 then POST /auth/forgot-password -> reset link sent to the new address
Sun 14:22        support chat: "I lost access, my courses are Node and SQL" -> agent changes the email
Mon 08:00        14 tickets: "my email was changed"`, "timeline from auth_events and support logs"),
        p("Đây là **credential stuffing**: các cặp email và mật khẩu bị lộ từ những website khác, được thử chậm rãi từ hàng nghìn địa chỉ để không giới hạn theo IP hay theo tài khoản nào bị kích hoạt. Những người học dùng lại mật khẩu đã mất tài khoản. Sau đó kẻ tấn công dùng phần yếu nhất của luồng, đổi email rồi khôi phục qua nó, để giữ các tài khoản. Không có cảnh báo nào, vì không có gì nhìn vào cả luồng; mỗi endpoint chỉ được giám sát về lỗi."),
        p("Một buổi rà soát mối đe dọa là cách bạn tìm ra các lỗ hổng này trước kẻ tấn công: không phải một tài liệu cho người kiểm toán, mà là một buổi chiều trong đó bạn đi qua luồng từng bước một và hỏi ba câu ở mỗi bước."),

        h2("2. Đọc bằng chứng"),
        p("Mỗi bước của luồng đăng nhập ghi một hàng vào bảng `auth_events` (mục 5 trình bày schema). Sự cố hiện ra trong một truy vấn duy nhất so sánh khoảng thời gian bị tấn công với một đêm bình thường:"),
        code("sql", `
SELECT date_trunc('hour', at)                            AS hour,
       count(*) FILTER (WHERE type = 'login_failed')     AS failed,
       count(*) FILTER (WHERE type = 'login_succeeded')  AS ok,
       count(*) FILTER (WHERE type = 'login_succeeded' AND new_device) AS ok_new_device,
       count(DISTINCT ip)                                AS ips,
       count(*) FILTER (WHERE type = 'login_failed' AND user_id IS NULL) AS unknown_email
  FROM auth_events
 WHERE at >= '2026-10-24 00:00' AND at < '2026-10-24 08:00'
 GROUP BY 1 ORDER BY 1;

        hour         | failed | ok  | ok_new_device | ips  | unknown_email
---------------------+--------+-----+---------------+------+---------------
 2026-10-24 01:00    |    112 |  64 |             3 |  141 |            31
 2026-10-24 02:00    |  13650 |  51 |            14 | 1987 |         13180
 2026-10-24 03:00    |  14020 |  48 |            12 | 2044 |         13540
 2026-10-24 04:00    |  13530 |  39 |            11 | 1902 |         13060
 2026-10-24 05:00    |     98 |  42 |             2 |  133 |            25`, "psql"),
        p("Ba tín hiệu mà không dashboard cấp endpoint nào cho thấy: số lần thất bại tăng vọt hai bậc độ lớn, gần như tất cả đều dành cho các email không phải tài khoản CodeDev (một danh sách bị lộ từ nơi khác), và số lần đăng nhập thành công từ thiết bị mới tăng vọt theo. Tín hiệu thứ tư nằm trong dòng thời gian: các lần đổi email ngay sau một lần đăng nhập từ thiết bị mới."),

        h2("3. Ý tưởng cốt lõi: đi qua luồng, hỏi ba câu ở mỗi bước"),
        p("STRIDE (Spoofing, Tampering, Repudiation, Information disclosure, Denial of service, Elevation of privilege) là một checklist hữu ích về các *loại* mối đe dọa. Dùng như một biểu mẫu để điền, nó sinh ra những tài liệu dài không ai đọc. Một phiên bản thực tế cho một luồng thì ngắn hơn:"),
        numbered([
            "**Vẽ luồng** thành một chuỗi: trình duyệt, API, database, mail, hỗ trợ. Đưa vào cả các đường không suôn sẻ: quên mật khẩu, đổi email, đăng xuất, refresh thất bại.",
            "**Liệt kê các tài sản**: mật khẩu, access token, refresh token, các token đặt lại mật khẩu, địa chỉ email (nó là chìa khóa của việc khôi phục), và danh sách session.",
            "**Ở mỗi bước hãy hỏi**: điều gì có thể hỏng ở đây (dùng STRIDE làm gợi ý), cái gì chặn nó hôm nay (chỉ vào code, config hoặc một bài kiểm thử, không phải vào một ý định), và làm sao chúng ta biết nó đã xảy ra (một event, một metric, một cảnh báo).",
            "**Viết một hàng cho mỗi mối đe dọa** kèm một chủ sở hữu và một quyết định: sửa ngay, chấp nhận kèm lý do, hoặc giám sát. Một buổi rà soát không có quyết định là một danh sách những nỗi lo.",
        ]),
        callout("info", "Khi nào không nên làm việc này",
            "Đừng lập mô hình mối đe dọa cho mọi endpoint. Hãy rà soát một luồng khi bạn dựng nó, khi bạn thay đổi nó (phương thức đăng nhập mới, nơi lưu token mới, một subdomain mới), và sau một sự cố. Luồng đăng nhập xứng đáng được rà soát vì mọi biện pháp kiểm soát khác trong sản phẩm đều tin vào kết quả của nó."),

        h2("4. Buổi rà soát, từng bước một"),
        h3("Đánh cắp token: log, backup, XSS"),
        p("Token rò rỉ ở những nơi chúng được sao chép. Hãy tìm mọi nơi một token được **ghi ra**, không chỉ nơi nó được dùng:"),
        bullets([
            "**Log và báo cáo lỗi.** Các request logger ghi lại header; từ khi token chuyển vào cookie (bài 4.2), header Cookie và Set-Cookie mang chúng. Hãy che theo allowlist (chỉ log những header bạn cần) thay vì theo denylist, và đừng bao giờ đặt một token vào URL: URL sẽ nằm trong access log, lịch sử trình duyệt và header Referer.",
            "**Backup và replica.** Refresh token được lưu dưới dạng hash SHA-256 (bài 2.1), nên một bản backup không chứa thứ gì dùng được. Các token đặt lại mật khẩu và token xác minh email xứng đáng được xử lý như vậy và thường không được như thế.",
            "**XSS.** Cookie HttpOnly ngăn script sao chép token (bài 4.2), nhưng một script bị chèn vào vẫn có thể hành động trong tab đang mở. Việc escape output và một Content Security Policy mới là thứ chặn nó; HttpOnly giới hạn thiệt hại.",
        ]),
        h3("Replay"),
        p("Một refresh token bị đánh cắp được dùng lần thứ hai. Rotation với token family khiến lần dùng thứ hai lộ ra: token cũ quay lại sau khi nó đã được rotate, family bị thu hồi (bài 3.1), và các lần refresh đồng thời từ client thật không bị nhầm thành một cuộc tấn công (bài 3.2). Một access token bị đánh cắp bị giới hạn bởi thời gian sống 15 phút của nó và bởi việc thu hồi (bài 4.1). Câu trả lời cho \"làm sao chúng ta biết\" là một event `refresh_replay_detected`, và nó phải gọi người trực: đó hoặc là một cuộc tấn công hoặc là một bug của client, và cả hai đều cần một con người."),
        h3("Brute force và credential stuffing"),
        bullets([
            "**Giới hạn theo tài khoản** làm chậm việc đoán một mật khẩu. Hãy ưu tiên độ trễ tăng dần hơn là khóa cứng tài khoản: khóa tài khoản cho phép bất kỳ ai chặn một người học khỏi tài khoản bằng cách gõ email của cô ấy mười lần.",
            "**Giới hạn theo IP** làm chậm một máy đơn lẻ. Chúng gần như vô dụng trước credential stuffing trải trên hàng nghìn IP, như sự cố cho thấy.",
            "**Tín hiệu trên toàn luồng** bắt được các cuộc tấn công phân tán: tỷ lệ thất bại toàn cục, tỷ trọng email không tồn tại, các lần đăng nhập thành công từ thiết bị mới. Hãy cảnh báo dựa trên những tín hiệu này, và sẵn sàng thêm rào cản (một bước challenge, các lời nhắc MFA tạm thời) cho mọi lần đăng nhập trong khi một cuộc tấn công đang diễn ra.",
            "**Kiểm tra mật khẩu đã bị lộ và MFA** loại bỏ lý do khiến cuộc tấn công hiệu quả. Một phép kiểm tra lúc đăng ký tài khoản và lúc đổi mật khẩu, đối chiếu với một danh sách mật khẩu đã biết là bị lộ (ví dụ range API của Pwned Passwords, vốn chỉ nhận 5 ký tự đầu của hash SHA-1 của mật khẩu), ngăn ngay từ đầu việc đặt các mật khẩu dùng lại.",
            "**Cùng một lỗi cho mọi lần thất bại.** \"Email hoặc mật khẩu không đúng\" cho cả hai trường hợp, và thời gian phản hồi tương tự nhau, để form đăng nhập không thể bị dùng để thử xem email nào có tài khoản.",
        ]),
        h3("Session fixation"),
        p("Trong session fixation, kẻ tấn công khiến nạn nhân đăng nhập bằng một định danh session mà kẻ tấn công đã biết, rồi dùng nó. Với session phía server, quy tắc là cấp một session id mới lúc đăng nhập và ở mọi lần thay đổi đặc quyền. Với token family, điều tương đương là: **đăng nhập luôn tạo một family mới và các token mới**, và không bao giờ nhận dùng một định danh đến cùng request. Nếu một cookie refresh có mặt lúc đăng nhập, hãy thu hồi family của nó thay vì tiếp tục nó. Prefix cũng giúp ích: một cookie `__Host-` không thể bị cài vào từ một subdomain khác."),
        h3("Khôi phục tài khoản: mắt xích yếu nhất"),
        p("Khôi phục là một cách đăng nhập thứ hai, thường với các phép kiểm tra yếu hơn cách thứ nhất. Mọi thứ bạn đã làm cho đăng nhập đều vô giá trị nếu email có thể bị đổi mà không cần mật khẩu, hoặc một nhân viên hỗ trợ chấp nhận \"các khóa học của tôi là Node và SQL\" làm bằng chứng. Hãy rà soát nó cẩn thận y như vậy:"),
        bullets([
            "Token đặt lại mật khẩu: ngẫu nhiên, lưu dưới dạng hash, dùng một lần, sống ngắn (một giờ, không phải một ngày), và mất hiệu lực ngay khi một token mới hơn được cấp.",
            "Một lần đặt lại hoặc đổi mật khẩu hoàn tất sẽ **thu hồi mọi session** (session version và các family, bài 4.1); nếu không, một refresh token bị đánh cắp sẽ sống sót qua nó.",
            "Việc đổi email yêu cầu mật khẩu (hoặc một bước MFA mới) và gửi một thông báo kèm link hoàn tác tới địa chỉ **cũ**.",
            "Việc khôi phục qua hỗ trợ tuân theo một chính sách bằng văn bản với các phép kiểm tra mà kẻ tấn công không thể đọc được từ hồ sơ công khai của người học, và mọi lần khôi phục thủ công đều ghi một event.",
        ]),
        h3("Giám sát những gì"),
        bullets([
            "`refresh_replay_detected`: gọi người trực. Các client bình thường gần như không bao giờ kích hoạt nó một khi refresh đồng thời đã được xử lý.",
            "`login_succeeded` từ một thiết bị mới: báo cho người dùng (\"Lần đăng nhập mới trên Chrome, Windows, Hà Nội\") kèm một link tới trang Sessions; cảnh báo khi có đợt tăng vọt.",
            "Tỷ lệ thất bại và tỷ trọng email không tồn tại trên tổng số lần đăng nhập, so với cùng giờ đó tuần trước.",
            "Các lần đổi mật khẩu, đổi email, đặt lại mật khẩu và khôi phục thủ công, đặc biệt là trong vòng một giờ sau một lần đăng nhập từ thiết bị mới.",
            "Kích thước deny list và số lần thu hồi mỗi giờ (bài 4.1), để bạn thấy được một đợt đăng xuất hàng loạt đang có tác dụng.",
        ]),

        challenge("chal_quiz_nas_431"),

        h2("5. Ví dụ chi tiết: bảng mối đe dọa và các event đằng sau nó"),
        p("Kết quả của buổi rà soát là một bảng mà team giữ bên cạnh code. Mỗi ô \"làm sao chúng ta biết\" nêu tên một event có thật:"),
        code("text", `
step              threat (STRIDE)                       stops it today                              how we know                  decision
login             credential stuffing (S)               per-IP + per-account limits                 nothing                      FIX: global failure alert, breached-password check, MFA offer
login             user enumeration (I)                  same message, similar timing                login_failed.reason          ok
login             session fixation (S)                  new family per sign-in                      test auth.e2e "fixation"     ok
token issue       token in logs (I)                     redact Authorization only                   nothing                      FIX: header allowlist + log grep test
refresh           replay of stolen token (S)            rotation, family revoke (3.1)               refresh_replay_detected      FIX: page on-call
API               stolen access token (S)               15 min + session version + deny list        token_revoked count          ok
change email      takeover persists (E)                 nothing                                     nothing                      FIX: re-auth + notice to old address
reset password    sessions survive reset (E)            nothing                                     nothing                      FIX: revoke all sessions in reset
support recovery  social engineering (S, E)             agent judgement                             nothing                      FIX: written policy + manual_recovery event`, "threat-review-sign-in.md (excerpt)"),
        p("Các event là các hàng trong một bảng, được ghi trong cùng transaction với thay đổi mà chúng mô tả, nên chúng không thể bị mất khi crash và không thể bị client giả mạo. Chúng không bao giờ chứa một token, một mật khẩu hay một link đặt lại mật khẩu:"),
        code("sql", `
CREATE TABLE auth_events (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  type        text NOT NULL,          -- login_failed, login_succeeded, refresh_replay_detected, email_changed, ...
  user_id     text,                   -- NULL when the email is not an account
  family_id   text,
  ip          inet,
  device      text,                   -- parsed user agent: "Chrome, Windows"
  new_device  boolean NOT NULL DEFAULT false,
  reason      text                    -- wrong_password, unknown_email, rate_limited, ...
);
CREATE INDEX auth_events_at_type_idx ON auth_events (at, type);`, "migration"),
        p("Một cảnh báo khi đó là một truy vấn chạy vài phút một lần và so sánh hiện tại với một baseline. Truy vấn này hẳn đã kích hoạt lúc 02:05 ngày thứ Bảy:"),
        code("sql", `
-- failed logins in the last 15 minutes vs the same 15 minutes one week ago
SELECT now_failed, week_ago_failed
  FROM (SELECT count(*) AS now_failed FROM auth_events
         WHERE type = 'login_failed' AND at > now() - interval '15 minutes') a,
       (SELECT count(*) AS week_ago_failed FROM auth_events
         WHERE type = 'login_failed'
           AND at > now() - interval '7 days 15 minutes' AND at <= now() - interval '7 days') b
 WHERE now_failed > 10 * greatest(week_ago_failed, 50);`, "alert: login failure spike"),
        p("Và cách sửa rẻ nhất trong bảng, handler đặt lại mật khẩu, bịt lỗ hổng mà kẻ tấn công đã dùng để giữ các tài khoản. Token đặt lại mật khẩu được tra cứu bằng hash của nó, được tiêu thụ trong cùng câu lệnh, và lần đổi mật khẩu thu hồi mọi session:"),
        code("typescript", `
// auth/password-reset.service.ts
async resetPassword(token: string, newPassword: string) {
  const hash = createHash("sha256").update(token).digest("hex");
  const passwordHash = await argon2.hash(newPassword);
  await this.db.transaction(async (client) => {
    const { rows } = await client.query(
      \`UPDATE password_resets SET used_at = now()
        WHERE token_hash = $1 AND used_at IS NULL AND created_at > now() - interval '1 hour'
        RETURNING user_id\`, [hash]);
    if (rows.length === 0) throw new BadRequestException("invalid_or_expired_token");
    await client.query("UPDATE users SET password_hash = $1 WHERE id = $2", [passwordHash, rows[0].user_id]);
    await this.sessions.revokeAll(client, rows[0].user_id);                    // lesson 4.1
    await this.events.write(client, { type: "password_reset", userId: rows[0].user_id });
  });
}`, "password-reset.service.ts"),

        h2("6. Cách kiểm chứng buổi rà soát"),
        bullets([
            "**Mỗi ô \"cái gì chặn nó hôm nay\" chỉ vào một bài kiểm thử.** Fixation: đăng nhập khi đã có sẵn một cookie refresh và assert một family mới. Đặt lại: đặt lại mật khẩu và assert refresh token cũ nhận 401.",
            "**Một bài kiểm thử grep log.** Chạy bộ kiểm thử end-to-end của auth với logger thật ghi vào một buffer, rồi assert buffer không chứa token nào, không mật khẩu nào và không link đặt lại mật khẩu nào. Nó bắt được header tiếp theo mà ai đó quên che.",
            "**Một buổi diễn tập replay trên staging.** Dùng một refresh token hai lần và kiểm tra rằng `refresh_replay_detected` được ghi và cảnh báo tới được kênh của người trực trong vòng vài phút.",
            "**Một bài kiểm thử stuffing chậm.** Phát lại vài nghìn lần đăng nhập thất bại từ nhiều IP giả vào staging, dưới mọi giới hạn theo IP, và kiểm tra rằng cảnh báo về đợt tăng vọt thất bại được kích hoạt.",
            "**Chạy lại buổi rà soát khi có thay đổi.** Một subdomain mới, một phương thức đăng nhập mới hoặc một nơi lưu token mới thêm các hàng; hãy đặt bảng này vào template pull request cho các thay đổi về auth.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Giám sát endpoint, không giám sát luồng.** Tỷ lệ lỗi và độ trễ vẫn xanh trong suốt một đợt credential stuffing. Cách nhận ra: không cảnh báo nào dùng `login_succeeded` hay dữ liệu về thiết bị mới.",
            "**Rate limit chỉ theo IP.** Chúng bỏ sót các cuộc tấn công phân tán và có thể chặn cả một trường học nằm sau một NAT. Cách nhận ra: key của limiter chỉ là địa chỉ IP.",
            "**Khôi phục mà không kết thúc các session.** Một lần đặt lại hoặc đổi mật khẩu chỉ cập nhật hash. Cách nhận ra: không có việc thu hồi session trong handler đặt lại mật khẩu; một refresh token cũ vẫn hoạt động sau một lần đặt lại trong một bài kiểm thử.",
            "**Đổi email mà không xác thực lại.** Một session bị đánh cắp trở thành một vụ chiếm tài khoản vĩnh viễn. Cách nhận ra: `PATCH /me/email` thành công chỉ với một access token và không có gì được gửi tới địa chỉ cũ.",
            "**Che theo denylist.** Danh sách bao phủ header mà bạn đã nghĩ tới; header tiếp theo sẽ rò rỉ. Cách nhận ra: log chứa các trường `cookie` hoặc `set-cookie`.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một buổi rà soát mối đe dọa đi qua cả luồng, gồm cả khôi phục và hỗ trợ, và hỏi ở mỗi bước: điều gì có thể hỏng, cái gì chặn nó hôm nay, làm sao chúng ta biết. Mỗi hàng kết thúc bằng một quyết định.",
            "Các lỗ hổng thường gặp hiếm khi nằm trong chính code token: token bị sao chép vào log, rate limit mà các cuộc tấn công phân tán không bao giờ chạm tới, và các đường khôi phục yếu hơn đăng nhập và không kết thúc các session hiện có.",
            "Giám sát luồng, không phải endpoint: refresh replay, các lần đăng nhập từ thiết bị mới, các đợt tăng vọt tỷ lệ thất bại và các lần đổi email hoặc mật khẩu sau một lần đăng nhập từ thiết bị mới, và chứng minh từng biện pháp kiểm soát bằng một bài kiểm thử hoặc một buổi diễn tập.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP Session Management Cheat Sheet: làm mới session ID, session fixation, ghi log - cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html",
            "RFC 9700, Best Current Practice for OAuth 2.0 Security: mục 4.14 (bảo vệ refresh token và replay) - datatracker.ietf.org/doc/html/rfc9700",
            "RFC 6265, HTTP State Management Mechanism: mục 8 (các cân nhắc về bảo mật) - datatracker.ietf.org/doc/html/rfc6265",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết bản rà soát mối đe dọa cho luồng đăng nhập của một dự án bạn biết: vẽ sequence diagram (trình duyệt, API, database, mail, hỗ trợ) gồm cả quên mật khẩu, đổi email, refresh và đăng xuất, rồi điền vào bảng ở mục 5 với một hàng cho mỗi mối đe dọa, một chủ sở hữu và một quyết định. Với mỗi ô \"làm sao chúng ta biết\" đang ghi nothing, hãy viết event bạn sẽ thêm và truy vấn sẽ cảnh báo dựa trên nó."),
    ],
});
