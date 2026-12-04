// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Migration expand và contract không có downtime",
    description:
        "Một lệnh đổi tên cột chỉ một dòng đã làm hỏng các pod cũ của Rice Rocket suốt bốn phút của một lần rolling update. Bạn sẽ học vì sao mọi migration phải hoạt động với hai phiên bản code cùng lúc, và đưa chính thay đổi đó lên production theo kiểu expand và contract: thêm, dual write, backfill theo lô, chuyển, và chỉ xóa khi code cũ đã biến mất.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Tài xế gọi cho khách hàng qua một nhà cung cấp VoIP yêu cầu số điện thoại ở định dạng E.164. Team đã đổi tên `orders.customer_phone` thành `phone_e164` trong cùng release thay đổi code, và mọi đơn hàng đặt qua một pod cũ đều lỗi cho tới khi rollout xong.",
    },

    content: [
        h2("Bối cảnh"),
        p("Release chứa một migration và phần code dùng tên mới. Migration chạy trước, như job deploy vẫn luôn làm, rồi rolling update thay sáu pod api, mỗi lần hai pod:"),
        code("sql", `
ALTER TABLE orders RENAME COLUMN customer_phone TO phone_e164;
UPDATE orders SET phone_e164 = '+84' || substr(phone_e164, 2);`, "migrations/0042_phone_e164.sql"),
        code("text", `
09:14:02 api-6f9c7d-k2x8q  ERROR  column "customer_phone" does not exist
09:14:02 api-6f9c7d-k2x8q  POST /orders 500
...
09:18:11 api-6f9c7d-p7d4w  ERROR  column "customer_phone" does not exist
09:18:13 deployment "api" successfully rolled out`, "api logs"),
        bullets([
            "Trong 4 phút, mọi request do một pod cũ (`api-6f9c7d-*`) phục vụ đều lỗi: khoảng một phần ba tổng số đơn hàng lúc đó.",
            "Statement thứ hai cập nhật 18 triệu hàng trong một transaction; các cập nhật trạng thái của tài xế trên những đơn hàng đó phải chờ phía sau nó.",
            "Rollback code không giúp được gì: code cũ cần một cột không còn tồn tại.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Hai phiên bản chạy cùng lúc.** Một lần rolling update thay pod mỗi lần vài cái, và HPA có thể thêm pod cũ trong lúc đó. Migration chỉ chạy một lần, nên schema sau nó phải hoạt động với code cũ và với code mới.",
            "**Expand.** Chỉ những thay đổi bằng cách thêm vào, tương thích ngược: một cột mới nullable, một bảng mới, một index mới được dựng concurrently. Code cũ không nhận ra chúng.",
            "**Giữ cả hai bên luôn có dữ liệu.** Code mới ghi cả hai cột. Những hàng mà pod cũ vẫn insert nhận giá trị mới từ một trigger (hoặc từ việc code mới đọc cột cũ làm fallback).",
            "**Backfill theo lô.** Các hàng hiện có được chuyển đổi vài nghìn hàng một lần, mỗi lô là một transaction ngắn riêng, nên row lock được nhả ngay và job có thể dừng rồi chạy tiếp. Một lệnh `UPDATE` duy nhất trên cả bảng giữ mọi row lock cho tới khi nó commit.",
            "**Chuyển, rồi contract sau.** Thao tác đọc chuyển sang cột mới trong một release riêng. Xóa cột cũ, trigger hoặc fallback là một release sau đó, khi không còn pod nào chạy code dùng chúng.",
            "Mỗi bước có thể được rollback riêng, vì mỗi bước để lại một schema mà cả hai phiên bản code liền kề đều chấp nhận.",
        ]),

        flow("expand", {
            alt: "Code cũ dùng customer_phone. Release 1 thêm phone_e164 và một trigger, backfill điền nó, release 2 ghi cả hai cột khi các pod cũ vẫn chạy, release 3 chỉ dùng phone_e164, và một contract sau đó xóa customer_phone.",
            caption: "Mỗi bước để lại một schema mà cả hai phiên bản code liền kề đều chấp nhận.",
            text: {
                "title": "Expand và contract",
                "nodes.old": "code cũ",
                "nodes.new": "code mới",
                "steps.0.caption": "Các pod api chạy code cũ, dùng cột customer_phone.",
                "steps.1.caption": "Release 1, expand: thêm cột phone_e164 cho phép NULL và một trigger điền cột đó cho các hàng mà code cũ insert. Code cũ không nhận ra gì.",
                "steps.1.effect": "trigger điền cột mới",
                "steps.2.caption": "Backfill: chuyển đổi các hàng hiện có vài nghìn hàng một lần, mỗi batch là một transaction ngắn riêng.",
                "steps.2.effect": "5000 hàng mỗi batch",
                "steps.3.caption": "Release 2 triển khai khi các pod cũ vẫn đang chạy: hai phiên bản cùng lúc. Code mới ghi cả hai cột và đọc phone_e164.",
                "steps.3.effect": "ghi cả hai cột",
                "steps.4.caption": "Release 3 phát hành code chỉ dùng phone_e164. Khi rollout xong, không còn pod nào chạy code cần customer_phone.",
                "steps.5.caption": "Contract, ở một release sau: xóa trigger và customer_phone. Mỗi bước có thể rollback riêng.",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Release 1 thêm cột và trigger điền giá trị cho các hàng do code cũ insert:"),
        code("sql", `
ALTER TABLE orders ADD COLUMN phone_e164 text;   -- nullable, no default: catalog only

CREATE FUNCTION orders_phone_sync() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.phone_e164 IS NULL AND NEW.customer_phone IS NOT NULL THEN
    NEW.phone_e164 := '+84' || substr(NEW.customer_phone, 2);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER orders_phone_sync BEFORE INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_phone_sync();`, "migrations/0042_expand_phone_e164.sql"),
        p("Backfill chạy như một job sau migration, mỗi transaction một lô, cho tới khi một lô không thay đổi hàng nào:"),
        code("sql", `
UPDATE orders
SET phone_e164 = '+84' || substr(customer_phone, 2)
WHERE id IN (
  SELECT id FROM orders
  WHERE phone_e164 IS NULL AND customer_phone IS NOT NULL
  ORDER BY id
  LIMIT 5000
);
-- repeat until "UPDATE 0"`, "jobs/backfill_phone_e164.sql"),
        p("Release 2 đưa lên production code ghi cả hai cột và đọc `phone_e164`; migration của nó rỗng. Release 3 đưa lên production code chỉ dùng `phone_e164`. Khi rollout đó đã xong, migration contract xóa những gì chỉ code cũ cần:"),
        code("sql", `
DROP TRIGGER orders_phone_sync ON orders;
DROP FUNCTION orders_phone_sync();
ALTER TABLE orders DROP COLUMN customer_phone;`, "migrations/0045_contract_customer_phone.sql"),
        callout("info", "Ranh giới giữa các release đến từ đâu",
            "Một release xong khi `kubectl rollout status` báo thành công và không ReplicaSet cũ nào còn pod. Migration contract đi cùng release sau đó, không bao giờ đi cùng release đã bỏ chỗ dùng cuối cùng của cột."),

        h2("Kiểm chứng"),
        code("bash", `
psql "$DATABASE_URL" -c "SELECT count(*) FILTER (WHERE phone_e164 IS NULL) AS missing FROM orders"
#  missing
# ---------
#        0
psql "$DATABASE_URL" -c "SELECT pid, now() - xact_start AS xact_age, query FROM pg_stat_activity WHERE query LIKE 'UPDATE orders SET phone_e164%'"
# each batch shows an xact_age well under a second
kubectl -n rice-rocket get rs -l app.kubernetes.io/name=api   # only the current ReplicaSet has pods before the contract`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Contract trong cùng release với bước chuyển.** Xóa cột cũ khi pod cũ vẫn chạy sẽ lặp lại sự cố ngừng dịch vụ. Phát hiện nó khi review: một `DROP COLUMN` hoặc `DROP TRIGGER` phải nêu tên một cột mà không phiên bản đã deploy nào còn dùng.",
            "**Backfill mà không có trigger đồng bộ.** Những hàng pod cũ insert sau khi backfill đã đi qua chúng vẫn là NULL, và code mới đọc ra số điện thoại rỗng. Kiểm tra lại số NULL sau rollout, không chỉ sau backfill.",
            "**Một lệnh `UPDATE` khổng lồ.** Nó giữ row lock và không cho vacuum dọn các phiên bản hàng cũ cho tới khi nó commit. `pg_stat_activity` cho thấy backfill với `xact_age` dài và các lệnh update khác đang chờ trên `transactionid`.",
        ]),

        challenge("chal_quiz_pgp_131"),
        p("Giờ hãy đưa thay đổi này lên lại, đúng cách. Trình soạn thảo chứa kế hoạch migration với các bước chính bị thiếu, mỗi bước được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại những sai lầm ban đầu. Chạy code phát lại ba release trên SQLite với traffic từ mọi phiên bản ứng dụng giữa mọi bước."),
        challenge("chal_coding_pgp_132"),
    ],
});
