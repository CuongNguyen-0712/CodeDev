// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "TTL & stale-while-revalidate",
    description:
        "Bảng xếp hạng hằng tuần được cache 60 giây, và mỗi phút lại có một người học kém may mắn phải chờ hai giây trong khi bốn mươi người khác dồn cùng một truy vấn vào database. Tăng TTL khiến bảng xếp hạng cũ tới mười phút; một bản vá stale-while-revalidate vội vàng đã hết cảnh chờ nhưng vẫn gửi bốn mươi truy vấn. Bạn sẽ học ba độ tuổi của một giá trị trong cache (fresh, stale, expired), chọn maxAge và khoảng stale dựa trên mức người dùng chấp nhận được, chỉ khởi động đúng một lần revalidation cho mỗi key, tiếp tục phục vụ dữ liệu stale khi origin lỗi, và biết khi nào dữ liệu stale hoàn toàn không chấp nhận được.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Bảng xếp hạng hằng tuần tại https://app.codedev.test/leaderboard được cache trên server 60 giây, vì truy vấn của nó cộng EXP của cả một tuần và mất khoảng 2 giây. Biểu đồ độ trễ của GET /api/leaderboard cho thấy p50 là 35 ms và p99 là 2,3 s, với một đỉnh nhọn mỗi phút; vào giờ cao điểm 09:00, database cho thấy 40 truy vấn bảng xếp hạng giống hệt nhau chạy cùng lúc. Bản sửa đầu tiên tăng TTL lên 600 giây và kéo theo các ticket ngay hôm sau: \"Tôi đã học xong ba bài mà EXP của tôi trên bảng xếp hạng không nhúc nhích suốt mười phút.\"",
    },

    content: [
        h2("1. Sự cố: một vách đá mỗi 60 giây"),
        p("Hàm dữ liệu của bảng xếp hạng dùng cùng wrapper cache nhỏ như phần còn lại của ứng dụng:"),
        code("typescript", `
// lib/leaderboard.ts
export async function getWeeklyLeaderboard() {
  return cached("leaderboard:weekly", 60, () => db.weeklyLeaderboard());   // ~2 s query
}`, "before"),
        p("Một TTL đơn thuần có một vách đá. Trong 60 giây, mọi request đều là một lần hit nhanh. Đến giây thứ 60, giá trị biến mất, và request tiếp theo phải chờ trọn truy vấn 2 giây. Vào giờ cao điểm 09:00, khoảng 20 request đến mỗi giây, nên trong 2 giây truy vấn đó chạy, thêm 40 request thấy cache trống và khởi động cùng một truy vấn. Database chạy 40 bản sao của truy vấn tốn kém nhất của nó, và 40 người học phải chờ."),
        code("text", `
09:00:59.981  cache HIT   leaderboard:weekly  age=59.98s
09:01:00.004  cache MISS  leaderboard:weekly  -> db query started (1)
09:01:00.051  cache MISS  leaderboard:weekly  -> db query started (2)
...
09:01:01.962  cache MISS  leaderboard:weekly  -> db query started (40)
09:01:02.137  db query (1) done in 2133 ms
09:01:04.402  db query (40) done in 2440 ms   (slower: 40 copies share the CPU)`, "server log at the 09:00 peak"),
        p("Tăng TTL lên 600 s khiến vách đá hiếm gặp hơn mười lần và bảng xếp hạng cũ tới mười phút. Người học nhận ra chỉ trong một ngày: bảng xếp hạng là trang họ mở ngay sau khi học xong một bài."),
        p("Bản vá thứ hai thử stale-while-revalidate: nếu giá trị cũ hơn 60 s, vẫn trả nó về và làm mới nó ở nền. Cảnh chờ đợi chấm dứt. Biểu đồ database thì không đổi:"),
        code("text", `
09:01:00.004  cache STALE leaderboard:weekly  age=60.00s -> background refresh started
09:01:00.051  cache STALE leaderboard:weekly  age=60.05s -> background refresh started
...
09:01:01.962  cache STALE leaderboard:weekly  age=61.96s -> background refresh started   (40 in total)`, "server log after the second patch"),
        p("Mỗi request stale lại khởi động một lần làm mới riêng, vì không có gì ghi nhớ rằng đã có một lần làm mới đang chạy. Stale-while-revalidate loại bỏ **sự chờ đợi**; nó không loại bỏ **tải** trừ khi lần làm mới chỉ được khởi động một lần cho mỗi key."),

        h2("2. Ý tưởng cốt lõi: ba độ tuổi của một giá trị trong cache"),
        p("Một giá trị trong cache không chỉ là \"có\" hoặc \"không\". Nó đi qua ba trạng thái khi già đi, và mỗi trạng thái trả lời request theo cách khác nhau:"),
        code("text", `
age of the value     state     answer the request with      and also
0 .. maxAge          fresh     the stored value (HIT)        nothing
maxAge .. +window    stale     the stored value (STALE)      start one background revalidation for the key
beyond               expired   wait for a fetch (MISS)       share that fetch with everyone else who waits`, "fresh, stale, expired"),
        p("**maxAge** là độ cũ mà một giá trị được phép có trước khi ai đó cần bận tâm: lời hứa về độ mới. **staleWhileRevalidate** là khoảng thời gian sau đó, trong đó một câu trả lời hơi cũ vẫn tốt hơn việc bắt người dùng chờ. Sau khoảng đó, giá trị quá cũ để hiển thị, và request chờ dữ liệu mới. Tuổi được tính từ lúc giá trị được **lấy về** (khi lần fetch hoàn tất), không phải từ lúc có người hỏi đến nó."),
        p("Hai quy tắc làm cho trạng thái stale an toàn với origin, và chúng là phần mọi người hay quên:"),
        bullets([
            "**Mỗi key chỉ một lần fetch tại một thời điểm.** Những request cần giá trị mới trong lúc một lần fetch cho key đó đang chạy sẽ dùng chung nó: request stale không khởi động thêm lần nào, và request đang chờ tham gia vào lần fetch đó thay vì tự khởi động. Điều này được gọi là request coalescing hay single flight, và nó là thứ biến 40 truy vấn thành một.",
            "**Một lần revalidation thất bại giữ lại giá trị cũ.** Nếu lần làm mới thất bại, giá trị stale vẫn ở đó và tiếp tục được phục vụ cho tới khi khoảng stale kết thúc (\"stale-if-error\"); request stale tiếp theo sẽ thử lại. Chỉ khi khoảng đó đã hết thì lỗi mới đến được người dùng. Một lần làm mới ở nền ném lỗi phải được bắt: không ai await nó cả.",
        ]),
        h3("Chọn các con số"),
        p("Các con số là những quyết định sản phẩm được viết bằng giây. Hãy hỏi ba câu cho mỗi tài nguyên, và ghi câu trả lời cạnh lệnh gọi cache:"),
        numbered([
            "**Nó được phép cũ đến mức nào trước khi có người nhận ra hoặc bị thiệt hại?** Đó là maxAge. Với bảng xếp hạng hằng tuần, một phút.",
            "**Chúng ta muốn hiển thị dữ liệu hơi cũ thay vì một spinner trong bao lâu?** Đó là khoảng stale. Với bảng xếp hạng, năm phút: một bảng xếp hạng của ba phút trước vẫn hơn phải chờ 2 giây.",
            "**Trong một sự cố ngừng dịch vụ, chúng ta muốn hiển thị dữ liệu cũ thay vì báo lỗi trong bao lâu?** Đó là stale-if-error. Trong thử thách, nó kết thúc cùng khoảng stale; các cache thực tế cho phép bạn đặt nó riêng (một giờ cho bảng xếp hạng là hợp lý).",
        ]),
        h3("Khi nào dữ liệu stale không chấp nhận được"),
        p("Stale-while-revalidate là một lời hứa rằng dữ liệu cũ vô hại trong một thời gian. Đừng hứa như vậy khi điều đó không đúng:"),
        bullets([
            "**Ngay sau thao tác ghi của chính người dùng.** \"Tôi đã học xong một bài mà EXP của tôi không nhúc nhích\" là một vấn đề read-your-own-writes. Không TTL nào sửa tốt được nó; hãy revalidate dữ liệu bị ảnh hưởng ngay khi thao tác ghi xảy ra (bài 3.1), hoặc hiển thị con số của chính người dùng từ dữ liệu cá nhân của họ (bài 3.3).",
            "**Những quyết định phải dựa trên dữ liệu hiện tại**: giá lúc thanh toán, một khóa học có còn miễn phí không, người dùng có còn quyền truy cập không. Hãy đọc mới những thứ đó, ngay tại thời điểm quyết định.",
            "**Dữ liệu theo từng người dùng trong một cache dùng chung.** Một khoảng stale không giúp gì cho một key trộn lẫn người dùng; bài 2.2 là một vấn đề về key, không phải vấn đề về độ mới.",
            "**Truy vấn rẻ.** Nếu origin trả lời trong 10 ms, một cache có ba trạng thái là độ phức tạp bạn không cần.",
        ]),
        h3("Cùng ý tưởng trong HTTP và trong Next.js"),
        p("CDN có thể làm điều tương tự cho các response công khai, với các phần mở rộng của Cache-Control trong RFC 5861:"),
        code("typescript", `
// app/api/leaderboard/route.ts - public data, the same for every learner
return Response.json(leaderboard, {
  headers: {
    "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300, stale-if-error=3600",
  },
});`, "route.ts"),
        p("Với CDN, `s-maxage=60` là maxAge, `stale-while-revalidate=300` là khoảng stale, và `stale-if-error=3600` cho phép nó phục vụ một bản cũ trong một giờ khi origin trả lời bằng lỗi. Mức hỗ trợ hai phần mở rộng này khác nhau giữa các CDN, và việc chúng có gộp các request ở nền hay không cũng vậy: hãy xem tài liệu của nhà cung cấp và kiểm thử bằng `curl` (theo dõi `age` và header hit quanh giây thứ 60)."),
        p("Next.js có sẵn cùng mô hình này cho các trang được render và dữ liệu được cache, dưới những cái tên khác nhau theo từng phiên bản. Trong App Router, một route segment với `export const revalidate = 60` được tạo lại ở nền: request đầu tiên sau 60 giây vẫn nhận bản trong cache và kích hoạt việc tạo lại. Với Cache Components (Next.js 16), các profile `cacheLife` mô tả cùng những độ tuổi đó trên server bằng `revalidate` (sau mốc này, request tiếp theo nhận giá trị trong cache và khởi động một lần làm mới ở nền) và `expire` (sau mốc này, nếu ở giữa không có lưu lượng nào, request tiếp theo phải chờ nội dung mới); giá trị thứ ba của chúng, `stale`, là khoảng thời gian router của trình duyệt được dùng lại kết quả mà không hỏi server. Tên gọi, giá trị mặc định và hành vi cụ thể thay đổi giữa các phiên bản: hãy xem tài liệu caching của Next.js cho phiên bản của bạn trước khi dựa vào một chi tiết nào đó."),

        challenge("chal_quiz_nrc_231"),

        h2("3. Ví dụ minh họa: bảng xếp hạng trên một dòng thời gian"),
        p("Trước khi viết bất kỳ cache nào, hãy viết hành vi mong đợi dưới dạng một dòng thời gian. Nó là đặc tả và, gần như từng dòng một, là bài kiểm thử. Với maxAge 60, khoảng stale 120, và một truy vấn bảng xếp hạng mất 2 s (và thất bại một lần):"),
        code("text", `
t (s)   request              state of the stored value           answer                 fetches started
0       leaderboard          none                                waits, gets v1 at t=2  1
30      leaderboard          v1, age 28                          HIT v1                 0
70      leaderboard          v1, age 68                          STALE v1 at once       1  (fails at t=72)
71      leaderboard x 40     v1, age 69, refresh running         STALE v1 at once       0
75      leaderboard          v1, age 73, nothing running         STALE v1 at once       1  (v2 at t=77)
80      leaderboard          v2, age 3                           HIT v2                 0
260     leaderboard          v2, age 183 (past 60 + 120)         waits, gets v3         1`, "expected behaviour"),
        p("Đọc dòng tại t=71: bốn mươi request, bốn mươi câu trả lời tức thì, không truy vấn mới nào. Dòng tại t=75 là stale-if-error đang hoạt động: lần làm mới lúc t=70 thất bại, giá trị cũ vẫn được phục vụ, và request stale tiếp theo thử lại. Dòng cuối là điểm kết thúc của khoảng stale: v2 quá cũ để hiển thị, nên request phải chờ."),
        p("Mỗi dòng trở thành một assertion khi cache nhận đồng hồ và hàm fetch của nó dưới dạng tham số, để bài kiểm thử có thể dịch chuyển thời gian và điều khiển origin theo kịch bản thay vì sleep:"),
        code("typescript", `
test("forty stale requests start one revalidation", async () => {
  const clock = fakeClock(0);
  const origin = scriptedOrigin({ leaderboard: [{ value: "v1", takes: 2 }, { value: "v2", takes: 2 }] });
  const cache = new SwrCache(60, 120, clock, origin);

  await clock.run(cache.get("leaderboard"));          // MISS, v1 at t=2
  clock.set(100);
  const answers = await Promise.all(Array.from({ length: 40 }, () => cache.get("leaderboard")));

  expect(answers.every((a) => a.status === "STALE" && a.value === "v1")).toBe(true);
  expect(origin.fetches("leaderboard")).toBe(2);       // the first MISS + one revalidation
});`, "swrCache.test.ts"),

        h2("4. Cách kiểm chứng"),
        bullets([
            "**Bài kiểm thử unit trên một đồng hồ giả**, mỗi dòng của dòng thời gian một bài, kèm các ranh giới: tuổi đúng bằng maxAge (stale, không phải fresh), tuổi đúng bằng maxAge + khoảng stale (expired), một lần fetch hoàn tất đúng giây có request đến, các lần miss đồng thời, một lần làm mới thất bại theo sau là một request stale khác.",
            "**Đếm số lần gọi origin, không chỉ câu trả lời.** Bản vá thứ hai trong sự cố trả về đúng giá trị mà vẫn gửi 40 truy vấn. Mọi bài kiểm thử nên assert số lần fetch đã được khởi động.",
            "**Trong production, đọc log cache và database.** Sau lần deploy, log phải cho thấy các câu trả lời STALE với một dòng \"refresh started\" cho mỗi key mỗi phút, p99 của `/api/leaderboard` phải giảm về mức p50, và database phải chỉ có một truy vấn bảng xếp hạng mỗi phút vào giờ cao điểm.",
            "**Với CDN, curl quanh ranh giới.** Gửi request tới route ở tuổi 59, 61 và 61,5: header age tiếp tục tăng quá 60 trong khi response vẫn nhanh, rồi được đặt lại khi lần làm mới ở nền đã xong.",
        ]),

        h2("5. Lỗi thường gặp"),
        bullets([
            "**Sửa stampede bằng TTL dài hơn.** Nó đẩy vách đá ra xa hơn và làm dữ liệu cũ hơn. Cách nhận ra: một thay đổi TTL trong một pull request có tiêu đề nhắc tới độ trễ hoặc tải.",
            "**Stale-while-revalidate không có single flight.** Người dùng hết phải chờ, nhưng origin vẫn nhận một truy vấn cho mỗi request. Cách nhận ra: đếm số lần gọi origin trong một bài kiểm thử có các request stale đồng thời, hoặc tìm N dòng \"refresh started\" giống hệt nhau trong log.",
            "**Tính tuổi của giá trị từ lúc bắt đầu fetch.** Với một truy vấn 2 giây, giá trị vừa sinh ra đã \"cũ\" 2 giây và hết hạn sớm. Cách nhận ra: một bài kiểm thử trong đó lần fetch mất một lúc và một request đến ngay trước mốc maxAge tính từ lúc fetch hoàn tất.",
            "**Bỏ giá trị cũ khi lần làm mới thất bại.** Request tiếp theo trở thành một lần MISS phải chờ một origin đang lỗi, đúng vào lúc bạn cần giá trị stale. Cách nhận ra: một bài kiểm thử với origin lỗi trong khoảng stale; ngoài ra là một unhandled rejection trong log từ một lần làm mới không ai await.",
            "**Phục vụ dữ liệu stale ở nơi stale là sai.** Kiểm tra quyền truy cập, giá lúc thanh toán, tiến độ vừa được chính người dùng ghi. Cách nhận ra: với mỗi tài nguyên được cache, hỏi \"chuyện gì xảy ra nếu thứ này cũ 5 phút?\" và ghi câu trả lời cạnh lệnh gọi cache.",
        ]),

        h2("6. Thực hành: dựng cache"),
        p("Thử thách cho bạn một đồng hồ giả tính bằng giây và một origin chạy theo kịch bản: lần fetch thứ n của một key nhận câu trả lời thứ n trong kịch bản (một giá trị hoặc một lỗi) sau một số giây cho trước. Bạn viết `SwrCache` với một maxAge và một khoảng stale. Với mỗi request, runner in ra status (HIT, STALE hoặc MISS), giá trị hoặc lỗi đã được phục vụ, số lần fetch mà request đó đã khởi động và thời điểm nó được trả lời, và cuối cùng là số lần fetch mà mỗi key cần."),
        challenge("chal_coding_nrc_232"),

        h2("7. Tóm tắt"),
        numbered([
            "Một giá trị trong cache là fresh, stale hoặc expired tùy theo tuổi tính từ lúc nó được lấy về: fresh trả lời ngay, stale trả lời ngay và revalidate ở nền, expired thì chờ.",
            "Stale-while-revalidate loại bỏ sự chờ đợi; single flight (một lần fetch cho mỗi key, dùng chung cho mọi request cần nó) loại bỏ tải, và việc giữ giá trị cũ khi lần làm mới thất bại cho bạn stale-if-error.",
            "maxAge và khoảng stale là những quyết định sản phẩm; đừng phục vụ dữ liệu stale sau thao tác ghi của chính người dùng hoặc cho những quyết định phải dựa trên dữ liệu hiện tại, và kiểm chứng bằng các bài kiểm thử dùng đồng hồ giả có đếm số lần gọi origin.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 5861, HTTP Cache-Control Extensions for Stale Content: stale-while-revalidate và stale-if-error",
            "Tài liệu Next.js: Caching and Revalidating (Previous Model, mô hình mặc định khóa học này dùng) - nextjs.org/docs/app/guides/caching-without-cache-components, và Caching with Cache Components - nextjs.org/docs/app/getting-started/caching (revalidation theo thời gian và cacheLife; hãy xem bộ chọn phiên bản)",
            "MDN: Cache-Control - developer.mozilla.org/docs/Web/HTTP/Headers/Cache-Control",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết bảng độ mới",
            "Với năm tài nguyên được cache của một ứng dụng bạn biết, ghi maxAge, khoảng stale và stale-if-error tính bằng giây, và cạnh mỗi con số là lý do từ góc nhìn người dùng (\"một bảng xếp hạng cũ một phút vẫn ổn\", \"giá phải là giá hiện tại lúc thanh toán: không cache\"). Đánh dấu những tài nguyên bị thay đổi bởi thao tác ghi của chính người dùng, và ghi lại cách mỗi tài nguyên đó được làm mới sau thao tác ghi."),
    ],
});
