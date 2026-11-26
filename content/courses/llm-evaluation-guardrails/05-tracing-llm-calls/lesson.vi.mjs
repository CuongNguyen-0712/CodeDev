// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Trace lời gọi LLM: token, độ trễ, model & chi phí",
    description:
        "Hóa đơn model của các tính năng AI trên CodeDev tăng gấp đôi trong một tháng và không ai nói được tính năng, phiên bản prompt hay người dùng nào gây ra: dòng log duy nhất là \"grading done in 2.3s\". Bạn sẽ học cần ghi lại gì cho mỗi lời gọi LLM (model, phiên bản prompt, input token và output token, độ trễ, chi phí, finish reason, số lần thử lại, tool call), các quy ước GenAI thử nghiệm của OpenTelemetry đặt tên các attribute đó ra sao, vì sao prompt chứa dữ liệu cá nhân mặc định phải nằm ngoài trace, vì sao các con số tổng đến từ metric hoặc hàng usage chứ không từ trace đã lấy mẫu, và cách dựng chi phí theo tính năng và theo người dùng.",

    scenario: {
        role: "Kỹ sư backend trực các tính năng AI, nền tảng học CodeDev",
        problem:
            "Hóa đơn tháng Mười của nhà cung cấp model gửi CodeDev là 3.870 USD, so với 1.910 USD của tháng Chín, trong khi số bài nộp được chấm chỉ tăng 8%. Nền tảng có ba tính năng AI - trợ lý chấm bài, bộ sinh gợi ý và chat nhận xét - dùng chung một API key. Log ứng dụng có những dòng như \"grading done in 2.3s\" và không có gì về model nào đã được dùng, một lời gọi tiêu tốn bao nhiêu token, nó có bị thử lại không, hay phiên bản prompt nào đã chạy. Team tài chính muốn biết nên đặt trần cho tính năng nào; kỹ sư trực không có dữ liệu để trả lời.",
    },

    content: [
        h2("1. Sự cố: một hóa đơn không có bảng phân tách"),
        p("Hóa đơn có một dòng cho mỗi model và mỗi tháng. Ứng dụng có ba tính năng và vài ngày lại deploy một lần. Giữa hai thứ đó không có gì liên kết một đồng đô la với một tính năng, một phiên bản prompt hay một người dùng. Đây là tất cả những gì dịch vụ chấm bài ghi log cho một bài nộp:"),
        code("text", `
2026-10-21T14:02:11.204Z INFO grading done in 2.3s sub_88412 verdict=pass
2026-10-21T14:02:11.311Z INFO hints generated sub_88412 count=3`, "application log, grading service"),
        p("Ba câu hỏi đến từ bộ phận tài chính và sản phẩm trong vòng một giờ, và log không trả lời được câu nào:"),
        bullets([
            "Tính năng nào tiêu tiền? (Key dùng chung, nên hóa đơn không thể cho biết.)",
            "Có gì thay đổi vào một ngày cụ thể không - một phiên bản prompt, một model, một chính sách thử lại?",
            "Là nhiều người học dùng một tính năng một chút, hay vài client dùng nó rất nhiều?",
        ]),

        h2("2. Đọc những bằng chứng bạn có được"),
        p("Bản xuất usage của nhà cung cấp, nhóm theo ngày, cho thấy mức tăng bắt đầu từ ngày 9 tháng Mười. Log deploy của ngày đó có `hints-v3` (\"richer hints, JSON output\"). Đó là một giả thuyết, không phải nguyên nhân: bản xuất không thể cho biết tính năng nào đã thực hiện các lời gọi. Một mẫu nhanh từ log request thô của API gateway bổ sung hai dữ kiện. Các request của bộ sinh gợi ý giờ mang khoảng 2.200 input token thay vì 900, và nhiều request chấm bài xuất hiện hai lần trong vòng ba giây, với cùng một submission id."),
        p("Dữ kiện thứ hai chỉ tới cơ chế tự động thử lại khi timeout của thư viện client. Mỗi lần thử lại là một lời gọi đầy đủ, bị tính tiền. Không có bản ghi cho từng lần thử, một chính sách thử lại sẽ vô hình trên mọi dashboard ngoại trừ hóa đơn."),

        h2("3. Ý tưởng cốt lõi: một span cho mỗi lời gọi model, kèm những con số tốn tiền"),
        p("Một trace vốn đã theo một request đi qua các dịch vụ (API, worker chấm bài, database). Mỗi lời gọi tới model trở thành một **span con** của thao tác đã tạo ra nó, nên `grade_submission` chứa các lời gọi model của nó, và mỗi lời gọi mang những dữ kiện giải thích thời gian, chi phí và chất lượng:"),
        bullets([
            "**Model:** model được yêu cầu và model đã thực sự trả lời (nhà cung cấp có thể định tuyến một alias tới một phiên bản có ngày cụ thể).",
            "**Phiên bản prompt:** một nhãn phiên bản cho template prompt, chẳng hạn `grading-v7`. Không có nó, một hồi quy không thể được liên kết với một lần deploy.",
            "**Token:** input token và output token lấy từ response của nhà cung cấp, không phải do ứng dụng ước tính.",
            "**Độ trễ:** thời lượng của chính span; cả thời gian đến token đầu tiên, nếu bạn stream.",
            "**Chi phí:** tính từ token và một bảng giá có phiên bản trong cấu hình, không bao giờ hard-code.",
            "**Finish reason:** \"stop\", \"length\" (bị cắt bởi giới hạn output), một bộ lọc nội dung, hoặc một tool call.",
            "**Thử lại:** một span **cho mỗi lần thử**, kèm số thứ tự lần thử, để một lời gọi bị thử lại hiện ra thành hai lời gọi với hai khoản chi phí.",
            "**Tool call:** khi model yêu cầu một tool (ví dụ \"run the hidden tests\"), việc thực thi tool là một span riêng.",
        ]),
        h3("Các quy ước GenAI của OpenTelemetry (thử nghiệm)"),
        p("OpenTelemetry có các quy ước ngữ nghĩa cho AI tạo sinh để dashboard và công cụ có thể đọc span từ các thư viện khác nhau theo cùng một cách. Tại thời điểm viết bài, chúng còn ở trạng thái **thử nghiệm** (status \"Development\" trong đặc tả, hiện nằm trong repository riêng, open-telemetry/semantic-conventions-genai): tên đã thay đổi giữa các phiên bản và có thể thay đổi nữa, nên hãy kiểm tra đặc tả hiện hành và tài liệu của thư viện instrumentation bạn dùng trước khi dựng dashboard dựa trên chúng. Các tên đang được dùng tại thời điểm viết bài gồm:"),
        code("text", `
span name                        "chat grader-large"   ({operation} {model})
gen_ai.operation.name            chat
gen_ai.provider.name             the provider (older versions used gen_ai.system)
gen_ai.request.model             grader-large
gen_ai.response.model            grader-large-2026-08-01
gen_ai.request.max_tokens        1024
gen_ai.usage.input_tokens        1840   (older versions: gen_ai.usage.prompt_tokens)
gen_ai.usage.output_tokens       690    (older versions: gen_ai.usage.completion_tokens)
gen_ai.response.finish_reasons   ["stop"]
gen_ai.response.id               the provider's id for this response`, "GenAI span attributes (experimental - verify against the current spec)"),
        p("Mọi thứ các quy ước không bao quát được đặt trong namespace riêng của bạn, để nó không bao giờ xung đột với một tên chuẩn trong tương lai: `codedev.feature`, `codedev.prompt.version`, `codedev.attempt`, `codedev.cost_usd`. Một số thư viện instrumentation cho phép bạn chọn giữa tên GenAI cũ và mới bằng một thiết lập opt-in (ví dụ `OTEL_SEMCONV_STABILITY_OPT_IN`); nếu bạn nâng cấp một thư viện như vậy, hãy so sánh tên attribute trên một span thật trước và sau."),
        callout("info", "Tên model trong khóa học này là placeholder",
            "grader-large và grader-small đại diện cho bất kỳ model nào nhà cung cấp của bạn có, và giá trong các ví dụ được bịa ra để tính toán. Hãy lấy giá thật từ trang giá của nhà cung cấp và giữ chúng trong một file config có ghi ngày, vì giá thay đổi."),
        h3("Những gì nằm ngoài trace"),
        p("Một prompt chấm bài chứa bài nộp của người học, và bài nộp có thể chứa tên, email trong comment hay số điện thoại trong chuỗi kiểm thử. Kho trace thường mọi kỹ sư đều đọc được và được giữ hàng tuần. Vì vậy mặc định hãy ghi **metadata, không ghi nội dung**: token, phiên bản, id, finish reason. Các instrumentation GenAI thường chỉ ghi nội dung message khi bạn chủ động opt-in. Nếu bạn cần nội dung để debug chất lượng, hãy ghi nó cho một mẫu, sau khi che dữ liệu (bài 2.3), với thời hạn lưu giữ ngắn."),
        h3("Lấy mẫu: trace là ví dụ, con số tổng đến từ nơi khác"),
        p("Với hàng nghìn lời gọi chấm bài mỗi giờ, giữ mọi trace rất tốn kém, nên trace được lấy mẫu (ví dụ 10% với một trace id ratio sampler, cộng thêm tail sampling giữ lại lỗi, request chậm và `finish_reasons = [\"length\"]`). Một kho đã lấy mẫu rất hợp cho \"cho tôi xem một request chậm\" và vô dụng cho \"chúng ta đã tiêu bao nhiêu\". Hãy ghi con số tổng cho **mọi** lời gọi: một metric counter hoặc histogram cho token và chi phí (gắn label theo tính năng, model và phiên bản prompt), và một hàng usage cho mỗi lời gọi trong một bảng nếu bạn cần con số theo người dùng."),
        callout("warning", "Đừng đặt user id vào label của metric",
            "Một label metric có một giá trị cho mỗi người dùng tạo ra một time series cho mỗi người dùng, thứ mà hầu hết backend metric tính tiền và một số từ chối. Giữ label metric ở cardinality thấp (tính năng, model, phiên bản prompt, finish reason). Chi phí theo người dùng lấy từ bảng usage hoặc từ log, nơi một cột cardinality cao rất rẻ. Ở đó hãy dùng user id nội bộ, không bao giờ dùng email."),

        challenge("chal_quiz_lle_221"),

        h2("4. Ví dụ minh họa: một lời gọi model được instrument"),
        p("Worker chấm bài gọi model qua một hàm duy nhất. Bọc hàm đó là toàn bộ thay đổi: mọi tính năng dùng nó đều được trace. Model client ở đây là client giả mà khóa học dùng (nó trả về các response đã ghi); một client thật trả về cùng các trường usage."),
        code("typescript", `
// llm/tracedChat.ts - every model call of every feature goes through here
import { trace, metrics, SpanKind, SpanStatusCode } from "@opentelemetry/api";
import prices from "../config/llm-prices.json";          // { "grader-large": { "inputPerMTok": 0.4, "outputPerMTok": 1.6 } }

const tracer = trace.getTracer("codedev-llm");
const meter = metrics.getMeter("codedev-llm");
const tokenCounter = meter.createCounter("codedev.llm.tokens", { unit: "{token}" });
const costCounter = meter.createCounter("codedev.llm.cost", { unit: "USD" });

type ChatRequest = { feature: string; promptVersion: string; model: string; maxTokens: number; messages: Message[] };

export async function tracedChat(req: ChatRequest, client: ModelClient, attempt = 1): Promise<ChatResponse> {
    return tracer.startActiveSpan(\`chat \${req.model}\`, { kind: SpanKind.CLIENT }, async (span) => {
        span.setAttributes({
            "gen_ai.operation.name": "chat",
            "gen_ai.request.model": req.model,
            "gen_ai.request.max_tokens": req.maxTokens,
            "codedev.feature": req.feature,
            "codedev.prompt.version": req.promptVersion,
            "codedev.attempt": attempt,
        });                                                  // no message content: metadata only
        try {
            const res = await client.chat(req);
            const price = prices[req.model as keyof typeof prices];
            const cost = (res.usage.inputTokens * price.inputPerMTok + res.usage.outputTokens * price.outputPerMTok) / 1_000_000;
            span.setAttributes({
                "gen_ai.response.model": res.model,
                "gen_ai.usage.input_tokens": res.usage.inputTokens,
                "gen_ai.usage.output_tokens": res.usage.outputTokens,
                "gen_ai.response.finish_reasons": [res.finishReason],
                "codedev.cost_usd": cost,
            });
            const labels = { feature: req.feature, model: req.model, prompt_version: req.promptVersion };
            tokenCounter.add(res.usage.inputTokens, { ...labels, type: "input" });
            tokenCounter.add(res.usage.outputTokens, { ...labels, type: "output" });
            costCounter.add(cost, labels);                   // recorded for every call, sampled or not
            return res;
        } catch (error) {
            span.recordException(error as Error);
            span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error).message });
            throw error;
        } finally {
            span.end();
        }
    });
}`, "tracedChat.ts"),
        p("Các lần thử lại gọi `tracedChat` lần nữa với `attempt + 1`, nên mỗi lần thử là một span anh em dưới `grade_submission` và mỗi lần cộng thêm token và chi phí của riêng nó. Metric được ghi qua metrics API bất kể trace có được lấy mẫu hay không, chính điều đó làm các con số tổng đầy đủ. Các quy ước cũng định nghĩa metric client GenAI (chẳng hạn một histogram token usage và một histogram thời lượng thao tác); nếu instrumentation của bạn phát ra chúng, hãy dùng chúng thay cho counter tự định nghĩa."),
        h3("Chi phí theo tính năng và theo người dùng"),
        p("Để có con số theo người dùng, worker cũng ghi một hàng cho mỗi lời gọi vào bảng `llm_usage` (user id, tính năng, model, phiên bản prompt, token, chi phí, finish reason, lần thử, trace id). Khi đó cả hai dashboard đều là những câu truy vấn đơn giản:"),
        code("sql", `
-- cost per feature and day
SELECT date_trunc('day', created_at) AS day, feature, round(sum(cost_usd), 2) AS cost_usd,
       sum(input_tokens) AS input_tokens, sum(output_tokens) AS output_tokens
FROM llm_usage
WHERE created_at >= '2026-10-01' AND created_at < '2026-11-01'
GROUP BY 1, 2 ORDER BY 1, 2;

-- the 10 users with the highest cost this month, and how much of it was retries
SELECT user_id, count(*) AS calls, round(sum(cost_usd), 2) AS cost_usd,
       round(sum(cost_usd) FILTER (WHERE attempt > 1), 2) AS retry_cost_usd
FROM llm_usage
WHERE created_at >= date_trunc('month', now())
GROUP BY user_id ORDER BY cost_usd DESC LIMIT 10;`, "dashboards"),
        p("Trên dữ liệu tháng Mười, hai câu truy vấn này trả lời được sự cố trong vài phút: chi phí hằng ngày của bộ sinh gợi ý tăng gấp ba vào ngày 9 tháng Mười cùng `hints-v3` (prompt dài hơn và output JSON thường chạm giới hạn output rồi bị thử lại), và một tài khoản tích hợp nộp lại mọi thử thách trong một vòng lặp chiếm 11% chi phí chấm bài. Các bản sửa là một prompt gợi ý ngắn hơn, một giới hạn output cao hơn và không tự động thử lại khi gặp `length`, và một rate limit theo người dùng."),

        h2("5. Cách kiểm chứng phần instrument"),
        bullets([
            "**Một bài kiểm thử unit với exporter trong bộ nhớ.** Đăng ký một tracer provider với `InMemorySpanExporter` và một `SimpleSpanProcessor` (từ `@opentelemetry/sdk-trace-base`; ở SDK 2.x các processor được truyền vào constructor của provider), chạy `tracedChat` với client giả, và assert tên span, các attribute token, finish reason và chi phí. Thêm một bài kiểm thử mà lần thử đầu tiên ném lỗi và kiểm tra rằng bạn nhận được hai span.",
            "**Không có nội dung trong span.** Trong cùng bài kiểm thử, assert rằng không giá trị attribute nào chứa văn bản bài nộp hay ký tự `@`. Bài kiểm thử đó sẽ thất bại vào ngày ai đó thêm prompt vào \"chỉ để debug\".",
            "**Đối soát với hóa đơn.** Mỗi tháng một lần, so sánh tổng `cost_usd` trong `llm_usage` với hóa đơn của nhà cung cấp theo từng model. Chênh lệch hơn vài phần trăm nghĩa là có lời gọi đi vòng qua `tracedChat`, hoặc bảng giá đã lỗi thời.",
            "**Kiểm tra sampler bằng một lỗi cố ý.** Cho client giả thất bại một lần trên staging: trace lỗi phải có trong kho trace kể cả với head sampling 10%, nếu tail sampling của bạn được thiết kế để giữ lại lỗi.",
        ]),

        h2("6. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Một span bao quanh mọi lần thử lại.** Span hiện 4,9 s và chỉ có token của lần thử cuối. Cách nhận ra: số request phía nhà cung cấp cao hơn số span chat, hoặc `attempt` không bao giờ vượt quá 1.",
            "**Prompt đầy đủ trong attribute của span hoặc trong log.** Cách nhận ra: tìm trong kho trace ký tự `@` hoặc tên một người học; kiểm tra kích thước span (prompt làm span nặng nhiều kilobyte).",
            "**Con số tổng lấy từ trace đã lấy mẫu.** Cách nhận ra: panel chi phí truy vấn kho trace, và con số của nó chỉ bằng một phần nhỏ hóa đơn.",
            "**User id làm label metric.** Cách nhận ra: backend metric báo số series lên tới hàng trăm nghìn, hoặc cảnh báo về cardinality.",
            "**Tên attribute chép từ một ví dụ cũ.** `gen_ai.usage.prompt_tokens` ở một dịch vụ và `gen_ai.usage.input_tokens` ở dịch vụ khác, và dashboard chỉ hiện một nửa số token. Cách nhận ra: so sánh một span thật từ mỗi dịch vụ với phiên bản đặc tả bạn nhắm tới.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Cho mỗi lời gọi model một span riêng với model, phiên bản prompt, input token và output token, độ trễ, chi phí, finish reason và số thứ tự lần thử; việc thực thi tool có span riêng.",
            "Dùng tên GenAI của OpenTelemetry ở những chỗ đã có, biết rằng chúng còn thử nghiệm, và namespace riêng của bạn cho mọi thứ khác; ghi metadata, không ghi prompt chứa dữ liệu cá nhân.",
            "Trace là các ví dụ đã lấy mẫu; con số tổng đến từ metric và các hàng usage theo từng lời gọi, thứ cho ra chi phí theo tính năng và theo người dùng và có thể đối soát với hóa đơn.",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Bọc model client trong dự án của bạn (hoặc client giả từ bài 1.2) bằng một hàm như tracedChat, xuất span ra console hoặc tới một collector cục bộ, và viết bài kiểm thử dùng exporter trong bộ nhớ ở mục 5. Sau đó tạo bảng llm_usage, điền dữ liệu từ một ngày lời gọi đã ghi, và chạy cả hai câu truy vấn dashboard."),
    ],
});
