// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Transactional outbox & consumer idempotent",
    description:
        "Một lần deploy khởi động lại service nạp tiền giữa COMMIT và publish, và 312 lần nạp tiền đã thanh toán không bao giờ tới được ví. Bạn sẽ sửa dual write bằng một transactional outbox và một relay, rồi làm cho consumer idempotent để cơ chế phân phối at-least-once không bao giờ cộng tiền vào một ví hai lần.",

    scenario: {
        role: "Lập trình viên backend, team sổ cái ví của một ví điện tử",
        problem:
            "Thứ Tư, 16:05. Một đợt rolling deploy khởi động lại service nạp tiền. 312 lần nạp tiền qua ngân hàng đã được commit trong PostgreSQL, nhưng các event WalletCredited vẫn còn trong bộ nhớ tiến trình và không bao giờ được publish: khách hàng đã trả tiền mà không thấy tiền đâu. Bản hotfix publish lại các event khi khởi động - và lần rebalance kế tiếp của Kafka consumer phân phối lại một batch, cộng tiền vào 57 ví hai lần. Bộ phận tài chính giờ phải đối soát cả tiền thiếu lẫn tiền bị nhân đôi.",
    },

    content: [
        h2("1. Sự cố"),
        p("Handler nạp tiền trông đúng khi review code: lưu lần nạp tiền, rồi báo cho wallet service về nó."),
        code("javascript", `
async function confirmTopup(db, kafka, topup) {
    await db.query(
        "INSERT INTO topups (id, wallet_id, amount, status) VALUES ($1, $2, $3, 'confirmed')",
        [topup.id, topup.walletId, topup.amount],
    );
    // <- a deploy, an OOM kill or a broker timeout here loses the event forever
    await kafka.send({
        topic: "wallet-events",
        messages: [{ key: topup.walletId, value: JSON.stringify({ type: "WalletCredited", ...topup }) }],
    });
}`, "src/topups/confirm.js"),
        p("Hai hệ thống được ghi, cái này sau cái kia, không có transaction nào bao trùm cả hai. Bất kỳ lần crash nào giữa hai lần ghi đều khiến chúng bất đồng với nhau - và ở phía consumer, việc broker phân phối lại sau một lần rebalance đã biến 'bản sửa' thành những lần cộng tiền hai lần. Cả hai nửa của sự cố có cùng một nguyên nhân gốc: code giả định rằng mỗi message xảy ra **đúng một lần**."),

        h2("2. Vấn đề dual write"),
        p("PostgreSQL và Kafka không thể commit cùng nhau. Dù bạn chọn thứ tự nào, vẫn còn lại một kiểu lỗi:"),
        bullets([
            "**Commit, rồi publish**: một lần crash sau `COMMIT` làm mất event. Lần nạp tiền tồn tại, ví không bao giờ được cộng tiền.",
            "**Publish, rồi commit**: một lần crash hay một vi phạm ràng buộc trước `COMMIT` để lại một event cho một lần nạp tiền không tồn tại. Ví được cộng số tiền chưa bao giờ tới.",
            "**Publish bên trong transaction**: broker không thể rollback, nên một lần rollback sau đó vẫn để event nằm ngoài kia. Bạn còn làm cho transaction chậm ngang với broker.",
        ]),
        p("Transaction phân tán (two-phase commit) giữa một database và một broker hiếm khi có sẵn, và khi có thì chậm và mong manh. Câu trả lời thực tế là thôi hẳn việc ghi vào hai hệ thống trong request."),
        challenge("chal_quiz_nhp_221"),

        h2("3. Bảng outbox"),
        p("Ghi event **vào cùng database, trong cùng transaction**, với thay đổi nghiệp vụ. Hoặc cả hai hàng cùng commit hoặc không hàng nào commit - dual write trở thành một lần ghi duy nhất."),
        code("sql", `
CREATE TABLE outbox (
    id            bigserial   PRIMARY KEY,         -- also the publish order
    message_id    uuid        NOT NULL UNIQUE,     -- stable id the consumer deduplicates on
    aggregate_id  text        NOT NULL,            -- walletId: the ordering / partition key
    type          text        NOT NULL,
    payload       jsonb       NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    published_at  timestamptz
);
CREATE INDEX outbox_unpublished ON outbox (id) WHERE published_at IS NULL;`),
        code("javascript", `
import { randomUUID } from "node:crypto";

async function confirmTopup(pool, topup) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        await client.query(
            "INSERT INTO topups (id, wallet_id, amount, status) VALUES ($1, $2, $3, 'confirmed')",
            [topup.id, topup.walletId, topup.amount],
        );
        await client.query(
            "INSERT INTO outbox (message_id, aggregate_id, type, payload) VALUES ($1, $2, 'WalletCredited', $3)",
            [randomUUID(), topup.walletId, { topupId: topup.id, walletId: topup.walletId, amount: topup.amount }],
        );
        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}`, "src/topups/confirm.js"),
        flow("outbox", {
            alt: "API nạp tiền ghi lần nạp tiền và một hàng outbox trong một transaction PostgreSQL. Một relay poll outbox và publish lên Kafka với key là walletId. Wallet consumer insert vào processed_messages và cập nhật ví trong một transaction.",
            caption: "Hai transaction, mỗi bên broker một cái. Relay ở giữa có thể publish một event nhiều hơn một lần.",
            poster: "outbox-relay-consumer",
            text: {
                title: "Từ dual write tới outbox",
                "nodes.client": "Khách hàng",
                "steps.0.caption": "Thiết kế ban đầu: API ghi vào PostgreSQL, rồi tự publish event sang Kafka.",
                "steps.1.caption": "Một khách hàng nạp 200.000đ.", "steps.1.effect": "nhận request",
                "steps.2.caption": "API kiểm tra lần nạp tiền.", "steps.2.effect": "đang xử lý",
                "steps.3.caption": "API insert lần nạp tiền và commit.",
                "steps.4.caption": "Một lần deploy khởi động lại service giữa COMMIT và publish. Event bị mất: khách đã trả tiền mà ví không bao giờ được cộng.", "steps.4.effect": "service bị restart",
                "steps.5.caption": "Cách sửa: API không còn ghi vào Kafka.",
                "steps.6.caption": "Thêm bảng outbox trong cùng database, và một relay đọc bảng đó.",
                "steps.7.caption": "Khách hàng nạp tiền lần nữa.", "steps.7.effect": "nhận request",
                "steps.8.caption": "Một transaction: INSERT vào topups và INSERT vào outbox. Cả hai hàng cùng commit hoặc cùng không.", "steps.8.effect": "commit cả hai hàng",
                "steps.9.caption": "API trả lời khách hàng. Kafka chưa tham gia.",
                "steps.10.caption": "Relay chạy theo timer và hỏi database các hàng chưa publish.", "steps.10.effect": "đang poll outbox",
                "steps.11.caption": "Relay nhận hàng outbox.", "steps.11.effect": "1 hàng outbox",
                "steps.12.caption": "Relay publish WalletCredited, key là walletId.", "steps.12.effect": "đã vào hàng đợi",
                "steps.13.caption": "Wallet consumer nhận event.", "steps.13.effect": "đang xử lý",
                "steps.14.caption": "Consumer cộng tiền vào ví. Dù service chết ở bất kỳ lúc nào, event vẫn còn trong outbox.", "steps.14.effect": "ví +200.000",
            },
        }),

        h2("4. Relay: at-least-once, theo thứ tự"),
        p("Một vòng lặp riêng (**relay**) đọc các hàng chưa publish, publish chúng và đánh dấu chúng là đã publish. Nó có thể chạy bên trong cùng service hoặc như một tiến trình riêng:"),
        code("javascript", `
async function relayBatch(pool, producer) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const { rows } = await client.query(
            \`SELECT id, message_id, aggregate_id, type, payload
             FROM outbox
             WHERE published_at IS NULL
             ORDER BY id
             LIMIT 100
             FOR UPDATE SKIP LOCKED\`,
        );
        if (rows.length > 0) {
            await producer.send({
                topic: "wallet-events",
                messages: rows.map((row) => ({
                    key: row.aggregate_id,                        // same wallet -> same partition
                    headers: { "message-id": row.message_id },
                    value: JSON.stringify({ type: row.type, ...row.payload }),
                })),
            });
            await client.query("UPDATE outbox SET published_at = now() WHERE id = ANY($1)", [rows.map((r) => r.id)]);
        }
        await client.query("COMMIT");
        return rows.length;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}`, "src/outbox/relay.js"),
        p("Hãy nhìn vào khoảng hở giữa `producer.send()` và lệnh `UPDATE`. Nếu relay chết ở đó, Kafka đã có các message nhưng các hàng vẫn ở trạng thái chưa publish, và lần chạy kế tiếp gửi chúng lần nữa. Outbox biến 'thỉnh thoảng bị mất' thành **at-least-once**: không có gì bị mất, nhưng bản trùng lặp là chuyện bình thường, không phải ngoại lệ."),
        h3("Thứ tự theo từng aggregate"),
        p("Consumer thường cần các event của **một ví** theo đúng thứ tự (cộng tiền trước lần trừ tiền tiêu số tiền đó); event của các ví khác nhau có thể được xử lý song song. Bạn có được điều đó bằng cách publish theo thứ tự `id` của outbox với id của ví làm message key: Kafka giữ thứ tự trong một partition, và một key luôn ánh xạ tới một partition."),
        callout("warning", "Relay chạy song song có thể đảo thứ tự",
            "SKIP LOCKED cho phép nhiều relay dùng chung bảng, nhưng khi đó hai relay có thể publish các event của cùng một ví sai thứ tự. Nếu thứ tự theo từng aggregate quan trọng, hãy chạy một relay hoạt động duy nhất (bầu leader hoặc một advisory lock), hoặc shard các relay theo aggregate. Change data capture (ví dụ Debezium đọc WAL của PostgreSQL) là một relay thay thế giữ nguyên thứ tự commit mà không cần poll."),
        p("Hãy vận hành outbox như bất kỳ hàng đợi nào: cảnh báo theo tuổi của hàng chưa publish lâu nhất, và xóa các hàng đã publish sau một thời hạn lưu giữ để bảng luôn nhỏ."),
        challenge("chal_quiz_nhp_223"),

        h2("5. Consumer idempotent"),
        p("Vì việc phân phối là at-least-once, consumer là nơi 'exactly once' cuối cùng mới đạt được - dưới dạng **tác động exactly-once**. Consumer ghi lại mọi message id mà nó đã áp dụng, và bản ghi đó được ghi **trong cùng transaction với side effect**:"),
        code("sql", `
CREATE TABLE processed_messages (
    consumer      text        NOT NULL,      -- several consumers may read the same topic
    message_id    uuid        NOT NULL,
    processed_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (consumer, message_id)
);

BEGIN;
INSERT INTO processed_messages (consumer, message_id)
VALUES ('wallet-credit', $1)
ON CONFLICT DO NOTHING;                 -- 0 rows: already applied -> ROLLBACK, ack, stop
UPDATE wallets SET balance = balance + $3 WHERE id = $2;
COMMIT;                                 -- ack the message only after this succeeds`),
        p("Ba chi tiết gánh toàn bộ sự bảo đảm:"),
        numbered([
            "**Primary key quyết định, không phải một SELECT trước đó.** Hai lần phân phối chạy cùng lúc đều có thể thấy 'chưa xử lý'. Chỉ một trong hai insert được hàng; INSERT của bên kia chờ rồi báo một xung đột.",
            "**Cùng transaction với side effect.** Đánh dấu một message là đã xử lý trong commit riêng của nó rồi mới cộng tiền nghĩa là một lần cộng tiền thất bại được ghi nhớ là đã xong - tiền âm thầm biến mất.",
            "**Ack sau commit, và cứ để thất bại là thất bại.** Nếu transaction throw, đừng ack message; broker phân phối lại nó và lần thử lại chạy từ một trạng thái sạch, đã rollback.",
        ]),
        challenge("chal_fix_nhp_222", "Dùng boolean do insertProcessed trả về làm quyết định khử trùng lặp duy nhất, và chạy nó trong cùng db.transaction() với lần cộng tiền. Hãy để lỗi lan truyền ra ngoài."),
        callout("tip", "Khi side effect không nằm trong database của bạn",
            "Nếu consumer gọi một API bên ngoài thay vì cập nhật một bảng cục bộ, bạn không thể dùng chung một transaction với nó. Hãy truyền message id làm idempotency key của API đó (bài 2.1) để một lần phân phối lại phát lại kết quả đầu tiên thay vì lặp lại tác động."),

        h2("6. Checklist"),
        bullets([
            "Không bao giờ ghi vào database và broker trong cùng một đường xử lý request; thay vào đó hãy ghi một hàng outbox trong transaction nghiệp vụ.",
            "Cấp cho mọi event một message id ổn định ngay lúc tạo và mang nó trong một header.",
            "Relay theo thứ tự outbox với id của aggregate làm message key; tránh relay song song khi thứ tự theo từng aggregate quan trọng.",
            "Coi việc phân phối là at-least-once ở mọi nơi: relay crash, các lần thử lại và consumer rebalance đều sinh ra bản trùng lặp.",
            "Consumer insert vào `processed_messages` (message id unique) trong cùng transaction với side effect, và chỉ ack sau commit.",
            "Giám sát hàng outbox chưa publish lâu nhất và dọn các hàng đã publish cùng các id đã xử lý cũ theo lịch.",
        ]),
    ],
});
