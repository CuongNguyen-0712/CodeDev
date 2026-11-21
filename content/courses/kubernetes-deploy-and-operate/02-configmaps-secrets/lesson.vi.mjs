// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "ConfigMap, Secret và biến môi trường",
    description:
        "Manifest đầu tiên của Rice Rocket commit mật khẩu database vào git, một lần sửa ConfigMap không bao giờ tới được các pod đang chạy, và một lỗi gõ sai key trong Secret khiến pod mới kẹt ở CreateContainerConfigError. Bạn sẽ học cách kubelet dựng biến môi trường và file của container từ ConfigMap và Secret, khi nào pod đang chạy thấy được thay đổi, rồi nối config và secret cho api đúng cách.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "api giờ chạy dưới dạng một Deployment trong namespace `rice-rocket`, với Postgres là một database được quản lý nằm ngoài cluster. Manifest đầu tiên của nó mang mọi thiết lập và mọi secret dưới dạng các mục `value:` thuần, và ba chuyện đã hỏng chỉ trong một tuần.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là phần container của manifest đầu tiên:"),
        code("yaml", `
      containers:
        - name: api
          image: ghcr.io/rice-rocket/api:1.4.0
          env:
            - name: NODE_ENV
              value: production
            - name: DATABASE_URL
              value: postgres://rocket:Rr-prod-2026!@db.internal.ricerocket.vn:5432/rocket
            - name: JWT_SECRET
              value: k3y-for-signing-tokens`, "k8s/api.yaml"),
        bullets([
            "File nằm trong git, nên mật khẩu database production có trong mọi bản clone và mọi log CI có in manifest ra.",
            "Team chuyển `NODE_ENV` và các biến cùng loại vào một ConfigMap, sửa một giá trị bằng `kubectl edit configmap`, và các pod đang chạy giữ giá trị cũ suốt hai ngày.",
            "Sau khi mật khẩu được chuyển vào một Secret, một lần rollout tạo ra các pod kẹt ở `CreateContainerConfigError` trong khi các pod cũ vẫn phục vụ: manifest đòi key `dbPassword`, còn Secret có `db-password`.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**ConfigMap cho thiết lập, Secret cho secret.** Cả hai đều là map từ key tới chuỗi trong namespace. Giá trị trong `data` của ConfigMap phải là chuỗi: `PORT: 3000` bị từ chối, `PORT: \"3000\"` thì không.",
            "**Đưa vào biến môi trường.** `envFrom: [{ configMapRef: { name: api-config } }]` biến mọi key thành một biến; `env[].valueFrom.secretKeyRef` (hoặc `configMapKeyRef`) chọn một key. Thiếu object hoặc key sẽ để container ở `CreateContainerConfigError`, trừ khi tham chiếu ghi `optional: true`.",
            "**Đưa vào file.** Một volume `secret` (hoặc `configMap`) ghi mỗi key thành một file; `items` chọn key và đặt tên file. Khi mount tại `/run/secrets` với `readOnly: true`, key `jwt-secret` trở thành `/run/secrets/jwt_secret`, đúng đường dẫn mà api vốn đã đọc qua `JWT_SECRET_FILE` (khóa học Docker & Nginx, bài 3).",
            "**Khi nào pod thấy thay đổi.** Biến được đọc một lần, lúc container khởi động: một lần sửa ConfigMap chỉ tới được chúng qua pod mới (`kubectl rollout restart deployment/api`). File được mount thì kubelet cập nhật tại chỗ trong khoảng một phút, trừ khi mount bằng `subPath`, loại này không bao giờ cập nhật.",
            "**Secret mặc định không được mã hóa.** Giá trị của nó là base64, ai đọc được object cũng giải mã được. Thứ bảo vệ nó là RBAC trên `secrets`, mã hóa khi lưu trữ trong cluster, và giữ các giá trị ngoài git: tạo Secret qua một kênh riêng (`kubectl create secret`, hoặc một secrets operator) và để manifest chỉ tham chiếu tới nó.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Tạo Secret một lần cho mỗi cluster từ các file không bao giờ vào repository:"),
        code("bash", `
kubectl -n rice-rocket create secret generic api-secrets \\
  --from-file=db-password=./db-password.txt \\
  --from-file=jwt-secret=./jwt-secret.txt
shred -u ./db-password.txt ./jwt-secret.txt`, "terminal"),
        p("Manifest giữ các thiết lập trong một ConfigMap và chỉ tham chiếu tới Secret. api dựng chuỗi kết nối từ `DATABASE_HOST`, `DATABASE_USER`, `DATABASE_NAME` và `DATABASE_PASSWORD`, nên không có URL chứa mật khẩu nào tồn tại ở đâu cả:"),
        code("yaml", `
apiVersion: v1
kind: ConfigMap
metadata:
  name: api-config
  namespace: rice-rocket
data:
  NODE_ENV: production
  PORT: "3000"
  DATABASE_HOST: db.internal.ricerocket.vn
  DATABASE_USER: rocket
  DATABASE_NAME: rocket
  JWT_SECRET_FILE: /run/secrets/jwt_secret
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: rice-rocket
spec:
  replicas: 3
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
          image: ghcr.io/rice-rocket/api:1.4.0
          ports:
            - name: http
              containerPort: 3000
          envFrom:
            - configMapRef:
                name: api-config
          env:
            - name: DATABASE_PASSWORD
              valueFrom:
                secretKeyRef:
                  name: api-secrets
                  key: db-password
          volumeMounts:
            - name: jwt
              mountPath: /run/secrets
              readOnly: true
      volumes:
        - name: jwt
          secret:
            secretName: api-secrets
            items:
              - key: jwt-secret
                path: jwt_secret`, "k8s/api.yaml"),
        callout("info", "Chủ động rollout một thay đổi config",
            "Một số team đặt hash của ConfigMap vào một annotation của pod template (`checksum/config: <sha256>`), do công cụ deploy của họ sinh ra: khi đó một thay đổi config sẽ thay đổi template, và Deployment tự rollout pod mới. Không có công cụ, hãy chạy `kubectl rollout restart deployment/api` sau khi sửa."),

        h2("Kiểm chứng"),
        code("bash", `
kubectl apply -f k8s/api.yaml
kubectl -n rice-rocket rollout status deployment/api
# deployment "api" successfully rolled out
kubectl -n rice-rocket exec deploy/api -- printenv NODE_ENV DATABASE_HOST
# production
# db.internal.ricerocket.vn
kubectl -n rice-rocket exec deploy/api -- ls -l /run/secrets
# lrwxrwxrwx 1 root root 17 Nov  5 09:12 jwt_secret -> ..data/jwt_secret
kubectl -n rice-rocket get secret api-secrets -o jsonpath='{.data}' | head -c 60
# {"db-password":"UnItcHJvZC0yMDI2IQ==", ...   base64, not encryption
git grep -n "Rr-prod" || echo "no secret in the repository"`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Sai tên key khiến deploy chỉ rollout được một nửa.** Pod mới nằm ở `CreateContainerConfigError` trong khi ReplicaSet cũ vẫn phục vụ, nên trông chẳng có gì sập. Phát hiện bằng `kubectl -n rice-rocket get pods` và `kubectl describe pod`, có event báo `couldn't find key dbPassword in Secret rice-rocket/api-secrets`.",
            "**Tưởng biến sẽ đổi theo lần sửa.** `kubectl edit configmap api-config` không đổi gì trong biến môi trường của các container đang chạy. Kiểm tra bằng `kubectl exec ... printenv`, rồi chạy `kubectl rollout restart deployment/api`.",
            "**Dùng `subPath` cho một file đơn lẻ.** Trông gọn hơn (`mountPath: /run/secrets/jwt_secret`, `subPath: jwt_secret`) nhưng file chỉ được sao chép một lần và không bao giờ cập nhật, nên một secret đã xoay vòng chỉ tới được pod mới. Hãy mount cả thư mục và chọn key bằng `items`.",
        ]),

        p("Giờ hãy nối config và secret cho api. Trình soạn thảo bắt đầu từ file đã sửa với các khối chính bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố ý lặp lại lỗi của manifest đầu tiên. Chạy code sẽ khởi động container api trong một trình mô phỏng kubelet với Secret của cluster và liệt kê các biến và file của nó."),
        challenge("chal_coding_k8s_122"),
    ],
});
