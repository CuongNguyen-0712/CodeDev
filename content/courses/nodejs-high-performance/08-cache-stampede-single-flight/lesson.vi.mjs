// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Cache không bị stampede: single-flight & TTL jitter",
    description:
        "Một cache hoạt động hoàn hảo 59 trên 60 giây lại kéo sập database ở giây thứ 60. Bạn sẽ thấy vì sao việc một key nóng hết hạn kích hoạt một thundering herd, gộp các miss bằng single-flight, dàn trải thời điểm hết hạn bằng TTL jitter, phục vụ dữ liệu stale trong lúc revalidate, và thôi vô tình cache lỗi.",

    scenario: {
        role: "Lập trình viên backend, team catalog và checkout của một trang thương mại điện tử",
        problem:
            "Flash sale, 20:00:00. Trang sản phẩm của chiếc điện thoại giảm giá được phục vụ từ Redis với TTL 60 giây và nhận 3.000 request mỗi giây. Mỗi phút, đúng đầu phút, CPU của database vọt lên 100% và trang bị timeout trong khoảng bốn giây. Các đợt vọt bắt đầu từ ngày đợt sale được công bố. Trong khi đó checkout có vấn đề riêng: sau một trục trặc hai giây của nhà cung cấp FX, các khoản thanh toán bằng EUR thất bại suốt mười phút liền.",
    },

    content: [
        h2("1. Sự cố"),
        p("Dashboard tỷ lệ cache hit báo 99,9%. Đó chính là cái bẫy: tỷ lệ hit là một giá trị trung bình theo thời gian, và những miss gây đau không trải đều. Hãy nhìn vào đúng khoảnh khắc key nóng hết hạn."),
        p("Endpoint sản phẩm dùng pattern **cache-aside** chuẩn: đọc từ cache, và khi miss thì nạp từ database rồi ghi kết quả ngược lại."),
        code("javascript", `
async function getProduct(id) {
    const key = \`product:\${id}\`;
    const cached = await redis.get(key);
    if (cached) return JSON.parse(cached);

    const product = await db.loadProduct(id);          // ~400 ms under load
    await redis.set(key, JSON.stringify(product), { EX: 60 });
    return product;
}`, "productService.js"),
        p("Cache-aside đơn giản và thất bại một cách an toàn - nếu Redis trống, bạn vẫn phục vụ dữ liệu đúng. Điểm yếu của nó là concurrency: không có gì ngăn nhiều request cùng miss một lúc."),
        challenge("chal_quiz_nhp_311"),

        h2("2. Giải phẫu một stampede"),
        p("Một **cache stampede** (hay thundering herd) cần ba nguyên liệu: một key nóng, một phép tính lại chậm, và một miss mà nhiều request cùng quan sát thấy một lúc. Số lần load trùng lặp xấp xỉ **tần suất request x thời gian load**: 3.000 rps x 0,4 s là khoảng 1.200 truy vấn giống hệt nhau."),
        p("Nó tự nuôi chính nó. Các truy vấn trùng lặp tranh nhau cùng một connection pool và CPU, nên mỗi truy vấn mất lâu hơn, nên khoảng hở mở lâu hơn, nên càng nhiều request miss. Một truy vấn 400 ms có thể thành một truy vấn 9 giây."),
        flow("stampede", {
            alt: "Một API đọc key nóng từ Redis và load từ PostgreSQL khi miss. Khi key hết hạn, mỗi miss gửi truy vấn riêng và database quá tải; với single-flight chỉ một truy vấn được gửi, lưu vào Redis và chia sẻ cho mọi bên đang chờ.",
            caption: "Không gộp thì miss bị nhân lên theo tần suất request. Có single-flight thì mỗi tiến trình gửi một truy vấn cho mỗi key.",
            poster: "stampede-vs-single-flight",
            text: {
                "title": "Một stampede, rồi single-flight",
                "steps.0.caption": "API phục vụ một sản phẩm nóng bằng cache-aside: đọc Redis, và khi miss thì load từ database.",
                "steps.1.caption": "Key nóng hết hạn. Hàng nghìn request mỗi giây cùng miss một lúc.",
                "steps.1.effect": "miss",
                "steps.2.caption": "Không gộp thì mỗi miss chạy truy vấn riêng: 3.000 rps x 0,4 s là khoảng 1.200 truy vấn giống hệt nhau.",
                "steps.2.effect": "1.200 truy vấn trùng",
                "steps.3.caption": "Với single-flight, tiến trình giữ một promise cho mỗi key. Miss đầu tiên bắt đầu lần load và mọi miss khác chờ nó.",
                "steps.3.effect": "1 load, còn lại chờ",
                "steps.4.caption": "Một truy vấn đi tới database.",
                "steps.4.effect": "1 truy vấn",
                "steps.5.caption": "Kết quả được ghi vào Redis cùng TTL của nó và chia sẻ cho mọi bên đang chờ.",
                "steps.5.effect": "đã cache, EX 60",
            },
        }),
        callout("info", "Stampede đến từ đâu",
            "Key nóng hết hạn, một lần khởi động lại hay flush cache (mọi key cùng nguội một lúc), một lần deploy đổi định dạng key, và nhiều key được ghi cùng một thời điểm với cùng TTL - ví dụ một job làm nóng cache cả catalog lúc 03:00 với EX 3600."),

        h2("3. Single-flight: gộp các miss đồng thời"),
        p("Bản sửa hiệu quả nhất là bảo đảm rằng, trong mỗi tiến trình, tại một thời điểm chỉ có **một** lần load cho mỗi key đang chạy. Mọi bên gọi khác bị miss trong lúc lần load đó đang bay (in flight) sẽ chờ cùng một promise thay vì tự bắt đầu lần load của riêng mình. Thư viện chuẩn của Go gọi nó là `singleflight`; nó còn được gọi là request coalescing."),
        p("Trong Node.js điều này rất tự nhiên: một promise có thể có bao nhiêu bên chờ cũng được. Bạn giữ một map từ key tới promise đang bay và gỡ entry khi nó settle:"),
        bullets([
            "**Theo từng key**: một lần load cho sản phẩm A không bao giờ bắt sản phẩm B phải chờ.",
            "**Lỗi cũng được chia sẻ**: nếu lần load thất bại, mọi bên chờ nhận cùng một rejection - một truy vấn thất bại, không phải 1.200.",
            "**Quên khi settle**: single-flight không phải là một cache. Một khi promise settle thì key bị gỡ, và kết quả sống trong Redis cùng với TTL của nó.",
        ]),
        code("javascript", `
const loadProductOnce = singleFlight((id) => db.loadProduct(id));

async function getProduct(id) {
    const cached = await redis.get(\`product:\${id}\`);
    if (cached) return JSON.parse(cached);

    const product = await loadProductOnce(id);   // 1 query per id per process
    await redis.set(\`product:\${id}\`, JSON.stringify(product), { EX: ttlWithJitter(60) });
    return product;
}`),
        challenge("chal_coding_nhp_312", "Một Map từ key tới promise là đủ. Lưu promise trước khi bất kỳ ai có thể await nó, và gỡ entry trong một handler chạy cả khi thành công lẫn khi thất bại."),
        callout("tip", "Giữa các tiến trình",
            "Single-flight trong bộ nhớ giảm bầy từ khoảng 1.200 truy vấn xuống còn một truy vấn cho mỗi instance - 8 truy vấn cho 8 instance, thường là ổn. Nếu ngay cả thế vẫn quá nhiều (một phép tổng hợp cực kỳ đắt), hãy thêm một Redis lock ngắn: SET rebuild:<key> <token> NX PX 5000; bên thắng dựng lại, các bên khác phục vụ giá trị stale hoặc thử lại sau vài mili giây."),

        h2("4. Dàn trải thời điểm hết hạn: TTL jitter"),
        p("Các key được ghi cùng nhau thì hết hạn cùng nhau. Một job làm nóng cache 50.000 sản phẩm với `EX 3600` sẽ xếp lịch 50.000 miss cho đúng một giờ sau. Hãy thêm một thành phần ngẫu nhiên vào mọi TTL để các thời điểm hết hạn được dàn trải:"),
        code("javascript", `
// 60 s +/- 10%: keys written in the same second expire across a 12-second window
function ttlWithJitter(baseSeconds, spread = 0.1) {
    const delta = baseSeconds * spread;
    return Math.round(baseSeconds - delta + Math.random() * 2 * delta);
}`, "ttl.js"),
        p("Jitter không giúp gì cho một key nóng đơn lẻ - nó vẫn hết hạn ở một khoảnh khắc nào đó - nhưng nó ngăn nhiều key biến thành một làn sóng đồng bộ. Dùng single-flight cho key nóng và jitter cho cả bầy key."),

        h2("5. Stale-while-revalidate và lỗi"),
        h3("Phục vụ dữ liệu stale, refresh ở nền"),
        p("Với dữ liệu có thể cũ vài giây (mô tả sản phẩm, giá hiện trên trang danh sách, tỷ giá FX có dung sai), hãy lưu một thời hạn **mềm** bên trong giá trị và một TTL cứng dài hơn trên key. Sau thời hạn mềm, request đầu tiên kích hoạt một lần refresh ở nền, và mọi người - kể cả request đó - tiếp tục nhận giá trị stale cho tới khi lần refresh hoàn tất. Người dùng không bao giờ phải chờ database."),
        code("javascript", `
async function getProductSWR(id) {
    const key = \`product:\${id}\`;
    const entry = JSON.parse((await redis.get(key)) || "null");

    if (entry && Date.now() < entry.softExpiresAt) return entry.value;   // fresh
    if (entry) {                                                         // stale: refresh once, answer now
        refreshOnce(id).catch((err) => log.warn({ err, id }, "product refresh failed"));
        return entry.value;
    }
    return refreshOnce(id);                                              // cold: must wait
}

// refreshOnce = singleFlight(async (id) => { load, then SET with softExpiresAt = now + 60 s, EX 600 })`),
        p("TTL cứng giới hạn mức độ stale mà dữ liệu có thể đạt tới, và một lần refresh thất bại đơn giản là để nguyên giá trị cũ ở đó."),
        h3("Đừng bao giờ vô tình cache một lỗi"),
        p("Cache **promise** thay vì giá trị là một mẹo hay: các bên gọi đồng thời dùng chung một request ngay cả trước khi nó resolve. Nhưng một promise có thể reject, và một promise đã reject nằm trong cache sẽ tiếp tục reject với mọi bên gọi cho tới khi entry hết hạn. Một sự cố ngừng dịch vụ hai giây trở thành một sự cố dài bằng cả TTL."),
        bullets([
            "Evict entry khi promise của nó reject - và chỉ khi cache vẫn đang giữ đúng entry đó.",
            "Nếu bạn muốn bảo vệ một dependency đang lỗi, hãy cache thất bại **một cách có chủ đích**, với TTL ngắn hơn nhiều so với thành công (negative caching, ví dụ 1-5 giây).",
            "Đừng bao giờ nuốt lỗi thành `null` hay một giá trị mặc định: bên gọi không còn phân biệt được một tỷ giá bị thiếu với một nhà cung cấp bị hỏng.",
        ]),
        challenge("chal_fix_nhp_313"),
        callout("warning", "Cùng một bug, ba lớp ngụy trang",
            "Một hàm async được memoize, một database client được tạo lazy (const client = connect() cache ở cấp module) và một promise cache đều mắc chung nó: nếu lần thử đầu tiên reject, mọi bên gọi về sau nhận cùng rejection đó mãi mãi. Hãy kiểm tra từng cái xem chuyện gì xảy ra khi thất bại."),

        h2("6. Checklist"),
        bullets([
            "Tìm các key nóng của bạn và ước lượng bầy: tần suất request x thời gian load = số lần load trùng lặp ở mỗi lần hết hạn.",
            "Bọc các loader đắt trong single-flight theo từng key; chỉ thêm một Redis lock ngắn khi một lần load cho mỗi instance vẫn là quá nhiều.",
            "Thêm jitter vào mọi TTL, đặc biệt với các key được ghi theo lô.",
            "Dùng stale-while-revalidate (thời hạn mềm + TTL cứng) ở nơi chấp nhận được dữ liệu hơi cũ.",
            "Khi cache promise, evict khi reject; chỉ cache thất bại một cách có chủ đích và trong thời gian ngắn.",
            "Cảnh báo theo tải database tại các ranh giới hết hạn của cache, không chỉ theo tỷ lệ hit tổng thể.",
        ]),
    ],
});
