// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Sửa lỗi: email chứng chỉ bị gửi hai lần",
    description:
        "Từ khi các worker chuyển sang spot instance, người học nhận email chứng chỉ khóa học hai hoặc ba lần. Hàng đợi đang làm đúng việc của nó - phân phối at-least-once - còn worker thì không: nó gửi email, rồi ghi \"đã gửi\", và bất cứ thứ gì làm nó dừng ở giữa đều khiến email bị gửi lại. Bạn sẽ học vì sao một transaction database không bao trùm được một email, cách một idempotency key và một claim được ghi trước side effect phối hợp với nhau, phải làm gì khi nhà cung cấp đã quên key, và cách chứng minh mỗi người học nhận đúng một email.",

    scenario: {
        role: "Lập trình viên backend, chứng chỉ và thông báo của CodeDev",
        problem:
            "Bộ phận hỗ trợ chuyển tiếp ảnh chụp màn hình từ một người học: ba email giống hệt nhau, \"Chứng chỉ của bạn cho TypeScript Foundations\", gửi lúc 10:14:02, 10:14:32 và 10:15:03. Một truy vấn trên log email tìm thấy 312 người học nhận nhiều hơn một email chứng chỉ trong tuần trước, tất cả đều từ khi đội worker chuyển sang spot instance hôm thứ Hai. Không ai thay đổi code chứng chỉ.",
    },

    content: [
        h2("1. Sự cố: email đã đi, còn \"đã gửi\" thì không"),
        p("Khi một người học hoàn thành khóa học, API cấp chứng chỉ và đưa vào hàng đợi một job `certificate-email`. Worker xử lý nó đã không thay đổi suốt một năm:"),
        code("typescript", `
// apps/worker/src/certificates/certificate-email.processor.ts
async process(job: Job<{ certId: string }>) {
  const cert = await this.certificates.findById(job.data.certId);
  if (!cert || cert.emailStatus !== "pending") return;       // already sent
  await this.mailer.send({ to: cert.email, template: "certificate-issued", data: { certId: cert.id } });
  await this.certificates.setEmailStatus(cert.id, "sent");
}`, "certificate-email.processor.ts"),
        p("Nó trông có vẻ idempotent: nó kiểm tra trạng thái trước khi làm bất cứ điều gì. Hôm thứ Hai, đội worker chuyển sang spot instance, loại mà nhà cung cấp cloud có thể thu hồi với thông báo trước hai phút, và giờ các worker bị dừng vài lần mỗi giờ. Đây là log của người học trong ảnh chụp màn hình:"),
        code("text", `
10:14:02.118 cert-worker-a91 job=cj_5531 cert=cert_7781 receiveCount=1 email accepted by provider id=msg_01HZQ4A
10:14:02.240 cert-worker-a91 SIGTERM: spot instance reclaimed, exiting
10:14:32.507 cert-worker-c07 job=cj_5531 cert=cert_7781 receiveCount=2 email accepted by provider id=msg_01HZQ5K
10:14:32.611 cert-worker-c07 SIGTERM: spot instance reclaimed, exiting
10:15:03.020 cert-worker-e44 job=cj_5531 cert=cert_7781 receiveCount=3 email accepted by provider id=msg_01HZQ6R
10:15:03.131 cert-worker-e44 job=cj_5531 cert=cert_7781 emailStatus pending -> sent`, "Loki, {app=\"cert-worker\"} |= \"cert_7781\""),
        p("Mỗi worker gửi email rồi chết 100 ms sau đó, trước `setEmailStatus`. Job không bao giờ bị xóa, nên sau visibility timeout 30 s (bài 2.2), hàng đợi phân phối lại nó, và worker tiếp theo thấy `pending` - đúng, theo góc nhìn của database - và gửi lần nữa. Hàng đợi đã làm chính xác điều nó hứa: **ít nhất một lần**."),

        h2("2. Tái hiện: liệt kê những chỗ worker có thể dừng"),
        p("Một worker có thể dừng giữa hai dòng bất kỳ: bị thu hồi spot, bị kill do hết bộ nhớ, một lần deploy, một sự cố phân vùng mạng khiến broker tưởng nó đã chết. Với một job có side effect, hãy liệt kê mọi khoảng hở và hỏi lần phân phối tiếp theo sẽ thấy gì:"),
        bullets([
            "**Dừng trước khi gửi.** Trạng thái là `pending`, lần phân phối tiếp theo gửi. Đúng: một email.",
            "**Dừng sau khi gửi, trước khi ghi \"đã gửi\".** Trạng thái vẫn là `pending`, lần phân phối tiếp theo gửi lần nữa. **Hai email.** Đây chính là sự cố.",
            "**Chậm hơn visibility timeout** (nhà cung cấp mất 40 s để trả lời). Hàng đợi phân phối job cho một worker thứ hai trong khi worker đầu tiên vẫn đang chờ; cả hai đều đọc `pending`, cả hai đều gửi. **Hai email**, mà không có lần crash nào.",
            "**Dừng sau khi ghi \"đã gửi\", trước khi xóa job.** Lần phân phối tiếp theo thấy `sent` và trả về. Đúng: một email.",
        ]),
        p("Bạn có thể tái hiện trường hợp thứ hai trên máy của mình: chạy một worker, đặt một breakpoint (hoặc một `process.exit(1)` sau một flag) ngay sau `mailer.send`, và xem job quay lại sau visibility timeout. Hai mục trong mail catcher cục bộ cho một job chính là bug, đã được tái hiện."),

        h2("3. Ý tưởng cốt lõi: bạn không thể làm cho email và database trở nên nguyên tử"),
        p("Cách sửa hiển nhiên là đặt cả hai dòng vào một transaction. Nó không hiệu quả, và lý do là ý tưởng quan trọng nhất của bài học này: **một transaction chỉ có thể hoàn tác những gì database đã làm.** Email đã rời đi qua API của nhà cung cấp trước khi tiến trình chết. Khi transaction rollback, trạng thái quay về `pending` - chính là trạng thái khiến worker tiếp theo gửi lần nữa. Không có transaction nào trải dài qua database của bạn và SMTP server của người khác."),
        p("Vì vậy, phân phối email \"exactly once\" không nằm trong thực đơn. Thứ bạn có thể xây dựng là **hiệu quả như một lần**: job có thể chạy nhiều lần, nhưng tác động chỉ xảy ra một lần. Hai công cụ đưa bạn tới đó, và worker này cần cả hai:"),
        numbered([
            "**Một idempotency key mà bên nhận tôn trọng.** Nhiều API email và thanh toán nhận một key kèm request và, trong một window thời gian, trả lời một key lặp lại bằng kết quả đầu tiên thay vì hành động lần nữa. Key phải gọi tên **side effect**, không phải lần thử: `certificate-email/cert_7781` giống nhau cho mọi lần phân phối của job; bất cứ thứ gì chứa receive count, worker id hay một timestamp đều khác nhau mỗi lần và không loại trùng lặp được gì. Hãy xem tài liệu của nhà cung cấp để biết tên header và window: ở đây là 24 giờ.",
            "**Một dấu đánh dấu được ghi trước side effect.** Window rồi sẽ kết thúc. Một job chờ trong DLQ hai ngày (bài 3.2) rồi được redrive sẽ gửi lại với một key mà nhà cung cấp đã quên. Trước khi gửi, worker ghi lại \"có người đã bắt đầu gửi cái này\" kèm thời điểm: một **claim**. Bất kỳ lần phân phối nào sau đó thấy một claim đều biết email có thể đã đi rồi, và cách đây bao lâu.",
        ]),
        p("Chỉ riêng claim cũng không đủ. Đánh dấu \"đã gửi\" trước khi gửi thì một lần crash ngay sau khi đánh dấu nghĩa là người học không bao giờ nhận được email (at most once). Đánh dấu \"đang gửi\" rồi từ chối đụng vào bất cứ thứ gì ở trạng thái `sending`, thì cùng lần crash đó để chứng chỉ bị kẹt mãi mãi. Claim cho worker tiếp theo biết điều gì **có thể** đã xảy ra; key giúp việc hoàn thành job dù sao cũng an toàn, miễn là window còn mở."),
        h3("Giao thức, dưới dạng bảng"),
        code("text", `
status found     claimed          action of this delivery
-------------    ---------------  ------------------------------------------------------------
(no row)         -                nothing (unknown certificate)
sent             -                nothing
needs-review     -                nothing: a person decides
pending          -                claim: pending -> sending, claimedAt = now (compare-and-set);
                                  then read again and follow this table
sending          < 24 h ago       send with key certificate-email/<certId>, then sending -> sent
sending          >= 24 h ago      do not send; sending -> needs-review`, "certificate email protocol"),
        p("Claim dùng **compare-and-set**: \"chỉ đặt `sending` nếu trạng thái vẫn là `pending`\". Khi hai worker đọc `pending` cùng lúc (trường hợp visibility timeout), chỉ một claim thành công; worker kia đọc lại hàng, thấy `sending` và tiếp tục theo bảng, gửi với cùng key - mà nhà cung cấp trả lời là bản trùng. Cả hai worker rốt cuộc thống nhất và người học nhận một email."),
        callout("info", "Outbox và inbox, tóm tắt",
            "Transactional outbox giải quyết nửa còn lại của vấn đề này, ở phía producer: API ghi chứng chỉ và một hàng outbox trong cùng một transaction, và một relay publish outbox lên hàng đợi, nên một chứng chỉ không bao giờ tồn tại mà thiếu job của nó. Ở phía consumer, cùng ý tưởng đó xuất hiện dưới dạng một claim hoặc một bảng inbox chứa các message id đã xử lý. Cùng nhau chúng cho phân phối at-least-once từ database tới worker, và key cộng claim làm cho side effect chỉ xảy ra một lần."),
        h3("Khi nào không nên xây dựng điều này"),
        bullets([
            "**Khi side effect vốn dĩ idempotent.** Đặt `progress = 100` hoặc upsert một hàng theo id cho cùng một kết quả dù chạy bao nhiêu lần. Claim và key ở đó thêm code mà không thêm an toàn.",
            "**Khi một bản trùng là vô hại còn một lần bỏ sót thì không.** Một lần làm mới cache hay một thông báo \"báo cáo của bạn đã sẵn sàng\" có thể cứ thế chạy hai lần.",
            "**Khi at most once là yêu cầu thật sự.** Một bản tin marketing có thể được đánh dấu trước rồi gửi sau: thỉnh thoảng mất một email còn rẻ hơn bất kỳ bản trùng nào. Hãy chọn có chủ đích, và ghi lại lựa chọn đó.",
        ]),

        challenge("chal_quiz_bjm_331"),

        h2("4. Ví dụ minh họa: claim, gửi kèm key, đối soát"),
        p("Trong worker NestJS, compare-and-set là một `UPDATE ... WHERE email_status = 'pending'` mà số hàng bị ảnh hưởng cho bạn biết mình có thắng hay không. Với Prisma, đó là `updateMany`:"),
        code("typescript", `
// apps/worker/src/certificates/certificate-email.processor.ts
const DAY_MS = 24 * 60 * 60 * 1000;

async process(job: Job<{ certId: string }>) {
  const key = \`certificate-email/\${job.data.certId}\`; // names the side effect, never the attempt
  for (;;) {
    const cert = await this.db.certificate.findUnique({ where: { id: job.data.certId } });
    if (!cert || cert.emailStatus === "sent" || cert.emailStatus === "needs_review") return;

    if (cert.emailStatus === "pending") {
      await this.db.certificate.updateMany({
        where: { id: cert.id, emailStatus: "pending" },          // compare-and-set
        data: { emailStatus: "sending", emailClaimedAt: new Date() },
      });
      continue;                                                    // read again: our claim or someone else's
    }

    // emailStatus === "sending"
    if (Date.now() - cert.emailClaimedAt!.getTime() >= DAY_MS) {
      await this.db.certificate.updateMany({ where: { id: cert.id, emailStatus: "sending" }, data: { emailStatus: "needs_review" } });
      this.metrics.increment("certificate_email_needs_review_total");
      return;
    }
    await this.mailer.send(
      { to: cert.email, template: "certificate-issued", data: { certId: cert.id } },
      { idempotencyKey: key },                                   // provider dedupes this key for 24 h (check its docs)
    );
    await this.db.certificate.updateMany({ where: { id: cert.id, emailStatus: "sending" }, data: { emailStatus: "sent" } });
    return;
  }
}`, "certificate-email.processor.ts"),
        p("Có ba chi tiết dễ làm sai. Lệnh `continue` sau claim đọc lại hàng, nên bên thắng và bên thua của một cuộc chạy đua chạy cùng một nhánh code từ cùng một trạng thái. Lệnh cập nhật cuối cùng cũng là một compare-and-set, nên một worker chậm thức dậy sau khi worker khác đã xong không ghi đè gì cả. Và `needs_review` không phải là một thất bại cần che giấu: nó là câu trả lời trung thực cho \"tôi không thể biết email đã đi hay chưa\", kèm một metric để có người nhìn thấy nó."),
        p("Một job định kỳ nhỏ khép lại vòng lặp: mỗi giờ nó chuyển các chứng chỉ bị kẹt ở `sending` quá 24 giờ sang `needs_review`, vì một job đã bị mất hẳn (bị purge khỏi DLQ chẳng hạn) sẽ không bao giờ quay lại để làm việc đó. Một người kiểm tra log message của nhà cung cấp cho những chứng chỉ đó và hoặc đánh dấu chúng là `sent`, hoặc gửi lại bằng tay."),

        h2("5. Thử thách: giúp worker sống sót qua chính các lần crash của nó"),
        p("File thử thách có worker bị lỗi, một database giả với `update` dạng compare-and-set, và một nhà cung cấp email giả phân phối tối đa một lần cho mỗi key trong vòng 24 giờ. Test runner đóng vai broker và hạ tầng theo một kịch bản:"),
        bullets([
            "`{ at, deliver: \"A\", cert }` khởi động worker A trên một lần phân phối của job; đồng hồ ở `at` giây.",
            "`crashAfter: \"send\"` dừng hẳn worker A ngay sau khi lần `send` đầu tiên của nó có hiệu lực: email đã đi, tiến trình đã mất. `\"get\"` và `\"update\"` hoạt động theo cùng cách.",
            "`pauseAfter: \"get\"` đóng băng worker A sau lần đọc đầu tiên cho tới `{ at, resume: \"A\" }` - đây là cách runner làm cho hai worker chồng lên nhau, giống như visibility timeout.",
        ]),
        p("Đầu ra đếm số email cho mỗi người học, đúng là điều mà ticket hỗ trợ nói tới. Hãy chạy code khởi đầu: các kịch bản crash và chồng lấn đã cho thấy hai email. Sau đó cài đặt giao thức từ bảng ở mục 3."),
        challenge("chal_coding_bjm_332"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Đếm side effect, không đếm job.** Bằng chứng là một truy vấn trên log email (hoặc danh sách message của nhà cung cấp) theo từng chứng chỉ: `SELECT cert_id, count(*) FROM email_log WHERE template = 'certificate-issued' GROUP BY cert_id HAVING count(*) > 1` trả về không hàng nào cho những ngày sau bản sửa. Số lượng job và log \"đã xử lý\" không chứng minh được gì về email.",
            "**Cố ý kill worker.** Trên staging, chạy worker với một flag lỗi thoát ngay sau `mailer.send`, đưa 100 chứng chỉ vào hàng đợi, và để hàng đợi phân phối lại. Kỳ vọng: 100 email, 100 `sent`, và trong log có khoảng 100 câu trả lời \"duplicate\" từ nhà cung cấp.",
            "**Kiểm thử cuộc chạy đua trong một unit test** với đồng hồ giả và một bản giả có thể tạm dừng, như thử thách làm: hai worker đọc `pending` trước khi bên nào claim, và một worker thức dậy sau khi worker khác đã xong.",
            "**Theo dõi `needs_review`.** Sau bản sửa, nó nên hiếm và có lời giải thích (một lần redrive vài ngày sau). Một dòng chảy đều đặn nghĩa là job đang chờ lâu hơn window của nhà cung cấp, đó là vấn đề hàng đợi cần sửa (bài 4.1).",
        ]),

        h2("7. Lỗi thường gặp với side effect trong worker"),
        bullets([
            "**Kiểm tra rồi hành động mà không có compare-and-set.** \"Đọc pending, rồi gửi\" để hai worker cùng thấy pending. Cách nhận ra: log của hai worker cho cùng một chứng chỉ trong khoảng visibility timeout, cả hai đều gửi.",
            "**Một key thay đổi theo mỗi lần phân phối.** `\${certId}-\${attempt}` hoặc một UUID mới cho mỗi lời gọi không loại trùng lặp được gì. Cách nhận ra: log của nhà cung cấp cho thấy hai message được chấp nhận với các key khác nhau cho cùng một chứng chỉ.",
            "**Tin vào key quá window của nó.** Redrive và tồn đọng kéo dài phát lại job nhiều ngày sau. Cách nhận ra: các bản trùng tập trung ngay sau một lần redrive DLQ, với khoảng cách hơn 24 h giữa hai lần gửi.",
            "**Đánh dấu xong trước side effect** để chặn bản trùng. Nó biến bản trùng thành những lần mất âm thầm. Cách nhận ra: chứng chỉ được đánh dấu `sent` mà không có mục tương ứng trong log của nhà cung cấp.",
            "**Một transaction bọc quanh một lời gọi mạng.** Nó rollback hàng của bạn, không phải email, và giữ lock trong lúc chờ nhà cung cấp. Cách nhận ra: `mailer.send` hoặc `fetch` nằm trong `$transaction` hoặc `BEGIN ... COMMIT`.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Phân phối at-least-once nghĩa là mọi job có side effect đôi khi sẽ chạy hai lần; một transaction database không thể hoàn tác một email, nên bản thân tác động phải được làm cho idempotent.",
            "Claim trước side effect (compare-and-set, kèm thời điểm) và gửi với một idempotency key gọi tên tác động, để mọi lần phân phối của job hội tụ về một email trong khi nhà cung cấp còn nhớ key.",
            "Khi claim cũ hơn window của nhà cung cấp, đừng đoán: đánh dấu nó để review. Kiểm chứng bằng cách đếm side effect theo từng người học, với các lần crash và chạy đua được cố ý đưa vào.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Amazon SQS Developer Guide: phân phối at-least-once và visibility timeout - docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html",
            "Tài liệu BullMQ: retrying failing jobs và stalled jobs - docs.bullmq.io",
            "Amazon Builders' Library: Making retries safe with idempotent APIs - aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/",
        ]),
    ],
});
