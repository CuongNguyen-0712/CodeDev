// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Export & import của module: module khác được dùng những gì",
    description:
        "Một lần deploy CodeDev API dừng ngay lúc khởi động với \"Nest can't resolve dependencies of the ProgressService\", và bản hotfix lúc 2 giờ sáng giúp nó khởi động lại tạo ra một UserService thứ hai, có cache khiến người học thấy chuỗi ngày học cũ suốt nhiều ngày. Bạn sẽ học vì sao provider là private trong module của nó, exports và imports quyết định module khác được inject gì ra sao, vì sao imports không có tính bắc cầu và khi nào nên re-export, vì sao global module giấu phụ thuộc, cách đọc lỗi phụ thuộc từng chữ một, và singleton cùng request scope tốn kém những gì.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Một ticket yêu cầu khi hoàn thành một bài học thì chuỗi ngày học của người học cũng được kéo dài. Lập trình viên thêm UserService vào constructor của ProgressService; các unit test, vốn dựng ProgressService bằng new và đối tượng giả, đều qua. Sau đó release 2026.10.23 thất bại trên mọi instance lúc khởi động với \"Nest can't resolve dependencies of the ProgressService\". Kỹ sư trực thêm UserService và UserRepository vào providers của ProgressModule, API khởi động được, và sự cố được đóng. Trong bốn ngày sau đó, bộ phận hỗ trợ nhận 63 ticket: \"chuỗi ngày học của tôi bị kẹt\". Database có chuỗi ngày học đúng; GET /users/me trả về một giá trị cũ hơn.",
    },

    content: [
        h2("1. Sự cố: một bản sửa nhân đôi mọi thứ"),
        p("Log release, như pipeline deploy đã ghi lại:"),
        code("text", `
[Nest] 4128  - 10/23/2026, 1:52:07 AM     LOG [InstanceLoader] CourseModule dependencies initialized +3ms
[Nest] 4128  - 10/23/2026, 1:52:07 AM     LOG [InstanceLoader] UserModule dependencies initialized +1ms
[Nest] 4128  - 10/23/2026, 1:52:07 AM   ERROR [ExceptionHandler] UnknownDependenciesException [Error]:
Nest can't resolve dependencies of the ProgressService (ProgressRepository, CourseService, ?).
Please make sure that the argument UserService at index [2] is available in the ProgressModule context.

Potential solutions:
- Is ProgressModule a valid NestJS module?
- If UserService is a provider, is it part of the current ProgressModule?
- If UserService is exported from a separate @Module, is that module imported within ProgressModule?
  @Module({
    imports: [ /* the Module containing UserService */ ]
  })`, "deploy log"),
        p("Bản hotfix làm theo gợi ý thứ hai đúng từng chữ:"),
        code("typescript", `
// src/progress/progress.module.ts - hotfix, 02:10
 @Module({
     imports: [CourseModule],
     controllers: [ProgressController],
-    providers: [ProgressService, ProgressRepository],
+    providers: [ProgressService, ProgressRepository, UserService, UserRepository],
 })
 export class ProgressModule {}`, "hotfix"),
        p("API khởi động được. Điều không ai để ý là `UserService` giữ một cache nhỏ trong bộ nhớ cho các hồ sơ, để `GET /users/me` không phải truy vấn database mỗi lần tải trang. `UserService` của UserModule phục vụ `GET /users/me`. Giờ ProgressModule có `UserService` **của riêng nó**, với cache riêng, và chính nó là cái cập nhật chuỗi ngày học. Database nhận chuỗi ngày học mới; cache phía sau `/users/me` không bao giờ biết điều đó:"),
        code("bash", `
$ psql $DATABASE_URL -c "SELECT streak_days FROM users WHERE id = 'u_7731'"
 streak_days
-------------
           8

$ curl -s https://api.codedev.test/users/me -H "Authorization: Bearer $TOKEN" | jq .streakDays
7`, "terminal"),
        p("Lỗi khởi động là một lỗi tốt. Nó chặn một cách nối hỏng trước khi bất kỳ request nào được phục vụ và nói chính xác cho team biết thiếu gì. Bản hotfix đã biến nó thành một lỗi âm thầm. Bài học này giải thích các quy tắc đứng sau lỗi đó, để bản sửa đúng ngay từ lần đầu."),

        h2("2. Đọc bằng chứng: thông báo lỗi, từng chữ một"),
        p("Mọi lỗi \"can't resolve dependencies\" đều có cùng các phần. Đọc chúng theo thứ tự:"),
        bullets([
            "**`of the ProgressService`**: class mà Nest đang cố tạo.",
            "**`(ProgressRepository, CourseService, ?)`**: các tham số constructor của nó, theo thứ tự. Những tham số Nest tìm thấy được ghi tên; `?` đánh dấu tham số nó không tìm thấy.",
            "**`the argument UserService at index [2]`**: token nó đã tìm và vị trí của token, đếm từ 0. Ở đây: tham số constructor thứ ba, có kiểu `UserService`.",
            "**`in the ProgressModule context`**: module nơi `ProgressService` được khai báo. Nest chỉ tìm trong các provider của chính module đó và trong những gì các module nó import **export** ra. Đây là module cần sửa, và cách sửa gần như không bao giờ là \"khai báo lại provider\".",
        ]),
        p("Có hai biến thể đáng nhận ra. Nếu token hiện là `Object`, một tham số đang có kiểu là interface hoặc type alias, thứ không tồn tại lúc runtime (bài 1.2). Nếu thiếu tên hoặc hiện là `dependency` hay `undefined`, thì chính lệnh import class đó đã cho ra `undefined` lúc runtime, thường nghĩa là có import vòng giữa các file hoặc module; bài 4.1 nói đúng về chuyện này."),
        p("Bản sao do hotfix tạo ra cũng dễ thấy như vậy khi bạn đi tìm nó. Thêm một dòng log vào constructor, hoặc tìm trong các file module:"),
        code("bash", `
$ grep -rn "UserService" src --include=*.module.ts
src/users/user.module.ts:9:        providers: [UserService, UserRepository],
src/progress/progress.module.ts:8: providers: [ProgressService, ProgressRepository, UserService, UserRepository],

# with this.logger.log("UserService created") in the constructor:
[Nest] 4371  - 10/27/2026, 9:03:12 AM     LOG [UserService] UserService created
[Nest] 4371  - 10/27/2026, 9:03:12 AM     LOG [UserService] UserService created`, "terminal"),
        p("Một class được liệt kê trong `providers` của hai module là hai provider: Nest tạo một instance cho mỗi module khai báo nó. Hai cache, hai bộ field, và gấp đôi công việc ở bất cứ thứ gì constructor khởi chạy."),

        h2("3. Ý tưởng cốt lõi: provider là private, exports là API công khai"),
        p("Một module NestJS **đóng gói** các provider của nó. Một provider liệt kê trong `providers` có thể được inject vào các provider và controller khác của cùng module, và không ở đâu khác. Để module khác dùng được nó, cả hai điều sau phải cùng đúng:"),
        numbered([
            "Module sở hữu liệt kê nó trong **`exports`**. Exports là API công khai của module: những gì phần còn lại của ứng dụng được inject.",
            "Module sử dụng liệt kê module sở hữu trong **`imports`**. Import một module cho bạn các exports của nó, không hơn: không bao giờ là các provider khác của nó.",
        ]),
        p("Và chỉ có một instance. Module là singleton trong Nest: UserModule được tạo một lần, `UserService` của nó được tạo một lần, và mọi module import UserModule đều nhận cùng instance đó. Đó chính là thứ bản hotfix đã phá vỡ."),
        code("typescript", `
// src/users/user.module.ts
@Module({
    controllers: [UserController],
    providers: [UserService, UserRepository],
    exports: [UserService],              // the service is public, the repository stays private
})
export class UserModule {}

// src/progress/progress.module.ts
@Module({
    imports: [CourseModule, UserModule], // gives access to CourseService and UserService
    controllers: [ProgressController],
    providers: [ProgressService, ProgressRepository],
})
export class ProgressModule {}`, "the fix"),
        p("Hãy export service, không export repository. `UserService` là nơi chứa các quy tắc về người dùng (chuỗi ngày học mỗi ngày chỉ tăng được một, cache được cập nhật cùng với hàng dữ liệu). Nếu ProgressModule inject được `UserRepository`, nó có thể ghi bảng `users` mà bỏ qua các quy tắc đó, tức là vấn đề \"hai bên cùng ghi một bảng\" ở bài 1.1, giờ còn được framework hợp thức hóa."),
        h3("Imports không có tính bắc cầu; hãy re-export có chủ đích"),
        p("Nếu ProgressModule import CourseModule, và CourseModule import UserModule, ProgressModule vẫn không inject được `UserService`. Mỗi module chỉ thấy exports của các module mà **chính nó** import. Đây là một tính năng: danh sách `imports` của một module là danh sách đầy đủ và trung thực về những gì nó phụ thuộc."),
        p("Một module có thể chuyển tiếp exports của module khác bằng cách **re-export**: liệt kê module đã import trong `exports` của chính nó. Hãy dùng cách này cho một facade thật sự, một module có nhiệm vụ gom vài module khác lại, ví dụ phần hạ tầng mà mọi domain đều cần cùng lúc:"),
        code("typescript", `
// src/core/core.module.ts - one import gives the database and the clock
@Module({
    imports: [DatabaseModule, ClockModule],
    exports: [DatabaseModule, ClockModule],   // re-export: importers get what these two export
})
export class CoreModule {}`, "core.module.ts"),
        p("Đừng re-export một domain module chỉ để bớt một dòng import. Nếu CourseModule re-export UserModule, mọi module import CourseModule sẽ âm thầm phụ thuộc vào người dùng, và danh sách import không còn trung thực nữa."),
        h3("Global module, và vì sao nên tránh"),
        p("`@Global()` trên một module khiến exports của nó inject được ở mọi nơi, không cần `imports` nào. Nó rất hấp dẫn sau lỗi \"can't resolve dependencies\" thứ ba trong tuần. Chính tài liệu Nest khuyên không nên biến mọi thứ thành global: một khi `UserModule` là global, không có gì trong `ProgressModule` cho thấy tiến độ phụ thuộc vào người dùng, và đồ thị phụ thuộc bạn vẽ ở bài 1.1 không còn nhìn thấy được trong code. Chỉ giữ global module cho một vài thành phần hạ tầng thật sự được đăng ký một lần ở gốc, như cấu hình (`ConfigModule.forRoot({ isGlobal: true })` là một trường hợp phổ biến và hợp lý), và không bao giờ cho một domain module."),
        callout("info", "Hai module import lẫn nhau",
            "Nếu UserModule cũng cần ProgressModule (chẳng hạn để hiện tiến độ trên trang hồ sơ), hai module sẽ import lẫn nhau. Nest không dựng được đồ thị đó và báo lỗi lúc khởi động, và lỗi thường là biến thể undefined khó hiểu ở mục 2. Bài 4.1 chỉ cách phá vỡ một vòng như vậy; còn bây giờ, hãy nhận ra nó sớm: một mũi tên theo cả hai chiều trên sơ đồ module là một câu hỏi thiết kế, không phải một chi tiết nối."),

        challenge("chal_quiz_nmm_131"),

        h2("4. Scope của provider: một instance, hay mỗi request một instance"),
        p("Mỗi provider có một scope quyết định có bao nhiêu instance tồn tại:"),
        bullets([
            "**`DEFAULT` (singleton).** Một instance cho toàn bộ ứng dụng (cho mỗi module khai báo nó), được tạo lúc khởi động và dùng chung cho mọi request. Đây là thứ bạn muốn cho gần như mọi thứ: service, repository, client. Nó không tốn gì cho mỗi request.",
            "**`REQUEST`.** Một instance mới cho mỗi request đến, được thu gom rác sau đó. Khai báo bằng `@Injectable({ scope: Scope.REQUEST })`. Bên trong nó bạn có thể inject đối tượng request (`@Inject(REQUEST)`).",
            "**`TRANSIENT`.** Một instance mới cho mỗi provider inject nó. Hiếm khi cần; một cách dùng điển hình là logger cần biết nó thuộc về class nào.",
        ]),
        p("Request scope có một cái giá dễ bị bỏ sót: nó **lan ngược lên trên**. Nếu `ProgressService` có request scope, thì `ProgressController`, nơi inject nó, cũng thành request scope, và mọi provider phụ thuộc vào một trong hai cũng vậy. Nest phải dựng cả chuỗi đối tượng đó cho mỗi request. Tài liệu Nest cảnh báo rằng provider có request scope ảnh hưởng tới hiệu năng; hãy đo trước khi dùng chúng trên một đường nóng."),
        p("Lý do thường gặp khiến người ta tìm đến request scope là người dùng hiện tại. Có một cách rẻ hơn và rõ ràng hơn: truyền nó dưới dạng tham số."),
        code("typescript", `
// Do not: per-request data in a field of a singleton
@Injectable()
export class ProgressService {
    private currentUserId?: string;                  // shared by every concurrent request
    setUser(userId: string) { this.currentUserId = userId; }
    async complete(lessonId: string) { /* uses this.currentUserId after an await */ }
}

// Do: the request's data travels as arguments; the service keeps no per-request state
@Injectable()
export class ProgressService {
    async complete(userId: string, lessonId: string) { /* ... */ }
}

@Controller("lessons")
export class ProgressController {
    constructor(private readonly progress: ProgressService) {}

    @Post(":id/complete")
    complete(@Param("id") lessonId: string, @Req() req: AuthenticatedRequest) {
        return this.progress.complete(req.user.id, lessonId);
    }
}`, "progress.service.ts"),
        p("Một singleton vẫn ổn miễn là các field của nó chỉ giữ những thứ giống nhau cho mọi request: các phụ thuộc được inject, cấu hình, cache của dữ liệu dùng chung. Bất cứ thứ gì thuộc về một request (người dùng, một transaction, một correlation id) phải đi qua tham số, hoặc vào request scope khi thật sự phải inject nó và bạn đã đo cái giá phải trả."),

        h2("5. Cách kiểm chứng cách nối"),
        bullets([
            "**Mỗi module một bài kiểm thử compile.** `await Test.createTestingModule({ imports: [ProgressModule] }).compile()` dựng ProgressModule chỉ với những gì nó khai báo và import, nên một import bị thiếu sẽ thất bại trong CI thay vì lúc deploy. Override provider database bằng một đối tượng giả nếu nó kết nối ngay khi khởi động. Đây chính là bài kiểm thử mà ticket kia còn thiếu: các unit test dùng `new`, thứ không bao giờ kiểm tra cách nối của module.",
            "**Mỗi provider một lần khai báo.** `grep -rn \"providers:\" src --include=*.module.ts` rồi kiểm tra mỗi domain service xuất hiện trong `providers` của đúng một module. Lần xuất hiện thứ hai là một instance thứ hai.",
            "**Một instance lúc runtime.** Một dòng log trong constructor, hoặc so sánh `app.get(UserService)` với instance được inject vào module khác trong một integration test, chứng minh hai module dùng chung một đối tượng.",
            "**Exports giữ nhỏ.** Đọc `exports` của mỗi module: service, không phải repository, và không có gì tồn tại chỉ để một lỗi biến mất. Hãy review các thay đổi ở `exports`, `imports` và `@Global()` như thay đổi một API công khai, vì đúng là như vậy.",
            "**Concurrency cho state theo request.** Với bất cứ thứ gì phụ thuộc vào người dùng hiện tại, gửi cùng lúc hai request cho hai người dùng (ví dụ hai lời gọi supertest trong `Promise.all`) và kiểm tra từng response. Một singleton có field `currentUserId` sẽ trượt bài kiểm thử này rất nhanh.",
        ]),

        h2("6. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Khai báo lại provider của module khác.** Chính là sự cố. Lỗi biến mất, một instance thứ hai xuất hiện. Cách nhận ra: dùng lệnh grep ở trên hoặc một dòng log trong constructor được in hai lần.",
            "**Export repository.** `exports: [UserService, UserRepository]` cho phép mọi module import bỏ qua các quy tắc của service. Cách nhận ra: đọc các danh sách `exports`: repository không bao giờ nên nằm ở đó.",
            "**Dựa vào import bắc cầu.** Mong có `UserService` trong ProgressModule vì CourseModule import UserModule. Nest dừng lúc khởi động và báo index của tham số bị thiếu; hãy import UserModule trực tiếp.",
            "**Nhầm các mảng.** Một service trong `imports` hoặc một module trong `providers`. Với trường hợp đầu, Nest dừng với lỗi rằng class có `@Injectable()` không được nằm trong mảng `imports`; với một mục trong `exports` mà module không cung cấp cũng không import, nó báo rằng không thể export một provider không thuộc module. Hãy đọc xem lỗi nêu tên mảng nào.",
            "**`@Global()` để bịt lỗi, và dữ liệu theo request trong field của singleton.** Cả hai đều tạo ra code chạy được khi demo và hỏng về sau: cái đầu giấu đồ thị phụ thuộc, cái sau trộn lẫn người dùng khi tải cao. Cách nhận ra: để ý `@Global()` trên domain module khi review, và các field như `currentUser` hay `currentTenant` trên class `@Injectable()` không khai báo scope.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Provider là private trong module của nó. Module khác chỉ inject được một provider khi module sở hữu export nó và module sử dụng import module sở hữu; imports không có tính bắc cầu, và re-export dành cho các facade có chủ đích.",
            "Đọc \"Nest can't resolve dependencies\" theo từng phần: class, danh sách tham số với `?`, token và index, và context của module. Sửa bằng một export và một import, không bao giờ bằng cách khai báo provider trong module thứ hai, vì làm vậy tạo ra instance thứ hai.",
            "Provider mặc định là singleton; giữ dữ liệu theo request trong tham số, tránh global domain module, và chỉ dùng request scope khi cần và đã đo cái giá của nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu NestJS, Modules: shared module, re-export module và global module - docs.nestjs.com/modules",
            "Tài liệu NestJS, Injection scopes: DEFAULT, REQUEST, TRANSIENT và phân cấp scope - docs.nestjs.com/fundamentals/injection-scopes",
            "Tài liệu NestJS, Common errors: \"Cannot resolve dependency\" - docs.nestjs.com/faq/common-errors",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy sơ đồ module bạn đã vẽ ở bài 1.1 và ghi cạnh mỗi ô các exports (chỉ service) và imports của nó. Sau đó, với một API bạn đang làm, chạy lệnh grep tìm providers và liệt kê mọi class được khai báo trong hai module, mọi repository được export và mọi module @Global(). Với mỗi trường hợp, viết export và import sẽ thay thế nó, và mỗi module một bài kiểm thử compile lẽ ra đã bắt được import bị thiếu."),
    ],
});
