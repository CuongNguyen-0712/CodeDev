// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Định tuyến và chuỗi middleware với net/http",
    description:
        "Gateway Go mới của Rice Rocket trả 404 khi client mong đợi 405, để health probe thất bại vì auth và làm mất khỏi access log mọi request bị crash. Bạn sẽ học các pattern ServeMux của Go 1.22+, path value và cách một chuỗi middleware bọc một handler, rồi nối các route và middleware của gateway theo đúng thứ tự.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "App di động, web shop và các nhà hàng đối tác đều gọi api qua một điểm vào duy nhất. Team đang thay một cấu hình Nginx đầy các khối location bằng một gateway Go nhỏ, làm nhiệm vụ xác thực, gắn tag và ghi log mọi request trước khi chuyển tiếp. Tuần đầu tiên ở staging, nó sinh ra ba báo cáo bug.",
    },

    content: [
        h2("Bối cảnh"),
        p("Phiên bản đầu tiên của gateway, rút gọn còn phần định tuyến và middleware:"),
        code("go", `
mux := http.NewServeMux()
mux.HandleFunc("/healthz", healthz)
mux.HandleFunc("/v1/orders/", getOrder) // id parsed with strings.TrimPrefix
handler := withRecovery(withAuth(withLogging(log, mux)))
http.ListenAndServe(":8080", withRequestID(handler))`, "cmd/gateway/main.go"),
        bullets([
            "`DELETE /v1/orders/42` từ một đối tác tới được `getOrder` và trả về đơn hàng, thay vì báo cho client rằng method đó không được phép.",
            "Kubernetes đánh dấu mọi pod là unready: readiness probe trên `/healthz` nhận `401` từ `withAuth`.",
            "Một bug nil map trong một handler trả 500 cho client, nhưng `grep /v1/orders access.log` không cho thấy request nào trong số đó.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Pattern mang cả method và wildcard (Go 1.22+).** `mux.Handle(\"GET /v1/orders/{id}\", h)` chỉ khớp GET (và HEAD) với dạng path đó; `r.PathValue(\"id\")` trả về segment tương ứng. Một path khớp nhưng sai method nhận `405 Method Not Allowed` kèm header `Allow`; một path không tồn tại nhận 404.",
            "**Pattern cụ thể hơn sẽ thắng.** `GET /v1/orders/{id}` thắng `/v1/orders/`; hai pattern khớp cùng các request mà không cái nào cụ thể hơn sẽ khiến `Handle` panic lúc khởi động, vẫn tốt hơn một chỗ chồng lấn âm thầm.",
            "**Middleware là một hàm từ handler sang handler.** `func withX(next http.Handler) http.Handler` chạy code trước và sau `next.ServeHTTP(w, r)`. Trong `a(b(c(mux)))`, request đi qua a, b, c theo thứ tự đó và response quay về theo thứ tự c, b, a.",
            "**Đặt middleware đúng chỗ.** Bọc toàn bộ mux bằng những gì mọi request đều cần (request id, logging, recovery); bọc từng route bằng những gì chỉ một số route cần (auth), để probe và route công khai vẫn mở.",
            "**Muốn thấy status phải có wrapper.** `http.ResponseWriter` không cho biết status mà handler đã ghi; một type nhỏ nhúng nó và override `WriteHeader` sẽ ghi lại status (khởi tạo bằng 200: một handler chỉ gọi `Write` sẽ gửi 200).",
            "**Panic.** net/http recover panic của handler theo từng request và đóng kết nối, nên client không nhận được status nào cả. Một middleware recovery nằm bên trong middleware logging sẽ trả 500 và để log ghi lại nó.",
        ]),

        h2("Áp dụng vào dự án"),
        code("go", `
func newGateway(log *slog.Logger, api http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "ok")
	})
	mux.Handle("GET /v1/orders/{id}", requireToken(api))
	mux.Handle("POST /v1/orders", requireToken(api))
	return withRequestID(withLogging(log, withRecovery(mux)))
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (s *statusRecorder) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

func withLogging(log *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		start := time.Now()
		next.ServeHTTP(rec, r)
		log.Info("request", "id", r.Header.Get("X-Request-ID"), "method", r.Method,
			"path", r.URL.Path, "status", rec.status, "duration", time.Since(start))
	})
}

func withRecovery(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				http.Error(w, "internal error", http.StatusInternalServerError)
			}
		}()
		next.ServeHTTP(w, r)
	})
}`, "cmd/gateway/gateway.go"),
        callout("info", "Ghi log theo route, không theo path",
            "`r.Pattern` (Go 1.23+) chứa pattern đã khớp, chẳng hạn `GET /v1/orders/{id}`. Hãy ghi nó vào log cạnh path: dashboard sẽ gom nhóm theo route mà không sinh ra một series cho mỗi id đơn hàng."),

        h2("Kiểm chứng"),
        code("bash", `
go test ./cmd/gateway/...
curl -si -X DELETE -H 'Authorization: Bearer t' localhost:8080/v1/orders/42 | head -3
# HTTP/1.1 405 Method Not Allowed
# Allow: GET, HEAD
curl -s -o /dev/null -w '%{http_code}\\n' localhost:8080/healthz    # 200, no token needed
curl -s -o /dev/null -w '%{http_code}\\n' -H 'Authorization: Bearer t' localhost:8080/v1/boom
# 500, and the access log has: ... path=/v1/boom status=500`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Pattern tiền tố cũ còn sót lại.** `/v1/orders/` vẫn khớp mọi method và mọi path sâu hơn. Cách nhận ra: dùng một table test gửi sai method và mong đợi 405; thay nó bằng các pattern có method.",
            "**Status recorder khởi tạo bằng 0.** Handler chỉ gọi `Write` sẽ không bao giờ gọi `WriteHeader` của bạn, nên log hiện status 0 cho hầu hết các request thành công. Hãy khởi tạo bằng 200.",
            "**Recovery nằm ngoài logging.** Panic lan ngược qua wrapper logging trước khi có gì recover nó, nên các request bị crash biến mất khỏi log. Giữ recovery ở trong cùng trong số các wrapper bọc toàn bộ mux.",
        ]),

        challenge("chal_quiz_gcn_111"),
        p("Giờ hãy nối dây cho gateway. Trình soạn thảo chứa `main.go` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại các lỗi của tuần đầu tiên. Để Chạy code chạy nhanh, file kết thúc bằng một bản sao nhỏ của API net/http với cùng các tên (không có tiền tố `http.`); Chạy code gửi các request kiểm thử qua handler của bạn và in ra các response cùng access log."),
        challenge("chal_coding_gcn_112"),
    ],
});
