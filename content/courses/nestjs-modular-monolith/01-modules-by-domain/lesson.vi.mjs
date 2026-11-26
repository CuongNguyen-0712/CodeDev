// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách chia một NestJS API thành các module theo domain",
    description:
        "Một thay đổi về giá đăng ký học khiến tiến độ khóa học nhảy lên 117% và gửi chứng chỉ hoàn thành cho những người học chưa học xong, vì toàn bộ CodeDev API nằm trong một AppModule với một AppService dài 1.400 dòng và hai tính năng dùng chung một helper. Bạn sẽ học cách chia một NestJS API thành các module theo domain thay vì theo tầng kỹ thuật, quyết định mỗi module sở hữu những gì (provider, route và bảng của nó), tìm ranh giới từ dữ liệu mà mỗi use case ghi, và nhận ra khi nào một module vẫn là đủ.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Thứ Tư, team kinh doanh yêu cầu giá đăng ký học chỉ tính các bài học trả phí, vì các bài học xem trước miễn phí không nên tốn điểm. Pull request sửa một dòng trong src/app.service.ts, một file 1.412 dòng chứa mọi quy tắc của CodeDev API: khóa học, lượt đăng ký học, tiến độ và người dùng. Nó qua review và đạt các bài kiểm thử báo giá. Sáng thứ Năm, bộ phận hỗ trợ nhận 40 ticket: tiến độ khóa học trên https://app.codedev.test hiện 117%, và những người học đã xong 12 trên 14 bài nhận được chứng chỉ hoàn thành qua e-mail.",
    },

    content: [
        h2("1. Sự cố: một thay đổi giá làm phát chứng chỉ"),
        p("Đây là báo cáo lỗi, đúng như khi nó đến tay team backend:"),
        code("text", `
BUG-3107  Progress above 100%, certificates sent early            Severity: critical
Steps:    complete 12 of the 14 lessons of "SQL & Data Modeling" (course 42)
Expected: GET /courses/42/progress -> {"percent":86,"completed":false}
Actual:   GET /courses/42/progress -> {"percent":100,"completed":true}
          learners who finished all 14 lessons see {"percent":117}
          certificate e-mail sent to 212 learners since yesterday
Since:    release 2026.10.21 (only change: PR #1184
          "Enrollment price: count paid lessons only")`, "bug report"),
        p("Và đây là toàn bộ diff của PR #1184:"),
        code("typescript", `
// src/app.service.ts  (line 212 of 1,412)
 private countLessons(course: Course): number {
-    return course.lessons.length;
+    return course.lessons.filter((lesson) => !lesson.isPreview).length;   // previews are free
 }`, "PR #1184"),
        p("Tác giả cần giá của khóa học 42 là 12 bài trả phí nhân với giá mỗi bài, không phải 14. Thay đổi này đúng cho việc tính giá. Điều tác giả không thấy được, cách đó 650 dòng phía dưới, là phép tính tiến độ:"),
        code("typescript", `
// src/app.service.ts  (line 861 of 1,412)
const done = await this.progressRepo.findCompleted(userId, courseId);   // includes the 2 previews
const percent = Math.round((done.length / this.countLessons(course)) * 100);   // 14 / 12 -> 117
const completed = percent >= 100;                                              // 12 / 12 -> true`, "app.service.ts"),
        p("Không ai cẩu thả cả. Chính cấu trúc khiến lỗi này dễ xảy ra: một class phục vụ bốn mảng của sản phẩm, một helper private phục vụ hai trong số đó với hai nghĩa khác nhau (\"các bài bạn trả tiền\" và \"các bài bạn phải học xong\"), và thứ duy nhất nối việc tính giá với tiến độ là chúng tình cờ nằm cùng một file. Bài học này nói về cách vẽ ranh giới trong một NestJS API để một thay đổi giá không thể chạm tới tiến độ, và để bất cứ thứ gì hai mảng dùng chung đều là dùng chung có chủ đích."),

        h2("2. Đọc bằng chứng: AppModule thực sự chứa gì"),
        p("Trước khi di chuyển bất kỳ dòng code nào, hãy đo những gì đang có. Phần định nghĩa module rất ngắn, và đó cũng là một phần của vấn đề:"),
        code("typescript", `
// src/app.module.ts
@Module({
    imports: [DatabaseModule],
    controllers: [AppController],    // 46 routes: courses, enrollments, progress, users
    providers: [AppService],         // 1,412 lines, 9 repositories in its constructor
})
export class AppModule {}`, "app.module.ts"),
        p("Sau đó hỏi xem ai dùng helper bị hỏng, và hỏi git xem ai thay đổi file này:"),
        code("bash", `
$ grep -n "countLessons(" src/app.service.ts
212:  private countLessons(course: Course): number {
388:      const price = course.pricePerLesson * this.countLessons(course);
861:      const percent = Math.round((done.length / this.countLessons(course)) * 100);
1104:     if (this.countLessons(course) > 40) tags.push("long-course");

$ git log --since="3 months ago" --format="%an" -- src/app.service.ts | sort | uniq -c
     21 an.nguyen       (enrollments, pricing)
     17 minh.tran       (progress, certificates)
     14 linh.pham       (course catalog)
     11 bao.le          (users, leaderboard)`, "terminal"),
        p("Ba nơi gọi với ba nghĩa khác nhau, và bốn người thay đổi file vì bốn lý do khác nhau. Cuối cùng, đọc lướt class và ghi lại mỗi vùng làm gì:"),
        code("text", `
lines    1-120   imports, constructor with 9 injected repositories
lines  121-340   helpers: countLessons, formatPoints, toSlug, isAdmin, ...
lines  341-610   enrollments: quote a price, enroll, cancel, refund points
lines  611-940   progress: complete a lesson, percent, certificates
lines  941-1180  courses: list, detail, search, tags
lines 1181-1412  users: profile, streaks, leaderboard`, "app.service.ts outline"),
        p("Bốn mảng, mỗi mảng có dữ liệu và quy tắc riêng, nằm trong một provider. Mọi thay đổi đều được review như \"một thay đổi của AppService\", mọi bài kiểm thử tiến độ đều phải dựng một service cần cả repository của lượt đăng ký học, khóa học và người dùng, và người review không có cách nào nhìn diff mà biết một dòng có thể chạm tới những mảng nào."),

        h2("3. Ý tưởng cốt lõi: mỗi domain một module"),
        p("Một module NestJS là một class có decorator `@Module()`, gom nhóm các **provider** (service, repository, bất cứ thứ gì Nest tạo ra và inject), các **controller** (route), các module mà nó **import** và các provider mà nó **export** cho module khác. Nest dựng ứng dụng thành một đồ thị module, bắt đầu từ `AppModule` gốc. Không có gì bắt bạn phải có nhiều hơn một module, và đó là lý do CodeDev API rốt cuộc chỉ có đúng một module."),
        p("Hãy chia API theo **domain**: một mảng của sản phẩm có dữ liệu riêng, quy tắc riêng và lý do thay đổi riêng. Với CodeDev, ta có bốn module:"),
        bullets([
            "**CourseModule**: danh mục khóa học. Khóa học, bài học và thứ tự của chúng, bài nào là bài xem trước, tìm kiếm và tag. Sở hữu bảng `courses` và `lessons`.",
            "**EnrollmentModule**: ai được học gì. Báo giá, đăng ký học, hủy, hoàn tiền. Sở hữu bảng `enrollments` và các quy tắc tính giá.",
            "**ProgressModule**: người học đã làm được gì. Hoàn thành một bài học, phần trăm tiến độ, việc hoàn thành khóa và chứng chỉ. Sở hữu bảng `lesson_progress`.",
            "**UserModule**: người học là ai. Hồ sơ, chuỗi ngày học, bảng xếp hạng. Sở hữu bảng `users`.",
        ]),
        h3("Một module sở hữu những gì"),
        p("Một module là chủ sở hữu của ba thứ, và chỉ chủ sở hữu được chạm trực tiếp vào chúng:"),
        bullets([
            "**Provider của nó.** `EnrollmentService`, hàm tính giá và repository của lượt đăng ký học nằm trong `src/enrollments/`. Module khác chỉ dùng được những gì EnrollmentModule chọn export (bài 1.3), không bao giờ là repository hay helper của nó.",
            "**Route của nó.** `POST /enrollments` và `GET /enrollments/quote` được khai báo trong controller của EnrollmentModule. Khi một route hoạt động sai, module của nó cho bạn biết cần tìm ở đâu.",
            "**Dữ liệu của nó.** Chỉ EnrollmentModule đọc và ghi bảng `enrollments`. Khi ProgressModule cần biết một người học đã đăng ký học hay chưa, nó hỏi `EnrollmentService`, chứ không tự chạy query. Mỗi bảng một chủ sở hữu nghĩa là chỉ một chỗ cần sửa khi bảng thay đổi.",
        ]),
        h3("Vì sao không chia theo tầng kỹ thuật"),
        p("Cách chia đầu tiên nhiều team thử là theo loại file:"),
        code("text", `
src/
  controllers/controllers.module.ts    every controller
  services/services.module.ts          every service
  repositories/repositories.module.ts  every repository`, "split by layer"),
        p("Trông thì ngăn nắp, nhưng nó không thay đổi được điều đã hỏng. Tính giá và tiến độ vẫn là hàng xóm trong `ServicesModule` và vẫn có thể dùng chung helper private. Một thay đổi giá vẫn chạm tới ba module, vì mỗi tầng giữ một lát của nó. Và đồ thị module chỉ nói \"controller dùng service, service dùng repository\", điều vốn cũng đúng với file 1.412 dòng. Một ranh giới hữu ích khi nó tách những thứ thay đổi vì **những lý do khác nhau**. Các tầng lại tách những thứ thay đổi **cùng nhau**."),
        h3("Cách tìm ranh giới"),
        p("Đừng bắt đầu từ code; hãy bắt đầu từ những gì API làm và dữ liệu mà mỗi thao tác ghi. Viết một dòng cho mỗi use case:"),
        code("text", `
use case                         writes              reads                    owner
GET  /courses, /courses/:id      -                   courses, lessons         CourseModule
GET  /enrollments/quote          -                   courses, lessons         EnrollmentModule
POST /enrollments                enrollments         courses, users           EnrollmentModule
POST /lessons/:id/complete       lesson_progress     enrollments, lessons     ProgressModule
GET  /courses/:id/progress       -                   lesson_progress, lessons ProgressModule
GET  /users/me                   -                   users                    UserModule`, "use cases"),
        p("Gom các use case theo bảng mà chúng **ghi**: mỗi nhóm là một module ứng viên và nó sở hữu bảng đó. Cột **đọc** cho thấy phụ thuộc giữa các module: EnrollmentModule và ProgressModule đều cần dữ liệu bài học, nên cả hai sẽ phụ thuộc vào CourseModule và hỏi nó qua một service được export. Nếu hai module ứng viên cùng ghi một bảng, nhiều khả năng chúng là một domain; nếu một module ghi năm bảng không liên quan, nhiều khả năng nó là hơn một domain."),
        callout("info", "Khi nào một module là đủ",
            "Một modular monolith vẫn là một tiến trình, một lần deploy và một database: module là ranh giới trong code, không phải lời gọi qua mạng. Chúng rẻ, nhưng không miễn phí: mỗi module thêm một file, một danh sách exports và các quyết định về ai được gọi ai. Một API với vài route trên một hai bảng, một prototype có domain vẫn thay đổi mỗi tuần, hay một công cụ nội bộ nhỏ, để trong một module là ổn. Hãy chia khi bạn gọi tên được các domain, khi hai mảng cứ va nhau trong cùng một file hoặc cùng một lượt review, hoặc khi bạn muốn kiểm thử một mảng mà không phải dựng các mảng khác. Đừng chia chỉ dựa vào số dòng, và đừng tạo mỗi bảng một module."),

        challenge("chal_quiz_nmm_111"),

        h2("4. Ví dụ hoàn chỉnh: CodeDev API, chia theo domain"),
        p("Bố cục đích giữ mọi thứ một domain cần trong thư mục riêng của nó. Bản thân thư mục không phải là ranh giới; `@Module()` bên trong nó mới là:"),
        code("text", `
src/
  app.module.ts                  imports the four domain modules, nothing else
  courses/
    course.module.ts
    course.controller.ts         GET /courses, GET /courses/:id
    course.service.ts            exported: getOutline(courseId)
    course.repository.ts         courses, lessons tables
  enrollments/
    enrollment.module.ts
    enrollment.controller.ts     GET /enrollments/quote, POST /enrollments
    enrollment.service.ts
    enrollment.repository.ts     enrollments table
    pricing.ts                   pure function: quotePrice(outline)
  progress/
    progress.module.ts
    progress.controller.ts       POST /lessons/:id/complete, GET /courses/:id/progress
    progress.service.ts
    progress.repository.ts       lesson_progress table
  users/
    user.module.ts, user.controller.ts, user.service.ts, user.repository.ts`, "folder layout"),
        p("CourseModule sở hữu danh mục khóa học và export một service. Module khác lấy dữ liệu bài học qua service đó, dưới dạng một outline đơn giản, chứ không qua repository của nó:"),
        code("typescript", `
// src/courses/course.service.ts
import { Injectable, NotFoundException } from "@nestjs/common";
import { CourseRepository } from "./course.repository";

export type LessonSummary = { id: string; isPreview: boolean };
export type CourseOutline = { id: string; pointsPerLesson: number; lessons: LessonSummary[] };

@Injectable()
export class CourseService {
    constructor(private readonly courses: CourseRepository) {}

    async getOutline(courseId: string): Promise<CourseOutline> {
        const outline = await this.courses.findOutline(courseId);
        if (!outline) throw new NotFoundException(\`course \${courseId} not found\`);
        return outline;
    }
}

// src/courses/course.module.ts
import { Module } from "@nestjs/common";

@Module({
    controllers: [CourseController],
    providers: [CourseService, CourseRepository],
    exports: [CourseService],               // the repository stays private
})
export class CourseModule {}`, "courses/"),
        p("Quy tắc tính giá chuyển vào EnrollmentModule, đúng nơi của nó. Đó là một hàm thuần: nhận một outline và trả về một con số, nên kiểm thử nó không cần provider hay database nào:"),
        code("typescript", `
// src/enrollments/pricing.ts
import type { CourseOutline } from "../courses/course.service";

// Preview lessons are free: the price counts paid lessons only (PR #1184).
export function quotePrice(outline: CourseOutline): number {
    const paidLessons = outline.lessons.filter((lesson) => !lesson.isPreview).length;
    return paidLessons * outline.pointsPerLesson;
}

// src/enrollments/enrollment.module.ts
@Module({
    imports: [CourseModule],                // to call CourseService.getOutline
    controllers: [EnrollmentController],
    providers: [EnrollmentService, EnrollmentRepository],
    exports: [EnrollmentService],
})
export class EnrollmentModule {}`, "enrollments/"),
        p("ProgressModule đếm **mọi** bài học, kể cả bài xem trước, vì học xong một khóa nghĩa là học xong toàn bộ khóa. Quy tắc đó giờ nằm trong service riêng, cạnh dữ liệu mà nó đọc:"),
        code("typescript", `
// src/progress/progress.service.ts
@Injectable()
export class ProgressService {
    constructor(
        private readonly progress: ProgressRepository,
        private readonly courses: CourseService,
    ) {}

    async getProgress(userId: string, courseId: string) {
        const outline = await this.courses.getOutline(courseId);
        const lessonIds = new Set(outline.lessons.map((lesson) => lesson.id));
        const done = (await this.progress.findCompleted(userId, courseId))
            .filter((lessonId) => lessonIds.has(lessonId));             // ignore removed lessons
        const total = outline.lessons.length;                            // previews count here
        const percent = total === 0 ? 0 : Math.round((done.length / total) * 100);
        return { percent, completed: total > 0 && done.length === total };
    }
}

// src/progress/progress.module.ts
@Module({
    imports: [CourseModule],
    controllers: [ProgressController],
    providers: [ProgressService, ProgressRepository],
})
export class ProgressModule {}

// src/app.module.ts
@Module({
    imports: [DatabaseModule, CourseModule, EnrollmentModule, ProgressModule, UserModule],
})
export class AppModule {}`, "progress/ and app.module.ts"),
        p("Chạy lại PR #1184 trên cấu trúc này. \"Chỉ tính các bài trả phí\" là một thay đổi ở `quotePrice` trong `src/enrollments/pricing.ts`. ProgressService không import `pricing.ts` và có phép đếm riêng, nên nó không thể bị ảnh hưởng, và người review thấy điều đó chỉ từ đường dẫn file. Cũng để ý những gì **không** được tạo ra: không có LessonModule, không có PricingModule, không có CertificateModule. Bài học thuộc về danh mục khóa học, tính giá thuộc về đăng ký học, chứng chỉ thuộc về tiến độ, cho đến khi một trong số đó có dữ liệu riêng và lý do thay đổi riêng."),

        h2("5. Cách kiểm chứng các ranh giới"),
        p("Ranh giới không ai kiểm tra sẽ bị bào mòn trong vài tháng. Mỗi phép kiểm tra dưới đây chạy trong vài giây:"),
        bullets([
            "**Log khởi động liệt kê các module.** `npm run start:dev` in ra một dòng `InstanceLoader` cho mỗi module, ví dụ `LOG [InstanceLoader] ProgressModule dependencies initialized`. Nếu thiếu một module bạn mong đợi, nghĩa là AppModule không import nó.",
            "**Mỗi bảng một chủ sở hữu.** `grep -rniE \"(insert into|update|delete from) +enrollments\" src/` chỉ được khớp các file dưới `src/enrollments/`. Làm tương tự cho mọi bảng, hoặc đưa phép kiểm tra vào một script CI báo lỗi khi có kết quả khớp nằm ngoài thư mục của chủ sở hữu.",
            "**Không import vào phần bên trong của module khác.** Rule `no-restricted-imports` của ESLint có thể cấm các đường dẫn như `**/enrollments/enrollment.repository` bên ngoài `src/enrollments/`. Một module được import `*.module.ts` của module khác, service được export và các type của nó, ngoài ra không gì khác.",
            "**Mỗi domain kiểm thử độc lập.** Một unit test của `ProgressService` cần một `ProgressRepository` giả và một `CourseService` giả, và không cần gì về tính giá hay người dùng. Nếu một bài kiểm thử tiến độ phải dựng giá đăng ký học, ranh giới vẫn đang đặt sai chỗ.",
            "**Thay đổi nằm trong một thư mục.** Sau vài tuần, `git log --stat --since=\"1 month ago\" -- src/enrollments` nên cho thấy các commit về tính giá chỉ chạm tới `src/enrollments/`. Một commit chạm tới ba thư mục domain cho một tính năng là dấu hiệu ranh giới đang vẽ sai.",
        ]),

        h2("6. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Module theo tầng.** `ControllersModule`, `ServicesModule`, `RepositoriesModule`. Cách nhận ra: dựa vào tên module. Nếu tên mô tả một loại class thay vì một phần của sản phẩm, cách chia đó chưa tách được thứ gì thay đổi độc lập.",
            "**Một CommonModule trở thành AppService mới.** Các helper \"dùng chung\" mang tên domain (`countLessons`, `isEnrolled`, `formatPrice`) dồn vào `common/` và có nơi gọi ở mọi module. Cách nhận ra: đếm các từ thuộc domain trong exports của `CommonModule`. Chỉ giữ nó cho hạ tầng thật sự (logging, cấu hình, kết nối database) và chuyển quy tắc domain về chủ sở hữu của chúng.",
            "**Ghi vào bảng của module khác.** `ProgressRepository` chạy `UPDATE enrollments SET status = 'completed'` vì nhanh hơn là hỏi EnrollmentService. Cách nhận ra: dùng lệnh grep ở mục 5. Hai bên cùng ghi một bảng nghĩa là có hai chỗ phải thống nhất về quy tắc của bảng đó.",
            "**Mỗi bảng hoặc mỗi entity một module.** LessonModule, LessonTagModule, CourseStatsModule, mỗi module một service và một danh sách imports dài. Cách nhận ra: khi mọi tính năng đều chạm tới ba module và imports của chúng luôn thay đổi cùng nhau, thì chúng là một domain.",
            "**Chia trước khi biết các domain.** Mười hai module cho một API có tám route. Nếu bạn không viết được một câu về những gì một module sở hữu, nó chưa phải là một module; hãy giữ nó trong module bên cạnh cho đến khi nó thành module.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Chia một NestJS API thành các module theo domain (CourseModule, EnrollmentModule, ProgressModule, UserModule), không theo tầng kỹ thuật: một ranh giới hữu ích khi nó tách những thứ thay đổi vì những lý do khác nhau.",
            "Một module sở hữu provider, route và bảng của nó; module khác chỉ dùng những gì nó export, và mỗi bảng có đúng một module ghi vào. Tìm các module từ dữ liệu mà mỗi use case ghi.",
            "Kiểm tra ranh giới bằng log khởi động, một lệnh grep cho mỗi bảng, rule về import và các bài kiểm thử chỉ dựng một domain mỗi lần, và giữ một API nhỏ trong một module cho đến khi bạn gọi tên được các domain của nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu NestJS, Modules: feature module, shared module và đồ thị module - docs.nestjs.com/modules",
            "Tài liệu NestJS, Providers - docs.nestjs.com/providers",
            "Tài liệu ESLint, no-restricted-imports - eslint.org/docs/latest/rules/no-restricted-imports",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Vẽ sơ đồ module của CodeDev API ra giấy: mỗi module một ô (Course, Enrollment, Progress, User), các bảng nó sở hữu nằm trong ô, và mỗi import một mũi tên (Enrollment -> Course, Progress -> Course). Sau đó thêm các route ở mục 3 và kiểm tra xem mọi thao tác ghi có rơi vào ô sở hữu bảng đó không. Làm tương tự cho một API bạn đang làm: liệt kê các use case cùng các bảng chúng ghi, gom nhóm, rồi đánh dấu mọi bảng có hai bên ghi và mọi helper có nơi gọi ở hai nhóm."),
    ],
});
