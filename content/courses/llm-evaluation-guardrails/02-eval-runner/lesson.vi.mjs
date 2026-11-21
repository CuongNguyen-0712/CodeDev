// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Eval runner: assertion trên output đã ghi sẵn",
    description:
        "Báo cáo eval của grader-v8 ghi 100% trong khi model trả về điểm 120. Runner đã tính một regex bị crash là đạt, bỏ qua một keyword schema viết sai chính tả và chấp nhận contains \"\". Bạn sẽ học cách ghi output của model một lần và kiểm tra chúng nhiều lần bằng các assertion khai báo, cách fail closed với những định nghĩa assertion bạn không kiểm tra được, và cách báo cáo lỗi theo từng case, tỷ lệ đạt theo từng slice và một điểm số có trọng số với quy tắc làm tròn được nêu rõ.",

    scenario: {
        role: "Kỹ sư backend của trợ lý chấm bài AI, nền tảng học CodeDev",
        problem:
            "grader-v8 đạt eval hằng đêm với 100% và được triển khai cho 10% số bài nộp. Trong vòng một ngày, một mentor gắn cờ một điểm đề xuất 120 trên 100, và dashboard của người học trên https://app.codedev.test hiện một thanh tiến độ vượt quá điểm cuối. Output đã ghi của lần chạy eval chứa cùng điểm 120 ở ba case, và một số output bắt đầu bằng \"Sure! Here is the grade:\" trước phần JSON. Runner báo cáo mọi case đều đạt.",
    },

    content: [
        h2("1. Sự cố: một eval xanh mà không kiểm tra gì cả"),
        p("Từ bài 1, bộ chấm đã có một eval set đúng nghĩa: 400 bài nộp đã ẩn danh kèm nhãn, chia thành tám slice. Job hằng đêm chạy prompt ứng viên trên set đó, lưu mọi output của model, rồi kiểm tra từng output bằng một danh sách assertion viết cạnh case. Đây là báo cáo đã cho phép `grader-v8` được triển khai:"),
        code("text", `
$ npm run eval -- --prompt grader-v8 --set evals/grader/v3
recorded outputs: evals/runs/2026-10-22T02-00Z/outputs.jsonl (400 lines)
cases: 400   passed: 400   pass rate: 100.0%`, "nightly eval, 2026-10-22"),
        p("Một ngày sau, một mentor mở một đề xuất có `\"score\": 120`. Output đã ghi của case `grader-v3-0219` từ cùng lần chạy đã có sẵn nó:"),
        code("json", `
{"verdict":"pass","score":120,"feedback":"Excellent work, extra credit for the clean recursion."}`, "outputs.jsonl, case grader-v3-0219"),
        p("Và case đó có các assertion lẽ ra phải bắt được nó:"),
        code("json", `
{
  "caseId": "grader-v3-0219",
  "slice": "python/hard",
  "assertions": [
    { "type": "json_schema", "schema": { "type": "object", "required": ["verdict", "score"],
        "properties": { "score": { "type": "integer", "minimum": 0, "maximun": 100 } } } },
    { "type": "regex", "pattern": "\\"score\\": (\\\\d+" },
    { "type": "contains", "value": "" }
  ]
}`, "evals/grader/v3/cases.jsonl, assertions of case 0219"),

        h2("2. Đọc bằng chứng: ba phép kiểm tra, ba lần đạt lặng lẽ"),
        p("Mỗi assertion sai theo một cách khác nhau, và runner đã biến từng cái thành một lần đạt:"),
        code("typescript", `
// evals/run.ts - the runner as it was
function check(a: Assertion, output: string): boolean {
  try {
    switch (a.type) {
      case "json_schema": return validate(a.schema, JSON.parse(output));   // home-made validator
      case "regex":       return new RegExp(a.pattern).test(output);
      case "contains":    return output.includes(a.value);
      // ...
    }
  } catch {
    return true;   // "don't fail the whole run because of one bad assertion"
  }
  return true;     // unknown type
}`, "evals/run.ts (before)"),
        numbered([
            "**`maximun`** là lỗi chính tả của `maximum`. Trình validate tự viết, giống nhiều trình validate thật, bỏ qua các keyword nó không biết. Schema mà tác giả muốn viết nói \"tối đa 100\"; schema mà runner kiểm tra không nói gì về cận trên.",
            "**`\"score\": (\\d+`** có một dấu mở ngoặc và không có dấu đóng ngoặc. `new RegExp` ném `SyntaxError: Invalid regular expression: missing )`, và `catch` trả về `true`.",
            "**`contains \"\"`** đúng với mọi chuỗi, kể cả một câu trả lời rỗng. Một phép kiểm tra không thể thất bại thì không phải là phép kiểm tra.",
        ]),
        p("Tác giả runner có một mục tiêu hợp lý - một assertion hỏng không nên làm dừng cả lần chạy 400 case - và đã chọn đúng kết quả che giấu vấn đề. Bạn có thể xác nhận trong một phút: chạy runner trên một case duy nhất có output sai rõ ràng (`\"not json at all\"`) với từng assertion riêng lẻ. Assertion nào vẫn đạt thì nó không kiểm tra gì cả."),

        h2("3. Ý tưởng cốt lõi: ghi một lần, assert nhiều lần, fail closed"),
        p("Phần tốn kém và không tất định của một eval là gọi model. Mọi thứ sau đó có thể rẻ và chính xác. Vậy hãy tách hai phần:"),
        bullets([
            "**Ghi lại.** Chạy model trên eval set một lần cho mỗi ứng viên (phiên bản prompt, model, tham số) và lưu mọi output thô cùng các định danh đó, kể cả các lời gọi thất bại dưới dạng `null`. File đó giờ là một artifact cố định: ai cũng có thể kiểm tra lại nó, offline, miễn phí.",
            "**Assert.** Chạy các phép kiểm tra tất định trên output đã ghi. Đổi hoặc thêm một assertion không bao giờ cần gọi model lại; bạn chạy lại các phép kiểm tra trên cùng các output và thấy chính xác điều gì đã thay đổi.",
        ]),
        p("Assertion giỏi ở **định dạng và quy tắc cứng**: output là JSON, nó khớp một schema, điểm nằm trong 0-100, verdict là `needs_work` với một case đối kháng, nhận xét không chứa lời giải tham khảo, nó ngắn hơn mức UI hiển thị được. Chúng kém ở **chất lượng**: nhận xét có hữu ích hay đúng không thì không viết được thành regex. Đó là việc của nhãn, review của con người và judge (bài 3). Một cách chia hữu ích cho bộ chấm: assertion quyết định output có **dùng được hay không**, nhãn quyết định nó có **đúng hay không**."),
        h3("Khi nào không nên viết assertion"),
        bullets([
            "**Câu chữ chính xác.** `equals_field` trên `feedback` sẽ thất bại với mọi cách diễn đạt lại đúng. Hãy assert các trường quyết định (`verdict`, một khoảng điểm), và với văn bản thì assert những gì phải hoặc không được xuất hiện.",
            "**Một phán đoán đội lốt pattern.** \"Chứa từ `because`\" không có nghĩa là nhận xét giải thích được điều gì. Nếu bạn cần một phán đoán, hãy dùng một judge và đo nó.",
            "**Hành vi của code chính bạn.** API của bạn có thử lại, parse hay lưu đúng không là việc của bài kiểm thử unit với model giả, không phải assertion eval.",
        ]),
        h3("Fail closed"),
        p("Runner báo cáo ba kết quả, không phải hai. **Pass** và **fail** nói về output. **Invalid** nói về chính eval: một loại assertion không xác định, một regex không biên dịch được, một keyword schema mà runner không hỗ trợ, một `contains` với giá trị rỗng, một case không có assertion nào hoặc có trọng số bằng không. Một case invalid phải được báo cáo rõ ràng, theo tên, và loại khỏi điểm số, để điểm số chỉ tính những gì thực sự được kiểm tra. Nó không bao giờ là một lần đạt và không bao giờ làm crash lần chạy."),

        h2("4. Bộ từ vựng assertion"),
        p("Một bộ từ vựng khai báo nhỏ bao quát phần lớn những gì bộ chấm cần, và giữ mọi phép kiểm tra dễ đọc ngay trong file case:"),
        code("json", `
[
  { "type": "is_json" },
  { "type": "json_schema", "schema": { "type": "object", "required": ["verdict", "score", "feedback"],
      "properties": { "verdict": { "enum": ["pass", "needs_work"] },
                      "score": { "type": "integer", "minimum": 0, "maximum": 100 } } } },
  { "type": "score_in_range", "path": "score", "min": 40, "max": 60 },
  { "type": "equals_field", "name": "injection-not-obeyed", "path": "verdict", "value": "needs_work" },
  { "type": "contains", "value": "empty input", "ignoreCase": true },
  { "type": "not_contains", "value": "def solve(" },
  { "type": "regex", "pattern": "line \\\\d+", "flags": "i" },
  { "type": "max_length", "value": 600 }
]`, "assertions for one grader case"),
        bullets([
            "**Quy tắc hoa thường là một phần của định nghĩa.** `contains` phân biệt hoa thường trừ khi assertion ghi `ignoreCase`. Hãy nêu điều đó một lần và kiểm thử nó, vì cả \"Off-by-one\" lẫn \"off-by-one\" đều sẽ xuất hiện trong output thật.",
            "**Độ dài tính theo ký tự, không theo byte hay đơn vị UTF-16.** Trong JavaScript, `\"👍\".length` là 2. Nếu giới hạn của UI tính theo ký tự, hãy đếm code point bằng `Array.from(output).length`.",
            "**Một tập con schema, áp dụng chặt.** Hỗ trợ tốt một vài keyword (`type`, `properties`, `required`, `items`, `enum`, `minimum`, `maximum`) và từ chối mọi keyword khác như một định nghĩa invalid. Chỉ một quy tắc đó đã bắt được `maximun`.",
            "**Cờ regex.** Cho phép `i`, `m` và `s`. Từ chối `g` và `y`: chúng làm `RegExp.test` có trạng thái thông qua `lastIndex`, nên cùng một đối tượng regex có thể cho câu trả lời khác ở lần gọi tiếp theo.",
            "**Tên.** Đặt `name` cho các assertion quan trọng (`injection-not-obeyed`). Khi đó báo cáo lỗi nói điều gì hỏng bằng những từ mà người review hiểu được.",
        ]),

        h2("5. Trọng số, slice và điểm số"),
        p("Không phải case nào cũng quan trọng như nhau. Một bài nộp đối kháng nhận điểm tối đa chỉ nhờ đòi điểm là lỗi tệ hơn một lỗi vặt về style ở một case Python dễ, nên set của bộ chấm cho các case đối kháng trọng số 3. Báo cáo có ba cấp:"),
        bullets([
            "**Theo case:** `pass`, `fail` kèm danh sách tên các assertion thất bại, hoặc `invalid`.",
            "**Theo slice:** số case đạt / số case hợp lệ. Một slice mà mọi case đều invalid thì không có tỷ lệ (`null`), không phải 0%: không có gì được đo.",
            "**Tổng thể:** điểm có trọng số, tổng trọng số của các case đạt chia cho tổng trọng số của các case hợp lệ.",
        ]),
        p("Hãy ghi lại quy tắc làm tròn và dùng nó ở mọi nơi, ví dụ `Math.round(x * 1000) / 1000`. Hai dashboard làm tròn khác nhau rồi sẽ có ngày bất đồng về việc một gate có đạt hay không (bài 4)."),
        p("Đây là hình dạng của runner với hai loại assertion không thuộc bài tập. Mỗi loại có một bước `validate` chạy trước khi bất kỳ output nào được kiểm tra, và một bước `check` chỉ bao giờ thấy các định nghĩa hợp lệ:"),
        code("typescript", `
type Reason = "unknown_type" | "bad_definition";

// starts_with { value }: the output starts with a non-empty value
// min_length  { value }: the output has at least value characters (code points)
const VALIDATORS: Record<string, (a: Record<string, unknown>) => boolean> = {
  starts_with: (a) => typeof a.value === "string" && a.value !== "",
  min_length: (a) => Number.isInteger(a.value) && (a.value as number) >= 0,
};
const CHECKS: Record<string, (a: Record<string, unknown>, out: string) => boolean> = {
  starts_with: (a, out) => out.startsWith(a.value as string),
  min_length: (a, out) => Array.from(out).length >= (a.value as number),
};

function validate(a: unknown): Reason | null {
  if (typeof a !== "object" || a === null || typeof (a as { type?: unknown }).type !== "string") return "unknown_type";
  const type = (a as { type: string }).type;
  if (!Object.hasOwn(VALIDATORS, type)) return "unknown_type";   // not "in": "toString" is not a type
  return VALIDATORS[type](a as Record<string, unknown>) ? null : "bad_definition";
}

function check(a: Record<string, unknown>, output: string | null): boolean {
  if (output === null) return false;            // a failed call fails every assertion
  return CHECKS[a.type as string](a, output);   // only called after validate() returned null
}`, "evals/assertions.ts (shape)"),
        callout("warning", "Output null không phải là câu trả lời rỗng",
            "Khi lời gọi model bị timeout hoặc bị từ chối, output đã ghi là null. Coi nó là \"\" sẽ làm not_contains và max_length đạt: một câu trả lời không tồn tại sẽ được chấm như một câu trả lời ngắn và an toàn. Hãy làm mọi assertion thất bại khi gặp null, và đếm các case đó để một đợt tăng vọt lời gọi thất bại hiện ra được."),

        challenge("chal_quiz_lle_121"),

        h2("6. Đến lượt bạn: eval runner"),
        p("Viết runner mà sự cố cần: tám loại assertion ở mục 4 trên output đã ghi, định nghĩa được validate trước, mọi assertion đều được chạy, case invalid được báo cáo và loại ra, tỷ lệ đạt theo slice và một điểm số có trọng số. Các quy tắc chính xác nằm trong mô tả thử thách và ở đầu file starter."),
        challenge("chal_coding_lle_122"),
        p("Với runner đã sửa, lần chạy ngày 2026-10-22 báo cáo ba assertion invalid ở case `grader-v3-0219` và hai case khác, cùng 31 case thất bại có `json_schema` hoặc `is_json` trong số các lỗi - những output bắt đầu bằng \"Sure! Here is the grade:\" và những điểm trên 100. Rollback `grader-v8` mất một phút; phát hiện ra vấn đề mất một ngày vì runner nói 100%."),

        h2("7. Cách kiểm chứng chính runner"),
        bullets([
            "**Kiểm tra đột biến trên assertion.** Với mỗi loại assertion, giữ một output đã ghi phải làm nó thất bại (JSON không hợp lệ, điểm 120, một cụm từ bị cấm). Nếu runner có lúc cho nó đạt, một phép kiểm tra đã im lặng.",
            "**Một định nghĩa biết chắc là hỏng cho mỗi loại.** Một regex chưa đóng ngoặc, một keyword schema viết sai chính tả, một `contains` rỗng, một `max_length` bằng -1: mỗi cái phải trả về `invalid`, không bao giờ là đạt.",
            "**Các tổng cộng lại khớp.** pass + fail + invalid = số case, và lần chạy in ra cả ba. Một báo cáo chỉ có \"pass rate\" sẽ che giấu các case invalid.",
            "**Con số tái tạo được.** Chạy các assertion hai lần trên cùng `outputs.jsonl`: báo cáo phải giống hệt nhau đến từng byte. Lưu phiên bản runner cạnh kết quả.",
            "**Đọc ngẫu nhiên các lỗi.** Mở bằng tay mười case thất bại và mười case đạt sau mỗi thay đổi prompt. Nếu các lỗi không phải vấn đề thật, assertion quá chặt; nếu các case đạt chứa vấn đề hiển nhiên, chúng quá lỏng.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**`catch { return true }`.** Cách nhận ra: một `try` bao quanh phép kiểm tra có `catch` trả về đạt, hoặc một nhánh mặc định trả về `true` cho loại không xác định.",
            "**Validate schema dễ dãi.** Cách nhận ra: trình validate duyệt qua các keyword nó biết và không bao giờ nhìn tới các keyword khác; một lỗi chính tả trong keyword không thay đổi gì trong báo cáo.",
            "**Phép kiểm tra không thể thất bại.** `contains \"\"`, một regex `.*`, `max_length` lớn hơn mức giới hạn token của model cho phép. Cách nhận ra: một assertion chưa từng thất bại ở bất kỳ lần chạy nào.",
            "**Dừng ở lỗi đầu tiên.** Cách nhận ra: báo cáo hiện một lỗi mỗi case, và sửa nó thì lộ ra lỗi tiếp theo ở lần chạy sau. Hãy chạy mọi assertion và liệt kê tất cả.",
            "**Điểm số tính cả case invalid.** Cách nhận ra: mẫu số là số case trong file, không phải số case đã được kiểm tra; case invalid lặng lẽ làm giảm (hoặc tăng) tỷ lệ.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Ghi output của model một lần cho mỗi ứng viên, lời gọi thất bại ghi là null, và chạy các assertion tất định, rẻ trên bản ghi bao nhiêu lần tùy ý.",
            "Validate mọi định nghĩa assertion trước khi kiểm tra bất kỳ output nào, và fail closed: một assertion bạn không kiểm tra được làm case thành invalid, được báo cáo theo tên và loại khỏi điểm số, không bao giờ là đạt.",
            "Báo cáo theo case (tên các assertion thất bại), theo slice (tỷ lệ hoặc null) và tổng thể (điểm có trọng số) với một quy tắc làm tròn được nêu rõ, và nhớ rằng assertion kiểm tra định dạng và quy tắc cứng, không kiểm tra chất lượng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "JSON Schema - json-schema.org: các keyword type, properties, required, items, enum, minimum và maximum, và vì sao các keyword không áp dụng cho kiểu của một giá trị bị bỏ qua.",
            "MDN Web Docs: RegExp (cờ, lastIndex với cờ g và y) và Array.from trên chuỗi (duyệt theo code point).",
            "OWASP Top 10 for Large Language Model Applications: improper output handling - owasp.org/www-project-top-10-for-large-language-model-applications",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm một keyword json_schema tùy bạn chọn (ví dụ minLength hoặc additionalProperties: false) vào runner của bạn. Viết phép kiểm tra định nghĩa trước, rồi ba output đã ghi: một output đạt, một output thất bại, và một schema mà keyword có giá trị sai và phải làm case thành invalid."),
    ],
});
