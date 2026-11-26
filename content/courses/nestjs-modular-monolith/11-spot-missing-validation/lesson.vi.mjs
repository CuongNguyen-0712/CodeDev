// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: một DTO để lọt field lạ",
    description:
        "Một trợ lý AI đã viết phần validate cho PATCH /users/me/profile. Nó kiểm tra mọi field được yêu cầu rồi chuyển nguyên request body cho repository, nên isAdmin, role và exp đi thẳng vào bảng users. Bạn sẽ học vì sao một type TypeScript không lọc gì lúc runtime, whitelist (ValidationPipe với whitelist và forbidNonWhitelisted) khác denylist thế nào, vì sao các key __proto__ và constructor cần được đối xử như vậy, và cách review phần validate do AI sinh ra bằng các bài kiểm thử gửi đúng thứ kẻ tấn công sẽ gửi.",

    scenario: {
        role: "Lập trình viên backend kiêm người review code, nền tảng học CodeDev",
        problem:
            "Sáng thứ Năm, bảng xếp hạng tuần tại https://app.codedev.test hiện một người học, u_4471, đứng đầu với 9.999.999 EXP, kiếm được mà không qua bài học nào. Audit log của https://api.codedev.test cho thấy cùng tài khoản đó đã trở thành admin hai phút trước đó. Cả hai thay đổi đều đi qua PATCH /users/me/profile, endpoint người học dùng để đổi tên hiển thị và tiểu sử. Phần validate của nó được viết cùng một trợ lý lập trình AI tuần trước; PR có bài kiểm thử, và chúng đều đạt.",
    },

    content: [
        h2("1. Sự cố: một lần cập nhật hồ sơ tạo ra một admin"),
        p("Audit log ngắn và rất rõ ràng:"),
        code("text", `
2026-10-22 08:14:03  PATCH /users/me/profile  user=u_4471  200
  body: {"displayName":"Minh","isAdmin":true,"role":"admin","exp":9999999}
  changed: display_name, is_admin, role, exp
2026-10-22 08:16:40  GET /admin/users  user=u_4471  200`, "api.codedev.test audit log"),
        p("Không ai viết tính năng cho phép người học đổi `is_admin`. Request tới được database đến từ một endpoint lẽ ra chỉ nhận ba field. Để thấy vì sao, hãy đọc những gì được yêu cầu và những gì được tạo ra."),
        h3("Trợ lý được yêu cầu gì"),
        p("Ticket đưa cho trợ lý đúng contract mà team muốn:"),
        code("text", `
Write the request validation for PATCH /users/me/profile. UpdateProfileDto has three
optional fields: displayName (string, 1-50 characters), bio (string, at most 280
characters) and avatarUrl (https URL, at most 2048 characters). Return 400 with the
list of messages when the body is invalid, otherwise pass the DTO to
UsersRepository.updateProfile().`, "the request sent to the AI assistant"),
        h3("Nó đã tạo ra gì"),
        code("typescript", `
// users/dto/update-profile.validation.ts
export function validateUpdateProfile(body: unknown): ValidationResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, errors: ["body must be a JSON object"] };
  }
  const input = body as Record<string, unknown>;
  const { displayName, bio, avatarUrl } = input;
  const errors: string[] = [];

  if (displayName !== undefined) {
    if (typeof displayName !== "string") errors.push("displayName must be a string");
    else if (displayName.length < 1 || displayName.length > 50) errors.push("displayName must be between 1 and 50 characters");
  }
  // ... the same for bio (max 280) and avatarUrl (https, max 2048)

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, dto: input as UpdateProfileDto };
}

// users/users.repository.ts
async updateProfile(userId: string, changes: UpdateProfileDto): Promise<void> {
  await this.users.update({ id: userId }, changes);   // UPDATE ... SET <every key of changes>
}`, "as merged"),
        p("Mọi quy tắc trong yêu cầu đều có mặt, và mọi thông báo đều rõ ràng. Các bài kiểm thử trong PR gửi một body hợp lệ, một tiểu sử quá dài và một số làm tên hiển thị, và tất cả đều đạt. Thứ không bài nào gửi là một field mà DTO không có."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Tái hiện trên một API local với tài khoản kiểm thử của chính bạn. Gửi một field mà DTO khai báo và một field nó không khai báo:"),
        code("bash", `
curl -i -X PATCH http://localhost:3000/users/me/profile \\
  -H "Authorization: Bearer $TEST_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"displayName":"Minh","isAdmin":true}'

HTTP/1.1 200 OK
{"updated":true}

psql -c "select display_name, is_admin from identity.users where id = 'u_test'"
 display_name | is_admin
--------------+----------
 Minh         | t`, "terminal, local API"),
        p("Đọc lại dòng cuối của trình validate: `return { ok: true, dto: input as UpdateProfileDto }`. Phép ép kiểu chính là bug. `as UpdateProfileDto` là một lời hứa với trình biên dịch rằng object có hình dạng của DTO. TypeScript xóa nó lúc biên dịch: JavaScript được phát ra là `return { ok: true, dto: input }`. Object rời khỏi hàm là request body đã được parse, với **mọi** key mà client gửi. Repository sau đó ghi mọi key nó nhận được."),

        h2("3. Ý tưởng cốt lõi: mô tả những gì được phép, từ chối phần còn lại"),
        p("Validate trả lời hai câu hỏi khác nhau, và trợ lý chỉ trả lời câu đầu tiên:"),
        numbered([
            "**Các field tôi biết có hợp lệ không?** Kiểu, độ dài, định dạng, enum.",
            "**Có thứ gì ở đây mà tôi không biết không?** Một body là một object do client chọn. Nó có thể mang bất kỳ key nào, kể cả các key trùng với những cột bạn chưa bao giờ định cung cấp ra (`isAdmin`, `role`, `exp`, `emailVerified`, `userId`).",
        ]),
        p("Câu trả lời an toàn cho câu hỏi thứ hai là một **whitelist**: DTO liệt kê các thuộc tính được phép, và mọi thứ khác hoặc bị gỡ bỏ hoặc bị từ chối. Ngược lại, một **denylist** (\"gỡ isAdmin, role và exp\") chỉ bảo vệ bạn khỏi các field bạn đã nghĩ tới. Cột tiếp theo được thêm vào bảng users sẽ bị lộ ngay ngày nó được tạo."),
        h3("Trong NestJS: ValidationPipe với whitelist"),
        code("typescript", `
// users/dto/update-profile.dto.ts
export class UpdateProfileDto {
  @IsOptional() @IsString() @Length(1, 50)
  displayName?: string;

  @IsOptional() @IsString() @MaxLength(280)
  bio?: string;

  @IsOptional() @IsUrl({ protocols: ["https"], require_protocol: true }) @MaxLength(2048)
  avatarUrl?: string;
}

// main.ts
app.useGlobalPipes(new ValidationPipe({
  whitelist: true,              // strip properties without a decorator
  forbidNonWhitelisted: true,   // ... or rather: reject the request with 400
  transform: true,              // hand the controller an UpdateProfileDto instance
}));`, "update-profile.dto.ts and main.ts"),
        p("Với `whitelist: true`, các thuộc tính không có decorator validate bị gỡ bỏ. Khi có thêm `forbidNonWhitelisted: true`, request bị từ chối thay vào đó, với một thông báo cho mỗi thuộc tính lạ: `property isAdmin should not exist`. Method của controller không bao giờ chạy."),
        p("Nên chọn cái nào? Từ chối tốt hơn cho một API bạn kiểm soát từ đầu đến cuối: một client gửi `isAdmin` hoặc có bug hoặc đang dò thử, và một lỗi 400 cho nó biết điều đó. Âm thầm gỡ bỏ thì dễ chịu hơn với API công khai có client cũ vẫn gửi một field đã bị xóa, nhưng hãy log những gì bạn gỡ, nếu không bạn sẽ không bao giờ biết có ai đã thử."),
        h3("Key của prototype cũng chỉ là thêm vài key lạ"),
        p("`JSON.parse('{\"__proto__\": {\"isAdmin\": true}}')` tạo ra một object có một thuộc tính **riêng** tên là `__proto__`. Chép object đó bằng `Object.assign(user, body)` và phép gán đi qua setter `__proto__`: object user nhận một prototype mới, và mọi thuộc tính nó không tự định nghĩa giờ được đọc từ object của kẻ tấn công. Một whitelist từ chối `__proto__`, `constructor` và `prototype` như mọi key lạ khác, miễn là bạn kiểm tra key với danh sách field của mình và **không** dùng toán tử `in`, vốn cũng tìm thấy các tên được kế thừa như `constructor` và `toString`."),
        callout("warning", "Type TypeScript không phải là validate",
            "Một chú thích kiểu, một interface hay một phép ép kiểu `as` không bao giờ chạy. Mọi thứ vượt qua một ranh giới tin cậy (request body, query string, header, payload của webhook, message từ một queue) đều là `unknown` cho đến khi code đã kiểm tra nó và dựng một giá trị mới từ nó. Class DTO chạy được trong NestJS vì ValidationPipe biến các decorator của nó thành các phép kiểm tra lúc runtime."),
        p("Hãy giữ cả quy mô của vấn đề trong giới hạn. Body parser JSON của Express, thứ Nest dùng mặc định, từ chối body lớn hơn 100 kB với 413 trước khi validate chạy; một lần cập nhật hồ sơ cần ít hơn nhiều, nên đặt giới hạn nhỏ hơn cho route này là hợp lý. Quy tắc độ dài trên từng string lo phần còn lại."),

        challenge("chal_quiz_nmm_421"),

        h2("4. Review phần validate do AI sinh ra"),
        p("Trợ lý giỏi viết các phép kiểm tra bạn liệt kê và làm cho đường suôn sẻ chạy được. Chúng kém tin cậy hơn với những gì bạn không liệt kê. Hãy đọc phần validate được sinh ra với danh sách kiểm tra này:"),
        numbered([
            "**Tìm dòng trả về giá trị.** Nó trả về một object **mới** dựng từ các field đã kiểm tra, hay trả về input kèm một phép ép kiểu? `as SomeDto` trên một request body là dấu hiệu đáng ngờ.",
            "**Hỏi điều gì xảy ra với một key không ai nhắc tới.** Có whitelist không (`forbidNonWhitelisted`, hoặc một danh sách key được phép), hay mọi key đều lọt qua?",
            "**Theo giá trị xuống tới database.** `repository.update(id, dto)`, `Object.assign(entity, dto)` và `{ ...entity, ...dto }` ghi bất cứ thứ gì chúng nhận được. Hãy ưu tiên một method repository nêu rõ tên các cột.",
            "**Tìm các phép tra cứu `in` và `obj[key]` trong whitelist.** Cả hai đều thấy các tên được kế thừa; hãy dùng một mảng, một `Set` hoặc `Object.hasOwn()`.",
            "**Viết bài kiểm thử mà trợ lý không viết.** Field thừa, `__proto__` và `constructor`, sai kiểu, một body không phải object, một body quá lớn. Lần sau hãy thêm chúng vào yêu cầu: \"cũng trả về các bài kiểm thử cố đặt isAdmin\".",
        ]),
        p("Bạn sẽ tự review trình validate của trợ lý trong bài tập. File chứa trình validate, một `UsersRepository` giả chép mọi thuộc tính nó nhận được (như update của một ORM), controller và một runner kiểm thử in ra response, những gì repository nhận được và người dùng đã lưu. Các bài kiểm thử công khai đạt với code của trợ lý, như các bài kiểm thử của PR; các bài kiểm thử ẩn gửi đúng thứ kẻ tấn công đã gửi."),
        challenge("chal_coding_nmm_422"),

        h2("5. Cách kiểm chứng bản sửa"),
        bullets([
            "**Một bài kiểm thử e2e cho route** với global pipe thật: gửi `isAdmin`, mong đợi 400 và thông báo, rồi đọc người dùng và mong đợi `isAdmin` không đổi. Nó phải thất bại trên code đã merge và đạt trên bản sửa.",
            "**Mỗi họ key lạ một bài kiểm thử:** một tên cột (`role`), một key prototype (`__proto__`), một tên được kế thừa (`constructor`), một object lồng nhau, một body là mảng.",
            "**Audit log sau khi deploy:** không lần cập nhật hồ sơ nào thay đổi gì ngoài `display_name`, `bio` và `avatar_url`. Truy vấn nó: `select count(*) from audit.events where route = 'PATCH /users/me/profile' and changed && array['is_admin','role','exp']`.",
            "**Dọn dẹp sự cố:** đặt lại các tài khoản bị ảnh hưởng dựa trên audit log, và gỡ số EXP khỏi bảng xếp hạng.",
        ]),
        code("typescript", `
// test/users.e2e-spec.ts (supertest, see lesson 4.3 for the setup)
it("rejects fields that are not in UpdateProfileDto", async () => {
  await request(app.getHttpServer())
    .patch("/users/me/profile")
    .set("Authorization", \`Bearer \${learnerToken}\`)
    .send({ displayName: "Minh", isAdmin: true, role: "admin", exp: 9999999 })
    .expect(400)
    .expect(({ body }) => {
      expect(body.message).toEqual([
        "property isAdmin should not exist",
        "property role should not exist",
        "property exp should not exist",
      ]);
    });

  const user = await users.findById(learnerId);
  expect(user).toMatchObject({ isAdmin: false, role: "learner", exp: 1240 });
});`, "users.e2e-spec.ts"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Tin một phép ép kiểu hay một interface.** Cách nhận ra: `body as Dto`, `req.body as Dto`, hoặc một tham số controller có kiểu là interface (interface không có decorator, nên ValidationPipe không kiểm tra gì).",
            "**Một denylist thay vì whitelist.** Cách nhận ra: code xóa hoặc từ chối các field được nêu tên (`delete body.isAdmin`). Hãy hỏi điều gì xảy ra với cột tiếp theo.",
            "**`whitelist: true` đặt trên một controller mà không đặt toàn cục, hoặc một thuộc tính DTO không có decorator nào.** Một thuộc tính không có decorator thì không nằm trong whitelist, nên nó bị gỡ bỏ kể cả khi bạn định nhận nó, và object lồng nhau cần `@ValidateNested()` cùng `@Type()` thì mới được kiểm tra. Cách nhận ra: một bài kiểm thử e2e gửi một object lồng nhau hợp lệ và nhận lại nó rỗng.",
            "**Hiểu `@IsOptional()` là \"có thể thiếu\".** Nó còn chấp nhận `null`, thứ sau đó đi tới database. Cách nhận ra: gửi `{\"bio\": null}` và xem cột đó.",
            "**Chép request vào entity.** `Object.assign(user, dto)` hay `{ ...user, ...dto }` biến mọi lỗ hổng validate thành một lần ghi. Cách nhận ra: các method repository nhận nguyên một DTO thay vì các field được nêu tên.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Một type TypeScript hay phép ép kiểu `as` không gỡ bỏ gì lúc runtime: validate phải dựng một giá trị mới từ các field nó đã kiểm tra.",
            "Dùng whitelist, đừng dùng denylist: ValidationPipe với `whitelist` và `forbidNonWhitelisted` từ chối mọi thuộc tính mà DTO không khai báo, kể cả `__proto__` và `constructor`.",
            "Review phần validate do AI sinh ra bằng cách hỏi điều gì xảy ra với các field không ai nhắc tới, và chứng minh câu trả lời bằng các bài kiểm thử gửi chúng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu NestJS: Validation (whitelist, forbidNonWhitelisted, transform) - https://docs.nestjs.com/techniques/validation",
            "class-validator: decorator và các tùy chọn validate - github.com/typestack/class-validator",
            "OWASP: Mass Assignment Cheat Sheet",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): audit các endpoint của chính bạn",
            "Liệt kê mọi endpoint nhận body của một API bạn đang làm. Với mỗi endpoint, viết class DTO mà nó dùng để validate, ValidationPipe toàn cục có whitelist và forbidNonWhitelisted hay không, và lời gọi repository mà body rốt cuộc đi tới. Đánh dấu mọi chỗ mà nguyên một DTO hay body bị spread hoặc gán vào một entity, và viết một bài kiểm thử e2e gửi một field lạ tới route đó."),
    ],
});
