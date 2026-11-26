// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Schema lưu trữ cục bộ và migration",
    description:
        "Một bản cập nhật của ứng dụng shipper chạy một migration bị crash giữa chừng, và những điện thoại dính phải nó tự nhận đã ở phiên bản schema mới mà không có cột mới. Học cách database SQLite của ứng dụng shipper được đánh phiên bản bằng PRAGMA user_version, vì sao mỗi migration và số phiên bản của nó phải commit cùng nhau, và cách từ chối một database do một bản build mới hơn ghi ra.",

    scenario: {
        role: "Lập trình viên mobile tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Release 2.3 thêm số tiền mặt cần thu vào mỗi lần giao. Ở bản 2.2, một lần nâng cấp bị hệ điều hành kill giữa chừng đã khiến một số điện thoại không mở được ứng dụng cho tới khi shipper cài lại, làm mất mọi action còn đang chờ trong outbox.",
    },

    content: [
        h2("Bối cảnh"),
        p("Code nâng cấp của bản 2.2, và thứ mà nhóm hỗ trợ lấy được từ một điện thoại bị ảnh hưởng:"),
        code("ts", `
async function upgrade(db: SQLiteDatabase) {
  const { user_version } = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
  if (user_version < 2) {
    await db.execAsync("PRAGMA user_version = 2");
    await db.execAsync("CREATE TABLE outbox (id TEXT PRIMARY KEY, kind TEXT, payload TEXT, attempts INTEGER)");
  }
}`, "src/db/upgrade.ts"),
        code("text", `
sqlite> PRAGMA user_version;
2
sqlite> SELECT name FROM sqlite_master WHERE type = 'table';
deliveries
# no outbox table: the app was killed between the two statements
[app] SQLiteError: no such table: outbox`, "phone dump"),
        bullets([
            "Phiên bản được ghi trước và thay đổi schema được ghi sau, trong hai commit riêng biệt.",
            "Android đã kill ứng dụng (thiếu bộ nhớ, shipper vuốt tắt nó) giữa hai bước đó.",
            "Mọi lần khởi động sau đó đều thấy phiên bản 2, bỏ qua migration, và crash vì thiếu bảng.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Phiên bản schema nằm trong database.** `PRAGMA user_version` là một số nguyên SQLite giữ trong header của file, bằng 0 với một database mới. Ứng dụng so sánh nó với phiên bản mà code của nó mong đợi.",
            "**Migration là một danh sách có thứ tự, chạy từ phiên bản đã lưu trở lên.** Mỗi mục có một phiên bản và các câu lệnh để đạt tới nó; chỉ những mục cao hơn phiên bản đã lưu mới chạy, theo thứ tự tăng dần.",
            "**Một migration và phiên bản của nó commit cùng nhau.** Hãy chạy các câu lệnh và `PRAGMA user_version = N` bên trong một transaction (`withTransactionAsync` / `withExclusiveTransactionAsync` trong expo-sqlite). Journal của SQLite bảo đảm rằng một ứng dụng bị kill để lại hoặc trạng thái cũ hoặc trạng thái mới, không bao giờ nửa vời.",
            "**Thêm một cột NOT NULL cần một giá trị mặc định.** `ALTER TABLE ... ADD COLUMN cod_amount INTEGER NOT NULL DEFAULT 0` điền giá trị cho các hàng đang có; không có giá trị mặc định thì SQLite từ chối với \"Cannot add a NOT NULL column with default value NULL\".",
            "**Một database mới hơn không phải của bạn để đụng vào.** Một điện thoại có thể chạy một bản build cũ hơn database nó đang có (một lần rollback qua store, một bản backup được khôi phục). Hãy dừng lại với một thông báo rõ ràng thay vì đoán mò về một schema không biết.",
            "**Chạy nó trước khi bất kỳ màn hình nào đọc dữ liệu.** `SQLiteProvider` nhận một callback `onInit` chạy trước khi các component con của nó render; migration nằm ở đó.",
        ]),

        h2("Áp dụng vào dự án"),
        code("ts", `
import { type SQLiteDatabase } from "expo-sqlite";

const MIGRATIONS: { version: number; sql: string }[] = [
  { version: 1, sql: "CREATE TABLE deliveries (id TEXT PRIMARY KEY, address TEXT NOT NULL, status TEXT NOT NULL)" },
  { version: 2, sql: "CREATE TABLE outbox (id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0)" },
  { version: 3, sql: "ALTER TABLE deliveries ADD COLUMN cod_amount INTEGER NOT NULL DEFAULT 0" },
  { version: 4, sql: "CREATE INDEX idx_deliveries_status ON deliveries (status)" },
];
export const APP_DB_VERSION = 4;

export async function migrateDbIfNeeded(db: SQLiteDatabase) {
  const row = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
  const current = row?.user_version ?? 0;
  if (current > APP_DB_VERSION) {
    throw new Error(\`database version \${current} is newer than this app (\${APP_DB_VERSION}): update the app\`);
  }
  for (const m of MIGRATIONS.filter((m) => m.version > current)) {
    await db.withExclusiveTransactionAsync(async (tx) => {
      await tx.execAsync(m.sql);
      await tx.execAsync(\`PRAGMA user_version = \${m.version}\`);
    });
  }
}`, "src/db/migrations.ts"),
        code("tsx", `
<SQLiteProvider databaseName="courier.db" onInit={migrateDbIfNeeded} onError={showUpdateRequired}>
  <App />
</SQLiteProvider>`, "app/_layout.tsx"),
        callout("info", "Migration là danh sách chỉ cho thêm",
            "Một khi một phiên bản đã được đưa lên production, mục của nó không bao giờ thay đổi: những điện thoại đã chạy nó sẽ không chạy lại. Hãy sửa một sai sót bằng một phiên bản mới (v5 sửa v4), và giữ danh sách trong một file mà người review code nhìn thấy được toàn bộ."),

        h2("Kiểm chứng"),
        code("bash", `
# install 2.2 on an emulator, create a few deliveries, then install the 2.3 build over it
npx expo run:android --variant release
adb shell "run-as vn.ricerocket.courier sqlite3 files/SQLite/courier.db 'PRAGMA user_version; PRAGMA table_info(deliveries);'"
# 4
# ...|cod_amount|INTEGER|1|0|0
# kill the app in the middle of an upgrade (a test build sleeps inside v3), then start it again:
adb shell am force-stop vn.ricerocket.courier && adb shell monkey -p vn.ricerocket.courier 1
# the version is still 2 after the kill, and 4 after the restart`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Phiên bản được ghi bên ngoài transaction của migration.** Bất kỳ `PRAGMA user_version` nào không phải là câu lệnh cuối cùng bên trong cùng transaction đều tái tạo bug của bản 2.2. Hãy tìm `user_version` trong code migration và kiểm tra từng chỗ chạy ở đâu.",
            "**`>=` thay vì `>` khi chọn migration.** Phiên bản hiện tại chạy lại và thất bại với \"duplicate column name\" hoặc \"table already exists\" ở mọi lần khởi động. Một bài kiểm thử khởi động hai lần trên một database đã cập nhật sẽ bắt được nó.",
            "**Drop rồi tạo lại bảng để thay đổi chúng.** `DROP TABLE outbox` trong một migration xóa các action mà shipper chưa đồng bộ. Hãy sao chép các hàng sang bảng mới bên trong cùng transaction, rồi mới drop bảng cũ.",
        ]),

        p("Giờ hãy viết code nâng cấp. Trình soạn thảo bắt đầu từ `migrate` và danh sách migration với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại các sai sót của bản 2.2. Chạy code khởi động ứng dụng trên các database ở những phiên bản khác nhau, kill nó trong lúc nâng cấp và in ra schema mà mỗi lần khởi động để lại."),
        challenge("chal_coding_rno_122"),
    ],
});
