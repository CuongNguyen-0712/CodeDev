// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Feature flag và rollout theo giai đoạn",
    description:
        "Ứng dụng shipper 2.4 đưa lên một màn hình lấy hàng gộp bị crash trên một số điện thoại Android, và việc rollback qua store mất hai ngày. Học cách làm cho một release mobile an toàn: staged rollout trên store, bản cập nhật over-the-air và runtime version của chúng, và feature flag từ xa được đánh giá ngay trên điện thoại, khi offline, với bucket phần trăm ổn định và một kill switch.",

    scenario: {
        role: "Lập trình viên mobile của ứng dụng shipper Rice Rocket (React Native, Expo)",
        problem:
            "Một release mobile không thể rollback như một lần deploy web: người dùng giữ phiên bản họ đã cài, và một lượt duyệt của store có thể mất nhiều ngày. Khi màn hình lấy hàng gộp mới của bản 2.4 crash với một số shipper giữa ca, cần gạt duy nhất mà nhóm có là chờ một bản build đã sửa được duyệt.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
Crash reports, courier app 2.4.0 (first 6 hours)
  BatchPickupScreen  java.lang.IllegalStateException   Android 10   312 events, 141 couriers
Google Play: 2.4.0 at 100% (no staged rollout)
Fix: 2.4.1 submitted 14:10, approved next day 16:40
OTA attempt in between: crashed on 2.3 phones ("Native module BarcodeScanner cannot be found")`, "evidence"),
        bullets([
            "Màn hình mới không nằm sau một flag, nên không thể tắt nó nếu không có một binary mới.",
            "Release đi tới mọi shipper cùng lúc thay vì tới một phần nhỏ trước.",
            "Một bản cập nhật over-the-air đã đưa lên code JavaScript cần một native module mà các binary cũ hơn không có.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Ba cần gạt, ba tốc độ.** Một release trên store (code native mới, nhiều ngày kèm khâu duyệt, chia giai đoạn theo phần trăm), một bản cập nhật OTA (JavaScript và asset mới qua EAS Update, vài phút, chỉ cho các binary có cùng runtime version), và một flag từ xa (bật hoặc tắt một tính năng, ở lần tiếp theo ứng dụng đọc config của nó).",
            "**Staged rollout kiểm soát các lượt cài mới, không phải các lượt cũ.** Staged rollout của Google Play và phased release của App Store tăng dần tỷ lệ người dùng qua nhiều ngày và có thể bị dừng lại. Người dùng đã cập nhật thì giữ phiên bản đó; dừng lại không hạ cấp họ.",
            "**Flag được đánh giá trên điện thoại.** Ứng dụng tải config flag khi khởi động, lưu nó lại, và dùng bản đã lưu khi offline. Khi hoàn toàn không có config, nó dùng các giá trị mặc định được biên dịch sẵn trong ứng dụng, nên một lượt cài mới khi offline vẫn hành xử hợp lý.",
            "**Bucket ổn định.** Hãy hash key của flag và id người dùng thành một số từ 0 tới 99 rồi so sánh nó với phần trăm rollout. Cùng một shipper luôn nhận cùng một câu trả lời, nâng 10% lên 25% chỉ thêm shipper, và việc đưa key của flag vào cho mỗi flag một mẫu riêng.",
            "**Targeting và một kill switch.** Các quy tắc khớp theo nền tảng, một phiên bản ứng dụng tối thiểu (so sánh từng số một: 2.10.0 mới hơn 2.4.0) và các phiên bản hệ điều hành. Một flag đã bị kill thì tắt với tất cả mọi người, bất kể rollout nói gì.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Điểm vào của tính năng lấy hàng gộp kiểm tra flag; bản thân màn hình vẫn nằm trong binary nhưng không thể tới được khi flag tắt:"),
        code("ts", `
// src/flags/isEnabled.ts (the challenge below), used through a small hook
export function useFlag(key: FlagKey): boolean {
  const user = useCourier();
  return useMemo(() => isEnabled(key, user, remoteFlags, flagCache), [key, user]);
}

// src/screens/deliveries/DeliveriesScreen.tsx
const batchPickup = useFlag("batch-pickup");
{batchPickup && <Button title="Pick up several orders" onPress={() => navigation.navigate("BatchPickup")} />}`, "src/flags/useFlag.ts"),
        code("json", `
{
  "version": 7,
  "flags": {
    "batch-pickup": {
      "enabled": true,
      "killed": false,
      "rollout": 10,
      "rules": [{ "platform": "android", "minAppVersion": "2.4.0" }]
    }
  }
}`, "flags/production.json (served by the api, cached on the phone)"),
        code("json", `
{
  "expo": {
    "runtimeVersion": { "policy": "fingerprint" },
    "updates": { "url": "https://u.expo.dev/<project-id>" }
  }
}`, "app.json (excerpt)"),
        callout("info", "Các policy của runtime version",
            "Với một policy runtime version như `fingerprint`, một thay đổi ở các dependency native tạo ra một runtime version mới, nên EAS Update không bao giờ gửi JavaScript tới một binary thiếu code native mà nó cần. Hãy kiểm tra các policy mà Expo SDK của bạn hỗ trợ trước khi dựa vào một policy nào đó."),

        h2("Kiểm chứng"),
        code("bash", `
# Release 2.4.2 to 5% of Android users first
#   Play Console: production track -> 2.4.2 -> staged rollout 5% (raise after a crash-free day)
# Turn batch pickup on for 10% of eligible couriers, watch crash-free sessions, then raise
curl -s https://api.ricerocket.vn/flags | jq '.flags["batch-pickup"]'
#   { "enabled": true, "killed": false, "rollout": 10, ... }
# Kill switch drill on a test phone: set "killed": true, restart the app -> the button is gone;
# airplane mode, restart -> still gone (the saved config is used)`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Flag mặc định là bật khi offline.** Nếu ứng dụng không tải được config và quay về \"bật\", một tính năng đã bị kill sẽ sống lại với mọi shipper trong vùng mất sóng. Hãy để tính năng rủi ro mặc định là tắt và lưu lại config gần nhất.",
            "**So sánh phiên bản như text.** `\"2.10.0\" >= \"2.4.0\"` là false khi so sánh chuỗi. Hãy kiểm thử quy tắc phiên bản với một phiên bản minor có hai chữ số.",
            "**Đưa thay đổi native lên qua over-the-air.** Bất kỳ native module mới hay được nâng cấp nào cũng cần một bản build cho store. Hãy phát hiện sai sót này trước khi nó lên production: runtime version phải thay đổi, và một bản cập nhật được build cho runtime cũ không được tới binary mới (hoặc ngược lại).",
        ]),

        challenge("chal_quiz_rno_191"),
        p("Giờ hãy viết phần kiểm tra flag. Trình soạn thảo chứa `isEnabled(key, user, remote, cache)` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code khởi động ứng dụng cho vài chục shipper, online và offline, trong lúc config flag thay đổi, rồi liệt kê ai nhận được từng tính năng."),
        challenge("chal_coding_rno_192"),
    ],
});
