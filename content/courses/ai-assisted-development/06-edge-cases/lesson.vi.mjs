// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Edge case AI hay quên: input rỗng, múi giờ & dữ liệu lớn",
    description:
        "Bộ đếm chuỗi ngày học do một trợ lý AI viết đã qua buổi demo, rồi nói với một người học ở Việt Nam đã học mười hai ngày liên tiếp rằng chuỗi hiện tại của cô là 0 và chuỗi dài nhất là 2. Bạn sẽ học vì sao code được sinh ra chỉ khớp với đường suôn sẻ trong ví dụ của bạn, những edge case cần liệt kê trước khi prompt (rỗng, trùng lặp, thứ tự, ranh giới ngày và độ lệch múi giờ, input không hợp lệ, input lớn), vì sao một ngày lịch phụ thuộc vào múi giờ, cách viết các edge case thành bài kiểm thử mà trợ lý phải qua, và khi nào nên ngừng prompt để tự viết quy tắc cốt lõi.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Bộ phận hỗ trợ nhận cùng một lời phàn nàn từ nhiều người học ở Việt Nam: \"Tuần này ngày nào tôi cũng học mà chuỗi cứ quay về 0.\" Một người học, Linh, đã hoàn thành ít nhất một bài học mỗi ngày trong mười hai ngày gần nhất, sáng sớm trước giờ làm hoặc tối muộn, và trang hồ sơ của cô ở https://app.codedev.test/profile hiển thị chuỗi hiện tại là 0 và chuỗi dài nhất là 2. Bộ đếm chuỗi được viết với một trợ lý AI từ hai sprint trước. Nó đã qua buổi demo, bài kiểm thử đơn vị và code review; tài khoản demo học mỗi ngày một lần lúc 10:00 UTC.",
    },

    content: [
        h2("1. Sự cố: mười hai ngày liên tiếp, chuỗi dài nhất là 2"),
        p("Yêu cầu gửi trợ lý là: \"Write computeStreaks(completedAt, now) that returns the learner's current and longest streak of consecutive days with a completed lesson.\" Đây là thứ đã được merge:"),
        code("typescript", `
// src/lib/streaks.ts - generated, merged after the demo
export function computeStreaks(completedAt: string[], now: string) {
  const days = completedAt.map((ts) => new Date(ts).toISOString().slice(0, 10));
  let current = 1;
  let longest = 1;
  for (let i = 1; i < days.length; i++) {
    const gap = (Date.parse(days[i]) - Date.parse(days[i - 1])) / 86_400_000;
    if (gap === 1) {
      current++;
      longest = Math.max(longest, current);
    } else {
      current = 1;
    }
  }
  const today = new Date(now).toISOString().slice(0, 10);
  if (days.at(-1) !== today) current = 0;
  return { current, longest };
}`, "src/lib/streaks.ts (as merged)"),
        p("Nó đọc rất ổn, và đã được kiểm thử - với lịch sử của tài khoản demo: mỗi ngày một lần hoàn thành, lúc 10:00 UTC, trả về theo thứ tự. Trên dữ liệu đó, dòng nào cũng đúng. Mọi giả định của nó đều vô hình cho tới khi một người học làm nó vỡ."),

        h2("2. Đọc bằng chứng: một tuần của một người học"),
        p("API trả về thời điểm hoàn thành theo UTC. Linh sống ở TP. Hồ Chí Minh, UTC+07:00. Đặt vài hàng cuối của cô cạnh thứ code tính ra và thứ cô thực sự trải qua:"),
        code("text", `
completed_at (API, UTC)   Linh's local time        code's "day"   Linh's day
2026-10-18T14:00:00Z      18 Oct 21:00             2026-10-18     18 Oct
2026-10-18T23:30:00Z      19 Oct 06:30             2026-10-18     19 Oct
2026-10-20T00:00:00Z      20 Oct 07:00             2026-10-20     20 Oct
2026-10-20T23:45:00Z      21 Oct 06:45             2026-10-20     21 Oct
2026-10-21T15:10:00Z      21 Oct 22:10             2026-10-21     21 Oct

now: 2026-10-22T01:00:00Z (22 Oct 08:00 for Linh, before her first lesson)`, "GET /users/u_4812/completions, last rows"),
        p("Bốn vấn đề riêng biệt lộ ra trong năm hàng:"),
        bullets([
            "**Ngày là ngày UTC.** `toISOString()` luôn định dạng theo UTC, nên bài học lúc 06:30 ngày 19 tháng 10 của cô rơi vào ngày 18 tháng 10, và ngày 19 tháng 10 trông như trống. Khoảng trống đó làm đứt chuỗi.",
            "**Hai bài học trong một ngày đặt lại chuỗi.** Hai hàng ánh xạ về cùng một ngày, khoảng cách là 0, và nhánh `else` gán `current = 1`.",
            "**Thứ tự được mặc định là đúng.** Code so sánh mỗi hàng với hàng trước nó. Hôm nay API sắp xếp theo `completed_at`; một index khác, việc gộp hai nguồn hay một lần thử lại chèn muộn sẽ làm kết quả sai mà không có lỗi nào.",
            "**\"Hiện tại\" đòi hỏi có bài học hôm nay.** Lúc 08:00 cô chưa học, nên `current` thành 0 - dù chuỗi của cô chưa đứt cho tới khi hết ngày.",
        ]),
        p("Và thêm một vấn đề chưa người học nào báo: với người học mới chưa hoàn thành bài nào, hàm trả về `longest: 1`."),

        h2("3. Ý chính: code được sinh ra khớp với các ví dụ nó được cho"),
        p("Trợ lý viết code có khả năng cao nhất cho yêu cầu và ngữ cảnh nó thấy. Yêu cầu nói \"consecutive days\" và không nói gì về ngày của ai, trùng lặp, thứ tự hay input rỗng, và dạng code đếm chuỗi phổ biến nhất mà nó có thể bắt chước không xử lý được điều nào trong số đó. Rồi dữ liệu demo xác nhận đường suôn sẻ. Không điều gì ở đây là riêng của AI - code do người viết cũng có cùng điểm mù - nhưng code được sinh ra đến nhanh, trông như đã xong và dễ được chấp nhận sau một buổi demo. Các edge case phải đến từ bạn."),
        p("Cách sửa không phải là \"prompt kỹ hơn\". Mà là quyết định các quy tắc và edge case **trước khi** có dòng code nào, viết chúng thành bài kiểm thử (bài 1.2), và để bài kiểm thử quyết định code - của bạn hay của trợ lý - đã xong hay chưa."),
        h3("Một ngày chỉ tồn tại trong một múi giờ"),
        p("Một thời điểm như `2026-10-20T23:45:00Z` là cùng một khoảnh khắc với mọi người. Nó rơi vào ngày lịch nào thì tùy bạn ở đâu: 20 tháng 10 ở London, 21 tháng 10 ở TP. Hồ Chí Minh, vẫn là 20 tháng 10 ở New York. Chuỗi ngày học, giới hạn mỗi ngày, \"số bài học hoàn thành hôm nay\" và bảng xếp hạng tuần đều đếm ngày lịch, nên tất cả đều cần một múi giờ, và đó phải là múi giờ **của người học**, không phải của server hay của test runner."),
        callout("warning", "Độ lệch cố định và múi giờ thật",
            "Người học thật có múi giờ IANA như Asia/Ho_Chi_Minh hay America/New_York, và một số múi giờ đổi độ lệch theo giờ mùa hè, nên một ngày có thể dài 23 hoặc 25 giờ. Ở production, hãy lưu múi giờ IANA của người học và chuyển đổi bằng một thư viện hoặc bằng Intl.DateTimeFormat với tùy chọn timeZone. Bài học này và bài tập của nó dùng độ lệch cố định tính bằng phút (420 cho UTC+07:00), giúp phép tính chính xác và bài kiểm thử tất định. Đừng bao giờ dùng múi giờ cục bộ của runner (getDate, getHours, toDateString): nó là bất cứ thứ gì máy tình cờ được đặt."),
        p("Với độ lệch cố định, ngày lịch cục bộ của người học tại một thời điểm là ngày UTC của thời điểm đó sau khi dịch đi một khoảng bằng độ lệch. Đây là ý tưởng đó trong một tính năng khác, biểu đồ hoạt động hằng ngày trên trang hồ sơ:"),
        code("typescript", `
const MINUTE_MS = 60_000;

// "2026-10-20T23:45:00Z" at +420 -> "2026-10-21"
function localDateKey(instantMs: number, offsetMinutes: number): string {
  return new Date(instantMs + offsetMinutes * MINUTE_MS).toISOString().slice(0, 10);
}

// lessons per local day, for the activity chart
export function activityByDay(completedAt: string[], offsetMinutes: number): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const ts of completedAt) {
    const ms = Date.parse(ts);
    if (Number.isNaN(ms)) continue;                  // a malformed row must not become "NaN-aN-aN"
    const key = localDateKey(ms, offsetMinutes);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}`, "src/lib/activity.ts"),
        p("`Date` đã dịch không phải là \"giờ ở Việt Nam\" - nó là một mẹo để đọc các trường lịch cục bộ bằng các phương thức UTC. Hãy giữ nó bên trong một helper, đặt tên theo thứ nó trả về, và đừng bao giờ truyền giá trị đã dịch đi đâu khác."),

        challenge("chal_quiz_aad_231"),

        h2("4. Các edge case cần liệt kê trước khi prompt"),
        p("Phần lớn edge case thuộc về một danh sách ngắn các nhóm. Hãy duyệt qua nó với mọi hàm nhận một tập hợp hoặc một thời điểm, và biến mỗi nhóm áp dụng được thành ít nhất một bài kiểm thử:"),
        bullets([
            "**Rỗng và một.** Không có phần tử nào, đúng một phần tử. Để ý những giá trị chỉ có nghĩa khi có dữ liệu: `Math.max()` của không gì cả là `-Infinity`, trung bình của không gì cả là `NaN`, và một vòng lặp bắt đầu với `current = 1` khẳng định một chuỗi bằng 1 cho người chưa học gì.",
            "**Trùng lặp.** Hai bài học trong một ngày, cùng một sự kiện được gửi hai lần do thử lại, cùng một timestamp hai lần.",
            "**Thứ tự.** Input chưa sắp xếp, input đảo ngược, giá trị bằng nhau. Nếu code cần dữ liệu đã sắp xếp, hãy sắp xếp bên trong, hoặc để kiểu dữ liệu nói rõ điều đó.",
            "**Ranh giới.** Một giây trước và sau nửa đêm theo giờ địa phương; ngày đầu và ngày cuối của tháng và của năm; 29 tháng 2; đầu mút bao gồm hay không bao gồm (`>=` hay `>`). Với múi giờ: một độ lệch dương và một độ lệch âm, một độ lệch nửa giờ (+05:30), và các cực trị (-12:00, +14:00).",
            "**\"Bây giờ\".** Trước sự kiện đầu tiên hôm nay, đúng nửa đêm, sau khi khoảng thời gian đã kết thúc. Hãy truyền `now` vào như một tham số để bài kiểm thử chọn được nó.",
            "**Input không hợp lệ.** Chuỗi rỗng, ngày sai định dạng, giá trị ngoài khoảng. Hãy quyết định: bỏ qua, từ chối hay báo lỗi - và kiểm thử quyết định đó.",
            "**Input lớn.** Hàng nghìn hàng thay vì năm (mục 6).",
        ]),
        p("Rồi đưa danh sách vào yêu cầu, dưới dạng bài kiểm thử hoặc quy tắc, và yêu cầu bài kiểm thử trước. Một phiên bản cho bộ đếm chuỗi:"),
        code("text", `
Write computeStreaks(completedAt, offsetMinutes, now) in TypeScript.
A day is the learner's local calendar day at UTC + offsetMinutes.
Write the Vitest tests first, one per case, with expected values from these rules:
- no completions; only malformed timestamps (ignored)
- two lessons on the same local day count once
- input in random order
- 23:59:59 and 00:00:00 local are consecutive days; the same pair in UTC may not be
- offsets +420, -300, +330, -720, +840
- the current streak is kept until the end of today if the last lesson was yesterday
- 29 February 2028 and 31 December inside one streak
- 5000 timestamps in under 100 ms
Do not use the machine's time zone or Intl. Show me the tests before the code.`, "prompt"),
        p("Đọc bài kiểm thử trước code là phần rẻ của việc review: bạn có thể nhẩm đối chiếu giá trị mong đợi với các quy tắc, dễ hơn nhiều so với tìm một trường hợp bị thiếu trong một vòng lặp."),

        h2("5. Khi nào nên ngừng prompt và tự viết"),
        p("Đôi khi vòng lặp diễn ra thế này: một bài kiểm thử thất bại, bạn dán lỗi vào, trợ lý sửa trường hợp đó và làm hỏng trường hợp khác, bạn dán tiếp, và lỗi đầu tiên quay lại. Mỗi câu trả lời đều hợp lý ở cục bộ còn tổng thể thì không hội tụ. Dấu hiệu cho thấy đã đến lúc ngừng prompt:"),
        bullets([
            "**Cùng một nhóm bug quay lại** lần thứ ba - ở đây, ngày lại được tính theo UTC sau khi bạn đã yêu cầu ngày cục bộ.",
            "**Các bản sửa là trường hợp đặc biệt.** `if (gap === 0) continue`, rồi `if (gap < 2 && sameDay)`, rồi một phép kiểm tra cho nửa đêm: vá víu trên một mô hình sai thay vì một mô hình đúng.",
            "**Bạn không tự phát biểu được quy tắc.** Nếu bạn không viết nổi định nghĩa \"chuỗi hiện tại\" trong một câu, trợ lý đang đoán cả spec lẫn code.",
        ]),
        p("Khi đó hãy tự tay làm phần cần đến phán đoán: viết các định nghĩa (một ngày là gì, khi nào hai ngày liên tiếp, khi nào một chuỗi còn hiện hành) và một helper mã hóa chúng - ví dụ, một hàm biến một thời điểm thành số thứ tự ngày dạng số nguyên, để \"liên tiếp\" trở thành `previous + 1` và tháng với năm nhuận biến mất. Khi quy tắc cốt lõi đã được viết và kiểm thử, việc nhờ trợ lý viết phần vòng lặp còn lại lại an toàn: bài kiểm thử quyết định."),

        h2("6. Input lớn: edge case không ai demo"),
        p("Một buổi demo có năm hàng; một người học đã học ba năm có hàng nghìn, và một báo cáo admin chạy qua mọi người học. Ba thứ hỏng trước tiên:"),
        bullets([
            "**Vòng lặp bậc hai.** `days.includes(d)` hay `indexOf` bên trong một vòng lặp qua chính mảng đó là O(n^2): vô hình ở 50 hàng, chậm ở 50.000. Một `Set` làm mỗi lần tra cứu rẻ đi.",
            "**Giới hạn đối số.** `Math.max(...values)` truyền từng phần tử như một đối số của hàm. Với vài trăm nghìn giá trị, nó có thể ném `RangeError: Maximum call stack size exceeded` (giới hạn tùy engine). Hãy dùng vòng lặp hoặc `reduce`.",
            "**Thứ tự sắp xếp mặc định.** `[9, 10, 100].sort()` trả về `[10, 100, 9]`, vì mặc định so sánh như chuỗi. Sắp xếp số, kể cả số thứ tự ngày hay timestamp, cần `(a, b) => a - b`.",
        ]),
        p("Hãy kiểm thử với một input lớn được sinh ra và một giới hạn thời gian, không chỉ với fixture bạn viết tay. Các ca kiểm thử ẩn của bài tập làm đúng như vậy."),

        h2("7. Bài tập: chuỗi ngày học không gãy vì múi giờ"),
        p("Viết `computeStreaks(completedAt, offsetMinutes, now)` cho trang hồ sơ. Bạn có thể dùng một trợ lý AI - đưa cho nó các quy tắc và edge case ở trên - và các ca kiểm thử ẩn quyết định. Chúng bao phủ mọi nhóm ở mục 4, gồm các độ lệch ở cả hai phía của UTC, input theo thứ tự ngẫu nhiên có trùng lặp, \"hôm nay chưa học\", 29 tháng 2 năm 2028 và một lịch sử vài nghìn lần hoàn thành."),
        challenge("chal_coding_aad_232"),

        h2("8. Cách kiểm chứng"),
        bullets([
            "**Bài kiểm thử dạng bảng cho mỗi nhóm edge case**, với giá trị mong đợi dạng literal tính ra từ các quy tắc (bài 2.2), không phải từ code.",
            "**Bất biến phải đúng với mọi input.** Xáo trộn các timestamp không đổi kết quả. Lặp mỗi timestamp hai lần không đổi kết quả. `current` không bao giờ lớn hơn `longest`. Thêm một lần hoàn thành vào một ngày mới không bao giờ làm giảm `longest`.",
            "**Input tương đương.** Cùng các thời điểm được viết với `Z` hoặc với độ lệch của người học cho cùng kết quả. Một người học ở +07:00 hoàn thành lúc 06:30 giờ địa phương cho cùng chuỗi với một người học ở +00:00 hoàn thành lúc 06:30 UTC.",
            "**Đồng hồ cố định.** `now` là một tham số, nên một bài kiểm thử có thể đặt ở một giây trước và sau nửa đêm. Code gọi `Date.now()` bên trong thì không kiểm thử được ở ranh giới.",
            "**Dữ liệu production, một cách an toàn.** Tính lại chuỗi cho một mẫu người học thật từ một read replica hoặc một bản export và so với thứ trang hồ sơ đang hiển thị; điều tra mọi khác biệt trước khi ship.",
        ]),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Ngày lịch theo UTC hoặc theo múi giờ của server.** Cách nhận ra: `toISOString().slice(0, 10)`, `toDateString()`, `getDate()` trên một timestamp, mà không có múi giờ hay độ lệch nào của người học ở gần đó.",
            "**\"Liên tiếp\" hiểu là \"trong vòng 24 giờ\".** 08:00 thứ Hai và 22:00 thứ Ba là hai ngày liên tiếp cách nhau 38 giờ; 23:00 và 01:00 là hai ngày cách nhau 2 giờ. Cách nhận ra: phép trừ timestamp được so sánh với `86_400_000`.",
            "**Giá trị khởi tạo khẳng định có dữ liệu.** `let longest = 1`, `Math.max(...[])`. Cách nhận ra: chạy hàm với một mảng rỗng trước khi đọc nó.",
            "**Tin vào thứ tự input.** Cách nhận ra: các phép so sánh với `items[i - 1]` mà không có sắp xếp trong cùng hàm.",
            "**Chỉ kiểm thử với dữ liệu demo.** Cách nhận ra: mọi fixture đều là một sự kiện mỗi ngày, đã sắp xếp, cùng một giờ, theo UTC.",
        ]),

        h2("10. Tóm tắt"),
        numbered([
            "Code được sinh ra khớp với các ví dụ nó thấy. Hãy tự liệt kê các edge case - rỗng, trùng lặp, thứ tự, ranh giới và độ lệch múi giờ, \"bây giờ\", input không hợp lệ và input lớn - và đưa chúng cho trợ lý dưới dạng bài kiểm thử trước khi có code.",
            "Một ngày lịch chỉ tồn tại trong một múi giờ: dùng múi giờ của người học, đừng bao giờ dùng của server hay của runner. Với độ lệch cố định, dịch thời điểm rồi đếm số ngày nguyên; với múi giờ thật, dùng Intl hoặc một thư viện.",
            "Khi trợ lý cứ sửa một trường hợp lại làm hỏng trường hợp khác, hãy ngừng prompt: tự viết các định nghĩa và helper cốt lõi, và để bài kiểm thử quyết định phần còn lại.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "MDN Web Docs: Date.parse(), Date.prototype.toISOString() và định dạng chuỗi ngày giờ (date time string format) - developer.mozilla.org",
            "MDN Web Docs: Intl.DateTimeFormat (tùy chọn timeZone) và Array.prototype.sort() (thứ tự sắp xếp mặc định)",
            "Claude Code overview (đưa cho agent bài kiểm thử để chạy trong lúc làm việc) - code.claude.com/docs/en/overview",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Tìm một hàm trong dự án của bạn đếm hoặc gom nhóm theo ngày, tuần hay tháng. Ghi lại nó dùng múi giờ của ai và kiểm tra điều đó trong code. Rồi viết ba bài kiểm thử từ mục 4 mà nó chưa có - một trường hợp trùng lặp, một ranh giới một giây ở mỗi phía của nửa đêm theo giờ địa phương, và một input rỗng - và xem bài nào thất bại. Nếu một trợ lý đã viết hàm đó, hãy đưa nó các bài kiểm thử đang thất bại và đánh giá xem bản sửa của nó thay đổi mô hình hay chỉ thêm một trường hợp đặc biệt."),
    ],
});
