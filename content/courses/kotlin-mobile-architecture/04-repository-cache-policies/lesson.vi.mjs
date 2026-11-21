// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Repository và chính sách cache",
    description:
        "Mọi màn hình của ứng dụng shipper đều gọi mạng mỗi lần mở, và màn hình duy nhất có cache thì cache vĩnh viễn. Học repository như nguồn dữ liệu gốc duy nhất phía trên Room và mạng, cùng ba chính sách cache - cache-first với TTL, stale-while-revalidate và network-first với giới hạn độ cũ - rồi hiện thực chúng.",

    scenario: {
        role: "Lập trình viên Android của ứng dụng shipper Rice Rocket",
        problem:
            "Shipper làm việc trên mạng 3G giữa các tòa nhà và trong hầm đỗ xe. Danh sách đơn hàng mất 4-8 s mới hiện ra mỗi lần, hiện một lỗi trống trơn khi offline dù cùng danh sách đó đã tải được năm phút trước, còn màn hình thực đơn, màn hình duy nhất có cache, báo giá của tuần trước.",
    },

    content: [
        h2("Bối cảnh"),
        code("kotlin", `
class OrdersRepository(private val api: OrdersApi) {
    suspend fun orders(): List<Order> = api.assigned()          // every open, every screen
}

class MenuRepository(private val api: MenuApi, private val dao: MenuDao) {
    suspend fun menu(id: String): Menu =
        dao.get(id) ?: api.menu(id).also { dao.insert(it) }      // cached once, never refreshed
}`, "Repositories.kt"),
        bullets([
            "Đơn hàng: 4-8 s spinner mỗi lần mở, và một lỗi toàn màn hình khi ở dưới hầm.",
            "Thực đơn: nhanh, nhưng một thay đổi giá vào thứ Hai tới thứ Sáu vẫn chưa thấy.",
            "Số tiền được trả: chỉ hiển thị từ mạng, nên một shipper offline lúc cuối ca không thấy gì cả.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Repository là nguồn dữ liệu gốc duy nhất.** Màn hình không bao giờ gọi API. Repository đọc Room (database cục bộ) và quyết định khi nào hỏi mạng; mạng ghi vào Room, và UI quan sát Room qua một `Flow`. Khi đó offline nghĩa là 'dữ liệu cũ', không phải 'không có dữ liệu'.",
            "**Độ tươi tính theo từng mục.** Lưu `fetchedAt` cạnh dữ liệu. Một mục còn tươi khi `now - fetchedAt < TTL`; TTL phụ thuộc vào tốc độ dữ liệu thay đổi và cái giá của một giá trị cũ.",
            "**Cache-first (thực đơn).** Mục còn tươi: trả về nó và bỏ qua mạng. Nếu không thì fetch; nếu fetch thất bại, trả về mục cũ kèm một lỗi mà UI có thể hiển thị như một notice.",
            "**Stale-while-revalidate (danh sách đơn hàng).** Emit mục trong cache ngay lập tức (đánh dấu stale nếu đã cũ), rồi chỉ khi nó cũ hoặc chưa có thì mới fetch và emit giá trị mới. Màn hình không bao giờ trống khi đã có dữ liệu.",
            "**Network-first có giới hạn (tiền).** Hỏi mạng trước; khi offline, chỉ dùng lại một mục chưa cũ quá giới hạn độ cũ tối đa, vì một số tiền được trả đã cũ còn tệ hơn một thông báo 'offline' thành thật.",
            "**Chỉ lần thành công mới cập nhật cache.** Một lần fetch thất bại không được ghi đè mục đó hay thời điểm của nó, nếu không dữ liệu cũ bắt đầu trông như còn tươi.",
        ]),

        h2("Áp dụng vào dự án"),
        code("kotlin", `
@Entity data class CachedOrders(@PrimaryKey val key: String, val json: String, val fetchedAt: Long)

class OrdersRepository(
    private val api: OrdersApi,
    private val dao: CacheDao,
    private val clock: () -> Long,
) {
    fun orders(): Flow<Resource<List<Order>>> = flow {
        val cached = dao.get("orders")
        if (cached != null) emit(Resource.Data(cached.decode(), stale = !isFresh(cached)))
        if (cached == null || !isFresh(cached)) {
            runCatching { api.assigned() }
                .onSuccess { dao.upsert(CachedOrders("orders", it.encode(), clock())); emit(Resource.Data(it, stale = false)) }
                .onFailure { if (cached == null) emit(Resource.Error("offline")) }
        }
    }

    private fun isFresh(entry: CachedOrders) = clock() - entry.fetchedAt < TTL_MS
}`, "OrdersRepository.kt"),
        p("ViewModel collect flow này vào trạng thái của nó (bài 1) và hiển thị `stale` thành một nhãn nhỏ 'Updated 12 min ago' thay vì một spinner."),
        callout("info", "Phiên bản của Store và Paging cho việc này",
            "Các thư viện như Store hay `RemoteMediator` của Paging hiện thực cùng những chính sách này với nhiều tính năng hơn (khử trùng lặp request, invalidate). Những quyết định bạn viết ở đây chính là những gì bạn cấu hình ở đó."),

        h2("Kiểm chứng"),
        code("kotlin", `
@Test fun failedRefreshKeepsTheOldTimestamp() = runTest {
    var now = 0L
    val api = FakeOrdersApi(online = false)
    val repo = OrdersRepository(api, FakeCacheDao(seed = CachedOrders("orders", "[]", 0)), clock = { now })
    now = 15 * 60_000
    repo.orders().toList()                       // offline: stale data, no new timestamp
    api.online = true
    now = 16 * 60_000
    assertTrue(repo.orders().toList().last() is Resource.Data)   // fetched again, not served as fresh
}`, "OrdersRepositoryTest.kt"),
        p("Trên thiết bị, danh sách đơn hàng phải hiện ra ngay sau lần khởi chạy thứ hai ở chế độ máy bay, kèm nhãn 'updated ... ago' của nó."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Dùng đồng hồ thiết bị cho TTL qua các lần khởi động lại.** `System.currentTimeMillis()` nhảy khi người dùng đổi giờ; với TTL ngắn, hãy inject một đồng hồ, và coi các mục 'đến từ tương lai' là cũ.",
            "**Một TTL cho mọi thứ.** Thực đơn, danh sách đơn hàng và số tiền được trả thay đổi với tốc độ khác nhau và gây thiệt hại khác nhau khi sai. Hãy chọn chính sách và TTL theo từng loại dữ liệu.",
            "**Nuốt mất lỗi offline.** Stale-while-revalidate vẫn phải báo cho UI rằng lần refresh đã thất bại khi chưa có dữ liệu; nếu không, màn hình chờ mãi.",
        ]),

        p("Hãy hiện thực các chính sách. Trình soạn thảo chứa repository với các khối bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`; một số mảnh cố tình sai. Bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Chạy code phát một dòng thời gian gồm các thay đổi mạng và các lần đọc, rồi in ra mỗi lần đọc trả về gì và cache đang chứa gì."),
        challenge("chal_coding_kma_142"),
    ],
});
