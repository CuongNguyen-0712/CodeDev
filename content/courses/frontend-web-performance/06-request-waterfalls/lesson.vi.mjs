// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Request waterfall và tải song song",
    description:
        "Trang nhà hàng của Rice Rocket await năm request lần lượt từng cái rồi mới bắt đầu tải ảnh hero: gần một giây trước khi có gì được render. Bạn sẽ học cách đọc một waterfall, bắt đầu các request độc lập cùng lúc, chỉ nối chuỗi các phụ thuộc thật, preload thứ trình duyệt sẽ cần, và stream dữ liệu chậm nằm dưới màn hình đầu tiên.",

    scenario: {
        role: "Lập trình viên frontend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Trang nhà hàng của ứng dụng Next.js là trang được truy cập nhiều nhất sau trang chủ. LCP từ người dùng thật trên trang này là 3,4 s ở p75. Loader phía server await từng request một, và ảnh hero, phần tử LCP, chỉ bắt đầu tải sau khi HTML tới nơi.",
    },

    content: [
        h2("Bối cảnh"),
        code("js", `
export async function loadRestaurantPage(slug, api) {
  const restaurant = await api.restaurant(slug);                  // 120 ms
  const menu = await api.menu(slug);                              // 180 ms
  const cart = await api.cart();                                  //  90 ms
  const reviews = await api.reviews(restaurant.id);               // 400 ms
  const recommendations = await api.recommendations(
    menu.categories.map((c) => c.id));                            // 150 ms
  return { restaurant, menu, cart, reviews, recommendations };    // ~940 ms in total
}`, "app/restaurants/[slug]/load.js"),
        code("text", `
Server timing (one request, illustrative)
restaurant       |████|
menu                  |██████|
cart                         |███|
reviews                          |█████████████|
recommendations                                |█████|
hero image                                           (HTML sent)  |██████|
                 0        200       400       600       800      1000 ms`, "waterfall"),
        p("Chỉ có hai cạnh trong biểu đồ này là phụ thuộc thật: reviews cần id của nhà hàng, và recommendations cần các danh mục của menu. Mọi thứ khác đều chờ vô cớ."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một promise bắt đầu công việc của nó khi function được gọi.** `await` chỉ tạm dừng tới khi nó settle. Hãy gọi mọi request độc lập trước, giữ lại các promise, rồi await chúng cùng lúc bằng `Promise.all`.",
            "**Chỉ nối chuỗi những cạnh thực sự tồn tại.** `menuP.then((menu) => api.recommendations(...))` bắt đầu recommendations ngay khi menu tới, trong lúc các request khác vẫn đang chạy.",
            "**Critical path quyết định lần paint đầu tiên.** Ở đây đó là chuỗi dài nhất mà thiếu nó thì trang không render được: menu (180 ms) rồi recommendations (150 ms) = 330 ms, không phải tổng 940 ms.",
            "**Stream thứ nằm dưới màn hình đầu tiên.** Trả về promise reviews mà không await; trong Next.js, một server component được bọc trong `<Suspense>` sẽ render nó khi nó resolve, và phần còn lại của trang được gửi trước.",
            "**Báo sớm cho trình duyệt về ảnh LCP.** `preload` (`preload()` của React 19 từ `react-dom`, hoặc `<link rel=\"preload\" as=\"image\" fetchpriority=\"high\">`) bắt đầu tải ảnh hero ngay khi biết URL của nó, thay vì sau khi HTML được parse.",
        ]),

        h2("Áp dụng vào dự án"),
        code("jsx", `
import { preload } from "react-dom";

export async function loadRestaurantPage(slug, api) {
  const restaurantP = api.restaurant(slug);
  const menuP = api.menu(slug);
  const cartP = api.cart();
  restaurantP.then((r) => preload(r.heroImage, { as: "image", fetchPriority: "high" }));
  const recommendationsP = menuP.then((m) => api.recommendations(m.categories.map((c) => c.id)));
  const reviewsP = restaurantP.then((r) => api.reviews(r.id));

  const [restaurant, menu, cart, recommendations] =
    await Promise.all([restaurantP, menuP, cartP, recommendationsP]);
  return { restaurant, menu, cart, recommendations, reviews: reviewsP };
}

// page.jsx
<Suspense fallback={<ReviewsSkeleton />}>
  <Reviews reviews={data.reviews} />   {/* use(reviews) inside */}
</Suspense>`, "app/restaurants/[slug]/load.js"),
        callout("warning", "Lỗi trong các promise không được await",
            "Một promise bạn trả về hoặc giữ lại vẫn phải được xử lý rejection ở đâu đó: error boundary của component con trong `<Suspense>` cho reviews, một `.catch` cho preload. Một rejection không được xử lý trong server component có thể làm hỏng cả request."),

        h2("Kiểm chứng"),
        code("text", `
Chrome DevTools > Network, throttled to Fast 4G, reload the restaurant page
- the document's Server-Timing (or your tracing) shows restaurant, menu and cart starting together
- the hero image request starts before the HTML has finished downloading (Initiator: preload)
- Performance panel: LCP 3.4 s -> 2.1 s on the same throttling (illustrative)`, "devtools"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`await` bên trong vòng lặp.** `for (const id of ids) results.push(await api.dish(id))` là một waterfall gồm N request. Hãy map ra các promise trước, rồi `await Promise.all(...)` (kèm giới hạn nếu N lớn).",
            "**`Promise.all` gồm cả request chậm và không bắt buộc.** Khi đó một lời gọi reviews 2 s giữ chân cả trang. Chỉ await những gì lần paint đầu tiên cần.",
            "**Preload quá nhiều.** Mọi `preload` đều tranh băng thông với ảnh LCP. Hãy preload một ảnh hero duy nhất, không phải mọi ảnh trong menu; kiểm tra panel Network để xem cảnh báo về các preload không được dùng.",
        ]),

        p("Giờ hãy loại bỏ waterfall. Trình soạn thảo chứa loader với các khối bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình đưa độ trễ trở lại. Chạy code sẽ chạy loader với một API giả trên đồng hồ ảo và báo cáo mỗi request bắt đầu lúc nào và trang sẵn sàng lúc nào."),
        challenge("chal_coding_fwp_162"),
    ],
});
