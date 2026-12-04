// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Race condition khi thanh toán & distributed lock",
    description:
        "Hai khoản thanh toán chạm vào cùng một ví điện tử cùng một lúc và cả hai đều được duyệt. Bạn sẽ tái hiện lỗi chi tiêu hai lần, thấy vì sao một tiến trình Node.js single-thread vẫn bị race, rồi sửa nó bằng cập nhật nguyên tử và một Redis lock do chính bạn viết.",

    scenario: {
        role: "Lập trình viên backend, team thanh toán của một ví điện tử",
        problem:
            "Thứ Sáu, 21:04. Một khách hàng có 100.000 trong wallet-42 chạm hai lần liên tiếp vào \"Pay\" cho một đơn thanh toán 80.000. Hai request POST /payments tới API cách nhau 3 ms. Cả hai đều được duyệt, người bán nhận 160.000, và ví kết thúc ở 20.000 thay vì từ chối khoản thanh toán thứ hai. Bộ phận tài chính muốn biết làm sao số tiền không tồn tại lại tiêu được - và muốn chuyện này không bao giờ lặp lại.",
    },

    environmentSetup: {
        setupSteps: [
            { label: "Giải nén dự án khởi đầu và khởi động Redis", command: "docker compose up -d" },
            { label: "Cài đặt các dependency (Node.js 20+)", command: "npm install" },
            { label: "Khởi động wallet API với lock đang tắt", command: "npm start" },
            { label: "Ở terminal thứ hai, bắn hai khoản thanh toán 80.000 đồng thời", command: "npm run attack" },
            { label: "Sau khi cài đặt src/lock.js, khởi động lại với lock đang bật", command: "npm run start:locked" },
            { label: "Tấn công lần nữa với 10 khoản thanh toán đồng thời", command: "npm run attack -- 10" },
        ],
    },

    content: [
        h2("1. Sự cố"),
        p("Không có gì crash, không có lỗi nào được ghi log và mọi response đều là `200 OK` sạch sẽ. Bug chỉ lộ ra trong sổ cái: hai lần duyệt, mỗi lần 80.000, trên một ví chỉ có 100.000. Đây là loại bug khó bắt nhất khi review - mỗi request, đọc riêng lẻ, đều đúng."),
        p("Handler thanh toán trong dự án khởi đầu trông hợp lý:"),
        code("javascript", `
async function debit(walletId, amount) {
    const wallet = await repo.findById(walletId);
    if (wallet.balance < amount) {
        return { status: 409, body: { error: "INSUFFICIENT_FUNDS" } };
    }

    await repo.save({ ...wallet, balance: wallet.balance - amount });
    return { status: 200, body: { ok: true, balance: wallet.balance - amount } };
}`, "src/server.js"),
        p("Chạy bài lab (xem **Thực hành trên máy của bạn** ở trên). Khi lock đang tắt, `npm run attack` in ra đại loại như:"),
        code("bash", `
approved 2 x 80000 = 160000, wallet balance now 20000
DOUBLE SPEND: more money approved than the wallet held.`),
        callout("warning", "Bug về tính đúng đắn, không phải bug hiệu năng",
            "Thêm server, cache hay thử lại làm chuyện này tệ hơn chứ không tốt hơn: các lần thử lại và các cú chạm hai lần chính là thứ tạo ra những request đồng thời cho cùng một ví."),

        h2("2. Vì sao một thread duy nhất vẫn bị race"),
        p("Node.js chạy JavaScript của bạn trên một thread, nên hai dòng không bao giờ thực thi cùng một khoảnh khắc. Nhưng mỗi `await` trả quyền điều khiển về cho event loop. Trong lúc request A chờ database, request B chạy - và đọc đúng số dư mà A vừa đọc."),
        image("race-timeline", {
            alt: "Dòng thời gian của hai khoản thanh toán đồng thời: cả hai đọc số dư 100.000, cả hai qua được phép kiểm tra, cả hai ghi 20.000; một lần trừ tiền bị mất.",
            caption: "Cả hai request đều đọc trước khi bên nào kịp ghi. Lần ghi thứ hai âm thầm ghi đè lần thứ nhất.",
        }),
        p("Hai pattern gây ra gần như mọi race thuộc loại này:"),
        bullets([
            "**Check-then-act**: quyết định (`balance >= amount`) dựa trên một giá trị có thể thay đổi trước khi bạn hành động theo nó.",
            "**Read-modify-write**: giá trị mới được tính trong bộ nhớ của ứng dụng rồi ghi ngược lại, ghi đè bất cứ điều gì đã xảy ra ở giữa.",
        ]),
        p("Khoảng hở giữa lần đọc và lần ghi là **critical section**. Tính đúng đắn đòi hỏi rằng, với một ví, chỉ có một request ở bên trong nó tại một thời điểm."),
        challenge("chal_quiz_nhp_101"),

        h2("3. Tính nguyên tử: một bước không thể chia nhỏ"),
        p("Một thao tác là **nguyên tử** khi không ai có thể quan sát hay chen vào các trạng thái trung gian của nó. Có ba cách phổ biến để làm cho việc trừ tiền trở nên nguyên tử, từ được ưu tiên nhất đến ít được ưu tiên nhất."),

        h3("Phương án A - để database làm phép kiểm tra"),
        p("Chuyển phép kiểm tra vào trong lệnh ghi. Database đánh giá điều kiện và áp dụng cập nhật trong một bước, nên không có khoảng hở nào cả:"),
        code("sql", `
UPDATE wallets
SET balance = balance - $1
WHERE id = $2 AND balance >= $1
RETURNING balance;`),
        p("Không có hàng nào trả về nghĩa là không đủ tiền (hoặc không có ví đó). Đây là bản sửa rẻ nhất và vững nhất mỗi khi toàn bộ quyết định nằm gọn trong một câu lệnh."),

        h3("Phương án B - lock hàng bên trong một transaction"),
        p("Khi quyết định cần nhiều logic hơn (hạn mức, quy tắc chống gian lận, nhiều bảng), `SELECT ... FOR UPDATE` bên trong một transaction khiến các transaction khác phải chờ hàng đó cho tới khi bạn commit."),
        code("sql", `
BEGIN;
SELECT balance FROM wallets WHERE id = $1 FOR UPDATE;
-- application checks limits, fraud rules ...
UPDATE wallets SET balance = balance - $2 WHERE id = $1;
COMMIT;`),

        h3("Phương án C - một lock trong ứng dụng"),
        p("Đôi khi critical section không nằm trong một database duy nhất: một lệnh gọi tới nhà cung cấp thanh toán, một cache cộng với một database, một file. Khi đó bạn tự tuần tự hóa các request bằng một lock gắn với key của tài nguyên, ví dụ `withLock(walletId, fn)`."),
        p("Một lock chỉ bảo vệ phần việc hoàn tất **trước khi lock được nhả**. `withLock` nhả lock khi promise do `fn` trả về settle - nên mọi thứ trong critical section phải là một phần của promise đó."),
        code("javascript", `
// Wrong: fn returns before the write happens. The lock is released
// while the read/write chain is still running in the background.
await locks.withLock(key, async () => {
    loadProfile(id).then((profile) => saveProfile(applyChanges(profile)));
});

// Right: every step is awaited inside fn, so the lock is held until the write is done.
await locks.withLock(key, async () => {
    const profile = await loadProfile(id);
    await saveProfile(applyChanges(profile));
});`),
        callout("error", "Floating promise phá vỡ tính nguyên tử",
            "Một promise được tạo ra nhưng không được await cũng không được return là một promise 'floating'. Bên trong một lock, nó âm thầm thoát khỏi critical section. Trong dự án TypeScript, hãy bật lint rule @typescript-eslint/no-floating-promises; trong JavaScript thuần, hãy review mọi .then() bên trong callback của lock hay transaction."),
        challenge("chal_fix_nhp_102"),

        h2("4. Từ một tiến trình tới nhiều tiến trình: một Redis lock"),
        p("Một lock trong bộ nhớ hoạt động với một tiến trình Node.js. Trong production, API chạy thành nhiều instance sau một load balancer, và hai cú chạm có thể rơi vào hai instance khác nhau. Lock phải nằm ở nơi mà mọi instance đều thấy được: Redis là lựa chọn thường gặp."),
        p("Lấy lock là một lệnh nguyên tử duy nhất:"),
        code("bash", `
SET lock:wallet:wallet-42 3f1c9a... NX PX 5000   # OK    -> acquired
SET lock:wallet:wallet-42 9b2e41... NX PX 5000   # (nil) -> someone else holds it`),
        bullets([
            "`NX` - chỉ set key nếu nó chưa tồn tại: đúng một bên gọi thắng.",
            "`PX 5000` - key hết hạn sau 5 giây, nên một bên giữ lock đã crash không thể chặn ví mãi mãi.",
            "Giá trị là một **token ngẫu nhiên** chỉ thuộc về lần lấy lock này. Lát nữa bạn sẽ thấy vì sao.",
        ]),
        flow("lock", {
            alt: "Hai instance API gửi SET NX PX cho cùng một key của ví tới một Redis. API A nhận OK, chạy lệnh trừ tiền rồi nhả lock; API B nhận nil và trả về 409.",
            caption: "Mỗi key một bên thắng. Bên thua thất bại nhanh với 409 PAYMENT_IN_PROGRESS thay vì chờ.",
            poster: "redis-lock-flow",
            text: {
                "title": "Hai request, một Redis lock",
                "steps.0.caption": "Khách hàng bấm Pay hai lần trên wallet-42. Hai request rơi vào hai instance API khác nhau, và cả hai dùng chung một Redis.",
                "steps.1.caption": "API A chạy SET lock:wallet:wallet-42 với một token ngẫu nhiên, NX và PX 5000. Redis trả về OK: API A giữ lock.",
                "steps.1.effect": "OK, đã set key",
                "steps.2.caption": "API B gửi cùng lệnh SET. Key đã tồn tại, Redis trả về nil, và API B thất bại nhanh với 409 thay vì chờ.",
                "steps.3.caption": "API A là bên duy nhất trong critical section và chạy lệnh trừ tiền.",
                "steps.3.effect": "trừ 80.000",
                "steps.4.caption": "API A nhả lock, kiểm tra token của mình trước. Nếu không nhả, key vẫn hết hạn sau 5 giây.",
                "steps.4.effect": "đã nhả lock",
            },
        }),
        p("TTL là một lưới an toàn, và nó có cái giá của nó. Hãy nghĩ xem chuyện gì xảy ra khi một bên giữ lock chạy chậm hơn TTL của nó."),
        challenge("chal_quiz_nhp_103"),

        h3("Chỉ nhả thứ bạn sở hữu"),
        p("Một lệnh `DEL` trần xóa key bất kể ai đang giữ nó lúc này. Việc nhả lock phải kiểm tra token và xóa trong một bước nguyên tử - trong Redis, điều đó nghĩa là một Lua script nhỏ, chạy mà không bị ngắt quãng:"),
        code("lua", `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0`, "release.lua"),
        p("Với ioredis, chạy nó bằng `redis.eval(RELEASE_SCRIPT, 1, key, token)`: nó trả về `1` khi bạn vẫn sở hữu lock và `0` khi lock đã hết hạn hoặc đã bị bên khác lấy mất."),
        callout("tip", "Hình dạng của một lock API tốt",
            "acquire(key, ttlMs) trả về một token hoặc null - không bao giờ throw cho trường hợp 'đã có bên giữ'. release(key, token) trả về một boolean. Luôn nhả lock trong khối finally, và coi một lần release trả về false là tín hiệu cho thấy critical section của bạn chạy lâu hơn TTL."),
        challenge("chal_coding_nhp_104", "Sinh token bên trong acquire (một lần cho mỗi lệnh gọi), không phải một lần cho mỗi đối tượng lock. Việc nhả lock phải đi qua thao tác compare-and-delete nguyên tử, không bao giờ là một lệnh xóa trần."),
        p("Giờ hãy cài đặt chính điều đó thật sự trong `src/lock.js` của dự án khởi đầu, khởi động lại bằng `npm run start:locked` và tấn công với 10 khoản thanh toán đồng thời: đúng một khoản thanh toán 80.000 được duyệt, số còn lại nhận `409`."),

        h2("5. Khi TTL ngắn hơn công việc"),
        p("Một lock có TTL là một **lease**, không phải một sự bảo đảm. Một lần GC dừng lâu, một lệnh gọi nhà cung cấp chậm hay một lần phân vùng mạng có thể kéo dài hơn nó. Bên giữ lock tỉnh dậy, vẫn tin rằng mình sở hữu lock, và vẫn cứ ghi."),
        image("ttl-expiry-hazard", {
            alt: "Bên giữ lock A dừng quá TTL của nó, B lấy được lock, rồi A chạy tiếp và ghi dữ liệu cũ đè lên cập nhật của B.",
            caption: "Phép kiểm tra token bảo vệ key của lock. Nó không ngăn A ghi vào database sau khi lease của A đã hết hạn.",
        }),
        p("Phòng thủ nhiều lớp:"),
        numbered([
            "**Giữ lại chốt chặn ở database.** Ngay cả khi có Redis lock, hãy ghi bằng câu lệnh có điều kiện `UPDATE ... WHERE balance >= $1`. Lock giảm tranh chấp; database giữ bất biến.",
            "**Fencing token.** Cấp cho mỗi lần lấy lock một con số tăng đơn điệu (ví dụ `INCR lock:wallet:42:fence`) và để tầng lưu trữ từ chối các lần ghi mang con số cũ hơn con số gần nhất mà nó đã chấp nhận.",
            "**Idempotency key.** Client gửi một header `Idempotency-Key` cho mỗi lần thanh toán. Server lưu kết quả đầu tiên dưới key đó và trả lại nó cho mọi lần thử lại hay cú chạm hai lần - request thứ hai không bao giờ trở thành một khoản thanh toán thứ hai.",
        ]),
        callout("info", "Còn Redlock thì sao?",
            "Redlock lấy lock trên đa số các node Redis độc lập để sống sót qua việc một node hỏng. Nó vẫn dựa vào các giả định về thời gian, nên nó không loại bỏ nhu cầu về fencing token hay một chốt chặn ở mức database cho tiền."),

        h2("6. Checklist"),
        bullets([
            "Tìm mọi check-then-act và read-modify-write trên trạng thái dùng chung; mỗi `await` bên trong nó là một khoảng hở cho request khác.",
            "Ưu tiên một câu lệnh có điều kiện duy nhất trong database; dùng `SELECT ... FOR UPDATE` khi quyết định cần nhiều logic hơn.",
            "Bên trong callback của lock hay transaction, hãy await hoặc return mọi promise - không có `.then()` floating.",
            "Distributed lock: `SET key <random token> NX PX <ttl>`, nhả bằng một thao tác compare-and-delete nguyên tử, luôn trong `finally`.",
            "Chọn TTL cao hơn hẳn p99 của critical section và ghi log khi release trả về false.",
            "Tiền vẫn cần một chốt chặn ở database, và các lần thử lại của client cần idempotency key.",
        ]),
    ],
});
