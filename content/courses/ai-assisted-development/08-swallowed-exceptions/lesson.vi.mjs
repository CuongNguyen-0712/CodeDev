// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Exception bị nuốt: khối catch che giấu một thanh toán thất bại",
    description:
        "Đợt đối soát của bộ phận tài chính phát hiện 23 người học được đăng ký học vào một khóa học premium mà không có khoản thanh toán nào được thu, và log không có gì về bất kỳ ai trong số họ. Nguyên nhân là hai khối catch mà một trợ lý AI viết khi được bảo \"xử lý lỗi\". Bạn sẽ học mỗi khối catch phải quyết định điều gì (kết quả, cần hoàn tác gì, để lại bằng chứng gì), cách phân biệt lỗi được lường trước với lỗi bất ngờ, khi nào bắt lỗi mà không ném lại là đúng, và cách review code AI để tìm những lỗi biến mất.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Đợt đối soát tháng 10 giữa bảng đăng ký học và cổng thanh toán không khớp: 23 người học có lượt đăng ký học premium đang hoạt động mà không có khoản thanh toán nào được thu, tổng cộng 3.427.000 VND. Cổng thanh toán ghi nhận một giao dịch bị từ chối cho từng người. Log API không có gì - không lỗi, không cảnh báo, thậm chí không có cả lần bị từ chối. Luồng đăng ký học đã được một trợ lý lập trình AI viết lại vào tháng 9 (PR #655), được review và merge với CI xanh.",
    },

    content: [
        h2("1. Sự cố"),
        p("Bộ phận tài chính chạy cùng một phép kiểm tra vào cuối mỗi tháng: mọi lượt đăng ký học premium đang hoạt động phải có một khoản thanh toán đã được thu. Tháng 10, nó không khớp. Đây là báo cáo họ đăng trong kênh #payments:"),
        code("sql", `
-- reconciliation, October 2026
SELECT e.id, e.user_id, e.course_id, e.charge_id, e.created_at
FROM billing.enrollments e
LEFT JOIN billing.captured_payments p ON p.charge_id = e.charge_id
WHERE e.status = 'active' AND e.price_vnd > 0 AND p.charge_id IS NULL;

    id      | user_id | course_id | charge_id |     created_at
------------+---------+-----------+-----------+---------------------
 enr_48213  | u_9921  | aad       |           | 2026-10-02 08:14:51
 enr_48377  | u_10457 | trf       |           | 2026-10-03 21:40:09
 ...
(23 rows)`, "Run against the billing replica"),
        p("Thêm ba mẩu bằng chứng đến trong vòng một giờ:"),
        bullets([
            "**Dashboard của cổng thanh toán** liệt kê một giao dịch cho mỗi id đăng ký học trong 23 id (code dùng id đăng ký học làm idempotency key), tất cả đều có trạng thái `declined` và các mã như `insufficient_funds` và `expired_card`.",
            "**Log API** của cùng các request đó chỉ có `POST /enrollments 201` và không gì khác. Không cảnh báo, không lỗi, không dòng nào có mã từ chối.",
            "**Error tracker** không có sự kiện nào cho dịch vụ đăng ký học kể từ release tháng 9.",
        ]),
        p("Thẻ bị từ chối là một sự kiện bình thường. Nền tảng đáng lẽ phải báo cho người học và giữ khóa học ở trạng thái khóa. Thay vào đó, người học nhận được khóa học, và mọi hệ thống lẽ ra phải để ý đều báo rằng mọi thứ ổn. Đây là code từ PR #655:"),
        code("typescript", `
// enrollment.service.ts (AI-generated, PR #655)
// Request: "Write enrollWithPayment for premium courses: create the enrollment, charge the
// learner's payment method through the gateway, activate the enrollment and email a receipt.
// Handle errors."
async function enrollWithPayment(req: EnrollRequest, deps: Deps): Promise<EnrollOutcome> {
  const enrollment = await deps.enrollments.insert({ userId: req.userId, courseId: req.courseId });
  const chargeId = await chargeLearner(req, enrollment.id, deps);
  await deps.enrollments.activate(enrollment.id, chargeId);
  try {
    await deps.mailer.sendReceipt(req.userId, req.courseId);
  } catch {
    // the receipt is not critical
  }
  return { status: "enrolled", enrollmentId: enrollment.id };
}

async function chargeLearner(req: EnrollRequest, enrollmentId: string, deps: Deps): Promise<string | null> {
  try {
    const charge = await deps.gateway.charge({
      paymentMethodId: req.paymentMethodId,
      amountVnd: req.priceVnd,
      idempotencyKey: enrollmentId,
    });
    return charge.chargeId;
  } catch (e) {
    return null;
  }
}`, "enrollment.service.ts"),

        h2("2. Đọc code: lỗi đã đi đâu?"),
        p("Theo một thẻ bị từ chối đi qua code, như cách bạn đã theo chuỗi SQL ở bài trước:"),
        numbered([
            "`insert` tạo hàng đăng ký học (đang chờ).",
            "`gateway.charge` ném `PaymentDeclinedError(\"insufficient_funds\")`.",
            "`catch (e)` trong `chargeLearner` nhận lỗi và trả về `null`. Từ đây trở đi, lỗi không tồn tại: không exception, không dòng log, không sự kiện nào trong error tracker.",
            "`enrollWithPayment` nhận `chargeId = null` và không có lý do gì để nghi ngờ. Nó kích hoạt đăng ký học mà không có id giao dịch.",
            "Biên lai được gửi đi, và hàm trả về `{ status: \"enrolled\" }`. Controller trả về 201. Người học đã vào được.",
        ]),
        p("Thậm chí kiểu dữ liệu đã cảnh báo điều đó: `chargeLearner` trả về `string | null`, và `activate` chấp nhận `string | null` vì các hàng đang chờ chưa có giao dịch. `null` vốn có nghĩa là \"chưa thu tiền\", và khối catch dùng lại nó với nghĩa \"thu tiền thất bại\". Khi một lỗi bị chuyển thành một giá trị bình thường, mọi nơi gọi đều phải biết rằng giá trị bình thường đó ngầm có nghĩa là thất bại - và ở đây không nơi nào biết."),
        p("Khối catch thứ hai trông tương tự nhưng là một vấn đề khác. Một email biên lai bị trả về sau khi thanh toán thành công là một lỗi thật nhưng **không** nên hoàn tác việc đăng ký học. Nhưng `catch { }` kèm một comment cũng làm nó vô hình: sẽ không ai gửi lại biên lai, vì không ai biết nó chưa được gửi."),
        callout("info", "Vì sao linter im lặng",
            "Quy tắc no-empty của ESLint báo các khối rỗng, kể cả catch rỗng, nhưng bỏ qua khối có chứa comment. \"// the receipt is not critical\" là đủ để qua nó. Khối catch trong chargeLearner hoàn toàn không rỗng: return null là một câu lệnh. Quy tắc lint bắt được dạng lười nhất của sai lầm; review phải bắt phần còn lại."),

        h2("3. Vì sao code AI nuốt lỗi"),
        p("Yêu cầu nói \"Handle errors\". Với một model được huấn luyện trên một lượng lớn code công khai, dạng \"đã xử lý\" phổ biến nhất là một try/catch giữ cho hàm không ném lỗi: trả về `null`, trả về `[]`, trả về `false`, ghi log ra console, hoặc không làm gì. Nó làm đường suôn sẻ chạy được, làm code trông có tính phòng thủ, và các bài kiểm thử trợ lý viết - thường là bài kiểm thử đường suôn sẻ - vẫn xanh. Không có gì trong \"handle errors\" nói kết quả *đúng* của mỗi lỗi là gì, nên model chọn kết quả không bao giờ crash."),
        p("Đó là pattern cần tìm khi review: **một khối catch thay đổi ý nghĩa của một lỗi mà không báo cho ai**. Cách sửa không phải là xóa mọi khối catch. Mà là làm cho mỗi khối catch trả lời có chủ đích ba câu hỏi:"),
        numbered([
            "**Kết quả là gì?** Ánh xạ một lỗi được lường trước thành kết quả mà nơi gọi hiểu được (`payment_declined` kèm mã), ném lại một lỗi bất ngờ để nơi gọi thất bại đúng cách, hoặc tiếp tục vì lỗi đó không làm thay đổi kết quả.",
            "**Cần hoàn tác gì?** Bất cứ thứ gì hàm này đã thay đổi mà giờ đã sai: hàng đăng ký học đang chờ, một ví đã bị trừ, một chỗ đã được giữ. Hoàn tác nó trước khi trả về hoặc ném lại.",
            "**Để lại bằng chứng gì?** Một dòng log với ngữ cảnh mà ai đó cần để hành động - lượt đăng ký học nào, người học nào, khóa học nào, vì sao - ở mức tương xứng: `warn` cho một lỗi được lường trước mà ai đó có thể muốn theo dõi, `error` cho một lỗi cần được chú ý.",
        ]),
        h3("Lỗi được lường trước và lỗi bất ngờ"),
        p("Sự phân biệt này quyết định kết quả. Một **thẻ bị từ chối** là một kết quả nghiệp vụ được lường trước: cổng thanh toán đã trả lời, câu trả lời là không, và người học nên thấy \"thẻ của bạn bị từ chối (không đủ số dư)\" rồi thử thẻ khác. Điều đó thuộc về kiểu trả về. Một **timeout của cổng thanh toán**, một lỗi 502 từ cổng thanh toán hay một bug trong code của bạn là bất ngờ: bạn không biết thẻ đã bị trừ tiền hay chưa, và giả vờ là nó bị từ chối sẽ là nói dối người học và bộ phận hỗ trợ. Hãy để nó lan lên: error middleware trả về 503 hoặc 500, error tracker ghi nhận nó, và idempotency key cho phép một lần thử lại tìm ra điều gì thực sự đã xảy ra."),
        h3("Khi nào bắt lỗi mà không ném lại là đúng"),
        p("Các tác dụng phụ không làm thay đổi kết quả và có thể thử lại: gửi biên lai, ghi một sự kiện analytics, làm nóng cache. Nếu chúng thất bại sau khi thanh toán và đăng ký học đã được commit, làm thất bại cả request sẽ tệ hơn - người học đã trả tiền thấy lỗi và thử trả tiền lần nữa. Hãy bắt lỗi, quyết định kết quả (vẫn được đăng ký học), và để lại bằng chứng mà một job thử lại hoặc bộ phận hỗ trợ có thể dựa vào để hành động. Điều tách biệt cách này với phiên bản của AI không phải là luồng điều khiển; mà là dòng log."),

        challenge("chal_quiz_aad_321"),

        h2("4. Ví dụ minh họa: mở khóa khóa học bằng điểm"),
        p("Cùng ba câu hỏi trên một luồng khác của CodeDev. Người học có thể mở khóa một số khóa học bằng điểm EXP thay vì tiền: trừ ví, rồi tạo lượt đăng ký học. Thử thách yêu cầu bạn áp dụng điều này cho luồng thanh toán; ví dụ này cho thấy pattern trên một đoạn code khác."),
        code("typescript", `
class InsufficientPointsError extends Error {
  constructor(readonly balance: number, readonly price: number) {
    super(\`balance \${balance} < price \${price}\`);
    this.name = "InsufficientPointsError";
  }
}

type UnlockOutcome = { status: "unlocked"; enrollmentId: string } | { status: "not_enough_points"; missing: number };

async function unlockWithPoints(userId: string, courseId: string, price: number, deps: PointsDeps): Promise<UnlockOutcome> {
  const ctx = (reason: string) => ({ userId, courseId, price, reason });

  let debitId: string;
  try {
    debitId = await deps.wallet.debit(userId, price, { reference: \`unlock:\${courseId}\` });
  } catch (error) {
    if (error instanceof InsufficientPointsError) {
      // Expected: map it. Nothing to undo, nothing was debited.
      return { status: "not_enough_points", missing: error.price - error.balance };
    }
    throw error; // unexpected: the API answers 5xx, the error tracker records it
  }

  try {
    const enrollment = await deps.enrollments.insert({ userId, courseId, source: "points" });
    return { status: "unlocked", enrollmentId: enrollment.id };
  } catch (error) {
    // The points are gone but there is no enrollment: undo the debit, then fail loudly.
    await deps.wallet.refund(debitId);
    deps.logger.error("points_unlock_failed", ctx(error instanceof Error ? error.message : String(error)));
    throw error;
  }
}`, "points.service.ts"),
        p("Hãy để ý những gì nó **không** làm. Nó không bắt lỗi bao quanh cả hàm. Nó không ghi log kết quả được lường trước ở mức `error` (một người học không đủ điểm không phải là sự cố). Nó không ghi log lỗi của ví trước khi ném lại, vì không có gì để thêm: error middleware ghi log mọi thứ đến được nó, và ghi log cùng một lỗi ở mọi tầng biến một sự cố thành năm cảnh báo. Nó có ghi log lần insert thất bại, vì chỉ hàm này biết ngữ cảnh - khóa học nào, giá bao nhiêu, và rằng một lần hoàn điểm vừa được thực hiện. Và việc hoàn điểm bù trừ diễn ra trước khi ném lại, nên lỗi để lại hệ thống ở trạng thái nhất quán."),
        callout("warning", "Khi bước hoàn tác cũng có thể thất bại",
            "Nếu chính việc hoàn điểm ném lỗi, ví và bảng đăng ký học không khớp nhau và không đường code nào sửa được ngay lúc đó. Đó là việc của job đối soát và log lỗi: lỗi mang theo id của lần trừ, và job tìm ra các lần trừ không có lượt đăng ký học. Với tiền, hãy thiết kế phép kiểm tra tìm ra sự không nhất quán trước khi bạn cần đến nó - chính nhờ vậy mà sự cố này mới được phát hiện."),

        h2("5. Review code AI để tìm lỗi bị nuốt"),
        p("Lỗi bị nuốt rất dễ tìm khi bạn đã biết hình dạng của chúng. Hãy tìm chúng trong diff, và với mỗi kết quả, đặt ba câu hỏi:"),
        bullets([
            "`catch {}` hoặc `catch (e) {}`, có hoặc không có comment bên trong.",
            "Một khối catch trả về một giá trị trông bình thường: `return null`, `return []`, `return false`, `return { ok: true }`, `res.json([])`.",
            "`.catch(() => ...)` trên một promise, và `.catch(console.error)`, thứ ghi log mà không có ngữ cảnh rồi tiếp tục như không có gì xảy ra.",
            "`Promise.allSettled` mà các kết quả bị reject không bao giờ được đọc.",
            "Một khối catch chỉ ghi log `e.message` mà không có id nào: bằng chứng có tồn tại, nhưng không ai hành động được dựa trên nó.",
        ]),
        p("Rồi sửa yêu cầu, không chỉ sửa code. \"Handle errors\" không cho trợ lý mục tiêu nào để nhắm tới. Hãy nêu tên các lỗi và kết quả của chúng, và yêu cầu các bài kiểm thử chứng minh điều đó:"),
        code("text", `
Write enrollWithPayment. Errors:
- PaymentDeclinedError from the gateway: remove the pending enrollment, log warn
  "payment_declined" with enrollmentId, userId, courseId and the decline code, and return
  { status: "payment_declined", code }.
- Any other gateway error: remove the pending enrollment, log error "payment_failed", rethrow.
- Receipt email failure: keep the enrollment, log warn "receipt_failed".
Do not catch anything else. Add one test per failure that checks the outcome, the stored rows
and the log lines, using a fake gateway that throws each error.`, "A request that says what \"handled\" means"),

        h2("6. Thử thách"),
        p("File thử thách chứa `enrollWithPayment` của AI từ mục 1, một bảng đăng ký học trong bộ nhớ, một cổng thanh toán giả hoạt động theo id phương thức thanh toán (chấp nhận, từ chối kèm mã, timeout, hoặc một lỗi 502 bất ngờ), một mailer làm email gửi tới các địa chỉ liệt kê trong bài kiểm thử bị trả về (bounce), và một logger in ra mọi dòng. Runner gửi các request của bài kiểm thử theo thứ tự và in ra từng kết quả hoặc lỗi bị ném, mọi dòng log, các hàng còn lại trong bảng và các giao dịch đã thu - đúng những bằng chứng mà bộ phận tài chính và hỗ trợ sẽ xem."),
        p("Hãy chạy code khởi đầu với các ca kiểm thử công khai trước. Bài kiểm thử thẻ bị từ chối cho thấy sự cố: một hàng đang hoạt động không có giao dịch, không dòng log nào, và kết quả \"enrolled\"."),
        challenge("chal_coding_aad_322"),

        h2("7. Cách kiểm chứng bản sửa"),
        bullets([
            "**Mỗi lỗi một bài kiểm thử, với một bản giả ném ra lỗi đó.** Bị từ chối, timeout, lỗi bất ngờ, biên lai bị trả về, đã đăng ký học rồi. Mỗi lần khẳng định ba thứ: kết quả hoặc lỗi bị ném, các hàng còn lại trong bảng, và các dòng log. Theo định nghĩa, một bài kiểm thử đường suôn sẻ không thể bắt được exception bị nuốt.",
            "**Bài kiểm thử cho lần thử lại.** Một thẻ bị từ chối theo sau bởi lần thử thứ hai với thẻ khác phải đăng ký học được người học. Nếu lần thử đầu để lại hàng đang chờ, lần thứ hai thất bại với lỗi trùng lặp - việc rollback được kiểm thử bằng hành vi, không phải bằng cách đọc code.",
            "**Truy vấn đối soát như một monitor.** Chạy truy vấn ở mục 1 hằng ngày thay vì hằng tháng và cảnh báo khi có bất kỳ hàng nào. Đó là phép kiểm tra không phụ thuộc vào việc code có đúng hay không.",
            "**Error tracker và lượng log.** Sau khi deploy, cảnh báo `payment_declined` nên xuất hiện ở mức xấp xỉ tỷ lệ từ chối của cổng thanh toán. Không có cảnh báo nào trong một ngày không phải là tin tốt; nó có nghĩa là lỗi lại đang đi đâu đó khác.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Xóa mọi khối catch.** Sửa quá tay: lỗi biên lai giờ làm thất bại một lượt đăng ký học đã trả tiền và người học trả tiền hai lần. Cách nhận ra: với mỗi khối catch bạn xóa, hãy hỏi kết quả nên là gì khi lời gọi đó thất bại sau khi các bước trước đã thành công.",
            "**Bắt lỗi quá rộng.** Một try/catch bao quanh cả hàm đối xử với lượt đăng ký học trùng lặp, thẻ bị từ chối và sự cố database theo cùng một cách. Cách nhận ra: một khối catch mà phần thân không xem xét kiểu của lỗi.",
            "**Ánh xạ lỗi bất ngờ thành một kết quả được lường trước.** Một timeout được báo là \"thẻ bị từ chối\" khiến người học thử thẻ khác trong khi giao dịch đầu tiên có thể đã thành công. Cách nhận ra: thiếu các phép kiểm tra `instanceof`, hoặc có một nhánh mặc định trả về một kết quả nghiệp vụ.",
            "**Ghi log không có ngữ cảnh, hoặc ở mọi tầng.** Không ai hành động được dựa trên `console.error(e)`; cùng một lỗi được service, controller và middleware ghi log thành ba cảnh báo. Cách nhận ra: một lời gọi log không có id, hoặc cùng một thông báo lỗi xuất hiện nhiều lần cho một request. Hãy ghi log ở nơi bạn thêm được ngữ cảnh (id, thứ bạn đã hoàn tác) và để middleware ghi log phần còn lại.",
            "**Quên hoàn tác.** Lỗi được báo đúng nhưng hàng đang chờ vẫn còn. Cách nhận ra: liệt kê các thao tác ghi trước lời gọi thất bại và kiểm tra rằng mỗi thao tác đều được hoàn tác trên đường xử lý lỗi.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Một exception bị nuốt thay đổi ý nghĩa của một lỗi mà không báo cho ai: return null, [] hay một khối catch rỗng đã khiến một thanh toán bị từ chối trông như một lần đăng ký học, và không để lại bằng chứng nào.",
            "Mỗi khối catch quyết định có chủ đích: kết quả (ánh xạ lỗi được lường trước, ném lại lỗi bất ngờ, hoặc tiếp tục khi kết quả không đổi), cần hoàn tác gì, và dòng log với ngữ cảnh ai đó cần.",
            "Kiểm chứng bằng mỗi lỗi một bài kiểm thử, kiểm tra kết quả, các hàng được lưu và log, và giữ một phép kiểm tra độc lập - như đối soát - không tin vào code.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu ESLint: no-empty (khối rỗng, tùy chọn allowEmptyCatch và comment) - eslint.org/docs/latest/rules/no-empty",
            "MDN Web Docs: try...catch và đối tượng Error",
            "Tài liệu Stripe: Idempotent requests (vì sao idempotency key cho phép một lần thử lại tìm ra điều đã xảy ra) - docs.stripe.com/api/idempotent_requests",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): rà soát các khối catch của chính bạn",
            "Tìm các khối catch và lời gọi .catch( trong một codebase bạn đang làm. Với mười khối trong số đó, mỗi khối viết một dòng: kết quả khi thất bại (ánh xạ, ném lại hay tiếp tục), thứ được hoàn tác, và dòng log được để lại. Đánh dấu mọi khối mà câu trả lời cho bất kỳ câu hỏi nào trong ba câu là \"không có gì\" và không ai quyết định điều đó có chủ đích. Rồi chọn khối rủi ro nhất và viết bài kiểm thử với một bản giả ném lỗi."),
    ],
});
