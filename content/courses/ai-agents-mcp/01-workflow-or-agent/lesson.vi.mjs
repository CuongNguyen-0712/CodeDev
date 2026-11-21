// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Workflow hay agent? Chọn cách đơn giản nhất mà vẫn chạy được",
    description:
        "Trợ lý hoàn tiền của CodeDev là một agent với chín tool, và nó đưa ra một quyết định gói gọn trong một tấm thẻ ghi chú: hoàn tiền khi đơn hàng không quá 14 ngày, tiến độ dưới 30% và chưa từng được hoàn tiền. Nó tốn tới 23 lời gọi model cho mỗi ticket và trả lời khác nhau cho cùng một ticket. Bạn sẽ học sự khác nhau giữa workflow (các bước cố định, có model chạy bên trong một số bước) và agent (model chọn các bước), cái giá của mỗi cách về tiền, độ trễ, khả năng debug và kiểu lỗi, vì sao nên bắt đầu bằng workflow, và khi nào một agent đáng có mặt.",

    scenario: {
        role: "Kỹ sư backend, tự động hóa hỗ trợ của CodeDev",
        problem:
            "Trưởng nhóm hỗ trợ, thứ Hai: \"Trợ lý hoàn tiền đã hoàn tiền đơn ord_5512, thanh toán 41 ngày trước, và từ chối ord_6020, thanh toán 3 ngày trước với tiến độ 12%. Cả hai người học đều phàn nàn.\" Trợ lý là một agent: một model với chín tool (get_ticket, list_orders, get_order, get_enrollment, get_progress, search_policy, issue_refund, send_reply, escalate) và một system prompt nêu chính sách hoàn tiền. Tuần trước nó xử lý 1.240 ticket hoàn tiền với trung vị 9 lời gọi model mỗi ticket (p95 là 23), trung vị 31 s mỗi ticket (p95 là 94 s) và 37 quyết định mà sau đó con người phải đảo ngược. Chạy lại ticket #8812 năm lần với cùng model và prompt cho ra ba chuỗi tool khác nhau và hai quyết định khác nhau.",
    },

    content: [
        h2("1. Sự cố: một agent cho một quyết định gói gọn trong tấm thẻ ghi chú"),
        p("Chính sách hoàn tiền của CodeDev có ba quy tắc. Người học được hoàn tiền toàn bộ khi đơn hàng được thanh toán không quá 14 ngày trước, tiến độ của họ trong khóa học đó dưới 30%, và đơn hàng chưa từng được hoàn tiền. Mọi trường hợp khác nhận một lời từ chối lịch sự, hoặc được chuyển cho con người khi ticket không rõ ràng."),
        p("Phiên bản đầu tiên của trợ lý hoàn tiền được xây thành một agent, vì đó là lựa chọn hấp dẫn: đưa tool cho model, đặt chính sách vào system prompt, và để nó tự lo phần còn lại. Nó chạy tốt trong buổi demo. Trong production, nó làm thế này:"),
        code("text", `
ticket #8812  learner u_3307  "I bought React Hooks by mistake last week, can I get my money back?"
step 1  model -> get_ticket {"ticket_id":"8812"}
step 2  model -> list_orders {}
step 3  model -> get_order {"order_id":"ord_6020"}
step 4  model -> search_policy {"query":"refund rules"}
step 5  model -> get_enrollment {"course_slug":"react-hooks"}
step 6  model -> get_progress {"course_slug":"react-hooks"}
step 7  model -> search_policy {"query":"refund progress threshold"}
step 8  model -> get_order {"order_id":"ord_6020"}
step 9  model -> final: "I'm sorry, refunds are only possible before you start the course."
        tokens in 61,840 / out 1,210   latency 38.4 s   decision: deny   (human review: should be refund, progress 12%)`, "agent trace, ticket #8812"),
        p("Chín lời gọi model để lấy ba dữ kiện, hai trong số đó bị lặp lại, và một câu trả lời sai ở cuối: model đã trộn lẫn chính sách nó đọc được với một điều nghe có vẻ hợp lý. Không có gì trong trace này là bug theo nghĩa thông thường. Agent đã làm đúng việc agent làm: nó tự chọn các bước của mình, mỗi lần một lời gọi model."),

        h2("2. Đọc bằng chứng"),
        p("Trước khi đổi thiết kế, hãy đo xem thiết kế hiện tại làm gì. Nhóm đã chạy lại ticket #8812 năm lần với kết quả tool đã ghi lại (cùng đơn hàng, cùng tiến độ), nên thứ duy nhất có thể thay đổi là model:"),
        code("text", `
replay  model calls  tools called (in order)                                         decision
1       9            get_ticket list_orders get_order search_policy get_enrollment ...  deny
2       6            get_ticket list_orders get_order get_progress search_policy       refund
3       9            get_ticket list_orders get_order search_policy get_enrollment ...  deny
4       5            list_orders get_order get_progress search_policy                  refund
5       7            get_ticket get_order get_progress get_enrollment search_policy ...  refund

distinct tool sequences: 3    distinct decisions: 2`, "replay of ticket #8812, recorded tool results"),
        p("Và toàn bộ tuần, từ bảng `agent_runs` mà trợ lý ghi sau mỗi ticket:"),
        code("sql", `
SELECT count(*)                                                         AS tickets,
       percentile_cont(0.5)  WITHIN GROUP (ORDER BY model_calls)        AS p50_calls,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY model_calls)        AS p95_calls,
       percentile_cont(0.5)  WITHIN GROUP (ORDER BY duration_ms) / 1000 AS p50_seconds,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) / 1000 AS p95_seconds,
       sum(input_tokens) / count(*)                                     AS avg_input_tokens,
       count(*) FILTER (WHERE human_override)                           AS reversed
FROM agent_runs
WHERE flow = 'refund' AND created_at >= now() - interval '7 days';

 tickets | p50_calls | p95_calls | p50_seconds | p95_seconds | avg_input_tokens | reversed
---------+-----------+-----------+-------------+-------------+------------------+---------
    1240 |         9 |        23 |          31 |          94 |            48210 |       37`, "psql"),
        p("Ba nhận xét. Quyết định cần ba dữ kiện mà server lấy được bằng ba truy vấn nó đã có sẵn. Model bị yêu cầu tự khám phá lại thứ tự của các truy vấn đó ở mỗi ticket, và không phải lúc nào nó cũng tìm ra cùng một thứ tự. Và số token đầu vào lớn vì mỗi lời gọi model gửi lại toàn bộ transcript đang dài dần: bước 9 trả tiền thêm lần nữa cho các bước 1 đến 8."),

        h2("3. Ý tưởng cốt lõi: ai chọn bước tiếp theo?"),
        p("Sự phân biệt hữu ích không phải là \"có dùng LLM\" hay \"có dùng tool\". Mà là **ai quyết định chuyện gì xảy ra tiếp theo**:"),
        bullets([
            "**Workflow:** code của bạn cố định các bước và thứ tự của chúng. Một model có thể chạy bên trong một số bước (phân loại ticket này, trích xuất order id, viết câu trả lời), nhưng nó không bao giờ chọn bước nào đến tiếp theo. Có rẽ nhánh, nhưng đó là các câu lệnh `if` bạn viết và kiểm thử được.",
            "**Agent:** model chọn bước tiếp theo. Trong một vòng lặp, nó đọc transcript tới thời điểm đó và hoặc đề xuất một lời gọi tool, hoặc trả lời. Số bước và thứ tự các bước được quyết định lúc chạy, bởi model.",
        ]),
        p("Bài viết \"Building effective agents\" của Anthropic vạch cùng một ranh giới (workflow điều phối model và tool qua các đường code định sẵn; agent để model tự điều khiển quá trình và việc dùng tool của nó) và liệt kê các dạng workflow phổ biến đáng biết tên: prompt chaining (bước nối bước, có kiểm tra ở giữa), routing (phân loại, rồi gửi tới một đường chuyên biệt), parallelization (nhiều lời gọi cùng lúc, rồi kết hợp), orchestrator-workers và evaluator-optimizer. Phần lớn tính năng AI trong production là một trong các dạng này, không phải agent."),
        h3("Cái giá của lựa chọn"),
        bullets([
            "**Chi phí.** Mỗi bước của agent là một lời gọi model, và mỗi lời gọi gửi lại transcript, nên số token tăng nhanh hơn số bước. Một workflow thực hiện một số lời gọi đã biết trước với các prompt vừa đủ cho một việc.",
            "**Độ trễ.** Các bước của agent chạy tuần tự: model phải thấy một kết quả trước khi có thể yêu cầu cái tiếp theo. Một workflow có thể lấy song song các dữ kiện độc lập và gọi model một lần.",
            "**Khả năng debug.** Mọi trace của workflow có cùng hình dạng, nên bạn so sánh hai lần chạy từng dòng một và biết bước nào sai. Hai trace của agent cho cùng một đầu vào có thể khác nhau về độ dài và thứ tự, như lần chạy lại đã cho thấy.",
            "**Kiểm thử.** Một bước của workflow là một hàm: unit test nó với một model giả cho đúng bước đó. Một agent cần một model giả chạy theo kịch bản cho cả cuộc hội thoại (bài 1.3) và một eval trên nhiều lần chạy, vì một lần chạy đạt chứng minh được rất ít.",
            "**Kiểu lỗi.** Một bước của workflow hỏng tại một ranh giới bạn kiểm soát: trích xuất sai, lỗi validation, một fallback. Một agent thêm các kiểu lỗi mới: nó lặp vòng, gọi sai tool, dừng quá sớm, lặp lại một lời gọi, hoặc làm theo chỉ dẫn nó tìm thấy trong một ticket (chương 4).",
        ]),
        h3("Bắt đầu bằng workflow"),
        p("Viết ra các bước bạn sẽ làm bằng tay. Nếu bạn viết ra được, hãy code chúng, và chỉ dùng model cho những bước code không làm tốt: hiểu văn bản tự do, trích xuất trường từ đó, viết câu trả lời. Đó là thiết kế đơn giản nhất mà vẫn chạy được, và nó cho bạn một baseline để đo mọi thứ phức tạp hơn."),
        h3("Khi nào một agent đáng có mặt"),
        p("Hãy dùng agent khi tất cả các điều sau đều đúng, và ghi rõ từng điều trong tài liệu thiết kế:"),
        numbered([
            "**Không thể liệt kê trước các bước.** Nhiệm vụ mở: xem gì tiếp theo phụ thuộc vào kết quả vừa rồi cho thấy gì, và số bước thay đổi nhiều giữa các nhiệm vụ. Điều tra \"vì sao tiến độ của tôi hiện 40% khi tôi đã học xong mọi bài?\" là như vậy; áp dụng chính sách hoàn tiền thì không.",
            "**Có nhiều tool, và chọn giữa chúng là phần khó.** Nếu mọi nhiệm vụ dùng cùng ba tool theo cùng một thứ tự, thứ tự đó là một workflow.",
            "**Sai lầm có thể khắc phục.** Các tool chỉ đọc, hoặc chạy trong sandbox, hoặc mọi thao tác ghi chờ con người duyệt. Một bước sai tốn chút thời gian, không tốn một lần hoàn tiền.",
            "**Kiểm tra được thành công.** Bài kiểm thử đạt, câu trả lời trích dẫn các bản ghi nó đã dùng, hoặc một người xem lại kết quả. Không có điều đó, bạn không đánh giá được agent, và không biết một thay đổi có làm nó tốt hơn không.",
        ]),
        p("Và ngược lại, khi nào không dùng: quyết định là một chính sách cố định (tiền, quyền, điểm số), ngân sách độ trễ hẹp (một gợi ý trong trang phải hiện trong 2 giây), hoặc ai đó phải giải thích được mọi quyết định về sau. Trong những trường hợp đó, chính sách thuộc về code, nơi nó được đọc, kiểm thử và audit."),
        callout("info", "Dạng phổ biến trong production là kết hợp",
            "Workflow ở bên ngoài, agent bên trong một bước. Định tuyến ticket bằng một bộ phân loại; hoàn tiền đi qua chính sách đã code; một vấn đề kỹ thuật không rõ ràng đi tới một bước điều tra, nơi một agent có thể dùng các tool chỉ đọc trong một số bước giới hạn và chuyển những gì nó tìm thấy cho con người. Chỉ phần cần tự do mới được tự do."),

        challenge("chal_quiz_aam_111"),

        h2("4. Ví dụ minh họa: phân loại hoàn tiền dưới dạng workflow"),
        p("Bản viết lại giữ model cho hai việc nó làm tốt, đọc ticket và viết câu trả lời, và chuyển quyết định vào code. Mỗi bước có đầu vào và đầu ra có kiểu, nên mỗi bước kiểm thử riêng được:"),
        code("typescript", `
type Intent = "refund" | "progress_problem" | "billing_other" | "unclear";
type Extraction = { intent: Intent; orderId: string | null };
type Decision = { refund: boolean; reason: "eligible" | "already_refunded" | "older_than_14_days" | "progress_30_or_more" };

type Deps = {
    extract(ticketText: string): Promise<Extraction>;           // one model call, structured output, validated
    draftReply(decision: Decision, ticketText: string): Promise<string>; // one model call, words only
    orders: { findForLearner(learnerId: string, orderId: string | null): Promise<Order | null> };
    progress: { percent(learnerId: string, courseId: string): Promise<number> };
    now(): number;
};

type Order = { id: string; courseId: string; paidAt: number; refundedAt: number | null };
type Ticket = { id: string; learnerId: string; text: string };   // learnerId comes from the ticket, never from a model
type Outcome =
    | { kind: "route"; queue: Exclude<Intent, "refund"> }
    | { kind: "ask_human"; why: string }
    | { kind: "proposal"; decision: Decision; reply: string; needsApproval: boolean };

const DAY_MS = 86_400_000;

// The policy is code: readable, testable, the same answer every time.
export function refundPolicy(order: Order, progressPercent: number, now: number): Decision {
    if (order.refundedAt !== null) return { refund: false, reason: "already_refunded" };
    if (now - order.paidAt > 14 * DAY_MS) return { refund: false, reason: "older_than_14_days" };
    if (progressPercent >= 30) return { refund: false, reason: "progress_30_or_more" };
    return { refund: true, reason: "eligible" };
}

export async function triageRefund(ticket: Ticket, deps: Deps): Promise<Outcome> {
    const { intent, orderId } = await deps.extract(ticket.text);                 // step 1: model
    if (intent !== "refund") return { kind: "route", queue: intent };            // routing, an if you wrote
    const order = await deps.orders.findForLearner(ticket.learnerId, orderId);    // step 2: code
    if (order === null) return { kind: "ask_human", why: "no matching order for this learner" };
    const percent = await deps.progress.percent(ticket.learnerId, order.courseId);
    const decision = refundPolicy(order, percent, deps.now());                   // step 3: code
    const reply = await deps.draftReply(decision, ticket.text);                  // step 4: model
    return { kind: "proposal", decision, reply, needsApproval: decision.refund }; // step 5: a human approves refunds
}`, "support/refundTriage.ts"),
        bullets([
            "Hai lời gọi model mỗi ticket, luôn luôn. Các prompt nhỏ vì mỗi prompt có một việc, và transcript không bao giờ dài thêm.",
            "`findForLearner` lấy người học từ ticket và order id từ model, và trả về `null` khi đơn hàng đó không thuộc về người học đó. Model có thể chỉ vào một đơn hàng; nó không thể chỉ vào đơn hàng của người khác.",
            "Câu trả lời của model được soạn **từ** quyết định. Nó có thể diễn đạt một lời từ chối cho tử tế; nó không thể biến lời từ chối thành một lần hoàn tiền.",
            "`now()` được inject, nên quy tắc 14 ngày được kiểm thử bằng một đồng hồ giả: thanh toán đúng 14 ngày trước thì đủ điều kiện, 14 ngày và một mili giây thì không.",
        ]),
        h3("Agent nằm ở đâu"),
        p("Không phải ticket nào cũng vừa với một lưu đồ. \"Tiến độ của tôi hiện 40% nhưng tôi đã học xong hết\" có thể do một bài học được thêm vào sau khi người học hoàn thành, một bài nộp bị kẹt khi chấm, một job đồng bộ bị lỗi hoặc một trang bị cache. Nhánh `progress_problem` giao ticket đó cho một agent, bên trong những bức tường cố định:"),
        code("typescript", `
const investigationTools = [getCourseOutline, listLessonCompletions, listSubmissions, getSyncJobStatus]; // all read-only

if (intent === "progress_problem") {
    const findings = await investigate(ticket, { tools: investigationTools, maxSteps: 12 }); // the agent (lessons 1.3 and 3.1)
    return { kind: "ask_human", why: findings.summary };                                  // a person decides what to do
}`, "support/route.ts"),
        p("Mọi điều kiện ở mục 3 đều đúng: các bước phụ thuộc vào kết quả của mỗi lần tra cứu, có nhiều tool để chọn, mọi tool đều chỉ đọc, và một người kiểm tra những gì agent tìm thấy. Sự tự do của agent là thật nhưng nhỏ, và phần còn lại của luồng ticket vẫn là một workflow."),

        h2("5. Cách kiểm chứng lựa chọn"),
        p("\"Agent có vẻ thông minh hơn\" không phải là bằng chứng. Chạy cả hai thiết kế trên cùng các ticket đã ghi lại và so sánh số liệu:"),
        bullets([
            "**Một eval set từ ticket thật.** Lấy vài trăm ticket hoàn tiền đã đóng cùng quyết định đã được con người xác nhận (các kỹ thuật xây eval set từ khóa LLM Evaluation áp dụng trực tiếp). Chạy lại từng ticket qua cả hai thiết kế với kết quả tool đã ghi lại.",
            "**Quyết định đúng.** Tỷ lệ ticket mà quyết định của thiết kế khớp với quyết định đã xác nhận. Với bản thân chính sách thì bạn không cần eval: `refundPolicy` đã có unit test.",
            "**Số lời gọi model, token, độ trễ, chi phí mỗi ticket**, ở trung vị và ở p95. Truy vấn ở mục 2 dùng được cho mọi thiết kế ghi một dòng cho mỗi lần chạy.",
            "**Độ biến thiên.** Chạy lại mỗi ticket năm lần và đếm số quyết định khác nhau. Một workflow với chính sách tất định phải cho ra một; nhiều hơn một là một phát hiện, không phải nhiễu.",
            "**Khả năng giải thích.** Đưa cho người review mười trace ngẫu nhiên và đo thời gian họ cần để nói vì sao mỗi quyết định được đưa ra. Trace có hình dạng cố định luôn thắng ở điểm này.",
        ]),
        p("Ghi kết quả lại thành một bản ghi quyết định ngắn: các lựa chọn, các con số, lựa chọn cuối cùng và điều gì sẽ khiến bạn xem xét lại (ví dụ, \"nếu hơn 20% ticket hoàn tiền kết thúc ở ask_human vì các bước không khớp, cân nhắc một agent điều tra cho chúng\")."),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Một agent cho một lưu đồ.** Nếu bạn vẽ được quyết định trên một trang giấy, đó là một workflow. Cách nhận ra: system prompt chứa các quy tắc chính sách (\"chỉ hoàn tiền nếu...\"): quy tắc nằm trong prompt là quy tắc không ai unit test được.",
            "**Một workflow mà model đưa ra quyết định.** Một bước hỏi model \"hoàn tiền này có đủ điều kiện không?\" và thực hiện hoàn tiền theo câu trả lời là một agent với ít bước hơn. Cách nhận ra: một trường output của model như `approve` hay `eligible` được dùng trong một `if` ngay trước một thao tác ghi.",
            "**Chọn agent \"để sau này linh hoạt\".** Sự linh hoạt bạn không dùng tốn token, độ trễ và tính dự đoán được ở mọi request. Cách nhận ra: không ticket nào trong eval set cần một bước nằm ngoài workflow.",
            "**Đánh giá bằng một buổi demo.** Năm ticket chọn tay trong một cuộc họp không nói gì về độ trễ p95 hay độ biến thiên. Cách nhận ra: tài liệu thiết kế không có eval set và không có số liệu chạy lại.",
            "**Một agent không có tường bao.** Không giới hạn số bước, không ngân sách, ghi mà không cần duyệt. Cách nhận ra: một `while (true)` quanh lời gọi model và một tool ghi không có bước duyệt; chương 3 và 4 sửa cả hai.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Workflow cố định các bước trong code và có thể dùng model bên trong một bước; agent để model chọn bước tiếp theo. Sự khác biệt thể hiện ở chi phí, độ trễ, khả năng debug, kiểm thử và kiểu lỗi.",
            "Bắt đầu bằng workflow và giữ các quyết định về tiền, quyền và điểm số trong code. Dùng model để đọc và để viết, không phải để áp dụng chính sách.",
            "Một agent đáng có mặt khi không thể liệt kê trước các bước, có nhiều tool để chọn, sai lầm có thể khắc phục và kiểm tra được thành công. Ngay cả khi đó, hãy đặt nó bên trong một bước của workflow, có tường bao.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Anthropic, \"Building effective agents\" - anthropic.com/engineering/building-effective-agents (workflow so với agent, các pattern workflow, khi nào dùng agent)",
            "OWASP Top 10 for Large Language Model Applications 2025, LLM06 Excessive Agency - owasp.org/www-project-top-10-for-large-language-model-applications",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê các tính năng AI của một sản phẩm bạn đang làm, hoặc các luồng hỗ trợ của CodeDev (hoàn tiền, đặt lại mật khẩu, câu hỏi về chứng chỉ, vấn đề tiến độ). Với mỗi tính năng, viết ra các bước một người sẽ làm. Đánh dấu các bước cần model (đọc hoặc viết văn bản tự do) và các bước là tra cứu hoặc quy tắc. Tính năng nào bạn viết ra được đầy đủ các bước là một workflow; với phần còn lại, ghi rõ điều kiện nào trong bốn điều kiện ở mục 3 đúng và tool nào có thể giữ ở dạng chỉ đọc."),
    ],
});
