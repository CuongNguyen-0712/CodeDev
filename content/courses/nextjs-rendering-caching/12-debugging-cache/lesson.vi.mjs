// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Debug cache trong production: header & log",
    description:
        "Hai ticket đến trong cùng một buổi sáng: một trang khóa học vẫn hiển thị giá cũ một giờ sau lần chỉnh sửa, và một người học thấy tên của người học khác trên Trang chủ. Bạn sẽ học cách tìm ra cache nào đã trả lời bằng bằng chứng thay vì phỏng đoán: đọc Cache-Control, Age và header trạng thái cache của CDN bằng curl, đọc các ký hiệu route trong output của build, log hit và miss ở tầng dữ liệu, và làm theo một checklist giúp phân biệt trang cũ với rò rỉ dữ liệu và cho biết việc cần làm trước tiên với từng trường hợp.",

    scenario: {
        role: "Lập trình viên frontend trực sự cố, nền tảng học CodeDev",
        problem:
            "09:40, ticket #5301 từ một giảng viên: \"Tôi đã hạ giá React Basics từ 249.000 xuống 199.000 VND lúc 08:55. Trang khóa học vẫn ghi 249.000 với tôi và với người học của tôi.\" 10:05, ticket #5307 từ một người học, kèm ảnh chụp màn hình: \"Trang chủ của tôi ghi Chào mừng trở lại, Minh Anh. Tên tôi là Thu Trang, và các thanh tiến độ không phải của tôi.\" Cả hai trang đều được cache ở đâu đó giữa database và trình duyệt: trong trình duyệt, ở CDN, trong server Next.js hoặc ở tầng dữ liệu. Lập trình viên trực sự cố phải quyết định trong vài phút ticket nào là trang cũ và ticket nào là rò rỉ dữ liệu, vì trường hợp thứ hai là một sự cố bảo mật.",
    },

    content: [
        h2("1. Sự cố: hai ticket, một chữ"),
        p("Cả hai ticket đều nói \"trang bị sai\", và phản xạ đầu tiên với cả hai là \"xóa cache\". Phản xạ đó đúng một nửa. Một **trang cũ** hiển thị dữ liệu từng đúng với mọi người cách đây một lúc: gây khó chịu, và được sửa bằng revalidate. Một **rò rỉ dữ liệu** hiển thị dữ liệu thuộc về người khác: nó có thể làm lộ tên, tiến độ và địa chỉ email, và purge một lần không sửa được nó, vì request tiếp theo có thể lại rò rỉ. Trước khi đụng vào bất cứ thứ gì, hãy tìm ra cache nào đã trả lời, và vì sao."),
        p("Một request tới ứng dụng web CodeDev có thể được trả lời bởi nhiều cache, mỗi cache có bằng chứng riêng của nó:"),
        bullets([
            "**Trình duyệt**: HTTP cache (header), và client router cache của Next.js, thứ giữ trong bộ nhớ các trang đã truy cập trong session. Bằng chứng: tab Network của DevTools hiển thị `(disk cache)` hoặc `(memory cache)`, hoặc hoàn toàn không có request nào với một lần điều hướng phía client.",
            "**CDN hoặc reverse proxy** đứng trước ứng dụng. Bằng chứng: `Age` và một header trạng thái cache trong response.",
            "**Server Next.js**: một trang đã prerender hoặc đã revalidate được phục vụ từ cache của nó. Bằng chứng: các ký hiệu route trong output của build và, trên server tự host, một header trạng thái cache.",
            "**Tầng dữ liệu**: `fetch` với các tùy chọn caching, `\"use cache\"`, `unstable_cache`, hoặc cache riêng của team đặt trước API. Bằng chứng: chỉ có log của bạn, vì response HTTP trông giống hệt nhau trong cả hai trường hợp.",
        ]),

        h2("2. Tái hiện bằng curl"),
        p("Trình duyệt thêm vào cache và cookie riêng của nó, nên hãy bắt đầu với `curl`. `-s` ẩn thanh tiến trình, `-D -` in ra các response header, và `-o /dev/null` bỏ phần body:"),
        code("bash", `
$ curl -s -D - -o /dev/null https://app.codedev.test/courses/react-basics

HTTP/2 200
cache-control: public, max-age=0, s-maxage=3600, stale-while-revalidate=86400
age: 3420
x-vercel-cache: HIT
content-type: text/html; charset=utf-8

$ curl -s https://app.codedev.test/courses/react-basics | grep -o 'data-price="[0-9]*"'
data-price="249000"`, "ticket #5301, at 09:50"),
        p("Sau đó tái hiện những gì người học đã thấy. Gửi request tới Trang chủ hai lần bằng hai tài khoản thử nghiệm khác nhau trên staging, hoặc với session của chính bạn và không có session, rồi so sánh:"),
        code("bash", `
$ curl -s -D - -o /dev/null -b "session=$SESSION_TEST_A" https://app.codedev.test/dashboard

HTTP/2 200
cache-control: private, no-cache, no-store, max-age=0, must-revalidate
x-vercel-cache: MISS

$ curl -s -b "session=$SESSION_TEST_A" https://app.codedev.test/dashboard | grep -o 'Welcome back, [^<]*'
Welcome back, Test Learner A
$ curl -s -b "session=$SESSION_TEST_B" https://app.codedev.test/dashboard | grep -o 'Welcome back, [^<]*'
Welcome back, Test Learner A`, "ticket #5307, reproduced on staging"),
        p("Hãy dùng tài khoản thử nghiệm cho việc này, đừng bao giờ dùng session của một người học thật. Lệnh thứ hai là lệnh quan trọng: người dùng B nhận được tên của người dùng A, nên rò rỉ tái hiện được theo ý muốn. Cũng hãy để ý các header nói gì: response không được lưu ở CDN. Mục 5 chỉ ra nơi cần tìm tiếp theo."),
        callout("warning", "Request header không phải lúc nào cũng bỏ qua được cache",
            "Thêm -H \"Cache-Control: no-cache\" vào curl là yêu cầu các cache revalidate, nhưng nhiều CDN mặc định bỏ qua nó, và một query string khác (?v=2) có thể là hoặc không là một phần của cache key tùy theo cấu hình của CDN. Hãy nắm quy tắc của CDN bạn dùng trước khi kết luận \"nó không được cache\" từ một request đã cố bỏ qua cache."),

        h2("3. Đọc các response header"),
        p("Đọc các header theo thứ tự này: ai được phép lưu response, bản này đã cũ bao lâu, và cache nào đã trả lời."),
        bullets([
            "**`Cache-Control`** cho biết ai được phép lưu response và trong bao lâu. `private` hoặc `no-store` nghĩa là một cache dùng chung (CDN, proxy) không được lưu nó. `public` với `s-maxage=3600` cho phép cache dùng chung giữ nó một giờ; `max-age` áp dụng cho trình duyệt; `stale-while-revalidate=86400` cho phép một cache phục vụ một bản đã hết hạn trong tối đa một ngày trong khi nó lấy bản mới ở nền (bài 6).",
            "**`Age`** là số giây kể từ khi bản trong cache được tạo ra hoặc được revalidate lần cuối ở origin, theo báo cáo của cache dùng chung. `age: 3420` lúc 09:50 nghĩa là bản này có từ khoảng 08:53. Không có `Age` thường có nghĩa là response không đến từ một cache dùng chung.",
            "**Header trạng thái cache** nêu tên cache đã trả lời và trả lời theo cách nào. Mỗi nhà cung cấp đặt tên nó khác nhau: Vercel dùng `x-vercel-cache` (với các giá trị như `HIT`, `MISS`, `STALE`, `PRERENDER`, `REVALIDATED`), Cloudflare dùng `cf-cache-status`, CloudFront và nhiều proxy dùng `x-cache`, còn một server Next.js tự host đặt `x-nextjs-cache` trên các trang nó phục vụ từ cache của chính nó. Tên và giá trị chính xác thay đổi giữa các nhà cung cấp và các phiên bản: hãy xem tài liệu của nhà cung cấp bạn dùng.",
            "**`Vary`** liệt kê các request header là một phần của cache key. Một trang cá nhân được một cache dùng chung lưu mà không vary theo session sẽ phục vụ bản của một người dùng cho tất cả mọi người, đó là lý do trang cá nhân hoàn toàn không được phép cache bởi cache dùng chung.",
            "**`Set-Cookie` trên một response có thể cache** là dấu hiệu nguy hiểm: một CDN lưu nó có thể trao cookie session của một người dùng cho khách truy cập tiếp theo. Phần lớn CDN mặc định từ chối cache những response như vậy; đừng dựa vào điều đó.",
        ]),
        p("Quay lại ticket #5301: `s-maxage=3600`, `age: 3420`, `HIT`. CDN đã phục vụ một bản được tạo ra lúc khoảng 08:53, hai phút trước khi đổi giá, và không có gì báo nó bỏ bản đó đi. Đó là một trang cũ, và câu hỏi tiếp theo là vì sao lần chỉnh sửa không kích hoạt revalidation (bài 7 và 8)."),

        h2("4. Đọc output của build"),
        p("`next build` kết thúc bằng một bảng route và một phần chú giải. Phần chú giải là phần đáng tin: các ký hiệu đã thay đổi giữa các phiên bản, nên hãy đọc nó thay vì học thuộc chúng. Một phiên bản gần đây in ra thứ gì đó như sau:"),
        code("text", `
Route (app)                         Revalidate  Expire
┌ ○ /                                       1h      1y
├ ○ /about
├ ● /courses/[slug]                         1h      1y
│ ├ /courses/react-basics                   1h      1y
│ └ [+197 more paths]
├ ƒ /dashboard
└ ƒ /courses

○  (Static)   prerendered as static content
●  (SSG)      prerendered as static HTML (uses generateStaticParams)
ƒ  (Dynamic)  server-rendered on demand`, "next build output"),
        p("Hai phép kiểm tra nhanh đến từ bảng này. Một route bạn kỳ vọng là cá nhân, như `/dashboard`, phải được đánh dấu là render theo yêu cầu; nếu nó hiển thị là đã prerender, mọi khách truy cập nhận cùng một HTML, được tạo ra bởi bất kỳ ai đã kích hoạt nó. Và một route công khai đột nhiên chuyển từ prerender sang render theo yêu cầu trong một pull request có nghĩa là thứ gì đó trong nó đã bắt đầu đọc dữ liệu theo từng request như cookie hoặc header (bài 1). Hãy so sánh bảng của lần build tốt gần nhất với bảng hiện tại trước khi đọc bất kỳ dòng code nào."),

        h2("5. Log hit và miss ở tầng dữ liệu"),
        p("Response của Trang chủ ở mục 2 là `private, no-store` và một lần `MISS` ở CDN. HTML được render mới cho mỗi request, vậy mà nó chứa sai người dùng. Khi tầng HTTP sạch, dữ liệu dùng chung nằm bên trong server: một hàm được cache có key không bao gồm người dùng, hoặc một biến cấp module sống lâu hơn một request. Các HTTP header không thể cho thấy điều đó; log của bạn thì có thể."),
        p("Tín hiệu đáng tin đơn giản nhất: phần thân của một loader được cache chỉ chạy khi **miss**. Log mọi lệnh gọi tới wrapper và mọi lần phần thân chạy, kèm key, và hiệu số giữa chúng là số lần hit của bạn. Đừng bao giờ log chính dữ liệu cá nhân, và hash user id nếu chính sách log của bạn yêu cầu:"),
        code("typescript", `
// lib/cacheLog.ts
type Loader<A extends unknown[], R> = (...args: A) => Promise<R>;

export function withCacheLog<A extends unknown[], R>(
    name: string,
    keyOf: (...args: A) => string,
    cached: (load: Loader<A, R>) => Loader<A, R>,     // the cache you already use
    load: Loader<A, R>,
): Loader<A, R> {
    const loadAndLog: Loader<A, R> = async (...args) => {
        console.info(JSON.stringify({ evt: "cache_miss", name, key: keyOf(...args) }));   // body runs = miss
        return load(...args);
    };
    const fromCache = cached(loadAndLog);
    return async (...args) => {
        console.info(JSON.stringify({ evt: "cache_call", name, key: keyOf(...args) }));
        return fromCache(...args);
    };
}`, "lib/cacheLog.ts"),
        code("text", `
{"evt":"cache_call","name":"dashboardSummary","key":"dashboard"}
{"evt":"cache_miss","name":"dashboardSummary","key":"dashboard"}     <- u_7 (Minh Anh) loads it
{"evt":"cache_call","name":"dashboardSummary","key":"dashboard"}     <- u_12 (Thu Trang): a hit
{"evt":"cache_call","name":"dashboardSummary","key":"dashboard"}     <- u_31: a hit`, "server log, 10:20"),
        p("Log trả lời ticket #5307 trong ba dòng: một key, `\"dashboard\"`, được mọi người dùng dùng chung. Loader nhận user id làm tham số, nhưng key không bao gồm nó, nên bản tóm tắt của người học đầu tiên được phục vụ cho tất cả mọi người cho tới khi mục cache hết hạn. Bản sửa là bản sửa từ bài 4 và 5: một key dựng từ mọi đầu vào làm thay đổi kết quả, hoặc tốt hơn, hoàn toàn không dùng cache dùng chung cho dữ liệu theo từng người dùng."),
        callout("info", "Log có sẵn",
            "Next.js có thể log các request fetch và cho biết chúng có đến từ cache của nó hay không (tùy chọn logging.fetches trong next.config, chủ yếu dành cho môi trường phát triển), và một số phiên bản in thêm chi tiết khi biến môi trường NEXT_PRIVATE_DEBUG_CACHE được đặt trên một server tự host. Các tùy chọn này phụ thuộc vào phiên bản: hãy xem tài liệu Next.js cho phiên bản của bạn. Log của riêng bạn quanh loader hoạt động như nhau ở mọi phiên bản và trong production."),

        challenge("chal_quiz_nrc_431"),

        h2("6. Checklist: trang cũ hay rò rỉ dữ liệu?"),
        h3("Trang cũ: cũ, nhưng giống nhau với mọi người"),
        numbered([
            "Hai request không có cookie, hoặc với tư cách hai người dùng thử nghiệm khác nhau, trả về cùng một nội dung cũ.",
            "Đọc `Cache-Control`, `Age` và trạng thái cache: cache nào đã trả lời, và bản đó được tạo lúc nào? Một `Age` cũ hơn lần chỉnh sửa nghĩa là bản đó có từ trước nó.",
            "Kiểm tra xem revalidation có chạy không: lần chỉnh sửa lẽ ra phải gọi `revalidateTag` hoặc `revalidatePath` (bài 7). Log lệnh gọi đó kèm tag, và kiểm tra rằng dữ liệu của trang dùng cùng tag đó.",
            "Giảm thiểu: revalidate tag hoặc purge path ở CDN. Sửa: làm cho lần chỉnh sửa kích hoạt việc đó mọi lần, và thêm một bài kiểm thử hoặc một phép kiểm tra vào quy trình deploy để chắc chắn điều đó.",
        ]),
        h3("Rò rỉ dữ liệu: dữ liệu của người khác"),
        numbered([
            "Coi nó là một sự cố bảo mật ngay từ phút đầu tiên: báo cho người phụ trách bảo mật, giữ lại bằng chứng (ảnh chụp màn hình, header, các dòng log), và đừng chờ tìm ra nguyên nhân gốc rồi mới chặn việc rò rỉ.",
            "Tái hiện bằng hai tài khoản thử nghiệm. Nếu người dùng B thấy dữ liệu của người dùng A, rò rỉ được xác nhận.",
            "Chặn nó trước: đánh dấu route là `no-store` ở CDN hoặc tắt cache bị nghi ngờ, và purge những gì đã được lưu. Sau đó kiểm chứng lại bằng hai tài khoản.",
            "Tìm tầng gây lỗi: trang cá nhân có `public` hoặc `s-maxage`, hoặc được prerender trong output của build, nghĩa là cache HTTP hoặc cache trang; `private, no-store` cộng với một lần render mới nghĩa là tầng dữ liệu: hãy tìm các cache key không có người dùng và state cấp module.",
            "Sửa: đưa dữ liệu cá nhân ra khỏi cache dùng chung, key chứa mọi đầu vào (bài 4, 5 và 9). Thêm một bài kiểm thử render trang cho hai người dùng và so sánh kết quả.",
        ]),

        h2("7. Cách kiểm chứng bản sửa"),
        bullets([
            "**Trang cũ:** sửa giá trên staging, rồi `curl` trang. Giá mới xuất hiện trong khoảng thời gian mà revalidation của bạn hứa hẹn, và `Age` bắt đầu lại từ một số nhỏ.",
            "**Rò rỉ dữ liệu:** phép so sánh bằng curl với hai tài khoản ở mục 2 cho mỗi người dùng thấy tên của chính họ, qua nhiều request liên tiếp và từ hai máy.",
            "**Header:** các route cá nhân trả lời `private` hoặc `no-store`, và trạng thái cache của chúng không bao giờ là `HIT`.",
            "**Log:** key loader của mỗi người dùng xuất hiện với `cache_miss` của riêng nó, và không key nào được dùng chung giữa các người dùng.",
            "**Output của build:** các route cá nhân vẫn được đánh dấu là render theo yêu cầu; hãy giữ bảng route của mỗi bản release để có thể so sánh.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**\"Xóa cache\" là toàn bộ bản sửa.** Cách nhận ra: ticket quay lại vào hôm sau. Purge giấu một trang cũ được một chu kỳ và một rò rỉ được một request; hãy tìm nguyên nhân.",
            "**Kiểm thử trên trình duyệt bạn đang đăng nhập.** Cách nhận ra: kết quả khác nhau giữa trình duyệt của bạn và curl. Trình duyệt thêm vào cache và cookie riêng của nó; hãy tái hiện bằng curl và tài khoản thử nghiệm.",
            "**Coi `MISS` hoặc `no-store` là \"không có cache nào liên quan\".** Cách nhận ra: header sạch, vậy mà người dùng vẫn thấy dữ liệu của nhau. Tầng dữ liệu cache phía sau tầng HTTP; hãy kiểm tra key và log của nó.",
            "**Log dữ liệu cá nhân để debug một rò rỉ.** Cách nhận ra: các dòng log chứa tên hoặc email. Hãy log key và id đã hash, như vậy là đủ để thấy một key dùng chung.",
            "**Tin rằng tên header của một nhà cung cấp đúng ở mọi nơi.** Cách nhận ra: header bạn tìm biến mất sau khi chuyển sang một host khác. Hãy nắm các header của CDN mà bạn thực sự đang chạy phía sau.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Tìm ra cache nào đã trả lời trước khi sửa bất cứ thứ gì: `Cache-Control` cho biết ai được phép lưu một response, `Age` cho biết bản đó cũ bao lâu, và header trạng thái cache của CDN cho biết cache nào đã phục vụ nó.",
            "Output của build cho thấy route nào được prerender và route nào render theo yêu cầu; HTTP header sạch không loại trừ được một cache dùng chung ở tầng dữ liệu, nên hãy log các lệnh gọi và các lần miss kèm key của chúng.",
            "Một trang cũ là cũ với mọi người và được sửa bằng revalidation; một rò rỉ dữ liệu là dữ liệu của người khác, là một sự cố bảo mật, phải được chặn trước rồi sửa bằng key hoặc bằng cách giữ dữ liệu cá nhân ngoài cache dùng chung.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9111, HTTP Caching: các directive của Cache-Control và header Age - rfc-editor.org/rfc/rfc9111",
            "RFC 5861, stale-while-revalidate và stale-if-error - rfc-editor.org/rfc/rfc5861",
            "Tài liệu Next.js: Caching and Revalidating (Previous Model, mô hình mặc định khóa học này dùng) - nextjs.org/docs/app/guides/caching-without-cache-components, và Caching with Cache Components - nextjs.org/docs/app/getting-started/caching",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết một runbook một trang cho ứng dụng của chính bạn: các lệnh curl cho một trang công khai và một trang cá nhân, các header cache bạn kỳ vọng cho từng trang, tên header trạng thái cache của CDN bạn dùng, và nơi lưu log cache của tầng dữ liệu. Sau đó kiểm thử nó bằng hai tài khoản thử nghiệm trên staging, và đo xem bạn mất bao lâu để phân biệt một trang cũ với một rò rỉ."),
    ],
});
