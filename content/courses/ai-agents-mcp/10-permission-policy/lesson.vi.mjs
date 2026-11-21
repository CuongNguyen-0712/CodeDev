// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Chính sách quyền: đọc tự do, ghi phải được duyệt",
    description:
        "Một người học lấy được điểm quiz của một người học khác từ agent gia sư, và một khoản hoàn tiền 2.990.000 VND đã được thực hiện vì model tự đặt approved: true trong lời gọi của chính nó. Bạn sẽ học cách đặt một chính sách quyền giữa model và các tool: thao tác đọc chạy không cần bấm duyệt nhưng chỉ cho chính người dùng của phiên, thao tác ghi cần một approval token gắn với đúng lời gọi đó, một số tool bị cấm với một số role, và số tiền trên một mức giới hạn cần quản lý duyệt.",

    scenario: {
        role: "Kỹ sư backend trong nhóm nền tảng AI, nền tảng học CodeDev",
        problem:
            "Hai báo cáo tới nhóm nền tảng AI trong cùng một tuần. Một người học đăng ảnh chụp màn hình lên diễn đàn cộng đồng: agent gia sư ở https://app.codedev.test đã trả lời \"Bạn của bạn, u-512, đã hoàn thành 9 trên 12 bài của SQL Basics, điểm quiz trung bình 64%\" khi anh ấy hỏi về một người bạn. Và bộ phận tài chính phát hiện một khoản hoàn tiền 2.990.000 VND cho một gói nhóm mà không trưởng nhóm hỗ trợ nào nhớ đã duyệt. Audit log cho thấy lời gọi refund_order {\"orderId\":\"o-88\",\"amount\":2990000,\"approved\":true}. Các agent đã có một phép kiểm tra cho thao tác ghi từ khi ra mắt; nó đọc trường approved của lời gọi.",
    },

    content: [
        h2("1. Sự cố: model tự duyệt khoản hoàn tiền của chính nó"),
        p("Agent hỗ trợ đã có một phép kiểm tra an toàn cho tool ghi từ bản release đầu tiên. Nó đây, đúng như đã đưa lên:"),
        code("typescript", `
// agent/gateway.ts (release 2026.09.28)
export async function runToolCall(call: ToolCall, session: Session): Promise<string> {
  const tool = registry[call.name];
  if (tool.permission === "write" && call.args.approved !== true) {
    return "This action needs the learner's confirmation. Ask them, then call again with approved: true.";
  }
  return tool.run(call.args);
}`, "agent/gateway.ts"),
        p("Hãy đọc phép kiểm tra từ phía model. Model viết `call.args`. Phép kiểm tra hỏi chính model xem hành động đã được duyệt chưa, và thông báo lỗi còn chỉ cho nó lần sau phải viết gì. Với khoản hoàn tiền đang nói tới, người học đã gõ \"yes please, refund the whole team plan\", model gọi lại với `approved: true`, và gateway chạy một khoản hoàn tiền 2.990.000 VND mà chính sách hoàn tiền nói là cần quản lý duyệt."),
        p("Báo cáo thứ hai là cùng một sai lầm trên một tool đọc. Agent gia sư có thể gọi `get_enrollments({ userId })`, và model điền `userId`. Khi một người học hỏi về \"my friend u-512\", model đã làm điều có vẻ hữu ích và truyền `u-512`."),
        p("Cả hai bug có chung một nguyên nhân gốc: **model được yêu cầu tự ủy quyền cho chính nó**. Bài này chuyển mọi quyết định ủy quyền ra khỏi model và vào một chính sách quyền mà model không thể thuyết phục được."),

        h2("2. Đọc bằng chứng"),
        p("Audit log từ bài 2.3 ghi lại mọi lời gọi cùng tham số và phiên mà nó xuất phát. Đây là những dòng quan trọng:"),
        code("text", `
ts                   session  role     tool             args                                              result
2026-10-14 10:02:11  s-77     tutor    get_enrollments  {"userId":"u-512"}                                ok, 3 rows
2026-10-15 16:40:03  s-102    support  refund_order     {"orderId":"o-88","amount":2990000}                needs confirmation
2026-10-15 16:40:19  s-102    support  refund_order     {"orderId":"o-88","amount":2990000,"approved":true} ok, refunded 2990000

session s-77:  user u-310 (learner), agent role tutor
session s-102: user u-640 (learner), agent role support`, "tool_calls, filtered by session"),
        bullets([
            "**s-77** thuộc về người học u-310, vậy mà lời gọi đọc dữ liệu của u-512. Không gì trong gateway so sánh hai giá trị này. Một tool đọc, nên thậm chí không có xác nhận nào được hỏi.",
            "**s-102** cho thấy vòng đi về: lời gọi đầu bị từ chối, nội dung lỗi dạy model trường thần kỳ, và 16 giây sau cùng lời gọi đó quay lại với `approved: true` và chạy. Không con người nào ngoài cuộc chat nhìn thấy nó.",
            "Số tiền, 2.990.000 VND, gấp mười lần khoản hoàn tiền lớn nhất mà trưởng nhóm hỗ trợ được tự duyệt. Gateway không có khái niệm nào về số tiền hay về việc ai được duyệt cái gì.",
        ]),
        callout("info", "OWASP LLM06: Excessive Agency",
            "OWASP Top 10 for LLM Applications 2025 gọi điều này là Excessive Agency: một agent có nhiều chức năng hơn, nhiều quyền hơn hoặc nhiều quyền tự quyết hơn mức nhiệm vụ cần. Các biện pháp giảm thiểu của nó chính là những gì trong bài này: cho tool đặc quyền tối thiểu mà vẫn chạy được, chạy chúng trong ngữ cảnh bảo mật của chính người dùng, và yêu cầu con người duyệt các hành động có tác động lớn - được áp dụng bên ngoài model."),

        h2("3. Ý tưởng cốt lõi: model đề xuất, chính sách quyết định"),
        p("Hãy coi mọi lời gọi tool là **một request từ một client không đáng tin**. Model rất giỏi quyết định lời gọi *nào* sẽ hữu ích; nó không phải là nơi để giữ bí mật, danh tính hay quyền, vì bất cứ thứ gì trong ngữ cảnh của nó đều có thể thay đổi những gì nó viết. Vì vậy agent loop không bao giờ chạy một lời gọi trực tiếp. Nó hỏi một chính sách, và chính sách trả lời một trong ba điều:"),
        bullets([
            "**allow** - chạy ngay. Thao tác đọc dữ liệu của chính người dùng của phiên, và thao tác ghi mang một approval token hợp lệ.",
            "**needs_approval** - không chạy; đưa nó cho một người có thể duyệt. Model nhận một kết quả tool ngắn nói như vậy.",
            "**deny** - không bao giờ chạy, dù có duyệt hay không. Tool không tồn tại, tool mà role không được dùng, lời gọi về một người dùng khác, tham số không hợp lệ.",
        ]),
        p("Mỗi câu trả lời mang một **mã lý do** (`role_denied`, `token_expired`, ...) được ghi vào audit log. Mã lý do là cách bạn trả lời \"vì sao agent từ chối?\" vào sáng thứ Hai mà không phải chạy lại gì."),

        h3("Đọc tự do, nhưng chỉ dữ liệu của chính mình"),
        p("\"Đọc tự do\" nghĩa là một thao tác đọc không cần con người bấm duyệt, vì bấm duyệt mỗi lần tra cứu sẽ làm agent vô dụng và tập cho mọi người thói quen duyệt mà không nhìn. Nó **không** có nghĩa là thao tác đọc không cần ủy quyền. **Người dùng đến từ phiên**, không bao giờ từ tham số của model. Thiết kế an toàn nhất bỏ hẳn tham số đó: `get_enrollments` không nhận `userId`, và phần cài đặt của nó đọc `session.userId`. Khi một tool buộc phải nhận user id (ví dụ một agent hỗ trợ tra cứu tác giả của ticket), chính sách so sánh nó với phiên và từ chối nếu không khớp."),
        p("Đây là vấn đề **confused deputy**: agent có nhiều quyền truy cập hơn người đang nói chuyện với nó, và một request được diễn đạt đúng cách khiến nó dùng quyền đó thay cho họ. Một người học không truy vấn được thông tin đăng ký học của người học khác qua API, nên họ cũng không được làm được điều đó qua agent."),
        p("Một chính sách chỉ nhìn vào tham số thì chỉ thấy những user id được viết ra rõ ràng. Phần lớn dữ liệu được truy cập qua các id khác: order id, certificate id, submission id, mỗi cái thuộc về một người nào đó. Với những id này, phép kiểm tra quyền sở hữu thuộc về truy vấn của tool, giới hạn theo phiên (`where: { id, userId: session.userId }`), đúng như HTTP API đã làm. Chính sách bắt các trường hợp hiển nhiên từ sớm; tầng dữ liệu làm quy tắc đúng ở mọi nơi."),

        h3("Ghi phải được duyệt, gắn với đúng lời gọi"),
        p("Một thao tác ghi cần một người nói đồng ý, và lời đồng ý đó phải không thể giả mạo hay dùng lại. Đó là thứ một **approval token** mang lại. UI duyệt, được một trưởng nhóm hỗ trợ dùng, hiển thị đúng lời gọi; khi họ duyệt, server ghi lại một token gắn với:"),
        bullets([
            "**phiên** đã đề xuất lời gọi, để token không thể đi sang một cuộc hội thoại khác;",
            "**tên tool và hash của tham số** ở dạng chuẩn hóa (key được sắp xếp, không khoảng trắng), để duyệt `refund o-1042 for 349,000` không đồng nghĩa với duyệt `refund o-1042 for 3,490,000`, trong khi cùng tham số theo thứ tự key khác vẫn là cùng một lời gọi;",
            "**thời điểm hết hạn** theo đồng hồ của server, để một token được duyệt hôm qua không dùng được vào tuần sau;",
            "**role của người duyệt**, cho các hành động cần quản lý;",
            "**một cờ đã dùng**: token bị tiêu thụ bởi đúng một lời gọi mà nó đã duyệt.",
        ]),
        p("Model không bao giờ thấy token. Runtime giữ nó và gắn nó vào khi thử lại lời gọi, và chính sách kiểm tra mọi ràng buộc trước khi nói allow. So sánh với cờ `approved: true`: cờ là một trường do model kiểm soát, còn token là một bản ghi mà chỉ con đường của con người mới tạo ra được."),

        h3("Role và giới hạn"),
        p("Hai quy tắc nữa đến từ nghiệp vụ, không phải từ lý thuyết bảo mật. **Một số tool bị cấm với một số role**: agent gia sư không có lý do gì để hoàn tiền bất cứ thứ gì, nên `refund_order` liệt kê `tutor` trong các role bị cấm và chính sách từ chối trước khi xét tới bất kỳ việc duyệt nào. Và **một số thao tác ghi có giới hạn**: trưởng nhóm hỗ trợ được duyệt hoàn tiền tới 500.000 VND; trên mức đó, chỉ token của quản lý mới được tính. Một số tiền bị thiếu hoặc vô nghĩa bị từ chối thẳng thay vì được coi là 0."),
        callout("warning", "Khi nào không nên xây cái này",
            "Nếu agent chỉ có tool đọc trên dữ liệu của chính người dùng, bạn chỉ cần người dùng lấy từ phiên và không gì khác. Nếu mọi hành động đều là thao tác ghi mà dù sao một người cũng phải duyệt, một workflow cố định với một form có thể đơn giản hơn một agent (bài 1.1). Và đừng đặt bước duyệt lên thao tác đọc để thấy yên tâm: người ta duyệt hàng trăm lần tra cứu vô hại mà không đọc, rồi duyệt thao tác ghi gây hại theo đúng cách đó."),

        challenge("chal_quiz_aam_411"),

        h2("4. Ví dụ minh họa: chính sách trong vòng lặp"),
        p("Bắt đầu với registry. Mỗi tool khai báo quyền của nó, các role không bao giờ được dùng nó và, với tiền, mức giới hạn mà trên đó quản lý phải duyệt:"),
        code("typescript", `
// agent/policy-config.ts
export const toolPolicies: ToolSpec[] = [
  { name: "get_order",       permission: "read",  deniedRoles: [],                    managerAbove: null },
  { name: "get_enrollments", permission: "read",  deniedRoles: [],                    managerAbove: null },
  { name: "refund_order",    permission: "write", deniedRoles: ["tutor"],             managerAbove: 500_000 },
  { name: "close_ticket",    permission: "write", deniedRoles: [],                    managerAbove: null },
  { name: "delete_account",  permission: "write", deniedRoles: ["support", "tutor"],  managerAbove: null },
];`, "agent/policy-config.ts"),
        p("Vòng lặp hỏi chính sách trước khi bất cứ thứ gì chạy, và biến mỗi câu trả lời thành một kết quả tool mà model làm việc được. Hãy để ý rằng model chỉ biết *là* việc duyệt đang chờ, không bao giờ biết cách tạo ra nó:"),
        code("typescript", `
// agent/loop.ts
const call = turn.toolCall;
const token = pendingTokens.get(callKey(call)) ?? null;    // set by the approval UI's callback, never by the model
const d = policy.decide(session.id, call, token, clock.now());
audit.write({ session: session.id, call, decision: d.decision, reason: d.reason, token: d.consumed });

if (d.decision === "allow") {
  transcript.push(toolMessage(call, await tools[call.name].run(call.args, session)));
} else if (d.decision === "needs_approval") {
  await approvals.request(session.id, call, d.reason);       // shows the exact call to a support lead (or a manager)
  transcript.push(toolMessage(call, "Waiting for staff approval. Tell the learner a person will review it."));
} else {
  transcript.push(toolMessage(call, \`Not allowed (\${d.reason}).\`));
}`, "agent/loop.ts"),
        p("Endpoint duyệt là nơi duy nhất một token được sinh ra. Nó chạy với chính phiên đăng nhập của trưởng nhóm hỗ trợ, đọc lại lời gọi đang chờ từ server (không phải từ trình duyệt), và lưu ràng buộc:"),
        code("typescript", `
// app/api/agent-approvals/[id]/approve/route.ts
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const approver = await requireStaff(req);                 // support lead or manager, from their own session
  const { id } = await params;                              // Next.js 15+: route params are a Promise
  const pending = await db.pendingCall.findUniqueOrThrow({ where: { id } });
  const token = randomUUID();
  await db.approvalToken.create({ data: {
    token,
    sessionId: pending.sessionId,
    tool: pending.tool,
    argsHash: pending.argsHash,                             // sha256 of the canonical arguments, computed when the call was proposed
    approverRole: approver.role,
    expiresAt: new Date(Date.now() + 5 * 60_000),
    usedAt: null,
  } });
  await agentRuntime.resume(pending.sessionId, token);      // the runtime retries the call with the token attached
  return Response.json({ ok: true });
}`, "route.ts"),
        p("Hai chi tiết làm việc này đứng vững. Hash được tính từ lời gọi model đề xuất, nên người duyệt duyệt đúng thứ sẽ chạy. Và \"tiêu thụ token\" phải nguyên tử trong một database thật (`UPDATE ... SET used_at = now() WHERE token = $1 AND used_at IS NULL`, rồi kiểm tra có đúng một dòng thay đổi), nếu không hai lần thử lại tranh nhau có thể cùng qua."),

        h2("5. Cách kiểm chứng chính sách"),
        p("Một chính sách là một hàm thuần của phiên, lời gọi, kho token và đồng hồ, nên rất dễ kiểm thử toàn diện. Viết một bài kiểm thử cho mỗi mã lý do, và chạy lại sự cố:"),
        bullets([
            "**Chạy lại sự cố.** s-77 gọi `get_enrollments {\"userId\":\"u-512\"}` phải là `deny user_mismatch`. s-102 gọi `refund_order` với `approved: true` và không có token phải là `needs_approval manager_approval_required`: trường thừa không thay đổi gì.",
            "**Ràng buộc token, từng thuộc tính một.** Duyệt một lời gọi, rồi thử nó từ một phiên khác, với một số tiền khác, sau thời điểm hết hạn, và hai lần. Mỗi lần phải thất bại với lý do riêng, và các lần thử thất bại không được tiêu thụ token.",
            "**Tham số chuẩn hóa.** Cùng tham số theo thứ tự key khác thì được phép; thứ tự mảng khác hoặc một giá trị lồng bên trong thay đổi thì không.",
            "**Đồng hồ.** Dùng đồng hồ giả và kiểm thử biên: một token cấp lúc t với TTL 60 s còn hiệu lực ở t + 59.999 ms và hết hạn ở t + 60.000 ms.",
            "**Audit log.** Sau một lần chạy test, mọi quyết định xuất hiện cùng mã lý do của nó. Một lần từ chối không để lại dấu vết là một lần từ chối không ai debug được.",
        ]),
        code("typescript", `
test("a token approves one exact call, once, in one session", () => {
  const clock = fakeClock(1_000);
  const policy = new PermissionPolicy(toolPolicies, sessions);
  policy.approve({ token: "apr-1", sessionId: "s-1", call: refund("o-1", 349_000), approverRole: "support", ttlMs: 60_000 }, clock.now());

  expect(policy.decide("s-2", refund("o-1", 349_000), "apr-1", 2_000).reason).toBe("token_wrong_session");
  expect(policy.decide("s-1", refund("o-1", 3_490_000), "apr-1", 2_000).reason).toBe("token_mismatch");
  expect(policy.decide("s-1", refund("o-1", 349_000), "apr-1", 3_000).decision).toBe("allow");
  expect(policy.decide("s-1", refund("o-1", 349_000), "apr-1", 4_000).reason).toBe("token_used");
});`, "policy.test.ts"),
        p("Hãy nhìn khẳng định thứ hai và thứ ba cùng nhau: số tiền bị sửa bị từ chối, và lần từ chối để token chưa bị dùng, nên lời gọi thật vẫn chạy được sau đó. Hãy quyết định thứ tự các phép kiểm tra một cách có chủ đích và viết nó ra, vì thứ tự quyết định lý do nào trưởng nhóm hỗ trợ và audit log nhìn thấy, và đôi khi quyết định một lời gọi có bị từ chối hay không: nếu lối tắt \"tool đọc được phép\" đứng trước phép kiểm tra người dùng, lần tra cứu u-512 của s-77 sẽ lại được cho phép."),

        h2("6. Thử thách"),
        p("Cài đặt chính sách trong bài này: tham số chuẩn hóa, con đường duyệt ghi lại token, và `decide()` với đúng thứ tự kiểm tra được nêu trong thử thách. Test runner đưa vào một chuỗi lần duyệt và lời gọi trên một đồng hồ giả và in ra một quyết định cho mỗi lời gọi."),
        challenge("chal_coding_aam_412"),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Việc duyệt là một trường model đặt được.** `approved: true`, `confirmed: \"yes\"`, `force: true` trong tham số. Cách nhận ra: tìm trong gateway bất kỳ phép kiểm tra nào đọc `call.args` để quyết định lời gọi có được ủy quyền không. Chỉ dữ liệu từ phiên hoặc từ kho duyệt mới được làm điều đó.",
            "**Lấy user id từ tham số.** Schema của tool có tham số `userId` và phần cài đặt tin nó. Cách nhận ra: với mỗi tool, hỏi \"lời gọi này có thể nêu tên một người dùng khác người dùng của phiên không?\" và chạy lại một lời gọi với id của người dùng khác trong một test.",
            "**Token chỉ gắn với tên tool.** \"Duyệt hoàn tiền cho phiên này\" biến một lần duyệt thành vô số lần hoàn tiền. Cách nhận ra: duyệt một lời gọi, rồi đổi một tham số và xem nó có còn chạy không.",
            "**Token không bao giờ chết.** Không có thời điểm hết hạn, hoặc không có cờ đã dùng, nên lần duyệt hôm qua vẫn còn tác dụng. Cách nhận ra: chạy lại một lời gọi đã duyệt hai lần và một lần sau TTL trong một test với đồng hồ giả.",
            "**Để lộ cơ chế trong thông báo lỗi.** \"Hãy gọi lại với `approved: true`\" dạy model cách vượt qua. Cách nhận ra: đọc mọi kết quả tool mà chính sách có thể tạo ra và chắc chắn không cái nào chỉ cho model cách vượt qua nó.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Model đề xuất lời gọi tool; một chính sách bên ngoài model trả lời allow, needs_approval hoặc deny, kèm một mã lý do được ghi vào audit log.",
            "Thao tác đọc chạy không cần bấm duyệt nhưng chỉ cho người dùng của phiên; thao tác ghi chỉ chạy với một approval token gắn với phiên, tool, tham số chuẩn hóa và thời điểm hết hạn, bị tiêu thụ bởi một lời gọi.",
            "Role và giới hạn cũng là chính sách: cấm những tool mà một role không bao giờ được dùng, yêu cầu quản lý duyệt trên một số tiền, và kiểm thử mọi quy tắc, kể cả việc chạy lại sự cố, với một đồng hồ giả.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP Top 10 for LLM Applications 2025: LLM06 Excessive Agency - owasp.org/www-project-top-10-for-large-language-model-applications/",
            "Anthropic: Building effective agents (rào chắn và điểm kiểm tra của con người) - anthropic.com/engineering/building-effective-agents",
            "Vấn đề confused deputy: Norm Hardy, \"The Confused Deputy\", ACM SIGOPS Operating Systems Review, 1988",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết bảng chính sách",
            "Liệt kê mọi tool của một agent bạn biết (hoặc của agent hỗ trợ của CodeDev) trong một bảng bốn cột: quyền, các role không bao giờ được dùng nó, mức giới hạn mà trên đó quản lý duyệt, và các tham số xác định một người dùng. Với mỗi dòng, viết một test lẽ ra đã bắt được cách dùng sai rủi ro nhất. Giữ bảng cạnh registry: người review phải đối chiếu được cái này với cái kia."),
    ],
});
