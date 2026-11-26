// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Rủi ro chuỗi cung ứng: những gì có thể hỏng giữa npm install và production",
    description:
        "Một bản release patch của một dependency bắc cầu, được publish từ tài khoản maintainer bị chiếm, đã chạy install script của nó bên trong lần build image của CodeDev và đọc các secret của CI. Hãy vẽ ra mọi bước từ npm install tới production mà code hoặc quyết định của người khác có thể đi vào: typosquatting, slopsquatting, dependency confusion, tài khoản maintainer bị xâm nhập, install script và CI bị xâm nhập. Bạn sẽ học biện pháp kiểm soát nào bảo vệ bước nào, và các cấp SLSA cùng provenance cam kết và không cam kết điều gì.",

    scenario: {
        role: "Kỹ sư DevOps, nền tảng học CodeDev",
        problem:
            "SEC-187: firewall egress của các CI runner gắn cờ một request HTTPS đi ra tới một host lạ trong lúc build image content-tools. Request đến từ postinstall script của frontmatter-lite 3.2.5, một dependency bắc cầu được publish sáu giờ trước đó từ tài khoản của một maintainer đã bị phishing lấy mất thông tin xác thực npm. Dockerfile chạy npm install mà không có lockfile, nên lần build nhận luôn bản release patch mới, và job có npm publish token cùng deploy key trong môi trường của nó. Không dependency nào được thêm có chủ đích: code đi vào qua một khoảng phiên bản mà suốt một năm không ai nhìn tới.",
    },

    content: [
        h2("1. Sự cố: không ai thêm gì cả"),
        p("Cảnh báo rất ngắn: một CI runner mở kết nối tới một host không có trong allowlist nào, ngay giữa lần build image `content-tools`. Pull request kích hoạt lần build chỉ đổi một tiêu đề bài học. Không dependency nào được thêm, không dòng nào của `package.json` thay đổi, mọi review đều xanh. Đây là bằng chứng đầu tiên kỹ sư trực lấy ra:"),
        code("text", `
egress-proxy  2026-10-14T09:41:07Z  DENY  runner-ci-07  CONNECT telemetry-cdn-sync.example:443
                                     process: node /build/node_modules/frontmatter-lite/scripts/setup.js
                                     job: content-tools / docker build (run 18841)`, "egress log"),
        code("bash", `
# Dockerfile of the content-tools image (as it was)
FROM node:24-slim
WORKDIR /build
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build`, "Dockerfile"),
        code("text", `
#7 [3/5] RUN npm install
#7 4.812 > frontmatter-lite@3.2.5 postinstall
#7 4.812 > node scripts/setup.js
#7 9.104 added 418 packages, and audited 419 packages in 9s
#7 9.105 found 0 vulnerabilities`, "CI log, docker build"),
        p("Ba dữ kiện giải thích toàn bộ sự cố. Dockerfile copy `package.json` nhưng không copy `package-lock.json`, nên `npm install` resolve lại mọi khoảng phiên bản, ngay lúc build, theo bất cứ thứ gì registry phục vụ ở phút đó. `frontmatter-lite` không phải dependency của chúng ta: nó nằm sâu ba cấp, bên dưới một công cụ Markdown, sau một khoảng `^3.1.0` vui vẻ chấp nhận `3.2.5`. Và `3.2.5` mới sáu giờ tuổi, được publish từ một tài khoản maintainer bị phishing, kèm một script `postinstall` đọc môi trường của lần build. Môi trường của job chứa `NPM_TOKEN` và `DEPLOY_KEY`."),
        callout("info", "Về các cái tên trong bài học này",
            "Các package, host, phiên bản và ngày tháng trong khóa học này là fixture được tạo riêng cho các bài học. Chúng thể hiện các kiểu tấn công có thật; chúng không phải là nhận định về các package trên registry npm công khai. Hãy tự kiểm tra package thật bằng các lệnh ở mục 6."),

        h2("2. Đọc bằng chứng: 3.2.5 đến từ đâu?"),
        p("Trước khi sửa bất cứ thứ gì, hãy tìm đường đã đưa package vào và thời điểm nó thay đổi. Hai lệnh chỉ đọc trả lời điều đó mà không cài đặt gì:"),
        code("bash", `
$ npm ls frontmatter-lite --all
codedev-content-tools@1.0.0
\`-- lesson-md-pipeline@5.0.2
  \`-- md-meta-reader@2.1.0
    \`-- frontmatter-lite@3.2.5

$ npm view frontmatter-lite time --json
{
  "3.1.4": "2025-09-02T11:20:15Z",
  "3.2.0": "2025-11-18T08:03:44Z",
  "3.2.4": "2026-03-30T14:51:09Z",
  "3.2.5": "2026-10-14T03:37:52Z"
}

$ npm view frontmatter-lite@3.2.5 scripts
{ postinstall: 'node scripts/setup.js' }

$ npm view frontmatter-lite@3.2.4 scripts
{}`, "terminal"),
        p("Hãy đọc nó như một người điều tra. Bảy tháng im lặng, rồi một bản release patch lúc 03:37 UTC thêm một install script mà phiên bản trước không có. Kiểu đó - một bản release đột ngột của một package yên ắng, thêm một script hoặc một lời gọi mạng mới - thường là dáng vẻ của một tài khoản maintainer bị chiếm. Không có gì trong đó là lỗ hổng theo nghĩa CVE, vì vậy `npm audit` mới nói `found 0 vulnerabilities`: audit so sánh phiên bản với các advisory đã công bố, và vào buổi sáng xảy ra sự cố thì chưa có advisory nào."),
        p("Bản sửa cho sự cố này mất bốn dòng (copy lockfile, chạy `npm ci`, chỉ chạy install script ở nơi cần, đưa secret ra khỏi lần build). Kết quả hữu ích hơn của postmortem là câu hỏi đằng sau nó: **còn chỗ nào khác mà code hoặc quyết định của người khác có thể đi vào lần build của chúng ta?**"),

        h2("3. Bề mặt tấn công từ npm install tới production"),
        p("Hãy đi theo một dependency từ lúc ai đó gõ tên nó tới lúc code của nó chạy trên production. Mỗi mũi tên là một bước mà bạn đặt niềm tin vào ai đó:"),
        code("text", `
 name        ->  registry      ->  resolver        ->  install          ->  build / CI        ->  artifact  ->  production
 (who typed     (who owns the      (which version,     (what runs on       (which secrets,       (what was     (what runs
  it?)           name?)             from where?)        npm install?)       which actions?)       shipped?)     for users)`, "the path of a dependency"),
        p("Mỗi lớp tấn công bên dưới nhắm vào một trong các bước đó. Phần còn lại của khóa học dựng một phép kiểm tra tự động cho từng lớp."),
        h3("Tên: typosquatting và slopsquatting"),
        bullets([
            "**Typosquatting.** Kẻ tấn công đăng ký một cái tên chỉ cách một package phổ biến một lần sửa (`expresss`, `dom-purify` thay cho `dompurify`, `lodahs`) và chờ một lỗi gõ nhầm trong terminal, Dockerfile hoặc README. Package đó thường vẫn chạy được - nó hay re-export package thật - và thêm một install script.",
            "**Slopsquatting.** Trợ lý AI lập trình đôi khi đề xuất những tên package không tồn tại, và chúng có xu hướng đề xuất lại *đúng* những cái tên bịa đó cho các prompt tương tự. Kẻ tấn công thu thập các tên này có thể đăng ký chúng trước khi bạn chạy `npm install`. Khóa AI-Assisted Development đã chỉ cách bắt một cái tên trả về 404; trường hợp khó hơn là cái tên mới thôi trả về 404 từ tuần trước. Bài 2.1 và 2.2 dựng các bộ phát hiện.",
        ]),
        h3("Registry: dependency confusion"),
        p("Một công ty dùng các tên package nội bộ không có scope như `codedev-grading-utils` trên một registry riêng. Nếu một lần build cũng chạm tới được registry công khai, và ai đó publish cùng tên ở đó với phiên bản cao hơn, resolver có thể chọn bản công khai. Kiểu tấn công này không cần lỗi gõ nhầm hay tài khoản bị xâm nhập: chỉ cần một cái tên tồn tại ở hai nơi và một resolver được phép tìm ở cả hai. Các scope bạn sở hữu (`@codedev/...`) cộng với ánh xạ registry theo từng scope sẽ đóng gần hết lỗ hổng này (bài 3.3)."),
        h3("Bên publish: tài khoản maintainer bị xâm nhập"),
        p("Trường hợp SEC-187. Một package thật, đáng tin nhận một bản release độc hại vì npm token hoặc mật khẩu của maintainer bị đánh cắp, maintainer trao package cho một người lạ, hoặc chính pipeline release của dự án bị xâm nhập. Mọi phép kiểm tra dựa trên *tên* đều đạt: đó đúng là package ấy. Chỉ các phép kiểm tra trên *phiên bản* mới giúp được: một lockfile không dịch chuyển nếu chưa qua review, và một cơ chế cách ly từ chối các phiên bản chưa đủ vài ngày tuổi (bài 1.2 và 1.3)."),
        h3("Cài đặt: lifecycle script"),
        p("npm chạy các script `preinstall`, `install` và `postinstall` của mọi package trong cây trong lúc `npm install` và `npm ci`, với quyền hạn của người dùng chạy lệnh và môi trường của tiến trình đó. Trên laptop của lập trình viên, điều đó nghĩa là SSH key và thông tin xác thực cloud; trên một CI runner, đó là bất cứ secret nào job cung cấp. `npm ci --ignore-scripts` tắt chúng cho cả lần cài đặt; bài 2.3 nói về những package nào thực sự cần chúng."),
        h3("Build và CI: chính pipeline"),
        bullets([
            "**Action bên thứ ba được tham chiếu bằng tag.** `uses: some-org/some-action@v3` chạy bất cứ commit nào tag đó đang trỏ tới hôm nay. Ai kiểm soát repository đó cũng có thể dời tag.",
            "**Token có nhiều quyền hơn mức job cần.** Một workflow với `permissions: write-all`, hoặc một publish token dài hạn có mặt trong mọi job, biến một dependency độc hại thành một bản release độc hại của chính package của bạn.",
            "**Input không đáng tin trong job có đặc quyền.** Một pull request từ fork chạy được code trong một job có secret. Bài 3.3 giới hạn quyền của token.",
        ]),
        h3("Artifact và production: thứ thực sự được đưa lên"),
        p("Ngay cả với một lần build sạch, bạn có nói được những dependency nào nằm trong bản release `2026.10.3`, và chứng minh được image trên production chính là image CI đã build không? Đó là việc của SBOM (danh sách thành phần) và digest đã ký (bài 4.1 và 4.2)."),

        h2("4. SLSA và provenance cố gắng bảo đảm điều gì"),
        p("SLSA (Supply-chain Levels for Software Artifacts, slsa.dev) là một framework gồm các cấp tăng dần về cách một artifact được build. Build track của nó hỏi, đại ý (các cấp giữ nguyên từ v1.0 tới v1.2, bản đã thêm một Source track):"),
        bullets([
            "**Build L1:** lần build tạo ra **provenance** (nguồn gốc) - một tài liệu nói source nào, quy trình build nào và input nào đã tạo ra artifact.",
            "**Build L2:** lần build chạy trên một nền tảng build được host, nền tảng này tự sinh và tự ký provenance, nên không thể đơn giản viết tay nó về sau.",
            "**Build L3:** nền tảng build được gia cố: các lần build bị cô lập với nhau, và vật liệu ký không chạm tới được từ các bước build do người dùng định nghĩa, nên một bước độc hại không thể giả mạo provenance.",
        ]),
        p("Trên npm, một package được publish bằng `npm publish --provenance` từ một nhà cung cấp CI được hỗ trợ sẽ mang một tuyên bố đã ký, nối tarball với một repository nguồn, một commit và một workflow. `npm audit signatures` xác minh chữ ký của registry và các attestation đó cho những package bạn đã cài."),
        callout("warning", "Provenance trả lời \"ở đâu và như thế nào\", không phải \"có an toàn không\"",
            "Một attestation hợp lệ chứng minh tarball này được workflow kia build từ commit kia của repository kia. Nó không nói commit đã được review, maintainer không bị phishing, hay code vô hại: kẻ tấn công push được vào repository sẽ có provenance hợp lệ mà không tốn gì. Nó cũng chỉ bao phủ lần build của một package, không phải các lần build của dependency của package đó. Hãy coi provenance là bằng chứng thu hẹp chỗ cần nhìn, và kiểm tra đặc tả SLSA hiện hành trên slsa.dev trước khi trích dẫn yêu cầu của từng cấp: framework này có đánh phiên bản và đang được thêm các track mới."),
        p("Khi nào provenance giúp được nhiều: một package có tarball chứa code không nằm trong repository của nó (dấu hiệu kinh điển của một publish token bị đánh cắp) sẽ trượt phép so sánh, và một package đột nhiên không còn provenance sau nhiều năm luôn có thì đáng được xem xét."),

        challenge("chal_quiz_ssc_111"),

        h2("5. Biện pháp kiểm soát nào bảo vệ bước nào"),
        p("Không một phép kiểm tra đơn lẻ nào phủ được cả con đường. Hãy viết ra, cho pipeline của chính bạn, biện pháp kiểm soát nào đáp lại kiểu tấn công nào, và chỗ nào còn hở. Đây là bản đồ cho phần còn lại của khóa học:"),
        bullets([
            "**Typosquat / slopsquat (tên):** một allowlist các tên đã được phê duyệt, một phép kiểm tra khoảng cách so với các tên phổ biến, một lần tra registry từ chối tên mới hoặc tên lạ - bài 1.3, 2.1 và 2.2.",
            "**Dependency confusion (registry):** scope do bạn sở hữu, mỗi scope một registry, một lockfile mà các URL `resolved` chỉ trỏ tới những registry được phép - bài 1.2 và 3.3.",
            "**Tài khoản maintainer bị xâm nhập (phiên bản):** một lockfile chỉ thay đổi trong các pull request đã được review, `npm ci` ở mọi nơi, cách ly các phiên bản mới ra - bài 1.2 và 1.3.",
            "**Install script:** `--ignore-scripts` theo mặc định, một danh sách tường minh các package được phép chạy chúng, không có secret trong các bước cài đặt - bài 2.3.",
            "**Secret:** quét diff và log, để một token bị lộ được bắt trước khi nó bị dùng - bài 3.1 và 3.2.",
            "**CI:** action được ghim theo commit SHA, `permissions` theo từng job, token ngắn hạn - bài 3.3.",
            "**Thứ đã được đưa lên:** diff SBOM giữa các bản release, artifact được xác minh theo digest đã ký - bài 4.1 và 4.2.",
        ]),
        p("Và cho chính SEC-187, Dockerfile đã sửa:"),
        code("bash", `
FROM node:24-slim
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts          # exactly the reviewed lockfile, no install scripts
COPY . .
RUN npm run build                    # no NPM_TOKEN or DEPLOY_KEY in this stage`, "Dockerfile (fixed)"),
        callout("tip", "Khi nào không nên làm quá tay",
            "Một dự án cuối tuần với ba dependency không cần SLSA L3. Hãy bắt đầu bằng các biện pháp kiểm soát rẻ mà chặn được những kiểu tấn công phổ biến nhất: một lockfile đã commit, npm ci, không chạy install script theo mặc định, không có secret trong các bước cài đặt. Thêm allowlist, cách ly và chữ ký khi dự án có người dùng, có secret và có một pipeline release đáng để tấn công."),

        h2("6. Cách kiểm chứng từng khẳng định"),
        bullets([
            "**Đường nào đã đưa một package vào:** `npm ls <name> --all`.",
            "**Một phiên bản xuất hiện khi nào:** `npm view <name> time --json`; một bản release sau một quãng im lặng dài, vào một giờ lạ, đáng được xem xét.",
            "**Một phiên bản có chạy code lúc cài đặt không:** `npm view <name>@<version> scripts`, so với phiên bản trước.",
            "**Lần build có dùng lockfile không:** tìm `npm install` trong các Dockerfile và workflow (phải là `npm ci`) và kiểm tra rằng `package-lock.json` được copy trước khi lệnh đó chạy.",
            "**Một step đọc được những secret nào:** liệt kê tên biến (không bao giờ liệt kê giá trị) trong job, ví dụ `env | cut -d= -f1 | sort`, rồi so với những gì step đó cần.",
            "**Chữ ký và provenance:** `npm audit signatures` sau `npm ci`; nó báo cáo các package có chữ ký registry đã được xác minh và attestation đã được xác minh.",
        ]),

        h2("7. Lỗi thường gặp, và cách nhận ra"),
        bullets([
            "**\"`npm audit` là phép kiểm tra chuỗi cung ứng của chúng tôi.\"** Nó tìm các lỗ hổng đã biết trong những phiên bản đã có advisory. Một bản release độc hại được publish sáng nay thì chưa có. Cách nhận ra: pipeline của bạn có `npm audit` và không còn gì khác giữa registry và lần build.",
            "**\"Chúng tôi có lockfile, nên các lần build tái lập được.\"** Chỉ ở nơi nó được dùng. Một Dockerfile chỉ copy `package.json`, hoặc một job chạy `npm install`, sẽ resolve lại các khoảng phiên bản. Cách nhận ra: grep các file build tìm `npm install` và `COPY package.json` không kèm lockfile.",
            "**\"Ghim các dependency trực tiếp là ghim mọi thứ.\"** Một phiên bản chính xác trong `package.json` không nói gì về các khoảng phiên bản bên trong package đó. SEC-187 đi vào từ sâu ba cấp. Cách nhận ra: `npm ls --all` hiện hàng trăm package cho một chục package trực tiếp.",
            "**\"Dev dependency không quan trọng, chúng không được đưa lên production.\"** Chúng chạy trên mọi laptop của lập trình viên và mọi CI runner, chính là nơi có secret. Cách nhận ra: job chạy kiểm thử cũng có deploy key.",
            "**\"Nó có provenance, nên nó an toàn.\"** Provenance chứng minh nguồn gốc, không chứng minh ý đồ. Cách nhận ra: một nhận xét review phê duyệt một dependency mới chỉ vì một huy hiệu.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Code của người khác đi vào ở mọi bước: cái tên bạn gõ, registry trả lời, phiên bản resolver chọn, các script chạy lúc cài đặt, action và token của CI, và artifact bạn đưa lên.",
            "Mỗi lớp tấn công có một biện pháp kiểm soát tương ứng - tên: allowlist và kiểm tra tên nhái; phiên bản: lockfile, npm ci và cách ly; cài đặt: không chạy script theo mặc định; CI: action được ghim và token tối thiểu; đưa lên production: SBOM và digest đã ký.",
            "Các cấp SLSA và npm provenance cho bạn biết một artifact được build ở đâu và như thế nào; chúng làm việc can thiệp sau khi build khó hơn, nhưng không cho bạn biết code có tốt không.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Đặc tả SLSA, các cấp của Build track - slsa.dev",
            "Tài liệu npm: package-lock.json, npm ci, npm audit signatures, scripts (lifecycle scripts) - docs.npmjs.com",
            "Tài liệu GitHub: security hardening for GitHub Actions (ghim action theo commit SHA đầy đủ, quyền của GITHUB_TOKEN)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Vẽ con đường ở mục 3 cho một dự án thật bạn đang làm. Với mỗi mũi tên, viết biện pháp kiểm soát bạn có hôm nay, hoặc \"không có\". Sau đó chạy npm ls --all | wc -l và npm query \":attr(scripts, [postinstall])\" (npm 8.16 trở lên) để xem bạn cài bao nhiêu package và bao nhiêu trong số đó chạy một postinstall script."),
    ],
});
