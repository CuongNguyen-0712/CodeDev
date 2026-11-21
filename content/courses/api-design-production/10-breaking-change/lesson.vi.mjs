// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Đưa breaking change lên an toàn: field mà ứng dụng mobile vẫn còn đọc",
    description:
        "Một release \"đổi tên rating thành averageRating và dọn dẹp course DTO\" làm ứng dụng Android 3.8 crash trên mọi màn hình danh mục, trong khi mọi dashboard của API vẫn xanh. Hãy xử lý sự cố như người trực API: đọc release note, diff của mapper, báo cáo crash, log API theo phiên bản ứng dụng và diff OpenAPI, loại bỏ giả thuyết \"ứng dụng có bug khi parse\" và \"phát hành ứng dụng mới ngay hôm nay\", sửa bằng expand/contract (field cũ và mới song song, header Deprecation và Sunset, gỡ bỏ sau ngày sunset) và chứng minh bằng contract test dựa trên schema của client cũ.",

    scenario: {
        role: "Lập trình viên backend trực sự cố cho CodeDev API",
        problem:
            "Thứ Năm 22/10, 16:58. Team mobile đăng lên kênh sự cố: từ 16:44, ứng dụng Android crash ngay khi người học mở danh mục hoặc một trang khóa học. Báo cáo crash chỉ đến từ ứng dụng 3.8, phiên bản vẫn chiếm 40% người dùng Android; 3.9 và web app vẫn hoạt động. Các dashboard API của https://api.codedev.test không cho thấy gì bất thường: không có 5xx, độ trễ bình thường. Thay đổi API duy nhất hôm nay là release 2026.10.22-2 lúc 16:40, với ghi chú \"đổi tên `rating` thành `averageRating`, dọn dẹp course DTO\". Cơ chế chặn phiên bản tối thiểu của Play Store chưa thể buộc người dùng 3.8 cập nhật trong hai tuần nữa.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là tình huống của khóa học. Thay đổi trông vô hại khi review: một lần đổi tên mà team sản phẩm đã yêu cầu, cộng với việc sửa gọn vài tên field vốn luôn làm team khó chịu. Web app được cập nhật trong cùng pull request, các bài kiểm thử đều xanh, và lần deploy diễn ra lúc 16:40. Mười bốn phút sau, những báo cáo crash đầu tiên xuất hiện."),
        p("Trước khi thay đổi bất cứ thứ gì, hãy thu thập bằng chứng. Trong một sự cố breaking change, bằng chứng cho bạn biết hai điều bạn cần để sửa: **những client nào** bị ảnh hưởng, và **chính xác những phần nào** của contract mà chúng phụ thuộc. Đoán một trong hai điều đó sẽ cho bạn một bản sửa giúp được client này nhưng làm hỏng client khác."),

        h2("2. Bộ bằng chứng"),
        p("Năm bằng chứng được thu thập trong hai mươi phút đầu. Bài trắc nghiệm bên dưới gọi chúng theo chữ cái."),
        h3("A. Release note"),
        code("text", `
CodeDev API 2026.10.22-2 (Thu 22 Oct, 16:40)
- Course DTO cleanup: renamed \`rating\` to \`averageRating\` and \`instructor\` to \`teacher\`;
  \`price\` is now a decimal string.
- Web app 2026.10.22-2, deployed together with the API, reads the new fields.
- Android 3.9.0 (released 15 Oct) already accepts both the old and the new names.`, "#api-releases"),
        h3("B. Diff của mapper"),
        code("text", `
 export function toCourseDto(row: CourseRow): CourseDto {
   return {
     id: row.id,
     slug: row.slug,
     title: row.title,
-    rating: row.ratingAvg,
+    averageRating: row.ratingAvg,
     ratingCount: row.ratingCount,
-    instructor: { id: row.instructorId, name: row.instructorName },
+    teacher: { id: row.instructorId, name: row.instructorName },
-    price: row.priceVnd,
+    price: String(row.priceVnd),
   };
 }`, "src/courses/course.mapper.ts, PR #509 \"courses: clean up the course DTO\""),
        h3("C. Báo cáo crash từ ứng dụng Android"),
        code("text", `
Fatal Exception: kotlinx.serialization.MissingFieldException
Fields [rating, instructor] are required for type with serial name
'dev.codedev.api.CourseDto', but they were missing at path: $.items[0]
  at dev.codedev.catalog.CatalogRepository.load(CatalogRepository.kt:58)

App 3.8.2 (382): 1,912 crashes, 1,340 users      App 3.9.0 (390): 0 crashes`, "Crash reporting, CodeDev Android, since Thu 22 Oct 16:44"),
        p("Team mobile cũng gửi model mà 3.8 dùng để giải mã mọi khóa học:"),
        code("text", `
// app 3.8, dev/codedev/api/CourseDto.kt
@Serializable
data class CourseDto(
    val id: String,
    val slug: String,
    val title: String,
    val rating: Double?,          // nullable, but no default value: the key is required
    val ratingCount: Int,
    val instructor: InstructorDto,
    val price: Long,
)

private val json = Json { ignoreUnknownKeys = true }`, "Android 3.8 model (Kotlin)"),
        h3("D. Log API theo phiên bản ứng dụng"),
        code("text", `
GET /v1/courses*, Thu 22 Oct 16:40-17:20, grouped by X-App-Version
client              requests   2xx      same device again within 60 s
web 2026.10.22-2      48,210   99.98%    3%
android 3.9.0         21,804   99.97%    4%
android 3.8.2         14,390   99.98%   71%`, "API gateway access log"),
        h3("E. Diff OpenAPI"),
        code("text", `
GET /v1/courses 200  items[].rating         required property removed   BREAKING
GET /v1/courses 200  items[].instructor     required property removed   BREAKING
GET /v1/courses 200  items[].price          type integer -> string      BREAKING
GET /v1/courses 200  items[].averageRating  property added              safe
GET /v1/courses 200  items[].teacher        property added              safe
(the same 5 changes on GET /v1/courses/{slug})
Job result: 3 breaking changes - marked as warning, pipeline continued.`, "CI job \"api-contract\" (allow_failure: true) on release/2026.10.22-2"),

        h2("3. Đọc bằng chứng"),
        p("Viết một dòng cho mỗi bằng chứng, về những gì nó **cho thấy**:"),
        bullets([
            "**A** nêu ba thay đổi, không phải một: hai lần đổi tên và một lần đổi kiểu. Nó cũng liệt kê các client: web app thay đổi cùng API, Android 3.9 chấp nhận cả hai dạng, và không nói gì về 3.8.",
            "**B** xác nhận cả ba trong code. Không có gì được thêm cạnh các tên cũ: các field cũ đơn giản là biến mất, còn `price` giữ tên nhưng đổi kiểu.",
            "**C** cho thấy lỗi nằm ở **client**, trong lúc giải mã: kotlinx.serialization dừng lại vì thiếu hai key mà nó được bảo là bắt buộc. Model giải thích lý do: `rating` có thể là `null`, nhưng không có giá trị mặc định thì key của nó phải có mặt; `instructor` phải là một object. `ignoreUnknownKeys = true` là lý do các field **mới** không gây hại gì.",
            "**D** cho thấy server đã trả 2xx cho mọi client. Khác biệt duy nhất với 3.8 là 71% thiết bị quay lại trong vòng một phút: vòng lặp crash rồi mở lại của người dùng thật. Cảnh báo tỷ lệ lỗi trên API sẽ không bao giờ kích hoạt với loại sự cố này.",
            "**E** cho thấy CI job đã thấy cả ba breaking change trước khi deploy, và được cấu hình để báo chúng dưới dạng cảnh báo.",
        ]),

        h2("4. Giả thuyết: API đã phá vỡ một contract mà 3.8 vẫn dựa vào"),
        p("Hãy sắp xếp các sự kiện. Tài liệu OpenAPI được công bố trước release nói rằng mọi khóa học có một `rating` bắt buộc (số hoặc null), một object `instructor` bắt buộc và một `price` kiểu số nguyên. Android 3.8 được sinh ra từ contract đó và giải mã chính xác như vậy. Release 2026.10.22-2 đã gỡ hai property bắt buộc và đổi một kiểu, web app được cập nhật trong cùng lần deploy, và 3.9 đã được chuẩn bị từ trước. 3.8 là client duy nhất không ai cập nhật, và nó không thể được cập nhật bằng cách deploy."),
        p("Một giả thuyết tốt giải thích được mọi bằng chứng: crash chỉ xảy ra trên 3.8 (C), các dashboard xanh (D), thời điểm (16:44, bốn phút sau lần deploy trong A) và cảnh báo CI không ai đọc (E). Giả thuyết này làm được. Để ý rằng nó nêu **cả ba** thay đổi: exception liệt kê hai field bị thiếu, và việc đổi kiểu của `price` phá vỡ contract ngay cả khi một bộ giải mã cụ thể nào đó tình cờ chấp nhận một số nằm trong ngoặc kép."),
        h3("Loại bỏ những giả thuyết sai hấp dẫn"),
        bullets([
            "**\"Ứng dụng có bug khi parse JSON, nó nên coi field bị thiếu là null.\"** Contract nói các field này là bắt buộc, và 3.8 đã tin contract. Contract sinh ra là để vậy: một client phải tự phòng thủ trước việc bất kỳ field nào biến mất bất cứ lúc nào là một client không có contract. Và ngay cả một bản sửa ứng dụng hoàn hảo cũng chỉ đến được với những người dùng cài nó.",
            "**\"Roll forward: phát hành ứng dụng 3.10 ngay hôm nay.\"** Nó không giúp được ai vẫn đang dùng 3.8, và bằng chứng nói rằng team không thể buộc họ chuyển trong hai tuần. Ứng dụng mobile, desktop và các tích hợp đối tác là những client bạn không deploy: các phiên bản cũ vẫn được dùng trong nhiều tháng.",
            "**\"Revert API.\"** Hấp dẫn, và nó sửa được 3.8. Nhưng A nói web app giờ đọc `averageRating`, `teacher` và giá dạng chuỗi, nên chỉ revert API sẽ làm hỏng client lớn nhất trong D. Revert chỉ an toàn nếu mọi client đã thay đổi cùng release cũng quay lại cùng nó.",
        ]),
        callout("info", "Định luật Hyrum trong một sự cố",
            "Với đủ nhiều người dùng, mọi hành vi quan sát được của một API đều trở thành thứ mà ai đó phụ thuộc vào. Ở đây nó thậm chí không tinh vi: 3.8 phụ thuộc vào các field bắt buộc đã được ghi trong tài liệu. Ở những sự cố khác, đó là thứ tự field, một con số tình cờ là số nguyên, hay một danh sách tình cờ được sắp xếp. Hãy coi mọi thứ client nhìn thấy được là một phần của contract cho tới khi bạn có bằng chứng rằng không ai đọc nó."),

        h2("5. Cách sửa: expand, migrate, contract"),
        p("Expand/contract (còn gọi là parallel change) biến một breaking change thành một chuỗi thay đổi mà mỗi thay đổi đều tương thích với mọi client đang được dùng:"),
        numbered([
            "**Expand.** Response mang các field cũ với kiểu cũ của chúng **và** các field mới. `rating` và `averageRating` chứa cùng giá trị; `instructor` và `teacher` chứa cùng object. Một field không thể có hai kiểu, nên một lần đổi kiểu luôn trở thành một **tên mới**: `price` vẫn là số nguyên và dạng chuỗi đi vào `priceAmount`. Web app, được deploy cùng API, chuyển từ `price` sang `priceAmount` trong cùng lần deploy.",
            "**Thông báo.** Đánh dấu các field cũ `deprecated: true` trong tài liệu OpenAPI, viết mục changelog, và gửi header `Deprecation` và `Sunset` trên mọi response khóa học để client và log của chúng cũng thấy điều đó.",
            "**Migrate.** Phát hành ứng dụng 3.10 đọc các tên mới, nâng phiên bản tối thiểu khi hết hai tuần, và theo dõi log API theo `X-App-Version` cho tới khi lưu lượng của 3.8 xuống dưới ngưỡng đã thống nhất.",
            "**Contract.** Sau ngày sunset, và chỉ khi log đồng ý, gỡ các field cũ, contract test của chúng và các header trong một pull request.",
        ]),
        p("Hai header đến từ hai RFC. `Sunset` (RFC 8594) mang ngày mà sau đó phần bị deprecate được dự kiến sẽ ngừng hoạt động, dưới dạng HTTP-date. `Deprecation` (RFC 9745) mang ngày nó bị deprecate, dưới dạng structured date: `@` theo sau là số giây Unix. Các gateway và thư viện cũ hơn, viết theo các bản nháp trước, gửi `Deprecation: true` thay vào đó; hãy kiểm tra công cụ của client hiểu dạng nào. Với sự cố này, team đã chọn:"),
        code("text", `
HTTP/1.1 200 OK
Content-Type: application/json
Deprecation: @1792746000
Sunset: Mon, 30 Nov 2026 00:00:00 GMT
Link: <https://api.codedev.test/docs/changes/2026-10-course-dto>; rel="deprecation"`, "GET /v1/courses/api-design-production after the hotfix"),
        p("`@1792746000` là thứ Sáu 23/10, 09:00 UTC, buổi sáng thay đổi được thông báo. Ngày sunset không phải là đoán mò: nó nằm sau hai tuần mà cơ chế chặn phiên bản tối thiểu cần, cộng thêm thời gian cho những người chậm chân, và team đã thống nhất rằng bước contract còn cần log cho thấy 3.8 dưới 1% lưu lượng khóa học trong bảy ngày. Một ngày mà không kiểm tra mức sử dụng sẽ gỡ field khỏi những người vẫn đang dùng chúng; kiểm tra mức sử dụng mà không có ngày thì không bao giờ kết thúc."),
        p("Trong tài liệu OpenAPI, bước expand chỉ gồm các phần thêm vào cộng một cờ `deprecated`, chính vì thế nó tương thích:"),
        code("yaml", `
CourseDto:
  type: object
  required: [id, slug, title, rating, averageRating, ratingCount,
             instructor, teacher, price, priceAmount]
  properties:
    rating:
      type: [number, "null"]
      deprecated: true
      description: Use averageRating. Removed after 2026-11-30.
    averageRating:
      type: [number, "null"]
    instructor:
      $ref: "#/components/schemas/Person"
      deprecated: true
      description: Use teacher. Removed after 2026-11-30.
    teacher:
      $ref: "#/components/schemas/Person"
    price:
      type: integer
      deprecated: true
      description: Price in dong. Use priceAmount. Removed after 2026-11-30.
    priceAmount:
      type: string
      pattern: "^[0-9]+$"
      description: Price in dong as a decimal string.`, "openapi.yaml (OpenAPI 3.1), course schema after the hotfix"),
        p("Trong NestJS, các header thuộc về route, không thuộc về mapper: một interceptor trên courses controller đặt chúng trên mọi response khóa học, để không handler nào quên được. Các giá trị lấy từ cấu hình, nên các ngày tháng nằm ở một chỗ:"),
        code("typescript", `
// src/courses/deprecation.interceptor.ts
@Injectable()
export class CourseDtoDeprecationInterceptor implements NestInterceptor {
  constructor(private readonly config: DeprecationConfig) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = context.switchToHttp().getResponse<Response>();
    res.setHeader("Deprecation", this.config.courseDto.deprecation); // "@1792746000"
    res.setHeader("Sunset", this.config.courseDto.sunset);           // "Mon, 30 Nov 2026 00:00:00 GMT"
    res.setHeader("Link", \`<\${this.config.courseDto.notice}>; rel="deprecation"\`);
    return next.handle();
  }
}

// src/courses/courses.controller.ts
@Controller("v1/courses")
@UseInterceptors(CourseDtoDeprecationInterceptor)
export class CoursesController { /* ... */ }`, "NestJS interceptor (Express adapter)"),
        callout("warning", "Sao không version hóa endpoint?",
            "Một `/v2/courses` với dạng mới cũng đã tránh được crash, nhưng nó không loại bỏ công việc: /v1 vẫn phải phục vụ 3.8 cho tới cùng ngày sunset, và giờ hai route, hai bộ kiểm thử và hai tài liệu phải được giữ đồng bộ. Với việc đổi tên và đổi kiểu của vài field, expand/contract bên trong một phiên bản rẻ hơn. Bài 4.3 so sánh các lựa chọn versioning."),

        challenge("chal_quiz_adp_411"),

        h2("6. Thử thách: bản hotfix"),
        p("Thử thách cho bạn mapper như đã phát hành trong 2026.10.22-2 và hàm sẽ dựng các header deprecation. Hãy làm cho mọi response khóa học hoạt động với cả hai client, và gửi các header theo quy tắc trong phần mô tả, kể cả trường hợp chưa quyết định ngày sunset và trường hợp ngày được đề xuất quá sớm đối với người dùng 3.8."),
        p("Test runner đóng vai cả hai client: nó kiểm tra từng response so với những gì ứng dụng 3.8 giải mã và những gì web app giải mã, từng field một, trên các danh mục có tới vài trăm khóa học. Hãy chạy starter trước: output của nó là cùng bằng chứng với báo cáo crash, dưới dạng danh sách các khóa học thất bại."),
        challenge("chal_coding_adp_412"),

        h2("7. Cách kiểm chứng bản sửa"),
        p("\"Ứng dụng mở được trên điện thoại test của tôi\" chỉ kiểm tra một phiên bản trên một khóa học. Hãy kiểm chứng bằng các phép kiểm tra bao phủ mọi client và mọi response:"),
        bullets([
            "**Contract test cho từng client.** Giữ một JSON Schema của những gì mỗi client đang được dùng thực sự giải mã: viết nó từ model của 3.8, hoặc xuất nó từ phiên bản OpenAPI mà 3.8 được sinh ra, và lưu nó trong repo (`contracts/android-3.8/course.schema.json`). Validate các response thật của các endpoint khóa học dựa trên nó trong CI, bên cạnh schema hiện tại. Trên 2026.10.22-2, schema của 3.8 thất bại với mọi khóa học; sau bản hotfix cả hai đều đạt.",
            "**Diff OpenAPI, có chặn.** Job trong E đã thấy vấn đề và bị phớt lờ. Sau bản hotfix, diff so với release trước chỉ cho thấy các phần thêm vào và các cờ `deprecated`; hãy làm cho job đánh trượt pipeline khi có breaking change (bài 4.2).",
            "**Production sau khi deploy.** Báo cáo crash của 3.8 giảm về không, và cột \"cùng thiết bị quay lại trong 60 s\" của 3.8 trở về mức của các client khác.",
            "**Các header.** `curl -sI https://api.codedev.test/v1/courses/api-design-production` hiện `Deprecation`, `Sunset` và `Link` trên mọi route khóa học.",
        ]),
        code("typescript", `
// test/contract/courses.contract.spec.ts (Jest + Ajv 2020-12, against the app in memory)
import Ajv2020 from "ajv/dist/2020";
import request from "supertest";
import android38 from "../../contracts/android-3.8/course.schema.json";
import web from "../../contracts/web/course.schema.json";

const ajv = new Ajv2020({ allErrors: true });
const clients = { "android 3.8": ajv.compile(android38), web: ajv.compile(web) };
// app: the Nest application created in beforeAll with seeded courses (one without reviews, one free)

it.each(Object.entries(clients))("every course response decodes for %s", async (_, validate) => {
  const res = await request(app.getHttpServer()).get("/v1/courses?limit=100").expect(200);
  for (const course of res.body.items) {
    expect(validate(course) ? [] : validate.errors).toEqual([]);
  }
});`, "Contract test for every client in use"),

        h2("8. Lỗi thường gặp khi thay đổi một response"),
        bullets([
            "**Gọi một lần đổi tên là dọn dẹp.** Một lần đổi tên là một lần gỡ bỏ cộng một lần thêm vào, và việc gỡ bỏ là breaking. Cách nhận ra: trong diff, một dòng bị xóa khỏi response mapper hoặc DTO cùng với một dòng tương tự được thêm vào.",
            "**Đổi kiểu tại chỗ.** `price` từ số nguyên sang chuỗi, một id từ số sang chuỗi, một ngày từ timestamp sang text ISO: một field không thể phục vụ cả hai kiểu. Cách nhận ra: diff OpenAPI báo \"type changed\"; cách sửa luôn là một tên field mới.",
            "**Cập nhật những client bạn deploy và quên những client bạn không deploy.** Web app thay đổi cùng API; ứng dụng mobile, tích hợp đối tác và script thì không. Cách nhận ra: nhóm log API theo phiên bản client trước và sau thay đổi, và liệt kê mọi phiên bản có lưu lượng thật.",
            "**Gỡ field cũ chỉ dựa vào ngày.** Một ngày sunset là lời hứa với client, không phải bằng chứng là họ đã chuyển. Cách nhận ra: bước contract không kèm truy vấn nào trên log API; hãy yêu cầu một truy vấn cho thấy các client cũ đã dưới ngưỡng đã thống nhất.",
            "**Báo breaking change mà không chặn chúng.** E đã tồn tại và không ai đọc nó. Cách nhận ra: một contract job với `allow_failure: true`; hãy làm cho nó chặn và cho các ngoại lệ thật một cơ chế ghi đè tường minh, có review.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Một breaking change trong response biểu hiện thành crash ở client và dashboard API xanh. Hãy đọc báo cáo crash, log theo phiên bản client và diff contract cùng nhau để tìm ra client nào bị hỏng và chúng phụ thuộc vào field nào.",
            "Loại bỏ những cách sửa chỉ giúp một client: đổ lỗi cho ứng dụng, roll forward một ứng dụng mobile, revert API trong khi web app đã thay đổi.",
            "Expand/contract: phục vụ field cũ và mới song song (đổi kiểu thì đặt tên mới), thông báo bằng `deprecated`, `Deprecation` và `Sunset`, gỡ bỏ sau ngày sunset và một lần kiểm tra mức sử dụng, và giữ contract test cho từng client cho tới lúc đó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 8594: The Sunset HTTP Header Field - rfc-editor.org/rfc/rfc8594",
            "RFC 9745: The Deprecation HTTP Response Header Field - rfc-editor.org/rfc/rfc9745",
            "OpenAPI Specification 3.1.0, Schema Object (deprecated, type arrays) - spec.openapis.org/oas/v3.1.0",
            "Hướng dẫn kotlinx.serialization: optional and required properties, ignoreUnknownKeys",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết thông báo deprecation và dòng thời gian",
            "Viết thông báo mà team đăng trong changelog và gửi cho team mobile và các đối tác API: những gì thay đổi (mỗi field cũ và field thay thế của nó, kể cả lý do price có tên mới), từ khi nào các field cũ bị deprecate, ngày sunset, cách một client biết mình bị ảnh hưởng (header Deprecation và Sunset, các cờ deprecated trong OpenAPI), và hỏi ở đâu. Thêm một dòng thời gian có ngày tháng: bản hotfix, thông báo, release ứng dụng 3.10, thay đổi phiên bản tối thiểu, lần kiểm tra mức sử dụng trên log API cùng ngưỡng của nó, và pull request contract. Với mỗi ngày, nêu bằng chứng phải đúng trước khi bước đó diễn ra."),
    ],
});
