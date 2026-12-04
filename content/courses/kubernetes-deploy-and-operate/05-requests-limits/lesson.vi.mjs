// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Request, limit và OOMKilled",
    description:
        "Các pod api của Rice Rocket dồn hết lên một node, chết với exit code 137 trong lần xuất báo cáo hằng tháng, và chạy chậm lại dưới một CPU limit trong khi node đang rảnh. Bạn sẽ học scheduler cộng những gì, kernel làm gì ở memory limit và ở CPU limit, các QoS class quyết định ai bị evict trước ra sao, rồi lắp một bộ lập kế hoạch dự đoán tất cả những điều đó cho một node.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "api và worker courier-matcher chạy trong namespace `rice-rocket` trên hai node, mỗi node 2 vCPU và 4 GiB (còn 1930m CPU và 3.3Gi memory allocatable sau phần dự trữ cho hệ thống). Các manifest từ bài 1 không đặt `resources:` nào cả. Vào ngày đầu tháng, lần xuất báo cáo chạy bên trong api, và đêm đó tệ theo ba cách.",
    },

    content: [
        h2("Bối cảnh"),
        p("Những gì kỹ sư trực thấy trong khoảng 02:00 tới 02:30:"),
        code("text", `
$ kubectl get pods -o wide -n rice-rocket
NAME                               READY   STATUS             RESTARTS      NODE
api-5c9d7f6b8-2xkqz                1/1     Running            0             pool-a-1
api-5c9d7f6b8-7hd2m                0/1     CrashLoopBackOff   3 (40s ago)   pool-a-1
api-5c9d7f6b8-9pq4r                1/1     Running            0             pool-a-1
courier-matcher-6f7c9d5d4b-qm2zk   0/1     Evicted            0             pool-a-1

$ kubectl get pod api-5c9d7f6b8-7hd2m -o jsonpath='{.status.containerStatuses[0].lastState}'
{"terminated":{"exitCode":137,"reason":"OOMKilled"}}

$ kubectl top nodes
NAME       CPU(cores)   CPU%   MEMORY(bytes)   MEMORY%
pool-a-1   1810m        93%    3301Mi          97%
pool-a-2   95m          4%     610Mi           18%`, "terminal"),
        bullets([
            "Mọi pod api đều nằm trên pool-a-1 trong khi pool-a-2 rảnh rỗi ở mức 4% CPU.",
            "Một container api bị giết với exit code 137 và khởi động lại ba lần; lần xuất báo cáo không bao giờ xong.",
            "Trước đó, một đồng đội đã thử `limits: { cpu: 500m }` cho api: độ trễ p99 tăng từ 120 ms lên 900 ms dù node vẫn còn CPU dư.",
            "Dưới áp lực memory, kubelet đã evict courier-matcher, nên đơn hàng ngừng được ghép với tài xế.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Request là thứ scheduler đếm.** Nó chỉ gắn một pod vào một node nếu tổng request của các pod đã ở đó, cộng pod này, vừa với allocatable của node. Nó không bao giờ đọc mức sử dụng thực tế và không bao giờ di chuyển một pod đang chạy. Không có request nghĩa là bằng không: năm pod không có request đều vừa trên một node.",
            "**Limit là thứ kernel cưỡng chế.** Một container dùng memory vượt `limits.memory` sẽ bị OOM killer giết: `reason: OOMKilled`, exit code 137 (128 + SIGKILL), rồi được khởi động lại. Một container chạm `limits.cpu` thì bị **throttle** bởi CFS quota: chậm hơn, nhưng không bao giờ bị giết.",
            "**Chỉ có limit thì limit cũng là request.** Khi một container đặt `limits.memory: 512Mi` mà không có request, Kubernetes cũng đặt request là 512Mi.",
            "**QoS class theo từng pod.** `Guaranteed`: mọi container đều có CPU và memory limit và request bằng đúng limit. `BestEffort`: không container nào đặt request hay limit nào. Mọi trường hợp còn lại là `Burstable`.",
            "**Eviction khi node chịu áp lực.** Khi node sắp hết memory, kubelet evict trước các pod có mức sử dụng vượt memory request của chúng, rồi tới pod có priority thấp hơn, rồi tới pod có mức sử dụng vượt request lớn nhất. Một pod `BestEffort` không request gì, nên mọi mức sử dụng đều vượt request của nó; một pod `Guaranteed` còn trong limit sẽ bị evict cuối cùng.",
            "**Đơn vị.** CPU: `250m` là một phần tư core, `1` là một core. Memory: `Mi`, `Gi` là lũy thừa của 1024; `M`, `G` là lũy thừa của 1000. `512M` là khoảng 488Mi, một bất ngờ kinh điển khi limit được chép từ một dashboard.",
        ]),

        flow("limits", {
            alt: "Scheduler đặt các pod api và courier-matcher lên node pool-a-1 theo request của chúng, và pod nào có request lớn hơn phần còn lại của node sẽ ở trạng thái Pending, dù node còn trống một nửa. Sau đó kernel thực thi limit: bộ nhớ vượt limit bị OOMKilled với exit code 137, còn CPU chạm limit bị throttle.",
            caption: "Scheduler đếm request; kernel thực thi limit.",
            text: {
                title: "Request đặt pod, limit giám sát pod",
                "rows.pending": "Pending",
                "links.scheduler-pool": "vừa", "links.scheduler-pending": "không vừa", "links.kernel-pool": "limit",
                "steps.0.caption": "Scheduler chỉ đặt một pod lên node nếu request của các pod đã có ở đó, cộng pod này, vẫn vừa. Nó không bao giờ đọc mức dùng thực tế.",
                "steps.1.caption": "Mỗi pod giữ chỗ theo request của nó: một pod api 250m CPU và 512Mi, courier-matcher 200m và 256Mi. Cộng lại là 700m trên 1930m CPU và 1280Mi trên 3,3Gi: node vẫn còn chỗ.",
                "steps.2.caption": "Một pod ở trạng thái Pending khi request của nó lớn hơn phần còn lại của node, chứ không phải khi node trông bận. Request quá lớn, như chép từ limit, làm đầy node trên giấy trong khi kubectl top cho thấy node còn trống một nửa.",
                "steps.3.caption": "Limit do kernel thực thi. api1 vượt limits.memory: nó bị giết, reason OOMKilled, exit code 137, rồi được khởi động lại.",
                "steps.4.caption": "Container chạm limits.cpu thì bị throttle: chậm hơn, không bao giờ bị giết.", "steps.4.effect": "CPU bị throttle", "steps.4.mark": "bị throttle",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Đo trước đã: `kubectl top pod --containers` trong một ngày bình thường và trong lúc xuất báo cáo cho bạn mức sử dụng ổn định và mức đỉnh. api dùng khoảng 150m CPU và 300Mi trong một ngày bình thường, và lần xuất báo cáo đạt đỉnh 700Mi:"),
        code("yaml", `
          resources:
            requests:
              cpu: 250m          # steady usage plus headroom: what the scheduler reserves
              memory: 512Mi
            limits:
              memory: 768Mi      # above the export peak; a leak still ends in OOMKilled, not a dead node
              # no cpu limit: at a busy moment the api may use idle CPU instead of being throttled`, "k8s/api-deployment.yaml (container api)"),
        p("courier-matcher phải tiếp tục chạy khi memory eo hẹp, nên nó nhận request và limit bằng nhau (`Guaranteed`) và một priority cao hơn:"),
        code("yaml", `
apiVersion: scheduling.k8s.io/v1
kind: PriorityClass
metadata:
  name: rice-rocket-critical
value: 1000
description: Matching orders to couriers; evicted last.
---
# in the courier-matcher Deployment, pod spec:
      priorityClassName: rice-rocket-critical
      containers:
        - name: matcher
          resources:
            requests: { cpu: 200m, memory: 256Mi }
            limits:   { cpu: 200m, memory: 256Mi }`, "k8s/courier-matcher.yaml"),
        p("Và lần xuất báo cáo rời khỏi api: nó trở thành một Job với ngân sách memory riêng (bài 9), để một tháng nhiều dữ liệu không kéo luôn việc nhận đơn sập theo."),
        callout("info", "Vì sao không đặt CPU limit cho api",
            "CPU limit giới hạn một container kể cả khi node đang rảnh, và các service nhạy với độ trễ phải trả giá bằng những chu kỳ bị throttle. Request đã đảm bảo phần của api khi node bận. Hãy giữ CPU limit cho các việc batch bạn muốn rào lại; luôn giữ memory limit."),

        h2("Kiểm chứng"),
        code("bash", `
kubectl apply -f k8s/ -n rice-rocket
kubectl get pods -n rice-rocket -o wide                 # api pods spread over pool-a-1 and pool-a-2
kubectl describe node pool-a-1 | sed -n '/Allocated resources/,/Events/p'
#   Resource  Requests      Limits
#   cpu       700m (36%)    200m (10%)
#   memory    1280Mi (37%)  1792Mi (53%)
kubectl get pod -n rice-rocket -o custom-columns=NAME:.metadata.name,QOS:.status.qosClass
# api-...               Burstable
# courier-matcher-...   Guaranteed
kubectl get pod -n rice-rocket -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.status.containerStatuses[0].lastState.terminated.reason}{"\\n"}{end}'
# no OOMKilled after the next export run`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Request chép từ limit \"cho chắc\".** Request 2Gi trên một pod dùng 300Mi giữ chỗ memory chẳng ai dùng: pod mới rơi vào Pending với `0/2 nodes are available: 2 Insufficient memory` trong khi `kubectl top` cho thấy các node còn trống một nửa. Phát hiện bằng cách so `kubectl describe node` (Allocated resources) với `kubectl top node`.",
            "**Hiểu OOMKilled là app crash.** Một process bị OOM kill là do kernel giết và thường không ghi gì vào log của nó. Hãy kiểm tra `lastState.terminated.reason` trước khi lục log; `reason: Evicted` trên một pod là do node, không phải do limit của container.",
            "**Viết `M` trong khi ý bạn là `Mi`.** `limits.memory: 512M` là 512.000.000 byte, ít hơn `512Mi` khoảng 24Mi. Một container được định cỡ sát limit sẽ bị OOMKilled vì một lý do không ai thấy được trong YAML. Hãy dùng `Mi`/`Gi` ở mọi nơi và grep `[0-9]M\"\\?$` khi review.",
        ]),

        challenge("chal_quiz_k8s_151"),
        p("Giờ hãy lắp bộ lập kế hoạch năng lực mà team dùng trước khi thay đổi `resources:`. Trình soạn thảo bắt đầu từ `plan-node.js` với các khối chính bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố ý lặp lại những hiểu lầm của đêm đó. Chạy code sẽ kiểm tra nó với các node theo kịch bản: xếp lịch, QoS class, OOMKilled so với throttle, đơn vị và thứ tự eviction."),
        challenge("chal_coding_k8s_152"),
    ],
});
