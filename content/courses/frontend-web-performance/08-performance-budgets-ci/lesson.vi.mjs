// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Ngân sách hiệu năng trong CI",
    description:
        "Job Lighthouse CI của Rice Rocket đo mọi pull request và không đánh trượt cái nào, nên một bundle analytics 600 KB và một ảnh không có kích thước đã lọt lên production. Bạn sẽ học cách biến số đo lab thành ngân sách: nhiều lần chạy và trung vị, assertion theo từng trang, error so với warn, và một phép kiểm tra hồi quy so với main để bắt được sự phình to trước khi nó vượt ngân sách.",

    scenario: {
        role: "Lập trình viên frontend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Sau công sức của các bài trước, LCP và INP từ người dùng thật đều tốt. Hai tuần sau thì không còn nữa: một pull request của marketing thêm một bundle tag manager vào mọi trang, và header nhà hàng được thiết kế lại làm dịch chuyển layout. Job CI đã in cả hai điểm số ra log, màu xanh.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
$ lhci autorun
✅  .lighthouseci/ directory writable
Running Lighthouse 3 time(s) on http://localhost:3000/restaurants/com-tam-ba-ghien
Run #1...done.  Run #2...done.  Run #3...done.
Done running Lighthouse!
Uploading median LHR of http://localhost:3000/restaurants/com-tam-ba-ghien...success!
# no assertions configured: exit code 0`, "CI log (illustrative)"),
        bullets([
            "Lần chạy trung vị có LCP 2,8 s và CLS 0,21; không có gì so sánh chúng với thứ gì cả.",
            "Script trên `/checkout` tăng từ 150 KB lên 162 KB trong một pull request và lên 410 KB sau một tháng, mỗi bước đủ nhỏ để trông vô hại.",
            "Khi một lần chạy bị chậm (một container lạnh trong CI), mọi người quen chạy lại job thay vì đọc nó.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Dữ liệu lab bị nhiễu, nên hãy chạy nhiều lần.** Ba tới năm lần chạy mỗi trang và lấy trung vị (cách tổng hợp `median-run` của Lighthouse CI) giúp một lần chạy chậm không đánh trượt một pull request, và một lần chạy may mắn không cho nó qua.",
            "**Ngân sách là một assertion theo từng trang và metric.** LCP, TBT (đại diện trong lab cho INP) và CLS cho các mốc thời gian người dùng cảm nhận; số byte script và ảnh cho những thứ gây ra chúng. Pattern cho phép một ngân sách bao phủ mọi trang nhà hàng.",
            "**Mức độ quyết định cái gì chặn merge.** `error` đánh trượt job; `warn` báo cáo mà không đánh trượt. Dùng `warn` cho các metric bị nhiễu trong CI (TBT trên runner dùng chung) và `error` cho những metric bạn tin được (byte, CLS).",
            "**Hồi quy so với main bắt được sự phình to chậm rãi.** Một ngân sách chỉ kích hoạt khi một trang vượt qua nó; so sánh với báo cáo cuối cùng trên main (\"script tăng hơn 5%\") đánh trượt đúng bước gây ra sự phình to, trong khi trang vẫn còn dưới ngân sách.",
            "**Dữ liệu field có tiếng nói cuối cùng.** Ngân sách CI bảo vệ khỏi các hồi quy bạn tái hiện được trong lab; số liệu RUM từ bài 1 cho bạn biết người dùng có cảm nhận được chúng không.",
        ]),

        h2("Áp dụng vào dự án"),
        code("json", `
{
  "ci": {
    "collect": {
      "startServerCommand": "npm run start",
      "url": ["http://localhost:3000/", "http://localhost:3000/restaurants/com-tam-ba-ghien", "http://localhost:3000/checkout"],
      "numberOfRuns": 3
    },
    "assert": {
      "assertions": {
        "largest-contentful-paint": ["error", { "maxNumericValue": 2500, "aggregationMethod": "median-run" }],
        "cumulative-layout-shift": ["error", { "maxNumericValue": 0.1, "aggregationMethod": "median-run" }],
        "total-blocking-time": ["warn", { "maxNumericValue": 200, "aggregationMethod": "median-run" }],
        "resource-summary:script:size": ["error", { "maxNumericValue": 174080 }]
      }
    }
  }
}`, "lighthouserc.json"),
        p("Lighthouse CI áp dụng assertion cho mọi URL đã thu thập (thiết lập theo từng URL dùng `assertMatrix`; hãy kiểm tra lại các tùy chọn chính xác cho phiên bản của bạn). Phép kiểm tra hồi quy so với main là một script nhỏ chạy sau `lhci collect`, đọc cùng các báo cáo đó:"),
        code("yaml", `
- run: npx lhci collect && npx lhci assert
- run: node scripts/check-budgets.js .lighthouseci baseline/main.json   # budgets per page + growth vs main`, ".github/workflows/ci.yml (excerpt)"),
        callout("info", "Baseline đến từ đâu",
            "Ở mỗi lần merge vào main, cùng job đó tải báo cáo đã tổng hợp lên dưới dạng artifact (hoặc lên một LHCI server). Các pull request tải về bản mới nhất; một trang mới có trên branch đơn giản là chưa có baseline."),

        h2("Kiểm chứng"),
        code("text", `
$ node scripts/check-budgets.js .lighthouseci baseline/main.json
error /checkout scriptKB +8% vs main (150 -> 162)
error /restaurants/com-tam-ba-ghien lcp 2810 > 2500
warn /restaurants/com-tam-ba-ghien tbt 240 > 200
$ echo $?
1`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Ngân sách đặt đúng bằng số liệu hôm nay, không chừa gì.** Một ngân sách bằng giá trị hiện tại sẽ trượt vì nhiễu. Hãy bắt đầu với trung vị hiện tại cộng một khoảng dư, rồi siết lại khi bạn cải thiện.",
            "**Kiểm thử một bản build khác với bản bạn đưa lên.** `next dev` không được minify và chậm; hãy chạy Lighthouse CI với `next build && next start` (hoặc một preview deployment), nếu không các con số chẳng có ý nghĩa gì.",
            "**Lấy trung bình các lần chạy.** Trung bình của [2,2 s, 2,1 s, 5,9 s] là 3,4 s, một lần trượt do một lần khởi động lạnh. Hãy dùng trung vị, và xem độ phân tán giữa các lần chạy trước khi nâng một ngân sách.",
        ]),

        p("Giờ hãy viết phép kiểm tra ngân sách. Trình soạn thảo chứa `scripts/check-budgets.js` với các khối bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code kiểm tra các báo cáo dựng từ ba lần chạy mỗi trang so với báo cáo của main."),
        challenge("chal_coding_fwp_182"),
    ],
});
