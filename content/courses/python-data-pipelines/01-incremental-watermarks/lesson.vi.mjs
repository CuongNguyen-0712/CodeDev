// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Trích xuất tăng dần với watermark",
    description:
        "Job hằng đêm chép đơn hàng của Rice Rocket vào warehouse mất hai giờ khi trích xuất toàn bộ, và phiên bản tăng dần đầu tiên âm thầm làm mất đơn hàng. Bạn sẽ học cách một job watermark hoạt động - watermark nằm ở đâu, nó ghi lại timestamp nào, vì sao nó cần một khoảng lookback và vì sao nó commit cùng với lần nạp - rồi viết bước trích xuất.",

    scenario: {
        role: "Data engineer tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Bộ phận tài chính và vận hành đọc dashboard từ một warehouse được một job hằng đêm nạp từ database PostgreSQL của ứng dụng. Job này chép toàn bộ 8 triệu đơn hàng mỗi đêm. Phiên bản tăng dần nhanh hơn thay thế nó lại thiếu vài đơn hàng mỗi ngày, và suốt hai tuần không ai nhận ra.",
    },

    content: [
        h2("Bối cảnh"),
        p("Job tăng dần đầu tiên ghi nhớ lần chạy gần nhất của nó và lấy mọi thứ được cập nhật kể từ lúc đó:"),
        code("python", `
last_run = state.get("orders_last_run")           # e.g. 2026-11-05 02:00:00
started = datetime.now()
rows = src.execute("SELECT * FROM orders WHERE updated_at > %s", (last_run,)).fetchall()
load(rows)
state.set("orders_last_run", started)              # saved even if load() failed halfway`, "pipelines/orders_incremental.py"),
        p("Đối soát một ngày với nguồn đã tìm ra các chỗ thiếu:"),
        code("text", `
order_id  updated_at           committed_at         in warehouse
88412     2026-11-05 01:59:58  2026-11-05 02:00:03  no   (transaction committed after the run started)
88419     2026-11-05 02:00:00  2026-11-05 02:00:01  no   (same second as the watermark, '>' skipped it)
88501..   2026-11-04 23:10:00  2026-11-04 23:10:00  no   (the 2026-11-05 run failed on a disk-full error,
                                                         but its start time was saved anyway)`, "reconciliation"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Watermark là trí nhớ của job.** Nó ghi lại lần chạy thành công gần nhất đã đọc tới đâu, theo đúng cột mà bước trích xuất dùng để lọc (`updated_at`). Hãy giữ nó trong warehouse (một bảng `etl_state` nhỏ) hoặc trong state của orchestrator, không phải trong một file cục bộ trên worker.",
            "**Ghi lại thứ bạn đã đọc, không phải thứ đồng hồ chỉ.** Watermark mới là giá trị `updated_at` lớn nhất mà lần chạy thực sự trích xuất được. Đồng hồ lúc bắt đầu chạy muộn hơn những hàng commit ngay sau đó với một `updated_at` cũ hơn, nên chúng nằm lại sau watermark mãi mãi.",
            "**Đọc có chồng lấn.** Một hàng có thể commit sau khi truy vấn của bạn đã bắt đầu, với `updated_at` hơi lùi về quá khứ (transaction dài, lệch đồng hồ giữa các app server). Đọc từ `watermark - lookback` (ở đây là 15 phút) với `>=` sẽ nhặt được chúng; cái giá là đọc lại vài hàng, điều mà một upsert idempotent hấp thụ được (bài tiếp theo).",
            "**Commit watermark cùng với dữ liệu.** Lần nạp và lần cập nhật watermark nằm trong một transaction database. Nếu lần nạp thất bại, watermark không được dịch chuyển, và lần chạy sau đọc lại đúng khoảng đó.",
            "**Thứ watermark không thể thấy.** Hard delete không để lại hàng nào để đọc; hãy dùng một cờ soft-delete hoặc change data capture (Debezium đọc WAL) khi các lần xóa quan trọng. Một `updated_at` mà đường code nào đó quên set cũng vô hình; một trigger của database set nó thì an toàn hơn code ứng dụng.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Warehouse giữ một hàng state cho mỗi job:"),
        code("sql", `
CREATE TABLE etl_state (
    job             TEXT PRIMARY KEY,
    last_updated_at TIMESTAMP NOT NULL
);
INSERT INTO etl_state VALUES ('orders', '1970-01-01 00:00:00');`, "warehouse/etl_state.sql"),
        p("Bước trích xuất đọc khoảng dữ liệu, nạp nó và dịch chuyển watermark trong một transaction:"),
        code("python", `
LOOKBACK = timedelta(minutes=15)

def run_once(src, wh):
    (watermark,) = wh.execute("SELECT last_updated_at FROM etl_state WHERE job = 'orders'").fetchone()
    since = watermark - LOOKBACK
    rows = src.execute(
        "SELECT order_id, status, total_vnd, updated_at FROM orders "
        "WHERE updated_at >= %s ORDER BY updated_at, order_id", (since,)).fetchall()
    new_watermark = max([r.updated_at for r in rows], default=watermark)
    with wh.transaction():
        wh.upsert("fact_orders", rows, key="order_id")
        wh.execute("UPDATE etl_state SET last_updated_at = %s WHERE job = 'orders'",
                   (max(new_watermark, watermark),))
    return len(rows)`, "pipelines/orders_incremental.py"),
        callout("info", "Đánh index cho cột bạn dùng để lọc",
            "`WHERE updated_at >= ...` trên 8 triệu hàng cần một index trên `orders (updated_at)` ở database nguồn, nếu không mỗi lần chạy tăng dần là một lần quét toàn bộ trá hình. Hãy tạo nó bằng `CREATE INDEX CONCURRENTLY` trên một database PostgreSQL đang chạy."),

        h2("Kiểm chứng"),
        code("bash", `
python -m pipelines.orders_incremental --job orders
# read 3 rows since 2026-11-05 11:50:00, watermark -> 2026-11-05 12:50:00
psql warehouse -c "SELECT * FROM etl_state"
#  job    | last_updated_at
#  orders | 2026-11-05 12:50:00
# Reconcile counts per day between source and warehouse after a week:
psql app -Atc "SELECT date(updated_at), count(*) FROM orders GROUP BY 1 ORDER BY 1" > src.txt
psql warehouse -Atc "SELECT date(updated_at), count(*) FROM fact_orders GROUP BY 1 ORDER BY 1" > wh.txt
diff src.txt wh.txt && echo "no gaps"`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Lookback ngắn hơn transaction dài nhất của bạn.** Một batch job giữ transaction suốt 30 phút sẽ ghi những hàng cũ hơn một khoảng 15 phút. Hãy kiểm tra `max(now() - xact_start)` trong `pg_stat_activity` suốt một tuần và đặt lookback lớn hơn giá trị đó.",
            "**Timestamp không có múi giờ.** Nếu ứng dụng ghi giờ địa phương còn job so sánh theo UTC, khoảng đọc bị lệch bảy giờ. Hãy lưu `timestamptz` ở nguồn và so sánh theo UTC; truy vấn đối soát ở trên bắt được triệu chứng này dưới dạng thiếu nguyên một ngày.",
            "**Mỗi môi trường một watermark.** Chép `etl_state` của production sang staging (hoặc ngược lại) khiến một lần chạy bỏ qua hoặc đọc lại nhiều ngày. Hãy giữ state cùng với dữ liệu mà nó mô tả.",
        ]),

        p("Giờ hãy viết bước trích xuất. Trình soạn thảo bắt đầu từ `pipelines/orders_incremental.py` nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của phiên bản đầu tiên. Chạy code phát lại vài đêm trên SQLite, với một đơn hàng commit muộn và một lần nạp thất bại giữa chừng, rồi báo mọi đơn hàng mà warehouse còn thiếu."),
        challenge("chal_coding_pdp_112"),
    ],
});
