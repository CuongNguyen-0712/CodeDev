// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Gia cố ứng dụng viết bằng vibe coding: admin API thiếu kiểm tra chủ sở hữu",
    description:
        "Một giảng viên dựng course studio của CodeDev cùng một coding agent trong một cuối tuần. Nó chạy tốt trong buổi demo; sáng thứ Hai, một giảng viên khác sửa một khóa học anh ấy không sở hữu, và một request đã chuyển khóa học đó sang tên anh ấy. Hãy xử lý sự cố như người kỹ sư giờ đang làm chủ code này: đọc access log, handler, cuộc trò chuyện với agent và kiểm thử của nó, gọi tên lỗi (thiếu ủy quyền ở mức đối tượng và các trường chủ sở hữu ghi được), loại trừ giả thuyết phiên bị chiếm và lỗi role, viết chính sách trước bản sửa, và chứng minh nó bằng một kiểm thử có hai giảng viên.",

    scenario: {
        role: "Lập trình viên backend tiếp quản một ứng dụng viết bằng vibe coding, nền tảng học CodeDev",
        problem:
            "Thứ Hai, 10:20. Giảng viên Bình đăng trong kênh của giảng viên: \"Mình mở course studio, đổi id trên URL và sửa được khóa học của Ana. Mình thử API bằng curl cho chắc, xin lỗi Ana nhé.\" Mười phút sau, Ana báo rằng khóa học \"Indexes in Practice\" của cô đã biến mất khỏi dashboard. Course studio do giảng viên trưởng Minh dựng cùng một coding agent qua cuối tuần; nó qua kiểm thử và được đưa lên production sau buổi demo sáng thứ Hai. Bạn được giao tìm hiểu chuyện gì đã xảy ra, sửa nó, và bảo đảm nó không thể quay lại.",
    },

    content: [
        h2("1. Sự cố: nó chạy tốt trong buổi demo"),
        p("Đây là kịch bản của khóa học, và nó bắt đầu giống cách nhiều ứng dụng vibe coding bắt đầu. Minh cần một công cụ nhỏ để giảng viên sửa khóa học của chính mình: tiêu đề, mô tả, giá. Tối thứ Sáu anh mở một coding agent, mô tả tính năng trong hai câu, chấp nhận mọi thay đổi, nhìn kiểm thử chuyển xanh và đưa nó lên sau buổi demo thứ Hai. Không ai khác đọc code. **Vibe coding** - xây dựng bằng cách prompt và chấp nhận, chỉ đánh giá kết quả qua việc ứng dụng có vẻ chạy được hay không - là một cách ổn để thử một ý tưởng. Rắc rối bắt đầu khi prototype lặng lẽ trở thành production, với người dùng thật và dữ liệu thật, mà không ai làm chủ code bên trong."),
        p("Buổi demo chỉ thử một người dùng sửa khóa học của chính mình. Production có nhiều giảng viên, một đội admin và những người dùng curl. Chương 4 của khóa học này gia cố ứng dụng đó theo cách bạn gia cố bất kỳ code nào bạn không tự viết: bắt đầu từ bằng chứng, tìm khoảng cách giữa những gì được yêu cầu và những gì cần có, sửa nó bằng một chính sách viết ra giấy, và để lại một kiểm thử lẽ ra đã thất bại. Bài học này nói về lỗ hổng đầu tiên và phổ biến nhất trong backend viết bằng vibe coding: **ủy quyền trên đối tượng, không chỉ trên người dùng**."),

        h2("2. Bộ bằng chứng"),
        p("Bốn mẩu bằng chứng được thu thập trong nửa giờ đầu. Bài trắc nghiệm nhắc đến chúng theo chữ cái."),
        h3("A. API access log và bảng courses"),
        code("text", `
2026-10-19T08:58:02Z POST  /api/auth/login        200 user=u_binh role=instructor sess=s_91c4 ip=198.51.100.7 ua=Firefox/131
2026-10-19T09:02:11Z PATCH /api/courses/c_101     200 user=u_ana  role=instructor sess=s_7f2a ip=203.0.113.24 ua=Chrome/130 keys=title,price
2026-10-19T09:12:40Z PATCH /api/courses/c_101     200 user=u_binh role=instructor sess=s_91c4 ip=198.51.100.7 ua=curl/8.5.0 keys=title
2026-10-19T09:14:03Z PATCH /api/courses/c_102     200 user=u_binh role=instructor sess=s_91c4 ip=198.51.100.7 ua=curl/8.5.0 keys=ownerId,title
2026-10-19T09:30:55Z GET   /api/studio/my-courses 200 user=u_ana  role=instructor sess=s_7f2a ip=203.0.113.24 ua=Chrome/130 count=1

 id    | owner_id | title
 c_101 | u_ana    | Binh was here
 c_102 | u_binh   | Indexes (test)`, "api.codedev.test access log, then SELECT id, owner_id, title FROM courses"),
        h3("B. Handler, đúng như agent đã viết"),
        code("typescript", `
// app/api/courses/[id]/route.ts
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const user = await getSessionUser(req);
  if (!user) return json({ error: "unauthenticated" }, 401);
  if (user.role !== "instructor" && user.role !== "admin") {
    return json({ error: "forbidden" }, 403);
  }
  const course = await db.course.findUnique({ where: { id: params.id } });
  if (!course) return json({ error: "not_found" }, 404);
  const body = await req.json();
  const updated = await db.course.update({ where: { id: params.id }, data: body });
  return json(updated, 200);
}`, "route.ts (merged on Monday)"),
        h3("C. Cuộc trò chuyện với agent"),
        code("text", `
[22:41] Minh: add an edit endpoint for courses in the studio. only instructors can edit. keep it simple, demo is monday
[22:44] agent: Added PATCH /api/courses/:id. It returns 401 without a session and 403 unless the user is an
        instructor or an admin. The body is passed to db.course.update, so new course fields work without
        changing the handler. Added 3 tests in route.test.ts, all passing.
[22:45] Minh: perfect, ship it`, "Friday night, the whole conversation about this endpoint"),
        h3("D. Các kiểm thử agent đã viết"),
        code("typescript", `
// app/api/courses/[id]/route.test.ts - 3 passed
it("lets an instructor update a course", async () => {
  const ana = await createUser({ role: "instructor" });
  const course = await createCourse({ ownerId: ana.id, title: "Old" });
  expect((await patchCourse(course.id, { title: "New" }, ana)).status).toBe(200);
  expect((await getCourse(course.id)).title).toBe("New");
});
it("rejects anonymous requests", async () => {
  const course = await createCourse({ title: "Old" });
  expect((await patchCourse(course.id, { title: "x" }, null)).status).toBe(401);
});
it("rejects learners", async () => {
  const lan = await createUser({ role: "learner" });
  const course = await createCourse({ title: "Old" });
  expect((await patchCourse(course.id, { title: "x" }, lan)).status).toBe(403);
});`, "route.test.ts"),

        h2("3. Đọc bằng chứng"),
        p("Trước khi ai đó đề xuất bản sửa, hãy viết một dòng cho mỗi mẩu bằng chứng về những gì nó **cho thấy**:"),
        bullets([
            "**A** cho thấy ai đã làm gì: người dùng, role, phiên, địa chỉ và client của mọi request, cùng trạng thái dữ liệu sau đó. Hãy đọc các trường, không chỉ mã trạng thái: trường `keys=` cho biết mỗi request đã cố ghi những thuộc tính nào, và `ua=` cho biết client nào đã gửi nó.",
            "**B** cho thấy handler hỏi những câu nào trước khi ghi: có phiên không, và role có phải một trong hai giá trị không. Sau đó nó ghi bất cứ thứ gì body chứa.",
            "**C** cho thấy toàn bộ yêu cầu mà agent nhận được, và bản tóm tắt của chính agent về những gì nó đã xây. Hãy so sánh hai thứ trước khi đổ lỗi cho bên nào.",
            "**D** cho thấy bộ kiểm thử kiểm tra những gì: mỗi kiểm thử một người dùng, chủ sở hữu ở đường suôn sẻ, rồi hai lần từ chối mà phép kiểm tra role đã xử lý sẵn.",
        ]),
        p("Sau đó trả lời các câu hỏi mà mọi sự cố ủy quyền đều cần: *ai* đã thực hiện thay đổi, *bằng thông tin xác thực nào*, *qua đường nào*, và *vì sao nó được cho phép*. Ba câu đầu lấy từ A. Câu cuối lấy từ B và C."),

        h2("4. Giả thuyết: API kiểm tra người dùng, không kiểm tra đối tượng"),
        p("Câu hỏi ủy quyền có ba cỡ, và B chỉ trả lời hai câu đầu:"),
        numbered([
            "**Bạn là ai?** Xác thực. `getSessionUser` và mã 401.",
            "**Bạn là loại người dùng nào?** Ủy quyền ở mức chức năng, thường theo role. Mã 403 cho người học.",
            "**Bạn có được làm điều này với chính đối tượng này không?** Ủy quyền ở mức đối tượng: khóa học này có phải của bạn không, hay bạn là admin? B không bao giờ hỏi.",
        ]),
        p("Câu hỏi thứ ba là câu dễ bị quên, vì nó cần dữ liệu từ chính đối tượng (`course.ownerId`) và vì mọi buổi demo đều dùng chủ sở hữu. Nó phổ biến đến mức OWASP API Security Top 10 (2023) xếp nó hạng nhất, là **API1: Broken Object Level Authorization (BOLA)**: một endpoint nhận id đối tượng từ client và thao tác trên nó mà không kiểm tra người gọi có được truy cập đối tượng đó không. Đổi id trên URL là toàn bộ cuộc tấn công."),
        p("B có lỗ hổng thứ hai, liên quan. `data: body` chép mọi key của request body vào hàng dữ liệu, nên client quyết định cột nào thay đổi, kể cả `ownerId`, `id` hay một trường `published` trong tương lai. OWASP liệt kê điều này là **API3: Broken Object Property Level Authorization**, bao gồm cả thứ trước đây gọi là mass assignment. Bản tóm tắt của agent thậm chí còn quảng cáo nó như một tính năng: \"new course fields work without changing the handler\". Một trường chạy được mà không cần thay đổi handler cũng là một trường không ai quyết định công khai."),
        p("Một giả thuyết tốt giải thích được mọi bằng chứng. Giả thuyết này làm được: phiên giảng viên của chính Bình qua cả hai phép kiểm tra trong B (A cho thấy `role=instructor`), request có `keys=ownerId,title` đã ghi đè chủ sở hữu (bảng trong A), dashboard của Ana liệt kê khóa học theo chủ sở hữu (count=1), và D không bao giờ có hai giảng viên trong một kiểm thử, nên không có gì chuyển đỏ."),
        h3("Loại trừ các giả thuyết sai nhưng hấp dẫn"),
        bullets([
            "**\"Phiên của Ana bị chiếm.\"** A nói khác: mọi lần ghi đều đến từ `s_91c4`, phiên được tạo ra từ lần đăng nhập của chính Bình, từ địa chỉ của anh ấy. Thu hồi mọi phiên sẽ khiến ai cũng phải đăng nhập lại mà không thay đổi được gì; Bình, hay bất kỳ ai có tài khoản giảng viên, có thể lặp lại request một phút sau.",
            "**\"Đó là lỗi role, Bình được coi như admin.\"** A ghi `role=instructor`, và B cố ý cho giảng viên đi qua. Phép kiểm tra role là đúng; chỉ là nó hỏi sai câu cho quyết định này. Không cách ánh xạ role nào cho bạn biết khóa học *này* có phải của bạn không.",
            "**\"Giao diện studio đã cho phép anh ấy làm vậy.\"** Bình bắt đầu từ giao diện, nhưng các lần ghi trong A đến từ `curl/8.5.0`. Giao diện có giấu gì đi nữa, API vẫn truy cập được bởi bất kỳ ai có phiên. Kiểm tra ở giao diện là sự tiện lợi; kiểm tra ở server mới là ranh giới.",
            "**\"Agent đã phớt lờ yêu cầu.\"** C nói điều ngược lại: yêu cầu là \"only instructors can edit\", và agent đã xây đúng như vậy và mô tả nó chính xác. Câu bị thiếu - *một giảng viên chỉ được sửa những khóa học mình sở hữu* - chưa bao giờ được viết ra. Agent lấp chỗ trống trong spec bằng cách hiểu khả dĩ nhất, và cách hiểu khả dĩ nhất của một prompt một dòng là đường suôn sẻ.",
        ]),
        callout("info", "Làm chủ code nghĩa là làm chủ cả spec",
            "Bản sửa nằm trong handler, nhưng nguyên nhân nằm ở thượng nguồn: một yêu cầu không có quy tắc ủy quyền, được chấp nhận bởi một người không đọc diff. Ở chương 1 bạn đã viết spec với tiêu chí chấp nhận mà agent có thể xác minh; \"một giảng viên thứ hai nhận 404 trên khóa học của tôi\" chính là một tiêu chí như vậy. Người merge code do agent viết là người làm chủ nó, kể cả những câu hỏi không ai đặt ra."),

        challenge("chal_quiz_acp_411"),

        h2("5. Viết chính sách, rồi mới đến bản sửa"),
        p("Trước khi viết code, hãy ghi ra endpoint phải trả lời gì trong từng trường hợp, và các phép kiểm tra chạy theo thứ tự nào. Thứ tự quan trọng vì mỗi câu trả lời làm lộ một chút thông tin: người gọi nhận 403 \"không phải khóa học của bạn\" sẽ biết id đó tồn tại. Hãy chốt các quyết định này một cách tường minh:"),
        bullets([
            "**401** khi không có phiên hợp lệ. Không kiểm tra gì thêm.",
            "**403** khi role của người gọi không bao giờ được sửa khóa học (một người học). Câu trả lời này không phụ thuộc vào khóa học, nên không tiết lộ gì về nó.",
            "**404** khi khóa học không tồn tại **hoặc** người gọi không được thấy nó. Dùng cùng một câu trả lời cho cả hai nghĩa là kẻ tấn công không dò được id nào tồn tại. Chỉ chọn 403 cho \"không phải của bạn\" khi các id vốn đã công khai (ví dụ các khóa học đã có trong catalog công khai) và lỗi rõ ràng hơn giúp ích cho giao diện của chính bạn; dù chọn cách nào, hãy ghi lại lựa chọn và kiểm thử nó.",
            "**Admin** qua được phép kiểm tra chủ sở hữu, vì bộ phận hỗ trợ cần sửa được mọi khóa học. Họ vẫn phải qua cùng các quy tắc về trường.",
            "**Một allowlist các trường được sửa.** Nêu tên các trường mà endpoint này được thay đổi. Mọi thứ khác - `id`, `ownerId`, `createdAt`, và mọi trường được thêm vào bảng sau này - bị từ chối với mã 400 nêu tên trường, để một lỗi của client hay một cuộc tấn công hiện ra trong log thay vì bị lặng lẽ bỏ qua. Chuyển một khóa học sang giảng viên khác là một thao tác riêng, chỉ dành cho admin, có mục audit riêng.",
        ]),
        p("Một blocklist (\"từ chối `ownerId` và `id`\") trông tương đương nhưng không phải: nó chỉ đúng cho đến khi ai đó thêm một cột. Allowlist thì mặc định chặn. Cùng pattern đó, trên một tài nguyên khác của nền tảng, một thông báo mà giảng viên đăng trên trang khóa học của mình:"),
        code("typescript", `
// app/api/announcements/[id]/route.ts
const EDITABLE = new Set(["text", "pinned"]);

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const user = await getSessionUser(req);
  if (!user) return json({ error: "unauthenticated" }, 401);
  if (user.role !== "instructor" && user.role !== "admin") return json({ error: "forbidden" }, 403);

  // Object-level check: scope the lookup to what this user may edit.
  const announcement = await db.announcement.findFirst({
    where: user.role === "admin" ? { id: params.id } : { id: params.id, authorId: user.id },
  });
  if (!announcement) return json({ error: "not_found" }, 404);   // missing or not yours

  const body = await req.json();
  for (const key of Object.keys(body)) {
    if (!EDITABLE.has(key)) return json({ error: "field_not_editable", field: key }, 400);
  }
  const data = { text: body.text, pinned: body.pinned };          // only allowlisted keys reach the database
  return json(await db.announcement.update({ where: { id: announcement.id }, data }), 200);
}`, "object-level check + field allowlist"),
        p("Có hai chi tiết đáng sao chép. Thứ nhất, quy tắc chủ sở hữu là một phần của **truy vấn**: người không phải admin đơn giản là không thể tải một thông báo không phải của mình, nên không có đường code nào có được hàng dữ liệu mà lại quên kiểm tra nó. Thứ hai, đối tượng truyền vào database được dựng từ các trường có tên, không phải từ body, nên allowlist không thể bị vượt qua bởi một lần refactor sau này \"đơn giản hóa\" vòng lặp. (Validate giá trị - text không rỗng, `pinned` kiểu boolean - nằm trong cùng vòng lặp; một thư viện schema như Zod làm cả hai việc trong một khai báo.)"),

        h2("6. Thử thách: Spot the AI Mistake"),
        p("Thử thách cho bạn handler khóa học của sự cố này bằng TypeScript thuần: một store trong bộ nhớ chứa khóa học của Ana và Bình, các phiên đã được một auth middleware giả xử lý sẵn, và một test runner gửi một danh sách request PATCH rồi in ra từng mã trạng thái và sau đó toàn bộ store. Yêu cầu gửi cho agent được trích ở đầu file. Handler của agent qua các ca kiểm thử công khai, y như D. Các ca kiểm thử ẩn làm điều D chưa bao giờ làm: một giảng viên thứ hai, `ownerId` trong body, một khóa học không tồn tại, và một admin."),
        p("Hãy đọc kỹ chính sách trong mô tả thử thách: nó cố định thứ tự các phép kiểm tra và lỗi chính xác cho từng trường hợp. Store được in ra sau các request là bằng chứng của bạn rằng một request bị từ chối thực sự không thay đổi gì."),
        challenge("chal_coding_acp_412"),

        h2("7. Cách xác minh bản sửa"),
        p("\"Bình thử lại và nhận 404\" là một dấu hiệu tốt nhưng chưa phải là xác minh. Hãy xác minh chính sách, dữ liệu và phần còn lại của codebase:"),
        bullets([
            "**Một kiểm thử có hai giảng viên.** Tạo Ana và Bình, để Bình PATCH khóa học của Ana, assert 404 và khóa học không thay đổi. Nó thất bại trên handler của agent và qua sau bản sửa. Thêm một kiểm thử cho mỗi quyết định trong chính sách: `ownerId` trong body (400, chủ sở hữu không đổi), một admin sửa khóa học bất kỳ (200), một khóa học không tồn tại (404), và một trường không xác định (400).",
            "**Phép kiểm tra mutation.** Xóa điều kiện chủ sở hữu khỏi handler đã sửa và chạy bộ kiểm thử: ít nhất một kiểm thử phải thất bại. Nếu không có cái nào, kiểm thử chưa ghim chặt quy tắc (bài 2.3).",
            "**Tìm cùng pattern.** Agent đã viết một handler theo cách này; có lẽ nó cũng viết những handler khác như vậy. Tìm mọi route nhận id từ URL và mọi lệnh update nhận trực tiếp request body, ví dụ `rg \"params.id\" app/api` và `rg \"data: body\"`. Mỗi kết quả nhận cùng hai câu hỏi: đối tượng này của ai, và những trường nào được thay đổi?",
            "**Sửa và audit dữ liệu.** Trả `c_102` về cho Ana và khôi phục tiêu đề của `c_101` từ audit trail hoặc bản sao lưu, rồi tìm các lần lạm dụng trước đó: join access log (hoặc một bảng audit) với `courses` và liệt kê mọi PATCH thành công mà người dùng không phải chủ sở hữu tại thời điểm đó. Nếu bạn không trả lời được truy vấn đó, hãy thêm một audit log ghi ai đã thay đổi trường nào của khóa học nào.",
        ]),
        code("typescript", `
it("does not let a second instructor edit or take over a course", async () => {
  const ana = await createUser({ role: "instructor" });
  const binh = await createUser({ role: "instructor" });
  const course = await createCourse({ ownerId: ana.id, title: "Indexes in Practice" });

  expect((await patchCourse(course.id, { title: "Binh was here" }, binh)).status).toBe(404);
  expect((await patchCourse(course.id, { ownerId: binh.id }, binh)).status).toBe(404);
  expect((await patchCourse(course.id, { ownerId: binh.id }, ana)).status).toBe(400);

  const after = await getCourse(course.id);
  expect(after.ownerId).toBe(ana.id);
  expect(after.title).toBe("Indexes in Practice");
});`, "route.test.ts - the test D was missing"),
        p("Sau đó đóng lỗ hổng đã để nó lọt lên production: thêm quy tắc vào file hướng dẫn mà agent đọc (\"every route that takes an object id checks that the caller owns the object or is an admin; every update uses an allowlist of fields; every such route has a test with two users of the same role\"), và thêm kiểm thử hai người dùng vào checklist review."),

        h2("8. Lỗi thường gặp khi gia cố một API viết bằng vibe coding"),
        bullets([
            "**Sửa ở giao diện.** Ẩn nút Edit hoặc lọc danh sách khóa học vẫn để ngỏ API. Cách nhận ra: gửi lại request bằng curl với phiên của một người dùng khác; nếu nó trả về 200, chưa có gì được sửa.",
            "**Kiểm tra chủ sở hữu với một giá trị client gửi lên.** `if (body.ownerId !== user.id)` tin tưởng kẻ tấn công mô tả đối tượng. Cách nhận ra: chủ sở hữu trong phép kiểm tra phải đến từ hàng dữ liệu đã lưu, không bao giờ từ request.",
            "**Blocklist các trường.** Từ chối `ownerId` hôm nay sẽ để `published` hay `price_override` lọt qua ngày mai. Cách nhận ra: tìm một danh sách key bị cấm thay vì key được phép, hoặc `...body` / `data: body` ở bất kỳ đâu gần một lệnh ghi database.",
            "**Kiểm thử với một người dùng.** Một bộ kiểm thử mà kiểm thử nào cũng chỉ có một người dùng không thể thấy lỗi ở mức đối tượng. Cách nhận ra: grep file kiểm thử tìm người dùng thứ hai có cùng role; nếu không có, hãy thêm một người.",
            "**Yêu cầu agent \"make it secure\".** Một yêu cầu mơ hồ nhận về một thay đổi trông hợp lý, thường là thêm một phép kiểm tra role nữa. Cách nhận ra: prompt không nêu quy tắc nào và kiểm thử nào. Thay vào đó, hãy yêu cầu chính sách (ai được sửa khóa học nào, những trường nào, những mã trạng thái nào) và kiểm thử hai người dùng đang thất bại trước tiên.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Xác thực và role trả lời \"bạn là ai\" và \"bạn là loại người dùng nào\"; chỉ có phép kiểm tra ở mức đối tượng trả lời \"bạn có được thay đổi khóa học này không\". Một API vibe coding được chính chủ sở hữu demo thường thiếu nó (OWASP API1, BOLA), và truyền body vào database còn thêm các trường chủ sở hữu ghi được (API3).",
            "Đọc bằng chứng trước khi hành động: các trường người dùng và phiên loại trừ giả thuyết phiên bị chiếm, role được ghi log loại trừ lỗi role, và trường client cho thấy giao diện không phải ranh giới. Agent đã xây những gì được yêu cầu; quy tắc bị thiếu là việc của người làm chủ phải viết.",
            "Viết chính sách trước (401, 403, 404 cho không tồn tại hoặc không phải của bạn, admin, một allowlist các trường), đặt quy tắc chủ sở hữu ở nơi không thể bị bỏ qua, và chứng minh nó bằng một kiểm thử có hai giảng viên.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP API Security Top 10 (2023): API1 Broken Object Level Authorization, API3 Broken Object Property Level Authorization - owasp.org/API-Security",
            "OWASP Authorization Cheat Sheet (mặc định từ chối, kiểm tra quyền trên mọi request và mọi đối tượng) - cheatsheetseries.owasp.org",
            "Anthropic, tài liệu Claude Code: memory và các file CLAUDE.md, để đặt quy tắc review ở nơi agent đọc - code.claude.com/docs/en/overview",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): chạy một agent trên một repo thật với harness của bạn",
            "Chọn một ứng dụng nhỏ của riêng bạn có người dùng và các đối tượng họ sở hữu (một todo list, một ứng dụng ghi chú, một dự án khóa học trước đây). Dựng harness từ khóa học này: một spec với quy tắc ủy quyền được viết thành tiêu chí chấp nhận, một file hướng dẫn với các quy tắc review từ phần 7, một chính sách lệnh, và các lệnh kiểm thử và lint làm vòng phản hồi. Sau đó yêu cầu một agent thêm một endpoint sửa và, riêng biệt, tìm mọi route nhận id đối tượng. Review diff với tư cách người làm chủ nó: mỗi route có kiểm tra đối tượng, dùng allowlist, và đi kèm một kiểm thử hai người dùng không? Ghi lại những gì harness đã bắt được và những gì bạn vẫn phải tự bắt."),
    ],
});
