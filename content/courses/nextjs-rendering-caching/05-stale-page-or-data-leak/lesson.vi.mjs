// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Trang cũ hay rò rỉ dữ liệu? Trang chủ hiển thị tiến độ của người khác",
    description:
        "Sáng hôm sau một release cache Trang chủ, người học báo rằng họ thấy tên, số bài học và chuỗi ngày học của một người học khác, rồi mọi thứ tự trở lại bình thường sau một phút. Hãy xử lý sự cố như kỹ sư trực: đọc ticket hỗ trợ, response header, hàm dữ liệu được cache và dòng thời gian, đưa ra giả thuyết, loại trừ khả năng nhầm session ở phần xác thực và khả năng trang cũ, sửa cả hai lớp cache mà không mất cache công khai của khóa học, và chứng minh bằng một bài kiểm thử cho hai người học đi qua một CDN.",

    scenario: {
        role: "Lập trình viên full-stack đang trực, nền tảng học CodeDev",
        problem:
            "Thứ Ba 09:12. Bộ phận hỗ trợ chuyển tiếp ticket #5120 từ người học Lan: \"Trang chủ của tôi ghi Chào mừng trở lại, Minh, với 41 bài học đã xong và chuỗi 19 ngày học. Tôi mới học 3 bài.\" Hai ticket nữa đến trong vòng một giờ. Release thứ Hai đã cache truy vấn Trang chủ trên server và thêm một header Cache-Control vào route /api/dashboard để CDN có thể hấp thụ đỉnh lưu lượng lúc 09:00. Một người trong kênh sự cố nói có lẽ là do lần chỉnh sửa khóa học của giảng viên lúc 08:55 làm hiện ra trang cũ; người khác lại nghi thư viện session mới.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là tình huống của khóa học. Nó trông như một bug cache, và đúng là vậy, nhưng nó cũng là một **sự cố dữ liệu cá nhân**: tên và tiến độ học đã bị hiển thị cho sai người. Điều đó thay đổi thứ tự công việc. Trước tiên chặn việc lộ dữ liệu, sau đó tìm nguyên nhân bằng bằng chứng, rồi sửa theo cách bạn chứng minh được, và cuối cùng ghi lại ai đã bị ảnh hưởng."),
        p("Release thứ Hai gồm hai pull request nhỏ, mỗi cái đều trông hợp lý khi review:"),
        code("text", `
PR #611  dashboard: cache the expensive progress query          (lib/dashboard.ts, +3 -1)
PR #612  api: let the CDN absorb dashboard traffic at 09:00     (app/api/dashboard/route.ts, +1 -1)
Deploy   2026.10.26-2, Monday 17:40`, "release notes"),
        p("Trước khi đọc code, hãy kìm lại mong muốn sửa nó ngay. Câu hỏi trong tiêu đề mới là câu hỏi thật: đây là một trang **cũ** (dữ liệu đúng người học, nhưng đã cũ) hay một vụ **rò rỉ** (dữ liệu của một người học khác)? Chúng có nguyên nhân khác nhau và cách sửa khác nhau, và bằng chứng sẽ quyết định."),

        h2("2. Bộ bằng chứng"),
        p("Bốn bằng chứng đã được thu thập trong hai mươi phút đầu. Bài trắc nghiệm bên dưới gọi chúng theo chữ cái."),
        h3("A. Ticket hỗ trợ"),
        code("text", `
#5120  Tue 09:12  Lan (u_2041)
  "My dashboard says Welcome back, Minh, with 41 lessons done and a 19-day streak.
   I have done 3 lessons. The name in the top bar is still mine. After about a minute
   it went back to normal."
#5124  Tue 09:20  Thu (u_3307)
  "For a moment my dashboard showed someone else's streak, then it was mine again."
#5131  Tue 09:36  An (u_1876)
  "Dashboard shows Minh's progress, not mine."`, "support queue"),
        h3("B. Response header, hai người học, cách nhau một phút"),
        code("text", `
$ curl -sI https://app.codedev.test/api/dashboard -H "cookie: session=<Lan's session>"
HTTP/2 200
content-type: application/json
cache-control: public, s-maxage=60
age: 37
x-cache: HIT
etag: "d-41-19-8f2a"

$ curl -sI https://app.codedev.test/api/dashboard -H "cookie: session=<Thu's session>"
HTTP/2 200
content-type: application/json
cache-control: public, s-maxage=60
age: 38
x-cache: HIT
etag: "d-41-19-8f2a"

$ curl -s https://app.codedev.test/api/me -H "cookie: session=<Lan's session>" -D -
cache-control: private, no-store
x-cache: MISS
{"id":"u_2041","name":"Lan"}`, "Tue 09:15, from the on-call laptop"),
        h3("C. Hàm dữ liệu và route handler"),
        code("typescript", `
// lib/dashboard.ts (PR #611)
import { cached } from "@/lib/cache";            // the team's wrapper: cached(key, ttlSeconds, load)

export async function getDashboard() {
  const session = await getSession();             // reads the session cookie
  return cached("dashboard", 60, () => db.dashboardFor(session.userId));
}

// app/api/dashboard/route.ts (PR #612)
export async function GET() {
  const session = await getSession();
  if (!session) {
    return Response.json({ error: "sign in" }, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  }
  return Response.json(await getDashboard(), {
    headers: { "Cache-Control": "public, s-maxage=60" },
  });
}`, "release 2026.10.26-2"),
        h3("D. Dòng thời gian"),
        code("text", `
Mon 17:40  deploy 2026.10.26-2 (PR #611, PR #612)
Mon 17:41  origin requests to /api/dashboard drop from ~1,900/min to ~30/min
Tue 08:55  instructor publishes an edit to "SQL Basics" (typo in a lesson title)
Tue 09:12  ticket #5120
Tue 09:20  ticket #5124
Tue 09:34  on-call purges /api/dashboard at the CDN and adds a CDN rule: BYPASS /api/dashboard
Tue 09:36  ticket #5131
Tue 09:40  auth log, 09:30-09:40: every /api/dashboard request authenticated as the user of its
           own session cookie; 0 session errors, 0 token refresh failures`, "incident timeline"),

        h2("3. Đọc bằng chứng"),
        p("Đọc mỗi bằng chứng để xem nó **cho thấy** điều gì, không phải điều bạn mong đợi. Mỗi bằng chứng một dòng:"),
        bullets([
            "**A** nói rằng dữ liệu sai thuộc về **một người học khác** (tên, số bài học và chuỗi ngày học của Minh), kéo dài khoảng một phút, rồi tự sửa. Tên của chính Lan trên thanh trên cùng vẫn đúng.",
            "**B** cho thấy hai session khác nhau nhận **cùng một** response đã lưu: cùng etag, `age` là 37 và 38 giây, và `x-cache: HIT`. Header cho phép điều đó là `public, s-maxage=60`. Trong khi đó `/api/me` với cookie của Lan trả về Lan, từ origin (`private, no-store`, `x-cache: MISS`).",
            "**C** lưu kết quả của `db.dashboardFor(session.userId)` dưới key `\"dashboard\"`. User id là một đầu vào của kết quả, nhưng nó được đọc bên trong closure và không nằm trong key: người học đầu tiên có request điền vào mục cache sẽ được phục vụ cho mọi người học trong 60 giây.",
            "**D** đặt điểm bắt đầu của vấn đề ở lần deploy thứ Hai (lưu lượng tới origin giảm mạnh là do CDN phục vụ gần như mọi thứ), trước lần chỉnh sửa khóa học lúc 08:55 khá lâu. Ticket #5131 đến **sau** khi CDN bị bỏ qua lúc 09:34. Log xác thực không cho thấy vấn đề gì về session.",
        ]),
        p("Hãy để ý điểm chung của 60 giây trong A: `s-maxage=60` trong header và `60` trong `cached(...)`. Cả hai lớp đều quên mục của chúng sau một phút, đó là lý do bug \"tự sửa\" và vì sao nó dễ bị bỏ qua đến vậy."),

        h2("4. Giả thuyết: hai cache, và không cái nào biết về người dùng"),
        p("Sắp xếp các dữ kiện theo thứ tự. Hai cache nằm giữa Lan và database, và mỗi cache dựng key riêng của nó:"),
        numbered([
            "Minh mở Trang chủ đầu tiên sau khi mục cache hết hạn. CDN không có gì cho `/api/dashboard`, nên nó chuyển tiếp request (MISS).",
            "Route handler gọi `getDashboard()`. Data cache không có gì dưới `\"dashboard\"`, nên nó tải Trang chủ của Minh và lưu dưới `\"dashboard\"` trong 60 s.",
            "Response đi ra với `public, s-maxage=60`. CDN tạo key cho nó theo URL, `/api/dashboard`, thứ giống nhau với mọi người học, và lưu nó trong 60 s.",
            "Lan mở Trang chủ. Cùng URL, nên CDN trả lời bằng response đã lưu của Minh (HIT, B) mà không hỏi server.",
            "Sau khi CDN bị bỏ qua (D, 09:34), request của An tới được server, nhưng data cache trả lời bằng bất cứ thứ gì đang lưu dưới `\"dashboard\"`: vẫn là dữ liệu của một người học khác (#5131).",
        ]),
        p("Một giả thuyết tốt giải thích **toàn bộ** bằng chứng: dữ liệu của một người học khác (A), etag dùng chung và HIT (B), key không có người dùng (C), điểm bắt đầu ở lần deploy thứ Hai, việc tự lành sau một phút và vụ rò rỉ tiếp diễn sau khi bỏ qua CDN (D). Giả thuyết này làm được, và nó dự đoán một điều bạn có thể kiểm tra: chỉ purge CDN sẽ không chặn được rò rỉ."),
        h3("Loại trừ những giả thuyết sai đầy cám dỗ"),
        p("Hai cách giải thích khác xuất hiện trong kênh sự cố. Hãy đối chiếu chúng với bằng chứng trước khi có ai hành động theo:"),
        bullets([
            "**\"Nhầm session ở phần xác thực: Lan đã đăng nhập dưới tên Minh.\"** Khi đó `/api/me` cũng sẽ trả về Minh, và thanh trên cùng sẽ ghi Minh. B cho thấy `/api/me` trả về Lan từ origin, và D cho thấy mọi request đều được xác thực đúng là người dùng của cookie của chính nó. Session đúng; dữ liệu được phục vụ cho session đó mới sai. Rollback thư viện session sẽ không thay đổi gì.",
            "**\"Trang cũ sau lần chỉnh sửa khóa học lúc 08:55.\"** Cũ nghĩa là dữ liệu của **đúng** người học, nhưng **đã cũ**: số bài học của hôm qua, tiêu đề khóa học cũ. A cho thấy dữ liệu của **một người học khác**. D cho thấy vấn đề bắt đầu từ thứ Hai lúc 17:40, không phải lúc 08:55. Và gọi `revalidatePath(\"/dashboard\")` sau mỗi lần cập nhật tiến độ chỉ làm trống mục dùng chung để người học tiếp theo điền lại nó: nó sẽ khiến vụ rò rỉ xoay vòng nhanh hơn.",
            "**\"CDN bị hỏng: lẽ ra nó phải giữ một bản cho mỗi cookie.\"** CDN đã làm đúng những gì header bảo. `public` cho phép rõ ràng các cache dùng chung lưu response, và URL là key. Cookie chỉ là một phần trong key của cache dùng chung khi response nêu tên nó trong `Vary`, và nhiều CDN coi `Vary: Cookie` là \"đừng cache\" hoặc bỏ qua nó.",
        ]),
        callout("warning", "Cũ hay rò rỉ, trong một câu hỏi",
            "Hãy hỏi: đây là dữ liệu của ai? Nếu là dữ liệu của đúng người dùng từ trước đó, bạn có một vấn đề về độ mới (TTL, revalidation: bài 2.3 và 3.1). Nếu nó thuộc về người khác, bạn có một vấn đề về key và một sự cố dữ liệu cá nhân, bất kể TTL là bao nhiêu. Đừng bao giờ đáp lại một vụ rò rỉ bằng TTL ngắn hơn: một giây Trang chủ của người khác vẫn là rò rỉ."),

        h2("5. Chọn cách sửa"),
        p("Trước hết, chặn việc lộ dữ liệu. Kỹ sư trực đã làm đúng bước đầu tiên lúc 09:34 (purge và bỏ qua ở CDN), và D chứng minh như vậy là chưa đủ. Revert release sẽ gỡ cả hai lớp cùng lúc và là bước khẩn cấp đúng trong lúc chuẩn bị bản sửa thật: revert, rồi sửa tiếp kèm bài kiểm thử. Sau lần deploy đã sửa, hãy purge `/api/dashboard` ở CDN thêm một lần, vì các mục được lưu dưới header cũ vẫn sống cho tới khi hết hạn."),
        p("Sau đó viết các yêu cầu ra trước khi viết code. Một bản sửa phải:"),
        bullets([
            "Chỉ đưa cho mỗi người học Trang chủ của chính họ, dù CDN đứng phía trước hay bị bỏ qua.",
            "Không bao giờ để cache dùng chung lưu một response của Trang chủ (và giữ response 401 cho khách ẩn danh không bị cache).",
            "Giữ cache trên server cho truy vấn Trang chủ, mỗi người học một mục trong 60 giây: truy vấn tốn kém, đó là lý do PR #611 tồn tại.",
            "Giữ danh sách khóa học công khai và được CDN cache: nó giống nhau với mọi người và chiếm phần lớn lưu lượng.",
        ]),
        p("Giờ hãy kiểm tra các bản sửa ứng viên theo danh sách đó, không chỉ theo tiêu chí \"hết ticket\":"),
        bullets([
            "**Chỉ đổi header thành `private`.** CDN ngừng dùng chung, nhưng data cache vẫn phục vụ một mục cho tất cả mọi người. Nó không đạt yêu cầu thứ nhất: đó chính là ticket #5131.",
            "**Đưa người dùng vào key, giữ `public, s-maxage=60`.** Server đã được sửa, CDN vẫn dùng chung theo URL. Nó không đạt hai yêu cầu đầu.",
            "**Bỏ mọi cache khỏi Trang chủ.** Không rò rỉ, nhưng mọi request lại chạy truy vấn tốn kém: nó không đạt yêu cầu thứ ba và phá bỏ lý do của PR #611.",
            "**Đánh dấu mọi response của API là private \"cho an toàn\".** Nó không đạt yêu cầu thứ tư: danh sách khóa học mất cache ở CDN và origin phải gánh toàn bộ lưu lượng danh mục.",
            "**Thêm `Vary: Cookie` và giữ `public`.** Nó phụ thuộc vào CDN: một số bỏ qua nó (rò rỉ tiếp diễn), một số ngừng cache (ổn, nhưng là do tình cờ). Một bản sửa mà độ an toàn phụ thuộc vào hành vi của nhà cung cấp thì không phải bản sửa cho dữ liệu cá nhân.",
        ]),
        p("Bản sửa đáp ứng cả bốn yêu cầu theo đúng bài 2.1: người dùng là một đầu vào của dữ liệu theo từng người dùng, nên nó đi **vào key của data cache**, và response là theo từng người dùng, nên header ghi **`private`** và không cache dùng chung nào giữ nó. Dữ liệu khóa học công khai giữ key và header công khai của nó. Với các API cache riêng của Next.js, quy tắc tương tự cũng áp dụng: đọc session bên ngoài hàm được cache và truyền user id vào dưới dạng tham số (với `\"use cache\"` bạn không đọc được cookie bên trong phạm vi được cache; với `unstable_cache` một biến bị bắt không thuộc key). Hãy xem tài liệu cho phiên bản của bạn. Bạn sẽ thực hiện thay đổi này trong thử thách."),
        callout("info", "Đây cũng là một sự cố dữ liệu cá nhân",
            "Tên và tiến độ học là dữ liệu cá nhân. Hãy giữ lại bằng chứng (log CDN có mốc thời gian, khoảng thời gian bị ảnh hưởng từ thứ Hai 17:40 tới lần deploy đã sửa), xác định dữ liệu của những người học nào có thể đã bị hiển thị, và làm theo quy trình xử lý sự cố của nền tảng để thông báo cho những người phụ trách bảo vệ dữ liệu. Bản sửa chấm dứt việc lộ dữ liệu; nó không chấm dứt sự cố."),

        challenge("chal_quiz_nrc_221"),

        h2("6. Thử thách: hai cache và một đồng hồ giả trong một file"),
        p("Runner không có Next.js và không có CDN, nên file thử thách mang theo những mô hình nhỏ tuân theo cùng các quy tắc như trong sự cố:"),
        bullets([
            "**Một đồng hồ giả** tính bằng giây. Mỗi request trong một bài kiểm thử có một thời điểm `at`.",
            "**Data cache trên server** `cached(key, ttlSeconds, load)`: nó trả về giá trị được lưu dưới key khi giá trị đó còn trẻ hơn TTL, nếu không thì nó gọi `load()` và lưu kết quả.",
            "**Database** đếm số truy vấn của nó, để bài kiểm thử có thể thấy truy vấn Trang chủ có còn được cache hay không.",
            "**Một CDN** đứng trước các route handler. Như phần lớn CDN theo mặc định, nó tạo key cho các mục chỉ theo path và query; cookie session không thuộc key. Nó lưu một response 200 trong `s-maxage` giây trừ khi Cache-Control chứa `private` hoặc `no-store`. Bài kiểm thử có thể bỏ qua nó, giống quy tắc CDN lúc 09:34.",
            "**Runner** phát một danh sách request từ các người học khác nhau và khách ẩn danh, và với mỗi request in ra status, body, việc CDN có phục vụ nó hay không (HIT, MISS hoặc BYPASS) và header Cache-Control, sau đó là số truy vấn database.",
        ]),
        p("Chạy starter trước và đọc output của nó: bạn sẽ thấy Trang chủ của Minh được phục vụ cho Lan, với `cdn HIT`, đúng như trong bằng chứng B. Sau đó thực hiện thay đổi và chạy lại."),
        challenge("chal_coding_nrc_222"),

        h2("7. Cách kiểm chứng bản sửa"),
        p("\"Hết ticket\" không phải là kiểm chứng: bug tự lành mỗi phút. Hãy kiểm chứng từng yêu cầu bằng thứ gì đó so sánh giữa các người học:"),
        bullets([
            "**Một bài kiểm thử hai người học qua một mô hình CDN.** Gửi request Trang chủ dưới danh nghĩa Lan, rồi dưới danh nghĩa Minh vài giây sau, khi có CDN phía trước và khi bỏ qua nó; assert rằng mỗi body thuộc về đúng người học của nó. Trên code của release, bài kiểm thử thất bại ở cả hai chế độ, và mỗi bản sửa nửa vời (chỉ header, chỉ key) thất bại ở một trong hai.",
            "**Một phép kiểm tra chi phí trong cùng bài kiểm thử.** Gửi request Trang chủ của Lan hai lần trong vòng 60 s và assert chỉ có một truy vấn database: bản sửa đã giữ cache trên server. Gửi request danh sách khóa học dưới danh nghĩa ba người truy cập và assert một truy vấn cùng các lần CDN hit: dữ liệu công khai vẫn được dùng chung.",
            "**Header trong production.** `curl -sI` Trang chủ với hai cookie session khác nhau: `cache-control` chứa `private`, `x-cache` không bao giờ là HIT, và etag khác nhau khi tiến độ khác nhau. `curl -sI` danh sách khóa học: vẫn là `public` với `s-maxage`, và HIT ở request thứ hai.",
            "**Log CDN sau lần deploy và purge.** Không có HIT nào cho `/api/dashboard`. Tốc độ request tới origin cho Trang chủ tăng trở lại (từ ~30/phút lên ~1.900/phút) và data cache trên server, không phải CDN, hấp thụ chi phí truy vấn.",
        ]),
        code("typescript", `
// app/api/dashboard/route.test.ts (Vitest)
vi.mock("@/lib/session");

test("two learners never share a dashboard, and no shared cache may store it", async () => {
  vi.mocked(getSession).mockResolvedValueOnce({ userId: "u_2041" }).mockResolvedValueOnce({ userId: "u_7781" });

  const lan = await GET();
  const minh = await GET();

  expect((await lan.json()).name).toBe("Lan");
  expect((await minh.json()).name).toBe("Minh");                 // fails on PR #611: same entry
  expect(lan.headers.get("Cache-Control")).toMatch(/\\bprivate\\b/); // fails on PR #612: public
  expect(lan.headers.get("Cache-Control")).not.toMatch(/s-maxage/);
});`, "route.test.ts"),
        p("Cuối cùng, hãy bịt khe hở đã để nó lọt lên production: một bài kiểm thử như thế này cho mọi route trả về dữ liệu cá nhân, và một mục trong checklist review cho mọi pull request thêm `cached(`, `\"use cache\"`, `unstable_cache` hoặc một header Cache-Control: đây là dữ liệu của ai, và người dùng có nằm trong key không?"),

        h2("8. Lỗi thường gặp trong một sự cố cũ-hay-rò-rỉ"),
        bullets([
            "**Gọi nó là dữ liệu cũ vì nó tự sửa.** Việc tự lành chỉ cho bạn biết có một TTL. Cách nhận ra: hỏi dữ liệu được hiển thị là của ai; dữ liệu của người dùng khác là rò rỉ, bất kể thời gian thế nào.",
            "**Sửa một lớp rồi tuyên bố thắng lợi.** Lần purge CDN lúc 09:34 trông như một bản sửa cho tới ticket #5131. Cách nhận ra: liệt kê mọi cache giữa người dùng và database (trình duyệt, CDN, data cache trên server) và kiểm tra key của từng cái.",
            "**Đổ lỗi cho phần xác thực vì nó liên quan tới người dùng.** Cách nhận ra: so một endpoint không bao giờ được cache (`/api/me`) với endpoint được cache, dùng cùng một cookie. Nếu `/api/me` đúng, session đúng.",
            "**Đáp lại một vụ rò rỉ bằng TTL ngắn hơn hoặc revalidation.** `s-maxage=5` rò rỉ trong năm giây thay vì sáu mươi. Cách nhận ra: một bản sửa được đề xuất chỉ đổi một con số thay vì đổi key hoặc thêm `private`.",
            "**Sửa quá tay bằng cách tắt mọi cache.** Cách nhận ra: biểu đồ tải của database hoặc origin sau lần deploy; dữ liệu công khai lẽ ra vẫn phải được dùng chung.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Cũ là dữ liệu cũ của đúng người dùng; rò rỉ là dữ liệu của người dùng khác. Hãy xác định nó là loại nào từ bằng chứng trước khi chọn cách sửa: rò rỉ là vấn đề về key và là một sự cố dữ liệu cá nhân, không bao giờ là vấn đề TTL.",
            "Mọi cache trên đường đi đều dựng key riêng: data cache trên server từ key bạn viết, CDN từ URL và Vary. Dữ liệu theo từng người dùng cần người dùng trong key trên server và `private` trên response, còn dữ liệu công khai giữ cache dùng chung của nó.",
            "Kiểm chứng bằng một bài kiểm thử cho hai người học đi qua từng lớp cache, khi có CDN phía trước và khi bỏ qua nó, cộng với header thật qua curl và log CDN sau một lần purge.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Next.js: Caching and Revalidating (Previous Model, mô hình mặc định khóa học này dùng) - nextjs.org/docs/app/guides/caching-without-cache-components, và Caching with Cache Components - nextjs.org/docs/app/getting-started/caching (hãy xem bộ chọn phiên bản)",
            "Tài liệu Next.js: Route Handlers - đặt header trên một Response",
            "RFC 9111, HTTP Caching: mục 3.5 (lưu response cho các request đã xác thực) và các directive public và private",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): vẽ sơ đồ cache",
            "Vẽ đường đi của GET /api/dashboard từ trình duyệt tới database: cache của trình duyệt, CDN, route handler của Next.js, data cache trên server, database. Trên mỗi cache, ghi key mà nó dùng, header hoặc TTL kiểm soát nó, và thứ nó đã lưu cho Minh lúc 09:11. Vẽ hai lần, trước và sau bản sửa, và đánh dấu nơi request của Lan được trả lời trong mỗi lần. Sau đó thêm request danh sách khóa học vào cùng sơ đồ và kiểm tra rằng nó vẫn được cache ở những nơi cần cache."),
    ],
});
