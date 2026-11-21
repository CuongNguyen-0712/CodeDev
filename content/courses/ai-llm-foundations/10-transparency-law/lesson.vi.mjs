// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cho người dùng biết đó là AI: nghĩa vụ minh bạch trong Luật Trí tuệ nhân tạo của Việt Nam & EU AI Act",
    description:
        "Một người học mất hai giờ viết lại một lời giải đúng vì \"Mentor Minh\" bảo cô rằng nó sai - và chỉ sau đó mới hỏi Minh có phải là người thật không. Bạn sẽ học những nghĩa vụ minh bạch mà Luật Trí tuệ nhân tạo của Việt Nam và EU AI Act đặt ra cho một sản phẩm giao tiếp với người dùng qua AI, vì sao AI trong giáo dục được chú ý đặc biệt, và thiết kế thực tế rút ra cho CodeDev: một nhãn AI rõ ràng, một cách báo câu trả lời sai, và một quy trình chấm điểm trong đó AI không bao giờ quyết định điểm số.",

    scenario: {
        role: "Lập trình viên team học tập của CodeDev, phụ trách gia sư trong bài học",
        problem:
            "Ticket #2342: một người học viết rằng \"Mentor Minh\" bảo cô lời giải của cô sai và phải viết lại. Cô mất hai giờ cho việc đó; lời giải ban đầu đã đạt mọi bài kiểm thử ẩn. Cô hỏi Minh có phải là một mentor thật không, và ý kiến của Minh có ảnh hưởng tới điểm của cô không. Cùng lúc đó, một đề xuất sản phẩm trên bàn bạn gợi ý cho gia sư \"điều chỉnh điểm tới 10% theo chất lượng code\". Trước khi CodeDev triển khai gia sư cho nhiều khóa học hơn và cho người học ở EU, bạn phải làm rõ với người dùng rằng đó là AI và quyết định nó được làm gì và không được làm gì.",
    },

    content: [
        h2("1. Sự cố"),
        p("Gia sư trong bài học là cùng loại trợ lý mà bạn đã sửa suốt chương này: một model, một prompt, nội dung bài học được truy xuất. Team sản phẩm đã cho nó một persona thân thiện. Đây là những gì người học thấy khi mở bảng gia sư:"),
        code("text", `
+-----------------------------------------------------------+
|  (photo of a smiling young man)   Mentor Minh             |
|  Hi! I'm Minh, your mentor for this lesson.               |
|  Ask me anything - I've reviewed thousands of solutions.  |
|                                                           |
|  Minh: Your solution is wrong. The loop should start at   |
|        index 1. Rewrite it before you submit.             |
+-----------------------------------------------------------+`, "Lesson page, tutor panel (as shipped)"),
        code("text", `
Terms of Service, section 12.4
CodeDev may use automated tools, including artificial intelligence, to improve and
personalise its services.`, "https://app.codedev.test/terms"),
        p("Không có gì trên bảng nói rằng Minh là AI. Bức ảnh, cái tên, \"your mentor\" và \"I've reviewed thousands of solutions\" đều gợi ý một con người. Lần duy nhất AI được nhắc tới là một câu trong điều khoản, thứ người học đã chấp nhận khi đăng ký tài khoản và chưa bao giờ đọc. Cô tin câu trả lời như tin một mentor là người thật - và câu trả lời sai, đúng kiểu câu trả lời sai mà tự tin bạn đã gặp ở bài 3.1."),

        h2("2. Vì sao cho người dùng biết lại quan trọng"),
        p("Minh bạch không phải là một banner dành cho luật sư. Nó thay đổi cách người ta dùng câu trả lời:"),
        bullets([
            "**Niềm tin đúng mức.** Người học biết gia sư là AI sẽ đối chiếu lời khẳng định của nó với các bài kiểm thử; người học nghĩ đó là một mentor giàu kinh nghiệm sẽ viết lại code đúng.",
            "**Một đường tới con người.** Biết đó là AI cho người dùng hiểu rằng đằng sau nó có một người thật họ có thể hỏi, và rằng \"report a wrong answer\" đáng để bấm.",
            "**Đánh giá công bằng.** Khi một công cụ có thể ảnh hưởng tới điểm số, quyền truy cập hay tiến độ, người ta càng có lý do chính đáng để biết điều gì đã quyết định kết quả - và đó chính là lý do pháp luật coi giáo dục là một lĩnh vực nhạy cảm.",
        ]),

        h2("3. Pháp luật nói gì"),
        callout("warning", "Không phải tư vấn pháp lý",
            "Mục này là bản tóm tắt ngắn cho kỹ sư, viết ra để giúp bạn đặt đúng câu hỏi. Nó không phải là tư vấn pháp lý và không đầy đủ. Luật, các nghị định và hướng dẫn thi hành, cùng các mốc ngày nghĩa vụ bắt đầu áp dụng có thể thay đổi. Trước khi CodeDev triển khai một tính năng AI, văn bản chính xác, các mốc ngày hiện hành và cách chúng áp dụng cho sản phẩm phải được kiểm tra với luật sư."),
        h3("Việt Nam: Luật Trí tuệ nhân tạo"),
        bullets([
            "Được Quốc hội thông qua ngày 10/12/2025, có hiệu lực từ 01/03/2026.",
            "Phân loại hệ thống AI theo **mức độ rủi ro**, với nghĩa vụ chặt chẽ hơn cho hệ thống rủi ro cao hơn.",
            "Yêu cầu người dùng **được thông báo khi họ đang tương tác với một hệ thống AI**, thay vì để họ tự cho rằng mình đang làm việc với một con người.",
            "Các quy định chi tiết nằm trong văn bản hướng dẫn thi hành: hãy kiểm tra văn bản nào đang có hiệu lực với sản phẩm và nhóm rủi ro của bạn.",
        ]),
        h3("Liên minh châu Âu: AI Act (Regulation (EU) 2024/1689)"),
        bullets([
            "**Điều 50, nghĩa vụ minh bạch, áp dụng từ 02/08/2026.** Một hệ thống AI tương tác trực tiếp với con người phải được thiết kế sao cho họ được thông báo rằng họ đang tương tác với AI, trừ khi điều đó đã rõ ràng từ bối cảnh. Điều 50 cũng bao gồm việc đánh dấu nội dung do AI tạo ra.",
            "**AI trong giáo dục là rủi ro cao (Phụ lục III).** Phụ lục III liệt kê các hệ thống AI dùng trong giáo dục và đào tạo nghề, ví dụ để quyết định quyền tiếp cận hay tuyển sinh, để **đánh giá kết quả học tập**, để xác định trình độ giáo dục mà một người nên nhận, hoặc để giám sát học sinh trong khi làm bài kiểm tra. Hệ thống rủi ro cao mang nghĩa vụ nặng hơn nhiều: quản lý rủi ro, quản trị dữ liệu, tài liệu kỹ thuật, ghi log, giám sát của con người, độ chính xác và độ bền vững. Bản sửa đổi \"Digital Omnibus\" năm 2026 đã dời ngày các nghĩa vụ này bắt đầu áp dụng cho hệ thống thuộc Phụ lục III sang 02/12/2027; nó không hoãn Điều 50.",
            "Nó liên quan tới CodeDev ngay khi sản phẩm được cung cấp cho người ở EU, dù công ty không đặt trụ sở ở đó.",
        ]),
        p("Với một kỹ sư, hai đạo luật dẫn tới cùng ba câu hỏi, và bạn có thể trả lời chúng ngay trong sản phẩm: **Người dùng có biết đó là AI không? Người dùng có thể báo cáo hay phản đối điều nó nói không? AI có tự mình quyết định điều gì về người dùng không?**"),

        h2("4. Thiết kế thực tế cho gia sư của CodeDev"),
        h3("Gắn nhãn ở nơi người dùng đọc"),
        bullets([
            "Hiển thị **\"AI tutor\"** trên tiêu đề bảng và cạnh mọi tin nhắn AI, ngay từ lần tiếp xúc đầu tiên - không chỉ trong điều khoản dịch vụ hay một trang trợ giúp.",
            "Một cái tên thì được; một persona con người thì không. Không ảnh của một người, không \"I've reviewed thousands of solutions\", không khẳng định về kinh nghiệm. Dùng một icon trông như một công cụ.",
            "Một dòng về những gì nó làm được và không làm được: \"AI tutor - it can be wrong. Your score comes only from the tests.\" kèm link tới \"How the AI tutor works\".",
        ]),
        h3("Cho người dùng báo câu trả lời sai"),
        bullets([
            "Một hành động \"Report a wrong answer\" trên mọi tin nhắn AI, tối đa hai lần bấm.",
            "Báo cáo lưu request id, để team có thể phát lại đúng prompt, tài liệu, model và phiên bản prompt (dòng log từ bài 3.1).",
            "Các báo cáo đi vào một hàng đợi review có người phụ trách và thời hạn phản hồi, và mọi câu trả lời sai đã được xác nhận trở thành một eval case (bài 3.2).",
        ]),
        h3("AI không bao giờ quyết định điểm"),
        bullets([
            "Điểm chỉ đến từ các bài kiểm thử ẩn - cùng quy tắc mà nền tảng CodeDev vẫn áp dụng cho mọi thử thách.",
            "Output của AI là **góp ý**, được hiển thị và lưu riêng, gắn nhãn là góp ý của AI, và không bao giờ là input cho điểm số, tiến độ, chứng chỉ hay quyền truy cập.",
            "Vì vậy đề xuất \"điều chỉnh điểm tới 10%\" bị bác: nó sẽ cho model đánh giá kết quả học tập, đúng cách dùng mà Phụ lục III gọi là rủi ro cao, và nó sẽ biến mỗi lần ảo giác thành một điểm số sai. Thiết kế tổng thể có đủ cho cách phân loại pháp lý của sản phẩm hay không là câu hỏi dành cho luật sư; giữ AI ngoài điểm số là phần kỹ thuật mà bạn kiểm soát.",
        ]),
        code("typescript", `
type Author = { kind: "human"; name: string } | { kind: "ai"; label: "AI tutor"; model: string; promptVersion: string };
type TutorMessage = { id: string; requestId: string; author: Author; text: string };

function header(m: TutorMessage): string {
  return m.author.kind === "ai" ? \`\${m.author.label} - can be wrong\` : m.author.name;
}

// The grade is a function of the test results only: there is no parameter the AI could fill.
function grade(results: { passed: boolean }[]): { score: number; passed: boolean } {
  const ok = results.filter((r) => r.passed).length;
  return { score: results.length ? Math.round((100 * ok) / results.length) : 0, passed: ok === results.length && ok > 0 };
}`, "tutor/messages.ts"),
        p("Các kiểu dữ liệu làm nhiệm vụ cưỡng chế: một tin nhắn không thể được hiển thị nếu thiếu loại tác giả, và `grade` không có tham số nào để góp ý của AI lọt vào điểm số. Một đề xuất sau này kiểu \"cứ thêm một điểm thưởng chất lượng\" sẽ phải thay đổi signature này, khiến nó lộ ra khi review."),

        challenge("chal_quiz_aif_341"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Một UI test** hiển thị một cuộc hội thoại có tin nhắn AI và assert rằng mọi tin nhắn đều có nhãn \"AI tutor\", và tiêu đề bảng hiển thị nhãn đó trước tin nhắn đầu tiên.",
            "**Một bài kiểm thử chấm điểm** chạy cùng một bài nộp với hai đoạn góp ý AI rất khác nhau và assert rằng điểm giống hệt nhau - cùng một quy tắc code review rằng `grade` chỉ nhận kết quả kiểm thử.",
            "**Một bài kiểm thử end-to-end cho luồng báo cáo**: báo một tin nhắn, và kiểm tra rằng mục trong hàng đợi review có request id, model và phiên bản prompt.",
            "**Một checklist triển khai** trong đó rà soát pháp lý là một mục có tên người và ngày: luật nào, điều nào, nhóm rủi ro nào, ai đã kiểm tra.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Chỉ công bố trong điều khoản dịch vụ.** Cách nhận ra: mở tính năng như một người dùng mới và tìm chữ \"AI\" trên màn hình nơi cuộc hội thoại diễn ra.",
            "**Một persona con người.** Một bức ảnh, một tên người kèm chức danh, những khẳng định về kinh nghiệm. Cách nhận ra: hỏi một người ngoài team xem ai đã viết tin nhắn họ thấy; nếu họ nói \"một mentor\", nhãn đã thất bại.",
            "**Không có cách báo cáo.** Người dùng phát hiện câu trả lời sai không có chỗ nào để gửi, và bạn không bao giờ biết về nó. Cách nhận ra: đếm số báo cáo mỗi tuần; bằng không nghĩa là nút bị thiếu hoặc bị giấu, không phải AI hoàn hảo.",
            "**Để output của AI lọt vào các quyết định.** Một điểm thưởng chất lượng, một \"điểm đạo văn\" do AI tính chặn chứng chỉ, một bảng xếp hạng do AI lập để quyết định ai nhận học bổng. Cách nhận ra: truy mọi input của điểm số và của các quyết định về quyền truy cập về nguồn của nó.",
            "**Coi bài học này là bước kiểm tra pháp lý.** Cách nhận ra: checklist triển khai ghi \"tuân thủ\" mà không có tên người đã kiểm tra văn bản hiện hành.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Luật Trí tuệ nhân tạo của Việt Nam (có hiệu lực từ 01/03/2026) và Điều 50 của EU AI Act (từ 02/08/2026) đòi hỏi người dùng được thông báo khi họ tương tác với AI, và EU coi AI đánh giá kết quả học tập là rủi ro cao - hãy kiểm tra chi tiết với luật sư trước khi triển khai.",
            "Trong sản phẩm, điều đó nghĩa là một nhãn \"AI tutor\" hiển thị rõ trên mọi tin nhắn AI, không có persona con người, và một dòng ngắn về những gì nó làm được và không làm được.",
            "Người dùng có thể báo câu trả lời sai kèm request id, và AI không bao giờ quyết định điểm: điểm chỉ đến từ các bài kiểm thử, output của AI vẫn là góp ý có gắn nhãn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Regulation (EU) 2024/1689 (Artificial Intelligence Act), Điều 50 và Phụ lục III điểm 3 - eur-lex.europa.eu/eli/reg/2024/1689/oj",
            "Luật Trí tuệ nhân tạo của Việt Nam (thông qua 10/12/2025, có hiệu lực 01/03/2026) và các văn bản hướng dẫn thi hành: hãy dùng văn bản chính thức đã công bố, và hỏi luật sư những quy định nào áp dụng.",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): bản mô tả tính năng AI",
            "Viết một bản mô tả một trang cho gia sư AI của CodeDev, như thể bạn sẽ gửi nó cho luật sư: gia sư làm gì, nó dùng model và nhà cung cấp nào, dữ liệu nào đi vào prompt của nó (bài 3.3), người dùng được cho biết đó là AI thế nào (kèm ảnh chụp màn hình hoặc bản phác nhãn), họ báo câu trả lời sai ra sao, những gì nó không bao giờ quyết định, nó phục vụ người dùng ở những quốc gia nào, và những câu hỏi bạn cần luật sư trả lời trước khi triển khai."),
    ],
});
