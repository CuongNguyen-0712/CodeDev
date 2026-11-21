// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Rate limit theo từng client bằng token bucket",
    description:
        "Job batch của một đối tác và một scraper menu đẩy api của Rice Rocket tới giới hạn trong khi mọi client khác đều chậm đi. Bạn sẽ học token bucket - rate, burst, refill, Retry-After - cách chọn key client an toàn phía sau load balancer và vì sao giới hạn theo từng pod bị nhân lên, rồi xây bộ giới hạn theo từng client cho gateway.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Các nhà hàng đối tác đồng bộ menu qua api bằng API key; web shop và các app gọi api ẩn danh. Job chạy hằng đêm của một đối tác và một scraper liên tục đổi giá trị X-Forwarded-For giả đã tạo đủ traffic để làm checkout chậm với tất cả mọi người.",
    },

    content: [
        h2("Bối cảnh"),
        p("Log request của api lúc 07:00, gom nhóm theo client:"),
        code("text", `
client                        req/min   p99 latency (everyone)
key:rest-12 (partner sync)     12,400        2.8 s
ip:1.1.1.1 ... ip:9.9.9.9          38        (one scraper, a new fake address each request)
everyone else                   2,100`, "access-log summary"),
        bullets([
            "Job của đối tác hoàn toàn không có giới hạn: nó gửi bao nhiêu, api cố phục vụ bấy nhiêu.",
            "Lần thử đầu tiên dùng mục ngoài cùng bên trái của X-Forwarded-For làm key cho client ẩn danh; scraper gửi header của riêng nó và lần nào cũng nhận được một hạn mức mới.",
            "Với 4 pod gateway, một đối tác bị giới hạn 10 req/s vẫn đẩy qua được 38 req/s.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Mỗi client một token bucket.** Bucket chứa tối đa `burst` token và refill với tốc độ `rate` token mỗi giây. Một request tiêu một token; hết token thì bị từ chối. Refill lười trên mỗi request: `tokens = min(burst, tokens + elapsed x rate)`. Phần `min` là quan trọng nhất: thời gian rảnh không bao giờ cộng dồn thành nhiều hơn một burst.",
            "**Từ chối một cách lịch sự.** Trả `429 Too Many Requests` kèm `Retry-After` tính bằng số giây nguyên, làm tròn lên: thời gian đến khi có lại một token là `(1 - tokens) / rate`. Làm tròn xuống là bảo client thử lại sau 0 s, và nó sẽ làm đúng như vậy.",
            "**Key quyết định thế nào là công bằng.** Ưu tiên API key; với traffic ẩn danh thì dùng địa chỉ client. Phía sau load balancer, TCP peer chính là load balancer, và nó nối địa chỉ nó nhìn thấy vào cuối `X-Forwarded-For`. Mọi thứ bên trái mục đó đều do client viết. Chỉ tin header khi peer là load balancer của bạn, và lấy đúng mục mà nó thêm vào.",
            "**Bộ nhớ.** Một map các bucket lớn dần theo mọi client từng xuất hiện. Một bucket đã refill đầy hoạt động y hệt một bucket mới, nên loại bỏ nó không thay đổi gì với client.",
            "**Theo từng pod hay dùng chung.** Bộ giới hạn trong bộ nhớ giới hạn từng process. Với N replica, một client trải đều qua chúng nhận tới N lần rate. Dùng limit / N khi giới hạn gần đúng là đủ, hoặc một store dùng chung (Redis với một script atomic) khi giới hạn phải giữ đúng giữa các pod; `golang.org/x/time/rate` là bản cài đặt chuẩn chạy trong process.",
        ]),

        h2("Áp dụng vào dự án"),
        code("go", `
var loadBalancers = netip.MustParsePrefix("10.0.0.0/8")

func clientKey(r *http.Request) string {
	if key := r.Header.Get("X-Api-Key"); key != "" {
		return "key:" + key
	}
	peer := netip.MustParseAddrPort(r.RemoteAddr).Addr()
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" && loadBalancers.Contains(peer) {
		hops := strings.Split(xff, ",")
		return "ip:" + strings.TrimSpace(hops[len(hops)-1])
	}
	return "ip:" + peer.String()
}

func withRateLimit(l *Limiter, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ok, wait := l.Allow(clientKey(r), time.Now())
		if !ok {
			w.Header().Set("Retry-After", retryAfter(wait))
			http.Error(w, "rate limit exceeded", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}`, "cmd/gateway/ratelimit.go"),
        p("`Limiter.Allow` chính là bucket (refill, lấy một token hoặc tính thời gian chờ); cần một mutex bao quanh nó khi request thật tới trên nhiều goroutine. Một ticker gọi `Evict` mỗi phút."),
        callout("info", "Giới hạn đối tác theo từng pod",
            "Với HPA giữ 3-12 pod gateway, Rice Rocket đặt giới hạn đối tác trong Redis (một bộ đếm cho mỗi key mỗi giây) và để giới hạn ẩn danh trong bộ nhớ, nơi một giá trị gần đúng theo từng pod là đủ tốt."),

        h2("Kiểm chứng"),
        code("bash", `
go test -run TestLimiter ./cmd/gateway/...
# 12 quick requests with a burst of 10:
for i in $(seq 12); do curl -s -o /dev/null -w '%{http_code} ' -H 'X-Api-Key: rest-12' localhost:8080/v1/menus; done; echo
# 200 200 200 200 200 200 200 200 200 200 429 429
curl -si -H 'X-Api-Key: rest-12' localhost:8080/v1/menus | grep -i retry-after
# Retry-After: 1`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Không đặt mức trần cho refill.** Thiếu `min(burst, ...)`, một client rảnh cả đêm có thể gửi hàng nghìn request cùng lúc. Hãy kiểm thử: rảnh một giờ, rồi gửi burst + 2 request và mong đợi 2 lần bị từ chối.",
            "**Tin X-Forwarded-For của client.** Dùng mục ngoài cùng bên trái làm key hoặc bỏ qua việc peer là ai sẽ cho phép bất kỳ ai tự chọn key của mình. Hãy tìm trong metrics của bộ giới hạn các key chỉ có một request mỗi key.",
            "**Retry-After bằng 0.** Cắt thời gian chờ 0,4 s thành 0 khiến các client tuân thủ thử lại ngay lập tức và lại bị từ chối. Hãy làm tròn lên.",
        ]),

        challenge("chal_quiz_gcn_121"),
        p("Giờ hãy xây bộ giới hạn. Trình soạn thảo chứa `main.go` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại các lỗi của lần thử đầu tiên. Chạy code phát các request có định thời từ nhiều client qua bộ giới hạn của bạn, gồm cả một client giả mạo X-Forwarded-For, và in ra từng quyết định."),
        challenge("chal_coding_gcn_122"),
    ],
});
