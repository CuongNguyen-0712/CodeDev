// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Repository & ranh giới persistence: khi nào một lớp trừu tượng đáng giá",
    description:
        "Một migration bên trong EnrollmentModule làm hỏng bảng xếp hạng, bản export của admin và trang tiến độ, vì ba module khác import ORM entity của nó và tự viết truy vấn. Bạn sẽ học repository như một port do module domain sở hữu, implementation PostgreSQL như một adapter, một implementation trong bộ nhớ cho kiểm thử, injection token cho interface trong NestJS, vì sao ORM entity không được vượt qua ranh giới module, và khi nào lớp trừu tượng này không đáng giá.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (EnrollmentModule)",
        problem:
            "PR #1302 thay cột status của enrollments bằng cancelled_at (NULL nghĩa là đang hoạt động), để các lượt hủy giữ được ngày hủy. Migration chạy xong, tsc qua, các bài kiểm thử của EnrollmentModule đạt. Mười phút sau khi deploy, GET /leaderboard/courses trả lời 500 với \"column e.status does not exist\", bản export CSV danh sách người học của một khóa học dành cho admin trả về rỗng, và trang tiến độ đếm người học đã hủy như đang hoạt động. Không module nào trong số đó bị thay đổi trong PR. Cả ba đều import EnrollmentEntity từ src/enrollments và tự truy vấn bảng enrollments.",
    },

    content: [
        h2("1. Sự cố: một thay đổi riêng tư với hậu quả công khai"),
        p("EnrollmentModule sở hữu bảng `enrollments` (bài 1.1), và PR #1302 thay đổi nó theo cách cẩn thận: migration, entity, repository và các bài kiểm thử của module trong một commit. Rắc rối nằm ở chỗ khác. Trong một năm, các module khác đã tìm ra lối tắt tới cùng dữ liệu đó:"),
        code("typescript", `
// src/leaderboard/leaderboard.service.ts
import { EnrollmentEntity } from "../enrollments/enrollment.entity";     // another module's ORM entity

async learnersPerCourse() {
    return this.dataSource.getRepository(EnrollmentEntity)
        .createQueryBuilder("e")
        .select("e.courseId", "courseId").addSelect("COUNT(*)", "learners")
        .where("e.status = :status", { status: "active" })                 // a column name in a string
        .groupBy("e.courseId")
        .getRawMany();
}`, "leaderboard.service.ts"),
        p("Không trình biên dịch nào kiểm tra được string `\"e.status = :status\"`, và không bài kiểm thử nào trong EnrollmentModule chạy câu truy vấn này. Entity vốn để mô tả bảng cho repository riêng của EnrollmentModule. Một khi các module khác import nó, hình dạng của bảng trở thành một API công khai mà không ai đồng ý duy trì."),

        h2("2. Đọc bằng chứng"),
        p("Bắt đầu từ lỗi, rồi tìm mọi nơi phụ thuộc vào thứ đã thay đổi:"),
        code("text", `
[Nest] 41  - 10/22/2026, 10:14:03 AM   ERROR [ExceptionsHandler] column e.status does not exist
QueryFailedError: column e.status does not exist
    at PostgresQueryRunner.query (node_modules/typeorm/driver/postgres/PostgresQueryRunner.js)
    at LeaderboardService.learnersPerCourse (src/leaderboard/leaderboard.service.ts:31:22)`, "API log"),
        code("bash", `
$ grep -rln "enrollment.entity" src --include=*.ts | grep -v "^src/enrollments/"
src/leaderboard/leaderboard.service.ts
src/admin/course-export.service.ts
src/progress/progress-overview.service.ts

$ grep -rn "status" src/admin/course-export.service.ts src/progress/progress-overview.service.ts
src/admin/course-export.service.ts:44:      where: { courseId, status: "active" as any },
src/progress/progress-overview.service.ts:19:  // learners = all enrollments of the course (status checked by EnrollmentModule?)`, "terminal"),
        p("Ba module, ba kiểu thất bại khác nhau: một mẩu SQL thô bị crash, một phép ép kiểu sang `any` đã làm trình biên dịch im lặng và giờ không khớp gì, và một câu truy vấn chưa bao giờ lọc gì và giờ đếm cả người học đã hủy. Bug không nằm ở dòng nào trong ba dòng đó. Nó nằm ở chỗ hiểu biết \"thế nào là một lượt đăng ký học đang hoạt động\" sống ở bốn nơi thay vì một."),

        h2("3. Ý tưởng cốt lõi: module sở hữu một port, database là một adapter"),
        p("Một **repository** cho code domain một cách giống như collection để tải và lưu các object của nó mà không cần biết chúng được lưu thế nào. Trong một modular monolith, từ quan trọng là **sở hữu**: repository thuộc về module sở hữu bảng, và nó nói ngôn ngữ của module đó."),
        bullets([
            "**Port** là một interface do module domain viết, bằng thuật ngữ của domain: `findByUserAndCourse`, `create`, `save`, `countActiveByCourse`. Nó nhận và trả về các kiểu domain thuần (`Enrollment`), không bao giờ là ORM entity, query builder hay object kết nối. Nó nằm cạnh service dùng nó.",
            "**Adapter** cài đặt port cho một công nghệ. `PgEnrollmentRepository` dùng TypeORM và PostgreSQL; nó là file duy nhất biết entity, tên cột và rằng \"active\" giờ nghĩa là `cancelled_at IS NULL`. Nó ánh xạ hàng thành object domain trên đường trả ra.",
            "**Một adapter thứ hai cho kiểm thử.** `InMemoryEnrollmentRepository` cài đặt cùng port bằng một `Map`, để các quy tắc đăng ký học và tiến độ từ hai bài trước chạy trong vài mili giây mà không cần database.",
            "**Các module khác không bao giờ thấy cả hai.** EnrollmentModule export `EnrollmentService` (bài 1.3), với một method như `countActiveByCourse()`. Bảng xếp hạng hỏi service; nó không nhận được repository, entity hay bảng.",
        ]),
        p("Với ranh giới đó, PR #1302 lẽ ra chỉ thay đổi adapter và không gì khác: `countActiveByCourse` của port giữ nguyên ý nghĩa, SQL của adapter đổi từ `status = 'active'` sang `cancelled_at IS NULL`, và các bài kiểm thử của EnrollmentModule bao cả hai."),
        h3("Khi nào lớp trừu tượng không đáng giá"),
        p("Một repository interface là một tầng, và một tầng có cái giá của nó: thêm một file cho mỗi module, code ánh xạ giữa hàng và object domain, và một đối tượng giả phải tiếp tục hành xử giống đồ thật. Nó đáng giá khi có thứ cần bảo vệ. Nhiều khi nó không đáng giá:"),
        bullets([
            "**CRUD đơn giản.** Một module admin cho tag khóa học mà service chuyển mọi lời gọi thẳng xuống database (tạo, đổi tên, xóa, liệt kê) không có quy tắc nào để kiểm thử mà không cần database. Một interface, một adapter và một đối tượng giả sẽ phản chiếu ORM từng dòng một. Hãy inject trực tiếp ORM repository hoặc query builder và kiểm thử nó với một PostgreSQL thật.",
            "**Cố ý dùng một query builder ở mọi nơi.** Một số team chuẩn hóa dùng Prisma, Drizzle hoặc Kysely cho toàn bộ codebase và chạy kiểm thử với một database thật trong container. Bọc client đó trong một repository cho mỗi module thêm code mà không thêm một ranh giới nào ai cần. Ranh giới module vẫn áp dụng: chỉ module sở hữu mới truy vấn bảng của nó.",
            "**Một `Repository<T>` chung chung.** `findById`, `findAll`, `save`, `delete` cho mọi kiểu lại chính là ORM, dưới một cái tên khác. Nếu port không có method nào bằng thuật ngữ domain, nó chẳng bảo vệ gì cả.",
        ]),
        p("Nguyên tắc chung: dùng port khi module có **quy tắc domain đáng được kiểm thử mà không cần database** (đăng ký học, tiến độ) hoặc khi phần lưu trữ của nó **có khả năng thay đổi phía sau một ý nghĩa ổn định** (cột status). Bỏ qua nó với CRUD mỏng. Dù thế nào, đừng bao giờ để module khác chạm vào bảng hay entity."),

        h2("4. Ví dụ hoàn chỉnh: port đăng ký học trong NestJS"),
        p("Port và token của nó nằm trong thư mục domain và không import gì từ TypeORM:"),
        code("typescript", `
// src/enrollments/enrollment.repository.ts - the port
export type Enrollment = { id: string; userId: string; courseId: string; status: "active" | "cancelled" };

export interface EnrollmentRepository {
    findByUserAndCourse(userId: string, courseId: string): Promise<Enrollment | null>;
    create(userId: string, courseId: string): Promise<Enrollment>;
    save(enrollment: Enrollment): Promise<void>;
    countActiveByCourse(): Promise<Map<string, number>>;
}

export const ENROLLMENT_REPOSITORY = Symbol("ENROLLMENT_REPOSITORY");`, "enrollment.repository.ts"),
        h3("Vì sao cần token"),
        p("Nest giải quyết các phụ thuộc của constructor từ type metadata mà TypeScript phát ra cho các class có decorator. Một interface không có giá trị lúc runtime, nên với `constructor(private readonly enrollments: EnrollmentRepository)` kiểu được phát ra là `Object`, và Nest thất bại lúc khởi động với \"Nest can't resolve dependencies of the EnrollmentService (?)... the argument Object at index [0]\". Một **token** cho phụ thuộc một cái tên lúc runtime: module đăng ký một implementation dưới token đó, và constructor yêu cầu nó bằng `@Inject()`. Bài 1.2 dùng một abstract class thay thế, vốn vừa là kiểu vừa là token; cả hai đều chạy được. Một symbol token giữ port là một kiểu thuần và cho phép bạn đăng ký nhiều implementation của một interface dưới các token khác nhau."),
        code("typescript", `
// src/enrollments/persistence/pg-enrollment.repository.ts - the adapter (not exported from the module)
@Injectable()
export class PgEnrollmentRepository implements EnrollmentRepository {
    constructor(@InjectRepository(EnrollmentEntity) private readonly rows: Repository<EnrollmentEntity>) {}

    async findByUserAndCourse(userId: string, courseId: string): Promise<Enrollment | null> {
        const row = await this.rows.findOneBy({ userId, courseId });
        return row ? toDomain(row) : null;
    }

    async countActiveByCourse(): Promise<Map<string, number>> {
        const rows = await this.rows.createQueryBuilder("e")
            .select("e.courseId", "courseId").addSelect("COUNT(*)::int", "learners")
            .where("e.cancelledAt IS NULL")                                   // the meaning of "active" lives here
            .groupBy("e.courseId").getRawMany<{ courseId: string; learners: number }>();
        return new Map(rows.map((r) => [r.courseId, r.learners]));
    }
    // create and save: insert / update, then toDomain
}

function toDomain(row: EnrollmentEntity): Enrollment {
    return { id: row.id, userId: row.userId, courseId: row.courseId, status: row.cancelledAt ? "cancelled" : "active" };
}`, "pg-enrollment.repository.ts"),
        code("typescript", `
// src/enrollments/enrollment.module.ts
@Module({
    imports: [TypeOrmModule.forFeature([EnrollmentEntity]), CourseModule],
    controllers: [EnrollmentController],
    providers: [
        EnrollmentService,
        { provide: ENROLLMENT_REPOSITORY, useClass: PgEnrollmentRepository },
    ],
    exports: [EnrollmentService],              // not the token, not the entity
})
export class EnrollmentModule {}

// src/enrollments/enrollment.service.ts
@Injectable()
export class EnrollmentService {
    constructor(
        @Inject(ENROLLMENT_REPOSITORY) private readonly enrollments: EnrollmentRepository,
        private readonly courses: CourseService,
    ) {}

    countActiveByCourse(): Promise<Map<string, number>> {
        return this.enrollments.countActiveByCourse();          // what LeaderboardService calls now
    }
    // enroll(): the rules from lesson 3.1
}`, "enrollment.module.ts"),
        p("Adapter trong bộ nhớ thì nhỏ, và nó tuân theo cùng các quy tắc như database: nó trả về bản sao, như các hàng đọc từ PostgreSQL, và nó từ chối lượt đăng ký học thứ hai cho cùng người học và khóa học, như ràng buộc unique:"),
        code("typescript", `
// src/enrollments/testing/in-memory-enrollment.repository.ts
export class InMemoryEnrollmentRepository implements EnrollmentRepository {
    private readonly rows = new Map<string, Enrollment>();
    private nextId = 1;

    async findByUserAndCourse(userId: string, courseId: string) {
        const row = [...this.rows.values()].find((e) => e.userId === userId && e.courseId === courseId);
        return row ? { ...row } : null;
    }
    async create(userId: string, courseId: string) {
        if (await this.findByUserAndCourse(userId, courseId)) throw new UniqueViolationError("enrollments_user_course_key");
        const row: Enrollment = { id: \`enr_\${this.nextId++}\`, userId, courseId, status: "active" };
        this.rows.set(row.id, row);
        return { ...row };
    }
    async save(enrollment: Enrollment) { this.rows.set(enrollment.id, { ...enrollment }); }
    async countActiveByCourse() { /* count rows with status "active" per courseId */ return new Map<string, number>(); }
}`, "in-memory-enrollment.repository.ts"),
        p("Một unit test tự tay dựng service với đối tượng giả (bài 1.2). Một bài kiểm thử module giữ cách nối thật và chỉ đổi adapter, bằng cách override token:"),
        code("typescript", `
const moduleRef = await Test.createTestingModule({ imports: [EnrollmentModule] })
    .overrideProvider(ENROLLMENT_REPOSITORY).useValue(new InMemoryEnrollmentRepository())
    .overrideProvider(CourseService).useValue(fakeCourses)
    .overrideProvider(getRepositoryToken(EnrollmentEntity)).useValue({})   // forFeature's repository needs a DataSource
    .compile();
const service = moduleRef.get(EnrollmentService);`, "enrollment.module.spec.ts"),
        p("Lần override cuối có mặt vì module vẫn import `TypeOrmModule.forFeature([EnrollmentEntity])`. Repository provider của nó vẫn được tạo dù không còn gì dùng tới, và nếu không có `TypeOrmModule.forRoot()` trong bài kiểm thử thì nó không tìm được `DataSource`, nên `compile()` sẽ thất bại. `getRepositoryToken` từ `@nestjs/typeorm` gọi tên provider đó; override nó bằng một giá trị rỗng sẽ gỡ bỏ phụ thuộc này."),

        challenge("chal_quiz_nmm_331"),

        h2("5. Cách kiểm chứng ranh giới"),
        bullets([
            "**Một bộ kiểm thử contract, hai adapter.** Viết các bài kiểm thử repository một lần dưới dạng một hàm nhận một factory, và chạy nó với `InMemoryEnrollmentRepository` trong mọi lần chạy kiểm thử và với `PgEnrollmentRepository` cùng một PostgreSQL thật trong CI. Nếu đối tượng giả và database không khớp nhau (bản sao, bản trùng, ý nghĩa của \"active\"), bộ kiểm thử bắt được trước khi một bài kiểm thử service đạt vì một lý do sai.",
            "**Không có entity nào bên ngoài module của nó.** Lệnh `grep` từ mục 2 phải không in ra gì. Biến điều đó thành vĩnh viễn bằng một rule lint: ESLint `no-restricted-imports` với một pattern như `**/enrollments/persistence/**` and `**/*.entity`, hoặc một rule dependency-cruiser cấm import vào thư mục của module khác ngoại trừ các file công khai của nó.",
            "**Port không có import ORM nào.** `grep -n \"typeorm\" src/enrollments/enrollment.repository.ts src/enrollments/enrollment.service.ts` không in ra gì: chỉ adapter và file module biết ORM.",
            "**Lặp lại sự cố.** Đổi tên cột lần nữa trong một branch: chỉ các file dưới `src/enrollments/` cần thay đổi, và bộ kiểm thử contract với PostgreSQL phải thất bại cho đến khi adapter được cập nhật.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Interface không có token.** Nó compile được, rồi ứng dụng thất bại lúc khởi động với \"argument Object at index [0]\". Cách nhận ra: thông báo lỗi đó, hoặc một tham số constructor có kiểu là interface mà không có `@Inject()`.",
            "**Port trả về ORM entity.** `findByUserAndCourse(): Promise<EnrollmentEntity>` trao lazy relation, tên cột và các kiểu TypeORM cho mọi bên gọi; ranh giới chỉ tồn tại trên giấy. Cách nhận ra: file port import từ `typeorm` hoặc từ một file `.entity`.",
            "**Export repository hoặc entity từ module.** `exports: [ENROLLMENT_REPOSITORY]` hoặc `TypeOrmModule` được re-export cho phép module khác bỏ qua service và các quy tắc của nó. Cách nhận ra: trong mảng `exports` của module: service, không phải repository.",
            "**Đối tượng giả dễ tính hơn database.** Một repository trong bộ nhớ trả về chính các object nó lưu (nên thay đổi vẫn dính mà không cần `save`) hoặc chấp nhận bản trùng sẽ khiến các service hỏng vẫn đạt. Cách nhận ra: bộ kiểm thử contract dùng chung.",
            "**Lớp trừu tượng cho một module không có quy tắc.** Một port, một adapter và một đối tượng giả cho một module CRUD mà service chuyển tiếp mọi lời gọi. Cách nhận ra: mọi method của service chỉ dài một dòng và mọi bài kiểm thử chỉ kiểm tra rằng một mock đã được gọi.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Repository là một port do module sở hữu bảng sở hữu: một interface bằng thuật ngữ domain, trả về object domain. Implementation PostgreSQL là một adapter, nơi duy nhất biết entity và các cột; một adapter trong bộ nhớ chạy các quy tắc trong kiểm thử.",
            "Interface không tồn tại lúc runtime, nên NestJS cần một token: đăng ký `{ provide: ENROLLMENT_REPOSITORY, useClass: PgEnrollmentRepository }`, inject bằng `@Inject(ENROLLMENT_REPOSITORY)`, đổi nó bằng `overrideProvider` trong kiểm thử, và export service, không bao giờ export repository hay entity.",
            "Dùng lớp trừu tượng ở nơi có quy tắc để kiểm thử hoặc phần lưu trữ có khả năng thay đổi phía sau một ý nghĩa ổn định; bỏ qua nó với CRUD mỏng hoặc khi cố ý dùng một query builder ở mọi nơi. Đừng bao giờ để module khác truy vấn bảng của bạn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu NestJS: Custom providers, non-class-based provider tokens (docs.nestjs.com/fundamentals/custom-providers)",
            "Tài liệu NestJS: Testing, overriding providers (docs.nestjs.com/fundamentals/testing) và Database, repository pattern (docs.nestjs.com/techniques/database)",
            "Martin Fowler, Patterns of Enterprise Application Architecture: Repository",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết bộ kiểm thử contract cho EnrollmentRepository dưới dạng một hàm enrollmentRepositoryContract(makeRepository) với năm bài kiểm thử (tạo rồi tìm, trả về một bản sao, save lưu lại một thay đổi, lần create thứ hai cho cùng người học và khóa học thất bại, countActiveByCourse bỏ qua các hàng đã hủy), và chạy nó với adapter trong bộ nhớ. Rồi liệt kê những truy vấn nào của ProgressModule sẽ chuyển ra sau ProgressRepository và những truy vấn nào sẽ trở thành lời gọi tới EnrollmentService."),
    ],
});
