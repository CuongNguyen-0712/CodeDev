// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, flow, challenge }) => ({
    title: "Cache-aside và chống stampede",
    description:
        "Lúc 11:30, menu đã cache của nhà hàng đông khách nhất Rice Rocket hết hạn và 800 request dồn vào PostgreSQL cùng lúc. Bạn sẽ học điều gì khiến một cache cache-aside bị stampede - một key hết hạn khi đang chịu tải, nhiều key cùng hết hạn, invalidate chạy đua với commit - và các cách sửa trong Spring Boot với Caffeine: mỗi key một lần tải, refresh trước khi hết hạn, TTL có jitter và evict sau commit. Rồi viết các callback của cache.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "GET /restaurants/{id}/menu đọc một menu mất khoảng 200 ms để dựng từ PostgreSQL. Nó được cache trong 60 giây. Vào giờ trưa, các menu hàng đầu nhận hàng trăm request mỗi giây, và database dùng chung với checkout.",
    },

    content: [
        h2("Bối cảnh"),
        p("Cache ở phiên bản viết lần đầu, và database trong giờ cao điểm buổi trưa:"),
        code("java", `
public Menu menu(long restaurantId) {
    Menu cached = cache.getIfPresent(restaurantId);
    if (cached != null) return cached;
    Menu menu = menus.load(restaurantId);          // ~200 ms
    cache.put(restaurantId, menu);                  // expires 60 s after write
    return menu;
}`, "MenuService.java"),
        code("text", `
11:30:00.412  pg_stat_activity: 812 active "SELECT ... FROM menu_items WHERE restaurant_id = 41"
11:30:01.090  checkout p99 3,140 ms (normally 180 ms)
12:30:00.000  deploy at 11:30 warmed 300 menus -> 300 menus expire together one hour later`, "observations"),
        bullets([
            "Khi menu 41 hết hạn, mọi request trong 200 ms kế tiếp đều miss và chạy cùng một query: 812 bản cùng lúc.",
            "Các menu được làm nóng cùng nhau sẽ hết hạn cùng nhau, nên cứ mỗi giờ database lại nhận một đợt dồn dập.",
            "Sau một lần đổi giá, giá cũ còn nằm lại tới một phút trên một số pod.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Cache-aside**: đọc cache, khi miss thì tải từ database rồi put kết quả vào. Đơn giản, và nó bị stampede: mọi lần miss đồng thời cho một key nóng đều tải lại nó.",
            "**Mỗi key một lần tải.** Các lần miss đồng thời cho cùng một key phải dùng chung một lần tải. `AsyncLoadingCache` của Caffeine làm việc này trong mỗi JVM (mọi bên gọi nhận cùng một future); `@Cacheable(sync = true)` yêu cầu cache làm điều tương tự trên mỗi instance. Giữa các pod, một lock Redis ngắn (`SET key NX PX`) hoặc chấp nhận mỗi pod một lần tải sẽ giữ tải lên database trong giới hạn.",
            "**Refresh trước.** Phục vụ bản đã cache trong khi một lần tải chạy nền thay thế nó, bắt đầu một khoảng trước khi hết hạn (Caffeine `refreshAfterWrite`), để một key nóng không bao giờ nguội.",
            "**Jitter.** Thêm một độ lệch ngẫu nhiên hoặc theo từng key vào TTL (chẳng hạn 0 đến 10 %) để các key được tải cùng nhau không hết hạn cùng nhau.",
            "**Evict sau commit.** Xóa mục đã cache sau khi transaction commit; evict trước sẽ để một request tải lại hàng cũ trước khi hàng mới nhìn thấy được và cache nó lần nữa. `TransactionAwareCacheManagerProxy` của Spring hoãn việc evict tới lúc commit, hoặc bạn evict trong một `@TransactionalEventListener(phase = AFTER_COMMIT)`.",
        ]),

        flow("stampede", {
            alt: "Menu 41 hết hạn, 812 request đều miss và mỗi request query PostgreSQL. Với một lần load cho mỗi key trong AsyncLoadingCache của Caffeine, 500 request đồng thời cho một menu nguội chỉ gây ra một query và cache được nạp một lần.",
            caption: "Các lần miss đồng thời cho một key dùng chung một lần load thay vì chạy 812 query.",
            text: {
                "title": "Một key nóng hết hạn",
                "nodes.client": "Khách hàng",
                "steps.0.caption": "Cache-aside: MenuService đọc cache và khi miss thì load menu từ PostgreSQL trong khoảng 200 ms.",
                "steps.1.caption": "Menu 41 hết hạn, 60 s sau khi được ghi.",
                "steps.1.effect": "menu 41 hết hạn",
                "steps.2.caption": "Trong 200 ms kế tiếp, 812 request cho menu 41 đều miss.",
                "steps.2.effect": "812 request",
                "steps.3.caption": "Mỗi request chạy cùng một câu query: 812 bản cùng lúc, và p99 của checkout từ 180 ms lên 3.140 ms.",
                "steps.3.effect": "812 query giống nhau",
                "steps.4.caption": "Cách sửa: một lần load cho mỗi key. Với AsyncLoadingCache của Caffeine, các lần miss đồng thời cho một key dùng chung một lần load.",
                "steps.4.effect": "miss dùng chung 1 load",
                "steps.5.caption": "Trong bài test của bài học, 500 request đồng thời cho một menu nguội chỉ gây ra một query duy nhất.",
                "steps.5.effect": "1 query",
                "steps.6.caption": "Kết quả được cache, và mọi bên gọi đang chờ nhận cùng một câu trả lời.",
                "steps.6.effect": "menu 41 đã vào cache",
            },
        }),

        h2("Áp dụng vào dự án"),
        code("java", `
@Bean
AsyncLoadingCache<Long, Menu> menuCache(MenuRepository menus) {
    return Caffeine.newBuilder()
        .maximumSize(5_000)
        .expireAfter(new JitteredExpiry(Duration.ofSeconds(60), Duration.ofSeconds(6)))
        .refreshAfterWrite(Duration.ofSeconds(50))          // serve stale, reload in the background
        .recordStats()
        .buildAsync(menus::load);                           // concurrent misses share one load
}`, "CacheConfig.java"),
        code("java", `
@Transactional
public void changePrice(long restaurantId, long itemId, long price) {
    items.updatePrice(itemId, price);
    events.publishEvent(new MenuChanged(restaurantId));      // handled after commit
}

@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
void onMenuChanged(MenuChanged e) {
    menuCache.synchronous().invalidate(e.restaurantId());
}`, "MenuService.java"),
        callout("info", "Cache cục bộ, nhiều pod",
            "Với cache Caffeine riêng cho mỗi pod, mỗi pod tải một menu nóng một lần: 6 pod, 6 lần tải thay vì 800. Nếu vẫn quá nhiều, hãy đặt một cache Redis dùng chung phía sau nó, với lock một-lần-tải riêng."),

        h2("Kiểm chứng"),
        code("bash", `
# 500 concurrent requests for one cold menu
hey -n 500 -c 500 http://localhost:8080/restaurants/41/menu
# then count the loads (a cache built as a bean shows up here once registered:
# CaffeineCacheMetrics.monitor(registry, menuCache, "menus"))
curl -s localhost:8080/actuator/metrics/cache.gets?tag=result:miss | jq '.measurements[0].value'   # 1
curl -s localhost:8080/actuator/metrics/cache.loads | jq '.measurements[0].value'                 # 1
# change a price and read it back within a second
curl -s -X PATCH localhost:8080/items/9001 -d '{"price":65000}' && curl -s localhost:8080/restaurants/41/menu | jq '.items[] | select(.id==9001).price'`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`sync = true` với một cache không hỗ trợ nó.** Một số cache provider bỏ qua hoặc từ chối get đồng bộ; hãy kiểm tra tài liệu của provider và số lần miss trong một bài kiểm thử đồng thời, đừng chỉ tin annotation.",
            "**Cache cả lỗi.** Nếu loader ném exception, đừng cache exception đó suốt cả TTL; với Caffeine, future thất bại bị gỡ bỏ, nhưng các cache viết tay thường lưu `null` hoặc lỗi.",
            "**Cache không giới hạn.** Một cache không có giới hạn kích thước biến một đợt traffic tăng vọt thành OutOfMemoryError. Hãy đặt `maximumSize` và theo dõi số lần eviction.",
        ]),

        p("Giờ hãy viết các callback của cache. Trình soạn thảo chứa `Main.java` bị thiếu các khối then chốt, mỗi chỗ đánh dấu bằng một dòng `// [ ]`: nhấp vào một mảnh để điền vào một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố ý lặp lại sai lầm của phiên bản đầu tiên. Chạy code sẽ phát lại các đợt request dồn dập và một lần đổi giá trên một dòng thời gian, rồi báo cáo database đã bị hỏi bao nhiêu lần."),
        challenge("chal_coding_jrm_172"),
    ],
});
