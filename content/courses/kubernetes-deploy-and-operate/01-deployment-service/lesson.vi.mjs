// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Deployment và Service cho một API",
    description:
        "Các manifest đầu tiên của Rice Rocket chạy api dưới dạng một Pod trần sau một Service không chọn được gì, rồi sau một Service chuyển tiếp tới sai port. Bạn sẽ học bốn object đứng sau một API đang chạy - Pod, ReplicaSet, Deployment, Service - và cách label, selector và port gắn chúng với nhau, rồi viết Deployment và Service cho api.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Image api do CI build (ghcr.io/rice-rocket/api) chuyển từ một VPS sang một cluster Kubernetes được quản lý, namespace rice-rocket. Lần thử đầu tiên chạy được, nhưng các lời gọi tới Service bị từ chối, và sau khi nhà cung cấp nâng cấp các node thì api biến mất luôn.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là thứ được apply đầu tiên. `kubectl apply` chấp nhận cả hai object mà không báo một lỗi nào:"),
        code("yaml", `
apiVersion: v1
kind: Pod
metadata:
  name: api
  namespace: rice-rocket
  labels:
    app.kubernetes.io/name: api
spec:
  containers:
    - name: api
      image: ghcr.io/rice-rocket/api:1.4.0
      ports:
        - containerPort: 3000
---
apiVersion: v1
kind: Service
metadata:
  name: api
  namespace: rice-rocket
spec:
  selector:
    app: api
  ports:
    - port: 80
      targetPort: 80`, "k8s/api.yaml"),
        bullets([
            "`curl http://api/health` từ một pod khác: `Connection refused`.",
            "Sau khi sửa selector: vẫn `Connection refused`, giờ đã có một endpoint được liệt kê.",
            "Sau khi nhà cung cấp drain các node để nâng cấp, `kubectl get pod api` trả lời `NotFound`.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Pod là một hoặc nhiều container được xếp lịch cùng nhau trên một node.** Không có gì tạo lại một Pod do chính bạn tạo: khi node của nó bị drain hoặc hỏng, nó mất luôn.",
            "**Deployment giữ N bản sao đang chạy.** Nó tạo một ReplicaSet, ReplicaSet tạo pod từ `spec.template` cho tới khi có đủ `replicas` pod; khi một pod biến mất, nó tạo pod mới. `spec.selector` cho biết nó sở hữu những pod nào và phải khớp với `spec.template.metadata.labels`, nếu không API server sẽ từ chối object.",
            "**Label là cách các object tìm thấy nhau.** Hãy dùng các key được khuyến nghị (`app.kubernetes.io/name`, `app.kubernetes.io/part-of`): `name` định danh app này, `part-of` định danh cả sản phẩm, nên chọn theo `part-of` sẽ vớ luôn cả pod của các team khác.",
            "**Service là một tên và địa chỉ ổn định đứng trước những pod luôn thay đổi.** `selector` của nó chọn các pod đã sẵn sàng có label khớp mọi key; chúng trở thành endpoint của nó. Bên trong cluster, nó trả lời tại `<service>.<namespace>.svc.cluster.local`, hoặc chỉ `api` nếu gọi từ cùng namespace.",
            "**`port` và `targetPort` là hai port khác nhau.** `port` là port mà client gọi trên Service; `targetPort` là port trên pod nhận traffic. Hãy đặt tên cho container port (`name: http`) và dùng `targetPort: http`, để Service đi theo container.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Thay Pod trần bằng một Deployment ba replica, và trỏ Service vào đúng label và port có tên của api:"),
        code("yaml", `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: rice-rocket
spec:
  replicas: 3
  selector:
    matchLabels:
      app.kubernetes.io/name: api
  template:
    metadata:
      labels:
        app.kubernetes.io/name: api
        app.kubernetes.io/part-of: rice-rocket
    spec:
      containers:
        - name: api
          image: ghcr.io/rice-rocket/api:1.4.0
          ports:
            - name: http
              containerPort: 3000
---
apiVersion: v1
kind: Service
metadata:
  name: api
  namespace: rice-rocket
spec:
  type: ClusterIP
  selector:
    app.kubernetes.io/name: api
  ports:
    - name: http
      port: 80
      targetPort: http`, "k8s/api.yaml"),
        callout("info", "Vì sao selector không bao giờ đổi",
            "`spec.selector` của một Deployment không thể sửa sau khi tạo. Hãy chọn label một lần (`app.kubernetes.io/name`), rồi thoải mái thêm label mới vào template: selector chỉ cần một tập con của chúng."),

        h2("Kiểm chứng"),
        code("bash", `
kubectl apply -f k8s/api.yaml
kubectl -n rice-rocket rollout status deployment/api
# deployment "api" successfully rolled out
kubectl -n rice-rocket get pods -l app.kubernetes.io/name=api
# NAME                   READY   STATUS    RESTARTS   AGE
# api-6c9d7b8f4b-4qk2m   1/1     Running   0          40s
# api-6c9d7b8f4b-9hx7p   1/1     Running   0          40s
# api-6c9d7b8f4b-tz5dw   1/1     Running   0          40s
kubectl -n rice-rocket get endpointslices -l kubernetes.io/service-name=api
# NAME        ADDRESSTYPE   PORTS   ENDPOINTS                         AGE
# api-x7c2m   IPv4          3000    10.8.1.14,10.8.2.9,10.8.0.22      41s
kubectl -n rice-rocket run curl --rm -it --image=curlimages/curl -- curl -sS http://api/health
# {"status":"ok"}
kubectl -n rice-rocket delete pod -l app.kubernetes.io/name=api --wait=false
kubectl -n rice-rocket get pods -l app.kubernetes.io/name=api   # three new pods, new names`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Service chọn quá nhiều.** Chọn theo `app.kubernetes.io/part-of: rice-rocket` sẽ thêm cả các pod `web` và `courier-matcher`, nên một số lời gọi api rơi vào sai app. Phát hiện bằng `kubectl get endpointslices` (nhiều địa chỉ hơn số pod api); hãy chọn theo `app.kubernetes.io/name`.",
            "**Để `targetPort` ở giá trị mặc định.** Không có `targetPort`, nó bằng `port` (80) và các endpoint trỏ tới một port không có gì lắng nghe: endpoint có tồn tại, nhưng lời gọi bị từ chối. Hãy xem cột PORTS của EndpointSlice.",
            "**Debug bằng `kubectl run` rồi quên mất nó.** Một pod khởi động bằng tay không thuộc Deployment nào: nó không sống sót qua lần drain nào và lọt vào các selector theo `part-of`. Hãy dùng `--rm -it` cho pod dùng một lần và xóa những pod còn sót lại.",
        ]),

        challenge("chal_quiz_k8s_111"),
        p("Giờ hãy viết các manifest. Trình soạn thảo bắt đầu từ Deployment và Service của api với các khối chính bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố ý lặp lại lỗi của lần thử đầu tiên. Chạy code sẽ apply file vào một namespace mô phỏng cũng đang chạy các pod Rice Rocket khác, liệt kê các endpoint của Service và gọi api qua nó."),
        challenge("chal_coding_k8s_112"),
    ],
});
