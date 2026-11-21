// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Consistent hashing để chọn upstream",
    description:
        "Việc scale courier-matcher của Rice Rocket từ 4 lên 5 instance đã đưa 80% nhà hàng sang một cache lạnh và làm tải database tăng gấp đôi vào giờ ăn tối. Bạn sẽ học vì sao `hash % n` xáo trộn gần như mọi thứ, cách một hash ring với virtual node chỉ dời đúng phần của instance mới, và cách nó định tuyến vòng qua các instance đang down, rồi xây ring cho gateway.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "courier-matcher giữ model thời gian chuẩn bị món của từng nhà hàng trong bộ nhớ, dựng từ database ở lần dùng đầu tiên. Gateway gửi mọi request của một nhà hàng tới cùng một instance để model luôn nóng. Cách đó chạy tốt cho đến khi HPA thêm instance thứ năm trong giờ cao điểm bữa tối.",
    },

    content: [
        h2("Bối cảnh"),
        p("Router và những gì đã xảy ra khi instance thứ năm khởi động lúc 18:05:"),
        code("go", `
func pick(restaurantID string, instances []string) string {
	return instances[fnv32(restaurantID)%uint32(len(instances))]
}`, "cmd/gateway/route.go (first version)"),
        code("text", `
18:05  courier-matcher replicas 4 -> 5
18:05  model cache hit rate      94% -> 19%
18:06  orders-db CPU             41% -> 97%,  p99 /v1/match 180 ms -> 2.4 s
18:20  hit rate back to 90%`, "dashboard"),
        bullets([
            "Với `% 4` rồi `% 5`, một key chỉ giữ nguyên instance khi hai số dư trùng nhau: khoảng 1 trên 5 key. 80% còn lại chuyển sang một instance không có model của chúng.",
            "Khi một instance được khởi động lại, mọi nhà hàng bị dời hai lần: một lần khi nó rời đi, một lần khi nó quay lại.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Ring.** Hash mỗi instance thành các điểm trên một vòng tròn 2^64 vị trí, đã sắp xếp. Một key thuộc về điểm đầu tiên bằng hoặc sau hash của key; vượt qua điểm cuối cùng thì quay vòng về điểm đầu tiên.",
            "**Vì sao nó dời ít.** Một instance mới chỉ tiếp quản các cung nằm ngay trước các điểm của chính nó. Với n instance, nó nhận khoảng 1/(n+1) số key, tất cả lấy từ các instance khác, và không gì khác thay đổi. Bỏ một instance chỉ trao các key của nó cho các hàng xóm kế tiếp.",
            "**Virtual node.** Mỗi instance một điểm khiến các cung rất chênh lệch (một instance có thể sở hữu 60%). Hãy cho mỗi instance 100-200 điểm (`instance#0`, `instance#1`, ...): các phần chia đều ra, và key của một instance bị bỏ sẽ trải ra mọi instance khác thay vì dồn vào một hàng xóm.",
            "**Một hàm hash phân tán tốt.** Các key gần giống nhau (`restaurant-101`, `restaurant-102`) phải rơi xa nhau. Các hàm hash nhanh không dùng cho mật mã như FNV-1a cần thêm một bước trộn cuối để làm được điều đó; các thư viện dùng CRC32, xxHash hoặc một finalizer.",
            "**Instance không healthy.** Giữ ring ổn định và bỏ qua các điểm có instance đang down khi đi theo chiều kim đồng hồ. Khi instance phục hồi, các key của nó quay về ngay, không xáo trộn phần còn lại.",
            "**Bạn còn gặp nó ở đâu.** Nginx `hash $key consistent;` (ketama), ring hash của Envoy và load balancer Maglev, cùng các hash slot cố định của Redis Cluster đều giải cùng một bài toán.",
        ]),

        h2("Áp dụng vào dự án"),
        code("go", `
type Ring struct {
	vnodes int
	points []uint64
	owner  map[uint64]string
}

func (r *Ring) Get(key string, down map[string]bool) string {
	h := hash(key)
	i := sort.Search(len(r.points), func(j int) bool { return r.points[j] >= h })
	for n := 0; n < len(r.points); n++ {
		if u := r.owner[r.points[(i+n)%len(r.points)]]; !down[u] {
			return u
		}
	}
	return ""
}

// The proxy picks the upstream per request; the ring is rebuilt when the
// endpoints of the courier-matcher Service change.
proxy := &httputil.ReverseProxy{Rewrite: func(pr *httputil.ProxyRequest) {
	upstream := ring.Get(pr.In.PathValue("restaurantID"), health.Down())
	pr.SetURL(&url.URL{Scheme: "http", Host: upstream})
}}`, "cmd/gateway/ring.go"),
        callout("info", "Concurrency",
            "Các request đọc ring trên nhiều goroutine trong khi bộ theo dõi endpoint thay thế nó. Hãy dựng một Ring mới và hoán đổi vào bằng `atomic.Pointer[Ring]` thay vì lock mọi lần tra cứu."),

        h2("Kiểm chứng"),
        code("bash", `
go test -run TestRingMoves ./cmd/gateway/...
# 4 -> 5 instances: moved 2144 of 10000 keys (21.4%)      hash % n would move ~80%
# matcher-3 down:   moved 2551 keys, all of them matcher-3's
kubectl -n rice-rocket scale deployment/courier-matcher --replicas=5
# dashboard: model cache hit rate dips to ~75% for a minute instead of 19%`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Quên sắp xếp sau khi thêm điểm.** `sort.Search` trên một slice chưa sắp xếp âm thầm trả về kết quả vô nghĩa. Một bài kiểm thử so sánh chủ sở hữu của từng key trước và sau khi thêm sẽ bắt được nó dưới dạng số lần dời lớn bất thường.",
            "**Không quay vòng.** Các key có hash vượt qua điểm cuối cùng không nhận được instance nào (hoặc panic vì index). Hãy đưa vào bài kiểm thử một key có hash lớn hơn mọi điểm.",
            "**Quá ít virtual node.** Với 1-10 điểm cho mỗi instance, các phần chia bị lệch, một instance chạy quá tải trong khi các instance khác rảnh. Hãy kiểm tra số key của từng instance, không chỉ số key bị dời.",
        ]),

        p("Giờ hãy xây ring. Trình soạn thảo chứa `main.go` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại các lỗi của router đầu tiên. Chạy code phân 10.000 nhà hàng trước và sau khi thêm, bỏ hoặc mất một instance, rồi đếm xem bao nhiêu nhà hàng bị dời."),
        challenge("chal_coding_gcn_142"),
    ],
});
