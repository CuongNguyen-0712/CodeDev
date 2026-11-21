// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Ngân sách token & thời gian",
    description:
        "Một cuộc hội thoại hỗ trợ tốn hơn cả trăm cuộc bình thường, và phép kiểm tra ngân sách lẽ ra phải chặn nó lại chạy sau mỗi lời gọi, nên nó chỉ nhận ra khi tiền đã tiêu xong. Bạn sẽ học chi phí của một agent đến từ đâu, cách đặt ngân sách token, chi phí, thời gian thực tế (wall time) và số lời gọi tool cho mỗi phiên và cho mỗi người dùng mỗi ngày, cách kiểm tra trước mỗi lời gọi bằng một ước tính không thể bị vượt, và cách báo cáo phần còn lại và giới hạn nào đã dừng lần chạy.",

    scenario: {
        role: "Kỹ sư backend phụ trách agent hỗ trợ của CodeDev",
        problem:
            "Dashboard tài chính cho các tính năng AI của https://app.codedev.test cho thấy một cuộc hội thoại hỗ trợ tốn hơn cả trăm cuộc bình thường. Một người học dán một log CI dài vào widget trợ giúp và hỏi vì sao bài nộp của họ thất bại. Mỗi bước của agent gửi lại toàn bộ transcript, kể cả log, và phép kiểm tra ngân sách phiên - \"if (used > budget) stop\" sau mỗi lời gọi - chỉ kích hoạt khi phiên đã vượt xa giới hạn. Cũng người học đó mở thêm mười một cuộc hội thoại trong buổi chiều, mỗi cuộc với một ngân sách phiên mới. Không gì giới hạn cả ngày, giới hạn thời gian mỗi phiên hoàn toàn không được áp dụng, và tool tìm kiếm, vốn có hạn mức trả phí riêng, bị gọi 40 lần trong một phiên.",
    },

    content: [
        h2("1. Sự cố: một ngân sách bị kiểm tra quá muộn"),
        p("Agent hỗ trợ có một ngân sách. Nó trông như thế này:"),
        code("typescript", `
// support/agent.ts - the budget as shipped
let used = 0;
for (;;) {
  const res = await model.call({ model: "large", messages: transcript, maxOutputTokens: 1000 });
  used += res.usage.inputTokens + res.usage.outputTokens;
  if (used > SESSION_TOKEN_BUDGET) return stop("budget");     // checked after the call
  // ...run the tool, append the result, loop...
}`, "agent.ts (as shipped)"),
        p("Phép kiểm tra trung thực về những gì đã xảy ra, nhưng nó không quyết định gì cả. Nó chạy sau khi token đã tiêu, nên điều duy nhất nó làm được là chặn lời gọi **kế tiếp**. Phiên vượt bao xa phụ thuộc vào kích thước lời gọi cuối, và trong cuộc hội thoại này các lời gọi cuối là lớn nhất."),
        p("Nó cũng chỉ đo một trong bốn thứ. Token không phải là tiền (input và output có giá khác nhau, và các model có giá khác nhau), phiên không có giới hạn thời gian, một tool trả phí không có giới hạn số lời gọi, và một ngân sách phiên không nói gì về một người học mở mười hai phiên."),

        h2("2. Đọc bằng chứng"),
        p("Agent log mức sử dụng mà API của model trả về cùng mỗi response. Sắp xếp theo bước, phiên cho thấy tiền đã đi đâu:"),
        code("sql", `
SELECT step, model, input_tokens, output_tokens, cost_micros, elapsed_ms
FROM agent_model_calls
WHERE session_id = 'support-9107'
ORDER BY step;

 step | model | input_tokens | output_tokens | cost_micros | elapsed_ms
------+-------+--------------+---------------+-------------+-----------
    1 | large |       31 240 |           310 |      98 370 |      4 100
    2 | large |       31 820 |           420 |     101 760 |      8 900
    3 | large |       32 610 |           380 |     103 530 |     13 400
  ...
   17 | large |       44 950 |           610 |     144 000 |     81 200`, "psql (example prices: input 3, output 15 micro-USD per token)"),
        p("Có hai điều nổi bật. **Input** tăng sau mỗi bước, vì mỗi lời gọi gửi lại toàn bộ transcript: câu hỏi, log được dán, mọi lời gọi tool và mọi kết quả. Và input chiếm phần lớn: 31.240 token input so với vài trăm token output mỗi bước. Chi phí của một lần chạy agent không phải là \"token mỗi bước nhân số bước\"; nó là tổng của một input ngày càng lớn, đó là lý do các lần chạy dài trở nên đắt nhanh hơn là trở nên dài."),
        p("Nhóm theo người học và ngày, lỗ hổng thứ hai hiện ra:"),
        code("sql", `
SELECT user_id, date_trunc('day', started_at) AS day,
       count(DISTINCT session_id) AS sessions, sum(cost_micros) AS cost_micros
FROM agent_model_calls
GROUP BY 1, 2
ORDER BY cost_micros DESC
LIMIT 3;`, "psql"),

        h2("3. Bốn ngân sách, và vì sao mỗi cái tồn tại"),
        bullets([
            "**Token** giới hạn khối lượng công việc, và là đơn vị đo context window và rate limit. Đếm input và output riêng: chúng có giá khác nhau và tăng khác nhau.",
            "**Chi phí** là thứ bộ phận tài chính quan tâm, và nó không tỷ lệ thuận với token: output thường đắt gấp nhiều lần input, và một model lớn đắt gấp nhiều lần một model nhỏ. Giữ một bảng giá theo model trong config, kèm ngày bạn chép nó từ trang giá của nhà cung cấp.",
            "**Thời gian thực** là thứ người học cảm nhận. Một lần chạy rẻ nhưng mất bốn phút vẫn là thất bại trong một widget trợ giúp. Hãy đo nó bằng một đồng hồ (đồng hồ giả trong test), không phải bằng cách cộng các độ trễ được báo cáo.",
            "**Số lời gọi theo từng tool** bảo vệ những gì đứng sau tool: một dịch vụ tìm kiếm có hạn mức trả phí, một API nội bộ có rate limit, một tool ghi chỉ nên chạy tối đa một lần. Một con số \"lời gọi tool\" chung không diễn đạt được \"tìm kiếm tối đa 3 lần, tra cứu đơn hàng bao nhiêu lần cũng được\".",
        ]),
        p("Mỗi ngân sách tồn tại **theo phiên** (một cuộc hội thoại) và một số còn tồn tại **theo người dùng mỗi ngày**. Ngân sách phiên giới hạn một lần chạy; ngân sách ngày giới hạn một người, người có thể mở bao nhiêu phiên tùy UI cho phép. Khóa học tiên quyết, Node.js AI Engineering, đã xây một ngân sách ngày cho mỗi người học với các lời gọi model đơn lẻ, gồm cả việc chọn ranh giới ngày; ở đây cùng ý tưởng đó phải đúng trên nhiều lời gọi của nhiều phiên agent."),
        callout("info", "Khi nào một bộ theo dõi ngân sách là thừa",
            "Một tính năng thực hiện đúng một lời gọi model cho mỗi request cần một mức trần maxOutputTokens trên lời gọi đó, một timeout, và có thể một hạn mức ngày cho mỗi người dùng: không cần bộ theo dõi. Một workflow cố định với ba bước đã biết có thể tính chi phí trước. Bộ theo dõi xứng đáng với code của nó khi một model quyết định có bao nhiêu lời gọi."),

        h2("4. Kiểm tra trước lời gọi, bằng một ước tính không thể bị vượt"),
        p("Để dừng **trước** khi vượt ngân sách, bạn cần biết chi phí của lời gọi kế tiếp trước khi thực hiện nó. Bạn biết chính xác một nửa và có thể chặn trên nửa còn lại:"),
        bullets([
            "**Token input đã biết trước khi gửi.** Bạn sắp gửi chúng. Đếm chúng bằng endpoint đếm token của nhà cung cấp hoặc một tokenizer cho model; nếu số đếm của bạn là xấp xỉ, hãy cộng thêm một biên an toàn.",
            "**Token output bị chặn bởi mức trần bạn gửi.** API của model nào cũng cho bạn đặt số token output tối đa; model dừng ở đó. Mức trần là cận trên của bạn.",
            "**Chi phí suy ra từ cả hai và bảng giá.** Một model không xác định thì không có giá, nên câu trả lời an toàn duy nhất là từ chối lời gọi (fail closed), không đoán.",
        ]),
        code("typescript", `
// prices: USD per million tokens, which is the same number as micro-USD per token
const PRICES = { small: { input: 1, output: 4 }, large: { input: 3, output: 15 } };   // example numbers
const MAX_OUTPUT_TOKENS = 1000;

const price = PRICES.large;
const inputTokens = countTokens(transcript);                 // 4 500, known before the call
const estimatedCost = inputTokens * price.input + MAX_OUTPUT_TOKENS * price.output;
//                    4 500 * 3 + 1 000 * 15 = 28 500 micro-USD, the most this call can cost

if (session.costMicros + estimatedCost > limits.maxCostMicros) {
  return stop("max_cost");        // decided before anything is spent
}`, "estimate before the call"),
        p("Vì ước tính là một cận trên, ngân sách được giữ ngay từ cấu trúc: nếu phép kiểm tra qua, kể cả trường hợp xấu nhất cũng vừa. Cái giá là phép kiểm tra đôi khi từ chối một lời gọi lẽ ra đã vừa, vì model sẽ viết ít hơn mức trần. Đó là sự đánh đổi bạn muốn. Để ít từ chối hơn, hãy hạ mức trần output cho các bước chỉ cần câu trả lời ngắn (chọn tool kế tiếp hiếm khi cần 1.000 token), hoặc chuyển sang model nhỏ hơn khi gần hết ngân sách. Đừng ước tính output từ giá trị trung bình: một ước tính từ trung bình là quá thấp cho mọi câu trả lời dài hơn trung bình."),
        h3("Thời gian thì khác"),
        p("Bạn không thể đặt trần cho thời gian model chạy theo cách bạn đặt trần cho output của nó. Bộ theo dõi kiểm tra thời gian đã trôi qua cộng với ước tính cho một lời gọi (ví dụ độ trễ p95 từ metric của bạn), để một phiên không bắt đầu một lời gọi mà có lẽ nó không hoàn thành được. Để giới hạn thời gian thành giới hạn cứng, hãy cho chính lời gọi một hạn chót: truyền thời gian còn lại của phiên làm timeout của nó (`AbortSignal.timeout(remainingMs)` với các SDK dựa trên fetch), để một lời gọi chậm bị cắt ở giới hạn thay vì chạy quá nó."),
        h3("Thứ tự kiểm tra và lý do dừng"),
        p("Khi nhiều giới hạn cùng bị vượt một lúc, hãy báo một cái, luôn cùng một cái: cố định một thứ tự (ví dụ token, chi phí, chi phí ngày, thời gian) và trả về giới hạn đầu tiên thất bại. Lý do dừng được dùng cho câu trả lời gửi người học và cho metric, và một lý do thay đổi theo thứ tự đánh giá là nhiễu ở cả hai chỗ."),

        challenge("chal_quiz_aam_321"),

        h2("5. Ngân sách ngày cho mỗi người dùng qua nhiều phiên"),
        p("Một ngân sách ngày thuộc về cặp (người dùng, ngày), không thuộc về một phiên. Bộ theo dõi giữ nó trong một map có key là cả hai, cộng chi phí thực của mọi lời gọi vào đó, và kiểm tra nó trước mọi lời gọi cùng với các ngân sách phiên. Một phiên mới đặt lại các bộ đếm phiên và để nguyên mức chi tiêu ngày; một ngày mới bắt đầu từ 0."),
        bullets([
            "**Ngày nào?** Quyết định một lần và viết ra: ngày UTC, hay ngày theo giờ địa phương của người học. Bộ phận thanh toán và hỗ trợ phải trả lời được \"vì sao tôi bị chặn lúc 7 giờ sáng?\" từ cùng một quy tắc.",
            "**Nó nằm ở đâu?** Trong một tiến trình cho một instance, một `Map` là đủ. Với nhiều instance API, mức chi tiêu phải nằm trong một kho dùng chung (một dòng database hoặc một bộ đếm Redis cho mỗi người dùng và ngày), nếu không mỗi instance sẽ áp dụng bản sao ngân sách riêng của nó.",
            "**Các phiên đồng thời.** Hai phiên của cùng một người dùng có thể cùng qua phép kiểm tra tại cùng một thời điểm và cùng chi tiêu. Cách sửa thông thường là **giữ chỗ** khoản ước tính khi phép kiểm tra qua và **quyết toán** nó theo chi phí thực sau lời gọi. Bài tập chạy các phiên lần lượt và bỏ qua phần này.",
        ]),

        h2("6. Báo cáo phần còn lại và giới hạn nào đã dừng lần chạy"),
        p("Một ngân sách dừng lần chạy trong im lặng mới chỉ xong một nửa. Bộ theo dõi báo cáo, cho phiên, những gì đã dùng và những gì còn lại của mỗi ngân sách, và vòng lặp ghi lại giới hạn nào đã dừng nó. Báo cáo đó điều khiển ba thứ:"),
        numbered([
            "**Câu trả lời.** \"Tôi đã chạm giới hạn cho một cuộc hội thoại; đây là những gì tôi tìm được tới giờ\" cho giới hạn phiên, \"Bạn đã dùng hết lượt trợ giúp AI hôm nay; nó được đặt lại lúc nửa đêm UTC\" cho giới hạn ngày. Kết hợp nó với kết quả dở dang từ bài 3.1.",
            "**Giảm chất lượng trước khi dừng.** Với các con số còn lại, agent có thể chuyển sang model nhỏ, hạ mức trần output, hoặc tóm tắt transcript khi, chẳng hạn, còn chưa tới 20% một ngân sách.",
            "**Metric.** Số lần chạy theo lý do dừng, và phân phối chi phí mỗi phiên và mỗi người dùng-ngày. Số lần dừng `max_tokens` tăng đột ngột sau một thay đổi prompt cho bạn biết prompt mới dài hơn bạn nghĩ.",
        ]),
        code("json", `
{
  "session": "support-9107", "user": "u-17", "answered": false, "stoppedBy": "max_cost",
  "modelCalls": 4, "inputTokens": 12400, "outputTokens": 940, "costMicros": 51300, "wallMs": 9800,
  "toolCalls": { "get_order": 2, "search_lessons": 1 },
  "remaining": { "tokens": 16660, "costMicros": 8700, "wallMs": 110200, "dailyCostMicros": 88700,
                 "toolCalls": { "get_order": 2, "search_lessons": 2 } }
}`, "one session report"),

        h2("7. Bài tập: một bộ theo dõi ngân sách cho agent hỗ trợ"),
        p("Trong thử thách, agent loop nằm trong test runner và hỏi một `BudgetTracker` trước mọi lời gọi model và mọi lời gọi tool, rồi báo cho nó lời gọi đã dùng bao nhiêu. Bạn lắp ráp bộ theo dõi: phép ước tính, năm phép kiểm tra theo thứ tự cố định, các giới hạn tool, mức chi tiêu ngày theo người dùng và ngày tồn tại qua các phiên, và báo cáo. Model giả cho số token của mỗi lượt và ngừng viết ở mức trần output; mọi thời gian nằm trên một đồng hồ giả, nên các test kiểm tra được thời gian đã trôi qua tới từng mili giây."),
        challenge("chal_coding_aam_322"),

        h2("8. Cách kiểm chứng một ngân sách"),
        bullets([
            "**Một test mà lời gọi kế tiếp không vừa.** Đặt một phiên ngay dưới một giới hạn và viết kịch bản một lời gọi có ước tính vượt qua nó: lời gọi không được xảy ra. Rồi cũng phiên đó với giới hạn được nâng lên đúng bằng ước tính: lời gọi phải xảy ra (chạm đúng giới hạn là được phép).",
            "**Một test qua nhiều phiên.** Hai phiên của cùng một người dùng trong cùng một ngày dùng chung ngân sách ngày; một phiên của người dùng khác thì không; một phiên vào ngày hôm sau bắt đầu mới.",
            "**Đối chiếu với hóa đơn.** Cộng chi phí đã ghi theo ngày và so với bản xuất mức sử dụng của nhà cung cấp. Có chênh lệch nghĩa là có một đường gọi không đi qua bộ theo dõi, hoặc một bảng giá đã lỗi thời.",
            "**Cảnh báo khi vượt mức điều không bao giờ được xảy ra.** Log `used > limit` sau khi ghi một lời gọi như một lỗi. Với ước tính cận trên, nó không bao giờ kích hoạt cho token và chi phí; nếu có, nghĩa là có thứ đã đi vòng qua phép kiểm tra.",
        ]),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Kiểm tra sau lời gọi.** Ngân sách bị vượt bằng kích thước của lời gọi cuối. Cách nhận ra: phép so sánh duy nhất với giới hạn nằm sau khi `usage` được cộng vào.",
            "**Chỉ ước tính input.** Output bị quên trong ước tính, nên một lời gọi vừa nếu chỉ tính input vẫn có thể vượt ngân sách. Cách nhận ra: phép kiểm tra không tham chiếu tới mức trần output.",
            "**Dùng token thay cho tiền.** Chuyển sang model lớn hơn hoặc một câu trả lời dài làm chi phí thay đổi trong khi ngân sách token trông vẫn ổn. Cách nhận ra: không có bảng giá, hoặc một giá chung cho input và output.",
            "**Ngân sách ngày nằm trong phiên.** Nó được đặt lại mỗi lần người học mở một cuộc hội thoại mới. Cách nhận ra: bộ đếm ngày được tạo trong `startSession`, hoặc có key là session id.",
            "**Ngân sách còn lại dưới 0.** Người học thấy \"-1,200 tokens left\". Cách nhận ra: `limit - used` mà không có `Math.max(0, ...)`, thường nằm cạnh một phép kiểm tra chạy sau lời gọi.",
        ]),

        h2("10. Tóm tắt"),
        numbered([
            "Chi phí của một agent là tổng của nhiều lời gọi có input tăng sau mỗi bước; hãy đặt ngân sách cho token, chi phí, thời gian thực tế (wall time) và số lời gọi theo từng tool, theo phiên và theo người dùng mỗi ngày.",
            "Quyết định trước mỗi lời gọi bằng một ước tính cận trên (input đã biết cộng mức trần output, tính giá theo model), từ chối model không xác định, và cho lời gọi một hạn chót từ thời gian còn lại.",
            "Báo cáo những gì đã dùng, những gì còn lại và giới hạn nào đã dừng lần chạy, để câu trả lời, phương án dự phòng và metric đều biết vì sao agent dừng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP Top 10 for LLM Applications 2025: LLM10 Unbounded Consumption - owasp.org/www-project-top-10-for-large-language-model-applications",
            "Anthropic: Building effective agents (chi phí cao hơn và lỗi tích lũy của agent tự hành) - anthropic.com/engineering/building-effective-agents",
            "Trang giá và tài liệu đếm token của nhà cung cấp model bạn dùng (giá trong bài này là số ví dụ)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy log mức sử dụng một tuần từ một agent bạn đang chạy (hoặc tạo chúng bằng model giả của bài tập). Tính chi phí mỗi phiên và mỗi người dùng-ngày, chọn giới hạn phiên và ngày từ các percentile cao, và chạy lại cả tuần qua bộ theo dõi của bạn: đếm xem mỗi giới hạn lẽ ra đã dừng bao nhiêu phiên và đọc ba phiên trong số đó để kiểm tra giới hạn đã dừng đúng lần chạy đáng bị dừng."),
    ],
});
