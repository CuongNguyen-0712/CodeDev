// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách validate request DTO: whitelist, kiểu & enum",
    description:
        "POST /enrollments chấp nhận plan \"PREMIUM\" và job thanh toán hằng đêm dừng lại ở một hàng nó không đọc được. Bạn sẽ học vì sao một type TypeScript trên @Body() không kiểm tra gì lúc runtime, cách một DTO với các decorator class-validator và một ValidationPipe toàn cục từ chối request sai định dạng trước khi chúng tới service, nên bật những tùy chọn ValidationPipe nào (whitelist, forbidNonWhitelisted, transform) và nên để tắt tùy chọn nào, và vì sao một trình validate nên từ chối giá trị sai thay vì sửa nó.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (module enrollments)",
        problem:
            "Lúc 02:00, job billing-renewals của CodeDev API dừng với lỗi Unknown plan \"PREMIUM\" for enrollment e_58213 sau khi xử lý 1.204 trên 3.890 lượt đăng ký học, nên 2.686 người học premium không được gia hạn đêm đó. Bảng enrollments có 42 hàng với plan là \"PREMIUM\", \"Premium\" hoặc \"premium \". Chúng đến từ một tích hợp LMS của đối tác và từ phiên bản 3.2 của ứng dụng di động. POST /enrollments trả lời 201 Created cho tất cả: EnrollDto khai báo plan là \"free\" | \"premium\", nhưng không gì kiểm tra type đó lúc runtime.",
    },

    content: [
        h2("1. Sự cố: một type không ai kiểm tra"),
        p("Job thanh toán đọc mọi lượt đăng ký học đến hạn gia hạn và chọn giá theo plan. Nó được viết, một cách hợp lý, dựa trên hai plan mà sản phẩm có:"),
        code("text", `
02:00:03 billing-renewals  INFO   3890 enrollments due for renewal
02:00:14 billing-renewals  ERROR  Unknown plan "PREMIUM" for enrollment e_58213 (course c_1042)
02:00:14 billing-renewals  INFO   job aborted after 1204 of 3890 enrollments`, "billing-renewals.log"),
        p("Lỗi không nằm ở job. Nó tin bảng dữ liệu, và bảng dữ liệu tin API. Đây là endpoint đã ghi hàng đó:"),
        code("typescript", `
// enrollments/dto/enroll.dto.ts - the version that shipped
export class EnrollDto {
  courseId: string;
  email: string;
  plan: "free" | "premium";
  couponCode?: string;
  seats?: number;
}

// enrollments/enrollments.controller.ts
@Controller("enrollments")
export class EnrollmentsController {
  constructor(private readonly enrollments: EnrollmentsService) {}

  @Post()
  enroll(@Body() dto: EnrollDto) {
    return this.enrollments.enroll(dto);
  }
}`, "enroll.dto.ts"),
        p("Mọi thứ trong đoạn code này trông đều có type. Trình soạn thảo tự gợi ý `dto.plan`, và gán `\"gold\"` cho nó trong code của bạn là lỗi compile. Nhưng request body không phải code của bạn. Đó là các byte từ server của đối tác, được `JSON.parse` phân tích lúc runtime, sau khi trình biên dịch TypeScript đã chạy xong và các type đã bị xóa. Chú thích `dto: EnrollDto` là một lời hứa mà trình biên dịch tin; không có gì trong tiến trình đang chạy giữ lời hứa đó."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Tự gửi request của đối tác. `curl -i` hiện dòng status, nên bạn thấy được API chấp nhận nó:"),
        code("bash", `
curl -i -X POST https://api.codedev.test/enrollments \\
  -H "Authorization: Bearer $TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"courseId":"c_1042","email":"ana@codedev.test","plan":"PREMIUM","seats":"2"}'

HTTP/1.1 201 Created
Content-Type: application/json

{"id":"e_58213","courseId":"c_1042","plan":"PREMIUM","seats":"2","status":"active"}`, "terminal"),
        p("Hai giá trị trong response đó sai theo hai cách khác nhau. `plan` là một string nằm ngoài enum. `seats` là string `\"2\"` ở chỗ khai báo là số; Postgres tình cờ ép kiểu nó khi insert, nên không ai để ý. Sau đó đếm những gì đã có trong bảng:"),
        code("sql", `
SELECT plan, count(*) AS rows
FROM enrollments
WHERE created_at >= '2026-09-01'
GROUP BY plan
ORDER BY rows DESC;

  plan     | rows
-----------+------
 free      | 2210
 premium   | 1638
 PREMIUM   |   37
 Premium   |    4
 premium   |    1      <- "premium " with a trailing space`, "psql"),
        p("Ba cách viết, hai client, một phép kiểm tra bị thiếu. Bản sửa thuộc về nơi dữ liệu không đáng tin đi vào ứng dụng: ranh giới request."),

        h2("3. Ý tưởng cốt lõi: validate hình dạng ở ranh giới, một lần"),
        p("Hãy coi mọi request body là `unknown` cho đến khi một thứ gì đó thực sự chạy đã kiểm tra nó. Trong NestJS, thứ đó là một **pipe**: nó chạy sau bước định tuyến và trước handler của bạn, nhận tham số (ở đây là body), rồi hoặc trả về một giá trị, hoặc throw, và khi đó handler không bao giờ chạy. `ValidationPipe` có sẵn kết hợp hai thư viện:"),
        numbered([
            "**class-transformer** biến object thuần đã parse thành một instance của class DTO (`plainToInstance(EnrollDto, body)`).",
            "**class-validator** chạy các quy tắc bạn gắn vào class đó dưới dạng decorator (`@IsIn`, `@IsEmail`, `@IsInt`...) và gom mọi lỗi lại.",
            "Nếu có quy tắc nào thất bại, pipe throw một `BadRequestException` và Nest trả lời 400 kèm các thông báo. Service không bao giờ được gọi.",
        ]),
        p("Như vậy bạn có một nơi, đứng trước mọi handler, trả lời câu hỏi \"request này có đúng định dạng không?\". Đúng định dạng nghĩa là: các field bạn cần đều có mặt, mỗi field có đúng kiểu JSON, các string có đúng format, và các field enum giữ một trong các giá trị được phép. Chỉ vậy thôi."),
        h3("Validation không dùng để làm gì"),
        bullets([
            "**Quy tắc nghiệp vụ cần dữ liệu.** \"Khóa học tồn tại\", \"người học chưa đăng ký học\", \"đã học xong khóa tiên quyết\" cần database và thay đổi theo thời gian. Chúng thuộc về service (bài 3.1) và trả về dưới dạng lỗi domain (bài 2.3). Một DTO truy vấn database là một service đội lốt.",
            "**Tuyến phòng thủ cuối cùng.** Job thanh toán, một script SQL của admin và công cụ import năm sau đều ghi vào cùng bảng mà không đi qua DTO của bạn. Một ràng buộc `CHECK (plan IN ('free', 'premium'))` bảo vệ dữ liệu khỏi mọi bên ghi; DTO cho client một lỗi 400 rõ ràng thay vì một lỗi 500 từ database. Bạn cần cả hai.",
            "**Sửa input.** Rất dễ muốn chấp nhận `\"PREMIUM\"` rồi chuyển thành chữ thường. Đừng làm việc đó một cách âm thầm: một trình validate tự đoán sẽ giấu lỗi của client, phỏng đoán đó lan ra mọi client, và lần đoán tiếp theo (`\"prem\"`?) còn khó hơn. Nếu sản phẩm quyết định plan không phân biệt hoa thường, đó phải là một phép biến đổi tường minh, có tài liệu và có bài kiểm thử riêng, không phải tác dụng phụ của validation.",
        ]),
        callout("info", "Từ chối, rồi nói rõ cho client biết vì sao",
            "Một lỗi 400 với \"plan must be one of the following values: free, premium\" khiến đối tác tốn một lần deploy. Một giá trị \"PREMIUM\" được lưu âm thầm khiến CodeDev tốn một lần chạy thanh toán thất bại, một đợt dọn dữ liệu và một luồng hỗ trợ với 2.686 người học trong đó."),

        h2("4. Ví dụ hoàn chỉnh: DTO và pipe"),
        p("Viết lại DTO để mỗi field mang theo quy tắc của nó. Các decorator là code chạy lúc runtime: chúng đăng ký metadata mà `ValidationPipe` đọc cho mỗi request."),
        code("typescript", `
// enrollments/dto/enroll.dto.ts
import { IsEmail, IsIn, IsInt, IsOptional, Matches, Max, MaxLength, Min, Validate } from "class-validator";
import { CouponNeedsPremium } from "./coupon-needs-premium";

export const PLANS = ["free", "premium"] as const;
export type Plan = (typeof PLANS)[number];

export class EnrollDto {
  @Matches(/^c_[0-9]{1,9}$/, { message: "courseId must be c_ followed by 1 to 9 digits" })
  courseId!: string;

  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsIn(PLANS)
  plan!: Plan;

  @IsOptional()                                 // absent or null: skip every rule below
  @Matches(/^[A-Z0-9]{4,12}$/)
  @Validate(CouponNeedsPremium)
  couponCode?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  seats?: number;                               // the service uses dto.seats ?? 1
}`, "enroll.dto.ts"),
        p("Có hai chi tiết dễ bỏ sót. `PLANS` là một mảng runtime mà type `Plan` được suy ra từ đó, nên decorator và type không thể lệch nhau. Và `@IsOptional()` coi cả key bị thiếu lẫn `null` là \"không được cung cấp\" và bỏ qua các quy tắc khác của field đó; một client gửi `\"couponCode\": null` là chưa gửi coupon nào."),
        p("Các quy tắc so sánh hai field là chỗ decorator trở nên vụng về. Một constraint tùy chỉnh nhỏ giữ quy tắc cạnh DTO và kiểm thử được:"),
        code("typescript", `
// enrollments/dto/coupon-needs-premium.ts
import { ValidationArguments, ValidatorConstraint, ValidatorConstraintInterface } from "class-validator";
import type { EnrollDto } from "./enroll.dto";

@ValidatorConstraint({ name: "couponNeedsPremium" })
export class CouponNeedsPremium implements ValidatorConstraintInterface {
  validate(_coupon: unknown, args: ValidationArguments): boolean {
    return (args.object as EnrollDto).plan !== "free";
  }
  defaultMessage(): string {
    return "couponCode is only allowed with plan premium";
  }
}`, "coupon-needs-premium.ts"),
        p("Giờ cài pipe một lần, cho mọi route:"),
        code("typescript", `
// main.ts
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,              // strip properties that have no decorator
      forbidNonWhitelisted: true,   // ...or rather: reject them with a 400
      transform: true,              // hand the handler a real EnrollDto instance
      // no enableImplicitConversion: JSON already has numbers and booleans
    }),
  );
  await app.listen(3000);
}`, "main.ts"),
        bullets([
            "**`whitelist` và `forbidNonWhitelisted`** quyết định chuyện gì xảy ra với các key mà DTO không khai báo, như một field `isAdmin` mà client tự ý gửi. Bật cả hai thì request bị từ chối. Field lạ là một sự cố riêng trong khóa học này (bài 4.2); còn bây giờ, hãy bật cả hai.",
            "**`transform: true`** khiến handler nhận một instance của `EnrollDto` thay vì object thuần, điều quan trọng với DTO lồng nhau và với các method của class. Bản thân nó không đổi `\"2\"` thành `2`.",
            "**`transformOptions.enableImplicitConversion`** là tùy chọn nên để tắt với body JSON. Nó chuyển mỗi giá trị sang kiểu đã khai báo của property trước khi các trình validate chạy, nên `\"2\"` qua được `@IsInt()` và `\"false\"` thành `true`. Query string thì khác, vì mọi giá trị query đều là string; bài 2.2 parse chúng một cách tường minh.",
            "**`stopAtFirstError: true`** (không bắt buộc) chỉ báo quy tắc thất bại đầu tiên cho mỗi property, giúp thông báo ngắn gọn khi nhiều quy tắc cùng thất bại.",
        ]),
        p("Có cấu hình này, request của đối tác nhận lỗi 400 và không có gì được ghi:"),
        code("bash", `
HTTP/1.1 400 Bad Request
Content-Type: application/json

{"message":["plan must be one of the following values: free, premium","seats must be an integer number"],
 "error":"Bad Request","statusCode":400}`, "terminal"),
        p("Body đó là hình dạng mặc định của Nest. Bài 2.3 thay nó bằng một body `application/problem+json` liệt kê các cặp `{ field, message }`, dùng tùy chọn `exceptionFactory` của pipe, để mọi client nhận lỗi field theo cùng format với mọi lỗi khác."),

        challenge("chal_quiz_nmm_211"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Unit test DTO mà không cần Nest.** `plainToInstance(EnrollDto, body)` rồi `await validate(instance)` trả về đúng các lỗi mà pipe sẽ trả. Mỗi quy tắc một bài kiểm thử, kể cả body của sự cố với `\"PREMIUM\"`.",
            "**Một bài kiểm thử end-to-end đi qua pipe thật.** Dựng app trong bài kiểm thử bằng cùng lời gọi `useGlobalPipes(...)` như `main.ts` (tốt hơn: chuyển nó vào một hàm `configureApp(app)` mà cả hai cùng gọi), rồi post body sai và mong đợi 400 cùng không hàng mới nào.",
            "**curl, như ở mục 2.** Chính request của đối tác giờ trả về 400 với thông báo nêu tên field.",
            "**Database.** Tìm các hàng đã sai, sửa chúng, rồi thêm ràng buộc để không bên ghi nào khác lặp lại được.",
        ]),
        code("typescript", `
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { EnrollDto } from "./enroll.dto";

it("rejects a plan outside the enum", async () => {
  const dto = plainToInstance(EnrollDto, { courseId: "c_1042", email: "ana@codedev.test", plan: "PREMIUM" });
  const errors = await validate(dto);
  expect(errors.map((e) => e.property)).toEqual(["plan"]);
});`, "enroll.dto.spec.ts"),
        code("sql", `
-- 1. find and fix the rows the API already accepted
UPDATE enrollments SET plan = 'premium'
WHERE plan <> 'premium' AND lower(trim(plan)) = 'premium';

-- 2. stop every writer, not only the API, from adding new ones
ALTER TABLE enrollments
  ADD CONSTRAINT enrollments_plan_check CHECK (plan IN ('free', 'premium'));`, "fix-plans.sql"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**DTO có type mà không có decorator.** Nó compile được, gợi ý code được, và không validate gì cả. Cách nhận ra: tìm các class dưới `dto/` có property không gắn decorator nào, hoặc post một body sai kiểu trong bài kiểm thử end-to-end và nhận về 201.",
            "**Interface hoặc type alias làm kiểu cho body.** `@Body() dto: EnrollInput` với `EnrollInput` là một `interface` không cho `ValidationPipe` thứ gì để tạo instance (interface không tồn tại lúc runtime), nên nó cho body đi qua mà không kiểm tra. Cách nhận ra: kiểu của một tham số `@Body()` không phải là class.",
            "**Pipe chỉ tồn tại trong main.ts.** Các bài kiểm thử end-to-end dựng app bằng `Test.createTestingModule` không chạy `main.ts`, nên chúng kiểm thử một app khác chấp nhận mọi thứ. Cách nhận ra: một bài kiểm thử validation đạt trong Postman nhưng thất bại trong CI, hoặc ngược lại.",
            "**Chuyển đổi ngầm trên body JSON.** `\"2\"` được chấp nhận như 2 và `\"false\"` được lưu thành true. Cách nhận ra: tìm `enableImplicitConversion` và gửi string vào các field số và boolean trong một bài kiểm thử.",
            "**Sửa giá trị trong trình validate.** Một `@Transform(({ value }) => value.toLowerCase())` được thêm vào để một lỗi biến mất sẽ biến lỗi của client thành dữ liệu được lưu. Cách nhận ra: review mọi `@Transform` và hỏi client nào gửi giá trị đó và vì sao.",
        ]),

        h2("7. Viết trình validate"),
        p("Runner không có NestJS, nên bài tập yêu cầu cùng các quy tắc đó dưới dạng một hàm thông thường. Hàm nhận body đã parse đúng như client đã gửi, dưới dạng `unknown`, và trả về hoặc giá trị có type, hoặc danh sách lỗi field, cùng thông tin mà `ValidationPipe` dựng ra từ các decorator:"),
        code("typescript", `
type FieldError = { field: string; message: string };
type ValidationResult = { ok: true; value: EnrollRequest } | { ok: false; errors: FieldError[] };

function validateEnrollRequest(body: unknown): ValidationResult {
  // 1. is body a JSON object at all?
  // 2. for each field, in order: present? right JSON type? right format or enum value?
  // 3. rules between fields (a coupon needs plan premium)
  // 4. no errors -> build the value from the checked fields only
}`),
        challenge("chal_coding_nmm_212"),

        h2("8. Tóm tắt"),
        bullets([
            "Một type TypeScript trên `@Body()` bị xóa lúc runtime; chỉ code thực sự chạy (các decorator class-validator được một `ValidationPipe` toàn cục đọc) mới từ chối được `\"PREMIUM\"` hay `\"2\"` trước khi nó tới service.",
            "Validate hình dạng, kiểu, format và enum ở ranh giới, từ chối thay vì sửa, và để các quy tắc cần dữ liệu cho service, để ràng buộc `CHECK` cho database.",
            "Bật `whitelist`, `forbidNonWhitelisted` và `transform`, để tắt `enableImplicitConversion` với body JSON, và chứng minh mỗi quy tắc bằng một unit test DTO và một request end-to-end.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu NestJS: Validation (docs.nestjs.com/techniques/validation) - các tùy chọn ValidationPipe, whitelist, transform, chuyển đổi ngầm",
            "Tài liệu NestJS: Pipes (docs.nestjs.com/pipes) - pipe chạy ở đâu trong vòng đời request",
            "README của class-validator (github.com/typestack/class-validator) - decorator, @IsOptional, constraint tùy chỉnh",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết migration cho dự án của bạn: một query liệt kê mọi giá trị của một cột kiểu enum, một câu UPDATE cho các cách viết bạn tìm thấy, và một ràng buộc CHECK. Sau đó thêm một bài kiểm thử end-to-end dựng app với cùng cấu hình pipe như main.ts và post mỗi quy tắc trong EnrollDto của bạn một body."),
    ],
});
