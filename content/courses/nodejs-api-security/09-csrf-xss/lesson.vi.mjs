// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "CSRF & XSS: cookie và token bảo vệ được gì và không bảo vệ được gì",
    description:
        "Một đợt pentest web app của CodeDev tìm ra hai cách để đổi email của một người học: một form trên site khác mà trình duyệt gửi đi kèm cookie session, và một script giấu trong một bình luận của bài học. Câu trả lời đầu tiên của team là \"cookie của chúng ta là HttpOnly\". Bạn sẽ học SameSite chặn được gì và không chặn được gì, cách CSRF token, double-submit cookie và phép kiểm tra Origin bảo vệ các POST xác thực bằng cookie, vì sao HttpOnly không ngăn XSS hành động thay người dùng, những đánh đổi thật giữa một token trong localStorage và một cookie, và những điều cơ bản về Content-Security-Policy giúp hạn chế một script bị chèn vào.",

    scenario: {
        role: "Lập trình viên backend trong team đăng nhập, nền tảng học CodeDev",
        problem:
            "Báo cáo pentest từ bên ngoài cho https://app.codedev.test liệt kê hai phát hiện mức high. F-1: một trang trên site khác đổi email của một người học đang đăng nhập thông qua POST /settings/email. F-2: một bình luận của bài học chứa HTML chạy một script làm đúng việc đó. Khi email đã bị đổi, người kiểm thử dùng \"Quên mật khẩu\" và chiếm tài khoản. Trong thread phân loại, F-2 ban đầu được đánh dấu \"low: cookie session của chúng ta là HttpOnly, script không thể đánh cắp nó\". Bạn chịu trách nhiệm sửa cả hai.",
    },

    content: [
        h2("1. Sự cố: hai phát hiện, một lần đổi email"),
        p("Các trang cài đặt của web app được render phía server và xác thực bằng cookie session `sid` (bài 1.1). Đổi email là một POST. Đây là cách cookie được đặt khi đợt kiểm thử chạy, và lý do:"),
        code("text", `
Set-Cookie: sid=9f2c...; Path=/; HttpOnly; Secure; SameSite=None

# changed from SameSite=Lax in September (PR #1290 "keep learners signed in inside
# the code editor embedded on partner sites")`, "app.codedev.test response header"),
        p("Cả hai phát hiện kết thúc ở cùng một request. F-1 gửi nó từ một site khác; F-2 gửi nó từ chính trang của CodeDev. Chúng cần những cách phòng thủ khác nhau, và bản sửa cho cái này không có tác dụng gì với cái kia. Đó là điểm chính của bài này: biết chính xác mỗi header và mỗi token chặn được kiểu tấn công nào."),

        h2("2. Đọc bằng chứng"),
        p("Người kiểm thử đính kèm hai request đúng như server đã ghi log. Hãy so sánh các header mà trình duyệt tự thêm vào, thứ một script không thể giả mạo:"),
        code("text", `
# F-1: auto-submitting form on https://free-certs.example
POST /settings/email HTTP/1.1
Host: app.codedev.test
Origin: https://free-certs.example
Sec-Fetch-Site: cross-site
Sec-Fetch-Mode: navigate
Content-Type: application/x-www-form-urlencoded
Cookie: sid=9f2c...

email=owner%40free-certs.example                       -> 302 Found, email changed

# F-2: fetch() from a script in a lesson comment on https://app.codedev.test
POST /settings/email HTTP/1.1
Host: app.codedev.test
Origin: https://app.codedev.test
Sec-Fetch-Site: same-origin
Sec-Fetch-Mode: cors
Content-Type: application/json
Cookie: sid=9f2c...

{"email":"owner@free-certs.example"}                   -> 200 OK, email changed`, "api access log with request headers, staging"),
        bullets([
            "**F-1 là cross-site request forgery (CSRF).** Trình duyệt của người học gửi cookie vì request đi **tới** app.codedev.test. Ai khởi tạo request không quan trọng. `Origin` và `Sec-Fetch-Site` nói rõ rằng một site khác đã khởi tạo nó, và server không hề nhìn tới.",
            "**F-2 là cross-site scripting (XSS).** Request này không thể phân biệt với request của chính app: cùng origin, cùng cookie. HTML của bình luận được chèn bằng `innerHTML`, nên thuộc tính `onerror` của nó chạy như code bên trong trang của CodeDev.",
        ]),

        h2("3. CSRF: cookie đi theo đích đến"),
        p("Trình duyệt gắn cookie vào một request dựa trên nơi request đi tới, không dựa trên trang nào đã gửi nó. Bất kỳ site nào cũng có thể khiến trình duyệt của người học gửi một form POST hoặc tải một ảnh từ app.codedev.test. Nếu server coi \"có cookie\" là \"người học chủ ý làm việc này\", bất kỳ site nào cũng có thể hành động thay người học. CSRF chỉ liên quan tới những thông tin xác thực mà trình duyệt tự thêm vào: cookie và HTTP authentication. Một API chỉ chấp nhận `Authorization: Bearer ...` do JavaScript đặt thì không bị CSRF, vì một site khác không thể khiến trình duyệt thêm header đó."),
        h3("SameSite làm được gì"),
        bullets([
            "**`SameSite=Strict`**: cookie chỉ được gửi khi request đến từ cùng site. Ngay cả khi đi theo một liên kết từ email tới app.codedev.test, request cũng tới nơi mà không có cookie, nên trang đầu tiên trông như chưa đăng nhập.",
            "**`SameSite=Lax`**: cũng được gửi trong các lần điều hướng cấp cao nhất với một method an toàn, như bấm vào một liên kết (GET). Không được gửi trong các POST cross-site, iframe, ảnh hay fetch. Một mặc định tốt cho cookie session.",
            "**`SameSite=None`** (yêu cầu `Secure`): được gửi trong mọi request cross-site. Cần cho một cookie phải hoạt động bên trong một iframe cross-site, như trong PR #1290, và nó đưa CSRF trở lại toàn bộ.",
        ]),
        h3("SameSite không làm được gì"),
        bullets([
            "**Nó không biết gì về subdomain.** Một \"site\" là scheme cộng với registrable domain, nên `https://blog.codedev.test` và `https://app.codedev.test` là **cùng một site**. Một trang trên bất kỳ subdomain nào phục vụ nội dung của người dùng, hoặc bị kẻ tấn công chiếm, có thể gửi các request same-site kèm mọi cookie `Lax` và `Strict`.",
            "**Nó không bảo vệ GET.** `Lax` gửi cookie trong một lần điều hướng GET cấp cao nhất. Một GET thay đổi trạng thái (`/settings/email/confirm?email=...`) mở cửa cho bất kỳ liên kết nào.",
            "**Nó không phổ quát.** Các trình duyệt cũ và một số webview nhúng bỏ qua nó, và Chrome đã gửi các cookie **không có** thuộc tính SameSite trong các POST cross-site cấp cao nhất trong hai phút sau khi chúng được đặt (ngoại lệ \"Lax+POST\", thứ Chrome nói sẽ loại bỏ dần; hãy kiểm tra hành vi hiện tại). Một thuộc tính tường minh tránh được ngoại lệ đó, và một phép kiểm tra phía server thì hoàn toàn không phụ thuộc vào trình duyệt.",
        ]),
        h3("Phòng thủ phía server cho các POST xác thực bằng cookie"),
        p("Dùng SameSite làm lớp đầu tiên, và thêm ít nhất một phép kiểm tra do server kiểm soát, trên mọi method thay đổi trạng thái (POST, PUT, PATCH, DELETE):"),
        numbered([
            "**Kiểm tra `Origin`** (và `Sec-Fetch-Site`). Trình duyệt gửi `Origin` trong các request cross-origin và trong các POST same-origin; một trang không thể đổi nó. So sánh nó với một allowlist chính xác, như `https://app.codedev.test`, và từ chối mọi thứ khác. Nếu thiếu `Origin`, chỉ chấp nhận `Sec-Fetch-Site: same-origin`, còn không thì từ chối request.",
            "**Một CSRF token.** Synchronizer token là một giá trị ngẫu nhiên được lưu cùng session và đưa vào mọi form hoặc header của request; server so sánh chúng. Một biến thể stateless ký token bằng một key của server và ràng buộc nó với session id, nên một giá trị do subdomain khác cài vào không thể khớp. Một cookie \"double-submit\" đơn thuần chỉ so sánh một cookie với một header, không có ràng buộc đó, có thể bị đánh bại bởi một kẻ tấn công đặt được cookie cho codedev.test.",
            "**Một header tùy chỉnh trên các API JSON.** Một `fetch` cross-site thêm `X-CSRF-Token` hoặc gửi `Content-Type: application/json` cần một CORS preflight, và server không chấp thuận nó. Form HTML thì hoàn toàn không thêm được header.",
        ]),

        h2("4. XSS: HttpOnly giấu cookie, không giấu người dùng"),
        p("Một khi script của kẻ tấn công chạy bên trong https://app.codedev.test, nó là một phần của app. Trình duyệt không thể phân biệt request của nó với request của app, vì đó chính là request của app. Bình luận phân loại về F-2 đúng ở một điểm và sai ở điều suy ra từ điểm đó:"),
        bullets([
            "**HttpOnly ngăn `document.cookie` trả về cookie.** Script không thể sao chép `sid` rồi dùng nó về sau từ máy của chính kẻ tấn công.",
            "**HttpOnly không ngăn trình duyệt gắn cookie** vào `fetch` same-origin của script. SameSite cũng không áp dụng, vì request là same-site.",
            "**Script đọc được mọi thứ trang đọc được**: CSRF token trong một thẻ meta hoặc một form, access token giữ trong bộ nhớ của app (bằng cách gọi API client của chính app), mọi thứ trong `localStorage`, và những gì người học gõ.",
        ]),
        p("Vậy HttpOnly giới hạn XSS về thời gian, không phải về khả năng: kẻ tấn công hành động trong lúc trang đang mở thay vì bất cứ khi nào chúng muốn. Đổi email chỉ cần một request, nên với F-2 như vậy là đủ. Các cách phòng thủ CSRF hoàn toàn không giúp gì trước XSS; chúng tồn tại để phân biệt trang của bạn với các site **khác**, mà một script bị chèn vào thì chính là trang của bạn."),
        h3("Token trong localStorage hay trong cookie?"),
        p("Các team thường chuyển token sang `localStorage` \"vì cookie dính CSRF\", hoặc vào cookie \"vì XSS\". Hãy nhìn xem mỗi lựa chọn thực sự thay đổi điều gì:"),
        bullets([
            "**`localStorage`**: không có CSRF, vì không gì được gửi tự động. Bất kỳ script nào trên origin cũng đọc được token và gửi nó cho kẻ tấn công, kẻ sau đó dùng được nó từ bất cứ đâu cho tới khi nó hết hạn. Với một refresh token, điều đó nghĩa là nhiều tuần.",
            "**Chỉ trong bộ nhớ JavaScript**: không có CSRF, và mất khi reload, nên một script bị chèn vào phải dùng nó trong lúc trang đang mở. Nó vẫn không thể sống qua một lần reload nếu không có thứ gì khác, thường là một cookie refresh.",
            "**Cookie HttpOnly**: script không đọc được nó, nên một XSS không thể mang nó đi để dùng sau. Trình duyệt gửi nó tự động, nên nó cần SameSite cộng với một phép kiểm tra CSRF phía server.",
            "**Cách chia dùng trong khóa học này**: refresh token trong một cookie `HttpOnly; Secure; SameSite=Strict; Path=/auth` (bài 1.2), access token 15 phút trong bộ nhớ. Lựa chọn phổ biến còn lại là một backend-for-frontend (BFF) giữ mọi token trên server và chỉ đưa cho trình duyệt một cookie session.",
        ]),
        p("Không cái nào trong số này chặn được XSS. Chúng quyết định kẻ tấn công giữ lại được bao nhiêu sau khi trang đóng. Ngăn XSS là một việc riêng: escape output, tránh `innerHTML` với dữ liệu không đáng tin, và thêm một Content-Security-Policy."),

        h2("5. Cơ bản về Content-Security-Policy"),
        p("Một header Content-Security-Policy (CSP) cho trình duyệt biết nó được chạy những script nào trên một trang. Một policy chặt biến phần lớn HTML bị chèn vào thành markup vô hại, vì code bị chèn vào không có nguồn nào được phép:"),
        code("text", `
Content-Security-Policy:
  default-src 'self';
  script-src 'self' 'nonce-r4nd0mPerResponse';
  object-src 'none';
  base-uri 'none';
  frame-ancestors 'self' https://partner.example;
  connect-src 'self' https://api.codedev.test`, "app.codedev.test response header (one line in practice)"),
        bullets([
            "**`script-src`** không có `'unsafe-inline'` chặn các khối `<script>` inline, các handler kiểu `onerror=` và các URL `javascript:`. Những script inline mà chính app cần thì mang một nonce mới cho mỗi response.",
            "**`object-src 'none'` và `base-uri 'none'`** đóng hai lối vượt qua kinh điển: plugin và một thẻ `<base>` chuyển hướng các URL script tương đối.",
            "**`connect-src`** giới hạn nơi `fetch` gửi được dữ liệu, khiến việc tuồn dữ liệu ra ngoài khó hơn; nó không chặn các request tới API của chính bạn.",
            "**`frame-ancestors`** kiểm soát những site nào được hiển thị trang trong một frame, nên bản nhúng trình soạn thảo code có thể liệt kê các đối tác của nó thay vì nhúng được ở mọi nơi.",
            "**Hãy rollout bằng `Content-Security-Policy-Report-Only`** trước, đọc các báo cáo vi phạm trong một tuần, rồi mới cưỡng chế. Một policy làm hỏng app sẽ bị gỡ bỏ; một policy chỉ báo cáo thì dạy bạn biết app tải những gì.",
        ]),
        p("CSP là tuyến phòng thủ thứ hai. Nó không phải cái cớ để tiếp tục render bình luận bằng `innerHTML`. Hãy sửa lỗi chèn ngay tại gốc: render văn bản không đáng tin bằng `textContent`, hoặc làm sạch HTML của markdown đã render bằng một sanitizer được bảo trì như DOMPurify."),

        challenge("chal_quiz_nas_331"),

        h2("6. Ví dụ chi tiết: một phép kiểm tra Origin và một CSRF token được ký trong NestJS"),
        p("Guard bên dưới bảo vệ mọi route thay đổi trạng thái của các trang cài đặt xác thực bằng cookie. Nó kiểm tra origin trước (rẻ, và tự nó đã đủ với các trình duyệt hiện đại) rồi tới một CSRF token được ký bằng một key của server và ràng buộc với session id, thứ vẫn đứng vững khi một request đến từ một subdomain same-site:"),
        code("typescript", `
// security/csrf.guard.ts
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request } from "express";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const ALLOWED_ORIGINS = new Set(["https://app.codedev.test"]);

export function csrfTokenFor(sessionId: string, secret: string): string {
  return createHmac("sha256", secret).update(\`csrf:\${sessionId}\`).digest("base64url");
}

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;

    const origin = req.get("origin");
    const sameOrigin = origin ? ALLOWED_ORIGINS.has(origin) : req.get("sec-fetch-site") === "same-origin";
    if (!sameOrigin) throw new ForbiddenException("csrf_origin");

    const sent = Buffer.from(req.get("x-csrf-token") ?? "");
    const expected = Buffer.from(csrfTokenFor(req.cookies?.sid ?? "", this.config.getOrThrow("CSRF_SECRET")));
    if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) throw new ForbiddenException("csrf_token");
    return true;
  }
}`, "csrf.guard.ts"),
        p("Trang nhận token khi nó được render (ví dụ trong `<meta name=\"csrf\">`) và API client của app gửi nó dưới dạng `X-CSRF-Token`. Hãy lưu ý điều guard này **không** làm: một script bị chèn vào trên app.codedev.test qua được cả hai phép kiểm tra. Với F-2, bản sửa nằm ở bộ render bình luận và CSP; với F-1, đó là guard này cộng với việc chuyển `sid` về lại `SameSite=Lax` và cho bản nhúng của đối tác một cookie riêng có phạm vi hẹp."),

        h2("7. Cách kiểm chứng"),
        bullets([
            "**curl vào staging**, mỗi quy tắc một request. Các request cross-site và request thiếu token phải bị từ chối, và request của chính app vẫn phải hoạt động:",
        ]),
        code("bash", `
# another site: refused by the Origin check
curl -i -X POST https://app.codedev.test/settings/email \\
  -H "Cookie: sid=$SID" -H "Origin: https://free-certs.example" \\
  -H "Content-Type: application/json" -d '{"email":"x@free-certs.example"}'
HTTP/1.1 403 Forbidden            {"message":"csrf_origin"}

# right origin, no token: refused by the token check
curl -i -X POST https://app.codedev.test/settings/email \\
  -H "Cookie: sid=$SID" -H "Origin: https://app.codedev.test" \\
  -H "Content-Type: application/json" -d '{"email":"x@free-certs.example"}'
HTTP/1.1 403 Forbidden            {"message":"csrf_token"}`, "terminal"),
        bullets([
            "**Trang của người kiểm thử trong một trình duyệt thật.** Mở trang F-1 trong lúc đang đăng nhập trên staging. Trong DevTools > Network, chọn POST đó: với `SameSite=Lax`, tab Cookies cho thấy `sid` bị lọc ra kèm một lý do SameSite; với guard thì response là 403 trong cả hai trường hợp.",
            "**Payload F-2 dưới dạng một bình luận trên staging.** Nó phải hiện ra dưới dạng văn bản. Sau đó cố tình gỡ sanitizer ở máy local: khi CSP được cưỡng chế, Console hiện \"Refused to execute inline event handler\" và tab Network không hiện POST nào.",
            "**Header trên mọi response.** `curl -sI https://app.codedev.test/settings | grep -i -E 'set-cookie|content-security-policy'` trong CI bắt được một PR về sau làm yếu cookie hoặc bỏ mất policy.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Coi SameSite là bản sửa CSRF.** Nó không bao phủ subdomain, GET hay client cũ, và một thay đổi về sau thành `None` gỡ bỏ nó trong im lặng, như PR #1290 đã làm. Cách nhận ra: một route thay đổi trạng thái không có phép kiểm tra Origin hay token.",
            "**Thay đổi trạng thái bằng GET.** `Lax` gửi cookie trong các lần điều hướng GET cross-site. Cách nhận ra: một route GET ghi vào database hoặc gửi email.",
            "**Kiểm tra Origin bằng `startsWith` hoặc `includes`.** `https://app.codedev.test.free-certs.example` bắt đầu bằng đúng đoạn văn bản đó. Cách nhận ra: bất kỳ phép so sánh nào không phải là so khớp chính xác với một allowlist.",
            "**\"HttpOnly, nên XSS là rủi ro thấp.\"** Script hành động thay người học thông qua cookie mà nó không đọc được. Cách nhận ra: một ghi chú phân loại đánh giá XSS theo việc token có bị đánh cắp được không thay vì theo những gì một request same-origin làm được.",
            "**Một CSP có `'unsafe-inline'`** trong `script-src`. Nó cho phép đúng những handler inline mà HTML bị chèn vào sử dụng. Cách nhận ra: đọc header; nếu cần script inline, hãy dùng nonce.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "CSRF hoạt động được vì trình duyệt gắn cookie theo đích đến. SameSite=Lax hoặc Strict là một lớp đầu tiên tốt; hãy bảo vệ mọi thay đổi trạng thái xác thực bằng cookie bằng một phép kiểm tra Origin chính xác và một CSRF token ràng buộc với session.",
            "XSS chạy với tư cách trang của bạn. HttpOnly ngăn một script sao chép cookie, không ngăn nó dùng cookie, và các cách phòng thủ CSRF không áp dụng; hãy sửa lỗi chèn tại gốc và hạn chế script bằng một CSP.",
            "localStorage, bộ nhớ và cookie đánh đổi giữa mức độ phơi ra trước CSRF và việc một token bị đánh cắp còn hữu dụng trong bao lâu; không cái nào trong số đó ngăn được XSS.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 6265, HTTP State Management Mechanism - datatracker.ietf.org/doc/html/rfc6265, và thuộc tính SameSite trong bản nháp kế nhiệm của nó (RFC 6265bis)",
            "OWASP Cross-Site Request Forgery Prevention Cheat Sheet và Cross Site Scripting Prevention Cheat Sheet - cheatsheetseries.owasp.org",
            "MDN Web Docs: Content-Security-Policy, Sec-Fetch-Site và Set-Cookie SameSite",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê mọi route của web app CodeDev có thay đổi trạng thái, và với mỗi route hãy viết nó được xác thực thế nào (cookie hay header Authorization), có gọi được bằng GET không, và phép kiểm tra CSRF nào bảo vệ nó. Sau đó viết một header Content-Security-Policy-Report-Only cho trang bài học, deploy nó lên staging, và đọc các báo cáo vi phạm: mọi script mà trang tải đều phải được giải thích bằng một dòng trong policy của bạn."),
    ],
});
