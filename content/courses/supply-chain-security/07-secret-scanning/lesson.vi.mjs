// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Secret scanning: pattern & entropy trong một diff",
    description:
        "Một đoạn upload S3 do AI viết đã đưa một AWS secret key lên production trong một fallback ??, và key id mà nó gỡ đi ở một commit sau đó vẫn còn trên GitHub. Bạn sẽ học vì sao CI quét các dòng được thêm của mọi diff, những pattern đã biết nào bắt được token thật, cách Shannon entropy tìm ra các secret không có prefix quen thuộc (và vì sao nó nhiều nhiễu), cách bỏ qua fixture và dương tính giả mà không làm scanner bị mù, và vì sao việc tìm thấy một secret đã được push luôn kết thúc bằng việc rotate nó.",

    scenario: {
        role: "Kỹ sư DevOps, nền tảng học CodeDev",
        problem:
            "Thứ Bảy, CloudTrail cho thấy các lệnh gọi PutObject và ListObjects trên bucket codedev-course-covers từ một địa chỉ IP không ai nhận ra, được ký bằng access key của dịch vụ upload ảnh bìa. Key đến từ pull request #482, \"Thêm upload S3 cho ảnh bìa khóa học\", được viết cùng một trợ lý AI và squash-merge hôm thứ Năm. Repository đã có sẵn một phép kiểm tra, grep -rE \"AKIA[0-9A-Z]{16}\" src/, và nó đã đạt: key id đã được chuyển sang một biến môi trường trước khi merge, còn secret key thì ở lại trong code dưới dạng một fallback rồi lọt vào một bundle của trình duyệt.",
    },

    content: [
        h2("1. Sự cố: một fallback đã đưa key lên production"),
        p("Pull request #482 thêm một nút upload ảnh bìa khóa học trong khu vực admin. Trợ lý AI được nhờ \"thêm một S3 client để admin upload được ảnh bìa khóa học lên bucket codedev-course-covers\", và commit đầu tiên của nó đặt thẳng thông tin xác thực vào module. Một người review yêu cầu dùng biến môi trường, và commit kế tiếp đổi key id. Còn secret key thì lại nhận một fallback (giá trị dự phòng):"),
        code("typescript", `
// src/lib/storage.ts - as merged
import { S3Client } from "@aws-sdk/client-s3";

const region = process.env.AWS_REGION ?? "ap-southeast-1";
const accessKeyId = process.env.AWS_ACCESS_KEY_ID!;
const secretAccessKey = process.env.S3_SECRET ?? "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";

export const s3 = new S3Client({ region, credentials: { accessKeyId, secretAccessKey } });`, "storage.ts"),
        p("Các giá trị trong bài học này là ví dụ trong tài liệu của chính AWS; giá trị thật thì khác. Form upload import một helper từ module này, nên bundler đã đưa `storage.ts`, cùng chuỗi ký tự của nó, vào một chunk JavaScript mà mọi khách truy cập trang admin đều tải về. Key id không còn trong code, nhưng nó nằm trong commit `a1c9e02`, vốn đã được push lên GitHub cùng branch. Ai có cả hai chuỗi đều ký được request dưới danh nghĩa dịch vụ upload."),
        p("Phép kiểm tra có sẵn không thể bắt được cái nào trong hai. Nó tìm trong các file hiện tại một prefix duy nhất, `AKIA`, và tới lúc nó chạy thì key id đã biến khỏi cây thư mục, còn secret key thì hoàn toàn không có prefix."),

        h2("2. Đọc bằng chứng"),
        p("Hãy bắt đầu từ phía cloud: key nào, lệnh gọi nào, từ đâu. CloudTrail ghi lại mọi lệnh gọi API cùng access key id đã ký nó:"),
        code("json", `
{
  "eventTime": "2026-10-24T02:13:51Z",
  "eventSource": "s3.amazonaws.com",
  "eventName": "ListObjects",
  "sourceIPAddress": "203.0.113.77",
  "userAgent": "aws-cli/2.17.4",
  "userIdentity": { "type": "IAMUser", "userName": "svc-cover-upload", "accessKeyId": "AKIAIOSFODNN7EXAMPLE" },
  "requestParameters": { "bucketName": "codedev-course-covers" }
}`, "CloudTrail event"),
        p("Dịch vụ này không bao giờ dùng AWS CLI và không bao giờ gọi từ địa chỉ đó: key đang bị người khác dùng. Sau đó hãy kiểm tra secret có thể bị lấy từ đâu. Bundle production là công khai, nên ai cũng làm được điều mà lệnh này làm:"),
        code("bash", `
$ curl -s https://app.codedev.test/_next/static/chunks/app/admin/covers/page-3f2a91.js | grep -o 'wJal[A-Za-z0-9/+]*'
wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY`, "terminal"),
        p("Cuối cùng, hãy tìm mọi commit từng chứa key id. `git log -S` (còn gọi là \"pickaxe\") liệt kê các commit làm thay đổi số lần xuất hiện của một chuỗi, trên mọi branch bạn đã fetch:"),
        code("bash", `
$ git log --all --oneline -S "AKIAIOSFODNN7EXAMPLE"
c04e8aa move key to env
a1c9e02 add S3 client`, "terminal"),
        p("Hai commit: cái thêm nó vào và cái gỡ nó đi. Việc squash-merge #482 giữ cả hai ngoài `main`, nhưng GitHub vẫn phục vụ chúng từ pull request, và mọi bản clone được tạo trong lúc review đều có chúng."),
        callout("warning", "Rotate trước, rồi mới điều tra",
            "Một secret đã tới một repository từ xa, một log CI hay một bundle công khai là đã bị lộ, bất kể sau đó code ra sao. Hãy vô hiệu hóa key, tạo một key mới, deploy nó, rồi xóa key cũ, và chỉ khi đó mới đào vào lịch sử. Viết lại lịch sử Git sau đó là việc dọn dẹp tùy chọn; nó không hoàn tác được dù chỉ một lượt tải về."),

        h2("3. Ý tưởng cốt lõi: quét những gì một thay đổi thêm vào, trước khi nó được merge"),
        p("Secret scanning là một lưới chắn cuối. Kế hoạch vẫn là secret không bao giờ đi vào code: chúng nằm trong môi trường của bản deploy hoặc trong một secret manager, và code thất bại ngay lúc khởi động khi thiếu một secret (bài học kế tiếp). Một scanner bắt được khoảnh khắc kế hoạch đó đổ vỡ - một gợi ý của AI có chuỗi ký tự viết thẳng, một dòng debug, một file `.env` bị chép vào - khi nó vẫn còn là một pull request."),
        h3("Vì sao là diff, và vì sao chỉ các dòng được thêm"),
        bullets([
            "**Các dòng được thêm là rủi ro mới.** Một pull request gỡ một key đi không làm lộ nó; commit đã thêm nó vào mới làm lộ. Các dòng bị xóa và dòng ngữ cảnh đã nằm sẵn trong lịch sử, nên báo lại chúng sẽ chặn những việc không liên quan và dạy mọi người phớt lờ job này.",
            "**Nhanh và quy được trách nhiệm.** Quét vài trăm dòng thay đổi mất vài mili giây, và phát hiện chỉ vào một file và một dòng trong chính thay đổi của tác giả, theo cách đánh số của file mới, nên chú thích rơi đúng dòng trong lần review.",
            "**Một mình nó thì chưa đủ.** Diff ròng `origin/main...HEAD` che mất một secret được thêm rồi gỡ ngay trong cùng một branch, y như `a1c9e02` và `c04e8aa`. Hãy quét từng commit được push (`git log -p origin/main..HEAD`), bật push protection ở nơi Git host của bạn có hỗ trợ, và chạy một lượt quét toàn bộ lịch sử một lần khi bạn bắt đầu dùng công cụ.",
        ]),
        h3("Hai loại bộ phát hiện"),
        p("**Pattern** khớp với những định dạng mà nhà cung cấp cố ý thiết kế cho dễ nhận ra. Chúng chính xác: một lần khớp gần như luôn là một thông tin xác thực thật. Scanner trong bài học này dùng năm quy tắc:"),
        bullets([
            "`aws-access-key-id`: `AKIA` (key người dùng dài hạn) hoặc `ASIA` (key STS tạm thời), theo sau là 16 chữ cái in hoa hoặc chữ số.",
            "`github-token`: `ghp_`, `gho_`, `ghu_`, `ghs_` hoặc `ghr_`, theo sau là ít nhất 36 chữ cái và chữ số, hoặc một token fine-grained `github_pat_`.",
            "`slack-token`: `xoxb-`, `xoxp-`, `xoxa-`, `xoxr-` hoặc `xoxs-`, theo sau là các ký tự của token.",
            "`private-key`: một header PEM như `-----BEGIN RSA PRIVATE KEY-----` hoặc `-----BEGIN OPENSSH PRIVATE KEY-----`. Một public key hay một chứng chỉ không phải là secret và không khớp.",
            "`generic-secret`: một phép gán có tên kết thúc bằng `key`, `token`, `secret` hoặc `password` (`API_KEY=...`, `\"authToken\": \"...\"`, `password: ...`) với giá trị dài ít nhất 8 ký tự. Nó bỏ qua các tham chiếu `process.env.X`, nhưng vẫn là pattern nhiều nhiễu nhất.",
        ]),
        p("**Entropy** bắt những thứ không có định dạng: AWS secret key ở trên, một session secret ngẫu nhiên, một key dùng để ký. Shannon entropy đo mức độ khó đoán của các ký tự trong một chuỗi, tính bằng bit trên mỗi ký tự:"),
        code("text", `
H = - sum over each distinct character c of  p(c) * log2(p(c)),   p(c) = count(c) / length

"aaaaaaaa"                     1 distinct character            H = 0.00
"FAKEFAKEFAKEFAKEFAKEFAKE"     4 characters, equally often     H = 2.00
"550e8400-e29b-41d4-a716-..."  a UUID (hex and dashes)         H = 3.39
"wJalrXUtnFEMI/K7MDENG/b..."   40 random base64 characters     H = 4.66`, "entropy of a few strings"),
        p("Base64 ngẫu nhiên dùng 64 ký hiệu, nên một chuỗi ngẫu nhiên dài tiến gần tới 6 bit trên mỗi ký tự; từ tiếng Anh, định danh và các giá trị test lặp lại nằm thấp hơn nhiều. Hex chỉ có 16 ký hiệu, nên mức tối đa của nó là 4 bit trên mỗi ký tự và nó cần một ngưỡng riêng, thấp hơn. Scanner này dùng các ngưỡng lấy từ phép kiểm tra entropy kinh điển của TruffleHog: **4,5 cho chuỗi kiểu base64 và 3,0 cho chuỗi hex, với các chuỗi dài từ 20 ký tự trở lên.** Một chuỗi không bao giờ có số bit trên mỗi ký tự lớn hơn log2 của độ dài của nó, nên một chuỗi 20 ký tự chạm trần ở 4,32: về mặt cấu tạo, chuỗi ngắn không thể vượt ngưỡng base64."),
        h3("Khi entropy nói dối"),
        p("Nhiều chuỗi chính đáng vốn ngẫu nhiên theo thiết kế: các hash `integrity` trong lockfile, thuộc tính Subresource Integrity, SHA của commit Git trong các dòng `uses:`, hash nội dung trong tên file, UUID, ảnh đã mã hóa. Đó là lý do scanner này chỉ nhìn vào các chuỗi ký tự nằm trong dấu nháy, lý do lockfile nằm trong danh sách đường dẫn được phép, và lý do entropy chỉ chạy trên những dòng chưa có pattern nào khớp. Hãy tinh chỉnh theo lượng nhiễu bạn đo được, không phải theo mọi chuỗi bạn tưởng tượng ra: nếu một nửa số phát hiện là sai, mọi người sẽ thôi đọc chúng."),
        h3("Bỏ qua phát hiện mà không làm scanner bị mù"),
        bullets([
            "**Đường dẫn được phép, dưới dạng các prefix hẹp.** `test/fixtures/` cho các key giả của chính scanner, `package-lock.json` cho các hash. Đừng bao giờ dùng `test/` hay `*.json`: một key thật trong một helper kiểm thử vẫn là một key thật.",
            "**Một marker ngay trên một dòng**, như `// codedev-scan:allow md5 of empty body`. Nó hiện ra trong diff, nên người review nhìn thấy và chất vấn nó, và nó chỉ phủ đúng một dòng.",
            "**Không** nâng ngưỡng hay xóa một quy tắc chỉ vì một phát hiện làm ai đó khó chịu. Làm vậy cũng bịt miệng luôn cả key thật kế tiếp.",
        ]),
        challenge("chal_quiz_ssc_311"),

        h2("4. Ví dụ chi tiết: từ một hunk tới số dòng"),
        p("Số dòng là chỗ một scanner tự viết thường làm sai. Header của hunk cho biết dòng bắt đầu trong file cũ và trong file mới; sau đó bạn phải đếm. Đây là một thay đổi trên một file khác của nền tảng:"),
        code("text", `
diff --git a/src/jobs/digest.ts b/src/jobs/digest.ts
index 4e1c2d0..b97a0f3 100644
--- a/src/jobs/digest.ts
+++ b/src/jobs/digest.ts
@@ -12,4 +12,5 @@ export async function sendWeeklyDigest(userId: string) {
   const user = await users.byId(userId);
-  const mailer = createMailer();
+  const mailer = createMailer({ apiKey: process.env.MAILER_KEY });
+  const unsubscribeSecret = "FAKE-unsubscribe-secret-0000";
   const courses = await progress.inProgress(userId);
   if (courses.length === 0) return;`, "git diff"),
        bullets([
            "`+12,5` nghĩa là hunk bắt đầu ở dòng 12 của file mới và phủ 5 dòng của file mới (`-12,4`: 4 dòng của file cũ).",
            "`const user` là ngữ cảnh: dòng 12. Dòng `createMailer()` bị xóa không tồn tại trong file mới, nên nó không nhận số nào.",
            "Dòng được thêm đầu tiên là 13, dòng được thêm thứ hai là 14, `const courses` là 15 và `if (courses...` là 16.",
            "Dòng 13: `apiKey: process.env.MAILER_KEY` là một tham chiếu, không phải một giá trị, nên `generic-secret` bỏ qua nó. Dòng 14 là một phát hiện: tên kết thúc bằng `Secret` và giá trị dài hơn 8 ký tự.",
        ]),
        p("Hai chi tiết từ diff thật làm hỏng các parser ngây thơ. Thứ nhất, một dòng bắt đầu bằng `+++` hoặc `---` **bên trong** một hunk là nội dung: thêm front matter TOML (`+++`) vào một bài viết Markdown tạo ra dòng diff `++++`, và xóa một dấu phân cách YAML tạo ra `----`. Chỉ trước hunk đầu tiên của một file thì các dòng đó mới là header. Thứ hai, `\\ No newline at end of file` là một marker, không phải một dòng của file nào cả."),
        p("Trong CI, job chỉ gồm vài dòng. Nó fetch đủ lịch sử để tính merge base, ghi diff ra một file và thất bại khi có bất kỳ phát hiện nào:"),
        code("yaml", `
# .github/workflows/secrets.yml
name: secrets
on: pull_request
permissions:
  contents: read
jobs:
  scan:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - run: git diff --unified=3 origin/\${{ github.base_ref }}...HEAD > pr.diff
      - run: node scripts/scan-diff.mjs pr.diff --allow test/fixtures/ --allow package-lock.json`, "secrets.yml"),
        p("Scanner in ra một bản xem trước đã che, không bao giờ in chính secret, với cùng lý do khiến bài học kế tiếp che cấu hình: log CI được nhiều người đọc và được giữ hàng tháng. `AKIA... (20 chars)` là đủ để tìm ra dòng; giá trị đầy đủ đã có sẵn trong diff cho người phải sửa nó."),
        challenge("chal_coding_ssc_312"),

        h2("5. Cách kiểm chứng scanner"),
        bullets([
            "**Fixture canary.** Giữ một giá trị giả cho mỗi quy tắc trong `test/fixtures/` (key ví dụ trong tài liệu của AWS, các chuỗi chứa FAKE) và một unit test chạy scanner trên một diff thêm chúng vào ngoài đường dẫn được phép. Mỗi quy tắc phải tạo ra đúng phát hiện của nó; một lần refactor làm hỏng một regex sẽ làm bài kiểm thử thất bại, không phải production.",
            "**Một pull request gài sẵn.** Một lần, hãy mở một pull request thêm một key giả trong một fallback, và một pull request thêm rồi gỡ một key giả trong hai commit. Cái đầu phải làm job diff thất bại; cái thứ hai cho thấy lượt quét theo từng commit hoặc push protection của bạn có hoạt động không.",
            "**Đo nhiễu trên lịch sử thật.** Chạy scanner trên diff của 200 pull request được merge gần nhất và đếm số phát hiện. Mỗi dương tính giả là một quyết định: một đường dẫn được phép hẹp hơn, một marker trên dòng đó, hoặc một bản sửa pattern - được ghi lại trong pull request thay đổi scanner.",
            "**Sau một sự cố, hãy chứng minh việc rotate.** Trong AWS, key cũ ở trạng thái `Inactive` rồi bị xóa, và CloudTrail không cho thấy lệnh gọi nào được ký bằng nó sau thời điểm rotate.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Chỉ quét diff cuối cùng hoặc cây thư mục hiện tại.** Một key được thêm rồi gỡ trong cùng một branch thì vô hình với cả hai. Cách nhận ra: chạy `git log --all -S <prefix>`; nếu nó tìm thấy những commit mà scanner của bạn chưa từng báo, hãy quét theo từng commit.",
            "**Coi việc xóa là bản sửa.** \"Tôi đã gỡ nó ở commit kế tiếp\" vẫn để secret còn hiệu lực. Cách nhận ra: xem ticket sự cố; nếu không có dòng nào ghi key bị thu hồi lúc nào, sự cố chưa được đóng.",
            "**Đường dẫn được phép quá rộng.** `test/` hoặc `**/*.json` che mất key thật trong các helper kiểm thử và file config. Cách nhận ra: liệt kê các đường dẫn được phép và với mỗi cái, hỏi một secret thật ở đó sẽ trông ra sao.",
            "**In secret ra trong phát hiện.** Một scanner ghi log toàn bộ chuỗi khớp là chép secret sang thêm một nơi cần dọn dẹp. Cách nhận ra: grep log của job để tìm các giá trị fixture; chỉ các bản xem trước được phép xuất hiện.",
            "**Sửa nhiễu bằng cách nâng ngưỡng.** Dời base64 từ 4,5 lên 5,2 để bịt miệng một hash cũng bịt miệng luôn phần lớn các key 40 ký tự. Cách nhận ra: xem lịch sử thay đổi của scanner; ngưỡng nên thay đổi kèm số đo, không phải sau một lời phàn nàn.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Quét các dòng được thêm của mọi pull request, với số dòng của file mới, và quét cả mọi commit được push: diff ròng che mất những secret được thêm rồi gỡ trong cùng một branch.",
            "Pattern chính xác với các định dạng đã biết (AWS, GitHub, Slack, private key, phép gán); entropy tìm ra các secret không có định dạng, với cái giá là nhiễu mà bạn phải đo và xử lý bằng đường dẫn được phép hẹp và marker một dòng.",
            "Một phát hiện là điểm bắt đầu, không phải điểm kết thúc: một secret đã được push là đã bị lộ, nên hãy thu hồi và rotate nó, rồi gỡ nó khỏi code.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "GitHub Docs: About secret scanning, và Push protection",
            "gitleaks (github.com/gitleaks/gitleaks): rules, allowlists và marker trên một dòng gitleaks:allow",
            "TruffleHog: phép kiểm tra entropy nguyên bản (ngưỡng base64 4,5, ngưỡng hex 3,0, độ dài tối thiểu 20)",
            "AWS IAM User Guide: Manage access keys for IAM users (rotate access key)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy gitleaks hoặc TruffleHog trên toàn bộ lịch sử của một repository của chính bạn và phân các phát hiện thành thật, fixture và dương tính giả. Với mỗi dương tính giả, hãy ghi lại bạn sẽ dùng công cụ nào trong ba công cụ của bài học này - một đường dẫn được phép hẹp hơn, một marker một dòng hay một bản sửa pattern - và vì sao."),
    ],
});
