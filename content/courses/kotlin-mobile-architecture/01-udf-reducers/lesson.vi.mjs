// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Luồng dữ liệu một chiều và reducer",
    description:
        "Màn hình Deliveries của ứng dụng shipper giữ sáu field LiveData độc lập được ghi từ chín chỗ, và một lần refresh thất bại để spinner quay mãi cùng một lỗi cũ nằm đè lên dữ liệu mới. Học luồng dữ liệu một chiều trên Android - một trạng thái UI bất biến, action, một reducer thuần và StateFlow.update - rồi viết reducer cho màn hình đó.",

    scenario: {
        role: "Lập trình viên Android của ứng dụng shipper Rice Rocket",
        problem:
            "Shipper ở TP. Hồ Chí Minh xem các đơn được giao cho mình trên một màn hình, lọc chúng và đánh dấu đã lấy hàng. Bộ phận hỗ trợ liên tục nhận ảnh chụp những màn hình không thể có: một spinner quay mãi trên một danh sách đầy đủ, và một banner 'timeout' màu đỏ nằm trên những đơn hàng vừa tải xong bình thường.",
    },

    content: [
        h2("Bối cảnh"),
        p("ViewModel của Deliveries lớn dần thêm một field cho mỗi tính năng. Mỗi callback set những field mà nó nhớ tới:"),
        code("kotlin", `
class DeliveriesViewModel(private val api: DeliveriesApi) : ViewModel() {
    val isLoading = MutableLiveData(false)
    val isRefreshing = MutableLiveData(false)
    val error = MutableLiveData<String?>(null)
    val orders = MutableLiveData<List<Order>>(emptyList())
    val filter = MutableLiveData("all")

    fun refresh() = viewModelScope.launch {
        isRefreshing.value = true
        try {
            orders.value = api.assigned()
            isRefreshing.value = false
        } catch (e: IOException) {
            error.value = "timeout"            // isRefreshing is never reset
        }
    }
}`, "DeliveriesViewModel.kt"),
        bullets([
            "Bug RR-412: sau một lần pull-to-refresh thất bại, spinner quay mãi.",
            "Lần tải thành công tiếp theo hiện các đơn hàng mới bên dưới banner `timeout` cũ, vì không có gì xóa `error`.",
            "Một filter chip được chạm trong lúc refresh đôi khi bị hoàn tác khi các đơn hàng về tới.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Luồng dữ liệu một chiều.** Trạng thái chảy xuống UI; event chảy ngược lên ViewModel. Màn hình không bao giờ tự đổi trạng thái: nó gọi `viewModel.onAction(...)` và vẽ bất kỳ trạng thái nào được trả về.",
            "**Một trạng thái UI bất biến.** Một `data class DeliveriesState` duy nhất chứa mọi thứ màn hình vẽ. Thay đổi nó nghĩa là `copy(...)` sang một giá trị mới, nên không bao giờ có một object cập nhật dở dang lộ ra.",
            "**Action và reducer.** Một `sealed interface Action` đặt tên cho mọi thứ có thể xảy ra (load, loaded, failed, refresh, filter, pickup). `reduce(state, action)` là một hàm thuần trả về trạng thái tiếp theo; `when` trên một kiểu sealed phải bao phủ mọi action, và compiler cho biết action nào còn thiếu.",
            "**StateFlow và `update`.** ViewModel giữ một `MutableStateFlow` private và cung cấp ra ngoài `asStateFlow()`. `_state.update { reduce(it, action) }` áp dụng hàm một cách nguyên tử (nó thử lại khi có thay đổi đồng thời), nên hai coroutine không thể ghi đè cập nhật của nhau.",
            "**Collect theo lifecycle.** Compose đọc nó bằng `collectAsStateWithLifecycle()`, hàm này ngừng collect khi ứng dụng ở nền.",
            "**StateFlow không phải là gì.** Nó chỉ giữ giá trị mới nhất và bỏ qua các giá trị bằng nhau. Điều đó phù hợp với thứ màn hình hiển thị; nó không phù hợp với những việc phải xảy ra đúng một lần (bài 3).",
        ]),

        h2("Áp dụng vào dự án"),
        p("Trạng thái, các action và reducer nằm trong một file Kotlin thuần không import gì của Android, nên chúng chạy được trong một bài kiểm thử unit trên JVM:"),
        code("kotlin", `
data class DeliveriesState(
    val orders: List<Order> = emptyList(),
    val filter: String = "all",
    val loading: Boolean = false,
    val refreshing: Boolean = false,
    val error: String? = null,
)

sealed interface Action {
    data object Load : Action
    data object Refresh : Action
    data class Loaded(val orders: List<Order>) : Action
    data class LoadFailed(val message: String) : Action
    data class FilterChanged(val filter: String) : Action
    data class PickedUp(val orderId: String) : Action
}

fun reduce(state: DeliveriesState, action: Action): DeliveriesState = when (action) {
    is Action.Load -> state.copy(loading = true, error = null)
    is Action.Refresh -> state.copy(refreshing = true, error = null)
    is Action.Loaded -> state.copy(orders = action.orders, loading = false, refreshing = false, error = null)
    is Action.LoadFailed -> state.copy(loading = false, refreshing = false, error = action.message)
    is Action.FilterChanged -> state.copy(filter = action.filter)
    is Action.PickedUp -> state.copy(orders = state.orders.map {
        if (it.id == action.orderId) it.copy(status = "picked") else it
    })
}`, "DeliveriesReducer.kt"),
        p("ViewModel chỉ dispatch action và chạy side effect (lệnh gọi mạng), những side effect này sinh ra thêm action:"),
        code("kotlin", `
class DeliveriesViewModel(private val api: DeliveriesApi) : ViewModel() {
    private val _state = MutableStateFlow(DeliveriesState())
    val state: StateFlow<DeliveriesState> = _state.asStateFlow()

    fun onAction(action: Action) {
        _state.update { reduce(it, action) }
        if (action is Action.Load || action is Action.Refresh) fetch()
    }

    private fun fetch() = viewModelScope.launch {
        val result = runCatching { api.assigned() }
        onAction(result.fold({ Action.Loaded(it) }, { Action.LoadFailed(it.message ?: "error") }))
    }
}

@Composable
fun DeliveriesScreen(viewModel: DeliveriesViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    DeliveriesContent(state, onAction = viewModel::onAction)
}`, "DeliveriesViewModel.kt"),
        callout("info", "MVI, Redux, Orbit...",
            "Các thư viện và pattern mang những cái tên này đều bọc cùng một ý tưởng: một trạng thái, các action, một reducer. Hãy bắt đầu với phiên bản thuần; dùng một thư viện khi bạn cần các phần bổ sung của nó (middleware, time travel, trạng thái được lưu)."),

        h2("Kiểm chứng"),
        code("kotlin", `
class DeliveriesReducerTest {
    @Test fun failedRefreshStopsTheSpinnerAndKeepsTheList() {
        val loaded = reduce(DeliveriesState(), Action.Loaded(listOf(Order("O1", "new"))))
        val failed = reduce(reduce(loaded, Action.Refresh), Action.LoadFailed("timeout"))
        assertEquals(false, failed.refreshing)
        assertEquals("timeout", failed.error)
        assertEquals(loaded.orders, failed.orders)
    }
}`, "DeliveriesReducerTest.kt"),
        code("bash", `
./gradlew :feature:deliveries:testDebugUnitTest --tests '*DeliveriesReducerTest*'
# BUILD SUCCESSFUL in 6s
# 1 test completed`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`else ->` trong reducer.** Nó tắt phép kiểm tra tính đầy đủ, nên một action mới vẫn compile được mà không làm gì cả. Phát hiện nó bằng cách tìm `else ->` trong các reducer; thay vào đó hãy liệt kê mọi action.",
            "**Side effect bên trong `reduce`.** Ghi log, lệnh gọi mạng hay `Random` trong reducer khiến nó không kiểm thử được và có thể chạy hai lần khi `update` thử lại. Giữ các effect trong ViewModel và đưa kết quả của chúng trở lại dưới dạng action.",
            "**Giá trị suy ra được lưu trong trạng thái.** Lưu danh sách đã lọc cạnh `orders` và `filter` khiến chúng có thể lệch nhau. Hãy tính nó (`visibleOrders(state)`) hoặc chỉ lưu các đầu vào.",
        ]),

        challenge("chal_quiz_kma_111"),
        p("Giờ hãy viết reducer. Trình soạn thảo bắt đầu từ file Deliveries với mọi nhánh của `reduce` bị thiếu, mỗi nhánh được đánh dấu bằng một dòng `// [ ]`; cho tới khi mọi nhánh đã có mặt, compiler báo rằng `when` không đầy đủ. Bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại các bug của ViewModel cũ. Chạy code đưa một danh sách action vào reducer và in ra những gì màn hình sẽ hiển thị sau mỗi action."),
        challenge("chal_coding_kma_112"),
    ],
});
