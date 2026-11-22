// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: trang khóa học không bao giờ cập nhật",
    description:
        "Một trợ lý AI được yêu cầu \"cache trang khóa học cho nhanh\". Nó làm đúng như vậy, với một tag và thời hạn một giờ, và các chỉnh sửa của giảng viên thôi hiện ra: một action làm hết hạn một tag mà không mục nào mang, action còn lại không làm hết hạn gì cả. Bạn sẽ học vì sao một cache không có kế hoạch invalidate là một bug dữ liệu cũ đang chờ xảy ra, vì sao một tag gõ sai lại thất bại trong im lặng, cách tìm mọi bên ghi dữ liệu được cache, khi nào dùng updateTag thay cho revalidateTag, và cách review code caching do AI sinh ra bằng một bài kiểm thử ghi-rồi-đọc.",

    scenario: {
        role: "Lập trình viên full-stack kiêm người review code, nhóm catalog của CodeDev",
        problem:
            "Lúc 09:00, một giảng viên hạ giá \"Next.js Rendering & Caching\" từ 249.000 VND xuống 199.000 VND cho một đợt khuyến mãi một tuần. Cho tới khoảng 10:00, https://app.codedev.test/course/nextjs-rendering-caching vẫn hiển thị 249.000 VND, trong khi trang thanh toán, vốn đọc giá từ database, thu 199.000 VND. Bộ phận hỗ trợ nhận các ticket về \"giá khác nhau lúc thanh toán\", và giảng viên báo rằng thay đổi tiêu đề cũng mất tới một giờ mới hiện ra. Thay đổi gần đây duy nhất trên trang khóa học là một pull request về caching được viết cùng một trợ lý lập trình AI và được phê duyệt vì trang trở nên nhanh và trông đúng.",
    },

    content: [
        h2("1. Sự cố: nhanh, và chậm một giờ"),
        p("Yêu cầu gửi tới trợ lý chỉ có một dòng: \"Cache trang khóa học cho nhanh.\" Đây là diff nó tạo ra và người review đã phê duyệt:"),
        code("typescript", `
// lib/catalog.ts
import { cacheLife, cacheTag } from "next/cache";

export async function getCourse(id: string) {
  "use cache";
  cacheTag(\`course:\${id}\`);
  cacheLife("hours");
  return db.course.findUnique({ where: { id }, include: { lessons: true } });
}

// app/instructor/courses/[id]/actions.ts  (unchanged lines folded)
"use server";
export async function saveCourseDetails(id: string, data: DetailsForm) {
  await db.course.update({ where: { id }, data });
  updateTag(\`course-\${id}\`);
}

export async function changeCoursePrice(id: string, price: number) {
  await db.course.update({ where: { id }, data: { price } });
}`, "the AI's pull request"),
        p("Mọi thứ trong đó, xét riêng lẻ, đều trông hợp lý. Thao tác đọc được gắn tag, thời hạn được ghi rõ, một action thậm chí còn làm hết hạn một tag. Lúc review, trang tải trong 40 ms thay vì 600 ms, và người review phê duyệt. Không ai lưu một khóa học rồi mở trang của nó."),
        p("Hai lỗi nằm ngay trước mắt. Action chi tiết làm hết hạn `course-42`, nhưng dữ liệu được lưu dưới `course:42`. Action giá không làm hết hạn gì cả. Cả hai action đều ghi vào database thành công, và trang tiếp tục phục vụ bản trong cache cho tới khi `cacheLife(\"hours\")` buông nó ra, khoảng một giờ sau."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Trên một bản deploy preview, đặt một dòng log miss bên trong `getCourse` (phần thân chỉ chạy khi cache miss), rồi lưu một mức giá và mở trang:"),
        code("text", `
09:00:05  POST /instructor/courses/42           changeCoursePrice 42 -> 199000   (200)
09:00:07  GET  /course/nextjs-rendering-caching  page shows 249000 VND   (no [cache miss] line)
09:00:31  POST /instructor/courses/42           saveCourseDetails 42 title=...   (200)
09:00:33  GET  /course/nextjs-rendering-caching  page shows the old title (no [cache miss] line)
09:58:40  GET  /course/nextjs-rendering-caching  [cache miss] getCourse 42   page still old once
09:58:52  GET  /course/nextjs-rendering-caching  page shows 199000 VND and the new title`, "preview server log"),
        p("Không có miss nào sau cả hai lần lưu: cache chưa bao giờ nghe về chúng. Bản cập nhật chỉ đến khi thời hạn một giờ hết, và ngay cả lúc đó khách truy cập đầu tiên vẫn nhận bản stale trong khi bản mới được dựng ở nền. Giờ hãy so sánh các chuỗi tag trong toàn bộ codebase:"),
        code("bash", `
$ grep -rnE "(cacheTag|updateTag|revalidateTag)\\(" app lib
lib/catalog.ts:6:                            cacheTag(\`course:\${id}\`);
app/instructor/courses/[id]/actions.ts:6:    updateTag(\`course-\${id}\`);`, "terminal"),
        p("Một bên đọc, ba bên ghi dữ liệu khóa học (hai action và script import của admin, thứ mà lệnh grep này thậm chí không tìm thấy vì nó không gọi hàm nào trong hai hàm đó), và một lệnh gọi tag có chuỗi không khớp. Trang thanh toán đúng ngay từ đầu: nó đọc giá từ database. Đó chính là lý do người học thấy hai mức giá khác nhau."),

        h2("3. Ý tưởng cốt lõi: mọi cache đều cần câu trả lời cho \"khi nào thứ này sai?\""),
        p("\"Làm cho nhanh\" mới là một nửa yêu cầu. Cache đánh đổi độ mới lấy tốc độ, và nửa còn lại của yêu cầu là mỗi phần dữ liệu được phép cũ đến mức nào và điều gì làm nó cũ. Với một trang khóa học, câu trả lời rất rõ: khóa học thay đổi khi một giảng viên lưu, và một mức giá không bao giờ được cũ một giờ vì trang thanh toán không dùng cache. Trợ lý không được cho biết điều đó, nên nó chọn một thời hạn nghe có vẻ hợp lý rồi đi tiếp. Đó là mẫu hình cần để ý trong code caching được sinh ra: phía đọc thì đầy đủ, phía ghi thì thiếu hoặc làm dở dang."),
        h3("Vì sao một tag sai thất bại trong im lặng"),
        p("Một cache tag chỉ là một chuỗi. Không có gì kiểm tra rằng chuỗi truyền vào `updateTag` hay `revalidateTag` đã từng được truyền vào `cacheTag`, và làm hết hạn một tag không mục nào mang thì không phải là lỗi: nó không làm hết hạn gì cả rồi trả về. `course:42` và `course-42` không liên quan gì đến nhau, y như `course:42` và `banana`. Không có cảnh báo nào lúc build, không có dòng log nào lúc chạy và không có lần kiểm tra kiểu nào thất bại, trừ khi bạn tự dựng một cái."),
        p("Cách bảo vệ rẻ nhất là viết mọi tag ở đúng một nơi và cho nó một kiểu, để một biến thể gõ tay nổi bật khi review và một dạng sai sẽ không compile được:"),
        code("typescript", `
// lib/cache-tags.ts
export type CourseTag = \`course:\${string}\`;
export const courseTag = (id: string): CourseTag => \`course:\${id}\`;

// reader                               // writers
cacheTag(courseTag(id));                updateTag(courseTag(id));`, "one helper for readers and writers"),
        h3("Hàm nào sau một lần lưu?"),
        bullets([
            "**`updateTag(tag)`** (Next.js 16, chỉ trong Server Action) làm hết hạn các mục ngay lập tức; request tiếp theo chờ dữ liệu mới. Hãy dùng nó khi người vừa lưu sẽ nhìn vào kết quả: trang quản lý của giảng viên.",
            "**`revalidateTag(tag, \"max\")`** đánh dấu các mục là stale; request tiếp theo vẫn nhận nội dung cũ trong khi một bản mới được dựng (stale-while-revalidate). Hãy dùng nó cho các event chạy nền, chẳng hạn một webhook từ hệ thống thanh toán, nơi thêm một lần xem bản stale là chấp nhận được.",
            "**Không hàm nào cả**, nếu giá trị không bao giờ được phép stale ở nơi nó được dùng. Trang thanh toán cố ý đọc giá từ database, và đó là thiết kế đúng: cache để hiển thị, còn tiền thì được quyết định trên dữ liệu mới.",
        ]),
        callout("warning", "Kiểm tra API của phiên bản bạn dùng",
            "updateTag và revalidateTag(tag, profile) hai tham số là API của Next.js 16; Next.js 15 chỉ có revalidateTag(tag). Gắn tag dựa trên fetch, fetch(url, { next: { tags } }), và unstable_cache cũng tồn tại. Hãy đọc hướng dẫn caching cho phiên bản trong package.json của bạn trước khi chép một bản sửa."),
        h3("Khi nào hoàn toàn không nên cache dữ liệu trang"),
        p("Nếu dữ liệu đổi gần như ở mọi request, hoặc trang vốn đã đủ nhanh, cache thêm vào một vấn đề invalidate mà không đem lại lợi ích đo được nào. Hãy đo trước: trang khóa học mất 600 ms vì một truy vấn bài học chậm, và một index có lẽ đã sửa được nó mà không gây ra chút dữ liệu cũ nào. Ở đây cache là công cụ đúng vì dữ liệu được đọc hàng nghìn lần cho mỗi lần chỉnh sửa, nhưng chỉ khi đi cùng một kế hoạch cho phía ghi."),

        challenge("chal_quiz_nrc_321"),

        h2("4. Review code caching do AI sinh ra"),
        p("Một trợ lý có thể thêm cache trong vài giây. Nó không thể biết các đường ghi của bạn trừ khi bạn nói cho nó, và kết quả trông vẫn như đã hoàn chỉnh. Bạn là người phải chứng minh dữ liệu vẫn đúng. Với mọi thao tác đọc được cache trong một diff, hãy trả lời các câu sau:"),
        numbered([
            "**Key là gì, các tag là gì, thời hạn là bao lâu?** Hãy ghi chúng ra. Một thao tác đọc được cache mà không có tag chỉ có thể được làm mới theo thời gian hoặc theo path.",
            "**Ai ghi dữ liệu này?** Grep theo bảng, không phải theo API cache: `grep -rn \"db.course.update\\|db.course.upsert\" app lib scripts`. Mỗi kết quả tìm được cần một lệnh gọi revalidation, hoặc một lý do được ghi lại vì sao một bản stale là chấp nhận được trong suốt thời hạn đó.",
            "**Các chuỗi tag có khớp không?** Mọi bên ghi nên gọi cùng helper với bên đọc. Một template literal dựng tag bên ngoài helper là một góp ý review.",
            "**Người vừa lưu có cần thấy thay đổi không?** Vậy thì dùng `updateTag` trong Server Action, không phải `revalidateTag(tag, \"max\")`.",
            "**Bài kiểm thử ghi rồi đọc nằm ở đâu?** Sự cố lọt qua review vì không ai lưu rồi nhìn lại. Hãy yêu cầu trợ lý viết bài kiểm thử đó trong cùng prompt, và chạy nó.",
        ]),
        p("Một prompt tốt hơn lẽ ra đã mang theo nửa còn thiếu: \"Cache getCourse cho trang khóa học. Giảng viên chỉnh sửa khóa học trong saveCourseDetails và changeCoursePrice; sau khi lưu, giảng viên phải thấy thay đổi ở request tiếp theo. Dùng một helper tag duy nhất cho bên đọc và bên ghi, và thêm một bài kiểm thử lưu rồi đọc.\""),
        p("Giờ hãy tự review code của trợ lý. Starter chứa một mô hình của data cache trong Next.js trên một đồng hồ giả: `cached(...)` với tag và thời hạn, `updateTag` làm hết hạn ngay lập tức và `revalidateTag(tag, \"max\")` đánh dấu các mục là stale. Runner đọc trang khóa học, lưu tiêu đề và giá rồi dịch chuyển đồng hồ. Các bài kiểm thử công khai đạt trên code của trợ lý, đúng như lần review: các thao tác đọc được cache. Các bài kiểm thử ẩn thì lưu rồi đọc."),
        challenge("chal_coding_nrc_322"),

        h2("5. Cách kiểm chứng bản sửa"),
        bullets([
            "**Một bài kiểm thử ghi-rồi-đọc cho mỗi bên ghi.** Đọc (MISS), đọc (HIT), lưu, đọc: lần đọc tiếp theo phải là MISS với giá trị mới, và một lần đọc khóa học khác phải vẫn là HIT. Một bản sửa xóa toàn bộ cache đạt nửa đầu và trượt nửa sau.",
            "**Log miss trên một bản preview.** Lưu một mức giá và tải lại một lần: đúng một dòng `[cache miss] getCourse 42`, và trang hiển thị giá mới ngay ở lần tải lại đầu tiên đó.",
            "**Một phép kiểm tra tính nhất quán của giá.** So sánh giá trên trang khóa học với giá mà endpoint thanh toán trả về cho cùng khóa học sau một lần chỉnh sửa. Chúng phải khớp ngay ở lần tải lại đầu tiên.",
            "**Một lệnh grep trong CI.** Làm build thất bại khi `cacheTag(`, `updateTag(` hoặc `revalidateTag(` được gọi với một template literal bên ngoài `lib/cache-tags.ts`.",
        ]),
        code("typescript", `
// catalog.test.ts - Vitest, against a test database
test("a saved price is visible on the next read of the course page", async () => {
  await getCourse("42");                                  // fill the cache
  await changeCoursePrice("42", 199000);
  const course = await getCourse("42");
  expect(course?.price).toBe(199000);
});`, "the test the pull request did not have"),
        p("Chạy bài kiểm thử này cần một môi trường kiểm thử trong đó cache và server action hoạt động như trong production, mà trong một ứng dụng Next.js thường có nghĩa là một bài kiểm thử end-to-end chạy trên `next build && next start` (Playwright là lựa chọn phổ biến). Mô hình trong thử thách cho phép bạn kiểm tra cùng logic đó trong vài mili giây."),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Tag được gõ tay ở hai nơi.** `course:${id}` ở bên đọc, `course-${id}` ở bên ghi. Cách nhận ra: grep mọi lệnh gọi tag và so sánh các chuỗi, hoặc dùng một helper duy nhất.",
            "**Một bên ghi hoàn toàn không có revalidation.** Thường là đường ghi thứ hai hoặc thứ ba: một action giá, một lần import của admin, một cron job. Cách nhận ra: grep theo lệnh cập nhật database, không phải theo API cache.",
            "**revalidateTag ở nơi người chỉnh sửa cần read-your-own-writes.** Người chỉnh sửa tải lại và thấy giá trị cũ một lần. Cách nhận ra: trang đúng ở lần tải lại thứ hai nhưng không đúng ở lần đầu.",
            "**Sửa bằng cách xóa mọi thứ.** `revalidatePath(\"/\", \"layout\")` hoặc một cache hoàn toàn không có thời hạn. Cách nhận ra: các trang không liên quan bị miss sau mỗi lần lưu, và tải database tăng lên.",
            "**Phê duyệt một cache không có yêu cầu về độ cũ.** Cách nhận ra: prompt hoặc pull request nói \"nhanh\" nhưng không nói \"thứ này được phép cũ đến mức nào, và điều gì làm nó đổi\".",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Một cache mới chỉ là nửa thiết kế cho tới khi mọi bên ghi dữ liệu được cache đều revalidate nó; \"làm cho nhanh\" mà không có yêu cầu về độ mới sẽ tạo ra một trang vừa nhanh vừa sai.",
            "Tag là những chuỗi không được kiểm tra: một chỗ không khớp sẽ không làm hết hạn gì cả, trong im lặng. Hãy dựng tag bằng một helper có kiểu duy nhất, dùng chung cho bên đọc và bên ghi.",
            "Dùng updateTag trong Server Action khi người chỉnh sửa phải thấy thay đổi ngay, revalidateTag(tag, \"max\") cho các event chạy nền, và chứng minh cả hai bằng một bài kiểm thử ghi-rồi-đọc, đồng thời kiểm tra rằng dữ liệu không liên quan vẫn còn trong cache.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Next.js: Caching and Revalidating (Previous Model, mô hình mặc định khóa học này dùng) - nextjs.org/docs/app/guides/caching-without-cache-components, và Caching with Cache Components - nextjs.org/docs/app/getting-started/caching",
            "Tài liệu tham khảo API của Next.js: cacheTag, cacheLife, updateTag và revalidateTag (next/cache)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một thao tác đọc được cache trong một dự án bạn đang làm. Grep mọi nơi ghi vào cùng bảng đó, kiểm tra rằng mỗi nơi đều revalidate cùng một chuỗi tag, và viết bài kiểm thử lưu-rồi-đọc. Sau đó nhờ một trợ lý AI thêm cache cho một thao tác đọc khác, đưa cho nó các đường ghi và yêu cầu về độ mới trong prompt, rồi so sánh câu trả lời của nó với câu trả lời bạn nhận được từ \"làm cho nhanh\"."),
    ],
});
