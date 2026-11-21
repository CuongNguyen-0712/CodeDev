// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "OpenAPI & versioning: deprecate không gây bất ngờ",
    description:
        "Một đối tác hỏi field rating có biến mất không và khi nào. Tài liệu không đánh dấu nó là deprecated, changelog là một thread chat và tài liệu OpenAPI vẫn ghi version 1.0.0 từ tháng Ba. Hãy biến tài liệu OpenAPI thành contract (sinh từ NestJS hoặc viết trước, và dù cách nào cũng được kiểm thử với response thật), chọn giữa version trong URL, version trong header hoặc media type và tiến hóa bằng cách thêm vào, viết chính sách deprecation và sunset với header Deprecation và Sunset, và duy trì changelog cùng contract test trong CI.",

    scenario: {
        role: "Lập trình viên backend, team CodeDev API",
        problem:
            "Thứ Tư 4/11. Team tích hợp của một trường đại học đối tác, có LMS nhập danh mục CodeDev mỗi đêm, gửi email cho bộ phận hỗ trợ: \"Tài liệu của các bạn ghi averageRating, nhưng bản nhập của chúng tôi đọc rating. rating có biến mất không? Khi nào? Chúng tôi chỉ thấy thay đổi vì log của chúng tôi bắt đầu hiện header Sunset.\" Trang tài liệu API, sinh từ code NestJS, liệt kê rating mà không có dấu deprecation nào. Changelog duy nhất là một thread trong chat của team. Tài liệu OpenAPI ghi \"version\": \"1.0.0\", không đổi từ tháng Ba. Không ai nói được những tích hợp nào khác đang đọc rating.",
    },

    content: [
        h2("1. Sự cố: một contract không ai đọc được"),
        p("Cách sửa expand/contract từ bài 4.1 đã hiệu quả: không client nào bị hỏng. Nhưng một lần migrate là một cuộc trao đổi với client, và lần này chỉ đến được với những client tình cờ ghi log header của response. Hãy xem một đối tác có thể tìm thấy gì vào ngày 4/11:"),
        bullets([
            "**Tài liệu** (Swagger UI sinh từ Nest app): `rating` và `averageRating` nằm cạnh nhau, không có gợi ý nào nên dùng cái nào.",
            "**Tài liệu OpenAPI**: `\"info\": { \"version\": \"1.0.0\" }`, giữ nguyên từ tháng Ba, dù schema khóa học đã đổi hai lần trong tháng Mười.",
            "**Changelog**: không có. Việc deprecation được thông báo trong một thread chat mà đối tác không thấy được.",
            "**Các response**: header `Deprecation`, `Sunset` và `Link`. Đối tác biết được nhờ những header này, phần duy nhất hoạt động đúng.",
        ]),
        p("Bài này biến các mảnh rời thành một chính sách: tài liệu là contract, nó nói rõ cái gì bị deprecate, nó có version và changelog, và CI giữ cho tất cả những điều đó luôn đúng."),

        h2("2. OpenAPI là contract"),
        p("Một tài liệu OpenAPI 3.1 mô tả mọi endpoint, tham số, request body và response, với schema là JSON Schema 2020-12 (OpenAPI 3.2.0, phát hành tháng 9/2025, giữ nguyên dialect schema đó; khóa học này dùng 3.1, phiên bản được nhiều công cụ hỗ trợ hơn). Đó là artifact duy nhất mà mọi client đều dùng được: team mobile sinh model Kotlin từ nó, đối tác đọc nó trên Swagger UI, CI diff nó (bài 4.2). Có hai cách tạo ra nó."),
        h3("Sinh từ code (code-first)"),
        p("Với `@nestjs/swagger`, tài liệu được dựng từ các controller và các class DTO có decorator khi app khởi động. Nó bám sát code mà không tốn nhiều công, và là lựa chọn mặc định đúng cho một team có API chủ yếu được chính các ứng dụng của mình tiêu thụ. Điểm yếu của nó là nó mô tả **decorator**, không mô tả hành vi:"),
        code("typescript", `
export class CourseDto {
  @ApiProperty({ type: "integer", description: "Price in dong" })
  price: number;

  @ApiProperty({ type: Number, nullable: true, deprecated: true,
                 description: "Use averageRating. Removed after 2026-11-30." })
  rating: number | null;
}

// main.ts - build the document and write it to the repo so CI can diff it
const document = SwaggerModule.createDocument(app, new DocumentBuilder()
  .setTitle("CodeDev API").setVersion("1.4.0").build());
writeFileSync("openapi.json", JSON.stringify(document, null, 2));`, "src/courses/course.dto.ts and main.ts (NestJS, @nestjs/swagger)"),
        p("Nếu một mapper trả về string ở chỗ decorator nói integer, tài liệu được sinh ra sẽ sai một cách đầy tự tin. Hãy kiểm tra thêm tài liệu được sinh ra khai báo phiên bản OpenAPI nào: `@nestjs/swagger` ghi `openapi: 3.0.0` trừ khi bạn gọi `setOpenAPIVersion()` trên `DocumentBuilder`, và trong 3.0 khả năng null là `nullable: true` thay vì `\"null\"` trong danh sách kiểu, nên công cụ diff phải biết nó đang đọc dạng nào."),
        h3("Viết trước (design-first)"),
        p("Team viết `openapi.yaml` bằng tay (hoặc trong một editor), review nó như code, và server được kiểm tra dựa trên nó: validate request từ tài liệu, validate response trong bài kiểm thử, sinh model cho client. Cách này đòi hỏi kỷ luật hơn, và đáng giá khi API là một sản phẩm cho những client bạn không kiểm soát: đối tác có thể review một thay đổi **trước** khi nó được hiện thực, và tài liệu không thể lặng lẽ lệch đi vì các bài kiểm thử so sánh server với nó."),
        p("Dù cách nào, quy tắc vẫn như nhau: **một tài liệu chỉ là contract nếu có thứ gì đó thất bại khi server không khớp với nó.** Với code-first, điều đó nghĩa là validate response thật dựa trên tài liệu được sinh ra trong bài kiểm thử; với design-first, nghĩa là validate cả request lẫn response."),

        h2("3. Versioning: ba lựa chọn và cái giá của chúng"),
        p("Versioning là cách bạn thay đổi một contract mà không phải client nào cũng theo kịp cùng lúc. Mỗi lựa chọn dồn chi phí về một chỗ khác nhau:"),
        bullets([
            "**Version trong URL (`/v1/courses`, `/v2/courses`).** Thấy được trong log, cache, tài liệu và curl; dễ định tuyến tới code khác nhau. Mỗi major version là một API thứ hai phải giữ an toàn, kiểm thử và viết tài liệu, và client phải chuyển mọi lời gọi cùng lúc. Phù hợp nhất cho những lần thiết kế lại thật sự, hiếm khi xảy ra.",
            "**Version trong header hoặc media type (`Accept: application/vnd.codedev.v2+json`, hoặc một header version theo ngày).** URL giữ ổn định và client có thể chuyển từng endpoint một. Nó vô hình trong một URL thuần, cần `Vary` cho cache, và mọi client và công cụ đều phải nhớ gửi nó. Phù hợp nhất khi bạn cần nhiều version nhỏ của cùng các resource.",
            "**Không có version mới, tiến hóa bằng cách thêm vào.** Một `/v1` duy nhất chỉ lớn thêm: property mới, endpoint mới, và breaking change qua expand/contract với ngày deprecation và sunset. Rẻ nhất để vận hành, và đòi hỏi kỷ luật của bài 4.1 và 4.2: client bỏ qua key lạ, CI chặn breaking change ngoài kế hoạch, và việc gỡ bỏ chờ số liệu sử dụng.",
        ]),
        p("CodeDev chọn lựa chọn thứ ba bên trong một major version trong URL: `/v1` tiến hóa bằng cách thêm vào, còn `/v2` dành cho một lần thiết kế lại không thể làm tương thích. Một lần đổi tên như `rating` thành `averageRating` không phải là lý do để có `/v2`: expand/contract đã xử lý nó bằng một lần deploy, trong khi một `/v2` vẫn sẽ cần cùng ngày sunset cho `/v1`."),
        callout("info", "Khi nào hoàn toàn không cần version",
            "Một endpoint chỉ được web app của chính bạn dùng, deploy trong cùng pipeline, không cần version hay ngày sunset: hãy thay đổi client và server cùng lúc, với một bài kiểm thử end-to-end. Chính sách versioning và deprecation dành cho những client bạn không thể deploy."),

        h2("4. Chính sách deprecation và sunset"),
        p("Deprecation nói với client \"đừng dùng cái này nữa\"; sunset nói với họ \"từ ngày này nó có thể ngừng hoạt động\". Client cần tìm thấy cả hai ở bốn chỗ, vì mỗi client tìm ở một chỗ khác nhau:"),
        numbered([
            "**Tài liệu:** `deprecated: true` trên property, tham số hoặc operation (OpenAPI 3.1 hỗ trợ nó trên Schema, Parameter và Operation object), kèm phần thay thế và ngày trong description. Client được sinh ra sẽ đánh dấu các thành phần deprecated, nên lập trình viên thấy cảnh báo trong editor.",
            "**Các response:** header `Deprecation` và `Sunset`, cộng với `Link` có `rel=\"deprecation\"` (và tùy chọn `rel=\"sunset\"`) trỏ tới thông báo. `Sunset` được định nghĩa trong RFC 8594 và mang một HTTP-date. `Deprecation` được định nghĩa trong RFC 9745 (2025) dưới dạng `@` cộng số giây Unix; các hiện thực dựa trên bản nháp trước gửi `Deprecation: true`, nên hãy kiểm tra gateway của bạn và thư viện của client tạo ra và hiểu dạng nào.",
            "**Changelog:** mỗi thay đổi một mục, với ngày, cái gì thay đổi, dùng gì thay thế, và ngày sunset.",
            "**Liên hệ trực tiếp** với những client bạn biết: team mobile, đối tác có API key và địa chỉ liên hệ.",
        ]),
        code("text", `
HTTP/1.1 200 OK
Content-Type: application/json
Deprecation: @1792746000
Sunset: Mon, 30 Nov 2026 00:00:00 GMT
Link: <https://api.codedev.test/docs/changes/2026-10-course-dto>; rel="deprecation"`, "Headers on every course response until the contract step"),
        p("Bản thân chính sách nên ngắn gọn và cụ thể, để một pull request có thể được đối chiếu với nó:"),
        code("text", `
CodeDev API - deprecation policy
- Additive changes ship in /v1 without notice. Clients must ignore unknown properties.
- A breaking change in /v1 uses expand/contract: the old form stays, marked deprecated,
  with Deprecation, Sunset and Link headers and a changelog entry on the day it is deprecated.
- Minimum time to sunset: 90 days for endpoints used by partners; for our own mobile apps,
  until the minimum app version no longer reads the old form, and at least 14 days.
- Removal needs: the sunset date passed AND the access log shows the old form's clients
  below 1% of the endpoint's traffic for 7 days AND partners with API keys were contacted.`, "docs/api-deprecation-policy.md"),
        p("Điều kiện về mức sử dụng quan trọng vì chỉ một ngày sunset thì không thể biết ai vẫn đang gọi. Hãy ghi log danh tính client mà bạn có (API key, `User-Agent`, header `X-App-Version`) trên mọi request tới một endpoint deprecated hoặc có tham số deprecated, để quyết định gỡ bỏ là một truy vấn, không phải một phỏng đoán. API không thấy được client đọc những **field** nào của response; với các field, log theo phiên bản và liên hệ trực tiếp là bằng chứng."),

        challenge("chal_quiz_adp_431"),

        h2("5. Changelog và version của tài liệu"),
        p("`info.version` trong tài liệu là version của **tài liệu**, không phải của URL. Hãy tăng nó ở mọi thay đổi mà client có thể quan tâm, để một đối tác có thể nói \"chúng tôi dựng dựa trên 1.3.0\" và bạn có thể diff đúng bản đó. Một cách đánh số thực tế: minor cho phần thêm vào và deprecation mới, patch cho sửa description; một lần gỡ bỏ sau sunset là một lần tăng minor với mục changelog liên kết ngược về deprecation."),
        code("text", `
## 1.4.0 - 2026-10-23
Deprecated (sunset 2026-11-30): course.rating -> averageRating, course.instructor -> teacher,
  course.price (integer) -> priceAmount (decimal string). Headers: Deprecation, Sunset, Link.
Added: course.averageRating, course.teacher, course.priceAmount.

## 1.3.0 - 2026-10-15
Added: GET /v1/courses?level=... filter.`, "CHANGELOG-API.md"),
        p("Hãy sinh khung của mỗi mục từ diff tài liệu (chính diff mà CI chạy), rồi để con người viết phần \"cần làm gì\". Một changelog chỉ viết theo trí nhớ sẽ sót thay đổi; một changelog chỉ do công cụ sinh ra sẽ thiếu lý do."),

        h2("6. Contract test trong CI"),
        p("Mỗi lời hứa ở trên có một phép kiểm tra thất bại khi nó bị phá vỡ:"),
        bullets([
            "**Tài liệu đã commit khớp với code.** CI sinh lại `openapi.json` và thất bại nếu nó khác với file đã commit, để mọi thay đổi contract hiện ra trong review dưới dạng diff của tài liệu.",
            "**Không có breaking change ngoài kế hoạch.** Diff breaking change so với main và so với tài liệu đã deploy gần nhất (bài 4.2), có chặn, với cơ chế ghi đè có review đòi hỏi một thông báo deprecation.",
            "**Response khớp với tài liệu.** Bài kiểm thử tích hợp validate response thật dựa trên schema response của tài liệu; đây là thứ bắt được một mapper không khớp với decorator của nó.",
            "**Response vẫn khớp với những gì client cũ giải mã.** Schema của bên tiêu thụ, như schema khóa học của Android 3.8, ở lại trong repo cho tới bước contract (bài 4.1).",
            "**Deprecation được thông báo.** Một bài kiểm thử khẳng định rằng mọi operation hoặc schema được đánh dấu `deprecated` trong tài liệu đều có mục changelog và các route của nó gửi `Deprecation` và `Sunset`.",
        ]),

        h2("7. Cách kiểm chứng chính sách hoạt động"),
        bullets([
            "**Hỏi lại câu hỏi của đối tác.** Chỉ từ trang tài liệu, liệu ai đó có tìm ra `rating` đã bị deprecate, phần thay thế và ngày sunset của nó? Chỉ từ `curl -sI`? Chỉ từ changelog? Mỗi nguồn đều phải trả lời được.",
            "**Chạy truy vấn gỡ bỏ trước pull request contract.** Access log nhóm theo client cho dạng deprecated, trong 7 ngày gần nhất, đính kèm vào pull request.",
            "**Cố ý làm hỏng.** Gỡ `deprecated: true` khỏi `rating` trong một branch và xác nhận bài kiểm thử deprecation thất bại; đổi kiểu của một decorator mà không đổi mapper và xác nhận phép validate response thất bại.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Tin một tài liệu được sinh ra chỉ vì nó được sinh ra.** Nó mô tả decorator. Cách nhận ra: không bài kiểm thử nào validate response dựa trên nó.",
            "**Một major version mới cho mỗi thay đổi.** Cách nhận ra: `/v2` được mở cho một lần đổi tên hoặc một field mới; hãy kiểm tra xem expand/contract có làm được với một luồng code duy nhất không.",
            "**Deprecation chỉ tồn tại trong tài liệu.** Client không bao giờ mở lại tài liệu sẽ không bao giờ biết. Cách nhận ra: một property deprecated trong tài liệu, nhưng không có header `Deprecation`/`Sunset` và không có mục changelog.",
            "**Coi ngày sunset là ngày gỡ bỏ.** Cách nhận ra: một pull request gỡ bỏ không kèm truy vấn mức sử dụng; ngày đó là thời điểm sớm nhất có thể gỡ, không phải thời điểm gỡ tự động.",
            "**`info.version` không bao giờ thay đổi.** Cách nhận ra: cùng một chuỗi version qua các release có schema khác nhau; client không thể nói họ đã dựng dựa trên contract nào.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Tài liệu OpenAPI chỉ là contract nếu CI thất bại khi server không khớp với nó: sinh nó hoặc viết nó trước, và dù cách nào cũng validate response thật dựa trên nó.",
            "Ưu tiên tiến hóa bằng cách thêm vào với expand/contract bên trong một version; dùng version trong URL hoặc header cho những lần thiết kế lại không thể tương thích, và biết rằng mỗi version là một API nữa phải duy trì.",
            "Deprecate ở bốn chỗ (tài liệu, header, changelog, liên hệ trực tiếp), và chỉ gỡ bỏ sau ngày sunset và một lần kiểm tra mức sử dụng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OpenAPI Specification 3.1 (bản patch mới nhất 3.1.2) - spec.openapis.org/oas/v3.1.2",
            "RFC 8594: The Sunset HTTP Header Field - rfc-editor.org/rfc/rfc8594",
            "RFC 9745: The Deprecation HTTP Response Header Field - rfc-editor.org/rfc/rfc9745",
            "RFC 9110: HTTP Semantics (Vary, content negotiation) - rfc-editor.org/rfc/rfc9110",
            "Tài liệu NestJS: OpenAPI (Swagger) - docs.nestjs.com/openapi/introduction",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết chính sách deprecation của API",
            "Viết một chính sách deprecation và versioning dài một trang cho một API bạn đang làm: cái gì được tính là thêm vào, một breaking change được thông báo thế nào (tài liệu, header, changelog, liên hệ), thời gian tối thiểu đến sunset cho từng loại client, bằng chứng mức sử dụng cần có trước khi gỡ bỏ, và ai có thể phê duyệt một ngoại lệ. Sau đó lấy breaking change gần nhất mà team bạn đã phát hành và đối chiếu nó với chính sách của bạn, từng bước một."),
    ],
});
