// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Công cụ workflow (n8n, Make) hay agent viết bằng code?",
    description:
        "Một workflow phân loại yêu cầu hoàn tiền dựng trong một công cụ workflow trực quan đã báo với 14 người học rằng tiền đã được hoàn trong khi API hoàn tiền đang trả 503: một bước được đặt để tiếp tục khi lỗi, prompt đã bị sửa trực tiếp trên production hôm trước, và workflow giữ một admin token. Hãy so sánh các công cụ tự động hóa workflow như n8n và Make với agent viết bằng code về quản lý phiên bản, kiểm thử, secret, xử lý lỗi, lock-in và quyền sở hữu, quyết định khi nào dùng cái nào, và chuyển bước rủi ro ra sau một API hẹp giữ nguyên các quy tắc của nó dù ai sửa canvas.",

    scenario: {
        role: "Kỹ sư backend hỗ trợ nhóm vận hành hỗ trợ của CodeDev",
        problem:
            "Nhóm vận hành hỗ trợ dựng một workflow \"Refund triage\" trong một công cụ workflow trực quan: một ticket helpdesk mới gắn tag refund đi tới một bước LLM quyết định nó có đủ điều kiện không, rồi một bước HTTP gọi API hoàn tiền bằng một admin token, rồi ticket được trả lời \"Khoản hoàn tiền của bạn đã được thực hiện\" và đóng lại. Ngày 2026-10-23, API hoàn tiền trả 503 trong 40 phút khi đang deploy. Danh sách lần chạy của workflow hiển thị mọi lần chạy là Success, 14 người học được báo rằng tiền đã được hoàn, và không ai trong số họ có khoản hoàn tiền nào. Prompt của bước LLM đã bị sửa trong workflow production tối hôm trước, không qua review.",
    },

    content: [
        h2("1. Sự cố: mọi lần chạy đều báo Success"),
        p("Workflow \"Refund triage\" đã chạy từ tháng Ba mà không ai trong nhóm kỹ thuật nhìn vào nó. Nó gồm bốn bước trên một canvas, do nhóm vận hành hỗ trợ dựng và sở hữu:"),
        numbered([
            "**Trigger:** một ticket helpdesk mới có tag `refund`.",
            "**Bước LLM:** một prompt đọc ticket và trả về `{ eligible, orderId, amountVnd, reason }`.",
            "**Bước HTTP:** nếu đủ điều kiện và số tiền tối đa 500.000 VND, `POST https://api.codedev.test/admin/refunds` với credential tên `codedev-admin`.",
            "**Bước helpdesk:** trả lời \"Khoản hoàn tiền của bạn đã được thực hiện\" và đóng ticket.",
        ]),
        p("Thứ Sáu 2026-10-23, dịch vụ thanh toán được deploy, và API hoàn tiền trả `503 Service Unavailable` từ 17:00 tới 17:40. Thứ Hai, hộp thư hỗ trợ có 14 phản hồi cùng một kiểu: \"Bạn nói khoản hoàn tiền của tôi đã được thực hiện. Ngân hàng của tôi không thấy gì.\" Họ đúng. Không có dòng hoàn tiền nào cho bất kỳ ticket nào trong 14 ticket."),
        p("Không có gì ở đây là lỗi của model. Model phân loại ticket đúng như được bảo. Lỗi nằm ở phần kỹ thuật bao quanh workflow: một bước thất bại được xử lý thế nào, ai được sửa prompt, bước đó giữ credential nào và làm sao ai đó nhận ra. Những câu hỏi đó giống nhau dù các bước nằm trên canvas hay trong một file TypeScript. Bài học này là về việc trả lời chúng trước khi chọn nơi đặt các bước."),

        h2("2. Đọc bằng chứng"),
        p("Bắt đầu với góc nhìn của chính công cụ. Danh sách lần chạy chiều thứ Sáu:"),
        code("text", `
Workflow "Refund triage" - executions, 2026-10-23 (times UTC+7)
17:02:11  Success  ticket #48213  1.9 s
17:05:40  Success  ticket #48217  2.1 s
17:09:02  Success  ticket #48220  1.8 s
...
17:38:57  Success  ticket #48261  2.0 s      (14 runs between 17:00 and 17:40, all Success)`, "execution list"),
        p("Rồi phía bên kia của cùng các lời gọi đó. API hoàn tiền ghi log mọi request cùng token đã gửi nó:"),
        code("text", `
2026-10-23T10:02:12Z POST /admin/refunds 503 caller=token:codedev-admin ticket=48213
2026-10-23T10:05:41Z POST /admin/refunds 503 caller=token:codedev-admin ticket=48217
2026-10-23T10:09:03Z POST /admin/refunds 503 caller=token:codedev-admin ticket=48220
...`, "refund API access log (UTC)"),
        p("Mười bốn phản hồi `503`, mười bốn lần chạy đánh dấu Success. File export của workflow (rút gọn bên dưới; export thật có nhiều trường hơn) cho thấy lý do:"),
        code("json", `
{
  "name": "Refund triage",
  "steps": [
    { "name": "Classify ticket", "type": "llm", "prompt": "Decide if this ticket is eligible for a refund. Be generous with annual plans. ..." },
    { "name": "Issue refund", "type": "http", "method": "POST", "url": "https://api.codedev.test/admin/refunds",
      "credential": "codedev-admin", "onError": "continue" },
    { "name": "Reply and close", "type": "helpdesk", "reply": "Your refund has been issued.", "close": true }
  ]
}`, "refund-triage export (simplified)"),
        bullets([
            "**`onError: continue` trên một bước ghi.** Ai đó đặt nó vào tháng Năm khi API helpdesk chập chờn và workflow liên tục dừng. Trên bước hoàn tiền, nó biến một lần hoàn tiền thất bại thành một lần chạy thành công, và bước kế tiếp nói với người học điều ngược lại với sự thật.",
            "**Credential.** `codedev-admin` là một admin API token lưu một lần trong workspace dùng chung. Mọi workflow trong workspace đó đều dùng được nó, và nó làm được nhiều hơn hẳn việc tạo khoản hoàn tiền. Đó là hình dạng mà OWASP gọi là LLM06 Excessive Agency: một bước do model điều khiển giữ những quyền nó không cần.",
            "**Prompt.** Lịch sử phiên bản ghi \"Đã lưu bởi ops-lan, 2026-10-22 17:41\". Các chữ \"Hãy hào phóng với gói trả theo năm\" được thêm vào trong workflow production. Không ai review thay đổi đó, và không có eval set nào cho thấy tác động của nó.",
        ]),
        p("Mục lịch sử có ích sau khi sự việc đã xảy ra: nó cho bạn biết ai đã đổi gì và khi nào. Nó không ngăn thay đổi tới production, và không ai thấy diff cho tới khi một người học phàn nàn."),

        h2("3. Khác biệt thật sự: phần kỹ thuật bao quanh các bước"),
        p("Các công cụ tự động hóa workflow như **n8n** và **Make** cho bạn nối các ứng dụng trên một canvas: một trigger, vài bước, nhánh rẽ, và giờ có cả bước LLM và bước \"AI agent\". Chúng được dùng rộng rãi, kể cả bởi những nhóm có thể viết cùng luồng đó bằng code. Chúng là một lựa chọn thật, không phải đồ chơi, và \"viết lại bằng code\" không phải câu trả lời mặc định."),
        callout("info", "Tính năng sản phẩm thay đổi nhanh",
            "Những gì mỗi công cụ cung cấp khác nhau theo sản phẩm, theo gói và giữa bản cloud với bản tự host, và thay đổi thường xuyên: lịch sử phiên bản, quản lý source dựa trên Git, môi trường tách biệt, error workflow, quy tắc chia sẻ credential, log lần chạy và thời gian lưu giữ. Hãy coi phần so sánh bên dưới là danh sách câu hỏi cần đặt ra, rồi đọc tài liệu hiện hành của đúng công cụ và gói bạn đang dùng (docs.n8n.io, help.make.com)."),
        p("So sánh hai lựa chọn trên những điều đã quyết định sự cố này:"),
        bullets([
            "**Quản lý phiên bản và review.** Trong code, một thay đổi là một diff trong pull request mà ai đó duyệt trước khi phát hành. Trong một công cụ workflow, hãy hỏi: một người có sửa trực tiếp workflow production được không? Có lịch sử kèm diff không, và có bước review trước khi thay đổi có hiệu lực, hay chỉ sau đó? Bạn có export được workflow (n8n dưới dạng workflow JSON, Make dưới dạng scenario blueprint) và giữ file export trong Git không?",
            "**Kiểm thử.** Trong code, agent loop chạy với model giả và tool giả ở mỗi commit (bài 3). Trong một công cụ workflow, hãy hỏi: bạn có chạy workflow trên dữ liệu thử mà không đụng tới hệ thống production được không? Bạn có phát lại được một lần chạy cũ không? Ai chạy nó sau một thay đổi?",
            "**Secret và quyền hạn.** Trong code, service có credential riêng với đúng các scope nó cần, và chính sách quyền (bài 10) chạy ở mọi lời gọi tool. Trong một công cụ workflow, hãy hỏi: ai trong workspace dùng được một credential đã lưu, trong những workflow nào, và với scope gì ở phía API?",
            "**Xử lý lỗi.** Trong code, một lỗi không được xử lý sẽ dừng lần chạy trừ khi bạn bắt nó, và một bài kiểm thử có thể chứng minh một thao tác ghi thất bại không bị báo là đã xong. Trong một công cụ workflow, hãy hỏi: mỗi bước làm gì khi lỗi, và một bước thất bại có làm cả lần chạy thất bại và cảnh báo ai đó không?",
            "**Vendor lock-in.** File export gắn với định dạng riêng của công cụ. Chuyển một workflow 40 bước sang công cụ khác hay sang code nghĩa là dựng lại nó. Điều đó ổn với phần keo nối rẻ để dựng lại và đắt với logic chứa các quy tắc nghiệp vụ của bạn.",
            "**Ai bảo trì nó.** Một workflow do nhóm vận hành hỗ trợ sở hữu có thể được đổi ngay trong ngày bởi những người hiểu quy trình. Một service do nhóm kỹ thuật sở hữu phải chờ trong hàng đợi review. Không cái nào sai, nhưng mọi workflow cần một người sở hữu có tên, người nhận cảnh báo khi nó thất bại.",
        ]),
        h3("Khi nào dùng cái nào"),
        p("Một công cụ workflow phù hợp khi các bước cố định và rủi ro thấp:"),
        bullets([
            "Keo nối giữa các ứng dụng SaaS: một đánh giá khóa học mới tạo một task và đăng tin nhắn vào kênh của các tác giả.",
            "Những người sở hữu quy trình thay đổi nó thường xuyên và không phải kỹ sư.",
            "Các hành động là chỉ đọc, hoặc dễ hoàn tác, và một lỗi sẽ lộ ra nhanh.",
            "Khối lượng vừa phải và không ai cần kết quả trong vài mili giây.",
        ]),
        p("Code phù hợp hơn khi bất kỳ điều nào sau đây đúng:"),
        bullets([
            "Bước đó chuyển tiền, thay đổi tài khoản, điểm số hay đăng ký học, hoặc đụng tới dữ liệu cá nhân.",
            "Đó là một agent loop thật: một model chọn tool qua nhiều bước. Giới hạn số bước, ngân sách, kiểm tra quyền và cách coi output của tool là dữ liệu (bài 7 tới 12) là code bạn viết và kiểm thử; nếu công cụ che giấu vòng lặp, bạn không thể giới hạn nó.",
            "Logic có nhiều nhánh và quy tắc bạn muốn có unit test.",
            "Nó phải qua cùng mức review bảo mật và tiêu chuẩn trực như phần còn lại của API.",
        ]),
        p("Phần lớn trường hợp thực tế là hỗn hợp, và sự kết hợp thường là câu trả lời tốt nhất: **giữ trigger, định tuyến và thông báo trong công cụ workflow, và đặt hành động rủi ro sau một API hẹp viết bằng code.** API thực thi các quy tắc, nên chúng đứng vững bất kể ai sửa canvas hay bước LLM trả về gì. Đây cũng lại là câu hỏi của bài 1: luồng \"Refund triage\" là một workflow với một bước phân loại bằng LLM, không phải một agent, và không có gì trong nó cần một vòng lặp."),

        challenge("chal_quiz_aam_511"),

        h2("4. Ví dụ minh họa: một endpoint hẹp mà workflow gọi được"),
        p("Bản sửa giữ workflow và thay đổi những gì bước HTTP của nó được phép làm. Thay vì một admin token trên `/admin/refunds`, workflow có token riêng với một scope duy nhất, `refund-requests:create`, và gọi một endpoint **tạo một yêu cầu hoàn tiền chờ nhân viên duyệt**. Không có đồng nào được chuyển từ endpoint này, dù prompt nói gì."),
        code("typescript", `
// services/support/refundRequests.ts
export type Caller = { id: string; scopes: string[] };
export type Order = { id: string; userId: string; amountVnd: number; refundedVnd: number };
export type RefundRequest = {
  id: string; ticketId: string; orderId: string; amountVnd: number;
  reason: string; status: "pending_approval"; createdBy: string; createdAt: string;
};
export type Input = { ticketId: string; orderId: string; amountVnd: number; reason: string; idempotencyKey: string };
export type Deps = {
  getOrder(id: string): Order | undefined;
  findByKey(key: string): RefundRequest | undefined;
  save(key: string, r: RefundRequest): void;
  audit(entry: { caller: string; action: string; target: string; result: string; at: string }): void;
  now(): string;
  newId(): string;
};
type Result = { status: number; body: RefundRequest | { error: string } };

export function createRefundRequest(caller: Caller, input: Input, deps: Deps): Result {
  const deny = (status: number, error: string): Result => {
    deps.audit({ caller: caller.id, action: "refund_request.create", target: String(input.orderId), result: error, at: deps.now() });
    return { status, body: { error } };
  };
  if (!caller.scopes.includes("refund-requests:create")) return deny(403, "missing_scope");

  const previous = deps.findByKey(input.idempotencyKey);
  if (previous) return { status: 200, body: previous };            // a retried run, not a second request

  if (!/^ord_\\d+$/.test(input.orderId)) return deny(400, "invalid_order_id");
  const order = deps.getOrder(input.orderId);
  if (!order) return deny(404, "order_not_found");
  const refundable = order.amountVnd - order.refundedVnd;
  if (!Number.isInteger(input.amountVnd) || input.amountVnd <= 0 || input.amountVnd > refundable) {
    return deny(422, "amount_not_refundable");
  }

  const request: RefundRequest = {
    id: deps.newId(), ticketId: input.ticketId, orderId: order.id, amountVnd: input.amountVnd,
    reason: input.reason.slice(0, 500), status: "pending_approval", createdBy: caller.id, createdAt: deps.now(),
  };
  deps.save(input.idempotencyKey, request);
  deps.audit({ caller: caller.id, action: "refund_request.create", target: order.id, result: "created", at: deps.now() });
  return { status: 201, body: request };
}`, "refundRequests.ts"),
        p("Các quy tắc nằm ở nơi một bài kiểm thử chạm tới được. Các bài kiểm thử này dùng bản giả trong bộ nhớ và chạy trong vài mili giây:"),
        code("typescript", `
// services/support/refundRequests.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createRefundRequest, type Deps, type RefundRequest } from "./refundRequests.ts";

function fakes() {
  const saved = new Map<string, RefundRequest>();
  const audit: string[] = [];
  let n = 0;
  const deps: Deps = {
    getOrder: (id) => (id === "ord_8812" ? { id, userId: "u_1934", amountVnd: 349000, refundedVnd: 0 } : undefined),
    findByKey: (key) => saved.get(key),
    save: (key, r) => void saved.set(key, r),
    audit: (e) => void audit.push(e.result),
    now: () => "2026-10-26T09:00:00Z",
    newId: () => "rr_" + ++n,
  };
  return { deps, saved, audit };
}
const workflow = { id: "workflow:refund-triage", scopes: ["refund-requests:create"] };
const input = { ticketId: "48213", orderId: "ord_8812", amountVnd: 349000, reason: "charged twice", idempotencyKey: "ticket-48213" };

test("creates a pending request, never a refund", () => {
  const { deps } = fakes();
  const res = createRefundRequest(workflow, input, deps);
  assert.equal(res.status, 201);
  assert.equal((res.body as RefundRequest).status, "pending_approval");
});

test("a retried run with the same key does not create a second request", () => {
  const { deps, saved } = fakes();
  createRefundRequest(workflow, input, deps);
  assert.equal(createRefundRequest(workflow, input, deps).status, 200);
  assert.equal(saved.size, 1);
});

test("more than the order is worth is rejected and audited", () => {
  const { deps, audit } = fakes();
  assert.equal(createRefundRequest(workflow, { ...input, amountVnd: 5_000_000 }, deps).status, 422);
  assert.deepEqual(audit, ["amount_not_refundable"]);
});

test("a token without the scope is refused", () => {
  const { deps } = fakes();
  assert.equal(createRefundRequest({ id: "workflow:other", scopes: [] }, input, deps).status, 403);
});`, "refundRequests.test.ts"),
        p("Trên canvas, ba thứ thay đổi, và nhóm vận hành hỗ trợ tự thực hiện các thay đổi đó:"),
        bullets([
            "Bước HTTP gọi `POST https://api.codedev.test/support/refund-requests` bằng credential riêng của workflow và gửi ticket id làm idempotency key.",
            "Thiết lập lỗi của bước là \"dừng workflow\", và workflow có một nhánh lỗi gắn tag `refund-failed` cho ticket và cảnh báo người sở hữu. Một request thất bại không còn tới được bước trả lời.",
            "Câu trả lời nói đúng sự thật: \"Chúng tôi đã nhận yêu cầu hoàn tiền của bạn. Một nhân viên sẽ xác nhận trong vòng 2 ngày làm việc.\"",
        ]),
        p("Admin token bị thu hồi, và file export của workflow được commit vào `ops/workflows/refund-triage.json` sau mỗi thay đổi, nên lần sửa prompt tiếp theo hiện ra như một diff mà ai đó đọc được."),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Credential không làm được nhiều hơn việc của nó.** Gọi endpoint cũ bằng token mới của workflow; nó phải bị từ chối: `curl -i -X POST https://api.codedev.test/admin/refunds -H \"Authorization: Bearer $WORKFLOW_TOKEN\"` trả về `403`.",
            "**Một thao tác ghi thất bại làm lần chạy thất bại.** Trên staging, cho endpoint refund-requests trả về `503` và chạy workflow trên một ticket thử. Lần chạy phải hiển thị là thất bại, ticket phải vẫn mở với tag `refund-failed`, và không câu trả lời nào được gửi.",
            "**Hai phía khớp nhau.** Mỗi ngày, so số lần chạy thành công với số dòng audit `created` từ `caller = 'workflow:refund-triage'`. Một khoảng chênh nghĩa là có bước lại đang nuốt lỗi.",
            "**Thay đổi nhìn thấy được.** File export trong Git hiển thị prompt và thiết lập lỗi của mọi bước; một thay đổi ở bất kỳ cái nào là một diff trong review, không phải một bất ngờ vào thứ Hai.",
        ]),
        code("sql", `
-- refund requests created by the workflow, per day (compare with the tool's execution count)
SELECT date_trunc('day', at) AS day, result, count(*)
FROM audit_log
WHERE caller = 'workflow:refund-triage' AND action = 'refund_request.create'
GROUP BY 1, 2
ORDER BY 1, 2;`, "reconcile.sql"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Tiếp tục khi lỗi trên một bước ghi.** Cách nhận ra: đọc thiết lập lỗi của từng bước ghi trong file export; so số lần thành công của công cụ với log của chính API cho cùng caller.",
            "**Một credential quyền lớn dùng chung cho cả workspace.** Cách nhận ra: liệt kê các credential đã lưu và scope mỗi token có ở phía API. Một token workflow chạm được `/admin` là một phát hiện kể cả khi chưa workflow nào dùng nó.",
            "**Sửa workflow production như môi trường duy nhất.** Cách nhận ra: lịch sử cho thấy các lần lưu vào workflow đang chạy trong giờ làm việc và không có bản sao thử, không có export trong Git, không có review.",
            "**Một bước \"AI agent\" bị coi như một bước đơn giản.** Nó vẫn là một agent: nó cần giới hạn số bước, tool hẹp, chính sách quyền và cách xử lý output tool không đáng tin. Cách nhận ra: hỏi giới hạn số bước và quyền tool của nó được cấu hình ở đâu. Nếu không ai biết, chúng không có ở đó.",
            "**Viết lại mọi workflow bằng code theo phản xạ.** Một luồng thông báo chỉ đọc mà người sở hữu thay đổi hằng tuần không được gì từ một hàng đợi pull request. Cách nhận ra: bản viết lại không có người sở hữu có tên bên kỹ thuật, và những người sở hữu cũ giờ phải tạo ticket chỉ để đổi một tin nhắn.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Lựa chọn giữa công cụ workflow và code là về quản lý phiên bản và review, kiểm thử, secret, xử lý lỗi, lock-in và quyền sở hữu; hãy kiểm tra những gì công cụ và gói của bạn thực sự cung cấp thay vì giả định.",
            "Công cụ workflow phù hợp với phần keo nối cố định, rủi ro thấp, do chính những người vận hành quy trình sở hữu; code phù hợp với các bước ghi tiền hoặc dữ liệu người dùng và các agent loop thật cần giới hạn, quyền hạn và kiểm thử.",
            "Câu trả lời tốt nhất thường là cả hai: workflow giữ trigger và tin nhắn, còn hành động rủi ro nằm sau một API hẹp, có scope, idempotent viết bằng code, thực thi các quy tắc dù ai sửa canvas.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu n8n - docs.n8n.io; trung tâm trợ giúp Make - help.make.com (kiểm tra tính năng của gói và phiên bản bạn dùng)",
            "OWASP Top 10 for LLM Applications 2025: LLM06 Excessive Agency - owasp.org/www-project-top-10-for-large-language-model-applications",
            "Anthropic, \"Building effective agents\" (workflow so với agent) - anthropic.com/engineering/building-effective-agents",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy một workflow nhóm bạn đang chạy trong một công cụ workflow và ghi ra, cho từng bước: nó ghi gì, nó giữ credential nào và scope của credential đó, điều gì xảy ra khi lỗi, ai sở hữu nó, và lần thay đổi gần nhất của nó được review ở đâu. Đánh dấu mọi bước ghi tiền hoặc dữ liệu người dùng và phác thảo API hẹp mà bước đó nên gọi thay thế."),
    ],
});
