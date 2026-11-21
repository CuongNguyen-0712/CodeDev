// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Temperature & khả năng lặp lại: vì sao cùng một câu hỏi lại nhận câu trả lời khác nhau",
    description:
        "Người học bấm \"Explain again\" trên cùng một lỗi biên dịch và mỗi lần nhận một lời giải thích khác, nên họ báo bot gợi ý bị hỏng; ở temperature 0 các câu trả lời thỉnh thoảng vẫn khác nhau. Bạn sẽ học temperature và top_p biến xác suất token tiếp theo thành một lựa chọn ra sao, vì sao temperature 0 không phải là bảo đảm tính tất định trên API được host, cách đo khả năng lặp lại từ các lần chạy đã ghi, và khi nào sửa bằng thiết lập, bằng một câu trả lời đã lưu, hoặc không sửa gì cả.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Bộ phận hỗ trợ nhận 23 ticket trong một tuần nói rằng bot \"Explain my error\" bị hỏng: người học bấm \"Explain again\" trên cùng một lỗi TypeScript và nhận một lời giải thích khác, đôi khi với một cách sửa khác, và hỏi cái nào đúng. Team đã hạ temperature từ mặc định 1 xuống 0. Số ticket giảm, nhưng QA vẫn có thể tạo ra một câu trả lời hơi khác khoảng một lần trong hai mươi với các request giống hệt nhau.",
    },

    content: [
        h2("1. Sự cố: \"bot đổi ý\""),
        p("Một người học trên https://app.codedev.test dán nội dung này vào một ticket hỗ trợ, kèm hai ảnh chụp bảng gợi ý cách nhau một phút, cho cùng code và cùng lỗi `TS2322: Type 'string' is not assignable to type 'number'.`:"),
        code("text", `
first click:   The variable \`total\` is declared as number, but \`input.value\` is a string.
               Convert it with Number(input.value) before adding it.

second click:  You are adding a string to a number. Change the type of \`total\` to string,
               or convert the value.`, "support ticket #4471"),
        p("Cả hai câu trả lời đều nói về đúng vấn đề, nhưng câu thứ hai gợi ý đổi kiểu của `total` thành string, điều sẽ che giấu bug thay vì sửa nó. Người học không thể biết nên tin câu nào, và \"bot mỗi lần nói một khác\" nghe như một lỗi sản phẩm. Dịch vụ gợi ý gửi request không có thiết lập `temperature`, nên giá trị mặc định 1 của nhà cung cấp được áp dụng."),
        p("Bài học này giải thích sự biến thiên đến từ đâu, vì sao đặt temperature về 0 làm giảm nhưng không loại bỏ nó, và cách quyết định sản phẩm nên làm gì với nó."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Bạn không thể debug sự biến thiên từ một mẫu. QA đã ghi cùng một request hai mươi lần ở temperature 1 và hai mươi lần ở temperature 0, với các tin nhắn giống hệt nhau, và lưu mọi output vào một file fixture. Bản tóm tắt của lần ghi, sau khi bỏ qua khác biệt về khoảng trắng và chữ hoa:"),
        code("text", `
prompt            temperature  runs  different answers  most common answer
explain-ts2322    0            20    2                  19 of 20
explain-ts2322    1            20    9                  7 of 20`, "recorded runs, 2026-10-21"),
        p("Ở temperature 1, câu trả lời phổ biến nhất chỉ xuất hiện trong 7 trên 20 lần chạy. Ở temperature 0, nó xuất hiện trong 19 trên 20, và lần chạy khác biệt duy nhất chỉ diễn đạt lại \"is declared as number\" thành \"has type number\". Hai sự thật rút ra: sự biến thiên là có thật và chủ yếu do thiết lập gây ra, và riêng thiết lập không làm output giống hệt nhau."),

        h2("3. Temperature: một xác suất trở thành lựa chọn thế nào"),
        p("Bài 1.1 cho thấy model tính một xác suất cho mọi token tiếp theo có thể có. Sau đó phải có thứ gì chọn ra một token. **Sampling** chọn ngẫu nhiên, có trọng số theo xác suất, và **temperature** định hình lại các xác suất trước khi chọn. Temperature thấp làm các token có khả năng cao càng có khả năng cao hơn; temperature cao làm phân phối phẳng ra nên các token ít khả năng được chọn thường xuyên hơn. Cùng bốn ứng viên ở ba mức temperature:"),
        code("text", `
text so far: "The loop tries to reassign count, which is declared with"

candidate     temperature 0.5   temperature 1 (as computed)   temperature 1.5
" const"          93.3%              70.0%                        55.4%
" let"             4.3%              15.0%                        19.9%
" the"             1.9%              10.0%                        15.2%
" a"               0.5%               5.0%                         9.5%`, "the same probabilities, reshaped"),
        p("Ở temperature 0, về nguyên tắc, việc chọn trở thành \"luôn lấy token có khả năng cao nhất\". Một token khác biệt ở đầu câu trả lời thay đổi mọi thứ sau nó, vì mỗi token sau đó được dự đoán từ văn bản tới lúc đó. Đó là lý do hai lần chạy có thể rẽ thành những lời giải thích hoàn toàn khác nhau, không chỉ khác về từ ngữ."),
        bullets([
            "**Khoảng giá trị và mặc định khác nhau.** Nhiều API chấp nhận 0 tới 2 với mặc định 1; Messages API của Anthropic chấp nhận 0 tới 1, mặc định 1. Một số model suy luận và model mới hơn từ chối temperature khác mặc định, hoặc từ chối đặt cùng lúc temperature và top_p. Hãy kiểm tra API reference của model bạn gọi.",
            "**top_p là núm vặn thứ hai.** Nó giới hạn việc chọn trong tập nhỏ nhất các token có khả năng cao nhất có tổng xác suất bằng p (0,9 = top 90%). Các nhà cung cấp khuyên thay đổi temperature hoặc top_p, không phải cả hai.",
            "**Đôi khi sự đa dạng chính là mục đích.** \"Gợi ý một dự án luyện tập\" hay \"cho tôi một ví dụ khác\" nên thay đổi; ở đó, lần nào cũng cùng một câu trả lời mới là bug.",
        ]),

        h2("4. Vì sao temperature 0 vẫn biến thiên trên API được host"),
        p("Nếu temperature 0 nghĩa là \"lấy token có khả năng cao nhất\", vì sao một lần chạy trong hai mươi lại khác? Vì \"có khả năng cao nhất\" là kết quả của hàng tỷ phép tính dấu phẩy động, và một API được host không chạy request của bạn một mình:"),
        bullets([
            "**Batching và dấu phẩy động.** Nhà cung cấp gom request của bạn với các request khác trên cùng GPU. Kích thước batch khác nhau làm thay đổi thứ tự các phép cộng, phép cộng dấu phẩy động không có tính kết hợp tuyệt đối, và khi hai token ứng viên có khả năng gần bằng nhau, một khác biệt rất nhỏ cũng đảo chiều token thắng.",
            "**Cập nhật hạ tầng và model.** Request có thể rơi vào phần cứng hay phiên bản phần mềm khác nhau; một tên model là alias có thể trỏ tới một snapshot mới hơn vào tháng sau.",
            "**Seed chỉ là cố gắng tối đa.** Một số API nhận `seed` để làm cho sampling lặp lại được và trả về một fingerprint của cấu hình backend để bạn thấy khi nào nó thay đổi, nhưng tài liệu ghi rõ đó là best-effort, không phải bảo đảm.",
        ]),
        callout("warning", "Temperature 0 không phải là bảo đảm tính tất định",
            "Tài liệu của nhà cung cấp nói thẳng điều này: ngay cả ở temperature 0, kết quả sẽ không hoàn toàn tất định. Hãy coi temperature thấp là \"lặp lại được hơn nhiều\", đừng bao giờ coi là \"giống hệt\". Một model bạn tự chạy (ví dụ với Ollama, một seed cố định và temperature 0 trên cùng máy và cùng phiên bản) thường lặp lại được hơn nhiều, đó là một lý do để cân nhắc model cục bộ cho một số tác vụ (bài 2.3)."),
        p("Vì vậy khả năng lặp lại là một thuộc tính bạn đo cho từng tính năng, giống như cách bạn đo độ trễ: chạy cùng một prompt vài lần với thiết lập bạn định đưa lên, so sánh các output, và quyết định con số đó có đủ tốt cho điều tính năng hứa hẹn hay không."),

        challenge("chal_quiz_aif_131"),

        h2("5. Chọn cách sửa"),
        p("Hãy bắt đầu từ thứ người dùng cần, không phải từ thiết lập:"),
        numbered([
            "**Tính năng thiên về sự thật, chỉ có một câu trả lời** (giải thích lỗi, trích xuất trường, phân loại một bài nộp): dùng temperature thấp, 0 tới 0,3. Sự đa dạng chỉ thêm cơ hội để sai.",
            "**Cùng văn bản khi xem lại lần hai**: nếu người học phải thấy đúng lời giải thích cũ khi quay lại, đừng hỏi model lần nữa. Lưu câu trả lời đầu tiên dưới một key tạo từ mọi thứ xác định câu hỏi (model, phiên bản prompt, thử thách, nội dung lỗi, hash của code) và hiện câu trả lời đã lưu. Đây là cách duy nhất để có văn bản giống hệt, và nó còn tiết kiệm chi phí của lệnh gọi thứ hai.",
            "**Một câu trả lời mới có chủ đích**: đưa nó thành một hành động riêng, \"Explain differently\", để sự biến thiên là điều được mong đợi thay vì gây bất ngờ.",
            "**Tính năng sáng tạo** (ý tưởng luyện tập, dữ liệu ví dụ): giữ mặc định hoặc temperature cao hơn, và đừng tính sự đa dạng là lỗi.",
        ]),
        p("Với CodeDev, cách sửa là điều thứ hai và thứ ba: temperature 0 cho \"Explain my error\", một câu trả lời đã lưu cho mỗi lỗi và hash code, và một nút \"Explain differently\" riêng. Lời giải thích thứ hai trong ticket, câu gợi ý đổi kiểu, cũng là lời nhắc rằng lặp lại được không có nghĩa là đúng: một câu trả lời sai ổn định thì vẫn sai (bài 3.1)."),

        h2("6. Ví dụ minh họa: ghi các lần chạy để đo"),
        p("Đo khả năng lặp lại cần output thật một lần, sau đó không cần model nữa. Script dưới đây ghi mười lần chạy cho mỗi mức temperature với OpenAI Node SDK và ghi chúng vào một file fixture; phần phân tích sau đó chạy trên file, trong bài kiểm thử, miễn phí. Anthropic SDK và Gemini SDK nhận cùng tham số `temperature`; với Ollama nó nằm trong `options: { temperature: 0, seed: 42 }`:"),
        code("typescript", `
import OpenAI from "openai";
import { writeFileSync } from "node:fs";

const client = new OpenAI();
const prompts = { "explain-ts2322": buildExplainPrompt(TS2322_FIXTURE) };   // id -> messages
const runs: { prompt: string; temperature: number; output: string | null }[] = [];

for (const [prompt, messages] of Object.entries(prompts)) {
    for (const temperature of [0, 1]) {
        for (let i = 0; i < 10; i++) {
            try {
                const res = await client.chat.completions.create({
                    model: process.env.HINT_MODEL!,
                    temperature,
                    max_completion_tokens: 400,
                    messages,
                });
                runs.push({ prompt, temperature, output: res.choices[0].message.content });
            } catch {
                runs.push({ prompt, temperature, output: null });   // record the failure, do not retry
            }
        }
    }
}
writeFileSync("fixtures/explain-runs.json", JSON.stringify(runs, null, 2));`, "recordRuns.ts"),
        p("Mười lần chạy tốn mười request, nên hãy ghi trên một tập nhỏ các prompt quan trọng và dùng lại file. Ghi lại mỗi khi bạn đổi model, prompt hay thiết lập, và giữ file cũ để so sánh."),
        p("Phần phân tích so sánh các output sau khi chuẩn hóa chúng, vì hai câu trả lời chỉ khác nhau về khoảng trắng hay chữ hoa là cùng một câu trả lời với người học. Nó báo, cho mỗi prompt và mức temperature, có bao nhiêu lần chạy khớp với câu trả lời phổ biến nhất, và đánh dấu những trường hợp dưới một ngưỡng. Hãy viết nó:"),
        challenge("chal_coding_aif_132"),

        h2("7. Cách kiểm chứng"),
        bullets([
            "**Một fixture đã ghi cho mỗi tính năng.** 10 tới 20 lần chạy cho mỗi prompt và thiết lập, lưu kèm ngày, model và phiên bản prompt. Các con số về mức độ khớp trở thành một phép kiểm tra hồi quy: ghi lại sau khi đổi model và so sánh.",
            "**Chọn ngưỡng từ lời hứa của tính năng.** \"Explain my error\" nên khớp trong hầu hết các lần chạy; \"Suggest a project\" có thể gần như không khớp lần nào. Ghi ngưỡng cạnh tính năng, không phải một con số cho cả sản phẩm.",
            "**Khớp chính xác được cố ý làm khắt khe.** Nó đo việc văn bản có lặp lại không, không đo việc nó có đúng không. Hãy kiểm tra tính đúng riêng, ví dụ rằng câu trả lời nêu mã lỗi và không bao giờ chứa một lời giải hoàn chỉnh.",
            "**Trên production**, ghi log thiết lập (model, temperature, phiên bản prompt) kèm mọi câu trả lời và đếm số lần bấm \"Explain again\" theo từng lỗi: tỷ lệ cao là dấu hiệu người học không tin câu trả lời đầu tiên.",
            "**Câu trả lời đã lưu**: kiểm tra rằng request thứ hai cho cùng key trả về văn bản đã lưu và không gọi API (đếm số lệnh gọi trong một bài kiểm thử với client giả).",
        ]),

        h2("8. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Để mặc định cho một tính năng thiên về sự thật.** Mặc định thường là 1. Cách nhận ra: tìm `temperature` trong phần tích hợp; nếu nó không được đặt, bạn đang đưa lên giá trị mặc định của nhà cung cấp.",
            "**Hứa output giống hệt từ temperature 0.** Các bài kiểm thử so sánh chính xác văn bản của một model thật sẽ thất bại ngẫu nhiên. Cách nhận ra: các lần chạy CI chập chờn; thay vào đó hãy kiểm thử fixture, thuộc tính hoặc câu trả lời đã lưu.",
            "**Đo bằng một lần chạy.** \"Tôi đã thử và nhận cùng câu trả lời hai lần\" nói lên rất ít. Cách nhận ra: hỏi một kết luận dựa trên bao nhiêu lần chạy; hãy ghi ít nhất 10.",
            "**Đổi temperature và top_p cùng lúc.** Hai núm vặn làm những việc tương tự khiến kết quả khó giải thích. Cách nhận ra: xem body của request; chỉ đổi một trong hai.",
            "**So sánh chuỗi thô.** Một dấu xuống dòng ở cuối hay một chữ hoa bị tính là câu trả lời khác và làm một prompt ổn định trông như không ổn định. Cách nhận ra: các câu trả lời khác nhau trông giống hệt trên màn hình; hãy chuẩn hóa trước khi so sánh.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Temperature định hình lại xác suất token tiếp theo trước khi lấy mẫu một token: thấp nghĩa là lặp lại được hơn, cao nghĩa là đa dạng hơn, và một token khác biệt ở đầu sẽ thay đổi cả câu trả lời.",
            "Temperature 0 không phải là bảo đảm tính tất định trên API được host (batching, dấu phẩy động, thay đổi backend); hãy đo khả năng lặp lại từ các lần chạy đã ghi thay vì giả định nó.",
            "Chọn theo điều tính năng hứa hẹn: temperature thấp cho câu trả lời thiên về sự thật, câu trả lời đã lưu khi người dùng phải thấy lại cùng văn bản, một hành động \"trả lời theo cách khác\" có chủ đích, và tự do đa dạng cho các tính năng sáng tạo.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu OpenAI API, Chat Completions reference: temperature, top_p, seed và system_fingerprint - platform.openai.com/docs/guides/text",
            "Tài liệu Anthropic, Messages API reference: temperature (và ghi chú rằng temperature 0 không hoàn toàn tất định) - platform.claude.com/docs",
            "Tài liệu Ollama, Modelfile parameters: temperature, top_p, seed - ollama.com",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chạy một prompt \"giải thích lỗi này\" mười lần ở temperature 0 và mười lần ở 1 với một model cục bộ nhỏ trong Ollama, lần đầu không có và sau đó có seed cố định. Lưu các output theo định dạng fixture ở trên, chạy measureStability của bạn trên chúng, và so sánh các con số với cùng thí nghiệm trên một API được host mà bạn có quyền truy cập."),
    ],
});
