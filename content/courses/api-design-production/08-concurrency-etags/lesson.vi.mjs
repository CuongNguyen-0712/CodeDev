// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cập nhật đồng thời: ETag & If-Match",
    description:
        "Hai giảng viên cùng sửa một khóa học và một người âm thầm mất một giờ làm việc: PATCH cuối cùng thắng. Bạn sẽ học vì sao một transaction database không thể bảo vệ một lần sửa trải qua hai HTTP request, cách một cột version, một ETag và If-Match biến lost update thành một 412 Precondition Failed mà trình soạn thảo xử lý được, khi nào bạn không cần đến chúng, cách If-None-Match và 304 tiết kiệm băng thông cho GET, và vì sao một weak ETag không bao giờ bảo vệ được một thao tác ghi.",

    scenario: {
        role: "Lập trình viên backend, CodeDev course authoring API",
        problem:
            "Giảng viên Lan viết lại mô tả của khóa học SQL Basics và lưu lúc 09:14. Khi cô mở trang khóa học lúc 09:20, đoạn text của cô đã biến mất và mô tả cũ đã quay lại. Không ai xóa nó: đồng nghiệp của cô là Minh đã mở cùng khóa học đó trong trình soạn thảo lúc 09:10, chỉ đổi tiêu đề, và lưu lúc 09:15. Trình soạn thảo gửi mọi field của form trong PATCH, nên lần lưu của Minh ghi lại phần mô tả anh đã tải năm phút trước. Cả hai request đều trả 200 OK. API không có cách nào biết form của Minh đã lỗi thời.",
    },

    content: [
        h2("1. Sự cố: lần lưu cuối cùng thắng"),
        p("Báo cáo bug của Lan nói \"các thay đổi của tôi đã biến mất\". Audit log của API trình soạn thảo khóa học cho thấy chúng không bị mất do tình cờ; chúng bị ghi đè bởi một request trông hoàn toàn hợp lệ:"),
        code("text", `
09:10:04  GET   /courses/42  user=minh  200   description="Learn SQL step by step."
09:11:40  GET   /courses/42  user=lan   200   description="Learn SQL step by step."
09:14:30  PATCH /courses/42  user=lan   200   {"title":"SQL Basics","description":"Write your first queries against a real catalog...","level":"beginner"}
09:15:02  PATCH /courses/42  user=minh  200   {"title":"SQL Basics for Analysts","description":"Learn SQL step by step.","level":"beginner"}`, "course audit log"),
        p("Đây là một **lost update**. Mỗi người thực hiện một chu trình đọc-sửa-ghi: đọc khóa học, đổi một field trong trình duyệt, ghi toàn bộ form trở lại. Hai chu trình chồng lên nhau về thời gian - Minh đọc trước khi Lan ghi và ghi sau cô - nên lần ghi của Minh dựa trên dữ liệu không còn đúng nữa. Server chấp nhận nó vì không gì trong request cho biết form được dựng từ phiên bản nào của khóa học."),
        p("Chỉ gửi các field đã thay đổi lẽ ra đã cứu được phần mô tả của Lan lần này, nhưng không cứu được lần sau khi hai người cùng sửa một field, hoặc các field phải khớp với nhau (giá và đơn vị tiền tệ, thứ tự bài học). Cách sửa thật sự là để server biết client đã bắt đầu từ phiên bản nào."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Hai terminal, một khóa học, hai lần lưu được dựng từ cùng một lần đọc:"),
        code("bash", `
# both instructors load the course
curl -s https://api.codedev.test/courses/42 -H "Authorization: Bearer $LAN" | jq .description
"Learn SQL step by step."

# Lan saves first
curl -s -o /dev/null -w "%{http_code}\\n" -X PATCH https://api.codedev.test/courses/42 \\
  -H "Authorization: Bearer $LAN" -H "Content-Type: application/json" \\
  -d '{"title":"SQL Basics","description":"Write your first queries...","level":"beginner"}'
200

# Minh saves the form he loaded before Lan's save
curl -s -o /dev/null -w "%{http_code}\\n" -X PATCH https://api.codedev.test/courses/42 \\
  -H "Authorization: Bearer $MINH" -H "Content-Type: application/json" \\
  -d '{"title":"SQL Basics for Analysts","description":"Learn SQL step by step.","level":"beginner"}'
200

curl -s https://api.codedev.test/courses/42 | jq .description
"Learn SQL step by step."`, "terminal"),
        p("Hai câu trả lời `200` và một thay đổi bị mất. Để ý điều gì sẽ **không** giúp được: hai PATCH request cách nhau 32 giây, mỗi request chạy một `UPDATE` ngắn, và transaction của chúng không bao giờ chồng lên nhau. Một isolation level chặt hơn hay một row lock bên trong transaction không có gì để bắt. Giá trị lỗi thời nằm trong trình duyệt của Minh suốt năm phút, bên ngoài mọi transaction - và bạn không thể giữ một lock database trong lúc một người đang gõ."),

        h2("3. Optimistic concurrency: gửi lại phiên bản bạn đã bắt đầu"),
        p("HTTP đã có sẵn các mảnh ghép, được định nghĩa trong RFC 9110:"),
        numbered([
            "**Server gắn nhãn cho mỗi representation bằng một `ETag`.** Một entity tag là một chuỗi mờ, nằm trong dấu ngoặc kép, thay đổi mỗi khi resource thay đổi: `ETag: \"v7\"`.",
            "**Client gửi nó lại khi ghi bằng `If-Match`.** `If-Match: \"v7\"` nghĩa là: chỉ áp dụng PATCH này nếu khóa học vẫn là phiên bản tôi đã tải.",
            "**Server kiểm tra và ghi trong một bước.** Nếu phiên bản hiện tại vẫn là 7, cập nhật được áp dụng và response mang ETag mới, `\"v8\"`. Nếu không, không gì được ghi và câu trả lời là **`412 Precondition Failed`**.",
            "**Client xử lý 412 như một lần gộp, không phải một lần thử lại.** Nó tải khóa học hiện tại, cho người dùng thấy những gì đã thay đổi (\"Lan đã cập nhật mô tả lúc 09:14\") và cho họ lưu đè lên phiên bản mới.",
        ]),
        p("Cách này gọi là concurrency **lạc quan** (optimistic): nó giả định xung đột hiếm khi xảy ra, không giữ lock nào trong lúc người dùng sửa, và phát hiện xung đột lúc lưu. Phương án còn lại, một lock bi quan kiểu \"Lan đang giữ\" trong trình soạn thảo, là một tính năng sản phẩm với các vấn đề riêng (lock bị quên, lock hết thời gian) và chỉ đáng làm cho những tài liệu mà nhiều người sửa liên tục."),
        h3("Cột version"),
        p("ETag cần một giá trị thay đổi ở mỗi lần ghi và `UPDATE` có thể so sánh được. Một cột số nguyên `version` là lựa chọn đơn giản nhất: nó không thể trùng nhau như hai timestamp được ghi trong cùng một mili giây, và nó không phụ thuộc vào đồng hồ của server nào."),
        code("sql", `
ALTER TABLE courses ADD COLUMN version integer NOT NULL DEFAULT 1;

-- PATCH /courses/42 with If-Match: "v7"
UPDATE courses
SET title = $2, description = $3, level = $4,
    version = version + 1, updated_at = now()
WHERE id = $1 AND version = $5          -- $5 = 7, parsed from If-Match
RETURNING id, title, description, level, version;`, "update-course.sql"),
        p("Phép kiểm tra và thao tác ghi là cùng một câu lệnh, nên hai lần lưu của phiên bản 7 không thể cùng thành công: lần đầu biến hàng đó thành phiên bản 8, và `WHERE version = 7` của lần thứ hai không khớp gì cả. Khi đó `UPDATE 0` có hai nguyên nhân khả dĩ, và chúng nhận các câu trả lời khác nhau: khóa học không tồn tại (`404`), hoặc nó tồn tại với một phiên bản khác (`412`). Một `SELECT` thêm sẽ phân biệt chúng."),
        h3("Bắt buộc có điều kiện tiên quyết"),
        p("Một client hoàn toàn không gửi `If-Match` sẽ lại gặp cảnh lần ghi cuối cùng thắng. Khi mọi client của API trình soạn thảo đã gửi nó, hãy từ chối các thao tác ghi thiếu nó bằng **`428 Precondition Required`** (RFC 6585), để một script cũ hay một client bị bỏ quên không thể lặng lẽ đưa lost update trở lại. Trong giai đoạn chuyển đổi, ghi log các request đến mà không có `If-Match` và bật quy tắc khi log trống."),
        h3("Khi nào bạn không cần nó"),
        bullets([
            "**Thao tác ghi chỉ cho thêm.** `POST /courses/42/comments` và `POST /submissions` thêm hàng; không gì bị ghi đè, nên không có gì để mất.",
            "**Thay đổi nguyên tử không phụ thuộc vào những gì client đã đọc.** `UPDATE courses SET enrolled_count = enrolled_count + 1` đọc và ghi trong một câu lệnh. Thêm một bài học vào danh sách bằng `INSERT` riêng của nó cũng vậy.",
            "**Dữ liệu chỉ một người sửa.** Hồ sơ của chính một người học được sửa từ một thiết bị hiếm khi xung đột; một 412 ở đó chủ yếu gây phiền. Hãy thêm nó khi bạn thấy hai tab hoặc hai thiết bị ghi đè lên nhau.",
        ]),

        challenge("chal_quiz_adp_321"),

        h2("4. Strong ETag và weak ETag, If-Match và If-None-Match"),
        p("Một ETag là **strong** (`\"v8\"`) hoặc **weak** (`W/\"v8\"`). Một strong ETag thay đổi mỗi khi các byte của representation thay đổi. Một weak ETag chỉ hứa rằng hai representation đủ tương đương đối với client - ví dụ cùng một khóa học được render với khoảng trắng khác hoặc một timestamp khác ở footer."),
        p("RFC 9110 dùng hai hàm so sánh, và hàm nào được áp dụng phụ thuộc vào header:"),
        bullets([
            "**`If-Match` dùng so sánh strong**: hai tag chỉ khớp nếu không tag nào là weak và các giá trị trong ngoặc kép giống hệt nhau. Một weak tag không bao giờ khớp. Đây là chủ ý: một thao tác ghi phải dựa trên đúng phiên bản bạn đã đọc.",
            "**`If-None-Match` dùng so sánh weak**: `W/\"v8\"` và `\"v8\"` khớp nhau. Nó được dùng cho caching, nơi \"tương đương\" là đủ tốt.",
        ]),
        callout("warning", "Express tự tạo weak ETag cho bạn",
            "NestJS trên Express adapter thừa hưởng cài đặt etag mặc định của Express: mọi body response gửi qua res.send nhận một weak ETag như W/\"5c1-...\", được tính từ hash của body sau khi handler của bạn đã chạy. Điều đó hữu ích cho các câu trả lời 304 cho GET, vô dụng với If-Match, và nó che khuất logic ETag của riêng bạn. Hãy tắt nó cho API và tự đặt ETag: app.set(\"etag\", false) trên một NestExpressApplication. Cũng hãy kiểm tra các proxy của bạn: một số proxy (ví dụ nginx khi nén một response) biến một strong ETag thành weak."),
        h3("If-None-Match và 304 cho GET"),
        p("Cùng một ETag giúp tiết kiệm băng thông khi đọc. Client gửi ETag nó đã cache trong `If-None-Match`; nếu ETag hiện tại của server khớp, server trả **`304 Not Modified`** không có body, và client dùng bản sao của nó. Trình soạn thảo khóa học poll `GET /courses/42` mỗi 30 giây để hiện \"Lan cũng đang sửa\": với 304, hầu hết các lần poll đó không mang body."),
        p("Một 304 chỉ tiết kiệm công sức của server nếu server quyết định được nó **trước khi** làm việc. ETag tự động của Express được tính từ body response, nên các truy vấn database cho khóa học và 30 bài học của nó đã chạy xong khi nó trả 304. Với một cột version, một `SELECT version` có index là đủ để trả lời, và truy vấn nặng chỉ chạy khi khóa học đã thay đổi. Hãy nhớ rằng ETag phải thay đổi mỗi khi bất cứ thứ gì trong representation thay đổi: nếu response của khóa học có kèm các bài học, việc sửa một bài học cũng phải tăng version của khóa học (hoặc ETag phải kết hợp cả hai), nếu không client sẽ giữ một danh sách bài học lỗi thời đằng sau một 304."),

        h2("5. Ví dụ minh họa: controller khóa học"),
        code("typescript", `
// courses/etag.ts
export const etagFor = (version: number) => \`"v\${version}"\`;

// If-Match: strong comparison - weak tags never match. "*" matches any existing course.
export function ifMatchVersion(header: string): number | "any" | null {
    const tags = header.split(",").map((tag) => tag.trim());
    if (tags.includes("*")) return "any";
    const strong = tags.map((tag) => /^"v(\\d+)"$/.exec(tag)).find((match) => match !== null);
    return strong ? Number(strong[1]) : null;
}

// If-None-Match: weak comparison - ignore a W/ prefix on either side.
export function ifNoneMatchHits(header: string, version: number): boolean {
    const opaque = (tag: string) => tag.trim().replace(/^W\\//, "");
    return header.split(",").some((tag) => opaque(tag) === "*" || opaque(tag) === etagFor(version));
}`, "etag.ts"),
        code("typescript", `
// courses/courses.controller.ts
@Get(":id")
async findOne(
    @Param("id", ParseIntPipe) id: number,
    @Headers("if-none-match") ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
) {
    const version = await this.courses.currentVersion(id);          // SELECT version ... (indexed)
    if (version === null) throw new NotFoundException({ code: "course_not_found" });
    res.setHeader("ETag", etagFor(version));
    res.setHeader("Cache-Control", "private, no-cache");             // cache, but revalidate every time
    if (ifNoneMatch && ifNoneMatchHits(ifNoneMatch, version)) {
        res.status(304);
        return;                                                     // the heavy query never runs
    }
    return this.courses.findWithLessons(id);
}

@Patch(":id")
async update(
    @Param("id", ParseIntPipe) id: number,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() dto: UpdateCourseDto,
    @Res({ passthrough: true }) res: Response,
) {
    if (!ifMatch) {
        throw new HttpException({ code: "precondition_required", message: "Send If-Match with the ETag you loaded." }, 428);
    }
    const expected = ifMatchVersion(ifMatch);
    const updated = expected === null ? null : await this.courses.update(id, dto, expected); // the UPDATE ... WHERE version = $5
    if (!updated) {
        const current = await this.courses.currentVersion(id);
        if (current === null) throw new NotFoundException({ code: "course_not_found" });
        res.setHeader("ETag", etagFor(current));
        throw new PreconditionFailedException({
            code: "edit_conflict",
            message: "The course was changed after you loaded it. Reload it and apply your change again.",
            details: { currentEtag: etagFor(current) },
        });
    }
    res.setHeader("ETag", etagFor(updated.version));
    return updated;
}`, "courses.controller.ts"),
        p("Body của 412 tuân theo error contract của khóa học: một `code` ổn định để trình soạn thảo rẽ nhánh (`edit_conflict`), một message mà con người đọc được, và ETag hiện tại trong `details` để client biết cần tải phiên bản nào. Handler của trình soạn thảo rất ngắn: khi gặp `edit_conflict`, lấy khóa học, hiện diff giữa các field người dùng đã đổi và các giá trị mới, và giữ ETag mới cho lần lưu tiếp theo."),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Bản tái hiện, có header.** Tải khóa học hai lần và giữ ETag, lưu với `If-Match: \"v7\"` từ terminal thứ nhất (200, `ETag: \"v8\"`), rồi lưu với cùng `If-Match` từ terminal thứ hai (412, không gì được ghi). `curl -i` cho thấy status và ETag mới.",
            "**Một bài kiểm thử e2e với hai lần lưu.** Gửi song song hai PATCH request với cùng `If-Match` bằng `Promise.all`: đúng một request phải trả 200 và một trả 412, và `version` của khóa học phải tăng lên một.",
            "**Đường đi 304.** `curl -i -H 'If-None-Match: \"v8\"'` phải trả 304 với body rỗng. Bật query logging (hoặc đếm số lần gọi trên một repository giả) và kiểm tra rằng truy vấn bài học không chạy.",
            "**Không có weak ETag trên API.** `curl -sI https://api.codedev.test/courses/42 | grep -i etag` phải in ra `ETag: \"v8\"`, không phải `W/...`; kiểm tra lại qua proxy của production.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Kiểm tra version trong code, rồi cập nhật theo id.** `if (course.version !== expected) throw ...; await repo.update(id, dto)` vẫn có cùng race condition như trước giữa phép kiểm tra và thao tác ghi. Cách nhận ra: `WHERE` của `UPDATE` chỉ chứa id.",
            "**So sánh header như chuỗi.** `req.headers[\"if-match\"] === etag` chấp nhận weak tag và thất bại với một danh sách (`\"v7\", \"v8\"`) hoặc khoảng trắng thừa. Cách nhận ra: một bài kiểm thử với `If-Match: W/\"v8\"` nhận 200. Hãy phân tích các tag và so sánh theo quy tắc của header.",
            "**Tự động thử lại một 412 với ETag mới.** Client gửi lại cùng body lỗi thời và dù sao vẫn ghi đè thay đổi của người kia. Cách nhận ra: handler 412 gọi lại cùng hàm lưu mà không hỏi người dùng.",
            "**Một ETag không bao phủ toàn bộ representation.** Response của khóa học có kèm các bài học, nhưng chỉ `courses.version` đi vào ETag; sửa một bài học khiến client mắc kẹt với một 304 lỗi thời. Cách nhận ra: sửa tiêu đề một bài học rồi GET khóa học với ETag cũ.",
            "**Để If-Match là tùy chọn mãi mãi.** Mỗi client quên gửi nó lại đưa cảnh lần ghi cuối cùng thắng trở lại. Cách nhận ra: đếm các PATCH request không có `If-Match` trong access log; trả 428 khi con số đó về không.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Một lost update xảy ra giữa hai HTTP request, nên transaction database không thể ngăn nó; client phải gửi lại phiên bản nó đã bắt đầu (`If-Match`), và server phải kiểm tra và ghi trong một `UPDATE ... WHERE version = $expected`.",
            "Một điều kiện tiên quyết thất bại là `412 Precondition Failed` kèm ETag hiện tại, được xử lý bằng cách tải lại và gộp, không bao giờ bằng cách gửi lại cùng body; thiếu điều kiện tiên quyết có thể là `428`.",
            "Dùng strong ETag từ một cột version cho thao tác ghi; `If-None-Match` và `304` dùng so sánh weak và chỉ tiết kiệm công sức thật khi server tính được ETag trước truy vấn tốn kém.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9110, HTTP Semantics: mục 8.8.3 (ETag) và 8.8.3.2 (Comparison), 13.1.1 (If-Match), 13.1.2 (If-None-Match), 15.4.5 (304 Not Modified), 15.5.13 (412 Precondition Failed) - rfc-editor.org/rfc/rfc9110",
            "RFC 6585, Additional HTTP Status Codes: mục 3 (428 Precondition Required)",
            "Express API reference: cài đặt ứng dụng etag",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm luồng 412 vào một trình soạn thảo khóa học của riêng bạn: giữ ETag trong state của trình soạn thảo, hiện diff từng field khi một lần lưu trả về edit_conflict, và viết bài kiểm thử e2e với hai lần lưu song song. Sau đó đo đường đi 304: đếm số truy vấn database cho 100 lần poll một khóa học không đổi, có và không có If-None-Match."),
    ],
});
