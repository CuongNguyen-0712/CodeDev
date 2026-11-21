// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Package không tồn tại: kiểm tra dependency do AI đề xuất",
    description:
        "Một pull request của AI cho tính năng bình luận Markdown đã thêm một package trả về 404, một package nhái dompurify có chạy script postinstall, và một package được xuất bản sáu ngày trước đó. Bạn sẽ học vì sao model ngôn ngữ bịa ra tên package, slopsquatting và typosquatting là gì, vì sao một lần cài đặt xanh và một lockfile không chứng minh được gì về việc đó có đúng package hay không, và cách kiểm tra mọi dependency được đề xuất với registry trước khi nó tới CI.",

    scenario: {
        role: "Lập trình viên full-stack kiêm người review, nền tảng học CodeDev",
        problem:
            "Một lập trình viên nhờ một trợ lý lập trình AI thêm Markdown với HTML an toàn vào phần bình luận bài học trên https://app.codedev.test. Pull request thêm sáu dependency. CI thất bại ở lần chạy đầu với lỗi 404 cho một trong số đó; lập trình viên xóa dòng đó, CI chuyển xanh, và pull request được phê duyệt. Hai ngày sau, kênh bảo mật gắn cờ một request đi ra từ một CI runner tới một host lạ trong lúc npm install. Nó đến từ script postinstall của dom-purify, một package được xuất bản lần đầu chín ngày trước pull request, mà trợ lý đã viết thay cho dompurify.",
    },

    content: [
        h2("1. Sự cố: sáu dependency không ai tra cứu"),
        p("Yêu cầu khá hợp lý: \"Lesson comments should support Markdown. Render it to HTML and sanitize the HTML so learners cannot inject scripts. Add a CSV export of comments for moderators.\" Trợ lý tạo ra code trông có vẻ chạy được và thay đổi này trong `package.json`:"),
        code("json", `
  "dependencies": {
+   "marked": "^14.1.0",
+   "dompurify": "^3.1.0",
+   "dom-purify": "^3.1.0",
+   "isomorphic-purify": "^2.3.0",
+   "markdown-sanitize-lite": "^1.0.0",
+   "csv-stringify": "^7.0.0",
    "next": "15.5.4",`, "package.json (AI pull request)"),
        p("Hãy đọc nó như một người review buộc phải đọc. `marked` và `dompurify` rất quen thuộc. `dom-purify` chỉ cách `dompurify` một dấu gạch nối, và cả hai đều có trong danh sách, điều không người nào cố ý viết ra. `isomorphic-purify` nghe có vẻ hợp lý. `markdown-sanitize-lite` là một cái tên bạn chưa từng nghe. `csv-stringify` có tồn tại, nhưng phiên bản 7 có tồn tại không? Mỗi dòng trong số đó là một quyết định chạy code của người khác trên laptop của mọi lập trình viên, mọi CI runner và, qua bundle, trong trình duyệt của người học. Không ai tra cứu cái nào cả."),
        p("Chuyện xảy ra tiếp theo rất điển hình. Lần chạy CI đầu tiên thất bại ở `isomorphic-purify` với lỗi 404. Lập trình viên xóa dòng đó, lần chạy tiếp theo qua, và người review thấy một dấu tích xanh. Package nhái được cài mà không có lỗi nào, vì nó có tồn tại: ai đó đã xuất bản nó chín ngày trước."),
        callout("info", "Về các tên trong bài học này",
            "Tên package, ngày tháng và số lượt tải trong bài học này và thử thách của nó đến từ một bản chụp registry được làm cho khóa học. Chúng minh họa các pattern; chúng không phải là nhận định về các package trên npm registry thật ở thời điểm hiện tại. Hãy tự kiểm tra tên thật bằng các lệnh ở mục 5."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Mọi lời khẳng định về một dependency đều có thể kiểm tra trong vài giây bằng `npm view`, lệnh đọc registry mà không cài đặt gì. Bắt đầu với cái tên đã làm hỏng CI:"),
        code("bash", `
$ npm view isomorphic-purify
npm error code E404
npm error 404 Not Found - GET https://registry.npmjs.org/isomorphic-purify - Not found
npm error 404 The requested resource 'isomorphic-purify@*' could not be found or you do not have permission to access it.`, "terminal"),
        p("Giờ đến cái tên đã được cài. `npm view <name> time` liệt kê mọi phiên bản cùng ngày xuất bản, và API lượt tải của registry cho số lượt tải hằng tuần:"),
        code("bash", `
$ npm view dom-purify time --json
{ "created": "2026-10-17T03:12:40.511Z", "3.1.0": "2026-10-17T03:12:41.002Z", ... }

$ npm view dom-purify scripts
{ postinstall: 'node scripts/setup.js' }

$ curl -s https://api.npmjs.org/downloads/point/last-week/dom-purify
{"downloads":212,"start":"2026-10-16","end":"2026-10-22","package":"dom-purify"}

$ curl -s https://api.npmjs.org/downloads/point/last-week/dompurify
{"downloads":9046117,"start":"2026-10-16","end":"2026-10-22","package":"dompurify"}`, "terminal"),
        p("Ba sự thật là đủ để dừng việc merge: cái tên chỉ cách một ký tự phân tách so với một package có hàng triệu lượt tải mỗi tuần, nó mới chín ngày tuổi với vài trăm lượt tải, và nó chạy một script trong lúc `npm install`. Log CI đã cho thấy script đó chạy từ đầu:"),
        code("text", `
added 6 packages, and audited 912 packages in 4s
> dom-purify@3.1.0 postinstall
> node scripts/setup.js
found 0 vulnerabilities`, "CI log, npm install"),
        p("`found 0 vulnerabilities` đúng nhưng không liên quan. `npm audit` so các phiên bản đã cài với các cảnh báo bảo mật đã được công bố. Một package được viết ra tuần trước để đánh cắp biến môi trường thì chưa có cảnh báo nào."),

        h2("3. Vì sao trợ lý bịa ra package, và ai đang chờ điều đó"),
        p("Một model ngôn ngữ viết ra các token tiếp theo có khả năng cao nhất. Với một dòng import, một cái tên có khả năng cao là cái tên trông giống các tên trong dữ liệu huấn luyện của nó: một tiền tố quen thuộc, một hậu tố quen thuộc, một từ phổ biến ở giữa. `isomorphic-` là một tiền tố có thật, `purify` là một từ có thật trong lĩnh vực này, nên `isomorphic-purify` là một chuỗi rất có khả năng. Việc một package với tên đó đã từng được xuất bản hay chưa là một sự thật về registry, và model không có registry trong tay trừ khi một tool cung cấp nó."),
        p("Điều này đo được. Một nghiên cứu năm 2025 (Spracklen và cộng sự, trình bày tại USENIX Security 2025) đã sinh code bằng 16 model ngôn ngữ và kiểm tra mọi package mà code tham chiếu: khoảng **19,7%** tên package được đề xuất không tồn tại. Nhiều tên bịa ra xuất hiện lại khi cùng prompt được lặp lại, và đó là điều khiến chúng hữu ích với kẻ tấn công."),
        h3("Ba loại tên xấu"),
        bullets([
            "**Typosquatting.** Kẻ tấn công xuất bản một cái tên mà con người có thể gõ nhầm: `loadsh` thay cho `lodash`, `expres` thay cho `express`. Kiểu tấn công cũ, nhắm vào con người.",
            "**Mẹo với ký tự phân tách và scope.** Cùng một tên với ký tự phân tách khác hoặc một scope giả: `cross_env` hay `crossenv` thay cho `cross-env`, `@types-node` hay `types-node` thay cho `@types/node`. npm coi mỗi cái là một package khác nhau. Năm 2017, npm đã gỡ một loạt package typosquatting, trong đó có `crossenv`, vốn gửi biến môi trường của máy cài chúng tới một server từ xa.",
            "**Slopsquatting.** Kẻ tấn công đăng ký một cái tên mà trợ lý AI **bịa ra**, như `isomorphic-purify`, và chờ đợi. Một lỗi 404 hôm nay không phải là câu trả lời an toàn: tên package ai đến trước được trước, và bất kỳ ai cũng có thể xuất bản tên đó vào ngày mai. Khi đó, lập trình viên tiếp theo chép cùng đề xuất sẽ cài nó mà không có lỗi nào.",
        ]),
        h3("Lockfile và một lần cài đặt xanh chứng minh được gì"),
        p("Một lockfile (`package-lock.json`) ghi lại phiên bản chính xác và một **integrity hash** của mọi package đã được cài. Điều đó làm lần cài đặt tiếp theo tái lập được: CI nhận đúng những byte bạn đã nhận. Nó không nói những byte đó có phải là package bạn định dùng hay không. Một lockfile có package nhái trong đó sẽ tái lập package nhái một cách trung thành. Tương tự, `npm install` thành công chỉ chứng minh cái tên tồn tại, đó chính xác là điều kẻ tấn công đã sắp đặt."),
        callout("warning", "Script cài đặt chạy với quyền hạn của bạn",
            "Các script preinstall, install và postinstall chạy trong lúc npm install với tư cách người dùng chạy lệnh đó: trên laptop của lập trình viên, điều đó nghĩa là truy cập được khóa SSH, thông tin xác thực cloud và các file .env; trên CI runner, truy cập được các secret của CI. Lockfile đánh dấu những package như vậy bằng \"hasInstallScript\": true. Một dependency mới có script cài đặt đáng để bạn xem script đó làm gì."),
        h3("Khi nào không nên làm việc này quá nặng nề"),
        p("Mục tiêu không phải là cấm dependency mới hay coi mọi package mới ra đời là thù địch. Một package mới từ một nhóm bạn biết, một package nội bộ từ scope của chính bạn, hay một phiên bản major mới của một thư viện phổ biến đều bình thường. Phép kiểm tra là một **bộ lọc cho sự chú ý của con người**: nó liệt kê những đề xuất cần một người xem xét, và cho phần còn lại đi qua. Cũng hãy hỏi câu hỏi rẻ hơn trước: bạn có thực sự cần một package không? CodeDev đã có `dompurify`; trợ lý thêm hai bộ làm sạch nữa bên cạnh nó."),

        challenge("chal_quiz_aad_411"),

        h2("4. Ví dụ minh họa: phép kiểm tra dependency trong CI"),
        p("Bản sửa cho sự cố có hai phần: xóa `dom-purify`, `isomorphic-purify` và `markdown-sanitize-lite` (code chỉ cần `marked` và `dompurify`), và thêm một phép kiểm tra chạy trước `npm install` trên mọi pull request thay đổi `package.json`. Phép kiểm tra cần một bản chụp registry của các tên trong diff. Một script nhỏ dựng nó từ hai endpoint công khai:"),
        code("typescript", `
// scripts/registry-snapshot.ts - fetch what the dependency check needs, for the names in the diff
type RegistryPackage = { weeklyDownloads: number; versions: Record<string, string> };

async function snapshot(names: string[]): Promise<Record<string, RegistryPackage>> {
  const registry: Record<string, RegistryPackage> = {};
  for (const name of names) {
    // scoped names keep the @ and encode the slash: @types%2fnode
    const meta = await fetch(\`https://registry.npmjs.org/\${name.replace("/", "%2f")}\`);
    if (meta.status === 404) continue;                       // not found: leave it out
    if (!meta.ok) throw new Error(\`registry \${meta.status} for \${name}\`);
    const { time } = (await meta.json()) as { time: Record<string, string> };

    const dl = await fetch(\`https://api.npmjs.org/downloads/point/last-week/\${name}\`);
    const { downloads } = dl.ok ? ((await dl.json()) as { downloads: number }) : { downloads: 0 };

    const versions = Object.fromEntries(
      Object.entries(time)
        .filter(([key]) => key !== "created" && key !== "modified")
        .map(([version, iso]) => [version, iso.slice(0, 10)]),
    );
    registry[name] = { weeklyDownloads: downloads, versions };
  }
  return registry;
}`, "registry-snapshot.ts"),
        p("Hãy giữ phần mạng mỏng như vậy và đặt các quyết định vào một hàm thuần nhận bản chụp, một policy và ngày hôm nay. Thuần nghĩa là kiểm thử được bằng fixture, đúng như thử thách bên dưới làm. Một lời gọi registry thất bại sẽ ném lỗi thay vì báo \"không tìm thấy\": một phép kiểm tra lặng lẽ cho qua khi registry sập còn tệ hơn không có phép kiểm tra nào."),
        p("Các quyết định, theo thứ tự thử thách sử dụng:"),
        numbered([
            "**Input có hợp lệ không?** Một cái tên có chữ hoa hoặc khoảng trắng, hay một khoảng phiên bản như `latest` hoặc `4.x` mà policy không chấp nhận, sẽ được báo cáo, không được tra cứu.",
            "**Cái tên có nhái một package phổ biến không?** Chuẩn hóa cả hai tên (bỏ `@ / . _ ~ -`) và đo khoảng cách chỉnh sửa. Bản thân các tên phổ biến không bao giờ bị gắn cờ, nếu không `qs` và `ms` sẽ gắn cờ lẫn nhau. Tên ngắn cho phép khoảng cách nhỏ hơn, nếu không mọi package ba chữ cái đều trông giống một package khác.",
            "**Nó có tồn tại không?** Không tìm thấy nghĩa là đề xuất hôm nay sai và ngày mai là mục tiêu.",
            "**Nó có mới tinh và chưa ai dùng không?** Non trẻ và hầu như không được tải không phải là bằng chứng của ác ý, nhưng là lý do để đọc code và các script cài đặt trước khi nó chạy ở bất cứ đâu.",
            "**Phiên bản được yêu cầu có tồn tại không?** `csv-stringify@^7.0.0` thất bại khi phiên bản 7 chưa bao giờ được xuất bản. Trợ lý hay nhầm lẫn các phiên bản major, và một lần cài đặt lùi về một phiên bản khác, hoặc thất bại, đều là bug.",
        ]),
        p("Thứ tự quan trọng. Một phép kiểm tra package nhái chỉ chạy trên các tên có tồn tại sẽ báo `@types-node` đơn giản là \"không tìm thấy\", và người review sẽ xóa dòng đó rồi đi tiếp, để lại một cái tên mà kẻ tấn công có thể đăng ký vào tuần sau."),

        h2("5. Cách tự tay kiểm tra một dependency được đề xuất"),
        bullets([
            "**Nó có tồn tại không, và từ khi nào?** `npm view <name> time --json` (hoặc `npm view <name> versions --json`). Lỗi 404 nghĩa là chưa ai xuất bản nó.",
            "**Nó có phải là package bạn nghĩ không?** `npm view <name> repository.url homepage` và so với tài liệu của dự án. Tìm lệnh cài đặt trong tài liệu của thư viện bạn muốn thay vì tin lệnh trong khung chat.",
            "**Ai dùng nó?** `curl -s https://api.npmjs.org/downloads/point/last-week/<name>`. So với package mà nó trông giống.",
            "**Nó có chạy code khi cài đặt không?** `npm view <name> scripts`, và sau khi cài, tìm `\"hasInstallScript\": true` trong lockfile. Khi xem qua lần đầu một package lạ, `npm install --ignore-scripts` ngăn các script cài đặt chạy.",
            "**Lockfile có thay đổi đúng như bạn mong đợi không?** Trong pull request, diff của `package-lock.json` nên chứa các package bạn đã thêm và dependency của chúng, tất cả được phân giải từ registry của bạn. Các package mới bất ngờ nằm sâu trong cây phụ thuộc đáng để đặt câu hỏi.",
            "**Dự án Python:** `https://pypi.org/pypi/<name>/json` trả về các release kèm thời điểm tải lên; lỗi 404 nghĩa là dự án không tồn tại trên PyPI.",
        ]),
        p("Rồi đưa cùng các phép kiểm tra đó vào CI để chúng không phụ thuộc vào việc ai đó nhớ ra. Thử thách chính là phép kiểm tra đó."),

        h2("6. Lỗi thường gặp, và cách nhận ra"),
        bullets([
            "**Xóa dòng 404 rồi đi tiếp.** Cách nhận ra: một pull request có lịch sử chứa \"remove missing package\" mà không có ghi chú nào về lý do trợ lý đề xuất nó. Hãy sửa cả prompt hoặc ngữ cảnh (đưa cho nó danh sách package đã được phê duyệt), và thêm cái tên đó vào blocklist của phép kiểm tra.",
            "**Tin vào lần cài đặt xanh.** Cách nhận ra: các bình luận phê duyệt nói \"CI passes\" trên một pull request có thay đổi `package.json`. Thay vào đó, hãy yêu cầu các sự thật từ registry: tuổi, lượt tải, script cài đặt.",
            "**So sánh phiên bản như chuỗi.** Cách nhận ra: một phép kiểm tra nói `4.9.0` mới hơn `4.10.0`. Tách theo dấu chấm và so sánh số.",
            "**Gắn cờ mọi package mới.** Cách nhận ra: một phép kiểm tra mà mọi người đều phớt lờ vì nó thất bại trên mọi pull request. Các ngưỡng thuộc về một đối tượng policy mà nhóm có thể tinh chỉnh, và các package phổ biến không bao giờ là package nhái của nhau.",
            "**Để trợ lý tự chạy `npm install` mà không review.** Cách nhận ra: các phiên làm việc của agent mà việc cài đặt diễn ra trước khi có ai đọc diff. Trong cấu hình agent, hãy yêu cầu phê duyệt cho việc cài package, hoặc chạy chúng trong sandbox không có secret.",
        ]),

        h2("7. Dựng phép kiểm tra"),
        p("Viết `checkDependencies(suggested, registry, policy, today)` dựa trên một bản chụp registry: báo cáo mỗi đề xuất là package nhái, không tìm thấy, mới với ít lượt tải, phiên bản chưa được xuất bản, không hợp lệ hoặc ổn, theo một thứ tự ổn định với cái rủi ro nhất lên trước. Các bài kiểm thử chạy lại pull request của sự cố, các mẹo với ký tự phân tách và scope, các cận của ngưỡng và một bản chụp lớn."),
        challenge("chal_coding_aad_412"),

        h2("8. Tóm tắt"),
        bullets([
            "Trợ lý bịa ra những tên package trông có vẻ đúng; một nghiên cứu năm 2025 trên 16 model cho thấy khoảng 19,7% tên được đề xuất không tồn tại, và kẻ tấn công đăng ký những cái tên xuất hiện lặp đi lặp lại (slopsquatting).",
            "Một lần cài đặt xanh, `npm audit` và một lockfile chứng minh rằng một cái tên tồn tại và giữ nguyên, không chứng minh đó là package bạn định dùng. Hãy kiểm tra tuổi, lượt tải, tên nhái và script cài đặt.",
            "Đặt các quyết định vào một hàm thuần, đã được kiểm thử, nhận dữ liệu từ một bản chụp registry, chạy nó trên mọi thay đổi của `package.json`, và dùng nó để hướng sự chú ý của con người, không phải để thay thế nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Spracklen và cộng sự, \"We Have a Package for You! A Comprehensive Analysis of Package Hallucinations by Code Generating LLMs\", USENIX Security 2025",
            "npm Docs: npm view, package-lock.json, scripts (life cycle scripts) và npm install --ignore-scripts",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy package.json của một dự án bạn đang làm và chạy npm view <name> time --json cùng API lượt tải cho mọi dependency trực tiếp. Cái nào mới nhất? Cái nào có script cài đặt? Rồi nhờ trợ lý của bạn thêm một tính năng cần một thư viện mới, và kiểm tra đề xuất của nó bằng cùng các lệnh đó trước khi cài."),
    ],
});
