// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Background task và ngân sách pin",
    description:
        "Shipper nói ứng dụng ngốn một phần năm pin mỗi giờ mà vẫn hiện các lần giao cũ sau một vùng mất sóng. Học những gì hệ điều hành cho phép một ứng dụng làm ở background, cách background task được lên lịch, cách hỏi vị trí mà không giữ GPS thức, và outbox thực sự nên được flush ở đâu.",

    scenario: {
        role: "Lập trình viên mobile của ứng dụng shipper Rice Rocket (React Native, Expo)",
        problem:
            "Bộ phận điều phối cần vị trí của từng shipper và ứng dụng cần outbox của nó được gửi đi, kể cả khi điện thoại nằm trong túi. Phiên bản đầu tiên hỏi GPS mỗi giây và cố thử lại các lần upload bằng một timer JavaScript ở background. Pin cạn trước ca tối; các lần upload vẫn phải chờ tới khi shipper mở ứng dụng.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
Battery usage (Android settings, 6-hour lunch shift, Galaxy A03)
  Rice Rocket Courier   41%   (GPS active 5 h 52 min, kept awake 3 h 10 min)
  Screen                22%
Support tickets this week: 37 "battery", 12 "delivery still shows after it was cancelled"`, "evidence"),
        bullets([
            "Vị trí: độ chính xác best-for-navigation, một cập nhật mỗi giây, kể cả khi shipper đang chờ ở nhà hàng.",
            "Outbox: một listener `AppState` khởi động `setInterval` khi vào background; các lần thử lại dừng ngay khi hệ điều hành tạm ngưng ứng dụng.",
            "Một background fetch được đăng ký với khoảng cách 1 phút chỉ chạy vài lần mỗi giờ, và cả nhóm tưởng nó bị hỏng.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Hệ điều hành nắm background.** Không lâu sau khi một ứng dụng rời màn hình, iOS và Android tạm ngưng nó: JavaScript dừng, timer dừng, socket có thể đóng. Công việc chỉ tiếp tục thông qua các cơ chế do hệ điều hành lên lịch.",
            "**Background task là best-effort và định kỳ.** `expo-background-task` (kế nhiệm expo-background-fetch trong các Expo SDK gần đây) đăng ký công việc với WorkManager trên Android và BGTaskScheduler trên iOS. `minimumInterval` là một cận dưới; công việc định kỳ của Android chạy nhiều nhất mỗi 15 phút một lần, và cả hai hệ thống đều hoãn nó để tiết kiệm pin và theo thói quen sử dụng. Hãy giữ mỗi lần chạy ngắn và idempotent.",
            "**Vị trí có ngân sách riêng.** Vị trí ở background trên Android chạy như một foreground service với một thông báo hiển thị và cần quyền truy cập vị trí ở background. Độ chính xác và tần suất quyết định chi phí: `Accuracy.Balanced` với một `distanceInterval` chỉ gửi cập nhật khi shipper di chuyển.",
            "**Flush outbox khi bạn có thể, không phải theo timer.** Những thời điểm đáng tin là: ứng dụng quay lại foreground, mạng có lại trong lúc ứng dụng đang chạy, và một lần chạy background task. Mỗi lần flush gửi những gì đang trong hàng đợi và dừng sớm khi ngân sách thời gian của hệ điều hành sắp hết.",
            "**Dùng push cho việc khẩn cấp.** Nếu bộ phận điều phối phải liên lạc được với một shipper trong vài giây (một lần phân công lại), hãy gửi một thông báo push từ server; đừng poll từ điện thoại.",
        ]),

        h2("Áp dụng vào dự án"),
        code("ts", `
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import * as Location from "expo-location";

TaskManager.defineTask("sync-outbox", async () => {
  try {
    await outbox.flush({ deadlineMs: 20_000 });   // stop early, the OS gives a short window
    await syncDeliveries(api);                   // lesson 6, resumes from its cursor
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function startBackgroundWork() {
  await BackgroundTask.registerTaskAsync("sync-outbox", { minimumInterval: 15 }); // minutes, a lower bound
  await Location.startLocationUpdatesAsync("courier-location", {
    accuracy: Location.Accuracy.Balanced,
    distanceInterval: 50,                        // meters: no updates while standing still
    deferredUpdatesInterval: 30_000,             // batch updates where the platform supports it
    foregroundService: {
      notificationTitle: "Rice Rocket is sharing your location",
      notificationBody: "Only while you are on shift.",
    },
  });
}

// Foreground: flush as soon as the courier comes back or the network returns
AppState.addEventListener("change", (s) => { if (s === "active") outbox.flush({ deadlineMs: 10_000 }); });
NetInfo.addEventListener((n) => { if (n.isConnected) outbox.flush({ deadlineMs: 10_000 }); });`, "src/background/tasks.ts"),
        callout("warning", "Kiểm tra API của SDK bạn dùng",
            "Tên các tùy chọn của background task và vị trí đã thay đổi qua các phiên bản Expo SDK (expo-background-fetch đã được thay bằng expo-background-task). Hãy đọc tài liệu của SDK bạn dùng để build, và kiểm thử trên một bản build release: Expo Go không chạy được mọi tính năng background."),

        h2("Kiểm chứng"),
        code("bash", `
# Android: list scheduled work and force a run of the background task
adb shell dumpsys jobscheduler | grep -A3 app.ricerocket.courier
adb shell cmd jobscheduler run -f app.ricerocket.courier <job-id>
# Battery over a 2-hour test route, before and after:
adb shell dumpsys batterystats --reset    # before the route
adb shell dumpsys batterystats app.ricerocket.courier | grep -i -E "gps|wake"
#   before: GPS 1h 58m active     after: GPS 34m active (updates only while moving)`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Hứa những khoảng cách mà hệ điều hành không giữ.** Một yêu cầu sản phẩm kiểu \"đồng bộ mỗi phút ở background\" không thể được đáp ứng bằng background task. Phát hiện nó trong bản dump của job scheduler; hãy chuyển phần khẩn cấp sang thông báo push.",
            "**Các lần chạy background kéo dài.** Một task tiếp tục làm việc quá window của nó sẽ bị dừng và, trên iOS, bị lên lịch thưa hơn về sau. Hãy log thời lượng các lần chạy và giữ chúng thấp hơn hẳn giới hạn.",
            "**Quên câu chuyện về quyền.** Vị trí ở background cần thêm quyền và, trên Android, một thông báo hiển thị. Những shipper từ chối cấp quyền vẫn phải làm việc được ở foreground; hãy kiểm thử đường đó.",
        ]),

        challenge("chal_quiz_rno_181"),
    ],
});
