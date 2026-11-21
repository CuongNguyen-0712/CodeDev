// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Agent loop, kiểm thử bằng model giả",
    description:
        "Trong một tuần, 212 lần chạy của agent hỗ trợ kết thúc bằng câu trả lời dự phòng chung chung: vòng lặp chỉ chạy lời gọi đầu tiên trong hai lời gọi tool song song, nên API của model từ chối request kế tiếp; một lần tool timeout thoát ra thành exception và làm hỏng cả ticket; và một tên tool không tồn tại làm sập phép tra cứu handler. Bạn sẽ học các bất biến của một agent loop (mọi lượt được ghi lại, mọi lời gọi được trả lời đúng một lần và theo thứ tự, lỗi khắc phục được được đưa trở lại dưới dạng dữ liệu có cấu trúc, lỗi không khắc phục được thì dừng lần chạy), cách xử lý lời gọi song song, và cách kiểm thử tất cả bằng một model giả chạy theo kịch bản, kiểm tra giao thức như một API thật.",

    scenario: {
        role: "Kỹ sư backend, agent hỗ trợ của CodeDev",
        problem:
            "Trưởng nhóm hỗ trợ, thứ Sáu: \"Cứ mười ticket thì một ticket nhận 'We couldn't process your request' và quay về hàng đợi của con người.\" Bảng agent_runs cho thấy 212 trên 1.980 lần chạy tuần này kết thúc bằng run_failed. 131 lần dừng vì lỗi API của model, 400 invalid_request: tool call call_4 has no matching tool result; 74 lần vì exception của tool như TimeoutError: orders API timed out after 5000 ms; 7 lần vì TypeError: handlers[call.name] is not a function. Không ai tái hiện được nhóm đầu tiên bằng tay: nó chỉ xảy ra khi model đề xuất hai lời gọi tool trong cùng một lượt.",
    },

    content: [
        h2("1. Sự cố: một vòng lặp chỉ xử lý đường suôn sẻ"),
        p("Bài 1.1 đặt một agent vào bên trong bước điều tra, và bài 1.2 cho nó một registry các tool hẹp. Thứ nối chúng lại là vòng lặp: hỏi model, chạy những gì nó đề xuất, đưa nó kết quả, hỏi lại. Đây là vòng lặp đã được đưa lên:"),
        code("typescript", `
// support/agent.ts - the version that shipped
async function runSupportAgent(ticket: Ticket): Promise<string> {
    const messages: Message[] = [{ role: "user", content: ticket.text }];
    for (;;) {
        const reply = await llm.chat({ messages, tools: registry.listTools() });
        if (reply.final !== undefined) return reply.final;
        const call = reply.toolCalls[0];                          // "the model only ever asks for one"
        const result = await handlers[call.name](call.args);      // a plain object of handler functions
        messages.push({ role: "assistant", toolCalls: reply.toolCalls });
        messages.push({ role: "tool", callId: call.id, content: JSON.stringify(result) });
    }
}`, "support/agent.ts"),
        p("Nó chạy tốt trong mọi lần kiểm thử thủ công, vì kiểm thử thủ công là các đường suôn sẻ: một lời gọi tool mỗi lượt, tool nào cũng trả lời. Production thì không như vậy. Model đôi khi đề xuất hai lần tra cứu độc lập cùng lúc, API đơn hàng đôi khi timeout, và model đôi khi bịa ra một tên tool."),

        h2("2. Đọc bằng chứng"),
        p("Agent log một dòng cho mỗi bước. Hai ticket thất bại từ thứ Ba:"),
        code("text", `
11:02:41.118 agent tkt_9120 turn=3 model_tool_calls=2 [call_3 get_order {"order_id":"ord_88"}, call_4 get_order {"order_id":"ord_89"}]
11:02:41.403 agent tkt_9120 tool call_3 get_order ok 284ms
11:02:42.950 agent tkt_9120 model_request 400 invalid_request: tool call call_4 has no matching tool result
11:02:42.951 agent tkt_9120 run_failed -> fallback reply

11:17:00.655 agent tkt_9131 turn=1 model_tool_calls=1 [call_1 list_orders {}]
11:17:05.660 agent tkt_9131 tool call_1 list_orders threw TimeoutError: orders API timed out after 5000 ms
11:17:05.661 agent tkt_9131 run_failed (500) -> fallback reply`, "agent log"),
        p("Mỗi lỗi ứng với một dòng của vòng lặp:"),
        bullets([
            "**tkt_9120:** model đề xuất `call_3` và `call_4`. Vòng lặp chỉ chạy `toolCalls[0]`, rồi ghi cả hai lời gọi vào message của assistant nhưng chỉ có kết quả cho một. API của model yêu cầu có kết quả cho mọi lời gọi tool của lượt trước rồi mới chấp nhận request kế tiếp, nên nhà cung cấp đã từ chối nó. (Nhà cung cấp nào cũng có quy tắc như vậy; nội dung lỗi chính xác là của nhà cung cấp, dòng ở trên là cách diễn đạt trong log của CodeDev.)",
            "**tkt_9131:** handler throw. Không gì bắt nó, nên một lần timeout mà model hoàn toàn có thể xoay xở được (thử lại, hoặc tra cứu đơn hàng theo cách khác) đã thành một ticket thất bại.",
            "**7 TypeError:** model đề xuất `lookup_order`, vốn không phải là một key của `handlers`. Tệ hơn, một đề xuất tên `constructor` thậm chí sẽ không lỗi: mọi object thường đều kế thừa `constructor`, nên `handlers[\"constructor\"](args)` lặng lẽ chạy constructor `Object`. Một `Map` không có key kế thừa.",
        ]),
        p("Và vì sao không ai phát hiện trước khi lên production: không có test nào. Mọi thay đổi được kiểm tra bằng cách chat với model thật, vốn chỉ thỉnh thoảng mới đề xuất lời gọi song song và không bao giờ timeout theo yêu cầu."),

        h2("3. Ý tưởng cốt lõi: vòng lặp chính là agent, và nó có các bất biến"),
        p("Model là một hàm từ một transcript ra lượt kế tiếp: hoặc một câu trả lời cuối, hoặc một hay nhiều lời gọi tool được đề xuất. Mọi thứ khác - chạy tool, ghi kết quả, quyết định khi nào dừng - là code của bạn. Code đó bình thường, kiểm thử được, và phải giữ vài bất biến bất kể model đề xuất gì:"),
        numbered([
            "**Ghi lại mọi lượt đúng như được đề xuất.** Thêm các lời gọi tool của assistant vào transcript, tất cả, trước khi chạy bất kỳ cái nào. Transcript là bộ nhớ của agent và là dấu vết audit của bạn.",
            "**Trả lời mỗi lời gọi đúng một lần, theo thứ tự lời gọi.** Một tool message cho mỗi lời gọi được đề xuất, kèm id của nó, kể cả khi lời gọi bị từ chối hoặc thất bại. API của nhà cung cấp kiểm tra mọi lời gọi đều có kết quả rồi mới chấp nhận request kế tiếp, và giữ thứ tự lời gọi là điều giúp model, cũng như test của bạn, khớp kết quả với request.",
            "**Đưa lỗi khắc phục được trở lại dưới dạng dữ liệu.** Một tool không tồn tại, tham số không hợp lệ và một tool bị throw đều là những thứ model phản ứng được: chọn tool khác, sửa tham số, thử lại, hỏi người học, hoặc dừng một cách êm đẹp. Hãy cho mỗi lỗi một mục có cấu trúc: một mã mà model và dashboard của bạn dựa vào được, và một thông báo nói phải làm gì.",
            "**Dừng ở những lỗi model không sửa được.** API của model từ chối request, một bug trong code của chính bạn, và (từ bài 3.1) một giới hạn số bước hoặc ngân sách. Bắt những lỗi đó rồi hỏi lại model chỉ lặp lại thất bại với giá đầy đủ.",
            "**Dùng id do bạn kiểm soát.** Đánh số các lời gọi trên toàn bộ lần chạy (`call_1`, `call_2`, ...) để một kết quả không bao giờ bị nhầm với một lời gọi từ lượt trước, và để hai lần chạy cùng một kịch bản tạo ra transcript giống hệt nhau.",
        ]),
        h3("Ba loại lỗi của tool"),
        code("json", `
{ "role": "tool", "callId": "call_3", "name": "lookup_order", "ok": false,
  "error": { "code": "unknown_tool", "message": "unknown tool \\"lookup_order\\"; available tools: list_orders, get_order, get_progress" } }

{ "role": "tool", "callId": "call_4", "name": "get_progress", "ok": false,
  "error": { "code": "invalid_arguments", "message": "\\"course_slug\\" must be string" } }

{ "role": "tool", "callId": "call_1", "name": "list_orders", "ok": false,
  "error": { "code": "tool_failed", "message": "orders API timed out after 5000 ms" } }`, "tool error entries"),
        p("Thông báo tool không tồn tại liệt kê các tên thật, vì nguyên nhân phổ biến nhất là gần đúng (`lookup_order` thay cho `get_order`). Tham số không hợp lệ dùng các thông báo của registry từ bài 1.2, mọi vi phạm cùng lúc. Một lỗi tool chỉ mang thông báo của lỗi và không gì hơn: không stack trace, không SQL, không hostname nội bộ. Bất cứ thứ gì bạn đặt vào kết quả tool đều tới được model và có thể tới được người học (chương 4 coi output của tool là không đáng tin theo cả chiều ngược lại)."),
        h3("Lời gọi tool song song"),
        p("Một model có thể đề xuất nhiều lời gọi độc lập trong một lượt: tra cứu hai đơn hàng, hoặc một đơn hàng và tiến độ khóa học. Hai quy tắc giữ việc này đơn giản:"),
        bullets([
            "**Một message của assistant, rồi một kết quả cho mỗi lời gọi theo cùng thứ tự.** Ngay cả khi lời gọi thứ hai không qua validation, lời gọi thứ ba vẫn chạy, và mọi lời gọi đều có mục của nó.",
            "**Chạy đồng thời là một tối ưu hóa, không phải yêu cầu.** Các tool chỉ đọc có thể chạy bằng `Promise.all` để giảm độ trễ, miễn là kết quả được thêm vào theo thứ tự lời gọi, không phải thứ tự hoàn thành. Các tool ghi nên chạy từng cái một (chương 4 thêm bước duyệt). Bài tập chạy các lời gọi tuần tự, cách này luôn đúng.",
        ]),
        h3("Kiểm thử vòng lặp bằng model giả"),
        p("Model là phần duy nhất không tất định, nên hãy thay nó bằng một kịch bản: lượt 1 đề xuất lời gọi này, lượt 2 đề xuất hai lời gọi kia, lượt 3 trả lời. Khóa Node.js AI dùng một model giả cho các request đơn lẻ; với một vòng lặp, model giả còn nên **kiểm tra giao thức** như nhà cung cấp làm, và throw khi một lời gọi không có kết quả. Khi đó bug tkt_9120 làm fail một unit test trong vài mili giây thay vì một trên mười ticket production."),
        callout("info", "Chưa có giới hạn số bước",
            "Một model cứ gọi mãi một tool đang lỗi sẽ giữ vòng lặp này chạy mãi mãi. Bài 3.1 thêm giới hạn số bước và điều kiện dừng; trong bài tập của bài này, chính model giả từ chối trả lời quá 50 lượt, nên một lần chạy bị kẹt kết thúc bằng lỗi thay vì làm treo bài kiểm thử."),

        challenge("chal_quiz_aam_131"),

        h2("4. Ví dụ minh họa: model giả và một bài kiểm thử"),
        p("Các kiểu dữ liệu nhỏ. Bài tập giữ mọi thứ đồng bộ để các test tất định; trong production `next` và `run` trả về promise và vòng lặp await chúng, ngoài ra không gì thay đổi:"),
        code("typescript", `
type ToolCall = { name: string; args: unknown };
type ModelTurn = { toolCall: ToolCall } | { toolCalls: ToolCall[] } | { final: string };

type ToolError = { code: "unknown_tool" | "invalid_arguments" | "tool_failed"; message: string };
type Message =
    | { role: "user"; content: string }
    | { role: "assistant"; toolCalls: { id: string; name: string; args: unknown }[] }
    | { role: "assistant"; final: string }
    | { role: "tool"; callId: string; name: string; ok: true; result: unknown }
    | { role: "tool"; callId: string; name: string; ok: false; error: ToolError };

type Model = { next(transcript: readonly Message[]): ModelTurn };
type Tool = { validate(args: unknown): string[]; run(args: unknown): unknown };`, "agent/types.ts"),
        p("Model theo kịch bản trả về các lượt của nó theo thứ tự và, trước mỗi lượt, kiểm tra các lời gọi của lượt trước đã được trả lời đủ, theo thứ tự:"),
        code("typescript", `
export function scriptedModel(script: ModelTurn[]): Model {
    let index = 0;
    return {
        next(transcript) {
            const last = transcript.findLastIndex((m) => m.role === "assistant");
            const previous = transcript[last];
            if (previous !== undefined && "toolCalls" in previous) {
                const answered = transcript.slice(last + 1).map((m) => (m.role === "tool" ? m.callId : "?"));
                const expected = previous.toolCalls.map((c) => c.id);
                if (answered.join() !== expected.join()) {
                    throw new Error(\`tool results [\${answered}] do not answer tool calls [\${expected}]\`);
                }
            }
            return script[Math.min(index++, script.length - 1)];
        },
    };
}

export function scriptedTool(outcomes: ({ ok: unknown } | { throw: string })[], validate = (_: unknown): string[] => []) {
    let runs = 0;
    return {
        runs: () => runs,
        validate,
        run(): unknown {
            const outcome = outcomes[Math.min(runs++, outcomes.length - 1)];
            if ("throw" in outcome) throw new Error(outcome.throw);
            return outcome.ok;
        },
    };
}`, "agent/fakes.ts"),
        p("Regression test cho tkt_9120 và tkt_9131 chạy lại cả hai lỗi trong một kịch bản: một lần timeout trước, rồi hai lần tra cứu song song. Nó khẳng định trên transcript và trên những gì các tool thực sự đã làm, không phải trên câu chữ của câu trả lời cuối:"),
        code("typescript", `
import { test } from "node:test";
import assert from "node:assert/strict";

test("a timeout is fed back, and both parallel calls get a result in order", () => {
    const listOrders = scriptedTool([{ throw: "orders API timed out after 5000 ms" }, { ok: [{ id: "ord_88" }, { id: "ord_89" }] }]);
    const getOrder = scriptedTool([{ ok: { id: "ord_88", status: "paid" } }, { ok: { id: "ord_89", status: "authorization_pending" } }]);
    const model = scriptedModel([
        { toolCall: { name: "list_orders", args: {} } },
        { toolCall: { name: "list_orders", args: {} } },
        { toolCalls: [{ name: "get_order", args: { order_id: "ord_88" } }, { name: "get_order", args: { order_id: "ord_89" } }] },
        { final: "You were charged once; ord_89 is a pending authorization." },
    ]);

    const run = runAgent(model, new Map([["list_orders", listOrders], ["get_order", getOrder]]), "Ticket #9120 ...");

    assert.deepEqual(run.transcript[2], {
        role: "tool", callId: "call_1", name: "list_orders", ok: false,
        error: { code: "tool_failed", message: "orders API timed out after 5000 ms" },
    });
    assert.deepEqual(run.transcript.filter((m) => m.role === "tool").map((m) => m.callId), ["call_1", "call_2", "call_3", "call_4"]);
    assert.equal(getOrder.runs(), 2);
    assert.equal(run.answer, "You were charged once; ord_89 is a pending authorization.");
});`, "agent/loop.test.ts"),
        bullets([
            "Kịch bản là trace production đã ghi lại, được biến thành dữ liệu. Bất kỳ trace sự cố nào cũng có thể thành một test theo cách này.",
            "Nếu vòng lặp bỏ sót `call_4`, model giả throw đúng như nhà cung cấp đã làm, với thông báo nêu tên id bị thiếu.",
            "`getOrder.runs()` chứng minh điều đã xảy ra trong thực tế: hai lần tra cứu, không phải một và không phải ba. Câu trả lời sai chữ là vấn đề của model; sai số lần chạy là bug của vòng lặp.",
        ]),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Mỗi kiểu lỗi một kịch bản.** Đường suôn sẻ; tham số không hợp lệ rồi được sửa; tool không tồn tại; một tool throw một `Error`, một chuỗi và một object; lời gọi song song với một lời gọi sai ở giữa; câu trả lời cuối ngay ở lượt đầu. Mỗi cái chỉ vài dòng kịch bản.",
            "**Khẳng định các bất biến, không chỉ câu trả lời.** Mỗi call id xuất hiện đúng một lần dưới dạng kết quả, theo thứ tự; tool chỉ chạy với lời gọi hợp lệ; các bộ đếm khớp với transcript.",
            "**Chạy lại trace production.** Khi một lần chạy thất bại trong production, chép các lượt của model vào một kịch bản và thêm nó vào bộ test trước khi sửa bug. Test fail trước, rồi pass.",
            "**Theo dõi các bộ đếm trong production.** Cho mỗi lần chạy: số lượt của model, số lời gọi tool, số tham số không hợp lệ, số tool không tồn tại, số lỗi tool. Tỷ lệ tham số không hợp lệ tăng ở một tool chỉ ra mô tả của nó (bài 1.2); tỷ lệ lỗi tăng chỉ ra một dependency; một run_failed do lỗi API của model chỉ ra chính vòng lặp.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Chỉ chạy lời gọi đầu tiên.** `reply.toolCalls[0]` chạy được cho tới khi model đề xuất hai. Cách nhận ra: bất kỳ phép truy cập theo chỉ số nào vào danh sách lời gọi, và bất kỳ vòng lặp qua các lời gọi nào có thể `break` hoặc `continue` mà không thêm kết quả.",
            "**Để exception của tool thoát ra.** Một lần timeout biến thành một ticket thất bại. Cách nhận ra: một lời gọi handler không có `try`/`catch` bao quanh, hoặc các câu trả lời dự phòng trong log ngay sau một lỗi tool.",
            "**Gửi thông tin nội bộ cho model.** `String(err.stack)` hoặc một object lỗi thô đưa đường dẫn file, SQL và hostname vào transcript. Cách nhận ra: thông báo lỗi được dựng từ bất kỳ thứ gì ngoài một đoạn văn bản ngắn, có chủ đích.",
            "**Tra cứu handler trên một object thường.** `handlers[call.name]` tìm thấy `constructor`, `toString` và những thứ tương tự. Hãy dùng `Map` (hoặc `Object.hasOwn`) và kiểm tra tên trước mọi thứ khác.",
            "**Bắt mọi thứ, kể cả lỗi API của model.** Một `try`/`catch` quanh lời gọi model mà log rồi tiếp tục sẽ hỏi model cùng một câu hỏi đã bị từ chối mãi mãi, với giá đầy đủ. Cách nhận ra: `continue` trong một `catch` quanh `next` hoặc `chat`.",
        ]),

        h2("7. Viết agent loop"),
        p("Viết `runAgent` cho agent hỗ trợ: hỏi model theo kịch bản một lượt, ghi lại nó, validate và chạy từng lời gọi được đề xuất, thêm một kết quả hoặc lỗi có cấu trúc cho mỗi lời gọi theo thứ tự, và lặp lại cho tới khi model đưa ra câu trả lời cuối. Các test chạy lại sự cố, lời gọi song song có lỗi ở giữa, mọi kiểu giá trị bị throw, các tên không tồn tại như `constructor` và `__proto__`, một model bị kẹt ở một tool đang lỗi, và một lượt review hằng đêm 49 lượt với 343 lời gọi."),
        challenge("chal_coding_aam_132"),

        h2("8. Tóm tắt"),
        numbered([
            "Vòng lặp là code bình thường bao quanh một hàm không tất định. Các bất biến của nó: ghi lại mọi lượt, trả lời mỗi lời gọi đúng một lần và theo thứ tự lời gọi, dùng id do bạn kiểm soát.",
            "Những lỗi model hành động được (tool không tồn tại, tham số không hợp lệ, một tool thất bại) được gửi lại dưới dạng mục có cấu trúc với thông báo ngắn, hữu ích; những lỗi nó không sửa được thì dừng lần chạy.",
            "Kiểm thử vòng lặp bằng một model giả theo kịch bản, kiểm tra giao thức như API thật, và biến mọi lỗi production thành một kịch bản trước khi bạn sửa nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Anthropic, \"Building effective agents\" - anthropic.com/engineering/building-effective-agents (agent loop, kết quả tool như phản hồi từ môi trường, kiểm thử trong môi trường sandbox)",
            "Tài liệu tool use của nhà cung cấp model bạn dùng, cho các quy tắc chính xác về id của lời gọi tool, lời gọi song song và khớp kết quả tool",
            "Tài liệu Node.js, node:test và node:assert - nodejs.org/api/test.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy một ticket hỗ trợ thật hoặc tự nghĩ ra và viết trace của nó thành một kịch bản: các lượt một model sẽ đề xuất, gồm một lời gọi không hợp lệ và một lỗi tool. Chạy nó qua vòng lặp của bạn từ bài tập, rồi đổi một tool để nó throw ở lần chạy thứ hai và đoán trước transcript trước khi nhìn. Cuối cùng, cho các lời gọi chỉ đọc của một lượt chạy bằng Promise.all và kiểm tra transcript giống hệt."),
    ],
});
