// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Delta sync bằng cursor",
    description:
        "Ứng dụng shipper của Rice Rocket tải về mọi đơn giao ở mỗi lần mở lại, rồi chuyển sang \"các thay đổi kể từ đồng hồ của tôi\" và bắt đầu bỏ sót cập nhật cũng như giữ lại các đơn đã bị hủy. Học delta sync với một cursor do server cấp: lấy từng trang cho tới hết, tombstone cho các lần xóa, cursor được lưu trong cùng transaction với các hàng, và một lần đồng bộ lại toàn bộ khi cursor quá cũ.",

    scenario: {
        role: "Lập trình viên mobile của ứng dụng shipper Rice Rocket (React Native, Expo)",
        problem:
            "Shipper mở ứng dụng hàng chục lần mỗi ca, thường là trên 3G. Việc tải toàn bộ các đơn giao của họ mất nhiều giây và ngốn dữ liệu di động; phiên bản delta đầu tiên thì nhanh nhưng sai: một số thay đổi status không bao giờ tới nơi, và các đơn giao bị bộ phận điều phối hủy vẫn nằm trong danh sách của shipper.",
    },

    content: [
        h2("Bối cảnh"),
        p("Phiên bản delta đầu tiên yêu cầu mọi thứ được cập nhật sau thời điểm đồng bộ gần nhất, đọc từ đồng hồ của điện thoại:"),
        code("ts", `
const since = await kv.get("lastSyncAt");             // the phone's clock at the last sync
const res = await fetch(\`\${API}/deliveries?updatedSince=\${since}\`);
const { deliveries } = await res.json();
await upsertAll(deliveries);
await kv.set("lastSyncAt", new Date().toISOString());`, "src/sync/deliveries.ts (v2.1)"),
        bullets([
            "Một shipper có điện thoại chạy nhanh 4 phút không bao giờ nhận được các thay đổi status diễn ra trong 4 phút đó.",
            "Hai đơn hàng được cập nhật trong cùng mili giây với lần đồng bộ gần nhất đã bị bỏ qua: request tiếp theo hỏi `> since`.",
            "Các đơn giao bị bộ phận điều phối hủy đơn giản là vắng mặt trong câu trả lời, nên chúng nằm lại trên điện thoại mãi mãi.",
            "Ứng dụng bị kill giữa `upsertAll` và `kv.set` vài lần mỗi ngày; lần đồng bộ tiếp theo tải lại đúng các hàng đó, chuyện này vô hại, nhưng nếu theo thứ tự ngược lại thì nó hẳn đã bỏ qua chúng.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Server nắm vị trí.** Server giữ một change log (mỗi thay đổi nhận một số thứ tự tăng dần) và trả về một `nextCursor` mờ kèm mỗi trang. Ứng dụng lưu cursor và gửi nó trở lại; nó không bao giờ so sánh đồng hồ của mình với đồng hồ của server.",
            "**Xóa cũng là thay đổi.** Một đơn giao bị hủy hoặc được phân công lại quay về dưới dạng một tombstone `{ id, deleted: true }` để điện thoại có thể xóa nó. Một truy vấn trên các hàng hiện tại không thể cho bạn biết cái gì đã biến mất.",
            "**Lấy từng trang cho tới khi `hasMore` là false.** Server đặt trần cho một trang (ở đây là 100); một shipper vừa ra khỏi vùng mất sóng có thể cần nhiều trang trong một lần đồng bộ.",
            "**Các hàng và cursor trong một transaction.** Hãy ghi các upsert của một trang, các lần xóa của nó và cursor của nó trong cùng transaction SQLite. Nếu ứng dụng chết giữa chừng, không gì trong đó nằm trên đĩa và lần khởi động tiếp theo hỏi lại đúng trang đó; áp dụng một trang hai lần là vô hại vì mỗi thay đổi mang theo toàn bộ hàng và phiên bản của nó.",
            "**Một cursor có thể hết hạn.** Server nén log của nó; một điện thoại offline nhiều tuần nhận về 410 Gone. Khi đó ứng dụng xóa bản sao của mình và tải toàn bộ một lần, từ một cursor null.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Phía server là một endpoint trên change log (`GET /sync/deliveries?cursor=...&limit=100`). Trên điện thoại, phần đồng bộ chạy bên trong helper transaction của expo-sqlite:"),
        code("ts", `
import * as SQLite from "expo-sqlite";

const db = await SQLite.openDatabaseAsync("courier.db");

export async function syncDeliveries(api: SyncApi): Promise<void> {
  let cursor = (await db.getFirstAsync<{ value: string }>("SELECT value FROM sync_state WHERE key = 'deliveries'"))?.value ?? null;
  let restarted = false;
  for (;;) {
    let page: Page;
    try {
      page = await api.changes({ cursor, limit: 100 });
    } catch (e) {
      if (e instanceof HttpError && e.status === 410 && !restarted) {
        restarted = true;
        await db.withExclusiveTransactionAsync(async (tx) => {
          await tx.runAsync("DELETE FROM deliveries");
          await tx.runAsync("DELETE FROM sync_state WHERE key = 'deliveries'");
        });
        cursor = null;
        continue;
      }
      throw e;
    }
    await db.withExclusiveTransactionAsync(async (tx) => {
      for (const c of page.changes) {
        if (c.deleted) await tx.runAsync("DELETE FROM deliveries WHERE id = ?", c.id);
        else await tx.runAsync(
          "INSERT INTO deliveries (id, version, data) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET version = excluded.version, data = excluded.data",
          c.id, c.version, c.data);
      }
      await tx.runAsync("INSERT OR REPLACE INTO sync_state (key, value) VALUES ('deliveries', ?)", page.nextCursor);
    });
    cursor = page.nextCursor;
    if (!page.hasMore) return;
  }
}`, "src/sync/deliveries.ts"),
        callout("info", "Dùng helper transaction nào",
            "expo-sqlite cung cấp `withTransactionAsync` và `withExclusiveTransactionAsync`; helper exclusive giữ các truy vấn khác trên kết nối ở ngoài transaction trong lúc nó chạy. Hãy kiểm tra tài liệu của phiên bản expo-sqlite trong SDK của bạn; các tên này đã thay đổi giữa các phiên bản major."),

        h2("Kiểm chứng"),
        code("bash", `
# Dev build on a device, network throttled to 3G in the OS developer options
npx expo run:android
# In the app's debug menu: "Sync now", twice
adb logcat -s ReactNativeJS | grep sync
# sync: page 1 (100 changes), page 2 (37 changes), done
# sync: page 1 (0 changes), done            <- second sync downloads nothing
# Kill the app during a large sync (adb shell am force-stop app.ricerocket.courier), start it again:
# sync: page 2 (100 changes) ...           <- the interrupted page is fetched again, no gap`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Lưu cursor bên ngoài transaction.** Nếu cursor được ghi trước và ứng dụng chết trước khi ghi các hàng, lần đồng bộ tiếp theo bắt đầu sau những thay đổi mà điện thoại chưa từng lưu. Phát hiện nó bằng cách kill ứng dụng giữa lúc đồng bộ trong một bài kiểm thử rồi so sánh bảng local với server.",
            "**Lọc bỏ các lần xóa ở phía server.** Một endpoint chỉ trả về các hàng còn sống khiến các đơn giao bị hủy trở nên bất tử trên điện thoại. Hãy kiểm tra rằng change feed có chứa tombstone và ứng dụng xử lý chúng.",
            "**Coi 410 là một lần crash.** Một điện thoại tắt suốt một tháng phải tự phục hồi được. Phát hiện nó bằng một bài kiểm thử phía server nén log rồi đồng bộ một cursor cũ: ứng dụng phải kết thúc với đúng các hàng của server.",
        ]),

        p("Giờ hãy viết phần đồng bộ. Trình soạn thảo chứa `syncDeltas(api, store)` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code tái hiện một ngày thay đổi trên server và các lần khởi động ứng dụng, kill ứng dụng giữa một trang, rồi in ra các đơn giao còn lại trên điện thoại."),
        challenge("chal_coding_rno_162"),
    ],
});
