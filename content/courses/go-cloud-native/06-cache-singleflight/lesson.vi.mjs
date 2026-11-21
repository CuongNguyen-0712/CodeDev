// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "TTL cache với single-flight",
    description:
        "Gateway của Rice Rocket cache menu nhà hàng trong 60 giây, và mỗi lần một mục phổ biến hết hạn vào giờ trưa, hàng trăm request cùng miss một lúc và đánh sập menu service. Bạn sẽ học TTL cache, cache stampede, single-flight, vì sao không được cache lỗi, và stale-if-error, rồi xây menu cache cho gateway.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Menu thay đổi vài lần một ngày nhưng được đọc hàng nghìn lần mỗi phút, nên gateway cache chúng. Cache làm traffic bình thường rẻ đi nhưng lại làm các lúc cao điểm tệ hơn: một lần hết hạn lúc 11:58 đã gửi 400 lần gọi giống hệt nhau tới menu service trong cùng một giây, và trong lúc service đang lỗi, gateway lại cache trang lỗi của nó làm menu.",
    },

    content: [
        h2("Bối cảnh"),
        p("Log request của menu service quanh một lần hết hạn, và những gì khách hàng thấy một phút sau đó:"),
        code("text", `
11:58:00.004 GET /restaurants/rr-118/menu  from=gateway-7c9f  200  180 ms
11:58:00.004 GET /restaurants/rr-118/menu  from=gateway-7c9f  200  185 ms
... 397 more identical requests in the same 40 ms ...
11:58:00.611 GET /restaurants/rr-118/menu  from=gateway-2d41  503  2 ms   (pool exhausted)

# 11:58 - 11:59, app: "This restaurant has no dishes right now"`, "menu service log"),
        bullets([
            "Mọi goroutine của gateway thấy mục đã hết hạn đều tự gọi menu service: một **cache stampede**.",
            "Một trong các lần gọi đó nhận 503, và gateway lưu kết quả rỗng trong trọn 60 s TTL.",
            "Trong lúc sự cố ngừng dịch vụ, gateway có sẵn một menu hoàn toàn dùng được từ một phút trước nhưng lại vứt nó đi.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**TTL cache.** Một mục còn tươi khi `now - fetchedAt < ttl`; mục còn tươi được phục vụ mà không cần gọi. Bảo vệ map bằng một mutex (hoặc dùng `sync.Map` cho các key chủ yếu được đọc).",
            "**Cache stampede.** Ngay khi một mục nóng hết hạn, mọi request đồng thời đều miss. Không có phối hợp, mỗi lần miss thành một lần gọi upstream, nhân tải lên đúng lúc mục đó được cần nhất.",
            "**Single-flight.** Lần miss đầu tiên cho một key bắt đầu lần gọi và ghi nhận nó là đang bay (in flight); các lần miss sau cho cùng key chờ lần gọi đó và dùng chung kết quả. `golang.org/x/sync/singleflight` cung cấp `Group.Do(key, fn)`; phần lõi là một map các lần gọi đang bay và một channel được đóng khi lần gọi kết thúc.",
            "**Không cache thất bại.** Chỉ lưu các kết quả thành công. Một lần gọi thất bại được trả về cho những bên đang chờ nó, và request tiếp theo sẽ thử lại.",
            "**Stale-if-error.** Giữ lại mục đã hết hạn: nếu lần làm mới thất bại, hãy phục vụ giá trị cũ (cùng ý tưởng với phần mở rộng Cache-Control `stale-if-error`). Một menu cũ một phút vẫn hơn một trang lỗi.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Handler menu đi qua cache; cache dùng chung một lần gọi upstream cho mỗi nhà hàng:"),
        code("go", `
import "golang.org/x/sync/singleflight"

type MenuCache struct {
    mu      sync.Mutex
    entries map[string]entry
    group   singleflight.Group
    ttl     time.Duration
    fetch   func(ctx context.Context, restaurant string) (Menu, error)
}

func (c *MenuCache) Get(ctx context.Context, restaurant string) (Menu, error) {
    c.mu.Lock()
    e, ok := c.entries[restaurant]
    c.mu.Unlock()
    if ok && time.Since(e.fetchedAt) < c.ttl {
        return e.menu, nil
    }
    v, err, _ := c.group.Do(restaurant, func() (any, error) {
        // detach from one caller's cancellation: the result is shared
        m, err := c.fetch(context.WithoutCancel(ctx), restaurant)
        c.mu.Lock()
        defer c.mu.Unlock()
        if err != nil {
            if old, ok := c.entries[restaurant]; ok {
                return old.menu, nil // stale-if-error
            }
            return Menu{}, err // never cached
        }
        c.entries[restaurant] = entry{menu: m, fetchedAt: time.Now()}
        return m, nil
    })
    if err != nil {
        return Menu{}, err
    }
    return v.(Menu), nil
}`, "gateway/menucache.go"),
        callout("info", "Cho lần gọi dùng chung một deadline riêng",
            "Với single-flight, context của một bên gọi quyết định thay cho tất cả: nếu request đầu tiên bị hủy, mọi bên đang chờ sẽ thất bại theo. `context.WithoutCancel` cùng một timeout riêng bên trong `fetch` giữ cho lần gọi dùng chung độc lập với bất kỳ client riêng lẻ nào."),

        h2("Kiểm chứng"),
        code("bash", `
# 300 concurrent requests right after the entry expires
hey -n 300 -c 300 https://gateway.staging.ricerocket.vn/restaurants/rr-118/menu
# [200] 300 responses
curl -s menu.staging.internal:9090/metrics | grep 'http_requests_total{path="/restaurants/{id}/menu"'
# went up by 1, not by 300
# stop the menu service and wait past the TTL: the gateway still answers 200 with the last menu
kubectl -n rice-rocket scale deploy/menu --replicas=0
curl -s -o /dev/null -w '%{http_code}\\n' https://gateway.staging.ricerocket.vn/restaurants/rr-118/menu   # 200`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Quên xóa lần gọi đã xong.** Nếu mục đang bay còn nằm trong map, mọi lần miss sau đó sẽ nhập vào một lần gọi đã kết thúc từ lâu và nhận kết quả cũ của nó mãi mãi. Hãy xóa nó dưới cùng lock dùng để lưu kết quả.",
            "**Cache cả nhánh lỗi.** Ghi mục trước khi kiểm tra `err` biến một sự cố ngừng dịch vụ 2 giây thành một sự cố dài bằng TTL. Hãy tìm các lần ghi vào cache không nằm trong nhánh thành công.",
            "**Mọi mục hết hạn cùng lúc.** Các mục được nạp lúc deploy hết hạn cùng một giây trên mọi pod. Hãy thêm jitter vào TTL (ví dụ 60 s cộng thêm tối đa 10 s) để các lần làm mới trải ra.",
        ]),

        p("Giờ hãy xây cache. Trình soạn thảo chứa `menucache.go` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code gửi các đợt tối đa 200 request đồng thời và đếm số lần menu service bị gọi."),
        challenge("chal_coding_gcn_162"),
    ],
});
