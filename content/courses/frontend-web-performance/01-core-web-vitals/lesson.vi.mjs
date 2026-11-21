// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Core Web Vitals từ người dùng thật: LCP, INP và CLS",
    description:
        "Trang đặt món của Rice Rocket đạt 98 điểm Lighthouse, vậy mà Search Console vẫn đánh dấu trang menu là kém ở Interaction to Next Paint. Bạn sẽ học LCP, INP và CLS đo gì, vì sao phép đánh giá dùng bách phân vị thứ 75 của các lượt truy cập thật, và cách bản build attribution của web-vitals chỉ ra phần tử cần sửa, rồi tổng hợp một ngày beacon RUM.",

    scenario: {
        role: "Lập trình viên frontend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Trang đặt món (Next.js, React 19) chạy nhanh trên laptop của team. Khách hàng dùng điện thoại Android giá rẻ phàn nàn rằng nút \"Add to cart\" bị trễ, và báo cáo Core Web Vitals của Search Console liệt kê trang menu là kém ở INP. Không ai nói được trang nào hay phần tử nào gây ra chuyện đó.",
    },

    content: [
        h2("Bối cảnh"),
        p("Hai báo cáo về cùng một trang, trong cùng một tuần:"),
        code("text", `
Lighthouse (desktop, no throttling)          Search Console - Core Web Vitals (mobile)
  Performance               98                 /menu   INP   Poor          560 ms (75th percentile)
  Largest Contentful Paint  0.9 s              /menu   LCP   Needs impr.   3.1 s
  Total Blocking Time       30 ms              /       CLS   Good          0.08`, "two reports"),
        bullets([
            "Điểm lab đo một lần tải trang trên một máy nhanh, không ai chạm vào thứ gì.",
            "Báo cáo field đo các lượt truy cập thật trên điện thoại thật, ở bách phân vị thứ 75, và đó là thứ mà phép đánh giá của Google và khách hàng nhìn thấy.",
            "Team không có dữ liệu riêng để biết phần tử nào trên /menu làm các lần chạm bị chậm.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Ba metric, ba câu hỏi.** LCP (Largest Contentful Paint): nội dung chính xuất hiện lúc nào? INP (Interaction to Next Paint): sau một lần chạm, click hay nhấn phím, bao lâu thì frame tiếp theo hiện kết quả? CLS (Cumulative Layout Shift): nội dung bị nhảy lung tung bao nhiêu?",
            "**Ngưỡng.** Tốt khi LCP tối đa 2,5 s, INP tối đa 200 ms và CLS tối đa 0,1; kém khi vượt 4 s, 500 ms và 0,25; ở giữa là cần cải thiện.",
            "**Bách phân vị thứ 75 của các lượt truy cập thật quyết định.** Một trang đạt khi ba trong bốn lượt truy cập là tốt, theo từng metric và từng loại thiết bị. Số trung bình che đi một phần tư chậm nhất, và bài kiểm thử lab hoàn toàn không đo được INP vì không ai tương tác.",
            "**Tự thu thập dữ liệu field bằng web-vitals.** `onLCP`, `onINP` và `onCLS` báo cáo mỗi metric một lần cho mỗi lượt truy cập, và báo cáo lại INP và CLS khi chúng xấu đi; mỗi báo cáo mang một `id` cho metric của lượt truy cập đó, nên báo cáo cuối cùng của một id là cái cần giữ.",
            "**Attribution cho biết cần sửa gì.** Bản build attribution thêm phần tử LCP, target của tương tác và các pha của một tương tác chậm (input delay, processing duration, presentation delay), hoặc phần tử đã bị dịch chuyển.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Gửi mọi metric từ trình duyệt bằng `sendBeacon`, để báo cáo vẫn tới nơi dù tab bị đóng:"),
        code("ts", `
// app/vitals.ts, loaded once from the root layout (a client component)
import { onCLS, onINP, onLCP, type MetricWithAttribution } from "web-vitals/attribution";

function send(metric: MetricWithAttribution) {
  const a = metric.attribution as Record<string, unknown>;
  const target = (a.target ?? a.interactionTarget ?? a.largestShiftTarget ?? "") as string;
  navigator.sendBeacon("/api/rum", JSON.stringify({
    page: location.pathname, name: metric.name, id: metric.id, value: metric.value, target,
  }));
}

onLCP(send);
onINP(send);
onCLS(send);`, "app/vitals.ts"),
        p("Job chạy hằng đêm giữ báo cáo cuối cùng của mỗi id, nhóm theo trang và metric, rồi đọc bách phân vị thứ 75:"),
        code("js", `
const latest = new Map();
for (const b of beacons) latest.set(b.id, b);          // INP / CLS arrive again as they grow
// group by \`\${page} \${name}\`, then per group:
const values = samples.map((s) => s.value).sort((a, b) => a - b);
const p75 = values[Math.ceil(values.length * 0.75) - 1];`, "rum/summarize.js"),
        callout("info", "Sao không dùng luôn CrUX?",
            "Chrome UX Report cho cùng các bách phân vị thứ 75 miễn phí, nhưng chỉ với các trang đủ lượng truy cập, chỉ từ Chrome, mỗi lần một tháng và không có attribution. Beacon của chính bạn trả lời ngay hôm sau và chỉ đích danh phần tử."),

        h2("Kiểm chứng"),
        code("bash", `
# one day of beacons, summarized
node rum/summarize.js --day 2026-11-05
# /menu INP   p75 560 ms   poor                culprit button.add-to-cart
# /menu LCP   p75 3100 ms  needs-improvement   culprit img.dish-hero
# /     CLS   p75 0.08     good                culprit div.promo-banner`, "terminal"),
        p("Sau đó tái hiện thủ phạm trong lab: Chrome DevTools, panel Performance, CPU throttling 4x, chạm \"Add to cart\" và tìm long task bên dưới lần click."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Đếm mọi báo cáo.** INP và CLS được báo cáo nhiều lần mỗi lượt truy cập; đếm tất cả sẽ làm các lượt truy cập dài bị tính nặng quá mức. Cách nhận ra: số mẫu lớn hơn số lượt xem trang; hãy giữ báo cáo cuối cùng của mỗi `id`.",
            "**Đọc số trung bình.** Một dashboard hiện INP trung bình có thể xanh trong khi một phần ba lượt truy cập là kém. Hãy vẽ bách phân vị thứ 75 (và thứ 95 cho phần đuôi dài).",
            "**Trộn thiết bị.** Lượt truy cập từ desktop kéo các con số xuống. Tách theo loại thiết bị (beacon có thể kèm `navigator.userAgentData.mobile` khi có) trước khi so với báo cáo mobile của Search Console.",
        ]),

        challenge("chal_quiz_fwp_111"),
        p("Giờ hãy tổng hợp các beacon. Trình soạn thảo chứa `rum/summarize.js` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code đưa vào nhiều ngày beacon, gồm cả các báo cáo INP tăng dần trong một lượt truy cập và các giá trị nằm đúng trên ngưỡng."),
        challenge("chal_coding_fwp_112"),
    ],
});
