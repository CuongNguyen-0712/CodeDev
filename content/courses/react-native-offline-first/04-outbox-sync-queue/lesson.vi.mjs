// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Hàng đợi outbox với retry và backoff",
    description:
        "Vòng lặp đồng bộ đầu tiên của ứng dụng shipper đếm tiền mặt hai lần sau những câu trả lời bị mất, dội request vào api trong một sự cố ngừng dịch vụ và gửi một lần hoàn tất trước lần lấy hàng mà nó phụ thuộc. Học pattern outbox trên điện thoại: có thứ tự theo từng đơn giao, có key để lặp lại an toàn, thử lại với exponential backoff có mức trần và tôn trọng Retry-After, và thất bại ầm ĩ khi api từ chối hẳn.",

    scenario: {
        role: "Lập trình viên mobile tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Các action của shipper giờ đi vào một bảng outbox local. Vòng lặp gửi chúng đi chạy tốt khi mạng tốt, nhưng nhóm tài chính tìm thấy các bút toán tiền mặt trùng lặp, nhóm api thấy 40 request mỗi giây từ một điện thoại trong một sự cố, và một số đơn giao kết thúc ở trạng thái \"hoàn tất bị từ chối\".",
    },

    content: [
        h2("Bối cảnh"),
        p("Vòng lặp flush đầu tiên và những gì ba nhóm đã báo cáo:"),
        code("ts", `
export async function flushOutbox() {
  for (const entry of await outbox.pending()) {
    try {
      await api.send({ kind: entry.kind, deliveryId: entry.deliveryId, payload: entry.payload });
      await outbox.remove(entry.id);
    } catch {
      await outbox.bumpAttempts(entry.id); // retried on the next flush, 5 s later
    }
  }
}`, "src/sync/flushOutbox.ts"),
        code("text", `
finance   d-8812  cash 185000 VND booked twice (12:41:09 and 12:41:31)
api       503 incident 14:02-14:09: phone c-204 sent 4,800 requests, one every 5 s per entry, no backoff
support   d-9120  "complete" rejected 409 (delivery not picked up): the pickup was still retrying behind it`, "incident notes"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Outbox là nguồn dữ liệu gốc của shipper cho tới khi được ack.** Mỗi action là một hàng được ghi trong cùng transaction SQLite với thay đổi local; chỉ một câu trả lời xác nhận từ api mới xóa nó.",
            "**Thứ tự quan trọng theo từng entity, không phải toàn cục.** \"pickup A\" phải tới api trước \"complete A\", nhưng đơn giao B không cần chờ A. Khi một entry phải chờ (chưa tới hạn, hoặc đã thất bại), mọi entry sau đó của cùng đơn giao cũng chờ theo.",
            "**Lặp lại phải vô hại.** Id của hàng được đặt vào header `Idempotency-Key` ở mọi lần thử. Nếu api đã lưu action nhưng câu trả lời bị mất, lần thử lại nhận về câu trả lời đầu tiên thay vì một bút toán tiền mặt thứ hai.",
            "**Phân loại câu trả lời.** 2xx: xong. 408, 429, 5xx: tạm thời, thử lại sau. Các 4xx khác: api sẽ không bao giờ chấp nhận nó ở dạng hiện tại (lỗi validate, xung đột trạng thái 409): ngừng thử lại, cho shipper thấy nó, và giữ lại các action sau đó của đơn giao ấy. Không có câu trả lời nào: điện thoại đang offline; dừng lần flush này.",
            "**Backoff, có mức trần, và lắng nghe server.** Khoảng chờ = min(1 s x 2^(attempts-1), 60 s), và không bao giờ nhỏ hơn `Retry-After`. Code production thêm jitter để một nghìn điện thoại vừa ra khỏi cùng một sự cố ngừng dịch vụ không thử lại trong cùng một giây.",
            "**Flush theo trigger, không phải trong một vòng lặp chạy liên tục.** Cứ vài giây một lần khi ứng dụng ở foreground, khi NetInfo báo có thay đổi, và khi ứng dụng quay lại foreground. NetInfo ở đây chỉ đánh thức vòng lặp; nó không bao giờ quyết định có gửi hay không.",
        ]),

        h2("Áp dụng vào dự án"),
        code("ts", `
const MAX_BACKOFF_MS = 60_000;

export async function flushOutbox(now = Date.now()) {
  const waiting = new Set<string>();
  for (const entry of await outbox.pending()) {           // ORDER BY created_at
    if (waiting.has(entry.deliveryId) || entry.nextAttemptAt > now) {
      waiting.add(entry.deliveryId);
      continue;
    }
    const answer = await api.send(entry, { idempotencyKey: entry.id, timeoutMs: 15_000 });
    if (answer === "network-error") return;
    if (answer.status < 300) { await outbox.remove(entry.id); continue; }
    if (answer.status === 408 || answer.status === 429 || answer.status >= 500) {
      const attempts = entry.attempts + 1;
      const backoff = Math.min(1000 * 2 ** (attempts - 1), MAX_BACKOFF_MS);
      const wait = Math.max(backoff * (0.5 + Math.random() / 2), (answer.retryAfter ?? 0) * 1000);
      await outbox.update(entry.id, { attempts, nextAttemptAt: now + wait });
      waiting.add(entry.deliveryId);
      continue;
    }
    await outbox.markFailed(entry.id, \`HTTP \${answer.status}\`);
    waiting.add(entry.deliveryId);
  }
}`, "src/sync/flushOutbox.ts"),
        code("ts", `
useEffect(() => {
  const timer = setInterval(() => flushOutbox(), 5_000);
  const net = NetInfo.addEventListener(() => flushOutbox());           // a wake-up, not a gate
  const app = AppState.addEventListener("change", (s) => s === "active" && flushOutbox());
  return () => { clearInterval(timer); net(); app.remove(); };
}, []);`, "app/_layout.tsx"),
        callout("info", "Mỗi lúc một lần flush",
            "Ba trigger có thể kích hoạt cùng lúc. Hãy đặt chốt chặn cho `flushOutbox` bằng một cờ báo đang flush (in-flight flag) (hoặc một promise bạn trả về cho các bên gọi đến sau) để hai vòng lặp không bao giờ gửi cùng một entry cùng lúc; idempotency key sẽ cứu được dữ liệu, nhưng không cứu được rate limit của api."),

        h2("Kiểm chứng"),
        code("bash", `
# simulate a lost answer: the staging api's fault proxy drops the response after saving
curl -X POST https://staging.ricerocket.vn/_faults -d '{"path":"/deliveries/*/complete","mode":"drop-response","times":1}'
# complete a delivery in the app: first attempt times out, the retry 5 s later gets 200
# finance export for that delivery shows ONE cash entry
# then a 503 window:
curl -X POST https://staging.ricerocket.vn/_faults -d '{"path":"/deliveries/*","mode":"503","seconds":120}'
# api access log for the phone: retries at roughly 1, 2, 4, 8, 16, 32, 60, 60 s`, "terminal"),
        p("Endpoint `_faults` là fault proxy chỉ có ở staging của Rice Rocket; bất kỳ proxy nào có thể làm rơi response hoặc trả về 503 (Toxiproxy, một mock server) đều hoạt động theo cùng cách."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Thử lại các lần từ chối mãi mãi.** Một 400 hay 409 được thử lại mỗi phút sẽ không bao giờ thành công và chặn các action tiếp theo của shipper cho đơn giao đó. Hãy kiểm tra bảng outbox để tìm các entry có nhiều lần thử và một status 4xx.",
            "**Một hàng đợi toàn cục.** Dừng mọi thứ phía sau một entry bị kẹt sẽ đóng băng cả ngày làm việc của shipper. Hãy giữ lại theo từng đơn giao; để các đơn giao khác tiếp tục.",
            "**Xóa hàng trước khi có câu trả lời.** Xóa entry khi request bắt đầu sẽ làm mất action nếu ứng dụng chết giữa request. Chỉ xóa nó sau một 2xx.",
        ]),

        p("Giờ hãy viết phần flush. Trình soạn thảo bắt đầu từ `flushOutbox` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại các sai sót của phiên bản đầu tiên. Chạy code phát lại một lần mất sóng ở tầng hầm, một câu trả lời bị mất, một cơn bão 503 và một 429 trên một api mô phỏng, rồi in ra những gì api đã lưu, sổ cái tiền mặt và mọi request."),
        challenge("chal_coding_rno_142"),
    ],
});
