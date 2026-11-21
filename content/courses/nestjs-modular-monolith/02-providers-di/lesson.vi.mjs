// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Provider & dependency injection: constructor injection và đối tượng giả",
    description:
        "EnrollmentService tự tạo PgEnrollmentRepository của nó và đọc thời gian bằng new Date() bên trong các method, nên unit test của nó cần một Postgres thật và một bài kiểm thử thất bại gần như mỗi đêm khi lần chạy vắt qua nửa đêm. Bạn sẽ học provider của NestJS là gì, Nest inject tham số constructor theo token ra sao, cách gắn một token với một implementation bằng useClass, useValue và useFactory, vì sao interface không thể là token, và cách kiểm thử một service với repository trong bộ nhớ và một đồng hồ cố định. Sau đó bạn tự lắp một service như vậy trong bài tập.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Lần chạy CI hằng đêm của CodeDev API bắt đầu lúc 23:58 UTC. Ba tuần nay nó đỏ 19 trên 21 đêm, luôn ở cùng một bài kiểm thử, \"EnrollmentService lists today's enrollments\", trong khi mọi lần chạy ban ngày đều xanh. Job unit test còn cần một container Postgres, vì EnrollmentService tự mở kết nối database, nên 214 unit test mất sáu phút và thất bại với ECONNREFUSED mỗi khi container khởi động trễ. Không ai tái hiện được lỗi ban đêm trên laptop.",
    },

    content: [
        h2("1. Sự cố: một bài kiểm thử chỉ thất bại lúc nửa đêm"),
        p("Đây là báo cáo CI mà team đã phớt lờ suốt ba tuần:"),
        code("text", `
CI  nightly #412   started 2026-10-25 23:58:04 UTC   FAILED (1 of 214)

  ● EnrollmentService › lists today's enrollments
    expect(received).toHaveLength(expected)
    Expected length: 1
    Received length: 0
      at src/enrollments/enrollment.service.spec.ts:58:41
    test started 23:59:59.871, finished 00:00:00.334

History:  failed on 19 of the last 21 nightly runs, passed on all 340 daytime runs
Job:      unit tests need DATABASE_URL (Postgres service container), 6 min 12 s`, "CI report"),
        p("Service đang được kiểm thử giấu hai thứ mà bài kiểm thử không kiểm soát được:"),
        code("typescript", `
// src/enrollments/enrollment.service.ts - the version that shipped
@Injectable()
export class EnrollmentService {
    async enroll(userId: string, courseId: string): Promise<Enrollment> {
        const repo = new PgEnrollmentRepository();       // opens a pool from process.env.DATABASE_URL
        const now = new Date();                          // the machine's clock
        return repo.insert({ userId, courseId, enrolledAt: now, expiresAt: addDays(now, 30) });
    }

    async enrolledOn(day: string): Promise<Enrollment[]> {   // day = "2026-10-25"
        return new PgEnrollmentRepository().findByDay(day);
    }
}`, "enrollment.service.ts"),
        code("typescript", `
it("lists today's enrollments", async () => {
    await service.enroll("u1", "c42");
    const today = new Date().toISOString().slice(0, 10);
    expect(await service.enrolledOn(today)).toHaveLength(1);
});`, "enrollment.service.spec.ts"),
        p("Đọc các mốc thời gian trong báo cáo. Lượt đăng ký học được lưu vào khoảng 23:59:59.9, nên ngày của nó là `2026-10-25`. Bài kiểm thử tính `today` vài trăm mili giây sau đó, đã qua nửa đêm: `2026-10-26`. Hai lần gọi `new Date()`, một trong service và một trong bài kiểm thử, rơi vào hai ngày khác nhau. Trong trường hợp này service không có lỗi; bài kiểm thử mới sai. Nhưng không ai chứng minh được điều đó, vì không ai chạy được code vào đúng lúc 23:59:59.9 theo ý muốn."),

        h2("2. Đọc bằng chứng: các phụ thuộc bị giấu"),
        p("Phụ thuộc là bất cứ thứ gì một class cần mà nó không tính ra từ chính các tham số của mình: một database, thời gian hiện tại, một số ngẫu nhiên, cấu hình, một service khác. Khi class tự tạo phụ thuộc, bên gọi (và bài kiểm thử) không thể chọn nó. Tìm chúng bằng một lần tìm kiếm:"),
        code("bash", `
$ grep -rnE "new Pg[A-Za-z]+\\(|new Date\\(\\)|Date\\.now\\(\\)|process\\.env\\." src --include=*.service.ts
src/enrollments/enrollment.service.ts:9:   const repo = new PgEnrollmentRepository();
src/enrollments/enrollment.service.ts:10:  const now = new Date();
src/enrollments/enrollment.service.ts:15:  return new PgEnrollmentRepository().findByDay(day);
src/progress/progress.service.ts:41:       const completedAt = new Date();
src/users/user.service.ts:22:              if (process.env.STREAK_GRACE_HOURS) {`, "terminal"),
        p("Mỗi kết quả khớp là một quyết định service đưa ra thay cho mọi bên gọi: dùng database nào, bây giờ là mấy giờ, cấu hình nào được áp dụng. Kéo theo ba hệ quả, và sự cố cho thấy cả ba:"),
        bullets([
            "**Bài kiểm thử cần đồ thật.** Một unit test của `enroll` cần một Postgres đang chạy, đúng schema và một bảng sạch. Tức là sáu phút mỗi lần chạy và một lần thất bại mỗi khi container khởi động chậm.",
            "**Không chọn được thời gian.** Bạn không thể kiểm thử \"lượt đăng ký học hết hạn sau 30 ngày\" hay \"ngay trước nửa đêm\" mà không phải chờ, và không thể tái hiện lỗi ban đêm lúc 10 giờ sáng.",
            "**Mỗi lần gọi dựng một pool mới.** `new PgEnrollmentRepository()` cho mỗi lần gọi nghĩa là ở production cũng mở kết nối cho mỗi request; không ai quyết định điều đó, nó cứ thế xảy ra.",
        ]),

        h2("3. Ý tưởng cốt lõi: xin phụ thuộc, đừng tự tạo"),
        p("**Dependency injection** đảo ngược quyết định đó. Class khai báo những gì nó cần dưới dạng tham số constructor, và ai tạo class thì truyền chúng vào. Ở production đó là Nest; trong unit test đó là bạn, với các đối tượng giả. Bản thân class không còn biết nó nhận database nào hay đồng hồ nào."),
        h3("Provider và container của Nest"),
        p("Trong NestJS, một **provider** là bất cứ thứ gì framework có thể tạo ra và inject: thường là một class được đánh dấu `@Injectable()` và liệt kê trong `providers` của một module. Khi Nest dựng một module, nó đọc kiểu tham số constructor của mỗi provider, tìm một provider cho từng tham số, tạo provider đó trước (hoặc dùng lại instance đã có) rồi truyền vào. Mặc định mỗi provider được tạo một lần và dùng chung cho mọi thứ trong module xin nó (bài 1.3 nói về scope)."),
        p("Làm sao Nest biết kiểu tham số lúc runtime, khi type của TypeScript đã bị xóa? Với `emitDecoratorMetadata: true` trong `tsconfig.json` (Nest CLI đặt sẵn), trình biên dịch ghi lại kiểu tham số constructor của mọi class có decorator thành metadata. Đó là lý do `@Injectable()` quan trọng ngay cả với một class không có tùy chọn nào: không có decorator thì không có metadata nào được sinh ra, và Nest tạo class mà không truyền tham số nào."),
        p("Nest khớp tham số với provider theo **token**. Với `constructor(private readonly repo: EnrollmentRepository)` token chính là class `EnrollmentRepository`. Một mục trong `providers` của module cho biết giá trị nào được đưa ra cho một token:"),
        code("typescript", `
providers: [
    EnrollmentService,                                              // short for { provide: EnrollmentService, useClass: EnrollmentService }
    { provide: EnrollmentRepository, useClass: PgEnrollmentRepository },   // token -> implementation
    { provide: Clock, useValue: { now: () => new Date() } },               // token -> a ready-made object
    {
        provide: ACCESS_DAYS,                                       // a string or symbol token, injected with @Inject(ACCESS_DAYS)
        useFactory: (config: ConfigService) => config.get<number>("ACCESS_DAYS", 30),
        inject: [ConfigService],
    },
]`, "provider forms"),
        h3("Interface không phải là token"),
        p("Interface của TypeScript không tồn tại lúc runtime, nên Nest không thể khớp theo nó. Một tham số constructor có kiểu là interface được ghi lại là `Object`, và Nest không tìm được provider cho nó. Hãy dùng một **abstract class** làm contract: nó mô tả các method giống interface, nó tồn tại lúc runtime, và nó có thể làm token. (Token dạng string hoặc symbol với `@Inject(TOKEN)` cũng được; abstract class giữ type và token trong cùng một tên.)"),
        callout("info", "Khi nào không nên inject",
            "Hãy inject những thứ có state, có side effect hoặc có nhiều hơn một implementation: một repository, một đồng hồ, một HTTP client, service của domain khác. Đừng biến mọi thứ thành provider. Một hàm thuần như quotePrice(outline) ở bài 1.1, một value object hay một DTO thì chỉ cần import rồi gọi; bọc nó trong một provider chỉ thêm một token và một đối tượng giả cho bài kiểm thử mà chẳng được gì. Và đừng tạo abstract class cho mọi service \"phòng khi\" sẽ có implementation thứ hai: với repository và đồng hồ, implementation thứ hai đã có sẵn, chính là đối tượng giả mà bài kiểm thử cần. Bài 3.3 xem xét khi nào một lớp trừu tượng repository đáng giá. Cuối cùng, một constructor có tám tham số không phải là vấn đề của dependency injection: class đó làm quá nhiều việc, và đó là vấn đề ranh giới module (bài 1.1)."),

        challenge("chal_quiz_nmm_121"),

        h2("4. Ví dụ hoàn chỉnh: EnrollmentService với một repository và một đồng hồ"),
        p("Bắt đầu với hai contract. Cả hai đều là abstract class, nên có thể dùng làm token:"),
        code("typescript", `
// src/common/clock.ts
import { Injectable } from "@nestjs/common";

export abstract class Clock {
    abstract now(): Date;
}

@Injectable()
export class SystemClock implements Clock {
    now(): Date {
        return new Date();                 // the only new Date() in the application code
    }
}

// src/enrollments/enrollment.repository.ts
export type Enrollment = { userId: string; courseId: string; enrolledAt: Date; expiresAt: Date };

export abstract class EnrollmentRepository {
    abstract insert(enrollment: Enrollment): Promise<Enrollment>;
    abstract findByDay(day: string): Promise<Enrollment[]>;
}`, "contracts"),
        p("Implementation Postgres nhận service database dùng chung thay vì tự mở pool:"),
        code("typescript", `
// src/enrollments/pg-enrollment.repository.ts
@Injectable()
export class PgEnrollmentRepository implements EnrollmentRepository {
    constructor(private readonly db: DatabaseService) {}

    async insert(e: Enrollment): Promise<Enrollment> {
        await this.db.query(
            "INSERT INTO enrollments (user_id, course_id, enrolled_at, expires_at) VALUES ($1, $2, $3, $4)",
            [e.userId, e.courseId, e.enrolledAt, e.expiresAt],
        );
        return e;
    }

    async findByDay(day: string): Promise<Enrollment[]> {
        return this.db.query(/* ... WHERE enrolled_at::date = $1 */ "...", [day]);
    }
}`, "pg-enrollment.repository.ts"),
        p("Giờ service chỉ xin. Constructor của nó là danh sách đầy đủ những gì nó phụ thuộc, và parameter property của TypeScript (`private readonly`) lưu từng thứ thành một field:"),
        code("typescript", `
// src/enrollments/enrollment.service.ts
const ACCESS_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class EnrollmentService {
    constructor(
        private readonly enrollments: EnrollmentRepository,
        private readonly clock: Clock,
    ) {}

    enroll(userId: string, courseId: string): Promise<Enrollment> {
        const now = this.clock.now();
        const expiresAt = new Date(now.getTime() + ACCESS_DAYS * DAY_MS);   // new Date(ms) builds a date; it does not read the clock
        return this.enrollments.insert({ userId, courseId, enrolledAt: now, expiresAt });
    }

    enrolledOn(day: string): Promise<Enrollment[]> {
        return this.enrollments.findByDay(day);
    }
}

// src/enrollments/enrollment.module.ts
@Module({
    imports: [DatabaseModule],
    providers: [
        EnrollmentService,
        { provide: EnrollmentRepository, useClass: PgEnrollmentRepository },
        { provide: Clock, useClass: SystemClock },
    ],
    exports: [EnrollmentService],
})
export class EnrollmentModule {}`, "enrollment.service.ts and enrollment.module.ts"),
        h3("Bài kiểm thử: class thuần, không Nest, không database"),
        p("Một unit test làm đúng điều Nest làm ở production: nó gọi constructor. Mỗi đối tượng giả chỉ vài dòng và nằm cạnh các bài kiểm thử:"),
        code("typescript", `
class FixedClock implements Clock {
    private time: number;
    constructor(iso: string) { this.time = Date.parse(iso); }
    now(): Date { return new Date(this.time); }
    advance(ms: number): void { this.time += ms; }
}

class InMemoryEnrollmentRepository implements EnrollmentRepository {
    readonly rows: Enrollment[] = [];
    async insert(e: Enrollment) { this.rows.push(e); return e; }
    async findByDay(day: string) { return this.rows.filter((e) => e.enrolledAt.toISOString().startsWith(day)); }
}

it("keeps an enrollment made at 23:59:59.9 on that day", async () => {
    const clock = new FixedClock("2026-10-25T23:59:59.900Z");
    const service = new EnrollmentService(new InMemoryEnrollmentRepository(), clock);

    await service.enroll("u1", "c42");
    clock.advance(200);                                   // now 00:00:00.100 on the 26th

    expect(await service.enrolledOn("2026-10-25")).toHaveLength(1);
    expect(await service.enrolledOn("2026-10-26")).toHaveLength(0);
});`, "enrollment.service.spec.ts"),
        p("Bài kiểm thử này cố ý tái hiện lỗi ban đêm, vào bất kỳ giờ nào trong ngày, chỉ trong vài mili giây. Nó cũng cho thấy bài kiểm thử cũ thực ra muốn kiểm tra điều gì, và nó không cần `DATABASE_URL`. Việc `PgEnrollmentRepository` có tính ngày theo cùng cách hay không là một câu hỏi riêng, dành cho một integration test nhỏ chạy với database thật (bài 4.3), không phải thứ mà mọi unit test đều phải trả giá."),
        h3("Cùng cách nối đó bên trong Nest"),
        p("Khi bạn cũng muốn kiểm tra cách nối của module, hãy dựng nó bằng testing module và chỉ thay thế thế giới bên ngoài. `Test.createTestingModule` nhận cùng metadata như `@Module()`; `overrideProvider` thay giá trị của một token:"),
        code("typescript", `
import { Test } from "@nestjs/testing";

const clock = new FixedClock("2026-10-25T23:59:59.900Z");
const moduleRef = await Test.createTestingModule({ imports: [EnrollmentModule] })
    .overrideProvider(EnrollmentRepository).useValue(new InMemoryEnrollmentRepository())
    .overrideProvider(Clock).useValue(clock)
    .compile();

const service = moduleRef.get(EnrollmentService);    // built by Nest, with the fakes injected`, "enrollment.module.spec.ts"),
        p("Để ý một chi tiết: `EnrollmentModule` vẫn import `DatabaseModule`, nên với cách dựng này Nest vẫn tạo service database, dù không gì dùng đến nó. Nếu service đó kết nối ngay khi khởi động, hãy override cả nó. Unit test ở trên tránh hẳn câu hỏi này; hãy dùng testing module khi chính cách nối là thứ bạn muốn kiểm thử."),

        h2("5. Đến lượt bạn: inject repository và đồng hồ"),
        p("Quyền truy cập Premium trên CodeDev kéo dài 30 ngày kể từ lúc người học đăng ký học. Hãy viết một `EnrollmentService` có constructor nhận một `EnrollmentRepository` và một `Clock`, với `enroll`, `hasAccess` và `daysLeft`. Runner kiểm thử dựng nó với một repository trong bộ nhớ (có lúc đã chứa sẵn lượt đăng ký học, có lúc bị một công cụ admin thay đổi sau lưng bạn) và một đồng hồ cố định chỉ chạy khi bài kiểm thử bảo nó chạy, rồi thực hiện một danh sách thao tác. Quy tắc chính xác nằm trong mô tả bài tập và trong các comment của file khởi đầu."),
        challenge("chal_coding_nmm_122"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Unit test chạy không cần database.** `DATABASE_URL= npx jest src/enrollments` phải qua. Nếu một unit test cần biến này, nghĩa là vẫn có class nào đó tự tạo kết nối.",
            "**Lệnh grep ở mục 2 chỉ tìm thấy các điểm biên.** `new Date()` và `Date.now()` chỉ được xuất hiện trong `SystemClock` và không ở đâu khác trong các service; `new Pg...` chỉ ở phần nối module (tốt hơn: không ở đâu cả, vì Nest tạo chúng). Hãy chạy nó trong CI.",
            "**Quy tắc phụ thuộc thời gian có bài kiểm thử ở các điểm biên.** Một đồng hồ cố định biến \"đúng lúc hết hạn\", \"một mili giây trước nửa đêm\" và \"29 tháng 2\" thành các ca kiểm thử bình thường. Nếu một bài kiểm thử như vậy khó viết, thì thời gian vẫn còn bị giấu ở đâu đó.",
            "**Lỗi nối xuất hiện lúc khởi động.** Thiếu một provider làm `npm run start:dev` (hoặc `Test.createTestingModule(...).compile()`) thất bại ngay với \"Nest can't resolve dependencies of ...\" và nêu tên tham số; bài 1.3 chỉ cách đọc lỗi này. Một unit test dùng `new` không kiểm tra cách nối, nên hãy giữ một bài kiểm thử compile module thật.",
        ]),

        h2("7. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Tạo phụ thuộc bên trong class.** `new PgEnrollmentRepository()`, `new Date()`, `new HttpClient()` trong một method. Cách nhận ra: dùng lệnh grep ở trên, hoặc khi một unit test cần biến môi trường hay mạng.",
            "**Interface làm kiểu cho constructor.** `constructor(private readonly clock: Clock)` với `interface Clock` vẫn compile được, nhưng ứng dụng thất bại lúc khởi động và thông báo lỗi nhắc tới `Object` thay vì tên một class. Hãy dùng abstract class, hoặc token dạng symbol với `@Inject(CLOCK)`.",
            "**Provider thiếu `@Injectable()`.** Không có decorator nghĩa là không có metadata của constructor, nên Nest gọi constructor không tham số và lần gọi method đầu tiên thất bại với `TypeError: Cannot read properties of undefined`. Cách nhận ra: một phụ thuộc là `undefined` dù module đã liệt kê đủ mọi provider.",
            "**Vá biến toàn cục thay vì inject.** `jest.useFakeTimers()` có thể đóng băng `Date`, và `jest.mock(\"./pg-enrollment.repository\")` có thể thay một module, nên service cũ vẫn kiểm thử được. Nhưng bài kiểm thử nào cũng phải nhớ làm việc đó, bản vá áp dụng cho mọi thứ trong tiến trình, và code vẫn giấu các phụ thuộc của nó. Cách nhận ra: mọi file kiểm thử của một service đều bắt đầu bằng cùng các mock.",
            "**Đối tượng giả dễ dãi hơn đồ thật.** Một repository trong bộ nhớ chấp nhận lượt đăng ký học trùng lặp trong khi Postgres từ chối sẽ khiến một service hỏng vẫn qua. Hãy giữ đối tượng giả nhỏ, cho nó cùng quy tắc với implementation thật, và kiểm tra cả hai bằng một bộ kiểm thử dùng chung (bài 4.3).",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một service nên xin các phụ thuộc của nó (repository, đồng hồ, service khác) dưới dạng tham số constructor thay vì tự tạo; khi đó production và bài kiểm thử đều truyền được thứ mình cần.",
            "Nest inject theo token: một class, một abstract class hoặc một string/symbol, được gắn bằng useClass, useValue hoặc useFactory trong providers của module. Interface bị xóa lúc runtime và không thể làm token.",
            "Kiểm thử quy tắc bằng constructor thuần, một repository trong bộ nhớ và một đồng hồ cố định; giữ một bài kiểm thử compile module thật để kiểm tra cách nối.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu NestJS, Providers: dependency injection và đăng ký provider - docs.nestjs.com/providers",
            "Tài liệu NestJS, Custom providers: useClass, useValue, useFactory và token không phải class - docs.nestjs.com/fundamentals/custom-providers",
            "Tài liệu NestJS, Testing: Test.createTestingModule và overrideProvider - docs.nestjs.com/fundamentals/testing",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy lệnh grep ở mục 2 trên một API bạn đang làm. Với mỗi kết quả khớp, quyết định đó là một phụ thuộc thật (chuyển nó vào constructor, với token là abstract class khi bài kiểm thử cần đối tượng giả) hay một phép tính thuần (để nguyên là một hàm). Sau đó chọn một quy tắc phụ thuộc thời gian, như chuỗi ngày học, thời hạn hết hạn hay hạn chót, và viết bài kiểm thử ở điểm biên của nó: một mili giây trước và đúng tại ranh giới, với một đồng hồ cố định."),
    ],
});
