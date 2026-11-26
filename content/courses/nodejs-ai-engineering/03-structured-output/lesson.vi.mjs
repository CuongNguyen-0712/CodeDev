// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Structured output: JSON Schema & validate trước khi dùng",
    description:
        "Một câu trả lời gợi ý về tới dưới dạng JSON bọc trong văn xuôi thân thiện, với \"level\": \"2\" là một string, và trang bài học crash. Bạn sẽ học cách coi output của model là input không đáng tin: mô tả nó bằng một JSON Schema, yêu cầu provider trả structured output ở nơi nó giúp ích, và vẫn validate mọi câu trả lời trên server, với đường dẫn lỗi chính xác, trước khi bất cứ thứ gì được lưu hoặc gửi tới trang. Bài học gồm cả cách xử lý code fence, văn xuôi, key thừa và kiểu sai.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Hôm thứ Năm, công cụ theo dõi lỗi của https://app.codedev.test báo 312 lần crash của trang bài học trong một giờ, tất cả trong component HintCard, với thông báo unexpected hint level: \"2\". API trả về 200 cho từng request gợi ý trong số đó. Mẫu debug của gateway cho thấy model mở đầu các câu trả lời bằng \"Chắc chắn rồi! Đây là một gợi ý cho bạn:\", bọc JSON trong một code fence, và viết level dưới dạng string. Hint service đã tách JSON ra bằng một regular expression rồi ép kiểu nó thành HintAnswer.",
    },

    content: [
        h2("1. Sự cố: một response 200 làm crash trang"),
        p("Prompt yêu cầu model trả lời bằng JSON, và suốt nhiều tuần nó đã làm vậy. Hint service tin vào điều đó:"),
        code("typescript", `
// src/hints/hint.service.ts - the version that shipped
type HintAnswer = { hint: string; level: 1 | 2 | 3; references: string[]; revealsSolution: boolean };

const result = await this.llm.complete({ feature: "hint", promptRef: rendered.ref, /* ... */ });
const json = result.text.match(/\\{[\\s\\S]*\\}/)![0];     // "the model sometimes adds text around the JSON"
return JSON.parse(json) as HintAnswer;                      // sent to the lesson page as is`, "hint.service.ts"),
        p("Hôm thứ Năm, một lần cập nhật model ở phía provider đã đổi phong cách của các câu trả lời. Đây là một trong số đó, đúng như gateway đã ghi lại:"),
        code("text", `
Sure! Here is a hint for you:
\`\`\`json
{
  "hint": "Check where your loop starts: which index does the first element of an array have?",
  "level": "2",
  "references": "Arrays, lesson 3",
  "revealsSolution": false
}
\`\`\`
Good luck!`, "result.text"),
        p("Regular expression tìm thấy các dấu ngoặc nhọn, `JSON.parse` thành công, và phép ép kiểu bảo compiler rằng mọi thứ đều ổn. Sau đó trang nhận được `level: \"2\"` và `references: \"Arrays, lesson 3\"`:"),
        code("tsx", `
function LevelBadge({ level }: { level: 1 | 2 | 3 }) {
    switch (level) {
        case 1: return <span className="badge">Nudge</span>;
        case 2: return <span className="badge">Hint</span>;
        case 3: return <span className="badge">Walkthrough</span>;
        default: return assertNever(level);    // throws: unexpected hint level: "2"
    }
}
// ...and two lines later: hint.references.map(...) - a string has no .map`, "HintCard.tsx"),
        p("Mọi request đều trả về 200, nên các dashboard của API vẫn xanh. Lỗi chỉ tồn tại trong trình duyệt, cách dòng code gây ra nó ba tầng."),

        h2("2. Đọc bằng chứng"),
        p("Hãy xếp cạnh nhau những gì mỗi tầng đã tin. Provider trả về một completion bình thường: `stopReason: \"end\"`, vài trăm token. Gateway log `outcome: \"ok\"`. Service trả về 200. Trang crash. Không ai trong chuỗi này **kiểm tra** câu trả lời; mỗi tầng cho rằng tầng trước nó đã làm rồi."),
        p("Tái hiện phép ép kiểu trong Node REPL với đoạn text đã ghi lại, và nhìn xem kiểu đã hứa gì:"),
        code("typescript", `
const answer = JSON.parse(recorded.match(/\\{[\\s\\S]*\\}/)![0]) as HintAnswer;
typeof answer.level        // "string"  - the type says 1 | 2 | 3
answer.level === 2         // false
answer.level + 1           // "21"
Array.isArray(answer.references)   // false`, "node REPL"),
        p("Regular expression là một bug thứ hai, kín tiếng hơn. Nó lấy mọi thứ từ dấu `{` đầu tiên tới dấu `}` cuối cùng. Một câu thân thiện kiểu \"Hãy nhớ rằng {} tạo ra một object rỗng\" đứng trước JSON, hoặc một gợi ý tự nó chứa một ví dụ code có dấu ngoặc nhọn đứng sau JSON, sẽ làm lệch các vị trí đó và tạo ra hoặc JSON không hợp lệ hoặc, tệ hơn, JSON hợp lệ nhưng không phải câu trả lời."),

        h2("3. Ý tưởng cốt lõi: output của model là input không đáng tin"),
        p("Bạn đã biết quy tắc này từ các API: body của request được kiểm tra trước khi service dùng nó (trong NestJS là một DTO với `ValidationPipe`). Câu trả lời của model đáng được đối xử như vậy, vì cùng một lý do: nó đến từ bên ngoài code của bạn và có thể có bất kỳ hình dạng nào. OWASP xếp việc dùng output của model mà không kiểm tra vào nhóm rủi ro chính của ứng dụng LLM (improper output handling)."),
        h3("Viết contract ra thành một JSON Schema"),
        p("Hình dạng mà tính năng gợi ý cần, dưới dạng JSON Schema. Nó ngắn, review được, và cùng tài liệu đó có thể được gửi cho provider và giữ cạnh phiên bản prompt yêu cầu nó:"),
        code("json", `
{
  "type": "object",
  "additionalProperties": false,
  "required": ["hint", "level", "references", "revealsSolution"],
  "properties": {
    "hint": { "type": "string", "minLength": 1, "maxLength": 400 },
    "level": { "enum": [1, 2, 3] },
    "references": { "type": "array", "items": { "type": "string" }, "maxItems": 3 },
    "revealsSolution": { "type": "boolean" }
  }
}`, "hint-answer.schema.json"),
        bullets([
            "**`additionalProperties: false`** từ chối các key bạn không yêu cầu. Cái ngày model thêm `\"solution\": \"...\"` cho hữu ích, câu trả lời bị từ chối thay vì được chuyển tiếp tới trang.",
            "**`enum: [1, 2, 3]`** chỉ chấp nhận các số. String `\"2\"` là một giá trị JSON khác và sẽ thất bại, đó chính xác là sự cố.",
            "**`maxLength` và `maxItems`** là các giới hạn của sản phẩm: thẻ gợi ý có chỗ cho 400 ký tự và ba đường link.",
            "**Schema thuộc về phiên bản prompt.** Đổi schema là đổi thứ prompt yêu cầu, nên đó là một phiên bản prompt mới (bài 1.2).",
        ]),
        h3("Structured output giúp ích, validate mới quyết định"),
        p("Nhiều provider có thể ràng buộc model sinh ra JSON tuân theo một schema bạn gửi kèm request (thường gọi là structured output hoặc JSON mode). Hãy dùng nó khi provider và model của bạn hỗ trợ: câu trả lời không hợp lệ sẽ hiếm đi nhiều. Nhưng hãy giữ trình validate phía server, vì:"),
        bullets([
            "**Câu trả lời có thể bị cắt cụt.** Một câu trả lời chạm giới hạn output token sẽ dừng giữa một string, bất kể schema nói gì (`stopReason: \"max_tokens\"`).",
            "**Mức hỗ trợ khác nhau.** Những keyword nào của schema được cưỡng chế (`maxLength`? `maxItems`?) khác nhau giữa các provider và model, và một model fallback (bài 2.2) có thể hoàn toàn không hỗ trợ tính năng này. Hãy kiểm tra tài liệu hiện hành của provider; đừng giả định.",
            "**Lời từ chối và lỗi có hình dạng khác.** Một model từ chối trả lời có thể trả về text hoặc một field từ chối thay cho object của bạn.",
            "**Giới hạn của bạn là của bạn.** Một string là JSON hợp lệ vẫn có thể dài 4.000 ký tự hoặc rỗng.",
        ]),
        h3("Chặt, không dễ dãi"),
        p("Rất dễ bị cám dỗ làm cho parser dễ tính: moi JSON ra khỏi văn xuôi, biến `\"2\"` thành `2`, bỏ các key không biết. Mỗi việc đó che giấu chuyện contract đã bị phá, và biến thể tiếp theo sẽ không phải thứ bạn lường trước. Các quy tắc của bài học này:"),
        bullets([
            "**Bỏ một fence, chỉ khi nó bao quanh cả câu trả lời.** Một dòng đầu gồm ba dấu backtick (có thể theo sau bởi `json`) và một dòng cuối gồm ba dấu backtick bao quanh toàn bộ output là một thói quen định dạng và bỏ đi là an toàn. Văn xuôi trước hoặc sau fence nghĩa là model đã bỏ qua chỉ dẫn: từ chối.",
            "**Đừng tìm JSON bên trong văn xuôi.** Khối nào là câu trả lời khi chính gợi ý chứa một ví dụ code trong fence? Bạn không thể biết, nên đừng đoán.",
            "**Thu thập mọi lỗi, kèm đường dẫn của nó.** `$.level: expected 1, 2 or 3` và `$.references: expected an array` trong một dòng log cho bạn biết hành vi của model đã thay đổi gì; một `invalid output` đơn lẻ thì không.",
            "**Sửa là một quyết định riêng, có đếm.** Thử lại kèm các thông báo lỗi, hoặc một bước chỉnh sửa có chủ đích, là nội dung bài 2.1. Nó diễn ra sau khi validate, có giới hạn, và hiện lên trong metric.",
        ]),
        h3("Khi nào không nên"),
        bullets([
            "**Text tự do không cần JSON.** Nếu tính năng hiển thị một đoạn văn cho người dùng và không gì khác đọc nó, hãy yêu cầu text rồi cưỡng chế giới hạn độ dài và cách render an toàn (dưới dạng text, không bao giờ dưới dạng HTML). JSON dành cho những câu trả lời mà code của bạn hành động dựa trên đó.",
            "**Dùng trình validate mà dự án của bạn đã có.** Trong một code base thật, hãy sinh phép kiểm tra từ schema bằng một thư viện như Ajv, hoặc mô tả nó một lần bằng zod hay class-validator. Cấu hình nó ở chế độ chặt: không chuyển kiểu ngầm và không có key không biết (với class-validator là `whitelist` cộng `forbidNonWhitelisted`, và kiểm tra rằng chuyển đổi ngầm đã tắt). Bài tập bên dưới được viết tay vì runner không có thư viện, và vì tự viết một lần cho thấy thư viện làm gì cho bạn.",
        ]),

        challenge("chal_quiz_nae_131"),

        h2("4. Ví dụ chi tiết: một trình validate cho nhận xét review"),
        p("Gateway còn phục vụ một tính năng `review` đưa nhận xét về bài nộp của người học: `{ line, severity, message }`. Một trình validate viết tay cho hình dạng đó cho thấy pattern: parse thành `unknown`, kiểm tra gốc, báo các key không biết, rồi kiểm tra từng field, thu thập lỗi kèm đường dẫn:"),
        code("typescript", `
type ReviewComment = { line: number; severity: "info" | "warning"; message: string };
type Parsed<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);

function parseReviewComment(text: string): Parsed<ReviewComment> {
    let data: unknown;
    try { data = JSON.parse(text); } catch { return { ok: false, errors: ["$: not valid JSON"] }; }
    if (!isRecord(data)) return { ok: false, errors: ["$: expected an object"] };

    const errors: string[] = [];
    for (const key of Object.keys(data)) {
        if (!["line", "severity", "message"].includes(key)) errors.push(\`$.\${key}: unexpected key\`);
    }
    const { line, severity, message } = data;
    if (typeof line !== "number" || !Number.isInteger(line) || line < 1) errors.push("$.line: expected an integer >= 1");
    if (severity !== "info" && severity !== "warning") errors.push("$.severity: expected info or warning");
    if (typeof message !== "string" || message.length > 200) errors.push("$.message: expected a string of at most 200 characters");

    if (errors.length > 0 || typeof line !== "number" || typeof message !== "string"
        || (severity !== "info" && severity !== "warning")) return { ok: false, errors };
    return { ok: true, value: { line, severity, message } };      // a new object: nothing else gets through
}`, "src/review/parse-review-comment.ts"),
        p("Có hai chi tiết quan trọng hơn vẻ ngoài của chúng. Giá trị được kiểm tra dưới kiểu `unknown`, nên compiler từ chối mọi cách dùng cho tới khi một phép kiểm tra đã thu hẹp nó; các phép kiểm tra lặp lại trong `if` cuối cùng chỉ có mặt để thu hẹp kiểu cho compiler, không phải vì logic cần chúng. Và kết quả là một object **mới** dựng từ các field đã kiểm tra, nên không thứ gì model thêm vào có thể đi xa hơn."),
        p("Trong hint service, trình validate nằm giữa gateway và mọi thứ còn lại. Một lần thất bại không phải là một exception làm crash request; nó là một kết quả có kiểu, được log và được đếm:"),
        code("typescript", `
// src/hints/hint.service.ts
const result = await this.llm.complete({ feature: "hint", promptRef: rendered.ref, /* ... */ });
const parsed = parseHintAnswer(result.text);
if (!parsed.ok) {
    // paths only: the learner's code and the model's text stay out of the normal log
    this.logger.warn({ event: "llm.output_invalid", promptRef: rendered.ref, stopReason: result.stopReason, errors: parsed.errors });
    this.metrics.increment("hint_output_invalid_total", { promptRef: rendered.ref });
    return { ok: false, error: "hint_unavailable" };     // lesson 2.1: retry once with the errors
}
if (parsed.value.revealsSolution) return { ok: false, error: "hint_unavailable" };   // policy, lesson 4.1
return { ok: true, hint: parsed.value };`, "hint.service.ts"),
        p("Hãy để ý cách chia trách nhiệm: trình validate chỉ trả lời \"đây có phải hình dạng chúng ta đã thống nhất không?\". `revealsSolution: true` là một câu trả lời hợp lệ, và sản phẩm làm gì với nó là quyết định của service."),

        h2("5. Đến lượt bạn: validate câu trả lời gợi ý"),
        p("Viết `parseHintAnswer(text)` cho schema gợi ý: bỏ một fence bao quanh cả câu trả lời, từ chối văn xuôi, từ chối key thừa và kiểu sai, và trả về hoặc câu trả lời có kiểu hoặc mọi lỗi kèm đường dẫn của nó. Các bài kiểm thử phát lại những output đã ghi sẵn: câu trả lời trong sự cố, fence có ký tự xuống dòng CRLF, một gợi ý chứa ví dụ code của riêng nó, một câu trả lời bị cắt cụt và một lô 150 bản ghi."),
        challenge("chal_coding_nae_132"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Fixture đã ghi sẵn làm bài kiểm thử.** Mọi câu trả lời hỏng bạn gặp trên production (đã che dữ liệu) trở thành một fixture kèm các lỗi kỳ vọng. Đoạn text trong sự cố là cái đầu tiên. Các bài kiểm thử này chạy trong vài mili giây mà không cần model.",
            "**Trang không bao giờ thấy một giá trị chưa kiểm tra.** Trong DevTools, tab **Network**, response của `POST /challenges/:id/hints` hoặc là bốn field đã kiểm tra hoặc là `{ \"error\": \"hint_unavailable\" }`, không có gì ở giữa. Một contract test trên API khẳng định điều tương tự.",
            "**Một metric cho mỗi phiên bản prompt.** `hint_output_invalid_total` theo `promptRef`, cạnh số lời gọi. Một cú nhảy sau một lần cập nhật model của provider hoặc một thay đổi prompt hiện lên trong vài phút, trong khi trang vẫn chạy.",
            "**Đường dẫn lỗi trong log.** Nhóm các dòng `llm.output_invalid` theo chuỗi lỗi của chúng: \"$.level: expected 1, 2 or 3\" xuất hiện 300 lần trong một giờ cho bạn biết chính xác chỉ dẫn nào model đã thôi làm theo.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**`JSON.parse(text) as HintAnswer`.** Phép ép kiểu không kiểm tra gì cả. Cách nhận ra: tìm `as` cạnh `JSON.parse`, và mọi giá trị từ gateway được trả về mà không đi qua một parser.",
            "**Tách `{...}` bằng một regular expression.** Nó chạy được cho tới khi văn xuôi hoặc một ví dụ code chứa một dấu ngoặc nhọn. Cách nhận ra: tìm `match(/\\{` gần output của model.",
            "**Chuyển kiểu ngầm lặng lẽ.** `Number(level)` hoặc một thư viện validate có chuyển đổi ngầm biến `\"2\"` thành `2` và che giấu chuyện model đã thay đổi. Cách nhận ra: metric output không hợp lệ vẫn ở mức không sau một lần cập nhật model mà bạn biết đã làm đổi output.",
            "**Chỉ kiểm tra rằng key tồn tại.** `\"level\" in answer` cho qua `\"2\"`, `null` và `[]`. Cách nhận ra trong kiểm thử: một fixture có đúng key nhưng sai kiểu phải thất bại.",
            "**Bỏ qua validate vì structured output đang bật.** Các câu trả lời bị cắt cụt và bị từ chối vẫn tới. Cách nhận ra: tìm `stopReason: \"max_tokens\"` trong log của một tính năng không có trình validate.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Output của model là input không đáng tin: mô tả hình dạng bằng một JSON Schema (không key thừa, kiểu chính xác, giới hạn của sản phẩm) và validate mọi câu trả lời trên server trước khi nó được lưu hoặc gửi tới trang.",
            "Structured output của provider khiến câu trả lời hợp lệ dễ có hơn, nhưng việc bị cắt cụt, lời từ chối, model fallback và mức hỗ trợ keyword khác nhau nghĩa là trình validate phía server vẫn là bên quyết định.",
            "Hãy chặt chẽ: chỉ bỏ một fence bao quanh cả câu trả lời, không bao giờ moi JSON ra khỏi văn xuôi, không bao giờ lặng lẽ chuyển kiểu ngầm, và báo mọi lỗi kèm đường dẫn của nó để log và metric cho thấy điều gì đã thay đổi.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Understanding JSON Schema - json-schema.org/understanding-json-schema (object properties, additionalProperties, enum, string length, array items)",
            "OWASP Top 10 for Large Language Model Applications - owasp.org/www-project-top-10-for-large-language-model-applications/ (improper output handling)",
            "Tài liệu của provider bạn dùng về structured output hoặc JSON mode: model nào hỗ trợ và keyword nào của schema được cưỡng chế (kiểm tra phiên bản hiện hành)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết schema gợi ý thành một schema zod hoặc một JSON Schema được Ajv biên dịch trong một dự án của riêng bạn, cấu hình nó ở chế độ chặt (không chuyển kiểu ngầm, không key không biết) và chạy nó trên cùng các output đã ghi sẵn như bài tập. So sánh thông báo lỗi của nó với của bạn, và kiểm tra xem tính năng structured output của provider có cưỡng chế maxLength và maxItems cho model bạn dùng không."),
    ],
});
