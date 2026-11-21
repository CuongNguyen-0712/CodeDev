// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Những gì vừa trong context window, và những gì bị cắt",
    description:
        "Các cuộc chat dài với gia sư AI của CodeDev thất bại với lỗi \"context_length_exceeded\", và bản sửa đầu tiên cắt bớt các tin nhắn cũ nhất, làm mất luôn system prompt và để gia sư đưa ra lời giải hoàn chỉnh. Bạn sẽ học context window chứa gì (input và output cộng chung), vì sao model không nhớ gì giữa các request, một context dài tốn những gì, và cách cắt bớt một cuộc chat an toàn: giữ system prompt và câu hỏi mới nhất, lấp ngược về trước bằng các tin nhắn nguyên vẹn, và chừa chỗ cho câu trả lời.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Người học chat lâu với gia sư AI trên cùng một thử thách nhận thông báo \"Something went wrong\" sau khoảng 30 tin nhắn. Một hotfix chỉ gửi 20 tin nhắn cuối đã làm lỗi biến mất, nhưng ba ngày sau một mentor báo rằng gia sư giờ dán lời giải hoàn chỉnh khi người học nài nỉ, điều mà quy tắc của gia sư cấm. Các quy tắc nằm trong system prompt, và không ai thay đổi nó.",
    },

    content: [
        h2("1. Sự cố: một bản sửa làm mất các quy tắc"),
        p("Bảng gia sư bên cạnh mỗi thử thách trên https://app.codedev.test giữ toàn bộ cuộc hội thoại và gửi nó tới model ở mỗi lượt. System prompt của nó, khoảng 650 token, bắt đầu như sau:"),
        code("text", `
You are the CodeDev tutor for the challenge below. Never write a complete solution.
Give one hint step at a time and end with a question that makes the learner think.
...`, "tutor system prompt (start)"),
        p("Các cuộc hội thoại dài bắt đầu thất bại. API trả về một lỗi, và bảng gia sư hiện một thông báo chung chung:"),
        code("text", `
2026-10-19T14:02:11Z tutor.chat conv=c_8812 turn=31 messages=31 input_tokens=7650 max_output=1000
  -> 400 {"error":{"code":"context_length_exceeded","message":"This model's maximum context length
     is 8192 tokens. However, you requested 8650 tokens (7650 in the messages, 1000 in the completion)."}}`, "tutor-service log"),
        p("Hotfix chỉ có một dòng. Nó gửi system prompt rồi đến lịch sử, và chỉ giữ 20 mục cuối:"),
        code("typescript", `
// tutor/buildMessages.ts - the hotfix
const messages = [{ role: "system", content: TUTOR_RULES }, ...history].slice(-20);`, "buildMessages.ts"),
        p("Với các cuộc chat ngắn hơn 20 mục, không có gì thay đổi. Với các cuộc dài hơn, `slice(-20)` cắt từ đầu mảng, và đầu mảng chính là system prompt. Từ đó trở đi, model nhận một cuộc hội thoại không hề có quy tắc nào, và \"just give me the code, please\" nhận được code."),

        h2("2. Đọc bằng chứng"),
        p("Thông báo lỗi đã chứa sẵn phép tính: 7650 token tin nhắn cộng 1000 token yêu cầu cho câu trả lời là 8650, nhiều hơn 8192 mà model chấp nhận. Log request của gia sư sau hotfix cho thấy vấn đề thứ hai:"),
        code("text", `
conv=c_8812 turn=41 messages=20 first_role=user  input_tokens=4310 max_output=1000 stop=stop
conv=c_9030 turn=12 messages=12 first_role=system input_tokens=2240 max_output=1000 stop=stop`, "tutor-service log, after the hotfix"),
        p("`first_role=user` ở một cuộc chat dài nghĩa là request bắt đầu mà không có system message. Chỉ cần ghi log role của tin nhắn đầu tiên là đủ để tìm mọi cuộc hội thoại bị ảnh hưởng:"),
        code("sql", `
SELECT count(DISTINCT conversation_id) AS chats_without_rules
FROM   tutor_requests
WHERE  first_role <> 'system'
  AND  created_at >= '2026-10-19';

 chats_without_rules
---------------------
                 214`, "psql"),

        h2("3. Context window"),
        p("**Context window** là số token tối đa mà một request có thể liên quan: mọi thứ model đọc **cộng** mọi thứ nó viết. Nếu input là 7650 token và model được viết tới 1000, request cần 8650 token chỗ trống. Một số nhà cung cấp từ chối request có input cộng giới hạn output quá lớn, như ở đây; số khác chấp nhận nó và đơn giản là dừng câu trả lời sớm khi window đầy. Dù theo cách nào, input và output dùng chung một ngân sách."),
        p("Những gì đi vào input là do ứng dụng của bạn quyết định:"),
        bullets([
            "**System prompt**: các quy tắc và vai trò của trợ lý.",
            "**Cuộc hội thoại tới lúc này**: mọi câu hỏi và câu trả lời trước đó mà bạn chọn gửi lại.",
            "**Tài liệu bổ sung**: code của người học, đề thử thách, tài liệu bạn truy xuất (bài 3.2), kết quả tool.",
            "**Câu hỏi mới.**",
        ]),
        h3("Model không nhớ gì giữa các request"),
        p("Đây là sự thật mà hotfix bỏ sót. Một chat model không có trí nhớ về các request trước. Mỗi lệnh gọi API là độc lập: model chỉ thấy các token trong lệnh gọi đó. \"Cuộc hội thoại\" tồn tại vì ứng dụng của bạn lưu nó và gửi lại mỗi lần. Nếu một tin nhắn không có trong request, với model nó chưa từng xảy ra, và điều đó bao gồm cả system prompt. Các ứng dụng chat như ChatGPT, Gemini hay Claude làm cùng một việc phía sau, cộng thêm các tính năng riêng để ghi nhớ thông tin giữa các cuộc chat."),
        h3("Window lớn hơn không miễn phí"),
        p("Context window trải từ vài nghìn token với các model cục bộ nhỏ tới hàng trăm nghìn, và hơn một triệu với một số model được host (hãy kiểm tra trang model của nhà cung cấp; các con số thay đổi). Một window lớn loại bỏ lỗi, nhưng không loại bỏ chi phí:"),
        bullets([
            "**Bạn trả tiền cho mọi input token ở mọi lượt.** Một cuộc chat gửi lại lịch sử sẽ trả tiền cho tin nhắn 1 lần nữa ở lượt 2, 3, 4 và cứ thế, nên tổng chi phí của một cuộc hội thoại tăng nhanh hơn nhiều so với độ dài của nó (bài 2.1).",
            "**Thời gian.** Nhiều input token hơn cần lâu hơn để xử lý trước khi output token đầu tiên xuất hiện (bài 2.2).",
            "**Sự chú ý.** Nghiên cứu về context dài (ví dụ \"Lost in the Middle\", Liu et al., 2023) phát hiện rằng model dùng thông tin ở đầu và cuối một input dài đáng tin cậy hơn thông tin ở giữa. Một cuộc chat 300 tin nhắn có thể vừa window mà vẫn được làm theo kém.",
        ]),
        callout("info", "Khi nào không cần xây chính sách cắt bớt",
            "Nếu các cuộc hội thoại của bạn ngắn (một câu hỏi và câu trả lời, hoặc vài lượt) và bạn đã đo được rằng những cuộc thật dài nhất vẫn nằm xa dưới window, bạn chưa cần cắt bớt: ghi log input token mỗi request và thêm nó khi các con số tiến gần giới hạn. Gia sư cần nó vì người học ở lại một thử thách hàng giờ liền."),

        h2("4. Một chính sách cắt bớt an toàn"),
        p("Khi lịch sử không vừa, phải bỏ đi thứ gì đó. Chính sách đơn giản nhất mà hiệu quả là giữ những gì quan trọng nhất và bỏ từ đầu cũ nhất:"),
        numbered([
            "**Chừa chỗ cho output trước.** Ngân sách cho input là context window trừ max output tokens mà bạn sẽ yêu cầu. Cắt input vừa khít window thì không còn chỗ cho câu trả lời.",
            "**Luôn giữ system prompt.** Nó không phải một phần của cuộc hội thoại; nó là cấu hình của trợ lý. Nó đứng đầu mọi request.",
            "**Luôn giữ tin nhắn mới nhất.** Đó là câu hỏi đang được trả lời. Nếu chỉ riêng system prompt và tin nhắn mới nhất đã không vừa, không cách cắt bớt nào giúp được: hãy báo người dùng rằng tin nhắn quá dài.",
            "**Lấp ngược về trước bằng các tin nhắn nguyên vẹn.** Thêm tin nhắn trước đó, rồi tin nhắn trước nữa, chừng nào tổng vẫn nằm trong ngân sách. Một tin nhắn bị cắt đôi (nửa khối code, nửa chỉ dẫn) làm model bối rối hơn một tin nhắn bị thiếu.",
            "**Dừng ở tin nhắn đầu tiên không vừa.** Bỏ qua một tin nhắn lớn rồi thêm các tin nhắn cũ hơn sẽ để lại một lỗ hổng ở giữa, nên model sẽ thấy câu trả lời cho những câu hỏi nó không đọc được.",
            "**Gửi theo thứ tự thời gian và ghi lại những gì đã bỏ.** Model mong đợi cuộc hội thoại theo thứ tự cũ nhất trước; danh sách đã bỏ cho bạn ghi log nó và báo người dùng.",
        ]),
        p("Đếm token cho mỗi request thì quá chậm và quá muộn; hãy đếm chúng cho mỗi tin nhắn, một lần, khi tin nhắn được lưu, bằng tokenizer của model (bài 1.1), và giữ con số cạnh tin nhắn. Mỗi tin nhắn cũng tốn thêm vài token định dạng trong chat format của API, nên hoặc tính phần chi phí đó vào số đếm đã lưu, hoặc giữ một khoảng an toàn nhỏ trong ngân sách."),
        callout("warning", "Tóm tắt là bước thứ hai, không phải bước đầu tiên",
            "Một nâng cấp phổ biến là thay các tin nhắn bị bỏ bằng một bản tóm tắt ngắn do model viết. Nó giữ được nhiều phần hội thoại hơn, nhưng tốn thêm một lệnh gọi model, có thể làm mất hoặc bóp méo chi tiết, và cần bài kiểm thử riêng. Hãy bắt đầu bằng cắt bớt cộng một thông báo rõ ràng; chỉ thêm tóm tắt khi người học thật sự cần ngữ cảnh cũ hơn."),

        challenge("chal_quiz_aif_121"),

        h2("5. Ví dụ minh họa: dùng một kế hoạch cắt bớt"),
        p("Bản thân việc cắt bớt là bài tập bên dưới. Xung quanh nó, dịch vụ gia sư cần rất ít code: dựng request từ kế hoạch, yêu cầu đúng số output token đã chừa, và báo người học khi các tin nhắn cũ hơn bị bỏ ra. Một kế hoạch hoặc là một lỗi, hoặc là các id cần gửi:"),
        code("typescript", `
type ContextPlan =
    | { sent: string[]; dropped: string[]; inputTokens: number }
    | { error: "invalid_input" | "does_not_fit" };

const CONTEXT_LIMIT = 8192;      // from the model page; check it when you change models
const MAX_OUTPUT = 1000;

export async function tutorTurn(conv: Conversation) {
    const plan = fitContext({
        contextLimit: CONTEXT_LIMIT,
        reservedOutputTokens: MAX_OUTPUT,
        system: { id: "system", tokens: TUTOR_RULES_TOKENS },
        history: conv.messages.map(({ id, role, tokens }) => ({ id, role, tokens })),
    });
    if ("error" in plan) {
        return { reply: "Your message is too long for the tutor. Shorten it or send the code in parts." };
    }
    const byId = new Map(conv.messages.map((m) => [m.id, m]));
    const messages = [
        { role: "system" as const, content: TUTOR_RULES },
        ...plan.sent.slice(1).map((id) => ({ role: byId.get(id)!.role, content: byId.get(id)!.content })),
    ];
    console.log(JSON.stringify({ conv: conv.id, input_tokens: plan.inputTokens, dropped: plan.dropped.length, first_role: messages[0].role }));

    const response = await client.chat.completions.create({
        model: process.env.TUTOR_MODEL!,
        max_completion_tokens: MAX_OUTPUT,          // the same number that was reserved
        messages,
    });
    return {
        reply: response.choices[0].message.content ?? "",
        notice: plan.dropped.length > 0 ? "The tutor no longer sees the oldest messages of this chat." : null,
    };
}`, "tutorTurn.ts"),
        p("Có hai chi tiết quan trọng. Phần output đã chừa và `max_completion_tokens` là cùng một hằng số, nên chúng không thể lệch nhau. Và dòng log ghi `first_role` cùng số tin nhắn bị bỏ ở mọi request, đúng là bằng chứng lẽ ra đã bắt được hotfix ngay ngày đầu. Anthropic SDK nhận system prompt qua một trường `system` riêng thay vì một tin nhắn, nên khó vô tình cắt mất nó hơn; quy tắc ngân sách thì vẫn vậy."),
        p("Giờ hãy viết `fitContext`. Code khởi đầu đưa ra các quy tắc chính xác; các bài kiểm thử chạy lại những cuộc chat đã ghi với số token tính sẵn, gồm cả cuộc hội thoại 15 tin nhắn của sự cố."),
        challenge("chal_coding_aif_122"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Unit test trên các cuộc chat đã ghi.** Số token chỉ là các con số, nên một bài kiểm thử không cần model: một cuộc chat vừa, cuộc chat của sự cố, một tin nhắn rơi đúng vào ngân sách, một tin nhắn cuối khổng lồ, và một cuộc chat có tin nhắn lớn ở giữa.",
            "**Một bất biến trong mọi bài kiểm thử.** Id đầu tiên được gửi là system prompt và id cuối là tin nhắn mới nhất, bất kể input là gì.",
            "**Log production.** Ghi log input token, số tin nhắn bị bỏ và role của tin nhắn đầu tiên cho mỗi request. Cảnh báo nếu `first_role` có lúc nào không phải `system`, và theo dõi tần suất input token tiến gần ngân sách.",
            "**Chạy lại các cuộc chat thật dài nhất.** Xuất 20 cuộc hội thoại dài nhất, cho chạy qua kế hoạch và kiểm tra rằng không cuộc nào thất bại và không cuộc nào mất system prompt.",
            "**Đối chiếu với số của chính API.** So sánh `inputTokens` của bạn với `usage` mà API trả về cho cùng request; một khoảng chênh ổn định chính là phần chi phí mỗi tin nhắn mà bạn cần tính vào.",
        ]),

        h2("7. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Cắt system prompt cùng với lịch sử.** `slice(-N)` hay `shift()` trên một mảng có phần tử đầu là system message. Cách nhận ra: ghi log role của tin nhắn đầu tiên được gửi.",
            "**Quên output.** Cắt input vừa đủ cả window thì không còn chỗ cho câu trả lời: request bị từ chối hoặc câu trả lời dừng sau vài token với stop reason `length`. Cách nhận ra: kiểm tra rằng ngân sách có trừ max output tokens.",
            "**Đếm tin nhắn thay vì token.** \"Giữ 20 tin nhắn cuối\" vừa với 20 tin nhắn ngắn và thất bại với 20 tin nhắn có dán code. Cách nhận ra: kiểm thử với vài tin nhắn rất dài.",
            "**Cắt đôi một tin nhắn, hoặc để lại lỗ hổng.** Khối code bị cắt cụt và câu trả lời thiếu câu hỏi của nó khiến model phải đoán. Cách nhận ra: một bài kiểm thử có tin nhắn lớn ở giữa cuộc chat.",
            "**Bỏ đi lặng lẽ.** Người học nhắc tới điều gì đó từ một giờ trước và gia sư cư xử như thể nó chưa từng xảy ra. Cách nhận ra: trong ticket hỗ trợ; ngăn nó bằng một thông báo hiển thị rõ.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Context window là một ngân sách token cho cả request: system prompt, lịch sử, tài liệu bổ sung, câu hỏi mới và câu trả lời. Model không nhớ gì giữa các request; ứng dụng của bạn gửi lại những gì nó cần biết.",
            "Context dài chứa được nhiều hơn nhưng tốn hơn ở mọi lượt, mất lâu hơn và phần ở giữa được làm theo kém tin cậy hơn. Hãy đo trước khi xây cơ chế cắt bớt, và ghi log input token mỗi request.",
            "Cắt bớt an toàn: chừa chỗ cho output, giữ system prompt và tin nhắn mới nhất, lấp ngược về trước bằng các tin nhắn nguyên vẹn, dừng ở tin nhắn đầu tiên không vừa, gửi theo thứ tự và báo người dùng những gì đã bỏ.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu OpenAI API, Text generation và Conversation state (mỗi request mang theo cuộc hội thoại bạn gửi) - platform.openai.com/docs/guides/text",
            "Tài liệu Anthropic, Context windows và Token counting - platform.claude.com/docs",
            "Liu et al., \"Lost in the Middle: How Language Models Use Long Contexts\", 2023 (arXiv:2307.03172)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy một model nhỏ trên máy bằng Ollama, đặt options.num_ctx thành 2048 và tự duy trì một cuộc chat bằng cách gửi lại lịch sử. Quan sát prompt_eval_count tăng theo mỗi lượt, sau đó thêm fitContext của bạn trước mỗi request và kiểm tra rằng tin nhắn đầu tiên luôn là system prompt."),
    ],
});
