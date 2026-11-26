// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Partition và backfill",
    description:
        "Một bản sửa mức hoa hồng đòi hỏi phải tính lại tháng 10; backfill đầu tiên làm tháng 10 tăng gấp đôi, còn job hằng đêm thì bấy lâu vẫn cắt ngày ở nửa đêm UTC. Bạn sẽ học cách partition một bảng fact theo ngày kinh doanh, để một lần chạy sở hữu một partition sao cho chạy lại luôn an toàn, backfill một khoảng ngày, và xử lý lại vài ngày cho dữ liệu đến muộn.",

    scenario: {
        role: "Data engineer tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "fact_commission là nguồn cho hóa đơn hằng tháng của nhà hàng. Một bug về mức hoa hồng (15% thay vì 18%) được sửa ngày 3 tháng 11 và tài chính yêu cầu tính lại tháng 10 trước khi xuất hóa đơn. Script backfill append kết quả của nó, nên hoa hồng tháng 10 tăng gấp đôi trong bản xem trước hóa đơn. Cũng lần review đó phát hiện job hằng đêm xưa nay vẫn nạp 'hôm nay theo UTC', nên các đơn đặt từ 00:00 đến 07:00 giờ địa phương rơi vào sai ngày.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
$ python backfill.py --start 2026-10-01
loaded 31 days, 1,206 rows

invoice preview, restaurant 21 (Pho Thin), October
  commission (fact_commission)      9,559,000 VND
  commission (recomputed by hand)   5,214,000 VND      <- 15% rows + 18% rows, both present

SELECT day, COUNT(*) FROM fact_commission WHERE restaurant_id = 21 GROUP BY day HAVING COUNT(*) > 1;
-- 2026-10-01 | 2
-- 2026-10-02 | 2   ... every October day twice`, "terminal"),
        bullets([
            "Backfill insert tháng 10 thêm lần nữa chồng lên các hàng cũ: không bước nào nói rằng một lần chạy thay thế một ngày.",
            "`--start` không kèm `--end` chạy tới tận 'hôm nay', nên backfill còn xử lý lại cả những ngày không ai yêu cầu.",
            "Job hằng đêm chọn `placed_at >= today 00:00 UTC`, tức 07:00 ở TP. Hồ Chí Minh: các đơn bữa sáng bị tính vào ngày kinh doanh hôm trước.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Partition theo business key của thời gian.** Hoa hồng, hóa đơn và dashboard đều tính theo ngày kinh doanh ở TP. Hồ Chí Minh, nên bảng fact được partition theo ngày đó. Một ngày kinh doanh là một khoảng UTC: `[day 00:00 +07, next day 00:00 +07)`, bắt đầu lúc 17:00 UTC của ngày hôm trước.",
            "**Một lần chạy sở hữu một partition.** Một lần chạy cho ngày D xóa D rồi insert lại D, trong một transaction (trong warehouse: `INSERT OVERWRITE` partition đó, hoặc `MERGE` / hoán đổi partition). Chạy nó một lần hay năm lần đều cho cùng các hàng, và chính điều đó làm cho các lần thử lại và backfill an toàn.",
            "**Một lần chạy dùng logical date của nó, không bao giờ dùng đồng hồ.** Code nhận ngày cần xử lý. `datetime.now()` bên trong một task khiến một backfill tính dữ liệu của hôm nay 31 lần; Airflow truyền khoảng thời gian dưới dạng `data_interval_start` / logical date, Dagster dưới dạng partition key.",
            "**Backfill là cùng task đó trên một khoảng ngày.** Chạy mọi partition từ đầu tới cuối (bao gồm cả hai đầu, cũ nhất trước), với số lượng chạy song song có giới hạn để database nguồn không bị đè bẹp. Orchestrator làm việc này cho bạn (`airflow backfill create` trong Airflow 3, partition backfill trong Dagster).",
            "**Dữ liệu đến muộn cần một lookback.** Đơn hàng của hôm qua vẫn tiếp tục đến (điện thoại offline, file export được sửa lại). Lần chạy hằng đêm tính lại N ngày gần nhất, không chỉ hôm qua; N có được từ việc đo xem dữ liệu thực sự đến muộn bao lâu.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
def day_bounds(day):
    start = datetime.fromisoformat(day) - timedelta(hours=7)   # 00:00 in Ho Chi Minh City
    end = start + timedelta(days=1)
    return start.strftime("%Y-%m-%dT%H:%M:%SZ"), end.strftime("%Y-%m-%dT%H:%M:%SZ")


def run_day(db, day):
    start, end = day_bounds(day)
    with db:                                                     # delete + insert, all or nothing
        db.execute("DELETE FROM fact_commission WHERE day = ?", (day,))
        db.execute(
            """INSERT INTO fact_commission (day, restaurant_id, orders, commission_vnd)
               SELECT ?, restaurant_id, COUNT(*), CAST(ROUND(SUM(subtotal_vnd) * 0.18) AS INTEGER)
               FROM orders WHERE placed_at >= ? AND placed_at < ?
               GROUP BY restaurant_id""",
            (day, start, end),
        )`, "pipelines/commission.py"),
        p("Trong Airflow, cùng task đó là một DAG hằng ngày, nhận biết partition; backfill là một lệnh, không phải một script mới:"),
        code("python", `
@dag(schedule="0 2 * * *", start_date=pendulum.datetime(2026, 10, 1, tz="Asia/Ho_Chi_Minh"),
     catchup=False, max_active_runs=1)
def commission():
    @task(retries=3)
    def recompute(data_interval_start=None):
        day = data_interval_start.in_timezone("Asia/Ho_Chi_Minh").date().isoformat()
        for d in lookback_days(day, 3):
            run_day(warehouse(), d)
    recompute()

commission()
# airflow backfill create --dag-id commission --from-date 2026-10-01 --to-date 2026-10-31 --max-active-runs 4`, "dags/commission.py"),
        callout("info", "Lưu ý về phiên bản",
            "Lệnh backfill và các flag của nó đã thay đổi trong Airflow 3 (`airflow backfill create`); Airflow 2 dùng `airflow dags backfill -s ... -e ...`. Hãy kiểm tra `airflow backfill --help` trên phiên bản của bạn."),

        h2("Kiểm chứng"),
        code("bash", `
python -m pipelines.commission backfill 2026-10-01 2026-10-31
# processed 31 days: 2026-10-01 .. 2026-10-31
python -m pipelines.commission backfill 2026-10-01 2026-10-31      # again: same rows
sqlite3 warehouse.db "SELECT COUNT(*), COUNT(DISTINCT day || '/' || restaurant_id) FROM fact_commission WHERE day LIKE '2026-10-%'"
# 1206|1206
sqlite3 warehouse.db "SELECT SUM(commission_vnd) FROM fact_commission WHERE restaurant_id = 21 AND day LIKE '2026-10-%'"
# 5214000`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Chạy lại kiểu chỉ append.** Bất kỳ `INSERT` nào không có `DELETE` tương ứng (hoặc overwrite) sẽ nhân đôi partition ở lần chạy thứ hai. Phát hiện nó bằng một phép kiểm tra tính duy nhất trên `(day, restaurant_id)` sau mỗi lần nạp.",
            "**Ngày UTC cho việc kinh doanh theo giờ địa phương.** Cắt ngày ở nửa đêm UTC chuyển bảy giờ đơn hàng sang sai ngày. Hãy đối soát một ngày với báo cáo hằng ngày của chính ứng dụng nhà hàng, vốn dùng giờ địa phương.",
            "**Backfill không có điểm cuối.** Một khoảng không có điểm cuối, hoặc có điểm cuối không bao gồm, sẽ xử lý lại những ngày không ai yêu cầu hoặc âm thầm bỏ qua ngày cuối cùng. Hãy để CLI bắt buộc cả hai đầu và in danh sách các ngày trước khi chạy.",
        ]),

        p("Giờ hãy viết job có partition. Trình soạn thảo chứa module nhưng thiếu các mảnh chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của backfill cũ. Chạy code thực thi từng ngày đơn lẻ, một backfill đè lên các hàng cũ và hai lần chạy hằng đêm có một đơn hàng đến muộn, rồi in các ngày mà mỗi bước đã xử lý và bảng fact."),
        challenge("chal_coding_pdp_182"),
    ],
});
