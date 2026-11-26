// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Benchmark hợp lệ: môi trường, dữ liệu & think time",
    description:
        "Một benchmark trên staging nói bảng xếp hạng mới có p95 là 18 ms ở 300 req/s; vào ngày thi production cho thấy 2,4 s. Phép tính không có gì sai - benchmark đã đo một hệ thống khác. Bạn sẽ học năm mối đe dọa đối với tính hợp lệ của một benchmark (môi trường, kích thước và phân phối dữ liệu, cache, think time và nhịp gửi, mô hình tải đóng so với mở), cách nhận ra từng cái trong một báo cáo, và cách viết một bài kiểm thử tải có các con số chuyển được sang production.",

    scenario: {
        role: "Kỹ sư QA / hiệu năng review một benchmark trước ngày thi, nền tảng học CodeDev",
        problem:
            "Báo cáo benchmark BM-0907 cho GET /api/leaderboard mới viết \"1.000 người học đồng thời, 300 req/s, p95 18 ms, 0 lỗi\" và khuyến nghị không cần làm gì thêm. Trong kỳ thi đầu tiên sau release, p95 của bảng xếp hạng trên production là 2,4 s trong 40 phút cao điểm, trong khi bài nộp đến ở mức khoảng 260 mỗi giây. Team muốn biết làm sao một benchmark được chạy cẩn thận lại có thể sai tới 130 lần, và benchmark tiếp theo phải làm khác đi điều gì.",
    },

    content: [
        h2("1. Sự cố: benchmark của một hệ thống khác"),
        p("BM-0907 không hề cẩu thả. Nó chạy 10 phút, loại bỏ warm-up, dùng build release, và các con số của nó nhất quán với nhau. Đây là phần thiết lập của nó, đặt cạnh những gì production trông ra sao vào ngày thi:"),
        code("text", `
                     BM-0907 (staging)                     production, exam day
build                release 2026.10.30                    release 2026.10.30
instances            1 API (4 vCPU), PostgreSQL 18         6 API (4 vCPU), PostgreSQL 18
data                 500 users, 3 courses,                 1.2M users, 340 courses,
                     4,200 submissions                     61M submissions
requests             GET /api/leaderboard?courseId=42      leaderboard of ~120 courses,
                     (same course every time)              biggest course 41,000 learners
other traffic        none                                  ~260 submissions/s writing to the
                                                           same tables
load generator       k6 on the API's VM                    -
load model           1,000 VUs, sleep(3.3), closed loop    learners arrive on their own
result               p95 18 ms at 300 req/s                p95 2.4 s`, "BM-0907 vs exam day"),
        p("Mỗi hàng là một cách để benchmark đo một thứ khác với câu hỏi nó được giao. Câu hỏi là \"bảng xếp hạng có trụ được vào ngày thi không?\" Benchmark đã trả lời \"bảng xếp hạng của một khóa học tí hon, được phục vụ từ bộ nhớ, không có thao tác ghi, bởi một máy đồng thời cũng đang tạo tải, thì nhanh đến đâu?\" - rất nhanh, hóa ra là vậy."),

        h2("2. Đọc bằng chứng: database đã thấy gì"),
        p("Hai truy vấn trên mỗi database kể gần hết câu chuyện. Truy vấn đầu cho thấy bao nhiêu phần dữ liệu được đọc từ bộ nhớ; truy vấn thứ hai cho thấy plan của truy vấn bảng xếp hạng cho khóa học có nhiều người học nhất:"),
        code("sql", `
-- share of block reads served from shared buffers, per database
SELECT datname, blks_hit, blks_read,
       round(100.0 * blks_hit / nullif(blks_hit + blks_read, 0), 2) AS hit_pct
FROM pg_stat_database WHERE datname = 'codedev';

-- staging, after BM-0907        hit_pct 100.00
-- production, exam-day peak     hit_pct  91.37`, "buffer hit ratio"),
        code("text", `
staging (course 42: 180 submissions)
  Sort (actual time=0.214..0.231 rows=180)  Sort Method: quicksort  Memory: 41kB
    ->  Index Scan using submissions_course_id_idx on submissions (actual rows=180)
  Execution Time: 0.402 ms

production (course 7: 2.3M submissions, 41,000 learners)
  Sort (actual time=1904.551..2011.207 rows=41000)  Sort Method: external merge  Disk: 61248kB
    ->  HashAggregate (actual rows=41000)
          ->  Bitmap Heap Scan on submissions (actual rows=2311842)
  Execution Time: 2140.882 ms`, "EXPLAIN ANALYZE, leaderboard query, trimmed"),
        p("Trên staging, toàn bộ bộ dữ liệu nằm vừa trong bộ nhớ và mỗi bảng xếp hạng có vài trăm hàng. Trên production, khóa học lớn nhất tổng hợp 2,3 triệu bài nộp, phép sort tràn xuống đĩa, và working set không còn vừa trong cache - trong khi 260 bài nộp mỗi giây vẫn tiếp tục ghi vào cùng bảng đó. Cùng code, cùng loại phần cứng, một hệ thống khác."),

        h2("3. Ý tưởng cốt lõi: năm mối đe dọa đối với tính hợp lệ"),
        p("Một benchmark hợp lệ khi kết quả của nó chuyển được sang tình huống bạn quan tâm. Hãy kiểm tra năm thứ, theo thứ tự này, trước khi bạn đọc bất kỳ con số độ trễ nào."),
        h3("Môi trường"),
        p("Các máy, topology và **mọi thứ khác chạy cùng lúc**. Một API staging không có traffic ghi, một database nằm trên đĩa riêng, một trình tạo tải nằm trên cùng VM với service mà nó đo (nó tranh CPU và đo chính những lần khựng của nó, bài 2.3) - mỗi thứ đều làm thay đổi kết quả. Bài kiểm thử không cần kích thước của production, nhưng nó phải có hình dạng của production: cùng loại instance, cùng pooler, cùng tỷ lệ pha trộn traffic trên các tài nguyên dùng chung, hoặc một lý do được nêu rõ vì sao một khác biệt không quan trọng."),
        h3("Kích thước và phân phối dữ liệu"),
        p("Query plan, phương pháp sort, kích thước index và hành vi của cache đều thay đổi theo lượng dữ liệu. Trung bình là chưa đủ: **độ lệch** của production mới quan trọng. Khóa học trung bình của CodeDev có 5.000 bài nộp; khóa lớn nhất có 2,3 triệu, và ngày thi là lúc khóa lớn nhất bận nhất. Hãy seed staging từ một bản sao thu nhỏ của production (đã gỡ dữ liệu cá nhân) hoặc từ một bộ sinh tái tạo được phân phối đó, không phải một fixture nhỏ cố định."),
        h3("Cache"),
        p("Một cache biến benchmark của hệ thống thành benchmark của cache. Request `courseId=42` 180.000 lần là đo một entry của cache. Hãy lấy tham số request từ một phân phối thực tế (nhiều khóa học, có trọng số như production), cho cache bắt đầu ở trạng thái mà nó sẽ có vào ngày thi - nguội sau một lần deploy, hoặc nóng - và báo cáo tỷ lệ hit cạnh độ trễ, để người đọc thấy hệ thống nào đã được đo."),
        h3("Think time và nhịp gửi"),
        p("Một người dùng ảo không phải là một người học. Một VU không có `sleep()` gửi một request mới ngay khi request trước trả về; một người học đọc trang trong nửa phút. Theo N = X x (R + Z) (bài 4.2), 1.000 VU ở 200 ms gửi 5.000 req/s, trong khi 1.000 người học tải lại trang mỗi 30 s gửi khoảng 33 req/s. Hoặc thêm think time thực tế, có độ dao động để các VU không chuyển động đồng loạt, hoặc - tốt hơn - thôi đếm người dùng và chỉ định **tốc độ request** bạn muốn."),
        h3("Mô hình tải đóng so với mở"),
        p("Trong một mô hình **đóng**, một số lượng VU cố định, mỗi VU chờ câu trả lời rồi mới gửi request tiếp theo: khi server chậm lại, tải chậm lại theo. Trong một mô hình **mở**, request đến ở tốc độ bạn chọn, bất kể server làm gì - giống người học lúc bắt đầu một kỳ thi. Một bài kiểm thử đóng che giấu tình trạng quá tải, vì nó không bao giờ gửi nhiều hơn mức hệ thống trả lời được; một bài kiểm thử mở cho thấy hàng đợi và các lỗi mà những lượt đến thật sẽ gây ra. Trong k6, `constant-vus` và `ramping-vus` là đóng còn `constant-arrival-rate` và `ramping-arrival-rate` là mở; wrk2 giữ một tốc độ không đổi bằng `-R`; user của Locust mặc định là đóng (hãy kiểm tra tài liệu hiện hành của công cụ bạn dùng)."),
        callout("info", "Khi nào một benchmark nhỏ hoặc đóng là ổn",
            "Không phải benchmark nào cũng phải trông giống ngày thi. Một micro-benchmark so sánh hai cách cài đặt của hàm xếp hạng trên một bộ dữ liệu cố định là hợp lệ cho câu hỏi đó: cách cài đặt nào nhanh hơn, khi mọi thứ khác như nhau. Một mô hình đóng là đúng cho một hệ thống mà người dùng của nó thực sự chờ từng câu trả lời, chẳng hạn một batch job với số worker cố định. Tính hợp lệ gắn với câu hỏi: hãy viết nó ở đầu báo cáo, và năm phép kiểm tra sẽ suy ra từ đó."),

        challenge("chal_quiz_qpr_431"),

        h2("4. Ví dụ chi tiết: một benchmark trả lời câu hỏi của ngày thi"),
        p("Team viết benchmark tiếp theo bằng cách đi ngược từ câu hỏi. Trước hết là tải: vào ngày thi, bảng xếp hạng được làm mới một lần sau mỗi bài nộp (trang kết quả hiển thị nó) và được người học tải lại khoảng mỗi 30 s. Tải thiết kế là 408 bài nộp/s; kỳ thi gần nhất có 3.700 người học ở mức đỉnh 262 bài nộp/s. Một script nhỏ biến những điều đó thành tốc độ thay vì số VU:"),
        code("python", `
import math

DESIGN_SUBMIT_RPS = 408
LAST_EXAM_LEARNERS, LAST_EXAM_PEAK_RPS = 3_700, 262
RELOAD_EVERY_S = 30

# learners scale with submissions; each submit refreshes the leaderboard once
learners = LAST_EXAM_LEARNERS * DESIGN_SUBMIT_RPS / LAST_EXAM_PEAK_RPS
leaderboard_rps = DESIGN_SUBMIT_RPS + learners / RELOAD_EVERY_S
print(f"learners at design load: {learners:,.0f}")
print(f"leaderboard arrival rate: {leaderboard_rps:.0f} req/s")

# what the old closed-loop script really sent: N / (R + Z)
vus, mean_latency_s, think_s = 1_000, 0.01, 3.3
print(f"BM-0907 closed loop: {vus / (mean_latency_s + think_s):,.0f} req/s from {vus:,} VUs")`, "exam_day_rates.py"),
        code("bash", `
$ python3 exam_day_rates.py
learners at design load: 5,762
leaderboard arrival rate: 600 req/s
BM-0907 closed loop: 302 req/s from 1,000 VUs`, "terminal"),
        p("BM-0907 chỉ đưa vào khoảng một nửa tốc độ thiết kế của bảng xếp hạng, và hoàn toàn không có bài nộp nào. Tiếp theo là script k6: hai scenario theo mô hình mở chạy cùng nhau, để bảng xếp hạng tranh cùng một database với việc nộp bài, và id khóa học được lấy theo trọng số của production thay vì một id cố định:"),
        code("javascript", `
import http from "k6/http";
import { SharedArray } from "k6/data";

// [{ "courseId": 7, "weight": 0.181 }, ...] exported from production, cumulative weights added below
const courses = new SharedArray("courses", () => {
  let total = 0;
  return JSON.parse(open("./course_weights.json")).map((c) => ({ ...c, upTo: (total += c.weight) }));
});

function pickCourse() {
  const r = Math.random() * courses[courses.length - 1].upTo;
  return courses.find((c) => r < c.upTo).courseId;
}

export const options = {
  scenarios: {
    leaderboard: { executor: "constant-arrival-rate", rate: 600, timeUnit: "1s", duration: "20m",
                   preAllocatedVUs: 300, maxVUs: 2000, exec: "leaderboard" },
    submissions: { executor: "constant-arrival-rate", rate: 408, timeUnit: "1s", duration: "20m",
                   preAllocatedVUs: 400, maxVUs: 3000, exec: "submit" },
  },
};

export function leaderboard() {
  http.get(\`\${__ENV.BASE}/api/leaderboard?courseId=\${pickCourse()}\`, { tags: { name: "leaderboard" } });
}

export function submit() {
  // body built from recorded submissions of the biggest courses; omitted here
}`, "exam-day.js"),
        p("Phần còn lại của thiết lập là một danh sách, được viết vào báo cáo trước lần chạy:"),
        bullets([
            "**Môi trường:** 6 instance API như trên production, PgBouncer đứng trước PostgreSQL như trên production, trình tạo tải trên máy riêng trong cùng region, CPU của nó được ghi lại.",
            "**Dữ liệu:** một bản sao thu nhỏ của production (dữ liệu cá nhân đã được thay thế), 61 triệu bài nộp, cùng độ lệch: khóa học lớn nhất có 41.000 người học.",
            "**Cache:** cache của bảng xếp hạng được flush và database được khởi động lại 10 phút trước lần chạy, như sau lần deploy của ngày thi; 5 phút đầu được báo cáo riêng là warm-up (bài 3.1).",
            "**Tải:** mô hình mở, 600 lượt đọc bảng xếp hạng/s và 408 bài nộp/s cùng lúc, 20 phút ở tải thiết kế.",
            "**Câu hỏi:** bảng xếp hạng có đạt p95 300 ms ở tải thiết kế của ngày thi, khi việc nộp bài đang chạy, hay không?",
        ]),

        h2("5. Cách kiểm chứng một benchmark là hợp lệ"),
        bullets([
            "**So sánh các dấu vân tay với production.** Tỷ lệ hit của buffer (pg_stat_database), tỷ lệ hit của cache ứng dụng, số hàng mỗi khóa học của khóa bận nhất, query plan của truy vấn nóng (EXPLAIN trên dữ liệu kiểm thử và trên một replica của production). Nếu một dấu vân tay khác nhiều, benchmark đã đo một hệ thống khác.",
            "**Kiểm tra rằng tải đã được gửi đủ.** Trong một mô hình mở, k6 báo dropped_iterations khi nó không có VU rảnh để bắt đầu một request đúng giờ; giá trị đó phải bằng 0, nếu không thì bài kiểm thử đã gửi ít hơn mức nó nói. Ghi lại CPU của trình tạo tải: trên khoảng 80%, các số đo thời gian của nó là đáng ngờ.",
            "**Kiểm tra tốc độ request, không phải số người dùng.** Thông lượng tính từ số request thô trên window ổn định (bài 2.2) phải khớp với tốc độ bạn đã thiết kế. Một báo cáo chỉ nói \"1.000 người dùng\" là chưa cho bạn biết tải.",
            "**Chạy lại và so sánh với nhiễu.** Hai lần chạy của cùng một thiết lập phải khớp nhau trong phạm vi độ dao động A/A (bài 4.1); nếu không, có thứ gì đó trong môi trường chưa được kiểm soát.",
            "**Khép vòng sau sự kiện.** Sau ngày thi, so sánh p95 và các tỷ lệ hit của production với của benchmark. Một khoảng chênh là một phát hiện về benchmark, và benchmark tiếp theo nên sửa nó.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Một database cỡ fixture.** Cách nhận ra: bộ dữ liệu của benchmark nằm vừa trong vài megabyte, hoặc key bận nhất có vài trăm hàng thay vì hàng triệu. Cách sửa: lượng dữ liệu và độ lệch giống production.",
            "**Một key nóng duy nhất.** Cách nhận ra: script dùng một id hằng số, hoặc các id từ một danh sách tí hon, và tỷ lệ hit của cache gần 100%. Cách sửa: lấy id theo phân phối của production và báo cáo tỷ lệ hit.",
            "**Gọi VU là người dùng.** Cách nhận ra: không có sleep() trong script và tiêu đề ghi \"người dùng đồng thời\". Cách sửa: think time thực tế, hoặc một tốc độ đến.",
            "**Một mô hình đóng cho traffic mở.** Cách nhận ra: thông lượng giảm đúng lúc độ trễ tăng, và tỷ lệ lỗi giữ ở 0% trong một đợt chậm lại. Cách sửa: một executor arrival-rate, và theo dõi dropped iterations cùng các hàng đợi.",
            "**Trình tạo tải nằm trên hệ thống được kiểm thử.** Cách nhận ra: k6 và API chung một host, hoặc CPU của trình tạo tải trên 80%. Cách sửa: một máy tạo tải riêng, với các metric của nó trong báo cáo.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Một benchmark chỉ hợp lệ cho một câu hỏi. Hãy viết câu hỏi trước; môi trường, dữ liệu, cache, think time và mô hình tải suy ra từ đó.",
            "Phần lớn benchmark không hợp lệ đều nhỏ, nóng và đóng: dữ liệu tí hon, một key đã được cache, các VU không có think time và chậm lại theo server. Mỗi thứ đều làm hệ thống trông nhanh hơn thực tế sau này.",
            "Chứng minh tính hợp lệ bằng các dấu vân tay bạn so sánh được với production - các tỷ lệ hit, plan, key bận nhất, tốc độ request thực gửi - và kiểm tra lại chúng sau sự kiện thật.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Grafana k6: scenarios and executors (constant-vus, constant-arrival-rate), dropped_iterations - grafana.com/docs/k6/latest/ (kiểm tra phiên bản của bạn)",
            "Gil Tene, wrk2: a constant-throughput HTTP load generator - github.com/giltene/wrk2",
            "Bianca Schroeder, Adam Wierman, Mor Harchol-Balter, \"Open Versus Closed: A Cautionary Tale\", NSDI 2006.",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy báo cáo benchmark gần nhất mà team bạn đã dựa vào và điền bảng ở mục 1 cho nó: môi trường, dữ liệu, tham số request, traffic khác, trình tạo tải, mô hình tải - đặt cạnh production. Đánh dấu mọi hàng mà hai bên khác nhau và viết, cho từng hàng, nó làm kết quả lạc quan hay bi quan. Sau đó viết lại tiêu đề của báo cáo thành câu hỏi mà nó thực sự đã trả lời."),
    ],
});
