// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Graceful shutdown phía sau Kubernetes probe",
    description:
        "Mỗi lần rollout gateway của Rice Rocket đều sinh ra một loạt 502, và có lần một request bị kẹt giữ một pod sống cho tới khi bị SIGKILL. Bạn sẽ học Kubernetes làm gì khi dừng một pod, cách http.Server.Shutdown xả hết request, và cách xếp drain delay, thời gian chờ request, các worker và log vào grace period, rồi viết handler SIGTERM cho gateway.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Gateway chạy dưới dạng một Deployment với rolling update. Mỗi lần rollout có vài trăm lỗi 502 ở ingress trong những giây đầu sau khi một pod cũ nhận SIGTERM, và một lần rollout kết thúc với một pod bị giết giữa chừng: các log cuối cùng của nó không bao giờ tới được log pipeline và một batch push notification đang gửi dở bị mất.",
    },

    content: [
        h2("Bối cảnh"),
        p("Handler có sẵn trong gateway lúc lên production, và những gì ingress ghi log trong một lần rollout:"),
        code("go", `
sig := make(chan os.Signal, 1)
signal.Notify(sig, syscall.SIGTERM)
<-sig
log.Println("bye")
os.Exit(0)`, "cmd/gateway/main.go (before)"),
        code("text", `
10:04:00.000 gateway-7c9f  SIGTERM, exiting
10:04:00.412 ingress  upstream=10.8.1.14:8080 status=502 connect() failed (111: Connection refused)
10:04:00.413 ingress  upstream=10.8.1.14:8080 status=502 upstream prematurely closed connection
10:04:02.950 ingress  upstream=10.8.1.14:8080 status=502 connect() failed (111: Connection refused)`, "ingress log"),
        bullets([
            "Các request đang chạy lúc SIGTERM bị cắt ngang (`prematurely closed connection`).",
            "Trong khoảng ba giây sau SIGTERM, các kết nối mới vẫn tới và bị từ chối.",
            "Một bản sửa sau đó chờ mọi request mà không có giới hạn; một lần export bị kẹt giữ pod sống cho tới khi kubelet giết nó.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Xóa một pod sẽ khởi động những gì.** Kubelet chạy hook `preStop` rồi gửi SIGTERM; cùng lúc đó pod được đánh dấu terminating và bị gỡ khỏi các EndpointSlice của Service. kube-proxy, ingress controller và load balancer của cloud áp dụng việc gỡ bỏ đó theo nhịp riêng của chúng, nên các kết nối mới có thể tiếp tục tới trong vài giây.",
            "**Grace period.** `terminationGracePeriodSeconds` (mặc định 30) được tính từ lúc bắt đầu terminate. Khi hết thời gian, kubelet gửi SIGKILL: sau đó không code nào chạy nữa.",
            "**`http.Server.Shutdown(ctx)`** đóng các listener, đóng các kết nối đang rảnh và chờ các request đang chạy hoàn tất, cho tới khi `ctx` hết hạn (lúc đó nó trả về lỗi của context). `Close` cắt mọi thứ ngay lập tức. Các kết nối sống lâu đã bị hijack cần `RegisterOnShutdown`.",
            "**Lập ngân sách cho shutdown.** Drain delay (tiếp tục phục vụ trong lúc traffic chuyển đi) + thời gian chờ request + dừng worker + một khoảng dự phòng phải nằm dưới grace period, nên thời gian chờ cần có deadline: grace - drain - workers - margin.",
            "**Worker và log.** Các goroutine nền nhận một context để hủy và một WaitGroup để chờ; log và metrics đang được buffer được flush sau cùng. Exit code cho biết shutdown có sạch hay không.",
        ]),

        h2("Áp dụng vào dự án"),
        code("go", `
func main() {
    ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
    defer stop()

    workers, cancelWorkers := context.WithCancel(context.Background())
    var wg sync.WaitGroup
    startWorkers(workers, &wg)                       // push batches, cache warmers

    srv := &http.Server{Addr: ":8080", Handler: router()}
    go func() {
        if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
            slog.Error("listen", "err", err)
            os.Exit(1)
        }
    }()

    <-ctx.Done()                                     // SIGTERM
    slog.Info("draining", "delay", drainDelay)
    time.Sleep(drainDelay)                           // 5 s: let the load balancers forget this pod

    budget := grace - drainDelay - workerStop - margin
    sctx, cancel := context.WithTimeout(context.Background(), budget)
    defer cancel()
    err := srv.Shutdown(sctx)                        // stop accepting, wait for in-flight requests

    cancelWorkers()
    wg.Wait()
    flushLogs()
    if err != nil {
        slog.Error("shutdown cut requests", "err", err)
        os.Exit(1)
    }
}`, "cmd/gateway/main.go"),
        code("yaml", `
spec:
  terminationGracePeriodSeconds: 30
  containers:
    - name: gateway
      readinessProbe:
        httpGet: { path: /readyz, port: http }
        periodSeconds: 5`, "k8s/gateway.yaml (excerpt)"),
        callout("info", "Trong app hay trong preStop",
            "Drain delay có thể nằm trong app (như trên) hoặc trong một hook `preStop` (`sleep 5` cần có shell trong image; Kubernetes 1.30+ cũng có sẵn action sleep, hãy kiểm tra phiên bản cluster của bạn). Dù cách nào, nó cũng tính vào cùng một grace period."),

        h2("Kiểm chứng"),
        code("bash", `
# continuous traffic while rolling out
hey -z 60s -c 30 https://gateway.staging.ricerocket.vn/menu/rr-118 > hey.txt &
kubectl -n rice-rocket rollout restart deployment/gateway
kubectl -n rice-rocket rollout status deployment/gateway
grep -A5 "Status code distribution" hey.txt
#   [200] 52310 responses          <- no 502 or 503 during the rollout
kubectl -n rice-rocket logs gateway-7c9f --previous | tail -3
# {"level":"INFO","msg":"draining","delay":"5s"}
# {"level":"INFO","msg":"workers stopped"}
# {"level":"INFO","msg":"shutdown complete","code":0}`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Đóng listener ngay lúc SIGTERM.** Các kết nối bị từ chối trong những giây đầu của mỗi lần rollout hiện ra dưới dạng 502 `Connection refused` ở ingress. Hãy thêm drain delay trước `Shutdown`.",
            "**Context của `Shutdown` dài bằng grace period.** Mọi thứ sau nó (worker, flush log) sẽ không bao giờ chạy khi có một request bị kẹt. Hãy kiểm tra drain + budget + workers + margin nhỏ hơn `terminationGracePeriodSeconds`.",
            "**PID 1 không chuyển tiếp signal.** Một shell script làm entrypoint (`sh -c ./gateway`) nhận SIGTERM và không chuyển nó đi, nên app chỉ thấy SIGKILL. Hãy dùng dạng exec `ENTRYPOINT [\"/gateway\"]`, như trong khóa Docker.",
        ]),

        challenge("chal_quiz_gcn_171"),
        p("Giờ hãy viết handler SIGTERM. Trình soạn thảo chứa `shutdown.go` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code phát lại các lần rollout (request đang chạy, request vẫn được định tuyến tới pod, một lần export chậm, một request bị kẹt) trên một pod mô phỏng với đồng hồ ảo."),
        challenge("chal_coding_gcn_172"),
    ],
});
