// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "API thanh toán idempotent với Idempotency-Key",
    description:
        "Một lần checkout bị timeout được thử lại và khách hàng bị trừ tiền hai lần. Bạn sẽ học vì sao các lần thử lại là không thể tránh, rồi làm cho POST /payments an toàn khi lặp lại bằng một Idempotency-Key: lưu response đầu tiên, phát lại nó, từ chối các key bị dùng lại và xử lý những bản trùng lặp tới trong lúc request đầu tiên vẫn đang chạy.",

    scenario: {
        role: "Lập trình viên backend, team checkout của một sàn thương mại điện tử",
        problem:
            "Black Friday, 20:12. Nhà cung cấp thanh toán chậm lại còn 9 giây cho mỗi lần trừ tiền trong khi API gateway timeout ở 8 giây. Ứng dụng mobile thấy 504 Gateway Timeout, hiện \"Something went wrong, try again\", và HTTP client của nó cũng tự động thử lại. 1.840 đơn hàng bị trừ tiền hai hoặc ba lần. Mọi lần trừ tiền đều thành công ở phía nhà cung cấp - API đơn giản là không có cách nào biết một lần thử lại chính là cùng một khoản thanh toán.",
    },

    content: [
        h2("1. Sự cố"),
        p("Logic trừ tiền không có gì sai. Mỗi `POST /payments` làm đúng điều nó được yêu cầu: validate giỏ hàng, gọi nhà cung cấp, insert một hàng payment, trả về `201`. Vấn đề là client đã yêu cầu ba lần."),
        code("javascript", `
app.post("/payments", async (req, res) => {
    const { orderId, walletId, amount, currency } = req.body;
    const charge = await provider.charge({ walletId, amount, currency });
    const payment = await payments.insert({ orderId, chargeId: charge.id, amount, currency });
    res.status(201).json(payment);
});`, "src/routes/payments.js"),
        p("Khi gateway bỏ cuộc sau 8 giây, lần trừ tiền vẫn đang chạy và sau đó thành công. Client chỉ thấy một timeout. Từ góc nhìn của nó, kết quả là **không rõ**: có thể chưa có gì xảy ra, có thể khoản thanh toán đã đi qua. Nước đi an toàn duy nhất của client là thử lại - và nước đi an toàn duy nhất của server là làm cho việc thử lại trở nên vô hại."),
        callout("warning", "Thử lại không phải là tùy chọn",
            "Mạng di động làm rơi response, load balancer timeout, HTTP client và SDK tự thử lại, và người dùng chạm hai lần. Bạn không thể ngăn các request trùng lặp tới nơi. Bạn chỉ có thể làm cho endpoint idempotent: chạy nó hai lần có cùng tác động như chạy nó một lần."),

        h2("2. Contract của Idempotency-Key"),
        p("`GET`, `PUT` và `DELETE` idempotent theo định nghĩa. `POST /payments` thì không: mỗi lệnh gọi tạo ra một lần trừ tiền mới. Bản sửa chuẩn, được Stripe, Adyen và phần lớn các API thanh toán dùng, là một request header do client chọn:"),
        code("http", `
POST /payments HTTP/1.1
Content-Type: application/json
Idempotency-Key: 5f0c2a7e-3b1d-4e8a-9c61-2d7f4b8e1a90

{ "orderId": "ord_1029", "walletId": "wallet-42", "amount": 80000, "currency": "VND" }`),
        p("Contract này phát biểu rất đơn giản:"),
        bullets([
            "Client sinh một key cho mỗi **payment intent** và gửi cùng key đó ở mọi lần thử lại của request ấy.",
            "Server thực thi request nhiều nhất một lần cho mỗi key và trả về **cùng một response** cho mọi lần thử lại.",
            "Một key có phạm vi theo bên gọi (người bán hoặc người dùng), nên hai client không bao giờ có thể va chạm.",
        ]),
        p("Làm sai quy tắc đầu tiên sẽ vô hiệu hóa cả cơ chế, nên hãy nghĩ kỹ về nơi key được tạo ra."),
        challenge("chal_quiz_nhp_201"),

        h2("3. Lưu response đầu tiên, phát lại nó"),
        p("Server cần một bản ghi cho mỗi key, sống sót qua các lần khởi động lại và mọi instance API đều thấy được. Trong PostgreSQL, đó là một bảng nhỏ có primary key ghép:"),
        code("sql", `
CREATE TABLE idempotency_keys (
    merchant_id     text        NOT NULL,
    key             text        NOT NULL,
    request_hash    text        NOT NULL,          -- fingerprint of method + path + body
    status          text        NOT NULL,          -- 'in_flight' | 'completed'
    response_status int,
    response_body   jsonb,
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (merchant_id, key)
);`),
        p("Luồng request có bốn kết cục, được quyết định trước khi bất kỳ đồng tiền nào di chuyển:"),
        flow("replay", {
            alt: "Một client gửi POST /payments kèm Idempotency-Key. API giữ chỗ key trong PostgreSQL và trừ tiền nhà cung cấp một lần. Response bị mất, client retry với cùng key, và API phát lại response đã lưu mà không gọi nhà cung cấp lần nữa.",
            caption: "Chỉ request đầu tiên chạm tới nhà cung cấp thanh toán; lần retry nhận response đã lưu.",
            poster: "idempotency-key-flow",
            text: {
                "title": "Trừ tiền một lần, phát lại câu trả lời",
                "nodes.provider": "Nhà cung cấp",
                "steps.0.caption": "Server giữ một hàng cho mỗi Idempotency-Key trong PostgreSQL, nên mọi instance API đều thấy cùng các key.",
                "steps.1.caption": "POST /payments đến kèm một Idempotency-Key.",
                "steps.1.effect": "nhận request",
                "steps.2.caption": "API giữ chỗ key bằng INSERT ... ON CONFLICT DO NOTHING. Một hàng đã được chèn, nên request này sở hữu key.",
                "steps.3.caption": "Chỉ bây giờ API mới gọi nhà cung cấp thanh toán.",
                "steps.3.effect": "trừ một lần",
                "steps.4.caption": "API lưu response và đánh dấu key đã hoàn tất, nhưng phản hồi bị mất và client thấy timeout.",
                "steps.4.effect": "timeout",
                "steps.5.caption": "Client retry với cùng key.",
                "steps.5.effect": "retry, cùng key",
                "steps.6.caption": "Key được tìm thấy, đã hoàn tất, với cùng request hash.",
                "steps.6.effect": "hoàn tất, cùng hash",
                "steps.7.caption": "API phát lại response đã lưu. Nhà cung cấp không bị gọi lần thứ hai.",
                "steps.7.effect": "201 phát lại",
            },
        }),
        p("Giữ chỗ key là một lệnh `INSERT ... ON CONFLICT DO NOTHING`. Primary key bảo đảm rằng chỉ một request, trên bất kỳ instance nào, nhận lại được một hàng:"),
        code("javascript", `
async function reserveKey(db, merchantId, key, requestHash) {
    const { rowCount } = await db.query(
        \`INSERT INTO idempotency_keys (merchant_id, key, request_hash, status)
         VALUES ($1, $2, $3, 'in_flight')
         ON CONFLICT (merchant_id, key) DO NOTHING\`,
        [merchantId, key, requestHash],
    );
    return rowCount === 1; // true: we own the key and may charge
}

async function completeKey(db, merchantId, key, status, body) {
    await db.query(
        \`UPDATE idempotency_keys
         SET status = 'completed', response_status = $3, response_body = $4
         WHERE merchant_id = $1 AND key = $2\`,
        [merchantId, key, status, body],
    );
}`, "src/idempotency/pgStore.js"),
        p("Khi việc giữ chỗ thất bại, hãy nạp hàng đang có và quyết định. Một response được phát lại nên giống từng byte với thứ bên gọi đầu tiên lẽ ra nhận được, kể cả status code - nhiều API còn thêm một header như `Idempotent-Replayed: true` để client và log phân biệt được."),
        callout("tip", "Truyền key xuống dịch vụ phía sau",
            "Phần lớn nhà cung cấp thanh toán nhận idempotency key của riêng họ. Hãy gửi một key suy ra từ key của bạn (ví dụ `pay:<merchant>:<key>`) trong lệnh gọi nhà cung cấp. Nếu tiến trình của bạn crash sau khi nhà cung cấp đã trừ tiền nhưng trước khi bạn lưu response, lần thử tiếp theo nhận lại lần trừ tiền ban đầu thay vì một lần thứ hai."),

        h2("4. Bản trùng lặp đang bay và key bị dùng lại"),
        p("Cú chạm hai lần trong sự cố không tới như một lần thử lại lịch sự sau response đầu tiên. Nó tới **trong lúc request đầu tiên vẫn đang trừ tiền**. Tại thời điểm đó chưa có response đã lưu nào để phát lại - chỉ có bản giữ chỗ `in_flight`. Có hai câu trả lời hợp lý:"),
        bullets([
            "**Từ chối nhanh**: trả lời `409 Conflict` (lựa chọn của Stripe) kèm một header `Retry-After`. Client thử lại sau một lát và nhận response được phát lại.",
            "**Chờ**: giữ bản trùng lặp cho tới khi request đầu tiên hoàn tất, rồi phát lại. Thân thiện hơn với client, nhưng nó chiếm một connection cho mỗi bản trùng lặp và cần một timeout.",
        ]),
        p("Dù theo cách nào, bản trùng lặp không bao giờ được bắt đầu một lần trừ tiền thứ hai - nên việc giữ chỗ phải diễn ra **trước** `await` đầu tiên của phần việc đắt đỏ, không phải sau nó."),
        h3("Cùng key, request khác"),
        p("Một key bị dùng lại với body khác là một bug của client - ví dụ, ứng dụng dùng lại key từ một lần checkout trước. Âm thầm phát lại response cũ sẽ báo cho khách hàng rằng một khoản thanh toán 95.000 đã thành công trong khi chỉ có một khoản 80.000 thành công. Hãy lưu một fingerprint của request và so sánh nó ở mỗi lần tra cứu:"),
        code("javascript", `
import { createHash } from "node:crypto";

function requestFingerprint(req) {
    // Canonical JSON for a flat body: sorted keys, so { a, b } and { b, a } hash the same.
    // (Nested bodies need a recursive canonicalizer such as RFC 8785 / JCS.)
    const body = JSON.stringify(req.body, Object.keys(req.body).sort());
    return createHash("sha256").update(\`\${req.method} \${req.path} \${body}\`).digest("hex");
}

// lookup: row.request_hash !== requestFingerprint(req)
//   -> 422 Unprocessable Entity { error: "IDEMPOTENCY_KEY_REUSED" }`),
        h3("Khi công việc thất bại"),
        p("Hãy quyết định kết cục nào là cuối cùng. Một thẻ bị từ chối hay `INSUFFICIENT_FUNDS` là một câu trả lời thật: lưu nó và phát lại nó. Một lần crash hay một `503` của nhà cung cấp **trước khi có gì bị trừ tiền** thì không: hãy xóa bản giữ chỗ để lần thử lại của client có thể chạy lại khoản thanh toán. Nếu không, key bị kẹt ở `in_flight` và khách hàng không bao giờ thanh toán được bằng nó."),
        challenge("chal_coding_nhp_202", "Giữ chỗ key một cách đồng bộ, trước khi bạn await fn(). Kiểm tra fingerprint trước trạng thái in-flight, và khi fn() throw thì chỉ gỡ bản giữ chỗ do chính bạn tạo."),

        h2("5. Giữ các key ở đâu"),
        p("Store trong bộ nhớ ở thử thách là logic đúng đặt ở sai chỗ: nó chỉ bảo vệ một tiến trình. Trong production, các key phải được mọi instance dùng chung."),
        h3("Phương án A - database, trong cùng transaction"),
        p("Giữ chỗ key, ghi payment và đánh dấu key đã hoàn tất bên trong một transaction. Ràng buộc unique làm cho việc giữ chỗ không có race, và transaction nghĩa là một lần crash không bao giờ có thể để lại một payment thiếu key của nó - hay một key đã hoàn tất thiếu payment của nó."),
        code("sql", `
BEGIN;
INSERT INTO idempotency_keys (merchant_id, key, request_hash, status)
VALUES ($1, $2, $3, 'in_flight');                 -- unique violation -> duplicate
INSERT INTO payments (order_id, charge_id, amount, currency) VALUES (...);
UPDATE idempotency_keys
SET status = 'completed', response_status = 201, response_body = $4
WHERE merchant_id = $1 AND key = $2;
COMMIT;`),
        p("Lệnh gọi tới nhà cung cấp bên ngoài không thể là một phần của transaction đó, đó là lý do bạn cũng truyền key cho nhà cung cấp và vì sao một hàng bị kẹt ở `in_flight` lâu hơn timeout của nhà cung cấp cần một job khôi phục đi hỏi nhà cung cấp xem chuyện gì đã xảy ra."),
        h3("Phương án B - Redis"),
        p("`SET idem:<merchant>:<key> <hash> NX PX 86400000` giữ chỗ một key trong chưa tới một mili giây và tự động cho nó hết hạn. Nó rất hợp với tần suất request rất cao, nhưng hãy nhớ điều nó không cho bạn: Redis không nằm trong transaction database của bạn, và một lần failover có thể làm mất các key vừa ghi. Với tiền, hãy giữ một ràng buộc ở database (ví dụ một `order_id` unique trên payments) làm tuyến phòng thủ cuối cùng."),
        h3("TTL"),
        p("Key không thể sống mãi, nhưng chúng phải sống lâu hơn mọi lần thử lại mà client còn có thể thực hiện: chính sách thử lại của ứng dụng, một người dùng mở lại màn hình checkout, một hàng đợi offline flush vào sáng hôm sau. 24 giờ là một mặc định phổ biến. Xóa các hàng hết hạn bằng một job chạy theo lịch (`DELETE ... WHERE created_at < now() - interval '24 hours'`)."),
        challenge("chal_quiz_nhp_203"),

        h2("6. Checklist"),
        bullets([
            "Mọi endpoint không idempotent có di chuyển tiền đều nhận một header `Idempotency-Key`, có phạm vi theo bên gọi.",
            "Client sinh key một lần cho mỗi payment intent và dùng lại nó cho mọi lần thử lại; không bao giờ theo từng lần thử HTTP.",
            "Giữ chỗ key một cách nguyên tử (ràng buộc unique hoặc `SET NX`) trước khi làm bất kỳ việc gì; lưu response cuối cùng và phát lại nó với cùng status.",
            "Bản trùng lặp đang bay nhận `409` (hoặc chờ); một key bị dùng lại với fingerprint khác nhận `422`.",
            "Nhả bản giữ chỗ khi công việc thất bại trước khi có gì được commit; lưu các thất bại tất định làm câu trả lời cuối cùng.",
            "Truyền key cho nhà cung cấp thanh toán, giữ một chốt chặn ở mức database cho tiền, và chỉ cho key hết hạn sau khoảng thời gian thử lại của client.",
        ]),
    ],
});
