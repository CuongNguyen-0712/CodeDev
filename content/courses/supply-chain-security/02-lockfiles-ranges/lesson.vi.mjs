// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Lockfile & khoảng phiên bản: những gì bạn thực sự cài đặt",
    description:
        "Một pull request thêm sanitize-html với khoảng >=2.11.0 mà không thay đổi lockfile; CI chạy npm install, resolve ra một phiên bản major mới ngay lúc build và làm hỏng phần hiển thị bình luận trên staging. Bạn sẽ học package-lock.json v3 ghi lại những gì (version, resolved, integrity cho từng đường dẫn cài đặt), vì sao dùng npm ci chứ không phải npm install, các khoảng ^, ~ và x-range hoạt động thế nào (kể cả 0.x), vì sao integrity chứng minh được ít hơn vẻ ngoài của nó, và dựng một phép kiểm tra trong CI so sánh package.json với lockfile.",

    scenario: {
        role: "Kỹ sư DevOps, nền tảng học CodeDev",
        problem:
            "Sau bản release 2026.10.3, bình luận bài học trên staging (https://app.codedev.test) hiển thị thành văn bản thuần với các thẻ HTML bị escape. Pull request thêm bước sanitize HTML cho bình luận đã đổi package.json với \"sanitize-html\": \">=2.11.0\" (đề xuất của một trợ lý AI) nhưng không commit package-lock.json. Lập trình viên đã thử với 2.13.1. Job CI chạy npm install, lệnh này không tìm thấy mục lock nào, resolve khoảng phiên bản theo registry và cài bản 3.0.0 mới toanh, có các giá trị mặc định đã thay đổi. Lockfile được ghi ra trong job bị vứt đi cùng runner, nên không ai có thể biết từ repository phiên bản nào đã được đưa lên.",
    },

    content: [
        h2("1. Sự cố: một khoảng phiên bản không ai đọc"),
        p("Diff của pull request trông vô hại. Một dòng trong `package.json`, và rất nhiều code dùng package mới:"),
        code("json", `
   "dependencies": {
     "marked": "^14.1.0",
+    "sanitize-html": ">=2.11.0",
     "next": "15.5.4",`, "package.json (pull request #2291)"),
        p("Có hai thứ sai, và không thứ nào nhìn thấy được trong một lần review code chỉ đọc các file `.ts`. Khoảng `>=2.11.0` không có cận trên: nó chấp nhận 2.13.1, 3.0.0 và 47.0.0. Và `package-lock.json` không có trong diff, nên phiên bản lập trình viên đã thử không được ghi lại ở đâu cả. Job CI làm đúng những gì nó được bảo:"),
        code("text", `
Run npm install
added 1 package, changed 3 packages, and audited 913 packages in 6s
found 0 vulnerabilities

Run npm run build
...
Run npm ls sanitize-html
codedev-web@2026.10.3
\`-- sanitize-html@3.0.0`, "CI log, build job (run 18907)"),
        p("Phiên bản 3.0.0 được publish hai ngày trước đó với các giá trị mặc định mới. Code trong pull request được viết cho 2.x, và staging hiển thị mọi bình luận thành văn bản bị escape. Không có gì thất bại: lần build đạt, các bài kiểm thử đạt (chúng mock sanitizer), và ghi chép duy nhất về 3.0.0 là một dòng trong log CI."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Chạy cùng lần build đó với `npm ci` thay cho `npm install` và nó dừng ngay ở dòng đầu tiên, đó chính là mục đích:"),
        code("text", `
$ npm ci
npm error code EUSAGE
npm error \`npm ci\` can only install packages when your package.json and package-lock.json
npm error or npm-shrinkwrap.json are in sync. Please update your lock file with \`npm install\`
npm error before continuing.
npm error
npm error Missing: sanitize-html@3.0.0 from lock file`, "terminal"),
        p("Giờ hãy xem một lockfile ghi lại gì cho một package *có* trong nó. Ở lockfile phiên bản 3 (npm 7 trở lên ghi v2 hoặc v3; v3 bỏ phần `dependencies` cũ), mọi thứ nằm trong một map `packages` có key là các đường dẫn cài đặt:"),
        code("json", `
{
  "name": "codedev-web",
  "lockfileVersion": 3,
  "packages": {
    "": { "name": "codedev-web", "dependencies": { "marked": "^14.1.0", "next": "15.5.4" } },
    "node_modules/marked": {
      "version": "14.1.2",
      "resolved": "https://registry.npmjs.org/marked/-/marked-14.1.2.tgz",
      "integrity": "sha512-FAKEFAKEFAKE...base64-of-the-tarball-hash...==",
      "license": "MIT"
    },
    "node_modules/express/node_modules/qs": {
      "version": "6.13.0",
      "resolved": "https://registry.npmjs.org/qs/-/qs-6.13.0.tgz",
      "integrity": "sha512-FAKEFAKEFAKE...==",
      "dev": true
    },
    "node_modules/@codedev/ui": { "resolved": "packages/ui", "link": true }
  }
}`, "package-lock.json (shortened)"),
        bullets([
            "**`\"\"`** là chính dự án, với các khoảng phiên bản được copy từ `package.json`.",
            "**`node_modules/<name>`** là một package được cài ở cấp cao nhất; đây là bản mà code của bạn import. Một key như `node_modules/express/node_modules/qs` là bản thứ hai lồng dưới `express`, vì express cần một phiên bản `qs` khác với bản ở cấp cao nhất.",
            "**`version`** là phiên bản chính xác sẽ được cài. **`resolved`** là nơi tarball được tải về. **`integrity`** là một hash Subresource Integrity (`sha512-` cộng base64) của tarball đó; npm từ chối một lần tải có hash khác.",
            "**`dev: true`** đánh dấu các package chỉ devDependencies mới cần; **`link: true`** đánh dấu một workspace symlink (một thư mục trong monorepo của chính bạn), không có tarball và không có integrity.",
        ]),

        h2("3. Ý tưởng cốt lõi: khoảng phiên bản là chính sách, lockfile là quyết định"),
        p("`package.json` nói những phiên bản nào bạn *sẵn lòng* chấp nhận. `package-lock.json` nói phiên bản nào bạn *đã chấp nhận*, cho mọi package trong cây, kể cả các package bắc cầu. An toàn chuỗi cung ứng cần cả hai: một khoảng phiên bản hợp lý, để lần cập nhật kế tiếp là một bước nhỏ, và một lockfile chỉ thay đổi trong một pull request đã được review, để không lần build nào cài thứ chưa ai thấy."),
        h3("npm ci so với npm install"),
        bullets([
            "**`npm ci`** cài đúng những gì lockfile nói, xóa `node_modules` trước, không bao giờ ghi lockfile, và thất bại khi `package.json` và lockfile không khớp nhau. Hãy dùng nó trong CI, trong Dockerfile và trong các script deploy.",
            "**`npm install`** giữ một phiên bản đã lock nếu nó còn thỏa khoảng phiên bản, nhưng resolve bất cứ thứ gì thiếu hoặc nằm ngoài khoảng theo registry rồi ghi kết quả lại vào lockfile. Hãy dùng nó trên máy của bạn khi bạn chủ ý thay đổi dependency, rồi commit lockfile trong cùng pull request.",
        ]),
        h3("Khoảng phiên bản trong semver của npm, phần bạn sẽ gặp nhiều nhất"),
        code("text", `
1.2.3           exactly 1.2.3
^1.2.3          >=1.2.3 <2.0.0   (minor and patch updates)
^0.2.3          >=0.2.3 <0.3.0   (below 1.0.0 the caret is stricter: the first non-zero part is fixed)
^0.0.3          >=0.0.3 <0.0.4
~1.2.3          >=1.2.3 <1.3.0   (patch updates)
1.2.x  1.2.*  1.2   >=1.2.0 <1.3.0
1.x    1.*    1     >=1.0.0 <2.0.0
>=1.2.0 <1.5.0  an explicit pair
*  x  ""        any version
>=2.11.0        any version from 2.11.0 up - no upper bound
latest          not a range at all: a dist-tag, whatever the maintainer tagged last`, "npm semver ranges"),
        p("Có hai chi tiết quan trọng với một công cụ kiểm tra. Một phiên bản có tag prerelease như `2.0.0-rc.1` mặc định **không** thỏa `^2.0.0` hay `>=1.0.0`: npm chỉ so khớp prerelease với một khoảng có nêu một prerelease của cùng `major.minor.patch`. Và nhiều spec trong `package.json` hoàn toàn không phải khoảng phiên bản: `latest` và các dist-tag khác, `github:owner/repo#main`, `git+ssh://...`, một URL tarball, các alias `npm:other@1.0.0`. Nội dung của chúng do người kiểm soát tag, branch hoặc URL quyết định, không phải do lần review của bạn."),
        callout("info", "Khi nào ghim chính xác và khoảng rộng là ổn",
            "Ứng dụng (web app của CodeDev, API, một CLI bạn deploy) nên commit lockfile và giữ các khoảng caret hoặc tilde. Thư viện bạn publish lên npm không mang lockfile của nó tới người dùng, nên các khoảng phiên bản của nó phải đủ rộng, nếu không mọi bên dùng sẽ có các bản trùng lặp. Một khoảng không có cận trên gần như không bao giờ đúng trong cả hai trường hợp: nó hứa tương thích với những phiên bản chưa tồn tại."),
        h3("Integrity chứng minh được ít hơn vẻ ngoài của nó"),
        p("`integrity` bảo đảm tarball bạn tải về chính là tarball mà lockfile mô tả. Nó không bảo đảm lockfile mô tả đúng tarball. Một pull request đổi `resolved` sang một host khác *và* cập nhật `integrity` cho khớp sẽ qua `npm ci` mà không có cảnh báo nào. Diff của lockfile thì dài, GitHub mặc định thu gọn chúng, và người review bỏ qua chúng; đó chính là lý do nên để máy đọc chúng. Từ npm 9, npm chỉ thay host `registry.npmjs.org` trong `resolved` bằng registry bạn đã cấu hình (thiết lập `replace-registry-host`); mọi host khác trong lockfile được dùng đúng như đã ghi."),

        h3("Vì sao thay đổi do AI viết làm chuyện này tệ hơn"),
        p("Trợ lý lập trình viết các chỉnh sửa `package.json` dựa trên các mẫu trong dữ liệu huấn luyện, không dựa trên registry của bạn. Trong chính các pull request của CodeDev, ba thói quen sau lặp đi lặp lại: các khoảng như `>=2.11.0` hoặc `latest` (\"để nó luôn lấy bản mới nhất\"), các số phiên bản trông hợp lý nhưng chưa từng được publish, và một thay đổi manifest không kèm thay đổi lockfile tương ứng, vì trợ lý sửa một file thay vì chạy `npm install`. Không thứ nào trong số này nhìn thấy được khi review code ứng dụng. Cả ba đều nhìn thấy được với một script đọc cả hai file:"),
        code("text", `
missing sanitize-html: >=2.11.0
wide-range sanitize-html: >=2.11.0 (no upper bound)
2 finding(s)`, "lockfile check on pull request #2291"),
        p("Cách sửa cố tình nhàm chán: chạy `npm install <name>@<range>` trên máy, đọc diff lockfile nó tạo ra (một dòng kéo theo bao nhiêu package?), và commit cả hai file cùng nhau."),

        challenge("chal_quiz_ssc_121"),

        h2("4. Ví dụ chi tiết: phép kiểm tra trong CI"),
        p("Bản sửa cho sự cố có hai phần. Thứ nhất, lần build chỉ cài từ lockfile:"),
        code("yaml", `
# .github/workflows/ci.yml (build job)
- uses: actions/setup-node@v4
  with:
    node-version: 24
- run: node scripts/check-lockfile.mjs      # fails the job on any finding
- run: npm ci --ignore-scripts
- run: npm run build`, "ci.yml"),
        p("Thứ hai, một script nhỏ đọc `package.json` và `package-lock.json` trước `npm ci` và báo cáo những gì người review sẽ bỏ sót. Phần cốt lõi của nó là biến một khoảng phiên bản thành hai cận rồi so sánh các tuple phiên bản:"),
        code("typescript", `
type V = [number, number, number];
type Range = { lower: V | null; upper: V | null; upperInclusive: boolean } | null;

const parse = (v: string): V | null => {
    const m = /^(\\d+)\\.(\\d+)\\.(\\d+)$/.exec(v);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
const cmp = (a: V, b: V) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

// only tilde shown here; the challenge needs the whole subset
function tilde(spec: string): Range {
    const v = parse(spec.slice(1));
    return v ? { lower: v, upper: [v[0], v[1] + 1, 0], upperInclusive: false } : null;
}

const r = tilde("~5.8.0");
console.log(r && cmp(parse("5.8.3")!, r.upper!) < 0);   // true:  5.8.3 is inside
console.log(r && cmp(parse("5.9.0")!, r.upper!) < 0);   // false: 5.9.0 is outside`, "range.ts"),
        p("Phép kiểm tra đầy đủ báo cáo năm loại phát hiện, được sắp xếp để hai lần chạy trên cùng các file in ra cùng một kết quả:"),
        numbered([
            "**missing:** một dependency trong `package.json` không có mục `node_modules/<name>` trong lockfile (chính là sự cố).",
            "**wide-range:** một spec không có cận trên, hoặc một spec mà công cụ kiểm tra không đọc được thành khoảng phiên bản (dist-tag, spec git và URL).",
            "**mismatch:** phiên bản đã lock không thỏa khoảng phiên bản - hai file đã sai lệch với nhau.",
            "**registry:** một package đã cài có URL `resolved` không bắt đầu bằng một registry được phép (http thay vì https, một host nhái, một URL git).",
            "**integrity:** một package đã cài không có hash integrity.",
        ]),
        challenge("chal_coding_ssc_122"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**`npm ci` thất bại khi có sai lệch.** Xóa một dòng khỏi lockfile trong một branch tạm rồi chạy `npm ci`: nó phải dừng với lỗi \"in sync\". Nếu lần build của bạn vẫn đạt, nó không dùng lockfile.",
            "**Cái gì được cài, và vì sao:** `npm ls <name> --all` hiện phiên bản và đường dẫn; so nó với mục lock.",
            "**Các host registry trong lockfile:** `grep -o '\"resolved\": \"[^\"]*' package-lock.json | cut -d/ -f3 | sort | uniq -c` liệt kê mọi host; bất cứ thứ gì ngoài các registry của bạn là một phát hiện.",
            "**Thay đổi lockfile trong một pull request:** `git diff --stat main -- package-lock.json` làm hiện ra một thay đổi 2.000 dòng bị ẩn; các công cụ như lockfile-lint tự động hóa việc kiểm tra host và scheme.",
            "**Công cụ kiểm tra của bạn:** đưa cho nó một lockfile được gài sẵn từng loại vấn đề, như các ca kiểm thử ẩn của thử thách làm, và giữ các fixture đó trong repository.",
        ]),

        h2("6. Lỗi thường gặp, và cách nhận ra"),
        bullets([
            "**`npm install` trong CI.** Nó lặng lẽ sửa sai lệch thay vì thất bại vì sai lệch. Cách nhận ra: grep các workflow và Dockerfile tìm `npm install` và `npm i `.",
            "**Lockfile không được commit, hoặc nằm trong `.gitignore`.** Mọi lần build đều resolve lại từ đầu. Cách nhận ra: `git ls-files package-lock.json` không in ra gì.",
            "**Coi `^0.x` như `^1.x`.** `^0.4.1` dừng trước `0.5.0`, không phải trước `1.0.0`. Một công cụ kiểm tra hiểu sai chỗ này sẽ báo một mismatch là ổn. Cách nhận ra: một bài kiểm thử với `^0.4.1` và bản đã lock `0.5.0`.",
            "**Kiểm tra registry bằng `includes` hoặc bằng một host không có dấu gạch chéo ở cuối.** `https://mirror.example/https://registry.npmjs.org/pkg.tgz` chứa URL của registry, và `https://registry.npmjs.org.mirror.example/` bắt đầu bằng tên host. Cách nhận ra: so sánh bằng `startsWith` với prefix đầy đủ, gồm cả dấu gạch chéo.",
            "**Chỉ đọc dependency trực tiếp.** Các mục lồng nhau (`node_modules/a/node_modules/b`) cũng được tải về. Cách nhận ra: công cụ kiểm tra của bạn không bao giờ nhìn các key có hai đoạn `node_modules/`.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Khoảng phiên bản trong `package.json` là chính sách; lockfile, với phiên bản chính xác, URL `resolved` và hash integrity cho mọi đường dẫn cài đặt, là quyết định - và `npm ci` là cách cài duy nhất tôn trọng nó.",
            "Khoảng không có cận trên, dist-tag, spec git và URL trao quyết định cho người khác; `^` chặt hơn ở dưới 1.0.0, và prerelease không khớp các khoảng thông thường.",
            "Integrity chứng minh rằng thứ tải về khớp với lockfile, không chứng minh rằng lockfile đúng: hãy tự động kiểm tra host, mục bị thiếu và sai lệch trước `npm ci`.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu npm: package-lock.json (lockfileVersion, packages, resolved, integrity) - docs.npmjs.com/cli/v10/configuring-npm/package-lock-json",
            "Tài liệu npm: npm ci, và cấu hình replace-registry-host",
            "node-semver README (bản cài đặt semver của npm): ranges, caret and tilde, prerelease tags",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy công cụ kiểm tra của bạn trên package-lock.json của một dự án thật. Sau đó mở rộng nó: gắn cờ các giá trị integrity chỉ chứa một hash sha1- (lockfile cũ), và gắn cờ một spec trong package.json có mục lock được đánh dấu dev: true trong khi package lại nằm dưới dependencies."),
    ],
});
