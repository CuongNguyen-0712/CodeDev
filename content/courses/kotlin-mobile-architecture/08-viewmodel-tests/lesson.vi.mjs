// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Kiểm thử view model với đồng hồ giả",
    description:
        "Các bài kiểm thử của banner tín hiệu shipper chờ theo thời gian thực: bốn phút mỗi lần chạy, và đỏ mỗi khi CI chậm. Học cách thời gian ảo hoạt động trong kotlinx-coroutines-test, cách làm cho timer của một view model kiểm thử được, và tự dựng scheduler đứng sau một đồng hồ giả.",

    scenario: {
        role: "Lập trình viên Android của ứng dụng shipper Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Bộ phận điều phối thấy một banner cho mỗi shipper: LIVE khi vị trí đang gửi về, STALE sau 2 phút không có vị trí nào, OFFLINE sau thêm 3 phút nữa. View model của nó dùng delay thật, nên các bài kiểm thử ngủ hàng phút mà vẫn thất bại trên một CI runner đang bận.",
    },

    content: [
        h2("Bối cảnh"),
        code("kotlin", `
@Test fun goesStaleAfterTwoMinutes() {
    val vm = CourierSignalViewModel()
    vm.onLocation()
    Thread.sleep(121_000)                          // wait for the real timer
    assertEquals("STALE", vm.banner.value)
}`, "CourierSignalViewModelTest.kt (before)"),
        code("text", `
CourierSignalViewModelTest > goesStaleAfterTwoMinutes PASSED (2m 1s)
CourierSignalViewModelTest > goesOfflineAfterFiveMinutes FAILED (5m 0s)
    expected:<OFFLINE> but was:<STALE>       (the CI runner was 300 ms late)
BUILD FAILED in 7m 12s`, "CI log"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Thời gian ảo.** Trong bài kiểm thử, `delay(120_000)` không nên chờ hai phút; nó nên đăng ký \"chạy việc này tại t + 120000\" trên một scheduler mà bài kiểm thử đẩy tới. kotlinx-coroutines-test làm đúng như vậy: `runTest` dùng một `TestCoroutineScheduler` có đồng hồ chỉ chạy khi bài kiểm thử (hoặc lúc kết thúc bài kiểm thử) bảo nó chạy.",
            "**Đẩy đồng hồ tới.** `advanceTimeBy(ms)` chạy mọi task đến hạn trước thời điểm mới, theo thứ tự thời gian, mỗi task tại thời điểm của riêng nó; `runCurrent()` chạy những gì đến hạn ngay bây giờ; `advanceUntilIdle()` chạy mọi thứ còn lại. Các task do một task khác lên lịch cũng chạy nếu chúng rơi vào khoảng đó.",
            "**Cùng một dispatcher ở mọi nơi.** View model phải chạy trên scheduler của bài kiểm thử: inject dispatcher, hoặc gọi `Dispatchers.setMain(StandardTestDispatcher(testScheduler))` cho code chạy trên `viewModelScope`. `Thread.sleep` thật hay một dispatcher nền sẽ thoát khỏi thời gian ảo.",
            "**Thứ tự là một phần của contract.** Hai task đến hạn cùng một thời điểm chạy theo thứ tự chúng được lên lịch, và một `Job` đã bị hủy không bao giờ chạy. Một view model hủy timer STALE khi có vị trí mới phụ thuộc vào cả hai điều này.",
            "**Flow.** Collect các giá trị `StateFlow` vào một danh sách hoặc dùng một helper như Turbine để assert chuỗi trạng thái, không chỉ trạng thái cuối cùng.",
        ]),

        h2("Áp dụng vào dự án"),
        code("kotlin", `
class CourierSignalViewModel(private val io: CoroutineDispatcher = Dispatchers.Default) : ViewModel() {
    private val _banner = MutableStateFlow("WAITING")
    val banner: StateFlow<String> = _banner
    private var timer: Job? = null

    fun onLocation() {
        _banner.value = "LIVE"
        timer?.cancel()
        timer = viewModelScope.launch(io) {
            delay(120_000); _banner.value = "STALE"
            delay(180_000); _banner.value = "OFFLINE"
        }
    }
}

class CourierSignalViewModelTest {
    @Test fun staleThenOffline() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        val vm = CourierSignalViewModel(io = StandardTestDispatcher(testScheduler))
        vm.onLocation()
        advanceTimeBy(120_001); assertEquals("STALE", vm.banner.value)
        advanceTimeBy(180_000); assertEquals("OFFLINE", vm.banner.value)
        Dispatchers.resetMain()
    }
}`, "CourierSignalViewModel.kt, CourierSignalViewModelTest.kt"),
        callout("info", "Vì sao thử thách tự dựng scheduler",
            "Runner có kotlinx.coroutines nhưng không có kotlinx-coroutines-test, nên thử thách giấu các timer sau một interface `Scheduler` nhỏ và bạn viết bản fake. Đó là cùng một ý tưởng, chỉ được làm tường minh: một hàng đợi sắp theo thời gian và thứ tự gọi, cùng một đồng hồ nhảy tới từng task. Có một điểm khác biệt có chủ ý: bản fake này cũng chạy các task đến hạn đúng tại thời điểm mới, như thể `advanceTimeBy` và `runCurrent` là một lệnh gọi."),

        h2("Kiểm chứng"),
        code("bash", `
./gradlew :feature:dispatch:testDebugUnitTest --tests '*CourierSignalViewModelTest*'
# CourierSignalViewModelTest > staleThenOffline PASSED (14 ms)
# CourierSignalViewModelTest > newLocationCancelsStale PASSED (3 ms)
# BUILD SUCCESSFUL in 5s                  (was 7m 12s with Thread.sleep)`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Công việc thoát khỏi test dispatcher.** Một `Dispatchers.IO` được hard-code bên trong view model chạy trên các thread thật, nên `advanceTimeBy` không có tác dụng gì với nó và bài kiểm thử bị treo hoặc chập chờn. Hãy inject dispatcher.",
            "**Assert đúng tại ranh giới.** Với `advanceTimeBy(120_000)`, một task đến hạn tại 120000 vẫn chưa chạy trong kotlinx-coroutines-test (chỉ các task trước hẳn thời điểm mới thì mới chạy); hãy đẩy thêm một mili giây hoặc gọi `runCurrent()`. Đọc tài liệu cho phiên bản của bạn để biết quy tắc chính xác.",
            "**Quên `resetMain`.** Một test dispatcher `Main` bị rò rỉ sẽ làm hỏng class kiểm thử tiếp theo. Dùng một JUnit rule hoặc `@After` để đặt lại nó.",
        ]),

        p("Giờ hãy dựng bản fake. Trình soạn thảo bắt đầu từ `FakeScheduler.kt` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code điều khiển view model banner thật và vài task có nhãn trên scheduler của bạn, rồi in ra điều gì đã xảy ra tại mili giây ảo nào."),
        challenge("chal_coding_kma_182"),
    ],
});
