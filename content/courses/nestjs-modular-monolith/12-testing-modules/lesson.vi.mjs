// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Kiểm thử module: unit test với đối tượng giả, integration test với testing module",
    description:
        "API có 214 unit test xanh mà vẫn đưa ra một release không boot được, một lỗ hổng validate tạo ra một admin và một lượt đăng ký học trùng. Bạn sẽ học mỗi cấp kiểm thử thấy được gì và không thấy được gì: unit test với đối tượng giả truyền vào constructor, Test.createTestingModule với overrideProvider cho cách nối module, integration test chạy với một PostgreSQL thật trong CI bằng Testcontainers, và một bài kiểm thử e2e cho một route bằng supertest - cùng cách chọn bài kiểm thử rẻ nhất lẽ ra đã bắt được từng sự cố.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Tại buổi review sự cố cho lần boot thất bại và lần cập nhật hồ sơ cấp quyền admin, trưởng nhóm kỹ thuật hỏi một câu: \"CI của chúng ta đã chạy 214 bài kiểm thử trên cả hai PR và tất cả đều đạt. Bài kiểm thử nào lẽ ra đã thất bại?\" Bạn chịu trách nhiệm trả lời: một kế hoạch kiểm thử cho CodeDev API nêu rõ cấp kiểm thử nào bắt được loại bug nào, và mỗi cấp tốn bao nhiêu trong CI.",
    },

    content: [
        h2("1. Sự cố: 214 bài kiểm thử xanh"),
        p("Mọi service trong CodeDev API đều có unit test, và đó là những bài kiểm thử tốt: nhanh, dễ đọc, viết bằng đối tượng giả truyền vào constructor như ở bài 1.2. Vậy mà tháng vừa rồi vẫn có bốn sự cố. Hãy đặt chúng cạnh các loại bài kiểm thử bạn có thể viết:"),
        code("text", `
Incident                                          unit    testing  integration  e2e
                                                  fakes   module   PostgreSQL   HTTP
Progress went from 80% back to 40% (3.2)          yes     yes      yes          yes
A learner enrolled twice in one course (3.1)      no      no       yes          yes*
The release could not boot: module cycle (4.1)   no      yes      yes**        yes
isAdmin written through PATCH /profile (4.2)      no      no       no           yes

*  only with two concurrent requests   ** only if it compiles the module graph`, "which test would have failed?"),
        p("Quy tắc tiến độ nằm trọn trong một method của service, nên một unit test thấy được nó. Ba bug còn lại nằm **giữa** các mảnh: trong đồ thị module, trong ràng buộc của database, trong global pipe được cấu hình ở `main.ts`. Một unit test thay đúng những mảnh đó bằng đối tượng giả, nên nó không thể thấy chúng. Đó không phải khuyết điểm của unit test; đó là cái giá của tốc độ. Câu trả lời cho câu hỏi của trưởng nhóm là biết mỗi cấp thấy được gì, và chỉ mua các cấp đắt ở những chỗ các cấp rẻ bị mù."),

        h2("2. Ý tưởng cốt lõi: bốn cấp, bốn câu hỏi"),
        bullets([
            "**Unit test với đối tượng giả:** \"Quy tắc này có cho câu trả lời đúng không?\" Dựng một class bằng `new`, truyền đối tượng giả vào constructor của nó. Vài mili giây. Mù với cách nối, SQL, HTTP.",
            "**Testing module** (`Test.createTestingModule`): \"Các module này có nối được với nhau không?\" Dựng đồ thị module thật bằng container của Nest, thay các phần rìa bạn chọn bằng `overrideProvider`. Bắt được vòng phụ thuộc, export và import bị thiếu, token sai. Vẫn chưa có database.",
            "**Integration test chạy với PostgreSQL:** \"Repository của tôi có làm đúng điều database thật sự sẽ làm không?\" Chạy SQL thật, migration, unique index, transaction và lock. Vài giây mỗi file.",
            "**Bài kiểm thử end-to-end qua HTTP** (supertest): \"Route này có hoạt động đúng với một client không?\" Chạy ứng dụng với các global pipe, guard và filter của nó: status code, thông báo validate, serialization.",
        ]),
        p("Hãy giữ phần lớn bài kiểm thử ở tầng đáy: quy tắc thay đổi thường xuyên và unit test thì rẻ để duy trì. Thêm một bài kiểm thử testing module cho mỗi module cộng một bài boot `AppModule`, integration test cho từng method repository dựa vào database (ràng buộc, transaction, truy vấn có join), và vài bài kiểm thử e2e cho mỗi route để kiểm tra contract mà client phụ thuộc vào: đường suôn sẻ, validate, phân quyền."),
        callout("info", "Khi nào không nên lên một cấp",
            "Đừng khởi động một container PostgreSQL để kiểm thử một hàm thuần, và đừng kiểm thử một quy tắc tính giá qua HTTP: một lần thất bại ở đó cho bạn biết ít hơn và mất nhiều thời gian hơn để tìm ra. Chỉ lên một cấp cho câu hỏi mà cấp dưới không trả lời được. Theo chiều ngược lại, đừng mock thứ bạn không sở hữu: một query builder TypeORM giả trả về đúng thứ bạn mong đợi không chứng minh được gì về SQL."),

        h2("3. Unit test: đối tượng giả qua constructor"),
        p("Vì `EnrollmentService` nhận các dependency của nó qua constructor, một bài kiểm thử có thể đưa cho nó bất cứ thứ gì có cùng các method. Không Nest, không database:"),
        code("typescript", `
// enrollments/enrollment.service.spec.ts
class InMemoryEnrollmentRepository {
  private rows: Enrollment[] = [];
  async find(userId: string, courseId: string) { return this.rows.find((r) => r.userId === userId && r.courseId === courseId); }
  async add(userId: string, courseId: string) { this.rows.push({ userId, courseId, completedAt: null }); }
  async markCompleted(userId: string, courseId: string) { const r = await this.find(userId, courseId); if (r) r.completedAt = new Date(0); }
}

const courses: Pick<CourseService, "getCourse"> = {
  getCourse: async (id) => ({ id, title: id, prerequisites: id === "nest-intro" ? ["ts-basics"] : [] }),
};

it("refuses an enrollment until the prerequisite is completed", async () => {
  const repo = new InMemoryEnrollmentRepository();
  const service = new EnrollmentService(repo as unknown as EnrollmentRepository, courses as CourseService);

  await repo.add("u1", "ts-basics");
  await expect(service.enroll("u1", "nest-intro")).rejects.toThrow(PrerequisiteNotMetError);

  await repo.markCompleted("u1", "ts-basics");
  await expect(service.enroll("u1", "nest-intro")).resolves.toBeUndefined();
});`, "enrollment.service.spec.ts"),
        p("Đây là bài kiểm thử phù hợp cho quy tắc điều kiện tiên quyết: mọi nhánh đều tới được trong vài dòng, và nó chạy trong vài mili giây. Nó cũng cho thấy rõ giới hạn của mình: đối tượng giả không có unique index, và bài kiểm thử dựng service bằng `new`, nên nó không nói gì về `EnrollmentModule`."),

        h2("4. Testing module: cách nối thật, đối tượng giả có chọn lọc"),
        p("`Test.createTestingModule()` nhận cùng metadata như `@Module()` và dựng nó bằng container thật của Nest. `overrideProvider(token)` thay một provider **ở bất cứ đâu nó được khai báo** trong đồ thị đó, nên bạn giữ nguyên cách nối và chỉ thay phần rìa tiếp xúc với thế giới bên ngoài:"),
        code("typescript", `
// enrollments/enrollment.module.spec.ts
import { Test } from "@nestjs/testing";

it("wires EnrollmentModule with CourseModule and enforces prerequisites", async () => {
  const moduleRef = await Test.createTestingModule({ imports: [EnrollmentModule] })
    .overrideProvider(EnrollmentRepository).useValue(new InMemoryEnrollmentRepository())
    .overrideProvider(CourseRepository).useValue(new InMemoryCourseRepository(seedCourses))
    .compile();

  const enrollments = moduleRef.get(EnrollmentService);
  await expect(enrollments.enroll("u1", "nest-intro")).rejects.toThrow(PrerequisiteNotMetError);
  await moduleRef.close();
});

// test/app.boot.spec.ts - the test that would have failed on PR #731
it("boots the whole module graph", async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DataSource).useValue(fakeDataSource)
    .compile();
  await moduleRef.close();
});`, "testing-module tests"),
        p("Bài kiểm thử đầu tiên thất bại nếu `EnrollmentModule` thôi import `CourseModule`, nếu `CourseModule` thôi export `CourseService`, hoặc nếu xuất hiện một vòng phụ thuộc, vì `compile()` resolve mọi constructor đúng như ứng dụng đang chạy sẽ làm. Dùng `useValue` cho một object có sẵn, `useClass` cho một class giả mà Nest cần khởi tạo, và `useFactory` khi đối tượng giả cần các provider khác. Hãy override các phần rìa (repository, HTTP client, đồng hồ, mailer), đừng bao giờ override class bạn đang kiểm thử."),
        p("Override chỉ với tới các dependency đến từ container. Một service tự tạo repository của nó bằng `new` bên trong constructor thì không override được, và đó là thêm một lý do để constructor injection là quy tắc trong khóa học này."),

        challenge("chal_quiz_nmm_431"),

        h2("5. Integration test: một PostgreSQL thật trong CI"),
        p("Tuyến phòng thủ cuối cùng chống lại lượt đăng ký học trùng ở bài 3.1 là một unique index trên `(user_id, course_id)`, và một đối tượng giả trong bộ nhớ thì không có unique index. Chỉ một database thật mới cho thấy được hai lượt đăng ký học đồng thời kết thúc với một hàng. Testcontainers khởi động một PostgreSQL dùng một lần trong Docker cho file kiểm thử, nên mọi lập trình viên và mọi lần chạy CI đều có cùng một database sạch:"),
        code("typescript", `
// enrollments/enrollment.repository.int-spec.ts
import { PostgreSqlContainer, StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { DataSource } from "typeorm";

let container: StartedPostgreSqlContainer;
let dataSource: DataSource;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  dataSource = new DataSource({
    type: "postgres",
    url: container.getConnectionUri(),
    entities: [CourseEntity, EnrollmentEntity],
    migrations: ["src/migrations/*.ts"],     // the same migrations production runs
  });
  await dataSource.initialize();
  await dataSource.runMigrations();
}, 60_000);

afterAll(async () => {
  await dataSource.destroy();
  await container.stop();
});

beforeEach(() => dataSource.query("TRUNCATE enrollments RESTART IDENTITY CASCADE"));

it("keeps one enrollment when the same learner enrolls twice at once", async () => {
  const repo = new EnrollmentRepository(dataSource);
  const results = await Promise.allSettled([repo.add("u1", "nest-intro"), repo.add("u1", "nest-intro")]);

  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await repo.countByCourse("nest-intro")).toBe(1);
});`, "enrollment.repository.int-spec.ts"),
        p("Hãy chạy migration, đừng dùng `synchronize: true`: bài kiểm thử nên thấy đúng schema mà production có. Khởi động một container cho mỗi file kiểm thử (hoặc mỗi job CI) và truncate giữa các bài kiểm thử, vì khởi động PostgreSQL mất vài giây. Nếu CI của bạn không chạy được Docker bên trong một job, một service container `postgres` trong cấu hình CI cho bạn cùng database đó; các bài kiểm thử chỉ cần một URL kết nối."),

        h2("6. Một bài kiểm thử e2e cho một route bằng supertest"),
        p("Lỗ hổng isAdmin ở bài 4.2 vô hình với mọi bài kiểm thử gọi thẳng service, vì lớp phòng thủ nằm trong `ValidationPipe` toàn cục được thiết lập ở `main.ts`. Một bài kiểm thử e2e gửi HTTP thật tới ứng dụng và vì thế cần cùng phần thiết lập đó. Hãy đặt nó vào một hàm mà cả `main.ts` lẫn các bài kiểm thử đều gọi:"),
        code("typescript", `
// src/configure-app.ts - used by main.ts and by every e2e test
export function configureApp(app: INestApplication): void {
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
}

// test/users.e2e-spec.ts
import request from "supertest";

describe("PATCH /users/me/profile", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: (ctx: ExecutionContext) => { ctx.switchToHttp().getRequest().user = { id: "u1" }; return true; } })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(() => app.close());

  it("updates the display name", () =>
    request(app.getHttpServer()).patch("/users/me/profile").send({ displayName: "Minh" }).expect(200));

  it("rejects a field that is not in the DTO", () =>
    request(app.getHttpServer())
      .patch("/users/me/profile")
      .send({ displayName: "Minh", isAdmin: true })
      .expect(400)
      .expect(({ body }) => expect(body.message).toContain("property isAdmin should not exist")));
});`, "users.e2e-spec.ts"),
        p("Bài kiểm thử này chạy với database integration ở mục 5, nên nó cũng chứng minh rằng lần cập nhật tới được bảng chỉ với các cột được phép. Hãy giữ số bài kiểm thử e2e ít và tập trung vào contract: một đường suôn sẻ, các lỗi validate và phân quyền mà client phải xử lý, và status code của các lỗi domain ở bài 2.3."),

        h2("7. Cách kiểm chứng các bài kiểm thử của bạn"),
        bullets([
            "**Xem mỗi bài kiểm thử mới thất bại một lần.** Revert bản sửa (hoặc comment dòng mà nó bảo vệ) rồi chạy: một bài kiểm thử chưa từng thất bại có thể không kiểm thử gì cả. Bài kiểm thử boot phải thất bại trên PR #731; bài kiểm thử e2e phải thất bại khi không có `forbidNonWhitelisted`.",
            "**Ghi cấp kiểm thử vào tên file** (`.spec.ts`, `.int-spec.ts`, `.e2e-spec.ts`) và chạy chúng thành các step CI riêng, nhanh nhất chạy trước, để một quy tắc hỏng thất bại trong vài giây và một phần thiết lập container hỏng không che mất nó.",
            "**Đo chi phí.** Unit test trong vài giây, integration và e2e trong một hai phút. Nếu các cấp chậm phình ra, hãy chuyển quy tắc xuống unit test thay vì bỏ qua job chậm.",
            "**Đối chiếu kế hoạch với các sự cố.** Với mỗi dòng của bảng ở mục 1, hãy chỉ ra bài kiểm thử giờ sẽ thất bại. Đó là câu trả lời cho câu hỏi của trưởng nhóm.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Đếm bài kiểm thử thay vì hỏi chúng thấy được gì.** Cách nhận ra: một bộ kiểm thử lớn mà không bài nào import `AppModule` hay mở một kết nối database.",
            "**Override class đang được kiểm thử, hoặc mọi thứ quanh nó.** Một testing module mà mọi provider đều là đối tượng giả là một unit test chậm. Cách nhận ra: `overrideProvider(EnrollmentService)` trong một bài kiểm thử của EnrollmentService.",
            "**Bài kiểm thử e2e thiếu phần thiết lập toàn cục của ứng dụng.** Pipe, filter và prefix từ `main.ts` bị thiếu, nên các bài kiểm thử validate đạt vì lý do sai hoặc thất bại một cách khó hiểu. Cách nhận ra: `useGlobalPipes` xuất hiện trong `main.ts` nhưng không có trong phần thiết lập kiểm thử; hãy tách ra `configureApp()`.",
            "**Dùng chung trạng thái database giữa các bài kiểm thử.** Một bài kiểm thử đạt khi chạy riêng và thất bại khi chạy trong bộ kiểm thử. Cách nhận ra: không có truncate hay rollback transaction giữa các bài kiểm thử; kết quả phụ thuộc vào thứ tự.",
            "**Đối tượng giả thông minh hơn hoặc ngốc hơn đồ thật.** Một repository trong bộ nhớ không có unique index để bug đăng ký học trùng lọt qua. Cách nhận ra: một quy tắc dựa vào ràng buộc của database chỉ được kiểm thử bằng đối tượng giả.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Unit test với đối tượng giả qua constructor chứng minh quy tắc một cách nhanh chóng; chúng không thấy được đồ thị module, database hay phần thiết lập HTTP.",
            "Test.createTestingModule với overrideProvider kiểm tra cách nối thật với đối tượng giả có chọn lọc; một bài kiểm thử boot của AppModule bắt được vòng phụ thuộc và export bị thiếu. Integration test chạy với PostgreSQL (Testcontainers) kiểm tra ràng buộc và SQL; bài kiểm thử e2e bằng supertest kiểm tra route mà client thấy.",
            "Chọn cấp rẻ nhất thấy được bug, và xem mỗi bài kiểm thử mới thất bại một lần trước khi bạn tin nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu NestJS: Testing (Test.createTestingModule, overrideProvider, end-to-end testing) - https://docs.nestjs.com/fundamentals/testing",
            "Testcontainers for Node.js: PostgreSQL module - node.testcontainers.org/modules/postgresql",
            "supertest - github.com/ladjs/supertest",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): lập kế hoạch kiểm thử của bạn",
            "Lấy bảng ở mục 1 và thêm năm bug gần nhất của một dự án bạn đang làm. Với mỗi bug, đánh dấu cấp rẻ nhất lẽ ra đã bắt được nó và viết tên bài kiểm thử đó. Sau đó đếm xem có bao nhiêu bài kiểm thử hiện có của bạn nằm ở mỗi cấp, và thêm một bài kiểm thử còn thiếu lẽ ra đã bắt được bug đắt giá nhất."),
    ],
});
