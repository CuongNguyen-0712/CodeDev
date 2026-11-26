// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Phá vỡ phụ thuộc vòng giữa courses và enrollments",
    description:
        "Một bản release thêm phép kiểm tra khóa tiên quyết không bao giờ khởi động được: các pod mới crash ngay khi boot với \"Nest cannot create the EnrollmentModule instance\", vì CourseModule và EnrollmentModule giờ import lẫn nhau. Bạn sẽ xử lý sự cố như kỹ sư trực: đọc boot log, diff của PR, đồ thị phụ thuộc và dòng thời gian, đưa ra giả thuyết, loại trừ công cụ build và forwardRef(), chọn một cấu trúc trong đó phụ thuộc chỉ đi một chiều, và chứng minh nó bằng một bài kiểm thử boot và một phép kiểm tra vòng phụ thuộc trong CI.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev",
        problem:
            "Thứ Hai 09:31. Lần deploy release 2026.10.26-2 của https://api.codedev.test bị kẹt: mọi pod mới thoát một giây sau khi khởi động, Kubernetes báo CrashLoopBackOff, và các pod cũ tiếp tục phục vụ traffic. Release chỉ chứa một tính năng, PR #731 \"enrollments: block enrolling before prerequisites are completed\", và CI đều xanh: lint, tsc và 214 unit test. Boot log nói Nest không tạo được instance EnrollmentModule.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là kịch bản của khóa học. Mỗi bài học đến giờ đều thêm một ranh giới: module theo domain, provider được inject qua constructor, export nói rõ module khác được dùng gì. Sự cố này là điều xảy ra khi hai trong số các ranh giới đó bắt đầu dựa vào nhau. Chưa có gì hỏng trên production, vì các pod cũ vẫn phục vụ, nhưng release bị chặn và bản sửa tiếp theo không thể ra được cho đến khi ứng dụng boot lại được."),
        p("Bản thân tính năng nhỏ và đúng. Trước PR #731, ai cũng có thể đăng ký học **NestJS Modular Monolith** mà chưa học xong **NestJS Fundamentals**. PR khiến `EnrollmentService.enroll()` đọc khóa học, duyệt qua `prerequisites` của nó và từ chối lượt đăng ký học nếu một khóa trong đó chưa hoàn thành. Để đọc khóa học, nó cần `CourseService`, nằm trong `CourseModule`."),
        p("Giống các bài học về sự cố khác, hãy kìm ý muốn sửa ngay. Bằng chứng còn cho bạn biết bản sửa phải giữ lại những gì, và làm sao bạn biết nó đã có tác dụng."),

        h2("2. Bộ bằng chứng"),
        p("Kỹ sư trực đã thu thập bốn bằng chứng trong mười lăm phút đầu. Bài trắc nghiệm nhắc đến chúng theo chữ cái."),
        h3("A. Boot log của một pod bị crash"),
        code("text", `
$ kubectl logs deploy/api --previous
[Nest] 1  - 10/26/2026, 9:31:42 AM     LOG [NestFactory] Starting Nest application...
[Nest] 1  - 10/26/2026, 9:31:42 AM   ERROR [ExceptionHandler] Nest cannot create the EnrollmentModule instance.
The module at index [0] of the EnrollmentModule "imports" array is undefined.

Potential causes:
- A circular dependency between modules. Use forwardRef() to avoid it. Read more: https://docs.nestjs.com/fundamentals/circular-dependency
- The module at index [0] is of type "undefined". Check your import statements and the type of the module.

Scope [AppModule -> CourseModule]`, "release 2026.10.26-2, every new pod"),
        h3("B. PR đã thêm import thứ hai"),
        code("text", `
--- a/src/enrollments/enrollment.module.ts
+++ b/src/enrollments/enrollment.module.ts
 import { Module } from "@nestjs/common";
+import { CourseModule } from "../courses/course.module";
 import { EnrollmentRepository } from "./enrollment.repository";
 import { EnrollmentService } from "./enrollment.service";

 @Module({
+  imports: [CourseModule],
   providers: [EnrollmentRepository, EnrollmentService],
   exports: [EnrollmentService],
 })
 export class EnrollmentModule {}

--- a/src/enrollments/enrollment.service.ts
+++ b/src/enrollments/enrollment.service.ts
 @Injectable()
 export class EnrollmentService {
-  constructor(private readonly enrollments: EnrollmentRepository) {}
+  constructor(
+    private readonly enrollments: EnrollmentRepository,
+    private readonly courses: CourseService,
+  ) {}

   async enroll(userId: string, courseId: string): Promise<void> {
+    const course = await this.courses.getCourse(courseId);
+    for (const required of course.prerequisites) {
+      const done = await this.enrollments.find(userId, required);
+      if (!done?.completedAt) throw new PrerequisiteNotMetError(courseId, required);
+    }
     ...`, "PR #731 \"enrollments: block enrolling before prerequisites are completed\""),
        h3("C. Đồ thị phụ thuộc"),
        code("text", `
$ npx madge --circular --extensions ts src/
Processed 64 files

Found 2 circular dependencies!

1) courses/course.module.ts > enrollments/enrollment.module.ts
2) courses/course.service.ts > enrollments/enrollment.service.ts

Module imports (from the @Module decorators):
AppModule        -> CourseModule, EnrollmentModule
CourseModule     -> EnrollmentModule    (since PR #702, catalog learner counts)
EnrollmentModule -> CourseModule        (since PR #731, prerequisite check)

Calls across the two modules:
CourseService.catalog()     -> EnrollmentService.countLearners(courseId)   read
EnrollmentService.enroll()  -> CourseService.getCourse(courseId)           read`, "graph listing, main at 9:40"),
        h3("D. Dòng thời gian"),
        code("text", `
Oct 21 15:02  PR #702 merged: the catalog shows how many learners each course has.
              CourseModule imports EnrollmentModule. Deploy OK.
Oct 26 09:12  PR #731 merged: prerequisite check. CI green: lint, tsc, 214 unit tests
              (services built with new and fake repositories).
Oct 26 09:31  Deploy 2026.10.26-2 starts. New pods exit on boot (log A): CrashLoopBackOff.
              Old pods keep serving.
Oct 26 09:38  Hotfix attempt on staging: imports: [forwardRef(() => CourseModule)] in
              EnrollmentModule. New boot error:
              Nest can't resolve dependencies of the EnrollmentService (EnrollmentRepository, ?).
              Please make sure that the argument dependency at index [1] is available in the
              EnrollmentModule context.
Oct 26 09:44  Hotfix abandoned. Release 2026.10.26-2 rolled back and paused.`, "incident channel, summarised"),

        h2("3. Đọc bằng chứng"),
        p("Viết một dòng cho mỗi bằng chứng về những gì nó **cho thấy**, không phải những gì bạn chờ đợi:"),
        bullets([
            "**A** thất bại khi Nest đang *quét* các module, trước khi bất kỳ provider nào được tạo. `Scope [AppModule -> CourseModule]` là đường đi Nest đã theo: nó đang đọc các import của `CourseModule`, tới `EnrollmentModule`, và thấy phần tử đầu tiên trong `imports` của `EnrollmentModule` là `undefined`.",
            "**B** thêm đúng phần tử đó: `imports: [CourseModule]` ở vị trí 0, và một tham số constructor có kiểu `CourseService`.",
            "**C** cho thấy một vòng ở hai cấp: các file module import lẫn nhau, và các file service import lẫn nhau. Nó cũng cho thấy thứ gì vượt qua ranh giới: hai thao tác **đọc**, số người học theo một chiều và dữ liệu khóa học theo chiều kia.",
            "**D** cho thấy CI không nhận ra vòng này: chưa bài kiểm thử nào dựng đồ thị module thật. Nó cũng cho thấy một nửa `forwardRef()` không sửa được việc boot; nó chỉ chuyển lỗi từ module sang tham số constructor.",
        ]),

        h2("4. Giả thuyết: hai module cần đến nhau"),
        p("Vì sao `CourseModule` lại là `undefined`, trong khi nó rõ ràng được export từ `course.module.ts`? Hãy theo dõi cách Node tải các file, từng `import` một:"),
        numbered([
            "`app.module.ts` import `course.module.ts`. Node bắt đầu chạy file đó.",
            "Dòng đầu tiên của nó import `enrollment.module.ts`, nên Node tạm dừng `course.module.ts` và chạy `enrollment.module.ts`.",
            "File đó import `course.module.ts`. Node thấy file này đang được tải dở và trả về những gì nó có đến lúc đó: không có gì, vì `export class CourseModule` chưa chạy.",
            "`@Module({ imports: [CourseModule] })` được đánh giá với `CourseModule === undefined`. Decorator lưu lại `[undefined]`.",
            "Sau đó, Nest quét các module và báo \"the module at index [0] of the EnrollmentModule imports array is undefined\".",
        ]),
        p("Các bước này mô tả một dự án được biên dịch sang CommonJS, đó là thứ CodeDev API dùng và là mặc định của các dự án Nest từ lâu (các phiên bản Nest CLI mới hơn cũng có thể dựng sẵn dự án ES module). Trong một bản build ES module, cùng vòng đó thất bại sớm hơn một bước, với `ReferenceError: Cannot access 'CourseModule' before initialization`. Thông báo khác; nguyên nhân và cách sửa như nhau."),
        p("Điều tương tự xảy ra với các kiểu tham số constructor mà Nest đọc để inject `CourseService`, đó là lý do bản hotfix trên staging ở D vẫn thất bại với `?` ở index [1]: `forwardRef()` trên import sửa được `undefined` thứ nhất, không sửa được cái thứ hai. Giả thuyết giải thích được cả bốn bằng chứng: **kể từ PR #731, CourseModule và EnrollmentModule phụ thuộc lẫn nhau, ở cấp module và ở cấp service.** Lỗi là cách runtime nói rằng một trong hai phải tồn tại trước, và không cái nào làm được."),
        h3("Loại trừ những giả thuyết sai hấp dẫn"),
        bullets([
            "**\"Do công cụ build.\"** Chuyển sang SWC hay webpack, hoặc sắp xếp lại các import trong `app.module.ts`, chỉ đổi bên nào được tải trước, nên lỗi gọi tên module bên kia. madge (C) tìm ra vòng trong các file nguồn, trước mọi bản build. Vòng nằm trong thiết kế.",
            "**\"forwardRef() sửa được.\"** Với `forwardRef()` trên cả hai module và cả hai tham số constructor, ứng dụng boot được. Hai tính năng vẫn cần đến nhau: không cái nào kiểm thử, suy luận hay tách ra riêng được, và import tiếp theo được thêm vào bên nào cũng có thể mang lỗi quay lại dưới một hình dạng mới. Tài liệu của Nest nói nên tránh phụ thuộc vòng khi có thể; `forwardRef()` là lối thoát cho khi không thể tránh. Codebase này cấm nó trong các quy tắc kiến trúc.",
            "**\"Gộp hai module lại.\"** Một `CatalogModule` chứa cả hai service cũng không boot tốt hơn: các service vẫn inject lẫn nhau, và giờ Nest báo một phụ thuộc vòng giữa các provider. Gộp chỉ đúng khi hai tính năng thực sự là một domain luôn thay đổi cùng nhau, và đó là một quyết định thiết kế, không phải một bản sửa sự cố.",
        ]),

        h2("5. Ý tưởng cốt lõi: phụ thuộc chỉ đi một chiều"),
        p("Một modular monolith giữ được khả năng thay đổi vì bạn có thể đọc các module của nó như một đồ thị không có vòng lặp: một module chỉ phụ thuộc vào các module **bên dưới** nó, nên bạn có thể hiểu, kiểm thử và thay thế nó bằng cách nhìn xuống, không bao giờ nhìn lên. Một vòng biến hai module thành một khối rối rắm mang hai cái tên."),
        p("Để phá một vòng, trước hết hãy quyết định chiều nào là chiều của **domain**. Một lượt đăng ký học tham chiếu tới một khóa học; một khóa học tồn tại mà không cần lượt đăng ký học nào. Vậy `EnrollmentModule -> CourseModule` là cạnh cần giữ, còn `CourseModule -> EnrollmentModule` (được thêm vì số người học) là cạnh cần gỡ. Rồi chọn thay đổi cấu trúc nhỏ nhất gỡ được nó:"),
        bullets([
            "**Chuyển dữ liệu dùng chung xuống dưới.** Số người học là một thao tác đọc dữ liệu đăng ký học. Hãy đặt chủ sở hữu của dữ liệu đó vào một module bên dưới cả hai tính năng (`EnrollmentDataModule` với repository, hoặc một service đọc hẹp như `EnrollmentCounts` nếu chỉ nên cho thấy con số). `CourseModule` import nó; `EnrollmentModule` import nó và `CourseModule`.",
            "**Ghép ở bên trên.** Nếu danh mục khóa học là một màn hình kết hợp khóa học và lượt đăng ký học, một `CatalogModule` bên trên cả hai có thể import chúng và dựng view. Khi đó `CourseModule` không biết gì về người học.",
            "**Event cho phản ứng, không cho thao tác đọc.** Khi một module phải phản ứng với điều xảy ra ở module khác (\"khi một lượt đăng ký học được tạo, làm mới số liệu của khóa học\"), `@nestjs/event-emitter` cho phép module dưới xuất bản và module trên lắng nghe. Đừng dùng event để lấy dữ liệu bạn cần để trả lời một request.",
        ]),
        callout("info", "Khi nào không nên tái cấu trúc",
            "Đừng tách ra một module cho mỗi lời gọi. Nếu hai module gọi nhau ở nhiều chỗ và luôn thay đổi cùng nhau, có lẽ chúng là một domain: hãy cố ý gộp chúng lại và khiến các service thôi gọi lẫn nhau. Và đừng tạo một SharedModule mà mọi thứ đều import và dần gom mọi provider: nó giấu vòng bên trong một module thay vì gỡ bỏ nó."),

        h2("6. Ví dụ hoàn chỉnh: dữ liệu chuyển xuống dưới"),
        p("Thay đổi nhỏ nhất cho sự cố này giữ nguyên mọi endpoint và mọi thông báo lỗi. Chỉ nơi con số được lấy ra thay đổi:"),
        code("typescript", `
// src/enrollments/enrollment-data.module.ts (new): owns the enrollment data, imports nothing
@Module({
  providers: [EnrollmentRepository],
  exports: [EnrollmentRepository],
})
export class EnrollmentDataModule {}

// src/courses/course.module.ts: no longer imports EnrollmentModule
@Module({
  imports: [EnrollmentDataModule],
  providers: [CourseRepository, CourseService],
  exports: [CourseService],
})
export class CourseModule {}

// src/courses/course.service.ts
@Injectable()
export class CourseService {
  constructor(
    private readonly courses: CourseRepository,
    private readonly enrollments: EnrollmentRepository,
  ) {}

  async catalog(): Promise<CatalogEntry[]> {
    const courses = await this.courses.findAll();
    return Promise.all(courses.map(async (course) => ({
      id: course.id,
      title: course.title,
      learners: await this.enrollments.countByCourse(course.id),
    })));
  }
}

// src/enrollments/enrollment.module.ts: the domain direction stays
@Module({
  imports: [CourseModule, EnrollmentDataModule],
  providers: [EnrollmentService],
  exports: [EnrollmentService],
})
export class EnrollmentModule {}`, "after the fix"),
        p("Đồ thị giờ là `EnrollmentDataModule <- CourseModule <- EnrollmentModule <- AppModule`. Để ý thứ gì đã chuyển **ra khỏi** `EnrollmentModule`: repository. Nó được liệt kê trong providers của đúng một module, nên Nest tạo một instance và mọi bên import nhận cùng một instance đó. Nếu bản sửa liệt kê `EnrollmentRepository` cả trong providers của `CourseModule`, Nest sẽ tạo một instance thứ hai cho module đó, vì provider là singleton theo từng module, không phải theo từng class."),

        challenge("chal_quiz_nmm_411"),

        h2("7. Bài tập: một module container trong một file"),
        p("Runner không có NestJS, nên file bài tập đi kèm một module container nhỏ (khoảng một trăm dòng, đánh dấu không được thay đổi) tuân theo các quy tắc của Nest cho trường hợp này:"),
        bullets([
            "**`Module(Class, { imports, providers, exports })`** đóng vai decorator `@Module()`. Một provider là một class, hoặc `{ provide: Class, inject: [...] }` với các class mà constructor của nó cần, theo thứ tự (Nest đọc chúng từ kiểu tham số).",
            "**Khả năng nhìn thấy.** Một provider có thể inject một provider của chính module nó, hoặc một provider mà module được import export ra. Mọi thứ khác thất bại với thông báo \"can't resolve dependencies\" của Nest, có nêu tên module.",
            "**Singleton theo từng module.** Mỗi module tạo một instance cho mỗi provider nó liệt kê. Cùng một class ở hai module cho ra hai instance.",
            "**Vòng.** Một vòng import dừng việc boot kèm đường đi của vòng; các provider cần đến nhau dừng nó kèm đường đi provider. Không có `forwardRef()`.",
            "**Runner kiểm thử** boot `AppModule`, in thứ tự mà `CourseModule`, `EnrollmentModule` và `AppModule` được khởi tạo, rồi chạy các thao tác: danh mục khóa học với số người học, đăng ký học với phép kiểm tra khóa tiên quyết, hoàn thành khóa học.",
        ]),
        p("Chạy code khởi đầu trước: bạn sẽ thấy lại log A, theo cách diễn đạt của container. Rồi tái cấu trúc các module để đồ thị không còn vòng và mọi thao tác cho cùng kết quả như trước."),
        challenge("chal_coding_nmm_412"),

        h2("8. Cách kiểm chứng bản sửa"),
        p("\"Nó boot được trên máy tôi\" là chưa đủ: chính CI của PR đã xanh. Hãy thêm các phép kiểm tra lẽ ra đã thất bại trên PR #731:"),
        bullets([
            "**Một bài kiểm thử boot.** Một bài kiểm thử compile `AppModule` thật. Trên PR #731 nó thất bại với log A; sau bản sửa nó đạt. Nó tốn một giây và bắt được mọi lỗi nối: vòng, thiếu export, thiếu import.",
            "**Một phép kiểm tra vòng trong CI.** `npx madge --circular --extensions ts src/` thoát với mã khác 0 khi tìm thấy vòng. `import/no-cycle` từ eslint-plugin-import làm điều tương tự trong linter.",
            "**Hành vi.** Các bài kiểm thử của danh mục khóa học và của quy tắc khóa tiên quyết vẫn đạt, không đổi: bản sửa chuyển code đi, nó không thay đổi câu trả lời.",
            "**Staging, rồi production.** Các pod mới đạt Ready; `GET /courses` hiện cùng số người học như trước release; đăng ký học một khóa học khi chưa học khóa tiên quyết trả về cùng response lỗi như trước release.",
        ]),
        code("typescript", `
// test/app.boot.spec.ts
import { Test } from "@nestjs/testing";
import { AppModule } from "../src/app.module";

it("boots the whole module graph", async () => {
  // Runs in the CI job that has the test database (lesson 4.3): compile() creates every provider.
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  expect(moduleRef.get(CourseService)).toBeDefined();
  await moduleRef.close();
});`, "app.boot.spec.ts"),
        code("bash", `
# .github/workflows/ci.yml, one more step
npx madge --circular --extensions ts src/   # exit code 1 on PR #731`, "ci step"),

        h2("9. Lỗi thường gặp khi phá một vòng"),
        bullets([
            "**Coi là đã sửa khi nó boot được.** `forwardRef()` làm lỗi biến mất và giữ nguyên vòng. Cách nhận ra: `forwardRef` trong một diff, hoặc madge vẫn báo cặp file đó.",
            "**Chép một provider sang module thứ hai.** Nó boot được và trông đúng cho đến khi dữ liệu thay đổi: hai instance repository, hai cache, hai con số. Cách nhận ra: cùng một class trong `providers` của hai module; một bài kiểm thử ghi qua một service và đọc qua service kia.",
            "**Export ít hơn những gì bạn import.** Một module mới ở dưới mà không có `exports` sẽ boot ra \"can't resolve dependencies of the CourseService (CourseRepository, ?)\". Cách nhận ra: tên module trong thông báo là bên import, `?` là provider không được export cho nó.",
            "**Dời vòng đi thay vì gỡ bỏ nó.** Một `EnrollmentStatsModule` mới lại import `EnrollmentModule` tạo ra một vòng ba module. Cách nhận ra: lần theo các mũi tên từ module mới; mọi đường đi phải kết thúc ở một module không import gì từ bên trên.",
            "**Chỉ kiểm thử với đối tượng giả.** Unit test dựng service bằng `new` không bao giờ thấy đồ thị module. Cách nhận ra: không bài kiểm thử nào trong bộ kiểm thử import `AppModule`.",
        ]),

        h2("10. Tóm tắt"),
        numbered([
            "\"The module at index [n] is undefined\" và \"can't resolve dependencies ... (?)\" khi boot thường có nghĩa là hai file import lẫn nhau: một trong hai vẫn đang tải dở khi file kia dùng nó.",
            "Phá vòng trong thiết kế: giữ chiều của domain (enrollments phụ thuộc vào courses) và chuyển thao tác đọc đi theo chiều ngược lại vào một module bên dưới cả hai, hoặc ghép ở bên trên. forwardRef() và provider bị chép chỉ giấu nó đi.",
            "Chứng minh bằng một bài kiểm thử boot AppModule và một phép kiểm tra vòng trong CI; cả hai lẽ ra đã thất bại trên PR gây ra sự cố.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu NestJS: Modules - https://docs.nestjs.com/modules",
            "Tài liệu NestJS: Circular dependency - https://docs.nestjs.com/fundamentals/circular-dependency",
            "madge: tìm phụ thuộc vòng (npx madge --circular)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): vẽ đồ thị phụ thuộc trước/sau",
            "Vẽ hai đồ thị của sự cố này: đồ thị module trước bản sửa (AppModule, CourseModule, EnrollmentModule, với các mũi tên từ C) và sau bản sửa (với EnrollmentDataModule). Ghi lên mỗi mũi tên lời gọi cần đến nó (\"số người học\", \"kiểm tra khóa tiên quyết\"). Rồi vẽ đồ thị của dự án của chính bạn, hoặc chạy madge --image graph.svg src/ trên nó, và khoanh mọi cặp module có mũi tên theo cả hai chiều. Với mỗi cặp, viết chiều nào là chiều của domain và thao tác đọc nào bạn sẽ chuyển đi."),
    ],
});
