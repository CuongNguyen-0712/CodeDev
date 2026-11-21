// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Resource, method & URL bền vững",
    description:
        "Một ứng dụng admin cũ lưu khóa học bằng PUT và xóa mất điều kiện tiên quyết của 14 khóa học mà nó không biết tới, còn việc đổi tên một khóa học làm hỏng mọi deep link trên mobile vì API định danh khóa học bằng slug. Bạn sẽ học cách mô hình hóa CodeDev API thành các resource với id ổn định, quyết định enrollment là sub-resource hay resource cấp cao nhất, thiết kế các hành động không phải CRUD như \"publish\", giữ đúng lời hứa safe và idempotent của từng method, và chọn giữa PUT (thay thế) và PATCH với JSON merge patch (chỉ thay đổi những gì được gửi).",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (khóa học và enrollment)",
        problem:
            "Sáng thứ Hai, bốn giảng viên báo rằng khóa học của họ đã mất điều kiện tiên quyết và cài đặt chứng chỉ trong dịp cuối tuần. Audit log của https://api.codedev.test cho thấy 14 lời gọi PUT /courses/{id} từ admin-app/2.3, mỗi lời gọi để lại một khóa học có \"prerequisites\": [] và \"certificate\": false. Admin app 2.3 được release trước khi API thêm hai field đó; trình chỉnh sửa khóa học của nó nạp một khóa học, cho giảng viên sửa tiêu đề, rồi gửi lại các field nó biết. Cùng tuần đó, nhóm mobile báo rằng deep link tới một khóa học đã đổi tên trả về 404, vì GET /courses/{slug} tìm khóa học theo slug và slug thay đổi theo tiêu đề.",
    },

    content: [
        h2("1. Sự cố: một lần lưu xóa mất những gì nó không biết"),
        p("Admin app 2.3 có một trình chỉnh sửa khóa học đơn giản. Nó nạp khóa học, hiện một form với các field nó biết, và lưu lại toàn bộ form:"),
        code("typescript", `
// admin-app 2.3: course editor - written before "prerequisites" and "certificate" existed
type CourseForm = { title: string; description: string; level: "beginner" | "intermediate" | "advanced"; price: number };

async function saveCourse(id: string, form: CourseForm) {
  await api.put(\`/courses/\${id}\`, form);   // send the form as the course
}`, "admin-app/src/courses/save-course.ts"),
        p("API cài đặt `PUT` đúng như HTTP định nghĩa: body là toàn bộ trạng thái mới của khóa học. Field nào không có trong body sẽ bị đặt lại về giá trị mặc định. Khi release 2.4 của API thêm `prerequisites` và `certificate`, mọi client cũ dùng `PUT` trở thành client xóa chúng sau mỗi lần lưu. Không ai sửa admin app; ý nghĩa của nó thay đổi ngay dưới chân nó."),
        p("Báo cáo thứ hai có cùng gốc rễ: một URL không bền vững. API tìm khóa học theo slug (`/courses/http-basics`), và slug được suy ra từ tiêu đề. Khi giảng viên đổi tên khóa học thành \"HTTP Fundamentals\", slug trở thành `http-fundamentals`, và mọi link mà ứng dụng mobile đã lưu, chia sẻ hay cache bắt đầu trả về 404."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Đọc khóa học, lưu nó theo cách admin app 2.3 làm, rồi đọc lại. Chạy thử với API local có dữ liệu seed, không bao giờ với production:"),
        code("bash", `
curl -s https://api.codedev.test/courses/crs_42 -H "Authorization: Bearer $ADMIN_TOKEN"
{"id":"crs_42","slug":"http-basics","title":"HTTP Basics","level":"beginner","price":149000,
 "prerequisites":["crs_10"],"certificate":true,"status":"published"}

curl -s -X PUT https://api.codedev.test/courses/crs_42 -H "Authorization: Bearer $ADMIN_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"title":"HTTP Fundamentals","description":"...","level":"beginner","price":149000}'
{"id":"crs_42","slug":"http-fundamentals","title":"HTTP Fundamentals","level":"beginner","price":149000,
 "prerequisites":[],"certificate":false,"status":"published"}`, "terminal"),
        p("Response của `PUT` đã cho thấy thiệt hại: `prerequisites` và `certificate` trở về giá trị mặc định, và slug đã đổi. Sau đó hãy xem API được bố trí thế nào. NestJS in bảng route khi khởi động:"),
        code("text", `
[RoutesResolver] CoursesController {/courses}:
[RouterExplorer] Mapped {/courses, GET} route
[RouterExplorer] Mapped {/courses/:slug, GET} route
[RouterExplorer] Mapped {/courses/:id, PUT} route
[RouterExplorer] Mapped {/courses/publishCourse, POST} route
[RouterExplorer] Mapped {/courses/:id/enrollments, POST} route
[RoutesResolver] EnrollmentsController {/}:
[RouterExplorer] Mapped {/getUserEnrollments, GET} route
[RouterExplorer] Mapped {/enrollments/:id/delete, POST} route`, "API startup log"),
        p("Bảng này là contract của API, và nó chưa bao giờ được thiết kế: nó lớn dần theo từng ticket. Khóa học được định danh bằng slug ở route này và bằng id ở route kế tiếp. `publishCourse`, `getUserEnrollments` và `delete` đặt động từ vào những path vốn đã có method. Enrollment được tạo dưới một khóa học nhưng lại được liệt kê và xóa ở chỗ khác. Từng dòng đều chạy được; gộp lại, chúng buộc mọi client phải đoán."),

        h2("3. Ý tưởng cốt lõi: resource mà client có thể bám vào"),
        p("Resource là thứ mà client nhắc tới qua nhiều request: một khóa học, một bài học, enrollment của một người học, tiến độ của người học trên một bài học. Client lưu URL của nó trong cache, deep link, push notification, hàng đợi offline và bookmark. Vì vậy thuộc tính đầu tiên của một URL tốt không phải là sự thanh lịch; mà là **năm sau nó vẫn trỏ tới đúng thứ đó**."),
        h3("Định danh: id trong URL, tên là thuộc tính"),
        bullets([
            "**Định danh bằng một id không bao giờ thay đổi** (`/courses/crs_42`). Tiêu đề, slug hay email là giá trị mà chủ sở hữu có thể sửa; id thì không. Slug vẫn là một field của khóa học, và web app vẫn có thể hiện nó trong URL riêng của mình cho công cụ tìm kiếm.",
            "**Tìm theo thuộc tính bằng query**, không phải bằng một dạng path thứ hai: `GET /courses?slug=http-basics` trả về một danh sách có không hoặc một khóa học. Giữ các slug cũ trong một bảng lịch sử để web app có thể redirect một khóa học đã đổi tên thay vì hiện 404.",
            "**Danh từ số nhiều cho collection**, id cho một phần tử: `/courses`, `/courses/crs_42`. Chữ thường, gạch nối giữa các từ (`/learning-paths`). Id mờ có tiền tố (`crs_`, `enr_`, `usr_`) giúp log dễ đọc và ngăn client đoán rằng id là tuần tự.",
        ]),
        h3("Sub-resource hay cấp cao nhất: enrollment nằm ở đâu?"),
        p("Một enrollment liên kết một người học và một khóa học. Nó có thể nằm ở `/courses/{courseId}/enrollments`, ở `/users/{userId}/enrollments`, hoặc ở `/enrollments`. Hãy hỏi ba câu:"),
        numbered([
            "**Nó có định danh riêng không?** Một enrollment có id, trạng thái, giao dịch mua và ngày hoàn thành. Các resource khác trỏ tới nó (chứng chỉ, hoàn tiền). Vậy nó xứng đáng có URL riêng: `/enrollments/enr_901`.",
            "**Nó có luôn được truy cập qua một parent duy nhất không?** Enrollment được liệt kê theo người học (\"khóa học của tôi\") và theo khóa học (\"ai đã đăng ký\" cho giảng viên). Hai parent có quyền ngang nhau là dấu hiệu của một resource cấp cao nhất có bộ lọc: `GET /enrollments?courseId=crs_42`.",
            "**Lồng nhau có thêm một phép kiểm tra bạn cần không?** `/courses/{courseId}/lessons` là một sub-resource tốt: một bài học thuộc đúng một khóa học, danh sách được sắp thứ tự trong đó, và path biến \"các bài học của khóa học này\" thành một truy vấn. Chỉ lồng một cấp, và chỉ để thể hiện quyền sở hữu.",
        ]),
        p("Với CodeDev, điều đó cho ra `POST /enrollments`, `GET /enrollments/{id}`, `GET /enrollments?courseId=...` cho giảng viên, và alias tiện lợi `GET /me/enrollments` cho người học đã đăng nhập. `/me` không phải động từ: nó là một resource có định danh là chính bên gọi, và nó giúp mọi client không phải đặt user id của mình vào URL."),
        h3("Hành động không phải CRUD: publish"),
        p("Xuất bản một khóa học không phải là \"đặt status thành published\". Nó kiểm tra khóa học có bài học, có giá và ảnh bìa, ghi `publishedAt`, đưa khóa học vào tìm kiếm và thông báo cho người học trong danh sách chờ. Có ba thiết kế phổ biến:"),
        bullets([
            "**`PATCH /courses/{id}` với `{ \"status\": \"published\" }`.** Ổn khi thay đổi thực sự chỉ là một field không có quy tắc hay tác dụng phụ. Ở đây nó giấu một workflow bên trong một lần cập nhật: mọi handler `PATCH` giờ phải nhận ra thay đổi status và chạy các quy tắc xuất bản, và một form admin gửi lại `status` có thể vô tình kích hoạt chúng.",
            "**`POST /courses/{id}/publish`.** Một action sub-resource: một URL, một bộ quy tắc, một quyền (`course:publish`), và method nói rằng có điều gì đó xảy ra. Một hành động thực sự xứng đáng có động từ trong path. Đây là cách CodeDev dùng.",
            "**`POST /courses/{id}/publications`.** Mô hình hóa hành động thành resource khi bạn cần lịch sử của nó: ai đã xuất bản, khi nào, phiên bản nào. Phải làm nhiều hơn; đáng làm khi audit trail là yêu cầu bắt buộc.",
        ]),
        p("Hãy làm cho hành động idempotent ngay từ thiết kế dù nó dùng `POST`: xuất bản một khóa học đã được xuất bản không thay đổi gì và trả về `200` cùng khóa học. Khi đó một lần publish được thử lại sau timeout là vô hại, và đó chính xác là điều client cần khi mạng không ổn định."),
        h3("Safe và idempotent: những lời hứa mà bảng route đưa ra"),
        p("RFC 9110 định nghĩa `GET`, `HEAD`, `OPTIONS` và `TRACE` là **safe** (client không yêu cầu thay đổi gì) và `PUT` và `DELETE`, cùng các method safe, là **idempotent** (gửi request hai lần có cùng tác động dự định lên server như gửi một lần). Đây là những lời hứa mà phần mềm khác dựa vào để hành động: trình duyệt và link preview prefetch các URL `GET`, proxy và HTTP client có thể thử lại request idempotent khi kết nối bị ngắt, và crawler đi theo link. Ba chi tiết quan trọng trong thiết kế API:"),
        bullets([
            "**Idempotent nói về trạng thái, không phải response.** Lần `DELETE /enrollments/enr_901` thứ hai có thể trả về `404` hoặc `204`; dù sao enrollment cũng đã mất. Lần `PUT` thứ hai ghi lại cùng các giá trị.",
            "**Log và metric không phải là \"thay đổi\".** Một `GET` ghi một dòng access log vẫn là safe. Một `GET /lessons/{id}?markViewed=1` ghi tiến độ thì không, và prefetch sẽ đánh dấu những bài học người học chưa từng mở.",
            "**`POST` và `PATCH` không hứa gì cả.** `POST /enrollments` hai lần có thể tạo hai enrollment; một `PATCH` nói \"cộng 10 điểm\" sẽ cộng 20. Bạn có thể làm một endpoint cụ thể trở nên idempotent (publish ở trên, idempotency key trong bài 3.1), nhưng bạn phải nói rõ điều đó trong contract của nó.",
        ]),
        h3("PUT thay thế, PATCH thay đổi"),
        p("Sự cố chính là khác biệt giữa hai method này. `PUT` gửi **toàn bộ resource theo những gì client biết**. Điều đó đúng khi client sở hữu toàn bộ trạng thái: cài đặt thông báo của một người học, bản ghi tiến độ của một bài học. Nó rủi ro khi resource có thêm field theo thời gian và client cũ vẫn tiếp tục lưu nó, vì server không phân biệt được \"client đặt field này thành rỗng\" với \"client chưa từng biết tới nó\"."),
        p("`PATCH` chỉ gửi **phần thay đổi**. Định dạng patch đơn giản nhất là JSON Merge Patch (RFC 7396, media type `application/merge-patch+json`): patch trông giống resource, và server merge nó theo các quy tắc sau:"),
        bullets([
            "Một member có trong patch thay thế giá trị hiện tại; một member vắng mặt được giữ nguyên.",
            "Một member đặt thành `null` sẽ xóa member đó (hoặc đặt lại về giá trị mặc định, với field mà schema của bạn bắt buộc).",
            "Object được merge theo từng member, một cách đệ quy. **Mảng không được merge**: một patch có `\"tags\": [\"http\"]` thay thế toàn bộ mảng.",
        ]),
        p("Vì hai quy tắc cuối, merge patch không thể đặt một giá trị thành `null` hay thêm một phần tử vào mảng. Khi cần điều đó, hãy dùng JSON Patch (RFC 6902, `application/json-patch+json`), với các thao tác (`add`, `remove`, `replace`, `test`) làm được cả hai, hoặc một sub-resource chuyên dụng như `POST /courses/{id}/tags`."),
        h3("Khi nào không nên"),
        bullets([
            "**Không phải mỗi bảng một resource.** `course_prices` và `course_covers` là chi tiết lưu trữ. Client thấy một khóa học có giá và ảnh bìa.",
            "**Không phải cái gì cũng REST.** Chấm một bài nộp hay xuất một báo cáo là một lệnh; một `POST /submissions` hoặc `POST /reports` rõ ràng tốt hơn là ép nó thành một lần cập nhật giả vờ.",
            "**Không phải chỗ nào cũng `PATCH`.** Với một resource nhỏ mà client sở hữu hoàn toàn và luôn gửi nguyên vẹn (cài đặt, bản ghi tiến độ), `PUT` đơn giản hơn và idempotent thật sự.",
        ]),

        h2("4. Ví dụ minh họa: courses controller sau khi sửa"),
        p("Bảng route mới, như NestJS ghi log lúc khởi động. Mọi path là danh từ hoặc id, và động từ duy nhất là một hành động thực sự:"),
        code("text", `
Mapped {/courses, GET} route                 list (filters: ?slug=, ?status=)
Mapped {/courses, POST} route                create -> 201 + Location
Mapped {/courses/:courseId, GET} route
Mapped {/courses/:courseId, PATCH} route     application/merge-patch+json
Mapped {/courses/:courseId/publish, POST} route
Mapped {/courses/:courseId/lessons, GET} route
Mapped {/enrollments, POST} route
Mapped {/enrollments, GET} route             ?courseId= (instructors)
Mapped {/enrollments/:enrollmentId, GET} route
Mapped {/enrollments/:enrollmentId, DELETE} route
Mapped {/me/enrollments, GET} route`, "API startup log"),
        p("Controller giữ các quyết định HTTP ở một chỗ. `PATCH` từ chối mọi media type khác, nên một client gửi JSON thường không thể bị nhầm là merge patch:"),
        code("typescript", `
// courses/courses.controller.ts
@Controller("courses")
export class CoursesController {
  constructor(private readonly courses: CoursesService) {}

  @Get(":courseId")
  get(@Param("courseId") courseId: string) {
    return this.courses.get(courseId);
  }

  @Patch(":courseId")
  @Header("Accept-Patch", "application/merge-patch+json")
  update(
    @Param("courseId") courseId: string,
    @Headers("content-type") contentType: string | undefined,
    @Body() patch: unknown,
  ) {
    if (!contentType?.startsWith("application/merge-patch+json")) {
      throw new UnsupportedMediaTypeException("Send a JSON merge patch (application/merge-patch+json).");
    }
    return this.courses.update(courseId, patch);
  }

  @Post(":courseId/publish")
  @HttpCode(200)                       // publishing twice is a no-op, not a new resource
  publish(@Param("courseId") courseId: string) {
    return this.courses.publish(courseId);
  }
}`, "courses.controller.ts"),
        p("Mặc định Express chỉ parse `application/json`, nên body merge-patch sẽ tới nơi dưới dạng `undefined`. Hãy đăng ký JSON parser cho cả hai type trong `main.ts`:"),
        code("typescript", `
// main.ts
import { json, urlencoded } from "express";

const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
app.use(json({ type: ["application/json", "application/merge-patch+json"], limit: "100kb" }));
app.use(urlencoded({ extended: false }));`, "main.ts"),
        p("Bản thân phép merge chỉ là vài dòng TypeScript thuần, thuật toán từ RFC 7396. Service merge, rồi validate **kết quả** theo toàn bộ schema của khóa học, nên một patch không thể xóa một field bắt buộc hay đặt một field mà bên gọi không được phép đổi (`id`, `ownerId`, `status`):"),
        code("typescript", `
// common/merge-patch.ts
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export function applyMergePatch(target: Json, patch: Json): Json {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return patch; // replace
  const isObject = target !== null && typeof target === "object" && !Array.isArray(target);
  const result: { [key: string]: Json } = isObject ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key];                       // null removes
    else result[key] = applyMergePatch(result[key] ?? null, value);
  }
  return result;
}

// courses/courses.service.ts
async update(courseId: string, patch: unknown): Promise<Course> {
  const course = await this.repo.get(courseId);                  // throws CourseNotFound
  const editable = pick(course, EDITABLE_FIELDS);                // title, description, level, price, prerequisites, certificate, tags
  const merged = applyMergePatch(editable, patch as Json);
  const changes = await parseCourseEdit(merged);                 // validates the whole result, rejects unknown fields
  return this.repo.save({ ...course, ...changes });
}

async publish(courseId: string): Promise<Course> {
  const course = await this.repo.get(courseId);
  if (course.status === "published") return course;              // same request, same state
  const missing = missingForPublish(course);                     // lessons, price, cover
  if (missing.length > 0) throw new NotReadyToPublish(courseId, missing);
  return this.repo.save({ ...course, status: "published", publishedAt: this.clock.now() });
}`, "merge-patch.ts, courses.service.ts"),
        p("Không thể sửa admin app 2.3 chỉ sau một đêm trên máy của mọi giảng viên, nên API giữ `PUT /courses/{id}` cho nó trong một giai đoạn deprecation, nhưng cài đặt an toàn: các field không có trong request giữ giá trị hiện tại, và response mang header `Deprecation`. Đó là một lớp tương thích cho client cũ, không phải thiết kế để sao chép; bài 4.1 chỉ cách loại bỏ nó."),

        challenge("chal_quiz_adp_111"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Unit test phép merge bằng chính các ví dụ của RFC.** RFC 7396 liệt kê các bộ ba target, patch và kết quả trong phụ lục; hãy đưa chúng vào một table test. Thêm cả sự cố: một patch chỉ có `title` phải giữ nguyên `prerequisites` và `certificate` y như trước.",
            "**Phát lại sự cố từ đầu tới cuối.** Gửi body của admin app 2.3 bằng `PATCH` và `Content-Type: application/merge-patch+json`, rồi `GET` khóa học: điều kiện tiên quyết vẫn là `[\"crs_10\"]`. Gửi cùng body với `Content-Type: application/json`: câu trả lời là `415 Unsupported Media Type` và không có gì thay đổi.",
            "**Lint bảng route trong một bài kiểm thử.** Tạo tài liệu OpenAPI bằng `SwaggerModule.createDocument` trong một e2e test và kiểm tra từng đoạn path: một tham số `{id}`, một danh từ số nhiều viết thường, `me`, hoặc một hành động trong một allowlist ngắn (`publish`, `archive`). Một `getUserEnrollments` mới sẽ làm build thất bại thay vì tới được client.",
            "**Đổi tên một khóa học trên staging và mở một link cũ.** URL API dựa trên id vẫn trả về `200`; URL slug của web app redirect dựa trên lịch sử slug.",
        ]),
        code("typescript", `
// test/routes.e2e-spec.ts - every new path follows the naming rules
const ACTIONS = new Set(["publish", "archive"]);
const document = SwaggerModule.createDocument(app, new DocumentBuilder().build());

for (const path of Object.keys(document.paths)) {
  for (const segment of path.split("/").filter(Boolean)) {
    const ok = /^\\{\\w+\\}$/.test(segment) || segment === "me" || ACTIONS.has(segment) || /^[a-z]+(-[a-z]+)*s$/.test(segment);
    expect({ path, segment, ok }).toEqual({ path, segment, ok: true });
  }
}`, "routes.e2e-spec.ts"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**`PUT` với body mà client dựng từ một form cũ.** Mọi field được thêm sau đó đều bị mọi client cũ âm thầm đặt lại. Cách nhận ra: tìm `put(` trong code client và so các field chúng gửi với schema hiện tại, hoặc xem audit log nơi các field thay đổi trong những lần cập nhật không hề nhắc tới chúng.",
            "**Natural key trong URL.** Slug, email và tiêu đề thay đổi; link chứa chúng sẽ hỏng. Cách nhận ra: route có `:slug`, `:email` hoặc `:name`, và các lỗi 404 có path khớp với một giá trị cũ trong database.",
            "**Động từ cho những gì method đã nói.** `POST /enrollments/{id}/delete`, `GET /getUserEnrollments`. Client không đoán được chúng và proxy không suy luận được về chúng. Cách nhận ra: dùng route lint ở trên.",
            "**Tác dụng phụ trên `GET`.** `GET /lessons/{id}?markViewed=1` bị kích hoạt bởi prefetch, link preview và crawler. Cách nhận ra: service được gọi từ handler `@Get()` có ghi vào database, và các dòng tiến độ cho những bài học người học chưa từng mở.",
            "**Coi mảng trong merge patch là phép merge.** `{ \"tags\": [\"http\"] }` thay thế toàn bộ tag. Cách nhận ra: một client chỉ gửi tag mới, và các báo lỗi kiểu \"các tag khác của tôi biến mất\".",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "URL là contract mà client giữ trong nhiều năm: định danh resource bằng id ổn định, dùng danh từ số nhiều, tìm theo các thuộc tính khác bằng query parameter, và chỉ lồng nhau khi có quyền sở hữu thực sự; enrollment, với hai parent và định danh riêng, là resource cấp cao nhất.",
            "Method mang theo những lời hứa mà trình duyệt, proxy và cơ chế thử lại dựa vào: giữ `GET` không có tác dụng phụ, chỉ dùng động từ trong path cho một hành động thực sự như `publish`, và thiết kế hành động đó để lặp lại cũng vô hại.",
            "`PUT` thay thế toàn bộ resource và biến mọi client cũ thành client xóa field mới; các chỉnh sửa từ form thuộc về `PATCH` với JSON merge patch, được validate toàn bộ sau khi merge, và nhớ rằng `null` thì xóa còn mảng thì bị thay thế.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9110, HTTP Semantics: mục 9.2 (safe and idempotent methods), 9.3.4 (PUT), 15.5.16 (415 Unsupported Media Type) - rfc-editor.org/rfc/rfc9110",
            "RFC 5789, PATCH Method for HTTP; RFC 7396, JSON Merge Patch; RFC 6902, JavaScript Object Notation (JSON) Patch",
            "Tài liệu NestJS: Controllers (route decorator, @HttpCode, @Header) - docs.nestjs.com/controllers",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "In bảng route của API của bạn và xếp mỗi dòng vào một trong ba nhóm: resource, hành động, hoặc tai nạn đặt tên. Với mỗi tai nạn, viết route thay thế theo kiểu resource và thời gian route cũ phải được giữ lại cho các client hiện có. Sau đó thêm bài kiểm thử route lint và bảng ví dụ RFC 7396 vào bộ kiểm thử của bạn."),
    ],
});
