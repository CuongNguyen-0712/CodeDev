// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge, flow }) => ({
    title: "Debounce, throttle và độ phản hồi khi nhập liệu",
    description:
        "Ô tìm món của Rice Rocket gửi một request cho mỗi lần gõ phím và đôi khi hiện kết quả của một truy vấn cũ hơn, còn thanh giỏ hàng cố định thì ép layout ở mọi sự kiện scroll. Bạn sẽ học khi nào nên debounce, khi nào nên throttle hoặc dùng requestAnimationFrame, và cách hủy và bỏ qua các request đã cũ, rồi sửa ô tìm kiếm.",

    scenario: {
        role: "Lập trình viên frontend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Gõ \"com tam suon\" vào ô tìm kiếm menu gửi đi 12 request. Khi mạng chậm, danh sách nhảy ngược về kết quả của \"pho\" sau khi đã hiện \"pho bo\". Trên điện thoại giá rẻ, cuộn menu bị giật trong lúc thanh giỏ hàng cố định tính lại vị trí của nó.",
    },

    content: [
        h2("Bối cảnh"),
        p("Ô tìm kiếm ở bản đã lên production:"),
        code("ts", `
searchInput.addEventListener("input", async (e) => {
  const query = (e.target as HTMLInputElement).value;
  const results = await searchClient.search(query);   // old SDK: no cancellation
  renderResults(results);                             // whatever arrives last wins
});`, "search/searchBox.ts"),
        bullets([
            "12 request cho 12 lần gõ phím; rate limit của API bắt đầu trả 429 vào giờ trưa.",
            "Truy vấn rộng \"pho\" mất 900 ms, \"pho bo\" mất 100 ms: câu trả lời muộn cho \"pho\" đã thay thế kết quả đúng.",
            "Handler scroll chạy khoảng 120 lần mỗi giây, mỗi lần đều ép một lần layout.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Debounce: hành động khi loạt sự kiện đã qua.** Mỗi sự kiện khởi động lại một timer; công việc chỉ chạy khi không có sự kiện nào tới trong `wait` ms. Phù hợp cho tìm kiếm khi đang gõ, tự động lưu và các phép tính lại khi resize cửa sổ chỉ cần giá trị cuối cùng.",
            "**Throttle: hành động tối đa một lần mỗi khoảng thời gian trong suốt loạt sự kiện.** Phù hợp cho các tín hiệu liên tục mà bạn muốn bám theo khi chúng đang diễn ra: vị trí scroll, kéo thả, di chuyển con trỏ. Với mọi thứ liên quan tới hiển thị, `requestAnimationFrame` là cách throttle tự nhiên: một lần mỗi frame.",
            "**Request không được trả lời theo thứ tự.** Hủy request bạn không còn cần bằng `AbortController` (fetch reject với một `AbortError`), và vẫn bỏ qua mọi câu trả lời không thuộc truy vấn mới nhất: một số client không hủy được, và một câu trả lời có thể đang trên đường tới.",
            "**Đừng ép layout trong handler.** Đọc một giá trị layout (`getBoundingClientRect`, `offsetTop`) ngay sau khi ghi một style sẽ bắt trình duyệt layout đồng bộ. Đọc trước, ghi sau, mỗi frame một lần; đánh dấu listener scroll và touch là `{ passive: true }`.",
        ]),
        flow("debounce", {
            alt: "Một dòng thời gian với ba làn: keys, debounce và throttle. Tám phím được gõ trong ba loạt. Debounce gọi API một lần sau 300 ms kể từ phím cuối của mỗi loạt, tổng cộng 3 lần. Throttle gọi ở phím đầu tiên của mỗi loạt và bỏ qua các phím khác trong lúc bị khóa, cũng 3 lần.",
            caption: "Cùng 8 phím đó: debounce gọi sau mỗi loạt, throttle gọi ngay đầu loạt.",
            text: {
                title: "Debounce và throttle",
                "lanes.keys": "phím",
                "events.8.label": "gọi API", "events.9.label": "gọi API", "events.10.label": "gọi API",
                "timers.0.label": "chờ",
                "spans.0.label": "khóa", "spans.1.label": "khóa", "spans.2.label": "khóa",
                "steps.0.caption": "Người dùng gõ liên tiếp bốn phím.",
                "steps.1.caption": "Debounce khởi động lại timer ở mỗi phím; yên lặng 300 ms thì mới gọi một lần.",
                "steps.2.caption": "Loạt thứ hai, từ 900 ms. Debounce vẫn đang chờ, vì phím ở 1100 ms đã khởi động lại timer. Throttle gọi ở phím đầu tiên và bỏ qua hai phím sau.",
                "steps.3.caption": "Debounce trả lời mỗi loạt bằng một lần gọi, 300 ms sau phím cuối. Throttle cũng gọi 3 lần, nhưng ở phím đầu tiên của mỗi loạt. 8 phím, mỗi bên 3 lần gọi.",
            },
        }),

        h2("Áp dụng vào dự án"),
        code("ts", `
export function createSearchBox(show: (r: Result[]) => void, waitMs = 250) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  let latest = 0;

  async function search(query: string) {
    controller?.abort();                       // the previous request is no longer needed
    controller = new AbortController();
    const id = ++latest;
    try {
      const res = await fetch(\`/api/search?q=\${encodeURIComponent(query)}\`, { signal: controller.signal });
      const results = await res.json();
      if (id === latest) show(results);       // an older answer never overwrites a newer one
    } catch (err) {
      if ((err as Error).name !== "AbortError") throw err;
    }
  }

  return (text: string) => {
    clearTimeout(timer);
    timer = setTimeout(() => search(text.trim()), waitMs);
  };
}`, "search/searchBox.ts"),
        p("Và thanh cố định, mỗi frame một lần, đọc trước khi ghi:"),
        code("ts", `
let scheduled = false;
window.addEventListener("scroll", () => {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    const y = window.scrollY;                  // read
    bar.style.transform = \`translateY(\${Math.min(0, lastY - y)}px)\`; // write
    lastY = y;
  });
}, { passive: true });`, "cart/stickyBar.ts"),
        callout("info", "Trong React",
            "`useDeferredValue` giữ cho việc gõ phím luôn mượt trong khi một danh sách tốn kém đang re-render, nhưng nó không giảm số request: hãy debounce chính lời gọi fetch. TanStack Query truyền một `AbortSignal` vào query function, nên khi query key đổi, request cũ được hủy giúp bạn."),

        h2("Kiểm chứng"),
        code("text", `
Network panel, type "com tam suon" at normal speed
  before: 12 requests        after: 1 request, q=com%20tam%20suon
Throttle the network to "Slow 4G", type "pho", pause, type " bo"
  before: list ends on "pho" results      after: request for "pho" (canceled), list shows "pho bo"
Performance panel, scroll the menu
  before: Layout inside every scroll handler      after: one rAF callback per frame, no forced reflow`, "check"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một debounce không bao giờ xóa timer của nó.** Không có `clearTimeout`, mọi lần gõ phím vẫn chạy, chỉ là muộn hơn. Cách nhận ra: đếm số request trong panel Network.",
            "**Chỉ dựa vào abort.** Một SDK bỏ qua signal, hoặc một câu trả lời đã được parse xong khi abort được gọi, vẫn tới nơi. Hãy giữ phép kiểm tra truy vấn mới nhất.",
            "**Debounce thứ phải phản hồi tức thì.** Một nút \"+\" hay checkbox bị debounce làm UI có cảm giác bị hỏng; hãy phản hồi trực quan ngay lập tức và chỉ debounce lời gọi mạng.",
        ]),

        challenge("chal_quiz_fwp_131"),
        p("Giờ hãy sửa ô tìm kiếm. Trình soạn thảo chứa `search/searchBox.js` đã được sửa nhưng thiếu các khối chính, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Các mảnh sai chính là bug của tuần trước. Chạy code gõ vào ô trên một đồng hồ giả, với một search API trả lời không theo thứ tự, một lần với client hủy được và một lần với client không hủy được."),
        challenge("chal_coding_fwp_132"),
    ],
});
