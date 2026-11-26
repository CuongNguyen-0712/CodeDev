// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Controller mỏng: ánh xạ request, gọi service, ánh xạ response",
    description:
        "GET /users/:id/profile trả về nguyên một hàng users, kể cả password hash, và một quy tắc đăng ký học được chép vào hai controller dần sai lệch cho đến khi ứng dụng web và việc import CSV cho kết quả khác nhau. Bạn sẽ học ba việc của một controller NestJS (biến request thành input có type, gọi một method của service, biến kết quả thành response DTO), vì sao quy tắc nghiệp vụ thuộc về service, cách parse query string mà không phỏng đoán, id của người học phải lấy từ đâu, và cách dựng response từ một allowlist.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (module users và enrollments)",
        problem:
            "Một người học báo qua kênh liên hệ bảo mật rằng GET https://api.codedev.test/users/u_1/profile, endpoint đứng sau các trang hồ sơ công khai, trả về email, role, ghi chú hỗ trợ nội bộ và một passwordHash argon2 của người dùng. Cùng tuần đó, ticket hỗ trợ #5520 cho thấy một beta tester đăng ký học được một khóa học beta từ ứng dụng web nhưng không qua được việc import CSV của nhân viên: quy tắc \"đã xuất bản, hoặc beta đối với beta tester\" được viết trong hai controller và chỉ một bản được cập nhật. Cả hai lỗi đều đến từ các controller làm nhiều hơn việc ánh xạ HTTP.",
    },

    content: [
        h2("1. Sự cố: một controller trả về cả database"),
        p("Đây là báo cáo gửi tới kênh liên hệ bảo mật, kèm response mà người học đã ghi lại:"),
        code("bash", `
curl -s https://api.codedev.test/users/u_1/profile | jq

{
  "id": "u_1",
  "email": "ana@codedev.test",
  "displayName": "Ana",
  "avatarUrl": "https://cdn.codedev.test/avatars/u_1.png",
  "passwordHash": "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA",
  "role": "learner",
  "internalNotes": "refund issued 2026-09-12",
  "createdAt": "2026-03-14T08:30:00.000Z"
}`, "terminal"),
        p("Một hash chậm và có salt không phải là mật khẩu, nhưng đó đúng là thứ kẻ tấn công cần để bắt đầu một cuộc tấn công dò mật khẩu offline, còn email và ghi chú hỗ trợ là dữ liệu cá nhân mà một trang công khai không có lý do gì để hiện. Handler tạo ra nó chỉ dài ba dòng:"),
        code("typescript", `
// users/users.controller.ts - the version that shipped
@Get(":id/profile")
async getProfile(@Param("id") id: string) {
  return this.usersRepository.findOneBy({ id });   // the whole row, as an entity
}`, "users.controller.ts"),
        p("Không ai quyết định công khai `passwordHash`. Controller trả về bất cứ thứ gì hàng database chứa, nên hình dạng response do bảng quyết định, và mọi cột được thêm sau này cũng sẽ bị công khai."),

        h2("2. Đọc bằng chứng: hai bản sao của một quy tắc"),
        p("Lỗi thứ hai cần một loại bằng chứng khác. Tìm quy tắc đăng ký học trong code:"),
        code("bash", `
grep -rn "status !== \\"published\\"" src/

src/enrollments/enrollments.controller.ts:41:  if (course.status !== "published" && !(course.status === "beta" && user.isBetaTester)) {
src/admin/import.controller.ts:58:            if (course.status !== "published") {`, "terminal"),
        p("Hai controller, hai phiên bản của cùng một quy tắc. Khi khóa học beta ra đời, controller web được cập nhật còn controller import thì không, vì không ai biết có bản sao đó. Các bài kiểm thử cũng không bắt được: mỗi controller được kiểm thử riêng, và cả hai bài kiểm thử đều đạt."),
        p("Cả hai lỗi có cùng nguyên nhân. Các controller làm những việc không liên quan đến HTTP: một cái quyết định người dùng trông thế nào với thế giới bên ngoài bằng cách không quyết định gì cả, cái kia giữ một quy tắc nghiệp vụ. Một controller chỉ chuyển đổi giữa HTTP và service thì không có chỗ nào để giấu cả hai vấn đề này."),

        h2("3. Ý tưởng cốt lõi: controller là một adapter"),
        p("Một controller NestJS nằm giữa thế giới HTTP (path, query string, header, status code, JSON) và ứng dụng của bạn (các service với input và output có type). Hãy giới hạn nó ở ba việc:"),
        numbered([
            "**Ánh xạ request thành input có type.** Đọc params, query và body, chuyển string sang kiểu service cần (`\"2\"` thành `2`), áp giá trị mặc định và giới hạn, và lấy người dùng hiện tại từ request đã xác thực. Từ chối thứ không chuyển đổi được bằng một lỗi 400.",
            "**Gọi một method của service.** Service giữ các quy tắc: ai được đăng ký học, khóa học nào được hiển thị, trang được đếm thế nào. Controller không rẽ nhánh theo điều kiện nghiệp vụ.",
            "**Ánh xạ kết quả thành response.** Chọn status code, đặt các header như `Location` cho một 201, và dựng một response DTO nêu đích danh những field mà client được thấy.",
        ]),
        p("Vì sao cách chia này đáng giá trong một modular monolith:"),
        bullets([
            "**Một quy tắc, nhiều điểm vào.** Web API, việc import CSV, một queue consumer và một script CLI đều gọi `EnrollmentsService.enroll()`. Một quy tắc nằm trong controller chỉ được cưỡng chế cho đúng một điểm vào đó.",
            "**Kiểm thử không cần HTTP.** Một method của service nhận một object thuần và trả về một object thuần; unit test của nó cần một repository giả, không cần server đang chạy. Bài kiểm thử controller khi đó chỉ kiểm tra phần ánh xạ, với một service giả.",
            "**Hình dạng response là một quyết định.** Một response DTO là một allowlist: một cột mới vẫn là private cho đến khi ai đó cố ý thêm nó vào DTO, trong một diff có review.",
        ]),
        h3("Khi nào không nên thêm nữa"),
        bullets([
            "**Mỏng không có nghĩa là rỗng.** Parse `page`, chọn 201 và dựng header `Location` là việc của HTTP; chúng thuộc về controller, không thuộc về service. Một service nhận query string hoặc trả về status code là đang bị HTTP rò vào.",
            "**Không cần framework ánh xạ.** Một response DTO là một type cộng một hàm vài dòng nằm cạnh controller. Bạn không cần thư viện ánh xạ tổng quát, một interface cho mỗi endpoint hay một \"tầng presenter\" cho đến khi cùng một phép ánh xạ lặp lại ở nhiều nơi.",
            "**Endpoint đơn giản có thể giữ đơn giản.** `GET /health` trả về `{ status: \"ok\" }` không cần service. Hãy thêm service khi có một quy tắc hay một phụ thuộc để đặt vào đó.",
        ]),

        h2("4. Ví dụ hoàn chỉnh: ba handler"),
        h3("Ánh xạ request: query string là string"),
        p("Mọi giá trị trong query string đều đến dưới dạng string, hoặc không đến. NestJS có sẵn pipe cho các phép chuyển đổi thông dụng; `DefaultValuePipe` điền giá trị khi thiếu và `ParseIntPipe` từ chối mọi thứ không phải số nguyên viết bằng chữ số (\"2.5\", \"abc\" và \"1e3\" đều là 400):"),
        code("typescript", `
// courses/courses.controller.ts
@Controller("courses")
export class CoursesController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  async list(
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query("limit", new DefaultValuePipe(20), ParseIntPipe) limit: number,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CourseListResponse> {
    if (page < 1) throw new BadRequestException("page must be a positive integer");   // ParseIntPipe accepts -1
    const pageSize = Math.min(limit, 50);                      // a client cannot ask for the whole table

    const { items, total } = await this.catalog.listCourses({ page, limit: pageSize });

    res.setHeader("X-Total-Count", String(total));
    return { items: items.map(toCourseSummary), page, limit: pageSize, total };
  }
}`, "courses.controller.ts"),
        p("Để ý những gì không có ở đây: không lọc theo `published`, không SQL, không quy tắc sắp xếp. Người học được thấy khóa học nào là một quy tắc của danh mục khóa học, nên nó nằm trong `CatalogService.listCourses`. Mọi quyết định của controller đều liên quan đến HTTP: giá trị mặc định, giới hạn kích thước trang, và một header."),
        callout("warning", "parseInt và Number đều phỏng đoán",
            "parseInt(\"2abc\") là 2 và parseInt(\"2.5\") là 2; Number(\"\") là 0, Number(\"1e3\") là 1000 và Number(\"0x10\") là 16. Một request lẽ ra phải bị từ chối trở thành một request khác. Hãy kiểm tra string trước (chỉ chữ số), rồi mới chuyển đổi."),
        h3("Người dùng hiện tại đến từ session"),
        p("Một route đã xác thực vốn biết ai đang gọi: một guard đã kiểm tra token và đặt người dùng vào request. Hãy đọc nó từ đó bằng một parameter decorator nhỏ, và không bao giờ đọc từ body:"),
        code("typescript", `
// auth/current-user.decorator.ts
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);

// enrollments/enrollments.controller.ts
@Post()
async enroll(
  @Body() dto: EnrollDto,                       // validated by the global ValidationPipe (lesson 2.1)
  @CurrentUser() user: AuthUser,
  @Res({ passthrough: true }) res: Response,
): Promise<EnrollmentResponse> {
  const enrollment = await this.enrollments.enroll({ userId: user.id, courseId: dto.courseId });
  res.setHeader("Location", \`/enrollments/\${enrollment.id}\`);
  return toEnrollmentResponse(enrollment);      // POST answers 201 by default in NestJS
}`, "enrollments.controller.ts"),
        p("Nếu body có thể mang một `userId`, bất kỳ người học nào cũng có thể đăng ký học thay (và bị tính tiền thay) cho người khác chỉ bằng cách sửa một field. Body nói client muốn *gì*; session nói *ai* đang yêu cầu."),
        h3("Ánh xạ response: một allowlist"),
        code("typescript", `
// users/dto/profile.response.ts
export type ProfileResponse = {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  joinedAt: string;
};

export function toProfileResponse(user: User): ProfileResponse {
  return {
    id: user.id,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    joinedAt: user.createdAt.toISOString(),
  };
}

// users/users.controller.ts
@Get(":id/profile")
async getProfile(@Param("id") id: string): Promise<ProfileResponse> {
  const user = await this.users.getProfile(id);
  if (!user) throw new NotFoundException("user not found");   // lesson 2.3 replaces this with a domain error
  return toProfileResponse(user);
}`, "profile.response.ts"),
        p("Hàm ánh xạ cố ý nhàm chán. Mỗi field công khai được viết một lần, theo tên, và kiểu trả về khiến trình biên dịch kiểm tra hình dạng. `joinedAt` cũng cho thấy response không cần phản chiếu bảng: tên trong API là contract với client, tên cột thì không."),
        callout("info", "Nếu bạn thích dùng class-transformer cho response",
            "ClassSerializerInterceptor với @Exclude() trên passwordHash lại là một denylist: cột nhạy cảm tiếp theo mặc định sẽ bị công khai. Nếu dùng nó, hãy dùng chiến lược excludeAll và @Expose() từng field công khai, để biến nó thành một allowlist."),
        h3("Quy tắc chuyển vào service"),
        code("typescript", `
// enrollments/enrollments.service.ts
async enroll(input: { userId: string; courseId: string }): Promise<Enrollment> {
  const course = await this.courses.getById(input.courseId);
  const user = await this.users.getById(input.userId);
  if (!canEnroll(course, user)) throw new NotAllowed("enroll in this course");   // one rule, every entry point
  return this.enrollmentsRepo.create(input);
}

function canEnroll(course: Course, user: User): boolean {
  return course.status === "published" || (course.status === "beta" && user.isBetaTester);
}`, "enrollments.service.ts"),
        p("Giờ cả controller web lẫn controller import đều gọi `enroll()`; phần import ánh xạ một dòng CSV thành `{ userId, courseId }`, controller web ánh xạ session và body. `NotAllowed` trở thành 403 ra sao là chủ đề của bài tiếp theo."),

        challenge("chal_quiz_nmm_221"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Unit test controller với một service giả.** Một service giả ghi lại các lần được gọi sẽ chứng minh phần ánh xạ: `?limit=500` gọi service với 50, `?page=abc` trả lời 400 và không gọi gì, và lời gọi enroll dùng người dùng của session ngay cả khi body có `userId`.",
            "**Assert chính xác các key của một response.** `expect(Object.keys(body).sort()).toEqual([\"avatarUrl\", \"displayName\", \"id\", \"joinedAt\"])` thất bại vào ngày có người trả về một field mới, không giống một bài kiểm thử chỉ kiểm tra rằng `passwordHash` không có mặt.",
            "**Mỗi endpoint một request end-to-end.** Với supertest: `POST /enrollments` trả về 201 và `res.headers.location` trỏ tới resource mới, và đi theo nó sẽ trả về đúng id đó.",
            "**Để linter canh giữ các tầng.** Một rule ESLint `no-restricted-imports` cấm import repository hoặc ORM client từ các file `*.controller.ts` sẽ chặn lối tắt tiếp theo trước khi nó tới bước review.",
        ]),
        code("typescript", `
it("caps the page size and never sends HTTP strings to the service", async () => {
  const catalog = { listCourses: jest.fn().mockResolvedValue({ items: [], total: 0 }) };
  const controller = new CoursesController(catalog as unknown as CatalogService);
  const res = { setHeader: jest.fn() } as unknown as Response;

  await controller.list(1, 500, res);

  expect(catalog.listCourses).toHaveBeenCalledWith({ page: 1, limit: 50 });
  expect(res.setHeader).toHaveBeenCalledWith("X-Total-Count", "0");
});`, "courses.controller.spec.ts"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Quy tắc nghiệp vụ trong controller.** Một `if` theo trạng thái khóa học, plan hoặc role trước lời gọi service. Cách nhận ra: grep điều kiện của một quy tắc: nhiều hơn một kết quả nghĩa là có nhiều hơn một phiên bản.",
            "**Trả về entity.** Một handler có giá trị trả về là ORM entity hoặc kết quả của repository. Cách nhận ra: handler không có kiểu response, hoặc response của nó chứa tên cột theo kiểu đặt tên của database.",
            "**Tin danh tính lấy từ request body.** `dto.userId` hoặc `?userId=` trên một route đã xác thực. Cách nhận ra: tìm trong các controller những `userId` đọc từ `@Body()` hoặc `@Query()`.",
            "**Đoán số từ string.** `parseInt(query.page) || 1` biến `\"2abc\"` thành trang 2 và `\"abc\"` thành trang 1 mà không báo cho client. Cách nhận ra: gửi `?page=2.5` và `?page=abc` và mong đợi 400.",
            "**HTTP rò vào service.** Một service nhận `req`, trả về `{ status: 201 }` hoặc throw `ConflictException`. Cách nhận ra: các import exception từ `@nestjs/common` hoặc type của Express trong `*.service.ts`; khi đó việc import hay một queue consumer không dùng lại được service đó.",
        ]),

        h2("7. Viết controller"),
        p("Bài tập cho bạn `CatalogService`, đã viết sẵn và không được thay đổi, cùng một controller rỗng với ba handler. Request là các object thuần với giá trị query dạng string và một `user` đã xác thực; response là `{ status, headers, body }`. Runner kiểm thử gửi các request, in mỗi response với các key JSON đã sắp xếp, và in các lời gọi service mà mỗi handler đã thực hiện, nên một lỗi 400 mà vẫn gọi service, hay một body thừa một field, đều hiện ra rõ ràng:"),
        code("typescript", `
class CodeDevController {
  constructor(private readonly service: CatalogService) {}

  listCourses(req: HttpRequest): HttpResponse { /* query strings -> { page, limit, level } -> 200 */ }
  enroll(req: HttpRequest): HttpResponse { /* body + session user -> 201 with Location */ }
  getProfile(req: HttpRequest): HttpResponse { /* params.id -> 200 profile or 404 */ }
}`),
        challenge("chal_coding_nmm_222"),

        h2("8. Tóm tắt"),
        bullets([
            "Một controller có ba việc: biến request thành input có type (string được kiểm tra rồi mới chuyển đổi; người dùng lấy từ session), gọi một method của service, và biến kết quả thành response với đúng status và header.",
            "Quy tắc nghiệp vụ nằm trong service, một lần duy nhất, để mọi điểm vào (web, import, queue) có cùng hành vi và một unit test bao được nó.",
            "Dựng mọi response từ một allowlist (một response DTO và một hàm ánh xạ), và kiểm thử chính xác tập key để một cột mới không thể mặc định bị rò ra.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu NestJS: Controllers (docs.nestjs.com/controllers) - route parameter, status code, response theo thư viện với passthrough",
            "Tài liệu NestJS: Pipes (docs.nestjs.com/pipes) - ParseIntPipe và DefaultValuePipe",
            "Tài liệu NestJS: Custom route decorators (docs.nestjs.com/custom-decorators) - một parameter decorator @CurrentUser()",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một controller trong một dự án bạn biết và liệt kê mọi dòng không phải là ánh xạ request, một lời gọi service duy nhất hay ánh xạ response. Chuyển từng quy tắc vào service kèm một unit test, thêm một response DTO với bài kiểm thử đúng tập key, và thêm một rule lint no-restricted-imports để giữ repository ngoài controller."),
    ],
});
