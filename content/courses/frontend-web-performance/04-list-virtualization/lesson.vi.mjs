// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Ảo hóa danh sách dài",
    description:
        "Menu khu ẩm thực của Rice Rocket render cả 3.000 hàng cùng lúc: 45.000 DOM node, lần render đầu chậm, cuộn bị giật trên điện thoại giá rẻ, và ảnh món sai sau khi lọc. Bạn sẽ học cách ảo hóa danh sách chỉ render các hàng đang trong tầm nhìn, chiều cao hàng không đồng đều và overscan hoạt động ra sao, và vì sao key phải đi theo phần tử, rồi viết phép tính cửa sổ hiển thị.",

    scenario: {
        role: "Lập trình viên frontend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Trang khu ẩm thực liệt kê từ 12 tới 40 quầy cùng các món của chúng: tới 3.000 hàng với hai chiều cao (tiêu đề quầy và thẻ món). Trang render mọi hàng, và sau khi lọc món chay, một số thẻ món giữ nguyên ảnh của món trước đó ở vị trí của chúng.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
Food-court page, Galaxy A05 class phone
  DOM nodes            45,210
  First render         1.9 s (one long task of 1.4 s in React commit)
  Scroll               dropped frames while images decode
  After "vegetarian"   row 5 shows the photo of the dish previously at row 5`, "measurements"),
        code("tsx", `
{rows.map((row, i) => (
  <MenuRow key={i} row={row} />          // every row, keyed by position
))}`, "menu/MenuList.tsx"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Render những gì người dùng nhìn thấy.** Một danh sách ảo hóa render các hàng bên trong viewport cộng thêm vài hàng (overscan) phía trên và phía dưới, bên trong một container cao bằng cả danh sách, để thanh cuộn vẫn phản ánh đúng.",
            "**Vị trí đến từ chiều cao.** Giữ vị trí top của mọi hàng (tổng cộng dồn của các chiều cao). Hàng hiển thị đầu tiên là hàng đầu tiên có cạnh dưới nằm dưới `scrollTop`; hãy tìm nó bằng tìm kiếm nhị phân, vì danh sách dài và sự kiện scroll xảy ra thường xuyên. Các hàng bắt đầu tại hoặc dưới `scrollTop + viewport height` thì không hiển thị.",
            "**Overscan che khoảng trống khi cuộn** nhưng phải nằm trong danh sách: không có điểm bắt đầu âm, không có điểm kết thúc vượt quá hàng cuối.",
            "**Key phải đi theo phần tử.** React tái sử dụng component theo key. Với key là index, việc lọc sẽ đưa dữ liệu khác vào các component có sẵn, và state như một ảnh đã tải hay một menu đang mở sẽ ở lại theo vị trí. Hãy dùng `id` ổn định của hàng.",
            "**Thư viện làm việc này giúp bạn.** TanStack Virtual (`useVirtualizer`) và react-window trên web, FlashList trong React Native: bạn truyền `count`, một `estimateSize` cho mỗi index và `getItemKey`, rồi render những gì chúng trả về. CSS `content-visibility: auto` là lựa chọn nhẹ hơn khi bản thân kích thước DOM vẫn chấp nhận được.",
        ]),

        h2("Áp dụng vào dự án"),
        code("tsx", `
import { useVirtualizer } from "@tanstack/react-virtual";

export function MenuList({ rows }: { rows: MenuRow[] }) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (i) => (rows[i].kind === "stall" ? 40 : 96),
    getItemKey: (i) => rows[i].id,        // keys follow the dish, not the position
    overscan: 3,
  });
  return (
    <div ref={parentRef} style={{ height: "100dvh", overflow: "auto" }}>
      <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
        {virtualizer.getVirtualItems().map((v) => (
          <div key={v.key} style={{ position: "absolute", top: 0, transform: \`translateY(\${v.start}px)\`, width: "100%" }}>
            <MenuRow row={rows[v.index]} />
          </div>
        ))}
      </div>
    </div>
  );
}`, "menu/MenuList.tsx"),
        callout("info", "Thư viện tính toán những gì",
            "Bên dưới hook là một phép tính nhỏ: vị trí top từ chiều cao, tìm kiếm nhị phân cho hàng hiển thị đầu tiên, đi tiếp tới cạnh dưới, overscan được giới hạn trong danh sách, key lấy từ id. Thử thách yêu cầu bạn viết đúng phần đó, để bạn debug được khi các hàng nhảy hoặc nhấp nháy."),

        h2("Kiểm chứng"),
        code("text", `
Food-court page, same phone
  DOM nodes            1,180
  First render         0.4 s
  Scroll               60 fps in the Performance panel's frames track
  After "vegetarian"   each card keeps its own photo (React DevTools: same key, same dish)`, "measurements"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Key là index.** Ảnh sai, mất state của input và các hàng bị mount lại sau khi lọc hoặc sắp xếp. Cách nhận ra: dùng \"Highlight updates\" của React DevTools: các hàng được lọc re-render thay vì di chuyển.",
            "**Ước lượng kích thước sai.** Một tiêu đề được ước lượng 96 px thay vì 40 px làm nội dung nhảy khi kích thước thật được đo. Hãy ước lượng theo từng loại hàng, hoặc để thư viện đo (`measureElement`).",
            "**Overscan không được giới hạn.** Một điểm bắt đầu âm hoặc một điểm kết thúc vượt quá danh sách sẽ render các hàng `undefined` và throw. Hãy giới hạn cả hai đầu.",
        ]),

        p("Giờ hãy viết phép tính cửa sổ hiển thị. Trình soạn thảo chứa `menu/virtualWindow.js` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code gọi nó ở nhiều vị trí cuộn của một danh sách 3.000 hàng, một menu có hai chiều cao hàng, một menu đã lọc và một danh sách rỗng."),
        challenge("chal_coding_fwp_142"),
    ],
});
