// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Optimistic update và rollback",
    description:
        "Shipper của Rice Rocket bấm Picked up hai lần vì nút phải chờ api vài giây, rồi phiên bản optimistic đầu tiên giữ các thay đổi bị từ chối trên màn hình và nhấp nháy mỗi khi có push. Học cách tách riêng trạng thái server và các thay đổi đang chờ, hiển thị cái này chồng lên cái kia, và xác nhận, rollback hoặc rebase từng thay đổi một cách chính xác.",

    scenario: {
        role: "Lập trình viên Android của ứng dụng shipper Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Với sóng 3G yếu, Picked up và Delivered mất hai tới sáu giây mới phản hồi, nên shipper bấm lại. Chuyển các nút sang optimistic đã xóa được thời gian chờ nhưng mang tới hai bug mới: các thay đổi bị từ chối vẫn nằm trên màn hình, và các push từ api khiến đơn hàng nhảy ngược lại.",
    },

    content: [
        h2("Bối cảnh"),
        p("Ba ngày ticket hỗ trợ sau khi ứng dụng shipper chuyển sang thao tác chạm optimistic:"),
        code("text", `
12:04:10  tap m-81 order 5521 PICKED_UP        shown at once
12:04:11  POST /orders/5521/pickup -> 409 {"error":"order reassigned"}
12:04:11  failure for m-81 ignored             screen still says PICKED_UP
12:20:01  tap m-90 order 5530 PICKED_UP        shown at once
12:20:01  push order 5530 status=ASSIGNED      pending change cleared, screen shows ASSIGNED
12:20:02  POST /orders/5530/pickup -> 200      screen shows PICKED_UP again
12:31:44  tap m-95 / tap m-96 order 5544 PICKED_UP   two requests sent`, "logcat (trimmed)"),
        bullets([
            "Một lần lấy hàng bị từ chối vẫn nằm trên màn hình cho tới khi ứng dụng khởi động lại; khách hàng được báo rằng shipper đã cầm đồ ăn.",
            "Các push cho một đơn có thay đổi đang chờ khiến nó nhấp nháy ngược lại, và shipper bấm lại.",
            "Một cú chạm đúp nhanh vẫn gửi hai request, vì phép kiểm tra lúc chạm đọc trạng thái server thay vì màn hình.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Hai thứ, không bao giờ là một.** Tách riêng trạng thái server gần nhất (một bảng Room được api refresh) và danh sách các thay đổi đang chờ (một bảng thứ hai, để chúng tồn tại qua process death). Không cái nào tự nó là màn hình.",
            "**Màn hình là thứ được suy ra.** `combine(serverOrders, pendingChanges)` áp lần lượt danh sách đang chờ, theo thứ tự, lên một bản sao của trạng thái server và cung cấp nó dưới dạng một `StateFlow`. Một dấu sao hoặc một spinner đánh dấu các đơn có thay đổi đang chờ.",
            "**Chỉ chấp nhận bước tiếp theo của thứ shipper đang thấy.** Một lần chạm được kiểm tra với trạng thái suy ra: một Picked up thứ hai trong lúc cái đầu tiên đang chờ không phải bước tiếp theo, nên nó bị bỏ qua mà không phải chạy đua để kịp vô hiệu hóa nút.",
            "**Mỗi thay đổi có một client mutation id.** Nó được sinh ra trên điện thoại và gửi đi làm idempotency key, nên một lần thử lại sau khi mất response không lấy hàng hai lần.",
            "**Ba cách một thay đổi rời khỏi danh sách.** Được xác nhận: nó chuyển vào trạng thái server. Bị từ chối: nó bị xóa cùng với các thay đổi sau đó của cùng đơn hàng phụ thuộc vào nó, và shipper nhận một thông báo một lần. Một push hoặc refresh: chỉ thay thế trạng thái server; thay đổi đang chờ vẫn nằm chồng lên trên cho tới khi câu trả lời của chính nó tới (một lần rebase).",
        ]),

        h2("Áp dụng vào dự án"),
        p("Tầng dữ liệu của danh sách đơn hàng, với Room làm nơi lưu trữ và WorkManager gửi hàng đợi:"),
        code("kotlin", `
@Entity(tableName = "order_server") data class OrderRow(@PrimaryKey val id: String, val status: Status)
@Entity(tableName = "order_pending") data class PendingRow(
    @PrimaryKey val mutationId: String, val orderId: String, val to: Status, val createdAt: Long,
)

class OrderRepository(private val dao: OrderDao, private val api: OrderApi, private val work: WorkManager) {
    val orders: Flow<List<OrderUi>> = combine(dao.serverOrders(), dao.pending()) { server, pending ->
        val shown = server.associate { it.id to it.status }.toMutableMap()
        pending.sortedBy { it.createdAt }.forEach { shown[it.orderId] = it.to }
        shown.map { (id, s) -> OrderUi(id, s, pending.any { it.orderId == id }) }
    }

    suspend fun tap(orderId: String, to: Status) {
        val current = orders.first().firstOrNull { it.id == orderId } ?: return
        if (to.ordinal != current.status.ordinal + 1) return          // double tap, stale button
        val change = PendingRow(UUID.randomUUID().toString(), orderId, to, System.currentTimeMillis())
        dao.insertPending(change)
        work.enqueue(SendChangeWorker.request(change.mutationId))    // retries keep the same id
    }

    suspend fun onPush(orderId: String, status: Status) = dao.upsertServer(OrderRow(orderId, status))

    suspend fun onAnswer(mutationId: String, result: ApiResult) = dao.withTransaction {
        val change = dao.pendingById(mutationId) ?: return@withTransaction
        when (result) {
            is ApiResult.Ok -> { dao.deletePending(mutationId); dao.upsertServer(OrderRow(change.orderId, result.status)) }
            is ApiResult.Refused -> {
                dao.deletePendingFrom(change.orderId, change.createdAt)        // this one and later ones
                events.send(UiEvent.Message("Could not mark \${change.orderId} \${change.to}: \${result.reason}"))
            }
        }
    }
}`, "OrderRepository.kt"),
        callout("info", "Sao không vô hiệu hóa nút cho xong?",
            "Một nút bị vô hiệu hóa chỉ xử lý được lần chạm, không xử lý được mạng. Thay đổi vẫn có thể bị gửi hai lần do một lần thử lại, và màn hình vẫn cần biết phải hiển thị gì trong lúc chờ. Danh sách đang chờ giải quyết cả hai."),

        h2("Kiểm chứng"),
        code("bash", `
./gradlew :feature:orders:testDebugUnitTest --tests '*OrderRepositoryTest*'
# OrderRepositoryTest > refused change rolls back and later change is dropped PASSED
# OrderRepositoryTest > push keeps pending change on screen PASSED
# OrderRepositoryTest > double tap sends one request PASSED
adb shell cmd connectivity airplane-mode enable    # tap Picked up offline: star shows, nothing lost
adb shell cmd connectivity airplane-mode disable   # WorkManager sends it with the same mutation id`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Ghi phỏng đoán vào bảng server.** Lưu trạng thái optimistic như thể server đã nói vậy khiến không còn gì để rollback về. Phát hiện nó bằng một bài kiểm thử từ chối một thay đổi: màn hình phải hiện lại trạng thái cũ.",
            "**Xóa các thay đổi đang chờ ở mỗi lần push.** Push có trước thay đổi, nên đơn hàng nhấp nháy ngược lại. Phát hiện nó trong log: một push, rồi trong vòng một giây là phản hồi thành công của chính lần chạm đó.",
            "**Quên các thay đổi phụ thuộc.** Nếu Picked up bị từ chối, một Delivered đang trong hàng đợi của cùng đơn hàng trở nên vô nghĩa. Hãy bỏ các thay đổi sau đó của đơn hàng đó và cho biết đã bỏ bao nhiêu.",
        ]),

        challenge("chal_quiz_kma_161"),
        p("Giờ hãy viết store. Trình soạn thảo bắt đầu từ `OrderStore.kt` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại ba bug ở trên. Chạy code phát các lần chạm, câu trả lời và push qua store rồi in ra mọi request, thông báo rollback và màn hình."),
        challenge("chal_coding_kma_162"),
    ],
});
