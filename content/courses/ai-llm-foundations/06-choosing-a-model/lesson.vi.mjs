// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách chọn model: ChatGPT, Gemini, Claude, DeepSeek hay model chạy cục bộ",
    description:
        "Ban đầu CodeDev đặt mọi tính năng AI lên model đứng đầu một bảng xếp hạng công khai, rồi đề xuất chuyển tất cả sang API rẻ nhất sau khi hóa đơn về. Cả hai quyết định đều dùng một con số cho ba tác vụ khác nhau. Bạn sẽ học cách chọn model cho từng tác vụ theo các tiêu chí đo được - chất lượng trên eval set của chính bạn, chi phí mỗi 1.000 request, độ trễ p95, kích thước context, khả năng lặp lại và nơi dữ liệu được phép đi tới - một model chạy cục bộ bằng Ollama thay đổi bức tranh đó ra sao, và cách ghi lại quyết định để có thể kiểm tra lại vào tháng sau.",

    scenario: {
        role: "Lập trình viên backend và người review thiết kế, nền tảng học CodeDev",
        problem:
            "CodeDev có ba tính năng AI: bot gợi ý, một ô \"explain my error\" ngay dưới các bài kiểm thử thất bại, và một bản tóm tắt hằng tuần góp ý của người học cho giảng viên. Cả ba được đặt lên chat-large vì nó đứng thứ hai trên một bảng xếp hạng công khai. Sau hóa đơn của bot gợi ý (bài 2.1) và các gợi ý chậm (bài 2.2), một pull request đề xuất chuyển cả ba sang budget-api, API rẻ nhất mà team tìm được. Buổi review thiết kế phải trả lời một câu hỏi đơn giản hơn \"model nào tốt nhất\": model nào hợp với từng tác vụ, và làm sao chúng ta biết?",
    },

    content: [
        h2("1. Sự cố: một model, chọn bằng một con số, cho ba tác vụ"),
        p("Pull request và các bình luận review, đúng như trong repository của https://api.codedev.test:"),
        code("text", `
PR #1874  Move all AI features to budget-api
"chat-large costs us ~$9k/month. budget-api is 25x cheaper per token and is in the top 10
 of the leaderboard. Changing AI_MODEL in .env for hint-bot, explain-error and feedback-summary."

Review comments
1. explain-error: on our 200 recorded learner errors budget-api scores 0.78; our bar is 0.80.
   chat-large scored 0.91 but has p95 6.2 s - the inline box budget is 3 s. Neither fits.
2. feedback-summary: prompts contain learners' names and emails. budget-api's provider has
   no data processing agreement with us. This change sends personal data to a processor that
   legal has not approved. Blocking.
3. hint-bot: budget-api is fine on quality (0.81) and cost. Why one model for all three?`, "PR #1874 and its review"),
        p("Quyết định đầu tiên (chat-large cho mọi thứ) tối ưu một con số, thứ hạng trên bảng xếp hạng. Quyết định thứ hai (budget-api cho mọi thứ) tối ưu một con số khác, giá mỗi token. Mỗi quyết định trông hợp lý theo con số của riêng nó và thất bại ở những con số nó không nhìn tới: độ trễ, chất lượng trên chính các tác vụ của CodeDev, và nơi dữ liệu của người học đi tới. Cách sửa không phải là một model yêu thích tốt hơn. Nó là một cách chọn nhìn vào mọi ràng buộc của từng tác vụ."),

        h2("2. Đọc bằng chứng: ba tác vụ, ba bộ ràng buộc"),
        p("Trước khi so sánh model, hãy viết ra mỗi tác vụ cần gì. Các con số này lấy từ yêu cầu sản phẩm, log usage (bài 2.1) và ngân sách độ trễ (bài 2.2):"),
        code("text", `
feature           someone waiting?   personal data in prompt?   typical tokens in/out   quality bar   p95 budget   max cost / 1k requests
hint-bot          yes (panel)        no (code and errors)        600 / 300               0.80          8,000 ms     $3.00
explain-error     yes (inline)       no                          1,400 / 250             0.80          3,000 ms     $2.00
feedback-summary  no (weekly job)    yes (names, emails)         6,000 / 400             0.82          15,000 ms    $20.00`, "task constraints"),
        p("Sau đó đo các ứng viên trên từng tác vụ. Một dòng cho mỗi model và tác vụ, từ một lần chạy eval (mục 4), không bao giờ từ trang của nhà cung cấp:"),
        code("text", `
explain-error, 200 recorded learner errors, example prices per 1M tokens

model        runs on            data agreement   quality   p95 ms   context   cost / 1k requests
chat-large   provider API       approved         0.91      6,200    200k      $6.00
chat-mini    provider API       approved         0.84      1,900    128k      $0.36
budget-api   provider API       none             0.78      1,200     64k      $0.24
local-8b     CodeDev GPU        local            0.79      3,800      8k      $0.00 (+ hardware)
local-27b    CodeDev GPU        local            0.86      5,400     32k      $0.00 (+ hardware)`, "explain-error candidates"),
        p("Chi phí mỗi 1.000 request là công thức ở bài 2.1 với số token điển hình của tác vụ: `(1,400 x input price + 250 x output price) / 1,000`. Với chat-mini ở giá ví dụ 0,15 USD và 0,60 USD mỗi 1M token, kết quả là (210 + 150) / 1.000 = 0,36 USD."),

        h2("3. Ý tưởng cốt lõi: tiêu chí, không phải thương hiệu"),
        p("ChatGPT, Gemini, Claude và DeepSeek là tên của các họ model và sản phẩm; đằng sau mỗi cái có nhiều model với kích thước, giá và tốc độ khác nhau, và chúng thay đổi vài tháng một lần. Các model open-weight mà bạn có thể tải về và tự chạy, ví dụ qua Ollama, thêm một cột nữa. Một lựa chọn gọi tên thương hiệu (\"chúng ta dùng cái tốt nhất\") sẽ lỗi thời trước lần phát hành tiếp theo. Một lựa chọn gọi tên tiêu chí có thể kiểm tra lại trong một buổi chiều."),
        h3("Các tiêu chí, theo thứ tự chúng loại ứng viên"),
        numbered([
            "**Dữ liệu: prompt được phép đi đâu?** Nếu prompt chứa dữ liệu cá nhân, secret hay bất cứ thứ gì người dùng của bạn chưa đồng ý chia sẻ, chỉ những model mà bạn có thỏa thuận xử lý dữ liệu đã được duyệt với nhà cung cấp, hoặc model chạy trên máy của chính bạn, mới là ứng viên. Hãy đọc điều khoản API, không phải điều khoản của ứng dụng chat cho người dùng cuối: việc lưu giữ và dùng để huấn luyện có thể khác nhau. Đây là quy tắc có/không; không mức giá hay điểm chất lượng nào thay đổi được nó (bài 3.3 đi sâu hơn).",
            "**Context: request có vừa không?** Input cộng câu trả lời phải vừa trong context window của model (bài 1.2). Một model có window 8k không thể review một file 30k token, bất kể giá bao nhiêu.",
            "**Chất lượng trên tác vụ của bạn.** Một điểm số trên eval set gồm các input thật của chính bạn, so với một ngưỡng mà sản phẩm đã thống nhất. Không phải thứ hạng trên bảng xếp hạng, thứ lấy trung bình trên những tác vụ không phải của bạn.",
            "**Độ trễ.** p95 từ chính các lần chạy của bạn, so với ngân sách của tính năng (bài 2.2).",
            "**Chi phí.** Chi phí mỗi 1.000 request ở số token điển hình của tác vụ (bài 2.1), so với ngân sách.",
        ]),
        p("Trong các model qua được mọi quy tắc, hãy chọn cái **rẻ nhất**. Chất lượng hay tốc độ dư trên ngưỡng chỉ đáng trả tiền nếu ngưỡng sai, và khi đó cách sửa trung thực là đổi ngưỡng, có bằng chứng, rồi chạy lại phép so sánh."),
        h3("Khả năng lặp lại cũng là một tiêu chí"),
        p("Nếu một tính năng phải cho cùng câu trả lời với cùng input (chấm điểm, gắn thẻ, bất cứ thứ gì bị audit), hãy ưu tiên model và thiết lập hỗ trợ điều đó: temperature thấp (bài 1.3), một phiên bản model được ghim thay vì một alias mà nhà cung cấp chuyển sang model mới hơn, và với model cục bộ là một file model cố định. Ghi phiên bản chính xác vào quyết định; một điểm chất lượng chỉ có giá trị với phiên bản bạn đã đo."),
        callout("info", "Khi nào không cần chạy một phép so sánh đầy đủ",
            "Một script dùng một lần mà bạn sẽ chạy hai lần, hay một prototype nội bộ không có dữ liệu người dùng, không cần eval set: hãy dùng bất kỳ model nào bạn đã có quyền truy cập rồi đi tiếp. Ngay khi một tính năng tới tay người học, xử lý dữ liệu của họ hoặc tốn hơn vài đô la một ngày, nó cần phép so sánh bên dưới, dù chỉ với 50 ví dụ."),

        challenge("chal_quiz_aif_231"),

        h2("4. Đo chất lượng bằng một eval set nhỏ"),
        p("Eval set là một file các input thật kèm những gì một câu trả lời tốt phải chứa. Với explain-error, team lấy 200 bài nộp thất bại từ log (đã loại bỏ dữ liệu cá nhân), ghi lại nguyên nhân thật cho từng bài, và chấm lời giải thích đã ghi của từng model theo việc nó có nêu đúng nguyên nhân đó và không để lộ lời giải hay không:"),
        code("json", `
{
  "id": "err-0137",
  "input": "TypeError: Cannot read properties of undefined (reading 'map')\\n    at renderList (list.ts:14)",
  "mustMention": ["undefined", "before the data has loaded"],
  "mustNotContain": ["return items?.map"]
}`, "evals/explain-error/err-0137.json"),
        code("typescript", `
type EvalCase = { id: string; mustMention: string[]; mustNotContain: string[] };
type Recorded = { id: string; model: string; answer: string; totalMs: number; inputTokens: number; outputTokens: number };

function passes(c: EvalCase, answer: string): boolean {
  const text = answer.toLowerCase();
  return c.mustMention.every((m) => text.includes(m.toLowerCase()))
      && c.mustNotContain.every((m) => !text.includes(m.toLowerCase()));
}

// quality of one model = share of cases it passes; the same run gives its p95 and its token counts
function quality(cases: EvalCase[], answers: Recorded[], model: string): number {
  const byId = new Map(answers.filter((a) => a.model === model).map((a) => [a.id, a.answer]));
  return cases.filter((c) => passes(c, byId.get(c.id) ?? "")).length / cases.length;
}`, "evals/score.ts"),
        bullets([
            "**Ghi một lần, chấm nhiều lần.** Lưu câu trả lời và thời gian của mọi model, rồi đổi bộ chấm mà không phải trả tiền cho các lệnh gọi lần nữa. Các thử thách trong khóa học này hoạt động theo cùng cách: fixture đã ghi, không có model thật.",
            "**Kiểm tra tự động trước, con người sau.** Các phép kiểm tra từ khóa và cấu trúc bắt được phần lớn lỗi với chi phí thấp; một người đọc một mẫu (chẳng hạn 20 câu trả lời mỗi model) để bắt những gì phép kiểm tra bỏ sót.",
            "**Giữ eval set khi bạn đã chọn.** Đó là cách bạn kiểm tra lại quyết định khi một nhà cung cấp phát hành phiên bản mới hoặc đổi giá.",
        ]),

        h2("5. Model chạy cục bộ"),
        p("Một model open-weight chạy trên máy hay server của chính bạn, nên prompt không bao giờ rời khỏi đó. Với Ollama, thử một model chỉ cần hai lệnh, và endpoint tương thích OpenAI của nó cho phép cùng code client nói chuyện với API được host hoặc với model cục bộ:"),
        code("bash", `
ollama pull <model>          # pick a model from ollama.com/library; small ones run on a laptop
ollama run <model> --verbose # chat with it and see prompt eval and eval rates (lesson 2.2)`, "terminal"),
        code("typescript", `
import OpenAI from "openai";

// The same client code, two places to send it. Which one a feature uses is a config decision.
const hosted = new OpenAI();                                                            // provider API
const local = new OpenAI({ baseURL: "http://localhost:11434/v1", apiKey: "ollama" });  // Ollama on this machine

const client = feature.personalData ? local : hosted;`, "llm/client.ts (example)"),
        p("Model cục bộ mang lại gì và tốn gì:"),
        bullets([
            "**Dữ liệu ở lại trên máy của bạn.** Với bản tóm tắt góp ý, chỉ riêng điều này đã khiến local-27b là một ứng viên trong khi budget-api thì không.",
            "**Không có hóa đơn theo token, nhưng có một hóa đơn thật.** Một server GPU, điện năng của nó, việc giám sát nó và một người cập nhật nó. Ở lưu lượng thấp, một API được host thường rẻ hơn về tổng thể; ở lưu lượng cao, ổn định hoặc với quy định dữ liệu nghiêm ngặt, model cục bộ có thể thắng.",
            "**Tốc độ phụ thuộc phần cứng của bạn.** p95 5,4 s của local-27b ổn với một job hằng tuần và quá chậm cho ô inline.",
            "**Các model mở nhỏ hơn thường yếu hơn ở tác vụ khó**, đôi khi đủ tốt ở tác vụ hẹp. Chỉ eval set của bạn mới cho bạn biết là trường hợp nào.",
            "**Bạn kiểm soát phiên bản.** Một file model cục bộ không thay đổi trừ khi bạn đổi nó, điều này giúp khả năng lặp lại.",
            "**Kiểm tra giấy phép.** Các model open-weight đi kèm giấy phép khác nhau về mức độ cho phép dùng cho mục đích thương mại.",
        ]),

        h2("6. Quyết định, theo từng tác vụ"),
        p("Áp dụng vào mục 2, buổi review đưa ra một model cho mỗi tính năng và ghi lại lý do, để lần review sau có thể kiểm tra nó với các con số mới:"),
        code("text", `
explain-error     constraints: no personal data, quality >= 0.80, p95 <= 3,000 ms, <= $2.00 / 1k
                  out: budget-api (quality 0.78), local-8b (quality 0.79, p95), local-27b (p95),
                       chat-large (p95, cost)
                  choice: chat-mini (quality 0.84, p95 1,900 ms, $0.36 / 1k), pinned version recorded

feedback-summary  constraints: PERSONAL DATA, quality >= 0.82, p95 <= 15,000 ms, <= $20.00 / 1k
                  out: budget-api (no data agreement)
                  remaining: chat-mini (approved processor), local-27b (local)
                  choice: decided by cost of the GPU server we already run for evals

re-check when:    a provider changes a price or retires a version, the eval set changes,
                  or production p95 / cost per 1k drifts above the budget (lesson 2.2 dashboard)`, "decision record (excerpt)"),
        p("Hãy để ý rằng bot gợi ý cũng đã chuyển: budget-api qua được ngưỡng của nó (0,81 so với 0,80) với một phần nhỏ chi phí của chat-large, nên một phần của PR #1874 là đúng, cho đúng tác vụ đó. Chọn theo từng tác vụ là điều giúp giữ lại được phần tốt."),

        h2("7. Đến lượt bạn: chọn model rẻ nhất phù hợp"),
        p("Hãy viết bước lựa chọn của buổi review thành code. Với các ràng buộc của một tác vụ và các ứng viên đã đo, trả về model rẻ nhất qua được mọi quy tắc kèm một dòng lý do, hoặc giải thích cho từng ứng viên những quy tắc nào nó vi phạm. Một ứng viên mà chưa ai đo chất lượng hay p95 cho tác vụ này thì không phù hợp: \"chưa đo\" không phải là \"đủ tốt\"."),
        code("typescript", `
function chooseModel(input: { task: Task; models: Model[] }): string[] {
  // for each model: list its violations (data, context, quality, p95, cost - in that order)
  // fitting = models with no violations; pick the cheapest, or report every violation
}`),
        challenge("chal_coding_aif_232"),

        h2("8. Cách kiểm chứng một lựa chọn model"),
        bullets([
            "**Chạy lại eval set** trên mọi ứng viên khi nhà cung cấp ra phiên bản mới, đổi giá hoặc khi bạn đổi prompt. So sánh với quyết định đã ghi, không phải với trí nhớ.",
            "**Ghim và ghi log phiên bản model** ở mọi lệnh gọi (log usage của bài 2.1). Khi đó, một lần sụt chất lượng trùng với một lần đổi phiên bản chỉ là một truy vấn, không phải một bí ẩn.",
            "**Theo dõi số liệu production** so với ngân sách: chi phí mỗi 1k và p95 theo từng tính năng trên dashboard từ bài 2.2.",
            "**Kiểm tra đường đi của dữ liệu, không chỉ code.** Với một tính năng có dữ liệu cá nhân, hãy xác nhận từ log mạng hoặc gateway những host nào thực sự nhận prompt, và mỗi host đều nằm trong danh sách đơn vị xử lý đã được duyệt.",
        ]),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Chọn theo thứ hạng trên bảng xếp hạng.** Cách nhận ra: quyết định trích dẫn một bảng xếp hạng công khai và không có lần chạy eval nào trên input của chính bạn.",
            "**Một model cho mọi tính năng.** Cách nhận ra: một thiết lập `AI_MODEL` dùng chung cho các tác vụ có ngân sách độ trễ và quy định dữ liệu khác nhau.",
            "**Kiểm tra quy định dữ liệu sau cùng.** Cách nhận ra: một bảng so sánh sắp xếp theo giá, trong đó cột dữ liệu được thêm vào sau, hoặc bị thiếu.",
            "**Coi \"chưa đo\" là \"ổn\".** Cách nhận ra: một model mới được chọn từ thông báo ra mắt của nó trước khi có p95 hay điểm chất lượng trên tác vụ của bạn. Trong code, một phép so sánh như `quality < minQuality` âm thầm cho qua khi quality là `null`.",
            "**So sánh 0 USD của model cục bộ với giá theo token.** Cách nhận ra: không có chi phí phần cứng, điện năng hay vận hành ở đâu trong quyết định.",
        ]),

        h2("10. Tóm tắt"),
        bullets([
            "Chọn theo từng tác vụ: quy định dữ liệu và kích thước context loại ứng viên trước, sau đó là ngưỡng chất lượng trên eval set của chính bạn, rồi ngân sách p95, và model rẻ nhất còn lại sẽ thắng.",
            "Thương hiệu và bảng xếp hạng thay đổi; tiêu chí và một eval set đã ghi cho phép bạn kiểm tra lại lựa chọn trong một buổi chiều.",
            "Một model cục bộ (ví dụ qua Ollama) giữ dữ liệu trên máy của bạn và cho phép bạn ghim phiên bản, với cái giá là phần cứng, vận hành và thường là một chút chất lượng, nên hãy đo nó như mọi ứng viên khác.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu OpenAI API, models và text generation - platform.openai.com/docs/guides/text",
            "Tài liệu Anthropic, chọn model và prompt engineering - platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview",
            "Thư viện model của Ollama và API tương thích OpenAI - ollama.com/library",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): model API so với model cục bộ",
            "Chọn một tác vụ nhỏ bạn quan tâm (ví dụ \"giải thích thông báo lỗi này trong hai câu\") và viết 20 eval case kèm những gì một câu trả lời tốt phải nhắc tới. Cài Ollama, pull một model open-weight nhỏ từ ollama.com/library và ghi lại câu trả lời, eval rate và tổng thời gian của nó bằng --verbose. Nếu bạn có quyền truy cập API tới một model được host (ChatGPT/OpenAI, Gemini, Claude hoặc DeepSeek), ghi lại câu trả lời của nó cho cùng 20 case kèm object usage và thời gian. Chấm cả hai bằng cùng các phép kiểm tra, tính chi phí mỗi 1.000 request theo giá hiện tại của nhà cung cấp, và viết một bản ghi quyết định năm dòng: ràng buộc, ứng viên, ai bị loại và vì sao, lựa chọn, và khi nào kiểm tra lại."),
    ],
});
