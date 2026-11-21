// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Giới hạn số bước & điều kiện dừng",
    description:
        "Một câu hỏi về hoàn tiền đã giữ agent hỗ trợ của CodeDev bận rộn suốt 212 bước, vì vòng lặp của nó chỉ có đúng một lối ra: một câu trả lời cuối từ model. Bạn sẽ học bốn điều kiện dừng mà agent loop nào cũng cần - giới hạn số bước, kiểm tra lời gọi lặp lại trên tham số đã chuẩn hóa, kiểm tra không tiến triển với định nghĩa chính xác về tiến triển, và một câu trả lời cuối thực sự - cách chọn các con số từ trace của chính bạn, và cách dừng với một lý do và một kết quả dở dang thay vì một lần timeout.",

    scenario: {
        role: "Kỹ sư backend phụ trách agent hỗ trợ của CodeDev",
        problem:
            "Thứ Hai, agent hỗ trợ đứng sau widget trợ giúp của https://app.codedev.test hiện biểu tượng đang tải gần bốn phút cho một người học hỏi \"Tôi còn hoàn tiền được những đơn hàng nào?\". Audit log của cuộc hội thoại đó có 212 lời gọi tool. Sau ba bước đầu, model cứ luân phiên giữa get_order cho o-1001 và get_order cho o-1003, lần nào cũng nhận lại hai câu trả lời như cũ. Lần chạy chỉ kết thúc khi HTTP request từ widget timeout, nên người học nhận được \"Đã có lỗi xảy ra\", hai câu trả lời agent đã tìm ra bị vứt bỏ, và không ai được báo vì sao lần chạy dừng.",
    },

    content: [
        h2("1. Sự cố: một vòng lặp chỉ có một lối ra"),
        p("Agent loop từ bài 1.3 ngắn, và đó là điểm mạnh của nó. Nó hỏi model lượt kế tiếp, chạy tool mà model yêu cầu, thêm kết quả vào transcript rồi hỏi lại:"),
        code("typescript", `
// support/agent.ts - the loop that shipped
export async function runAgent(question: string, model: Model, tools: ToolRegistry) {
  const transcript: Message[] = [{ role: "user", content: question }];
  for (;;) {
    const turn = await model.next(transcript, tools.describe());
    if ("final" in turn) return { answer: turn.final };          // the only way out
    const result = await tools.call(turn.toolCall);
    transcript.push({ role: "assistant", toolCall: turn.toolCall }, { role: "tool", content: result });
  }
}`, "agent.ts (as shipped)"),
        p("Lối ra duy nhất là model tự quyết định nó đã xong. Phần lớn thời gian nó làm vậy. Khi nó không làm - vì một câu trả lời của tool làm nó bối rối, vì nó không chắc \"có thể hoàn tiền\" nghĩa là gì, vì các tool hoàn toàn không trả lời được câu hỏi - không gì trong code kết thúc lần chạy. Một thứ bên ngoài làm việc đó: một HTTP timeout, một lần khởi động lại tiến trình, một cảnh báo ngân sách. Những thứ đó dừng lần chạy mà không có lý do và vứt bỏ những gì agent đã tìm ra."),
        p("Một vòng lặp gọi model vẫn là một vòng lặp. Nó cần đúng thứ mà mọi `while` trong code production đều cần: một giới hạn bạn nói ra được, và một kết cục xác định cho từng cách nó có thể kết thúc."),

        h2("2. Đọc bằng chứng"),
        p("Bài 2.3 cho mỗi lời gọi tool một bản ghi audit với run id, bước, tool, tham số và hash của kết quả. Như vậy là đủ để thấy agent đã làm gì mà không phải đọc tay 212 dòng:"),
        code("sql", `
SELECT step, tool, args::text, result_hash
FROM agent_tool_calls
WHERE run_id = 'support-8812'
ORDER BY step
LIMIT 8;

 step | tool        | args                            | result_hash
------+-------------+---------------------------------+------------
    1 | find_orders | {"email": "lan@example.com"}    | 9c1e...
    2 | get_order   | {"orderId": "o-1001"}           | 41aa...
    3 | get_order   | {"orderId": "o-1003"}           | d07b...
    4 | get_order   | {"orderId": "o-1001"}           | 41aa...
    5 | get_order   | {"orderId": "o-1003"}           | d07b...
    6 | get_order   | {"orderId": "o-1001"}           | 41aa...
    7 | get_order   | {"orderId": "o-1003"}           | d07b...
    8 | get_order   | {"orderId": "o-1001"}           | 41aa...`, "psql"),
        p("Hai con số tóm tắt một lần chạy tốt hơn độ dài của nó: nó đã thực hiện bao nhiêu lời gọi **khác nhau** và nhận về bao nhiêu kết quả **khác nhau**. Một lần chạy khỏe mạnh có số kết quả khác nhau xấp xỉ số bước. Lần này có 212 bước và 3 kết quả khác nhau:"),
        code("sql", `
SELECT run_id,
       count(*)                                AS steps,
       count(DISTINCT tool || args::text)      AS distinct_calls,
       count(DISTINCT result_hash)             AS distinct_results
FROM agent_tool_calls
WHERE started_at > now() - interval '7 days'
GROUP BY run_id
HAVING count(*) > 20
ORDER BY steps DESC;

    run_id     | steps | distinct_calls | distinct_results
---------------+-------+----------------+-----------------
 support-8812  |   212 |              3 |                3
 support-8790  |    41 |             38 |               35
 support-8655  |    23 |              4 |                2`, "psql"),
        p("Dòng thứ hai là một lần chạy dài nhưng hiệu quả: gần như bước nào cũng học được điều gì đó. Dòng thứ nhất và thứ ba bị kẹt. Truy vấn này cũng là điểm khởi đầu cho các giới hạn của bạn: nó cho bạn biết các lần chạy thật, thành công cần bao nhiêu bước."),

        h2("3. Bốn điều kiện dừng, và mỗi cái bắt được gì"),
        p("Mỗi điều kiện dưới đây bắt một kiểu thất bại khác nhau. Không cái nào thay thế được các cái còn lại."),
        h3("Số bước tối đa: lớp chặn cuối"),
        p("Trước mỗi lời gọi model, kiểm tra lần chạy đã dùng bao nhiêu bước. Đây là điều kiện duy nhất giới hạn vòng lặp bất kể model làm gì, nên nó phải luôn có mặt. Hãy chọn nó từ dữ liệu, không theo cảm tính: lấy số bước của các lần chạy thành công trong một tuần, nhìn các percentile cao, và đặt giới hạn cao hơn chúng một khoảng thoải mái. Nếu 99% lần chạy có câu trả lời cần tối đa 9 bước, giới hạn 15 hoặc 20 không tốn gì với lưu lượng bình thường mà vẫn dừng một lần chạy bị kẹt trong vài giây thay vì vài phút."),
        h3("Lời gọi lặp lại: cùng câu hỏi, thêm lần nữa"),
        p("Nếu model đề xuất đúng lời gọi nó vừa thực hiện, nó sẽ nhận đúng câu trả lời cũ (với tool chỉ đọc). Hai lần liên tiếp có thể hợp lệ - model có thể không tin một kết quả, hoặc tool có thể trả về dữ liệu mới hơn - nên hãy đếm số đề xuất giống hệt liên tiếp và dừng ở một con số nhỏ, trước khi chạy tool lần nữa."),
        p("\"Giống hệt\" cần cẩn thận. Model viết tham số dưới dạng JSON, và không gì hứa hẹn thứ tự key ổn định: `{\"userId\":\"u-42\",\"courseId\":\"sql-basics\"}` và `{\"courseId\":\"sql-basics\",\"userId\":\"u-42\"}` là cùng một câu hỏi. Hãy so một dạng **chuẩn hóa** của tham số: key của object được sắp xếp ở mọi cấp, mảng giữ nguyên thứ tự, rồi chuyển thành chuỗi cùng với tên tool. So output `JSON.stringify` thô sẽ lặng lẽ bỏ sót đúng trường hợp mà nó được viết ra để bắt."),
        h3("Không tiến triển: vẫn chạy, nhưng không học được gì"),
        p("Lần chạy trong sự cố chưa bao giờ lặp một lời gọi hai lần liên tiếp: nó luân phiên. Kiểm tra lời gọi lặp lại bỏ sót các chu trình như A, B, A, B hoặc A, B, C, A, B, C. Điểm chung của tất cả là kết quả không còn mới. Vì vậy hãy định nghĩa tiến triển một cách rõ ràng và đếm số bước không có nó:"),
        bullets([
            "**Một kết quả mới**: tool trả về một văn bản (hoặc một hash kết quả) chưa từng thấy trong lần chạy này. Đơn giản, rẻ, và bắt được chu trình ở mọi độ dài. Đây là định nghĩa dùng trong bài tập.",
            "**Một lời gọi mới**: tên và tham số đã chuẩn hóa chưa được dùng trước đó. Yếu hơn - một model có thể hỏi o-2001, o-2002, o-2003... mãi mãi, lời gọi nào cũng mới, kết quả nào cũng là \"not found\".",
            "**Một tín hiệu nghiệp vụ**: một order id mới, một sự kiện mới được thêm vào bộ nhớ làm việc. Chính xác hơn, nhiều code hơn, và phải được bảo trì cùng với các tool.",
        ]),
        p("Hãy viết định nghĩa ra ngay cạnh giới hạn. \"Không tiến triển trong 3 bước\" chẳng có nghĩa gì cho tới khi bạn nói tiến triển là gì, và nếu không thì hai kỹ sư sẽ cài đặt hai phép kiểm tra khác nhau."),
        h3("Một câu trả lời cuối thực sự"),
        p("Vòng lặp đã đưa lên coi mọi `final` là thành công, kể cả một chuỗi rỗng hay một lượt mà parser không đọc được. Output của model là dữ liệu cần parse, không phải một kiểu bạn có thể tin: hãy kiểm tra câu trả lời cuối là một chuỗi không rỗng và một lời gọi tool có tên. Bất cứ thứ gì khác đều không phải câu trả lời và kết thúc lần chạy với lý do riêng của nó, để nó hiện ra trong metric thay vì thành một message trống trong widget."),
        callout("info", "Khi bạn không cần những thứ này",
            "Một workflow cố định (bài 1.1) - phân loại ticket, tra cứu đơn hàng, soạn câu trả lời - có số bước đã biết và không cần những thứ này: giới hạn của nó chính là code. Điều kiện dừng là cái giá của việc để model chọn bước kế tiếp. Nếu bạn thấy mình đang tinh chỉnh giới hạn cho một luồng lúc nào cũng chạy cùng ba tool, đó là dấu hiệu nó nên là một workflow."),

        challenge("chal_quiz_aam_311"),

        h2("4. Dừng với một lý do và một kết quả dở dang"),
        p("Chạm giới hạn không phải là crash. Đó là một trong các kết cục sản phẩm phải xử lý, và vòng lặp nên trả về nó như mọi kết cục khác: một **lý do** (điều kiện nào đã kích hoạt), **số bước**, và một **kết quả dở dang** - những gì agent đã tìm ra. Trong sự cố, agent đã tìm thấy cả hai đơn hàng và trạng thái của chúng trong ba bước đầu; một lần dừng vài bước sau đó, kèm các kết quả này, đã có thể giúp widget nói được điều gì đó hữu ích."),
        code("typescript", `
type StopReason = "final" | "max_steps" | "repeated_call" | "no_progress" | "no_final_answer";
type RunResult = { reason: StopReason; steps: number; answer: string | null; partial: string[] };

// What the help widget does with each outcome
function toReply(result: RunResult): string {
  if (result.reason === "final" && result.answer) return result.answer;
  if (result.partial.length === 0) return "I could not find an answer. A support person will reply by email.";
  return [
    "I could not finish, but this is what I found:",
    ...result.partial.map((fact) => "- " + fact),
    "A support person will check the rest and reply by email.",
  ].join("\\n");
}`, "support/reply.ts"),
        p("Lý do cũng được đưa vào metric. Một bộ đếm số lần chạy theo lý do dừng là dashboard agent hữu ích nhất: tỷ lệ `max_steps` hoặc `no_progress` tăng sau một thay đổi prompt hay tool là một hồi quy bạn thấy được ngay trong ngày, rất lâu trước khi người học phàn nàn."),
        code("text", `
agent_runs_total{agent="support", reason="final"}            9 412
agent_runs_total{agent="support", reason="no_progress"}         61
agent_runs_total{agent="support", reason="repeated_call"}       38
agent_runs_total{agent="support", reason="max_steps"}            7
agent_runs_total{agent="support", reason="no_final_answer"}      3`, "metrics, last 7 days"),

        h2("5. Bài tập: bốn lối ra cho runAgent"),
        p("Trong thử thách, bạn nhận vòng lặp của agent hỗ trợ với một lối ra duy nhất, ba tool chỉ đọc không bao giờ throw (một vấn đề trả về dưới dạng kết quả bắt đầu bằng `error:`), và một model giả chạy lại một kịch bản và lặp lại lượt cuối khi hết kịch bản - một model bị kẹt, theo yêu cầu. Thứ tự là quan trọng, nên hãy quyết định nó trước khi viết code:"),
        numbered([
            "**Trước lời gọi model**: ngân sách bước đã dùng hết chưa?",
            "**Khi lượt tới**: đó là một câu trả lời cuối dùng được, một lời gọi tool dùng được, hay không phải cả hai? Nó có phải là cùng lời gọi với bước trước, lần thứ K không?",
            "**Sau khi tool chạy**: kết quả có mới không? Nếu không, đã bao nhiêu kết quả liên tiếp không mới?",
        ]),
        p("Test runner in ra lý do, số bước, câu trả lời và kết quả dở dang của mỗi lần chạy theo kịch bản, để từng điều kiện hiện ra riêng. Các test ẩn gồm những object tham số có key theo thứ tự khác, những chu trình không bao giờ lặp một lời gọi hai lần liên tiếp, và những lượt sai định dạng."),
        challenge("chal_coding_aam_312"),

        h2("6. Cách kiểm chứng điều kiện dừng"),
        bullets([
            "**Mỗi điều kiện một lần chạy theo kịch bản.** Một model giả chạy lại kịch bản làm mọi lần dừng tái hiện được: một model không bao giờ dừng, một model luân phiên hai lời gọi, một model gửi `{ \"final\": \"\" }`. Khẳng định lý do và số bước, không chỉ là lần chạy đã kết thúc.",
            "**Một test ở mỗi biên.** Một câu trả lời cuối đúng ở bước cuối cùng được phép phải được chấp nhận; một lời gọi tool ở đó không được chạy thêm bước nào. Lỗi lệch một trong giới hạn là bug phổ biến nhất và rẻ nhất để kiểm thử.",
            "**Chạy lại trace thật.** Biến một lần chạy bị kẹt trong audit log (như support-8812) thành một kịch bản và giữ nó làm bài kiểm thử hồi quy.",
            "**Theo dõi metric lý do dừng.** Sau khi triển khai giới hạn mới, tỷ lệ `final` không được giảm. Nếu giảm, các giới hạn đang cắt những lần chạy lẽ ra đã thành công: so số bước của các lần chạy đó với percentile bạn đã chọn.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chỉ có giới hạn số bước tối đa.** Nó giới hạn vòng lặp nhưng để một lần chạy bị kẹt đốt hết mọi bước được phép. Cách nhận ra: các lần chạy dừng đúng ở giới hạn với rất ít kết quả khác nhau.",
            "**So JSON thô của tham số.** Thứ tự key khác nhau giữa các lượt và kiểm tra lời gọi lặp lại không bao giờ kích hoạt. Cách nhận ra: một trace có cùng tham số theo thứ tự khác, ba lần liên tiếp, mà không dừng.",
            "**\"Không tiến triển\" mà không có định nghĩa.** Phép kiểm tra rốt cuộc so tên tool, hoặc không bao giờ đặt lại. Cách nhận ra: hỏi tác giả cái gì được tính là tiến triển; nếu câu trả lời không nằm trong code cạnh giới hạn, nó chưa được định nghĩa.",
            "**Coi mọi final là thành công.** Một final rỗng hoặc không parse được tới tay người học thành một message trống. Cách nhận ra: `if (\"final\" in turn) return` mà không kiểm tra giá trị.",
            "**Throw khi chạm giới hạn.** Lần chạy kết thúc thành lỗi, kết quả dở dang bị mất và lý do dừng vắng mặt trong metric. Cách nhận ra: `throw new Error(\"too many steps\")` bên trong vòng lặp.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một agent loop cần một giới hạn không phụ thuộc vào model: giới hạn số bước chọn từ số bước của các lần chạy thành công thật.",
            "Lần chạy bị kẹt có hai dạng: cùng lời gọi thêm lần nữa (so tham số đã chuẩn hóa, liên tiếp) và các chu trình không mang lại gì mới (đếm số bước không tiến triển, với tiến triển được định nghĩa trong code).",
            "Mọi lần dừng trả về một lý do, một số bước và một kết quả dở dang, để sản phẩm trả lời trung thực và metric cho thấy điều kiện nào kích hoạt.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Anthropic: Building effective agents (agent cần điều kiện dừng như số vòng lặp tối đa) - anthropic.com/engineering/building-effective-agents",
            "OWASP Top 10 for LLM Applications 2025: LLM10 Unbounded Consumption - owasp.org/www-project-top-10-for-large-language-model-applications",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy truy vấn kết quả khác nhau ở mục 2 trên audit log của agent của bạn (hoặc trên trace của một tuần). Chọn một giới hạn số bước từ số bước của các lần chạy kết thúc bằng câu trả lời cuối, viết ra định nghĩa tiến triển của bạn, và biến ba lần chạy bị kẹt dài nhất thành bài kiểm thử hồi quy theo kịch bản cho vòng lặp của bạn."),
    ],
});
