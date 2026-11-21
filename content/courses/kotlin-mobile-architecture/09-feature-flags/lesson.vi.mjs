// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Feature flag và rollout an toàn",
    description:
        "Rice Rocket đưa màn hình giao gộp đơn lên với trạng thái bật sẵn trong code; nó crash trên một số điện thoại và việc dừng rollout trên Play không ngăn được nó. Học sự khác nhau giữa một release theo giai đoạn và một flag, cách một kill switch, các phép kiểm tra tương thích và việc chia bucket ổn định quyết định ai nhận được một tính năng, và vì sao giá trị mặc định phải an toàn.",

    scenario: {
        role: "Lập trình viên Android của ứng dụng shipper Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Giao gộp đơn cho phép một shipper mang hai đơn hàng cùng lúc. Phiên bản 2.5.0 bật nó cho tất cả những ai cài đặt; trên các điện thoại cũ màn hình bị crash, và bản sửa cần một release mới cùng nhiều ngày chờ người dùng cập nhật.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
14:00  Play Console  2.5.0 production, staged rollout 20%
14:05  Crashlytics   BatchDeliveryScreen NullPointerException (Android 10, app 2.5.0)
14:10  rollout halted
16:00  1,240 couriers affected and rising: phones that already updated keep 2.5.0
Day 3  2.5.1 reaches 80% of couriers`, "incident timeline"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Release và flag là hai công tắc khác nhau.** Một staged rollout trên Play giới hạn ai có thể tải một phiên bản; một khi đã cài, code ở lại trên điện thoại. Một flag từ xa quyết định lúc chạy xem code đã cài có được chạy không, nên nó có thể tắt một tính năng trong vài phút.",
            "**Remote config với giá trị mặc định an toàn.** Firebase Remote Config (hay bất kỳ dịch vụ flag nào) fetch các giá trị và cache chúng; `setDefaultsAsync` cung cấp các giá trị được dùng trước lần fetch thành công đầu tiên và mỗi khi fetch thất bại. Tính năng rủi ro mặc định là tắt.",
            "**Một thứ tự kiểm tra.** Kill switch trước (tắt cho tất cả, kể cả QA); rồi tới tương thích (phiên bản ứng dụng tối thiểu được so sánh từng số một, Android SDK tối thiểu) để một tính năng không bao giờ chạy ở nơi nó không chạy được; rồi một allowlist cho shipper QA; rồi tới rollout theo phần trăm.",
            "**Bucket ổn định.** `hash(flagKey + \":\" + courierId) mod 100` đặt mỗi shipper vào một bucket cố định cho mỗi flag: cùng một câu trả lời ở mọi lần khởi chạy, thêm nhiều shipper khi phần trăm tăng lên, và các flag khác nhau chọn những shipper khác nhau. Một lần bốc ngẫu nhiên ở mỗi lần khởi chạy sẽ khiến shipper bị đổi qua lại giữa các màn hình.",
            "**Flag là nợ.** Mỗi flag nhân đôi số đường code cần kiểm thử. Hãy gỡ nó, cùng đường code cũ, một khi rollout đã ở 100% và ổn định.",
        ]),

        h2("Áp dụng vào dự án"),
        code("kotlin", `
class FlagRepository @Inject constructor(private val rc: FirebaseRemoteConfig) {
    init {
        rc.setDefaultsAsync(mapOf("batch_enabled" to false, "batch_percent" to 0L, "batch_min_version" to "2.5.1", "batch_min_sdk" to 30L))
    }
    suspend fun refresh() = runCatching { rc.fetchAndActivate().await() }     // failure keeps cached or default values

    fun batchDelivery(): Flag = Flag(
        key = "batch-delivery",
        enabled = rc.getBoolean("batch_enabled"),
        percent = rc.getLong("batch_percent").toInt(),
        minVersion = rc.getString("batch_min_version"),
        minSdk = rc.getLong("batch_min_sdk").toInt(),
        allow = rc.getString("batch_allowlist").split(",").filter { it.isNotBlank() }.toSet(),
    )
}

// in the order screen's view model, read once per screen, not in a list item
val showBatch = evaluate(flags.batchDelivery(), Courier(session.courierId, BuildConfig.VERSION_NAME, Build.VERSION.SDK_INT)).on`, "FlagRepository.kt"),
        callout("info", "Staged rollout vẫn quan trọng",
            "Hãy dùng cả hai: một release theo giai đoạn giới hạn số điện thoại nhận code mới ngay từ đầu, và flag bên trong nó cho phép bạn tắt tính năng mà không phải chờ release tiếp theo."),

        h2("Kiểm chứng"),
        code("bash", `
./gradlew :core:flags:testDebugUnitTest
# FlagEvaluationTest > killSwitchBeatsAllowlist PASSED
# FlagEvaluationTest > bucketIsStablePerCourierAndFlag PASSED
# FlagEvaluationTest > versionCompareIsNumeric PASSED
adb shell am start -n vn.ricerocket.courier/.MainActivity --ez debug_flags true   # debug menu shows each flag and its reason`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**So sánh phiên bản như text.** `\"2.10.0\" < \"2.9.0\"` khi là chuỗi, nên các ứng dụng mới hơn bị coi là quá cũ. Hãy tách theo dấu chấm và so sánh các số; kiểm thử 2.9 với 2.10.",
            "**Một allowlist thắng cả kill switch.** Điện thoại QA vẫn giữ tính năng gây crash sau khi nó đã bị tắt, và bất kỳ ai được thêm vào danh sách trong lúc vội cũng vậy. Luôn đặt kill switch trước.",
            "**Đọc flag ở khắp nơi.** Một flag được đọc trong một list item hay một vòng lặp nóng có thể đổi giữa phiên sau một lần fetch. Hãy đọc nó một lần cho mỗi màn hình (hoặc mỗi phiên) rồi truyền quyết định xuống.",
        ]),

        challenge("chal_quiz_kma_191"),
        p("Giờ hãy viết phần đánh giá flag. Trình soạn thảo bắt đầu từ `Flags.kt` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code đánh giá các flag cho một nhóm shipper và in ra từng quyết định kèm lý do."),
        challenge("chal_coding_kma_192"),
    ],
});
