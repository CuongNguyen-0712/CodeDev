// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Điều phối saga và bù trừ",
    description:
        "Luồng checkout của Rice Rocket trải qua các service thanh toán, tài xế, nhà hàng và thông báo, và không transaction database nào bao trùm chúng. Bạn sẽ học cách một saga có điều phối giữ chúng nhất quán: các bước có bù trừ, hoàn tác bước mới nhất trước, coi timeout là có-thể-đã-xong, thử lại các lần hoàn tác, và điểm pivot mà sau đó saga chỉ tiến về phía trước. Rồi viết orchestrator.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Checkout ủy quyền thẻ, giữ chỗ một tài xế, yêu cầu nhà hàng xác nhận, capture khoản thanh toán và thông báo cho khách, mỗi việc ở một service riêng. Các ticket hỗ trợ cho thấy thẻ bị giữ tiền nhiều ngày sau khi đơn bị từ chối, và đơn hàng bị hủy trong khi món ăn đã đang được nấu.",
    },

    content: [
        h2("Bối cảnh"),
        p("Ba ticket trong một tuần, kèm các dòng log của orchestrator:"),
        code("text", `
#4411  restaurant rejected, card still authorized 6 days later
       authorize-payment ok | reserve-courier ok | confirm-restaurant rejected | release-courier ok
#4433  payment provider timeout, customer charged for an order that never existed
       authorize-payment TIMEOUT -> saga aborted, nothing to undo
#4470  capture failed once after the kitchen accepted, order cancelled while cooking
       confirm-restaurant ok | capture-payment 503 | void-payment ok | cancel-restaurant ok`, "orchestrator log"),
        bullets([
            "#4411: code cũ chỉ hoàn tác bước vừa chạy; lần ủy quyền trước đó chưa hề bị void.",
            "#4433: một timeout bị coi là \"chưa xảy ra\", nhưng nhà cung cấp đã ủy quyền; chỉ có câu trả lời của nó bị mất.",
            "#4470: một 503 tạm thời sau khi nhà hàng xác nhận đã kích hoạt rollback toàn bộ một đơn hàng không thể hoàn tác được nữa.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Saga là một chuỗi transaction cục bộ, mỗi transaction có một bước bù trừ.** Không có rollback xuyên service: khi bước N thất bại, orchestrator chạy bù trừ của các bước đã có hiệu lực, bước mới nhất trước (nhả tài xế trước khi void khoản thanh toán), để mỗi service thấy điều ngược lại với những gì nó đã làm.",
            "**Timeout là \"có thể\".** Không có câu trả lời không có nghĩa là không có tác động. Hãy coi một bước bị timeout là có thể đã xong và bù trừ cả nó; vì thế bù trừ phải idempotent (void một lần ủy quyền không tồn tại là no-op), và mọi lời gọi đều mang idempotency key (bài 4).",
            "**Bù trừ rốt cuộc phải thành công.** Hãy thử lại chúng với backoff; sau một số lần thử có giới hạn, đánh dấu saga là bị kẹt và cảnh báo, vì một người phải hoàn tất nó từ log của saga.",
            "**Pivot.** Có bước trên thực tế không thể hoàn tác (bếp đã bắt đầu nấu). Các bước tới pivot là bù trừ được; các bước sau đó được thử lại tiến về phía trước cho tới khi thành công, không bao giờ bị bù trừ.",
            "**Lưu trạng thái saga.** Orchestrator lưu trạng thái của từng bước (trong bảng riêng của nó, hoặc trong một workflow engine như Temporal hay Camunda) để một pod khởi động lại tiếp tục thay vì bắt đầu lại từ đầu. Orchestration (một bộ điều phối) dễ suy luận hơn choreography (các service phản ứng với event của nhau) khi một luồng có nhiều hơn vài bước.",
        ]),

        flow("saga", {
            alt: "Orchestrator trong order-service ủy quyền thanh toán và giữ một tài xế, rồi nhà hàng từ chối ở bước pivot. Nó nhả tài xế trước và hoàn tác lần ủy quyền thanh toán sau.",
            caption: "Sau một lỗi tại hoặc trước pivot, các bước bù trừ chạy theo thứ tự mới nhất trước.",
            text: {
                "title": "Saga đi tiến, rồi hoàn tác",
                "steps.0.caption": "Saga checkout: orchestrator trong order-service lần lượt gọi payments, couriers và restaurant. Không transaction nào bao trùm chúng.",
                "steps.1.caption": "authorize-payment thành công.",
                "steps.1.effect": "đã ủy quyền",
                "steps.2.caption": "reserve-courier thành công.",
                "steps.2.effect": "đã giữ tài xế",
                "steps.3.caption": "confirm-restaurant là pivot, và nhà hàng từ chối. Các bước trước nó bù trừ được, nên orchestrator bắt đầu hoàn tác chúng.",
                "steps.3.effect": "bị từ chối",
                "steps.4.caption": "Mới nhất trước: nó nhả tài xế.",
                "steps.4.effect": "đã nhả tài xế",
                "steps.5.caption": "Rồi nó hoàn tác lần ủy quyền thanh toán (void). Log cho thấy tài xế được nhả trước, thanh toán được void sau.",
                "steps.5.effect": "đã hoàn tác ủy quyền",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Định nghĩa checkout trong order-service, có đánh dấu pivot:"),
        code("java", `
SagaDefinition checkout = SagaDefinition.builder("checkout")
    .step("authorize-payment",  payments::authorize,      payments::voidAuthorization)
    .step("reserve-courier",    couriers::reserve,        couriers::release)
    .pivot("confirm-restaurant", restaurants::confirm)                     // food is being cooked
    .retriable("capture-payment", payments::capture)
    .retriable("notify-customer", notifications::orderConfirmed)
    .compensationRetries(5, Duration.ofSeconds(2))
    .build();`, "CheckoutSaga.java"),
        p("Trạng thái của mỗi bước được ghi vào `saga_step` trước và sau lời gọi từ xa, trong cùng transaction với trạng thái của chính saga, để một lần khởi động lại biết những lời gọi nào có thể đã xảy ra:"),
        code("sql", `
CREATE TABLE saga_step (
  saga_id     uuid        NOT NULL,
  step        text        NOT NULL,
  state       text        NOT NULL,   -- started | done | maybe_done | compensated | failed
  attempts    int         NOT NULL DEFAULT 0,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (saga_id, step)
);`, "V12__saga_step.sql"),
        callout("info", "Sao không dùng distributed transaction",
            "Two-phase commit cần mọi service và broker cùng tham gia và giữ lock trong lúc chờ; nhà cung cấp thanh toán và máy tính bảng ở nhà hàng sẽ không làm vậy. Saga chấp nhận một khoảng ngắn hệ thống không nhất quán và khép nó lại bằng bù trừ."),

        h2("Kiểm chứng"),
        code("bash", `
# replay the #4411 path against staging stubs: restaurant rejects
curl -s -X POST localhost:8080/test/checkout -d '{"restaurant":"reject"}' | jq -r '.log[]'
# authorize-payment ok
# reserve-courier ok
# confirm-restaurant rejected
# undo reserve-courier ok
# undo authorize-payment ok
# sagas that need a human
psql -c "SELECT saga_id, step, attempts FROM saga_step WHERE state = 'failed'"`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Bù trừ theo thứ tự thực thi.** Void khoản thanh toán trước khi nhả tài xế để lại một khoảng thời gian tài xế chạy tới nhà hàng vì một đơn hàng không ai trả tiền. Hãy hoàn tác bước mới nhất trước; kiểm tra thứ tự trong log của saga.",
            "**Bù trừ không idempotent.** Một `refund` được thử lại mà hoàn tiền hai lần biến việc khôi phục thành thua lỗ. Hãy gửi saga id làm idempotency key trong mọi lời gọi và lần hoàn tác; phát hiện lỗi này bằng cách phát lại một bước bù trừ hai lần ở staging.",
            "**Không có pivot.** Thiếu nó, bất kỳ lỗi muộn nào cũng rollback những việc không thể hoàn tác. Hãy chỉ rõ pivot trong định nghĩa và kiểm thử một lỗi ngay sau nó.",
        ]),

        p("Giờ hãy viết orchestrator. Trình soạn thảo chứa `Main.java` bị thiếu các khối then chốt, mỗi chỗ đánh dấu bằng một dòng `// [ ]`: nhấp vào một mảnh để điền vào một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố ý lặp lại sai lầm trong các ticket. Chạy code sẽ phát lại các câu trả lời của service theo kịch bản, in mọi lời gọi theo thứ tự và liệt kê những gì vẫn còn hiệu lực ở cuối."),
        challenge("chal_coding_jrm_162"),
    ],
});
