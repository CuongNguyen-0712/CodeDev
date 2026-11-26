// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Độ trễ: thời gian đến token đầu tiên, độ dài output & p95",
    description:
        "Sau một lần đổi prompt, gợi ý mất 16 giây với một người học điển hình và 27 giây với một trong hai mươi người, và người học bắt đầu bấm Get hint hai lần. Bạn sẽ học thời gian của một lệnh gọi LLM đi đâu (thời gian đến token đầu tiên, rồi output token theo một tốc độ sinh), vì sao độ dài câu trả lời thường chiếm phần lớn, cách đọc p50 và p95 từ thời gian đã ghi thay vì tin vào trung bình, streaming thay đổi gì và không thay đổi gì, và cách review một script dashboard chi phí/độ trễ do AI viết trước khi tin vào các con số của nó.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Một tuần sau khi prompt của bot gợi ý được đổi thành \"giải thích từng bước kèm ví dụ\", bộ phận hỗ trợ có 41 ticket nói rằng nút gợi ý bị đứng. Bảng gợi ý trên https://app.codedev.test hiện một spinner cho tới khi toàn bộ câu trả lời về đến nơi. Giám sát người dùng thật cho thấy thời gian chờ ở trung vị tăng từ 3,7 s lên 16,5 s và p95 từ 6,1 s lên 26,8 s, và 18% request gợi ý giờ bị theo sau bởi một lần bấm Get hint thứ hai trong vòng 20 giây - thêm một request trả tiền cho cùng một gợi ý. Model, nhà cung cấp và server đều không thay đổi.",
    },

    content: [
        h2("1. Sự cố: một gợi ý mất 27 giây"),
        p("Báo cáo bug, kèm các số đo do lập trình viên trực đính kèm:"),
        code("text", `
BUG-2317  Hint panel "frozen" for 15-30 s since prompt v2
Reported by: support (41 tickets), 2026-09-22

Real-user monitoring, hint panel, click -> answer shown (ms)
              p50      p95     double clicks
prompt v1    3,700    6,100        2%
prompt v2   16,540   26,820       18%

Hint service log, medians of 2,000 calls per version (same model, same region)
prompt  input_tokens  output_tokens  ttft_ms  total_ms
v1               590            260      640     3,700
v2               610          1,350      660    16,540`, "BUG-2317"),
        p("Hãy đọc chậm hai dòng cuối. Prompt tăng 20 token và thời gian đến token đầu tiên tăng 20 ms. **Câu trả lời** tăng từ 260 lên 1.350 token, và tổng thời gian tăng 12,8 giây. Model không chậm đi. Nó được yêu cầu viết nhiều gấp năm lần, và nó viết với tốc độ khá ổn định."),
        p("Những lần bấm hai lần làm tình hình tệ hơn: một người học thấy spinner suốt 20 giây sẽ cho rằng nó đã hỏng và hỏi lại. Mỗi lần bấm thêm là một request đầy đủ thứ hai, với chi phí riêng (bài 2.1) và 16 giây riêng."),

        h2("2. Đọc bằng chứng: một lệnh gọi, ba mốc thời gian"),
        p("Mỗi lệnh gọi LLM có ba thời điểm bạn đo được: khi bạn gửi request, khi **token đầu tiên** đến, và khi **token cuối cùng** đến. Chúng chia lệnh gọi thành hai phần hành xử rất khác nhau:"),
        code("text", `
 click / request sent        first token                                   last token
 |----- TTFT: 660 ms --------|----------- generation: 15,880 ms ------------|
   network, queue,              1,350 output tokens at ~85 tokens/s
   reading the 610-token
   input (prefill)

 total = TTFT + output tokens / generation speed  =  0.66 s + 1,350 / 85 s  =  16.5 s`, "one v2 hint call"),
        bullets([
            "**Thời gian đến token đầu tiên (TTFT)** gồm mạng, thời gian chờ trong hàng đợi của nhà cung cấp và việc đọc toàn bộ input của bạn. Nó tăng theo input dài và theo tải của nhà cung cấp, và dài hơn nhiều với các model suy luận trước khi trả lời, vì phần suy luận ẩn diễn ra trước token hiển thị đầu tiên.",
            "**Tốc độ sinh** (output token mỗi giây) phụ thuộc chủ yếu vào model và phần cứng phía sau nó: model nhỏ thường nhanh hơn model lớn tính theo mỗi token, và một model cục bộ nhanh tới mức GPU hay CPU của bạn cho phép.",
            "**Độ dài output** nhân lên thời gian sinh. Đó là yếu tố duy nhất prompt của bạn điều khiển trực tiếp, và với câu trả lời dài nó chiếm phần lớn.",
        ]),
        p("Để có các con số này, bạn cần thấy token đầu tiên, nghĩa là yêu cầu một response dạng stream. Với một SDK chính thức, nó trông như sau (một ví dụ để đọc; các thử thách dùng thời gian đã ghi và không bao giờ gọi model):"),
        code("typescript", `
const started = performance.now();
let ttftMs: number | null = null;
let text = "";

const stream = await client.responses.create({
  model: HINT_MODEL,
  instructions: HINT_INSTRUCTIONS,
  input: hintInput,
  stream: true,                                   // events arrive as tokens are generated
});

for await (const event of stream) {
  if (event.type === "response.output_text.delta") {
    ttftMs ??= performance.now() - started;       // first visible text
    text += event.delta;
    sendToBrowser(event.delta);                   // e.g. as server-sent events
  }
}

const totalMs = performance.now() - started;
log({ feature: "hint-bot", model: HINT_MODEL, ttftMs, totalMs /* + the usage counts from lesson 2.1 */ });`, "hints/streamHint.ts (example)"),
        p("Một model cục bộ cho thấy cùng cách chia đó. `ollama run <model> --verbose` in nó ra sau mỗi câu trả lời: các dòng prompt eval là phía input của TTFT, còn các dòng eval là phần sinh:"),
        code("text", `
total duration:       6.12s
load duration:        25ms
prompt eval count:    912 token(s)
prompt eval duration: 790ms
prompt eval rate:     1154.43 tokens/s
eval count:           240 token(s)
eval duration:        5.27s
eval rate:            45.54 tokens/s`, "ollama --verbose (example output)"),

        h2("3. Ý tưởng cốt lõi: bạn trả giá cho độ trễ theo từng token"),
        p("Đặt công thức ở mục 2 cạnh bài 2.1 và bài học chính của chương này hiện ra: **output token quyết định cả chi phí lẫn độ trễ.** Một gợi ý dài gấp năm lần thì đắt gần gấp năm lần và chậm gần gấp năm lần mới xong. Đó là lý do \"làm câu trả lời ngắn lại\" thường là cách sửa đầu tiên và rẻ nhất cho cả hai, và vì sao nó nên được quyết định bởi những gì người học cần đọc, không phải bởi những gì model sẵn lòng viết."),
        h3("Khi nào độ trễ quan trọng, và khi nào không"),
        bullets([
            "**Có người đang chờ** (bảng gợi ý, chat, autocomplete): độ trễ chính là sản phẩm. Đặt ngân sách cho từng tính năng, ví dụ \"văn bản đầu tiên trong 1 s, gợi ý hoàn chỉnh p95 dưới 8 s\".",
            "**Không ai chờ** (bản tóm tắt góp ý khóa học hằng đêm, gắn thẻ bài diễn đàn cũ): độ trễ hầu như không quan trọng. Thay vào đó hãy tối ưu chi phí; nhiều nhà cung cấp có xử lý batch rẻ hơn dành đúng cho việc này.",
            "**Một chuỗi lệnh gọi** (phân loại câu hỏi, rồi truy xuất, rồi trả lời): độ trễ cộng dồn. Ba lệnh gọi tuần tự với p50 2 s mỗi lệnh cho p50 khoảng 6 s. Hãy chạy song song các lệnh gọi độc lập, hoặc bỏ những lệnh không làm thay đổi câu trả lời.",
        ]),
        callout("info", "Lớn hơn không phải lúc nào cũng chậm hơn, nhỏ hơn không phải lúc nào cũng nhanh hơn",
            "Tốc độ sinh phụ thuộc vào model, phần cứng của nhà cung cấp, tải ở thời điểm đó và các tính năng như suy luận. Hãy coi mọi quy tắc ước lượng là giả thuyết và kiểm tra nó với thời gian bạn tự ghi, cho prompt của bạn, vào giờ người dùng của bạn dùng tính năng."),

        challenge("chal_quiz_aif_221"),

        h2("4. p50 và p95 từ thời gian đã ghi"),
        p("\"Gợi ý mất trung bình 8 giây\" nghe như một sự thật, nhưng gần như không người học nào chờ 8 giây. Đây là 20 tổng thời gian đã ghi trong một buổi chiều, đã sắp xếp:"),
        code("text", `
 #   1    2    3    4    5    6    7    8    9   10   11   12   13   14   15   16    17    18    19    20
 s 3.1  3.4  3.6  3.9  4.2  4.4  4.5  4.8  5.0  5.1  5.3  5.6  5.9  6.2  6.8  7.5   8.9  12.4  19.7  41.0

 mean  = 161.3 / 20                  = 8.1 s   (pulled up by one 41 s call)
 p50   = value #ceil(0.50 x 20) = #10 = 5.1 s   (half the learners waited this long or less)
 p95   = value #ceil(0.95 x 20) = #19 = 19.7 s  (one learner in twenty waited longer)`, "20 hint calls, total time"),
        p("Đây là percentile kiểu **nearest-rank**: sắp xếp các giá trị, lấy giá trị ở vị trí `ceil(p / 100 x n)`, đếm từ 1. Các công cụ giám sát và database có thể nội suy giữa hai giá trị, nên con số của chúng có thể hơi khác trên mẫu nhỏ; điều quan trọng là bạn dùng một phương pháp nhất quán và một mẫu đủ lớn để có phần đuôi."),
        bullets([
            "**p50 (trung vị)** cho bạn biết trải nghiệm của một người học điển hình.",
            "**p95** cho bạn biết trải nghiệm của một trong hai mươi người học. Với 20.000 gợi ý một ngày, đó là 1.000 gợi ý mỗi ngày phải chờ bằng hoặc lâu hơn mức đó. Ticket hỗ trợ đến từ phần đuôi, không phải từ trung vị.",
            "**Trung bình cộng** hữu ích cho chi phí (hóa đơn là một tổng, bài 2.1) nhưng gây hiểu lầm với thời gian chờ: một lệnh gọi rất chậm kéo nó đi rất nhiều, và nó không mô tả ai cả.",
        ]),

        h2("5. Streaming: bắt đầu nhanh hơn, không xong nhanh hơn"),
        p("Với streaming, bảng gợi ý hiện những chữ đầu tiên sau thời gian đến token đầu tiên (660 ms) thay vì sau toàn bộ câu trả lời (16,5 s). Với thứ người học đọc từ trên xuống dưới, điều đó thay đổi cảm nhận về tính năng: người học bắt đầu đọc trong khi phần còn lại đang đến, và không ai bấm hai lần vì rõ ràng có gì đó đang diễn ra."),
        p("Những gì streaming **không** thay đổi: model sinh cùng những token đó với cùng tốc độ, câu trả lời hoàn chỉnh đến vào cùng thời điểm, và nhà cung cấp tính tiền cùng số token. Nếu vấn đề là \"câu trả lời đầy đủ mất quá lâu\" hay \"nó tốn quá nhiều\", streaming không phải cách sửa."),
        h3("Khi nào không nên stream"),
        bullets([
            "**Bạn cần toàn bộ câu trả lời trước khi dùng được nó**, như JSON phải được parse và validate, hoặc một giá trị mà code của bạn hành động theo. Hãy hiện tiến độ theo cách khác, hoặc làm output nhỏ hơn.",
            "**Câu trả lời phải được kiểm tra trước khi ai đó thấy nó**, ví dụ để chặn một lời giải hoàn chỉnh lọt vào gợi ý. Hiện token khi chúng đến nghĩa là hiện chúng trước khi kiểm tra.",
            "**Không ai đang xem**: một background job không được lợi gì từ streaming.",
        ]),
        callout("tip", "Ngừng trả tiền khi người học rời đi",
            "Cho bảng gợi ý một nút Stop và hủy request khi người học đóng bảng (một AbortController trên fetch tới API của chính bạn, và đóng stream phía upstream trên server). Nhà cung cấp có ngừng sinh hay không và khi nào, và những token nào vẫn bị tính tiền, phụ thuộc vào nhà cung cấp: hãy kiểm tra tài liệu của họ và số liệu usage của bạn thay vì giả định."),

        h2("6. Làm câu trả lời hoàn chỉnh nhanh hơn"),
        numbered([
            "**Ít output token hơn.** Yêu cầu đúng những gì bảng hiển thị (\"một gợi ý, tối đa 3 câu\") và đặt mức trần độ dài output làm giới hạn an toàn. Với BUG-2317, quay lại gợi ý ngắn và chuyển lời giải thích dài ra sau nút \"Explain more\" đã sửa cả p95 lẫn chi phí cùng lúc.",
            "**Một model nhanh hơn cho công việc.** Một model nhỏ hơn có thể đủ nhanh và đủ tốt cho gợi ý (bài 2.3 cho thấy cách quyết định bằng một eval set, không phải phỏng đoán).",
            "**Input ngắn hơn**, nếu TTFT là vấn đề: gửi bài kiểm thử đang thất bại và các dòng liên quan, không phải cả file và cả bài học.",
            "**Ít lệnh gọi tuần tự hơn**, hoặc gọi song song.",
            "**Tái sử dụng câu trả lời** khi điều đó là đúng: cùng thử thách với cùng thông báo lỗi có thể nhận cùng gợi ý đầu tiên từ cache.",
        ]),

        h2("7. Dashboard chi phí/độ trễ: review script trước khi tin nó"),
        p("Để theo dõi BUG-2317 và hóa đơn từ bài 2.1 ở cùng một chỗ, team đã nhờ một trợ lý lập trình AI viết một script dashboard nhỏ. Yêu cầu là:"),
        code("text", `
Write a script for our cost/latency dashboard. Input: recorded LLM calls of the hint bot
(model, input tokens, output tokens, time to first token in ms, total time in ms) and the
price table (USD per 1M tokens, separate input and output prices). For each model print
the number of calls, p50 time to first token, p50 and p95 total time, output tokens per
second and the total cost. Calls for a model missing from the price table must not crash
the script.`, "request sent to the AI assistant"),
        p("Trợ lý tạo ra một script gọn gàng. Một lập trình viên chạy nó trên các lệnh gọi trong một ngày tới model cục bộ mà team dùng để phát triển, so các cột độ trễ với số tính tay, thấy chúng khớp, và merge nó. Hôm sau, với các model được host trong log, dashboard báo bot gợi ý tốn khoảng 96.700 USD một ngày. Trang usage của nhà cung cấp báo khoảng 298 USD cho cùng các lệnh gọi đó."),
        p("Hãy để ý vì sao lần kiểm tra đầu tiên bỏ sót. Một model cục bộ có giá 0 mỗi token, nên mọi công thức chi phí, đúng hay sai, đều in ra 0. Dữ liệu kiểm thử không thể thất bại. Trước khi tin code do AI viết xử lý tiền hoặc đơn vị, hãy đối chiếu từng công thức với đặc tả bạn đã đưa, bằng dữ liệu có giá trị khác 0 và ít nhất hai mức giá khác nhau."),
        challenge("chal_coding_aif_222"),

        h2("8. Cách kiểm chứng các khẳng định về độ trễ"),
        bullets([
            "**Ghi log ba con số mỗi lệnh gọi**: `ttft_ms`, `total_ms` và `output_tokens`, cạnh số liệu usage từ bài 2.1. Có chúng, bạn phân biệt được \"hôm nay nhà cung cấp chậm\" (TTFT tăng, tốc độ giảm) với \"câu trả lời của chúng ta dài ra\" (output token tăng).",
            "**Đo những gì người học thấy** trong trình duyệt: `performance.now()` lúc bấm, lúc văn bản đầu tiên được render và lúc kết thúc. Thời gian đo ở server bỏ sót API của chính bạn, mạng và việc render.",
            "**Báo cáo p50 và p95 theo từng model và từng phiên bản prompt**, trên đủ số lệnh gọi để có phần đuôi (hàng trăm, không phải mười), và so sánh chúng với ngân sách độ trễ của tính năng.",
            "**Đo lại sau mỗi lần đổi prompt.** BUG-2317 do một lần sửa prompt gây ra, không phải do code hay hạ tầng.",
            "**Với model cục bộ, dùng `--verbose`** trong Ollama (hoặc các trường `eval_count` và `eval_duration` trong API của nó) và đo trên đúng phần cứng bạn sẽ chạy.",
        ]),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Đổ lỗi cho model hay mạng vì một câu trả lời dài.** Cách nhận ra: TTFT ổn định trong khi tổng thời gian tăng theo output token.",
            "**Chỉ báo cáo trung bình.** Cách nhận ra: một dashboard có một con số độ trễ cho mỗi tính năng. Hãy yêu cầu p50 và p95.",
            "**Mong streaming sửa được tổng thời gian hay chi phí.** Cách nhận ra: sau khi stream, p95 của câu trả lời hoàn chỉnh và chi phí mỗi ngày không nhúc nhích.",
            "**Không có phản hồi trong lúc chờ.** Cách nhận ra: các lần bấm đôi hoặc request lặp lại cho cùng input trong vài giây trong log.",
            "**Chỉ kiểm thử code chi phí với model miễn phí hoặc một mức giá.** Cách nhận ra: mọi bài kiểm thử đều có giá 0, hoặc giá input và output bằng nhau, nên lỗi nhầm đơn vị và nhầm giá không thể lộ ra.",
        ]),

        h2("10. Tóm tắt"),
        bullets([
            "Tổng thời gian là thời gian đến token đầu tiên cộng output token chia cho tốc độ sinh; với câu trả lời dài, độ dài output chiếm phần lớn, và nó cũng quyết định chi phí.",
            "Đánh giá độ trễ bằng p50 và p95 từ thời gian đã ghi, theo từng model và phiên bản prompt; trung bình cộng che giấu phần đuôi, nơi sinh ra các ticket hỗ trợ.",
            "Streaming làm những chữ đầu tiên xuất hiện sớm hơn, thường là điều người dùng cần, nhưng nó không làm câu trả lời hoàn chỉnh nhanh hơn hay rẻ hơn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu OpenAI API, text generation và streaming responses - platform.openai.com/docs/guides/text",
            "Tài liệu Anthropic, streaming Messages và prompt engineering - platform.claude.com/docs",
            "Tài liệu Ollama và thư viện model (ollama run --verbose, eval_count, eval_duration) - ollama.com/library",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Pull một model open-weight nhỏ bằng Ollama, hỏi nó cùng một câu với \"trả lời trong một câu\" và với \"giải thích từng bước kèm ví dụ\", rồi ghi lại eval count, eval rate và total duration từ --verbose. Vẽ tổng thời gian theo output token cho mười lần chạy mỗi loại. Nếu bạn có API key cho một model được host, đo TTFT và tổng thời gian khi streaming cho cùng các prompt, và tự tính p50 và p95 bằng tay."),
    ],
});
