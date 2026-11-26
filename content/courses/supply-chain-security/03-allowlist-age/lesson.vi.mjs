// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Allowlist & tuổi của package: chặn những gì chưa ai phê duyệt",
    description:
        "Một lần cập nhật tự động đã merge một bản release patch bốn giờ sau khi nó được publish từ một tài khoản maintainer bị chiếm, và một pull request của AI thêm hai package chưa ai từng phê duyệt. Bạn sẽ học vì sao một tên package mới là một quyết định cần con người, wildcard theo scope khác prefix của tên thế nào, vì sao cách ly các phiên bản mới ra bắt được phần lớn các bản release bị chiếm, cách cấp ngoại lệ có thời hạn cho các bản sửa khẩn cấp, và dựng cổng chặn dependency quyết định allow hay block kèm lý do.",

    scenario: {
        role: "Kỹ sư DevOps, nền tảng học CodeDev",
        problem:
            "Hôm thứ Năm, bot dependency mở một pull request cập nhật csv-writer-fast từ 2.7.3 lên 2.7.4 trong dịch vụ báo cáo, bốn giờ sau khi 2.7.4 được publish. Các bài kiểm thử đạt và pull request được auto-merge. Sáu giờ sau, các maintainer thông báo rằng 2.7.4 đã được publish bằng một token bị đánh cắp và chứa code gửi biến môi trường tới một host từ xa; registry gỡ nó vào sáng hôm sau. Cùng tuần đó, một pull request có AI hỗ trợ vào web app thêm hai dependency mà không ai trong team từng nghe tới. Trưởng nhóm platform yêu cầu một cổng chặn trong CI trả lời, cho mọi package được thêm hoặc cập nhật: ai đã phê duyệt cái tên này, và phiên bản này đã công khai đủ lâu để có người kịp nhận ra vấn đề chưa?",
    },

    content: [
        h2("1. Sự cố: kiểm thử xanh, bốn giờ tuổi"),
        p("Pull request của bot có mọi thứ một người review tìm kiếm: một lần nâng patch, một bộ kiểm thử đạt, một link changelog. Đây là thứ không ai nhìn:"),
        code("bash", `
$ npm view csv-writer-fast time --json
{
  "2.7.2": "2026-04-11T09:12:40Z",
  "2.7.3": "2026-07-02T13:05:18Z",
  "2.7.4": "2026-10-22T05:51:02Z"
}

# pull request #2318 "chore(deps): bump csv-writer-fast from 2.7.3 to 2.7.4"
#   opened  2026-10-22T09:47Z   (3 h 56 min after publish)
#   merged  2026-10-22T10:02Z   (auto-merge: patch update, checks green)

# maintainers' advisory, 2026-10-22T16:20Z
#   "2.7.4 was not published by us. Do not install it. Use 2.7.3."`, "terminal and pull request timeline"),
        p("Một bản release bị chiếm thường được phát hiện trong vòng vài giờ hoặc vài ngày: bởi các maintainer, bởi các công cụ quét bảo mật theo dõi những lần publish mới, bởi những người dùng đầu tiên có firewall lên tiếng. Ai cài đặt trong khoảng thời gian đó chính là mục tiêu. Bot đã cài nó trong bốn giờ đầu, vì \"patch mới nhất\" là toàn bộ chính sách của nó."),
        p("Nửa sau của tuần là một vấn đề khác. Một pull request có AI hỗ trợ vào web app thêm các dòng này:"),
        code("json", `
   "dependencies": {
+    "markdown-sanitize-lite": "^1.0.0",
+    "dom-purify": "^3.1.0",
     "dompurify": "^3.2.7",`, "package.json (pull request #2325)"),
        p("Khóa AI-Assisted Development đã chỉ cách bắt cái đầu tiên bằng tay (hôm nay nó trả về 404). Bài học này nói về chính sách đằng sau cả hai: một **tên mới** trong cây dependency là một quyết định mà ai đó trong team nên đưa ra một lần, có chủ đích, và một **phiên bản mới** của một tên đã được phê duyệt nên chờ vài ngày trước khi chạy trên máy của chúng ta."),
        callout("info", "Về các cái tên trong bài học này",
            "Các package, phiên bản, ngày tháng và ticket là fixture được tạo riêng cho khóa học; chúng thể hiện các kiểu tấn công, không phải sự thật về registry công khai."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Cổng chặn cần ba input, tất cả đều tạo được trong CI mà không cài đặt gì:"),
        numbered([
            "**Diff dependency:** pull request thêm hoặc cập nhật những package nào, và lên phiên bản nào. So sánh các map `packages` của lockfile trên branch gốc và trên pull request (bài 1.2), để các package bắc cầu được thêm cũng được tính.",
            "**Metadata của registry:** với mỗi tên và phiên bản, nó có tồn tại không và được publish khi nào. `npm view <name> time --json` trả về map đó; cổng chặn đọc nó từ một snapshot để quyết định tái lập được.",
            "**Chính sách:** allowlist, số ngày cách ly, và các ngoại lệ, được commit trong repository và được review như code.",
        ]),
        code("json", `
{
  "allowlist": ["@codedev/*", "next", "react", "react-dom", "zod", "express", "marked", "dompurify", "csv-writer-fast"],
  "quarantineDays": 7,
  "exceptions": [
    { "name": "next", "version": "15.5.5", "ticket": "SEC-229", "expires": "2026-11-02" }
  ]
}`, "dependency-policy.json"),

        h2("3. Ý tưởng cốt lõi: hai câu hỏi cho mọi thay đổi"),
        h3("Cái tên này đã được phê duyệt chưa? Allowlist"),
        p("Một allowlist biến \"một dependency đã được thêm\" từ một tai nạn thành một thay đổi được review trên một file. Nó hiệu quả vì việc thêm một cái tên thì hiếm và rẻ để review, trong khi mỗi cái tên chưa được review là một cánh cửa: typosquat, tên bịa, package bị bỏ hoang. Hai dạng mục là đủ:"),
        bullets([
            "**Một tên chính xác:** `dompurify`. Nó không khớp `dom-purify`, `dompurify-lite` hay `DOMPurify`. Tên npm viết thường, và một cái tên khác một ký tự là một package khác do người khác sở hữu.",
            "**Một scope bạn sở hữu:** `@codedev/*`. Chỉ thành viên của tổ chức `codedev` trên registry mới publish được dưới `@codedev/`, nên wildcard bao phủ code do chính team bạn publish. Phép so khớp phải gồm cả dấu gạch chéo: `@codedev-labs/grader` là một scope khác, thuộc về người đã đăng ký nó.",
        ]),
        callout("warning", "Đừng bao giờ cho phép một prefix của tên không có scope",
            "Một mục như lodash* hay eslint-plugin-* trông giống một scope nhưng không phải: ngày mai ai cũng có thể publish lodash-deep-merge-pro hay eslint-plugin-codedev. Wildcard theo prefix chỉ an toàn với những scope mà bạn kiểm soát bên publish."),
        h3("Đã ai kịp nhận ra chưa? Cách ly"),
        p("Cơ chế cách ly (quarantine, còn gọi là cooldown hoặc minimum release age) chặn một phiên bản cho tới khi nó đã công khai được N ngày. Nó không soi code; nó mua thời gian để những người khác soi. Vài ngày che được khoảng thời gian mà phần lớn các bản release bị chiếm được báo cáo và gỡ bỏ, nhưng không con số nào bảo đảm điều đó: hãy chọn N theo khẩu vị rủi ro của chính bạn, và nhớ rằng nó làm chậm các bản sửa tốt đúng N ngày đó."),
        p("Hãy tính trên ngày, không tính trên khoảng thời gian, để kết quả không phụ thuộc vào giờ job chạy: lấy ngày lịch UTC của thời điểm publish, cộng N ngày, và chặn chừng nào hôm nay còn sớm hơn ngày đó. Một timestamp viết kèm độ lệch múi giờ, như `2026-10-16T02:30:00+07:00`, là `2026-10-15T19:30:00Z`, tức ngày 15 tháng 10 theo UTC."),
        callout("info", "Công cụ của bạn có thể đã có sẵn",
            "Một số công cụ dependency cung cấp minimum release age, ví dụ minimumReleaseAge của Renovate, và thiết lập before của chính npm chỉ cài các phiên bản được publish vào hoặc trước một ngày cho trước. Hãy kiểm tra tài liệu hiện hành của công cụ bạn dùng. Một cổng chặn trong CI vẫn đáng có: nó còn che cả con người và trợ lý AI sửa package.json bằng tay."),
        h3("Ngoại lệ: khẩn cấp, chính xác và tạm thời"),
        p("Đôi khi bạn phải cài một phiên bản ngay hôm nay: một bản sửa bảo mật cho một advisory ảnh hưởng tới bạn. Một ngoại lệ cho đúng một `name@version` đi qua allowlist và cách ly, kèm một ticket nói ai quyết định và vì sao, và một ngày hết hạn mà sau đó nó không còn được tính. Ba quy tắc giữ cho ngoại lệ không trở thành lỗ hổng vĩnh viễn:"),
        bullets([
            "**Phiên bản chính xác, không bao giờ là một khoảng.** Một ngoại lệ cho `express@*` cũng sẽ cho qua một bản `4.22.2` bị chiếm được publish vào ngày mai.",
            "**Một ngày hết hạn.** Sau ngày đó, phiên bản đằng nào cũng đủ tuổi để qua cách ly, hoặc cái tên nên vào allowlist qua một lần review bình thường.",
            "**Không bao giờ cho các sự thật của registry.** Một ngoại lệ không thể làm một phiên bản tồn tại, hay làm một ngày publish không đọc được thành đọc được. Nếu registry không có phiên bản đó, không gì được cài nó.",
        ]),
        h3("Fail closed"),
        p("Mọi input cổng chặn không đọc được đều là một lần chặn: một package thiếu trong snapshot, một ngày publish không phải timestamp, một ngày hết hạn không phải ngày có thật. Một cổng chặn cho qua thứ nó không đánh giá được là một cổng chặn mà kẻ tấn công đi vòng qua được bằng cách gửi dữ liệu kỳ quặc."),

        challenge("chal_quiz_ssc_131"),

        h2("4. Ví dụ chi tiết: quyết định cho một thay đổi"),
        p("Cổng chặn quyết định từng thay đổi một cách độc lập và in một dòng cho mỗi thay đổi, để người review đọc được kết quả mà không cần mở chính sách. Chạy vào ngày 22 tháng 10, ngày có pull request của bot, với thời gian cách ly 7 ngày, output cho các thay đổi của tuần đó sẽ như sau:"),
        code("text", `
block csv-writer-fast@2.7.4 (was 2.7.3): quarantined until 2026-10-29 (published 2026-10-22)
block markdown-sanitize-lite@1.0.0: not in registry; not on allowlist
block dom-purify@3.1.0: not on allowlist; quarantined until 2026-10-24 (published 2026-10-17)
allow next@15.5.5 (was 15.5.4): exception SEC-229 (expires 2026-11-02)
allow @codedev/md-render@0.3.0
2 allowed, 3 blocked`, "dependency gate output"),
        p("Phép tính ngày là chỗ các cổng chặn hay sai, nên nó được tách riêng ở đây. Chuyển đổi qua `Date.parse` và `toISOString`, cả hai đều làm việc theo UTC, rồi so sánh các chuỗi `YYYY-MM-DD`, vốn sắp xếp giống hệt các ngày chúng biểu diễn:"),
        code("typescript", `
const DAY = 86_400_000;

function quarantineEnd(publishedAt: string, days: number): string {
    const utcDate = new Date(Date.parse(publishedAt)).toISOString().slice(0, 10);   // "2026-10-22"
    return new Date(Date.parse(\`\${utcDate}T00:00:00Z\`) + days * DAY).toISOString().slice(0, 10);
}

quarantineEnd("2026-10-22T05:51:02Z", 7);        // "2026-10-29"
quarantineEnd("2026-10-16T02:30:00+07:00", 7);   // "2026-10-22": published on 15 October in UTC
"2026-10-22" < quarantineEnd("2026-10-22T05:51:02Z", 7);   // true: blocked on the day of the pull request`, "quarantine.ts"),
        callout("warning", "Đừng tin Date.parse với mọi chuỗi",
            "Date.parse còn chấp nhận các định dạng như \"Mon, 26 Oct 2026 10:00:00 GMT\", và một số engine đọc một giá trị ngày-giờ không có độ lệch múi giờ thành giờ địa phương. Hãy kiểm tra định dạng bằng một biểu thức chính quy trước (ngày, giờ, rồi Z hoặc một độ lệch) và coi mọi thứ khác là ngày không xác định."),
        p("Giờ hãy dựng cả cổng chặn: lần tra registry, allowlist với tên chính xác và scope do bạn sở hữu, cách ly, và các ngoại lệ chỉ gỡ đúng những gì chúng được phép gỡ."),
        challenge("chal_coding_ssc_132"),

        h3("Cổng chặn chạy ở đâu"),
        p("Cổng chặn là thêm một bước trước `npm ci`, trong cùng job vốn đã kiểm tra lockfile. Nó đọc lockfile của branch gốc và của pull request, chỉ lấy ngày publish cho các package thay đổi (vài lời gọi `npm view`), và làm job thất bại khi có bất cứ thứ gì bị chặn:"),
        code("yaml", `
# .github/workflows/ci.yml (dependency job, pull requests only)
- run: git show origin/\${{ github.base_ref }}:package-lock.json > base-lock.json
- run: node scripts/dependency-diff.mjs base-lock.json package-lock.json > changes.json
- run: node scripts/registry-snapshot.mjs changes.json > registry.json    # npm view <name> time --json
- run: node scripts/dependency-gate.mjs dependency-policy.json changes.json registry.json >> "$GITHUB_STEP_SUMMARY"
- run: npm ci --ignore-scripts`, "ci.yml"),
        p("Lưu snapshot registry thành một build artifact làm mọi quyết định tái lập được: một tuần sau bạn có thể chạy lại cổng chặn trên cùng input và nhận cùng các dòng đó, kể cả sau khi registry đã gỡ một phiên bản. Thay đổi trên chính `dependency-policy.json` nên bắt buộc có review từ các code owner của team platform, nếu không allowlist chỉ cách `*` đúng một commit."),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Phát lại sự cố.** Giữ snapshot của tuần xảy ra sự cố làm fixture; cổng chặn phải chặn `csv-writer-fast@2.7.4` vào ngày 22 tháng 10 và cho phép nó (nếu nó còn tồn tại) tám ngày sau.",
            "**Ngày biên.** Một bài kiểm thử mà cách ly kết thúc đúng hôm nay (được phép), một bài mà nó kết thúc ngày mai (bị chặn), một bài với timestamp `+07:00` rơi vào ngày UTC hôm trước, và một bài với ngoại lệ hết hạn hôm nay (vẫn hợp lệ).",
            "**Scope và prefix nhái.** `@codedev-labs/x` và `@codedevs/x` phải bị chặn khi chỉ `@codedev/*` được phép; `lodash.merge` khi chỉ `lodash` được phép.",
            "**Fail closed.** Đưa cho cổng chặn một phiên bản không xác định, một ngày publish như `last week` và một ngày hết hạn như `2026-04-31`: cả ba đều phải bị chặn.",
            "**Trong CI, kết quả nhìn thấy được.** In các dòng quyết định vào phần tóm tắt của job, để người review thấy `quarantined until ...` thay vì một dấu chéo đỏ không có lý do.",
        ]),

        h2("6. Lỗi thường gặp, và cách nhận ra"),
        bullets([
            "**So khớp một scope mà thiếu dấu gạch chéo.** `name.startsWith(\"@codedev\")` cũng cho phép `@codedev-labs/...`. Cách nhận ra: một bài kiểm thử với một scope nhái.",
            "**Ngoại lệ cho cả một package.** `{ name: \"express\" }` không có phiên bản sẽ gỡ cách ly cho mọi bản release tương lai. Cách nhận ra: một schema ngoại lệ mà `version` là tùy chọn.",
            "**Ngoại lệ không có ngày hết hạn.** Chúng chất đống và không ai nhớ vì sao. Cách nhận ra: các ngoại lệ cũ hơn chính thời gian cách ly vẫn nằm trong file chính sách.",
            "**Đo tuổi theo giờ địa phương hoặc theo giờ.** Cùng một phiên bản được phép hay bị chặn tùy vào múi giờ của runner hoặc giờ build. Cách nhận ra: một timestamp có độ lệch múi giờ gần nửa đêm cho hai câu trả lời khác nhau trên hai máy.",
            "**Chỉ kiểm tra `package.json`.** Các package bắc cầu được thêm và cập nhật đi vào qua lockfile. Cách nhận ra: input của cổng chặn là diff manifest, không phải diff lockfile.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Một tên mới là một quyết định: cho phép tên chính xác, và wildcard chỉ cho scope bạn sở hữu (kèm dấu gạch chéo); mọi thứ khác bị chặn cho tới khi một thay đổi được review thêm nó vào allowlist.",
            "Một phiên bản mới phải chờ: cách ly vài ngày, tính trên ngày lịch UTC, giữ bạn ngoài khoảng thời gian mà phần lớn các bản release bị chiếm được phát hiện và gỡ bỏ.",
            "Ngoại lệ thì chính xác, có ticket và có ngày hết hạn, và không bao giờ ghi đè các sự thật của registry; bất cứ thứ gì cổng chặn không đọc được đều bị chặn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu npm: npm view (trường time), và cấu hình before - docs.npmjs.com",
            "Tài liệu Renovate: minimumReleaseAge",
            "Đặc tả SLSA, threats overview (dependency threats) - slsa.dev",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết dependency-policy.json cho một dự án của bạn từ lockfile hiện tại của nó: bạn sẽ đưa những tên nào vào allowlist, những scope nào bạn thực sự sở hữu? Sau đó tính, từ npm view <name> time --json, có bao nhiêu trong 20 lần cập nhật dependency gần nhất của bạn sẽ bị một đợt cách ly 7 ngày làm chậm, và chậm bao lâu."),
    ],
});
