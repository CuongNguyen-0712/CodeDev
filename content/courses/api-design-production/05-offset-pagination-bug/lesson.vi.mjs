// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: phân trang offset bỏ sót & lặp lại hàng",
    description:
        "Team mobile nhờ một trợ lý AI thêm phân trang cho GET /courses. Nó trả về một next_cursor mờ đúng như yêu cầu, các bài kiểm thử của nó đạt, và nó được merge. Rồi người học bắt đầu thấy cùng một khóa học hai lần khi cuộn, và các khóa học từ một đợt import hàng loạt không bao giờ xuất hiện. Bạn sẽ học cách đọc xem một cursor thực sự chứa gì, vì sao OFFSET trên một thứ tự không duy nhất thất bại theo hai cách khác nhau (các hàng được xuất bản phía trên người đọc, và các hàng bằng nhau trả về theo thứ tự khác), vì sao bài kiểm thử của AI không thể thấy lỗi, cách sửa bằng keyset pagination mà vẫn giữ response contract, và cách review code phân trang được sinh ra trước khi đưa lên.",

    scenario: {
        role: "Lập trình viên backend và người review code, CodeDev API (danh mục khóa học)",
        problem:
            "Từ khi ứng dụng mobile 4.2 đưa infinite scroll vào danh mục, bộ phận hỗ trợ đã thu được 57 ticket: \"Docker Basics hiện hai lần liên tiếp\", \"Tôi đã cuộn hết danh mục mà không thấy các khóa học tiếng Việt mới\". Endpoint đứng sau, GET /courses trên https://api.codedev.test với ?size= và ?cursor=, được viết bằng một trợ lý AI lập trình hai tuần trước, được review bằng cách đọc diff, và được merge vì các bài kiểm thử endpoint của nó đạt. Các ticket dồn vào buổi tối, khi giảng viên xuất bản, và vào ngày 20 tháng 10, sau khi một đợt import hàng loạt xuất bản 40 khóa học trong cùng một giây.",
    },

    content: [
        h2("1. Sự cố: cursor hóa ra là số trang"),
        p("Yêu cầu của team mobile gửi trợ lý nói chính xác về contract nhưng không nói gì về cách cài đặt:"),
        code("text", `
Add pagination to GET /courses. Response: { data, next_cursor }; the app sends
next_cursor back as ?cursor= and stops when it is null. ?size= is optional:
default 20, at most 100. Answer 400 with { code } for a bad size or cursor.
Newest courses first.`, "prompt sent to the AI assistant"),
        p("Đây là method service mà nó tạo ra, đã rút gọn đôi chút. Nó có validation, một cursor mờ, một comment giải thích lý do, và đúng dạng response mà ứng dụng yêu cầu:"),
        code("typescript", `
// courses.service.ts (as merged)
async list(query: ListCoursesDto): Promise<CoursePage> {
  const size = query.size ?? 20;                 // ValidationPipe: integer 1..100
  let page = 1;
  if (query.cursor !== undefined) {
    page = this.decodeCursor(query.cursor);      // throws 400 invalid_cursor
  }
  const rows = await this.db.query(
    \`SELECT id, title, published_at FROM catalog.courses
      WHERE status = 'published'
      ORDER BY published_at DESC
      LIMIT $1 + 1 OFFSET ($2 - 1) * $1\`,
    [size, page],
  );
  return {
    data: rows.slice(0, size),
    // Opaque cursor, so clients cannot depend on page numbers.
    next_cursor: rows.length > size ? this.encodeCursor(page + 1) : null,
  };
}

private encodeCursor(page: number): string {
  return Buffer.from(JSON.stringify({ page })).toString("base64url");
}`, "courses.service.ts"),
        p("Pull request cũng thêm các bài kiểm thử endpoint: seed 8 khóa học xuất bản cách nhau một phút, duyệt danh sách với `size=3`, kỳ vọng id 8-7-6, 5-4-3, 2-1 và một cursor null ở cuối. Chúng đạt. Người review đọc diff, thấy chữ \"cursor\" và một giá trị mờ trong response, rồi phê duyệt."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Bắt đầu với chính cursor. Nó mờ với ứng dụng, không phải với bạn: hãy giải mã cursor từ một ticket."),
        code("bash", `
$ node -e "console.log(Buffer.from('eyJwYWdlIjoyfQ', 'base64url').toString())"
{"page":2}`, "terminal"),
        p("Đó là một số trang. Dù dạng response nói gì, endpoint này phân trang bằng `OFFSET`, và mọi điểm yếu của phân trang offset từ bài 2.1 đã quay lại. Log API của một ticket cho thấy điểm yếu đầu tiên:"),
        code("text", `
19:42:05  GET  /courses?size=20                         200  data[19] = 377 Docker Basics
19:42:20  POST /courses/390/publish  (instructor)       200  published_at = 19:42:20
19:42:31  GET  /courses?size=20&cursor=eyJwYWdlIjoyfQ   200  data[0]  = 377 Docker Basics`, "api.log"),
        p("Khóa học 390 trở thành khóa học mới nhất giữa hai request, nên mọi khóa học khác dịch xuống một vị trí. `OFFSET 20` giờ bỏ qua 19 khóa học đầu của trang 1 cộng với khóa học 390, và trang 2 bắt đầu bằng khóa học đã kết thúc trang 1. Người học cũng không bao giờ thấy khóa học 390 trong lượt cuộn này: nó nằm phía trên chỗ họ đã đi qua."),
        p("Triệu chứng thứ hai không cần lần ghi nào. Chạy trang 1 và trang 2 của một lượt duyệt với `size=2` qua sáu khóa học của đợt import hàng loạt, tất cả có chung một `published_at`, và in ra các id:"),
        code("text", `
GET /courses?size=2                      -> [27, 21]
GET /courses?size=2&cursor=eyJwYWdlIjoyfQ -> [25, 24]
GET /courses?size=2&cursor=eyJwYWdlIjozfQ -> [24, 25]
GET /courses?size=2&cursor=eyJwYWdlIjo0fQ -> [21, 20]
=> 21, 24 and 25 twice; 22, 23 and 26 never`, "the batch import, scrolled two at a time"),
        p("Truy vấn chỉ sắp xếp theo `published_at`. Với các hàng có `published_at` bằng nhau, thứ tự nào cũng là câu trả lời đúng, và PostgreSQL trả chúng theo bất cứ thứ tự nào plan tạo ra: thứ tự vật lý của bảng, thứ tự của các parallel worker, thứ tự mà một phép sort tình cờ để lại. Mỗi truy vấn `OFFSET` cắt phiên bản riêng của nhóm hàng bằng nhau, và các trang không khớp với nhau."),

        h2("3. Ý tưởng cốt lõi: vì sao code của trợ lý trông đúng mà không đúng"),
        p("Trợ lý làm theo yêu cầu từng chữ: response có `data` và `next_cursor`, cursor mờ, size được validate. Điều nó không làm là phần mà yêu cầu không nói rõ: biến cursor thành một **vị trí** trong một **thứ tự toàn phần**. Đó là hai lỗi riêng biệt, và mỗi lỗi cần cách sửa riêng:"),
        numbered([
            "**Một số lượng thay vì một vị trí.** `OFFSET` nghĩa là \"bỏ qua N hàng của danh sách như hiện tại\". Bất kỳ lần chèn hay xóa nào phía trên người đọc giữa hai request đều thay đổi đó là những hàng nào. Chỉ một cursor giữ sort key của hàng cuối, `(published_at, id)`, cùng một truy vấn tiếp tục sau key đó, mới miễn nhiễm với điều này.",
            "**Một thứ tự không duy nhất.** `ORDER BY published_at` để các hàng bằng nhau không có thứ tự, nên ngay cả hai truy vấn giống hệt nhau cũng có thể cho kết quả khác nhau. Thêm một cột duy nhất ở cuối, `id`, khiến thứ tự trở thành toàn phần và ranh giới giữa các trang ổn định.",
        ]),
        p("Một thứ tự duy nhất mà không có keyset vẫn dịch chuyển sau mỗi lần chèn. Một keyset chỉ trên `published_at` vẫn làm mất hoặc lặp các hàng bằng nhau ở ranh giới. Cách sửa cần cả hai: `ORDER BY published_at DESC, id DESC` và `WHERE (published_at, id) < ($1, $2)`."),
        h3("Vì sao các bài kiểm thử đạt"),
        p("Các bài kiểm thử mà trợ lý viết mô tả một bảng không bao giờ thay đổi và không có giá trị bằng nhau: 8 khóa học, mỗi khóa ở một phút riêng. Trên dữ liệu đó, phân trang offset và keyset pagination trả về đúng cùng các trang, nên bài kiểm thử không thể phân biệt chúng. Đó là một pattern phổ biến trong code được sinh ra: bài kiểm thử được tạo từ cùng cách hiểu với code, và chúng kiểm tra những trường hợp mà tác giả đã nghĩ tới. Chúng chứng minh dạng của response, chứ không phải hành vi của nó trong điều kiện production, nơi giảng viên xuất bản bất cứ lúc nào và các đợt import tạo ra giá trị bằng nhau."),
        callout("warning", "Một giá trị base64 không phải là thiết kế cursor",
            "Mã hóa số trang, offset hay chỉ số hàng bằng base64 giấu nó khỏi client nhưng không thay đổi gì trong cách server phân trang. Khi review một cursor, hãy giải mã nó. Nếu nó không chứa sort key của hàng cuối, đó là phân trang offset dưới một cái tên khác."),
        challenge("chal_quiz_adp_221"),

        h2("4. Cách sửa, trên một danh sách khác của cùng API"),
        p("Dashboard của giảng viên có cùng pattern: GET /courses/:id/submissions liệt kê các bài nộp gần nhất, mới nhất trước, và team chấm bài thấy bản trùng trong lúc người học nộp bài. Cách sửa của nó cho thấy mọi bước bạn cần, trên một bảng khác:"),
        code("sql", `
-- index that serves the order and the comparison
CREATE INDEX submissions_course_keyset
    ON learning.submissions (course_id, created_at DESC, id DESC);

-- next page: $2, $3 = (created_at, id) of the last row the client received
SELECT id, user_id, status, created_at
  FROM learning.submissions
 WHERE course_id = $1
   AND ($2::timestamptz IS NULL OR (created_at, id) < ($2, $3))
 ORDER BY created_at DESC, id DESC
 LIMIT $4;                        -- page size + 1`, "keyset query for submissions"),
        code("typescript", `
// submissions-cursor.ts - version 2 of the format: a position, not a page
type Position = { v: 2; k: [createdAt: string, id: number] };

export function decodeSubmissionCursor(text: string): Position | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const raw = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
    if (raw?.v !== 2 || !Array.isArray(raw.k) || raw.k.length !== 2) return null;  // {"page":2} ends here
    const [createdAt, id] = raw.k;
    if (typeof createdAt !== "string" || !Number.isSafeInteger(id)) return null;
    return { v: 2, k: [createdAt, id] };
  } catch {
    return null;
  }
}`, "submissions-cursor.ts"),
        p("Ba chi tiết giữ contract nguyên vẹn cho client:"),
        bullets([
            "**Cùng dạng response.** `{ data, next_cursor }` và cùng các code 400. Ứng dụng không biết và không quan tâm bên trong cursor có gì, đó chính xác là điều mà \"mờ\" đã hứa.",
            "**Cursor cũ thất bại rõ ràng.** Sau khi deploy, ứng dụng vẫn giữ những cursor như `{\"page\":2}`. Bộ giải mã mới từ chối chúng bằng 400 `invalid_cursor`, và cơ chế xử lý lỗi sẵn có của ứng dụng nạp lại danh sách từ đầu. Âm thầm đọc chúng thành \"trang 2\" hoặc thành một vị trí rỗng sẽ hiện sai hàng kèm 200.",
            "**Limit + 1.** Vẫn đọc thêm một hàng để quyết định `next_cursor` có null hay không, như trong bài 2.1.",
        ]),

        h2("5. Review code phân trang do AI sinh ra"),
        p("Phân trang là món ưa thích của các trợ lý lập trình: nó ngắn, trông như đã xong, và fixture đơn giản không thể cho thấy nó sai ở đâu. Hãy đọc mọi endpoint danh sách được sinh ra với các câu hỏi sau:"),
        numbered([
            "**Cursor chứa gì?** Giải mã nó. Một số trang, một offset hay một chỉ số hàng nghĩa là phân trang offset. Cursor nên giữ sort key của hàng cuối được trả về, cộng một phiên bản.",
            "**ORDER BY có kết thúc bằng một cột duy nhất không?** Nếu không, hãy hỏi điều gì xảy ra với các hàng có giá trị bằng nhau. Tìm `ORDER BY created_at`, `ORDER BY published_at`, `ORDER BY score` mà không có `, id`.",
            "**Phép so sánh trong WHERE và ORDER BY có khớp nhau theo từng cột không?** Cùng cột, cùng chiều, `<` cho giảm dần và `>` cho tăng dần.",
            "**Các bài kiểm thử thay đổi gì giữa các request?** Nếu không có gì được chèn giữa hai request trang và không có hai hàng nào chung giá trị sắp xếp, bài kiểm thử không thể thất bại vì bug này. Hãy yêu cầu hai bài kiểm thử đó, hoặc tự viết chúng trước khi phê duyệt.",
            "**Điều gì xảy ra với cursor do phiên bản trước phát ra?** Một thay đổi định dạng cần một field phiên bản và một 400 cho cursor không đọc được.",
        ]),
        p("Bạn sẽ tự review code của trợ lý trong thử thách. Starter chứa `listCourses` của nó với câu SQL nó chạy dưới dạng comment, trên một bảng trong bộ nhớ. Giống PostgreSQL, bảng giả không hứa hẹn thứ tự hàng nào: cứ mỗi request thứ hai nó lại quét ngược. Các bài kiểm thử công khai là các kịch bản của chính trợ lý và chúng đạt; các bài kiểm thử ẩn xuất bản khóa học giữa các request và dùng các khóa học có cùng thời điểm xuất bản."),
        challenge("chal_coding_adp_222"),

        h2("6. Cách kiểm chứng bản sửa"),
        bullets([
            "**Bài kiểm thử duyệt có ghi dữ liệu.** Seed khóa học có một nhóm giá trị bằng nhau, duyệt toàn bộ danh sách với kích thước trang nhỏ, xuất bản một khóa học giữa mỗi hai request, và assert rằng mọi khóa học tồn tại lúc bắt đầu đều được trả về đúng một lần.",
            "**Bài kiểm thử giá trị bằng nhau không ghi dữ liệu.** Seed 6 khóa học có cùng một `published_at` và duyệt chúng hai khóa một lần. Để bài kiểm thử có ý nghĩa trên PostgreSQL, hãy chèn các hàng bằng nhau theo thứ tự xáo trộn, hoặc chạy lượt duyệt với `SET enable_indexscan = off` một lần, để database không tình cờ trả chúng theo thứ tự id.",
            "**Bài kiểm thử cursor cũ.** Gửi `eyJwYWdlIjoyfQ` (tức `{\"page\":2}` cũ) sau khi deploy: 400 `invalid_cursor`.",
            "**Tín hiệu từ production.** Ghi log phiên bản cursor đã giải mã theo từng request trong một tuần sau khi deploy; tỷ lệ cursor phiên bản 1 phải giảm về không khi các ứng dụng khởi động lại danh sách của chúng.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Chỉ sửa thứ tự.** Thêm `, id DESC` vào ORDER BY mà vẫn giữ OFFSET. Cách nhận ra: các giá trị bằng nhau giờ đã ổn định, nhưng bài kiểm thử duyệt có một lần chèn giữa các trang vẫn cho thấy một bản trùng.",
            "**Chỉ sửa phân trang.** Một keyset chỉ trên `published_at`. Cách nhận ra: bài kiểm thử giá trị bằng nhau làm mất hàng (với `<`) hoặc lặp chúng (với `<=`).",
            "**Âm thầm chấp nhận cursor cũ.** Bộ giải mã mới đọc `{\"page\":2}` thành một vị trí bị thiếu và trả lại trang 1, kèm 200. Cách nhận ra: không bài kiểm thử nào gửi cursor từ phiên bản trước.",
            "**Phê duyệt dựa trên dạng của response.** `next_cursor` có mặt và mờ, nên việc review dừng ở đó. Cách nhận ra: không ai giải mã cursor trong lúc review, và các bài kiểm thử không bao giờ ghi dữ liệu giữa các request.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một cursor mã hóa số trang là phân trang offset trá hình: các hàng được xuất bản phía trên người đọc làm dịch chuyển mọi trang sau đó, và các hàng có giá trị sắp xếp bằng nhau trả về theo thứ tự khác nhau ở mỗi truy vấn.",
            "Cách sửa cần cả hai nửa: một thứ tự toàn phần (sort key cộng id) và một phép so sánh keyset trên toàn bộ key. Giữ response contract, thêm phiên bản cho cursor và từ chối cursor không đọc được bằng 400.",
            "Review code phân trang được sinh ra bằng cách giải mã cursor của nó, kiểm tra ORDER BY có cột duy nhất ở cuối, và yêu cầu các bài kiểm thử chèn dữ liệu giữa các request và dùng giá trị bằng nhau: fixture tĩnh với giá trị duy nhất không thể thất bại vì bug này.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu PostgreSQL: LIMIT and OFFSET - https://www.postgresql.org/docs/current/queries-limit.html",
            "Tài liệu PostgreSQL: Sorting Rows (ORDER BY) - https://www.postgresql.org/docs/current/queries-order.html",
            "Tài liệu PostgreSQL: Row Constructor Comparison - https://www.postgresql.org/docs/current/functions-comparisons.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Nhờ một trợ lý AI thêm phân trang cho một endpoint danh sách trong dự án của bạn, với cùng kiểu yêu cầu ngắn như ở mục 1. Giải mã cursor mà nó tạo ra, kiểm tra ORDER BY của nó, và viết hai bài kiểm thử ở mục 6 cho code đó trước khi đọc kỹ. Sau đó gửi cho trợ lý các bài kiểm thử thất bại và so sánh câu trả lời thứ hai của nó với cách sửa ở mục 4."),
    ],
});
