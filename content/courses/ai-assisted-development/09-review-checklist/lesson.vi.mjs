// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Checklist review tự động: có thêm kiểm thử, không có dependency lạ, không có TODO",
    description:
        "Buổi retro về review tháng 10 cho thấy người review ở CodeDev viết đi viết lại cùng những bình luận máy móc - thêm bài kiểm thử, xóa console.log, sao package này lại ở đây, file này không thuộc nhiệm vụ - trong khi lỗi SQL injection ở PR #612 suýt lọt qua. Bạn sẽ học những câu hỏi review nào một bot trả lời được một cách đáng tin cậy, những câu nào nó không trả lời được, cách thiết kế năm phép kiểm tra im lặng khi không có gì sai, và cách dựng checklist từ các file của PR và package.json để output của nó lần nào cũng như nhau.",

    scenario: {
        role: "Lập trình viên backend cải thiện quy trình review, nền tảng học CodeDev",
        problem:
            "Sau PR #612 (tìm kiếm bị injection) và PR #655 (lỗi thanh toán bị nuốt), nhóm tổ chức một buổi retro về review. Trong tháng 10, 41 pull request đã được merge vào repository API, 29 trong số đó phần lớn do trợ lý AI viết. Hơn một nửa số bình luận review là máy móc, và hai PR gây thiệt hại thật mỗi cái chỉ được review chưa tới mười phút. Nhóm muốn một bot trả lời các câu hỏi máy móc trước khi con người mở PR, để con người dành mười phút đó cho những gì chỉ con người mới kiểm tra được.",
    },

    content: [
        h2("1. Sự cố: người review bận rộn với những câu hỏi sai"),
        p("Buổi retro bắt đầu từ dữ liệu, không phải ý kiến. Một người đã xuất mọi bình luận review trên 41 PR được merge trong tháng 10 và gắn nhãn cho chúng:"),
        code("text", `
review comments, API repository, October 2026 (41 merged PRs, 29 AI-assisted)

tag                               comments   PRs   example
source changed, no test changed         17     9   "please add a test for the new branch"
debug output / TODO left in             23    14   "remove console.log(req.body)"
dependency nobody asked for              6     3   "why lodash? we have this in utils"
file outside the task                    8     5   "this PR also changes the CI workflow?"
PR too large to review                   4     4   "can you split this? 1,900 lines"
behaviour / design / security           19    11   "this builds SQL from q", "catch returns null"
---------------------------------------------------------------------
median time to approve: 34 min; PR #612: 7 min; PR #655: 9 min`, "Retro notes"),
        p("Năm trong sáu nhãn là những câu hỏi có câu trả lời máy móc: có file kiểm thử nào thay đổi không, `console.log(` có nằm trong một dòng được thêm không, package này có mới không, đường dẫn này có thuộc nhiệm vụ không, bao nhiêu dòng đã thay đổi. Một người review dồn sự chú ý vào những thứ đó sẽ còn ít hơn cho hàng cuối - hàng duy nhất tìm ra bug thật, và là thứ code do AI tạo cần nhất. Trợ lý AI còn làm các vấn đề máy móc xuất hiện thường xuyên hơn: chúng thêm vội một `console.log` khi debug, với tay tới một package chúng nhớ từ dữ liệu huấn luyện (đôi khi là package không tồn tại), \"dọn dẹp\" các file gần nhiệm vụ, và tạo ra một PR 300 dòng trong vài phút."),
        p("Quyết định: một bot đăng checklist lên mọi PR trước khi con người mở nó. Bài học này nói về việc thiết kế checklist đó cho tốt, vì một checklist ồn ào còn tệ hơn không có - mọi người học cách phớt lờ nó chỉ trong một tuần."),

        h2("2. Những gì bot kiểm tra được, và những gì không"),
        p("Một phép kiểm tra thuộc về checklist khi nó **rẻ** (vài giây, không cần mạng ngoài chính PR), **tất định** (cùng một PR luôn cho cùng câu trả lời), **khách quan** (hai kỹ sư sẽ đồng ý về câu trả lời) và **hiếm khi sai** (ít báo động giả). Mỗi nhãn trong năm nhãn trên đều đạt. Nhãn thứ sáu thì không, và không bao nhiêu quy tắc làm được điều đó:"),
        bullets([
            "Bot thấy được **rằng** một file kiểm thử đã thay đổi. Nó không thấy được bài kiểm thử có thất bại hay không nếu hành vi sai - bài kiểm thử của PR #612 qua với mọi hàm trả về một mảng.",
            "Bot thấy được **rằng** một package là mới và chưa được thẩm định. Nó không đánh giá được code có cần package nào không, hay package đó có đáng tin không - việc đó cần một lần kiểm tra registry và một con người (bài 4.1).",
            "Bot thấy được **rằng** một file nằm ngoài các đường dẫn được phép. Nó không biết được một thay đổi bên trong chúng có làm đúng điều yêu cầu đòi hỏi hay không.",
        ]),
        p("Vì vậy checklist không approve gì cả. Nó biến năm câu hỏi thành dấu đỏ và dấu xanh, và một dấu đỏ là một câu hỏi dành cho tác giả: \"không có bài kiểm thử nào thay đổi - đó có phải là cố ý?\" Một số câu trả lời là \"có\" hợp lệ (một thay đổi chỉ sửa comment, một lần đổi tên). Đó là lý do phần lớn các nhóm chỉ cho một số phép kiểm tra là chặn merge."),
        h3("Chặn hay cảnh báo"),
        p("Hãy quyết định cho từng phép kiểm tra, dựa trên mức độ thường xuyên một dấu đỏ là vấn đề thật. Một dependency mới chưa được thẩm định gần như luôn đáng để dừng lại: chặn. Một thay đổi source không kèm thay đổi kiểm thử thường là vấn đề, nhưng không phải luôn luôn: cảnh báo, và để tác giả trả lời trong PR. Một PR rất lớn là một yêu cầu chia nhỏ, không phải lỗi: cảnh báo. Nếu một phép kiểm tra chặn báo sai quá một hai lần mỗi tháng, mọi người sẽ gắn nhãn bỏ qua cho mọi PR và phép kiểm tra coi như chết. Hãy bắt đầu bằng cảnh báo, đo lường, rồi mới nâng cấp."),

        h2("3. Năm phép kiểm tra"),
        p("Mỗi phép kiểm tra trả về một danh sách phát hiện; nó qua khi danh sách rỗng. Quy tắc chính xác quan trọng hơn quy tắc thông minh, vì mọi quy tắc mơ hồ đều sinh ra báo động giả."),
        numbered([
            "**tests - source thay đổi, kiểm thử không thay đổi.** Định nghĩa source (code trong `src/`, không phải kiểm thử, không phải file khai báo kiểu) và kiểm thử (tên file có `.test.` hoặc `.spec.`, hoặc nằm trong thư mục `test`, `tests` hay `__tests__`). File bị xóa không cần kiểm thử. Phát hiện: các file source đã thay đổi.",
            "**dependencies - một package mới không có trong allowlist.** So sánh tên package trước và sau, gộp chung `dependencies` và `devDependencies`. Nâng phiên bản không phải là mới, và một package chuyển từ devDependencies sang dependencies vốn đã có trong dự án. Dev dependency cũng tính: nó chạy trong CI và trên máy của mọi lập trình viên, với token của họ trong môi trường. Phát hiện: các tên mới chưa ai thẩm định - kể cả tên bịa ra và lỗi gõ như `expresss`.",
            "**debug_markers - TODO, FIXME hoặc console.log( trong một dòng được thêm.** Chỉ các dòng được thêm: PR không nên bị trách vì những TODO cũ. `console.log` trong server làm rò dữ liệu request vào log (bài 4.2 về secret cho thấy vì sao điều đó quan trọng); một TODO trong code do AI tạo là trợ lý đang nói với bạn rằng công việc chưa xong. Phát hiện: mỗi file và mỗi marker một phát hiện.",
            "**paths - một file thay đổi nằm ngoài các đường dẫn được phép.** Một mục kết thúc bằng `/` là một thư mục; mọi thứ khác là đúng một file. File bị xóa cũng tính: một lần \"dọn dẹp\" của AI xóa `.github/workflows/ci.yml` là thay đổi ngoài nhiệm vụ nguy hiểm nhất. Phát hiện: các đường dẫn.",
            "**size - một PR rất lớn.** Cộng số dòng thêm và xóa, nhưng bỏ qua file lock: `package-lock.json` thay đổi hàng trăm dòng được sinh ra chỉ vì một dependency mới. Phát hiện: một dòng với tổng số và giới hạn.",
        ]),
        p("Hai đặc tính làm output hữu ích cho cả con người lẫn công cụ: các phép kiểm tra luôn đến **theo cùng thứ tự**, và mỗi danh sách phát hiện **đã được sắp xếp và không có phần tử trùng**. Bot sửa bình luận của nó mỗi lần push; với thứ tự ổn định, bình luận chỉ thay đổi khi một phát hiện thay đổi, và dòng thời gian của PR cho thấy chính xác những gì đã được sửa."),

        challenge("chal_quiz_aad_331"),

        h2("4. Ví dụ minh họa: nối checklist vào CI"),
        p("Checklist là một hàm thuần từ dữ liệu ra kết quả, nên job CI có hai việc riêng: thu thập dữ liệu, và công bố kết quả. Thu thập dữ liệu không cần gì hơn git và GitHub CLI:"),
        code("yaml", `
# .github/workflows/review-checklist.yml
name: review-checklist
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  checklist:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - name: Collect PR data
        run: node scripts/review/collect.mjs "origin/\${{ github.base_ref }}" > pr.json
      - name: Run checklist
        run: node scripts/review/checklist.mjs pr.json > checklist.json
      - name: Post or update the comment
        run: node scripts/review/comment.mjs checklist.json
        env: { GH_TOKEN: "\${{ secrets.GITHUB_TOKEN }}", PR: "\${{ github.event.number }}" }`, "review-checklist.yml"),
        code("bash", `
# what collect.mjs runs to build pr.json
git diff --name-status "$BASE"...HEAD          # path and status (A, M, D, R100 old new)
git diff --numstat "$BASE"...HEAD              # additions and deletions per file
git diff --unified=0 "$BASE"...HEAD            # added lines: the ones that start with "+"
git show "$BASE":package.json                  # package.json before
cat package.json                               # package.json after
cat .github/review-policy.json                 # knownDependencies, allowedPaths, maxChangedLines`, "Data sources"),
        p("Giữ policy trong một file trong repository quan trọng hơn vẻ ngoài của nó. Khi đó, thêm một package vào `knownDependencies` tự nó là một thay đổi trong một pull request, có người review và có lịch sử: việc thẩm định trở nên hữu hình. Và một policy riêng cho từng nhiệm vụ rất dễ làm: yêu cầu gửi agent cho tính năng tìm kiếm có thể kèm `allowedPaths: [\"src/courses/\", \"test/courses/\"]`, thứ lẽ ra đã tự động gắn cờ `config/rate-limits.ts` trong PR #612."),
        code("json", `
[
  { "check": "tests", "passed": true, "details": [] },
  { "check": "dependencies", "passed": false, "details": ["sql-sanitize-lite"] },
  { "check": "debug_markers", "passed": false, "details": ["src/courses/search.service.ts: console.log("] },
  { "check": "paths", "passed": false, "details": ["config/rate-limits.ts"] },
  { "check": "size", "passed": true, "details": [] }
]`, "checklist.json for a search PR"),
        callout("info", "Hàm thuần, phần rìa mỏng",
            "Chỉ collect.mjs biết về git và chỉ comment.mjs biết về GitHub. checklist.mjs nhận JSON và trả về JSON, nên nó được kiểm thử với fixture trong vài mili giây, chạy giống nhau trên laptop và trong CI, và có thể chạy trên các PR của tháng trước để đo lường nó. Đó là hàm bạn lắp ráp trong thử thách."),

        h2("5. Cách kiểm chứng chính checklist"),
        bullets([
            "**Mỗi quy tắc một fixture, và mỗi báo động giả bạn muốn tránh một fixture.** Một thay đổi source có bài kiểm thử trong `__tests__/`, một thay đổi chỉ có `.d.ts`, một dependency được chuyển chỗ, một lần nâng phiên bản, một lần tăng kích thước chỉ do file lock. Một checklist được đánh giá qua những gì nó im lặng bỏ qua cũng nhiều như qua những gì nó báo cáo.",
            "**Chạy lại tháng trước.** Chạy nó trên 41 PR đã merge và so với các bình luận review đã gắn nhãn: nó lẽ ra đã làm bao nhiêu bình luận máy móc trở nên không cần thiết, và bao nhiêu dấu đỏ chỉ là nhiễu? Chỉ nâng một phép kiểm tra lên mức chặn khi nhiễu của nó gần bằng không.",
            "**Output ổn định.** Chạy nó hai lần trên cùng input và trên các file theo thứ tự khác; JSON phải giống hệt. Nếu không, bình luận của bot sẽ thay đổi liên tục mỗi lần push.",
            "**Theo dõi tỷ lệ bỏ qua.** Nếu tác giả trả lời \"cố ý\" cho cùng một phép kiểm tra trên phần lớn PR, quy tắc sai, không phải tác giả.",
        ]),

        h2("6. Thử thách"),
        p("Viết `reviewChecklist(pr)`: hàm thuần ở mục 4. Input là các file đã thay đổi của PR (đường dẫn, trạng thái, số dòng và các dòng được thêm), `package.json` trước và sau, và policy. Quy tắc chính xác cho năm phép kiểm tra nằm trong phần mô tả thử thách; chúng là các quy tắc ở mục 3, được làm đủ chính xác để kiểm thử. Các ca kiểm thử ẩn gồm những báo động giả mà checklist không được phát ra, một PR xóa workflow CI, và một PR 300 file mà các phát hiện phải được sắp xếp."),
        challenge("chal_coding_aad_332"),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Coi checklist qua là một lần phê duyệt.** Cách nhận ra: PR được phê duyệt trong vòng một phút sau khi checklist chuyển xanh. Checklist giải phóng thời gian của người review cho hành vi và bảo mật; nó không thay thế họ.",
            "**So khớp lỏng lẻo.** `path.includes(\"src\")` cho qua `scripts/srcmap.ts`; `startsWith(\"package.json\")` cho qua `package.json.bak`. Cách nhận ra: viết quy tắc thành một câu trước (\"một mục kết thúc bằng / là một thư mục, mọi thứ khác là đúng một file\") và kiểm thử những trường hợp suýt khớp.",
            "**Báo mọi thay đổi package.json là dependency mới.** Nâng phiên bản và chuyển giữa các mục làm phép kiểm tra báo trên mọi PR, và mọi người thôi đọc nó. Cách nhận ra: so sánh tên, không so sánh dòng.",
            "**Đếm cả file được sinh ra.** File lock, snapshot và client được sinh ra làm một thay đổi ba dòng trông rất lớn. Cách nhận ra: xem thứ đóng góp nhiều nhất vào số dòng trên các PR bị gắn cờ là quá lớn.",
            "**Output không ổn định.** Các phát hiện theo thứ tự mà API tình cờ trả về các file làm mọi lần bot sửa bình luận trông như có thay đổi. Cách nhận ra: chạy checklist hai lần với các file bị xáo trộn và diff JSON.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Tự động hóa những câu hỏi review rẻ, tất định, khách quan và hiếm khi sai - kiểm thử có thay đổi, dependency mới, debug marker, đường dẫn ngoài nhiệm vụ, kích thước - để con người dành thời gian review cho hành vi và bảo mật, những thứ không checklist nào đánh giá được.",
            "Quy tắc chính xác thắng quy tắc thông minh: so sánh dependency theo tên trên cả hai mục, phân biệt mục đường dẫn chính xác với mục thư mục, tính file bị xóa ở những chỗ chúng quan trọng, loại file lock khỏi kích thước.",
            "Giữ checklist là một hàm thuần với output ổn định, đã sắp xếp, kiểm thử nó bằng fixture cho cả phát hiện lẫn báo động giả, và chỉ nâng một phép kiểm tra lên mức chặn khi nhiễu của nó gần bằng không.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu GitHub REST API: List pull requests files (filename, status, additions, deletions, patch)",
            "Tài liệu GitHub: About protected branches và required status checks",
            "Tài liệu npm: package.json - dependencies và devDependencies",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): đo lường bình luận review của chính bạn",
            "Xuất các bình luận review của 20 PR được merge gần nhất trong một repository bạn đang làm và gắn nhãn chúng như bảng retro ở mục 1. Những nhãn nào là máy móc? Viết quy tắc cho một trong số chúng thành một câu đủ chính xác để kiểm thử, liệt kê hai input mà nó nên im lặng, và quyết định nó nên chặn hay cảnh báo. Rồi kiểm tra xem bao nhiêu bình luận về hành vi của bạn là trên code do AI tạo."),
    ],
});
