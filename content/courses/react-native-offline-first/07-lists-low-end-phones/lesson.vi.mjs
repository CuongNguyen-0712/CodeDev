// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Danh sách trên điện thoại cấu hình thấp",
    description:
        "Danh sách lần giao của Rice Rocket bị giật trên những chiếc điện thoại Android giá rẻ mà phần lớn shipper dùng: vùng trống khi cuộn, mọi hàng render lại khi một status thay đổi, và một hàng đang mở rộng nhảy sang một lần giao khác. Học cách FlatList render một window, vì sao getItemLayout, key ổn định và hàng được memoize lại quan trọng, và cấu hình danh sách cho điện thoại cấu hình thấp.",

    scenario: {
        role: "Lập trình viên mobile của ứng dụng shipper Rice Rocket (React Native, Expo)",
        problem:
            "Vào giờ trưa, một shipper có 30 tới 40 lần giao trong \"Today's deliveries\". Trên một chiếc Galaxy A03, danh sách tụt xuống khoảng 11 frame JS mỗi giây khi cuộn, hiện các khoảng trắng khi vuốt nhanh, và mỗi cập nhật từ bộ phận điều phối làm cả phần danh sách đang hiển thị nhấp nháy.",
    },

    content: [
        h2("Bối cảnh"),
        p("Danh sách như lúc được đưa lên production ở bản 2.3:"),
        code("tsx", `
<FlatList
  data={items}                                  // slot headers and delivery rows
  keyExtractor={(_, index) => String(index)}
  renderItem={({ item }) =>
    item.kind === "slot"
      ? <SlotHeader slot={item.slot} />
      : <DeliveryRow item={item} onOpen={() => navigation.navigate("Delivery", { id: item.id })} />}
/>`, "src/screens/deliveries/DeliveriesScreen.tsx (v2.3)"),
        bullets([
            "Perf Monitor khi cuộn: UI 60 fps, JS khoảng 11 fps. Thread JS không render các hàng đủ nhanh.",
            "Một thay đổi status từ bộ phận điều phối render lại mọi hàng đang hiển thị: mỗi lần render tạo một arrow function `onOpen` mới, nên không gì được bỏ qua.",
            "Bộ phận điều phối chèn một lần giao lên đầu và hàng mà shipper đã mở rộng giờ hiện địa chỉ của một khách hàng khác.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**FlatList render một window, không phải cả danh sách.** Nó giữ các phần tử được render trong phạm vi `windowSize` lần chiều cao viewport (mặc định 21: màn hình cộng 10 phía trên và 10 phía dưới) và mount thêm theo từng lô khi bạn cuộn. Window nhỏ hơn nghĩa là ít việc hơn nhưng có vùng trống khi vuốt nhanh.",
            "**`getItemLayout` bỏ qua bước đo.** Khi FlatList biết trước chiều cao và offset của mỗi phần tử, nó có thể tính window và `scrollToIndex` mà không cần render rồi đo các hàng. Với hai loại chiều cao (header 40 px, hàng 96 px), các offset là một tổng cộng dồn, không phải `index * height`.",
            "**Key quyết định instance nào nhận phần tử nào.** `keyExtractor` phải trả về id của lần giao. Dùng index thì một lần chèn sẽ dịch mọi phần tử sang một instance component khác: state cục bộ (đang mở rộng, ảnh đã tải) rơi vào nhầm lần giao và mọi hàng sau chỗ chèn đều render lại.",
            "**Hàng được memoize cần prop ổn định.** `React.memo(DeliveryRow, sameRow)` bỏ qua một lần render khi phép so sánh nói các prop bằng nhau. Điều đó chỉ đúng nếu các lần giao không đổi giữ nguyên cùng một object (cập nhật bất biến) và callback đến từ `useCallback`, không phải một arrow function mới ở mỗi lần render.",
            "**FlashList tái sử dụng view.** FlashList của Shopify dùng lại các view của hàng thay vì mount view mới và là một bước nâng cấp phổ biến cho danh sách dài; các quy tắc về key và prop ổn định vẫn áp dụng y như vậy. Các tùy chọn cấu hình của nó đã thay đổi giữa các phiên bản major, nên hãy theo tài liệu của phiên bản bạn cài.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Hãy dựng các prop của danh sách một lần cho mỗi lần dữ liệu thay đổi, trong một module nhỏ, để có thể kiểm thử chúng mà không cần thiết bị:"),
        code("tsx", `
const SLOT_HEIGHT = 40;
const ROW_HEIGHT = 96;

export function listConfig(items: Item[], openDelivery: (id: string) => void) {
  const heights = items.map((item) => (item.kind === "slot" ? SLOT_HEIGHT : ROW_HEIGHT));
  const offsets: number[] = [];
  let y = 0;
  for (const h of heights) { offsets.push(y); y += h; }
  return {
    keyOf: (item: Item) => item.id,
    layoutOf: (_: unknown, index: number) => ({ length: heights[index], offset: offsets[index], index }),
    rowProps: (item: Delivery) => ({ item, onOpen: openDelivery }),
    sameRow: (a: RowProps, b: RowProps) => a.item === b.item && a.onOpen === b.onOpen,
    windowSize: 5,
  };
}

// DeliveriesScreen.tsx
const Row = React.memo(DeliveryRowView, (a: RowProps, b: RowProps) => a.item === b.item && a.onOpen === b.onOpen); // module level

const openDelivery = useCallback((id: string) => navigation.navigate("Delivery", { id }), [navigation]);
const cfg = useMemo(() => listConfig(items, openDelivery), [items, openDelivery]);

<FlatList
  data={items}
  keyExtractor={cfg.keyOf}
  getItemLayout={cfg.layoutOf}
  windowSize={cfg.windowSize}
  renderItem={({ item }) => item.kind === "slot" ? <SlotHeader slot={item.slot} /> : <Row {...cfg.rowProps(item)} />}
/>`, "src/screens/deliveries/listConfig.ts"),
        callout("info", "Ảnh là một phần chi phí của hàng",
            "Những hàng phải decode ảnh kích thước đầy đủ thì chậm dù danh sách được cấu hình thế nào. Hãy phục vụ thumbnail ở đúng kích thước hiển thị và dùng một component ảnh có cache (ví dụ expo-image)."),

        h2("Kiểm chứng"),
        code("bash", `
# Release build on the slowest phone you support; the dev menu's Perf Monitor shows UI and JS fps
npx expo run:android --variant release
# Scroll "Today's deliveries" fast for 10 seconds:
#   before: JS 11 fps, white gaps on fling
#   after:  JS 55-60 fps, no gaps at windowSize 5
# React DevTools Profiler (dev build): change one delivery's status from the dispatch console
#   before: 31 DeliveryRow renders     after: 1 DeliveryRow render`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Đo hiệu năng trên một bản build debug.** Chế độ development thêm các phép kiểm tra khiến mọi danh sách trông chậm. Hãy so sánh các bản build release trên một thiết bị cấu hình thấp thật.",
            "**Một `getItemLayout` bỏ qua header.** `index * ROW_HEIGHT` lệch đi 56 px cho mỗi header; `scrollToIndex` dừng ở nhầm lần giao và các hàng hiện ra muộn. Phát hiện nó bằng cách nhảy tới một phần tử ở sâu phía dưới danh sách và kiểm tra phần tử nào nằm trên cùng.",
            "**Memo so sánh nội dung sâu.** Một `sameRow` dùng deep-equal tốn ngang với việc render. Hãy giữ các cập nhật bất biến và so sánh tham chiếu.",
        ]),

        challenge("chal_quiz_rno_171"),
        p("Giờ hãy cấu hình danh sách. Trình soạn thảo chứa `listConfig(items, openDelivery)` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code mô phỏng render window của FlatList và cách React khớp key, áp dụng các cập nhật từ bộ phận điều phối và đếm số hàng được render."),
        challenge("chal_coding_rno_172"),
    ],
});
