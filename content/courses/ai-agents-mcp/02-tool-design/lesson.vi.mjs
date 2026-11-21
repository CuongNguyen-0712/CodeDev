// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Thiết kế tool hẹp với mô tả & schema rõ ràng",
    description:
        "Tool getEnrollment của agent hỗ trợ có mô tả \"Gets enrollment.\" và một tham số tên là id. Model truyền email của người học làm course id, API trả về 404, handler biến nó thành null, và agent nói với một người học đã trả tiền rằng anh ấy chưa đăng ký học khóa nào. Bạn sẽ học cách thiết kế tool như hai thứ cùng lúc - một prompt mà model đọc và một hợp đồng mà code của bạn thực thi: tool hẹp, theo đúng nhiệm vụ, tên và mô tả không để chỗ cho đoán mò, schema với kiểu chặt nhất, lỗi nói chính xác cho model biết cần sửa gì, và một registry từ chối các tool mơ hồ trước khi agent khởi động.",

    scenario: {
        role: "Kỹ sư backend, agent hỗ trợ của CodeDev",
        problem:
            "Ticket #9034 từ Minh Tran: \"Hôm qua tôi đã trả tiền khóa React Hooks nhưng bài 4 vẫn bị khóa.\" Agent hỗ trợ trả lời: \"Tôi đã kiểm tra tài khoản của bạn và bạn chưa đăng ký học khóa học nào. Bạn có thể mua React Hooks tại app.codedev.test/courses/react-hooks.\" Minh đã trả 299.000 VND hôm trước và đã đăng ký học. Trace cho thấy một lời gọi tool, getEnrollment {\"id\":\"minh.tran@example.com\"}, trả về null. Log của API nội bộ trong cùng giây đó cho thấy GET /internal/enrollments?courseId=minh.tran%40example.com&learnerId=u_4410 -> 404 course_not_found.",
    },

    content: [
        h2("1. Sự cố: một tool mà model phải đoán"),
        p("Agent hỗ trợ từ bài 1.1 giữ vài tool chỉ đọc cho bước điều tra của nó. Một trong số đó được thêm vội vàng, theo kiểu một helper nội bộ viết nhanh:"),
        code("typescript", `
// support/tools.ts - the version that shipped
export const getEnrollment = {
    name: "getEnrollment",
    description: "Gets enrollment.",
    parameters: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
    },
    async run(args: { id: string }, ticket: Ticket) {
        const res = await internalApi.get(\`/internal/enrollments?courseId=\${encodeURIComponent(args.id)}&learnerId=\${ticket.learnerId}\`);
        return res.ok ? res.json() : null;            // "nothing found"
    },
};`, "support/tools.ts"),
        p("Hãy đọc nó như model đọc. Nó thấy một cái tên, dòng chữ \"Gets enrollment.\" và một tham số tên `id` có kiểu `string`. Id của cái gì? Ticket trước mặt nó chứa một định danh hiển nhiên: địa chỉ email của người học. Vậy là model truyền cái đó."),
        p("Rồi ba thứ hỏng liên tiếp. Schema chấp nhận mọi chuỗi, nên không gì từ chối cái email. API trả về `404 course_not_found`, và handler gộp nó thành `null`. Và model, khi đọc được `null` sau khi hỏi về một lượt đăng ký, kết luận người học không có lượt đăng ký nào, rồi nói điều đó một cách tự tin."),

        h2("2. Đọc bằng chứng"),
        p("Trace của agent cho ticket này, tiếp theo là access log của API nội bộ trong cùng giây đó:"),
        code("text", `
ticket #9034  learner u_4410 (from the ticket, not from the model)
turn 1  model -> getEnrollment {"id":"minh.tran@example.com"}
        tool  -> null
turn 2  model -> final: "I checked your account and you are not enrolled in any course yet. You can buy ..."

internal-api  10:42:17.205  GET /internal/enrollments?courseId=minh.tran%40example.com&learnerId=u_4410  404  {"error":"course_not_found"}  6ms`, "trace + access log"),
        p("Bằng chứng tách ra ba lỗi thiết kế, mỗi lỗi sửa được riêng:"),
        numbered([
            "**Định nghĩa không nói phải truyền gì.** Không có mô tả cho `id`, một cái tên không nói đó là khóa học, không gì về định dạng. Model lấp chỗ trống bằng chuỗi có khả năng nhất trong ngữ cảnh của nó.",
            "**Schema chấp nhận những giá trị không bao giờ đúng.** Một course slug không bao giờ chứa `@`. Ràng buộc đó có trong đầu mọi người nhưng không có trong schema.",
            "**Lỗi bị ngụy trang thành câu trả lời.** \"Đầu vào của bạn không phải là một khóa học\" và \"người học này không có lượt đăng ký nào\" đều thành `null`. Model không thể phục hồi từ một lỗi mà nó không nhìn thấy.",
        ]),
        p("Bạn có thể tái hiện toàn bộ sự cố mà không cần model thật nào: một model giả chạy theo kịch bản (bài 1.3) đề xuất `getEnrollment {\"id\":\"minh.tran@example.com\"}` sẽ chạy qua cùng handler và nhận cùng `null`. Kịch bản đó trở thành regression test."),

        h2("3. Ý tưởng cốt lõi: một định nghĩa, hai người đọc"),
        p("Một định nghĩa tool được đọc hai lần. **Model** đọc nó ở mọi request, như một phần của prompt, để quyết định gọi tool nào và truyền gì. **Code của bạn** đọc nó ở mọi lời gọi được đề xuất, như một hợp đồng, để quyết định lời gọi đó có được chạy không. Một định nghĩa tốt phục vụ cả hai: mọi thứ model cần để chọn đúng, và mọi ràng buộc mà validator của bạn cần để từ chối một cách chính xác."),
        h3("Tool hẹp, theo đúng nhiệm vụ"),
        p("Một tool hẹp làm một việc cho các nhiệm vụ thật của agent, chỉ với những tham số việc đó cần. Có hai thiết kế trông hợp lý nhưng không phải vậy:"),
        bullets([
            "**Sao chép REST API.** Ba mươi endpoint thành ba mươi tool: `get_user`, `get_course`, `get_enrollment`, `list_enrollments`... Model phải nối ba tool để trả lời \"người học này có đăng ký học React Hooks không?\", và mỗi bước thêm là một cơ hội truyền sai id cho sai tool.",
            "**Một lối thoát chung chung.** `run_sql(query)` hay `http_request(method, path, body)` làm được mọi thứ, nghĩa là validator của bạn không kiểm tra được gì và model phải tự làm đúng phần khó (bảng nào, id nào, bộ lọc nào). OWASP xếp điều này vào LLM06 Excessive Agency: nhiều chức năng hơn mức nhiệm vụ cần.",
        ]),
        p("Lựa chọn theo đúng nhiệm vụ là `get_learner_enrollment(course_slug)`: người học đã được biết từ ticket (quy tắc danh tính từ khóa Node.js AI vẫn áp dụng: không bao giờ là một tham số), nên thứ duy nhất model chọn là khóa học, và tên tool nói rõ điều đó."),
        h3("Tên và mô tả"),
        bullets([
            "**Tên: `verb_noun`, snake_case, phân biệt rõ.** `search_courses`, `get_learner_enrollment`, `list_submissions`. Không bao giờ có hai tool mà tên chỉ khác nhau bằng từ đồng nghĩa (`get_enrollment` và `fetch_enrollment_data`): model sẽ chọn giữa chúng một cách ngẫu nhiên. Các nhà cung cấp giới hạn tên tool (thường là chữ cái, chữ số, dấu gạch dưới và gạch ngang, tối đa khoảng 64 ký tự; hãy xem tài liệu của nhà cung cấp bạn dùng), nên một quy tắc nội bộ chặt hơn tất cả giúp bạn dễ chuyển đổi.",
            "**Mô tả: làm gì, khi nào, trả về gì, định dạng.** Tool làm gì, khi nào dùng nó và khi nào dùng tool khác, nó trả về gì (kể cả dạng \"không tìm thấy\"), và với mỗi tham số là định dạng kèm một ví dụ. Hãy viết cho một đồng nghiệp mới chưa từng thấy codebase của bạn, vì model chính là như vậy.",
            "**Đủ ngắn để gửi mọi lần.** Mỗi mô tả là một phần token đầu vào của mọi request. Nói bốn điều trên rồi dừng; một registry có thể áp một khoảng độ dài như một lint, dù không lint nào cho bạn biết một mô tả có rõ ràng hay không.",
        ]),
        h3("Schema: kiểu chặt nhất mà vẫn đúng"),
        p("Mỗi ràng buộc làm hai việc: model đọc nó, validator thực thi nó. Ưu tiên `enum` hơn một chuỗi tự do khi đã biết các giá trị, `integer` với `minimum` và `maximum` hơn một số không giới hạn, và chuỗi với `maxLength` cùng một `pattern` khi định dạng cố định. Một course slug là `^[a-z0-9]+(-[a-z0-9]+)*$`; một email sẽ không bao giờ khớp với nó."),
        h3("Lỗi mà model hành động được"),
        p("Một lời gọi tool có thể kết thúc theo ba cách khác nhau, và model phải phân biệt được chúng:"),
        bullets([
            "**Đầu vào sai**: một lỗi nêu tên mọi tham số vi phạm và định dạng mong đợi, tất cả cùng lúc, để model sửa hết trong lượt kế tiếp. \"`course_slug` does not match pattern ...\" hành động được; \"invalid request\" thì không.",
            "**Không tìm thấy**: một kết quả bình thường, chẳng hạn `{ \"found\": false, \"reason\": \"not_enrolled\" }`. Đó là một câu trả lời, không phải lỗi.",
            "**Tool bị hỏng**: một lỗi nói rõ điều đó (\"orders API timed out\"), để model thử cách khác hoặc chuyển cho con người. Bài 1.3 biến ba trường hợp này thành các mục có cấu trúc trong transcript.",
        ]),
        h3("Khi nào không thêm tool"),
        p("Đừng thêm tool cho một giá trị code của bạn đã biết: người học, ticket, trang khóa học hiện tại. Hãy nạp nó và đặt vào prompt. Và đừng để danh sách phình ra không giới hạn: các tool chồng chéo làm giảm khả năng model chọn đúng, và mỗi định nghĩa tốn token ở mọi lời gọi. Workflow từ bài 1.1 giúp ở đây: mỗi nhánh có bộ tool nhỏ riêng thay vì một agent có tất cả."),

        challenge("chal_quiz_aam_121"),

        h2("4. Ví dụ minh họa: các tool đã sửa và một registry"),
        p("Bản viết lại tách tool mơ hồ thành hai tool theo đúng nhiệm vụ. Hãy để ý mỗi mô tả nói gì về tool kia: model học đường đi \"title -> slug -> enrollment\" từ chính các định nghĩa."),
        code("json", `
[
  {
    "name": "search_courses",
    "description": "Search the CodeDev catalog by words from a course title. Returns up to 5 courses with slug, title and level. Use it when the learner names a course but you do not know its slug.",
    "parameters": {
      "type": "object",
      "properties": {
        "query": { "type": "string", "description": "Words from the course title, e.g. React Hooks", "minLength": 2, "maxLength": 100 },
        "level": { "type": "string", "description": "Only courses of this level", "enum": ["beginner", "intermediate", "advanced", "expert"] }
      },
      "required": ["query"]
    }
  },
  {
    "name": "get_learner_enrollment",
    "description": "Read the enrollment of the learner who opened the current ticket in one course (the learner comes from the ticket, never from you). Returns status, progress and purchase date, or found: false.",
    "parameters": {
      "type": "object",
      "properties": {
        "course_slug": {
          "type": "string",
          "description": "Course slug as in the course URL, e.g. react-hooks for https://app.codedev.test/courses/react-hooks. Not an email, not a title: call search_courses first if you only have the title.",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$",
          "maxLength": 80
        }
      },
      "required": ["course_slug"]
    }
  }
]`, "support/tools.json"),
        p("Handler giữ ba kết quả tách biệt thay vì trả về `null` cho tất cả:"),
        code("typescript", `
type ToolResult = { ok: true; value: unknown } | { ok: false; error: string };

async function getLearnerEnrollment(args: { course_slug: string }, ticket: Ticket): Promise<ToolResult> {
    const res = await internalApi.get(
        \`/internal/enrollments?courseSlug=\${encodeURIComponent(args.course_slug)}&learnerId=\${ticket.learnerId}\`);
    if (res.status === 200) return { ok: true, value: { found: true, ...(await res.json()) } };
    const body = await res.json().catch(() => ({}));
    if (res.status === 404 && body.error === "not_enrolled") return { ok: true, value: { found: false, reason: "not_enrolled" } };
    if (res.status === 404 && body.error === "course_not_found") {
        return { ok: false, error: \`course "\${args.course_slug}" does not exist; call search_courses to find the slug\` };
    }
    return { ok: false, error: \`enrollments API answered \${res.status}; try again later or escalate\` };
}`, "support/getLearnerEnrollment.ts"),
        h3("Registry: từ chối tool mơ hồ trước khi agent khởi động"),
        p("Mọi tool đi qua một registry. Nó kiểm tra mỗi định nghĩa một lần, lúc khởi động, và trả về **mọi** vấn đề nó tìm thấy, để lập trình viên sửa một file tool trong một lượt thay vì mỗi lần khởi động lại một lỗi:"),
        code("typescript", `
function registerTool(registry: Map<string, ToolSpec>, spec: ToolSpec): string[] {
    const errors: string[] = [];
    if (spec.name.length > 64 || !/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(spec.name)) {
        errors.push(\`name must be snake_case, 1-64 characters (got \${JSON.stringify(spec.name)})\`);
    } else if (registry.has(spec.name)) {
        errors.push(\`name "\${spec.name}" is already registered\`);
    }
    // ... description length, parameter descriptions, types, ranges, patterns, required entries
    if (errors.length === 0) registry.set(spec.name, spec);   // only a clean spec is registered
    return errors;
}

// at startup: refuse to start an agent with a vague tool
const problems = allToolSpecs.flatMap((spec) => registerTool(registry, spec).map((e) => \`\${spec.name}: \${e}\`));
if (problems.length > 0) throw new Error(\`tool registry:\\n\${problems.join("\\n")}\`);`, "support/registry.ts"),
        p("`getEnrollment` bản đã đưa lên không qua ba bước kiểm tra cùng lúc: tên của nó là camelCase, mô tả ngắn hơn độ dài tối thiểu, và `id` không có mô tả. Cùng registry đó tạo ra danh sách model nhận được (mỗi định nghĩa được chuẩn hóa: văn bản đã trim, thứ tự key cố định, `additionalProperties: false`) và validate mọi lời gọi được đề xuất theo danh sách này. Với lời gọi trong sự cố, nó trả lời:"),
        code("text", `
call get_learner_enrollment {"course_slug":"minh.tran@example.com"}
-> rejected: "course_slug" does not match pattern ^[a-z0-9]+(-[a-z0-9]+)*$`, "registry output"),
        p("Thông báo đó được gửi lại cho model thay vì `null`. Chạy lại với một model giả theo kịch bản, lượt tiếp theo là `search_courses {\"query\":\"React Hooks\"}`, rồi `get_learner_enrollment {\"course_slug\":\"react-hooks\"}`, rồi một câu trả lời đúng: đã đăng ký học từ hôm qua, bài 4 bị khóa vì bài trắc nghiệm của bài 3 chưa đạt."),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Lint registry trong CI.** Một unit test đăng ký mọi file tool và fail ở danh sách lỗi đầu tiên không rỗng. Một tool mơ hồ không bao giờ tới production, và lỗi nói cho tác giả biết cần sửa gì.",
            "**Snapshot danh sách.** Lưu JSON mà model nhận được trong một snapshot test. Khi ai đó sửa một mô tả, diff khi review cho thấy chính xác model sẽ đọc gì khác đi.",
            "**Chạy lại sự cố.** Model giả theo kịch bản lại đề xuất cái email; test khẳng định handler không bao giờ chạy và transcript chứa lỗi pattern. Điều đó ghim chặt cả schema lẫn đường xử lý lỗi.",
            "**Theo dõi số lần từ chối theo từng tool.** Log mọi lần từ chối khi validate cùng tên tool và các thông báo. Số lần từ chối của một tool tăng vọt ngay sau một lần sửa mô tả là một regression bạn thấy được ngay trong ngày.",
            "**Eval chọn tool (offline).** Vài chục ticket đã ghi lại cùng tool và tham số mà một người sẽ chọn, chạy với model thật khi định nghĩa thay đổi. Đo tỷ lệ lời gọi đầu tiên đúng cho từng tool.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Ràng buộc chỉ nằm trong văn xuôi.** \"Phải là course slug\" trong mô tả nhưng schema chỉ có `type: \"string\"`: model có thể làm theo, validator thì không thể. Cách nhận ra: tìm \"must\", \"only\" và \"format\" trong các mô tả và kiểm tra schema có nói cùng điều đó không.",
            "**Lỗi bị gộp thành kết quả rỗng.** `return res.ok ? data : null` giấu đầu vào sai và sự cố ngừng dịch vụ sau một \"không tìm thấy\" giả. Cách nhận ra: handler trả về `null`, `[]` hoặc `{}` từ một `catch` hoặc một nhánh không phải 2xx.",
            "**Dừng ở vi phạm đầu tiên.** Model sửa một vấn đề mỗi lượt và mỗi lượt gửi lại toàn bộ transcript. Cách nhận ra: validator `return` bên trong vòng lặp qua các tham số.",
            "**Tool chồng chéo.** Hai tool trả lời được cùng một câu hỏi với tên khác nhau. Cách nhận ra: với mỗi cặp tool, hỏi \"với ticket nào thì model sẽ chọn cái này thay vì cái kia?\" Nếu bạn không trả lời được, hãy gộp chúng.",
            "**Sao chép spec vào danh sách.** Gửi nguyên file tool cho model làm lộ các trường nội bộ cùng khoảng trắng hay thứ tự key mà tác giả đã dùng. Cách nhận ra: code tạo danh sách là `JSON.stringify(spec)` thay vì một hàm dựng góc nhìn của model.",
        ]),

        h2("7. Xây tool registry"),
        p("Viết registry mà agent hỗ trợ dùng: đăng ký tool spec với mọi vấn đề được liệt kê theo thứ tự cố định, liệt kê các tool đã đăng ký đúng như model nhận được, và validate các lời gọi được đề xuất với mọi vi phạm được liệt kê. Các test chạy lại sự cố, các đề xuất đã ghi lại với tên kế thừa như `constructor` và `__proto__`, giá trị ở mọi giới hạn, và 600 lời gọi đã ghi lại với 40 file tool."),
        challenge("chal_coding_aam_122"),

        h2("8. Tóm tắt"),
        numbered([
            "Một định nghĩa tool là một prompt cho model và một hợp đồng cho code của bạn. Hãy làm tool hẹp và theo đúng nhiệm vụ: không sao chép REST, không lối thoát chung chung, danh tính lấy từ session.",
            "Không để model phải đoán gì: tên `verb_noun` dạng snake_case, mô tả nói làm gì, khi nào, trả về gì và theo định dạng nào, và schema với kiểu chặt nhất (enum, khoảng giá trị, độ dài, pattern).",
            "Lỗi là để cho model: liệt kê mọi vi phạm kèm tham số và định dạng mong đợi, giữ \"không tìm thấy\" là một kết quả, và từ chối tool mơ hồ trong một registry trước khi agent khởi động.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Anthropic, \"Building effective agents\", phụ lục về prompt engineering cho tool - anthropic.com/engineering/building-effective-agents",
            "JSON Schema, Understanding JSON Schema: các keyword theo kiểu (độ dài và pattern của chuỗi, khoảng giá trị số, enum) và thuộc tính của object - json-schema.org/understanding-json-schema",
            "OWASP Top 10 for Large Language Model Applications 2025, LLM06 Excessive Agency - owasp.org/www-project-top-10-for-large-language-model-applications",
            "Tài liệu tool use của nhà cung cấp model bạn dùng, cho các quy tắc đặt tên và mức hỗ trợ schema chính xác",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy danh sách tool của một agent bạn biết, hoặc phác thảo một danh sách cho các câu hỏi về chứng chỉ của CodeDev (\"chứng chỉ của tôi ở đâu?\", \"tên tôi trên chứng chỉ bị sai\"). Với mỗi tool, viết câu trả lời một dòng cho \"khi nào model sẽ chọn tool này chứ không phải tool khác?\". Gộp mọi cặp bạn không trả lời được, rồi chạy các file tool qua registry của bạn và sửa mọi thứ nó liệt kê."),
    ],
});
