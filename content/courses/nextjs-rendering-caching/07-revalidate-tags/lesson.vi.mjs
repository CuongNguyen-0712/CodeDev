// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Revalidation theo tag & path sau khi chỉnh sửa",
    description:
        "Một giảng viên chuyển một khóa học từ React sang Testing: trang Testing hiển thị nó ngay, trang React giữ nó hàng giờ, và bản hotfix revalidate toàn bộ site sau mỗi lần lưu đã nhân tải database lên mười lăm lần. Bạn sẽ học cách đặt tên cho dữ liệu được cache bằng tag, ghi lại trang nào đọc tag nào, ánh xạ mỗi domain event tới tập tag và path nhỏ nhất mà nó làm sai, chọn giữa revalidateTag, updateTag và revalidatePath trong Next.js 16, và chứng minh phép ánh xạ bằng một bài kiểm thử dạng bảng.",

    scenario: {
        role: "Lập trình viên full-stack, nhóm catalog của CodeDev",
        problem:
            "Thứ Hai, một giảng viên chuyển \"Testing React Apps\" từ danh mục React sang danh mục Testing mới. Trang https://app.codedev.test/courses?category=testing hiển thị khóa học chỉ sau vài giây, nhưng trang danh mục React vẫn liệt kê nó tới tận hôm sau, và người học bấm vào nó từ đó lại tới một khóa học gắn nhãn Testing. Một đồng đội đã ship một bản hotfix gọi revalidatePath(\"/\", \"layout\") sau mỗi lần lưu trong trang quản lý của giảng viên. Trang React đã được sửa, và sáng hôm sau dashboard database cho thấy số truy vấn catalog tăng mười lăm lần trong một ngày chỉnh sửa bình thường.",
    },

    content: [
        h2("1. Sự cố: một lần chỉnh sửa, hai câu trả lời sai"),
        p("Dữ liệu catalog trên CodeDev được cache và gắn tag. Trang khóa học đọc `course:<id>`, catalog `/courses` đọc `courses:list`, và mỗi trang danh mục đọc `courses:category:<category>`. Đây là server action đã lưu thay đổi danh mục:"),
        code("typescript", `
// app/instructor/courses/[id]/actions.ts - as shipped
"use server";
import { updateTag } from "next/cache";

export async function changeCategory(courseId: string, category: string) {
  await db.course.update({ where: { id: courseId }, data: { category } });
  updateTag(\`course:\${courseId}\`);
  updateTag(\`courses:category:\${category}\`);   // the new category only
}`, "actions.ts (first version)"),
        p("Hãy đọc nó theo cách cache nhìn thấy. Ba mục trong cache hiển thị khóa học trước lần chỉnh sửa: dữ liệu khóa học, các thẻ của danh mục React và các thẻ của catalog. Action làm hết hạn hai thứ: dữ liệu khóa học và các thẻ của danh mục **mới**, nơi chưa hiển thị khóa học. Các thẻ React vẫn giữ khóa học, và không có gì báo cho chúng điều ngược lại. Chúng ở đó cho tới khi lần revalidation theo thời gian chạy vào hôm sau."),
        p("Bản hotfix đi theo hướng ngược lại:"),
        code("typescript", `
// "fix": refresh everything after every save
await db.course.update({ where: { id: courseId }, data: patch });
revalidatePath("/", "layout");`, "actions.ts (hotfix)"),
        p("`revalidatePath(\"/\", \"layout\")` nhắm vào root layout, thứ mọi trang dùng chung, nên mọi trang được cache và dữ liệu phía sau chúng đều được làm mới ở lần truy cập tiếp theo. Giảng viên lưu thường xuyên: giờ một lần sửa lỗi chính tả trong mô tả của một bài học buộc catalog, mọi trang danh mục và mọi trang khóa học phải dựng lại từ database. Đúng, nhưng tốn kém hơn nhiều so với mức cần thiết."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Một hàm được đánh dấu `\"use cache\"` chỉ chạy phần thân khi cache miss, nên một dòng log bên trong phần thân chính là một bộ đếm miss. Nhóm catalog đã thêm một dòng như vậy vào mỗi hàm dữ liệu trên một bản deploy preview:"),
        code("typescript", `
// lib/catalog.ts
import { cacheLife, cacheTag } from "next/cache";

export async function getCategoryCards(category: string) {
  "use cache";
  cacheTag(\`courses:category:\${category}\`);
  cacheLife("days");
  console.log(\`[cache miss] getCategoryCards \${category}\`);   // runs only when the cache misses
  return db.course.findMany({ where: { category, published: true }, select: cardFields });
}`, "lib/catalog.ts"),
        p("Sau đó họ chuyển khóa học 88 từ React sang Testing trong bản preview và mở cả hai trang danh mục. Với phiên bản đầu tiên của action, log chỉ cho thấy một lần miss cho Testing:"),
        code("text", `
10:02:11  POST /instructor/courses/88   changeCategory 88 -> testing
10:02:15  GET  /courses?category=testing  [cache miss] getCategoryCards testing
10:02:19  GET  /courses?category=react    (no miss: served from the cache, still lists course 88)`, "preview server log"),
        p("Với bản hotfix, cùng một lần chỉnh sửa đó kéo theo một lần miss trên mọi hàm dữ liệu mà các trang tiếp theo cần. Các con số trong production kể cùng câu chuyện ở dạng tổng hợp:"),
        code("text", `
catalog queries per hour   before hotfix   after hotfix
getCourse                       310            4 870
getCategoryCards                 95            1 420
getCatalogCards                  40              610`, "database dashboard, weekday 09:00-10:00"),
        p("Cả hai phiên bản đều trượt cùng một bài kiểm tra, từ hai phía ngược nhau. Mục tiêu là **không thừa, không thiếu**: mọi mục trong cache hiển thị dữ liệu đã đổi đều được làm mới, và không mục nào khác bị đụng tới."),

        h2("3. Ý tưởng cốt lõi: tag đặt tên cho dữ liệu, event đặt tên cho thay đổi"),
        p("Một cache tag là một nhãn bạn gắn vào một mục trong cache khi lưu nó. Sau đó, một lệnh gọi với nhãn đó đánh dấu mọi mục mang nó là đã lỗi thời, bất kể nó được dùng ở đâu: trong một trang, một layout hay một hàm được cache khác. Bạn không cần biết URL nào hiển thị dữ liệu. Bạn cần biết **lần chỉnh sửa đã đổi dữ liệu nào**."),
        p("Điều đó biến revalidation thành hai bảng nhỏ bạn chỉ cần viết ra một lần:"),
        numbered([
            "**Ai đọc gì.** Với mỗi thao tác đọc được cache: tag của nó và các field nó hiển thị. Dữ liệu khóa học `course:<id>` chứa mọi thứ về một khóa học. Các thẻ `courses:list` và `courses:category:<c>` chứa tiêu đề, giá, slug, danh mục và tên giảng viên của các khóa học **đã xuất bản**. Tên giảng viên nằm dưới `instructor:<id>`.",
            "**Mỗi event đổi gì.** Với mỗi domain event: field nào đã đổi, cho khóa học hay giảng viên nào, và các field đó có xuất hiện trong một thao tác đọc ở bảng 1 không.",
        ]),
        p("Tag được so sánh như nguyên một chuỗi. Không có tiền tố, wildcard hay phân cấp nào giữa chúng, dù tên gọi gợi ý như thế nào. Một mục hết hạn khi một trong các tag mà nó **được lưu kèm** bị làm hết hạn, nên nếu một mục phải đến được từ hai event, hãy lưu nó với cả hai tag."),
        p("Ghép hai bảng lại cho ra các mục tiêu. Một lần sửa mô tả đổi một field mà chỉ dữ liệu khóa học hiển thị, nên nó cần `course:<id>` và không gì khác. Một lần chuyển danh mục đổi một field của thẻ và chuyển khóa học giữa hai danh sách danh mục: danh sách cũ phải bỏ nó ra và danh sách mới phải thêm nó vào. Một bản nháp chưa xuất bản không nằm trên thẻ nào, nên chỉnh sửa nó không bao giờ đụng tới một danh sách."),
        h3("Tag hay path?"),
        p("`revalidatePath(path)` làm mới những gì được cache cho một URL (hoặc, với `\"layout\"`, một layout và mọi thứ bên dưới nó). Hãy dùng nó khi vấn đề nằm ở **URL**, không phải ở một phần dữ liệu:"),
        bullets([
            "Một URL bắt đầu hoặc thôi tồn tại: một khóa học được xuất bản hoặc gỡ xuất bản, hoặc slug của nó đổi (URL cũ phải thôi phục vụ trang, và một trang 404 đã được cache cho URL mới phải bị bỏ đi).",
            "Một phần của trang đến từ một thao tác đọc không có tag. Trên CodeDev, sidebar danh mục của `/courses` (các danh mục kèm số khóa học) là một truy vấn cũ hơn không có tag, nên mọi thứ làm đổi các con số đó cũng revalidate `/courses`. Thêm một tag vào truy vấn đó sau này sẽ loại bỏ nhu cầu này.",
        ]),
        p("Mọi trường hợp khác đều tốt hơn với tag: một lệnh gọi đến được mọi trang dùng dữ liệu đó, kể cả những trang bạn thêm vào năm sau."),
        h3("Next.js 16: ba hàm"),
        bullets([
            "**`updateTag(tag)`**: chỉ dùng trong Server Action. Làm hết hạn các mục ngay bây giờ, nên request tiếp theo chờ dữ liệu mới. Hãy dùng nó khi người thực hiện chỉnh sửa phải thấy nó ngay (read-your-own-writes), như giảng viên lưu biểu mẫu.",
            "**`revalidateTag(tag, \"max\")`**: Server Action và Route Handler. Đánh dấu các mục là stale: khách truy cập tiếp theo có thể vẫn nhận nội dung cũ một lần trong khi một bản mới được dựng ở nền (stale-while-revalidate). Phù hợp với một webhook từ hệ thống thanh toán đã đổi một mức giá.",
            "**`revalidatePath(path, type?)`**: cho các trường hợp URL ở trên.",
        ]),
        callout("warning", "Các API caching thay đổi giữa các phiên bản",
            "Trong Next.js 15 trở về trước, `revalidateTag(tag)` nhận một tham số và không có `updateTag`; trong Next.js 16, dạng một tham số bị deprecated và `\"use cache\"` cùng `cacheTag` và `cacheLife` đòi hỏi tùy chọn Cache Components trong next.config. `fetch(url, { next: { tags: [...] } })` cũng gắn tag cho một lần fetch được cache. Hãy xem hướng dẫn caching cho đúng phiên bản trong package.json của bạn trước khi chép code từ một bài blog."),
        h3("Khi nào không nên revalidate theo event"),
        bullets([
            "**Dữ liệu đổi theo lịch, và có thể trễ một chút.** Một bảng xếp hạng làm mới mỗi 5 phút dùng thời hạn theo thời gian là ổn (bài 2.3). Hệ thống ống dẫn event cho nó là code thừa mà không đem lại lợi ích nào nhìn thấy được.",
            "**Dữ liệu theo từng người dùng.** Lượt đăng ký học, tiến độ và giá riêng không nên nằm trong cache dùng chung chút nào, nên không có gì để revalidate (bài 3.3).",
            "**Xả cache trong hoảng loạn.** `revalidatePath(\"/\", \"layout\")` là hợp lý cho một lần duy nhất sau một lần deploy hỏng hoặc một data migration. Làm mặc định sau mỗi lần lưu, nó tắt cache trong khi bạn vẫn trả giá cho nó.",
        ]),

        challenge("chal_quiz_nrc_311"),

        h2("4. Ví dụ minh họa: gắn tag cho thao tác đọc, rồi sửa action"),
        p("Bắt đầu từ phía đọc. Mỗi hàm được cache nêu tên các tag của nó, và các tag theo một quy ước được viết ở một nơi duy nhất, để bên đọc và bên ghi không thể lệch nhau:"),
        code("typescript", `
// lib/cache-tags.ts - the only place that spells a tag
export const tags = {
  course: (id: string) => \`course:\${id}\`,
  catalog: () => "courses:list",
  category: (c: string) => \`courses:category:\${c}\`,
  instructor: (id: string) => \`instructor:\${id}\`,
};

// lib/catalog.ts
export async function getCourse(id: string) {
  "use cache";
  cacheTag(tags.course(id));
  return db.course.findUnique({ where: { id }, include: { lessons: true } });
}

export async function getCatalogCards() {
  "use cache";
  cacheTag(tags.catalog());
  return db.course.findMany({ where: { published: true }, select: cardFields });
}`, "lib/cache-tags.ts and lib/catalog.ts"),
        p("Sau đó là phía ghi. Action đọc khóa học **trước** lần cập nhật, vì danh mục cũ và slug cũ chính là thứ mà các mục cache cũ đã được lưu dưới đó:"),
        code("typescript", `
"use server";
import { revalidatePath, updateTag } from "next/cache";
import { tags } from "@/lib/cache-tags";

export async function changeCategory(courseId: string, category: string) {
  const before = await db.course.findUniqueOrThrow({ where: { id: courseId } });
  if (before.category === category) return;                 // nothing changed: nothing to revalidate

  await db.course.update({ where: { id: courseId }, data: { category } });

  updateTag(tags.course(courseId));
  if (before.published) {
    updateTag(tags.catalog());                              // the card shows the category
    updateTag(tags.category(before.category));              // drop it from the old list
    updateTag(tags.category(category));                     // add it to the new list
    revalidatePath("/courses");                             // the untagged sidebar counts
  }
}`, "actions.ts (fixed)"),
        p("Viết tay như thế này trong mỗi action thì ổn với một event. Với sáu loại event, rất dễ quên một trường hợp, và sự cố đã xảy ra đúng như vậy. Một cấu trúc tốt hơn là một hàm thuần nhận trạng thái catalog và event rồi trả về các tag và path, cùng những action mỏng gọi hàm đó rồi gọi `updateTag`, `revalidateTag` hoặc `revalidatePath` cho từng kết quả. Một hàm thuần có thể được kiểm thử bằng một bảng event mà không cần server, database hay Next.js."),
        p("Đó chính là thử thách. Bạn nhận các quy ước phía đọc, catalog khóa học trước mỗi event và sáu loại event, gồm cả việc đổi tên giảng viên vốn chỉ đụng tới thẻ của các khóa học **đã xuất bản** của họ, và lần lưu biểu mẫu gửi những field không thực sự đổi."),
        challenge("chal_coding_nrc_312"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Một bài kiểm thử unit dạng bảng cho phép ánh xạ.** Mỗi loại event một dòng, cộng thêm các dòng nhàm chán: một khóa học nháp, một giá trị không đổi, một khóa học không tồn tại. Assert đúng danh sách tag, không phải \"chứa\": một tag thừa là một bug chi phí, một tag thiếu là một bug về tính đúng đắn.",
            "**Bộ đếm miss trên một bản preview.** Thực hiện một lần chỉnh sửa, rồi mở mọi trang hiển thị khóa học và một trang không hiển thị. Mỗi trang hiển thị nó nên log một lần miss; trang không liên quan không nên log lần nào.",
            "**Một ngân sách số truy vấn trong monitoring.** Sau bản sửa, số truy vấn catalog mỗi giờ trên dashboard đã quay về xấp xỉ các con số trước bản hotfix. Hãy giữ panel đó: một lần \"làm mới mọi thứ\" trong tương lai sẽ hiện ra ở đó đầu tiên.",
            "**curl sau lần chỉnh sửa.** `curl -s https://app.codedev.test/courses?category=react | grep -c \"Testing React Apps\"` in ra 0 khi danh mục cũ đã bỏ khóa học ra.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Chỉ revalidate giá trị mới.** Việc chuyển danh mục, slug hoặc giảng viên cũng cần cả giá trị cũ. Cách nhận ra: action không bao giờ đọc bản ghi trước khi cập nhật nó.",
            "**Revalidate mọi thứ.** `revalidatePath(\"/\", \"layout\")` trong một handler lưu. Cách nhận ra: số truy vấn tăng vọt sau một ngày chỉnh sửa bình thường.",
            "**Chuỗi tag được gõ tay ở hai nơi.** `course-42` trong action và `course:42` trong bên đọc không bao giờ khớp, và không gì báo lỗi (bài 3.2). Cách nhận ra: grep tìm các template literal dựng tag bên ngoài một helper duy nhất.",
            "**Coi mọi field được gửi lên là một thay đổi.** Biểu mẫu gửi cả object. Hãy so sánh với giá trị đã lưu trước, nếu không một lần chỉnh sửa không đổi gì vẫn làm mới các danh sách. Cách nhận ra: có miss sau một lần lưu không có thay đổi.",
            "**Quên rằng bản nháp không được liệt kê.** Chỉnh sửa một khóa học chưa xuất bản không cần tag của danh sách. Cách nhận ra: danh sách bị miss trong khi giảng viên đang làm việc trên bản nháp.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Gắn tag cho các thao tác đọc được cache bằng tên của dữ liệu chúng chứa, và ghi lại tag nào hiển thị field nào.",
            "Với mỗi event, revalidate đúng những tag có dữ liệu đã đổi, gồm cả danh mục, slug hoặc danh sách cũ mà mục đó rời khỏi; dùng path khi một URL xuất hiện hoặc biến mất hoặc một thao tác đọc không có tag.",
            "Trong Next.js 16, dùng updateTag trong Server Action khi người chỉnh sửa phải thấy thay đổi ngay, revalidateTag(tag, \"max\") cho các event chạy nền, và kiểm thử phép ánh xạ từ event sang tag như một hàm thuần.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Next.js: Caching and Revalidating (Previous Model, mô hình mặc định khóa học này dùng) - nextjs.org/docs/app/guides/caching-without-cache-components, và Caching with Cache Components - nextjs.org/docs/app/getting-started/caching",
            "Tài liệu tham khảo API của Next.js: cacheTag, updateTag, revalidateTag và revalidatePath (next/cache)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê mọi thao tác đọc được cache trong một dự án Next.js bạn đang làm, kèm tag và các field nó hiển thị, rồi liệt kê mọi mutation kèm các tag nó revalidate. Tìm các thao tác đọc không có tag và các mutation không có revalidation, rồi thêm một dòng log miss vào một hàm được cache để xem một lần chỉnh sửa thực sự làm mới những gì."),
    ],
});
