// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Access token thời hạn ngắn: ký, hết hạn & lệch đồng hồ",
    description:
        "Một đợt pentest API của CodeDev tìm ra hai lỗ hổng trong bộ xác minh access token viết tay: nó chấp nhận một token có header ghi \"alg\":\"none\" mà không có chữ ký nào, và bộ ký ghi exp theo mili giây, nên mọi token có hiệu lực hàng chục nghìn năm. Bạn sẽ học một JWT HS256 dạng compact gồm những gì, vì sao header là dữ liệu đầu vào của kẻ tấn công, thứ tự kiểm tra mà một bộ xác minh phải tuân theo (định dạng, allowlist thuật toán, kiểm tra chữ ký trong thời gian hằng định, claim, issuer, audience, thời gian sống, hết hạn với một leeway nhỏ cho lệch đồng hồ), và cách chứng minh từng bước bằng một đồng hồ giả.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev (NestJS API, access token HS256)",
        problem:
            "Báo cáo pentest bên ngoài cho api.codedev.test liệt kê phát hiện CD-SEC-14 ở mức critical: một token có header {\"alg\":\"none\"}, một payload đã bị sửa để ghi tài khoản admin u_1 và một chữ ký rỗng được GET /admin/users chấp nhận với 200 OK. Cùng báo cáo đó ghi ở mức medium rằng một token bình thường của người học decode ra exp bằng 1793006100000. Thời gian sống của access token đã được rút xuống 15 phút vào tuần trước đó, sau sự cố token 30 ngày ở bài 1.1.",
    },

    content: [
        h2("1. Sự cố: một bộ xác minh để token tự quyết định"),
        p("Bộ xác minh được viết tay, \"vì dùng một thư viện cho một thuật toán thì có vẻ quá mức cần thiết\". Nó ngắn, và gần như dòng nào cũng có vấn đề:"),
        code("typescript", `
// auth/hs256.ts - the version the pentest found
verify(token: string): AccessClaims {
    const [h, p, s] = token.split(".");
    const header = JSON.parse(Buffer.from(h, "base64url").toString());
    const payload = JSON.parse(Buffer.from(p, "base64url").toString());

    if (header.alg === "none") return payload;            // "for local testing"

    const expected = createHmac("sha256", this.secret).update(\`\${h}.\${p}\`).digest("base64url");
    if (s !== expected) throw new UnauthorizedException("bad_signature");
    if (payload.exp <= Date.now() / 1000) throw new UnauthorizedException("token_expired");
    return payload;
}

sign(userId: string): string {
    const now = Date.now();
    const payload = { sub: userId, iat: Math.floor(now / 1000), exp: now + 15 * 60 * 1000 };   // ms!
    // ...
}`, "hs256.ts"),
        p("Giá trị `alg` đến từ token, và token đến từ bất kỳ ai gửi request. Một nhánh code tin vào nó cho phép kẻ tấn công tắt việc kiểm tra chữ ký. Và bộ ký trộn lẫn đơn vị: `iat` theo giây, `exp` theo mili giây. Bộ xác minh so `exp` với giây, nên `exp` luôn lớn hơn hiện tại khoảng một nghìn lần, và chưa token nào từ bộ ký này từng hết hạn. Rút thời gian sống xuống 15 phút trên thực tế không thay đổi gì."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Một token không ký không cần key, chỉ cần mã hóa base64url. Request của pentester, dựng lại trong shell:"),
        code("bash", `
b64url() { printf '%s' "$1" | base64 -w0 | tr '+/' '-_' | tr -d '='; }

HEADER=$(b64url '{"alg":"none","typ":"JWT"}')
PAYLOAD=$(b64url '{"sub":"u_1","iat":1793005200,"exp":1793006100,"iss":"https://api.codedev.test","aud":"codedev-web"}')

curl -s -o /dev/null -w '%{http_code}\\n' https://api.codedev.test/admin/users \\
  -H "Authorization: Bearer $HEADER.$PAYLOAD."
200`, "terminal"),
        p("Với phát hiện thứ hai, hãy decode payload của bất kỳ token thật nào và so sánh hai claim thời gian. Chúng phải chênh nhau đúng 900, tức thời gian sống 15 phút:"),
        code("text", `
{"sub":"u_1042","iat":1793005200,"exp":1793006100000,"iss":"https://api.codedev.test","aud":"codedev-web"}

exp - iat = 1791213094800   (expected 900)`, "decoded payload"),
        p("Một chữ ký hợp lệ trên token này chỉ chứng minh rằng API đã viết ra nó. API đã viết sai con số."),

        h2("3. Một token HS256 dạng compact là gì"),
        p("Một JWT ở dạng compact (RFC 7519, dùng JWS từ RFC 7515) là ba chuỗi base64url nối với nhau bằng dấu chấm: `header.payload.signature`. base64url là bảng chữ cái base64 an toàn cho URL (`A-Z a-z 0-9 - _`) không có padding `=` (RFC 4648, mục 5). Nó là một cách mã hóa (encoding), không phải mã hóa bảo mật (encryption): ai cũng đọc được các claim, nên đừng bao giờ đặt thứ gì bí mật vào đó."),
        bullets([
            "**Header:** `{\"alg\":\"HS256\",\"typ\":\"JWT\"}`. `alg` nêu tên thuật toán mà *bên gửi* tuyên bố đã dùng.",
            "**Payload:** các claim. `sub` (người dùng), `iat` và `exp` dưới dạng NumericDate, tức là số **giây** tính từ 1970-01-01 UTC (RFC 7519, mục 2), `iss` (ai cấp nó) và `aud` (nó dành cho ai: một chuỗi hoặc một mảng chuỗi).",
            "**Signature:** với HS256, là HMAC-SHA256 với một secret dùng chung trên chính xác đoạn text ASCII `header.payload`, được mã hóa base64url. Đổi một ký tự của header hoặc payload thì HMAC thay đổi hoàn toàn.",
        ]),
        h3("Header là dữ liệu đầu vào của kẻ tấn công"),
        p("RFC 8725, tài liệu JWT Best Current Practices, mở đầu danh sách tấn công bằng chính kiểu này: một bộ xác minh để token chọn thuật toán có thể bị bảo dùng `none`, hoặc, với key bất đối xứng, coi một public key là một secret HMAC. Quy tắc của nó là bộ xác minh quyết định nó chấp nhận thuật toán nào cho một key, và kiểm tra rằng header nêu đúng thuật toán đó (mục 3.1). Với access token của CodeDev, allowlist có một mục, `HS256`, được so sánh chính xác: `none`, `HS512`, `RS256`, `hs256` và một `alg` bị thiếu đều bị từ chối."),
        h3("Thứ tự kiểm tra"),
        p("Không gì trong payload có ý nghĩa cho tới khi chữ ký được xác minh, nên thứ tự là quan trọng:"),
        numbered([
            "**Định dạng.** Đúng ba phần, mỗi phần là base64url chặt, và header cùng payload decode ra object JSON. `Buffer.from(text, \"base64url\")` của Node dễ dãi (nó bỏ qua những ký tự nó không biết), nên hãy kiểm tra text trước khi decode.",
            "**Thuật toán.** `header.alg` phải chính xác là `HS256`.",
            "**Chữ ký.** Tính lại HMAC trên text `header.payload` nhận được và so sánh nó với chữ ký nhận được trong thời gian hằng định (bên dưới).",
            "**Claim.** Kiểu dữ liệu trước (`sub` là chuỗi không rỗng, `iat` và `exp` là số nguyên, `exp` sau `iat`), rồi `iss` và `aud` so với các giá trị API này mong đợi (RFC 8725, mục 3.8 và 3.9): một token được tạo cho service chấm bài không được mở được API.",
            "**Thời gian sống.** `exp - iat` không được vượt quá thời gian sống bạn cấp (900 giây). Chỉ một dòng này đã có thể biến bug mili giây thành một bài kiểm thử thất bại ngay từ ngày đầu.",
            "**Thời gian, với một leeway nhỏ.** Hết hạn khi `now >= exp + leeway`; chưa có hiệu lực khi `iat > now + leeway`.",
        ]),
        h3("So sánh chữ ký trong thời gian hằng định"),
        p("`s !== expected` dừng ở ký tự khác nhau đầu tiên, nên một chữ ký sai bắt đầu bằng những ký tự đúng mất lâu hơn một chút để bị từ chối. Khai thác điều đó qua mạng thì khó, nhưng ngăn nó chỉ cần một lời gọi: `crypto.timingSafeEqual(a, b)` so sánh hai buffer trong thời gian chỉ phụ thuộc vào độ dài của chúng. Nó throw khi độ dài khác nhau, nên hãy kiểm tra độ dài trước. Hãy so sánh **text base64url**, không phải các byte đã decode: một HMAC 32 byte chiếm 43 ký tự base64url, và ký tự cuối mang 2 bit không dùng. Một bộ decode dễ dãi ánh xạ nhiều ký tự cuối khác nhau về cùng các byte, nên một phép so sánh byte chấp nhận những token không phải là text bạn đã ký."),
        h3("Lệch đồng hồ và leeway"),
        p("RFC 7519 cho phép bộ xác minh có \"một khoảng leeway nhỏ, thường không quá vài phút\" khi kiểm tra `exp` (mục 4.1.4). Leeway (khoảng dung sai) dành cho đồng hồ của các server cấp và xác minh token, mà NTP giữ chúng lệch nhau trong khoảng từ vài mili giây tới vài giây. 30 giây là quá đủ. Nó không dành cho đồng hồ của trình duyệt, thứ không tham gia vào việc xác minh, và mỗi giây leeway là một giây cộng thêm vào tuổi thọ của mọi token bị đánh cắp hoặc bị thu hồi: với token 15 phút, một leeway 10 phút là một khoảng thời gian dài hơn 66%."),
        callout("info", "Khi nào không nên tự viết thứ này, và khi nào không nên dùng HS256",
            "Trên production, hãy dùng một thư viện được bảo trì với mọi option được ghim, như ở mục 4. Bạn lắp ráp bộ xác minh trong bài này để hiểu mỗi option bảo vệ trước điều gì, và để nhận ra một bộ viết tay khi review. Và HS256 nghĩa là mọi service xác minh được token cũng tạo được token, vì chúng dùng chung secret. Điều đó ổn với một API tự cấp và tự xác minh token của mình. Nếu bộ chấm bài và bảng xếp hạng chạy như những deployment riêng, kém tin cậy hơn, hãy ký bằng một thuật toán bất đối xứng (EdDSA hoặc ES256) để chúng chỉ giữ một public key."),

        challenge("chal_quiz_nas_131"),

        h2("4. Ví dụ chi tiết: thiết lập trên production"),
        p("API ký và xác minh bằng `jose`, một đồng hồ được inject và mọi phép kiểm tra được nêu tên tường minh. Key là 32 byte ngẫu nhiên lấy từ kho secret; RFC 7518 (mục 3.2) yêu cầu key HS256 có ít nhất 256 bit."),
        code("typescript", `
// auth/access-tokens.ts
import { SignJWT, jwtVerify } from "jose";

const ISSUER = "https://api.codedev.test";
const AUDIENCE = "codedev-web";
const LIFETIME_S = 15 * 60;

export class AccessTokens {
    constructor(private readonly key: Uint8Array, private readonly clock: Clock) {}   // key: 32 random bytes

    sign(userId: string): Promise<string> {
        const now = this.clock.nowSeconds();                   // seconds, never Date.now()
        return new SignJWT({})
            .setProtectedHeader({ alg: "HS256", typ: "JWT" })
            .setSubject(userId)
            .setIssuedAt(now)
            .setExpirationTime(now + LIFETIME_S)
            .setIssuer(ISSUER)
            .setAudience(AUDIENCE)
            .sign(this.key);
    }

    async verify(token: string): Promise<string> {
        const { payload } = await jwtVerify(token, this.key, {
            algorithms: ["HS256"],                             // the allowlist: never read from the token
            issuer: ISSUER,
            audience: AUDIENCE,
            clockTolerance: 30,                                // seconds of leeway
            maxTokenAge: LIFETIME_S + 30,                      // rejects an iat too far in the past
            currentDate: new Date(this.clock.nowSeconds() * 1000),
        });
        return payload.sub!;
    }
}`, "access-tokens.ts"),
        p("Bài tập viết tay cùng những phép kiểm tra đó, theo thứ tự ở mục 3, với một điểm khác so với `jose`: nó từ chối mọi token có `exp - iat` dài hơn thời gian sống bạn cấp, đúng là phép kiểm tra bắt được bug mili giây. Bộ khung của bộ xác minh:"),
        code("typescript", `
function verifyToken(token: string, secret: string, options: VerifyOptions, now: number): VerifyResult {
    // 1. three parts, strict base64url, header and payload decode to JSON objects  -> "malformed"
    // 2. header.alg is exactly "HS256"                                             -> "unsupported alg"
    // 3. expected signature text vs received, timingSafeEqual after a length check -> "bad signature"
    // 4. claim types, then iss, aud, lifetime, expiry and iat with the leeway
}`),
        challenge("chal_coding_nas_132"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Unit test với đồng hồ giả tại các biên.** Với leeway 30 giây: `now = exp + 29` qua, `now = exp + 30` thất bại; `iat = now + 30` qua, `iat = now + 31` thất bại. Biên là nơi các phép so sánh lệch một đơn vị ẩn nấp.",
            "**Token tấn công trong bộ kiểm thử.** `alg: none` với chữ ký rỗng, `HS512`, một payload bị sửa sau khi ký, một chữ ký có ký tự cuối bị đổi, một token ký bằng key khác, và một token cho audience khác. Mỗi cái phải bị từ chối với lý do riêng của nó.",
            "**Decode thứ API cấp ra.** Một bài kiểm thử ký một token qua service thật và assert `exp - iat === 900` trên payload đã decode, theo giây. Bài này lẽ ra đã bắt được sự cố.",
            "**Log lý do, không bao giờ log token.** Đếm số 401 theo lý do (`expired`, `bad_signature`, `unsupported_alg`). `unsupported_alg` tăng vọt là có người đang dò; `expired` tăng vọt ngay sau một lần deploy là vấn đề về đồng hồ hoặc đơn vị.",
            "**Kiểm tra đồng hồ của server.** `chronyc tracking` hoặc `timedatectl` trên mỗi host API cho thấy độ lệch so với NTP; nó phải thấp hơn nhiều so với leeway của bạn.",
        ]),

        h2("6. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Chọn thuật toán từ header.** Bất kỳ `if (header.alg === ...)` nào làm thay đổi cách kiểm tra chữ ký. Cách nhận ra: dùng token kiểm thử `alg: none`, hoặc khi review: thuật toán được phép phải là một hằng số.",
            "**Mili giây trong exp hoặc iat.** `Date.now()` ở bất kỳ đâu gần một token. Cách nhận ra: decode một token (số 13 chữ số thay vì 10), hoặc dùng phép kiểm tra thời gian sống.",
            "**So sánh chữ ký bằng `===` hoặc sau khi decode.** Cách nhận ra khi review: phép so sánh phải là `timingSafeEqual` trên text của chữ ký, có kiểm tra độ dài trước, và một bài kiểm thử với ký tự cuối bị đổi phải thất bại.",
            "**Một leeway lớn để che một bug của client.** Leeway vài phút \"vì một số người dùng bị 401\". Cách nhận ra: hỏi xem đồng hồ nào sai, đồng hồ server được sửa bằng NTP, đồng hồ client hoàn toàn không tham gia vào việc xác minh.",
            "**Không kiểm tra `aud` và `iss`.** Một token được tạo cho một service khác của cùng công ty mở được API này. Cách nhận ra: dùng một token kiểm thử cho audience khác.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Một JWT HS256 dạng compact là `base64url(header).base64url(payload).base64url(HMAC)`; ai cũng đọc được nó, chỉ người giữ key mới tạo ra được nó, và header là dữ liệu đầu vào của kẻ tấn công.",
            "Xác minh theo một thứ tự cố định: định dạng, một thuật toán trong allowlist, một phép so sánh text chữ ký trong thời gian hằng định, kiểu của claim, issuer, audience, thời gian sống, rồi hết hạn với leeway tính bằng giây, không phải phút.",
            "NumericDate tính bằng giây: hãy inject đồng hồ, kiểm tra `exp - iat` so với thời gian sống bạn cấp, và chứng minh mọi quy tắc bằng đồng hồ giả và token tấn công trong các bài kiểm thử.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 7519, JSON Web Token: mục 2 (NumericDate) và mục 4.1 (các registered claim, leeway cho exp) - datatracker.ietf.org/doc/html/rfc7519",
            "RFC 8725, JSON Web Token Best Current Practices: mục 3.1 (xác minh thuật toán), 3.8 (issuer và subject) và 3.9 (audience)",
            "RFC 7515 (JWS compact serialization), RFC 7518 mục 3.2 (kích thước key HMAC) và RFC 4648 mục 5 (base64url)",
            "Tài liệu Node.js: crypto.createHmac và crypto.timingSafeEqual",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy bộ xác minh token của một service bạn phụ trách, hoặc các option bạn truyền cho thư viện JWT của nó, và viết một bài kiểm thử cho mỗi token tấn công ở mục 5. Sau đó ghi ra, cạnh mỗi option thư viện bạn đã set, nó thay thế dòng nào trong bộ xác minh viết tay của bạn. Dòng nào không có option tương ứng là một phép kiểm tra mà service của bạn không thực hiện."),
    ],
});
