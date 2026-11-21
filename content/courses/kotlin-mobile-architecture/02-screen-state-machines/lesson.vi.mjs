// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Máy trạng thái màn hình: đang tải, lỗi và trống",
    description:
        "Màn hình Order history dùng một danh sách rỗng để biểu thị 'đang tải', hiện nút Retry trên một danh sách đầy đủ và để một câu trả lời đến muộn ghi đè dữ liệu mới. Học cách mô hình hóa một màn hình thành máy trạng thái sealed - các trạng thái tường minh, các chuyển trạng thái được phép, và số thứ tự request để loại bỏ câu trả lời cũ - rồi viết hàm chuyển trạng thái của màn hình.",

    scenario: {
        role: "Lập trình viên Android của ứng dụng shipper Rice Rocket",
        problem:
            "Shipper xem lịch sử đơn hàng để đối chiếu tiền được trả. Trên mạng 3G chậm, lúc đầu màn hình hiện hình minh họa 'No deliveries yet', rồi mới tới danh sách; một lần pull-to-refresh thất bại thay danh sách bằng một màn hình lỗi chiếm toàn màn hình; và hai lần danh sách nhảy ngược về dữ liệu cũ hơn vài giây sau khi refresh.",
    },

    content: [
        h2("Bối cảnh"),
        p("Màn hình suy ra thứ cần hiển thị từ vài giá trị rời rạc:"),
        code("kotlin", `
data class HistoryState(
    val items: List<String> = emptyList(),
    val loading: Boolean = false,
    val error: String? = null,
)

@Composable
fun HistoryContent(state: HistoryState) {
    when {
        state.error != null -> ErrorScreen(state.error, onRetry = ...)
        state.items.isEmpty() -> EmptyIllustration()      // also shown while the first load runs
        else -> OrderList(state.items)
    }
}`, "OrderHistoryScreen.kt"),
        bullets([
            "Khi lần tải đầu chậm, `items` rỗng và `loading` là true, nhưng `when` kiểm tra rỗng trước: shipper thấy 'No deliveries yet' và gửi ticket về tiền được trả.",
            "Một lần refresh thất bại set `error`, và nhánh lỗi thắng: danh sách mà shipper đang đọc biến mất.",
            "Request A (chậm) và request B (pull-to-refresh) chồng lên nhau; câu trả lời của A tới sau cùng và thay thế danh sách mới hơn của B.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một màn hình ở đúng một trạng thái.** Đặt tên chúng bằng một `sealed interface`: `Loading`, `Content(items, refreshing, notice)`, `Empty`, `Error(message)`. Một `when` trên nó có một nhánh cho mỗi trạng thái, nên 'trống trong lúc đang tải' không thể biểu diễn được.",
            "**Chuyển trạng thái là một hàm.** `next(state, event)` quyết định trạng thái mới cho từng event ở từng trạng thái. Viết nó thành một bảng (trạng thái x event) cho thấy tổ hợp nào có nghĩa và tổ hợp nào phải bỏ qua, ví dụ Retry khi đang hiện một danh sách.",
            "**Giữ nội dung khi refresh.** Refresh là một cờ trên `Content`; một lần refresh thất bại trở thành một `notice` trên `Content`, không phải một màn hình `Error`. Chỉ lần tải đầu thất bại mới hiện lỗi toàn màn hình.",
            "**Đánh số mọi request.** ViewModel tăng một bộ đếm cho mỗi request và câu trả lời mang số đó trở về. Một câu trả lời có số không phải số mới nhất bị loại bỏ trước mọi thứ khác, ở mọi trạng thái. `collectLatest` hoặc hủy job trước đó cũng giúp ích, nhưng một câu trả lời vẫn có thể chạy đua với lần hủy, nên phép kiểm tra số vẫn phải giữ.",
            "**Trống là một trạng thái thật.** Một câu trả lời rỗng đi tới `Empty`, với hình minh họa riêng và một hành động refresh; nó không phải `Content` không có item nào.",
        ]),

        h2("Áp dụng vào dự án"),
        code("kotlin", `
sealed interface Screen {
    val gen: Int
    data class Loading(override val gen: Int) : Screen
    data class Content(val items: List<String>, val refreshing: Boolean, val notice: String?, override val gen: Int) : Screen
    data class Empty(override val gen: Int) : Screen
    data class Error(val message: String, override val gen: Int) : Screen
}

class OrderHistoryViewModel(private val api: HistoryApi) : ViewModel() {
    private val _state = MutableStateFlow<Screen>(Screen.Loading(0))
    val state = _state.asStateFlow()
    private var gen = 0

    fun onEvent(event: Event) = _state.update { next(it, event) }

    fun start() = request(Event::Start)
    fun refresh() = request(Event::Refresh)
    fun retry() = request(Event::Retry)

    private fun request(event: (Int) -> Event) {
        val number = ++gen
        onEvent(event(number))
        viewModelScope.launch {
            val answer = runCatching { api.history() }
            onEvent(answer.fold({ Event.Success(number, it) }, { Event.Failure(number, it.message ?: "error") }))
        }
    }
}`, "OrderHistoryViewModel.kt"),
        code("kotlin", `
@Composable
fun HistoryContent(screen: Screen, onRefresh: () -> Unit, onRetry: () -> Unit) {
    when (screen) {
        is Screen.Loading -> FullScreenSpinner()
        is Screen.Empty -> EmptyIllustration(onRefresh)
        is Screen.Error -> ErrorScreen(screen.message, onRetry)
        is Screen.Content -> PullToRefreshBox(isRefreshing = screen.refreshing, onRefresh = onRefresh) {
            OrderList(screen.items, notice = screen.notice)
        }
    }
}`, "OrderHistoryScreen.kt"),
        callout("info", "Bảng chuyển trạng thái nằm ở đâu",
            "Giữ `next` tách khỏi Android và coroutine, giống reducer trong bài 1. ViewModel sở hữu bộ đếm và lệnh gọi mạng; hàm sở hữu các quy tắc, và bài kiểm thử unit của nó đọc giống như bảng ở trên."),

        h2("Kiểm chứng"),
        code("kotlin", `
@Test fun lateAnswerToAnOlderRequestIsDropped() {
    var s: Screen = Screen.Loading(0)
    s = next(s, Event.Start(1))
    s = next(s, Event.Success(1, listOf("O-1041")))
    s = next(s, Event.Refresh(2))
    s = next(s, Event.Success(1, listOf("O-1041")))          // the slow first request, again
    assertEquals(Screen.Content(listOf("O-1041"), refreshing = true, notice = null, gen = 2), s)
}`, "OrderHistoryScreenTest.kt"),
        p("Trên emulator, một mạng chậm (Extended controls, Cellular, network type đặt thành một profile chậm như GSM) tái hiện được sự chồng lấn: refresh hai lần thật nhanh và danh sách không bao giờ được nhảy ngược lại."),

        h2("Lỗi thường gặp"),
        bullets([
            "**`else -> state` ở khắp nơi.** Một nhánh bắt tất cả cũng nuốt luôn những event bạn quên xử lý. Giữ các nhánh tường minh cho những event mà một trạng thái chấp nhận, và chỉ một `else` cho 'bỏ qua mọi thứ còn lại'.",
            "**So sánh với nhầm số.** Chốt chặn so số của câu trả lời với số mới nhất của trạng thái, không phải với 'request đang tải'. Chỉ kiểm tra khi đang `Loading` sẽ để một câu trả lời đến muộn ghi đè một danh sách đang refresh.",
            "**Process death.** Sau khi hệ thống kill ứng dụng, trạng thái khởi động lại thành `Loading`; hãy lưu những gì phải tồn tại qua đó bằng `SavedStateHandle`, không phải các cờ chuyển trạng thái.",
        ]),

        p("Hãy viết hàm chuyển trạng thái. Trình soạn thảo bắt đầu từ file Order history với các khối của `next` bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`; cho tới khi mọi nhánh đã có mặt, compiler báo một `when` không đầy đủ. Bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại các bug của màn hình cũ. Chạy code đưa vào một danh sách event và in ra trạng thái sau mỗi event."),
        challenge("chal_coding_kma_122"),
    ],
});
