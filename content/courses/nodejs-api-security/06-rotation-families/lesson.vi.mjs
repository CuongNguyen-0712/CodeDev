// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Refresh token rotation với token family",
    description:
        "Một người học đăng nhập trên một máy tính dùng chung ở phòng lab của trường đại học vào tháng 3 vẫn còn đăng nhập ở đó vào tháng 10, vì mỗi lần refresh lại đẩy thời hạn về phía trước. Bạn sẽ học refresh token rotation theo cách RFC 9700 mô tả: một lần đăng nhập là một token family, mỗi lần refresh thay token và ghi lại replaced_by, một idle timeout kết thúc một family không ai dùng, và một thời gian sống tuyệt đối kết thúc mọi family, dù hoạt động tới đâu. Bạn sẽ dựng nó với những kết quả chính xác, kiểm thử được và kiểm chứng nó bằng SQL trên bảng token.",

    scenario: {
        role: "Lập trình viên backend trong team auth của CodeDev",
        problem:
            "Ticket hỗ trợ CS-5521: một sinh viên ở một trường đại học đối tác mở https://app.codedev.test trên một máy tính phòng lab vào tháng 10 và thấy mình đang đăng nhập dưới tên một sinh viên khác, u_lan, cùng với tiến độ, các bài nộp và tùy chọn thanh toán đã lưu của anh ấy. Lần cuối u_lan gõ mật khẩu trên máy đó là ngày 2 tháng 3. Trình duyệt của phòng lab giữ cookie, một job đồng bộ theo lịch trên máy gọi API vài ngày một lần, và mỗi lần refresh cho session thêm 14 ngày. Hash (bài 2.1) và rotation (bài 2.2) đã chạy trên production; không gì từng kết thúc một lần đăng nhập cứ tiếp tục refresh.",
    },

    content: [
        h2("1. Sự cố: một session không bao giờ kết thúc"),
        p("Lưu dưới dạng hash bảo vệ bảng, và rotation khiến mỗi token bị sao chép chỉ dùng được một lần. Cả hai không trả lời một câu hỏi khác: **một lần đăng nhập được phép kéo dài bao lâu?** Đây là lần đăng nhập của u_lan trên máy tính phòng lab, đọc thẳng từ bảng token:"),
        code("sql", `
SELECT family_id, device_id, min(created_at) AS signed_in, max(created_at) AS last_refresh,
       max(expires_at) AS valid_until, count(*) AS tokens
FROM auth.refresh_tokens
WHERE user_id = 'u_lan'
GROUP BY family_id, device_id;

 family_id | device_id     | signed_in        | last_refresh     | valid_until      | tokens
-----------+---------------+------------------+------------------+------------------+-------
 fam_3120  | lab-pc-b114   | 2026-03-02 07:41 | 2026-10-25 21:13 | 2026-11-08 21:13 |    412
 fam_8807  | phone-pixel7  | 2026-10-20 18:02 | 2026-10-26 07:30 | 2026-11-09 07:30 |     19`, "psql, production read replica"),
        p("Mọi token trong `fam_3120` có hiệu lực đúng 14 ngày, nên một người review code sẽ nói \"token hết hạn sau hai tuần\". Truy vấn thì nói khác: một lần đăng nhập đã kéo dài gần tám tháng và còn hiệu lực thêm hai tuần nữa. 14 ngày được tính từ **lần refresh cuối**, không phải từ lần đăng nhập."),

        h2("2. Đọc bằng chứng: hai đồng hồ, thiếu mất một"),
        p("Code refresh sinh ra bảng này tính một thời hạn:"),
        code("typescript", `
// release 42: rotation is in place, the lifetime slides forever
const next = await this.tokens.insert({
    familyId: row.familyId, userId: row.userId, deviceId: row.deviceId,
    tokenHash: sha256Hex(newToken),
    createdAt: now,
    expiresAt: now + IDLE_TIMEOUT_MS,          // 14 days from now, every time
});`, "token.service.ts"),
        p("Một session cần hai giới hạn, và OWASP Session Management Cheat Sheet nêu tên cả hai:"),
        bullets([
            "**Idle timeout:** một lần đăng nhập được phép không dùng tới trong bao lâu. Một laptop nằm trong ngăn kéo ba tuần không nên thức dậy mà vẫn đang đăng nhập. Trên CodeDev: 14 ngày.",
            "**Absolute timeout:** một lần đăng nhập được phép kéo dài bao lâu, dù nó hoạt động tới đâu. Nó buộc phải có một lần xác thực thật theo định kỳ, đó là thời điểm duy nhất người dùng chứng minh họ vẫn là người dùng đó. Trên CodeDev: 30 ngày.",
        ]),
        p("Code ở trên có cái thứ nhất mà không có cái thứ hai. Bản sửa không phải là một idle timeout ngắn hơn - một job đồng bộ refresh ba ngày một lần vô hiệu hóa mọi idle timeout. Bản sửa là một deadline không dịch chuyển."),

        h2("3. Ý tưởng cốt lõi: một token family là một lần đăng nhập"),
        p("Hãy cho mỗi lần đăng nhập một danh tính riêng: **family**. `login` tạo một family cùng token đầu tiên của nó. Mỗi lần refresh thành công thêm token tiếp theo vào cùng family và cho token được đưa ra nghỉ hưu. Family là thứ người dùng hình dung là \"đã đăng nhập trên máy tính phòng lab\"; từng token riêng lẻ chỉ là chiếc chìa khóa hiện tại của nó."),
        bullets([
            "**Một token còn sống cho mỗi family.** Hàng được đưa ra nhận `used_at = now()` và `replaced_by = <new id>`; hàng mới là hàng duy nhất refresh được lần sau. Lần theo `replaced_by` từ hàng đầu tiên sẽ đi qua toàn bộ lịch sử của lần đăng nhập.",
            "**Đồng hồ idle khởi động lại ở mỗi lần refresh.** `expires_at` của token mới là `now + idle timeout`.",
            "**Đồng hồ tuyệt đối không bao giờ khởi động lại.** Nó bắt đầu tại `created_at` của token đầu tiên trong family, và `expires_at` của mọi token mới bị đặt trần ở `family start + absolute lifetime`. Gần cuối đời của family, các token cuối cùng đều hết hạn tại cùng một thời điểm.",
            "**Một lần login mới là một family mới.** Đăng nhập lại trên cùng thiết bị không kéo dài thứ gì: nó bắt đầu 30 ngày mới với một lần kiểm tra mật khẩu mới, và đó chính là mục đích.",
        ]),
        p("RFC 9700 (mục 4.14.2) mô tả refresh token rotation cho các public client như trình duyệt và app di động: server cấp một refresh token mới ở mỗi lần refresh, vô hiệu hóa token trước đó và giữ mối quan hệ giữa chúng. Mối quan hệ đó là family. Lợi ích của nó đến ở bài tiếp theo: nếu một token đã nghỉ hưu được đưa ra lần nữa, thì hoặc người dùng hoặc một kẻ tấn công đang giữ một bản sao, và server có thể thu hồi cả family. Trong bài này, một token đã nghỉ hưu chỉ đơn giản bị từ chối với `used`."),
        h3("Khi rotation không phải là công cụ phù hợp"),
        bullets([
            "**Confidential client** (một app phía server giữ refresh token trong backend của chính nó và xác thực với token endpoint) ít cần rotation hơn: một token bị đánh cắp vô dụng nếu không có thông tin xác thực của client. RFC 9700 nêu refresh token ràng buộc với bên gửi (sender-constrained, ví dụ bằng DPoP hoặc mutual TLS) là lựa chọn thay thế cho rotation.",
            "**Rotation làm lộ rõ concurrency.** Hai tab refresh cùng một lúc đưa ra cùng một token; một tab thắng và tab kia nhận `used`. Đó là một vấn đề thật với một bản sửa thật (bài 3.2), không phải lý do để ngừng rotate.",
            "**Thời gian sống tuyệt đối là một quyết định sản phẩm.** 30 ngày nghĩa là mọi người học gõ mật khẩu ít nhất một lần mỗi tháng. Một app ngân hàng chọn vài giờ; một app đọc sách có thể chọn 90 ngày. Hãy ghi con số đó ra kèm lý do, và đừng để \"remember me\" lặng lẽ biến nó thành vô hạn.",
        ]),

        challenge("chal_quiz_nas_231"),

        h2("4. Một trace với các thiết lập của CodeDev"),
        p("Idle timeout 14 ngày, thời gian sống tuyệt đối 30 ngày, một người học trên một điện thoại. Thời gian là số ngày sau lần đăng nhập:"),
        code("text", `
d0   login              rt_1  expires d14              family fam_1 until d30
d6   refresh rt_1  ok   rt_2  expires d20              rt_1 used, replaced_by rt_2
d12  refresh rt_2  ok   rt_3  expires d26              rt_2 used, replaced_by rt_3
d13  refresh rt_2       used                           (a retired token; nothing changes)
d18  refresh rt_3  ok   rt_4  expires d30 (capped)     min(d18 + 14, d0 + 30) = d30
d24  refresh rt_4  ok   rt_5  expires d30 (capped)
d30  refresh rt_5       family_expired                 the family ends; the learner signs in again
d30  login              rt_6  expires d44              new family fam_2 until d60`, "rotation trace"),
        p("Có hai chi tiết quan trọng với câu trả lời của API. Tại d30, thời hạn của chính token cũng đã qua, nhưng câu trả lời hữu ích là `family_expired`: client nên đưa người học tới trang đăng nhập với \"session của bạn đã kết thúc\", không phải \"bạn đã vắng mặt quá lâu\". Và một family không ai đụng tới trong 14 ngày kết thúc với `idle_timeout` từ rất lâu trước d30."),

        h2("5. Ví dụ chi tiết: rotation bằng SQL"),
        p("Bảng từ bài 2.1 đã có mọi cột mà rotation cần. Điểm bắt đầu của family là `created_at` sớm nhất trong family; với index trên `family_id` thì đó là một lần lookup rẻ:"),
        code("sql", `
-- refresh: one transaction per request; $1 = sha256 of the presented token (hex)
BEGIN;

SELECT t.id, t.family_id, t.user_id, t.device_id, t.token_hash, t.expires_at, t.used_at, t.revoked_at,
       f.started_at
FROM   auth.refresh_tokens t
CROSS  JOIN LATERAL (SELECT min(created_at) AS started_at
                     FROM auth.refresh_tokens WHERE family_id = t.family_id) f
WHERE  t.token_hash = $1;

-- in the service, in this order: revoked -> used -> now() >= started_at + 30 days -> now() >= expires_at

INSERT INTO auth.refresh_tokens (id, family_id, user_id, device_id, token_hash, created_at, expires_at)
VALUES ($2, $3, $4, $5, $6, now(),
        least(now() + interval '14 days', $7::timestamptz + interval '30 days'));   -- $7 = started_at

UPDATE auth.refresh_tokens
SET    used_at = now(), replaced_by = $2
WHERE  id = $8 AND used_at IS NULL;                                                  -- $8 = presented row

COMMIT;`, "refresh.sql"),
        bullets([
            "**Insert trước, rồi mới đánh dấu hàng cũ.** `replaced_by` tham chiếu `auth.refresh_tokens(id)`, nên hàng mới phải tồn tại trước khi hàng cũ trỏ được tới nó.",
            "**`AND used_at IS NULL` là một chốt chặn, không phải để trang trí.** Nếu hai request với cùng token qua được các phép kiểm tra cùng một lúc, chỉ một lệnh `UPDATE` thay đổi một hàng. Service phải kiểm tra số hàng và rollback bên thua; bài 3.2 dựng compare-and-swap đó một cách đàng hoàng.",
            "**Đừng bao giờ tin đồng hồ của client.** `now()` là đồng hồ của database server (hoặc một đồng hồ được inject trong kiểm thử). Client chỉ nhận `expires_at` để biết khi nào cần refresh.",
            "**Việc dọn dẹp phải xóa cả family.** Nếu một job hằng đêm xóa từng hàng cũ đã dùng, `min(created_at)` dịch về phía trước và family âm thầm có thêm thời gian sống. Chỉ xóa những family đã qua deadline: `DELETE FROM auth.refresh_tokens WHERE family_id IN (SELECT family_id FROM auth.refresh_tokens GROUP BY family_id HAVING min(created_at) < now() - interval '30 days');`. Những team cần dọn dẹp theo từng hàng thì lưu điểm bắt đầu trong một bảng `auth.token_families` riêng.",
        ]),
        p("Service bao quanh SQL đó trả về một kết quả chính xác cho mỗi request - `ok` kèm token mới và cả hai deadline, hoặc `malformed`, `unknown`, `revoked`, `used`, `family_expired` hay `idle_timeout` - và không thay đổi gì khi nó từ chối. Bài tập yêu cầu bạn viết service đó với một kho lưu trữ trong bộ nhớ và một đồng hồ được inject."),

        h2("6. Cách kiểm chứng rotation trên production"),
        p("Mỗi quy tắc của thiết kế là một truy vấn phải không trả về hàng nào. Hãy chạy chúng sau lần deploy và giữ chúng làm các phép kiểm tra theo lịch có cảnh báo:"),
        code("sql", `
-- 1. no family outlives the absolute lifetime
SELECT family_id FROM auth.refresh_tokens
GROUP BY family_id
HAVING max(expires_at) > min(created_at) + interval '30 days';

-- 2. at most one live token per family
SELECT family_id, count(*) FROM auth.refresh_tokens
WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > now()
GROUP BY family_id HAVING count(*) > 1;

-- 3. every used token points to its successor in the same family
SELECT t.id FROM auth.refresh_tokens t
LEFT JOIN auth.refresh_tokens n ON n.id = t.replaced_by
WHERE t.used_at IS NOT NULL AND (n.id IS NULL OR n.family_id <> t.family_id);`, "rotation invariants"),
        p("Trong kiểm thử, cùng các quy tắc đó đúng với một đồng hồ giả: đưa một family qua nhiều lần refresh, đẩy đồng hồ tới một mili giây trước và đúng tại mỗi deadline, rồi dump kho lưu trữ ở cuối. Với chính sự cố, hãy chạy lại truy vấn ở mục 1: sau bản sửa, không family nào có `valid_until` muộn hơn `signed_in` quá 30 ngày."),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Thời hạn trượt không có mức trần.** `expiresAt = now + idle` và không có gì khác. Cách nhận ra: truy vấn bất biến số 1 trả về hàng, và bảng family có những family già hơn thời gian sống tuyệt đối.",
            "**Tính thời gian sống tuyệt đối từ token được đưa ra.** `row.createdAt + 30 days` khởi động lại ở mỗi lần refresh, tức là cùng một bug với một con số dài hơn. Cách nhận ra: một bài kiểm thử refresh 6 ngày một lần không bao giờ tới `family_expired`.",
            "**Một family mới ở mỗi lần refresh.** Lịch sử bị mất, điểm bắt đầu của family dịch chuyển, và cơ chế phát hiện replay ở bài tiếp theo không có gì để thu hồi. Cách nhận ra: `family_id` khác nhau giữa một hàng và hàng trong `replaced_by` của nó.",
            "**Kiểm tra idle trước family.** Gần cuối đời của một family, cả hai deadline đều đã qua, và người dùng được báo là họ không hoạt động trong khi session của họ kết thúc theo chính sách. Cách nhận ra: một bài kiểm thử tại đúng `family start + absolute lifetime` mong đợi `family_expired`.",
            "**Chấp nhận một token đã dùng như một lần thành công.** Nếu thiếu phép kiểm tra used, một token cũ tạo ra một token còn sống thứ hai trong cùng family. Cách nhận ra: truy vấn bất biến số 2 trả về một family có hai token còn sống.",
        ]),

        h2("8. Bài tập: rotation với token family"),
        p("Viết `login` và `refresh` với một idle timeout và một thời gian sống tuyệt đối của family. Các bài kiểm thử đưa nhiều người dùng và thiết bị qua một đồng hồ giả: các chuỗi refresh, một lần login thứ hai trên cùng thiết bị, một admin thu hồi một family, các token đã nghỉ hưu được đưa ra lần nữa, các session bị bỏ không và các family tới deadline trong khi vẫn đang hoạt động. Mọi kết quả được in ra, rồi tới toàn bộ kho lưu trữ."),
        challenge("chal_coding_nas_232"),

        h2("9. Tóm tắt"),
        bullets([
            "Một family là một lần đăng nhập trên một thiết bị. Mỗi lần refresh thay token được đưa ra bằng một token mới trong cùng family và ghi lại `used_at` và `replaced_by`; một lần login mới bắt đầu một family mới.",
            "Hai đồng hồ: idle timeout khởi động lại ở mỗi lần refresh, thời gian sống tuyệt đối bắt đầu tại token đầu tiên của family và đặt trần cho mọi `expires_at` mới. Không có mức trần đó, một lần đăng nhập cứ tiếp tục refresh sẽ không bao giờ kết thúc.",
            "Kiểm chứng bằng các bất biến: không family nào sống lâu hơn thời gian sống của nó, nhiều nhất một token còn sống cho mỗi family, mọi token đã dùng trỏ tới một token kế nhiệm trong family của nó. Hãy kiểm thử các deadline với một đồng hồ giả tại một mili giây trước và đúng tại mỗi deadline.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9700, Best Current Practice for OAuth 2.0 Security, mục 4.14.2 (refresh token rotation, refresh token sender-constrained, hết hạn sau thời gian không hoạt động) - datatracker.ietf.org/doc/html/rfc9700",
            "OWASP Session Management Cheat Sheet: idle timeout và absolute timeout - cheatsheetseries.owasp.org",
            "Tài liệu PostgreSQL: LATERAL subqueries, least()",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn idle timeout và thời gian sống tuyệt đối cho ba client của CodeDev - web app, app di động và admin console - và viết một câu lập luận cho mỗi con số. Sau đó chạy ba truy vấn bất biến ở mục 6 trên một bản sao của bảng session hoặc bảng token trong dự án của chính bạn và xem hôm nay nó sẽ không đạt truy vấn nào."),
    ],
});
