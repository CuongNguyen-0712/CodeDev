// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Review dependency do AI đề xuất trước khi đưa vào",
    description:
        "Một trợ lý AI giải quyết việc import một file CSV 3 cột bằng cách thêm một package mới chín ngày tuổi có postinstall script và 41 dependency bắc cầu, và pull request chỉ còn cách việc merge đúng một lần phê duyệt. Bạn sẽ dựng checklist review cho dependency do AI đề xuất (nó có tồn tại không, ai publish nó, tuổi và lượt tải, quyền sở hữu scope, install script, dấu chân dependency bắc cầu, giấy phép), biến nó thành một job CI kết hợp các phép kiểm tra của khóa học này, và học khi nào tự viết 20 dòng mới là dependency an toàn hơn.",

    scenario: {
        role: "Tech lead kiêm người review, nền tảng học CodeDev",
        problem:
            "Giảng viên muốn upload điểm từ công cụ export của CodeDev dưới dạng một file CSV. Một lập trình viên nhờ một trợ lý AI lập trình viết endpoint import của https://api.codedev.test; trợ lý viết endpoint và thêm fast-csv-parse-pro@1.0.3 vào package.json. Các bài kiểm thử đạt, diff của code nguồn ngắn và rõ ràng, và pull request đã có một lần phê duyệt. Người review thứ hai mở diff của lockfile và output CI của các phép kiểm tra dependency: package được publish chín ngày trước bởi một tài khoản chỉ có một package, nó chạy một postinstall script, và nó thêm 41 package vào lockfile.",
    },

    content: [
        h2("1. Sự cố: một diff sạch kèm một dependency nặng"),
        p("Yêu cầu gửi cho trợ lý rất chính xác:"),
        code("text", `
Add POST /instructor/grades/import. The body is grades.csv produced by our own exporter:
header "studentId,lessonId,score", then one row per grade, integers only, no quotes,
no commas inside fields, at most 5,000 rows. Reject the file if any row is invalid.`, "prompt"),
        p("Code nó viết dễ đọc và có kiểm thử. Vấn đề là dependency nó chọn:"),
        code("text", `
 package.json
+    "fast-csv-parse-pro": "^1.0.3",

 package-lock.json
 (Large diff not rendered by default: 1,204 lines changed)

dependency-review / check (pull_request)
  fast-csv-parse-pro@1.0.3
    exists .............. yes   https://www.npmjs.com/package/fast-csv-parse-pro
    first published ..... 9 days ago                     FAIL  (policy: 30 days)
    maintainers ......... 1 (account created 11 days ago, 1 package)
    repository .......... none
    install scripts ..... postinstall: "node setup.js"   FAIL  (not on the scripts allowlist)
    lockfile ............ +41 packages, 3 of them with install scripts
    license ............. "SEE LICENSE IN LICENSE.txt"   REVIEW`, "PR #1931"),
        p("Không có gì ở đây chứng minh package này độc hại. Nó có thể là một dự án mới có thiện chí. Nhưng không ai trong team chọn nó: một trợ lý đã chọn, cho một bài toán không cần thư viện, và lần review code chỉ phủ 60 dòng trợ lý viết, không phủ 41 package nó mang vào. Trợ lý chọn dependency dựa trên việc một cái tên trông hợp lý tới đâu trong ngữ cảnh. Chúng không kiểm tra registry, và chúng có thể nêu tên những package không tồn tại (slopsquatting, bài 2.2). Lần review là nơi một con người đưa ra quyết định mà trợ lý không thể đưa ra."),

        h2("2. Tự đọc bằng chứng"),
        p("Mọi dòng trong output CI đó đều tái hiện được bằng tay với vài lệnh, và bạn nên biết chúng trước khi tin một công cụ chạy chúng:"),
        code("bash", `
# Does it exist, who publishes it, how old is it, where is the source?
npm view fast-csv-parse-pro name version license maintainers repository.url time.created

# Does any version run code at install time?
npm view fast-csv-parse-pro scripts

# How many people use it? (a weak signal: downloads can be inflated)
curl -s https://api.npmjs.org/downloads/point/last-week/fast-csv-parse-pro

# What does it pull in? Install into a throwaway copy without running scripts.
npm install fast-csv-parse-pro --ignore-scripts --dry-run

# After installing on the branch: which packages in the lockfile run install scripts?
jq -r '.packages | to_entries[] | select(.value.hasInstallScript) | .key' package-lock.json`, "terminal"),

        h2("3. Ý tưởng cốt lõi: checklist review"),
        p("Hãy coi một dependency do trợ lý đề xuất như một dependency do người lạ trên diễn đàn đề xuất: có thể rất tốt, nhưng chưa được kiểm chứng. Checklist có bảy câu hỏi. Mỗi câu có một lệnh hoặc một trường trả lời nó, nên nó trở thành được một phép kiểm tra của CI thay vì nằm trong trí nhớ của người review."),
        numbered([
            "**Nó có tồn tại không, dưới đúng cái tên này?** Một 404 nghĩa là cái tên được bịa ra. Hãy từ chối nó và đưa cái tên vào một deny list: cùng cái tên đó hay quay lại trong các câu trả lời khác, và ngày mai ai cũng đăng ký được nó. Một cái tên chỉ cách một cái tên phổ biến đúng một lần sửa (`expres`, `lodahs`) là phép kiểm tra typosquat của bài 2.2.",
            "**Ai publish nó?** Hãy xem các maintainer, repository được liên kết và package đã publish có khớp với nó không. Provenance (nguồn gốc), ở nơi registry có hiển thị, liên kết một phiên bản với workflow CI và commit đã build nó. Một tài khoản mới toanh có một package và không có repository không phải là bằng chứng của ác ý, nhưng là lý do để nhìn kỹ hơn.",
            "**Nó bao nhiêu tuổi, và có ai đang dùng nó không?** Một bản release đầu tiên mới vài ngày tuổi thì chưa được ai khác xem qua; một tuổi tối thiểu (bài 1.3) cho registry và cộng đồng thời gian để bắt các phiên bản độc hại. Lượt tải giúp được chút ít và có thể bị làm giả; hãy coi chúng là yếu tố tie-break, không bao giờ là sự phê duyệt.",
            "**Ai sở hữu scope?** `@codedev/...` thuộc về bất kỳ ai đã đăng ký `@codedev` trên registry đó. Hãy kiểm tra rằng `.npmrc` của bạn ánh xạ các scope của chính bạn tới registry của bạn, để một package công khai không thế chỗ được một package nội bộ (bài 2.1 và 3.3).",
            "**Nó có chạy code lúc cài đặt không?** Các script `preinstall`, `install` và `postinstall` chạy với quyền của bất kỳ ai cài: máy của lập trình viên và các runner CI có token. Khi install script bị tắt theo mặc định (bài 2.3), một script mới cần một mục tường minh trong allowlist và một lý do.",
            "**Dấu chân dependency bắc cầu của nó là gì?** Hãy đếm số package nó thêm vào lockfile, và bao nhiêu trong số đó có install script. Mỗi cái là code mà giờ bạn phát hành, cập nhật và thấy xuất hiện trong diff SBOM của mình (bài 4.1).",
            "**Nó dùng giấy phép gì?** `MIT` hoặc `Apache-2.0` thường nằm trong allowlist; `SEE LICENSE IN ...`, một giấy phép bị thiếu hoặc một giấy phép source-available cần một người có quyền quyết định. Giấy phép có thể đổi ở một lần nâng cấp major, điều mà diff SBOM báo lại.",
        ]),
        callout("info", "Hỏi trợ lý những câu hỏi tốt hơn, rồi kiểm chứng câu trả lời",
            "Bạn có thể làm cho các đề xuất tốt hơn ngay từ gốc: yêu cầu ưu tiên thư viện chuẩn trước, một liên kết tới trang registry và repository của package, và lý do vì sao cần một dependency. Sau đó kiểm chứng câu trả lời bằng các lệnh ở trên. Lời khẳng định của trợ lý rằng một package \"phổ biến\" hay \"được bảo trì tốt\" là một khẳng định cần kiểm tra, không phải bằng chứng."),
        challenge("chal_quiz_ssc_431"),

        h2("4. Tự động hóa checklist"),
        p("Một checklist nằm trong đầu người review sẽ bị bỏ qua vào những ngày bận. Mỗi câu hỏi ở trên ứng với một phép kiểm tra của khóa học này; gộp lại chúng thành một job chạy trên mọi pull request đụng tới `package.json` hoặc lockfile:"),
        code("yaml", `
# .github/workflows/dependency-review.yml
name: dependency-review
on:
  pull_request:
    paths: ["package.json", "package-lock.json", ".npmrc"]
permissions:
  contents: read                                     # lesson 3.3: read-only token for PR jobs
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - name: Lockfile in sync, exact installs           # lesson 1.2
        run: npm ci --ignore-scripts
      - name: New packages, ranges, allowlist, minimum age   # lessons 1.2 and 1.3
        run: node scripts/deps/check-new-packages.mjs --base origin/\${{ github.base_ref }} --min-age-days 30
      - name: Names (deny list, typosquats, scope mapping)   # lessons 2.1, 2.2, 3.3
        run: node scripts/deps/check-names.mjs --deny scripts/deps/denylist.txt --npmrc .npmrc
      - name: Install scripts not on the allowlist           # lesson 2.3
        run: node scripts/deps/check-install-scripts.mjs --allow scripts/deps/scripts-allowlist.json
      - name: Secrets in the diff                            # lesson 3.1
        run: node scripts/secrets/scan-diff.mjs --base origin/\${{ github.base_ref }}
      - name: SBOM diff and license policy                   # lesson 4.1
        run: |
          npm sbom --sbom-format cyclonedx --omit dev > head.cdx.json
          node scripts/deps/sbom-diff.mjs base.cdx.json head.cdx.json --policy scripts/deps/policy.json   # base.cdx.json: SBOM of the target branch`, "dependency-review.yml"),
        bullets([
            "**Chạy nó với install script bị tắt và một token chỉ đọc.** Job này soi các package không đáng tin; nó không được thực thi chúng khi thông tin xác thực nằm trong tầm với.",
            "**Thất bại kèm một lý do mà con người hành động được.** \"fast-csv-parse-pro: first published 9 days ago, policy 30\" (publish lần đầu 9 ngày trước, chính sách là 30) dẫn tới một quyết định; \"kiểm tra dependency thất bại\" dẫn tới một lần thử lại.",
            "**Làm cho ngoại lệ tường minh và được review.** Các mục allowlist cho tên và install script nằm trong repository, có người phụ trách và lý do, và thay đổi trên chúng cần sự phê duyệt của một code owner. Một ngoại lệ mà ai cũng thêm được ngay trong cùng pull request thì không phải là một phép kiểm tra.",
            "**Giữ bản gốc để so sánh.** Các phép kiểm tra như \"new packages\" (package mới) và diff SBOM so sánh pull request với branch đích, nên một bản release có 1.800 package chỉ tạo ra một lần review cho năm package đã thay đổi.",
        ]),
        p("Cũng có các lựa chọn được host sẵn, ví dụ dependency review action của GitHub, thứ báo cáo dependency mới, lỗ hổng đã biết và giấy phép trên pull request. Chúng phủ một phần danh sách; tuổi, ánh xạ scope và install script thường vẫn cần các script nhỏ của riêng bạn. Hãy kiểm tra công cụ của bạn thực sự xác minh điều gì trước khi gỡ một phép kiểm tra của chính mình."),

        h2("5. Khi nào tự viết 20 dòng đó"),
        p("Dependency rẻ nhất để review là cái bạn không thêm vào. Với việc import điểm, định dạng được cố định bởi công cụ export của chính team: tách theo ký tự xuống dòng, tách theo dấu phẩy, kiểm tra header, kiểm tra ba trường là số nguyên, đếm số hàng. Chừng đó là khoảng 20 dòng cộng một bài kiểm thử cho mỗi quy tắc, và nó không thêm gì vào lockfile, SBOM hay allowlist install script."),
        h3("Tự viết khi"),
        bullets([
            "**Input là của bạn và được đặc tả đầy đủ,** như một bản export nội bộ không có dấu nháy, hoặc một file config do bạn định nghĩa.",
            "**Code ngắn và bạn kiểm thử được toàn bộ,** nhiều nhất vài chục dòng, mỗi quy tắc có bài kiểm thử riêng.",
            "**Thư viện chuẩn đã làm gần hết việc.** Node.js hiện đại thay được nhiều micro-package cũ: `crypto.randomUUID()` cho UUID, `structuredClone` cho deep copy, `util.parseArgs` cho flag dòng lệnh, `fetch` toàn cục, class `URL`, và `node:test` cho kiểm thử (hãy kiểm tra phiên bản Node.js bạn đang chạy).",
        ]),
        h3("Dùng một thư viện đã có chỗ đứng khi"),
        bullets([
            "**Định dạng có các ca biên khó hoặc đến từ người dùng:** CSV có dấu nháy, dấu nháy được escape và ký tự xuống dòng bên trong trường, ngày tháng và múi giờ, Unicode, sanitize HTML, phân tích URL vượt quá class `URL`.",
            "**Sai sót là lỗi bảo mật:** mật mã, hash mật khẩu, xử lý JWT và session, phân quyền. Đừng viết những thứ này từ đầu, và cũng đừng để một trợ lý viết chúng từ đầu.",
            "**Ưu tiên một thư viện đã có trong cây của bạn.** Một thư viện đã nằm trong lockfile, đã được review và có người phụ trách thì không thêm bên publish mới nào. Hãy kiểm tra `npm ls <name>` trước khi thêm một CSV parser thứ hai bên cạnh cái thứ nhất.",
        ]),
        callout("warning", "Tự viết cũng không miễn phí",
            "Code của chính bạn cần kiểm thử, một người phụ trách và các bản cập nhật khi định dạng thay đổi. Quyết định này là một sự đánh đổi: một hàm ngắn, có đặc tả, kiểm thử được so với một bên publish mới, một install script và một cây bắc cầu. Với bất cứ thứ gì lớn hơn hoặc rủi ro hơn thế, thư viện đã có chỗ đứng thắng, và checklist ở trên cho bạn biết cái cụ thể này có đáng để bạn tin không."),

        h2("6. Cách kiểm chứng quy trình"),
        bullets([
            "**Phát lại một đề xuất xấu đã biết.** Trên một branch test, thêm một tên package trả về 404, một scoped name mà `.npmrc` của bạn không ánh xạ và một package có postinstall script: mỗi cái phải thất bại ở phép kiểm tra của nó với một lý do rõ ràng.",
            "**Rà soát các ngoại lệ.** Liệt kê các mục allowlist cho tên và install script cùng người phụ trách và lý do của chúng; các mục thiếu một trong hai là ứng viên để gỡ bỏ.",
            "**Đo dấu chân.** Với mỗi dependency được thêm trong quý vừa qua, hãy đếm số package nó mang vào lockfile. Con số lớn cho tính năng nhỏ là nơi việc tự viết lẽ ra đã đáng công.",
            "**Đọc các đề xuất của trợ lý trong pull request của bạn.** Tìm trong các pull request đã merge những dependency được thêm cùng code do AI viết, và chạy checklist trên chúng sau khi sự đã rồi.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Review code mà bỏ qua lockfile.** Diff của code nguồn thì ngắn; rủi ro nằm trong lockfile bị thu gọn. Cách nhận ra: các lần phê duyệt trên những pull request có diff lockfile lớn hơn diff code, mà CI không có phép kiểm tra dependency nào.",
            "**Coi một scope hay cái tên quen thuộc là danh tính.** `@codedev/...` hay một cái tên gần giống một package phổ biến không chứng minh được gì về bên publish. Cách nhận ra: không có ánh xạ `.npmrc` cho các scope của bạn, không có phép kiểm tra typosquat.",
            "**Dùng lượt tải làm sự phê duyệt.** Số lượt tải dễ bị thổi phồng và không nói gì về phiên bản mới nhất. Cách nhận ra: \"nó có 50k lượt tải mỗi tuần\" là lý do duy nhất trong pull request.",
            "**Ngoại lệ được thêm ngay trong cùng pull request.** Một mục allowlist do chính tác giả của thay đổi thêm vào, không qua code owner, là tắt luôn phép kiểm tra. Cách nhận ra: các file allowlist không được CODEOWNERS bảo vệ.",
            "**Thêm một thư viện cho một bài toán do chính bạn làm chủ.** Cách nhận ra: một dependency mới có nhiệm vụ parse một định dạng mà chính code của bạn ghi ra.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một dependency do AI đề xuất là một đề xuất chưa được kiểm chứng: hãy kiểm tra nó có tồn tại không, ai publish nó, tuổi của nó, chủ của scope, các install script, dấu chân dependency bắc cầu và giấy phép của nó.",
            "Biến checklist thành một job CI dựng từ các phép kiểm tra của khóa học này (lockfile, allowlist và tuổi, tên và scope, install script, secret, diff SBOM), chạy với script bị tắt và một token chỉ đọc, kèm các ngoại lệ đã được review.",
            "Khi input là của bạn, logic ngắn và kiểm thử được, hãy viết 20 dòng đó; với các định dạng khó và bất cứ thứ gì trọng yếu về bảo mật, hãy dùng một thư viện đã có chỗ đứng, tốt nhất là cái bạn đã tin.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu npm: npm view, npm install --ignore-scripts và package-lock.json - docs.npmjs.com",
            "Tài liệu npm: provenance statements và npm audit signatures - docs.npmjs.com",
            "Đặc tả SLSA - slsa.dev",
            "Tài liệu GitHub: dependency review - docs.github.com",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy ba dependency được thêm gần nhất vào một dự án bạn đang làm và chạy bảy câu hỏi trên từng cái, bằng các lệnh ở mục 2. Ghi lại cái nào bạn vẫn sẽ thêm, cái nào bạn thay được bằng thư viện chuẩn hoặc một package đã có trong cây, và phép kiểm tra nào CI của bạn chưa có. Sau đó nhờ một trợ lý AI gợi ý một thư viện để giải một việc nhỏ trong dự án đó và review câu trả lời của nó theo cùng cách trước khi bạn cài bất cứ thứ gì."),
    ],
});
