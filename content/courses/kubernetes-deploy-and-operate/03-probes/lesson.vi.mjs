// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Readiness, liveness và startup probe báo đúng trạng thái",
    description:
        "Một liveness probe trỏ vào phép kiểm tra database đã khởi động lại mọi pod api của Rice Rocket trong một lần failover Postgres 40 giây, thiếu readiness khiến traffic đổ vào các pod còn đang khởi động, và một initial delay quá ngắn giết các lần khởi động chậm cho tới CrashLoopBackOff. Bạn sẽ học mỗi loại probe làm gì khi thất bại, thời gian của nó cộng dồn ra sao, rồi sửa các probe của api.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "api cung cấp `GET /health` (process đang chạy) và `GET /ready` (nó còn kết nối được tới Postgres). Nó cần khoảng 20 giây để nạp cache giá, tới 50 giây trên một node mới. Ba cách cấu hình probe liên tiếp, mỗi cách đều gây ra một sự cố.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là probe đi kèm api lúc release, và những gì đã xảy ra:"),
        code("yaml", `
          livenessProbe:
            httpGet:
              path: /ready          # runs SELECT 1 against Postgres
              port: http
            periodSeconds: 10
            failureThreshold: 3`, "k8s/api-deployment.yaml"),
        bullets([
            "Postgres được quản lý failover trong 40 giây. Mọi pod api thất bại liveness ba lần, tất cả khởi động lại cùng lúc, và mỗi pod mất 20 giây khởi động sau khi Postgres đã trở lại: một sự cố ngừng dịch vụ hai phút từ một lần chập chờn 40 giây.",
            "Không có readiness probe, một pod mới gia nhập Service ngay khi container của nó khởi động. Mỗi lần rollout tạo ra một loạt lỗi 502 từ các pod còn đang nạp cache.",
            "Một lần thử sau đó dùng `livenessProbe` trên `/health` với `initialDelaySeconds: 5`. Trên một node mới, cache mất 44 giây: pod bị giết ở khoảng giây thứ 35, lặp đi lặp lại, cho tới `CrashLoopBackOff`.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Ba probe, ba hệ quả.** Một **readiness** probe thất bại sẽ đưa pod ra khỏi endpoint của Service và đưa nó trở lại khi đạt lại; nó không bao giờ khởi động lại thứ gì. Một **liveness** probe thất bại sẽ khởi động lại container. Một **startup** probe giữ hai probe kia lại cho tới khi app đã khởi động xong, và khởi động lại container nếu app không bao giờ khởi động xong.",
            "**Liveness chỉ hỏi một câu: process này có bị treo không?** Hãy trỏ nó vào một endpoint chỉ phụ thuộc vào process (`/health`). Bất cứ thứ gì phụ thuộc vào hệ thống khác (database, queue, service khác) thuộc về readiness: khi hệ thống đó sập, khởi động lại chẳng sửa được gì và mọi pod thất bại cùng lúc.",
            "**Thời gian chỉ là phép tính.** Một probe chạy mỗi `periodSeconds` (mặc định 10) và hành động sau `failureThreshold` lần thất bại liên tiếp (mặc định 3). Liveness khởi động lại một process bị treo sau khoảng `failureThreshold x periodSeconds`; một startup probe cho phép `failureThreshold x periodSeconds` để khởi động. `timeoutSeconds` mặc định là 1 giây, ngắn với một endpoint có chạm tới database.",
            "**Readiness chặn traffic theo cả hai chiều.** Một pod mới không nhận request nào cho tới khi readiness thành công, nên rollout thôi gửi traffic tới các pod đang khởi động. Một pod mất kết nối Postgres rời khỏi Service sau `failureThreshold x periodSeconds` và quay lại ở lần thành công đầu tiên.",
            "**Các loại probe.** `httpGet` đạt khi status từ 200 tới 399; `tcpSocket` đạt ngay khi port nhận kết nối, kể cả khi app phía sau bị treo; `exec` chạy một lệnh trong container. `port` có thể là tên của container port (`http`).",
        ]),

        flow("probes", {
            alt: "Kubelet probe một pod api. Startup thất bại trong lúc cache được nạp, rồi readiness nối pod vào Service. Khi Postgres lỗi, readiness đưa pod ra khỏi Service mà không restart. Khi process bị treo, liveness khởi động lại container.",
            caption: "Readiness đưa pod vào và ra khỏi Service; chỉ liveness mới khởi động lại container.",
            text: {
                title: "Mỗi loại probe làm gì với một pod",
                "links.svc-api": "traffic", "links.kubelet-api": "probe",
                "steps.0.caption": "Một pod api mới khởi động. Kubelet chạy các probe của nó; Service chưa gửi gì tới pod.",
                "steps.1.caption": "Startup probe gọi /health mỗi 2 giây và thất bại trong lúc cache được nạp (khoảng 20 giây, tới 50). Readiness và liveness phải chờ.", "steps.1.effect": "đang boot, startup lỗi",
                "steps.2.caption": "Startup đạt trong ngân sách 30 x 2 giây = 60 giây. Giờ readiness và liveness bắt đầu chạy.", "steps.2.effect": "startup đã đạt",
                "steps.3.caption": "Readiness trên /ready đạt: pod gia nhập endpoint của Service và bắt đầu nhận traffic.",
                "steps.4.caption": "Postgres failover trong 40 giây. /ready, chạy SELECT 1, bắt đầu thất bại.", "steps.4.effect": "failover 40 giây",
                "steps.5.caption": "Readiness thất bại 2 lần, cách nhau 5 giây. Pod rời Service sau khoảng 10 giây, và không có gì bị restart.", "steps.5.effect": "chưa ready, RESTARTS 0",
                "steps.6.caption": "Postgres đã trở lại. Lần /ready đạt đầu tiên đưa pod về lại Service, không phải boot lại 20 giây.", "steps.6.effect": "ready trở lại",
                "steps.7.caption": "Process bị treo thì khác: /health thất bại 3 lần, cách nhau 10 giây. Sau khoảng 30 giây liveness khởi động lại container.", "steps.7.effect": "liveness thất bại",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Cho api cả ba probe: startup cho việc nạp cache chậm, readiness cho phép kiểm tra dependency, liveness chỉ cho riêng process:"),
        code("yaml", `
      containers:
        - name: api
          image: ghcr.io/rice-rocket/api:1.4.0
          ports:
            - name: http
              containerPort: 3000
          startupProbe:              # up to 30 x 2 s = 60 s to boot
            httpGet:
              path: /health
              port: http
            periodSeconds: 2
            failureThreshold: 30
          readinessProbe:            # out of the Service 10 s after Postgres stops answering
            httpGet:
              path: /ready
              port: http
            periodSeconds: 5
            failureThreshold: 2
          livenessProbe:             # a hung process is restarted after about 30 s
            httpGet:
              path: /health
              port: http
            periodSeconds: 10
            timeoutSeconds: 2
            failureThreshold: 3`, "k8s/api-deployment.yaml"),
        callout("info", "Giữ /health thật rẻ",
            "`/health` nên trả lời từ bộ nhớ: không query database, không gọi service khác, không làm việc gì tăng theo tải. Nếu nó cần một lock hoặc một queue mà các request handler cũng dùng, một pod đang bận có thể trông như bị treo và bị khởi động lại vào đúng lúc tệ nhất."),

        h2("Kiểm chứng"),
        code("bash", `
kubectl apply -f k8s/api-deployment.yaml
kubectl -n rice-rocket rollout status deployment/api
kubectl -n rice-rocket get pods -l app=api -w
# api-6c5f9d7b8f-2xk4p   0/1   Running   0   12s   (startup probe still failing: no traffic)
# api-6c5f9d7b8f-2xk4p   1/1   Running   0   24s   (readiness passed: in the Service)
kubectl -n rice-rocket describe pod -l app=api | grep -E "Liveness|Readiness|Startup"
#   Liveness:   http-get http://:http/health delay=0s timeout=2s period=10s #success=1 #failure=3
#   Readiness:  http-get http://:http/ready delay=0s timeout=1s period=5s #success=1 #failure=2
#   Startup:    http-get http://:http/health delay=0s timeout=1s period=2s #success=1 #failure=30
kubectl -n rice-rocket get endpointslices -l kubernetes.io/service-name=api
# a pod that fails /ready drops out of ENDPOINTS within about 10 s; RESTARTS stays 0`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Cùng một endpoint cho readiness và liveness.** Nếu cả hai gọi `/ready`, một lần database sập sẽ khởi động lại mọi pod; nếu cả hai gọi `/health`, các pod không kết nối được Postgres vẫn tiếp tục nhận traffic. Hãy xem `kubectl describe pod`: hai dòng đó phải có path khác nhau.",
            "**Dùng `initialDelaySeconds` làm ngân sách khởi động.** Một độ trễ cố định hoặc quá ngắn trên node nguội, hoặc phí thời gian trên node đã nóng. Hãy dùng startup probe; nhận ra vấn đề qua các event `Liveness probe failed` theo sau là `Back-off restarting failed container`.",
            "**Một readiness probe `tcpSocket` cho một api HTTP.** Nó đạt trong khi event loop bị kẹt hoặc database đã mất, vì kernel vẫn nhận kết nối. Hãy dùng `httpGet` trên một endpoint làm việc thật.",
        ]),

        challenge("chal_quiz_k8s_131"),
        p("Giờ hãy sửa các probe. Trình soạn thảo bắt đầu từ Deployment của api với ba probe bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh chính là những probe đã gây ra sự cố. Chạy code sẽ chạy mô phỏng một lần khởi động chậm, một lần khởi động nguội, một lần failover Postgres và một process bị treo trên dòng thời gian của một pod."),
        challenge("chal_coding_k8s_132"),
    ],
});
