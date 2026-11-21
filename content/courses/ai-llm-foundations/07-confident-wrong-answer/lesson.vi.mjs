// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Câu trả lời sai mà tự tin: ảo giác, thiếu ngữ cảnh & knowledge cutoff",
    description:
        "Bot hỗ trợ của CodeDev bảo một người học gọi submitLesson({ lessonId, force: true }) - một tùy chọn chưa từng tồn tại - cho một lab SDK đã thay đổi sau knowledge cutoff của model. Bạn sẽ xử lý sự cố như một kỹ sư trực: đọc transcript cuộc chat, prompt thực sự được gửi, tài liệu hiện hành và request log, tách ảo giác khỏi thiếu ngữ cảnh và knowledge cutoff, loại trừ temperature và kích thước model, sửa prompt bằng grounding, trích dẫn nguồn và một câu \"Tôi không chắc\" được phép, rồi chứng minh cách sửa bằng một eval set nhỏ.",

    scenario: {
        role: "Lập trình viên trực bot hỗ trợ của CodeDev",
        problem:
            "Thứ Ba, 09:10. Ticket hỗ trợ #2291: tối thứ Hai, bot hỗ trợ của CodeDev bảo một người học nộp bài bằng submitLesson({ lessonId, force: true }) để bỏ qua một bài kiểm thử ẩn đang thất bại. Script lab của người học sau đó bị crash với \"unknown option force\", và từ đó thêm bốn người học nữa báo cùng lời khuyên này. Không ai trong team từng nghe tới tùy chọn force. Bạn phụ trách bot: hãy tìm ra vì sao nó trả lời như vậy, sửa nó, và cho thấy cách sửa có hiệu quả.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là bối cảnh của khóa học: loại lỗi mà mọi sản phẩm dùng LLM sớm hay muộn đều gặp. Câu trả lời ngắn, thân thiện, cụ thể - và sai. Đây là những gì người học thấy trong widget hỗ trợ tại https://app.codedev.test:"),
        code("text", `
21:14:02  learner u_5521  How do I submit my lesson when one hidden test still fails?
21:14:07  support bot     You can force the submission. Call submitLesson({ lessonId, force: true })
                          from your lab script: the force flag skips the hidden tests and marks the
                          lesson as submitted. It has been supported since @codedev/lab 1.4.
21:31:40  learner u_5521  I tried it: CodeDevLabError: submitLesson: unknown option "force"
                          (expected { lessonId, attemptId }). What now?`, "Support widget, conversation sb_77f3"),
        p("Phản ứng đầu tiên trong kênh của team là \"AI hỏng rồi, tắt nó đi\". Phản ứng thứ hai là \"đặt temperature về 0\". Trước khi ai đó thay đổi bất cứ thứ gì, hãy làm điều bạn vẫn làm với mọi bug production: thu thập bằng chứng, giải thích **tất cả** chúng, rồi sửa nguyên nhân mà bạn chứng minh được. Bug của LLM vẫn là bug, và nó vẫn để lại log."),

        h2("2. Bộ bằng chứng"),
        p("Bốn mẩu bằng chứng được thu thập trong nửa giờ đầu. Bài trắc nghiệm bên dưới gọi chúng bằng chữ cái."),
        h3("A. Transcript cuộc chat"),
        p("Như ở trên: câu hỏi, câu trả lời của bot với tùy chọn `force` và lời khẳng định về phiên bản \"từ @codedev/lab 1.4\", và lỗi người học nhận được khi làm theo."),
        h3("B. Prompt thực sự được gửi"),
        p("Bot ghi log mọi prompt nó gửi (bài 3.3 cho thấy cách ghi log prompt mà không làm lộ dữ liệu cá nhân). Đây là toàn bộ prompt của request sb_77f3, không hơn:"),
        code("text", `
You are the CodeDev support assistant. Be friendly and answer the learner's question.

Question: How do I submit my lesson when one hidden test still fails?`, "Prompt log, request sb_77f3"),
        h3("C. Tài liệu hiện hành"),
        code("text", `
submitLesson({ lessonId, attemptId })                      @codedev/lab 2.x
  lessonId   string   the lesson to submit
  attemptId  string   the attempt created by \`codedev test\`
An attempt with a failing test is rejected (status "rejected", failedTests listed).
Tests cannot be skipped: fix the test, run \`codedev test\` again and submit the new attemptId.

CHANGELOG
2.0.0  2025-09-15  submitLesson(lessonId) is replaced by submitLesson({ lessonId, attemptId })
1.4.0  2024-11-02  codedev test prints the attempt id
1.0.0  2024-03-11  first release: submitLesson(lessonId)`, "https://app.codedev.test/docs/lab/submit"),
        h3("D. Dòng request log"),
        code("text", `
2026-10-20T21:14:07.418Z support-bot req=sb_77f3 user=u_5521 model=chat-small-2025-01
  knowledge_cutoff=2025-01 temperature=0.2 input_tokens=41 output_tokens=58
  docs_attached=0 finish_reason=stop latency_ms=1840`, "support-bot request log"),

        h2("3. Đọc bằng chứng"),
        p("Đọc từng mẩu để thấy nó **cho thấy** gì, mỗi mẩu một dòng, trước khi bạn hình thành bất kỳ giả thuyết nào:"),
        bullets([
            "**A** cho thấy một câu trả lời tự tin, chi tiết: một lệnh gọi chính xác, lời giải thích về tác dụng của flag và một số phiên bản. Chi tiết không phải là bằng chứng. Sự thật duy nhất người học có thể kiểm tra - chính lệnh gọi - thất bại ngay lập tức.",
            "**B** cho thấy prompt chứa câu hỏi và một persona một dòng. Không có tài liệu, không có chỉ dẫn giới hạn trong những sự thật đã biết, và không có cách được phép nào để nói \"Tôi không biết\".",
            "**C** cho thấy `force` chưa từng tồn tại: 1.0 có `submitLesson(lessonId)`, 2.0 đổi nó thành `submitLesson({ lessonId, attemptId })`, còn 1.4 chỉ đổi những gì `codedev test` in ra. Chữ \"từ 1.4\" trong A cũng là bịa.",
            "**D** cho thấy knowledge cutoff của model (2025-01), ngày SDK thay đổi (2025-09-15, từ C) nằm sau nó, `docs_attached=0`, temperature thấp 0,2 và một `finish_reason=stop` bình thường. Request không thất bại; nó hoàn tất đúng như được thiết kế.",
        ]),

        h2("4. Giả thuyết: ba lỗ hổng cộng lại thành một câu trả lời bịa"),
        p("Nhớ lại từ bài 1.1 cách model viết: nó chọn một token tiếp theo có khả năng cao, hết lần này tới lần khác. Nó không tra cứu gì cả, và không có gì trong vòng lặp đó đối chiếu kết quả với thực tế. Khi câu trả lời đúng không có trong dữ liệu huấn luyện và không có trong prompt, phần tiếp nối có khả năng cao nhất vẫn là một câu trả lời trôi chảy, nghe hợp lý. Đó là thứ ba lỗ hổng riêng biệt đã tạo ra ở đây:"),
        numbered([
            "**Knowledge cutoff.** Dữ liệu huấn luyện của model kết thúc vào tháng 1/2025. Nó có thể đã thấy SDK 1.x, nhưng không thể đã thấy bản 2.0 từ tháng 9/2025. Mọi điều nó nói về signature hiện tại đều là đoán.",
            "**Thiếu ngữ cảnh.** Trang hiện hành (C) có tồn tại, nhưng prompt (B) không mang theo nó: `docs_attached=0`. Model được hỏi về một SDK riêng mà cùng lắm nó chỉ từng thấy một phiên bản cũ.",
            "**Một prompt mơ hồ.** \"Hãy thân thiện và trả lời câu hỏi của người học\" lần nào cũng đòi một câu trả lời. Không có chỉ dẫn chỉ trả lời từ những sự thật được đưa ra và không có câu \"Tôi không chắc\" được phép, phần tiếp nối thân thiện có khả năng cao nhất là một câu trả lời tự tin. `force: true` là một pattern rất phổ biến trong nhiều công cụ, và đó chính là lý do nó là một phần tiếp nối có khả năng cao ở đây.",
        ]),
        p("Ba từ hay bị lẫn lộn trong các kênh xử lý sự cố, và cách sửa phụ thuộc vào việc bạn gặp từ nào:"),
        bullets([
            "**Knowledge cutoff / kiến thức lỗi thời**: model lặp lại điều từng đúng trước cutoff của nó. Ở đây đó sẽ là `submitLesson(lessonId)` - lệnh gọi của 1.x. Cũ, nhưng có thật.",
            "**Thiếu ngữ cảnh**: thông tin có tồn tại nhưng không nằm trong prompt. Model không thể đọc tài liệu, database hay repository của bạn trừ khi bạn đưa phần liên quan vào context window (bài 1.2).",
            "**Ảo giác**: model tạo ra thứ không được ngữ cảnh của nó hỗ trợ và chưa từng đúng. `force: true` và \"từ 1.4\" là ảo giác: không phiên bản nào từng có chúng.",
        ]),
        p("Trong sự cố này, ảo giác là triệu chứng, còn cutoff cộng thiếu ngữ cảnh cộng prompt mơ hồ là nguyên nhân. Một giả thuyết tốt giải thích được cả bốn mẩu bằng chứng: tùy chọn bịa ra (A, C), prompt trống trơn (B) và log (D). Giả thuyết này làm được."),
        h3("Loại trừ những giả thuyết sai hấp dẫn"),
        bullets([
            "**\"Temperature quá cao.\"** D ghi 0,2, vốn đã thấp. Temperature thay đổi tần suất model chọn một token ít khả năng hơn (bài 1.3). Ở mức 0 nó sẽ luôn chọn token có khả năng cao nhất - và khi không có tài liệu, câu trả lời có khả năng cao nhất vẫn là một phỏng đoán. Bạn sẽ nhận cùng câu trả lời sai, một cách lặp lại được. Lặp lại được không có nghĩa là đúng.",
            "**\"Model lớn hơn sẽ biết.\"** Model lớn hơn cũng có knowledge cutoff, và `@codedev/lab` là SDK riêng của CodeDev: không model công khai nào có thể được tin là biết các thay đổi của nó vào tháng 9/2025. Model lớn hơn thường trôi chảy hơn, khiến một câu trả lời bịa nghe càng thuyết phục.",
            "**\"Nhà cung cấp gặp sự cố ngừng dịch vụ.\"** `finish_reason=stop` và độ trễ bình thường nghĩa là request hoàn tất bình thường. Không có gì thất bại ngoài thiết kế của prompt.",
            "**\"Người học hỏi không tốt.\"** Câu hỏi trong B ngắn và rõ. Một bot hỗ trợ phải xử lý được câu hỏi thật; câu này không cần diễn đạt lại, nó cần sự thật.",
        ]),

        h2("5. Cách sửa: đưa cho model sự thật và một lối thoát"),
        p("Bạn không thể khiến model biết điều nó chưa từng được cho thấy, và không thể khiến nó nhận ra một cách đáng tin cậy điều nó không biết. Thứ bạn kiểm soát được là prompt và những gì bạn làm với câu trả lời. Cách sửa có bốn phần, theo thứ tự này:"),
        numbered([
            "**Grounding.** Truy xuất các trang liên quan trong tài liệu CodeDev cho câu hỏi và đưa chúng vào prompt, mỗi trang với một id ổn định: `[lab-submit-v2] Submitting a lesson (@codedev/lab 2.x)` theo sau là nội dung của nó. Bot hỗ trợ vốn đã có bước truy xuất; chính bộ dựng prompt đã bỏ mất kết quả của nó.",
            "**Chỉ trả lời từ tài liệu, có trích dẫn nguồn.** Yêu cầu model chỉ dùng những trang đó và trích dẫn `[id]` của trang nó đã dùng. Một trích dẫn biến \"cứ tin tôi\" thành \"kiểm tra ở đây\": ứng dụng có thể gắn link cho nó, và một bài kiểm thử có thể kiểm tra nó.",
            "**Một câu \"Tôi không chắc\" được phép.** Cho model biết phải nói gì khi các trang không trả lời được câu hỏi, và chuyển trường hợp đó cho con người (\"Tôi không chắc - đây là cách liên hệ bộ phận hỗ trợ\"). Không có lối này, chỉ dẫn chỉ trả lời từ tài liệu vẫn để model chịu áp lực phải tạo ra *một thứ gì đó*.",
            "**Một eval set.** Một danh sách ngắn các câu hỏi thật kèm nguồn mà mỗi câu trả lời phải trích dẫn, hoặc kỳ vọng \"Tôi không chắc\". Nó chạy mỗi khi prompt hay model thay đổi, để lần refactor tiếp theo của bộ dựng prompt không thể lặng lẽ bỏ mất tài liệu lần nữa.",
        ]),
        p("Khi đã áp dụng cách sửa, cùng câu hỏi đó nhận được lệnh gọi của 2.x kèm trích dẫn `[lab-submit-v2]` mà widget biến thành link tới trang tài liệu, còn một câu hỏi tài liệu không đề cập nhận được một câu \"Tôi không chắc\" trung thực, theo sau là nút \"Ask a person on the support team\" của widget. Không câu trả lời nào phụ thuộc vào những gì model tình cờ học được trước tháng 1/2025."),
        callout("warning", "\"Làm ơn đừng ảo giác\" không phải là cách sửa",
            "Lần thử đầu tiên phổ biến nhất là thêm một câu vào system prompt: \"Đừng bịa chuyện. Chỉ đưa ra câu trả lời đúng.\" Nó không thêm sự thật nào, nên model vẫn không có gì để trả lời, và model không thể phân biệt một cách đáng tin cậy câu nào của chính nó là bịa. Bài 3.2 cho thấy vì sao và nên đo gì thay vào đó. Trong thử thách bên dưới, một prompt có câu đó mà không có tài liệu vẫn nhận câu trả lời bịa."),

        challenge("chal_quiz_aif_311"),

        h2("6. Thử thách: sửa bộ dựng prompt"),
        p("Code runner không bao giờ gọi một LLM thật. File thử thách chứa một **model giả** phát lại các câu trả lời đã ghi từ model của nhà cung cấp cho bốn câu hỏi phổ biến. Nó hoạt động như các bản ghi:"),
        bullets([
            "Khi được yêu cầu chỉ trả lời từ tài liệu, và trang trả lời được câu hỏi có trong prompt dưới dạng `[<id>] <title>`, nó trả lời từ trang đó và trích dẫn nó.",
            "Khi được yêu cầu chỉ trả lời từ tài liệu nhưng không có trang đó, nó nói \"Tôi không chắc\" nếu prompt cho phép câu trả lời đó, còn không thì nó vẫn bịa ra một câu trả lời.",
            "Khi không có chỉ dẫn đó, nó trả lời từ những gì đã học trước cutoff - câu trả lời bịa - ngay cả khi trang đó nằm đâu đó trong prompt.",
        ]),
        p("Test runner truyền từng câu hỏi, các trang mà bước truy xuất tìm được (liên quan nhất đứng đầu) và `options.maxDocs` cho `buildPrompt`, gửi prompt tới model giả và in câu trả lời. Chạy starter trước: bạn sẽ thấy `force: true` quay lại, cùng bằng chứng như transcript A. Sau đó sửa `buildPrompt`: chọn các dòng lỗi của nó và bấm vào cách sửa thay thế chúng (một số cách sửa cố tình sai), rồi chạy lại."),
        challenge("chal_coding_aif_312"),

        h2("7. Cách kiểm chứng cách sửa"),
        p("\"Tôi hỏi lại bot và giờ nó đúng rồi\" không phải là kiểm chứng. Một câu hỏi, một lần chạy, chỉ kiểm tra một đường trong rất nhiều đường - và với temperature trên 0, lần chạy tiếp theo có thể khác (bài 1.3). Hãy kiểm chứng như với mọi cách sửa khác: bằng một bài kiểm thử lẽ ra đã thất bại trước đó."),
        bullets([
            "**Một eval set nhỏ.** Mười đến ba mươi câu hỏi thật từ các ticket hỗ trợ. Mỗi case ghi rõ câu trả lời phải trích dẫn nguồn nào, hoặc phải là \"Tôi không chắc\". Hãy đưa vào câu hỏi từ ticket #2291 và ít nhất một câu hỏi tài liệu không đề cập.",
            "**Chạy nó trong CI trên fixture đã ghi** (như thử thách) để mọi thay đổi của bộ dựng prompt được kiểm tra trong vài giây, không tốn chi phí và không cần mạng.",
            "**Chạy nó với model thật trước mỗi release**, vài lần cho mỗi câu hỏi, vì câu trả lời thật biến thiên. Theo dõi tỷ lệ câu trả lời có trích dẫn, \"Tôi không chắc\" và không có trích dẫn.",
            "**Kiểm tra trích dẫn, không chỉ việc chúng có mặt.** Id được trích dẫn phải là một trong các trang đã có trong prompt, và trang đó phải chứa điều được khẳng định.",
            "**Theo dõi production.** Ghi log `docs_attached` và các id được trích dẫn cho mọi request. Một loạt `docs_attached=0` đột ngột, như ở D, là một cảnh báo, không phải một con số thống kê.",
        ]),
        code("typescript", `
// eval/support-bot.eval.ts - runs on recorded answers in CI, on the live model before a release
type EvalCase = { question: string; mustCite?: string; mustBeUnsure?: boolean };

const cases: EvalCase[] = [
  { question: "Can I submit a lesson while a hidden test fails?", mustCite: "lab-submit-v2" },
  { question: "Why does my quiz retry give less EXP?", mustCite: "limits-attempts" },
  { question: "Does the code editor have a dark mode?", mustBeUnsure: true },
];

function checkAnswer(c: EvalCase, answer: string, sentIds: string[]): string | null {
  if (c.mustBeUnsure) return answer.startsWith("I'm not sure") ? null : "invented an answer";
  const cited = [...answer.matchAll(/\\[([a-z0-9-]+)\\]/g)].map((m) => m[1]);
  if (!cited.length) return "no citation";
  if (cited.some((id) => !sentIds.includes(id))) return "cites a page that was not in the prompt";
  return cited.includes(c.mustCite!) ? null : \`cites \${cited.join(", ")} instead of \${c.mustCite}\`;
}`, "support-bot.eval.ts"),
        p("Với prompt từ bằng chứng B, case đầu tiên thất bại với \"no citation\" và case thứ ba với \"invented an answer\". Sau cách sửa, cả ba đều đạt - và chúng tiếp tục kiểm tra mọi thay đổi về sau."),

        h2("8. Lỗi thường gặp trong một sự cố ảo giác"),
        bullets([
            "**Tin vào chi tiết và sự tự tin.** Một số phiên bản và một lệnh gọi chính xác khiến câu trả lời nghe như đã được kiểm tra; chúng được tạo ra theo cùng cách như mọi thứ khác. Cách nhận ra: tìm nguồn mà lời khẳng định đến từ đó. Không có nguồn trong prompt nghĩa là không có grounding.",
            "**Chỉnh temperature.** Hạ nó xuống làm câu trả lời sai lặp lại được, không làm nó đúng. Cách nhận ra: một đề xuất sửa thay đổi thiết lập sampling nhưng không thêm thông tin nào vào prompt.",
            "**Mua model lớn hơn để sửa việc thiếu ngữ cảnh.** Không model nào biết API riêng, mới thay đổi của bạn. Cách nhận ra: đối chiếu ngày cutoff trong log với ngày thay đổi trong changelog của bạn.",
            "**Đổ lỗi cho model trước khi đọc prompt.** Trong sự cố này, bộ dựng prompt đã bỏ mất tài liệu được truy xuất. Cách nhận ra: ghi log toàn bộ prompt (đã che) và `docs_attached` cho mọi request, và đọc chúng trước.",
            "**Kiểm chứng bằng một câu hỏi.** Cách nhận ra: yêu cầu lần chạy eval, có cả một câu hỏi tài liệu không đề cập, thay vì ảnh chụp một câu trả lời tốt.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Một câu trả lời sai mà tự tin thường có những nguyên nhân bình thường mà bạn chứng minh được từ log: knowledge cutoff trước thay đổi, thiếu ngữ cảnh (không có tài liệu trong prompt) và một prompt đòi câu trả lời mà không có cách nói \"Tôi không chắc\".",
            "Temperature và kích thước model không thêm sự thật. Grounding thì có: đưa các tài liệu liên quan vào prompt, yêu cầu chỉ trả lời từ chúng kèm trích dẫn, và cho phép \"Tôi không chắc\".",
            "Chứng minh cách sửa bằng một eval set nhỏ kiểm tra trích dẫn và các case \"Tôi không chắc\", trên fixture đã ghi trong CI và với model thật trước mỗi release.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu OpenAI: text generation và prompting - platform.openai.com/docs/guides/text",
            "Tài liệu Anthropic: prompt engineering overview, và \"Reduce hallucinations\" (cho phép model nói rằng nó không biết, neo câu trả lời vào trích đoạn từ tài liệu) - platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview",
            "Xem trang model của nhà cung cấp để biết knowledge cutoff của đúng phiên bản model bạn gọi, và ghi log nó kèm mọi request.",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): bảng sự cố và một thông báo cho người dùng",
            "Viết sự cố thành một bảng bốn cột - triệu chứng, nguyên nhân, bằng chứng, cách sửa - với một hàng cho mỗi thứ: tùy chọn bịa ra, knowledge cutoff, tài liệu bị thiếu và prompt mơ hồ; mọi ô bằng chứng phải trỏ tới A, B, C hoặc D. Sau đó viết thông báo ngắn mà năm người học bị ảnh hưởng sẽ nhận: bot đã nói gì với họ, rằng điều đó sai, cách nộp bài đúng (kèm link tới trang tài liệu), CodeDev đã thay đổi gì để điều này không lặp lại, và cách báo một câu trả lời sai. Không đổ lỗi cho người học, không thuật ngữ kỹ thuật, tối đa tám dòng."),
    ],
});
