// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Saga: bù trừ cho một bước thất bại",
    description:
        "Một người học trả 349.000 VND cho một khóa học premium, bước đăng ký học thất bại, và tiền vẫn bị capture mà không có quyền truy cập, cũng không được hoàn tiền. Bạn sẽ học khi nào một transaction cục bộ vẫn là câu trả lời đúng, saga là gì (một chuỗi transaction cục bộ, mỗi transaction có một bước bù trừ), vì sao các bước bù trừ chạy theo thứ tự ngược lại và phải idempotent, vì sao email biên nhận đi sau cùng và không bao giờ được bù trừ, cách một orchestrator lưu trạng thái của nó để một lần crash được tiếp tục thay vì bắt đầu lại từ đầu, và cách kiểm thử mọi điểm crash.",

    scenario: {
        role: "Lập trình viên backend trong team commerce, nền tảng học CodeDev",
        problem:
            "Ticket hỗ trợ #8812, thứ Hai 09:40: \"Tôi đã trả 349.000 VND cho Nhất quán dữ liệu & pattern hướng sự kiện hôm thứ Bảy. Ngân hàng của tôi hiện khoản trừ tiền, còn khóa học vẫn ghi Mua.\" Bảng payments có một thanh toán thẻ đã được capture cho đơn hàng đó. Bảng enrollments không có gì. Log của service checkout cho thấy lần trừ tiền thẻ thành công, sau đó POST /enrollments bị timeout sau 5 giây, và handler ghi log lỗi rồi trả về 502. Không ai hoàn tiền vào thẻ. Một truy vấn trên 30 ngày qua tìm ra 37 thanh toán đã capture mà không có lượt đăng ký học nào đang hoạt động; bộ phận hỗ trợ đã hoàn tiền bằng tay cho 12 trong số đó.",
    },

    content: [
        h2("1. Sự cố: bốn bước và chỉ bước đầu tiên được giữ lại"),
        p("Mua một khóa học premium trên CodeDev gồm bốn việc, do các phần khác nhau của hệ thống sở hữu: lấy tiền (điểm từ ví, hoặc trừ tiền thẻ qua nhà cung cấp thanh toán), tạo lượt đăng ký học, cấp quyền (entitlement) mở khóa các bài học, và gửi email biên nhận. Handler checkout đã được triển khai làm chúng lần lượt:"),
        code("typescript", `
// checkout.service.ts - the version that shipped
async buyCourse(userId: string, courseId: string, method: "points" | "card") {
    const price = await this.catalog.price(courseId, method);
    const payment = await this.payments.charge(userId, price, method);   // card provider or wallet
    try {
        await this.enrollments.create(userId, courseId);                  // HTTP to the enrollment service
        await this.entitlements.grant(userId, courseId);
        await this.mailer.sendReceipt(userId, payment);
    } catch (err) {
        this.logger.error({ err, paymentId: payment.id }, "checkout failed");
        throw new BadGatewayException();                                  // ...and the money stays taken
    }
}`, "checkout.service.ts"),
        p("Riêng từng dòng thì đều hợp lý. Gộp lại, chúng giả định rằng bốn lời gọi hoặc cùng thành công hoặc cùng thất bại. Thực tế không phải vậy: mỗi lời gọi commit trong hệ thống riêng của nó, vào thời điểm riêng của nó. Khi lời gọi thứ hai thất bại, lời gọi đầu tiên đã commit ở nhà cung cấp thanh toán, và không có gì trong code biết cách lấy nó lại."),

        h2("2. Đọc bằng chứng"),
        p("Hãy bắt đầu từ dữ liệu, không phải từ log. Một thanh toán đã capture cho một khóa học premium phải có một lượt đăng ký học đang hoạt động. Một truy vấn liệt kê mọi giao dịch mua đã vi phạm quy tắc đó:"),
        code("sql", `
SELECT p.id, p.user_id, p.course_id, p.method, p.amount, p.created_at
FROM payments p
LEFT JOIN enrollments e
       ON e.user_id = p.user_id AND e.course_id = p.course_id AND e.status = 'active'
WHERE p.status = 'captured'
  AND p.created_at > now() - interval '30 days'
  AND e.id IS NULL
ORDER BY p.created_at;

  id    | user_id | course_id               | method | amount | created_at
--------+---------+-------------------------+--------+--------+---------------------
 pay_91 | u_208   | data-consistency-events | card   | 349000 | 2026-10-24 21:13:08
 pay_97 | u_311   | redis-patterns          | points |   1000 | 2026-10-25 08:02:51
 ...
(37 rows)`, "psql"),
        code("text", `
21:13:08.402 checkout  payment captured pay_91 card 349000 VND
21:13:08.407 checkout  POST https://api.codedev.test/internal/enrollments user=u_208 course=data-consistency-events
21:13:13.409 checkout  ERROR checkout failed: TimeoutError after 5000 ms paymentId=pay_91
21:13:13.411 checkout  502 POST /checkout`, "checkout service log"),
        p("Hai điều nổi bật. Lỗi là một timeout, nên service đăng ký học thậm chí có thể đã tạo lượt đăng ký học sau đó (ở đây thì không: nó đang khởi động lại). Và handler không có bản ghi nào về việc nó đang ở đâu: sau lỗi, dấu vết duy nhất của một giao dịch mua dở dang là một dòng log. Nếu tiến trình crash giữa lần trừ tiền và bước đăng ký học, thì ngay cả dòng đó cũng không có."),

        h2("3. Vì sao không dùng một transaction, và khi nào vẫn nên dùng"),
        p("Mong muốn hiển nhiên là đặt cả bốn bước vào một transaction. Hãy xem chúng commit ở đâu:"),
        bullets([
            "**Lần trừ tiền thẻ** commit ở nhà cung cấp thanh toán. API của họ không có pha \"prepare\" mà bạn có thể giữ mở bên trong transaction PostgreSQL của mình, và kể cả có thì nó cũng sẽ không chờ bạn.",
            "**Email** đã đi mất ngay khi nhà cung cấp mail nhận nó. Không gì có thể thu hồi nó.",
            "**Lượt đăng ký học và entitlement** nằm trong các service sở hữu database riêng. Một commit phân tán (two-phase commit, XA) cần mọi bên tham gia hỗ trợ nó và giữ lock trong lúc một coordinator quyết định, nên một bên chậm sẽ chặn các bên khác. Broker và hầu hết API HTTP hoàn toàn không tham gia vào nó.",
        ]),
        callout("info", "Khi nào bạn không cần saga",
            "Nếu các bước nằm trong một database, hãy dùng một transaction. Trong modular monolith của CodeDev, ví điểm, lượt đăng ký học và entitlement là ba bảng trong một database PostgreSQL: một giao dịch mua bằng điểm là BEGIN; trừ ví; insert lượt đăng ký học; insert entitlement; insert biên nhận vào outbox (bài 1.3); COMMIT. Tất cả hoặc không gì cả, có cả isolation, không cần viết bước bù trừ nào. Saga là thứ bạn xây khi một bước commit ở nơi transaction của bạn không với tới - ở đây là nhà cung cấp thẻ và các service có database riêng. Đừng tách một database thành nhiều service chỉ để rồi phải cần tới saga."),
        p("Một **saga** thay một transaction lớn bằng một chuỗi transaction cục bộ, `T1, T2, ... Tn`, trong đó mỗi `Ti` có thể hoàn tác được có một **bước bù trừ** `Ci`. Nếu `Tk` thất bại, saga chạy `C(k-1), ..., C1`: các bước bù trừ của những bước đã hoàn thành, mới nhất trước. Ý tưởng này có từ bài báo \"Sagas\" năm 1987 của Garcia-Molina và Salem; microservices.io mô tả dạng hiện đại của nó."),
        h3("Bù trừ không phải là rollback"),
        p("Một rollback làm một thay đổi biến mất như thể nó chưa từng xảy ra. Một bước bù trừ là một hành động nghiệp vụ mới, nhìn thấy được, triệt tiêu tác dụng của một hành động trước đó: lần trừ tiền vẫn nằm trong lịch sử của nhà cung cấp và một lần hoàn tiền được thêm bên cạnh; hàng lượt đăng ký học không bị xóa, trạng thái của nó thành `cancelled`. Các service khác có thể đã thấy trạng thái trung gian - người học có thể đã mở bài đầu tiên - nên bước bù trừ phải có nghĩa như một event độc lập."),
        h3("Ba loại bước"),
        bullets([
            "**Compensatable** (bù trừ được): có thể hoàn tác bằng một hành động sau đó. `pay` (hoàn tiền), `enroll` (hủy lượt đăng ký học), `grant` (thu hồi entitlement).",
            "**Pivot**: điểm không thể quay lại. Sau nó, saga sẽ đi tiếp tới cùng. Ở đây pivot là `grant`: một khi quyền truy cập đã được cấp, giao dịch mua có hiệu lực.",
            "**Retriable** (thử lại được): đứng sau pivot và được kỳ vọng sẽ thành công nếu bạn tiếp tục thử. Nó không bao giờ được bù trừ. Email `receipt` là một bước như vậy.",
        ]),
        p("Đó là lý do biên nhận là bước cuối cùng. Một email không thể bù trừ - bạn có thể gửi email thứ hai nói \"hãy bỏ qua email đầu\", còn tệ hơn - nên nó phải đi sau mọi bước còn có thể thất bại và kích hoạt bù trừ. Và khi chính biên nhận thất bại, câu trả lời đúng là thử lại sau, không phải hoàn tiền một giao dịch mua mà người học đã có: khóa học vẫn dùng được, chỉ có email đến muộn."),
        h3("Vì sao theo thứ tự ngược lại"),
        p("Bù trừ từ mới nhất về cũ nhất nghĩa là mọi trạng thái mà database đi qua đều là trạng thái mà luồng xuôi cũng có thể tạo ra: \"đã trả tiền, đã đăng ký học\", rồi \"đã trả tiền, chưa đăng ký học\", rồi \"không có gì\". Bù trừ theo thứ tự khác tạo ra những trạng thái mà luồng xuôi không bao giờ tạo ra - ví dụ một lượt đăng ký học đang hoạt động trong khi thanh toán của nó đã được hoàn tiền - và một saga **không có isolation**: các service khác đọc những trạng thái đó trong lúc bước bù trừ chạy. Service tiến độ, bảng xếp hạng và service chứng chỉ không biết một giao dịch mua đang bị hoàn tác."),
        flow("saga", {
            "alt": "Một service checkout chạy saga mua khóa học trên ba service. Payments thu tiền và Enrollments đăng ký, rồi Entitlements từ chối. Checkout bù trừ từ mới nhất: đăng ký bị hủy, sau đó khoản thanh toán được hoàn tiền.",
            "caption": "Ví dụ: một saga kết thúc ở một trạng thái cuối, ở đây là aborted, với mỗi bước đã xong được hoàn tác theo thứ tự ngược.",
            "text": {
                "title": "Saga mua khóa học, đi tới rồi quay lui",
                "steps.0.caption": "Saga checkout chạy pay, enroll, grant theo thứ tự và lưu vị trí hiện tại trong saga_instances.",
                "steps.1.caption": "Bước 1, pay: khoản thanh toán được thu.",
                "steps.1.effect": "đã thu tiền",
                "steps.2.caption": "Bước 2, enroll: đăng ký được tạo.",
                "steps.2.effect": "đã đăng ký",
                "steps.3.caption": "Ví dụ, bước 3, grant: service entitlement từ chối. Saga được lưu là compensating trước lần hoàn tác đầu tiên.",
                "steps.3.effect": "bị từ chối",
                "steps.4.caption": "Bù trừ chạy từ mới nhất: đăng ký chuyển sang cancelled.",
                "steps.4.effect": "đã hủy",
                "steps.5.caption": "Sau đó khoản thanh toán được hoàn tiền. Saga kết thúc ở aborted, và khoản hoàn tiền nằm cạnh khoản thu trong lịch sử.",
                "steps.5.effect": "đã hoàn tiền"
            }
        }),
        p("Thứ tự ngược lại thu hẹp cửa sổ đó; nó không đóng được cửa sổ. Khi một trạng thái trung gian không được phép bị hành động dựa vào, hãy làm cho nó hiện rõ là trạng thái trung gian: tạo lượt đăng ký học ở trạng thái `pending` và chỉ chuyển nó sang `active` khi saga hoàn tất. Những bên đọc chỉ tin các hàng `active` sẽ bỏ qua nó. Đây được gọi là **semantic lock**, và là biện pháp đối phó thông dụng cho chữ I còn thiếu trong một saga."),

        h2("4. Orchestration: một nơi biết giao dịch mua đang ở đâu"),
        p("Có hai cách điều khiển một saga. Với **choreography**, mỗi service phản ứng với event của service trước (`PaymentCaptured` khiến service đăng ký học tạo lượt đăng ký học, `EnrollmentCreated` khiến service entitlement cấp quyền...). Nó ổn với hai bước, và nhanh chóng trở nên khó theo dõi: luồng nằm rải trong bốn codebase và câu hỏi \"đơn hàng s_7f2 đang ở đâu?\" không có một câu trả lời duy nhất. Với **orchestration**, một thành phần - orchestrator - gọi từng bước, quyết định làm gì khi thất bại và lưu tiến độ. Với một giao dịch mua có dính tới tiền, CodeDev dùng một orchestrator."),
        p("Tính chất quan trọng nhất của orchestrator là trạng thái của nó nằm trong database, không nằm trong bộ nhớ. Một tiến trình có thể chết giữa bất kỳ hai dòng nào. Bản ghi saga cho biết cái gì đã xong, cái gì đã được hoàn tác, và cần làm gì tiếp theo:"),
        code("sql", `
CREATE TABLE saga_instances (
    saga_id     text PRIMARY KEY,           -- one per purchase attempt, also the idempotency key
    kind        text NOT NULL,              -- 'buy_premium_course'
    payload     jsonb NOT NULL,             -- user, course, method, price
    status      text NOT NULL,              -- running | compensating | completed | receipt_pending | aborted | stuck
    done        text[] NOT NULL DEFAULT '{}',
    undone      text[] NOT NULL DEFAULT '{}',
    error       text,
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX saga_instances_open ON saga_instances (status, updated_at)
    WHERE status IN ('running', 'compensating', 'receipt_pending', 'stuck');`, "migration"),
        p("Orchestrator là một vòng lặp nhỏ trên bản ghi đó. Một worker nhặt các saga đang mở (theo `status`, `updated_at` cũ nhất trước), nên sau một lần deploy hay một lần crash, cùng đoạn code đó chỉ đơn giản là tiếp tục chúng:"),
        code("typescript", `
const STEPS = ["pay", "enroll", "grant"] as const;
const UNDO = { pay: "refund", enroll: "cancelEnrollment", grant: "revokeEntitlement" } as const;

async run(sagaId: string): Promise<void> {
    const saga = await this.repo.load(sagaId);
    if (saga.status === "running") {
        for (const step of STEPS) {
            if (saga.done.includes(step)) continue;          // finished before a crash
            const failure = await this.attempt(step, saga);   // retries transient errors, stops on a refusal
            if (failure) {
                saga.status = "compensating";                 // saved BEFORE the first compensation
                saga.error = \`\${step}: \${failure}\`;
                await this.repo.save(saga);
                break;
            }
            saga.done.push(step);
            await this.repo.save(saga);
        }
        if (saga.status === "running") await this.sendReceipt(saga);   // past the pivot: never compensated
    } else if (saga.status === "receipt_pending") {
        await this.sendReceipt(saga);
    }
    if (saga.status === "compensating" || saga.status === "stuck") await this.compensate(saga);
}`, "purchase-saga.orchestrator.ts"),
        p("`compensate` đi ngược `done` (mới nhất trước), bỏ qua mọi bước bù trừ đã có trong `undone`, lưu sau mỗi bước, và kết thúc bằng `aborted`. Nếu một bước bù trừ vẫn thất bại sau các lần thử lại, nó lưu `stuck` và dừng; lần chạy tiếp theo bắt đầu lại từ cùng bản ghi đó."),
        p("Hãy theo dõi một lần crash qua đoạn code này. Tiến trình chết sau khi `cancelEnrollment` đã commit nhưng trước khi `undone` được lưu. Lần chạy tiếp theo nạp `status = compensating`, `done = [pay, enroll]`, `undone = []`, và chạy `cancelEnrollment` lần nữa. Điều đó chỉ đúng nếu chạy nó hai lần cũng giống như chạy một lần."),

        h2("5. Mọi bước và mọi bước bù trừ đều phải idempotent"),
        p("Giữa \"hành động đã commit\" và \"orchestrator đã lưu rằng nó đã làm\" luôn có một khoảng hở, và một lần crash hay timeout trong khoảng hở đó nghĩa là hành động chạy lại. Vì vậy mỗi hành động kiểm tra trạng thái hiện tại trước khi thay đổi bất cứ điều gì, và phép kiểm tra cùng thay đổi nằm trong một transaction cục bộ. Với việc hoàn tiền bằng điểm, đó là một lệnh `UPDATE` có điều kiện:"),
        code("sql", `
BEGIN;
-- only a payment that is still captured can be refunded: a second run updates 0 rows
WITH refunded AS (
    UPDATE payments SET status = 'refunded', refunded_at = now()
    WHERE saga_id = $1 AND status = 'captured'
    RETURNING user_id, amount, method
)
UPDATE wallets w SET balance = w.balance + r.amount
FROM refunded r
WHERE w.user_id = r.user_id AND r.method = 'points';
COMMIT;`, "refund (points)"),
        bullets([
            "**pay** không làm gì khi đã tồn tại một thanh toán cho `saga_id` này. Với thẻ, hãy gửi `saga_id` làm idempotency key của lời gọi trừ tiền tới nhà cung cấp, để nhà cung cấp trả về lần trừ tiền đầu tiên thay vì tạo lần thứ hai (hãy kiểm tra nhà cung cấp của bạn có hỗ trợ idempotency key không).",
            "**enroll** không làm gì khi lượt đăng ký học của saga này đã hoạt động, và từ chối (\"đã đăng ký học\") khi một giao dịch mua khác đang sở hữu một lượt đăng ký học.",
            "**cancelEnrollment** và **revokeEntitlement** chỉ chạm vào hàng mà saga này đã tạo (`saga_id = $1`). Hoàn tác một hàng mà giao dịch mua khác sở hữu là một sự cố thứ hai.",
            "**receipt** ghi lại email đã gửi theo `saga_id` (hoặc đi qua outbox của bài 1.3 với event id suy ra từ `saga_id`, để inbox của consumer mail ở bài 2.2 loại bỏ lần lặp lại) để một lần thử lại sau crash không gửi email thứ hai.",
            "Một bước bù trừ không có gì để hoàn tác là thành công, không phải lỗi. Nó không được throw \"payment not found\": bước mà nó hoàn tác có thể chưa bao giờ commit.",
        ]),
        callout("warning", "Timeout nghĩa là \"tôi không biết\"",
            "Khi một bước bị timeout, nó vẫn có thể đã commit. Hãy thử lại nó cho tới khi có câu trả lời chắc chắn (bước đó idempotent, nên việc này an toàn), hoặc coi nó là thất bại và bù trừ cả nó - điều này an toàn chỉ vì một bước bù trừ không có gì để hoàn tác thì không làm gì. Điều bạn không được làm là giả định \"lỗi = không có gì xảy ra\" rồi đi tiếp."),
        p("Các lần thử lại cũng có giới hạn. Một bước bù trừ vẫn thất bại sau nhiều lần thử - nhà cung cấp thanh toán ngừng hoạt động một giờ - không được chặn worker mãi mãi, và cũng không được bị bỏ qua: bỏ qua một lần hoàn tiền nghĩa là giữ tiền của ai đó. Hãy đánh dấu saga là `stuck`, cảnh báo về nó, và để lần chạy tiếp theo (hoặc một người vận hành) tiếp tục từ cùng bản ghi đó."),

        challenge("chal_quiz_dce_411"),

        h2("6. Tự xây: saga mua hàng với các lần crash"),
        p("Bài tập cho bạn một database in-memory có transaction (`FakeDb.tx` chỉ commit một bản sao khi hàm của bạn trả về), một context có `perform(action, order)` phát lại các lỗi theo kịch bản (lỗi tạm thời, từ chối nghiệp vụ) và các lần crash theo kịch bản ngay sau khi một hành động commit, cùng một runner khởi động lại saga từ database sau mỗi lần crash. Bạn lắp ráp bảy hành động và `runSaga`:"),
        code("typescript", `
const ACTIONS: Record<ActionName, (t: Tables, order: Order) => void> = {
    pay(t, o) { /* idempotent: a second run after a crash must not charge again */ },
    // enroll, grant, receipt, refund, cancelEnrollment, revokeEntitlement
};

function runSaga(ctx: Ctx, order: Order): void {
    // load or create the record, then by status: run forward, compensate, or retry the receipt
}`, "main.ts"),
        p("Các bài kiểm thử làm tiến trình crash sau `pay`, sau `grant`, sau biên nhận và ở giữa các bước bù trừ, khiến service entitlement từ chối, khiến biên nhận thất bại ba lần, và phát lại cùng một đơn hàng hai lần. Log và các bảng cuối cùng phải cho thấy mỗi lần trừ tiền, hoàn tiền và email đúng một lần."),
        challenge("chal_coding_dce_412"),

        h2("7. Cách kiểm chứng một saga"),
        bullets([
            "**Một ma trận crash, không phải một bài kiểm thử suôn sẻ.** Với một saga có n hành động, chạy một bài kiểm thử cho mỗi trường hợp \"crash ngay sau khi hành động k commit\" và một bài cho mỗi trường hợp \"hành động k thất bại\". Assert trạng thái cuối cùng và số lượng side effect (lần trừ tiền, hoàn tiền, email), không chỉ trạng thái kết thúc. Runner của bài tập là một phiên bản nhỏ của điều này.",
            "**Truy vấn bất biến trên production.** Truy vấn ở mục 2, chạy theo lịch: một thanh toán đã capture mà không có lượt đăng ký học đang hoạt động, cũ hơn thời gian chạy bình thường của saga, là một lỗi. Một entitlement đang hoạt động mà thanh toán của nó đã được hoàn tiền cũng vậy. Bài 4.2 biến những truy vấn như vậy thành một job đối soát.",
            "**Các saga đang mở theo trạng thái và tuổi.** `SELECT status, count(*), min(updated_at) FROM saga_instances WHERE status <> 'completed' AND status <> 'aborted' GROUP BY status;` Một saga `stuck` là một cảnh báo; một saga `running` cũ hơn vài phút nghĩa là worker không tiếp tục chúng.",
            "**Góc nhìn của nhà cung cấp.** Với thanh toán thẻ, so sánh các lần hoàn tiền trong dashboard hoặc báo cáo của nhà cung cấp với `payments.status = 'refunded'`. Một lần hoàn tiền bạn đã ghi lại mà nhà cung cấp chưa bao giờ nhận được chính là bài toán dual-write của bài 1.1, ở một tầng cao hơn.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**try/catch bao quanh các bước còn lại, không lưu gì cả.** Chính là sự cố. Cách nhận ra: một handler gọi nhiều service liên tiếp và không có bảng nào ghi lại tiến độ. Hãy hỏi \"chuyện gì xảy ra nếu tiến trình chết sau dòng 2?\"",
            "**Bù trừ theo thứ tự các bước đã chạy.** Nó đạt tới cùng trạng thái cuối, nhưng đi qua những trạng thái mà luồng xuôi không bao giờ tạo ra. Cách nhận ra: danh sách bù trừ được viết tay theo thứ tự xuôi, hoặc được duyệt mà không có `reverse()`.",
            "**Bước bù trừ không idempotent.** `balance = balance + amount` không có phép kiểm tra trạng thái. Cách nhận ra: chạy bước bù trừ hai lần trong một bài kiểm thử; lần chạy thứ hai không được thay đổi gì.",
            "**Bù trừ một bước không thể bù trừ.** Hoàn tiền một giao dịch mua vì email biên nhận thất bại, hoặc đặt email trước thanh toán. Cách nhận ra: liệt kê bước nào bù trừ được, bước nào là pivot và bước nào thử lại được; mọi thứ không đảo ngược được phải nằm sau pivot.",
            "**Tiếp tục từ bộ nhớ.** Orchestrator giữ `done` trong một biến và bắt đầu lại từ đầu sau khi khởi động lại, rồi trừ tiền lần nữa. Cách nhận ra: kill worker trong một bài kiểm thử giữa hai bước rồi xem các lần trừ tiền ở nhà cung cấp.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Dùng một transaction cục bộ khi các bước dùng chung một database. Dùng saga khi một bước commit ở nơi transaction của bạn không với tới: khi đó mỗi bước bù trừ được có một bước bù trừ, và một lần thất bại sẽ chạy các bước bù trừ của những bước đã hoàn thành theo thứ tự ngược lại.",
            "Sắp xếp các bước theo thứ tự bù trừ được, rồi pivot, rồi thử lại được. Các side effect không đảo ngược được như email biên nhận đi sau pivot, được thử lại và không bao giờ được bù trừ.",
            "Lưu trạng thái saga sau mỗi hành động và làm mọi hành động idempotent, vì một lần crash hay timeout giữa \"đã commit\" và \"đã lưu\" khiến lần chạy tiếp theo lặp lại nó. Một bước bù trừ liên tục thất bại sẽ đánh dấu saga là stuck; nó không bao giờ bị bỏ qua.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Hector Garcia-Molina, Kenneth Salem, \"Sagas\", SIGMOD 1987 - định nghĩa gốc của saga và các transaction bù trừ của nó.",
            "Chris Richardson, Pattern: Saga - https://microservices.io/patterns/data/saga.html (orchestration so với choreography, transaction compensatable / pivot / retriable, các biện pháp đối phó như semantic lock).",
            "Tài liệu của nhà cung cấp thanh toán bạn dùng về idempotency key cho trừ tiền và hoàn tiền (hãy kiểm tra đúng header và key được giữ trong bao lâu).",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Vẽ saga mua hàng thành một bảng: mỗi bước một hàng với bước bù trừ của nó, loại của nó (bù trừ được, pivot, thử lại được) và những gì một bên đọc thấy trong database giữa bước đó và bước tiếp theo. Sau đó thêm bước thứ năm, \"thưởng 50 điểm\", và quyết định nó nằm ở đâu và có cần bước bù trừ không."),
    ],
});
