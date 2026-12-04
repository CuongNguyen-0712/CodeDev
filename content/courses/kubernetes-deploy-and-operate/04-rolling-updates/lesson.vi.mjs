// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Rolling update, maxSurge và rollback",
    description:
        "Một lần release giờ ăn trưa đưa api của Rice Rocket từ 6 pod đang phục vụ xuống còn 5, một image bị crash được release dưới tag `latest`, và một rollout bị kẹt làm treo pipeline 10 phút. Bạn sẽ học cách Deployment controller thay thế pod (maxSurge, maxUnavailable, minReadySeconds), cách nó báo một rollout bị kẹt, và cách rollback về một phiên bản bạn gọi được tên.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "api chạy trên cluster dưới dạng một Deployment 6 replica, và giờ cao điểm trưa cần đủ cả 6. Các release được đưa ra bằng `kubectl apply` từ pipeline CI. Ba release trong một tuần hỏng theo ba cách khác nhau, và lần nào team cũng không nói nhanh được phiên bản nào đang chạy hay làm sao lấy lại phiên bản trước.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là Deployment mà pipeline apply. Job CI thay dòng image rồi chạy `kubectl apply -f k8s/api-deployment.yaml`:"),
        code("yaml", `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: rice-rocket
spec:
  replicas: 6
  revisionHistoryLimit: 0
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
          image: ghcr.io/rice-rocket/api:latest
          ports:
            - name: http
              containerPort: 3000
          readinessProbe:
            httpGet:
              path: /ready
              port: http
            periodSeconds: 5`, "k8s/api-deployment.yaml"),
        bullets([
            "Thứ Hai 12:05: một release giữa giờ cao điểm trưa. `kubectl get rs` cho thấy 5 pod cũ sẵn sàng và 3 pod mới đang khởi động; độ trễ p95 tăng gấp đôi cho tới khi rollout xong.",
            "Thứ Tư: image 1.5.0 crash khi khởi động. Tag trong manifest là `latest`, nên `kubectl describe` không cho biết build nào đang chạy, và `kubectl rollout undo` trả lời `no rollout history found` vì `revisionHistoryLimit: 0` xóa mọi ReplicaSet cũ.",
            "Thứ Sáu: `kubectl rollout status` trong pipeline chờ 10 phút một pod không bao giờ sẵn sàng, rồi job CI hết thời gian mà không nói vì sao.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một rollout là hai ReplicaSet.** Thay đổi pod template (ở đây là image) tạo một ReplicaSet mới; Deployment controller scale nó lên và scale cái cũ xuống. ReplicaSet cũ ở lại với 0 replica như một revision bạn có thể quay về.",
            "**`maxSurge` và `maxUnavailable` quyết định nhịp độ.** `maxSurge` là số pod được phép tồn tại vượt quá `replicas`; `maxUnavailable` là số pod trong `replicas` được phép không khả dụng. Cả hai nhận một số hoặc một phần trăm; phần trăm của `maxSurge` làm tròn **lên**, của `maxUnavailable` làm tròn **xuống**. Mặc định là 25% và 25%: với 6 replica, tối đa 8 pod và có thể chỉ còn 5 pod khả dụng. `maxSurge: 1, maxUnavailable: 0` thêm một pod, chờ tới khi nó khả dụng, bỏ một pod cũ, rồi lặp lại. Cả hai bằng 0 sẽ bị từ chối, vì không có gì nhúc nhích được.",
            "**Khả dụng nghĩa là sẵn sàng đủ lâu.** Một pod sẵn sàng khi readiness probe của nó đạt; nó khả dụng khi đã sẵn sàng liên tục trong `minReadySeconds` (mặc định 0). Một pod crash 5 giây sau lần probe tốt đầu tiên sẽ không bao giờ được tính khi có `minReadySeconds: 10`.",
            "**Rollout bị kẹt được báo, không được hoàn tác.** Nếu rollout không tiến triển trong `progressDeadlineSeconds` (mặc định 600), điều kiện `Progressing` chuyển thành `False` với lý do `ProgressDeadlineExceeded` và `kubectl rollout status` thoát với exit code khác 0. Kubernetes không tự rollback; pipeline hoặc một người phải chạy `kubectl rollout undo`.",
            "**Lịch sử gọi được tên.** `revisionHistoryLimit` (mặc định 10) là số ReplicaSet cũ được giữ lại cho `kubectl rollout undo`. Mỗi revision chỉ hữu ích tới mức tag image của nó: `1.5.1` hoặc một digest chỉ đúng một build, `latest` chỉ bất cứ thứ gì được push sau cùng. Annotation `kubernetes.io/change-cause` hiện ra trong `kubectl rollout history`.",
        ]),

        flow("rollout", {
            alt: "Hai hàng sáu ô, ReplicaSet cũ và ReplicaSet mới. Một pod mới được thêm, trở thành available, rồi mới bỏ một pod cũ; chu kỳ lặp lại cho tới khi ReplicaSet mới có 6 pod và ReplicaSet cũ có 0.",
            caption: "Với maxSurge 1 và maxUnavailable 0, api luôn có 6 pod available trong lúc bị thay thế.",
            text: {
                title: "Rolling update, từng pod một",
                "links.deploy-oldrs": "giảm", "links.deploy-newrs": "tăng", "rows.oldrs": "ReplicaSet cũ", "rows.newrs": "ReplicaSet mới",
                "steps.0.caption": "api chạy 6 pod cũ, tất cả đều ready. maxSurge là 1 và maxUnavailable là 0.",
                "steps.1.caption": "Image mới tạo một ReplicaSet mới và surge thêm một pod: có 7 pod, nhưng chỉ 6 pod cũ là available.", "steps.1.beats.1.mark": "đang khởi động",
                "steps.2.caption": "Pod mới đạt readiness và giữ ready đủ minReadySeconds (10): nó available, vậy có 7 pod available.", "steps.2.beats.0.mark": "available",
                "steps.3.caption": "Chỉ lúc này một pod cũ mới bị bỏ: 6 available, không bao giờ ít hơn.",
                "steps.4.caption": "Chu kỳ lặp lại: surge một pod mới, chờ nó available, bỏ một pod cũ.",
                "steps.5.caption": "ReplicaSet cũ về 0 và ReplicaSet mới đạt 6/6. Nó được giữ lại như một revision cho kubectl rollout undo.", "steps.5.beats.0.mark": "6/6 available",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Khóa học CI đã gắn tag phiên bản cho mọi image. Giờ Deployment rollout mỗi lần một pod, tính một pod sau 10 giây sẵn sàng, báo rollout bị kẹt sau 5 phút và giữ 5 revision:"),
        code("yaml", `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: rice-rocket
  annotations:
    kubernetes.io/change-cause: "api 1.5.1: retry MoMo payment webhooks"
spec:
  replicas: 6
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1          # one extra pod during the rollout
      maxUnavailable: 0    # never fewer than 6 serving
  minReadySeconds: 10
  progressDeadlineSeconds: 300
  revisionHistoryLimit: 5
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
          readinessProbe:
            httpGet:
              path: /ready
              port: http
            periodSeconds: 5`, "k8s/api-deployment.yaml"),
        p("Bước deploy chờ rollout và rollback khi nó thất bại, nên một release lỗi không bao giờ bị bỏ dở giữa chừng:"),
        code("bash", `
kubectl apply -f k8s/api-deployment.yaml
if ! kubectl rollout status deployment/api -n rice-rocket --timeout=6m; then
  kubectl rollout undo deployment/api -n rice-rocket
  kubectl rollout status deployment/api -n rice-rocket --timeout=6m
  exit 1
fi`, "deploy/rollout.sh"),
        callout("info", "Vì sao một pod dư chứ không nhiều hơn",
            "Mỗi pod surge cần chỗ trên một node. Với `maxSurge: 1`, cluster cần năng lực dư cho một pod api (theo request của nó, bài 5), và một lần rollout 6 pod mất khoảng 6 x (thời gian khởi động + 10 s). Surge lớn hơn thì nhanh hơn nhưng cần nhiều chỗ dư hơn; `maxUnavailable` trên 0 cũng nhanh hơn, nhưng chỉ nên dùng ngoài giờ cao điểm."),

        h2("Kiểm chứng"),
        code("bash", `
kubectl apply -f k8s/api-deployment.yaml
kubectl rollout status deployment/api -n rice-rocket
# Waiting for deployment "api" rollout to finish: 1 out of 6 new replicas have been updated...
# ...
# deployment "api" successfully rolled out
kubectl get rs -n rice-rocket -l app=api       # old ReplicaSet at 0, new one at 6/6
kubectl rollout history deployment/api -n rice-rocket
# REVISION  CHANGE-CAUSE
# 7         api 1.5.0: new courier tracking
# 8         api 1.5.1: retry MoMo payment webhooks
kubectl rollout undo deployment/api -n rice-rocket --to-revision=7   # back to a named version`, "terminal"),
        p("Trong lúc rollout, `kubectl get deploy api -n rice-rocket -w` không bao giờ cho thấy `AVAILABLE` dưới 6."),

        h2("Lỗi thường gặp"),
        bullets([
            "**`latest` và `imagePullPolicy`.** Với tag `latest`, apply lại cùng một manifest không thay đổi gì (template không đổi), và các node có thể chạy những build khác nhau được pull vào những thời điểm khác nhau. Phát hiện bằng `kubectl get pods -o jsonpath='{..imageID}'` cho thấy nhiều digest cho một tag; sửa bằng một tag phiên bản hoặc một digest.",
            "**`kubectl apply` xóa bỏ một lần undo.** `kubectl rollout undo` thay đổi Deployment đang chạy, không phải file trong git. Lần `kubectl apply` file tiếp theo lại đưa phiên bản lỗi lên. Sau một lần undo, hãy sửa cả dòng image trong repository.",
            "**Không có readiness probe thì không có bảo vệ.** Không có readiness probe, một pod sẵn sàng ngay khi container của nó khởi động, nên `maxUnavailable: 0` vẫn vô tư bỏ pod cũ để lấy pod mới chưa phục vụ được. Hãy kiểm tra `kubectl describe pod` có liệt kê `Readiness:` cho container api (bài 3).",
        ]),

        challenge("chal_quiz_k8s_141"),
        p("Giờ hãy làm cho rollout của api an toàn. Trình soạn thảo chứa Deployment với các khối chính bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố ý lặp lại lỗi của tuần này. Chạy code sẽ rollout một image khỏe và một image không bao giờ sẵn sàng bằng một trình mô phỏng Deployment controller và báo số pod mà nó thấy."),
        challenge("chal_coding_k8s_142"),
    ],
});
