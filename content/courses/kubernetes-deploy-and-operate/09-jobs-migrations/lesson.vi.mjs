// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Job, CronJob và migration database",
    description:
        "Migration của Rice Rocket chạy trong lệnh khởi động của api, nên sáu replica tranh nhau một migration; Job migration đầu tiên sau đó thử lại một migration lỗi gần nửa tiếng, và việc dọn dẹp ban đêm lại chạy vào giờ trưa vì lịch của nó được đọc theo UTC. Bạn sẽ học cách Job thử lại và bỏ cuộc, cách CronJob lên lịch, chồng lấn và chạy bù, rồi viết cả hai cho release 1.5.0.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "api chạy dưới dạng một Deployment sáu replica trong namespace `rice-rocket`; Postgres được quản lý bên ngoài cluster. Hai loại công việc không hợp với một Deployment: migration schema của mỗi release, phải chạy một lần và xong trước khi các pod mới khởi động, và việc dọn các giỏ hàng bị bỏ dở, nên chạy mỗi đêm khi hầu như không ai đặt hàng.",
    },

    content: [
        h2("Bối cảnh"),
        p("Cho tới release 1.4, image api khởi động bằng `node dist/migrate.js && node dist/server.js`. Vì vậy một lần rollout sáu replica khởi động sáu migration cùng lúc:"),
        code("text", `
api-6f9c-2xk4p  migrate: applying 0042_add_courier_rating
api-6f9c-8hq1z  migrate: applying 0042_add_courier_rating
api-6f9c-k7d3m  error: deadlock detected (SQLSTATE 40P01)
api-6f9c-k7d3m  Back-off restarting failed container`, "kubectl logs"),
        p("Cách sửa đầu tiên là một Job với `restartPolicy: OnFailure` và không có thiết lập nào khác. Khi migration 0043 có bug, Job khởi động lại cùng một container hết lần này tới lần khác với `backoffLimit` mặc định là 6; CI chờ gần nửa tiếng trước khi có người để ý, và log của lần thất bại đầu tiên đã mất. CronJob dọn giỏ hàng cũng có bất ngờ riêng:"),
        code("yaml", `
apiVersion: batch/v1
kind: CronJob
metadata:
  name: expire-carts
spec:
  schedule: "0 3 * * *"          # meant as 03:00 in Ho Chi Minh City
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: expire-carts
              image: ghcr.io/rice-rocket/api:1.4.0
              command: ["node", "dist/jobs/expire-carts.js"]`, "k8s/jobs.yaml (1.4)"),
        bullets([
            "Nó chạy lúc 10:00 giờ địa phương, giữa lúc đang có đơn trưa, và lock bảng `carts` trong nhiều phút.",
            "Một đêm nó bị treo vì một lock và vẫn đang chạy khi lần chạy của đêm hôm sau khởi động ngay bên cạnh.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Job chạy pod cho tới khi có một pod thành công.** Với `restartPolicy: Never`, mỗi lần thử thất bại để lại pod của nó (cùng log) và Job tạo một pod mới; với `OnFailure`, cùng một pod khởi động lại container của nó và các log trước đó bị mất. Job không bao giờ dùng `Always`.",
            "**Khi nào Job bỏ cuộc.** Các lần thử thất bại được thử lại sau một back-off theo cấp số nhân (10 s, 20 s, 40 s ... tối đa sáu phút) cho tới khi số lần thất bại vượt quá `backoffLimit` (mặc định 6): Job nhận điều kiện `Failed` với lý do `BackoffLimitExceeded`. `activeDeadlineSeconds` đặt trần cho toàn bộ Job tính từ lúc bắt đầu, bất kể các lần thử lại: lý do `DeadlineExceeded`, các pod đang chạy bị dừng.",
            "**Dọn dẹp và đặt tên theo release.** `ttlSecondsAfterFinished` xóa Job đã xong cùng các pod của nó sau đúng số giây đó. Pod template của một Job không thể thay đổi sau khi tạo, nên mỗi release có Job riêng (`migrate-1-5-0`) thay vì sửa Job cũ.",
            "**Một migration, rồi mới rollout.** CI apply Job, chờ `condition=complete`, và chỉ khi đó mới đặt image mới cho Deployment. Migration chạy đúng một lần bất kể số replica, và một migration thất bại sẽ chặn release trước khi bất kỳ pod mới nào khởi động.",
            "**CronJob tạo Job theo lịch.** `schedule` là cron chuẩn (phút, giờ, ngày trong tháng, tháng, ngày trong tuần). Không có `timeZone`, nó được đọc theo múi giờ của controller manager, vốn là UTC trên hầu hết các cluster được quản lý; `timeZone: Asia/Ho_Chi_Minh` (ổn định từ Kubernetes 1.27) khiến `0 3 * * *` nghĩa là 03:00 giờ địa phương.",
            "**Chồng lấn và chạy trễ.** `concurrencyPolicy: Forbid` bỏ qua một lần chạy khi lần trước vẫn còn đang chạy (`Allow`, mặc định, chạy cả hai; `Replace` dừng lần cũ). Khi controller bỏ lỡ một lần chạy, ví dụ trong lúc nâng cấp cluster, nó khởi động lần chạy đó ngay khi hoạt động trở lại, trừ khi đã trễ hơn `startingDeadlineSeconds`. `activeDeadlineSeconds` trong `jobTemplate.spec` dừng một lần chạy riêng lẻ bị treo.",
        ]),

        flow("retries", {
            alt: "Một Job migration tạo một pod thất bại và được giữ lại, thử lại một lần sau back-off bằng pod thứ hai cũng thất bại, rồi đạt điều kiện Failed với reason BackoffLimitExceeded. CI thấy lỗi và dừng release.",
            caption: "Với backoffLimit 1 và restartPolicy Never, một migration lỗi để lại hai pod thất bại cùng log và dừng release.",
            text: {
                title: "Một Job migration thất bại",
                "links.job-pods": "tạo", "links.job-ci": "trạng thái",
                "steps.0.caption": "Job migrate-1-5-0 có backoffLimit 1 và restartPolicy Never. CI chờ nó hoàn tất rồi mới đụng tới Deployment.",
                "steps.1.caption": "Job tạo một pod chạy migration.", "steps.1.beats.1.mark": "đang migrate",
                "steps.2.caption": "Migration thất bại. Với restartPolicy Never, pod lỗi được giữ lại cùng log của nó.", "steps.2.beats.0.mark": "Lỗi",
                "steps.3.caption": "Job thử lại sau back-off 10 giây, bằng một pod mới.", "steps.3.effect": "back-off 10 giây",
                "steps.4.caption": "Pod thứ hai cũng thất bại. Giờ số lần thất bại đã nhiều hơn backoffLimit.", "steps.4.beats.1.mark": "Lỗi",
                "steps.5.caption": "Job nhận điều kiện Failed, reason BackoffLimitExceeded.",
                "steps.6.caption": "CI in log của Job và dừng release: chưa pod nào của phiên bản mới được khởi động. Cả hai pod lỗi được giữ một ngày cùng log.", "steps.6.effect": "release bị dừng",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Release 1.5.0 đi kèm `k8s/jobs.yaml` với một Job migration cho release này và CronJob đã sửa:"),
        code("yaml", `
apiVersion: batch/v1
kind: Job
metadata:
  name: migrate-1-5-0
  namespace: rice-rocket
spec:
  backoffLimit: 1                  # one retry: a lock timeout gets a second chance
  activeDeadlineSeconds: 300       # never longer than CI waits
  ttlSecondsAfterFinished: 86400   # keep the pods (and logs) for a day
  template:
    metadata:
      labels:
        app: migrate
    spec:
      restartPolicy: Never
      containers:
        - name: migrate
          image: ghcr.io/rice-rocket/api:1.5.0
          command: ["node", "dist/migrate.js"]
          envFrom:
            - secretRef:
                name: api-secrets
---
apiVersion: batch/v1
kind: CronJob
metadata:
  name: expire-carts
  namespace: rice-rocket
spec:
  schedule: "0 3 * * *"
  timeZone: Asia/Ho_Chi_Minh
  concurrencyPolicy: Forbid
  startingDeadlineSeconds: 600     # more than 10 minutes late: wait for tomorrow
  successfulJobsHistoryLimit: 3
  failedJobsHistoryLimit: 3
  jobTemplate:
    spec:
      backoffLimit: 2
      activeDeadlineSeconds: 3600
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: expire-carts
              image: ghcr.io/rice-rocket/api:1.5.0
              command: ["node", "dist/jobs/expire-carts.js"]
              envFrom:
                - secretRef:
                    name: api-secrets`, "k8s/jobs.yaml"),
        p("Job deploy của khóa học CI chạy release theo thứ tự này:"),
        code("bash", `
kubectl apply -f k8s/jobs.yaml
kubectl -n rice-rocket wait --for=condition=complete job/migrate-1-5-0 --timeout=300s \\
  || { kubectl -n rice-rocket logs job/migrate-1-5-0 --all-containers; exit 1; }
kubectl -n rice-rocket set image deployment/api api=ghcr.io/rice-rocket/api:1.5.0
kubectl -n rice-rocket rollout status deployment/api --timeout=180s`, "deploy step"),
        callout("info", "Migration mà phiên bản cũ vẫn chịu được",
            "Migration chạy trong khi các pod 1.4 vẫn đang phục vụ traffic, và một lần rollback đưa 1.4 trở lại trên schema mới. Hãy viết migration theo hai bước (thêm cột ngay bây giờ, xóa cột cũ ở một release sau) để cả hai phiên bản đều chạy được với schema ở giữa."),

        h2("Kiểm chứng"),
        code("bash", `
kubectl -n rice-rocket get job migrate-1-5-0
# NAME            STATUS     COMPLETIONS   DURATION   AGE
# migrate-1-5-0   Complete   1/1           38s        2m
kubectl -n rice-rocket get pods -l app=migrate
# NAME                  READY   STATUS      RESTARTS   AGE
# migrate-1-5-0-7tq2c   0/1     Completed   0          2m
kubectl -n rice-rocket get cronjob expire-carts
# NAME           SCHEDULE    TIMEZONE           SUSPEND   ACTIVE   LAST SCHEDULE   AGE
# expire-carts   0 3 * * *   Asia/Ho_Chi_Minh   False     0        <none>          2m
kubectl -n rice-rocket create job expire-carts-manual --from=cronjob/expire-carts   # one run now, to test it
kubectl -n rice-rocket logs job/expire-carts-manual   # expired 214 carts older than 24h`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`kubectl wait` không nhận ra thất bại.** `--for=condition=complete` tiếp tục chờ khi Job thất bại, cho tới `--timeout`. Hãy giữ timeout sát với `activeDeadlineSeconds`, và in log của Job khi lần chờ thất bại, như ở trên.",
            "**Sửa một Job thay vì tạo Job mới.** `kubectl apply` trên một Job đã tồn tại với image mới sẽ thất bại với `field is immutable`. Hãy đặt tên Job theo release, và để `ttlSecondsAfterFinished` xóa các Job cũ.",
            "**Lịch được tự tay đổi sang UTC.** `0 20 * * *` không có `timeZone` cũng nghĩa là 03:00 ở TP. Hồ Chí Minh, cho tới khi có người đọc nó là 20:00, hoặc cluster chuyển sang một controller ở múi giờ khác. Hãy viết giờ địa phương kèm `timeZone`.",
        ]),

        p("Giờ hãy viết file jobs của release 1.5.0. Trình soạn thảo chứa `k8s/jobs.yaml` với các khối chính bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố ý lặp lại lỗi của bản 1.4. Chạy code sẽ cho Job controller đi qua các migration thất bại, chậm và bị treo, và cho CronJob controller đi qua hai hoặc ba đêm, một lần chạy bị treo và một lần controller ngừng hoạt động."),
        challenge("chal_coding_k8s_192"),
    ],
});
