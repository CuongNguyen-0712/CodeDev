// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Debug CrashLoopBackOff từ status, event và log",
    description:
        "Bot trực của Rice Rocket trả lời bốn sự cố bằng lời khuyên sai: một log trống, một lần OOM kill bị gọi là app crash, một image bị thiếu và một key Secret bị thiếu mà nó không hề thấy, và những lần liveness kill mà nó không hề nhận ra. Bạn sẽ học pod ghi lại những gì đã xảy ra ở đâu - trạng thái container, trạng thái lần chạy trước, số lần khởi động lại, event, log của container trước đó - rồi sửa script phân loại sự cố để nó đọc chúng theo đúng thứ tự.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Khi một pod api trong namespace `rice-rocket` không còn sẵn sàng, một bot chạy `runbooks/triage.js` và đăng nguyên nhân cùng bước tiếp theo vào kênh sự cố. Mọi người tin nó lúc 3 giờ sáng, và tuần trước nó đã sai bốn lần.",
    },

    content: [
        h2("Bối cảnh"),
        p("Phần lõi của script tuần trước, và những gì nó đã đăng:"),
        code("js", `
function triage(pod, events, logs) {
    const status = pod.status.containerStatuses[0];
    const t = status.state.terminated;              // what the container is doing now
    if (t && t.reason === "ImagePullBackOff") return { cause: "ImagePullBackOff" };
    if (status.restartCount > 0) {
        return { cause: "AppError", evidence: logs.current.split("\\n").pop() };
    }
    return { cause: "Healthy" };
}`, "runbooks/triage.js (last week)"),
        bullets([
            "`AppError`, bằng chứng `{\"msg\":\"loading config\"}`: api đã bị OOM kill trong lần xuất báo cáo, và dòng được trích đến từ container mới tinh, không phải container đã chết.",
            "`Healthy` cho một pod kẹt ở `ImagePullBackOff` sau khi CI push `api:1.5.1` dưới một tên khác, và lần nữa cho `CreateContainerConfigError` sau khi một Secret được tạo lại với `db-password` thay vì `db_password`.",
            "`AppError` cho một api mà kubelet giết hai phút một lần vì thất bại liveness probe; lý do chỉ nằm trong các event.",
            "Với một pod có sidecar log-shipper đứng đầu, nó nhìn vào sidecar và kết luận pod khỏe.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Phase không phải câu trả lời.** Một pod đang crash-loop thường có `phase: Running`. Hãy xem từng mục của `status.containerStatuses`: `ready`, `restartCount`, `state` và `lastState`.",
            "**`state` là hiện tại, `lastState` là lần chạy trước.** `state.waiting.reason` cho biết vì sao container hiện không chạy: `ImagePullBackOff`/`ErrImagePull` (không pull được image), `CreateContainerConfigError` (thiếu ConfigMap, Secret hoặc key được tham chiếu), `CrashLoopBackOff` (nó cứ thoát liên tục). `lastState.terminated` chứa `exitCode` và `reason` của lần chạy đã chết.",
            "**CrashLoopBackOff là một back-off, không phải nguyên nhân.** kubelet chờ 10s, 20s, 40s và cứ thế, tối đa 5 phút, giữa các lần khởi động lại một container cứ thoát liên tục. Nguyên nhân nằm trong `lastState` và các event.",
            "**Exit code.** 1 (hoặc một số nhỏ bất kỳ): app thoát với lỗi. 137 = 128 + SIGKILL: đi kèm `reason: OOMKilled` là do memory limit, nếu không thì thường là bị giết sau grace period. 143 = 128 + SIGTERM: được yêu cầu dừng, ví dụ do một liveness probe thất bại hoặc một rollout.",
            "**Event cho biết kubelet đã làm gì.** `kubectl get events --field-selector involvedObject.name=<pod>` cho thấy `Unhealthy` (`Liveness probe failed: ...`), `Killing` (`Container api failed liveness probe, will be restarted`), `Failed` (lỗi pull và lỗi config), `BackOff`. Event hết hạn sau khoảng một giờ.",
            "**Hai log cho mỗi container.** `kubectl logs <pod> -c api` là lần chạy hiện tại; `--previous` là lần chạy đã chết. Một process bị OOM kill thường không ghi gì về chuyện đó.",
        ]),

        flow("crashloop", {
            alt: "Kubelet chạy container api. Container bị OOM-killed với exit code 137, kubelet lưu nó vào lastState, chờ với back-off tăng dần, khởi động lại container, và status của pod hiện CrashLoopBackOff. Events ghi Killing và BackOff.",
            caption: "state là bây giờ, lastState là lần chạy đã chết, và events cho biết kubelet đã làm gì.",
            text: {
                title: "Một container cứ crash liên tục",
                "nodes.api": "container api", "nodes.status": "status của pod",
                "links.kubelet-api": "khởi động", "links.kubelet-status": "ghi", "links.kubelet-events": "phát ra",
                "steps.0.caption": "Kubelet chạy container api và ghi lại điều xảy ra vào status của pod và vào events.",
                "steps.1.caption": "Container khởi động: state của nó là running.", "steps.1.effect": "đang chạy",
                "steps.2.caption": "Nó chết: OOM killer kết thúc nó với exit code 137 và reason OOMKilled.",
                "steps.3.caption": "Kubelet lưu lại. lastState.terminated giữ exitCode và reason của lần chạy đã chết, và restartCount tăng lên.", "steps.3.effect": "đã lưu lastState",
                "steps.4.caption": "Một container cứ thoát liên tục không được khởi động lại ngay: kubelet chờ 10s, 20s, 40s và cứ thế, tối đa 5 phút.", "steps.4.effect": "back-off 10s",
                "steps.5.caption": "Rồi nó khởi động lại container, và lần chạy mới thất bại y như vậy.",
                "steps.6.caption": "Giờ state ghi waiting, reason CrashLoopBackOff. Đó là một back-off, không phải nguyên nhân: nguyên nhân nằm trong lastState.",
                "steps.7.caption": "Events cho biết kubelet đã làm gì, như Killing và BackOff. Chúng hết hạn sau khoảng một giờ.",
            },
        }),

        h2("Áp dụng vào dự án"),
        p("Thứ tự mà kỹ sư trực làm bằng tay, cũng là thứ tự script nên làm theo:"),
        code("bash", `
POD=api-7b9c6d5f4-k2x8p
kubectl get pod $POD -n rice-rocket -o jsonpath='{range .status.containerStatuses[*]}{.name}{" ready="}{.ready}{" restarts="}{.restartCount}{" state="}{.state}{" last="}{.lastState}{"\\n"}{end}'
kubectl get events -n rice-rocket --field-selector involvedObject.name=$POD --sort-by=.lastTimestamp
kubectl logs $POD -n rice-rocket -c api --previous --tail=30
# distroless image, no shell inside: attach a debug container that shares the process namespace
kubectl debug -it $POD -n rice-rocket --image=busybox:1.37 --target=api -- sh`, "terminal"),
        p("Script đã sửa chọn container đầu tiên chưa sẵn sàng, rồi đọc lý do chờ, trạng thái lần chạy trước, các event và chỉ sau đó mới tới log trước đó:"),
        code("js", `
const status = statuses.find((s) => !s.ready);              // skip the ready sidecar
const waiting = status.state.waiting;                       // never started: image, config
const last = status.lastState.terminated;                   // the run that died: OOMKilled?
const killed = events.some((e) => e.reason === "Killing" && /failed liveness probe/.test(e.message));
const line = lastLine(logs.previous);                       // the log of the run that died`, "runbooks/triage.js (excerpt)"),
        callout("info", "Vì sao bot phải đọc event",
            "Một lần liveness kill kết thúc với exit code 137 hoặc 143 và `reason: Error`: chỉ nhìn trạng thái container thì nó trông như mọi lần crash khác. Chỉ có event `Killing` cho biết kubelet đã làm việc đó, và các event `Unhealthy` cho biết câu trả lời probe nào đã bị nó đánh giá là không đạt."),

        h2("Kiểm chứng"),
        code("bash", `
node runbooks/triage.js api-7b9c6d5f4-k2x8p
# cause:    OOMKilled
# evidence: exit code 137 (OOMKilled) after 4 restarts
# next:     raise limits.memory or fix the memory growth; compare with kubectl top pod
node runbooks/triage.js api-6d8f7c9b5-zt4qw
# cause:    CreateContainerConfigError
# evidence: couldn't find key db_password in Secret rice-rocket/api-secrets`, "terminal"),
        p("Phát lại bốn sự cố của tuần trước từ JSON đã lưu (`kubectl get pod -o json` và các event được đính kèm vào ticket của từng sự cố) và so sánh với những gì thực sự đã xảy ra."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Xóa pod để \"sửa\" nó.** Deployment tạo một pod mới từ cùng template: cùng image, cùng tham chiếu Secret, cùng probe. Hãy lưu `kubectl get pod -o yaml`, các event và `logs --previous` trước; chúng mất cùng với pod.",
            "**Chờ những event đã hết hạn.** Event được giữ khoảng một giờ. Với một lần crash bắt đầu từ đêm qua, `lastState` và `--previous` là những gì còn lại; hãy gửi event vào kho log của bạn nếu cần dùng sau này.",
            "**Liveness probe kiểm tra database.** Khi Postgres chậm, mọi pod api đều thất bại liveness và bị khởi động lại cùng lúc, làm sự cố ngừng dịch vụ tệ hơn. Nếu kết quả phân loại báo `LivenessProbe` cho nhiều pod cùng lúc, hãy xem probe (bài 3) trước khi xem app.",
        ]),

        challenge("chal_quiz_k8s_181"),
        p("Giờ hãy sửa script phân loại sự cố. Trình soạn thảo bắt đầu từ `runbooks/triage.js` đã sửa với các khối chính bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố ý là các phiên bản lỗi của tuần trước. Chạy code sẽ đưa vào script các pod, event và log đã ghi lại từ những sự cố thật."),
        challenge("chal_coding_k8s_182"),
    ],
});
