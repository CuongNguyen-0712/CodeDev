// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Phân trang bằng cursor với thứ tự ổn định",
    description:
        "Đợt đồng bộ tìm kiếm hằng đêm duyệt GET /courses từng trang một và kết thúc với 41 khóa học đã xuất bản bị thiếu, ngay sau khi một đợt import hàng loạt xuất bản 40 khóa học trong cùng một giây. Bạn sẽ học vì sao số trang mô tả một số lượng hàng chứ không phải một vị trí trong danh sách, cách keyset pagination với thứ tự toàn phần (sort key cộng id) tiếp tục đúng chỗ trang trước dừng lại, cách dựng một cursor mờ, có phiên bản và được server validate, cách phát hiện trang cuối bằng limit + 1, khi nào phân trang offset vẫn là lựa chọn đúng, và cách chứng minh kết quả bằng một bài kiểm thử ghi dữ liệu giữa các request.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (danh mục khóa học)",
        problem:
            "Mỗi đêm, dịch vụ tìm kiếm của https://app.codedev.test sao chép danh mục bằng cách gọi GET /courses?page=1&size=100 trên https://api.codedev.test, rồi page=2, và cứ thế cho tới khi một trang trả về thiếu. Ngày 20 tháng 10, chỉ mục tìm kiếm có 1.203 khóa học trong khi catalog.courses có 1.244 hàng đã xuất bản: 41 khóa học bị thiếu, trong đó có 23 trên 40 khóa học tiếng Việt của đợt import hàng loạt sáng hôm đó, dù log đồng bộ nói nó đã đọc 1.244 hàng. Người học tìm \"lập trình\" không thấy gì. Team tìm kiếm yêu cầu một endpoint danh sách mà họ có thể duyệt từ đầu tới cuối mà không mất hay lặp hàng nào, trong khi giảng viên vẫn tiếp tục xuất bản.",
    },

    content: [
        h2("1. Sự cố: một đợt đồng bộ làm mất chính những hàng nó đang xem"),
        p("Endpoint danh mục được viết từ sớm, khi client duy nhất là trang danh mục trên web. Nó phân trang bằng số trang, được service chuyển thành `OFFSET`:"),
        code("typescript", `
// courses.repository.ts (before)
async listPage(page: number, size: number): Promise<CourseRow[]> {
  const { rows } = await this.db.query(
    \`SELECT id, title, published_at
       FROM catalog.courses
      WHERE status = 'published'
      ORDER BY published_at DESC
      LIMIT $1 OFFSET $2\`,
    [size, (page - 1) * size],
  );
  return rows;
}`, "courses.repository.ts (before)"),
        p("Đợt đồng bộ tìm kiếm dùng nó theo cách hiển nhiên: request trang 1, 2, 3, ... và dừng ở trang đầu tiên có ít hơn 100 khóa học. Trên một bảng yên tĩnh, đoạn code đó không có gì sai. Nhưng danh mục không yên tĩnh: giảng viên xuất bản trong đêm, và ngày 20 tháng 10 một đợt import hàng loạt xuất bản 40 khóa học có cùng `published_at`, tới từng giây."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Đợt đồng bộ ghi log mỗi trang một dòng. Có hai điều nổi bật: một request bắt đầu sau khi một giảng viên xuất bản, và các trang quanh đợt import hàng loạt."),
        code("text", `
02:00:01  GET /courses?page=1&size=100   200  100 rows  first=1243 last=1144
02:00:02  GET /courses?page=2&size=100   200  100 rows  first=1144 last=1045   <- 1144 again
02:00:03  GET /courses?page=3&size=100   200  100 rows  first=1045 last=946    <- 1045 again
...
02:00:09  GET /courses?page=9&size=100   200  100 rows  first=446  last=318
02:00:10  GET /courses?page=10&size=100  200  100 rows  first=355  last=262
...
02:00:13  GET /courses?page=13&size=100  200   44 rows  -> done: 1,244 rows read, 1,203 distinct`, "search-sync.log, 20 October"),
        p("Log của API giải thích triệu chứng đầu tiên: giữa trang 1 và trang 2, một giảng viên đã xuất bản khóa học 1244, khóa học này trở thành hàng 1 của danh sách và đẩy mọi hàng khác xuống một bậc. `OFFSET 100` khi đó bỏ qua 99 hàng cũ cộng với hàng mới, và trang 2 bắt đầu bằng khóa học cuối cùng của trang 1. Bản thân khóa học mới không bao giờ được đọc, vì nó nằm phía trên vị trí mà đợt đồng bộ đã đi qua."),
        p("Triệu chứng thứ hai khó thấy hơn. Trang 9 và 10 cắt ngang 40 khóa học của đợt import hàng loạt, tất cả có chung `2026-10-20 07:00:00+00`. Chạy tay hai truy vấn đó và so sánh id của các hàng bằng nhau:"),
        code("sql", `
SELECT id FROM catalog.courses WHERE status = 'published'
ORDER BY published_at DESC LIMIT 100 OFFSET 800;   -- page 9: ..., 431, 446, 318
SELECT id FROM catalog.courses WHERE status = 'published'
ORDER BY published_at DESC LIMIT 100 OFFSET 900;   -- page 10: 355, 318, 446, ...`, "psql"),
        p("`ORDER BY published_at` không nói gì về thứ tự của các hàng có cùng `published_at`. PostgreSQL được tự do trả chúng theo thứ tự bất kỳ, và thứ tự đó thực sự thay đổi giữa các plan (index scan, sort, parallel worker). Khi thứ tự của một nhóm hàng bằng nhau thay đổi giữa trang 9 và trang 10, một số hàng được trả về hai lần và một số khác không bao giờ. Cả hai triệu chứng đều không cần một bug trong phần code bạn nhìn thấy. Cả hai đều đến từ một lựa chọn thiết kế: **số trang là một số lượng hàng, không phải một vị trí trong danh sách.**"),

        h2("3. Ý tưởng cốt lõi: nhớ bạn đang ở đâu, không phải bạn đã đi bao xa"),
        p("Keyset pagination (thường gọi là cursor pagination) thay \"bỏ qua N hàng\" bằng \"tiếp tục sau hàng này\". Response mang vị trí của hàng cuối cùng nó trả về, và request tiếp theo yêu cầu các hàng đứng sau vị trí đó theo cùng thứ tự. Hai điều kiện khiến cách này chính xác:"),
        numbered([
            "**Một thứ tự toàn phần.** Mỗi hàng có một vị trí khác nhau, nên \"sau hàng này\" chỉ có một nghĩa. Chỉ một timestamp là không đủ: import, seed và đồng hồ thô tạo ra các giá trị bằng nhau. Thêm một cột duy nhất làm sort key cuối cùng: `ORDER BY published_at DESC, id DESC`.",
            "**Một phép so sánh trên toàn bộ key.** Trang tiếp theo là `WHERE (published_at, id) < ($1, $2)`, một phép so sánh hàng (row comparison) mà PostgreSQL đánh giá từ trái sang phải: một `published_at` cũ hơn, hoặc cùng `published_at` và `id` nhỏ hơn. Nó phải dùng cùng các cột và chiều sắp xếp như `ORDER BY`.",
        ]),
        p("Bạn nhận được gì: một hàng được chèn phía trên vị trí không làm vị trí dịch chuyển, nên không có gì lặp lại. Một hàng được chèn phía dưới sẽ đơn giản được đọc khi lượt duyệt tới đó. Các giá trị bằng nhau được phân định bằng `id`, nên ranh giới giữa hai trang giống nhau ở mọi request. Và database có thể nhảy thẳng tới vị trí bằng một index thay vì đọc rồi vứt bỏ mọi hàng phía trước, điều mà `OFFSET 50000` buộc phải làm."),
        code("sql", `
CREATE INDEX courses_published_keyset
    ON catalog.courses (published_at DESC, id DESC)
 WHERE status = 'published';

-- first page
SELECT id, title, published_at FROM catalog.courses
 WHERE status = 'published'
 ORDER BY published_at DESC, id DESC
 LIMIT $1;

-- next pages: $1, $2 = position of the last row of the previous page
SELECT id, title, published_at FROM catalog.courses
 WHERE status = 'published' AND (published_at, id) < ($1, $2)
 ORDER BY published_at DESC, id DESC
 LIMIT $3;`, "keyset queries"),
        p("Với chiều ngược lại (cũ nhất trước), hãy đảo mọi phần cùng lúc: `ORDER BY published_at ASC, id ASC` và `(published_at, id) > ($1, $2)`. Phép so sánh hàng chỉ hoạt động khi mọi sort key đi cùng một chiều. Một thứ tự hỗn hợp như \"rating giảm dần, rồi title tăng dần\" cần dạng khai triển `rating < $1 OR (rating = $1 AND title > $2) OR ...`; bài 2.3 dựng danh sách sắp xếp cung cấp cho nó."),
        h3("Khi nào không dùng cursor"),
        bullets([
            "**Người dùng thực sự nhảy tới trang 37.** Một bảng admin có số trang và tổng số lượng là tính năng của offset. Hãy giữ phân trang offset ở đó, với giới hạn trên cho số trang và một thứ tự toàn phần, và chấp nhận rằng các hàng có thể dịch chuyển trong lúc ai đó bấm chuyển trang.",
            "**Danh sách nhỏ và có giới hạn.** 12 bài học của một khóa học vừa trong một response. Phân trang bạn không cần là một contract bạn phải giữ mãi mãi.",
            "**Client cần một snapshot ổn định.** Cursor duyệt một bảng đang sống: các hàng được xuất bản sau khi lượt duyệt bắt đầu và nằm phía trên vị trí sẽ không được trả về. Điều đó đúng với infinite scroll. Nếu một bản export phải phản ánh một thời điểm duy nhất, hãy cho nó một snapshot (một export job, hoặc một bộ lọc như `published_at <= <walk start>`).",
        ]),
        challenge("chal_quiz_adp_211"),

        h2("4. Ví dụ minh họa: cursor contract của GET /courses"),
        p("Vị trí đi tới client rồi quay lại. Hãy coi nó là một phần của contract, và thiết kế để sau này có thể thay đổi:"),
        bullets([
            "**Mờ.** Client không được tự dựng hay sửa cursor, nên đừng đưa cho họ thứ trông có vẻ sửa được. Mã hóa vị trí dưới dạng JSON base64url. Đó không phải bảo mật (ai cũng giải mã được) nhưng nó làm rõ ý định, và dù sao server cũng validate mọi cursor.",
            "**Có phiên bản.** `v: 1` cho phép bạn đổi định dạng về sau, ví dụ khi thứ tự sắp xếp mặc định thay đổi, và chủ động từ chối cursor cũ thay vì đọc sai chúng.",
            "**Gắn với truy vấn.** Một cursor tạo cho mới-nhất-trước không có nghĩa gì với cũ-nhất-trước. Lưu thứ tự (và, trong một API thật, các bộ lọc) vào cursor và từ chối chỗ không khớp bằng 400.",
            "**Được validate như mọi input.** Nó đến từ mạng. Kiểm tra phiên bản, cấu trúc và mọi kiểu dữ liệu trước khi một giá trị tới được SQL, và trả 400 với error contract từ bài 1.3 khi nó sai.",
        ]),
        code("typescript", `
// pagination/cursor.ts
type Order = "asc" | "desc";
export type CoursePosition = { v: 1; o: Order; k: [publishedAt: string, id: number] };

export function encodeCursor(pos: CoursePosition): string {
  return Buffer.from(JSON.stringify({ v: pos.v, o: pos.o, k: pos.k })).toString("base64url");
}

const ISO = /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,6})?Z$/;

export function decodeCursor(text: string): CoursePosition | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;          // base64url alphabet only
  try {
    const raw = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
    const [ts, id] = Array.isArray(raw?.k) && raw.k.length === 2 ? raw.k : [];
    if (raw.v !== 1 || (raw.o !== "asc" && raw.o !== "desc")) return null;
    if (typeof ts !== "string" || !ISO.test(ts)) return null;
    if (!Number.isSafeInteger(id) || id < 1) return null;
    return { v: 1, o: raw.o, k: [ts, id] };
  } catch {
    return null;                                              // not base64url JSON
  }
}`, "pagination/cursor.ts"),
        p("Service yêu cầu nhiều hơn kích thước trang một hàng. Nếu hàng thừa đó tới, nghĩa là có trang tiếp theo, và cursor của nó là vị trí của hàng cuối cùng mà client thực sự nhận được. Chỉ một trang đầy thì không chứng minh được gì: khi tổng số là bội số của limit, trang cuối cũng đầy."),
        code("typescript", `
// courses.service.ts
async list(q: ListCoursesQuery): Promise<CoursePage> {
  const limit = q.limit ?? 20;                       // validated earlier: 1..100
  const order: Order = q.order ?? "desc";
  let after: CoursePosition | null = null;
  if (q.cursor !== undefined) {
    after = decodeCursor(q.cursor);
    if (after === null || after.o !== order) {
      throw new ApiError(400, "invalid_cursor", "The cursor is not valid for this list. Start again without a cursor.");
    }
  }
  const op = order === "desc" ? "<" : ">";
  const dir = order === "desc" ? "DESC" : "ASC";   // both from a fixed set, never from the request text
  const { rows } = await this.db.query(
    \`SELECT id, title, published_at FROM catalog.courses
      WHERE status = 'published'
        AND ($1::timestamptz IS NULL OR (published_at, id) \${op} ($1, $2))
      ORDER BY published_at \${dir}, id \${dir}
      LIMIT $3\`,
    [after?.k[0] ?? null, after?.k[1] ?? null, limit + 1],
  );
  const data = rows.slice(0, limit);
  const last = data[data.length - 1];
  return {
    data,
    next_cursor: rows.length > limit
      ? encodeCursor({ v: 1, o: order, k: [last.published_at.toISOString(), last.id] })
      : null,
  };
}`, "courses.service.ts"),
        p("Response vẫn nhỏ và nhàm chán, đúng thứ client muốn: `{ \"data\": [...], \"next_cursor\": \"eyJ2IjoxLC...\" }`, với `next_cursor: null` ở trang cuối. Đừng thêm tổng số lượng theo mặc định: `count(*)` trên một danh sách lớn có lọc tốn hơn chính trang đó, và nó đã lỗi thời lúc client đọc được."),
        callout("info", "Timestamp trong cursor",
            "`timestamptz` của PostgreSQL có độ chính xác micro giây, `Date` của JavaScript có độ chính xác mili giây. Nếu `published_at` có thể chứa micro giây, một cursor dựng từ `Date` sẽ làm tròn vị trí và có thể bỏ sót hoặc lặp hàng ở ranh giới. Hãy lưu giá trị với độ chính xác mili giây (`timestamptz(3)`), hoặc select nó dưới dạng text (`to_char(...)` hoặc `published_at::text`) và đặt đúng đoạn text đó vào cursor."),

        h2("5. Cách kiểm chứng"),
        p("Các bug ở mục 2 chỉ xuất hiện khi có gì đó thay đổi giữa hai request, nên bài kiểm thử phải thay đổi gì đó giữa hai request. Duyệt toàn bộ danh sách, ghi dữ liệu ở giữa, và kiểm tra rằng mọi hàng tồn tại lúc bắt đầu đều được trả về đúng một lần:"),
        code("typescript", `
// courses.e2e-spec.ts (Jest + supertest, test database)
it("walks the catalog without duplicates or gaps while courses are published", async () => {
  await seedCourses(250, { sameSecondBatch: 40 });          // ties included on purpose
  const before = await allPublishedIds();
  const seen: number[] = [];
  let cursor: string | null = null;
  do {
    const res = await request(app).get("/courses").query({ limit: 30, ...(cursor ? { cursor } : {}) });
    expect(res.status).toBe(200);
    seen.push(...res.body.data.map((c: { id: number }) => c.id));
    cursor = res.body.next_cursor;
    await publishCourse({ publishedAt: new Date() });        // an instructor publishes mid-walk
  } while (cursor);
  expect(new Set(seen).size).toBe(seen.length);              // no duplicates
  expect(before.every((id) => seen.includes(id))).toBe(true); // no gaps
});`, "courses.e2e-spec.ts"),
        bullets([
            "**Query plan.** `EXPLAIN (ANALYZE) SELECT ... WHERE (published_at, id) < (...) ORDER BY published_at DESC, id DESC LIMIT 21` phải cho thấy một Index Scan trên `courses_published_keyset` với Index Cond trên phép so sánh hàng, và đọc khoảng 21 hàng, dù ở trang nào. Phiên bản offset đọc `offset + limit` hàng và vứt bỏ phần lớn số đó.",
            "**Cursor bị sửa.** Gửi một cursor có `v: 2`, có thứ tự sai, có id dạng chuỗi, và một chuỗi ngẫu nhiên. Mỗi trường hợp phải là 400 với code `invalid_cursor`, không bao giờ là 500 và không bao giờ là một trang.",
            "**Trang cuối chính xác.** Seed 40 hàng, duyệt với `limit=20`: hai request, request thứ hai có `next_cursor: null`.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Không có tie-break.** `ORDER BY published_at DESC` với cursor chỉ trên `published_at` sẽ làm mất (với `<`) hoặc lặp (với `<=`) các hàng có chung timestamp ở ranh giới. Cách nhận ra: `ORDER BY` không có cột duy nhất ở cuối; một lượt duyệt qua các giá trị bằng nhau đã seed bị mất hàng.",
            "**Cursor và truy vấn không khớp.** Cursor giữ `(published_at, id)` nhưng `ORDER BY` là `published_at DESC, id ASC`, hoặc cursor được tạo cho một cách sắp xếp hay bộ lọc khác. Cách nhận ra: toán tử so sánh và chiều sắp xếp không khớp theo từng cột; không bài kiểm thử nào gửi cursor với thứ tự khác.",
            "**Tin cursor.** Giải mã nó rồi đưa thẳng các field vào SQL, hoặc dựng text SQL từ chúng. Cách nhận ra: không có validate sau `JSON.parse`; một cursor sửa tay cho ra 500 hoặc một trang thay vì 400.",
            "**\"Trang đầy nghĩa là còn nữa\".** Cách nhận ra: `next_cursor` được tính từ `rows.length === limit`; client thực hiện thêm một request trả về trang rỗng.",
            "**Đổi định dạng mà không có phiên bản.** Một thứ tự sắp xếp mặc định mới được đưa lên, cursor cũ bị đọc theo định dạng mới và trả về sai hàng. Cách nhận ra: không có field phiên bản, hoặc bộ giải mã không kiểm tra nó.",
        ]),
        p("Giờ hãy lắp ráp cursor và logic trang. Thử thách giữ bảng trong bộ nhớ thay vì PostgreSQL: phép so sánh của bạn đóng vai `WHERE` và `ORDER BY`. Test runner xuất bản khóa học giữa các request và đi theo `next_cursor` giống như đợt đồng bộ tìm kiếm."),
        challenge("chal_coding_adp_212"),

        h2("7. Tóm tắt"),
        numbered([
            "Số trang là một số lượng hàng, nên các lần chèn phía trên người đọc và các giá trị bằng nhau đổi thứ tự khiến phân trang offset bỏ sót và lặp hàng. Cursor lưu một vị trí trong danh sách, và trang tiếp theo tiếp tục sau vị trí đó.",
            "Vị trí cần một thứ tự toàn phần (sort key cộng một id duy nhất) và cùng các cột, cùng chiều sắp xếp trong `ORDER BY` và trong phép so sánh hàng `(published_at, id) < ($1, $2)`, được hỗ trợ bởi một index trên các cột đó.",
            "Làm cursor mờ, có phiên bản, gắn với truy vấn và validate như mọi input (400 `invalid_cursor`); đọc limit + 1 hàng để biết `next_cursor` có null hay không; chứng minh bằng một bài kiểm thử ghi dữ liệu giữa các request.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu PostgreSQL: LIMIT and OFFSET (thứ tự các hàng không đoán trước được nếu không có ORDER BY duy nhất; các hàng OFFSET vẫn được tính) - https://www.postgresql.org/docs/current/queries-limit.html",
            "Tài liệu PostgreSQL: Row Constructor Comparison - https://www.postgresql.org/docs/current/functions-comparisons.html",
            "RFC 4648, mục 5: Base 64 Encoding with URL and Filename Safe Alphabet - https://www.rfc-editor.org/rfc/rfc4648",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một endpoint danh sách trong API của bạn. Ghi ra ORDER BY của nó và kiểm tra rằng nó kết thúc bằng một cột duy nhất. Sau đó viết bài kiểm thử duyệt ở mục 5 cho nó, với một lần ghi giữa mỗi hai request và một loạt hàng có chung một timestamp. Nếu nó phân trang bằng OFFSET, hãy chạy EXPLAIN ANALYZE trên một trang sâu và trên phiên bản keyset, và giữ cả hai plan trong pull request chuyển đổi nó."),
    ],
});
