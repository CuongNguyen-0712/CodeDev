// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Vì sao offline-first: mạng là một lần cache miss",
    description:
        "Ứng dụng shipper của Rice Rocket hỏi api mọi thứ, nên shipper ở tầng hầm và trong thang máy chỉ biết nhìn spinner, chạm Delivered hai lần và đôi khi ghi nhận tiền mặt hai lần. Học mô hình offline-first - đọc từ điện thoại, ghi vào điện thoại, đồng bộ ở chế độ nền - và ba quy tắc nó dựa vào: không bao giờ tin một phép kiểm tra kết nối, cho mỗi lần ghi một danh tính, và gắn nhãn cho dữ liệu cũ.",

    scenario: {
        role: "Lập trình viên mobile tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Shipper giao hàng vào các tòa chung cư, bãi xe tầng hầm và thang máy văn phòng, nơi sóng lúc có lúc không. Ứng dụng shipper (React Native, Expo) được xây theo kiểu online-first, và bộ phận hỗ trợ ngày nào cũng nhận cuộc gọi về spinner bị kẹt, đơn giao bị đánh dấu hai lần và tiền mặt bị đếm hai lần.",
    },

    content: [
        h2("Bối cảnh"),
        p("Danh sách đơn giao và nút Delivered, như lúc được đưa lên production:"),
        code("tsx", `
export function DeliveriesScreen() {
  const [deliveries, setDeliveries] = useState<Delivery[] | null>(null);
  useEffect(() => {
    api.get("/couriers/me/deliveries").then(setDeliveries);
  }, []);
  if (!deliveries) return <Spinner />;
  return <DeliveryList items={deliveries} onDelivered={(id) => api.post(\`/deliveries/\${id}/complete\`)} />;
}`, "app/deliveries.tsx"),
        bullets([
            "Ở tầng hầm, màn hình hiện spinner cho tới khi request timeout, nên shipper thậm chí không xem được địa chỉ tiếp theo.",
            "Một lần chạm Delivered bị timeout sẽ được chạm lại: log của api cho thấy hai lần hoàn tất cho một đơn giao, và tiền thu hộ bị ghi sổ hai lần.",
            "Một phép kiểm tra NetInfo thêm vào trước mỗi request không giúp được gì: điện thoại \"đã kết nối\" với Wi-Fi của tòa nhà, mà phía sau nó không có internet.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Mạng là một lần cache miss, không phải nguồn của màn hình.** Màn hình đọc từ một database trên điện thoại (expo-sqlite); một tiến trình đồng bộ nạp và làm mới nó khi api trả lời. Tầng hầm làm dữ liệu cũ hơn, chứ không làm nó biến mất.",
            "**Lần ghi đi vào điện thoại trước.** Một lần chạm ghi thay đổi xuống local (UI cập nhật ngay) và thêm một entry vào bảng outbox; một lần flush ở chế độ nền gửi nó đi sau và thử lại (bài 4).",
            "**Mỗi lần ghi có một danh tính.** Điện thoại tạo một id cho mỗi action và gửi nó làm `Idempotency-Key` ở mọi lần thử; api lưu câu trả lời đầu tiên cho mỗi key và phát lại nó. Khi đó một lần timeout không còn có nghĩa là \"có thể đã hai lần\".",
            "**Kiểm tra kết nối chỉ là gợi ý.** `isConnected` của NetInfo mô tả network interface; `isInternetReachable` là một probe định kỳ. Không cái nào đoán trước được request tiếp theo có tới nơi hay không. Hãy gửi kèm timeout và coi thất bại là chuyện bình thường.",
            "**Thẩm quyền luôn rõ ràng.** Api quyết định việc phân công và giá; điện thoại sở hữu các action của shipper cho tới khi api đã ack chúng. Dữ liệu hiển thị từ điện thoại mang theo tuổi của nó (\"updated 4 min ago\").",
        ]),

        h2("Áp dụng vào dự án"),
        p("Hình dạng mà các bài tiếp theo sẽ dựng, từ màn hình trở xuống:"),
        code("text", `
Screen (FlatList)        reads deliveries from SQLite, re-renders on change
  |  tap "Delivered"
  v
Local write              UPDATE deliveries SET status = 'delivered' ...      (lesson 3)
  + outbox entry          INSERT INTO outbox (id, kind, payload, ...)         (lesson 4)
  |
Sync loop (every 5 s, on reconnect, on app foreground)
  |-> flush outbox        POST with Idempotency-Key = outbox id, backoff on 5xx/429
  '-> pull changes        GET /couriers/me/changes?cursor=...                 (lesson 6)
         |
         '-> merge         three-way merge with the base copy                 (lesson 5)
`, "architecture"),
        p("Màn hình danh sách đọc bản sao trên điện thoại và hiện tuổi của nó; mạng chỉ làm mới nó:"),
        code("tsx", `
import { useSQLiteContext } from "expo-sqlite";

export function DeliveriesScreen() {
  const db = useSQLiteContext();
  const { data } = useQuery({
    queryKey: ["courier-deliveries"],
    queryFn: () => db.getAllAsync<Delivery>("SELECT * FROM deliveries ORDER BY eta"),
    networkMode: "always",          // the query reads SQLite, it never needs the network
  });
  const lastSync = useLastSync();   // written by the sync loop after each successful pull
  return (
    <>
      <StaleBanner since={lastSync} />
      <DeliveryList items={data ?? []} onDelivered={markDelivered} />
    </>
  );
}`, "app/deliveries.tsx"),
        callout("info", "Vì sao không chỉ cache response của API",
            "Một HTTP cache giữ câu trả lời cho các request GET. Nó không giữ các thay đổi của chính shipper, không sắp thứ tự chúng, và không thể merge chúng với các chỉnh sửa của điều phối viên. Offline-first cần một database mà ứng dụng ghi vào và một tiến trình đồng bộ nắm toàn bộ cuộc trò chuyện với api."),

        h2("Kiểm chứng"),
        code("bash", `
# Android emulator: cut the data path, keep the app running
adb shell svc wifi disable && adb shell svc data disable
# open the app: the list shows the last synced deliveries and "updated N min ago"
# tap Delivered on one delivery: the row changes at once, the outbox has 1 entry
adb shell svc wifi enable
# within a few seconds: outbox empty, api log shows ONE completion for that delivery
#   POST /deliveries/d-8812/complete  200  Idempotency-Key=act-4f1c...`, "terminal"),
        p("Trên iOS, hãy dùng profile \"100% Loss\" của Network Link Conditioner trong phần cài đặt dành cho nhà phát triển của simulator, hoặc một chiếc điện thoại thật trong thang máy."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Chặn action dựa trên NetInfo.** Các nút bị vô hiệu hóa ở tầng hầm chính là ứng dụng online-first quay trở lại. Phát hiện nó bằng cách tìm các phép kiểm tra `isConnected` trong các handler của action; hãy ghi xuống local và để vòng lặp đồng bộ quyết định khi nào gửi.",
            "**Một idempotency key mới cho mỗi lần thử lại.** Một key được sinh bên trong vòng lặp thử lại sẽ đổi ở mỗi lần thử, nên api không thể nhận ra lần lặp lại. Key thuộc về action (id của hàng outbox), được tạo một lần khi shipper chạm.",
            "**Dữ liệu offline được trình bày như dữ liệu trực tiếp.** Một danh sách không có nhãn tuổi khiến shipper chạy tới một đơn giao đã được phân công lại từ một giờ trước. Hãy hiện thời điểm đồng bộ thành công gần nhất và làm mới khi ứng dụng quay lại foreground.",
        ]),

        challenge("chal_quiz_rno_111"),
    ],
});
