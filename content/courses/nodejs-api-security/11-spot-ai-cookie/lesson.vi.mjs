// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: cookie chứa token mà JavaScript đọc được",
    description:
        "Một trợ lý AI được yêu cầu đặt các cookie auth sau khi đăng nhập để frontend hiển thị được tên người dùng. Nó đặt refresh token vào một cookie mà mọi script đọc được, gửi nó tới mọi subdomain, và trả access token trong body JSON để lưu vào localStorage. Mọi thứ đều chạy, nên nó được merge. Bạn sẽ học cách hỏi ai cần từng giá trị, flag nào trả lời mối đe dọa nào (HttpOnly, Secure, Domain, Path, SameSite, các prefix __Host- và __Secure-), vì sao một cookie HttpOnly hạn chế XSS nhưng không chặn được nó, và cách review code auth do AI viết theo một checklist rồi chứng minh bản sửa bằng kiểm thử.",

    scenario: {
        role: "Lập trình viên backend kiêm người review code, auth service của CodeDev",
        problem:
            "Một nhà nghiên cứu bảo mật báo cáo hai phát hiện với https://app.codedev.test. Thứ nhất, một lỗi chèn HTML trong bình luận khóa học cho phép một script chạy trên app, và bản proof of concept của cô ấy gửi cả hai token của nạn nhân về server của cô: access token từ localStorage và refresh token từ document.cookie. Thứ hai, access log của diễn đàn cộng đồng trên https://forum.codedev.test, do một nhà cung cấp bên thứ ba vận hành, chứa refresh token của những người học đang đăng nhập trong header Cookie. Cả hai đều truy về một pull request: helper cookie cho đăng nhập, được viết cùng một trợ lý lập trình AI ba tuần trước.",
    },

    content: [
        h2("1. Sự cố: một helper làm đúng những gì được yêu cầu"),
        p("Ticket khởi đầu mọi chuyện yêu cầu một việc nhỏ: header của app nên chào người học bằng tên mà không cần thêm một lời gọi API. Yêu cầu gửi cho trợ lý chỉ có một câu: \"Đặt các cookie auth sau khi đăng nhập để frontend hiển thị được tên người dùng.\" Đây là thứ nó tạo ra cho `POST /auth/login`:"),
        code("typescript", `
// auth/login-response.ts - as merged
function buildLoginResponse(user: User, tokens: Tokens): LoginResponse {
  // Domain on the parent domain, so app.codedev.test can read the cookies too.
  const shared = "Domain=codedev.test; Path=/; Secure";
  return {
    status: 200,
    setCookie: [
      \`refresh_token=\${tokens.refreshToken}; \${shared}; Max-Age=\${REFRESH_TTL_S}\`,
      \`display_name=\${encodeURIComponent(user.displayName)}; \${shared}; Max-Age=\${REFRESH_TTL_S}\`,
    ],
    // The SPA keeps the access token and sends it as "Authorization: Bearer ...".
    body: { user: { id: user.id, displayName: user.displayName }, accessToken: tokens.accessToken, expiresIn: ACCESS_TTL_S },
  };
}

// web/src/auth/session.ts - changed in the same pull request
localStorage.setItem("access_token", body.accessToken);`, "as merged"),
        p("Hãy đọc lại yêu cầu. \"Để frontend hiển thị được tên người dùng\" là một yêu cầu về **một** giá trị, tên hiển thị. Trợ lý đã giải quyết nó cho mọi giá trị: một chuỗi thuộc tính dùng chung, một `Domain` cha để app đọc được các cookie, không có `HttpOnly` vì một cookie đọc được là thứ frontend cần, và access token trong body vì phần lớn tutorial làm như vậy. Code gọn gàng, có comment giải thích, và mọi phép kiểm tra thủ công đều đạt: đăng nhập chạy, header hiện \"Chào, Lan Nguyen\", refresh chạy."),

        h2("2. Tái hiện nó và đọc bằng chứng"),
        p("Đăng nhập, mở DevTools trên https://app.codedev.test và vào **Application > Cookies**. Bảng có một cột cho mỗi thuộc tính; một ô HttpOnly trống bên cạnh một token là dấu hiệu cảnh báo đầu tiên. Sau đó hỏi Console xem bất kỳ script nào trên trang thấy được gì:"),
        code("text", `
> document.cookie
'refresh_token=rt_Q2xhc3NpY...; display_name=Lan%20Nguyen'
> localStorage.getItem("access_token")
'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1XzE3Ii...'`, "DevTools Console on app.codedev.test"),
        p("Cả hai token, mỗi cái một dòng. Payload của nhà nghiên cứu chỉ cần làm có vậy. Phía server kể cùng câu chuyện đó mà không cần trình duyệt:"),
        code("bash", `
curl -si https://api.codedev.test/auth/login -H "Content-Type: application/json" \\
  -d '{"email":"lan@example.test","password":"..."}' | grep -i -e '^set-cookie' -e accessToken

set-cookie: refresh_token=rt_Q2xhc3NpY...; Domain=codedev.test; Path=/; Secure; Max-Age=1209600
set-cookie: display_name=Lan%20Nguyen; Domain=codedev.test; Path=/; Secure; Max-Age=1209600
{"user":{"id":"u_17","displayName":"Lan Nguyen"},"accessToken":"eyJhbGciOiJIUzI1NiJ9...","expiresIn":900}`, "terminal"),
        p("Còn phát hiện về diễn đàn: `Domain=codedev.test` nghĩa là \"gửi cookie này tới codedev.test và mọi subdomain của nó\". Trình duyệt đã làm đúng như vậy, nên mỗi lượt xem trang trên forum.codedev.test mang refresh token tới một phần mềm mà CodeDev không vận hành, và vào access log của nó."),

        h2("3. Ý tưởng cốt lõi: ai cần từng giá trị?"),
        p("Trước khi chọn flag, hãy liệt kê mọi giá trị mà response login trao cho trình duyệt và hỏi ai phải đọc nó. Mọi thứ khác suy ra từ câu trả lời đó:"),
        code("text", `
value            who needs to read it                 where it should live
access token     the API, on every request             HttpOnly cookie, host-only api.codedev.test, Path=/
refresh token    the API, only POST /auth/refresh      HttpOnly cookie, host-only api.codedev.test, Path=/auth/refresh
display name     the SPA on app.codedev.test           readable cookie, Domain=codedev.test (not sensitive)
tokens in body   nobody                                 nowhere`, "the review table"),
        p("Mỗi thuộc tính cookie trả lời một câu hỏi, và không cái nào trả lời câu hỏi của cái khác:"),
        bullets([
            "**HttpOnly: script có đọc được nó không?** Với HttpOnly, `document.cookie` không hiện cookie; trình duyệt vẫn gửi nó kèm các request. Mọi token đều có flag này. Một giá trị mà SPA phải đọc, như tên hiển thị, thì không thể có nó, nên giá trị đó không được nhạy cảm.",
            "**Secure: chỉ qua HTTPS.** Không có nó, chỉ một request `http://` trên một mạng thù địch là để lộ cookie.",
            "**Domain: những host nào nhận nó?** Bỏ Domain đi và cookie là **host-only**: chỉ host đã đặt nó mới nhận lại nó. Bất kỳ giá trị Domain nào cũng nới nó ra domain đó và mọi subdomain của domain đó. Một token gần như không bao giờ nên có Domain.",
            "**Path: những path nào nhận nó?** `Path=/auth/refresh` giữ refresh token khỏi mọi request khác, và nhờ vậy khỏi phần lớn access log, proxy và báo cáo lỗi. Path không phải bức tường chặn một script trên cùng origin; HttpOnly mới là thứ giữ script ở ngoài.",
            "**SameSite: nó có được gửi trong các request do site khác khởi tạo không?** Một site là registrable domain, nên app, api và forum trên codedev.test đều là **cùng một site**. SameSite là một cách phòng thủ CSRF (bài 3.3); nó không làm gì với subdomain. Không có thuộc tính này, Chrome coi cookie là Lax nhưng các trình duyệt khác có thể không, nên hãy luôn đặt nó một cách tường minh.",
            "**Prefix của tên: để trình duyệt cưỡng chế các quy tắc.** Một cookie tên `__Secure-...` chỉ được chấp nhận khi có Secure. Một cookie tên `__Host-...` chỉ được chấp nhận khi có Secure, `Path=/` và không có Domain, điều đó cũng có nghĩa là một subdomain không thể cài hay ghi đè nó. Cookie refresh cần một Path hẹp, nên nó không dùng được `__Host-`; `__Secure-` là prefix mạnh nhất nó có thể có.",
        ]),
        h3("Vì sao không dùng localStorage?"),
        p("Mọi script trên origin đều đọc được localStorage, nó sống qua việc đóng trình duyệt, và một token sao chép từ đó dùng được từ bất kỳ máy nào cho tới khi nó hết hạn. Một cookie HttpOnly thì script hoàn toàn không sao chép được. Đó là một khác biệt thật, nhưng hãy chính xác về độ lớn của nó: một script chạy trên trang vẫn có thể **dùng** cookie bằng cách gửi request từ trang trong lúc nó chạy. HttpOnly biến \"kẻ tấn công sở hữu session trong 14 ngày từ bất cứ đâu\" thành \"kẻ tấn công hành động trong tab đang mở của nạn nhân\". Nó không thay thế việc escape output và một Content Security Policy."),
        h3("Khi cookie là lựa chọn sai"),
        bullets([
            "**App di động native và các client server-to-server** không có cookie jar của trình duyệt. Chúng giữ refresh token trong bộ lưu trữ an toàn của nền tảng (Keychain, Android Keystore) và gửi access token dưới dạng một header Bearer.",
            "**Một API được gọi từ nhiều site không liên quan.** Cookie đi theo site; một API công khai được các frontend bên thứ ba dùng thì dùng Bearer token và OAuth.",
            "**Cookie mang CSRF theo cùng.** Trình duyệt tự động gắn cookie, nên các endpoint thay đổi trạng thái cần SameSite cộng với một cách phòng thủ CSRF (bài 3.3). Chuyển token vào cookie mà không có thứ đó là đổi lỗ hổng này lấy lỗ hổng khác.",
        ]),

        challenge("chal_quiz_nas_421"),

        h2("4. Review code auth do AI viết"),
        p("Lỗi của trợ lý là một lỗi phổ biến: nó tối ưu cho một yêu cầu duy nhất được giao và lấp phần còn lại bằng pattern phổ biến nhất nó từng thấy, mà \"JWT trong localStorage\" có trong rất nhiều tutorial. Một bài kiểm thử đường suôn sẻ không bắt được lỗi này, vì mọi phiên bản thiếu an toàn đều chạy. Hãy review code auth được sinh ra theo một danh sách, không phải theo câu hỏi \"nó có chạy không\":"),
        numbered([
            "**Liệt kê mọi giá trị mà response đặt** (cookie, các trường trong body, header) và viết bên cạnh mỗi giá trị ai cần đọc nó. Thứ gì không ai cần thì gỡ bỏ.",
            "**Với mỗi cookie, kiểm tra mọi thuộc tính theo danh sách đó**: HttpOnly cho mọi thứ nhạy cảm, Secure luôn luôn, không có Domain trừ khi một host khác phải nhận nó, Path hẹp nhất mà vẫn chạy, một SameSite tường minh, một prefix mà trình duyệt cưỡng chế được, và một Max-Age khớp với thời gian sống thật của token.",
            "**Tìm các chuỗi thuộc tính và object tùy chọn dùng chung.** Một hằng số `shared` hoặc `cookieOptions` được dùng lại cho một token và một giá trị hiển thị chính là cách một flag đọc được rơi vào một token.",
            "**Tìm trong frontend những chỗ lưu token**: `git grep -n -e localStorage -e sessionStorage -- web/src` và đọc mọi kết quả có lưu một giá trị từ một response auth.",
            "**Yêu cầu các bài kiểm thử phủ định**: body của response không chứa token, `document.cookie` không chứa token, một request tới subdomain khác không mang token. Hãy tự viết chúng nếu trợ lý không viết.",
        ]),

        h2("5. Ví dụ chi tiết: bản sửa trong NestJS"),
        p("Trong NestJS trên Express, `res.cookie()` dựng header Set-Cookie. Có hai chi tiết hay làm người ta vấp: `maxAge` của Express tính bằng **mili giây** (nó ghi `Max-Age` theo giây và một ngày `Expires` giúp bạn), và bỏ `domain` đi là cách bạn có một cookie host-only. Cookie access và tên hiển thị trông như sau; cookie refresh theo cùng lập luận với Path hẹp trong bảng review, thứ bạn sẽ viết trong thử thách:"),
        code("typescript", `
// auth/auth.controller.ts
@Post("login")
@HttpCode(200)
async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
  const { user, tokens } = await this.auth.login(dto.email, dto.password);

  res.cookie("__Host-cd_at", tokens.accessToken, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/",
    maxAge: 15 * 60 * 1000,                       // ms: Max-Age=900
  });                                              // no domain: host-only api.codedev.test

  // ...the refresh cookie: HttpOnly, Secure, SameSite=Strict, only for /auth/refresh

  res.cookie("display_name", user.displayName, {  // Express encodes the value
    secure: true, sameSite: "lax", path: "/", domain: "codedev.test",
    maxAge: 14 * 24 * 60 * 60 * 1000,
  });

  return { user: { id: user.id, displayName: user.displayName } };   // no token in the body
}`, "auth.controller.ts"),
        p("SPA ngừng đụng tới token. Nó gửi mọi lời gọi API kèm `credentials: \"include\"`, và API trả lời origin của nó một cách tường minh, vì một request có thông tin xác thực bị từ chối khi `Access-Control-Allow-Origin` là `*`:"),
        code("typescript", `
// web/src/api/client.ts
export const api = (path: string, init: RequestInit = {}) =>
  fetch(\`https://api.codedev.test\${path}\`, { ...init, credentials: "include" });

// main.ts (API)
app.enableCors({ origin: ["https://app.codedev.test"], credentials: true });`, "client.ts and main.ts"),
        p("Guard access giờ đọc token từ cookie `__Host-cd_at` thay vì header Authorization. Trong lúc rollout nó có thể chấp nhận cả hai trong một thời gian sống của access token (15 phút), để các tab đã đăng nhập trước lần deploy tiếp tục hoạt động; sau đó đường header bị gỡ bỏ. Cuối cùng, các cookie cũ được xóa ở lần đăng nhập hoặc refresh tiếp theo bằng `refresh_token=; Domain=codedev.test; Path=/; Max-Age=0`: một cookie chỉ bị xóa khi tên, Domain và Path đều khớp với cookie đã được đặt."),

        h2("6. Sửa helper của trợ lý"),
        p("Thử thách chứa `buildLoginResponse` của trợ lý, SPA từ cùng pull request, và một trình duyệt nhỏ áp dụng các quy tắc cookie ở mục 3: Domain và Path mặc định, cookie host-only, và các prefix `__Host-` và `__Secure-` (nó từ chối một cookie vi phạm chúng, như trình duyệt thật). Các bài kiểm thử công khai là phép kiểm tra nhanh của người review, và chúng đạt trên code của trợ lý. Các bài kiểm thử ẩn xem một script đọc được gì, diễn đàn nhận được gì, các thuộc tính của mọi cookie, body của login, và chúng bảo đảm tên người học vẫn hiện trên màn hình."),
        challenge("chal_coding_nas_422"),

        h2("7. Cách kiểm chứng bản sửa"),
        bullets([
            "**DevTools, Application > Cookies.** HttpOnly được tick trên cả hai token; Domain hiện `api.codedev.test` (không có dấu chấm đứng đầu) cho chúng và `.codedev.test` chỉ cho display_name; Path của cookie refresh là `/auth/refresh`.",
            "**DevTools Console.** `document.cookie` chỉ hiện `display_name=...`; `localStorage.length` là 0 sau khi đăng nhập.",
            "**Một bài kiểm thử API đọc các header thô.** Với supertest, `res.headers[\"set-cookie\"]` là một mảng chuỗi: assert rằng mỗi cookie token chứa `HttpOnly`, `Secure` và giá trị SameSite của nó và không chứa `Domain=`, và assert rằng `JSON.stringify(res.body)` không chứa token nào.",
            "**Tab Network trên một subdomain khác.** Mở forum.codedev.test sau khi đăng nhập: header Cookie của request không được chứa token.",
            "**Log.** Tìm `refresh_token=` trong log API và proxy của một ngày; sau bản sửa nó chỉ nên xuất hiện ở các request `/auth/refresh`, và chỉ khi có thứ gì đó ghi log cookie (bài 4.3).",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Một chuỗi thuộc tính cho mọi cookie.** Những nhu cầu của giá trị hiển thị (đọc được, dùng chung với app) rò sang các token. Cách nhận ra: một hằng số hoặc object tùy chọn dùng chung được hơn một `Set-Cookie` sử dụng.",
            "**`Domain` đặt thành domain cha \"cho nó chạy\".** Mọi subdomain, kể cả những cái do nhà cung cấp vận hành, đều nhận cookie. Cách nhận ra: `Domain=` trên một cookie token; DevTools hiện một dấu chấm đứng đầu.",
            "**Tin rằng SameSite bảo vệ trước subdomain.** Mọi subdomain đều là cùng một site. Cách nhận ra: SameSite=Strict bên cạnh một Domain cha trong một bình luận review nói \"giờ thì an toàn rồi\".",
            "**`__Host-` trên một cookie có Path hẹp.** Trình duyệt lặng lẽ bỏ nó và refresh thất bại. Cách nhận ra: một tên `__Host-` bên cạnh `Path=/auth/...`, hoặc một cookie thiếu trong DevTools ngay sau khi đăng nhập.",
            "**Token trong body \"cho tiện\".** Nếu body có token, sẽ có code nào đó lưu nó. Cách nhận ra: `accessToken` trong JSON của một response login, hoặc `localStorage.setItem` với một token ở frontend.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Bắt đầu từ việc ai cần từng giá trị: token chỉ dành cho API, nên chúng sống trong các cookie HttpOnly, Secure, host-only với một SameSite tường minh và Path hẹp nhất; chỉ những giá trị không nhạy cảm như tên hiển thị mới được phép đọc được.",
            "Mỗi flag trả lời một mối đe dọa: HttpOnly (script), Secure (HTTP không mã hóa), Domain (những host nào), Path (những endpoint nào), SameSite (các site khác), prefix (để trình duyệt cưỡng chế). HttpOnly hạn chế những gì XSS đánh cắp được; nó không chặn XSS.",
            "Code auth do AI viết thường chạy được mà vẫn sai. Hãy review nó theo một checklist và hậu thuẫn lần review bằng các bài kiểm thử phủ định: không có token trong body, trong document.cookie, trong localStorage, hay trên một subdomain khác.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 6265, HTTP State Management Mechanism: mục 4.1.2 (Domain, Path, Secure, HttpOnly) và mục 8 (các cân nhắc bảo mật) - datatracker.ietf.org/doc/html/rfc6265",
            "OWASP Session Management Cheat Sheet: cookie, Domain và Path, HttpOnly và SameSite - cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html",
            "MDN Web Docs: Set-Cookie, gồm cả các prefix __Secure- và __Host- cùng SameSite",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy lần thay đổi đăng nhập hoặc session gần nhất trong một dự án bạn đang làm và điền bảng review ở mục 3 cho mọi giá trị nó đặt. Sau đó viết ba bài kiểm thử phủ định (body, document.cookie, subdomain khác). Lần tới khi bạn nhờ một trợ lý AI viết code auth, hãy dán bảng đó vào prompt và yêu cầu các bài kiểm thử đó trong cùng câu trả lời."),
    ],
});
