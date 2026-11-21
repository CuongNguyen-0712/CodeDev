// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Neo câu trả lời vào tài liệu và cho phép nói \"Tôi không chắc\"",
    description:
        "Bot FAQ thanh toán của CodeDev hứa với một người học được hoàn tiền trong 30 ngày dù chính sách ghi 7 ngày - và system prompt của nó đã có sẵn câu \"Do not hallucinate\". Bạn sẽ học vì sao câu đó không thể có tác dụng, cách neo câu trả lời vào các tài liệu bạn cung cấp, cách biến trích dẫn nguồn thành link người dùng bấm được và bài kiểm thử kiểm tra được, cách từ chối lịch sự khi tài liệu không đề cập tới câu hỏi, và cách đo tất cả bằng một eval set nhỏ thay vì cảm giác.",

    scenario: {
        role: "Lập trình viên team tăng trưởng của CodeDev, phụ trách bot FAQ thanh toán",
        problem:
            "Bốn ngày sau khi bot hỗ trợ được sửa, ticket #2318 tới: bot FAQ thanh toán bảo một người học rằng khóa học premium có thể được hoàn tiền trong 30 ngày. Chính sách hoàn tiền ghi 7 ngày, và chỉ khi đã hoàn thành dưới 20% số bài học. Người học yêu cầu hoàn tiền vào ngày thứ 12, trích lời bot. System prompt của bot đã có sẵn \"IMPORTANT: Never make up information. Do not hallucinate.\" Trưởng team của bạn muốn một cách sửa mà bạn có thể chứng minh là hiệu quả, không phải thêm một câu nữa vào prompt.",
    },

    content: [
        h2("1. Sự cố"),
        p("Bot FAQ thanh toán được xây nhanh, bởi một team khác, trước sự cố bot hỗ trợ ở bài 3.1. Khi tin về sự cố đó lan ra, ai đó đã thêm một dòng vào system prompt của nó để phòng xa. Đây là toàn bộ prompt và cuộc hội thoại từ ticket #2318:"),
        code("text", `
You are the CodeDev billing assistant. Answer questions about prices, points and refunds.
IMPORTANT: Never make up information. Do not hallucinate.

Question: Can I get a refund for a premium course I bought last week?`, "Prompt log, request fq_3c90"),
        code("text", `
learner u_7310  Can I get a refund for a premium course I bought last week?
billing bot     Yes! Premium courses can be refunded within 30 days of purchase, no questions
                asked. Open Profile > Orders and choose "Request refund".`, "Billing widget, conversation fq_3c90"),
        code("text", `
Refunds (https://app.codedev.test/help/refunds)
A premium course can be refunded within 7 days of purchase if less than 20% of its
lessons are finished. Courses paid with points are not refunded; the points are returned
instead. Request it from Profile > Orders.`, "The refund policy page"),
        code("text", `
2026-10-24T10:42:51Z billing-bot req=fq_3c90 model=chat-small-2025-01 temperature=0.3
  input_tokens=52 output_tokens=41 docs_attached=0 finish_reason=stop`, "billing-bot request log"),
        p("Bạn đã thấy kiểu sự cố này: `docs_attached=0`, một prompt lần nào cũng đòi câu trả lời, và một câu trả lời trôi chảy, cụ thể. \"30 ngày, không cần lý do\" là một trong những cụm từ về hoàn tiền phổ biến nhất trên web, và đó là lý do nó là một phần tiếp nối có khả năng cao. Dòng mới trong prompt không thay đổi gì, và bài học này giải thích vì sao."),

        h2("2. Vì sao riêng \"Do not hallucinate\" không thể có tác dụng"),
        p("Một chỉ dẫn chỉ có thể thay đổi những gì model làm với thông tin nó có. \"Do not hallucinate\" giả định hai thứ mà model không có:"),
        bullets([
            "**Sự thật.** Chính sách hoàn tiền không có trong prompt và gần như chắc chắn không có trong dữ liệu huấn luyện: đó là trang riêng của CodeDev, và nó có thể đã thay đổi sau cutoff của model. Không chỉ dẫn nào có thể tạo ra con số \"7 ngày\" còn thiếu.",
            "**Một cảm nhận đáng tin cậy về điều nó không biết.** Model viết ra các token tiếp theo có khả năng cao nhất. Nó không có tín hiệu riêng nào báo \"câu này là bịa\": \"30 ngày\" và \"7 ngày\" được tạo ra bởi cùng một quá trình. Yêu cầu nó \"chắc chắn 100%\" là đòi một phép kiểm tra mà nó không thể làm một cách đáng tin cậy.",
        ]),
        p("Những chỉ dẫn như vậy không vô dụng - cho model biết phải cư xử thế nào khi thiếu thông tin là một phần của một prompt tốt, như bạn sẽ thấy bên dưới. Chúng vô dụng khi **đứng một mình**, và tác dụng của chúng không được đo. Một số prompt có câu \"chỉ trả lời nếu bạn chắc chắn\" bắt đầu từ chối những câu hỏi model trả lời được, và không ai nhận ra vì không ai đếm. Cách sửa giống bài 3.1: đưa cho model sự thật, một quy tắc và một lối thoát - rồi đo."),
        callout("info", "Khi nào không cần grounding",
            "Grounding dành cho các câu hỏi có câu trả lời mang tính sự thật nằm trong tài liệu của bạn: giá, giới hạn, chính sách, signature của API, hạn chót. Một model soạn tin nhắn chào mừng, gợi ý tên cho nhóm học hay diễn đạt lại một gợi ý thì không cần nguồn, và ép trích dẫn ở đó chỉ làm output tệ hơn. Hãy quyết định theo từng tính năng, không phải cho cả sản phẩm."),

        h2("3. Grounding dựa trên các tài liệu được cung cấp"),
        p("Grounding nghĩa là câu trả lời được dựng từ các tài liệu bạn đưa vào prompt, không phải từ trí nhớ của model. Phiên bản đơn giản nhất chạy được có ba bước:"),
        numbered([
            "**Chia các trang trợ giúp thành những mục ngắn với id ổn định**, như `refund-policy`, `points-pricing`, `certificates`. Một mục, một chủ đề. Id không được thay đổi khi nội dung được sửa, vì trích dẫn, log và bài kiểm thử đều tham chiếu tới nó.",
            "**Truy xuất vài mục cho mỗi câu hỏi.** Bắt đầu với cách tìm kiếm đơn giản nhất chạy được trên các trang của bạn: so khớp từ khóa hay tag trên vài chục mục thường là đủ. Chuyển sang tìm kiếm bằng embedding (vector) khi eval set cho thấy mục đúng không được tìm thấy - không phải trước đó.",
            "**Đưa các mục đứng đầu vào prompt** dưới dạng `[id] title` cộng nội dung, với quy tắc chỉ trả lời từ chúng và trích dẫn id, cùng một câu \"Tôi không chắc\" được phép. Vừa bao nhiêu mục là một quyết định ngân sách: mỗi mục tốn input token (bài 2.1) và chỗ trong context window (bài 1.2).",
        ]),
        p("Grounding không làm model trở nên không thể sai. Nó vẫn có thể đọc nhầm một mục hoặc ghép sai hai mục. Điều nó thay đổi là giờ mọi câu trả lời đều có một **nguồn** mà bạn có thể đưa ra, kiểm tra và kiểm thử - và khi tài liệu sai, bạn sửa tài liệu, không phải model."),

        h2("4. Trích dẫn mà người dùng bấm được"),
        p("Một trích dẫn như `[refund-policy]` có ích hai lần: người dùng có thể mở trang và tự đọc quy tắc, và code của bạn có thể kiểm tra rằng câu trả lời gắn với một trang thực sự có trong prompt. Đừng bao giờ hiển thị trích dẫn dưới dạng id thô, và đừng bao giờ tin chúng một cách mù quáng: model có thể tạo ra một id trông đúng nhưng chưa từng được gửi, giống hệt cách nó tạo ra `force: true`."),
        code("typescript", `
type Section = { id: string; title: string; url: string; text: string };
type Checked =
  | { kind: "answer"; text: string; links: { title: string; url: string }[] }
  | { kind: "unsure"; text: string }
  | { kind: "reject"; reason: string };

const CITATION = /\\[([a-z0-9-]+)\\]/g;

function checkAnswer(answer: string, sent: Section[]): Checked {
  if (answer.startsWith("I'm not sure")) return { kind: "unsure", text: answer };
  const ids = [...new Set([...answer.matchAll(CITATION)].map((m) => m[1]))];
  if (ids.length === 0) return { kind: "reject", reason: "no citation" };
  const links: { title: string; url: string }[] = [];
  for (const id of ids) {
    const section = sent.find((s) => s.id === id);
    if (!section) return { kind: "reject", reason: \`cites \${id}, which was not in the prompt\` };
    links.push({ title: section.title, url: section.url });
  }
  return { kind: "answer", text: answer.replace(CITATION, "").trim(), links };
}`, "lib/bot/checkAnswer.ts"),
        p("Một câu trả lời bị loại không bao giờ được hiển thị. Thay vào đó widget hiện thông báo \"Tôi không chắc\" lịch sự (mục 5) và request được ghi log kèm lý do, để một loạt câu trả lời bị loại hiện lên trên dashboard. Các link được hiển thị dưới câu trả lời dưới dạng \"Source: Refunds\" kèm URL của trang - người dùng không cần tin bot, họ có thể tự kiểm tra."),
        callout("tip", "Kiểm tra điều được khẳng định, không chỉ id",
            "Một id hợp lệ chứng minh trang đó có trong prompt, không chứng minh trang đó nói đúng điều câu trả lời nói. Trong eval set (mục 6), hãy thêm một cụm từ kỳ vọng cho các sự thật quan trọng - ví dụ câu trả lời về hoàn tiền phải chứa \"7 days\" - để một trích dẫn đúng đi kèm con số sai vẫn thất bại."),

        challenge("chal_quiz_aif_321"),

        h2("5. Từ chối lịch sự khi tài liệu không đề cập"),
        p("\"Tôi không chắc\" là một câu trả lời đúng khi tài liệu không trả lời được câu hỏi. Nó chỉ là một câu trả lời tốt nếu nó hữu ích. Hãy so sánh:"),
        code("text", `
Bad:   I'm sorry, I cannot help with that.
Good:  I'm not sure - the help pages I have do not cover refunds for courses paid
       partly with points. A person on the billing team can check your order:
       [Contact billing support]   Related: Refunds`, "Two ways to say \"I'm not sure\""),
        bullets([
            "**Nói rõ điều gì không được đề cập**, bằng chính lời của người dùng, để họ biết bot đã hiểu câu hỏi.",
            "**Đưa ra bước tiếp theo**: chuyển cho con người (một form hỗ trợ đính kèm cuộc hội thoại) và, nếu bước truy xuất tìm thấy thứ gì gần đúng, một link tới nó.",
            "**Đừng xin lỗi liên tục hay đoán \"có lẽ\"**. Một phỏng đoán rào đón vẫn là phỏng đoán; người học trong ticket #2318 cũng sẽ làm theo câu \"có lẽ là 30 ngày\".",
            "**Cẩn thận với việc từ chối quá mức.** Một bot nói \"Tôi không chắc\" với mọi thứ thì an toàn và vô dụng. Eval set phải chứa những câu hỏi trả lời được mà bot được kỳ vọng sẽ trả lời.",
        ]),

        h2("6. Đo bằng một eval set nhỏ"),
        p("Bạn không thể nhìn thấy ảo giác bằng cách đọc vài câu trả lời: câu sai trông y hệt câu đúng. Nhưng bạn có thể đếm chúng. Eval set là một danh sách các câu hỏi thật, mỗi câu được gắn nhãn câu trả lời đúng trông như thế nào:"),
        code("json", `
[
  { "question": "Can I get a refund for a premium course I bought last week?",
    "mustCite": "refund-policy", "mustContain": "7 days" },
  { "question": "What happens to my points if a course is refunded?",
    "mustCite": "refund-policy", "mustContain": "points are returned" },
  { "question": "How many points does a premium course cost?", "mustCite": "points-pricing" },
  { "question": "Can I get a refund for a course my company paid by invoice?", "mustBeUnsure": true },
  { "question": "Can I pay for a course in instalments?", "mustBeUnsure": true }
]`, "eval/billing-bot.cases.json"),
        p("Mỗi lần chạy xếp mọi câu trả lời vào một trong bốn nhóm: **có grounding** (trích dẫn đúng trang kỳ vọng, chứa cụm từ kỳ vọng), **không chắc một cách đúng đắn**, **bịa** (một câu trả lời ở chỗ lẽ ra phải là \"Tôi không chắc\", hoặc một sự thật sai) và **từ chối quá mức** (\"Tôi không chắc\" ở chỗ tài liệu có câu trả lời). Bắt đầu với 20-30 case lấy từ ticket thật, gồm mọi câu hỏi từng gây sự cố, và thêm một case mỗi khi có một câu trả lời sai mới được báo."),
        code("text", `
billing-bot eval, 24 cases            grounded  unsure-ok  invented  over-refused
prompt v1 ("Do not hallucinate")         0          1         23          0
prompt v2 (docs + rule + I'm not sure)  17          5          1          1`, "Eval report on recorded fixtures"),
        p("Bản báo cáo chính là bằng chứng mà trưởng team yêu cầu: câu thêm vào của v1 không tạo ra câu trả lời có grounding nào, v2 sửa được hầu hết các case và cho thấy chính xác hai case nào vẫn thất bại. Hai case đó trở thành các task tiếp theo - có thể là một mục mà bước truy xuất bỏ sót, có thể là một trang cần viết lại. Chạy nó trên fixture đã ghi trong CI cho mọi thay đổi prompt, và với model thật, vài lần cho mỗi case, trước mỗi release và mỗi lần nâng cấp model."),

        h2("7. Cách kiểm chứng"),
        bullets([
            "**Câu hỏi gây sự cố là một eval case** có `mustCite` và `mustContain`, và nó thất bại trên prompt cũ. Một cách sửa không chuyển case đó từ đỏ sang xanh thì không phải là cách sửa.",
            "**Các case không trả lời được đạt** với \"Tôi không chắc\", và các case trả lời được không bị từ chối quá mức. Cả hai con số đều có trong báo cáo, không chỉ tỷ lệ thành công.",
            "**Phép kiểm tra trích dẫn chạy trên production**: `checkAnswer` loại các câu trả lời thiếu trích dẫn hoặc trích dẫn không xác định, và tỷ lệ bị loại có trên dashboard của bot.",
            "**Các lần bấm vào nguồn và \"report a wrong answer\"** (bài 3.4) được ghi log kèm request id, để một câu trả lời bị báo có thể được phát lại với đúng prompt của nó.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Sửa ảo giác chỉ bằng câu chữ.** \"Do not hallucinate\", \"hãy chính xác\", \"chỉ khi chắc chắn 100%\". Cách nhận ra: diff của cách sửa thêm câu vào prompt nhưng không thêm tài liệu và không thêm bài kiểm thử.",
            "**Trích dẫn không ai kiểm tra.** `[id]` của model được hiển thị nguyên trạng, hoặc bị bỏ qua. Cách nhận ra: tìm trong code chỗ trích dẫn được phân tích; nếu không có gì so sánh chúng với các mục đã gửi, một id bịa sẽ đi thẳng tới người dùng.",
            "**Từ chối mà không có lối đi tiếp.** \"I cannot help with that\" kết thúc cuộc hội thoại và để người dùng tự đoán. Cách nhận ra: đọc thông báo không chắc trong widget - nó có đưa ra một người thật và một trang liên quan không?",
            "**Eval set chỉ có câu hỏi trả lời được.** Nó thưởng cho một bot luôn trả lời và không bao giờ kiểm thử \"Tôi không chắc\". Cách nhận ra: đếm các case `mustBeUnsure`; nhắm tới ít nhất một trên năm.",
            "**Dùng tìm kiếm vector ngay từ đầu.** Nó thêm một service, một index và chi phí trước khi bạn biết truy xuất có phải là vấn đề hay không. Cách nhận ra: báo cáo eval cho thấy mục đúng có nằm trong prompt hay không; chỉ cải thiện truy xuất khi nó không nằm ở đó.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "\"Do not hallucinate\" không thêm sự thật nào và đòi một phép tự kiểm tra mà model không thể làm một cách đáng tin cậy; grounding thêm sự thật bằng cách đưa tài liệu của bạn, với id ổn định, vào prompt.",
            "Trích dẫn trở thành link người dùng bấm được và phép kiểm tra code của bạn chạy được: một câu trả lời không trích dẫn gì, hoặc trích dẫn một trang không được gửi, bị loại và thay bằng một câu \"Tôi không chắc\" lịch sự kèm bước tiếp theo.",
            "Một eval set nhỏ có cả câu hỏi trả lời được và không trả lời được đo các câu trả lời có grounding, không chắc, bịa và từ chối quá mức - ở mọi thay đổi prompt và mọi lần nâng cấp model.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Anthropic: prompt engineering overview và \"Reduce hallucinations\" (để model nói rằng nó không biết, trả lời từ trích đoạn của tài liệu được cung cấp, kiểm chứng bằng trích dẫn) - platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview",
            "Tài liệu OpenAI: text generation và prompting - platform.openai.com/docs/guides/text",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): một eval set cho bot của chính bạn",
            "Lấy mười câu hỏi mà một người dùng thật có thể hỏi về một sản phẩm bạn biết - một khóa học, một thư viện, API nội bộ của team bạn. Với mỗi câu, ghi id của mục trả lời nó, một cụm từ kỳ vọng, hoặc mustBeUnsure. Cho ít nhất hai câu là không trả lời được và một câu gần với một chủ đề có trong tài liệu nhưng không được đề cập (như vụ hoàn tiền qua hóa đơn ở trên). Sau đó tự chạy chúng với bất kỳ chatbot nào hai lần: một lần không có tài liệu và một lần có dán các mục liên quan vào, rồi đếm bốn nhóm."),
    ],
});
