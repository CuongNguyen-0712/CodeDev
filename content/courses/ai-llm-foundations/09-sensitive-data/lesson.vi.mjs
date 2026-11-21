// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Những gì không bao giờ được đưa vào prompt: dữ liệu cá nhân, secret & log",
    description:
        "Một đợt rà soát quyền riêng tư tìm thấy địa chỉ email, số điện thoại của người học và một session token còn hiệu lực trong request log của nhà cung cấp LLM mà CodeDev dùng: tính năng tóm tắt ticket đã dán toàn bộ hồ sơ người học và các API request gần nhất vào mọi prompt. Bạn sẽ học cách coi prompt là dữ liệu rời khỏi hệ thống của bạn, những gì không bao giờ được đưa vào đó, những gì nhà cung cấp có thể lưu giữ (và vì sao bạn phải kiểm tra chính sách dữ liệu của họ thay vì giả định), cách tối thiểu hóa và che dữ liệu trước khi prompt được dựng và ghi log, và khi nào một model chạy cục bộ là lựa chọn tốt hơn.",

    scenario: {
        role: "Lập trình viên backend, công cụ hỗ trợ của CodeDev",
        problem:
            "Trong đợt rà soát quyền riêng tư hằng quý, người phụ trách bảo vệ dữ liệu mở dashboard của nhà cung cấp LLM và tìm thấy địa chỉ email, số điện thoại và ngày sinh của người học trong các request log được lưu - cùng một dòng có \"Authorization: Bearer\" và một session token. Tất cả đến từ tính năng tóm tắt ticket giúp nhân viên hỗ trợ trả lời nhanh hơn. Bạn đã viết tính năng đó. Hãy tìm ra nó gửi những gì, ngừng gửi những gì nó không cần, và cho thấy nó tiếp tục không gửi nữa.",
    },

    content: [
        h2("1. Sự cố"),
        p("Tính năng tóm tắt ticket hoạt động tốt: nhân viên hỗ trợ mở một ticket, bấm \"Summarise\", và nhận một bản tóm tắt ba dòng kèm câu trả lời gợi ý. Đây là cách nó dựng prompt:"),
        code("typescript", `
// support/summariseTicket.ts (shipped in August)
export async function summariseTicket(ticket: Ticket): Promise<string> {
  const user = await db.users.findById(ticket.userId);
  const recent = await apiLog.lastLines(ticket.userId, 20);
  const prompt = [
    "Summarise this support ticket in three lines and suggest a reply.",
    \`Learner: \${JSON.stringify(user)}\`,
    \`Ticket: \${ticket.body}\`,
    "Last API requests:",
    ...recent,
  ].join("\\n");
  await llmLog.insert({ ticketId: ticket.id, prompt });
  return provider.complete(prompt);
}`, "summariseTicket.ts"),
        p("Và đây là một prompt đúng như nhà cung cấp nhận được, do người phụ trách quyền riêng tư chép từ dashboard của họ (các giá trị đã được rút ngắn):"),
        code("text", `
Summarise this support ticket in three lines and suggest a reply.
Learner: {"id":"u_5521","fullName":"Nguyen Van An","email":"an.nguyen@example.com",
  "phone":"0912 345 678","dateOfBirth":"2004-03-17","plan":"premium","points":1240}
Ticket: I was charged twice for the React course, my card ends in 4417. Please call me.
Last API requests:
2026-10-21T08:01:13Z POST /orders 201 ip=203.0.113.24 Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIi...
2026-10-21T08:01:14Z POST /orders 201 ip=203.0.113.24 cookie: cd_session=8f3a0c...`, "Provider dashboard, stored request (retention shown: 30 days)"),
        p("Bản tóm tắt cần biết rằng một người học premium bị tính tiền hai lần cho một khóa học. Nó không cần tên, email, số điện thoại, ngày sinh, địa chỉ IP của người học, các chữ số cuối của thẻ, hay một bearer token mà - nếu còn hiệu lực - cho phép bất kỳ ai đọc log đó hành động như người học. Tất cả những thứ đó được gửi đi ở mỗi lần bấm, được nhà cung cấp lưu lại, và được lưu thêm lần nữa trong bảng `llmLog` của chính CodeDev."),

        h2("2. Prompt là dữ liệu rời khỏi hệ thống của bạn"),
        p("Rất dễ nghĩ về prompt như một tham số của hàm. Từ góc nhìn dữ liệu, nó là một lần chuyển dữ liệu ra ngoài tới một công ty khác, và nó có thể nằm lại ở nhiều nơi:"),
        bullets([
            "**Hệ thống của nhà cung cấp.** Request được xử lý trên server của họ, có thể ở một quốc gia khác, và thường được lưu giữ một thời gian - để giám sát lạm dụng, debug hay cho một dashboard như ở trên.",
            "**Có thể là dữ liệu huấn luyện.** Prompt của bạn có được dùng để huấn luyện các model sau này hay không phụ thuộc vào nhà cung cấp, vào sản phẩm (ứng dụng chat cho người dùng cuối và API cho doanh nghiệp thường khác nhau) và vào thiết lập hoặc hợp đồng của bạn.",
            "**Log của chính bạn.** Log prompt rất cần cho việc debug (bài 3.1 và 3.2 đã dựa vào chúng), nghĩa là bất cứ thứ gì có trong prompt cũng có trong database, công cụ chuyển log và các bản backup của bạn.",
            "**Câu trả lời của model.** Bất cứ thứ gì trong prompt đều có thể được lặp lại trong output - và output có thể được hiển thị cho một người khác với người sở hữu dữ liệu đó.",
        ]),
        callout("warning", "Kiểm tra chính sách dữ liệu của nhà cung cấp",
            "Thời hạn lưu giữ, việc dùng để huấn luyện, các thiết lập opt-out, các tùy chọn \"zero data retention\" và khu vực xử lý khác nhau giữa các nhà cung cấp, giữa sản phẩm cho người dùng cuối và sản phẩm API của họ, và giữa các gói - và chúng thay đổi. Đừng dựa vào những gì một bài blog hay bài học này nói: hãy đọc chính sách dữ liệu và điều khoản hiện hành của đúng sản phẩm bạn gọi, kiểm tra thiết lập của tài khoản tổ chức bạn, và ghi lại những gì bạn tìm thấy vào bản kiểm kê dữ liệu kèm ngày."),

        h2("3. Những gì không bao giờ được đưa vào prompt"),
        p("Hãy bắt đầu từ tác vụ, không phải từ dữ liệu bạn tình cờ có. Hãy hỏi: model cần biết gì để làm **việc này**? Mọi thứ khác đứng ngoài. Ba nhóm gần như luôn đứng ngoài:"),
        bullets([
            "**Dữ liệu cá nhân mà tác vụ không cần**: tên, địa chỉ email, số điện thoại, ngày sinh, địa chỉ nhà, số giấy tờ tùy thân hay hộ chiếu, địa chỉ IP, thông tin thanh toán (kể cả số thẻ không đầy đủ), và văn bản tự do nơi người dùng mô tả sức khỏe, gia đình hay tài chính của họ.",
            "**Secret**: API key, access token và refresh token, session cookie, mật khẩu, chuỗi kết nối database, private key. Prompt không bao giờ là chỗ để \"cứ cho model xem config\".",
            "**Toàn bộ log, bản dump và hồ sơ**: `JSON.stringify(user)`, 20 dòng request gần nhất, một stack trace kèm biến môi trường, một bản export database. Chúng tiện lợi và luôn chứa nhiều hơn những gì tác vụ cần, thường bao gồm cả hai nhóm ở trên.",
        ]),
        p("Những gì thường được phép đưa vào: một id bí danh, gói của người học, tiêu đề khóa học, trạng thái đơn hàng, nội dung ticket **sau khi** đã che. Quy tắc giúp điều này đứng vững theo thời gian là một **allowlist**: dựng ngữ cảnh của prompt từ những trường được đặt tên mà bạn đã chọn, không bao giờ bằng cách xóa trường khỏi một object nguyên vẹn. Một blocklist (`delete user.email`) sẽ lặng lẽ cho lọt trường tiếp theo mà ai đó thêm vào bảng users."),

        h2("4. Tối thiểu hóa rồi che, theo đúng thứ tự đó"),
        p("Tối thiểu hóa loại bỏ những gì tác vụ không cần; che dữ liệu che đi những gì lọt vào văn bản tự do, như một địa chỉ email mà người học gõ vào ticket. Cả hai diễn ra **trước khi** prompt được dựng, để cả nhà cung cấp lẫn log của chính bạn đều không bao giờ thấy bản gốc."),
        code("typescript", `
// support/promptContext.ts
const RULES: [RegExp, string][] = [
  [/\\b[\\w.+-]+@[\\w-]+(\\.[\\w-]+)+\\b/g, "[EMAIL]"],
  [/(?:\\+84|\\b0)(?:[\\s.-]?\\d){9}\\b/g, "[PHONE]"],
  [/\\bBearer\\s+[\\w.~+\\/-]+=*/gi, "Bearer [TOKEN]"],
  [/\\b(?:sk|pk|cdk)_(?:live|test)_\\w+/g, "[API_KEY]"],
  [/\\b(?:\\d[ -]?){12,19}\\b/g, "[CARD]"],
];

export function redact(text: string): string {
  return RULES.reduce((out, [pattern, mask]) => out.replace(pattern, mask), text);
}

export function ticketContext(user: User, ticket: Ticket) {
  return {                                   // allowlist: only what the summary needs
    learner: pseudonym(user.id),             // "L-7f3e", stable, not reversible by the provider
    plan: user.plan,
    course: ticket.courseTitle,
    ticket: redact(ticket.body),
  };
}`, "promptContext.ts"),
        code("text", `
redact("Hi, I'm an.nguyen@example.com, call me on 0912 345 678.")
  -> "Hi, I'm [EMAIL], call me on [PHONE]."
redact("curl -H 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIi' ...")
  -> "curl -H 'Authorization: Bearer [TOKEN]' ..."`, "Unit test output"),
        p("Hãy để ý điều mà che dữ liệu không làm được: \"Nguyen Van An\" gõ trong nội dung ticket không bị pattern nào bắt, và \"my card ends in 4417\" cũng vậy (bốn chữ số quá ngắn để trông như một số thẻ). Đó là lý do tối thiểu hóa đi trước - trường tên đơn giản là không được gửi - và vì sao các quy tắc che phải đi kèm bài kiểm thử và việc rà soát mẫu thật, không phải kèm một lời hứa rằng chúng bắt được mọi thứ."),
        callout("info", "Che cả log của chính bạn",
            "Bảng `llmLog` trong sự cố chứa cùng dữ liệu như dashboard của nhà cung cấp. Hãy ghi log prompt sau khi đã che, không bao giờ ghi input thô, và đặt thời hạn lưu giữ cho log prompt như mọi kho dữ liệu cá nhân khác. Bài 3.1 và 3.2 vẫn dùng được: giá trị debug của một log prompt nằm ở cấu trúc và tài liệu của nó, không nằm ở số điện thoại của người học."),

        challenge("chal_quiz_aif_331"),

        h2("5. Khi dữ liệu vốn nhạy cảm về bản chất: chạy model cục bộ"),
        p("Một số tác vụ không thể làm mà không có nội dung nhạy cảm: phân loại các ticket mô tả một tranh chấp thanh toán, tóm tắt đơn khiếu nại của một người học, tìm kiếm trong các báo cáo sự cố nội bộ. Khi tối thiểu hóa sẽ loại bỏ chính thứ mà tác vụ xoay quanh, hãy cân nhắc một model chạy trên phần cứng bạn kiểm soát, ví dụ một model open-weight được phục vụ bằng Ollama trên một server của CodeDev (bài 2.3)."),
        bullets([
            "**Bạn được gì**: văn bản không bao giờ rời khỏi hạ tầng của bạn, không còn câu hỏi về việc bên thứ ba lưu giữ hay dùng để huấn luyện, và bạn có thể xử lý dữ liệu mà hợp đồng không cho phép bạn chia sẻ.",
            "**Bạn trả gì**: các model cục bộ nhỏ hơn thường kém năng lực hơn các model được host lớn nhất, bạn phải vận hành và vá server, và bạn phải tính phần cứng cho tải đỉnh của mình (bài 2.2 về độ trễ vẫn áp dụng).",
            "**Điều không thay đổi**: log, phân quyền truy cập và quy tắc lưu giữ của chính bạn. Một model cục bộ với log prompt mà ai cũng đọc được thì cũng không riêng tư.",
            "**Khi nào không nên**: nếu tác vụ làm được trên dữ liệu đã tối thiểu hóa và đã che, một model được host với chính sách dữ liệu đã được kiểm tra thường đơn giản và tốt hơn. Chạy cục bộ là công cụ cho dữ liệu không được phép rời đi, không phải lựa chọn mặc định.",
        ]),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Unit test cho `redact`** với các mẫu thực tế từ ticket của chính bạn (đã ẩn danh): email, định dạng số điện thoại Việt Nam và quốc tế, token, key - và một bài kiểm thử rằng văn bản thông thường và tiêu đề khóa học được giữ nguyên.",
            "**Một bài kiểm thử trên prompt đã dựng**: dựng nó từ một người học fixture có đủ mọi trường và assert rằng email, số điện thoại, ngày sinh và từ \"Bearer\" theo sau là một token không xuất hiện trong đó.",
            "**Quét log prompt**: một truy vấn chạy theo lịch tìm pattern email và token trong `llmLog`; mọi kết quả khớp là một sự cố, không phải một cảnh báo.",
            "**Một bản ghi có ngày về thiết lập của nhà cung cấp**: thời hạn lưu giữ, việc dùng để huấn luyện và khu vực của tài khoản bạn dùng, được đối chiếu với chính sách hiện hành, và được rà soát lại khi bạn đổi nhà cung cấp hay gói.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Gửi cả hồ sơ.** `JSON.stringify(user)` hay `{ ...user }` trong một prompt. Cách nhận ra: tìm trong code các prompt được dựng từ cả object thay vì từ những trường được đặt tên.",
            "**Xóa một trường rồi coi như đã sửa xong.** Xóa `email` vẫn để lại số điện thoại, ngày sinh và token. Cách nhận ra: một blocklist trong diff; hãy thay nó bằng một allowlist.",
            "**Ghi log trước khi che.** Nhà cung cấp nhận văn bản đã che, còn log của chính bạn giữ bản gốc. Cách nhận ra: đọc thứ tự các lệnh gọi - bước che phải đứng trước cả `llmLog.insert` lẫn `provider.complete`.",
            "**Dán secret \"chỉ để debug\".** Một file config, một `.env` hay một lệnh curl có token được dán vào trợ lý chat. Cách nhận ra: xử lý nó như một key bị lộ - xoay vòng secret, rồi sửa thói quen.",
            "**Giả định chính sách dữ liệu của nhà cung cấp.** \"Họ không huấn luyện trên dữ liệu API\" - với sản phẩm, gói và thiết lập nào, tính tới thời điểm nào? Cách nhận ra: yêu cầu bản ghi có ngày trong bản kiểm kê dữ liệu.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Prompt là dữ liệu được gửi tới một công ty khác và được lưu trong log của chính bạn: dữ liệu cá nhân mà tác vụ không cần, secret, và toàn bộ log hay hồ sơ không bao giờ được đưa vào đó.",
            "Dựng ngữ cảnh của prompt từ một allowlist các trường, rồi che văn bản tự do trước khi prompt được dựng và trước khi nó được ghi log - và kiểm thử cả hai.",
            "Kiểm tra chính sách dữ liệu và thiết lập hiện hành của nhà cung cấp thay vì giả định, và chạy model cục bộ khi tác vụ không thể làm mà không có nội dung nhạy cảm.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu về sử dụng dữ liệu, lưu giữ và quyền riêng tư của nhà cung cấp, cho đúng sản phẩm và gói bạn dùng (ví dụ các trang data controls được link từ platform.openai.com/docs và platform.claude.com/docs).",
            "Thư viện model của Ollama, cho các model chạy trên phần cứng của chính bạn - ollama.com/library",
            "Luật bảo vệ dữ liệu cá nhân áp dụng cho prompt như cho mọi hoạt động xử lý khác (ở Việt Nam, EU và những nơi khác): hãy kiểm tra nghĩa vụ của bạn với team quyền riêng tư hoặc pháp chế.",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): bản kiểm kê dữ liệu của prompt",
            "Chọn một tính năng gọi LLM - của bạn hoặc một tính năng tưởng tượng trên CodeDev, như bot gợi ý hay bản tóm tắt ticket. Liệt kê mọi trường và đoạn văn bản đi vào prompt của nó, và với mỗi thứ, ghi: vì sao tác vụ cần nó, nó có phải dữ liệu cá nhân hay secret không, và điều gì xảy ra với nó (để ngoài, dùng bí danh, che, gửi nguyên trạng). Thêm thiết lập lưu giữ và huấn luyện của nhà cung cấp kèm ngày bạn kiểm tra, và nơi log prompt của chính bạn lưu dữ liệu đó trong bao lâu."),
    ],
});
