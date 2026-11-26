// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Dependency inversion cho tính năng dễ kiểm thử",
    description:
        "Thẻ thu nhập Today của ứng dụng shipper tính các đơn giao lúc khuya sang ngày mai trên những điện thoại đặt múi giờ UTC, và các bài kiểm thử của nó đạt hay thất bại tùy theo giờ CI chạy chúng. Học cách trao cho một tính năng nguồn dữ liệu và đồng hồ của nó qua constructor, cung cấp các bản thật bằng Hilt, và kiểm thử logic bằng fake và một đồng hồ cố định.",

    scenario: {
        role: "Lập trình viên Android của ứng dụng shipper Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Shipper được trả tiền theo ngày kinh doanh ở TP. Hồ Chí Minh. Thẻ Today tự tạo api client của riêng nó và đọc đồng hồ cùng múi giờ của điện thoại, nên nó sai trên một số điện thoại, không kiểm thử được nếu không có mạng, và chập chờn quanh nửa đêm.",
    },

    content: [
        h2("Bối cảnh"),
        code("kotlin", `
class EarningsViewModel : ViewModel() {
    private val api = RetrofitClient.create<EarningsApi>()          // real network in every test
    fun today(): Today {
        val start = Instant.now().truncatedTo(ChronoUnit.DAYS)      // UTC midnight = 07:00 in HCMC
        val all = runBlocking { api.deliveriesSince(start) }
        val done = all.filter { it.status == "DELIVERED" && !it.deliveredAt.isAfter(start.plus(1, ChronoUnit.DAYS)) }
        return Today(LocalDate.now(ZoneId.systemDefault()), done.size, done.sumOf { it.fee + it.tip })
    }
}`, "EarningsViewModel.kt (before)"),
        bullets([
            "Các đơn giao trong khoảng 00:00 tới 07:00 giờ địa phương bị tính vào ngày hôm trước, và ngày trên thẻ đi theo múi giờ của điện thoại.",
            "`EarningsViewModelTest` gọi api staging và đạt hay thất bại tùy theo giờ job CI chạy.",
            "Một đơn giao được ghi thời điểm đúng nửa đêm bị tính vào hai ngày (`!isAfter(end)` bao gồm cả thời điểm kết thúc).",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Phụ thuộc vào thứ bạn sở hữu.** Bộ tính toán cần \"các đơn giao kể từ một thời điểm\" và \"thời gian hiện tại\". Hãy biểu diễn chúng bằng một interface do bạn định nghĩa (`DeliverySource`) và `java.time.Clock`, không phải bằng Retrofit và đồng hồ hệ thống.",
            "**Truyền dependency vào qua constructor.** Không có `create()` hay `now()` bên trong: bên gọi quyết định. Trong ứng dụng, Hilt cung cấp các bản thật; trong bài kiểm thử, bạn gọi constructor với fake, không cần framework nào.",
            "**Thời gian là một dependency.** `Clock.fixed(instant, zone)` đóng băng thời gian cho một bài kiểm thử; `LocalDate.now(clock)` và `Instant.now(clock)` đọc từ nó. Ứng dụng truyền vào `Clock.systemUTC()`.",
            "**Múi giờ kinh doanh là một quy tắc, không phải một cài đặt thiết bị.** Rice Rocket trả tiền theo ngày ở `Asia/Ho_Chi_Minh`: `clock.withZone(BUSINESS_ZONE)` cho ngày hôm nay, `day.atStartOfDay(BUSINESS_ZONE)` cho thời điểm bắt đầu của nó, bất kể điện thoại dùng múi giờ nào.",
            "**Khoảng nửa mở.** Một ngày là `[start, nextStart)`: bao gồm thời điểm bắt đầu, loại trừ nửa đêm kế tiếp, nên không thời điểm nào thuộc về hai ngày.",
        ]),

        h2("Áp dụng vào dự án"),
        code("kotlin", `
interface DeliverySource { suspend fun deliveriesSince(since: Instant): List<Delivery> }

class EarningsCalculator @Inject constructor(private val source: DeliverySource, private val clock: Clock) {
    suspend fun today(): Today {
        val day = LocalDate.now(clock.withZone(BUSINESS_ZONE))
        val start = day.atStartOfDay(BUSINESS_ZONE).toInstant()
        val end = day.plusDays(1).atStartOfDay(BUSINESS_ZONE).toInstant()
        val done = source.deliveriesSince(start)
            .filter { it.status == "DELIVERED" && !it.deliveredAt.isBefore(start) && it.deliveredAt.isBefore(end) }
        return Today(day, start, done.size, done.sumOf { it.fee + it.tip })
    }
}

@Module @InstallIn(SingletonComponent::class)
abstract class EarningsModule {
    @Binds abstract fun source(api: ApiDeliverySource): DeliverySource
    companion object { @Provides fun clock(): Clock = Clock.systemUTC() }
}`, "EarningsCalculator.kt"),
        code("kotlin", `
class EarningsCalculatorTest {
    private val fake = object : DeliverySource {
        var all = listOf<Delivery>()
        override suspend fun deliveriesSince(since: Instant) = all
    }

    @Test fun lateNightCountsForToday() = runTest {
        fake.all = listOf(delivery("2026-03-14T16:30:00Z", fee = 40_000, tip = 10_000))
        val calc = EarningsCalculator(fake, Clock.fixed(Instant.parse("2026-03-14T16:40:00Z"), ZoneOffset.UTC))
        assertEquals(50_000, calc.today().earned)              // 23:40 in HCMC, same business day
    }
}`, "EarningsCalculatorTest.kt"),
        callout("info", "Ở đây dùng fake thay vì mock",
            "Một nguồn fake chỉ mười dòng và hoạt động như một api tí hon; một mock kiểm tra các lệnh gọi sẽ vỡ khi bạn thay đổi cách bộ tính toán hỏi dữ liệu. Giữ mock để kiểm tra rằng một thứ đã được gọi, dùng fake để cung cấp dữ liệu."),

        h2("Kiểm chứng"),
        code("bash", `
./gradlew :feature:earnings:testDebugUnitTest
# EarningsCalculatorTest > lateNightCountsForToday PASSED
# EarningsCalculatorTest > midnightBelongsToTomorrow PASSED
# BUILD SUCCESSFUL in 6s          (was 2m 40s against the staging api)
TZ=UTC ./gradlew :feature:earnings:testDebugUnitTest      # same result in any machine zone`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một `now()` bị ẩn.** Chỉ một `Instant.now()` hay `LocalDate.now()` không có đồng hồ cũng khiến bài kiểm thử lại phụ thuộc vào giờ. Hãy tìm trong module các lệnh gọi `now()` không có đối số.",
            "**Dùng múi giờ thiết bị cho quy tắc kinh doanh.** `ZoneId.systemDefault()` đúng khi hiển thị thời gian cho người dùng, sai khi quyết định một đơn giao thuộc ngày trả tiền nào. Chạy các bài kiểm thử với `TZ=UTC` và `TZ=Asia/Ho_Chi_Minh`; kết quả phải khớp nhau.",
            "**Fake quá nhiều.** Fake chính bộ tính toán trong một bài kiểm thử view model sẽ che mất logic bạn muốn kiểm tra. Hãy fake phần biên (mạng, đồng hồ, lưu trữ) và chạy logic thật.",
        ]),

        p("Giờ hãy sửa thẻ. Trình soạn thảo bắt đầu từ `EarningsCalculator.kt` với logic ngày tháng bị cắt ra, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh là code của tháng trước. Chạy code đưa vào một đồng hồ cố định theo UTC và một nguồn fake với các đơn giao quanh nửa đêm, rồi in ra ngày, thời điểm bắt đầu của nó, số đơn giao và tổng tiền."),
        challenge("chal_coding_kma_172"),
    ],
});
