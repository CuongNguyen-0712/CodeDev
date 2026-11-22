// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cache key an toàn: dữ liệu công khai so với dữ liệu theo từng người dùng",
    description:
        "Danh sách khóa học được cache dưới key \"courses:<category>\": người học lọc khóa học nâng cao lại nhận danh sách cho người mới bắt đầu, người học dùng tiếng Việt nhận tiêu đề tiếng Anh, và mỗi link trong bản tin lại tạo ra một mục cache mới. Bạn sẽ học cách coi cache key là danh sách đầy đủ các đầu vào của kết quả: đưa vào mọi thứ làm kết quả thay đổi, chuẩn hóa những thứ không làm nó thay đổi, chỉ thêm người dùng vào dữ liệu theo từng người dùng, từ chối cache dữ liệu riêng tư, và gửi header Cache-Control tương ứng.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Hai ticket hỗ trợ trong cùng một buổi sáng. #5087: \"Tôi chọn Level: Advanced trong danh mục React và nhận được các khóa học cho người mới bắt đầu.\" #5091: \"Từ hôm qua danh mục hiện bằng tiếng Anh dù tài khoản của tôi đặt Tiếng Việt, nhưng chỉ thỉnh thoảng.\" Dashboard cache của GET /api/courses cho thấy tỷ lệ hit là 4%, với 1.800 mục cho 5 danh mục. Trong kênh sự cố, một đồng đội đề xuất thêm user id vào mọi cache key \"để không ai có thể thấy dữ liệu sai nữa\".",
    },

    content: [
        h2("1. Sự cố: một key cho nhiều câu trả lời, nhiều key cho một câu trả lời"),
        p("Sprint trước, team đã đặt truy vấn danh mục sau một data cache nhỏ trên server, vì truy vấn danh sách khóa học join năm bảng và danh mục là trang đông nhất của https://app.codedev.test. Hàm dữ liệu trông như sau:"),
        code("typescript", `
// lib/catalog.ts (release 2026.10.19-1)
import { cached } from "@/lib/cache";          // the team's wrapper: cached(key, ttlSeconds, load)

export async function getCourses(query: CourseQuery, locale: string) {
  return cached(\`courses:\${query.category}\`, 300, () => db.listCourses(query, locale));
}

// app/api/courses/route.ts
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = Object.fromEntries(url.searchParams);       // category, level, page, sort ... and utm_source
  const locale = request.headers.get("accept-language")?.slice(0, 2) ?? "en";
  const courses = await getCourses(query as CourseQuery, locale);
  return Response.json(courses, { headers: { "Cache-Control": "public, s-maxage=300" } });
}`, "before"),
        p("Cả hai ticket lẫn tỷ lệ hit tệ đều đến từ đúng một chuỗi đó, `courses:${query.category}`. Nó quá nhỏ, đồng thời URL mà CDN nhìn thấy lại quá lớn."),

        h2("2. Đọc bằng chứng"),
        p("Wrapper của cache ghi một dòng log cho mỗi lần tra cứu. Lọc theo danh mục React, buổi sáng hôm đó trông như sau:"),
        code("text", `
09:14:02.118 cache MISS key=courses:react  inputs={category:react, level:beginner, page:1} locale=vi  load=212ms
09:14:05.340 cache HIT  key=courses:react  inputs={category:react, level:advanced, page:1} locale=vi
09:14:09.877 cache HIT  key=courses:react  inputs={category:react, level:all, page:2} locale=en`, "server log, lib/cache.ts"),
        p("Đọc từng dòng một. Request thứ hai hỏi các khóa học **nâng cao** và nhận mục được điền bởi một request cho **người mới bắt đầu**. Request thứ ba hỏi trang 2 bằng tiếng Anh và nhận trang 1 bằng tiếng Việt. Cache đã làm đúng như được bảo: nó trả về giá trị được lưu dưới cùng một key. Chỉ là key không chứa `level`, `page` hay locale, mà cả ba đều làm kết quả thay đổi."),
        p("CDN đứng trước route cho thấy vấn đề ngược lại:"),
        code("text", `
GET /api/courses?category=react                                      x-cache: MISS
GET /api/courses?page=1&category=react                               x-cache: MISS
GET /api/courses?category=react&utm_source=newsletter&utm_campaign=w43   x-cache: MISS
GET /api/courses?category=react&fbclid=IwAR0x9...                    x-cache: MISS`, "CDN log, the same answer four times"),
        p("CDN tạo key cho các mục của nó theo URL (cộng với các request header được nêu trong `Vary`). Bốn URL này yêu cầu API cùng một danh sách, nhưng xét như chuỗi thì chúng khác nhau, nên mỗi URL là một lần miss và một mục mới. Đó là nguồn gốc của tỷ lệ hit 4% và 1.800 mục. Và vì locale được đọc từ `Accept-Language`, thứ không nằm trong URL cũng không nằm trong header `Vary`, CDN còn có thể đưa danh sách tiếng Việt cho một trình duyệt tiếng Anh: chính là chữ \"chỉ thỉnh thoảng\" trong ticket #5091."),
        callout("info", "Hai kiểu hỏng khác nhau",
            "Một key **thiếu** một đầu vào làm kết quả thay đổi là bug về tính đúng đắn: người dùng nhận câu trả lời sai. Một key **chứa** những đầu vào không làm kết quả thay đổi là bug về hiệu năng: cache lưu cùng một câu trả lời nhiều lần và hiếm khi hit. Kiểu thứ nhất tệ hơn, và nó là kiểu trông vẫn ổn trong một lần kiểm thử nhanh."),

        h2("3. Ý tưởng cốt lõi: cache key là danh sách các đầu vào"),
        p("Hãy coi thứ được cache như một hàm: `result = load(inputs)`. Một cache chỉ đúng nếu hai lần tra cứu với cùng một key lẽ ra sẽ tạo ra cùng một kết quả. Vì vậy key phải được dựng từ **mọi đầu vào làm kết quả thay đổi**, và **không chứa gì khác**. Với một request dữ liệu trên CodeDev, các đầu vào có thể có luôn là vài thứ giống nhau:"),
        bullets([
            "**Tài nguyên**: danh sách khóa học, chi tiết khóa học, bảng xếp hạng, Trang chủ...",
            "**Route param**: slug trong `/courses/[slug]`, id khóa học của một request tiến độ.",
            "**Query param mà API hiểu**: category, level, page, sort. Không phải `utm_source`, không phải `fbclid`.",
            "**Locale**, nếu tiêu đề và mô tả được dịch. Không áp dụng cho một bảng xếp hạng gồm tên và con số.",
            "**Người dùng**, khi và chỉ khi dữ liệu thuộc về một người dùng.",
        ]),
        h3("Phân loại dữ liệu trước khi cache"),
        p("Đầu vào cuối cùng là đầu vào nguy hiểm, nên hãy quyết định nó trước, cho từng tài nguyên, và ghi quyết định đó ngay cạnh tài nguyên:"),
        code("text", `
class              example on CodeDev                          server data cache          HTTP response
public             course list, course page, leaderboard       one entry per input set    public, max-age=0, s-maxage=<ttl>
per-user           dashboard, lesson progress, my courses      one entry per input set    private, no-cache
                                                               AND per user
private-no-store   billing details, email-change tokens        never cached               private, no-store`, "three classes"),
        p("Dữ liệu công khai giống nhau với mọi người gửi cùng các đầu vào, nên nó có thể được dùng chung: bởi cache trên server, bởi CDN và bởi trình duyệt. Dữ liệu theo từng người dùng chỉ được cache trên server dưới một key chứa người dùng, và response phải bảo mọi cache dùng chung tránh xa (`private`). Dữ liệu riêng tư sẽ gây hại nếu từng bị phục vụ hai lần (thông tin thanh toán, token dùng một lần, bất cứ thứ gì bạn không muốn có trong log) thì không được cache chút nào."),
        p("Thêm user id vào **mọi** key, như đề xuất trong kênh sự cố, không làm dữ liệu công khai an toàn hơn: nó vốn đã giống nhau với mọi người. Nó biến một mục danh mục thành một mục cho mỗi người học, tỷ lệ hit giảm gần như về không, và cache trở thành một đường đi chậm hơn tới database. Hãy giữ người dùng ngoài các key công khai, và giữ dữ liệu công khai và dữ liệu cá nhân ở các request riêng (bài 3.3 cho thấy cách tách một trang cần cả hai)."),
        h3("Chuẩn hóa, để các request bằng nhau dựng ra key bằng nhau"),
        p("Người dùng và các link gửi cùng một request theo nhiều cách viết. Hãy dựng key từ một dạng đã chuẩn hóa:"),
        bullets([
            "**Chỉ những param đã biết.** Bỏ mọi thứ API không đọc: param theo dõi, cache buster, lỗi gõ.",
            "**Thứ tự cố định.** Sắp xếp tên param, để `?page=1&category=react` và `?category=react&page=1` gặp nhau.",
            "**Điền giá trị mặc định.** Thiếu `page` và `page=1` là cùng một request; thiếu `sort` và sort mặc định cũng vậy. Hoặc điền giá trị mặc định, hoặc bỏ chúng đi, nhưng làm giống nhau cho mọi request.",
            "**Giá trị chuẩn.** Cắt khoảng trắng và viết thường những giá trị mà API xử lý không phân biệt hoa thường. Ánh xạ `vi-VN` thành `vi`, và một locale không được hỗ trợ thành locale mà API thật sự dùng làm dự phòng, vì kết quả chính là bản dự phòng đó.",
            "**Encode giá trị.** Nếu một giá trị có thể chứa dấu phân cách của bạn, hãy encode nó (`encodeURIComponent`): nếu không, `category=react&level=advanced` gửi dưới dạng một giá trị sẽ dựng ra cùng key với hai param thật.",
        ]),
        h3("Header phải khớp với key"),
        p("Cache trên server của bạn không phải cache duy nhất. Response còn đi qua CDN và trình duyệt, những nơi dựng key riêng từ URL và từ `Vary`. Vì vậy header Cache-Control là một phần của cùng quyết định đó:"),
        bullets([
            "`public, s-maxage=300` cho phép các cache dùng chung (CDN) giữ response trong 300 s. `max-age=0` đi kèm ngăn trình duyệt giữ bản sao riêng, để một lần revalidation trên server đến được người dùng nhanh chóng.",
            "`private` cấm các cache dùng chung lưu response. `no-cache` cho phép trình duyệt lưu nó nhưng phải revalidate trước mỗi lần dùng. `no-store` cấm lưu nó ở bất cứ đâu.",
            "Nếu một request header làm kết quả thay đổi (`Accept-Language`, một cookie), hãy chuyển đầu vào đó vào URL (`/vi/courses`) hoặc nêu tên header trong `Vary`. Chuyển vào URL thường tốt hơn: mức hỗ trợ `Vary` của các CDN khác nhau, và `Vary: Cookie` biến phần lớn CDN thành một lớp chỉ chuyển tiếp. Hãy kiểm tra CDN của bạn làm gì.",
        ]),
        h3("Key đến từ đâu trong Next.js"),
        p("Next.js dựng nhiều key thay bạn, điều đó tiện lợi và cũng là cách các đầu vào biến mất mà không ai nhận ra. Quy tắc phụ thuộc vào phiên bản, nên hãy coi phần này như một tấm bản đồ và xem tài liệu caching của Next.js cho phiên bản của bạn:"),
        bullets([
            "**`\"use cache\"`** (Next.js 16 khi bật Cache Components): key được suy ra từ hàm và các tham số serialize được của nó. Dữ liệu request như `cookies()` không đọc được bên trong một phạm vi được cache, nên bạn đọc session ở bên ngoài và truyền thứ mình cần dưới dạng tham số, và điều đó đưa nó vào key.",
            "**`unstable_cache(fn, keyParts, options)`**: key bao gồm các tham số của `fn`, nhưng một giá trị mà hàm bắt được từ phạm vi bên ngoài thì không thuộc key trừ khi bạn thêm nó vào `keyParts`. Một `userId` đọc từ session phía trên lệnh gọi là kiểu rò rỉ kinh điển.",
            "**`fetch` trong server component**: khi nó được cache (giá trị mặc định đã thay đổi giữa các phiên bản), mục cache được tạo key theo URL và các tùy chọn của request. Một đầu vào bạn gửi dưới dạng header thay vì trong URL cần được chú ý y như với CDN.",
            "**Route handler** gửi đúng header Cache-Control mà bạn đặt, như trong sự cố. Với các trang, Next.js tự đặt Cache-Control dựa trên cách route render.",
        ]),
        h3("Khi nào không nên cache"),
        p("Một cache thêm vào một nguồn dữ liệu gốc thứ hai và cả một lớp bug (bài này, và bài tiếp theo). Đừng thêm cache vì một truy vấn \"có thể chậm\". Hãy đo trước: nếu truy vấn mất 5 ms ở lưu lượng của bạn, key an toàn nhất là không có key nào. Dữ liệu thay đổi ở mỗi request (đồng hồ đếm giờ của một bài trắc nghiệm đang diễn ra) hoặc không bao giờ được phục vụ hai lần (token dùng một lần) không thuộc về cache."),

        challenge("chal_quiz_nrc_211"),

        h2("4. Ví dụ minh họa: một hàm quyết định cả key lẫn header"),
        p("Bản sửa giữ mọi quyết định cache của danh mục ở một chỗ, để key trên server, URL mà CDN thấy và header không thể lệch nhau:"),
        code("typescript", `
// lib/catalog-cache.ts
const COURSE_QUERY_DEFAULTS = { category: "all", level: "all", page: "1", sort: "popular" } as const;
type CourseQuery = { -readonly [K in keyof typeof COURSE_QUERY_DEFAULTS]: string };
const LOCALES = ["en", "vi"];

export function normalizeCourseQuery(params: URLSearchParams): CourseQuery {
  const query = { ...COURSE_QUERY_DEFAULTS } as CourseQuery;
  for (const name of Object.keys(COURSE_QUERY_DEFAULTS) as (keyof CourseQuery)[]) {
    const value = params.get(name)?.trim().toLowerCase();   // get() returns the first value
    if (value) query[name] = value;                          // empty or missing: keep the default
  }
  return query;                                              // unknown params never get in
}

export function normalizeLocale(locale: string | undefined): string {
  const language = (locale ?? "").trim().toLowerCase().split("-")[0];
  return LOCALES.includes(language) ? language : "en";      // the API answers in English otherwise
}

export function courseListKey(query: CourseQuery, locale: string): string {
  const pairs = (Object.keys(query) as (keyof CourseQuery)[]).sort()
    .map((name) => \`\${name}=\${encodeURIComponent(query[name])}\`);
  return \`course-list?\${pairs.join("&")}|locale=\${locale}\`;
}

// app/[locale]/api/courses/route.ts - the locale is now part of the URL the CDN sees
export async function GET(request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const locale = normalizeLocale((await params).locale);
  const query = normalizeCourseQuery(new URL(request.url).searchParams);
  const courses = await cached(courseListKey(query, locale), 300, () => db.listCourses(query, locale));
  return Response.json(courses, {
    headers: { "Cache-Control": "public, max-age=0, s-maxage=300" },
  });
}`, "after"),
        p("Có hai chi tiết dễ bỏ sót. Thứ nhất, CDN vẫn tạo key theo URL thô, nên `?utm_source=newsletter` vẫn là một mục CDN riêng; giờ cache trên server hấp thụ nó, và nếu tỷ lệ miss của CDN quan trọng, bạn cấu hình CDN bỏ qua những param đó hoặc chuyển hướng về URL chuẩn. Thứ hai, Trang chủ hoàn toàn không đi qua hàm này: nó có key riêng chứa người dùng và một header `private`, vì nó thuộc một lớp dữ liệu khác."),

        h2("5. Cách kiểm chứng một cache key"),
        p("Key là một hàm, nên hãy kiểm thử nó như một hàm. Hai tính chất bắt được cả hai kiểu bug:"),
        numbered([
            "**Request bằng nhau, key bằng nhau.** Lấy các cách viết của cùng một request (thứ tự param, giá trị mặc định, hoa thường, param theo dõi) và assert rằng chúng tạo ra một key. Điều này bắt được bug về tỷ lệ hit.",
            "**Mỗi đầu vào làm key thay đổi.** Bắt đầu từ một request và đổi từng đầu vào một: level, page, sort, locale, người dùng với dữ liệu theo từng người dùng. Assert rằng key thay đổi mỗi khi kết quả lẽ ra thay đổi. Điều này bắt được bug về tính đúng đắn, chính là bug trong các ticket.",
        ]),
        code("typescript", `
test("every input that changes the course list changes its key", () => {
  const base = { category: "react", level: "advanced", page: "1", sort: "popular" };
  const key = (q: typeof base, locale = "vi") => courseListKey(q, locale);
  expect(key({ ...base, level: "beginner" })).not.toBe(key(base));
  expect(key({ ...base, page: "2" })).not.toBe(key(base));
  expect(key(base, "en")).not.toBe(key(base));
  const same = normalizeCourseQuery(new URLSearchParams("page=1&category=React&level=advanced&utm_source=x"));
  expect(key(same)).toBe(key(base));
});`, "catalog-cache.test.ts"),
        p("Sau đó kiểm tra từ bên ngoài những lớp bạn không kiểm soát. Gửi request cùng một URL hai lần bằng `curl -sI` và đọc `Cache-Control`, `Age` và header hit của CDN (tên của nó tùy nhà cung cấp, ví dụ `x-cache`). Gửi một lần với `Accept-Language: vi` và một lần với `en` rồi so sánh body: nếu chúng bằng nhau trong khi lẽ ra không, một đầu vào đang thiếu trong key. Sau lần deploy, dashboard cache phải cho thấy số mục giảm xuống xấp xỉ số tổ hợp đầu vào thực tế và tỷ lệ hit tăng lên."),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Tạo key chỉ theo đầu vào hiển nhiên.** `courses:${category}` bỏ qua level, page và locale. Cách nhận ra: bài kiểm thử \"mỗi đầu vào làm key thay đổi\", hoặc hai request khác nhau ở một bộ lọc lại trả về cùng một body.",
            "**Tạo key theo URL hoặc query string thô.** Mỗi param theo dõi và mỗi thứ tự param trở thành một mục riêng. Cách nhận ra: nhiều mục cho mỗi tài nguyên trong thống kê cache, và tỷ lệ hit thấp hơn nhiều so với những gì lưu lượng cho thấy.",
            "**Thêm người dùng vào key công khai \"cho an toàn\".** Nó không ngăn được rò rỉ (dữ liệu công khai không có gì để rò rỉ) và nhân số mục lên theo số người dùng. Cách nhận ra: một phần `user=` trong key của một tài nguyên có kết quả không bao giờ phụ thuộc vào người hỏi.",
            "**Đọc một đầu vào bên trong hàm được cache thay vì truyền nó vào.** Một user id hay locale đọc từ session hoặc header bên trong closure là vô hình với key. Cách nhận ra: grep các hàm được cache tìm `cookies()`, `headers()` hoặc thao tác đọc session, và tìm các biến bên ngoài được dùng bên trong `unstable_cache`.",
            "**Key trên server đúng nhưng header sai.** Cache trên server được tách theo người dùng, nhưng response lại ghi `public`, nên CDN vẫn dùng chung nó. Cách nhận ra: `curl -sI` route đó; dữ liệu cá nhân phải trả về với `private` hoặc `no-store`.",
        ]),

        h2("7. Thực hành: dựng chính sách cache"),
        p("Thử thách cho bạn danh mục các tài nguyên dữ liệu của CodeDev cùng phân loại, route param, giá trị mặc định của query và việc chúng có được dịch hay không. Bạn lắp ráp hàm duy nhất mà mọi request dữ liệu đi qua: nó trả về cache key trên server (hoặc không có key) và header Cache-Control, và nó từ chối những request sẽ cache dữ liệu cá nhân mà không có người dùng. Runner in ra key và header của mỗi request và số mục cache mà một loạt request đã tạo ra."),
        challenge("chal_coding_nrc_212"),

        h2("8. Tóm tắt"),
        numbered([
            "Cache key là danh sách các đầu vào của kết quả: đưa vào mọi đầu vào làm nó thay đổi (tài nguyên, param, query param đã biết, locale, người dùng với dữ liệu theo từng người dùng) và chuẩn hóa để loại bỏ mọi thứ còn lại.",
            "Phân loại mỗi tài nguyên là công khai, theo từng người dùng hay riêng tư trước khi cache: người dùng chỉ đi vào key theo từng người dùng, dữ liệu riêng tư không được cache, và header Cache-Control (public với s-maxage, private, no-store) phải nói cùng một điều với CDN và trình duyệt.",
            "Kiểm chứng key bằng hai bài kiểm thử, request bằng nhau cho key bằng nhau và mỗi đầu vào làm key thay đổi, rồi kiểm tra header thật bằng curl và tỷ lệ hit sau lần deploy.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Next.js: Caching and Revalidating (Previous Model, mô hình mặc định khóa học này dùng) - nextjs.org/docs/app/guides/caching-without-cache-components, và Caching with Cache Components - nextjs.org/docs/app/getting-started/caching (hãy xem bộ chọn phiên bản: các API caching khác nhau giữa các phiên bản)",
            "RFC 9111, HTTP Caching: các directive Cache-Control public, private, no-cache, no-store, s-maxage, và header Vary",
            "MDN: Cache-Control và Vary - developer.mozilla.org/docs/Web/HTTP/Headers/Cache-Control",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết bảng cache cho ứng dụng của bạn",
            "Liệt kê các request dữ liệu của một ứng dụng bạn đang làm. Với mỗi request, ghi lớp của nó (public, per-user, private-no-store), những đầu vào làm kết quả thay đổi, những đầu vào không làm thay đổi, cache key trên server bạn sẽ dựng và header Cache-Control. Sau đó curl hai request trong số đó và kiểm tra header bạn thấy có khớp với bảng hay không."),
    ],
});
