// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
// Mọi key, token và mật khẩu trong file này đều là giả.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Giữ secret ngoài prompt: che trước khi dán",
    description:
        "Một lập trình viên đã dán log của một job thất bại cùng file .env production vào khung chat AI, và bản nháp issue GitHub công khai do trợ lý viết đã mang theo mật khẩu database. Bạn sẽ học nội dung prompt đi đâu, secret ẩn trong log, header và URL như thế nào, vì sao một danh sách tên biến không phải là một chính sách che secret, cách che theo hình dạng bằng placeholder có kiểu để văn bản vẫn hữu ích, cách giữ coding agent tránh xa các file .env, và cần làm gì khi một secret đã rời khỏi máy của bạn.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Job bảng xếp hạng chạy hằng đêm trên https://api.codedev.test thất bại với lỗi \"password authentication failed\". Để được giúp nhanh, một lập trình viên đã dán stack trace và toàn bộ .env.production vào một cuộc chat với trợ lý AI, rồi nhờ nó soạn một báo cáo bug cho thư viện connection pool. Lập trình viên đăng bản nháp đó thành một issue GitHub công khai. Hai ngày sau, audit log của database cho thấy một lần đăng nhập thành công với tư cách codedev_app từ một địa chỉ bên ngoài mạng của công ty.",
    },

    content: [
        h2("1. Sự cố: một báo cáo bug mang theo mật khẩu"),
        p("Không có gì trong yêu cầu trông nguy hiểm. Lập trình viên muốn có câu trả lời và đưa cho trợ lý mọi thứ có thể giúp ích:"),
        code("text", `
Why does this fail after the deploy? Log and config below.

Error: password authentication failed for user "codedev_app"
    at Pool.connect (node_modules/pg-pool/index.js:45:11)
    at refreshLeaderboard (jobs/leaderboard.ts:18:22)

# .env.production
NODE_ENV=production
DATABASE_URL=postgres://codedev_app:Fake-Passw0rd!@db.codedev.test:5432/codedev
JWT_SECRET=FAKE-jwt-secret-for-the-course
OPENAI_API_KEY=sk-codedev-FAKE-0000000000000000`, "the prompt (secrets replaced with fakes here)"),
        p("Trợ lý tìm ra nguyên nhân (lần deploy đã xoay vòng mật khẩu trong secret manager nhưng không cập nhật trong môi trường của job) và, khi được nhờ, soạn một báo cáo bug \"với mọi chi tiết maintainer cần\". Nó làm đúng điều được yêu cầu: bản nháp chứa cấu hình mà nó đã được đưa. Lập trình viên đọc lướt, thấy một issue được viết tốt, và đăng nó."),
        p("Hai vụ rò rỉ riêng biệt đã xảy ra. Vụ thứ nhất là chính việc dán: bốn secret production bị gửi tới một dịch vụ bên thứ ba, nằm ngoài các công cụ đã được công ty phê duyệt. Vụ thứ hai là bản nháp: **văn bản bạn đưa vào prompt có thể quay lại trong output**, và output được chép vào issue, commit message, phần mô tả pull request và tài liệu. Vụ thứ hai là thứ kẻ tấn công tìm thấy."),

        h2("2. Đọc bằng chứng"),
        p("Audit log của database làm sự cố lộ diện. Các lần đăng nhập với tư cách `codedev_app` bình thường đến từ các job runner trong một mạng riêng:"),
        code("text", `
2026-10-22 02:00:04 UTC  LOG: connection authorized: user=codedev_app database=codedev host=10.20.3.14
2026-10-23 02:00:03 UTC  LOG: connection authorized: user=codedev_app database=codedev host=10.20.3.14
2026-10-24 17:42:51 UTC  LOG: connection authorized: user=codedev_app database=codedev host=203.0.113.77
2026-10-24 17:43:09 UTC  LOG: statement: SELECT email, display_name FROM identity.users LIMIT 1000`, "database audit log"),
        p("Issue công khai được tạo lúc 09:40 ngày 2026-10-22. Tìm `codedev.test` trong đó cho ra toàn bộ connection string chỉ trong vài giây, đó là điều các trình quét tự động làm cả ngày trên các repository công khai. Phản ứng tiếp theo là quy trình chuẩn cho một thông tin xác thực bị rò rỉ, và nó không phụ thuộc vào việc rò rỉ xảy ra ở đâu:"),
        numbered([
            "**Thu hồi và thay thế** mọi secret có trong đoạn dán: mật khẩu database, `JWT_SECRET` (việc này cũng đăng xuất mọi người học) và key OpenAI. Xóa issue hay đoạn chat không làm secret hết bị rò rỉ.",
            "**Kiểm tra việc sử dụng** từng thông tin xác thực trong khoảng giữa lúc rò rỉ và lúc xoay vòng: audit log của database, trang usage của nhà cung cấp API, các lần đăng nhập.",
            "**Tìm con đường** secret đã đi, để secret tiếp theo không đi theo nó: ở đây là một file `.env` đầy đủ được dán vào khung chat, và một bản nháp được đăng mà không được đọc như một người review sẽ đọc.",
        ]),

        h2("3. Ý chính: prompt là một tin nhắn gửi cho người khác"),
        p("Bất cứ thứ gì bạn gõ vào trợ lý đều rời khỏi máy của bạn. Tùy sản phẩm và gói dịch vụ, văn bản đi tới server của nhà cung cấp, có thể được giữ lại một thời gian theo chính sách lưu trữ của họ, có thể bị extension hoặc plugin của trình duyệt nhìn thấy, có thể nằm trong một link chia sẻ cuộc hội thoại, và trong một coding agent thì trở thành một phần ngữ cảnh mà agent dùng lại ở các bước sau. Công ty của bạn có thể đã phê duyệt một công cụ có kiểm soát dữ liệu mà không duyệt công cụ khác. Không điều nào trong số đó là lý do để không dùng AI; đó là lý do để đối xử với prompt như một email gửi cho nhà cung cấp bên ngoài: **gửi thứ họ cần, không phải thứ bạn có**."),
        h3("Secret ẩn theo hình dạng, không chỉ theo tên"),
        p("Lớp phòng thủ đầu tiên mà phần lớn mọi người viết là một danh sách các tên \"trông giống secret\": `apiKey`, `secret`, `token`. Nó bắt được `JWT_SECRET=...` và bỏ sót phần lớn những gì có trong một log thật:"),
        bullets([
            "**Connection string**: `postgres://user:password@host` mang theo mật khẩu mà không có tên key nào cả. Host và user hữu ích cho trợ lý; mật khẩu thì không bao giờ.",
            "**HTTP header**: `Authorization: Bearer <token>`. Tên header không có trong danh sách từ khóa secret của ai cả.",
            "**JWT**: ba phần base64url bắt đầu bằng `eyJ`, trong cookie, query string và log. Một JWT phiên đăng nhập là một lượt đăng nhập dùng được cho tới khi nó hết hạn.",
            "**Private key**: một khối `-----BEGIN ... PRIVATE KEY-----` từ một script deploy hay một config map.",
            "**Tiền tố nổi tiếng**: các nhà cung cấp cố ý làm key của họ dễ nhận ra để trình quét tìm được, ví dụ `sk-` (một số nhà cung cấp AI), `ghp_` (personal access token của GitHub) và `AKIA` (access key ID của AWS).",
            "**Dòng .env** có tên nhạy cảm: `*_SECRET`, `*_TOKEN`, `*_PASSWORD`, `*_KEY`.",
        ]),
        p("Vì vậy một bước che secret cần các quy tắc theo **hình dạng** lẫn theo tên, áp dụng theo thứ tự hợp lý: các hình dạng cụ thể trước (một JWT bên trong header `Bearer` nên được báo là JWT), quy tắc chung `NAME=value` sau cùng."),
        h3("Placeholder có kiểu giữ cho prompt hữu ích"),
        p("Thay secret bằng `***` hoặc xóa dòng sẽ vứt bỏ thông tin mà trợ lý cần. `[REDACTED:password]` giữ lại ý nghĩa: trợ lý vẫn thấy rằng URL có một mật khẩu, rằng header mang một bearer token, rằng `SESSION_TOKEN` chứa một JWT. Giữ nguyên mọi ký tự khác cũng quan trọng: số dòng, thụt lề và nội dung lỗi chính xác thường chính là bằng chứng."),
        code("text", `
DATABASE_URL=postgres://codedev_app:[REDACTED:password]@db.codedev.test:5432/codedev
JWT_SECRET=[REDACTED:env]
OPENAI_API_KEY=[REDACTED:api_key]`, "the same .env after redaction"),
        p("Với phiên bản này, trợ lý vẫn trả lời được câu hỏi thật (\"job có đang đọc mật khẩu mới không?\") vì cấu trúc còn nguyên vẹn."),
        h3("Khi nào che secret là công cụ sai"),
        bullets([
            "**Đừng dán thứ bạn không cần.** Sự cố chỉ cần stack trace và tên biến, không cần cả file `.env`. Bỏ file ra khỏi đoạn dán tốt hơn là che nó.",
            "**Regex không giải quyết được dữ liệu cá nhân.** Tên, email và bài nộp của người học trong một bản dump database cần một quyết định về việc chúng có được phép rời đi hay không, và thường thì nên dùng dữ liệu tổng hợp thay thế. Quy tắc che email trong bài học này là một tiện ích, không phải một chính sách quyền riêng tư.",
            "**Che secret là lưới an toàn, không phải giấy phép.** Một secret bị bỏ sót vẫn là bị rò rỉ. Hãy luôn sẵn sàng các bước xoay vòng ở mục 2.",
        ]),

        challenge("chal_quiz_aad_421"),

        h2("4. Ví dụ minh họa: che khi gửi đi, và rào agent lại"),
        p("Hãy làm cho con đường an toàn trở thành con đường dễ dàng. Một lệnh nhỏ trong repository đọc văn bản từ standard input, che secret và in ra bản tóm tắt, để \"dán vào trợ lý\" trở thành \"cho đi qua `paste-safe` trước\":"),
        code("typescript", `
// scripts/paste-safe.ts - usage: some-command 2>&1 | npx tsx scripts/paste-safe.ts > safe.txt
import { readFileSync } from "node:fs";
import { redactSecrets } from "../lib/redactSecrets";

const raw = readFileSync(0, "utf8");
const { text, counts } = redactSecrets(raw, { redactEmails: true });

const found = Object.entries(counts).filter(([, n]) => n > 0).map(([type, n]) => \`\${type}: \${n}\`);
process.stderr.write(found.length ? \`redacted \${found.join(", ")}\\n\` : "no secrets found\\n");
process.stdout.write(text);`, "paste-safe.ts"),
        p("Bản tóm tắt đi ra standard error để không bao giờ lẫn vào văn bản bạn dán, và nó cho bạn biết đã tìm thấy gì: nếu nó nói `password: 1` với một log lẽ ra không chứa mật khẩu nào, bản thân điều đó đã là một bug đáng biết."),
        p("Một coding agent cần một loại rào khác, vì nó tự đọc file. Hãy nói cho công cụ biết những file nào nó không bao giờ được mở. Trong Claude Code, đó là một quy tắc deny trong cấu hình dự án; Cursor có một file ignore và GitHub Copilot có thiết lập content exclusion cho cùng mục đích. Hãy kiểm tra mỗi công cụ bao phủ những chế độ nào: tại thời điểm viết bài, content exclusion của Copilot không được áp dụng trong chế độ Edit và Agent của Copilot Chat trong VS Code, còn các quy tắc deny của Claude Code bao phủ các tool thao tác file và các lệnh file như `cat`, nhưng không bao phủ một script mà agent chạy và tự mở file (sandbox của nó chặn việc đó ở tầng hệ điều hành):"),
        code("json", `
{
  "permissions": {
    "deny": [
      "Read(./.env)",
      "Read(./.env.*)",
      "Read(./secrets/**)"
    ]
  }
}`, ".claude/settings.json"),
        p("Giữ secret thật ngoài working tree ở những chỗ bạn làm được (một secret manager, biến môi trường được đưa vào lúc chạy), và giữ một file `.env.example` với giá trị giả để agent đọc thay thế. Một agent cần biết có những biến nào có thể học điều đó từ file ví dụ."),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Kiểm thử bộ che secret bằng fixture**, như thử thách bên dưới: mỗi loại một secret giả, những thứ trông giống mà không được che (`task-...`, \"Bearer tokens are...\", một public key), kết thúc dòng CRLF, và một phép kiểm tra rằng output chỉ khác input bên trong các placeholder.",
            "**Đọc bản tóm tắt trước khi dán.** Không có phát hiện nào trên một log bạn biết là có chứa token nghĩa là bộ che secret có lỗ hổng.",
            "**Chạy một trình quét secret** trên những gì rời đi qua Git: GitHub secret scanning với push protection, hoặc một trình quét như gitleaks trong CI. Các trình quét dùng cùng ý tưởng (hình dạng và tiền tố đã biết) và bắt được những gì lọt qua con người.",
            "**Đọc output của AI như văn bản gửi đi.** Trước khi một issue, commit message hay phần mô tả pull request do AI soạn được đăng, hãy tìm trong đó `://`, `Bearer`, `eyJ`, `BEGIN` và tên miền của chính bạn.",
            "**Kiểm thử hàng rào của agent.** Nhờ agent in `.env` trong một phiên thử và xác nhận rằng công cụ từ chối.",
        ]),

        h2("6. Lỗi thường gặp, và cách nhận ra"),
        bullets([
            "**Chỉ che theo tên biến.** Cách nhận ra: một bộ che secret có một danh sách từ và không có quy tắc nào cho `://user:pass@`, `Bearer` hay `eyJ`. Bài trắc nghiệm cho thấy những gì lọt qua.",
            "**Phá hủy ngữ cảnh.** Cách nhận ra: các đoạn dán đã che đầy `***` khiến trợ lý sau đó phải hỏi biến nào là biến nào. Hãy dùng placeholder có kiểu và giữ mọi thứ khác nguyên từng byte.",
            "**Khớp quá tay.** Cách nhận ra: `task-0123...` hay câu \"Bearer tokens are sent...\" bị biến thành placeholder. Ranh giới và độ dài tối thiểu giữ cho bộ che secret đúng mực, và một bộ che secret làm hỏng văn bản bình thường sẽ bị tắt đi.",
            "**Xóa thay vì xoay vòng.** Cách nhận ra: \"Tôi đã xóa tin nhắn\" trong một thread sự cố mà không có ticket xoay vòng nào. Một secret bị rò rỉ thì phải được xoay vòng, lần nào cũng vậy.",
            "**Để agent đọc `.env` \"chỉ để hiểu cấu hình\".** Cách nhận ra: transcript của agent cho thấy nội dung `.env`. Deny đường dẫn đó và cung cấp `.env.example`.",
        ]),

        h2("7. Dựng bộ che secret"),
        p("Viết `redactSecrets(text, { redactEmails })`: khối private key, mật khẩu trong connection string (giữ lại host), JWT, key `sk-`/`ghp_`/`AKIA`, bearer token và giá trị `.env` nhạy cảm trở thành placeholder có kiểu, email chỉ khi được yêu cầu, mọi ký tự khác giữ nguyên, và kết quả báo cáo đã thay bao nhiêu secret của mỗi loại. Mọi secret trong các bài kiểm thử đều là giả."),
        challenge("chal_coding_aad_422"),

        h2("8. Tóm tắt"),
        bullets([
            "Prompt rời khỏi máy của bạn, và nội dung của nó có thể quay lại trong output của trợ lý: dán thứ trợ lý cần, không bao giờ dán cả file `.env`, và đọc văn bản do AI soạn như văn bản gửi đi.",
            "Che theo hình dạng và theo tên, hình dạng cụ thể trước, với placeholder có kiểu giữ cho văn bản hữu ích và mọi ký tự khác không đổi; rào coding agent tránh xa các file secret.",
            "Một secret đã rời đi là đã bị rò rỉ: thu hồi và thay thế nó, rồi kiểm tra việc sử dụng nó. Xóa tin nhắn không hoàn tác được điều đó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Claude Code: settings và permissions (quy tắc deny cho việc đọc file) - code.claude.com/docs/en/permissions",
            "GitHub Docs: secret scanning và push protection; GitHub Copilot content exclusion - docs.github.com",
            "OWASP Cheat Sheet Series: Secrets Management Cheat Sheet",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy log hoặc stack trace gần nhất bạn đã dán vào trợ lý và cho nó chạy qua bộ che secret của bạn. Nó tìm thấy gì, và lẽ ra nó phải tìm thấy gì? Rồi thêm một quy tắc deny cho các file .env vào công cụ AI bạn dùng trong dự án của mình, tạo một .env.example với giá trị giả, và kiểm tra rằng công cụ từ chối mở file thật."),
    ],
});
