// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Những cookie flag quan trọng: HttpOnly, Secure, SameSite & Path",
    description:
        "Cookie refresh của CodeDev được set với Domain=codedev.test, nên mọi trình duyệt gửi nó tới mọi subdomain, kể cả các app preview của người học, nơi chạy code server do người học viết và ghi log các request header. Bạn sẽ học mỗi thuộc tính cookie giới hạn điều gì và không giới hạn điều gì (Domain giới hạn host, Path giới hạn đường dẫn request, Secure giới hạn scheme, HttpOnly giới hạn script, SameSite giới hạn site), vì sao một subdomain là cùng site, các prefix __Host- và __Secure- khóa chặt một cookie thế nào, vì sao Max-Age và Expires phải đến từ một đồng hồ, và cách xóa một cookie để nó thật sự biến mất.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev (NestJS API trên https://api.codedev.test)",
        problem:
            "Một người học báo qua form liên hệ bảo mật rằng request log của chính app preview của anh, u-4821.preview.codedev.test, chứa refresh token của những người học khác. App preview chạy code server do người học viết để họ kiểm thử dự án của mình. Những khách truy cập đang đăng nhập CodeDev và mở trang preview của anh đã gửi cookie cd_rt của họ tới server của anh. Cookie đó có HttpOnly, Secure và SameSite=Strict, và không ai nghĩ rằng bất kỳ thứ nào trong đó lại là vấn đề.",
    },

    content: [
        h2("1. Sự cố: một cookie được gửi tới mọi subdomain"),
        p("Endpoint đăng nhập được đưa lên cùng với helper này. Comment giải thích ý định: web app nằm trên app.codedev.test, API trên api.codedev.test, và ai đó muốn cookie \"chạy được trên cả hai\":"),
        code("typescript", `
// auth/cookies.ts - the version that shipped
res.cookie("cd_rt", refreshToken, {
    domain: "codedev.test",        // "so it works on app. and api."
    path: "/",
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    maxAge: 30 * 24 * 60 * 60 * 1000,
});`, "cookies.ts"),
        p("Và đây là thứ người học tìm thấy trong log của app preview, log này in ra mọi request header vì anh đang debug dự án của chính mình:"),
        code("text", `
2026-10-20T19:42:07Z GET / host=u-4821.preview.codedev.test
  user-agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) ...
  cookie: cd_at=eyJhbGciOiJIUzI1NiIs...; cd_rt=rt_8Kq2mX0pV7sLw3T...
2026-10-20T19:44:51Z GET / host=u-4821.preview.codedev.test
  cookie: cd_at=eyJhbGciOiJIUzI1NiIs...; cd_rt=rt_Hn4cJ9fQ1vB6yR2...`, "u-4821 request log"),
        p("Refresh token của hai người học, mỗi cái đủ để lấy access token mới trong 30 ngày. Không có gì bị hack: trình duyệt làm đúng những gì cookie bảo nó làm. `Domain=codedev.test` nghĩa là \"gửi cookie này tới codedev.test và mọi host bên dưới nó\", và các app preview là những host bên dưới nó."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Hãy nhìn vào header mà API gửi đi, không phải vào code ghi ra nó. `curl -i` in ra các response header:"),
        code("bash", `
curl -si -X POST https://api.codedev.test/auth/sign-in \\
  -H "Content-Type: application/json" \\
  -d '{"email":"qa+cookies@codedev.test","password":"…"}' | grep -i '^set-cookie'

set-cookie: cd_at=eyJhbGciOi...; Max-Age=900; Domain=codedev.test; Path=/; Expires=Mon, 26 Oct 2026 09:15:00 GMT; HttpOnly; Secure; SameSite=Strict
set-cookie: cd_rt=rt_K7mQ2v...; Max-Age=2592000; Domain=codedev.test; Path=/; Expires=Wed, 25 Nov 2026 09:00:00 GMT; HttpOnly; Secure; SameSite=Strict`, "terminal"),
        p("Sau đó xác nhận trình duyệt làm gì với nó. Đăng nhập tại https://app.codedev.test, mở DevTools, **Application > Cookies**: cột Domain hiện `.codedev.test` với một dấu chấm ở đầu, đó là cách Chrome hiển thị một domain cookie. Giờ mở bất kỳ trang preview nào, ví dụ https://u-4821.preview.codedev.test, và trong tab **Network** chọn request của document: dưới **Request Headers**, header `Cookie` mang `cd_rt`. Tab con **Cookies** của request đó liệt kê nó là đã được gửi."),

        h2("3. Mỗi thuộc tính giới hạn điều gì, và không giới hạn điều gì"),
        p("Mỗi thuộc tính cookie trả lời đúng một câu hỏi. Sự cố xảy ra vì team coi các thuộc tính như một gói \"flag bảo mật\" thay vì đọc xem từng cái giới hạn điều gì. RFC 6265 định nghĩa bộ thuộc tính ban đầu; `SameSite` và các prefix của tên đến từ bản sửa đổi của nó, RFC 6265bis (draft-ietf-httpbis-rfc6265bis), mà mọi trình duyệt lớn hiện nay đều hiện thực."),
        bullets([
            "**Domain: những host nào nhận được nó.** Không có thuộc tính Domain thì cookie là *host-only*: nó chỉ quay về đúng host đã set nó (RFC 6265, mục 5.3, bước 6). Với `Domain=codedev.test` nó đi tới codedev.test và mọi subdomain, ở bất kỳ độ sâu nào (mục 5.1.3). Không có giá trị nào mang nghĩa \"chỉ api.codedev.test và app.codedev.test\". Nếu chỉ API đọc cookie, hãy bỏ Domain.",
            "**Path: những đường dẫn request nào mang nó.** `Path=/auth/refresh` giữ refresh token khỏi mọi request API khác, nên nó không rơi vào một middleware ghi log, một báo cáo lỗi hay một log của proxy cho `/me/progress`. Nó không phải là một ranh giới cô lập: RFC 6265 nói thẳng rằng không thể dựa vào Path cho bảo mật, vì script trên cùng host có thể với tới bất kỳ đường dẫn nào.",
            "**Secure: những scheme nào.** Chỉ được gửi qua HTTPS (mục 4.1.2.5), nên một kẻ tấn công trên mạng không đọc được nó từ một request HTTP thuần. Các trình duyệt theo RFC 6265bis cũng từ chối một cookie `Secure` được set từ một origin không an toàn.",
            "**HttpOnly: ai đọc được nó trong trang.** `document.cookie` và các API script khác không thấy nó (mục 4.1.2.6). Nó không giấu cookie khỏi mạng, khỏi server mà cookie được gửi tới, hay khỏi một script chỉ cần tạo một request và để trình duyệt đính kèm cookie (bài 3.3).",
            "**SameSite: những site nào có thể kích hoạt việc gửi nó.** `Strict`: không bao giờ gửi ở request do một site khác khởi tạo, kể cả một cú nhấp link. `Lax`: gửi thêm ở các lần điều hướng `GET` cấp cao nhất từ một site khác. `None`: gửi ở mọi request, và chỉ được phép khi đi cùng `Secure`. Một *site* là scheme cộng với registrable domain, nên `https://u-4821.preview.codedev.test` và `https://api.codedev.test` là **cùng một site**. SameSite không làm được gì trước một subdomain anh em.",
        ]),
        p("Hãy đọc lại sự cố qua danh sách đó: Domain gửi cookie tới host preview, trình duyệt request `/` trên host đó (Path=/ khớp), qua HTTPS (Secure thỏa), từ một trang trên cùng site (Strict thỏa). HttpOnly chỉ chặn script trong trang; code của người học chạy trên server và đọc header."),
        h3("Prefix: những quy tắc trình duyệt cưỡng chế thay bạn"),
        p("Tên cookie có thể mang một lời hứa mà trình duyệt kiểm tra trước khi lưu. Một `Set-Cookie` phá vỡ lời hứa sẽ bị bỏ:"),
        bullets([
            "**`__Secure-`**: cookie phải có `Secure` và được set từ một origin HTTPS.",
            "**`__Host-`**: phải có `Secure`, `Path=/` và **không có** Domain. Khi đó cookie bị khóa vào một host. Một subdomain anh em (như một app preview) không thể set một cookie cùng tên cho domain cha để che cookie thật hoặc cố định một session, vì mọi cookie `__Host-` có thuộc tính Domain đều bị từ chối.",
        ]),
        p("Cookie refresh không dùng được `__Host-`, vì nó cần `Path=/auth/refresh`. Nó dùng `__Secure-` và không có Domain, nhờ đó nó vẫn là host-only. Cookie access, được gửi tới mọi đường dẫn API, có thể dùng `__Host-`."),
        h3("Max-Age và Expires"),
        p("`Expires` là một ngày tuyệt đối, được đọc bằng đồng hồ của chính trình duyệt; `Max-Age` là số giây tính từ lúc cookie được nhận. Khi có cả hai, Max-Age thắng (RFC 6265, mục 5.3, bước 3). Mọi trình duyệt hiện nay đều hỗ trợ Max-Age; gửi thêm Expires không tốn gì và giúp các client cũ và các bên trung gian. Hãy tính cả hai từ một đồng hồ được inject để chúng không thể lệch nhau, và để một bài kiểm thử kiểm tra được ngày chính xác. Một cookie không có cả hai là một *session cookie*, sống cho tới khi trình duyệt quyết định session đã kết thúc, mà với \"continue where you left off\" thì có thể là nhiều tuần."),
        callout("info", "Khi nào không dùng Secure: một chế độ dev được ghi thành tài liệu",
            "Chrome và Firefox coi http://localhost là một secure context và chấp nhận cookie Secure ở đó, nên phát triển cục bộ thường không cần ngoại lệ. Safari, và một điện thoại kiểm thử một laptop tại http://192.168.1.20:3000, thì không. CodeDev có một chế độ có tên, local-http, bỏ Secure và các prefix; API từ chối khởi động với chế độ này khi NODE_ENV là production. Một dòng \"secure: false\" tùy tiện trong một branch chính là cách flag này biến mất trên production."),

        challenge("chal_quiz_nas_121"),

        h2("4. Bản sửa: cookie host-only được dựng ở một chỗ"),
        p("Thiết kế mới, dưới dạng header. Hãy để ý thứ đã biến mất: không có Domain trên cả hai cookie."),
        code("text", `
Set-Cookie: __Host-cd_at=eyJhbGciOi...; Max-Age=900; Expires=Mon, 26 Oct 2026 09:15:00 GMT; Path=/; Secure; HttpOnly; SameSite=Lax
Set-Cookie: __Secure-cd_rt=rt_K7mQ2v...; Max-Age=2592000; Expires=Wed, 25 Nov 2026 09:00:00 GMT; Path=/auth/refresh; Secure; HttpOnly; SameSite=Strict`, "sign-in response"),
        bullets([
            "**Cookie access, `SameSite=Lax`.** Web app gọi API bằng `fetch(url, { credentials: \"include\" })`; request đó là same-site, nên Strict cũng chạy được với nó. Lax được giữ vì các link tải chứng chỉ trong email mở `GET https://api.codedev.test/me/certificates/…` như một lần điều hướng cấp cao nhất từ một site khác. Lax là mức sàn, không bao giờ là None.",
            "**Cookie refresh, luôn là `SameSite=Strict`.** Chỉ `POST /auth/refresh` của chính app cần nó, và request đó không bao giờ do một site khác khởi tạo.",
            "**Cross-origin, same-site.** app.codedev.test gọi api.codedev.test vẫn là cross-origin, nên chính sách CORS của API phải cho phép đúng origin `https://app.codedev.test` với `Access-Control-Allow-Credentials: true`. CORS quyết định trang có đọc được response hay không; nó không quyết định cookie có được gửi hay không.",
        ]),
        p("Cả bốn giá trị header (hai lúc đăng nhập, hai lúc đăng xuất) đến từ một hàm, nên các quy tắc nằm ở một chỗ đã được kiểm thử, và config được validate khi API khởi động:"),
        code("typescript", `
// auth/auth.controller.ts
@Post("sign-in")
async signIn(@Body() dto: SignInDto, @Res({ passthrough: true }) res: Response) {
    const { accessToken, refreshToken } = await this.auth.signIn(dto);
    const cookies = buildAuthCookies(this.cookieConfig, this.clock.nowMs(), accessToken, refreshToken);
    if (!cookies.ok) throw new InternalServerErrorException(cookies.error);   // cannot happen after the startup check
    res.setHeader("Set-Cookie", cookies.login);     // an array sends one Set-Cookie header per value
}

@Post("logout")
@HttpCode(204)
async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.revokeFamilyOf(req.cookies["__Secure-cd_rt"]);              // the server-side part (lesson 4.1)
    const cookies = buildAuthCookies(this.cookieConfig, this.clock.nowMs(), "x", "x");
    if (cookies.ok) res.setHeader("Set-Cookie", cookies.logout);
}

// main.ts - fail fast on a bad config
const check = buildAuthCookies(cookieConfig, Date.now(), "probe", "probe");
if (!check.ok) throw new Error(\`invalid cookie config: \${check.error}\`);
if (process.env.NODE_ENV === "production" && cookieConfig.environment === "local-http") {
    throw new Error("local-http cookies are not allowed in production");
}`, "auth.controller.ts"),
        h3("Xóa một cookie nghĩa là gọi tên đúng cookie đó"),
        p("Trình duyệt nhận diện một cookie đã lưu bằng tên, domain và path. Một `Set-Cookie` chỉ thay thế một cookie đã lưu khi cả ba khớp nhau (RFC 6265, mục 5.3, bước 11). Vì vậy một cookie xóa phải lặp lại Path và Domain (hoặc việc không có Domain) của cookie gốc. `res.clearCookie(name)` của Express mặc định là `Path=/`, nên nếu gọi mà không có path thì nó không đụng tới một cookie refresh được set trên `/auth/refresh`. Dựng các giá trị xóa trong cùng hàm với các giá trị gốc khiến lỗi đó không thể xảy ra."),
        p("Giờ hãy lắp ráp hàm đó. Code khởi đầu liệt kê chính xác các quy tắc validate, thứ tự của chúng và thứ tự thuộc tính của mỗi header; các bài kiểm thử chạy nó với production, chế độ local-http, các config không hợp lệ và một đồng hồ giả."),
        challenge("chal_coding_nas_122"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**`curl -si` trên đăng nhập và đăng xuất.** Không có `Domain=` trên cả hai cookie; `Path=/auth/refresh` trên cookie refresh và trên cookie xóa của nó; `Secure` trên cả bốn giá trị khi không ở local-http.",
            "**DevTools, Application > Cookies.** Cột Domain hiện `api.codedev.test` không có dấu chấm ở đầu. Sau khi đăng xuất, cả hai hàng biến mất. Một cookie bị trình duyệt từ chối (ví dụ một cookie `__Host-` có Domain) hiện một biểu tượng cảnh báo trong tab con Cookies của response ở tab Network, kèm lý do.",
            "**Một trang preview.** Mở bất kỳ trang `*.preview.codedev.test` nào trong lúc đang đăng nhập: các request của nó không mang cookie `cd_` nào trong Request Headers.",
            "**Console.** `document.cookie` trên app.codedev.test không hiện cookie xác thực nào, vì chúng là HttpOnly và host-only với API.",
            "**Unit test trên chính xác các chuỗi.** Như trong bài tập: một config cho mỗi môi trường, mọi config không hợp lệ, một đồng hồ giả cố định để Expires là một ngày đã biết.",
        ]),

        h2("6. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Set Domain \"để nó chạy được trên cả hai host\".** Nếu chỉ API đọc cookie, host của app không bao giờ cần nó. Cách nhận ra: một dấu chấm ở đầu trong cột Domain, hoặc `Domain=` trong output của `curl -si`.",
            "**Coi SameSite là cơ chế cô lập subdomain.** Các subdomain của một registrable domain là cùng site. Cách nhận ra: bất kỳ buổi review thiết kế nào trả lời câu \"còn nội dung người dùng trên subdomain thì sao?\" bằng \"chúng ta dùng Strict\". Thay vào đó, hãy host nội dung không đáng tin trên một registrable domain riêng, như codedev-preview.test.",
            "**Xóa với Path hoặc Domain khác.** Đăng xuất trả về 204, nhưng cookie vẫn còn đó. Cách nhận ra: so sánh các dòng `Set-Cookie` của đăng nhập và đăng xuất theo từng thuộc tính.",
            "**`SameSite=None` để sửa một lỗi CORS.** Lỗi CORS liên quan tới việc đọc response, không phải việc gửi cookie, và None gỡ bỏ lớp bảo vệ cross-site. Cách nhận ra: một `SameSite=None` trên một cookie mà chỉ các trang same-site dùng.",
            "**Một quy tắc prefix bị vi phạm trên production.** `__Host-cd_at` có Domain bị trình duyệt âm thầm bỏ: đăng nhập trả về 200, request kế tiếp là 401, app quay vòng về trang đăng nhập. Cách nhận ra: cảnh báo trong tab Network, hoặc validate config lúc khởi động như ở trên.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Mỗi thuộc tính giới hạn một thứ: Domain giới hạn host, Path giới hạn đường dẫn, Secure giới hạn scheme, HttpOnly giới hạn script, SameSite giới hạn site. Không cái nào chặn được một cookie mà Domain gửi tới một host bạn không kiểm soát.",
            "Hãy làm cho cookie xác thực là host-only: `__Host-` cho cookie access trên `Path=/`, `__Secure-` với `Path=/auth/refresh` và `SameSite=Strict` cho cookie refresh, Secure ở mọi nơi trừ một chế độ local-http được ghi thành tài liệu.",
            "Dựng cookie đăng nhập và cookie xóa trong một hàm từ một đồng hồ, để Max-Age và Expires khớp nhau và đăng xuất gọi tên đúng cookie mà đăng nhập đã set.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 6265, HTTP State Management Mechanism: 4.1.2 (thuộc tính cookie), 5.1.3 (so khớp domain), 5.3 (mô hình lưu trữ) và 8 (các cân nhắc bảo mật) - datatracker.ietf.org/doc/html/rfc6265",
            "RFC 6265bis (draft-ietf-httpbis-rfc6265bis): thuộc tính SameSite và các prefix tên cookie __Secure- và __Host-",
            "OWASP Session Management Cheat Sheet: Cookies (các thuộc tính Secure, HttpOnly, SameSite, Domain và Path) - cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy curl -si với các endpoint đăng nhập và đăng xuất của một app bạn phụ trách và đưa từng dòng Set-Cookie vào một bảng: Domain, Path, Secure, HttpOnly, SameSite, Max-Age và Expires. Với mỗi cookie, liệt kê mọi host và đường dẫn sẽ nhận được nó. Nếu một host trong danh sách đó chạy code bạn không kiểm soát, hãy sửa cookie trước mọi việc khác."),
    ],
});
