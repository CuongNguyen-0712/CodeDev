// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Health check và circuit breaking",
    description:
        "Một instance menu-service bị treo, và gateway của Rice Rocket vẫn gửi cho nó một phần ba traffic: mọi request trong số đó đều chờ hết toàn bộ timeout. Bạn sẽ học timeout cho từng lần gọi, active health check và circuit breaker với ba trạng thái closed, open và half-open, rồi xây breaker mà gateway dùng cho mỗi upstream.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Gateway rải các request menu qua ba instance menu-service. Lúc 11:40, instance menu-2 ngừng trả lời mà không đóng các kết nối của nó. Health check của nó vẫn qua thêm một lúc, gateway vẫn định tuyến tới nó, và giờ cao điểm bữa trưa phải chịu những lần chờ 2 giây cùng một đống goroutine trên mọi pod gateway.",
    },

    content: [
        h2("Bối cảnh"),
        p("Những gì kỹ sư trực thấy trên một pod gateway trong sự cố:"),
        code("text", `
11:40:03 level=WARN msg="upstream timeout" route=/menu/{restaurant} upstream=menu-2 waited=2s
11:40:03 level=WARN msg="upstream timeout" route=/menu/{restaurant} upstream=menu-2 waited=2s
...
11:40:20 level=INFO msg="health check failed" upstream=menu-2 consecutive=3 action=remove

go_goroutines{pod="gateway-7c9f"}         3,904   (normally ~400)
gateway_request_seconds{route="/menu/{restaurant}",quantile="0.99"}  2.0`, "gateway logs and metrics"),
        bullets([
            "Mọi request được định tuyến tới menu-2 đều chờ hết 2 s timeout của client rồi mới thất bại.",
            "Active health check cần ba lần probe thất bại, cách nhau 5 s, mới loại menu-2 ra: khoảng 17 giây traffic thật đổ vào một instance đã chết.",
            "Khi menu-2 quay lại lúc mới nóng được một nửa, gateway gửi ngay toàn bộ traffic cho nó và nó lại sập.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Mọi lần gọi upstream đều có deadline.** `http.Client{Timeout: 2 * time.Second}` hoặc `context.WithTimeout` cho từng request. Không có deadline, một upstream bị treo giữ một goroutine và hai kết nối lâu đúng bằng thời gian client chịu chờ.",
            "**Active health check** probe từng instance theo lịch (`GET /healthz` mỗi 5 s), loại nó ra sau N lần thất bại liên tiếp và đưa lại vào sau M lần thành công. Chúng phát hiện treo chậm, và chúng kiểm tra đường đi của probe chứ không phải đường đi thật.",
            "**Passive check phản ứng theo traffic thật.** Một circuit breaker cho mỗi upstream đếm kết quả của các lần gọi thật: timeout, lỗi kết nối và 5xx là thất bại; 4xx là lỗi của client và không nói gì về sức khỏe của upstream.",
            "**Ba trạng thái.** Closed: các lần gọi đi qua, đếm số thất bại liên tiếp. Open: các lần gọi bị từ chối ngay (`503` kèm `Retry-After`) trong một khoảng nghỉ (cool-down). Half-open: sau cool-down, một vài lần gọi thử được cho đi qua; một lần thất bại sẽ mở lại cho một cool-down mới, đủ số lần thành công thì đóng lại.",
            "**Thất bại nhanh chính là mục đích.** Một breaker đang open trả lời trong vài micro giây, giải phóng goroutine và kết nối của gateway, và cho upstream khoảng trống để phục hồi thay vì một cơn bão thử lại.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Gateway giữ một breaker cho mỗi instance upstream và bọc mọi lần gọi được proxy:"),
        code("go", `
func (g *Gateway) proxyMenu(w http.ResponseWriter, r *http.Request) {
    up := g.pool.Pick(r)                        // consistent hashing, lesson 4
    br := g.breakers[up.Name]
    if !br.Allow(time.Now()) {
        w.Header().Set("Retry-After", "10")
        problem(w, http.StatusServiceUnavailable, "menu service unavailable, try again shortly")
        return
    }
    ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
    defer cancel()
    resp, err := up.Client.Do(up.NewRequest(ctx, r)) // same method, path and headers, instance URL
    failed := err != nil || resp.StatusCode >= 500 // 4xx is the caller's problem
    br.Record(time.Now(), failed)
    if err != nil {
        problem(w, http.StatusGatewayTimeout, "menu service did not answer in time")
        return
    }
    defer resp.Body.Close()
    copyResponse(w, resp)
}`, "gateway/menu.go"),
        p("Cấu hình breaker nằm cạnh định nghĩa upstream, nên mỗi service có ngưỡng phù hợp với traffic của nó:"),
        code("yaml", `
upstreams:
  menu:
    instances: [menu-1:8080, menu-2:8080, menu-3:8080]
    timeout: 2s
    breaker:
      failureThreshold: 3      # failures in a row
      openFor: 10s             # cool-down before trial calls
      successThreshold: 2      # successful trials to close
    healthCheck: { path: /healthz, interval: 5s, unhealthyThreshold: 3, healthyThreshold: 2 }`, "gateway/config.yaml"),
        callout("info", "Thư viện",
            "`github.com/sony/gobreaker` cài đặt cùng máy trạng thái này (có bộ đếm và hook `OnStateChange`), và các service mesh như Envoy cung cấp nó dưới tên outlier detection. Tự viết nó một lần sẽ giúp bạn dễ đọc cấu hình của các công cụ đó."),

        h2("Kiểm chứng"),
        code("bash", `
# make menu-2 hang (a test build that sleeps on every request), then send traffic
hey -z 30s -c 20 https://gateway.staging.ricerocket.vn/menu/rr-118
# Status code distribution:
#   [200] 9120 responses
#   [503] 1874 responses      <- breaker open for menu-2, answered at once
#   [504] 6 responses         <- the 3 timeouts per pod that opened it
curl -s localhost:9090/debug/breakers | jq
# {"menu-1":"closed","menu-2":"open","menu-3":"closed"}`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Đếm 4xx là thất bại.** Một client gửi id sai sẽ mở breaker cho tất cả mọi người. Hãy kiểm tra điều kiện `failed` của bạn bao gồm những gì; chỉ timeout, lỗi kết nối và 5xx mới thuộc nhóm đó.",
            "**Đếm tổng số thất bại thay vì số thất bại liên tiếp** (hoặc trong một window). Các lỗi rải rác trong một giờ sẽ mở breaker giữa lúc traffic bình thường. Hãy đặt lại bộ đếm khi thành công, hoặc dùng sliding window với số lần gọi tối thiểu.",
            "**Không có cool-down trước các lần thử.** Gửi toàn bộ traffic tới một instance ngay khi breaker của nó đóng sẽ đánh sập lại một service đang phục hồi. Hãy giữ số lần thử ở half-open nhỏ và cool-down đủ dài cho một lần khởi động lại.",
        ]),

        challenge("chal_quiz_gcn_151"),
        p("Giờ hãy xây breaker. Trình soạn thảo chứa `breaker.go` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code phát lại các dòng thời gian request (lần gọi bị treo, 5xx, 404, phục hồi) và so sánh status, các lần gọi upstream và các lần chuyển trạng thái của breaker."),
        challenge("chal_coding_gcn_152"),
    ],
});
