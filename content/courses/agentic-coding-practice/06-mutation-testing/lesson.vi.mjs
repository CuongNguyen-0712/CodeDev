// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Mutation testing: kiểm thử có bắt được lỗi của agent không?",
    description:
        "Trong một lần refactor, một coding agent đổi >= thành > trong quy tắc tính giá của CodeDev. Cả 214 kiểm thử đều qua, độ bao phủ của module tính giá là 100%, và người học ở đúng cấp 10 phải trả nguyên giá suốt ba ngày. Bạn sẽ học vì sao độ bao phủ chỉ nói rằng code đã chạy, mutation testing kiểm tra xem kiểm thử có nhận ra một thay đổi sai hay không ra sao, cách đọc các mutant killed, survived, timeout, no-coverage và compile-error, mutation score được tính thế nào, và cách dùng nó làm cổng chất lượng cho kiểm thử do agent viết mà không làm mọi pull request chậm đi.",

    scenario: {
        role: "Lập trình viên backend và reviewer pull request của agent, nền tảng học CodeDev",
        problem:
            "Các khóa học Premium trên CodeDev được trả bằng điểm, và người học từ cấp 10 trở lên được giảm 20%. Thứ Năm, một coding agent refactor src/pricing/price.ts (\"simplify priceFor, no behavior change\"). CI xanh: 214 kiểm thử qua và báo cáo độ bao phủ cho thấy 100% statement và branch cho src/pricing. Chủ Nhật, bộ phận hỗ trợ nhận 37 ticket từ những người học ở đúng cấp 10 bị tính 300 điểm cho một khóa học giá 240 điểm. Diff chứa nguyên nhân trong đúng một ký tự, giữa 60 dòng thay đổi gồm đổi tên và return sớm, và cả kiểm thử lẫn reviewer đều không nhận ra.",
    },

    content: [
        h2("1. Sự cố: một bộ kiểm thử xanh không nhìn thấy lỗi"),
        p("Ẩn trong lần refactor, điều kiện giảm giá đã thay đổi. Đây là phần liên quan của diff:"),
        code("text", `
 export function priceFor(course: Course, learner: Learner): number {
-  const discounted = learner.level >= DISCOUNT_LEVEL;
-  if (discounted) {
-    return Math.round(course.pricePoints * (1 - DISCOUNT_RATE));
-  }
-  return course.pricePoints;
+  if (learner.level > DISCOUNT_LEVEL) return Math.round(course.pricePoints * 0.8);
+  return course.pricePoints;
 }`, "src/pricing/price.ts (diff, excerpt)"),
        p("Các kiểm thử cho quy tắc tính giá được viết từ nhiều tháng trước, cũng bằng agent, và trông khá hợp lý:"),
        code("typescript", `
// test/pricing/price.test.ts
const course300 = { id: "c_ts_adv", pricePoints: 300 };

it("gives high-level learners 20% off", () => {
  expect(priceFor(course300, { level: 15 })).toBe(240);
});

it("charges beginners the full price", () => {
  expect(priceFor(course300, { level: 5 })).toBe(300);
});`, "price.test.ts"),
        p("Cả hai kiểm thử đều qua trước và sau thay đổi: cấp 15 nằm trên ngưỡng với cả `>=` lẫn `>`, và cấp 5 nằm dưới ngưỡng với cả hai. Cả hai nhánh của `if` đều chạy, nên báo cáo độ bao phủ là 100%. Không gì trong CI có thể thất bại, vì không kiểm thử nào hỏi chuyện gì xảy ra **tại** cấp 10."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Độ bao phủ trước. Nó trung thực về những gì nó đo: mọi dòng và nhánh của `price.ts` đều đã được một kiểm thử nào đó thực thi."),
        code("text", `
 File                 | % Stmts | % Branch | % Funcs | % Lines
 src/pricing/price.ts |     100 |      100 |     100 |     100`, "npx vitest run --coverage (excerpt)"),
        p("Giờ hãy hỏi một câu khác: nếu code này sai, liệu có kiểm thử nào thất bại không? Đó là việc một công cụ mutation testing làm. Nó tạo ra những thay đổi nhỏ, có chủ ý trong code - mỗi lần một thay đổi - và chạy kiểm thử trên từng phiên bản đã đổi. Chạy StrykerJS trên module tính giá **trước** lần refactor cho kết quả này (báo cáo clear-text, đã rút gọn; bố cục chính xác tùy phiên bản):"),
        code("text", `
[Survived] EqualityOperator
src/pricing/price.ts:8:22
-   const discounted = learner.level >= DISCOUNT_LEVEL;
+   const discounted = learner.level > DISCOUNT_LEVEL;
Tests ran:
    gives high-level learners 20% off
    charges beginners the full price

Ran 2.00 tests per mutant on average.
Mutation score: 85.71`, "npx stryker run (excerpt)"),
        p("Hãy đọc khối đầu tiên thật chậm. Công cụ đã tạo ra đúng thay đổi mà agent làm sau này, chạy cả hai kiểm thử, và cả hai vẫn qua: mutant **sống sót**. Lỗ hổng trong kiểm thử đã lộ ra trước khi ai đụng vào code. Công cụ không biết `>=` hay `>` mới đúng - nó chỉ cho thấy kiểm thử không phân biệt được hai thứ đó, và mọi thay đổi sau này giữa chúng sẽ lọt qua mà không ai hay."),

        h2("3. Ý tưởng cốt lõi: độ bao phủ nói code đã chạy, mutation nói kiểm thử đã kiểm tra nó"),
        p("Một **mutant** là một bản sao code của bạn với một thay đổi nhỏ, do một **mutator** tạo ra: `>=` thành `>` (EqualityOperator), `+` thành `-` (ArithmeticOperator), một điều kiện thành `true` (ConditionalExpression), thân một hàm bị làm rỗng (BlockStatement), và tương tự. Với mỗi mutant, công cụ chạy các kiểm thử bao phủ nó, và ghi lại điều đã xảy ra:"),
        bullets([
            "**Killed** - ít nhất một kiểm thử thất bại. Tốt: kiểm thử nhận ra loại lỗi này.",
            "**Survived** - kiểm thử đã chạy và tất cả đều qua. Thiếu một kiểm thử hoặc kiểm thử không assert đủ.",
            "**Timeout** - kiểm thử không chạy xong, thường vì mutant tạo ra một vòng lặp vô tận. Thay đổi đã được nhận ra, chỉ là không phải bởi một assertion.",
            "**No coverage** - không kiểm thử nào chạy code này cả. Loại không bị phát hiện tệ nhất.",
            "**Compile error / runtime error** - mutant không phải code hợp lệ (ví dụ một lỗi kiểu trong TypeScript), nên nó không nói gì về kiểm thử.",
            "**Ignored** - bị loại ra có chủ ý, bằng cấu hình hoặc bằng một comment trong code.",
        ]),
        h3("Mutation score"),
        p("StrykerJS ghi lại cách tính điểm như sau, và CodeDev dùng cùng các định nghĩa:"),
        code("text", `
detected   = killed + timeout
undetected = survived + no coverage
valid      = detected + undetected        (compile errors, runtime errors and ignored are left out)
score      = detected / valid * 100`, "mutation score"),
        p("Loại compile error ra là công bằng: không thể quy lỗi cho kiểm thử về một mutant chưa từng chạy. Tính no-coverage là không bị phát hiện cũng công bằng: code không kiểm thử nào chạy là code không kiểm thử nào kiểm tra. StrykerJS còn báo một con số thứ hai, điểm chỉ dựa trên code được bao phủ (`detected / (detected + survived)`), hữu ích khi bạn muốn biết các kiểm thử hiện có tốt đến đâu, nhưng nó che giấu code chưa được kiểm thử, nên đó không phải con số để làm cổng."),
        h3("Vì sao điều này càng quan trọng với agent"),
        p("Khi cùng một agent viết code và kiểm thử của nó trong một phiên, kiểm thử có xu hướng mô tả điều code đang làm, không phải điều nó nên làm. Chúng qua ngay từ khi được viết ra, chúng nâng độ bao phủ, và chúng có thể assert rất ít: `toBeDefined()`, một snapshot của bất cứ thứ gì đi ra, một giá trị happy-path cách xa mọi ngưỡng. Độ bao phủ thưởng cho tất cả những thứ đó. Mutation score thì không: một kiểm thử không assert gì thì không giết được gì. Điều đó khiến nó thành một phép kiểm tra **độc lập** hữu ích với kiểm thử do agent viết, và một danh sách việc cần làm cụ thể cho agent - mỗi mutant sống sót là một kiểm thử cần viết."),
        callout("warning", "Khi nào không dùng, hoặc không dùng ở mọi nơi",
            "Mutation testing tốn kém: mỗi mutant là thêm một lần chạy kiểm thử. Đừng chạy nó trên toàn bộ repository ở mọi pull request; chạy trên các file đã đổi (và dùng chế độ incremental của công cụ nếu có), còn lần chạy đầy đủ thì chạy hằng đêm. Bỏ qua code sinh ra, logging và lớp code nối UI mỏng. Đừng đuổi theo 100%: một số mutant là tương đương (chúng không thay đổi hành vi, như một thông điệp log bị đột biến hay kích thước cache 100 so với 101 trong một đường code chỉ dùng cho kiểm thử) và không kiểm thử trung thực nào giết được chúng."),
        challenge("chal_quiz_acp_231"),

        h2("4. Ví dụ minh họa: giết mutant và lắp cổng"),
        h3("Giết mutant ở ngưỡng"),
        p("Bản sửa không nằm ở `price.ts` trước tiên; nó nằm ở kiểm thử. Thêm các trường hợp mà mutant cho biết đang thiếu - giá trị ngưỡng và giá trị ngay dưới nó - và khôi phục `>=`:"),
        code("typescript", `
it.each([
  { level: 9, price: 300 },
  { level: 10, price: 240 },   // the boundary: the discount starts here
  { level: 11, price: 240 },
])("level $level pays $price", ({ level, price }) => {
  expect(priceFor(course300, { level })).toBe(price);
});`, "price.test.ts (added)"),
        p("Chạy lại công cụ mutation trên `price.ts`: mutant EqualityOperator giờ đã bị giết, và mutant ngược lại (`>` thành `>=`) trên code đã refactor cũng vậy. Một ví dụ thứ hai, trên một module khác, cho thấy cùng pattern với phép tính số học. Một kiểm thử `percent(1, 1)` không phân biệt được `completed / total` với `completed * total`, vì cả hai đều cho 1; một kiểm thử `percent(1, 4)` thì phân biệt được (25 so với 400). Hãy chọn giá trị kiểm thử mà ở đó code sai cho ra câu trả lời khác."),
        h3("Cấu hình công cụ"),
        p("Một thiết lập StrykerJS tối thiểu cho dự án Vitest. Tên các tùy chọn bên dưới là của các phiên bản StrykerJS gần đây; hãy xem tài liệu hiện hành, vì runner và tùy chọn có thay đổi:"),
        code("json", `
{
  "$schema": "./node_modules/@stryker-mutator/core/schema/stryker-schema.json",
  "testRunner": "vitest",
  "mutate": ["src/**/*.ts", "!src/**/*.d.ts", "!src/generated/**"],
  "reporters": ["clear-text", "progress", "json"],
  "thresholds": { "high": 85, "low": 70, "break": 70 },
  "incremental": true
}`, "stryker.config.json"),
        p("Trong một pull request, CodeDev giới hạn mutation ở các file nguồn đã đổi, nên một lần chạy mất vài phút thay vì một giờ:"),
        code("bash", `
changed=$(git diff --name-only origin/main...HEAD --diff-filter=d -- ':(glob)src/**/*.ts' | paste -sd, -)
[ -n "$changed" ] && npx stryker run --mutate "$changed"`, "CI step"),
        h3("Cổng mà agent đọc"),
        p("StrykerJS tự làm lần chạy thất bại được khi điểm thấp hơn `thresholds.break`. CodeDev thêm một script cổng nhỏ bên trên báo cáo JSON, vì agent cần nhiều hơn một đèn đỏ: điểm của từng file đã đổi và danh sách chính xác các mutant cần giết. CI làm phẳng báo cáo thành một danh sách mutant (id, file, dòng, mutator, trạng thái), và cổng biến nó thành một báo cáo và một quyết định. Quyết định so sánh điểm chính xác với ngưỡng - một lần chạy ngay dưới ngưỡng sẽ thất bại kể cả khi điểm làm tròn của nó hiển thị bằng ngưỡng - và một lần chạy không có mutant hợp lệ nào sẽ thất bại, vì nó không đo được gì."),
        code("text", `
## Mutation gate
After the agent check passes, run \`npm run mutation:changed\`.
For every line under "undetected", add a test that fails on that mutant, or explain in the
pull request why the mutant is equivalent. Never add "Stryker disable" comments and never
change "mutate" or "thresholds"; ask a human.`, "AGENTS.md (excerpt)"),
        p("Giờ hãy lắp ráp cổng. Đầu vào là một lần chạy đã được ghi lại; các trạng thái dùng tên chữ thường (`killed`, `survived`, `timeout`, `no-coverage`, `compile-error`, `ignored`)."),
        challenge("chal_coding_acp_232"),

        h2("5. Cách xác minh"),
        bullets([
            "**Tự tay đặt lỗi trở lại.** Đổi `>=` thành `>` trên một branch nháp và chạy kiểm thử: giờ phải có ít nhất một kiểm thử thất bại. Đó là sự cố, được diễn lại trước các kiểm thử mới.",
            "**So điểm trước và sau.** Báo cáo cổng của pull request nên cho thấy điểm của file tính giá tăng lên và mutant ở ngưỡng biến mất khỏi danh sách undetected.",
            "**Đọc kiểm thử mới, không chỉ con số.** Một mutant bị giết bằng một kiểm thử assert chi tiết hiện thực (số lần gọi một hàm private, một snapshot toàn bộ) sẽ hỏng ở mọi lần refactor. Hãy ưu tiên assertion về hành vi mà người học sẽ nhận thấy: giá, phần trăm, thứ hạng.",
            "**Tìm các lệnh loại trừ trong diff.** Comment `Stryker disable` và thay đổi ở `mutate` loại mutant ra khỏi điểm - mutant bị ignored không được tính ở đâu cả, nên loại trừ những mutant sống sót sẽ nâng điểm mà không cải thiện kiểm thử nào.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Coi độ bao phủ là bằng chứng.** Độ bao phủ 100% với hai kiểm thử cách xa ngưỡng chính là cách sự cố lọt ra production. Cách nhận ra: độ bao phủ cao, ít assertion, không có kiểm thử ở các giá trị ngưỡng.",
            "**Lách điểm số.** Một agent được yêu cầu \"raise the mutation score\" có thể thêm comment disable, thu hẹp `mutate`, hoặc viết kiểm thử snapshot mọi thứ. Cách nhận ra: thay đổi ở config Stryker hoặc comment disable mới trong diff; file snapshot phình ra sau mỗi lần chạy.",
            "**Đột biến mọi thứ trên mọi pull request.** Lần chạy mất một giờ, nên mọi người tắt nó đi. Cách nhận ra: một job CI bị bỏ qua hoặc được phép thất bại; hãy sửa bằng cách chỉ đột biến các file đã đổi và chạy toàn bộ hằng đêm.",
            "**Đếm sai trạng thái.** Làm cổng theo killed / tất cả mutant phạt kiểm thử vì compile error và bỏ qua timeout; làm cổng theo điểm trên code được bao phủ che giấu các file chưa kiểm thử. Cách nhận ra: một script cổng có số liệu khác với báo cáo của chính công cụ.",
            "**Vật lộn với mutant tương đương.** Một kiểm thử chỉ tồn tại để giết một mutant không thể thay đổi hành vi là nhiễu. Cách nhận ra: kiểm thử assert nội dung log hoặc hằng số nội bộ; hãy đánh dấu mutant là ignored kèm một lý do mà reviewer kiểm tra được.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Độ bao phủ đo code nào đã chạy; mutation testing đo xem kiểm thử có thất bại nếu code đó sai hay không. Một mutant sống sót chỉ ra một kiểm thử bị thiếu hoặc yếu, thường ở một ngưỡng.",
            "Điểm = (killed + timeout) / (killed + timeout + survived + no coverage); compile error và mutant bị ignored được loại ra. Làm cổng theo điểm chính xác, và đánh trượt một lần chạy không đo được gì.",
            "Dùng nó làm cổng chất lượng của agent trên các file đã đổi: agent biến mỗi mutant không bị phát hiện thành một kiểm thử, và con người review các kiểm thử cùng mọi lệnh loại trừ.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu StrykerJS: getting started, configuration (mutate, thresholds, incremental), Vitest runner - stryker-mutator.io/docs/",
            "Tài liệu Stryker: mutant states and metrics (detected, undetected, valid, invalid, mutation score) - stryker-mutator.io/docs/",
            "Tài liệu Vitest: coverage - vitest.dev",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy một công cụ mutation testing trên một module nhỏ của bạn có độ bao phủ cao. Chọn ba mutant sống sót, viết một kiểm thử giết từng mutant, và với mutant nào bạn kết luận là tương đương, hãy ghi lại lý do. Sau đó nhờ một coding agent làm điều tương tự trên một module khác và review kiểm thử của nó: kiểm thử nào kiểm tra hành vi, và kiểm thử nào chỉ làm con số tăng lên?"),
    ],
});
