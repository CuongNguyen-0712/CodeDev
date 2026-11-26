// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Sửa lỗi: config loader in ra secret",
    description:
        "Một lần build CI thất bại đã in ra toàn bộ cấu hình, gồm cả API key của sandbox, ngay trên dòng lỗi thật, và một bản deploy preview đã đưa mật khẩu database vào thông báo crash của nó. Bạn sẽ học vì sao log là một kho dữ liệu có nhiều người đọc, vì sao việc che trong CI chỉ là tìm-và-thay-thế đúng một chuỗi, cách validate cấu hình lúc khởi động và báo vấn đề theo tên, cách ghi log một bản tóm tắt dựa trên danh sách secret tường minh thay vì đoán theo tên, và cách kiểm thử để không secret nào tới được một dòng log hay một thông báo lỗi.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Lần build CI #1187 của API CodeDev thất bại trên một pull request với \"Error: LOG_LEVEL invalid: verbose\". Một người viết nội dung mở log ra để xem vì sao thì nhận thấy dòng ngay trên lỗi là toàn bộ cấu hình dưới dạng JSON, gồm cả SANDBOX_API_KEY, key mà runner dùng để tạo sandbox. Cùng tuần đó, một bản deploy preview crash với \"DATABASE_URL invalid: postgres:/codedev_app:...\" - kèm cả mật khẩu - trong log của nhà cung cấp hosting. Cả hai dòng đều đến từ src/config.ts, module đầu tiên mà mọi tiến trình nạp.",
    },

    content: [
        h2("1. Sự cố: một dòng ngay trên lỗi"),
        p("Job CI build API bằng các biến của môi trường preview, được nó tải về từ nhà cung cấp hosting ở đầu job. Một pull request đã đặt `LOG_LEVEL=verbose` trong môi trường đó. Đây là đoạn cuối của log build:"),
        code("text", `
Run npx vercel env pull .env.local --environment=preview
Created .env.local
Run npm run build
> codedev-api@3.18.0 build
> next build
loading config {"NODE_ENV":"test","PORT":"8080","LOG_LEVEL":"verbose","PUBLIC_APP_URL":"https://app.codedev.test","DATABASE_URL":"postgres://codedev_app:FAKE-db-pass-0000@db.codedev.test:5432/codedev","JWT_SECRET":"FAKE-jwt-secret-for-tests-0000000000","SANDBOX_API_KEY":"sbx_FAKE_7f3a9c2e5b8d1046"}
Error: LOG_LEVEL invalid: verbose
    at loadConfig (src/config.ts:41:23)
Error: Process completed with exit code 1.`, "CI build #1187 (values replaced with fakes)"),
        p("Không có gì trong log đó được che. GitHub Actions che giá trị của những secret mà nó biết - những cái được tham chiếu dưới dạng `secrets.*` trong workflow. Các giá trị này đến từ một file mà job tải về, nên runner không hề biết chúng là secret. Log được giữ 90 ngày và bất kỳ ai có quyền đọc repository đều mở được: lập trình viên, team nội dung, nhà thầu."),
        p("Đây là code đã ghi ra nó. Nó được viết vội trong một lần sự cố trước đó và chưa từng được xem lại:"),
        code("typescript", `
// src/config.ts - before
function loadConfig(env: NodeJS.ProcessEnv): Config {
  const config = readSchema(env);
  console.log("loading config", JSON.stringify(config));   // "temporary", added during the preview outage

  for (const spec of SCHEMA) {
    const value = config[spec.name];
    if (value === undefined && spec.required) throw new Error(\`\${spec.name} is required\`);
    if (value !== undefined && !spec.valid(value)) throw new Error(\`\${spec.name} invalid: \${value}\`);
  }
  console.log("config ok:", summary(config));    // masks names matching /SECRET|PASSWORD/
  return config;
}`, "config.ts"),

        h2("2. Đọc bằng chứng: có bao nhiêu chỗ làm lộ?"),
        p("Trước khi sửa bất cứ thứ gì, hãy liệt kê mọi đường đi từ một secret tới một output. Tìm trong log một mẩu dễ nhận ra của giá trị sẽ cho bạn biết nó đã đi tới đâu:"),
        code("bash", `
# GitHub Actions logs of the last 100 runs of the build workflow
$ gh run list --workflow build.yml --limit 100 --json databaseId --jq '.[].databaseId' \\
    | xargs -I{} sh -c 'gh run view {} --log 2>/dev/null | grep -q "sbx_" && echo {}'
9187254410
9179931862
9164408127

# The preview deploy log, downloaded from the hosting provider
$ grep -o 'DATABASE_URL invalid: [^ ]*' preview-deploy-9c1e.log
DATABASE_URL invalid: postgres:/codedev_app:FAKE-db-pass-0000@db.codedev.test/codedev`, "terminal"),
        p("Ba lần chạy, không phải một: mọi lần build thất bại đều in ra bản dump. Đọc loader với điều đó trong đầu sẽ thấy ba chỗ lộ riêng biệt:"),
        numbered([
            "**Bản dump lúc khởi động.** Nó in mọi giá trị trước bất kỳ phép kiểm tra nào, nên nó làm lộ ở mọi lần khởi động - thành công hay không.",
            "**Thông báo lỗi.** `invalid: ${value}` đặt giá trị sai vào exception. Handler cấp cao nhất của tiến trình in nó ra stderr, rồi các công cụ theo dõi lỗi và chú thích của CI chép nó đi xa hơn. Một URL gõ sai vẫn chứa một mật khẩu thật: ở đây `postgres:/` thiếu một dấu gạch chéo.",
            "**Phép thử secret của bản tóm tắt.** `/SECRET|PASSWORD/` khớp với `JWT_SECRET` nhưng không khớp `DATABASE_URL` hay `SANDBOX_API_KEY`, nên ngay cả dòng thành công \"an toàn\" cũng in cả hai ở dạng văn bản rõ.",
        ]),
        callout("warning", "Dọn dẹp theo đúng thứ tự",
            "Hãy rotate API key của sandbox và mật khẩu database trước: log đã đọc được suốt nhiều ngày. Sau đó xóa log của các lần chạy bị ảnh hưởng (trong giao diện Actions, menu của lần chạy có mục Delete all logs) và các log deploy. Xóa log mà không rotate chỉ che đi bằng chứng của vụ lộ."),

        h2("3. Ý tưởng cốt lõi: log là một kho dữ liệu có nhiều người đọc"),
        p("Log tạo cảm giác riêng tư vì bạn viết chúng cho chính mình. Trên thực tế chúng được chép tới nhà cung cấp CI, nhà cung cấp hosting, công cụ tổng hợp log, công cụ theo dõi lỗi và ticket hỗ trợ nơi ai đó đã dán chúng vào, mỗi nơi có danh sách truy cập và thời hạn lưu giữ riêng. Hãy coi một dòng log như một cột database mà mọi người trong công ty đọc được suốt nhiều tháng."),
        h3("Che là một phép tìm-và-thay-thế, không phải một sự bảo đảm"),
        p("Việc che trong CI thay đúng chuỗi của từng secret đã đăng ký bằng `***`. Nó không thể biết về những giá trị nó không được đưa, và nó không nhận ra các giá trị đã biến đổi: base64, URL-encoding, JSON escaping, một chuỗi con, hay một giá trị bị tách qua hai dòng đều lọt thẳng qua. Hãy dùng nó như tấm lưới cuối cùng. Nếu một job phải làm việc với một secret dẫn xuất, hãy đăng ký cả nó bằng `echo \"::add-mask::$DERIVED\"` trước khi bất cứ thứ gì in nó ra."),
        h3("Allowlist những gì bạn ghi log, từ schema"),
        p("Bản tóm tắt bị lỗi quyết định \"đây có phải secret không?\" dựa trên tên biến. Tên do con người viết vào những ngày khác nhau: `DATABASE_URL` chứa một mật khẩu và không khớp gì cả; một `STRIPE_RESTRICTED_KEY` trong tương lai cũng sẽ không khớp. Quyết định đó thuộc về một chỗ duy nhất, ngay cạnh định nghĩa của biến:"),
        code("typescript", `
type Spec = { name: string; required: boolean; secret: boolean; default?: string; valid: (v: string) => boolean };

// The schema says what is secret. Nothing else gets to decide.
const SCHEMA: Spec[] = [
  { name: "NODE_ENV",        required: true,  secret: false, valid: (v) => ["development", "test", "production"].includes(v) },
  { name: "DATABASE_URL",    required: true,  secret: true,  valid: (v) => /^postgres(ql)?:\\/\\/./.test(v) },
  { name: "SANDBOX_API_KEY", required: true,  secret: true,  valid: (v) => v.length >= 20 },
  // ...
];`, "config schema"),
        p("Khi flag nằm trong schema, bản tóm tắt lúc khởi động an toàn ngay từ cấu tạo: nó in giá trị của một biến không phải secret, còn với một secret thì chỉ in thứ không thể dùng để đăng nhập."),
        h3("Hiện gì cho một secret"),
        bullets([
            "**`***` cộng 4 ký tự cuối**, như trên biên lai thẻ. Sau một lần rotate, bạn xác nhận được server đã nạp key nào mà không cần thấy key. Cách này chỉ hợp với giá trị dài: 4 ký tự cuối của một mật khẩu 9 ký tự là gần một nửa của nó. Quy tắc của CodeDev là 4 ký tự cuối từ 20 ký tự trở lên, dưới mức đó thì chỉ `***`.",
            "**Một fingerprint**, như 8 ký tự hex đầu của SHA-256 của giá trị. Nó nhận diện giá trị mà không để lộ phần nào của nó, với cái giá là thêm một bước để so sánh.",
            "**Không gì cả** ở production nếu không ai đọc bản tóm tắt. Dòng log tốt nhất cho một secret là dòng bạn không bao giờ viết.",
        ]),
        h3("Validate lúc khởi động và báo theo tên"),
        p("Một lỗi cấu hình nên dừng tiến trình trước khi nó phục vụ một request, và thông báo nên giúp người sửa hành động được trong một lần: mọi biến bị thiếu và mọi biến không hợp lệ, theo tên, cùng một lúc. Báo một vấn đề mỗi lần chạy biến ba lỗi thành ba lần deploy thất bại. Không bao giờ cần giá trị để sửa vấn đề: người sửa được nó thì đọc được biến trong phần cài đặt của nhà cung cấp, phía sau kiểm soát truy cập của nhà cung cấp đó."),
        p("Khi nào không cần bận tâm: một script dùng một lần mà bạn chạy trên máy của chính mình với thông tin xác thực của chính mình thì không cần schema và quy tắc che. Bất cứ thứ gì chạy trong CI, trong một lần deploy hay trên một server dùng chung thì cần."),
        challenge("chal_quiz_ssc_321"),

        h2("4. Ví dụ chi tiết: đường lỗi cũng là một log"),
        p("Đây là cùng lỗi đó ở một service khác, worker e-mail, và bản sửa của nó. Worker đọc ba biến:"),
        code("typescript", `
// before: the message carries the value
if (!env.WEBHOOK_URL?.startsWith("https://")) {
  throw new Error(\`WEBHOOK_URL must be https, got \${env.WEBHOOK_URL}\`);
}

// after: the message carries the name and the rule, never the value
const problems: string[] = [];
if (!env.SMTP_PASSWORD) problems.push("SMTP_PASSWORD is missing");
if (env.WEBHOOK_URL && !env.WEBHOOK_URL.startsWith("https://")) problems.push("WEBHOOK_URL must start with https://");
if (problems.length > 0) throw new Error(\`Invalid worker configuration: \${problems.join("; ")}\`);`, "worker/config.ts"),
        p("Phiên bản \"after\" (sau) hữu ích không kém cho người đang trực: quy tắc cho họ biết phải tìm gì, và họ mở được biến trong phần cài đặt của nhà cung cấp. Cũng hãy để ý rằng nó tiếp tục gom các vấn đề thay vì throw ngay ở vấn đề đầu tiên."),
        p("Trong bài tập, bạn áp dụng cùng ý tưởng đó cho loader của API: gỡ bản dump, báo các biến bị thiếu và không hợp lệ theo tên trong một lỗi duy nhất, và dựng dòng thành công từ flag `secret` của schema với quy tắc 20 ký tự. Runner kiểm thử in ra những gì loader của bạn đã ghi log và đã throw, và thêm một dòng `leaked:` mỗi khi giá trị đầy đủ của một secret xuất hiện trong output đó."),
        challenge("chal_coding_ssc_322"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Thu cả hai output trong bài kiểm thử.** Inject logger (hoặc spy trên `console.log` và `console.error`), gọi loader với các secret canary như `sbx_FAKE_...`, và assert rằng không canary nào xuất hiện trong các dòng thu được **hay** trong thông báo được throw. Hãy kiểm thử các đường thất bại: chính chúng là những đường làm lộ.",
            "**Kiểm thử thông báo, không chỉ việc nó throw.** `expect(() => loadConfig(env)).toThrow()` vẫn đạt trên phiên bản làm lộ. Hãy assert đúng văn bản, ví dụ `Invalid configuration: missing JWT_SECRET; invalid DATABASE_URL`.",
            "**Một canary trong CI.** Thêm một step của job chạy lần build với một môi trường cố tình làm hỏng có chứa một key giả, rồi grep chính output log của nó để tìm key đó và thất bại nếu tìm thấy.",
            "**Tìm trong log thật sau bản sửa.** Lặp lại lượt tìm `gh run view --log | grep` ở mục 2 trên các lần chạy sau khi merge: số đếm phải bằng không, và lần build thất bại kế tiếp chỉ nên hiện tên.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Các bản dump debug \"tạm thời\" của toàn bộ config.** Chúng sống sót vì không có gì thất bại. Cách nhận ra: dùng một quy tắc lint hoặc tìm `JSON.stringify(config` và `console.log(process.env` khi review code.",
            "**Giá trị trong thông báo exception.** `invalid: ${value}` là chỗ lộ phổ biến nhất vì các đường lỗi hiếm khi được kiểm thử. Cách nhận ra: tìm các dòng `throw new Error(` nội suy một biến đọc từ môi trường.",
            "**Quyết định tính bí mật dựa trên tên.** Một regex trên tên bỏ sót `DATABASE_URL`, `*_DSN` và các key mới. Cách nhận ra: code che nhắc tới tên biến thay vì đọc một flag từ một schema duy nhất.",
            "**Kiểu che để lộ quá nhiều.** 4 ký tự cuối của một mật khẩu ngắn, 8 ký tự đầu của một token (thường là một prefix cố định cộng entropy thật), hoặc độ dài cộng một prefix. Cách nhận ra: hỏi còn lại bao nhiêu lần đoán cho người nhìn thấy dòng đã che.",
            "**Tin vào việc che của CI.** Nó không phủ các giá trị nạp từ file hay từ nhà cung cấp, cũng không phủ bất kỳ dạng đã biến đổi nào. Cách nhận ra: kiểm tra từng secret trong job đến từ đâu; chỉ các tham chiếu `secrets.*` mới được che tự động.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Mọi chuỗi rời khỏi tiến trình - dòng log, thông báo exception, báo cáo crash - đều là một log có nhiều người đọc và thời hạn lưu giữ dài; việc che của CI chỉ thay đúng những chuỗi nó được báo cho biết.",
            "Validate cấu hình lúc khởi động, báo mọi biến bị thiếu và không hợp lệ theo tên trong một lỗi duy nhất, và không bao giờ đặt một giá trị vào thông báo.",
            "Dựng bản tóm tắt lúc khởi động từ một schema duy nhất có flag secret tường minh, che các secret (4 ký tự cuối chỉ cho giá trị dài), và kiểm thử log thu được cùng thông báo được throw bằng các giá trị canary.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "GitHub Docs: Using secrets in GitHub Actions (việc che secret trong log) và lệnh workflow add-mask",
            "OWASP Logging Cheat Sheet: dữ liệu cần loại khỏi log",
            "The Twelve-Factor App: III. Config (cấu hình nằm trong môi trường)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một service của bạn và liệt kê mọi nơi một giá trị cấu hình có thể bị in ra: log khởi động, thông báo lỗi, các endpoint health hoặc debug, công cụ báo cáo crash. Với mỗi nơi, hãy viết bài kiểm thử sẽ thất bại nếu một secret canary xuất hiện ở đó, và chạy nó với một môi trường cố tình làm hỏng."),
    ],
});
