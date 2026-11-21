// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Long task và nhường lại main thread",
    description:
        "Áp dụng một mã khuyến mãi cho một đơn đặt theo nhóm lớn làm giỏ hàng của Rice Rocket đứng hình 600 ms trên điện thoại giá rẻ, và mọi lần chạm đều phải chờ. Bạn sẽ học main thread chạy từng task một ra sao, điều gì làm một task trở nên dài, và cách chia công việc thành các lát cắt bằng scheduler.yield() để input được chạy xen giữa, rồi viết lại vòng lặp tính lại giá giỏ hàng.",

    scenario: {
        role: "Lập trình viên frontend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Đơn đặt theo nhóm của văn phòng lên tới 400 dòng. Áp dụng một mã khuyến mãi sẽ tính lại giá mọi dòng trong một vòng lặp đồng bộ. Bản tổng hợp RUM từ bài 1 cho thấy INP 640 ms trên /cart với target attribution là input#promo-code và gần như toàn bộ nằm ở processing duration.",
    },

    content: [
        h2("Bối cảnh"),
        p("Handler ở bản đã lên production:"),
        code("ts", `
function applyPromo(code: string) {
  const promo = promos[code];
  let subtotal = 0, discount = 0;
  for (const item of cart.items) {             // 400 lines, about 1.5 ms each on a budget phone
    const line = priceLine(item);              // tax, toppings, restaurant surcharge
    subtotal += line;
    if (promo?.category === item.category) discount += Math.round(line * promo.percent / 100);
  }
  setTotals({ subtotal, discount, total: subtotal - discount });
}`, "cart/applyPromo.ts"),
        bullets([
            "Panel Performance (CPU 4x slowdown) cho thấy một task 612 ms bên dưới lần click, được đánh dấu là long task.",
            "Các lần chạm \"+\" trong khoảng thời gian đó chỉ được xử lý sau: input delay lên tới 590 ms.",
            "Gõ một mã khuyến mãi thứ hai trong khi mã đầu đang được áp dụng sẽ chạy cả hai vòng lặp tới hết, và vòng đầu render ra tổng tiền đã cũ.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một main thread, mỗi lúc một task.** Event handler, việc render và vòng lặp của bạn đều chạy ở đó. Một lần chạm tới giữa lúc một task đang chạy sẽ chờ tới khi task kết thúc; khoảng chờ đó là input delay của INP.",
            "**Long task là mọi task dài hơn 50 ms.** Mục tiêu không phải làm ít việc hơn mà là các task ngắn hơn: chia vòng lặp thành các lát cắt vài chục mili giây.",
            "**Nhường giữa các lát cắt.** `await scheduler.yield()` kết thúc task hiện tại và tiếp tục công việc trong một task mới; input đang chờ được chạy xen giữa, và phần tiếp nối được đi trước các task khác trong hàng đợi. Khi không có `scheduler.yield`, `await new Promise((r) => setTimeout(r, 0))` là phương án dự phòng.",
            "**Nhường theo thời gian, không phải ở mọi phần tử.** Mỗi lần nhường tốn một chút; hãy xem đồng hồ và nhường khi một lát cắt đã dùng hết ngân sách của nó. Một việc nhỏ vừa trong một lát cắt thì hoàn toàn không nên nhường.",
            "**Công việc có thể trở nên cũ trong lúc chờ.** Sau một lần nhường, hãy kiểm tra một `AbortSignal` (hoặc một bộ đếm phiên bản): nếu một request mới hơn đã bắt đầu, dừng lại mà không render.",
        ]),

        h2("Áp dụng vào dự án"),
        code("ts", `
const yieldToMain = () =>
  "scheduler" in globalThis && "yield" in scheduler
    ? scheduler.yield()
    : new Promise<void>((resolve) => setTimeout(resolve, 0));

let current: AbortController | null = null;

export async function applyPromo(code: string) {
  current?.abort();                              // a newer code replaces the running one
  const controller = (current = new AbortController());
  const promo = promos[code];
  let subtotal = 0, discount = 0;
  let sliceStart = performance.now();
  for (const item of cart.items) {
    const line = priceLine(item);
    subtotal += line;
    if (promo?.category === item.category) discount += Math.round(line * promo.percent / 100);
    if (performance.now() - sliceStart >= 40) {   // budget below the 50 ms long-task line
      await yieldToMain();
      sliceStart = performance.now();
    }
    if (controller.signal.aborted) return;
  }
  setTotals({ subtotal, discount, total: subtotal - discount });
}`, "cart/applyPromo.ts"),
        callout("info", "Khi nào Web Worker là câu trả lời tốt hơn",
            "Phép tính thuần túy không truy cập DOM có thể rời hẳn khỏi main thread, sang một Web Worker. Nhường là công cụ đúng khi công việc đụng tới DOM hoặc state của ứng dụng, hoặc khi việc gửi dữ liệu sang worker tốn ngang chính công việc đó."),

        h2("Kiểm chứng"),
        code("text", `
DevTools > Performance, CPU 4x slowdown, record, apply the promo code, tap "+" twice
  before: 1 task of 612 ms (long task), input delay 590 ms
  after:  16 tasks of 38-42 ms, taps handled within 40 ms
RUM summary (lesson 1), a week later:
  /cart INP p75 180 ms  good   culprit input#promo-code`, "check"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`yieldToMain()` không có `await`.** Promise được tạo ra và vòng lặp vẫn chạy tiếp trong cùng task, nên không có gì thay đổi. Cách nhận ra: trong panel Performance vẫn là một long task.",
            "**Nhường ở mọi vòng lặp.** 400 lần nhường thêm chi phí lập lịch và để các task khác chen vào khắp nơi. Hãy nhường theo ngân sách thời gian.",
            "**Render kết quả đã cũ.** Không có bước kiểm tra abort, vòng lặp của mã khuyến mãi đầu tiên kết thúc sau vòng thứ hai và ghi đè tổng tiền đúng. Hãy kiểm tra signal sau mỗi lần nhường.",
        ]),

        p("Giờ hãy viết lại vòng lặp tính lại giá. Trình soạn thảo chứa `cart/recalc.js` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code sẽ chạy nó trên một main thread mô phỏng với các lần chạm tới trong lúc công việc đang chạy, và kiểm tra task dài nhất, độ trễ của mọi lần chạm và số lần nhường."),
        challenge("chal_coding_fwp_122"),
    ],
});
