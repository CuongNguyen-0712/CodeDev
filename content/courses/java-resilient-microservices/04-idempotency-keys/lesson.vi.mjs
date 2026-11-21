// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Idempotency key cho callback thanh toán",
    description:
        "Rice Rocket trừ tiền khách hai lần khi app thử lại một lần thanh toán trên mạng chập chờn, và xử lý một callback hoàn tiền hai lần vì nhà cung cấp gửi nó hai lần cùng lúc. Bạn sẽ học cách một idempotency key biến các lần thử lại và các lần phân phối trùng lặp thành một tác động duy nhất: chiếm key trước, so sánh request, trả lời bản trùng lặp, chỉ giữ các câu trả lời cuối cùng, và cho key hết hạn.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "payment-service nhận POST /payments từ app tài xế và app khách hàng, những app này thử lại khi mất mạng, và nhận callback từ nhà cung cấp thanh toán, bên phân phối mỗi event ít nhất một lần. Bộ phận hỗ trợ phát hiện 37 lần trừ tiền hai lần trong một tháng và một khoản hoàn tiền bị ghi sổ hai lần.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
# customer app on 3G: the first request reached the server, the answer did not reach the phone
10:41:07.212 POST /payments order=ORD-88213 amount=185000          -> 201 charge=ch_7Fp9 (answer lost)
10:41:10.004 POST /payments order=ORD-88213 amount=185000 (retry)  -> 201 charge=ch_7Fq2

# provider callback delivered twice, 3 ms apart, to two pods
02:10:33.101 pod-a POST /payments/callback event=evt_1QxB charge.refunded ch_7Fp9 -> refund booked
02:10:33.104 pod-b POST /payments/callback event=evt_1QxB charge.refunded ch_7Fp9 -> refund booked`, "payment-service logs"),
        bullets([
            "Không bản trùng lặp nào là bug của app hay của nhà cung cấp: mạng có lúc làm mất câu trả lời, và phân phối at-least-once nghĩa là đôi khi hai lần.",
            "Cách sửa thuộc về phía nhận: mỗi thao tác dự định có một key, và server biến request thứ hai mang key đó thành no-op.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Client chọn key, mỗi thao tác một lần.** App sinh một UUID khi người dùng chạm Pay và gửi nó dưới dạng `Idempotency-Key` trong mọi lần thử lại của khoản thanh toán đó; id event của nhà cung cấp đóng cùng vai trò đó cho callback. (Header này đang được chuẩn hóa trong một bản nháp IETF; các nhà cung cấp thanh toán đã dùng nó nhiều năm.)",
            "**Chiếm key trước khi làm việc.** Hãy insert `(key, request hash, IN_PROGRESS)` trước, với một unique constraint trên key, để hai bản trùng lặp đồng thời không thể cùng bắt đầu: lần insert thứ hai thất bại.",
            "**Trả lời bản trùng lặp theo trạng thái.** Vẫn đang chạy: 409, thử lại sau. Đã xong: trả về câu trả lời đã giữ mà không làm lại việc. Cùng key nhưng body khác: 422, client đã dùng lại một key do nhầm lẫn.",
            "**Chỉ giữ các câu trả lời cuối cùng.** Một 201 hay một 402 (thẻ bị từ chối) sẽ giống hệt khi thử lại, nên hãy giữ nó. Một 5xx nghĩa là việc chưa xảy ra (hoặc phải được thử lại): xóa key để lần thử lại chạy lại.",
            "**Cho key hết hạn.** Giữ chúng chừng nào client còn có thể thử lại (24 giờ là phổ biến), rồi xóa; một job dọn dẹp giữ cho bảng nhỏ gọn.",
        ]),

        h2("Áp dụng vào dự án"),
        code("sql", `
