// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách ước tính chi phí một tính năng LLM từ số token",
    description:
        "Hóa đơn tháng đầu của bot gợi ý cao gấp mười lần dự tính, vì bảng tính chỉ định giá phần prompt. Bạn sẽ học một request bị tính tiền cho những gì (input token, cached input token và output token, mỗi loại một giá), vì sao output thường đắt hơn, vì sao một cuộc chat đắt dần theo từng lượt, cách đọc lượng token đã dùng từ response của API thay vì đoán, và cách biến lượng dùng đã ghi thành chi phí mỗi request, mỗi model và mỗi tháng.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Hai tuần sau khi bot gợi ý AI chạy thật trên https://app.codedev.test, bộ phận tài chính chuyển tiếp trang usage của nhà cung cấp: khoảng 298 USD một ngày cho tính năng gợi ý, đang trên đà gần 9.000 USD một tháng. Bản ước tính được duyệt trước khi ra mắt ghi 900 USD một tháng. Không có gì hỏng - gợi ý vẫn chạy, người học thích chúng - nhưng tính năng giờ tốn gấp mười lần kế hoạch, và team phải giải thích lý do trước buổi rà soát ngân sách tiếp theo.",
    },

    content: [
        h2("1. Sự cố: hóa đơn gấp mười lần dự tính"),
        p("Báo cáo bug từ kênh tài chính, kèm hai bằng chứng mà nó dẫn link tới:"),
        code("text", `
BUG-2291  Hint bot costs ~10x the approved estimate
Reported by: finance, 2026-09-15
Expected:  ~$30/day ($900/month) per the launch estimate
Actual:    $297.63 on 2026-09-14, similar every day since launch

Launch estimate (spreadsheet, approved 2026-09-02):
  hints per day            20,000
  tokens per hint             600   <- hint instructions + learner code + error
  price per 1M tokens       $2.50   <- chat-large, "input"
  cost per hint           $0.0015
  cost per month (30 d)      $900

Provider usage export, 2026-09-14:
  model       requests  input_tokens  output_tokens  cost_usd
  chat-large    19,842    11,905,200     26,786,700    297.63`, "BUG-2291"),
        p("Số gợi ý là đúng: 19.842 so với 20.000 theo kế hoạch. Kích thước prompt cũng đúng: 11.905.200 input token / 19.842 request = 600 token mỗi request. Bảng tính đúng về mọi thứ nó chứa. Thứ nó không chứa là câu trả lời: mỗi gợi ý còn **sinh ra** trung bình 1.350 token (26.786.700 / 19.842), và nhà cung cấp tính tiền những token đó theo một mức giá khác, cao hơn."),
        p("Bài học này nói về việc làm phép nhân đó trước khi ra mắt, với đúng các cột, từ các con số đo được thay vì phỏng đoán."),

        h2("2. Tái hiện: API đã cho bạn biết nó tính tiền những gì"),
        p("Bạn không cần hóa đơn để thấy điều này. Mọi response từ một LLM API đều mang một object **usage** với số token mà nhà cung cấp đã tính tiền cho request đó. Dịch vụ gợi ý chưa bao giờ ghi log nó. Đây là lệnh gọi gợi ý trông thế nào với một SDK chính thức và trường mà nó đã bỏ qua (một ví dụ để đọc, không phải thứ mà các thử thách gọi):"),
        code("typescript", `
import OpenAI from "openai";

const client = new OpenAI();                       // reads OPENAI_API_KEY from the environment

const response = await client.responses.create({
  model: HINT_MODEL,                               // from config, never hard-coded
  instructions: HINT_INSTRUCTIONS,                 // ~420 tokens of rules for the hint bot
  input: \`Challenge: \${challenge.title}\\nCode:\\n\${code}\\nError:\\n\${error}\`,
});

console.log(response.usage);
// {
//   input_tokens: 612,
//   input_tokens_details: { cached_tokens: 0 },
//   output_tokens: 1348,
//   output_tokens_details: { reasoning_tokens: 0 },
//   total_tokens: 1960
// }`, "hints/generateHint.ts (example)"),
        p("Các nhà cung cấp khác báo cùng những thông tin đó với tên khác. Ví dụ, một response của Claude Messages API có `usage.input_tokens`, `usage.output_tokens`, `usage.cache_read_input_tokens` và `usage.cache_creation_input_tokens`; Gemini API trả về `usageMetadata` với số token của prompt và candidate. Một model cục bộ chạy qua Ollama trả về `prompt_eval_count` và `eval_count`. Dù tên gọi là gì, luôn có ít nhất hai con số: **token vào** và **token ra**."),
        p("Ghi log chúng cho mọi lệnh gọi, kèm tên tính năng và model, và câu hỏi \"tính năng này tốn bao nhiêu?\" trở thành một truy vấn thay vì một phỏng đoán:"),
        code("sql", `
-- one row per LLM call, written by the hint service
SELECT model,
       count(*)                          AS requests,
       round(avg(input_tokens))          AS avg_in,
       round(avg(output_tokens))         AS avg_out,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY output_tokens) AS p95_out
FROM   ai.llm_call_log
WHERE  feature = 'hint-bot' AND created_at >= now() - interval '1 day'
GROUP  BY model;

--  model      | requests | avg_in | avg_out | p95_out
--  chat-large |    19842 |    600 |    1350 |    2210`, "usage per feature"),

        h2("3. Ý tưởng cốt lõi: một request có nhiều hơn một mức giá"),
        p("Nhà cung cấp LLM tính tiền mỗi request theo token (bài 1.1), và họ định giá các nhóm token khác nhau. Chi phí của một request là:"),
        code("text", `
cost = ( uncached input tokens x input price
       + cached input tokens   x cached input price
       + output tokens         x output price ) / 1,000,000      (prices are per 1M tokens)`, "cost of one request"),
        p("Với giá ví dụ cho ba loại model:"),
        code("text", `
model        input / 1M   cached input / 1M   output / 1M   where it runs
chat-large     $2.50          $1.25             $10.00       provider API
chat-mini      $0.15          $0.075             $0.60       provider API
local-8b       $0             -                  $0          your own machine (Ollama)`, "example prices per 1M tokens"),
        callout("warning", "Đây là giá ví dụ, không phải giá hiện tại",
            "Giá trong khóa học này là giá ví dụ cho mỗi 1M token, được chọn để phép tính dễ đọc. Giá thật khác nhau giữa các nhà cung cấp và model và thay đổi thường xuyên. Luôn kiểm tra trang giá hiện tại của nhà cung cấp trước khi ước tính, và ghi ngày bạn kiểm tra cạnh các con số trong bản ước tính. Một model cục bộ không có giá theo token, nhưng nó không miễn phí: bạn trả tiền cho phần cứng, điện năng của nó và thời gian vận hành nó."),
        h3("Vì sao output token thường đắt hơn"),
        p("Model đọc toàn bộ input trong một lượt, song song. Nó viết output từng token một, và mỗi token mới cần một lượt chạy đầy đủ nữa qua model (bài 1.1). Output là phần việc chậm và tốn kém, và bảng giá phản ánh điều đó: giá output gấp vài lần giá input là chuyện thường gặp. Đó là lý do 1.350 output token của bot gợi ý tốn khoảng gấp chín lần 600 input token của nó."),
        h3("Những gì được tính là input"),
        p("Input là mọi thứ bạn gửi, không chỉ những gì người học gõ: system prompt hay chỉ dẫn, ví dụ, tài liệu truy xuất được, code của người học, và trong một cuộc chat là **mọi tin nhắn và câu trả lời trước đó**. Chat API không nhớ cuộc hội thoại giữa các request; để tiếp tục, ứng dụng gửi lại lịch sử. Hãy nghĩ xem request thứ mười của một cuộc hội thoại chứa gì trước khi ước tính một tính năng chat từ tin nhắn đầu tiên của nó."),
        h3("Cached input và output ẩn"),
        bullets([
            "**Cached input.** Khi nhiều request bắt đầu bằng cùng một tiền tố dài (cùng chỉ dẫn, cùng tài liệu khóa học), nhiều nhà cung cấp có thể tái sử dụng phần xử lý trên tiền tố đó và tính tiền các token đó theo giá cached thấp hơn. Các quy tắc (độ dài tối thiểu, cache sống bao lâu, bạn có phải đánh dấu tiền tố không, số cached được báo bên trong hay bên cạnh số input) khác nhau theo nhà cung cấp. Hãy đọc chúng, rồi kiểm tra `cached_tokens` hay `cache_read_input_tokens` trong response thật trước khi trông chờ vào khoản giảm giá.",
            "**Reasoning token.** Một số model suy nghĩ trước khi trả lời và tính tiền những token ẩn đó như output, dù bạn không bao giờ thấy chúng. Object usage báo chúng (ví dụ `output_tokens_details.reasoning_tokens`). Một câu trả lời trông ngắn vẫn có thể đắt.",
            "**Thử lại và tạo lại.** Một lần timeout được thử lại, hay một người học bấm \"Another hint\", là thêm một request đầy đủ với input và output riêng.",
        ]),
        callout("info", "Khi nào không cần xây mô hình chi phí",
            "Một công cụ nội bộ thực hiện 50 lệnh gọi một ngày tốn vài đô la một tháng với gần như mọi model; một phép nhân năm phút là đủ. Hãy dồn công sức vào chi phí khi một tính năng chạy theo từng người học, từng lượt xem trang hay từng bài nộp, vì đó là nơi 20.000 request một ngày xuất hiện. Dù thế nào, hãy ghi log object usage ngay từ ngày đầu: nó miễn phí và là bằng chứng duy nhất bạn sẽ có về sau."),

        challenge("chal_quiz_aif_211"),

        h2("4. Ví dụ minh họa: làm lại bản ước tính từ lượng dùng đã ghi"),
        p("Team đã chạy lại một ngày request gợi ý đã ghi log qua một bộ ước tính nhỏ. Hàm tính giá chính là công thức ở mục 3, không hơn:"),
        code("typescript", `
// The hint bot sends no repeated prefix yet, so this first version has no cached-token term.
type Price = { inputPer1M: number; outputPer1M: number };

function costUsd(price: Price, inputTokens: number, outputTokens: number): number {
  return (inputTokens * price.inputPer1M + outputTokens * price.outputPer1M) / 1_000_000;
}

const chatLarge = { inputPer1M: 2.5, outputPer1M: 10 };   // example prices per 1M tokens
costUsd(chatLarge, 600, 0);      // 0.0015  what the spreadsheet priced
costUsd(chatLarge, 600, 1350);   // 0.015   what the provider billed`, "estimate/cost.ts"),
        p("Hai lệnh gọi là toàn bộ sự cố trong hai dòng: 0,0015 USD so với 0,015 USD mỗi gợi ý. Nhân với 20.000 gợi ý một ngày và 30 ngày, bạn được 900 USD so với 9.000 USD. Khi một phần input được phục vụ từ prompt cache, hãy tách input thành phần uncached và phần cached và định giá mỗi phần theo mức giá riêng, như ở mục 3."),
        h3("Từ một request tới một tháng"),
        p("Một dự phóng theo tháng là: **chi phí trung bình của một request x số request mỗi ngày x số ngày**. Dùng **trung bình** (giá trị trung bình cộng) của các request đã ghi, không phải một request điển hình. Hóa đơn là một tổng, và một tổng đi theo trung bình cộng. Câu trả lời gợi ý có đuôi dài: gợi ý ở trung vị có thể tạo 1.100 token trong khi p95 tạo 2.210, và một dự phóng từ trung vị sẽ lại ra quá thấp."),
        code("text", `
recorded day: 19,842 hints, total cost $297.63
average cost per hint  = 297.63 / 19,842          = $0.0150
projection, 30 days    = 0.0150 x 20,000 x 30      = $9,000
same with a cap of 500 output tokens (measured avg 430 after the change):
average cost per hint  = (600 x 2.50 + 430 x 10.00) / 1,000,000 = $0.0058
projection, 30 days    = 0.0058 x 20,000 x 30      = $3,480`, "projection"),
        p("Hai dòng cuối cho thấy ý nghĩa của bài tập: khi output đã có trong mô hình, các câu hỏi hữu ích tự xuất hiện. Một gợi ý có cần 1.350 token không? Liệu một gợi ý ngắn hơn, tập trung hơn có tốt hơn cho việc học không?"),

        h2("5. Giảm chi phí, theo thứ tự này"),
        numbered([
            "**Đo trước.** Trung bình và p95 của input token và output token theo từng tính năng, từ log usage. Thiếu nó, mọi thay đổi bên dưới đều là phỏng đoán.",
            "**Output ngắn hơn.** Yêu cầu đúng những gì màn hình hiển thị (\"một gợi ý, tối đa 3 câu, không có lời giải hoàn chỉnh\") và đặt giới hạn output token tối đa (`max_output_tokens`, `max_tokens`, `num_predict` trong Ollama) làm mức trần an toàn. Mức trần cắt câu trả lời giữa câu khi bị chạm, nên nó là giới hạn, không phải chỉ dẫn: chỉ dẫn mới là thứ khiến câu trả lời ngắn.",
            "**Input nhỏ hơn.** Gửi bài kiểm thử đang thất bại và phần code liên quan, không phải cả dự án; cắt bớt hoặc tóm tắt các lượt chat cũ (bài 1.2).",
            "**Tái sử dụng tiền tố ổn định.** Đặt các chỉ dẫn dài, không thay đổi lên đầu để prompt cache của nhà cung cấp có thể áp dụng, rồi xác nhận số cached trong object usage.",
            "**Một model rẻ hơn cho các trường hợp dễ.** Bài 2.3 cho thấy cách chọn model theo chất lượng, chi phí, độ trễ và dữ liệu. Đừng đổi model để tiết kiệm tiền trước khi bạn có cách kiểm tra rằng câu trả lời vẫn đủ tốt.",
        ]),

        h2("6. Cách kiểm chứng một bản ước tính"),
        bullets([
            "**Một ngày lượng dùng thật có giá trị hơn mọi bảng tính.** Chạy tính năng cho một phần nhỏ người học, rồi so sánh tổng của bộ ước tính cho ngày đó với trang usage của nhà cung cấp. Chúng nên khớp nhau tới mức làm tròn.",
            "**Tính lại hóa đơn từ file xuất.** Input token x giá input cộng output token x giá output phải ra cột chi phí. Nếu không, bạn đang thiếu một nhóm token (cached, reasoning) hoặc dùng sai giá.",
            "**Đếm token bằng công cụ của nhà cung cấp, không bằng từ hay ký tự.** Dùng endpoint đếm token hoặc thư viện tokenizer của nhà cung cấp trên prompt thật. Văn bản tiếng Việt, code và JSON thường tốn nhiều token mỗi từ hơn văn xuôi tiếng Anh (bài 1.1).",
            "**Đặt cảnh báo ngân sách** trong console của nhà cung cấp ở mức, chẳng hạn, 120% dự phóng. Đó là chuông báo động mà bot gợi ý đã không có.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chỉ định giá phần prompt.** Chính là sự cố. Cách nhận ra: bản ước tính có một cột token và một mức giá. Một bản đúng có ít nhất hai cột mỗi loại.",
            "**Chỉ đếm những gì người dùng gõ.** System prompt, ví dụ, tài liệu truy xuất được và lịch sử chat cũng là input. Cách nhận ra: `input_tokens` trong log gấp vài lần độ dài tin nhắn của người dùng.",
            "**Ước tính từ từ hay ký tự.** Số token khác nhau theo ngôn ngữ và nội dung. Cách nhận ra: bản ước tính và log usage đã lệch nhau về input token trước cả khi tính tới giá.",
            "**Cho rằng mọi nhà cung cấp báo cached token theo cùng một cách.** Ở một số API, số cached nằm bên trong số input, ở API khác nó là một con số riêng cần cộng thêm. Cách nhận ra: tự tính lại một response thật bằng tay theo tài liệu của nhà cung cấp.",
            "**Trộn lẫn đơn vị giá.** Một số bảng giá cũ và bài blog tính theo 1K token, bảng hiện tại thường theo 1M. Cách nhận ra: chi phí mỗi request cao hoặc thấp gấp một nghìn lần so với trang usage. Bài 2.2 có một script mắc đúng bug này.",
        ]),

        h2("8. Đến lượt bạn: bản ước tính mà bot gợi ý cần"),
        p("Hãy viết bộ ước tính mà team lẽ ra phải chạy trước khi ra mắt. Nó đọc một bảng giá và một danh sách request đã ghi rồi in chi phí của từng request, tổng theo từng model và tổng chung, cùng một dự phóng theo tháng. Một request cho một model không có trong bảng giá, hoặc với số token vô lý, phải trở thành một dòng lỗi trong báo cáo, không làm chương trình sập: một dòng log hỏng không được che mất chi phí của 19.841 dòng còn lại."),
        code("typescript", `
function requestCost(price: Price, r: LlmRequest): number {
  // (uncached input x input price + cached input x cached price + output x output price) / 1,000,000
}

function estimate(input: Input): string[] {
  // one line per request (cost or error), then one line per model, then the total and the month
}`),
        challenge("chal_coding_aif_212"),

        h2("9. Tóm tắt"),
        bullets([
            "Một request bị tính tiền cho input token và output token theo các mức giá khác nhau (cộng thêm cached input và reasoning token ẩn với một số model); output thường là phía đắt hơn.",
            "Input là mọi thứ bạn gửi: chỉ dẫn, ngữ cảnh, code và toàn bộ lịch sử chat, thứ tăng lên theo từng lượt.",
            "Ước tính từ lượng dùng đã ghi log: chi phí trung bình mỗi request x số request mỗi ngày x số ngày, với giá ví dụ được thay bằng giá hiện tại của nhà cung cấp và ngày bạn kiểm tra chúng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu OpenAI API, text generation và object usage của một response - platform.openai.com/docs/guides/text",
            "Tài liệu Anthropic, các trường usage của Messages API và prompt caching - platform.claude.com/docs",
            "Tài liệu Ollama, endpoint generate của REST API (prompt_eval_count, eval_count), liên kết từ ollama.com; danh sách model - ollama.com/library",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một tính năng bạn đang dùng hoặc định xây với LLM. Viết ra chỉ dẫn, một input điển hình của người dùng và một câu trả lời điển hình, đếm token của chúng bằng tokenizer của nhà cung cấp, và định giá chúng theo giá hôm nay từ trang giá của nhà cung cấp (ghi lại ngày). Nếu bạn có API key, gửi mười request thật và so sánh bản ước tính với object usage của từng response. Sau đó làm tương tự với một model cục bộ nhỏ trong Ollama và ghi lại thứ bạn phải trả thay cho token."),
    ],
});
