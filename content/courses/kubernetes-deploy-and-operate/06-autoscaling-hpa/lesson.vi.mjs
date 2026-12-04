// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Horizontal Pod Autoscaler với tải thật",
    description:
        "Autoscaler đầu tiên của Rice Rocket hiện `<unknown>/70%` và không bao giờ scale, một lần release giữa giờ cao điểm trưa cắt 9 pod xuống còn 3, và sau giờ cao điểm số pod dao động lên xuống mỗi phút. Bạn sẽ học cách HorizontalPodAutoscaler tính số pod (mức sử dụng so với request, dung sai, giới hạn), cách các window trong behavior chặn việc dao động, và vì sao Deployment phải thôi đặt replicas.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Đơn hàng tới theo hai đợt, quanh 11:00 và 18:00, với traffic khoảng gấp ba ban đêm. api chạy cố định 9 pod cả ngày để chịu được giờ cao điểm, nên ban đêm phần lớn cluster bị lãng phí. Team thêm một autoscaler, và nó hỏng theo ba cách khác nhau ngay trong tuần đầu tiên.",
    },

    content: [
        h2("Bối cảnh"),
        p("Lần thử đầu tiên, được pipeline release apply cùng với Deployment:"),
        code("yaml", `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: rice-rocket
spec:
  replicas: 3
  # ... selector and template, the container has no resources: block
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: api
  namespace: rice-rocket
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: api
  minReplicas: 3
  maxReplicas: 12
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 0`, "k8s/api.yaml"),
        bullets([
            "Ngày 1: `kubectl get hpa` hiện `TARGETS <unknown>/70%` cả ngày và 3 pod suốt giờ cao điểm trưa. `kubectl describe hpa api` báo `failed to get cpu utilization: missing request for cpu in container api`.",
            "Ngày 2, sau khi thêm CPU request: HPA đạt 9 pod lúc 11:20. Lúc 11:40 pipeline apply một release và Deployment tụt xuống 3 pod; độ trễ p95 tăng từ 180 ms lên 2,4 s trong hai phút.",
            "Ngày 3, buổi tối: với tải dao động từng phút, số pod đi 6, 4, 7, 4, 7... và mỗi pod mới đều trải qua những giây đầu ở trạng thái nguội.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**HPA thay đổi kích thước một workload theo một metric.** `scaleTargetRef` chỉ ra Deployment; `minReplicas` và `maxReplicas` giới hạn số lượng. Nó cần Metrics Server (các cluster được quản lý có sẵn) để đọc CPU của pod.",
            "**Utilization là phần trăm của request.** `type: Utilization, averageUtilization: 70` nghĩa là \"CPU sử dụng trung bình = 70% của `resources.requests.cpu`\". Một container không có CPU request thì không có mốc 100%, nên metric là `<unknown>` và không có gì được scale. `type: AverageValue` thì nhận một lượng cho mỗi pod (`averageValue: 175m`); một số `70` trần ở đó nghĩa là 70 core nguyên.",
            "**Công thức.** Mỗi 15 giây: `desired = ceil(current x currentMetric / target)`, bị kẹp trong các giới hạn. Trong phạm vi 10% quanh target (tỷ lệ từ 0,9 tới 1,1), nó giữ nguyên số lượng. 3 pod ở mức 240% request so với target 70% sẽ muốn `ceil(3 x 240 / 70) = 11` pod.",
            "**`behavior` điều chỉnh nhịp thay đổi.** `scaleUp.policies` đặt trần cho tốc độ thêm pod (`type: Percent, value: 100, periodSeconds: 60` = tối đa gấp đôi mỗi phút); `scaleDown.stabilizationWindowSeconds` khiến HPA dùng khuyến nghị cao nhất trong window đó trước khi bỏ pod (mặc định 300 giây). Window bằng 0 sẽ chạy theo mọi lần tải giảm nhẹ và dao động liên tục.",
            "**Chỉ một chủ sở hữu cho số pod.** Khi một HPA đã scale một Deployment, `spec.replicas` trong manifest trở thành một cuộc giằng co: mỗi lần `kubectl apply` ghi đè nó về giá trị trong file, và HPA cần một lúc để sửa lại. Hãy bỏ `replicas` khỏi manifest và để HPA sở hữu nó.",
        ]),

        flow("hpa", {
            alt: "Một HPA đặt số replicas của Deployment api. Ở giờ cao điểm nó tính ra 11 pod từ mức dùng 240% so với target 70% và scale từ 3 lên 6 rồi 11. Sau cao điểm một cửa sổ 300 giây giữ pod lại, rồi các pod bị bỏ dần về 3.",
            caption: "Công thức quyết định kích thước, policy scaleUp đặt nhịp, và cửa sổ scaleDown ngăn flapping.",
            text: {
                title: "HPA định cỡ api như thế nào",
                "rows.pods": "pod api",
                "links.hpa-deploy": "replicas", "links.deploy-pods": "pod",
                "steps.0.caption": "api chạy 3 pod. HPA giữ minReplicas 3 và maxReplicas 12.",
                "steps.1.caption": "Giờ cao điểm 11:00: 3 pod dùng 240% CPU request so với target 70%. Cứ 15 giây HPA tính ceil(3 x 240 / 70) = 11.", "steps.1.effect": "cần 11 pod",
                "steps.2.caption": "Policy scaleUp cho phép tối đa gấp đôi mỗi phút: 3 pod thành 6.",
                "steps.3.caption": "Phút sau HPA đi từ 6 lên 11, nơi mức dùng là 65% request, nằm trong dung sai 10% quanh 70%.", "steps.3.beats.5.effect": "65%/70%: giữ 11",
                "steps.4.caption": "Cao điểm qua đi và CPU tụt. Cửa sổ scaleDown 300 giây khiến HPA dùng khuyến nghị cao nhất trong 5 phút qua, nên không pod nào bị bỏ.", "steps.4.effect": "cao nhất trong 5 phút", "steps.4.hold": "giữ",
                "steps.5.caption": "Sau 5 phút yên tĩnh, khuyến nghị cao nhất thấp hơn, và các pod dư bị bỏ dần về 3. Cửa sổ 0 sẽ chạy theo mọi lần tụt và bị flapping.",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Mỗi pod giữ chỗ 250m CPU, nên 70% là 175m mỗi pod; tải ban đêm khoảng 450m nằm ở mức 60% trên 3 pod và đỉnh 1,8 core cần 11 pod. Deployment không còn đặt `replicas`:"),
        code("yaml", `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: rice-rocket
spec:
  selector:
    matchLabels:
      app: api
  template:
    metadata:
      labels:
        app: api
    spec:
      containers:
        - name: api
          image: ghcr.io/rice-rocket/api:1.5.1
          ports:
            - name: http
              containerPort: 3000
          resources:
            requests:
              cpu: 250m
              memory: 256Mi
            limits:
              memory: 512Mi
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: api
  namespace: rice-rocket
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: api
  minReplicas: 3
  maxReplicas: 12
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
  behavior:
    scaleUp:
      stabilizationWindowSeconds: 0
      policies:
        - type: Percent
          value: 100              # at most double the pods
          periodSeconds: 60       # per minute
    scaleDown:
      stabilizationWindowSeconds: 300   # remove pods after 5 calm minutes`, "k8s/api.yaml"),
        callout("info", "Vì sao maxReplicas là 12 chứ không phải 50",
            "Giới hạn này bảo vệ những gì đứng sau api: Postgres được quản lý chỉ nhận một số kết nối cố định, và mỗi pod api mở một pool 10 kết nối. Mười hai pod dùng 120 trên 200 kết nối của nó. Chỉ nâng giới hạn cùng với gói database."),

        h2("Kiểm chứng"),
        code("bash", `
kubectl apply -f k8s/api.yaml
kubectl get hpa api -n rice-rocket
# NAME   REFERENCE        TARGETS       MINPODS   MAXPODS   REPLICAS   AGE
# api    Deployment/api   cpu: 60%/70%  3         12        3          2m
kubectl get hpa api -n rice-rocket -w        # during the 11:00 peak
# api    Deployment/api   cpu: 240%/70%   3   12   3
# api    Deployment/api   cpu: 120%/70%   3   12   6
# api    Deployment/api   cpu: 65%/70%    3   12   11
kubectl describe hpa api -n rice-rocket | grep -A5 Events
#   Normal  SuccessfulRescale  New size: 6; reason: cpu resource utilization (percentage of request) above target
kubectl apply -f k8s/api.yaml && kubectl get deploy api -n rice-rocket   # still 11/11 during the peak`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Bỏ `replicas` khỏi một file đã từng được apply.** `kubectl apply` phía client ghi nhớ file được apply lần cuối trong một annotation; khi `replicas` biến mất khỏi file, apply xóa field đó và Deployment tụt về mặc định 1 pod một lần. Hãy chạy `kubectl apply edit-last-applied deployment/api` và xóa `replicas` ở đó trước (hoặc dùng `kubectl apply --server-side`), rồi mới apply file mới.",
            "**Request đặt theo phỏng đoán.** HPA scale theo request, không theo node: request 1 CPU cho một pod dùng 200m giữ utilization ở 20% và HPA không bao giờ thêm pod. Hãy so `kubectl top pods` với các request (bài 5) trước khi tin vào target.",
            "**Khởi động chậm trông như thiếu năng lực.** Một pod cần 40 giây để làm nóng không thêm năng lực nào trong khoảng đó, và HPA có thể thêm còn nhiều pod hơn. Readiness probe (bài 3) giữ pod nguội ngoài Service, và policy scaleUp giữ bước nhảy ở mức tương xứng.",
        ]),

        p("Giờ hãy viết autoscaler. Trình soạn thảo chứa `k8s/api.yaml` với các khối chính bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố ý lặp lại lỗi của tuần đầu tiên. Chạy code sẽ phát lại một ngày tải đã ghi qua một trình mô phỏng autoscaler và báo số pod, các lần scale down và số phút các pod chạy vượt 90% CPU request của chúng."),
        challenge("chal_coding_k8s_162"),
    ],
});