CREATE TABLE idempotency_keys (
    key           text PRIMARY KEY,
    request_hash  text        NOT NULL,
    status        int,                         -- NULL while the request is running
    response_body jsonb,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON idempotency_keys (created_at);    -- for the 24 h clean-up`, "payment-service/src/main/resources/db/migration/V12__idempotency_keys.sql"),
        code("java", `
@Component
class IdempotencyFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws IOException, ServletException {
        String key = req.getHeader("Idempotency-Key");
        if (key == null || !req.getMethod().equals("POST")) { chain.doFilter(req, res); return; }
        CachedBodyRequest body = new CachedBodyRequest(req);
        String hash = sha256(body.bytes());
        int claimed = jdbc.update("""
            INSERT INTO idempotency_keys (key, request_hash) VALUES (?, ?)
            ON CONFLICT (key) DO NOTHING""", key, hash);
        if (claimed == 0) { answerDuplicate(key, hash, res); return; }   // 422, 409 or the kept answer
        ContentCachingResponseWrapper wrapped = new ContentCachingResponseWrapper(res);
        try {
            chain.doFilter(body, wrapped);
        } finally {
            if (wrapped.getStatus() >= 500) jdbc.update("DELETE FROM idempotency_keys WHERE key = ?", key);
            else jdbc.update("UPDATE idempotency_keys SET status = ?, response_body = ?::jsonb WHERE key = ?",
                             wrapped.getStatus(), new String(wrapped.getContentAsByteArray(), UTF_8), key);
            wrapped.copyBodyToResponse();
        }
    }
}`, "payment-service/src/main/java/com/ricerocket/payment/web/IdempotencyFilter.java"),
        callout("info", "Nhà cung cấp cũng cần key",
            "Lời gọi của chính payment-service tới nhà cung cấp cũng phải mang một idempotency key (order id dùng được), nếu không một lần timeout rồi thử lại bên trong payment-service sẽ trừ tiền hai lần dù request của app đã được khử trùng lặp. Các lần thử lại ở bài 1 chỉ an toàn khi có nó."),

        h2("Kiểm chứng"),
        code("bash", `
K=$(uuidgen)
for i in 1 2; do curl -s -o /dev/null -w '%{http_code} ' -X POST localhost:8082/payments \\
  -H "Idempotency-Key: $K" -H 'content-type: application/json' -d '{"orderId":"ORD-9001","amount":185000}'; done
# 201 201
curl -s -o /dev/null -w '%{http_code}\\n' -X POST localhost:8082/payments -H "Idempotency-Key: $K" \\
  -H 'content-type: application/json' -d '{"orderId":"ORD-9001","amount":1}'
# 422
psql -c "select count(*) from charges where order_id = 'ORD-9001'"      # 1`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Kiểm tra rồi mới insert thay vì insert trước.** `SELECT` rồi `INSERT` khiến hai bản trùng lặp đồng thời cùng thấy \"chưa có key\" và cùng trừ tiền. Unique constraint trên key mới là thứ xếp chúng nối tiếp nhau; hãy tìm các lần trừ tiền hai lần có timestamp cách nhau vài mili giây.",
            "**Giữ câu trả lời 5xx.** Một 503 được giữ sẽ bị phát lại cho mọi lần thử lại, nên một khoản thanh toán thất bại trong một sự cố ngừng dịch vụ ngắn không bao giờ thành công được với cùng key. Chỉ câu trả lời cuối cùng mới thuộc về bảng này.",
            "**So sánh body cẩu thả.** Hãy hash một dạng chuẩn hóa (hoặc các trường định nghĩa thao tác) và so sánh hash bằng `equals`; một key bị dùng lại cho đơn hàng khác phải thất bại với 422, không phải phát lại câu trả lời của đơn đầu tiên.",
        ]),

        p("Giờ hãy viết các quyết định của store. Trình soạn thảo chứa `Main.java` với idempotency store của payment-service, bị thiếu các khối then chốt, mỗi chỗ đánh dấu bằng một dòng `// [ ]`: nhấp vào một mảnh để điền vào một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố ý lặp lại các bug trừ tiền hai lần. Runner kiểm thử phát lại các request theo thời gian, kể cả các bản trùng lặp đến khi request đầu tiên vẫn đang chạy, rồi đếm số lần trừ tiền."),
        challenge("chal_coding_jrm_142"),
    ],
});
