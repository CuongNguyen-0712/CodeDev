// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Quy tắc đăng ký học: không trùng lặp, khóa tiên quyết trước",
    description:
        "Người học bị đăng ký học hai lần vào cùng một khóa học, và người dùng di động vào được một khóa học nâng cao mà chưa học các khóa tiên quyết, vì các quy tắc đăng ký học nằm trong một controller và trong nút Đăng ký học của web client. Bạn sẽ học những quy tắc nào thuộc về EnrollmentService, kiểm tra chúng theo thứ tự nào, vì sao một request lặp lại nên nhận về lượt đăng ký học sẵn có, vì sao một lượt đăng ký học đã hủy là một quyết định mới, và vì sao ràng buộc unique của database vẫn cần thiết bên cạnh quy tắc của service.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (EnrollmentModule)",
        problem:
            "Hai ticket trong một tuần. #5210: \"Tôi bị đăng ký học hai lần vào NestJS Modular Monolith. Trang chủ của tôi hiện khóa học hai lần, một cái 35% và một cái 0%.\" #5217, từ team nội dung: \"Có người học vào NestJS Modular Monolith mà chưa học xong TypeScript Foundations, và họ trượt mọi bài trắc nghiệm.\" POST /enrollments chèn một hàng cho mỗi request nó nhận. Phép kiểm tra khóa tiên quyết chỉ có trong ứng dụng web, nơi ẩn nút Đăng ký học; ứng dụng di động hiện nút này cho mọi khóa học, và thử lại request nào mất hơn 2 giây.",
    },

    content: [
        h2("1. Sự cố: quy tắc nằm trong nút bấm, không nằm trong API"),
        p("Đây là endpoint đăng ký học như lúc được release. Nó được viết khi mọi khóa học đều miễn phí và không có khóa tiên quyết, và mỗi quy tắc mới được thêm vào đúng chỗ người thêm nó tình cờ đang làm việc:"),
        code("typescript", `
// src/enrollments/enrollment.controller.ts - the version that shipped
@Controller("enrollments")
export class EnrollmentController {
    constructor(
        private readonly enrollments: EnrollmentRepository,
        private readonly courses: CourseService,
        private readonly entitlements: EntitlementService,
    ) {}

    @Post()
    async enroll(@CurrentUser() user: AuthUser, @Body() dto: EnrollDto) {
        const course = await this.courses.findById(dto.courseId);
        if (course?.premium && !(await this.entitlements.has(user.id, course.id))) {
            throw new ForbiddenException();                                 // premium rule: in the controller
        }
        return this.enrollments.insert({ userId: user.id, courseId: dto.courseId, status: "active" });
    }
}

// web: src/features/courses/EnrollButton.tsx
if (!course.prerequisites.every((id) => me.completedCourseIds.includes(id))) return null;   // prerequisite rule: in the UI`, "the shipped code"),
        p("Ba quy tắc, ba nơi, và không quy tắc nào hoàn chỉnh. Không có gì kiểm tra lượt đăng ký học sẵn có, nên mỗi request chèn một hàng. Quy tắc khóa tiên quyết chỉ tồn tại trong một React component, nên client nào không chạy component đó - ứng dụng di động, một script, `curl` - đều bỏ qua nó. Còn quy tắc premium nằm trong controller, nơi điểm vào tiếp theo (một lần import hàng loạt của admin, một queue consumer đăng ký học cho cả một lớp) sẽ không thấy nó."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Bắt đầu từ dữ liệu. Một câu truy vấn cho thấy mọi người học có nhiều hơn một hàng cho cùng một khóa học:"),
        code("sql", `
SELECT user_id, course_id, count(*) AS rows, array_agg(id ORDER BY created_at) AS ids,
       max(created_at) - min(created_at) AS gap
FROM enrollments
GROUP BY user_id, course_id
HAVING count(*) > 1
ORDER BY gap;

 user_id | course_id               | rows | ids                  | gap
---------+-------------------------+------+----------------------+-----------------
 u_1842  | nestjs-modular-monolith |    2 | {enr_9310,enr_9311}  | 00:00:00.003
 u_2290  | sql-data-modeling       |    2 | {enr_8121,enr_8125}  | 00:00:02.114
 u_0917  | web-http-fundamentals   |    3 | {enr_4410,...}       | 00:00:04.257
(214 rows)`, "psql"),
        p("Các khoảng cách kể hai câu chuyện. Vài mili giây là một lần chạm đúp: hai request đang bay (in flight) cùng lúc. Khoảng hai giây là lần thử lại của client di động sau timeout của chính nó: request đầu chậm, nhưng đã thành công. Cả hai đều là hành vi bình thường của client. Một API tạo hàng thứ hai cho chúng mới là bug."),
        p("Giờ đến khóa tiên quyết. Ứng dụng web ẩn nút bấm, nên hãy tái hiện theo cách ứng dụng di động làm, bằng cách gọi thẳng API dưới tư cách một người học chưa hoàn thành gì:"),
        code("bash", `
curl -i -X POST https://api.codedev.test/enrollments \\
  -H "Authorization: Bearer $NEW_LEARNER_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"courseId":"nestjs-modular-monolith"}'

HTTP/1.1 201 Created
{"id":"enr_9402","userId":"u_9001","courseId":"nestjs-modular-monolith","status":"active"}`, "terminal"),
        p("Một quy tắc mà `curl` bỏ qua được thì không phải là quy tắc. Nó chỉ là một gợi ý cho UI của một client. Chạy cùng lệnh đó hai lần và bạn còn nhận được một `201` thứ hai với một id mới, tức là ticket #5210 được tái hiện mà không cần điện thoại."),

        h2("3. Ý tưởng cốt lõi: service sở hữu các quy tắc và kiểm tra chúng theo một thứ tự có chủ đích"),
        p("Một quy tắc domain là một phát biểu về nghiệp vụ phải luôn đúng bất kể ai gọi: một người học được đăng ký học vào một khóa học nhiều nhất một lần; một khóa học có khóa tiên quyết chỉ nhận người học đã hoàn thành chúng; một khóa học premium cần một entitlement. Hãy đặt từng quy tắc vào **một** nơi mà mọi điểm vào đều đi qua: `EnrollmentService.enroll()`. Controller ánh xạ HTTP thành một lời gọi (bài 2.2), ứng dụng web vẫn có thể ẩn nút như một sự chu đáo, và việc import của admin gọi cùng method đó."),
        p("Những gì **không** thuộc về đó:"),
        bullets([
            "**Hình dạng của input.** \"courseId là một string không rỗng\" là việc của DTO (bài 2.1). Service có thể giả định nó nhận được một string và quyết định string đó nghĩa là gì.",
            "**Quyết định hiển thị.** Làm mờ nút và hiện \"Hãy hoàn thành TypeScript Foundations trước\" vẫn nằm ở UI. Đó là UX tốt; chỉ là nó không thể là cơ chế cưỡng chế.",
            "**Bảo đảm khi chạy đồng thời.** Service có thể kiểm tra rằng chưa có hàng nào, nhưng hai request cách nhau 3 ms đều có thể qua phép kiểm tra đó trước khi request nào kịp chèn. Chỉ database mới từ chối được lần chèn thứ hai (mục 4).",
        ]),
        h3("Thứ tự các phép kiểm tra là một phần của quy tắc"),
        numbered([
            "**Khóa học có tồn tại không?** Nếu không thì `CourseNotFoundError` (404).",
            "**Người học đã có lượt đăng ký học đang hoạt động chưa?** Nếu có thì trả về lượt đăng ký học đó và dừng. Bước này phải đứng trước các phép kiểm tra khác: một request được thử lại phải nhận cùng câu trả lời với request đầu, kể cả khi khóa học bị gỡ xuất bản hoặc có thêm khóa tiên quyết trong lúc đó. Trả lời một lần thử lại bằng \"thiếu khóa tiên quyết\" sau khi request đầu đã thành công sẽ làm client và người học bối rối.",
            "**Khóa học đã được xuất bản chưa?** Khóa học nháp và khóa học đã cho nghỉ hưu không nhận người học mới.",
            "**Mọi khóa tiên quyết đã hoàn thành chưa?** Báo **mọi** khóa còn thiếu, theo thứ tự của khóa học, để UI hiện được cả lộ trình một lần thay vì mỗi lần thử một khóa.",
            "**Khóa học premium có entitlement chưa?**",
            "**Có lượt đăng ký học đã hủy không?** Kích hoạt lại nó: cùng hàng, status trở về `active`. Nó chỉ tới bước này sau các phép kiểm tra 3 đến 5, vì người học có thể đã được hoàn tiền hoặc khóa học có thể đã thay đổi từ khi họ hủy. Kích hoạt lại là một quyết định mới, không phải một lần lặp lại.",
            "**Nếu không thì tạo mới.**",
        ]),
        h3("Lượt đăng ký học sẵn có: 200 kèm hàng đó, không phải 409"),
        p("Khi người học đã đăng ký học rồi, API có thể trả lời `409 Conflict`. Điều đó trung thực, nhưng làm khó client: ứng dụng di động thử lại sau timeout không biết request đầu của nó có thành công không, và giờ phải xử lý một lỗi cho thứ thực ra là thành công. Làm cho `enroll` **idempotent** - cùng request hai lần có tác động như một lần - nghĩa là lần thử lại nhận `200 OK` với lượt đăng ký học sẵn có, còn request đầu đã nhận `201 Created`. Cả hai đều có nghĩa là \"bạn đã được đăng ký học\"."),
        callout("info", "Khi nào không nên làm nó idempotent",
            "Tạo mới kiểu idempotent là đúng khi request có nghĩa là \"hãy bảo đảm thứ này tồn tại\", như việc đăng ký học. Nó sai khi mỗi request cố ý là một thứ mới: hai lần nộp cùng một đoạn code là hai lần thử, và lần mua thứ hai cùng một gói điểm là một lần mua thứ hai. Những trường hợp đó cần một idempotency key do client tạo cho mỗi hành động (web-http-fundamentals, Timeouts & retries), chứ không phải \"trả về hàng sẵn có\"."),

        challenge("chal_quiz_nmm_311"),

        h2("4. Ví dụ hoàn chỉnh: EnrollmentService"),
        p("Mỗi quy tắc có lỗi domain riêng (bài 2.3), để exception filter ánh xạ chúng sang HTTP và client nhận được một thông báo nó có thể hiển thị:"),
        code("typescript", `
// src/enrollments/enrollment.errors.ts
export class PrerequisitesMissingError extends DomainError {
    constructor(courseId: string, readonly missing: string[]) {
        super("prerequisites_missing", \`Complete \${missing.join(", ")} before enrolling in \${courseId}\`);
    }
}
// CourseNotFoundError, CourseNotPublishedError and EntitlementRequiredError follow the same pattern`, "enrollment.errors.ts"),
        p("Service nhận mọi thứ nó đọc qua constructor. `CompletionReader` và `EntitlementReader` là các interface nhỏ: quy tắc đăng ký học cần hỏi \"người học này đã hoàn thành khóa X chưa?\", chứ không cần biết ProgressModule lưu điều đó thế nào. Bài 3.3 cho thấy NestJS inject một interface ra sao, và bài 4.1 cho thấy vì sao câu hỏi này không được biến thành một vòng phụ thuộc giữa EnrollmentModule và ProgressModule."),
        code("typescript", `
// src/enrollments/enrollment.service.ts
type EnrollResult = { outcome: "created" | "existing" | "reactivated"; enrollment: Enrollment };

@Injectable()
export class EnrollmentService {
    constructor(
        private readonly courses: CourseService,
        private readonly enrollments: EnrollmentRepository,
        @Inject(COMPLETION_READER) private readonly completions: CompletionReader,
        @Inject(ENTITLEMENT_READER) private readonly entitlements: EntitlementReader,
    ) {}

    async enroll(userId: string, courseId: string): Promise<EnrollResult> {
        const course = await this.courses.findById(courseId);
        if (!course) throw new CourseNotFoundError(courseId);

        const current = await this.enrollments.findByUserAndCourse(userId, courseId);
        if (current?.status === "active") return { outcome: "existing", enrollment: current };

        if (!course.published) throw new CourseNotPublishedError(courseId);

        const missing: string[] = [];
        for (const prerequisiteId of course.prerequisites) {
            if (!(await this.completions.hasCompleted(userId, prerequisiteId))) missing.push(prerequisiteId);
        }
        if (missing.length > 0) throw new PrerequisitesMissingError(courseId, missing);

        if (course.premium && !(await this.entitlements.hasEntitlement(userId, courseId))) {
            throw new EntitlementRequiredError(courseId);
        }

        // a cancelled enrollment: reactivate the same row (your exercise in section 7)

        return { outcome: "created", enrollment: await this.enrollments.create(userId, courseId) };
    }
}`, "enrollment.service.ts"),
        p("Controller chỉ chuyển kết quả thành một status code:"),
        code("typescript", `
@Post()
async enroll(@CurrentUser() user: AuthUser, @Body() dto: EnrollDto, @Res({ passthrough: true }) res: Response) {
    const { outcome, enrollment } = await this.enrollmentService.enroll(user.id, dto.courseId);
    res.status(outcome === "existing" ? HttpStatus.OK : HttpStatus.CREATED);
    return enrollment;
}`, "enrollment.controller.ts"),
        h3("Database vẫn có tiếng nói cuối cùng"),
        p("Phép kiểm tra ở bước 2 xử lý lần thử lại tuần tự, vốn là trường hợp phổ biến. Nó không xử lý được hai request chồng lên nhau: cả hai đều đọc thấy \"không có hàng\", cả hai đều chèn. Ràng buộc từ khóa học SQL & Data Modeling (bài \"Stop duplicate enrollment: races & unique constraints\") lấp khoảng hở đó, và repository biến lỗi của nó thành cùng câu trả lời mà service đưa ra:"),
        code("sql", `
-- after removing the 214 duplicate groups (keep the oldest row of each, move its progress)
ALTER TABLE enrollments
    ADD CONSTRAINT enrollments_user_course_key UNIQUE (user_id, course_id);`, "migration"),
        code("typescript", `
// src/enrollments/enrollment.repository.ts
async create(userId: string, courseId: string): Promise<Enrollment> {
    try {
        return await this.insert({ userId, courseId, status: "active" });
    } catch (error) {
        if (isUniqueViolation(error, "enrollments_user_course_key")) {     // SQLSTATE 23505: a concurrent request won
            return (await this.findByUserAndCourse(userId, courseId))!;
        }
        throw error;
    }
}`, "enrollment.repository.ts"),
        p("Mỗi tầng làm điều nó giỏi: service đưa ra câu trả lời chính xác, có thứ tự, kèm thông báo lỗi hữu ích; ràng buộc bảo đảm một hàng cho mỗi người học và khóa học kể cả khi hai request chạy đua. Bỏ đi một trong hai thì bạn quay lại một trong hai ticket."),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Unit test với đối tượng giả trong bộ nhớ.** Tạo `EnrollmentService` với repository giả (bài 1.2) và mỗi bài kiểm thử một quy tắc: hai lần gọi trả về cùng id và đối tượng giả chỉ giữ một hàng; người học thiếu hai khóa tiên quyết nhận cả hai trong `error.missing`; một lượt đăng ký học đã hủy mà không có entitlement thì vẫn ở trạng thái đã hủy. Không database, vài mili giây mỗi bài kiểm thử.",
            "**Câu truy vấn trùng lặp từ mục 2.** Nó phải trả về 0 hàng sau khi dọn dẹp, và migration phải thành công: `ADD CONSTRAINT ... UNIQUE` thất bại nếu còn sót dù chỉ một bản trùng, bản thân điều đó đã là một phép kiểm tra hữu ích.",
            "**`curl` hai lần.** `POST /enrollments` đầu tiên trả lời `201 Created`, lần thứ hai `200 OK` với cùng `id`.",
            "**Cố ý tạo cuộc đua.** Bắn hai request cùng lúc (`curl ... & curl ... & wait`) vào một API local. Cả hai câu trả lời mang cùng id và bảng chỉ giữ một hàng. Không có ràng buộc, bạn sẽ thấy bản trùng quay lại.",
            "**Đường vòng.** Lặp lại lệnh `curl` từ mục 2 dưới tư cách một người học mới: câu trả lời giờ là một lỗi nêu tên mọi khóa còn thiếu, bất kể client nào.",
        ]),
        code("typescript", `
it("returns the existing enrollment when the request is repeated", async () => {
    const service = new EnrollmentService(courses, enrollments, completions, entitlements);   // in-memory fakes
    const first = await service.enroll("u_1842", "nestjs-modular-monolith");
    const again = await service.enroll("u_1842", "nestjs-modular-monolith");

    expect(first.outcome).toBe("created");
    expect(again).toEqual({ outcome: "existing", enrollment: first.enrollment });
    expect(enrollments.count()).toBe(1);
});`, "enrollment.service.spec.ts"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Quy tắc nằm trong client.** Một nút bị ẩn hay một form bị vô hiệu hóa không phải là cưỡng chế. Cách nhận ra: gọi endpoint bằng `curl` dưới tư cách một người dùng lẽ ra bị từ chối.",
            "**Quy tắc nằm trong một controller.** Điểm vào tiếp theo (một job import, một event handler, một route thứ hai) gọi repository và bỏ qua nó. Cách nhận ra: tìm mọi bên gọi `enrollments.create` hoặc `insert`: chỉ service được phép xuất hiện.",
            "**Kiểm tra quy tắc trước lượt đăng ký học sẵn có.** Một lần thử lại sau khi khóa học thay đổi nhận về lỗi dù người học đã được đăng ký học. Cách nhận ra: một bài kiểm thử gỡ xuất bản khóa học giữa hai lần gọi.",
            "**Kích hoạt lại mà không qua quy tắc.** \"Họ từng được vào một lần rồi\" trả lại khóa học premium cho người học đã được hoàn tiền. Cách nhận ra: một bài kiểm thử với lượt đăng ký học đã hủy không có entitlement.",
            "**Tin phép kiểm tra của service khi chạy đồng thời.** Không có `UNIQUE (user_id, course_id)`, bản trùng vẫn xuất hiện, chỉ ít thường xuyên hơn, khiến chúng khó nhận ra hơn. Cách nhận ra: câu truy vấn trùng lặp, hoặc hai request đồng thời.",
        ]),

        h2("7. Viết các quy tắc đăng ký học"),
        p("Bài tập cho bạn các lỗi domain, các interface repository với đối tượng giả trong bộ nhớ và một runner kiểm thử phát lại các thao tác enroll và cancel trên dữ liệu seed. Giống các hàng từ PostgreSQL, các object mà repository giả trả về là bản sao: một thay đổi chỉ được lưu qua `save()`. Viết `enroll` với đủ bảy bước, kể cả phần kích hoạt lại bị bỏ ra khỏi mục 4:"),
        code("typescript", `
enroll(userId: string, courseId: string): EnrollResult {
    // 1. course exists?                      2. active enrollment? -> return it
    // 3. published?  4. all prerequisites?  5. entitlement for premium?
    // 6. cancelled enrollment? -> reactivate the same row
    // 7. create
}`),
        challenge("chal_coding_nmm_312"),

        h2("8. Tóm tắt"),
        bullets([
            "Quy tắc domain nằm trong service mà mọi điểm vào đều gọi, không nằm trong một nút bấm hay một controller duy nhất; UI có thể lặp lại chúng như gợi ý và DTO chỉ kiểm tra hình dạng của input.",
            "Thứ tự là một phần của quy tắc: trả về lượt đăng ký học đang hoạt động trước mọi phép kiểm tra khác để lần thử lại nhận cùng câu trả lời, báo mọi khóa tiên quyết còn thiếu, và coi việc kích hoạt lại là một quyết định mới phải qua lại các quy tắc.",
            "Giữ ràng buộc của database bên cạnh quy tắc của service: service đưa ra câu trả lời chính xác và thông báo lỗi tốt, `UNIQUE (user_id, course_id)` khiến bản trùng không thể xảy ra khi các request chạy đua.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu NestJS: Providers (docs.nestjs.com/providers) và Exception filters (docs.nestjs.com/exception-filters)",
            "Tài liệu PostgreSQL: Constraints, Unique Constraints (mục 5.5.3) và mã lỗi 23505 unique_violation (Appendix A)",
            "RFC 9110, HTTP Semantics: mục 9.2.2 (Idempotent Methods) và mục 15.3.2 (201 Created)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết migration dọn dẹp cho 214 nhóm trùng lặp: giữ lượt đăng ký học cũ nhất của mỗi nhóm, chuyển các hàng lesson_progress từ các lượt mới hơn sang nó (giữ giá trị cao hơn khi cả hai đều có), xóa các lượt mới hơn rồi thêm ràng buộc unique, tất cả trong một transaction. Chạy nó trên một bản sao của dữ liệu và kiểm tra rằng câu truy vấn trùng lặp trả về 0 hàng."),
    ],
});
