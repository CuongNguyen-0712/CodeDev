// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Pattern multi-agent: orchestrator & worker",
    description:
        "Phiên bản 2 của trợ lý hỗ trợ CodeDev tách một agent thành một orchestrator, bốn worker chuyên biệt và một critic. Nó dùng khoảng gấp bảy lần token, mất gấp bốn lần thời gian, và nói với một người học bị trừ tiền hai lần rằng không có khoản trùng nào: orchestrator diễn đạt lại sai order id, worker tra cứu đơn hàng của một người học khác và critic duyệt câu trả lời. Hãy học cách đánh giá các pattern orchestrator-worker, handoff và critic: mỗi cái tốt cho việc gì, vì sao token nhân lên, vì sao lỗi khuếch đại và việc debug khó hơn, và khi nào một agent với một tool tốt hơn là đủ.",

    scenario: {
        role: "Kỹ sư backend review thiết kế trợ lý hỗ trợ của CodeDev",
        problem:
            "Trợ lý hỗ trợ v2 được bật cho 10% cuộc hội thoại từ 2026-10-19. Thay vì một agent với sáu tool, nó có một orchestrator lập kế hoạch và giao việc, bốn worker (đăng ký học, thanh toán, nội dung khóa học, ticket) và một critic duyệt mọi câu trả lời. Một tuần sau: số token trung vị mỗi cuộc hội thoại tăng từ 7,8k lên 52k, độ trễ p95 từ 9 s lên 38 s, và cuộc hội thoại conv_5531 trả lời \"Đơn hàng ord_8821 đã bị tính tiền một lần, không có khoản tính trùng\" cho một người học đã viết về đơn hàng ord_8812 và đã bị trừ tiền hai lần.",
    },

    content: [
        h2("1. Sự cố: một câu trả lời tự tin về sai đơn hàng"),
        p("Tin nhắn của người học trong cuộc hội thoại `conv_5531` rất ngắn:"),
        code("text", `
I was charged twice for the Rust course, order ord_8812. Can you check and refund one of them?`, "user message, conv_5531"),
        p("Trợ lý trả lời trong 31 giây: \"Tôi đã kiểm tra đơn hàng ord_8821: đơn đã bị tính tiền một lần, nên không có khoản tính trùng. Bạn cần tôi hỗ trợ gì thêm không?\" Sao kê ngân hàng của người học có hai khoản trừ 349.000 VND. Một nhân viên hỗ trợ tìm ra khoản trừ thứ hai bằng tay vào sáng hôm sau."),
        p("Phiên bản 1 của trợ lý, một agent với sáu tool hẹp, đã trả lời đúng những câu hỏi kiểu này suốt nhiều tháng. Phiên bản 2 được xây vì \"các agent chuyên biệt hẳn sẽ chính xác hơn\". Bài học này không dạy bạn xây một hệ multi-agent. Nó dạy bạn **đánh giá** một hệ như vậy: nhận ra các pattern, tính giá của chúng, và quyết định bài toán có thực sự cần chúng không."),

        h2("2. Đọc trace"),
        p("Mọi lời gọi model và lời gọi tool trong v2 là một span mang tên agent (bài 15 chỉ cách ghi lại chúng). Đây là trace của `conv_5531`, đã rút gọn:"),
        code("text", `
trace 7f3c9a  conversation conv_5531  assistant v2  user u_1934
 #  agent          span                    tokens in/out   detail
 1  orchestrator   model                   2,950 / 310     plan: [billing, tickets]
 2  orchestrator   delegate -> billing     -               task: "Check order ord_8821 for a duplicate charge"
 3  billing        model                   3,410 / 60      tool_call get_order {"orderId":"ord_8821"}
 4  billing        tool get_order          -               {"id":"ord_8821","userId":"u_2207","charges":[{"amountVnd":349000}]}
 5  billing        model                   3,620 / 95      final: "ord_8821 has one charge of 349,000 VND. No duplicate."
 6  orchestrator   delegate -> tickets     -               task: "Open a ticket only if a duplicate was found"
 7  tickets        model                   2,880 / 40      final: "No ticket needed."
 8  orchestrator   model                   4,105 / 120     draft answer
 9  critic         model                   5,240 / 25      "Answer is consistent with the tool results. APPROVED."
10  orchestrator   model                   4,390 / 70      final answer to the user
    total                                  26,595 / 720    7 model calls, 31.4 s`, "trace 7f3c9a"),
        p("Đọc theo thứ tự và lỗi có ba mắt xích:"),
        numbered([
            "**Span 2: một handoff làm mất thông tin.** Orchestrator viết lại yêu cầu của người dùng bằng lời của nó và đảo hai chữ số: `ord_8812` thành `ord_8821`. Worker billing không bao giờ thấy tin nhắn của người dùng, chỉ thấy bản diễn đạt lại.",
            "**Span 4: một tool tin model.** `get_order` trả về một đơn hàng của người dùng `u_2207`, không phải của người học `u_1934`. Tool lấy order id từ model và không bao giờ kiểm tra ai sở hữu đơn hàng. Dữ liệu đơn hàng của một người học khác đã đi vào cuộc hội thoại.",
            "**Span 9: một critic mắc cùng lỗi.** Critic so bản nháp với kết quả tool, và chúng khớp hoàn hảo. Nó không có cách nào biết kết quả tool là về sai đơn hàng, vì nó cũng không bao giờ nhìn tin nhắn của người dùng.",
        ]),
        p("Mỗi agent làm đúng việc của mình với input nó nhận. Hệ thống thì sai. Đó là hình dạng điển hình của một lỗi multi-agent, và là lý do bài học này bắt đầu từ trace."),

        h2("3. Ba pattern, và mỗi cái dùng để làm gì"),
        h3("Orchestrator và worker"),
        p("Một model orchestrator chia một nhiệm vụ thành các nhiệm vụ con, gửi mỗi cái cho một worker agent với chỉ dẫn, ngữ cảnh và tool riêng, rồi gộp kết quả. Lợi ích thật của nó là **cô lập ngữ cảnh và chạy song song**: mỗi worker chỉ đọc những gì nhiệm vụ con của nó cần, và các nhiệm vụ con độc lập có thể chạy cùng lúc. Nó đáng giá khi các nhiệm vụ con độc lập và mỗi cái cần một ngữ cảnh lớn riêng, ví dụ kiểm tra cả 15 bài học của một khóa học theo một style guide, mỗi bài một worker, với orchestrator gộp danh sách phát hiện. Nó không hợp với một câu hỏi hỗ trợ cần hai lần tra cứu nối tiếp nhau."),
        h3("Handoff"),
        p("Một agent chuyển giao cuộc hội thoại cho một agent khác có chỉ dẫn và tool khác: một gia sư khóa học tổng quát chuyển một câu hỏi thanh toán cho agent thanh toán. Lợi ích là **mỗi agent giữ một tập quyền nhỏ hơn và khác nhau**: gia sư hoàn toàn không có tool tạo yêu cầu hoàn tiền. Hãy kiểm tra xem một router đơn giản có làm được cùng việc không: một bước phân loại theo sau là một trong hai agent đơn là một handoff ít thứ phải debug hơn (bài 1)."),
        h3("Critic hay người review"),
        p("Một model tạo câu trả lời và một model khác kiểm tra nó theo các tiêu chí, đôi khi trong một vòng lặp cho tới khi đạt. Nó có ích khi các tiêu chí phát biểu được nhưng code không kiểm tra được, như \"mọi khẳng định trong câu trả lời đều được bài học được trích dẫn hỗ trợ\", **và** critic nhìn thấy được nguồn mà nó đối chiếu. Hãy ưu tiên các phép kiểm tra tất định trước: một schema, một id phải xuất hiện trong tin nhắn của người dùng, một số tiền phải khớp với đơn hàng. Một critic dựng từ cùng model, với cùng ngữ cảnh và cùng kết quả tool, có xu hướng mắc cùng lỗi với agent mà nó review."),
        callout("info", "Mặt chi phí của mọi pattern",
            "Mỗi agent bắt đầu ngữ cảnh riêng: system prompt, định nghĩa tool, nhiệm vụ, và bất kỳ kết quả trước đó nào nó được đưa. Rồi orchestrator đọc lại output của mọi worker, và một critic đọc bản nháp cộng với bằng chứng. Token tăng theo số lời gọi model nhân với ngữ cảnh mỗi lời gọi mang theo, nên tách một agent thành năm hiếm khi rẻ hơn 5 lần cho mỗi agent; tổng cộng nó thường đắt hơn nhiều lần."),

        h2("4. Tính giá, rồi đếm các đường dẫn tới lỗi"),
        p("Đặt hai phiên bản cạnh nhau trên cùng 50 kịch bản (bài 15 dựng bộ kịch bản này):"),
        code("text", `
                          v1: one agent, 6 tools    v2: orchestrator + 4 workers + critic
model calls, median       3                         7
tokens, median            7.8k                      52k
tokens, p95               14k                       96k
latency, p95              9 s                       38 s
scenarios passed          44 / 50                   45 / 50`, "scenario set, 50 scenarios, real model"),
        p("Thêm một kịch bản đạt, đổi lấy khoảng gấp bảy lần token và gấp bốn lần thời gian chờ. Trước khi quyết định, hãy hỏi các lỗi là gì. Bốn trong sáu lỗi của v1 giống nhau: để trả lời \"tôi có bị trừ tiền hai lần không?\", agent phải gọi `get_order` và `list_payments` rồi đối chiếu chúng, và đôi khi nó đối chiếu sai khoản thanh toán. Đó là một **vấn đề thiết kế tool** (bài 2), không phải lý do để có thêm agent."),
        h3("Lỗi khuếch đại dọc theo một chuỗi"),
        p("Khi các agent chạy nối tiếp và mỗi agent phụ thuộc vào output của agent trước, tỷ lệ lỗi của chúng nhân lên. Nếu mỗi bước trong sáu bước đúng 95% số lần và các lỗi độc lập, chuỗi đúng khoảng `0.95^6 = 0.735` số lần: cứ bốn câu trả lời thì một câu sai ở đâu đó. Tệ hơn, các lỗi thường không độc lập: một giá trị sai từ sớm (span 2) được mọi agent sau nó coi là sự thật, và một critic chỉ thấy những sự thật đó sẽ duyệt nó. Nhiều agent hơn nghĩa là nhiều chỗ hơn để đưa lỗi vào và nhiều agent hơn sẽ xây tiếp trên lỗi đó."),
        h3("Debug khó hơn"),
        p("Một agent đơn cho bạn một transcript. Bảy lời gọi model qua bốn agent cho bạn bảy transcript dở dang, mỗi cái với prompt riêng, và một bug có thể nằm ở một handoff giữa chúng. Không có một trace ghi tên agent trên mọi span và giữ liên kết cha con, không ai biết được agent nào đã đưa vào id sai. Hãy lên kế hoạch cho trace trước khi lên kế hoạch cho các agent."),

        challenge("chal_quiz_aam_521"),

        h2("5. Ví dụ minh họa: một agent với một tool tốt hơn"),
        p("Bản sửa cho sự cố này là bỏ thiết kế multi-agent cho mảng hỗ trợ, không phải thêm agent thứ sáu. Hãy cho một agent duy nhất một tool trả lời đúng câu hỏi thật, giới hạn trong dữ liệu của người dùng của phiên, với phần đối chiếu được làm trong code:"),
        code("typescript", `
// services/assistant/tools/getMyOrderCharges.ts
type Charge = { id: string; amountVnd: number; chargedAt: string; status: "captured" | "refunded" };
type Deps = {
  findOrder(id: string): { id: string; userId: string; courseTitle: string; priceVnd: number } | undefined;
  listCharges(orderId: string): Charge[];
};

export const getMyOrderChargesTool = {
  name: "get_my_order_charges",
  description:
    "Look up one order of the signed-in learner and list its charges. Use it for questions about duplicate or wrong charges. " +
    "orderId looks like ord_8812 and must come from the learner's message.",
  parameters: {
    type: "object",
    properties: { orderId: { type: "string", pattern: "^ord_[0-9]+$" } },
    required: ["orderId"],
    additionalProperties: false,
  },
  permission: "read" as const,
};

// sessionUserId comes from the authenticated session, never from the model's arguments
export function getMyOrderCharges(args: { orderId: string }, sessionUserId: string, deps: Deps) {
  const order = deps.findOrder(args.orderId);
  if (!order || order.userId !== sessionUserId) return { error: "order_not_found" };  // same answer: no hint that it exists
  const charges = deps.listCharges(order.id).filter((c) => c.status === "captured");
  return {
    orderId: order.id,
    course: order.courseTitle,
    priceVnd: order.priceVnd,
    capturedCharges: charges.length,
    duplicateCharge: charges.length > 1,
    charges,
  };
}`, "getMyOrderCharges.ts"),
        bullets([
            "**Phần đối chiếu chuyển vào code.** `duplicateCharge` được tính, không do model suy ra, nên nó giống nhau ở mọi lần chạy và có một unit test bao phủ.",
            "**Quyền sở hữu được kiểm tra trong tool.** Với `sessionUserId` lấy từ phiên, id sai ở span 2 sẽ cho ra `order_not_found` thay vì đơn hàng của một người học khác.",
            "**Id đến từ chính lời của người học.** Với một agent, không có bản diễn đạt lại nào giữa tin nhắn và lời gọi tool. Một phép kiểm tra tất định bổ sung trong vòng lặp có thể từ chối một lời gọi tool có `orderId` không xuất hiện trong các tin nhắn của người dùng.",
        ]),
        h3("Nếu bạn vẫn giữ nhiều agent"),
        p("Một số nhiệm vụ thực sự song song. Khi bạn giữ một thiết kế multi-agent, hai quy tắc từ các bài trước phải bao phủ cả cây, không phải từng agent:"),
        code("typescript", `
// one budget for the whole conversation, shared by every agent it starts (lessons 7 and 8)
class SharedBudget {
  private tokens = 0;
  private calls = 0;
  constructor(private readonly maxTokens: number, private readonly maxModelCalls: number) {}
  charge(agent: string, tokensUsed: number): void {
    this.tokens += tokensUsed;
    this.calls += 1;
    if (this.tokens > this.maxTokens || this.calls > this.maxModelCalls) {
      throw new Error("budget_exceeded: " + agent + " at " + this.tokens + " tokens, " + this.calls + " calls");
    }
  }
}

// a handoff passes structured facts and the original words, not a paraphrase
type BillingTask = {
  kind: "check_duplicate_charge";
  userId: string;            // from the session
  orderId: string;           // extracted by code from the user's message, validated against ^ord_[0-9]+$
  userMessage: string;       // the learner's own words, so the worker can check them
};`, "multiAgentGuards.ts"),
        p("Chính sách quyền (bài 10) cũng chạy ở mọi lời gọi tool của mọi agent. Một handoff không được trở thành con đường tới một tool mà agent đầu tiên không được phép gọi."),

        h2("6. Cách kiểm chứng một thiết kế multi-agent"),
        bullets([
            "**Cùng bộ kịch bản, cả hai thiết kế.** So sánh tỷ lệ hoàn thành nhiệm vụ, token p50 và p95, số lời gọi model và độ trễ (bài 15). Một thiết kế không thắng agent đơn trên các kịch bản bạn quan tâm thì không được phát hành.",
            "**Cài lỗi vào một worker.** Cho một tool giả trả về id sai hoặc một lỗi và chạy kịch bản. Câu trả lời cuối phải báo vấn đề, không che nó sau một câu tự tin; một critic duyệt nó là không kiểm tra gì cả.",
            "**Cài lỗi cho critic.** Đưa nó mười bản nháp có lỗi đã biết. Nếu nó duyệt phần lớn, việc nó duyệt cho bạn biết rất ít.",
            "**Đọc trace để tìm handoff làm mất thông tin.** Với mỗi span delegate, so các id và số tiền trong nhiệm vụ với những cái trong tin nhắn của người dùng. Mọi khác biệt đều là bug, kể cả khi câu trả lời tình cờ đúng.",
            "**Kiểm tra tổng, không phải từng phần.** Cộng token và số lời gọi model mỗi cuộc hội thoại qua mọi agent và so với ngân sách dùng chung.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Giới hạn theo agent thay vì theo cuộc hội thoại.** Năm agent mỗi agent được 20 bước là 100 bước. Cách nhận ra: tổng số lời gọi model mỗi trace vượt giới hạn của từng agent riêng lẻ.",
            "**Handoff diễn đạt lại.** Orchestrator kể lại yêu cầu và đổi một chi tiết. Cách nhận ra: id hoặc con số trong các span delegate không xuất hiện trong tin nhắn của người dùng.",
            "**Một critic chỉ thấy những gì worker thấy.** Nó duyệt những câu trả lời nhất quán mà sai. Cách nhận ra: tỷ lệ duyệt gần 100%, và các lỗi được cài vào đều lọt qua.",
            "**Một handoff mở rộng quyền.** Agent nhận giữ những tool mà cuộc hội thoại chưa bao giờ cần. Cách nhận ra: liệt kê tool của mọi agent có thể tới được từ một cuộc hội thoại và so với những gì nhiệm vụ yêu cầu.",
            "**Chia theo sơ đồ tổ chức.** Một agent thanh toán, một agent đăng ký học và một agent nội dung, mỗi cái gọi một tool một lần, là ba tool được bọc trong ba prompt. Cách nhận ra: các worker có trace luôn là một lời gọi model, một lời gọi tool, một câu trả lời.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Orchestrator-worker đáng giá cho các nhiệm vụ con độc lập mà mỗi cái cần một ngữ cảnh lớn; handoff cho việc tách các tập quyền; critic cho các tiêu chí mà code không kiểm tra được, khi critic nhìn thấy nguồn.",
            "Mỗi agent thêm vào nhân token và độ trễ, thêm một chỗ cho lỗi đi vào và lan ra, và làm trace khó đọc hơn; ngân sách và quyền hạn phải bao phủ cả cây.",
            "Đo trước khi tách: trên cùng bộ kịch bản, một agent với một tool tốt hơn, có kiểm tra quyền sở hữu, thường bằng hoặc thắng thiết kế multi-agent với một phần nhỏ chi phí.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Anthropic, \"Building effective agents\" (orchestrator-workers, evaluator-optimizer, routing) - anthropic.com/engineering/building-effective-agents",
            "OWASP Top 10 for LLM Applications 2025: LLM06 Excessive Agency - owasp.org/www-project-top-10-for-large-language-model-applications",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy một thiết kế multi-agent bạn từng thấy (hoặc v2 ở trên) và vẽ các agent của nó, các tool mỗi agent giữ và mọi handoff. Với mỗi agent, viết ra một lý do vì sao nó không thể là một tool của một agent đơn. Rồi ước tính token mỗi cuộc hội thoại: số lời gọi model nhân với ngữ cảnh trung bình mỗi lời gọi, và so với phiên bản một agent."),
    ],
});
