// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "LLM viết văn bản thế nào: token, xác suất & từ tiếp theo",
    description:
        "Bot gợi ý của CodeDev cắt các lời giải thích tiếng Việt giữa câu và tốn gấp đôi dự tính cho người học dùng tiếng Việt. Bạn sẽ học token là gì và vì sao cùng một câu lại tốn nhiều token hơn trong tiếng Việt so với tiếng Anh, model chọn token tiếp theo từ xác suất ra sao, giới hạn max output tokens làm gì, cách đọc stop reason (\"length\" so với \"stop\") và vì sao model trả lời từ những gì nó đã học thay vì tra cứu.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Hai tuần sau khi CodeDev thêm tiếng Việt vào bot gợi ý \"Explain my error\", bộ phận hỗ trợ nhận 37 ảnh chụp màn hình các gợi ý dừng giữa câu, tất cả đều bằng tiếng Việt. Cùng tuần đó, bộ phận tài chính báo rằng hóa đơn của bot gợi ý cho người học dùng tiếng Việt cao gấp khoảng hai lần dự tính trong kế hoạch ra mắt. Các gợi ý tiếng Anh, gửi qua cùng code và cùng model, trông đầy đủ và tốn đúng như kế hoạch.",
    },

    content: [
        h2("1. Sự cố: gợi ý dừng giữa câu"),
        p("Nút \"Explain my error\" trên https://app.codedev.test gửi lỗi compiler và code của người học tới một mô hình ngôn ngữ lớn (LLM) được host sẵn và hiện câu trả lời dưới trình soạn thảo. Một người học dùng tiếng Việt gặp lỗi TypeScript 2588 nhận được gợi ý này:"),
        code("text", `
Lỗi này xảy ra vì biến \`count\` được khai báo bằng \`const\`, nên khi vòng lặp
cố gắng gán lại giá trị cho nó, TypeScript báo lỗi 2588. Để sửa, bạn có thể`, "hint shown to the learner"),
        p("Những chữ cuối là \"Để sửa, bạn có thể\", rồi không còn gì nữa. Kế hoạch ra mắt đã ước tính chi phí mỗi gợi ý từ các gợi ý tiếng Anh và đặt giới hạn 300 output token mỗi câu trả lời, \"gần gấp đôi một gợi ý trung bình\". Không ai đo một gợi ý tiếng Việt."),
        p("Bài học này giải thích ba sự thật đứng sau cả hai triệu chứng: model đọc và viết **token**, không phải từ hay ký tự; chúng viết từng token một cho tới khi có thứ gì đó bảo chúng dừng; và API cho bạn biết thứ đó là gì."),

        h2("2. Đọc bằng chứng"),
        p("Dịch vụ gợi ý ghi một dòng log mỗi request với các con số API trả về. Hai request trong cùng một phút, cho cùng một lỗi, ở hai ngôn ngữ:"),
        code("text", `
2026-10-12T09:41:07Z hint.generate lang=en input_tokens=612  output_tokens=174 max_output=300 stop=stop   latency_ms=2310
2026-10-12T09:41:19Z hint.generate lang=vi input_tokens=1148 output_tokens=300 max_output=300 stop=length latency_ms=3950`, "hint-service log"),
        p("Có ba điểm nổi bật. Request tiếng Việt dùng gần gấp đôi số input token cho cùng chỉ dẫn và cùng code. Output của nó dùng đúng 300 token, bằng giới hạn. Và stop reason của nó là `length`, không phải `stop`. Đếm trên cả tuần cho thấy cùng một câu chuyện:"),
        code("sql", `
SELECT lang,
       count(*)                                         AS hints,
       round(avg(output_tokens))                        AS avg_output,
       round(100.0 * avg((stop = 'length')::int), 1)    AS pct_cut
FROM   hint_requests
WHERE  created_at >= now() - interval '7 days'
GROUP  BY lang;

 lang | hints | avg_output | pct_cut
------+-------+------------+---------
 en   |  9120 |        181 |     0.4
 vi   |  3315 |        287 |    41.2`, "psql"),
        p("41% gợi ý tiếng Việt chạm giới hạn. Mức trung bình bị ghìm ở 287 chỉ vì các câu trả lời bị cắt không thể vượt quá 300; độ dài thật mà model muốn viết còn cao hơn."),

        h2("3. Token: thứ model thực sự đọc"),
        p("Model không nhìn thấy chữ cái hay từ. Trước khi văn bản của bạn tới được nó, một **tokenizer** tách văn bản thành các **token**: những mẩu văn bản hay gặp lấy từ một bộ từ vựng cố định gồm hàng chục nghìn mục. Một từ tiếng Anh thông dụng thường là một token, dấu cách thường thuộc về từ đứng sau nó, và một từ hiếm hoặc dài bị tách thành nhiều mẩu. Một cách tách minh họa (dấu `|` đánh dấu ranh giới token):"),
        code("text", `
English    The| loop| tries| to| reassign| count|,| which| is| const|.
           11 tokens for 9 words

Vietnamese V|òng| l|ặp| c|ố| g|ắng| g|án| lại| bi|ến| count|,| v|ốn| là| const|.
           20 tokens for 11 words`, "illustrative tokenization"),
        callout("info", "Mỗi họ model có tokenizer riêng",
            "Cách tách ở trên là minh họa, không phải output của một model cụ thể. GPT, Claude, Gemini, DeepSeek và các model mở bạn chạy bằng Ollama đều dùng bộ từ vựng riêng, nên cùng một văn bản cho ra số đếm khác nhau. Đừng bao giờ chép số token từ model này sang model khác: hãy đếm bằng tokenizer của chính model bạn gọi."),
        p("Vì sao tiếng Việt tốn hơn? Bộ từ vựng của tokenizer được dựng từ văn bản huấn luyện, và phần lớn văn bản đó là tiếng Anh. Các từ tiếng Anh có token riêng; các âm tiết tiếng Việt có dấu như `ặ` hay `ế` hiếm hơn, nên thường bị tách thành những mẩu nhỏ hơn. Các tokenizer mới hơn đã thu hẹp khoảng cách, nhưng với nhiều model, tiếng Việt (giống tiếng Thái, tiếng Hindi hay tiếng Hàn) vẫn cần nhiều token hơn đáng kể cho cùng một ý. Code cũng vậy: thụt lề, identifier dài và JSON đã minify đều có chi phí token riêng."),
        p("Token quan trọng với bạn vì ba lý do, cả ba đều xuất hiện trong sự cố:"),
        bullets([
            "**Giá.** Nhà cung cấp tính tiền theo token, với giá riêng cho input token và output token (bài 2.1). Gấp đôi token là gấp đôi hóa đơn.",
            "**Giới hạn.** Context window (bài 1.2) và giới hạn output được tính bằng token, không phải ký tự.",
            "**Thời gian.** Model viết output từng token một, nên nhiều output token hơn nghĩa là chờ lâu hơn (bài 2.2). Request tiếng Việt ở trên mất 3,95 s thay vì 2,31 s.",
        ]),
        p("Một quy tắc ước lượng cho tiếng Anh là khoảng 4 ký tự hay ba phần tư một từ cho mỗi token. Nó hữu ích để đoán sơ bộ cho văn xuôi tiếng Anh và sai với mọi thứ khác. Kế hoạch ra mắt đã dùng nó cho mọi ngôn ngữ."),

        h2("4. Token tiếp theo: xác suất, không phải tra cứu"),
        p("Việc sinh văn bản là một vòng lặp. Model đọc mọi token cho tới lúc đó (prompt của bạn cộng với những gì nó đã viết) và tính **xác suất cho mọi token trong bộ từ vựng** để là token tiếp theo. Một token được chọn, nối thêm vào, và vòng lặp chạy lại. Một số API có thể trả về các ứng viên hàng đầu kèm log-probability của chúng; đổi sang phần trăm, một bước của gợi ý trông như sau:"),
        code("text", `
text so far: "The loop tries to reassign count, which is declared with"

candidate next token     probability
" const"                     0.71
" the"                       0.12
" a"                         0.06
" let"                       0.04
" readonly"                  0.02
...  (the rest of the vocabulary shares the remaining 0.05)`, "recorded top-5 next-token probabilities"),
        p("Cách chọn một token từ danh sách đó được điều khiển bằng các thiết lập như temperature, chủ đề của bài 1.3. Điều quan trọng ở đây là xác suất đến từ đâu. Trong lúc huấn luyện, model điều chỉnh hàng tỷ con số (các **weight** của nó) để dự đoán tốt token tiếp theo của văn bản thật. Sau khi huấn luyện, các con số đó cố định. Khi bạn gửi một request, model có đúng hai nguồn: weight của nó và các token trong request của bạn. Không có gì khác."),
        h3("Vì sao model không \"tra cứu\""),
        p("Bên trong model không có truy vấn database nào và không có tìm kiếm web. Khi nó viết \"TS2588 nghĩa là bạn đã gán vào một const\", nó không đọc tài liệu TypeScript; nó tạo ra những token có khả năng cao nhất sau prompt của bạn, dựa trên mọi thứ nó đã thấy khi huấn luyện. Với một lỗi phổ biến, văn bản có khả năng cao thường cũng là văn bản đúng. Với một mã lỗi hiếm, một thư viện phát hành sau khi dữ liệu huấn luyện của model được thu thập, hay một sự thật về chính nền tảng của bạn, văn bản có khả năng cao nhất có thể trôi chảy mà vẫn sai (bài 3.1)."),
        callout("warning", "Ứng dụng chat không phải là model",
            "ChatGPT, Gemini, Claude và DeepSeek ở dạng ứng dụng có thể tìm kiếm web hoặc đọc file của bạn, vì ứng dụng chạy tìm kiếm và đưa kết quả vào prompt trước khi model viết. Một lệnh gọi API thuần không làm vậy trừ khi code của bạn làm (bài 3.2). Đừng cho rằng phần tích hợp API của bạn biết những gì ứng dụng chat có vẻ biết."),

        h2("5. Dừng lại: max output tokens và stop reason"),
        p("Vòng lặp phải kết thúc bằng cách nào đó. Trong thực tế, một trong những điều sau kết thúc nó:"),
        bullets([
            "**Model chọn dừng.** Nó tạo ra một token kết thúc đặc biệt vì, dựa trên quá trình huấn luyện, câu trả lời đã xong. Đây là trường hợp bình thường.",
            "**Chạm giới hạn output.** Bạn đặt số output token tối đa trong request. Khi model đã viết đủ chừng đó, API dừng nó ngay lập tức, giữa một từ nếu cần. Nó không rút gọn câu trả lời cho vừa; nó cắt câu trả lời.",
            "**Xuất hiện một stop sequence.** Một số API cho bạn đưa các chuỗi, như `\"\\n\\nQuestion:\"`, sẽ kết thúc output khi model viết ra chúng.",
            "**Lý do khác.** Bộ lọc nội dung, một tool call hay một context window đã đầy (bài 1.2) có giá trị lý do riêng.",
        ]),
        p("Mỗi response cho bạn biết điều nào đã xảy ra. Tên trường khác nhau giữa các nhà cung cấp, ý tưởng thì không:"),
        code("text", `
                    output limit (request)      finished normally        cut by the limit
OpenAI Chat         max_completion_tokens       finish_reason "stop"     finish_reason "length"
Anthropic Messages  max_tokens                  stop_reason "end_turn"   stop_reason "max_tokens"
Google Gemini       maxOutputTokens             finishReason "STOP"      finishReason "MAX_TOKENS"
Ollama (local)      options.num_predict         done_reason "stop"       done_reason "length"`, "field names (check each provider's current API reference)"),
        p("Dịch vụ gợi ý chỉ đọc văn bản và bỏ qua stop reason, nên một câu trả lời bị cắt trông y hệt một câu trả lời đã xong. Viết \"trả lời tối đa 120 từ\" trong prompt giúp model nhắm tới một độ dài, nhưng đó là một yêu cầu, không phải giới hạn: chỉ thiết lập max output tokens mới được cưỡng chế, và chỉ stop reason cho bạn biết nó có bị chạm hay không."),

        challenge("chal_quiz_aif_111"),

        h2("6. Ví dụ minh họa: đếm, giới hạn, kiểm tra"),
        p("Đây là lệnh gọi gợi ý được viết theo cách lẽ ra nó phải được viết, với OpenAI Node SDK. Tên model lấy từ cấu hình vì danh sách model thay đổi; `usage` và `finish_reason` được ghi log ở mọi lệnh gọi:"),
        code("typescript", `
import OpenAI from "openai";

const client = new OpenAI();                       // reads OPENAI_API_KEY from the environment
const MAX_OUTPUT: Record<"en" | "vi", number> = { en: 400, vi: 700 };   // from measured p95, see section 7

export async function explainError(lang: "en" | "vi", rules: string, question: string) {
    const response = await client.chat.completions.create({
        model: process.env.HINT_MODEL!,           // e.g. a small, cheap model; lesson 2.3
        max_completion_tokens: MAX_OUTPUT[lang],
        messages: [
            { role: "system", content: rules },
            { role: "user", content: question },
        ],
    });
    const choice = response.choices[0];
    console.log("hint.generate", JSON.stringify({
        lang,
        input_tokens: response.usage?.prompt_tokens,
        output_tokens: response.usage?.completion_tokens,
        stop: choice.finish_reason,
    }));
    if (choice.finish_reason === "length") {
        return { complete: false as const, text: choice.message.content ?? "" };
    }
    return { complete: true as const, text: choice.message.content ?? "" };
}`, "explainError.ts"),
        p("Cùng request đó với Anthropic SDK chỉ khác ở tên: `max_tokens` là bắt buộc, system prompt là một trường `system` riêng, và kết quả có `stop_reason` cùng `usage.input_tokens` / `usage.output_tokens`. Với Ollama trên máy của bạn, `curl http://localhost:11434/api/generate` trả về `prompt_eval_count`, `eval_count` và `done_reason` trong JSON, một cách miễn phí để quan sát token và stop reason mà không cần API key."),
        p("Sau đó UI xử lý `complete: false` đúng như bản chất của nó: một câu trả lời dở dang. Hiện nó kèm ghi chú rõ ràng \"The explanation was cut off\" và một nút \"Show more\" để yêu cầu phần tiếp theo, hoặc hỏi lại và yêu cầu một câu trả lời ngắn hơn. Đừng bao giờ trình bày một câu trả lời bị cắt như một câu trả lời đã xong."),
        callout("info", "Giá trong khóa học này là ví dụ",
            "Khi một bài học đưa ra giá, đó là giá ví dụ để luyện phép tính. Giá, giới hạn và tên model thay đổi thường xuyên: hãy kiểm tra trang giá hiện tại của nhà cung cấp trước khi ước tính một ngân sách thật."),

        h2("7. Cách kiểm chứng"),
        numbered([
            "**Đếm bằng tokenizer thật.** Lấy 50 gợi ý gần đây cho mỗi ngôn ngữ và đếm token bằng bộ đếm riêng của model: `tiktoken` / `js-tiktoken` cho model OpenAI, endpoint `messages.countTokens` cho Claude, `countTokens` cho Gemini, hoặc số đếm trong response của Ollama. So sánh số token trên mỗi ký tự giữa các ngôn ngữ thay vì tin vào một quy tắc ước lượng.",
            "**Đặt giới hạn từ số đo.** Xem percentile thứ 95 của output token cho những câu trả lời kết thúc bằng `stop`, theo từng ngôn ngữ, và đặt giới hạn cao hơn mức đó. Một giới hạn thấp hơn độ dài mà một câu trả lời bình thường cần là bug, không phải khoản tiết kiệm.",
            "**Theo dõi stop reason.** Ghi log nó ở mọi lệnh gọi và vẽ biểu đồ tỷ lệ `length` theo ngôn ngữ và theo tính năng. Tỷ lệ này nên gần bằng 0; một bước nhảy sau khi đổi prompt hay đổi model là dấu hiệu đầu tiên của các câu trả lời bị cắt.",
            "**Ngân sách theo ngôn ngữ.** Ước tính chi phí từ số token đo được mỗi gợi ý cho từng ngôn ngữ, không phải từ một mức trung bình. Con số \"gấp đôi dự tính\" của sự cố chính là tỷ lệ đo được của tiếng Việt, đã thấy rõ trong log ở mục 2 trước khi có bất kỳ hóa đơn nào.",
        ]),

        h2("8. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Ước tính token từ tiếng Anh.** Số từ nhân 1,33 đánh giá thấp tiếng Việt, code và JSON. Cách nhận ra: so sánh vài số token thật cho mỗi ngôn ngữ với ước tính của bạn.",
            "**Bỏ qua stop reason.** Một câu trả lời bị cắt và một câu trả lời đầy đủ có cùng kiểu trong code của bạn. Cách nhận ra: tìm `finish_reason` / `stop_reason` trong phần tích hợp; nếu không có gì đọc nó, các câu trả lời bị cắt là vô hình.",
            "**Dùng giới hạn output như một chỉ dẫn về độ dài.** Một `max_tokens` nhỏ không khiến model viết câu trả lời ngắn, nó cắt một câu trả lời dài. Cách nhận ra: tỷ lệ `length` tăng ngay sau khi ai đó hạ giới hạn để tiết kiệm tiền.",
            "**Chép số token giữa các model.** Số đếm đo bằng tokenizer của một model không đúng với model khác. Cách nhận ra: hóa đơn không khớp ước tính sau khi đổi model.",
            "**Tin model như một nguồn tham khảo.** Một câu trả lời tự tin về một mã lỗi hiếm hay một phiên bản thư viện mới có thể là văn bản có khả năng cao, không phải sự thật. Cách nhận ra: đối chiếu các câu trả lời về chủ đề mới hoặc hiếm với tài liệu (bài 3.1).",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Model đọc và viết token từ tokenizer riêng của nó. Số token quyết định giá, giới hạn và thời gian, và chúng khác nhau theo ngôn ngữ và theo model: tiếng Việt thường cần nhiều token hơn hẳn tiếng Anh cho cùng một ý.",
            "Model viết từng token một, mỗi token được chọn từ các xác suất tính từ weight cố định của nó và prompt của bạn; nó không tra cứu gì trừ khi ứng dụng của bạn đưa thông tin vào prompt.",
            "Output dừng khi model kết thúc nó, khi chạm max output tokens, hoặc vì một lý do khác mà API báo. Đọc stop reason ở mọi lệnh gọi: `length` nghĩa là câu trả lời đã bị cắt.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu OpenAI API, Text generation guide và Chat Completions reference (max_completion_tokens, finish_reason, usage) - platform.openai.com/docs/guides/text",
            "Tài liệu Anthropic, Messages API (max_tokens, stop_reason, usage) và Token counting",
            "Tài liệu Ollama API, Generate a completion (prompt_eval_count, eval_count, done_reason) - ollama.com",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Cài Ollama, pull một model nhỏ và gửi cùng một lời giải thích ngắn bằng tiếng Anh và tiếng Việt với \"stream\": false. So sánh prompt_eval_count của hai prompt. Sau đó đặt options.num_predict thành 20 và kiểm tra rằng done_reason đổi thành \"length\" và câu trả lời dừng giữa câu."),
    ],
});
