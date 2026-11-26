// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Typosquatting & slopsquatting: những cái tên chỉ cách một lần sửa",
    description:
        "Sau sự cố @codedev-ui, một đợt rà soát một tháng phê duyệt đã tìm thấy crossenv và reqeust trong lockfile của CodeDev, cả hai được phê duyệt bởi những người đọc chúng thành cross-env và request. Bạn sẽ học typosquat và slopsquat được dựng ra thế nào, vì sao phép so sánh chuỗi thuần và Levenshtein thuần bỏ sót chúng, cách chuẩn hóa tên theo cách một người đọc vội nhìn thấy, vì sao tên ngắn cần ngưỡng chặt hơn, và phép kiểm tra khoảng cách hết tác dụng ở đâu. Sau đó bạn dựng bộ phát hiện.",

    scenario: {
        role: "Kỹ sư DevOps, nền tảng học CodeDev",
        problem:
            "Sau sự cố với @codedev-ui/form-utils (bài 2.1), trưởng nhóm bảo mật yêu cầu kiểm tra lại mọi dependency được phê duyệt trong tháng vừa qua. Hai lần phê duyệt nổi bật trong nhật ký allowlist của web app CodeDev: crossenv, được phê duyệt với ghi chú \"cross-env, standard\" (cross-env, gói chuẩn), và reqeust, được phê duyệt với ghi chú \"request, used in the seed script\" (request, dùng trong script seed). Cả hai đều được thêm bởi các PR có AI hỗ trợ, cả hai đều qua review, và không cái nào là package mà người review tưởng.",
    },

    content: [
        h2("1. Sự cố: những cái tên đọc lên thấy quen"),
        p("Bài 1.3 đã thêm một allowlist: một dependency mới không thể được cài cho tới khi có người phê duyệt. Điều đó chỉ hiệu quả nếu người phê duyệt phân biệt được mình đang nhìn cái gì. Đây là nhật ký phê duyệt của tháng 10:"),
        code("text", `
date        action    package            by           note
2026-10-02  approve   crossenv@7.0.3     reviewer-a   "cross-env, standard"
2026-10-05  approve   react-dom@19.1.1   reviewer-b
2026-10-07  approve   reqeust@2.88.2     reviewer-b   "request, used in the seed script"
2026-10-09  approve   zod@4.1.5          reviewer-a`, "allowlist approvals, CodeDev web app"),
        p("Cả hai người review đều viết tên của một package khác trong ghi chú của mình. Họ không đọc nhầm vì cẩu thả: con người đọc từ theo hình dạng của nó, và `crossenv` cùng `reqeust` có hình dạng của `cross-env` và `request`. Registry thì ngược lại, so sánh chuỗi chính xác. Với registry, `crossenv` là một package riêng, thuộc về người đã đăng ký nó."),
        code("bash", `
$ npm view crossenv time.created maintainers dist-tags.latest
time.created = '2026-09-18T22:04:51.118Z'
maintainers = [ 'build-tools-x <...>' ]
dist-tags.latest = '7.0.3'
$ npm view cross-env time.created
time.created = '...'           # years of history, millions of weekly downloads`, "terminal, during the review"),
        p("Cái tên `crossenv` có một lịch sử: năm 2017 một package mang tên đó là một trong số các typosquat bị gỡ khỏi npm sau khi bị phát hiện gửi biến môi trường của mọi máy đã cài nó về cho tác giả. Kẻ tấn công dùng lại những cái tên từng hiệu quả."),

        h2("2. Bốn cách để trông giống một package phổ biến"),
        bullets([
            "**Typosquatting:** cái tên mà con người gõ sai. Một cặp bị hoán đổi (`reqeust`, `chlak`), một chữ cái bị thiếu hoặc bị lặp (`dompurfy`, `expresss`), một dấu phân cách bị bỏ (`crossenv`).",
            "**Mẹo ký tự:** `1` thay cho `l`, `0` thay cho `o` (`l0dash`), `_` hoặc `.` thay cho `-` (`cross_env`, `date.fns`), một suffix hoặc prefix quen thuộc (`chalk-js`, `js-chalk`), hoặc một cái tên phổ biến bên trong một scope chưa ai review (`@evil/chalk`).",
            "**Slopsquatting:** cái tên mà một trợ lý AI bịa ra. Các trợ lý lặp lại cùng những cái tên hợp lý đó với rất nhiều người dùng, nên một cái tên hôm nay trả về 404 là thứ đáng để kẻ tấn công đăng ký. Một số nằm gần một package thật (`reqeust` trong code được sinh ra), nhiều cái thì không (`@codedev-ui/form-utils`, `express-session-redis-store`).",
            "**Combosquatting:** một cái tên phổ biến cộng một từ dễ tin: `lodash-utils`, `react-dom-helpers`. Gần về nghĩa, xa về khoảng cách chỉnh sửa.",
        ]),
        p("Một phép kiểm tra khoảng cách bắt tốt hai họ đầu và một phần của họ thứ ba. Nó không bắt được combosquat hay những cái tên bịa không nằm gần thứ gì: với chúng, bạn dựa vào allowlist và tuổi của package (bài 1.3) cùng các phép kiểm tra scope và sự tồn tại của bài 2.1. Mỗi lớp bắt thứ mà các lớp khác bỏ sót."),

        h2("3. Ý tưởng cốt lõi: so sánh thứ người đọc nhìn thấy"),
        h3("Khoảng cách chỉnh sửa, và vì sao phép hoán đổi quan trọng"),
        p("Khoảng cách chỉnh sửa của hai cái tên là số lần sửa một ký tự nhỏ nhất để biến tên này thành tên kia. Khoảng cách **Levenshtein** thuần cho phép ba phép sửa: chèn, xóa, thay thế. Khi đó hoán đổi hai chữ cái cạnh nhau tốn 2 (hai phép thay thế), nên `reqeust` cách `request` 2, xa đúng bằng một cặp chữ cái hoàn toàn khác. **Damerau-Levenshtein** thêm phép hoán đổi hai ký tự liền kề như một lần sửa, khớp với cách con người gõ nhầm. Dạng hạn chế phổ biến của nó, khoảng cách **optimal string alignment**, thêm một trường hợp vào bảng thông thường: khi hai ký tự cuối của mỗi prefix là cùng một cặp theo thứ tự ngược nhau, bạn có thể tới ô đó từ vị trí lùi hai hàng và hai cột, với chi phí 1."),
        code("text", `
       ""  r  e  q  u  e  s  t
""      0  1  2  3  4  5  6  7
r       1  0  1  2  3  4  5  6
e       2  1  0  1  2  3  4  5
q       3  2  1  0  1  2  3  4
e       4  3  2  1  1  1  2  3
u       5  4  3  2  1  2  2  3      <- row u, column e (the second e): 2
s       6  5  4  3  2  2  2  3
t       7  6  5  4  3  3  3  2      <- bottom-right cell: Levenshtein = 2`, "Levenshtein table for \"reqeust\" (rows) and \"request\" (columns)"),
        p("Mỗi ô là khoảng cách giữa một prefix của `reqeust` và một prefix của `request`. Hãy nhìn hàng `u`, cột `e` (chữ `e` thứ hai): các prefix là `reqeu` và `reque`, kết thúc bằng cùng một cặp theo thứ tự ngược nhau (`eu` và `ue`). Levenshtein chỉ tới được đó bằng hai lần sửa, nên ô ghi 2. Trường hợp hoán đổi tới nó từ hàng `q`, cột `q`, lùi hai hàng và hai cột, nơi giá trị là 0, với chi phí 1. Phần còn lại của hai cái tên khớp nhau, nên số 1 đó được mang xuống ô dưới cùng bên phải: khoảng cách Damerau-Levenshtein là 1."),
        h3("Chuẩn hóa trước khi đo"),
        p("Trước khi đo, hãy viết lại cả hai cái tên về dạng mà một người đọc vội cảm nhận: chữ thường, bỏ scope, `_` và `.` đổi thành `-`, `1` đọc thành `l` và `0` thành `o`, và bỏ prefix `js-` hoặc suffix `-js`. Sau đó, `Cha1k.js`, `js-chalk`, `chalk_js` và `@evil/chalk` đều thành `chalk`, khoảng cách 0."),
        p("Khoảng cách 0 sau khi chuẩn hóa không phải là khớp. Đó là cảnh báo mạnh nhất bộ phát hiện đưa ra được: ai đó đã dựng cái tên ấy để trông giống `chalk`. Chỉ cái tên **thô**, từng ký tự một, mới quyết định một ứng viên có *là* một package phổ biến hay không."),
        h3("Ngưỡng phụ thuộc vào độ dài"),
        p("Các tên ngắn sống sát nhau. `qs`, `ms`, `pg` và `ws` đều phổ biến, chính đáng, và cách nhau một lần sửa. Với ngưỡng 1 trên các tên hai chữ cái, cái nào cũng sẽ gắn cờ những cái còn lại, người review sẽ học cách lờ cảnh báo đi, và bạn quay về chuyện phê duyệt theo hình dạng. Tên dài hơn thì có chỗ: cách `typescript` hai lần sửa vẫn rõ ràng là viết sai nó. Một điểm khởi đầu bảo vệ được, dùng trong thử thách:"),
        code("text", `
normalized length   flag when distance <=
1-3                 0   (only character tricks: z0d, Zod)
4-7                 1   (chlak, expres, uuidd)
8 and more          2   (typescirpt, i18nexxt, crossenv)`, "thresholds"),
        callout("info", "Khi nào không nên chặn",
            "Một phán quyết lookalike là lý do để con người nhìn vào, kèm bằng chứng, không phải một lần từ chối tự động. preact cách react một lần sửa và là một dự án thật, phổ biến. Hãy đưa cả những cái tên team bạn đã review và đang dùng vào danh sách phổ biến: khi đó một tên khớp chính xác sẽ qua, và bộ phát hiện im lặng với các package bạn đã biết. Hãy đo lượng nhiễu trước khi biến phép kiểm tra thành một cổng chặn: chạy nó trên lockfile hôm nay và giải thích mọi lookalike nó báo cáo."),

        challenge("chal_quiz_ssc_221"),

        h2("4. Ví dụ chi tiết: đọc báo cáo của bộ phát hiện"),
        p("Chạy trên các lần phê duyệt của tháng 10 cộng hai ứng viên từ một PR đang mở, đối chiếu với một danh sách phổ biến gồm vài trăm cái tên (các package đứng đầu theo lượt tải hằng tuần, cộng mọi package CodeDev đã phụ thuộc vào), bộ phát hiện in một dòng cho mỗi tên, rủi ro nhất trước:"),
        code("text", `
verdict     name                  nearest        distance
lookalike   @codedev-tools/axios  axios          0     scope removed: a popular name in an unreviewed scope
lookalike   crossenv              cross-env      1     a dropped separator, length 8: threshold 2
lookalike   reqeust               request        1     one swap; plain Levenshtein says 2 and misses it
clear       zod-schema-kit        ...            7+    far from every popular name: no opinion
exact       react-dom             react-dom      0`, "detector output, PR #1207 and the October approvals"),
        p("Hãy đọc kỹ dòng `clear`. Nó không nói package an toàn; nó nói cái tên không nằm gần một tên phổ biến nào. `zod-schema-kit` có thể là một combosquat hoặc một cái tên bịa, và các phép kiểm tra allowlist và tuổi vẫn áp dụng cho nó. Bộ phát hiện trả lời tốt một câu hỏi: cái tên này có bắt chước một cái tên chúng ta biết không?"),
        p("Nó chạy ở đâu: trên mọi cái tên trong lockfile là mới so với branch main, không chỉ trên các dependency trực tiếp trong `package.json`. Một typosquat có thể đi vào như dependency của một dependency, và lockfile là nơi bạn thấy cả cây."),
        code("yaml", `
# .github/workflows/deps.yml (excerpt)
- name: New package names
  run: |
    git show origin/main:package-lock.json > /tmp/base-lock.json
    node scripts/new-names.mjs /tmp/base-lock.json package-lock.json > /tmp/new-names.json
- name: Typosquat check
  run: node scripts/typosquat.mjs --popular config/popular-packages.json /tmp/new-names.json`, "CI: check only the names this PR adds"),

        h2("5. Thử thách: dựng bộ phát hiện"),
        p("Viết `detectTyposquats(popular, candidates)`: validate từng tên, nhận ra các tên khớp chính xác, chuẩn hóa, tính khoảng cách Damerau-Levenshtein dạng hạn chế tới mọi tên phổ biến, chọn cái gần nhất, áp ngưỡng theo độ dài, và sắp xếp báo cáo. Phần mô tả đưa ra mọi quy tắc, kể cả cách phân định khi bằng nhau. Hãy kiểm thử riêng ba hàm helper trên những cái tên bạn kiểm tra bằng tay được trước khi chạy các bài kiểm thử."),
        challenge("chal_coding_ssc_222"),

        h2("6. Cách kiểm chứng một bộ phát hiện"),
        bullets([
            "**Một bảng các tên tấn công đã biết** làm bài kiểm thử: `crossenv`, `reqeust`, `chlak`, `cross_env`, `cha1k`, `@evil/chalk`, mỗi cái kèm tên phổ biến mà nó phải trỏ tới. Thêm mọi lần bắt được thật vào bảng, để bộ phát hiện không bao giờ quên cái nào.",
            "**Một bảng các tên phải giữ im lặng:** mọi tên phổ biến chính xác, và các hàng xóm ngắn như `ws` cạnh `qs`. Một bộ phát hiện hay báo động giả còn tệ hơn không có, vì mọi người thôi đọc nó.",
            "**Tỷ lệ dương tính giả trên chính lockfile của bạn.** Chạy nó trên toàn bộ cây dependency hôm nay: mọi lookalike phải được giải thích (một fork thật, một package đổi tên) hoặc được thêm vào danh sách phổ biến sau khi review.",
            "**Một bản build chỉ có Levenshtein phải làm các bài kiểm thử của bạn thất bại.** Nếu các bài kiểm thử vẫn đạt khi bỏ trường hợp hoán đổi, chúng không kiểm thử phép hoán đổi.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chỉ so sánh chuỗi thô.** `cross_env` và `@evil/chalk` cách đích của chúng nhiều lần sửa cho tới khi bạn chuẩn hóa. Cách nhận ra: các bài kiểm thử không có mẹo về dấu phân cách, chữ số, suffix hay scope.",
            "**Coi một tên khớp sau chuẩn hóa là chính xác.** Điều đó biến lần bắt tốt nhất thành một lần phê duyệt. Cách nhận ra: một phép kiểm tra exact có gọi normalize.",
            "**Một ngưỡng cho mọi độ dài.** Quá thấp thì bỏ sót lỗi gõ nhầm ở tên dài, quá cao thì gắn cờ mọi tên ngắn. Cách nhận ra: `ws` bị báo là lookalike của `qs`, hoặc `typescirpt` được báo là clear.",
            "**Chỉ kiểm tra dependency trực tiếp.** Lockfile có cả cây. Cách nhận ra: công cụ kiểm tra đọc `package.json` và không bao giờ đọc lockfile.",
            "**Hiểu clear là an toàn.** Combosquat và tên bịa nằm xa mọi thứ. Cách nhận ra: một pipeline mà bộ phát hiện là phép kiểm tra duy nhất cho tên mới.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Typosquat và nhiều slopsquat được dựng để đọc giống một cái tên phổ biến: hoán đổi, thiếu chữ cái, dấu phân cách, đổi chữ số, suffix và scope lạ. Người review đọc theo hình dạng, nên phép kiểm tra này phải được tự động hóa.",
            "Chuẩn hóa tên theo cách người đọc nhìn thấy, rồi dùng Damerau-Levenshtein để một phép hoán đổi được tính là một lần sửa. Exact nghĩa là tên thô khớp; khoảng cách 0 sau khi chuẩn hóa là cảnh báo mạnh nhất.",
            "Dùng ngưỡng theo độ dài (tên ngắn chỉ khớp sau khi chuẩn hóa), giữ các tên bạn đã review trong danh sách phổ biến, và nhớ rằng clear chỉ có nghĩa là \"không gần một cái tên đã biết\": allowlist, tuổi và các phép kiểm tra scope lo phần còn lại.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "npm Docs: quy tắc đặt tên package (package.json \"name\") - docs.npmjs.com/cli/v10/configuring-npm/package-json",
            "npm Docs: package-lock.json - docs.npmjs.com/cli/v10/configuring-npm/package-lock-json",
            "Damerau, F. J. (1964), A technique for computer detection and correction of spelling errors, Communications of the ACM 7(3)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Xuất tên của mọi package trong lockfile của dự án bạn và chạy một bộ phát hiện như trong thử thách, đối chiếu với một danh sách tên phổ biến cộng các dependency của chính bạn. Với mỗi lookalike, viết một dòng: một vấn đề thật, một fork chính đáng, hay nhiễu. Sau đó chọn các ngưỡng giữ lượng nhiễu dưới vài dòng, và ghi lại lý do, để người kế tiếp thay đổi chúng biết mình đang đánh đổi điều gì."),
    ],
});
