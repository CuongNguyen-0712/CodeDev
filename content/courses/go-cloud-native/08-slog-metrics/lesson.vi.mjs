// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Log có cấu trúc với log/slog và histogram độ trễ",
    description:
        "Khách hàng nói checkout chậm, dashboard của Rice Rocket cho thấy trung bình 120 ms, còn log là văn bản tự do không có request id. Bạn sẽ học log có cấu trúc với log/slog, histogram của Prometheus và histogram_quantile, vì sao trung bình che giấu phần đuôi, và cardinality của label, rồi xây histogram độ trễ và các label route cho gateway.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Bộ phận hỗ trợ nhận cả chục lời phàn nàn về checkout bị treo hàng giây. Dashboard của gateway cho thấy một độ trễ trung bình cho mỗi path, khoảng 120 ms; log là các dòng fmt.Printf không ai nối được với một request; và endpoint metrics đã phình lên 180.000 series vì mỗi id đơn hàng là một giá trị label.",
    },

    content: [
        h2("Bối cảnh"),
        p("Những gì team có trong tay:"),
        code("text", `
2026/11/06 11:42:07 checkout ok
2026/11/06 11:42:07 calling momo
2026/11/06 11:42:10 checkout ok

gateway_request_seconds_avg{path="/checkout"}         0.121
gateway_request_seconds_avg{path="/orders/88123"}     0.034
gateway_request_seconds_avg{path="/orders/88124"}     0.029
... 183,644 more lines ...`, "logs and /metrics"),
        bullets([
            "Không request id, không field: `checkout ok` nào thuộc về `calling momo` nào?",
            "Một giá trị trung bình cho mỗi path: vài lần checkout 3 giây biến mất giữa hàng nghìn lần nhanh.",
            "Mỗi đơn hàng một series: một lần scrape mất hàng giây và bộ nhớ của Prometheus tăng mãi.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**`log/slog`** (thư viện chuẩn từ Go 1.21) ghi các record với thuộc tính có kiểu. `slog.NewJSONHandler` xuất một object JSON mỗi dòng; `logger.With(\"request_id\", id)` trả về một logger tự thêm field đó vào mọi record; `LogValuer` cho phép một type tự che dữ liệu của chính nó (số thẻ, token).",
            "**Histogram, không phải trung bình.** Một histogram của Prometheus đếm số quan sát theo từng bucket cận trên (`le`, tính cả biên) cùng với `_sum` và `_count`; các bucket được xuất theo dạng cộng dồn. Trung bình che giấu phần đuôi; bách phân vị cho thấy chúng.",
            "**`histogram_quantile(q, ...)`** ước lượng một bách phân vị: rank = q x count, tìm bucket chứa rank đó, nội suy tuyến tính bên trong nó (bucket đầu tiên bắt đầu từ 0; một rank rơi vào `+Inf` trả về cận hữu hạn cao nhất). Ước lượng chỉ tốt bằng các cận bucket quanh nó.",
            "**Cardinality.** Mỗi tổ hợp giá trị label khác nhau là một time series riêng. Hãy gắn label bằng các giá trị có giới hạn: template của route (`/orders/{id}`, `r.Pattern` trong Go 1.23+), method, nhóm status. Id thuộc về log và trace.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Một middleware làm cả hai việc: một logger theo phạm vi request và một lần quan sát độ trễ cho mỗi template route:"),
        code("go", `
var requestSeconds = prometheus.NewHistogramVec(prometheus.HistogramOpts{
    Name:    "gateway_request_seconds",
    Help:    "Time to answer a request.",
    Buckets: prometheus.ExponentialBuckets(0.125, 2, 6), // 0.125 .. 4 s
}, []string{"route", "method", "code"})

func observe(next http.Handler, base *slog.Logger) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        rid := r.Header.Get("X-Request-Id")
        log := base.With("request_id", rid, "route", r.Pattern)
        ctx := withLogger(r.Context(), log)
        rec := &statusRecorder{ResponseWriter: w, code: 200}
        start := time.Now()
        next.ServeHTTP(rec, r.WithContext(ctx))
        elapsed := time.Since(start)
        requestSeconds.WithLabelValues(r.Pattern, r.Method, strconv.Itoa(rec.code/100)+"xx").Observe(elapsed.Seconds())
        log.Info("request", "status", rec.code, "ms", elapsed.Milliseconds())
    })
}`, "gateway/observe.go"),
        code("text", `
# PromQL: p99 of checkout over 5 minutes, across all gateway pods
histogram_quantile(0.99, sum by (le) (rate(gateway_request_seconds_bucket{route="POST /checkout"}[5m])))`, "dashboard query"),
        callout("info", "Pattern cần khớp trước đã",
            "`r.Pattern` được `http.ServeMux` gán khi nó định tuyến request, nên hãy đọc nó trong một handler mà mux gọi (hoặc bên trong middleware sau `next.ServeHTTP`). Request không khớp có pattern rỗng: hãy gắn label `unmatched` cho chúng, không bao giờ dùng path thô."),

        h2("Kiểm chứng"),
        code("bash", `
curl -s localhost:8080/metrics | grep 'gateway_request_seconds_bucket{code="2xx",method="POST",route="POST /checkout"'
# ...,le="2"} 9800
# ...,le="4"} 10000
# ...,le="+Inf"} 10000
curl -s localhost:8080/metrics | grep -c '^gateway_request_seconds_bucket'
# 336      (routes x methods x status classes x 8 buckets, no order ids)
kubectl -n rice-rocket logs deploy/gateway | jq -c 'select(.request_id=="8f3a1c")'
# {"level":"INFO","msg":"payment call","request_id":"8f3a1c","provider":"momo","ms":2870}
# {"level":"INFO","msg":"request","request_id":"8f3a1c","route":"POST /checkout","status":200,"ms":3012}`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Lấy trung bình các bách phân vị giữa các pod.** `avg(histogram_quantile(...))` của từng pod không phải là p99 của cả fleet. Hãy cộng rate của các bucket trước (`sum by (le)`), rồi mới tính quantile.",
            "**Bucket không bao được SLO của bạn.** Với các bucket ở 1 s và 5 s, tất cả những gì bạn nhận được là một p99 \"đâu đó ở giữa\". Hãy đặt các cận quanh những độ trễ bạn cam kết (ví dụ 0,25 s, 0,5 s, 1 s cho checkout).",
            "**Label không giới hạn lẻn vào.** User agent, id, thông báo lỗi. Hãy theo dõi `count by (__name__)({__name__=~\"gateway_.*\"})` sau mỗi lần release; một bước nhảy nghĩa là có một nguồn giá trị label mới.",
        ]),

        challenge("chal_quiz_gcn_181"),
        p("Giờ hãy xây histogram và các label route. Trình soạn thảo chứa `metrics.go` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code ghi lại thời gian của các request theo từng path và so sánh các bucket cộng dồn, p50, p99 và số series."),
        challenge("chal_coding_gcn_182"),
    ],
});
