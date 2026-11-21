// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Event một lần so với trạng thái",
    description:
        "Ứng dụng shipper mở lại màn hình giao hàng sau mỗi lần xoay máy và làm mất một thông báo 'đơn hàng bị hủy' trong lúc shipper đang mở ứng dụng bản đồ. Học cách ứng dụng Android phân phối event một lần - các thông báo đang chờ nằm trong trạng thái và được ack theo id, hoặc một Channel có buffer - và vì sao chỉ dùng StateFlow và SharedFlow thì chúng bị lặp lại hoặc bị mất; rồi sửa hàng đợi thông báo.",

    scenario: {
        role: "Lập trình viên Android của ứng dụng shipper Rice Rocket",
        problem:
            "Một shipper chạy xe 3 km tới nhà hàng để lấy một đơn mà khách đã hủy: thông báo push tới trong lúc shipper đang dẫn đường trong ứng dụng bản đồ, và ứng dụng không bao giờ hiển thị nó. Những người khác báo rằng màn hình giao hàng tự mở lại sau khi họ xoay điện thoại.",
    },

    content: [
        h2("Bối cảnh"),
        p("Hai lần thử, hai bug khác nhau. Thứ nhất, điều hướng dưới dạng trạng thái thông thường:"),
        code("kotlin", `
data class OrdersState(val navigateTo: String? = null)

LaunchedEffect(state.navigateTo) {
    state.navigateTo?.let { navController.navigate("delivery/$it") }   // runs again after rotation
}`, "OrdersScreen.kt"),
        p("Sau đó là thông báo qua một SharedFlow, thứ mà màn hình chỉ collect khi nó đang ở trạng thái started:"),
        code("kotlin", `
private val _messages = MutableSharedFlow<String>()       // no replay, no buffer

fun onCancelledByCustomer(id: String) = viewModelScope.launch {
    _messages.emit("Order $id was cancelled by the customer")   // dropped when nobody collects
}`, "CourierViewModel.kt"),
        bullets([
            "Trạng thái kích hoạt một hành động mà không bao giờ được xóa sẽ lặp lại mỗi khi một màn hình mới đọc nó.",
            "Một SharedFlow không có replay sẽ bỏ những gì được emit khi nó không có subscriber nào, và một collector theo lifecycle sẽ hủy đăng ký khi ở nền.",
            "Một field `lastMessage: String?` duy nhất chỉ giữ được thông báo mới nhất trong hai thông báo đến liên tiếp.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Trạng thái sống lâu hơn UI, event thì không được lặp lại.** ViewModel sống qua lần xoay máy, nên bất cứ thứ gì nằm trong trạng thái của nó đều được màn hình mới đọc lại. Thứ gì phải xảy ra đúng một lần cần một cách để báo 'đã xong'.",
            "**Thông báo đang chờ nằm trong trạng thái (khuyến nghị cho event quan trọng).** Giữ `messages: List<UserMessage>` với một id cho mỗi thông báo. Màn hình hiển thị thông báo đầu tiên; khi shipper đóng nó, màn hình gọi `messageShown(id)` và reducer xóa id đó. Không có gì bị mất khi ở nền (nó vẫn nằm trong danh sách) và không có gì lặp lại sau khi đã đóng.",
            "**Xóa theo id, không bao giờ theo vị trí.** Một lần ack có thể đến hai lần (chạm đúp, gửi lại sau khi màn hình được tạo lại). Xóa 'thông báo đầu tiên' hai lần sẽ xóa mất một thông báo shipper chưa từng thấy; xóa theo id thì idempotent.",
            "**Một thay đổi trạng thái cho một sự việc.** 'Đơn hàng bị hủy' xóa đơn khỏi danh sách và đưa thông báo của nó vào hàng đợi trong cùng một `copy`, nên màn hình không bao giờ hiện thông báo cạnh một đơn vẫn còn trong danh sách.",
            "**Channel cho các effect UI có thể bỏ được.** `Channel(Channel.BUFFERED)` + `receiveAsFlow()` giữ trong buffer khi không ai collect và phân phối mỗi phần tử cho một collector. Tốt cho một snackbar mà bạn chấp nhận mất trong những lần race hiếm hoi lúc hủy; không dành cho 'đơn hàng bị hủy'.",
            "**Không dùng cho event:** `StateFlow` (gộp giá trị và bỏ qua các giá trị bằng nhau) và `MutableSharedFlow()` không có replay (bỏ giá trị khi không có subscriber).",
        ]),

        h2("Áp dụng vào dự án"),
        code("kotlin", `
data class UserMessage(val id: Long, val text: String)

data class CourierState(
    val orders: List<String> = emptyList(),
    val messages: List<UserMessage> = emptyList(),
    val nextId: Long = 1,
)

fun withMessage(state: CourierState, text: String) =
    state.copy(messages = state.messages + UserMessage(state.nextId, text), nextId = state.nextId + 1)

fun orderCancelled(state: CourierState, orderId: String) =
    withMessage(state.copy(orders = state.orders - orderId), "Order $orderId was cancelled by the customer")

fun messageShown(state: CourierState, id: Long) =
    state.copy(messages = state.messages.filterNot { it.id == id })`, "CourierMessages.kt"),
        code("kotlin", `
@Composable
fun CourierScreen(viewModel: CourierViewModel, snackbar: SnackbarHostState) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    state.messages.firstOrNull()?.let { message ->
        LaunchedEffect(message.id) {
            snackbar.showSnackbar(message.text, withDismissAction = true)
            viewModel.onMessageShown(message.id)        // _state.update { messageShown(it, message.id) }
        }
    }
    OrdersList(state.orders)
}`, "CourierScreen.kt"),
        callout("info", "Điều hướng cũng làm như vậy",
            "Với điều hướng, giữ `navigateTo` trong trạng thái và để màn hình gọi `onNavigated()` ngay sau `navigate(...)`; reducer sẽ xóa nó. Khi đó lần xoay máy không còn gì để làm."),

        h2("Kiểm chứng"),
        code("kotlin", `
@Test fun repeatedAckKeepsTheNextMessage() {
    var s = orderAssigned(CourierState(), "O-2231")
    s = orderCancelled(s, "O-2231")
    val first = s.messages.first().id
    s = messageShown(messageShown(s, first), first)          // acknowledged twice
    assertEquals(listOf("Order O-2231 was cancelled by the customer"), s.messages.map { it.text })
}`, "CourierMessagesTest.kt"),
        p("Trên thiết bị: mở một ứng dụng khác, kích hoạt một thông báo push báo hủy đơn trong lúc ứng dụng shipper ở nền, quay lại, và thông báo phải xuất hiện; xoay máy trước khi đóng nó và nó phải xuất hiện lại; xoay máy sau khi đã đóng và nó không được xuất hiện."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Ack khi hiển thị thay vì khi đóng.** Gọi `messageShown` ngay khi snackbar bắt đầu sẽ làm mất thông báo nếu ứng dụng chuyển xuống nền trước khi shipper đọc nó. Hãy ack sau khi `showSnackbar` trả về.",
            "**Hàng đợi không giới hạn.** Một kết nối chập chờn có thể đưa cùng một thông báo 'You are offline' vào hàng đợi năm mươi lần. Với thông báo trạng thái, hãy khử trùng lặp theo text hoặc key trong `withMessage`.",
            "**`replay = 1` như một cách sửa.** Một SharedFlow có replay phân phối lại event cuối cùng cho mọi collector mới, và đó lại chính là bug xoay máy.",
        ]),

        challenge("chal_quiz_kma_131"),
        p("Giờ hãy sửa hàng đợi. Trình soạn thảo chứa các hàm thông báo với phần thân bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `// [ ]`; các phiên bản lỗi của tuần trước nằm lẫn trong các mảnh. Bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Chạy code mô phỏng màn hình chuyển xuống nền, xoay máy và shipper đóng thông báo, rồi in ra những gì có trên màn hình sau mỗi bước."),
        challenge("chal_coding_kma_132"),
    ],
});
