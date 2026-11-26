// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Điều phối: DAG, retry và SLA",
    description:
        "Pipeline hằng đêm của Rice Rocket là một dòng cron gọi một script: khi bước thứ ba thất bại lúc 02:14, không gì thử lại, không gì chờ, và không ai biết cho tới 08:00. Bạn sẽ học cách chạy nó dưới dạng một DAG trong Airflow: task và phụ thuộc, các lần thử lại an toàn vì task idempotent, catchup, trigger rule và một deadline gọi người trực trước khi tài chính nhận ra.",

    scenario: {
        role: "Data engineer tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Pipeline hằng đêm (extract, stage, audit, publish, commission) chạy từ một dòng cron trên một VM. Một kết nối database bị rớt lúc 02:14 giết cả script; file export của nhà hàng đôi khi đến muộn và script nạp một file rỗng; và cảnh báo duy nhất là một quản lý hỏi vì sao dashboard trống.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
# crontab on etl-01
0 2 * * *  cd /srv/pipelines && python nightly.py >> /var/log/nightly.log 2>&1

# /var/log/nightly.log, 2026-11-06
02:00:01 extract: 0 rows from exports/orders-2026-11-05.csv (file not there yet)
02:00:02 stage: 0 rows
02:00:02 audit: volume WARN
02:00:03 publish: 0 rows published
02:14:10 commission: psycopg.OperationalError: connection reset by peer
         Traceback (most recent call last): ...`, "etl-01"),
        bullets([
            "File export đến trong khoảng 01:30 đến 02:40; script không chờ nó.",
            "Một lỗi tạm thời kết thúc cả đêm: không thử lại, không chạy lại riêng bước bị lỗi.",
            "Không gì đo lường \"dashboard phải sẵn sàng trước 07:00\", nên sự cố lộ ra lúc 08:00 dưới dạng một lời phàn nàn.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**DAG là đồ thị phụ thuộc của các task.** Mỗi task (extract, stage, audit, publish, commission, notify) chạy khi các task upstream của nó thành công; orchestrator (Airflow, Dagster, Prefect) ghi lại mọi lần chạy và mọi lần thử, nên một task thất bại có thể được thử lại hoặc clear mà không phải chạy lại cả đêm.",
            "**Thử lại chỉ an toàn với task idempotent.** Một lần thử lại chạy task từ đầu. Những task xóa rồi ghi lại partition của mình, hoặc ghi vào staging rồi hoán đổi, có thể được thử lại thoải mái; những task append thì nhân bản dữ liệu ở mỗi lần thử. Hãy thử lại các lỗi tạm thời với một khoảng trễ (`retries`, `retry_delay`, exponential backoff); còn lỗi logic thì sửa thay vì thử lại.",
            "**Chờ dữ liệu, không chờ một giờ trên đồng hồ.** Lên lịch theo lúc dữ liệu đến: một sensor (`FileSensor` / một sensor theo S3 key với `mode=\"reschedule\"` và một timeout), hoặc lên lịch theo dữ liệu (data-aware scheduling), trong đó DAG chạy khi asset upstream được cập nhật (asset của Airflow, trước đây gọi là dataset; asset của Dagster).",
            "**Trigger rule quyết định ai chạy sau một lần thất bại.** Mặc định `all_success` dừng `publish` khi `audit` thất bại, và đó chính là mục đích của bước audit. `all_done` hợp với các task thông báo và dọn dẹp phải chạy dù chuyện gì đã xảy ra.",
            "**Catchup và logical date.** Mỗi lần chạy có một data interval; task dùng nó thay cho `now()`. Với `catchup=True`, scheduler chạy mọi interval kể từ `start_date` mà chưa từng chạy: hữu ích cho một backfill có chủ đích, nguy hiểm khi một DAG có `start_date` cũ được bật lên. `max_active_runs=1` giữ cho các lần chạy hằng đêm không chồng lấn.",
            "**Deadline là một lời hứa với ai đó.** \"Publish xong trước 07:00\" cần một cảnh báo lúc 06:30 khi lần chạy chưa xong, được chuyển tới kỹ sư trực. Airflow 2 có SLA miss; Airflow 3 thay chúng bằng deadline alert (hãy kiểm tra phiên bản của bạn), và nhiều team còn cảnh báo từ phía dữ liệu: tuổi của partition mới nhất.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
import pendulum
from datetime import timedelta
from airflow.sdk import dag, task                  # Airflow 3 (Airflow 2: airflow.decorators)
from airflow.providers.standard.sensors.filesystem import FileSensor

DEFAULTS = {"retries": 3, "retry_delay": timedelta(minutes=5), "retry_exponential_backoff": True}


@dag(schedule="0 1 * * *", start_date=pendulum.datetime(2026, 11, 1, tz="Asia/Ho_Chi_Minh"),
     catchup=False, max_active_runs=1, default_args=DEFAULTS, tags=["orders"])
def nightly_orders():
    export_ready = FileSensor(task_id="export_ready", filepath="exports/orders-{{ ds }}.csv",
                              mode="reschedule", poke_interval=300, timeout=3 * 3600)

    @task
    def stage(ds=None): return stage_export(ds)             # delete + insert staging for ds

    @task
    def audit(ds=None): return run_checks(ds)               # raises on error checks

    @task
    def publish(ds=None): publish_partition(ds)             # swap the day into orders

    @task
    def commission(ds=None): nightly(warehouse(), ds, lookback=3)

    @task(trigger_rule="all_done")
    def notify(ds=None): post_summary(ds)                   # every outcome goes to #data-alerts

    s = stage()
    export_ready >> s >> audit() >> publish() >> commission() >> notify()


nightly_orders()`, "dags/nightly_orders.py"),
        callout("info", "Airflow 2 và 3",
            "Airflow 3 chuyển API viết DAG sang `airflow.sdk`, đổi tên dataset thành asset và làm lại SLA thành deadline alert; các khái niệm ở trên giống nhau trong cả hai. Hãy ghim phiên bản trong requirements của bạn và đối chiếu các đường dẫn import operator với tài liệu của phiên bản đó."),

        h2("Kiểm chứng"),
        code("bash", `
airflow dags test nightly_orders 2026-11-05          # one full run locally, task by task
airflow dags list-runs nightly_orders --limit 3
# run_id                          state    start                 end
# scheduled__2026-11-05T18:00...  success  2026-11-06 01:00:02   2026-11-06 02:41:37
airflow tasks states-for-dag-run nightly_orders scheduled__2026-11-05T18:00:00+00:00
# export_ready  success   (waited 98 min, rescheduled 20 times)
# commission    success   (try 2 of 4: connection reset on try 1)`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Thử lại một task append.** Mỗi lần thử lại thêm một bản sao nữa của thứ mà lần thử thất bại đã ghi. Trước khi thêm `retries`, hãy chạy lại task hai lần bằng tay và so sánh số hàng.",
            "**Bật một DAG có start_date cũ cùng catchup.** Hàng trăm lần chạy xếp hàng dồn vào production cùng lúc. Hãy kiểm tra `airflow dags list-runs --state queued` ngay sau khi bật một DAG, và giữ `catchup=False` trừ khi mục tiêu là một backfill.",
            "**Sensor chiếm giữ một worker.** Một sensor ở mode `poke` giữ một worker slot hàng giờ trong lúc nó chờ. Hãy dùng `mode=\"reschedule\"` (hoặc deferrable sensor) và một timeout, để một file export bị thiếu làm lần chạy thất bại kịp lúc cho ai đó xử lý.",
        ]),

        challenge("chal_quiz_pdp_191"),
    ],
});
