// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Lọc & sắp xếp an toàn với allowlist",
    description:
        "Một giảng viên gửi GET /courses/42/learners?sort=password_hash và nhận về danh sách người học của khóa học được sắp xếp theo password hash của họ. Một helper danh sách dùng chung đã đưa tham số sort vào ORDER BY sau một phép kiểm tra bằng biểu thức chính quy chỉ nhìn vào các ký tự. Bạn sẽ học sự khác biệt giữa giá trị (placeholder) và định danh (allowlist), cách phân tích query string thành một query plan có kiểu là thứ duy nhất được phép đi tới SQL, cách ép kiểu và giới hạn giá trị lọc, giải mã percent-encoding và + cho đúng, báo mọi vấn đề trong một 400 tất định, và khi nào không nên cung cấp bộ lọc nào cả.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (danh mục và công cụ cho giảng viên)",
        problem:
            "Một báo cáo bảo mật đến team CodeDev vào thứ Sáu: \"Là giảng viên của khóa học 42, GET https://api.codedev.test/courses/42/learners?sort=password_hash trả về người học của tôi được sắp xếp theo password hash của họ. Với sort=email tôi còn sắp xếp được theo một field mà trang không bao giờ hiển thị.\" Endpoint này dùng cùng helper danh sách với GET /courses công khai. Cùng tuần đó, API ghi log lỗi 500 cho ?price[lte]=200k và ?level=beginner&level=advanced, và ô tìm kiếm không tìm được các khóa học C++. Team quyết định từ nay không endpoint danh sách nào được đưa text của request vào SQL nữa.",
    },

    content: [
        h2("1. Sự cố: một tham số sort biết các cột của bạn"),
        p("Helper được viết để tiết kiệm thời gian: mọi endpoint danh sách gọi nó với tên bảng và query string, và có sẵn lọc và sắp xếp miễn phí. Tác giả của nó biết về SQL injection, nên cột sort được kiểm tra trước khi đặt vào text SQL:"),
        code("typescript", `
// common/list-query.helper.ts (before)
export async function listRows(db: Db, table: string, scope: Scope, query: Record<string, string>) {
  const sort = query.sort ?? "-created_at";
  const desc = sort.startsWith("-");
  const column = desc ? sort.slice(1) : sort;
  if (!/^[a-z_]+$/.test(column)) throw new BadRequestException("invalid sort");   // "no injection"
  const { rows } = await db.query(
    \`SELECT * FROM \${table} WHERE \${scope.column} = $1 ORDER BY \${column} \${desc ? "DESC" : "ASC"} LIMIT 50\`,
    [scope.value],
  );
  return rows;
}`, "list-query.helper.ts"),
        p("Phép kiểm tra chặn được `sort=title;DROP TABLE x` và `sort=(SELECT ...)`. Nó không chặn `sort=password_hash`, vì đó là một tên cột hoàn toàn hợp lệ về hình thức. GET /courses/42/learners join người học với `identity.users`, nên mọi cột của bảng đó đều có thể được nêu trong `sort`, kể cả hash và email mà trang giảng viên cố ý ẩn đi."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Request của người báo cáo và câu lệnh PostgreSQL nhận được, lấy từ slow-query log với `log_min_duration_statement = 0` trên staging:"),
        code("text", `
GET /courses/42/learners?sort=password_hash  -> 200, 50 learners
  [{"user_id":918,"display_name":"Linh",...}, {"user_id":77,...}, ...]

LOG:  statement: SELECT * FROM learning.course_learners_v WHERE course_id = $1
      ORDER BY password_hash ASC LIMIT 50
DETAIL:  parameters: $1 = '42'`, "staging logs"),
        p("Ngay cả khi hash không có trong body response, sắp xếp theo nó vẫn là một lỗ rò: với vài tài khoản của riêng mình, kẻ tấn công có thể chia đôi để tìm vị trí của các hash khác, và xác nhận những cột nào tồn tại. `SELECT *` làm tình hình tệ hơn, nhưng sai lầm cốt lõi là request quyết định định danh nào xuất hiện trong SQL. Các lỗi 500 cùng tuần có nguyên nhân liên quan: query string được dùng mà không có parser biết mỗi tham số được phép là gì:"),
        code("text", `
GET /courses?price[lte]=200k
  ERROR:  invalid input syntax for type integer: "200k"          -> 500
GET /courses?level=beginner&level=advanced
  TypeError: query.level.split is not a function (an array)        -> 500
GET /courses?q=c++
  searched for "c" (the + signs arrived as spaces, then trimmed)   -> 200, no C++ courses`, "api.log, same week"),
        p("Một giá trị sai từ client nên là một 400 nói rõ sai ở đâu, không phải một 500 từ database hay từ JavaScript. Và lượt tìm C++ cho thấy ngay cả \"chỉ là text\" cũng cần một bước giải mã đúng."),

        h2("3. Ý tưởng cốt lõi: giá trị vào placeholder, mọi thứ khác lấy từ danh sách của bạn"),
        p("SQL có hai loại đầu vào, và chúng cần hai cách phòng thủ khác nhau:"),
        bullets([
            "**Giá trị** - số 200000 trong `price <= 200000`, chữ 'react' trong một lượt tìm kiếm. Chúng đi vào placeholder (`$1`, `$2`). Driver gửi chúng tách riêng khỏi text SQL, nên chúng không thể thay đổi câu lệnh. Với giá trị, placeholder là toàn bộ câu trả lời.",
            "**Định danh và từ khóa** - tên cột, `ASC`/`DESC`, toán tử như `<=`. Placeholder không chứa được chúng: `ORDER BY $1` sắp xếp theo một hằng số, không phải theo một cột. Nguồn an toàn duy nhất cho chúng là một danh sách bạn viết trong code. Request chọn một mục trong danh sách; text SQL đến từ mục đó.",
        ]),
        p("Một biểu thức chính quy trên định danh kiểm tra hình dạng của nó, không phải client có được phép dùng nó hay không. Allowlist trả lời câu hỏi thật sự: \"endpoint này có được lọc hoặc sắp xếp theo field này, với toán tử này không?\" Nó cũng ghi lại contract: các field trong danh sách là những field bạn hứa sẽ giữ index và hỗ trợ."),
        h3("Phân tích thành plan, rồi dựng SQL từ plan"),
        p("Thay vì validate query string rồi dùng nó, hãy phân tích nó một lần thành một **query plan** có kiểu: các bộ lọc với field đã biết, toán tử đã biết và giá trị đã được chuyển sang đúng kiểu, một danh sách sắp xếp gồm các field đã biết, text tìm kiếm. Repository chỉ nhận plan. Nếu một giá trị không nằm trong plan, nó không thể tới SQL, và code duy nhất chạm vào text thô của request là một parser nhỏ, đã được kiểm thử."),
        code("json", `
{
  "filters": [
    { "field": "level", "op": "in",  "value": ["beginner", "intermediate"] },
    { "field": "price", "op": "lte", "value": 200000 }
  ],
  "sort": [{ "field": "rating", "dir": "desc" }, { "field": "title", "dir": "asc" }, { "field": "id", "dir": "asc" }],
  "q": "react"
}`, "plan for ?level=beginner,intermediate&price[lte]=200000&sort=-rating,title&q=react"),
        p("Plan kết thúc bằng `id` làm tie-break, vì lý do ở bài 2.1: cursor cần một thứ tự toàn phần."),
        h3("Giới hạn là một phần của an toàn"),
        p("Một request đã qua allowlist vẫn có thể tốn kém. `?category=` với 5.000 giá trị dựng một danh sách `IN` 5.000 phần tử; sắp xếp theo một cột không có index sẽ sắp xếp cả bảng; một chuỗi tìm kiếm 30 KB đi vào một truy vấn `LIKE` hoặc full-text. Hãy đặt trần cho số giá trị mỗi bộ lọc, số field sắp xếp và độ dài text tìm kiếm, và chỉ cho sắp xếp theo các field có index phục vụ việc đó."),
        h3("Khi nào không nên"),
        bullets([
            "**Đừng xây một ngôn ngữ truy vấn.** Một API chung chung kiểu `?filter[any_field][any_op]=` biến mọi cột thành một lời hứa với client và mọi tổ hợp thành một truy vấn chậm tiềm năng. Hãy cung cấp những bộ lọc mà các màn hình cần, thêm khi có người yêu cầu kèm lý do.",
            "**Đừng dùng chung một allowlist giữa các endpoint.** Danh mục công khai và danh sách người học của giảng viên cung cấp dữ liệu khác nhau cho những người khác nhau. Mỗi endpoint có danh sách riêng, đặt cạnh controller của nó.",
            "**Đừng nhận một object sort hay filter từ body rồi chuyển thẳng cho ORM.** `orderBy: dto.sort` trong Prisma hay `order: query.order` trong TypeORM là cùng một sai lầm với nội suy chuỗi, chỉ có cú pháp đẹp hơn.",
        ]),
        challenge("chal_quiz_adp_231"),

        h2("4. Ví dụ minh họa: danh sách người học của một giảng viên"),
        p("Đây là endpoint của giảng viên trong sự cố, được viết lại với allowlist. Danh mục khóa học dùng cùng cấu trúc với các field riêng của nó; bạn sẽ viết parser của nó trong thử thách."),
        code("typescript", `
// learners/learners.list.ts - what GET /courses/:id/learners accepts, and nothing else
export const LEARNER_FILTERS = {
  status:   { type: "enum", values: ["active", "completed", "dropped"], ops: ["eq", "in"], column: "e.status" },
  progress: { type: "integer", min: 0, max: 100, ops: ["gte", "lte"], column: "e.progress_percent" },
} as const;

export const LEARNER_SORTS = {
  enrolled_at:  "e.enrolled_at",    // index (course_id, enrolled_at, id)
  progress:     "e.progress_percent",
  display_name: "u.display_name",
} as const;

const SQL_OP = { eq: "=", gte: ">=", lte: "<=" } as const;`, "learners.list.ts"),
        p("Repository chỉ dựng SQL từ plan. Mọi định danh đến từ `LEARNER_FILTERS` hoặc `LEARNER_SORTS`, mọi giá trị đi vào mảng tham số:"),
        code("typescript", `
// learners.repository.ts
buildQuery(courseId: number, plan: LearnerPlan, limit: number) {
  const params: unknown[] = [courseId];
  const where = ["e.course_id = $1"];
  for (const f of plan.filters) {
    const column = LEARNER_FILTERS[f.field].column;           // from the allowlist, never from the request
    if (f.op === "in") {
      params.push(f.value);                                   // an array: = ANY($n)
      where.push(\`\${column} = ANY($\${params.length})\`);
    } else {
      params.push(f.value);
      where.push(\`\${column} \${SQL_OP[f.op]} $\${params.length}\`);
    }
  }
  const orderBy = plan.sort
    .map((s) => \`\${s.field === "id" ? "e.user_id" : LEARNER_SORTS[s.field]} \${s.dir === "desc" ? "DESC" : "ASC"}\`)
    .join(", ");
  params.push(limit + 1);
  return {
    text: \`SELECT e.user_id, u.display_name, e.status, e.progress_percent, e.enrolled_at
             FROM learning.enrollments e JOIN identity.users u ON u.id = e.user_id
            WHERE \${where.join(" AND ")}
            ORDER BY \${orderBy}
            LIMIT $\${params.length}\`,
    params,
  };
}`, "learners.repository.ts"),
        p("Để ý danh sách cột tường minh thay vì `SELECT *`: những gì endpoint trả về cũng là một allowlist. Với `?status=active,completed&progress[gte]=50&sort=-progress` câu lệnh là `... WHERE e.course_id = $1 AND e.status = ANY($2) AND e.progress_percent >= $3 ORDER BY e.progress_percent DESC, e.user_id DESC LIMIT $4` với các tham số `[42, [\"active\",\"completed\"], 50, 21]`. Không ký tự nào của request nằm trong text SQL."),
        h3("Giải mã query string cho đúng"),
        p("Parser bắt đầu từ query string thô, nên giải mã cũng là việc của nó. Trong query string, `+` nghĩa là dấu cách (quy tắc `application/x-www-form-urlencoded` mà trình duyệt và `URLSearchParams` dùng), còn dấu cộng thật là `%2B`. Thay `+` bằng dấu cách trước, rồi percent-decode mỗi tên và giá trị đúng một lần. `decodeURIComponent` throw `URIError` khi gặp một chuỗi hỏng như `%E0%A4%A`; đó là lỗi của client, nên hãy biến nó thành một 400 có trích tên tham số. Giải mã hai lần là một bug riêng: `%2525` sẽ thành `%25` rồi thành `%`."),
        callout("info", "Framework của bạn dùng parser nào?",
            "Các framework không thống nhất cách đọc `price[lte]=5` hay một `level=` lặp lại. Express 4 mặc định dùng thư viện qs, vốn dựng object lồng nhau và mảng từ dấu ngoặc vuông và key lặp lại; Express 5 mặc định dùng một parser đơn giản hơn. Vì vậy cùng một URL có thể tới handler NestJS dưới dạng chuỗi, mảng hoặc object tùy phiên bản và cài đặt. Hãy đọc query string thô ở một chỗ (một pipe hoặc một decorator tùy chỉnh) và phân tích nó bằng quy tắc của riêng bạn, để hình dạng không phụ thuộc vào một cài đặt."),
        h3("Một 400 liệt kê mọi vấn đề"),
        p("Kiểm tra mọi tham số và báo tất cả vấn đề cùng lúc, theo thứ tự trong query string, với message ổn định. Client có thể sửa request trong một lượt gửi, và bài kiểm thử có thể so sánh chính xác các message. Với error contract của bài 1.3, nó trông như sau:"),
        code("json", `
{
  "code": "invalid_query",
  "message": "The query string has 2 problems.",
  "details": [
    "cannot sort by \\"password_hash\\"",
    "unknown filter \\"email\\""
  ],
  "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736"
}`, "400 response for ?sort=password_hash&email=a@b.test"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Bài kiểm thử parser dạng bảng.** Mỗi quy tắc một dòng: ví dụ trong tài liệu, mỗi kiểu với một giá trị đúng và một giá trị sai, mỗi toán tử không được phép, `+` và `%2B`, một chuỗi hỏng, một tham số trùng lặp, các mức trần. Parser là một hàm thuần, nên các bài kiểm thử này chạy trong vài mili giây.",
            "**Sự cố dưới dạng bài kiểm thử e2e.** `GET /courses/42/learners?sort=password_hash` và `?sort=email` phải trả 400, và response không được phụ thuộc vào dữ liệu.",
            "**Không có text của request trong SQL.** Ghi log các câu lệnh được sinh ra trong một lượt kiểm thử gửi các query string có ý đồ xấu (`sort=title;--`, `price[lte]=1)OR(1=1`, unicode, giá trị 60 KB) và assert rằng text của mỗi câu lệnh thuộc một tập nhỏ các dạng đã biết.",
            "**Index cho các field sắp xếp được.** Với mỗi mục trong allowlist sắp xếp, chạy `EXPLAIN` cho trang đầu và kiểm tra nó dùng index thay vì sắp xếp toàn bộ các hàng.",
        ]),
        code("typescript", `
it.each([
  ["sort=password_hash",          'cannot sort by "password_hash"'],
  ["progress[gte]=fifty",         'invalid value "fifty" for "progress": expected a whole number from 0 to 100'],
  ["status[gte]=active",          'operator "gte" is not allowed on "status"'],
])("rejects %s", (qs, message) => {
  expect(parseLearnerQuery(qs)).toEqual({ status: 400, errors: [message] });
});`, "learners.list.spec.ts"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Một regex thay cho allowlist.** Nó chặn cú pháp, không chặn quyền truy cập. Cách nhận ra: một phép kiểm tra `test(column)` theo sau là nội suy chính giá trị đó vào SQL.",
            "**Placeholder cho một định danh.** `ORDER BY $1` vẫn chạy, trả 200 và không sắp xếp theo gì cả. Cách nhận ra: sắp xếp \"hoạt động\" với mọi giá trị, và thứ tự không bao giờ đổi.",
            "**Một danh sách cho mọi endpoint, hoặc lấy các cột của bảng làm danh sách.** Danh sách người học thừa hưởng `password_hash` từ bảng users. Cách nhận ra: allowlist được sinh từ một entity hoặc một định nghĩa bảng.",
            "**Giải mã sai hoặc giải mã hai lần.** `+` vẫn giữ là dấu cộng, hoặc một giá trị bị giải mã hai lần. Cách nhận ra: tìm \"c++\" hay \"node js\" cho kết quả khác với ô tìm kiếm của web app; các giá trị chứa `%25` bị đổi nghĩa.",
            "**Không có mức trần.** Cách nhận ra: không bài kiểm thử nào gửi 5.000 giá trị, 400 field sắp xếp hay một chuỗi tìm kiếm 30 KB; slow-query log cho thấy các danh sách `IN` khổng lồ.",
        ]),
        p("Giờ hãy lắp parser cho danh mục công khai. Starter cho bạn allowlist của GET /courses (các field, kiểu, toán tử, text lỗi mà mỗi kiểu yêu cầu, các field sắp xếp được và các mức trần). Hàm của bạn trả về plan hoặc mọi lỗi, và các bài kiểm thử gồm cả sự cố, các query string đã mã hóa và bị hỏng, và một query 60 KB."),
        challenge("chal_coding_adp_232"),

        h2("7. Tóm tắt"),
        numbered([
            "Giá trị đi vào placeholder; tên cột, chiều sắp xếp và toán tử thì không, nên chúng phải đến từ một allowlist riêng cho từng endpoint. Một regex trên định danh kiểm tra hình dạng của nó, không phải client có được phép dùng nó hay không.",
            "Phân tích query string thô một lần thành một plan có kiểu (field đã biết, toán tử đã biết, giá trị đã chuyển kiểu, phần sắp xếp kết thúc bằng id) và chỉ dựng SQL từ plan; giải mã + thành dấu cách và percent-escape đúng một lần, và biến đầu vào hỏng thành một 400.",
            "Đặt trần cho độ dài danh sách, số field sắp xếp và độ dài tìm kiếm, chỉ sắp xếp theo field có index, và trả một 400 duy nhất liệt kê mọi vấn đề theo thứ tự ổn định.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP SQL Injection Prevention Cheat Sheet (validate đầu vào bằng allowlist cho tên bảng, tên cột và chiều sắp xếp) - https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html",
            "WHATWG URL Standard: application/x-www-form-urlencoded parsing (+ là dấu cách) - https://url.spec.whatwg.org/#application/x-www-form-urlencoded",
            "RFC 3986, mục 2.1: Percent-Encoding - https://www.rfc-editor.org/rfc/rfc3986",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Tìm trong API của bạn những câu SQL được dựng bằng template string hoặc nối chuỗi, và những lời gọi ORM có orderBy hoặc where đến từ request. Với mỗi endpoint danh sách, viết allowlist của nó thành một bảng (field, kiểu, toán tử, index) đặt cạnh controller, rồi thử ?sort= với một cột có tồn tại nhưng không nằm trong bảng. Nếu nó trả 200, bạn đã tìm thấy sự cố của bài này trong chính code của mình."),
    ],
});
