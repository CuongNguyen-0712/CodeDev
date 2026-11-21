// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: agent loop không bao giờ dừng",
    description:
        "Được yêu cầu làm agent hỗ trợ \"thử lại tool cho tới khi có câu trả lời\", một trợ lý AI đã viết một vòng lặp mà, trong một lần dịch vụ thanh toán ngừng hoạt động, hỏi model cùng một câu hỏi suốt 40 phút. Bạn sẽ học cách đọc thất bại đó trong một trace, phân loại lỗi tool thành tạm thời và vĩnh viễn, chỉ thử lại loại thứ nhất với backoff và một số lần tối đa, đưa cho model những lỗi nó hành động được, và kết thúc một vòng lặp không thể hoàn thành bằng việc chuyển cho người xử lý kèm một bản tóm tắt hữu ích.",

    scenario: {
        role: "Kỹ sư backend và người review code do AI viết, agent hỗ trợ của CodeDev",
        problem:
            "Thứ Năm, API thanh toán trả về 503 trong khoảng một giờ. Phần lớn các cuộc hội thoại hỗ trợ về hoàn tiền chỉ đơn giản là chờ. Một trong số đó, một người học hỏi về khoản hoàn tiền cho đơn hàng o-1003 trong widget trợ giúp của https://app.codedev.test, đã giữ agent bận rộn suốt 40 phút: trace cho thấy hơn 700 lời gọi model với cùng một transcript và cùng một lời gọi get_refund_status sau mỗi lần, tất cả đều bị tính tiền. Người học đóng tab sau hai phút và mở một ticket hỗ trợ qua email. Vòng lặp đã được một trợ lý AI viết lại vào tuần trước, từ yêu cầu \"hãy cho agent hỗ trợ thử lại tool cho tới khi có câu trả lời\", và các test của nó đều pass.",
    },

    content: [
        h2("1. Sự cố: \"cho tới khi có câu trả lời\""),
        p("Agent hỗ trợ đôi khi thất bại khi một tool timeout, nên một lập trình viên đã hỏi trợ lý lập trình: **\"Hãy cho agent hỗ trợ thử lại tool cho tới khi có câu trả lời.\"** Đây là những gì nó trả về, và đã được merge:"),
        code("typescript", `
function runSupportAgent(transcript: Message[], model: Model, tools: Tools, clock: Clock, policy: Policy): Outcome {
    // Keep going until the model has an answer for the learner.
    for (;;) {
        const turn = model.next(transcript);
        if ("final" in turn) return { status: "answered", answer: turn.final };

        const call = turn.toolCall;
        try {
            const content = tools.call(call);
            transcript.push({ role: "assistant", content: \`call \${call.name} \${JSON.stringify(call.args)}\` });
            transcript.push({ role: "tool", content });
        } catch (error) {
            // The tool failed: wait a moment, then try again until we get an answer.
            clock.sleep(policy.baseBackoffMs);
        }
    }
}`, "support/agent.ts (as merged)"),
        p("Nó làm đúng những gì yêu cầu nói. Nó cũng dễ đọc: một comment ở mọi nhánh, một độ trễ cấu hình được, không crash khi tool lỗi. Các test bao phủ những trường hợp lập trình viên nghĩ tới - tool nào cũng trả lời - và chúng pass. Yêu cầu không bao giờ nói điều gì nên xảy ra khi một tool sẽ **không** trả lời, và code cũng không có câu trả lời cho điều đó."),

        h2("2. Đọc bằng chứng"),
        p("Audit log từ bài 2.3 ghi lại mọi lần thử tool. Với cuộc hội thoại trong sự cố, nhóm theo phút:"),
        code("sql", `
SELECT date_trunc('minute', started_at) AS minute, tool, error_code, count(*) AS attempts
FROM agent_tool_calls
WHERE run_id = 'support-9230'
GROUP BY 1, 2, 3
ORDER BY 1
LIMIT 4;

        minute        |       tool        | error_code  | attempts
----------------------+-------------------+-------------+---------
 2026-10-22 14:12:00  | get_refund_status | UNAVAILABLE |       18
 2026-10-22 14:13:00  | get_refund_status | UNAVAILABLE |       18
 2026-10-22 14:14:00  | get_refund_status | UNAVAILABLE |       18
 2026-10-22 14:15:00  | get_refund_status | UNAVAILABLE |       18`, "psql"),
        p("Mười tám lần thử mỗi phút, phút nào cũng vậy, suốt bốn mươi phút: một cỗ máy đều đặn, không phải một cỗ máy đang chật vật. Log lời gọi model giải thích nhịp điệu đó. Mỗi lời gọi mang kích thước của transcript được gửi đi, và kích thước đó không bao giờ đổi:"),
        code("text", `
run support-9230  model calls: 730  distinct transcript sizes: 1 (3 messages)
                  input tokens: 730 x 1 850 = 1 350 500   output tokens: 730 x 40
                  distinct proposals: 1  get_refund_status {"orderId":"o-1003"}`, "trace summary"),
        p("Ghép hai thứ lại. Tool throw, `catch` ngủ, và vòng lặp quay lại `model.next(transcript)` với transcript nó đã gửi. Model - đủ tất định ở temperature 0 - thấy cùng một cuộc hội thoại và đưa ra cùng một quyết định: gọi `get_refund_status`. Không gì trong vòng lặp đếm, không gì thay đổi, và lối ra duy nhất là một tool bắt đầu trả lời trở lại."),

        h2("3. Yêu cầu lẽ ra nên nói gì"),
        p("\"Thử lại cho tới khi có câu trả lời\" trộn lẫn ba thứ khác nhau. Hãy gỡ chúng ra trước khi viết bất kỳ dòng code nào:"),
        numbered([
            "**Thử lại một lời gọi tool** là việc của tầng tool. Nó không cần model: cùng lời gọi, cùng tham số, sau một độ trễ. Nó chỉ hợp lý với những lỗi có thể tự hết, và cần một số lần tối đa.",
            "**Hỏi lại model** chỉ hợp lý sau khi có điều gì đó thay đổi: một kết quả tool mới, kể cả một kết quả lỗi. Với cùng một transcript, đó không phải là thử lại; đó là trả tiền lần nữa cho cùng một quyết định.",
            "**Dừng** là quyết định vòng lặp phải đưa ra được mà không cần model và không cần tool: các giới hạn từ bài 3.1, các ngân sách từ bài 3.2, và một kết cục xác định - chuyển cho người xử lý - khi chúng kích hoạt.",
        ]),
        h3("Tạm thời hay vĩnh viễn: phân loại lỗi"),
        p("Các tool của agent hỗ trợ throw lỗi kèm một mã. Phân loại các mã cũng giống bài tập phân loại HTTP status để thử lại:"),
        bullets([
            "**Tạm thời - thử lại với backoff và số lần tối đa:** `TIMEOUT`, `UNAVAILABLE` (một 502, 503 hoặc 504 đằng sau tool), `RATE_LIMITED` (429; tôn trọng độ trễ thử lại nếu tool đưa ra). Cùng lời gọi đó có thể thành công sau một lát.",
            "**Vĩnh viễn - không thử lại:** `NOT_FOUND`, `INVALID_ARGS`, `FORBIDDEN`, `UNKNOWN_TOOL`. Cùng lời gọi nhận cùng câu trả lời. Đây là thông tin cho model: số đơn hàng sai, tham số không khớp schema, agent này không được hoàn tiền.",
        ]),
        p("Độ trễ thử lại tăng dần - ví dụ 500, 1.000, 2.000 ms - để một dịch vụ đang chật vật nhận ít request hơn khi nó chật vật càng lâu, và trong production bạn thêm jitter để hàng trăm cuộc hội thoại thất bại cùng một thời điểm không thử lại cùng một thời điểm. Bài tập bỏ jitter để đồng hồ giả cho ra thời gian chính xác."),
        h3("Đưa thất bại trở lại cho model"),
        p("Khi một lời gọi thất bại hẳn - một lỗi vĩnh viễn, hoặc một lỗi tạm thời sau lần thử lại cuối - model cần biết, trong transcript, như kết quả của lời gọi nó đã thực hiện:"),
        code("json", `
[
  { "role": "user", "content": "Where is my refund for o-1003? I am lan@example.com" },
  { "role": "assistant", "content": "call get_refund_status {\\"orderId\\":\\"o-1003\\"}" },
  { "role": "tool", "content": "error UNAVAILABLE: payments-api returned 503" }
]`, "transcript after a call that failed for good"),
        p("Giờ transcript đã thay đổi, và model có thể làm điều gì đó khác: trả lời \"hệ thống thanh toán không phản hồi, một người sẽ theo dõi tiếp\", hỏi người học một câu, hoặc thử một tool khác. Một lỗi vĩnh viễn cũng hoạt động như vậy: `error NOT_FOUND: order o-9999 not found` chính là thứ model cần để hỏi đúng số đơn hàng thay vì đoán. Hãy giữ thông báo ngắn và đúng sự thật; nó là dữ liệu cho model, không phải chỉ dẫn (bài 4.2 nói về output của tool cố tỏ ra là chỉ dẫn)."),
        callout("info", "Khi nào hoàn toàn không nên thử lại",
            "Tool ghi thì khác. Một lời gọi hoàn tiền bị timeout có thể đã được áp dụng: thử lại nó mà không có idempotency key có thể hoàn tiền hai lần. Tool chỉ đọc, như các tool trong bài này, có thể thử lại an toàn; một tool ghi cần một idempotency key hoặc không thử lại tự động (và, theo bài 4.1, cần được duyệt trước khi chạy)."),

        challenge("chal_quiz_aam_331"),

        h2("4. Giới hạn, và chuyển cho người xử lý thay vì timeout"),
        p("Phân loại và phản hồi sửa được các trường hợp phổ biến, nhưng model vẫn có thể khăng khăng. Với API thanh toán ngừng hoạt động một giờ, một model chỉ biết một cách trả lời câu hỏi hoàn tiền sẽ đề xuất `get_refund_status` lần nữa sau mỗi lỗi. Đó là phép kiểm tra lời gọi lặp lại từ bài 3.1, và đằng sau nó là giới hạn số bước và các ngân sách từ bài 3.2. Bất kỳ cái nào trong số đó cũng đã kết thúc sự cố trong vòng một phút."),
        p("Điều gì xảy ra khi chúng kích hoạt quan trọng không kém việc khi nào. Một lần chạy không thể hoàn thành không nên kết thúc thành một lỗi trong widget. Nó nên kết thúc bằng việc **chuyển cho người xử lý**: bàn giao cho một người, với đủ ngữ cảnh để người đó không phải đọc trace."),
        bullets([
            "**Vì sao nó dừng**: giới hạn đã kích hoạt (`repeated_call`, `max_steps`, một ngân sách) và sau bao nhiêu bước.",
            "**Lỗi cuối cùng**: `UNAVAILABLE: payments-api returned 503` cho nhân viên hỗ trợ biết, trong một dòng, rằng đây là sự cố ngừng dịch vụ chứ không phải một model bị bối rối.",
            "**Những gì đã thử và đã tìm thấy**: các kết quả dở dang (bài 3.1), id cuộc hội thoại và một link tới trace.",
            "**Những gì người học đã được báo**: phiên bản trung thực - \"Tôi không kết nối được hệ thống thanh toán; một người từ bộ phận thanh toán sẽ trả lời qua email\" - để việc theo dõi của con người khớp với nó.",
        ]),
        code("typescript", `
// what the help widget does with an escalation
if (outcome.status === "escalated") {
  await supportQueue.open({
    conversationId,
    summary: outcome.summary,      // e.g. "repeated_call after 4 steps; last error: UNAVAILABLE: ..."
    priority: outcome.summary.includes("UNAVAILABLE") ? "outage" : "normal",
  });
  return "I could not finish this one myself. A person from support has your question and will reply by email.";
}`, "support/widget.ts"),
        p("Chuyển cho người xử lý là một kết cục bình thường, với metric riêng. Số lần chuyển tăng vọt với `UNAVAILABLE` là lỗi cuối là một tín hiệu sự cố ngừng dịch vụ, thường nhanh hơn cả cảnh báo của chính dependency. Trên nhiều cuộc hội thoại, một **circuit breaker** ở tầng tool đi thêm một bước: sau nhiều lần thất bại, nó ngừng gọi API thanh toán cho mọi người trong một thời gian ngắn và thất bại ngay, để một nghìn cuộc hội thoại không mỗi cuộc tiêu hết lượt thử lại của mình vào một dịch vụ đang chết."),

        h2("5. Review agent loop do AI viết"),
        p("Trợ lý không viết code tồi; nó viết code cho yêu cầu nó nhận được, và không ai kiểm thử trường hợp yêu cầu bỏ sót. Khi review một vòng lặp do trợ lý viết, hãy đọc để tìm những điều sau:"),
        numbered([
            "**Vòng lặp nào cũng có một giới hạn bạn gọi tên được.** `for (;;)` và `while (true)` cần một giới hạn số bước bên trong không phụ thuộc vào model hay vào việc tool thành công.",
            "**Mọi `catch` hoặc thử lại với số lần tối đa, hoặc đưa lỗi ra ngoài.** Một catch chỉ ngủ hoặc log rồi tiếp tục là một vòng lặp đang chờ một sự cố ngừng dịch vụ.",
            "**Transcript thay đổi giữa hai lời gọi model.** Nếu một nhánh có thể tới `model.next(transcript)` hai lần với cùng một transcript, nó trả tiền hai lần cho một quyết định.",
            "**Lỗi được phân loại.** Tìm danh sách các mã được thử lại. \"Thử lại với mọi lỗi\" sẽ thử lại NOT_FOUND và FORBIDDEN, và với thao tác ghi nó có thể lặp lại một tác dụng phụ.",
            "**Yêu cầu test với tool thất bại.** Một tool giả luôn thất bại, một cái thất bại cách một lần gọi, và một model tự lặp lại. Nếu thay đổi tới mà không có chúng, hãy viết chúng trước khi duyệt.",
        ]),

        h2("6. Bài tập: làm vòng lặp dừng lại"),
        p("Thử thách chứa `runSupportAgent` của trợ lý, ba tool hỗ trợ chỉ đọc và một tool ghi mà agent không được dùng, một kế hoạch lỗi cho mỗi test (một tool có thể luôn thất bại, thất bại cách một lần thử, hoặc thất bại n lần thử đầu tiên), một đồng hồ giả, và một model giả hành xử như model trong sự cố: được hỏi lại với transcript không đổi, nó trả về cùng một lượt; nó chỉ chuyển sang lượt kế tiếp khi transcript đã thay đổi. Chính sách agent của nhóm - số bước tối đa, cùng lời gọi liên tiếp, số lần thử lại và độ trễ cơ sở - được truyền vào. Các test công khai, trong đó tool nào cũng trả lời, pass trên code của trợ lý; các test ẩn mang tới sự cố ngừng dịch vụ."),
        challenge("chal_coding_aam_332"),

        h2("7. Cách kiểm chứng bản sửa"),
        bullets([
            "**Chèn lỗi trong unit test.** Một tầng tool giả với kế hoạch lỗi cho từng tool làm mọi kiểu thất bại tái hiện được trong vài mili giây: luôn thất bại, chập chờn, input sai vĩnh viễn, cộng với một model tự lặp lại.",
            "**Khẳng định chi phí, không chỉ kết cục.** Số lời gọi model, số lần thử tool và thời gian đã trôi qua trên đồng hồ giả bắt được các phiên bản tinh vi của bug này: một vòng lặp có dừng, nhưng sau khi hỏi lại model mỗi lần thất bại hoặc ngủ cùng một độ trễ mọi lần.",
            "**Diễn tập sự cố trên staging.** Trỏ tool thanh toán tới một endpoint trả về 503 và chạy một cuộc hội thoại hoàn tiền: nó phải chuyển cho người xử lý trong ngân sách thời gian, với sự cố ngừng dịch vụ có trong bản tóm tắt.",
            "**Dashboard.** Lỗi tool theo mã và theo kết quả thử lại, số lần chuyển cho người xử lý theo lý do và theo lỗi cuối, và số lời gọi model mỗi cuộc hội thoại. Sự cố lẽ ra đã hiện ra là một cuộc hội thoại với hàng trăm lời gọi model và một kích thước transcript duy nhất.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Thử lại qua model.** Khối catch quay lại `model.next` với transcript không đổi. Cách nhận ra: một nhánh từ `catch` tới lời gọi model kế tiếp mà không thêm gì.",
            "**Thử lại lỗi vĩnh viễn.** NOT_FOUND được thử lại ba lần với ba độ trễ. Cách nhận ra: một điều kiện thử lại nhìn vào số lần thử nhưng không nhìn vào lỗi.",
            "**Nuốt lỗi cuối cùng.** Sau lần thử lại cuối, lỗi được log nhưng không đưa cho model, nên nó đề xuất cùng lời gọi đó. Cách nhận ra: transcript có một lời gọi của assistant mà không có kết quả tool nào theo sau.",
            "**Độ trễ cố định.** `sleep(500)` trước mọi lần thử lại giữ áp lực không đổi lên một dịch vụ vốn đã chết. Cách nhận ra: độ trễ không phụ thuộc vào số lần thử lại.",
            "**Dừng mà không chuyển cho người xử lý.** Vòng lặp giờ đã kết thúc, nhưng bằng một exception hoặc một câu trả lời rỗng, và không ai theo dõi tiếp. Cách nhận ra: không có kiểu kết cục nào cho \"một người cần tiếp quản\".",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "\"Thử lại cho tới khi chạy được\" không có lối ra: hãy thử lại lỗi tool tạm thời ở tầng tool với backoff và số lần tối đa, không bao giờ thử lại lỗi vĩnh viễn.",
            "Chỉ hỏi lại model sau khi transcript đã thay đổi; một lời gọi thất bại hẳn quay lại model dưới dạng một kết quả lỗi để nó đổi hướng.",
            "Giới hạn vòng lặp bằng các giới hạn và ngân sách của chương này, và biến một lần chạy không thể hoàn thành thành việc chuyển cho người xử lý kèm bản tóm tắt: lý do, số bước và lỗi cuối.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Anthropic: Building effective agents (dữ liệu thực tế từ môi trường ở mỗi bước, điều kiện dừng, điểm kiểm tra của con người) - anthropic.com/engineering/building-effective-agents",
            "OWASP Top 10 for LLM Applications 2025: LLM10 Unbounded Consumption - owasp.org/www-project-top-10-for-large-language-model-applications",
            "RFC 9110, HTTP Semantics: 503 Service Unavailable và Retry-After; RFC 6585: 429 Too Many Requests",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Tìm mọi khối catch trong vòng lặp và tầng tool của agent của bạn, và viết cạnh mỗi khối những mã lỗi nó thử lại, bao nhiêu lần và sau những độ trễ nào, và model thấy gì khi nó bỏ cuộc. Rồi thêm một circuit breaker cho một tool: sau năm lần thất bại trong 30 giây, thất bại ngay trong 30 giây với UNAVAILABLE, và viết test dùng đồng hồ giả chứng minh nó mở và đóng."),
    ],
});
