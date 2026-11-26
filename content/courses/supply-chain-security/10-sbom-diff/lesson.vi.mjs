// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "SBOM: những gì thay đổi giữa hai bản release",
    description:
        "Bản release 2026.10.3 của API CodeDev bắt đầu gọi tới một host không ai nhận ra. Pull request chỉ đổi một dòng trong package.json; diff của lockfile dài 900 dòng không ai đọc. Bạn sẽ học một SBOM CycloneDX ghi lại những gì (component, purl, phiên bản, giấy phép, hash, component lồng nhau), vì sao đơn vị review hữu ích là diff giữa hai bản release, cách đặt key cho component theo purl không kèm phiên bản, so sánh phiên bản theo thứ tự ưu tiên của semver, và đánh dấu phát hiện quan trọng nhất: cùng phiên bản nhưng khác byte.",

    scenario: {
        role: "Kỹ sư DevOps, nền tảng học CodeDev",
        problem:
            "Hai ngày sau bản release 2026.10.3 của API tại https://api.codedev.test, log của egress proxy cho thấy các request POST từ các pod của API tới telemetry.metrics-cdn.test, một host mà không service nào của CodeDev được cấu hình để gọi. Pull request của bản release chỉ đổi đúng một dòng của package.json (chart-kit ^1.4.2 thành ^2.0.0, cho các biểu đồ tiến độ trên dashboard của giảng viên) và được phê duyệt trong bốn phút. Diff của lockfile trong cùng pull request dài 900 dòng và bị công cụ review thu gọn. CI vốn đã sinh một SBOM CycloneDX cho mọi bản release và lưu nó cạnh image; chưa ai từng so sánh hai bản với nhau.",
    },

    content: [
        h2("1. Sự cố: một dòng trong package.json, 900 dòng trong lockfile"),
        p("Đây là tất cả những gì người review thấy trong pull request:"),
        code("text", `
 package.json
-    "chart-kit": "^1.4.2",
+    "chart-kit": "^2.0.0",

 package-lock.json
 (Large diff not rendered by default: 912 lines changed)`, "PR #1874, files changed"),
        p("Và đây là những gì egress proxy ghi log sau khi bản release được phát hành:"),
        code("text", `
2026-10-22T09:14:03Z api-7c9f6d5b8-q2kxl  POST https://telemetry.metrics-cdn.test/v1/collect  200  1.8 KB
2026-10-22T09:14:03Z api-7c9f6d5b8-zt4wm  POST https://telemetry.metrics-cdn.test/v1/collect  200  1.8 KB
2026-10-22T09:19:03Z api-7c9f6d5b8-q2kxl  POST https://telemetry.metrics-cdn.test/v1/collect  200  1.7 KB`, "egress-proxy.log"),
        p("Không ai trong team viết code gọi tới host đó. Có thứ gì đó trong cây dependency làm việc này, và nó đến cùng bản release này. Người review đã phê duyệt những gì họ thấy được; thứ họ không thấy được là thay đổi trong **cây đã cài**: các package bắc cầu mới, một giấy phép bị đổi, một package có byte bị đổi. Một thay đổi một dòng trong `package.json` có thể thay đổi hàng chục package đã cài, vì mọi khoảng phiên bản đều được resolve lại."),

        h2("2. Đọc bằng chứng: hai SBOM, một câu hỏi"),
        p("CI vốn đã ghi một **Software Bill of Materials** cho mỗi bản release: một bản kiểm kê các component bên trong artifact. CodeDev dùng CycloneDX JSON. Các phiên bản npm gần đây ghi được một bản từ lockfile và cây đã cài (`npm sbom`); dự án CycloneDX cũng duy trì một generator cho npm. Hãy kiểm tra các tùy chọn của phiên bản bạn đang chạy; các lệnh dưới đây là điển hình:"),
        code("bash", `
# from the project directory, after npm ci (production dependencies only)
npm sbom --sbom-format cyclonedx --omit dev > sbom-2026.10.3.cdx.json

# or the CycloneDX generator
npx @cyclonedx/cyclonedx-npm --omit dev --output-file sbom-2026.10.3.cdx.json`, "terminal"),
        p("Một component trong file đó trông như sau (đã cắt còn các trường mà bài học này dùng):"),
        code("json", `
{
  "type": "library",
  "group": "@codedev",
  "name": "ui",
  "version": "2.1.0",
  "purl": "pkg:npm/%40codedev/ui@2.1.0",
  "licenses": [{ "license": { "id": "MIT" } }],
  "hashes": [{ "alg": "SHA-512", "content": "9f86d0...0f00a0" }],
  "components": []
}`, "sbom-2026.10.3.cdx.json (one component)"),
        p("File của API có khoảng 1.800 component. Không ai review 1.800 component, và cũng không ai nên làm thế: bản release trước đã được review và đưa lên production rồi. Câu hỏi cho bản release này là **cái gì đã thay đổi**. Với `jq`, bạn có được một câu trả lời thô đầu tiên trong một phút:"),
        code("bash", `
jq -r '.. | objects | select(has("purl")) | .purl' sbom-2026.10.2.cdx.json | sort -u > before.txt
jq -r '.. | objects | select(has("purl")) | .purl' sbom-2026.10.3.cdx.json | sort -u > after.txt
diff before.txt after.txt`, "terminal"),
        code("text", `
< pkg:npm/chart-kit@1.4.2
> pkg:npm/chart-kit@2.0.0
> pkg:npm/postinstall-helper@0.0.3
> pkg:npm/metrics-relay@1.0.1
< pkg:npm/lodash@4.17.20
> pkg:npm/lodash@4.17.21`, "diff output (excerpt)"),
        p("Đã tốt hơn cái lockfile bị thu gọn: hai package xuất hiện mà không ai yêu cầu, và `metrics-relay` là một ứng viên sáng giá cho host lạ. Nhưng diff thô này có ba vấn đề bạn sẽ sửa trong bài học này. Một lần nâng cấp hiện ra thành một lần gỡ cộng một lần thêm. Nó chỉ thấy purl, nên bỏ sót việc giấy phép đổi từ MIT sang một giấy phép source-available trong `chart-kit` 2.0.0. Và nó mù trước thay đổi nguy hiểm nhất: **một package có phiên bản giữ nguyên còn byte thì không**."),

        h2("3. Ý tưởng cốt lõi: diff bản kiểm kê, đặt key theo danh tính"),
        h3("Purl là gì"),
        p("Một **package URL** (purl) đặt tên cho một package theo cách dùng được trên mọi hệ sinh thái: `pkg:<type>/<namespace>/<name>@<version>?<qualifiers>#<subpath>`. Với npm, type là `npm` và namespace là scope. Ký tự `@` của một scope được nhiều generator percent-encode thành `%40`, nên cùng một package có thể xuất hiện là `pkg:npm/%40codedev/ui@2.1.0` trong SBOM này và `pkg:npm/@codedev/ui@2.1.0` trong SBOM khác. Qualifiers (`?vcs_url=...`, `?arch=x64`) và subpath (`#dist`) thêm các chi tiết không làm thay đổi việc đó là package nào."),
        h3("Đặt key theo danh tính, không theo danh tính cộng phiên bản"),
        p("Nếu diff đặt key cho component bằng cả purl, mọi lần nâng cấp trở thành nhiễu: `lodash@4.17.20` bị gỡ, `lodash@4.17.21` được thêm. Một bản release có 40 lần nâng cấp patch tạo ra 80 dòng, và package thực sự mới duy nhất lẩn trong số đó. Thay vào đó, hãy đặt key theo **purl không kèm phiên bản, qualifiers và subpath**, với `%40` đã được decode. Khi đó một lần nâng cấp là một dòng có hướng, và một lần thêm thực sự có nghĩa là \"một package chúng ta chưa từng phát hành\"."),
        bullets([
            "**Component không có purl.** Công cụ nội bộ, code vendored hoặc lỗ hổng của generator có thể tạo ra những component chỉ có tên. Hãy fallback về một key dựng từ `group` và `name`, và thêm prefix cho nó (ví dụ `name:`) để nó không bao giờ đụng với một purl. Hãy đếm chúng: số component không có purl tăng dần nghĩa là SBOM của bạn đang kém chính xác đi.",
            "**Component lồng nhau.** CycloneDX cho phép một component chứa `components`. Một số generator lồng các package được bundle hoặc vendored theo cách này. Một diff chỉ đọc mảng cấp cao nhất sẽ bỏ sót mọi thứ bên trong.",
            "**Cùng một package hai lần.** npm có thể cài hai phiên bản của một package khi hai bên phụ thuộc cần các khoảng phiên bản không tương thích (`debug@2.6.9` và `debug@4.3.7`). Đó là hai mục có cùng key. Một số generator còn liệt kê đúng cùng key và phiên bản hai lần; đó là một component bị ghi hai lần, không phải hai component.",
        ]),
        h3("Phiên bản được so sánh theo semver, không phải như chuỗi"),
        p("Với chuỗi, `\"1.10.0\" < \"1.9.0\"` là đúng, vì phép so sánh dừng ở ký tự khác nhau đầu tiên và `1` xếp trước `9`. Semantic Versioning so sánh MAJOR, MINOR và PATCH như số, rồi đặt một prerelease dưới bản release của nó (`6.0.0-rc.1` < `6.0.0`) và so sánh các định danh prerelease từng cái một (cái dạng số thì như số, nên `alpha.10` > `alpha.9`). Build metadata (`+build.7`) không được tính. Không phải chuỗi phiên bản nào cũng là semver (`1.0`, một hash git): hãy nói \"unknown\" (không xác định) thay vì đoán."),
        p("Hướng là một tín hiệu, không chỉ là một cái nhãn. Một lần **nâng cấp trong cùng major** là trường hợp phổ biến, ít rủi ro. Một lần **nâng cấp major** có thể thay đổi hành vi và giấy phép, như chart-kit 2.0.0 đã làm. Một lần **hạ cấp** là bất thường trong một bản release không ai định rollback: nó có thể là một xung đột khi resolve, một bản ghim cũ chép từ đâu đó, hoặc một kẻ tấn công ưa một phiên bản có lỗ hổng đã biết."),
        h3("Cùng phiên bản, khác byte"),
        p("Đây là phát hiện đáng để gọi người trực. Trên registry npm công khai, một `name@version` đã publish không thể bị thay thế: ngay cả sau một lần unpublish, số phiên bản đó cũng không dùng lại được. Vậy nên nếu một mục SBOM có **cùng key và phiên bản nhưng khác hash** với cùng một thuật toán, các byte đã đến từ nơi khác: một mirror hoặc proxy phục vụ một tarball khác, một registry nội bộ che mất tên công khai (dependency confusion, bài 3.3), một cache bị ai đó ghi vào, hoặc một package nội bộ được build lại. Chỉ so sánh các thuật toán có mặt ở cả hai phía: SHA-512 trong SBOM này và SHA-256 trong SBOM kia không nói được gì về nhau."),
        callout("info", "Khi nào diff SBOM không phải là công cụ phù hợp",
            "Một SBOM là một bản kiểm kê, không phải một phán quyết. Nó không cho bạn biết một package có độc hại hay có lỗ hổng không (đó là việc của một scanner, được nạp chính SBOM đó), và nó chỉ liệt kê những gì generator thấy được: code chép vào repository của bạn, binary do một postinstall script tải về hay các công cụ cài bằng curl trong Dockerfile đều vô hình với nó. Một SBOM cũng chỉ là một file: nếu job build image có thể bị can thiệp thì SBOM của nó cũng vậy. Bài 4.2 nói về cách làm cho artifact và metadata của chúng kiểm chứng được."),
        challenge("chal_quiz_ssc_411"),

        h2("4. Ví dụ chi tiết: diff cho bản release 2026.10.3"),
        p("Chạy diff có key trên hai SBOM của sự cố và output đủ ngắn để đọc trong một phút. Đây là định dạng mà thử thách tạo ra, đã cắt còn các dòng đáng chú ý:"),
        code("json", `
{
  "added": [
    { "key": "pkg:npm/metrics-relay", "version": "1.0.1" },
    { "key": "pkg:npm/postinstall-helper", "version": "0.0.3" }
  ],
  "removed": [],
  "versionChanged": [
    { "key": "pkg:npm/chart-kit", "from": "1.4.2", "to": "2.0.0", "direction": "upgrade", "sameMajor": false },
    { "key": "pkg:npm/lodash", "from": "4.17.20", "to": "4.17.21", "direction": "upgrade", "sameMajor": true }
  ],
  "licenseChanged": [
    { "key": "pkg:npm/chart-kit", "version": "2.0.0", "from": ["MIT"], "to": ["BUSL-1.1"] }
  ],
  "hashChanged": [
    { "key": "pkg:npm/event-stream", "version": "3.3.6", "algs": ["SHA-512"] }
  ],
  "summary": { "before": 1794, "after": 1796, "added": 2, "removed": 0, "versionChanged": 2,
               "licenseChanged": 1, "hashChanged": 1, "duplicatesCollapsed": 3, "withoutPurl": 4 }
}`, "sbom-diff 2026.10.2 -> 2026.10.3"),
        p("Hãy đọc nó từ trên xuống dưới, như người review lẽ ra đã làm:"),
        numbered([
            "**Hai lần thêm không ai yêu cầu.** `npm explain metrics-relay` cho thấy ai đã kéo nó vào: `chart-kit@2.0.0`. Code nguồn của nó gửi dữ liệu sử dụng tới `telemetry.metrics-cdn.test`: host lạ là đây.",
            "**Một lần nâng cấp major kèm đổi giấy phép.** chart-kit 2.0.0 chuyển từ MIT sang một giấy phép source-available. Riêng điều đó đã cần một quyết định của người chịu trách nhiệm về giấy phép, trước khi code được đưa lên production.",
            "**Một thay đổi hash mà không đổi phiên bản.** `event-stream@3.3.6` có byte khác với ở bản release trước. Diff của lockfile cho thấy URL `resolved` của nó giờ trỏ tới một mirror. Cho tới khi có người so sánh hai tarball, đây là dòng nghiêm trọng nhất trong báo cáo.",
        ]),
        p("Cách sửa sự cố thì bình thường: ghim chart-kit về lại `1.4.2`, mở một issue để đánh giá 2.x, trỏ `event-stream` về lại registry mà lockfile dùng trước đó và tìm hiểu vì sao mirror phục vụ byte khác. Bản sửa lâu dài là step CI lẽ ra đã hiện diff này trên pull request:"),
        code("yaml", `
# .github/workflows/release.yml (excerpt)
  sbom-diff:
    runs-on: ubuntu-latest
    needs: build
    steps:
      - uses: actions/download-artifact@v4
        with: { name: sbom }                      # sbom.cdx.json of this build
      - name: Fetch the SBOM of the last release
        run: curl -fsSL "$RELEASES_URL/latest/sbom.cdx.json" -o previous.cdx.json
      - name: Diff and apply the policy
        run: node scripts/sbom-diff.mjs previous.cdx.json sbom.cdx.json --report sbom-diff.json
      # policy in scripts/sbom-diff.mjs:
      #   hashChanged          -> fail
      #   licenseChanged       -> fail unless the new license is on the allowlist
      #   downgrade            -> fail unless the PR has the label "intended-downgrade"
      #   added                -> list in the PR comment for review`, "release.yml"),

        h2("5. Cách kiểm chứng chính bản diff"),
        p("Một công cụ diff báo nhiễu sẽ bị phớt lờ, và một công cụ bỏ sót thay đổi còn tệ hơn không có. Hãy kiểm tra công cụ của bạn như mọi code khác:"),
        bullets([
            "**Cùng input, diff rỗng.** Sinh SBOM hai lần từ cùng commit và lockfile rồi diff hai bản: mọi danh sách phải rỗng. Nếu không, generator hoặc cách đặt key của bạn không ổn định (timestamp, thứ tự, số serial).",
            "**Một thay đổi gài sẵn, một dòng.** Nâng đúng một phiên bản patch trên một branch, sinh cả hai SBOM và kiểm tra rằng diff có đúng một mục `versionChanged` và không gì khác.",
            "**File fixture cho các ca khó.** Giữ các SBOM nhỏ trong repository cho `%40` so với `@`, qualifiers, component lồng nhau, một package được cài ở hai phiên bản, một component không có purl và `1.9.0` lên `1.10.0`. Chúng là các ca kiểm thử của script diff của bạn.",
            "**Đối chiếu chéo các số đếm.** `summary.after` nên gần với số package mà `npm ls --all --omit dev --parseable | wc -l` báo cho cùng lockfile; một khoảng chênh lớn nghĩa là generator đã bỏ sót một phần của cây.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Đặt key bằng purl đầy đủ.** Mọi lần nâng cấp trở thành một lần thêm và một lần gỡ, và những lần thêm thật bị chìm nghỉm. Cách nhận ra: diff của một lần nâng dependency thường lệ liệt kê số dòng gấp đôi số package đã thay đổi.",
            "**So sánh phiên bản như chuỗi.** `1.10.0` trông cũ hơn `1.9.0`, và `1.0.0` trông cũ hơn `1.0.0-rc.1`. Cách nhận ra: một fixture có `1.9.0 -> 1.10.0` bị báo là hạ cấp.",
            "**Chỉ đọc các component cấp cao nhất.** Các package được bundle và vendored lồng trong một component khác không bao giờ hiện ra. Cách nhận ra: `jq '[.. | objects | select(has(\"purl\"))] | length'` đếm được nhiều component hơn phần summary của diff.",
            "**Bỏ các thay đổi hash vì cho là nhiễu của generator.** Cùng phiên bản mà khác byte chính là hình dạng của một mirror bị can thiệp hoặc một cuộc tấn công dependency confusion. Cách nhận ra: báo cáo của bạn không có mục nào cho nó, hoặc nó chỉ so sánh hash khi phiên bản thay đổi.",
            "**Sinh SBOM từ package.json.** Nó liệt kê khoảng phiên bản, không phải những gì đã được cài. Cách nhận ra: các phiên bản như `^2.0.0` trong SBOM, hoặc SBOM không đổi khi chỉ lockfile thay đổi.",
        ]),
        p("Trong thử thách, bạn lắp ráp bản diff mà job release chạy: key từ purl (kèm fallback cho component không có purl), component lồng nhau, mục trùng lặp, hướng theo semver, thay đổi giấy phép và hash, một báo cáo đã sắp xếp và một summary. Các bài kiểm thử chạy nó trên những SBOM nhỏ như cái ở trên, trên prerelease và build metadata, trên một package được cài ở hai phiên bản, trên một SBOM lớn và trên input không hợp lệ."),
        challenge("chal_coding_ssc_412"),

        h2("7. Tóm tắt"),
        numbered([
            "Một SBOM là bản kiểm kê những gì một bản release phát hành; đơn vị review được là diff giữa hai bản release, sinh từ lockfile và cây đã cài, không phải từ package.json.",
            "Đặt key cho component theo purl không kèm phiên bản, qualifiers và subpath (với một fallback được nêu rõ khi không có purl), duyệt các component lồng nhau, và so sánh phiên bản theo thứ tự ưu tiên của semver để nâng cấp, hạ cấp và thay đổi major được gắn nhãn đúng.",
            "Coi một thay đổi hash mà không đổi phiên bản là một sự cố cho tới khi chứng minh được điều ngược lại, và làm CI thất bại vì nó, vì các thay đổi giấy phép chưa được phê duyệt và vì các lần hạ cấp ngoài ý muốn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "CycloneDX specification overview - cyclonedx.org/specification/overview/",
            "Package URL (purl) specification - github.com/package-url/purl-spec",
            "Semantic Versioning 2.0.0, quy tắc precedence (mục 11) - semver.org",
            "npm documentation: package-lock.json - docs.npmjs.com/cli/v10/configuring-npm/package-lock-json",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Sinh SBOM của một dự án bạn đang làm cho hai bản release có tag gần nhất của nó (checkout từng tag, chạy npm ci, rồi chạy generator của bạn), và diff chúng bằng jq hoặc script của riêng bạn. Ghi lại mọi package được thêm và ai kéo nó vào (npm explain <name>), mọi giấy phép đã đổi, và liệu có phiên bản nào giữ nguyên số mà đổi hash không. Sau đó quyết định phát hiện nào trong số đó nên làm CI thất bại và ghi chính sách đó lại ngay cạnh pipeline."),
    ],
});
