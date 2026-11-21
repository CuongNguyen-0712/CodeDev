// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tự động phát hiện breaking change",
    description:
        "Một tuần sau sự cố course DTO, một pull request \"chỉ thêm vào\" - một giá trị enum mới và một rating có thể null - được phê duyệt là an toàn và lẽ ra đã làm Android 3.9 crash. Hãy học thay đổi schema nào làm hỏng client đọc response và thay đổi nào an toàn, vì sao câu trả lời đảo ngược với request, cách so sánh hai JSON Schema một cách máy móc bằng đường dẫn JSON Pointer, và cách làm cho phép kiểm tra chặn CI thay vì in ra một cảnh báo không ai đọc.",

    scenario: {
        role: "Lập trình viên backend, team CodeDev API",
        problem:
            "Thứ Năm 29/10. PR #517 thêm cấp độ khóa học \"expert\" và cho phép averageRating là null với các khóa học chưa có đánh giá. Người review viết \"Chỉ thêm vào, không gỡ gì - merge an toàn\" và phê duyệt. Trên staging, bản build Android 3.9 crash ở khóa học expert đầu tiên và ở mọi khóa học chưa có đánh giá. Job diff OpenAPI từ sự cố trước đã in ra cả hai thay đổi, nhưng chỉ là một dòng trong bốn mươi dòng của một log không ai mở, và nó vẫn được cấu hình để không đánh trượt pipeline. Team cần một phép kiểm tra biết thay đổi nào làm hỏng bên đọc response, và chặn được việc merge.",
    },

    content: [
        h2("1. Sự cố: \"chỉ thêm vào\""),
        p("Pull request trông như loại thay đổi an toàn nhất. Đây là phần của `openapi.json` được sinh ra mà nó đụng tới, cho `GET /v1/courses/{slug}`:"),
        code("text", `
   "level": {
     "type": "string",
-    "enum": ["beginner", "intermediate", "advanced"]
+    "enum": ["beginner", "intermediate", "advanced", "expert"]
   },
   "averageRating": {
-    "type": "number"
+    "type": ["number", "null"]
   },
+  "badges": { "type": "array", "items": { "type": "string" } },`, "PR #517, diff of the generated openapi.json"),
        p("Ba phần thêm vào: một giá trị enum, một kiểu trong danh sách, một property. Người review đếm các dòng bị xóa, không thấy dòng nào, và phê duyệt. Giờ hãy xem Android 3.9 giải mã response vào đâu:"),
        code("text", `
enum class Level {
    @SerialName("beginner") BEGINNER,
    @SerialName("intermediate") INTERMEDIATE,
    @SerialName("advanced") ADVANCED,
}

@Serializable
data class CourseDto(/* ... */ val level: Level, val averageRating: Double /* ... */)

private val json = Json { ignoreUnknownKeys = true }`, "Android 3.9 model (Kotlin)"),
        p("Một enum đóng có ba phần tử không thể chứa `\"expert\"`, và một `Double` không nullable không thể chứa `null`. Cả hai phần thêm vào đều khiến response mang những giá trị mà client đã được hứa là sẽ không bao giờ gặp. Chỉ `badges` là thật sự vô hại, vì 3.9 bỏ qua các key lạ."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Bạn không cần điện thoại để thấy nó. Hãy validate một response thật trên staging dựa trên schema của release **trước**, chính là schema mà 3.9 được dựng từ đó:"),
        code("bash", `
git show main:openapi.json > /tmp/openapi-main.json
curl -s https://api.codedev.test/v1/courses/kotlin-for-experts > /tmp/course.json
npx ajv validate --spec=draft2020 -s /tmp/course.schema-main.json -d /tmp/course.json
# /tmp/course.json invalid
# [ { instancePath: '/level', keyword: 'enum', message: 'must be equal to one of the allowed values' } ]`, "Old schema against a new response (course.schema-main.json = the course schema extracted from openapi-main.json)"),
        p("Diff đã nói đúng; người review đọc nó theo sai chiều. Đó là toàn bộ vấn đề mà bài này giải quyết: **một thay đổi có làm hỏng ai đó hay không phụ thuộc vào ai đọc dữ liệu**, và con người khi đếm dòng cộng, dòng trừ sẽ nhầm chiều."),

        h2("3. Ý tưởng cốt lõi: tính tương thích có chiều"),
        p("Response là dữ liệu do server ghi và client đọc. Client được viết dựa trên schema cũ, và schema đó là một lời hứa: \"mọi response sẽ khớp với cái này\". Một thay đổi an toàn cho bên đọc khi mọi response khớp với schema **mới** vẫn khớp với schema **cũ**. Nói cách khác, schema mới chỉ được hứa **nhiều hơn** (hẹp hơn), không bao giờ ít hơn:"),
        bullets([
            "**Breaking với bên đọc:** gỡ một property (client có thể đọc nó, dù bắt buộc hay không), một property bắt buộc trở thành tùy chọn, thêm `null` vào kiểu, đổi kiểu hoặc nới rộng kiểu (`integer` thành `number`, `string` thành `string or integer`), một giá trị enum mới.",
            "**An toàn với bên đọc:** một property mới (client phải bỏ qua key lạ - hãy kiểm tra rằng chúng có làm vậy), một property tùy chọn trở thành bắt buộc, gỡ `null`, gỡ một giá trị enum.",
        ]),
        p("Với **request body**, server là bên đọc, nên mọi quy tắc đảo ngược. Thêm một property bắt buộc vào request làm hỏng mọi client không gửi nó; thêm một giá trị enum mà server chấp nhận là an toàn; gỡ một giá trị thì làm hỏng các client đang gửi nó. Một phép kiểm tra áp quy tắc của response cho request, hoặc ngược lại, sẽ sai một nửa số lần. Bài này và thử thách của nó chỉ xét response."),
        callout("info", "Giá trị enum mới có luôn là breaking không?",
            "Chỉ với những client coi enum là đóng. Client có phương án dự phòng (một phần tử `UNKNOWN`, `coerceInputValues`, một nhánh `default` hiển thị thứ gì đó hợp lý) vẫn sống sót trước giá trị mới. Các ứng dụng Android của CodeDev giải mã vào enum Kotlin đóng, nên quy tắc của team là: một giá trị enum mới trong response là breaking, trừ khi endpoint ghi rõ ngay từ ngày đầu rằng enum là mở (\"client phải chấp nhận giá trị lạ\"). Hãy quyết định điều này cho từng API và ghi lại; một phép kiểm tra cần một câu trả lời duy nhất."),
        h3("Khi nào không cần bận tâm"),
        p("Một phép kiểm tra máy móc có giá trị khi client nằm ngoài tầm kiểm soát của bạn: ứng dụng mobile, đối tác, các team khác. Với một endpoint nội bộ chỉ được gọi bởi một web app deploy trong cùng pipeline, các bài kiểm thử end-to-end của app đó là tín hiệu mạnh hơn và rẻ hơn. Đừng để công cụ trở thành lý do không phát hành gì cả: một breaking change có kế hoạch expand/contract (bài 4.1) thì ổn; một breaking change không ai nhận ra thì không."),

        h2("4. So sánh hai schema một cách máy móc"),
        p("Schema của OpenAPI 3.1 là JSON Schema, nên câu hỏi \"schema mới có hẹp hơn không?\" có thể kiểm tra bằng cách duyệt song song cả hai cây. Một trình kiểm tra hữu ích cho response làm năm việc tại mỗi nút:"),
        numbered([
            "So sánh khả năng null: thêm `null` vào danh sách kiểu là breaking, gỡ đi là an toàn.",
            "So sánh các kiểu còn lại. Nếu chúng khác nhau, báo một thay đổi kiểu và dừng: so sánh các property của một object mà giờ là string chỉ sinh ra nhiễu.",
            "So sánh enum từng giá trị: giá trị được thêm là breaking, giá trị bị gỡ là an toàn.",
            "Với object, so sánh các property và danh sách `required`: bị gỡ, được thêm, thành tùy chọn, thành bắt buộc. Sau đó đi vào từng property có ở cả hai phía.",
            "Với mảng, đi vào `items`. Phần lớn breaking change trong các endpoint danh sách nằm ở `/properties/items/items/...`, nơi một lần review nhanh hiếm khi nhìn tới.",
        ]),
        p("Mỗi phát hiện cần một địa chỉ mà con người lần theo được. JSON Pointer (RFC 6901) là chuẩn cho việc này: một đường dẫn gồm các token phân cách bởi `/`, trong đó dấu `~` trong tên được viết là `~0` và dấu `/` được viết là `~1`. Với PR #517, một trình kiểm tra theo các quy tắc này báo cáo:"),
        code("json", `
{
  "breaking": [
    { "path": "/properties/averageRating", "change": "became-nullable" },
    { "path": "/properties/level", "change": "enum-value-added", "detail": "\\"expert\\"" }
  ],
  "safe": [
    { "path": "/properties/badges", "change": "property-added" }
  ]
}`, "Report for PR #517, response of GET /v1/courses/{slug}"),
        p("Hai chi tiết làm báo cáo dùng được trong CI. Nó được **sắp xếp** (theo path, rồi change, rồi detail, theo thứ tự code unit thuần túy, không theo locale), nên cùng một diff luôn cho cùng output đến từng byte và một snapshot test có thể cố định nó. Và nó tách breaking khỏi safe, nên pipeline thất bại theo danh sách thứ nhất và chỉ in ra danh sách thứ hai."),

        challenge("chal_quiz_adp_421"),

        h2("5. Thử thách: viết trình kiểm tra"),
        p("Hãy viết phép so sánh cho tập con schema trong phần mô tả: `type` (khả năng null là `\"null\"` trong mảng kiểu), `properties`, `required`, `enum` và `items`. Các bài kiểm thử gồm một endpoint danh sách có thay đổi nằm sâu trong các item của mảng, một thay đổi kiểu có property lồng bên dưới, tên property cần escape trong pointer, input không hợp lệ và một schema lớn."),
        challenge("chal_coding_adp_422"),

        h2("6. Đưa vào CI để nó chặn"),
        p("Bạn không cần chạy trình kiểm tra tự viết trong production; đã có các công cụ chín muồi. Ví dụ oasdiff so sánh hai tài liệu OpenAPI, có chế độ chỉ báo breaking change và có thể đánh trượt build (hãy kiểm tra các flag của phiên bản bạn cài). Điều quan trọng là phần thiết lập xung quanh công cụ:"),
        code("yaml", `
# .github/workflows/api-contract.yml
api-contract:
  runs-on: ubuntu-latest
  steps:
    - uses: actions/checkout@v4
      with: { fetch-depth: 0 }
    - run: npm ci && npm run openapi:generate          # writes openapi.json from the Nest app
    - run: git show origin/main:openapi.json > openapi-main.json
    - run: oasdiff breaking openapi-main.json openapi.json --fail-on ERR
  # no allow_failure / continue-on-error: a breaking change fails the pull request`, "CI job comparing the pull request with main"),
        bullets([
            "**So sánh với thứ client đang có, không phải với commit trước.** main là mốc tốt cho pull request. Với một release, hãy so sánh thêm với tài liệu **đã deploy** gần nhất, để ba pull request \"an toàn\" không cộng dồn thành một lần hỏng không ai nhận ra.",
            "**Chặn, kèm một lối ra có review.** Một breaking change thật có kế hoạch expand/contract cần cơ chế ghi đè: một label như `breaking-change-approved` mà chỉ chủ sở hữu API được đặt, và một liên kết tới thông báo deprecation. Một cơ chế ghi đè mà ai cũng có thể lặng lẽ thêm vào thì lại là `allow_failure`.",
            "**Thêm schema của bên tiêu thụ.** Diff spec chỉ thấy tài liệu. Hãy giữ schema mà mỗi client quan trọng giải mã (bài 4.1) và validate response thật dựa trên nó; cách này bắt được một mapper không khớp với chính spec của nó.",
        ]),

        h2("7. Cách kiểm chứng chính phép kiểm tra"),
        p("Một phép kiểm tra tính tương thích không bao giờ thất bại trông y hệt một phép kiểm tra hoạt động tốt. Hãy chứng minh nó bắt được những gì cần bắt:"),
        bullets([
            "**Phát lại các sự cố.** Chạy nó trên diff của release 2026.10.22-2 và trên PR #517: nó phải báo hai property bị gỡ và thay đổi kiểu của price, rồi giá trị enum và rating có thể null. Giữ cả hai diff làm fixture trong các bài kiểm thử của chính phép kiểm tra.",
            "**Cài một chỗ hỏng.** Trong một branch dùng một lần, gỡ một property nằm sâu trong một item của danh sách hoặc cho một field thành nullable, rồi xác nhận pipeline chuyển đỏ với đúng JSON Pointer.",
            "**Kiểm tra phía an toàn.** Thêm một property tùy chọn và xác nhận pipeline vẫn xanh. Một phép kiểm tra báo động giả sẽ bị gắn `allow_failure` trong vòng một tháng.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Đếm các dòng bị xóa.** Giá trị enum mới, `null` trong danh sách kiểu và kiểu được nới rộng là những phần thêm vào làm hỏng bên đọc. Cách nhận ra: một bình luận review kiểu \"chỉ thêm vào\" trên schema response; hãy hỏi một client cũ sẽ làm gì với giá trị mới.",
            "**Dùng một bộ quy tắc cho cả request và response.** Chiều bị đảo ngược. Cách nhận ra: một trình kiểm tra hoặc người review gọi \"thêm property bắt buộc\" là breaking trên response, hoặc \"thêm giá trị enum\" là breaking trên request body.",
            "**Dừng ở cấp trên cùng.** Response danh sách giữ dữ liệu dưới `items`. Cách nhận ra: phép kiểm tra không báo gì với một thay đổi bên trong `/properties/items/items`; hãy kiểm thử nó bằng một chỗ hỏng được cài ở đó.",
            "**Giả định client bỏ qua key lạ.** \"Property mới = an toàn\" chỉ đúng nếu mọi client được cấu hình như vậy (ví dụ kotlinx.serialization từ chối key lạ trừ khi đặt `ignoreUnknownKeys`). Cách nhận ra: hỏi từng team client, hoặc xem cấu hình bộ giải mã của họ.",
            "**Một bản báo cáo thay vì một cổng chặn.** Cách nhận ra: `allow_failure`, `continue-on-error` hoặc một phép kiểm tra không bắt buộc để merge.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Với response, một thay đổi chỉ an toàn nếu mọi response mới vẫn khớp với schema cũ: gỡ bỏ, chuyển thành tùy chọn, chuyển thành nullable, đổi kiểu và giá trị enum mới làm hỏng bên đọc; thêm property và thu hẹp là an toàn. Với request, các quy tắc đảo ngược.",
            "So sánh schema bằng cách duyệt cả hai cây: khả năng null, kiểu (dừng khi chúng khác nhau), enum, property và required, items, và báo mỗi phát hiện kèm một JSON Pointer theo thứ tự ổn định.",
            "Làm cho phép kiểm tra chặn CI với một cơ chế ghi đè có review, phát lại các sự cố cũ làm fixture, và thêm schema của bên tiêu thụ để response thật cũng được kiểm tra.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OpenAPI Specification 3.1.0 (Schema Object = JSON Schema 2020-12) - spec.openapis.org/oas/v3.1.0",
            "RFC 6901: JavaScript Object Notation (JSON) Pointer - rfc-editor.org/rfc/rfc6901",
            "Tài liệu oasdiff: breaking changes - github.com/oasdiff/oasdiff",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): các quy tắc phía request",
            "Viết bảng cho request body, nơi server là bên đọc: với mỗi thay đổi trong bài này (gỡ hoặc thêm property, thêm hoặc gỡ required, thêm hoặc gỡ null, đổi kiểu, thêm hoặc gỡ giá trị enum), đánh dấu nó là breaking hay an toàn với các client gửi request, kèm một câu giải thích lý do. Sau đó tìm một endpoint của một API thật bạn đang dùng, nơi cùng một schema được dùng cho cả request và response (ví dụ một PUT trả lại đúng những gì nó nhận), và quyết định thay đổi nào an toàn cho cả hai."),
    ],
});
