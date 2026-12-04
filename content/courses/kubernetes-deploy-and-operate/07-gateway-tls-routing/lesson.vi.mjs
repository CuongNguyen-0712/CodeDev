// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Gateway API: TLS và định tuyến theo path",
    description:
        "Cluster của Rice Rocket vẫn định tuyến qua controller ingress-nginx của cộng đồng, vốn đã bị cho nghỉ hưu, và một annotation của nó đã lặng lẽ gửi một trang marketing tới api. Bạn sẽ học các vai trò trong Gateway API - GatewayClass, Gateway, HTTPRoute - listener có TLS, cách route gắn vào, cách chọn một path match và cách redirect và rewrite hoạt động, rồi viết các route cho ricerocket.vn.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "api và web app chạy dưới dạng các Service `api` và `web` (mỗi cái port 80) trong namespace `rice-rocket`. Traffic từ bên ngoài đi vào qua một Ingress do controller ingress-nginx của cộng đồng phục vụ. Controller đó đã bị cho nghỉ hưu, nên team chuyển sang Gateway API mà cluster được quản lý hỗ trợ, và nhân tiện sửa những bất ngờ về định tuyến của cách thiết lập cũ.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là Ingress mà cluster chạy cho tới giờ. Controller đứng sau nó, dự án ingress-nginx của cộng đồng, đã bị Kubernetes SIG Network cho nghỉ hưu: việc cho nghỉ hưu được công bố vào tháng 11/2025 và việc bảo trì ở mức cố gắng tối đa đã kết thúc vào tháng 3/2026, nên nó không còn nhận bản vá bảo mật nào nữa."),
        code("yaml", `
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: site
  annotations:
    nginx.ingress.kubernetes.io/use-regex: "true"
    nginx.ingress.kubernetes.io/rewrite-target: /$2
spec:
  ingressClassName: nginx
  tls:
    - hosts: [ricerocket.vn, api.ricerocket.vn]
      secretName: ricerocket-tls
  rules:
    - host: ricerocket.vn
      http:
        paths:
          - path: /api(/|$)(.*)
            pathType: ImplementationSpecific
            backend: { service: { name: api, port: { number: 80 } } }
          - path: /
            pathType: Prefix
            backend: { service: { name: web, port: { number: 80 } } }`, "k8s/ingress.yaml"),
        bullets([
            "Một nửa hành vi nằm trong các annotation riêng của controller: regex, rewrite và redirect từ HTTP sang HTTPS đều đổi nghĩa với một controller khác.",
            "Một phiên bản regex trước đó (`/api(.*)`) đã gửi `https://ricerocket.vn/apiary-docs`, một trang marketing, tới api, và api trả lời 404.",
            "Team platform và team app sửa cùng một object: một lỗi gõ sai trong path của một app từng làm hỏng khối TLS cho mọi host.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Ba object, ba chủ sở hữu.** Một **GatewayClass** chỉ ra một implementation; cluster được quản lý cung cấp sẵn một cái (ở đây là `managed`). Một **Gateway** là một điểm vào cùng các listener của nó, thuộc về người vận hành cluster. Một **HTTPRoute** thuộc về team app và cho biết request đi đâu. Tất cả đều là `gateway.networking.k8s.io/v1`.",
            "**Listener.** Mỗi listener có một `name`, một `protocol` (`HTTP` hoặc `HTTPS`), một `port` và tùy chọn một `hostname`. Một listener HTTPS kết thúc TLS (`tls.mode: Terminate`, mặc định) bằng chứng chỉ trong `tls.certificateRefs`, một Secret `kubernetes.io/tls` mà cert-manager có thể tự gia hạn. `allowedRoutes.namespaces` (mặc định `Same`) cho biết namespace nào được gắn route.",
            "**Cách một route gắn vào.** `parentRefs` chỉ ra Gateway và, với `sectionName`, một listener. Route chỉ được chấp nhận khi listener đó cho phép namespace của nó và `hostnames` của nó giao với hostname của listener. `kubectl get httproute` cho thấy kết quả trong `status.parents[].conditions` (`Accepted`, `ResolvedRefs`).",
            "**Path match hoạt động theo từng đoạn.** `PathPrefix /api` khớp `/api`, `/api/` và `/api/orders`, không bao giờ khớp `/apiary-docs`. `Exact /api` chỉ khớp `/api`. Một rule không có `matches` khớp mọi path. Khi nhiều rule cùng khớp, rule cụ thể nhất thắng: `Exact` trước `PathPrefix`, rồi tới path dài nhất.",
            "**Filter.** `RequestRedirect` trả lời bằng một redirect (`scheme: https`, `statusCode: 301`). `URLRewrite` với `ReplacePrefixMatch` thay phần prefix đã khớp, nên `/api/orders` tới backend dưới dạng `/orders`.",
            "**`backendRefs` chỉ ra một port của Service.** `port: 80` là port của Service; Service chuyển tiếp tới `targetPort` của nó. Một tham chiếu tới Service hoặc port không tồn tại khiến route trả lời 500 cho rule đó.",
        ]),

        flow("gateway", {
            alt: "Một request của khách đến listener HTTPS của Gateway, nơi kết thúc TLS. HTTPRoute được gắn vào khớp /api/health với PathPrefix /api và gửi tới api sau khi viết lại thành /health. /apiary-docs không khớp và đi tới web. Một request http thường nhận về redirect 301.",
            caption: "Listener nhận kết nối, path match của route chọn backend.",
            text: {
                title: "Một request gặp Gateway",
                "nodes.client": "Khách hàng",
                "links.gw-route": "được gắn",
                "steps.0.caption": "Gateway có một listener HTTPS và một listener HTTP. HTTPRoute site được gắn vào listener HTTPS và có hai rule.",
                "steps.1.caption": "Một khách hàng gọi https://ricerocket.vn/api/health. Listener HTTPS kết thúc TLS bằng chứng chỉ ricerocket-tls.", "steps.1.effect": "đã kết thúc TLS",
                "steps.2.caption": "Route được chấp nhận cho ricerocket.vn. Rule đầu tiên, PathPrefix /api, khớp /api/health.",
                "steps.3.caption": "URLRewrite đổi prefix, nên request tới api dưới dạng /health.",
                "steps.4.caption": "Một khách khác gọi /apiary-docs. PathPrefix so khớp theo segment: /api không khớp /apiary-docs, nên rule / gửi nó tới web.",
                "steps.5.caption": "Một request http:// thường đến listener HTTP, nơi chỉ redirect: một 301 sang https.", "steps.5.effect": "301 sang https",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Một file, `k8s/routes.yaml`, trong repository. Gateway có một listener HTTPS với chứng chỉ của site và một listener HTTP chỉ để redirect; `site` phục vụ ricerocket.vn và các lời gọi `/api` của nó; `api` phục vụ host dành cho đối tác:"),
        code("yaml", `
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: public
  namespace: rice-rocket
spec:
  gatewayClassName: managed
  listeners:
    - name: https
      protocol: HTTPS
      port: 443
      tls:
        mode: Terminate
        certificateRefs:
          - name: ricerocket-tls
    - name: http
      protocol: HTTP
      port: 80
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: redirect-to-https
  namespace: rice-rocket
spec:
  parentRefs:
    - name: public
      sectionName: http
  hostnames: ["ricerocket.vn", "api.ricerocket.vn"]
  rules:
    - filters:
        - type: RequestRedirect
          requestRedirect:
            scheme: https
            statusCode: 301
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: site
  namespace: rice-rocket
spec:
  parentRefs:
    - name: public
      sectionName: https
  hostnames: ["ricerocket.vn"]
  rules:
    - matches:
        - path: { type: PathPrefix, value: /api }
      filters:
        - type: URLRewrite
          urlRewrite:
            path: { type: ReplacePrefixMatch, replacePrefixMatch: / }
      backendRefs:
        - name: api
          port: 80
    - matches:
        - path: { type: PathPrefix, value: / }
      backendRefs:
        - name: web
          port: 80
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: api
  namespace: rice-rocket
spec:
  parentRefs:
    - name: public
      sectionName: https
  hostnames: ["api.ricerocket.vn"]
  rules:
    - backendRefs:
        - name: api
          port: 80`, "k8s/routes.yaml"),
        callout("info", "Giữ Ingress cũ cho tới lúc chuyển",
            "Gateway mới có địa chỉ riêng. Hãy apply nó bên cạnh Ingress, kiểm tra bằng `curl --resolve`, rồi chuyển các bản ghi DNS; chỉ xóa Ingress sau khi địa chỉ cũ đã ngừng nhận traffic."),

        h2("Kiểm chứng"),
        code("bash", `
kubectl apply -f k8s/routes.yaml
kubectl -n rice-rocket get gateway public
# NAME     CLASS     ADDRESS        PROGRAMMED   AGE
# public   managed   203.0.113.20   True         40s
kubectl -n rice-rocket get httproute
# NAME                HOSTNAMES                               AGE
# api                 ["api.ricerocket.vn"]                   40s
# redirect-to-https   ["ricerocket.vn","api.ricerocket.vn"]   40s
# site                ["ricerocket.vn"]                       40s
kubectl -n rice-rocket get httproute site -o jsonpath='{.status.parents[0].conditions[*].reason}'
# Accepted ResolvedRefs
IP=203.0.113.20
curl -sI --resolve ricerocket.vn:80:$IP http://ricerocket.vn/menu | head -2
# HTTP/1.1 301 Moved Permanently
# location: https://ricerocket.vn/menu
curl -s --resolve ricerocket.vn:443:$IP https://ricerocket.vn/api/health   # {"status":"ok"} from the api
curl -s -o /dev/null -w '%{http_code}\\n' --resolve ricerocket.vn:443:$IP https://ricerocket.vn/apiary-docs   # 200 from web`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Dùng `Exact` trong khi ý định là prefix.** `type: Exact, value: /api` khớp `/api` và không gì bên dưới nó, nên `/api/orders` rơi xuống web app và trả về trang 404 của nó với status 200. Hãy kiểm tra backend trong access log, không chỉ status code.",
            "**Dùng container port trong `backendRefs`.** `port: 3000` chỉ tới một port của Service không tồn tại: `ResolvedRefs` chuyển thành `False` với `BackendNotFound` và rule trả lời 500. Hãy dùng port của Service (80).",
            "**Route không bao giờ gắn vào.** Một `sectionName` không chỉ tới listener nào, `hostnames` nằm ngoài hostname của listener, hoặc một namespace mà listener không cho phép đều để route không được gắn, và request nhận 404 hoặc đi sai route. Hãy đọc `status.parents[].conditions` sau mỗi lần apply.",
        ]),

        challenge("chal_quiz_k8s_171"),
        p("Giờ hãy viết các route. Trình soạn thảo chứa `k8s/routes.yaml` với các khối chính bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố ý mang các lỗi ở trên. Chạy code sẽ gửi các request HTTPS và HTTP thường qua một trình mô phỏng Gateway và cho thấy status, backend và path mà mỗi request tới được."),
        challenge("chal_coding_k8s_172"),
    ],
});
