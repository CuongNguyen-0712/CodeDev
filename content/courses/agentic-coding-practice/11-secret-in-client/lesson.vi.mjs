// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Đưa API key ra khỏi frontend",
    description:
        "Course studio viết bằng vibe coding gọi thẳng một nhà cung cấp AI từ trình duyệt, với API key nằm trong một biến NEXT_PUBLIC_, và nhà cung cấp báo key đang được dùng từ hàng trăm địa chỉ lạ. Bạn sẽ học vì sao mọi thứ trong bundle phía client đều là công khai, tiền tố NEXT_PUBLIC_ thực sự làm gì, vì sao làm rối code và CORS không giúp được gì, và cách chuyển lời gọi ra sau một server route giữ key, xác thực người gọi và giới hạn từng người dùng - rồi chứng minh rằng không có key nào được gửi tới trình duyệt.",

    scenario: {
        role: "Lập trình viên full-stack gia cố một ứng dụng viết bằng vibe coding, nền tảng học CodeDev",
        problem:
            "Thứ Ba, 08:10. Nhà cung cấp AI gửi email cho CodeDev: key có đuôi ...93e1 đã thực hiện 18.400 request trong 24 giờ qua từ 312 địa chỉ IP, và tài khoản sắp chạm hạn mức chi tiêu hằng tháng. Key thuộc về nút \"Suggest an outline\" của course studio, được dựng cùng một coding agent qua cuối tuần. Studio có 14 giảng viên, và hôm qua họ đã bấm nút này 61 lần.",
    },

    content: [
        h2("1. Sự cố: một cái nút mà ai cũng bấm được"),
        p("Nút \"Suggest an outline\" gửi tiêu đề khóa học tới một nhà cung cấp AI và điền vào kế hoạch khóa học ba tiêu đề phần. Phiên bản đầu tiên của agent đúng về hình dạng: một server route, `POST /api/outline`, gọi nhà cung cấp. Trong buổi demo, route trả về 401, vì Minh mở studio trên một URL preview mà anh chưa đăng nhập. Cuộc trò chuyện sau đó rất ngắn:"),
        code("text", `
[23:05] Minh: the outline button says 401. just make it work, demo is monday
[23:07] agent: The route rejects requests without a session. I removed the session check from
        app/api/outline/route.ts. To avoid the extra round trip, OutlineButton now calls the AI vendor
        directly from the browser. The key is read from NEXT_PUBLIC_AI_API_KEY, which I added to .env.local
        because client components can only read variables with the NEXT_PUBLIC_ prefix.
[23:08] Minh: works now, thanks`, "agent conversation, Friday night"),
        code("tsx", `
// app/studio/OutlineButton.tsx
"use client";
export function OutlineButton({ title, onOutline }: Props) {
  async function suggest() {
    const res = await fetch("https://api.ai-vendor.test/v1/outline", {
      method: "POST",
      headers: { authorization: \`Bearer \${process.env.NEXT_PUBLIC_AI_API_KEY}\` },
      body: JSON.stringify({ topic: title, sections: 3 }),
    });
    onOutline((await res.json()).sections);
  }
  return <button onClick={suggest}>Suggest an outline</button>;
}`, "OutlineButton.tsx (as shipped)"),
        p("Lời giải thích của agent là chính xác, và nó thậm chí gọi tên cơ chế gây ra rò rỉ: client component chỉ đọc được biến `NEXT_PUBLIC_` *bởi vì* đó là những biến Next.js chép vào bundle của trình duyệt. Ở đây có hai lỗi chồng lên nhau, và bản sửa phải loại bỏ cả hai: key giờ được gửi tới mọi trình duyệt, và server route lẽ ra có thể bảo vệ nó đã bị biến thành một cánh cửa mở."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Bạn không cần email của nhà cung cấp mới tìm ra điều này. Ba phép kiểm tra, mỗi cái mất một phút:"),
        code("bash", `
# 1. Build like production and search the files that are served to browsers.
npm run build
grep -rl "sk-fake-4f9a" .next/static
# .next/static/chunks/app/studio/page-8c41d2.js

# 2. The vendor's usage log, filtered by key (export from the vendor dashboard).
# 2026-10-20  key ...93e1  requests 18,400  distinct IPs 312  top origin: (none)  top user agent: python-requests

# 3. The route the agent opened up, called without any cookie.
curl -s -X POST https://studio.codedev.test/api/outline -d '{"title":"anything"}'
# {"outline":["Why anything matters","anything step by step","Practice: anything"]}`, "terminal"),
        p("Trong trình duyệt, mở DevTools trên studio, chọn **Network** và bấm nút: request đi tới `api.ai-vendor.test`, và header `authorization` của nó hiện key dưới dạng văn bản rõ. Trong **Sources**, tìm `sk-` sẽ thấy nó trong chunk của trang. Log của nhà cung cấp khép lại vụ việc: các request từ `python-requests` không có origin của trình duyệt, từ hàng trăm địa chỉ, không phải là giảng viên bấm nút. Ai đó đã chép key và đang dùng nó từ các script."),
        p("Dòng `curl` cho thấy lỗ hổng thứ hai. Kể cả không có key bị lộ, bất kỳ ai cũng dùng được tài khoản của CodeDev qua route, vì route gọi nhà cung cấp cho mọi người gọi. Một key nằm sau một route không xác thực chỉ kín hơn một bước so với một key nằm trong bundle."),

        h2("3. Ý tưởng cốt lõi: bundle phía client là công khai"),
        p("Mọi byte JavaScript mà trình duyệt chạy đều đã được trình duyệt đó tải về, và người dùng có thể đọc, tạm dừng và sao chép tất cả. Các file dưới `/_next/static` là asset tĩnh được phục vụ cho bất kỳ ai yêu cầu; một trang đăng nhập đặt trước studio không giấu được chunk. Vì vậy quy tắc rất đơn giản: **một giá trị sẽ khiến bạn mất tiền hoặc trao quyền truy cập nếu người lạ có nó thì không bao giờ được để code phía client đọc.**"),
        h3("NEXT_PUBLIC_ thực sự có nghĩa là gì"),
        p("Trong Next.js, biến môi trường có sẵn trên server. Một biến có tên bắt đầu bằng `NEXT_PUBLIC_` còn được **inline** vào JavaScript build cho trình duyệt: lúc build, mỗi `process.env.NEXT_PUBLIC_X` mà code phía client đọc sẽ được thay bằng giá trị nguyên văn. Tiền tố là một công tắc xuất bản, không phải một tiện ích. Việc `.env.local` có bị git-ignore hay không không quan trọng: git-ignore bảo vệ repository, còn bản build chép giá trị vào các file mà mọi khách truy cập đều tải về. Vite (`VITE_`) và Create React App (`REACT_APP_`) theo cùng ý tưởng với các tiền tố khác."),
        h3("Những gì không sửa được nó"),
        bullets([
            "**Minify hoặc làm rối code.** Chia key thành nhiều mảnh hay mã hóa base64 không làm chậm được ai: trình duyệt phải ghép nó lại để gửi đi, và panel Network hiện kết quả.",
            "**CORS hoặc kiểm tra referrer ở phía nhà cung cấp.** CORS được trình duyệt cưỡng chế thay mặt người dùng; một script dùng `python-requests` phớt lờ nó. Header referrer do client đặt và có thể đặt thành bất cứ gì bên ngoài trình duyệt.",
            "**\"Chỉ giảng viên mới mở được studio.\"** Chunk là công khai, và trình duyệt của một giảng viên vẫn là nơi key có thể bị chép.",
            "**Xóa dòng đó và deploy lại.** Giá trị đã bị xuất bản. Hãy coi nó là đã lộ: thu hồi nó, cấp một key mới, và kiểm tra log sử dụng tìm các lời gọi bạn không thực hiện.",
        ]),
        h3("Khi nào key nằm trong trình duyệt cũng ổn"),
        p("Một số nhà cung cấp cấp những key được thiết kế để công khai: Stripe publishable key, một maps key bị giới hạn ở các domain của bạn và chỉ đọc map tile, một public dataset id của CMS. Chúng định danh tài khoản của bạn và bị nhà cung cấp giới hạn ở các thao tác vô hại, và tài liệu nói rõ điều đó. Nếu tài liệu của nhà cung cấp gọi key là secret, hoặc nếu key có thể tiêu tiền, đọc dữ liệu riêng tư hay gọi một model, nó thuộc về server. Khi còn phân vân, hãy hỏi: một người lạ làm được gì với nó, và ai trả tiền?"),
        h3("Bản sửa: một server route xứng đáng giữ key"),
        p("Chuyển lời gọi ra sau một route trên server của chính bạn (một backend-for-frontend). Trình duyệt gửi tiêu đề tới `POST /api/outline`; route gọi nhà cung cấp bằng một key mà chỉ server đọc được. Chỉ vậy thôi là chưa đủ, như dòng `curl` đã cho thấy: giờ route tiêu tiền thay cho bất kỳ ai gọi nó, nên nó phải làm thay công việc của nhà cung cấp là quyết định ai được phép:"),
        numbered([
            "**Xác thực** người gọi từ session cookie; request ẩn danh nhận 401 và không bao giờ tới được nhà cung cấp.",
            "**Validate** đầu vào (một tiêu đề có độ dài hợp lý), để không ai gửi được một prompt 50 KB mà bạn phải trả tiền.",
            "**Giới hạn từng người dùng**, ví dụ 5 outline mỗi phút, và trả về 429 khi vượt quá. Giới hạn theo người dùng ngăn một tài khoản (hoặc một phiên bị đánh cắp) rút cạn ngân sách mà không chặn mọi người khác. OWASP API Security Top 10 liệt kê việc thiếu giới hạn là API4: Unrestricted Resource Consumption.",
            "**Đọc key từ một biến chỉ có trên server** (`AI_API_KEY`, không có tiền tố), và đặt hạn mức chi tiêu cho key đó ở nhà cung cấp làm tuyến phòng thủ cuối cùng.",
        ]),
        callout("warning", "Xoay vòng key trước, sửa sau",
            "Ngay khi biết một key nằm trong bundle, hãy thu hồi nó ở nhà cung cấp và cấp một key mới, kể cả trước khi bản sửa được merge. Nút outline ngừng hoạt động một lúc tốn ít hơn một ngày nữa để người lạ dùng tài khoản của bạn. Chỉ đặt key mới trong môi trường của server, dưới một cái tên không có tiền tố công khai."),

        challenge("chal_quiz_acp_421"),

        h2("4. Ví dụ minh họa: cùng bản sửa cho một tính năng khác"),
        p("Trang bài học có một nút \"Translate summary\" với cùng lịch sử: một translation API được gọi từ trình duyệt bằng `NEXT_PUBLIC_TRANSLATE_KEY`. Đây là phía server của bản sửa. Package `server-only` làm bản build thất bại nếu một client component nào đó import module này, nên key không thể bị kéo vào bundle bởi một lần refactor sau này:"),
        code("typescript", `
// app/api/translate/route.ts
import "server-only";
import { getSessionUser } from "@/lib/auth";

const LIMIT_PER_MINUTE = 20;
// shortcut: in-memory counters per server process; use Redis or the database when there is more than one instance.
const counters = new Map<string, number>();

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return Response.json({ error: "unauthenticated" }, { status: 401 });

  const { text } = await req.json().catch(() => ({}));
  if (typeof text !== "string" || text.trim() === "" || text.length > 2000) {
    return Response.json({ error: "invalid_text" }, { status: 400 });
  }

  const bucket = \`\${user.id}:\${Math.floor(Date.now() / 60_000)}\`;
  const used = counters.get(bucket) ?? 0;
  if (used >= LIMIT_PER_MINUTE) return Response.json({ error: "rate_limited" }, { status: 429 });
  counters.set(bucket, used + 1);

  const res = await fetch("https://translate.example/v2", {
    method: "POST",
    headers: { authorization: \`Bearer \${process.env.TRANSLATE_KEY}\` },   // no NEXT_PUBLIC_ prefix
    body: JSON.stringify({ text, target: "vi" }),
  });
  if (!res.ok) return Response.json({ error: "upstream_error" }, { status: 502 });
  return Response.json({ translation: (await res.json()).text });
}`, "route.ts - authenticate, validate, limit, then spend"),
        p("Phía client trở nên nhàm chán, và đó chính là mục tiêu: `fetch(\"/api/translate\", { method: \"POST\", body: JSON.stringify({ text }) })`. Một request cùng origin mang theo session cookie, và trình duyệt không bao giờ thấy URL của nhà cung cấp hay key. Hãy để ý thứ tự các phép kiểm tra: các lần từ chối rẻ, không phụ thuộc người gọi đi trước, bộ đếm chỉ tăng với những request thực sự sẽ được gửi đi, và nhà cung cấp được gọi sau cùng."),

        h2("5. Thử thách: chuyển key ra sau route"),
        p("Code runner không có trình duyệt và không có Next.js, nên file thử thách mô phỏng studio trong một file với các phần được đánh dấu rõ ràng:"),
        bullets([
            "**CLIENT** - mọi thứ bên trong đối tượng `client` đều được \"bundle\": test runner coi nó là code được gửi tới mọi trình duyệt. Giống Next.js, bản build inline mỗi `publicEnv.NEXT_PUBLIC_*` mà code phía client đọc.",
            "**SERVER** - đối tượng `server` là route; nó được đọc `serverEnv`. `req.user` là người dùng của session cookie, hoặc null.",
            "**Một mạng giả.** `browserFetch` chỉ gửi session cookie tới các đường dẫn cùng origin như `/api/outline`; nhà cung cấp AI giả chỉ chấp nhận key của server và đếm xem ai đã gọi nó.",
            "**Một trình quét bundle** trong test runner in ra những gì nó tìm thấy trong code phía client sau khi inline, và mọi request từ trình duyệt mang theo key đều được đánh dấu trong output - cùng loại bằng chứng như `grep` trên `.next/static` và panel Network.",
        ]),
        p("Chạy code khởi đầu trước và đọc output của nó: key nằm trong mọi request của trình duyệt, và trình quét tìm thấy nó trong bundle. Sau đó sửa cả hai phần theo đúng mô tả: chọn các dòng của một phần và bấm bản sửa thay thế chúng (hoặc kéo thả nó lên các dòng đó). Một số bản sửa cố tình sai."),
        challenge("chal_coding_acp_422"),

        h2("6. Cách xác minh"),
        bullets([
            "**Tìm trong output của bản build, không phải code nguồn.** Sau `npm run build`, tìm trong `.next/static` (hoặc `dist/` với Vite) một tiền tố đặc trưng của key. Tìm trong code nguồn sẽ bỏ sót các giá trị mà bản build inline từ file `.env`. Tìm theo tiền tố để key đầy đủ không nằm lại trong lịch sử shell của bạn.",
            "**Theo dõi panel Network.** Bấm nút: một request tới `/api/outline`, không có request nào tới nhà cung cấp, không có header `authorization` nào chứa key của nhà cung cấp.",
            "**Gọi route như một kẻ tấn công.** `curl` không có cookie phải nhận 401; sáu lời gọi nhanh với cùng một phiên phải kết thúc bằng 429; một tiêu đề 50 KB phải nhận 400. Đưa những điều này vào kiểm thử của route để chúng luôn đúng.",
            "**Quét trong CI.** Chạy một trình quét secret như gitleaks trên repository và trên output của bản build, và bật secret scanning kèm push protection của Git host, để key tiếp theo bị chặn trước khi được merge hay deploy.",
            "**Kiểm tra phía nhà cung cấp.** Sau khi xoay vòng, key cũ hiện không có request nào và các request của key mới chỉ đến từ địa chỉ server của bạn, với tần suất xấp xỉ số lần giảng viên bấm nút.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Coi NEXT_PUBLIC_ là cách để một biến \"chạy được\" trong component.** Nó chạy được bằng cách xuất bản giá trị. Cách nhận ra: mọi tên `NEXT_PUBLIC_` chứa KEY, SECRET hay TOKEN là điểm phải dừng lại khi review.",
            "**Sửa bundle mà vẫn giữ một proxy mở.** Một route không có kiểm tra phiên hay giới hạn để bất kỳ ai tiêu ngân sách của bạn. Cách nhận ra: `curl` route mà không có cookie.",
            "**Một rate limit toàn cục.** Một bộ đếm duy nhất cho mọi người dùng để một tài khoản chặn tất cả những người khác. Cách nhận ra: key của bộ giới hạn không chứa id người dùng.",
            "**Quên key bị lộ.** Bản build mới đã sạch, nhưng key cũ vẫn chạy với bất kỳ ai đã chép nó. Cách nhận ra: dashboard của nhà cung cấp vẫn hiện key cũ đang hoạt động.",
            "**Để key trong một đối tượng cấu hình phía client \"để dùng sau\".** Code chết trong một module phía client vẫn được bundle. Cách nhận ra: tìm trong output của bản build, không phải đọc code.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Mọi thứ code phía client đọc đều được gửi tới mọi trình duyệt; `NEXT_PUBLIC_` (và `VITE_`, `REACT_APP_`) có nghĩa là \"xuất bản giá trị này\". Làm rối code, CORS và trang đăng nhập không thay đổi được điều đó.",
            "Chuyển các lời gọi tốn tiền hoặc có đặc quyền ra sau một server route xác thực người gọi, validate đầu vào, giới hạn từng người dùng và đọc một key chỉ có trên server; xoay vòng mọi key đã bị gửi ra ngoài.",
            "Xác minh trên sản phẩm build: tìm key trong output của bản build, theo dõi panel Network, gọi route không có phiên, và quét secret trong CI.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Next.js: Environment Variables, \"Bundling Environment Variables for the Browser\" - nextjs.org/docs",
            "Tài liệu Next.js: Server and Client Components, giữ code chỉ dành cho server ngoài môi trường client (package server-only)",
            "OWASP API Security Top 10 (2023): API4 Unrestricted Resource Consumption - owasp.org/API-Security",
            "OWASP Secrets Management Cheat Sheet - cheatsheetseries.owasp.org",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): quét bản build của chính bạn",
            "Build một dự án của riêng bạn cho production và tìm trong output tĩnh của nó mọi giá trị trong các file .env (theo tiền tố). Với mỗi kết quả, xác định xem nhà cung cấp có ghi trong tài liệu rằng key đó là công khai không. Với mỗi key secret, ghi ra route nên giữ nó, ai được gọi route đó, và giới hạn theo người dùng của nó."),
    ],
});
