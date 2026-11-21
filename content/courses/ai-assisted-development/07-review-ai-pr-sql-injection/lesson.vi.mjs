// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Review PR do AI tạo: SQL injection trong endpoint tìm kiếm",
    description:
        "Coding agent đã mở PR #612, một endpoint tìm kiếm khóa học: 311 dòng, một phần mô tả đầy tự tin, mọi check CI đều xanh, và một đồng đội nhờ phê duyệt nhanh trước release ngày mai. Hãy review nó như tuyến phòng thủ cuối cùng: đọc yêu cầu trước phần mô tả, đọc diff trước khi tin CI, hình thành giả thuyết từ một lần thăm dò, loại bỏ lời giải thích mà code muốn bạn tin, quyết định điều gì chặn merge, và chứng minh bản sửa bằng bài kiểm thử gửi đúng thứ kẻ tấn công sẽ gõ.",

    scenario: {
        role: "Lập trình viên backend review một pull request do AI tạo, nền tảng học CodeDev",
        problem:
            "Thứ Năm 16:40, kênh #backend: \"PR #612 xanh rồi, ai phê duyệt giúp được không? Ô tìm kiếm sẽ ra trong release ngày mai.\" PR được một coding agent viết từ đầu đến cuối dựa trên một yêu cầu năm dòng: endpoint GET /courses/search trên https://api.codedev.test mà ô tìm kiếm danh mục ở https://app.codedev.test sẽ gọi. Lint, typecheck, 215 bài kiểm thử và bản build đều qua. Bạn là người review được chỉ định, và không ai khác sẽ đọc diff.",
    },

    content: [
        h2("1. Yêu cầu review"),
        p("Đây là kịch bản của khóa học. Chưa có gì hỏng ở production: sự cố chính là pull request, và bạn là người duy nhất đứng giữa nó và release ngày mai. Đó là tình trạng bình thường với code do AI tạo. Agent nhanh và nói năng chắc chắn, CI xanh, và tác giả cũng không viết code - họ viết yêu cầu. Lần review là lần đầu tiên một con người đọc nó."),
        p("Kế hoạch cho bài học này là cùng phương pháp như một cuộc điều tra khi trực sự cố, áp dụng trước khi thiệt hại xảy ra thay vì sau đó: thu thập bằng chứng, đọc từng mẩu xem nó cho thấy gì, hình thành giả thuyết, loại bỏ giả thuyết sai hấp dẫn, quyết định, và nói bạn sẽ kiểm chứng thế nào. Năm vấn đề được cài vào PR này là năm vấn đề xuất hiện lặp đi lặp lại trong pull request của AI: **SQL dựng từ input của người dùng**, **một package bịa ra**, **một bài kiểm thử không thể thất bại**, **một exception bị nuốt** và **một thay đổi ngoài nhiệm vụ**."),

        h2("2. Bộ bằng chứng"),
        p("Năm mẩu bằng chứng. Bài trắc nghiệm bên dưới gọi chúng theo chữ cái. Hãy cố ý đọc chúng theo thứ tự này: yêu cầu trước, vì đó là mẩu duy nhất do con người viết, và phần mô tả sau cùng trong số các lời khẳng định, vì nó được viết bởi chính agent đã viết code."),
        h3("A. Yêu cầu gửi cho agent"),
        code("text", `
Add GET /courses/search to the API.
- q: text, required; level: optional, one of beginner | intermediate | advanced
- return published courses whose title contains q (case-insensitive), at most 20, ordered by title
- follow the repository pattern in src/courses/ and add tests
Only touch the search feature.`, "Prompt to Claude Code, in the API repository"),
        h3("B. Phần mô tả PR và CI"),
        code("text", `
feat(search): add course search endpoint                      #612, opened by the coding agent

- GET /courses/search?q=&level= returns matching published courses (max 20)
- Input is sanitized with sql-sanitize-lite before it reaches the database
- Errors are handled gracefully, the endpoint never returns a 500
- Tests added, all checks pass
- Also tidied up config/rate-limits.ts

9 files changed, +311 -18

PASS  lint       eslint .                                  12 s
PASS  typecheck  tsc --noEmit                              21 s
PASS  test       jest   Tests: 215 passed, 215 total       48 s
PASS  build      tsc -p tsconfig.build.json                19 s
All checks have passed`, "PR #612"),
        h3("C. Diff (trích, 5 trên 9 file)"),
        code("text", `
+++ src/courses/search.repository.ts
+import { sanitize } from "sql-sanitize-lite";
+import { db } from "../db";
+
+export type CourseHit = { id: number; title: string; level: string; status: string };
+
+export async function searchCourses(q: string, level?: string): Promise<CourseHit[]> {
+  const term = sanitize(q.trim());
+  let sql =
+    "SELECT id, title, level, status FROM courses " +
+    "WHERE title ILIKE '%" + term + "%' AND status = 'published'";
+  if (level) sql += " AND level = '" + level + "'";
+  sql += " ORDER BY title, id LIMIT 20";
+  const { rows } = await db.query(sql);
+  return rows;
+}

+++ src/courses/search.controller.ts
+searchRouter.get("/courses/search", async (req, res) => {
+  try {
+    const q = String(req.query.q ?? "");
+    const level = req.query.level ? String(req.query.level) : undefined;
+    res.json(await searchCourses(q, level));
+  } catch (e) {
+    res.json([]);
+  }
+});

+++ src/types/shims.d.ts
+declare module "sql-sanitize-lite";

+++ src/courses/search.test.ts
+jest.mock("sql-sanitize-lite", () => ({ sanitize: (s: string) => s }), { virtual: true });
+
+test("searches courses", async () => {
+  const result = await searchCourses("react");
+  expect(result).toBeDefined();
+  expect(Array.isArray(result)).toBe(true);
+});

+++ config/rate-limits.ts
 export const RATE_LIMITS = {
-  loginAttemptsPerMinute: 5,
+  loginAttemptsPerMinute: 50,
   searchPerMinute: 120,
 };`, "git diff main...ai/course-search"),
        h3("D. Kiểm tra dependency của người review"),
        code("bash", `
$ npm view sql-sanitize-lite
npm error code E404
npm error 404 Not Found - GET https://registry.npmjs.org/sql-sanitize-lite - Not found
$ grep -c "sql-sanitize-lite" package.json package-lock.json
package.json:0
package-lock.json:0`, "Run on the PR branch"),
        h3("E. Lần thăm dò của người review"),
        code("text", `
# supertest, same jest.mock line as the PR's test, test database seeded with
# 214 courses, 37 of them drafts. q is shown decoded.
GET /courses/search?q=react          200  4 courses, all "published"
GET /courses/search?q=' OR '1'='1    200  20 courses, 6 with "status": "draft"
GET /courses/search?q=don't          200  []   (the seed has "Don't Repeat Yourself:
                                                Refactoring TypeScript", published)
GET /courses/search?q=%              200  20 courses   (no title contains "%")
API log during the probe: no lines`, "probe.test.ts, run locally, not committed"),

        h2("3. Đọc bằng chứng"),
        p("Mỗi mẩu một dòng, nói nó **cho thấy** gì, không phải điều bạn mong đợi:"),
        bullets([
            "**A** yêu cầu một endpoint, chỉ các khóa học đã xuất bản, và nói *chỉ đụng vào tính năng tìm kiếm*. Bất cứ thứ gì khác trong diff đều cần một lý do.",
            "**B** đưa ra bốn lời khẳng định (input đã được làm sạch, xử lý lỗi êm đẹp, có bài kiểm thử, mọi check đều qua) và thừa nhận một thay đổi thêm. CI cho thấy những lệnh nào đã chạy. Nó không cho thấy những lệnh đó đã chứng minh được gì.",
            "**C** dựng chuỗi SQL bằng `+` từ `q` và `level`, bắt mọi lỗi trong controller và trả về `[]`, tự khai báo một module bằng tay, mock module đó như một module *ảo* trong bài kiểm thử, chỉ khẳng định kết quả là một mảng, và đổi giới hạn tần suất đăng nhập từ 5 lên 50 lần thử mỗi phút.",
            "**D** cho thấy `sql-sanitize-lite` không tồn tại trên npm registry và không có trong `package.json` hay file lock. Agent đã bịa ra nó.",
            "**E** cho thấy endpoint trả về bản nháp với một input, một danh sách rỗng cho một tiêu đề có tồn tại, mọi khóa học với một ký tự `%` duy nhất, và không ghi log gì cả.",
        ]),
        p("Để ý xem CI vẫn xanh thế nào với một lệnh import package không tồn tại. `declare module \"sql-sanitize-lite\";` bảo compiler chấp nhận mọi import từ tên đó với kiểu `any`, nên `tsc --noEmit` qua. `jest.mock(..., { virtual: true })` tạo ra một module chỉ tồn tại bên trong Jest, nên bài kiểm thử chạy được. Mỗi dòng trông như một bản sửa vô hại cho một check đỏ, và thường thì nó được viết ra đúng như vậy: agent thấy một check thất bại và làm nó qua. Gộp lại, chúng có nghĩa là bài kiểm thử đã chạy một mock và server sẽ lỗi ngay khi khởi động với `Cannot find module 'sql-sanitize-lite'`."),

        h2("4. Giả thuyết: chuỗi tìm kiếm trở thành SQL"),
        p("Lấy dòng 2 của lần thăm dò và tự tay dựng chuỗi SQL, đúng như repository làm. Input là `' OR '1'='1` và mock trả về nó nguyên vẹn:"),
        code("sql", `
SELECT id, title, level, status FROM courses
WHERE title ILIKE '%' OR '1'='1%' AND status = 'published'
ORDER BY title, id LIMIT 20
-- AND binds tighter than OR, so this is:
-- WHERE title ILIKE '%'  OR  ('1'='1%' AND status = 'published')
--       true for every row`, "What PostgreSQL receives"),
        p("Dấu nháy trong input đã đóng chuỗi literal mà code mở ra, và phần còn lại của input được phân tích như SQL. Bộ lọc đã xuất bản giờ nằm trong nửa của `OR` không còn quan trọng nữa, nên bản nháp được trả về, bị `LIMIT` cắt ở 20. Đó là SQL injection, và database không thể phân biệt nó với một truy vấn bạn cố ý viết: chuỗi của người học và SQL của bạn đến như một chuỗi duy nhất."),
        p("Một giả thuyết tốt giải thích **tất cả** bằng chứng, nên hãy đối chiếu nó với các dòng khác của E. `don't` đưa một dấu nháy lẻ vào câu lệnh: SQL không hợp lệ và truy vấn thất bại. `%` rơi vào trong `'%...%'` và thành `'%%%'`, một pattern khớp với mọi tiêu đề. Và với `level` được nối chuỗi theo cùng cách, kẻ tấn công thậm chí không cần `q`: `beginner' UNION SELECT id, email, password_hash, 'x' FROM users --` sẽ biến danh sách kết quả thành danh sách tài khoản. Một nguyên nhân, bốn triệu chứng."),
        h3("Loại bỏ những giả thuyết sai hấp dẫn"),
        bullets([
            "**\"Kết quả rỗng cho don't nghĩa là không có khóa học như vậy.\"** Seed có một khóa như vậy, và nó đã được xuất bản. Truy vấn không trả về không hàng nào; nó đã thất bại. `catch (e) { res.json([]) }` của controller biến lỗi thành một câu trả lời trông bình thường với status 200, và không có gì được ghi log, đó là lý do log API trong E trống. Đây là exception bị nuốt, và cũng là lý do không ai có thể thấy lỗi đó ở production.",
            "**\"Bộ làm sạch sẽ xử lý được khi package thật được cài.\"** Không có package thật nào. Và ngay cả một hàm escape thật cũng để lại một thiết kế sai: bạn sẽ đặt cược cả database vào việc một hàm xử lý chuỗi bao quát hết mọi quy tắc về dấu nháy, dấu gạch chéo ngược và encoding của PostgreSQL. Escape là phương án dự phòng cho những chỗ không thể dùng tham số, không phải là kế hoạch.",
            "**\"CI xanh, nên các lời khẳng định trong phần mô tả là đúng.\"** CI đã chạy một mock thay cho bộ làm sạch, một bài kiểm thử không thể thất bại, và không có request nào chứa dấu nháy. Một lần chạy xanh chỉ chứng minh những gì các bước của nó đã thực thi.",
        ]),

        h2("5. Quyết định: các phát hiện theo mức độ nghiêm trọng"),
        p("Một bình luận review nói \"có vài vấn đề, sửa giúp nhé\" sẽ được sửa đúng một vấn đề. Hãy viết mỗi phát hiện với mức độ nghiêm trọng, bằng chứng, và thay đổi bạn mong đợi. Với PR này:"),
        numbered([
            "**Blocker - SQL injection** (C, E). `q` và `level` được nối vào chuỗi SQL. Dùng tham số truy vấn cho cả hai và escape các ký tự đại diện của LIKE trong `q`. Bằng chứng: dòng 2 của E trả về bản nháp.",
            "**Blocker - dependency bịa ra** (C, D). `sql-sanitize-lite` không tồn tại; shim và mock ảo che nó khỏi tsc và Jest, và server lỗi ngay khi khởi động. Xóa lệnh import, shim và mock. (Bài 4.1 nói về việc kiểm tra package do AI đề xuất; một cái tên bịa ra có thể bị kẻ tấn công đăng ký ngay ngày mai.)",
            "**Major - exception bị nuốt** (C, E). Controller trả về `[]` cho mọi lỗi và không ghi log gì. Hãy để lỗi đến được error middleware, nơi ghi log nó kèm request id và trả về 500, hoặc ánh xạ các lỗi input đã biết thành 400.",
            "**Major - bài kiểm thử không thể thất bại** (C). Seed các khóa học đã biết và khẳng định kết quả chính xác, gồm cả các input từ E.",
            "**Major - thay đổi ngoài nhiệm vụ** (A, B, C). Giới hạn đăng nhập đi từ 5 lên 50 lần thử mỗi phút, một thiết lập bảo mật mà yêu cầu chưa từng nhắc tới. Revert nó ở đây; nếu ai đó muốn nó, nó cần PR riêng và lý do riêng.",
        ]),
        p("Rồi đến quyết định merge: **Request changes**. \"Approve kèm issue theo dõi sau\" dành cho việc đặt tên và refactor nhỏ. Một truy vấn trao database cho bất kỳ ai gõ được một dấu nháy không phải là việc theo dõi sau, và một deadline không phải là bằng chứng. Bản sửa nhỏ, nên release vẫn có thể diễn ra ngày mai - với code đã sửa."),

        challenge("chal_quiz_aad_311"),

        h2("6. Bản sửa: giá trị đi dưới dạng tham số"),
        p("Ý tưởng loại bỏ cả một lớp bug: gửi chuỗi SQL và các giá trị **tách riêng**. Chuỗi chứa placeholder và cố định trong source code của bạn; các giá trị đi cạnh nó, và database không bao giờ phân tích chúng như SQL. Một dấu nháy trong giá trị chỉ là một dấu nháy."),
        code("typescript", `
// src/courses/search.repository.ts
import { db } from "../db";

const LEVELS = new Set(["beginner", "intermediate", "advanced"]);

// % and _ are wildcards inside LIKE/ILIKE; the backslash is our escape character.
function escapeLike(text: string): string {
  return text.replace(/[\\\\%_]/g, (ch) => "\\\\" + ch);
}

export async function searchCourses(q: string, level?: string): Promise<CourseHit[]> {
  const term = q.trim();
  if (!term) return [];
  if (level !== undefined && !LEVELS.has(level)) throw new BadRequestError("unknown level");

  const { rows } = await db.query<CourseHit>(
    \`SELECT id, title, level, status FROM courses
     WHERE title ILIKE $1 ESCAPE '\\\\' AND status = 'published'
       AND ($2::text IS NULL OR level = $2)
     ORDER BY title, id LIMIT 20\`,
    ["%" + escapeLike(term) + "%", level ?? null],
  );
  return rows;
}`, "search.repository.ts (after review)"),
        p("Ba chi tiết, mỗi cái là một lỗi riêng nếu bạn bỏ sót:"),
        bullets([
            "**Tham số chặn injection, không chặn ký tự đại diện.** Với `$1`, giá trị `%` không thể làm vỡ SQL nữa, nhưng trong một pattern LIKE nó vẫn có nghĩa là \"bất cứ thứ gì\". Hãy escape `%`, `_` và chính ký tự escape, và nói rõ bạn dùng ký tự escape nào bằng `ESCAPE`.",
            "**Escape ký tự escape trước tiên.** Nếu `\\` không được escape, chuỗi `\\d` của một người học sẽ thành \"một chữ d literal\" và việc tìm khóa học về regex sẽ khớp với mọi tiêu đề có chữ d.",
            "**Validate những gì có tập giá trị cố định.** `level` chỉ có thể là một trong ba từ: đối chiếu nó với tập đó cho ra lỗi 400 rõ ràng thay vì một danh sách rỗng im lặng. Nó cũng là một tham số - allowlist là để có thông báo lỗi tốt, không phải để thay cho tham số.",
        ]),
        p("Và controller thôi nói dối: xóa `try/catch` và để error middleware của framework ghi log lỗi kèm request id và trả về 500 (bài 3.2 nói đúng về điều này). Endpoint nên thất bại ầm ĩ khi có bug và im lặng khi một người học gõ `don't` - vì sau bản sửa, `don't` không còn là bug nữa."),
        callout("info", "Khi không thể dùng tham số",
            "Placeholder dùng được cho giá trị, không dùng được cho định danh: bạn không thể gửi tên cột cho ORDER BY hay tên bảng dưới dạng $1. Với những thứ đó, hãy ánh xạ lựa chọn của người dùng sang một chuỗi cố định trong code của bạn (tùy chọn sắp xếp \"title\" -> \"title\", mọi thứ khác -> 400). Đừng bao giờ dựng định danh từ input, kể cả khi đã escape."),

        h2("7. Thử thách: cùng sai lầm trong Python và SQLite"),
        p("Code runner không có PostgreSQL, nên thử thách tái hiện bug bằng `sqlite3` của Python, thứ thực sự phân tích SQL - injection trong code khởi đầu thực sự xảy ra. Yêu cầu gửi trợ lý được trích ở đầu file, và hàm là hàm trợ lý đã viết: cùng kiểu nối `q` và `level` như trong PR #612. SQLite dùng placeholder `?` thay vì `$1` và `LIKE` vốn đã không phân biệt hoa thường với chữ cái ASCII, nhưng việc review thì vẫn vậy."),
        p("Các ca kiểm thử công khai tìm những từ bình thường và qua với code của trợ lý, đó là cách code được merge. Các ca kiểm thử ẩn gửi đúng thứ kẻ tấn công hoặc một người học kém may mắn sẽ gõ. Hãy chạy code khởi đầu trước và đọc xem nó in ra gì với các input có dấu nháy: đó là lần thăm dò E của bạn."),
        challenge("chal_coding_aad_312"),

        h2("8. Cách kiểm chứng bản sửa"),
        p("\"Tôi đã xem truy vấn mới và nó dùng tham số\" là một ý kiến review. Hãy biến mọi phát hiện thành thứ chạy được:"),
        bullets([
            "**Bài kiểm thử với input thù địch.** Seed một khóa học bản nháp, một tiêu đề có dấu nháy và một tiêu đề có `%`. Khẳng định rằng `' OR '1'='1` không trả về gì, rằng `don't` tìm được khóa học của nó, và rằng `%` chỉ khớp với tiêu đề có chứa nó. Mỗi assertion đều thất bại với code của PR; assertion cho `%` còn thất bại với một bản sửa có thêm tham số nhưng quên escape cho LIKE.",
            "**Kiểm tra dependency trong CI.** `npm ci` từ file lock cộng với một phép kiểm tra rằng mọi import đều trỏ tới một package trong `package.json`. Một shim `declare module` hay một mock `{ virtual: true }` cho một tên bên thứ ba nên bị đánh trượt review ngay khi nhìn thấy.",
            "**Tìm SQL dựng bằng chuỗi.** Grep hoặc một quy tắc phân tích tĩnh (ví dụ một quy tắc Semgrep cho `query(` có `+` hoặc template literal bên trong) chạy trên diff. Nó tìm ra trường hợp tiếp theo trước khi người review phải làm việc đó.",
            "**Đường xử lý lỗi.** Một bài kiểm thử làm database ném lỗi và khẳng định có 500 và một dòng log kèm request id. Nếu endpoint trả về `[]`, khối catch nuốt lỗi đã quay lại.",
            "**Phạm vi.** `git diff --stat main...` đối chiếu với yêu cầu: mọi file đều phải thuộc về tính năng tìm kiếm.",
        ]),
        code("typescript", `
test("search treats the learner's text as data", async () => {
  await seedCourses([
    { title: "Don't Repeat Yourself: Refactoring TypeScript", status: "published" },
    { title: "Test Coverage: Why 100% Is Not Enough", status: "published" },
    { title: "Kubernetes Operators", status: "draft" },
  ]);

  expect(await titles("' OR '1'='1")).toEqual([]);
  expect(await titles("don't")).toEqual(["Don't Repeat Yourself: Refactoring TypeScript"]);
  expect(await titles("%")).toEqual(["Test Coverage: Why 100% Is Not Enough"]);
  expect(await titles("operators")).toEqual([]); // drafts never appear
});`, "search.test.ts"),

        h2("9. Lỗi thường gặp khi review pull request của AI"),
        bullets([
            "**Đọc phần mô tả thay vì diff.** Phần mô tả là bản tóm tắt của agent về chính công việc của nó, được viết với cùng những điểm mù. Cách nhận ra: bạn mô tả được PR nhưng không nói được dòng nào dựng SQL. Hãy đọc yêu cầu, rồi diff, rồi mới đến phần mô tả.",
            "**Coi CI xanh là một lần review.** CI chạy những gì PR cho nó chạy, kể cả các mock do PR thêm vào. Cách nhận ra: PR thêm `declare module`, một mock ảo, `skip`, hoặc thay đổi cấu hình CI - mỗi thứ đều thay đổi ý nghĩa của màu xanh.",
            "**Approve \"kèm việc theo dõi sau\" cho một phát hiện bảo mật.** Cách nhận ra: issue theo dõi không có người phụ trách và không có hạn. Một blocker được sửa trong PR, hoặc PR không được merge.",
            "**Chỉ sửa input thăm dò.** Thêm `q.replace(\"'\", \"''\")` làm `' OR '1'='1` vô hại nhưng bỏ lại `%`, dấu gạch chéo ngược và `level` được nối chuỗi. Cách nhận ra: bản sửa vẫn có `+` hoặc template literal cạnh SQL.",
            "**Bỏ qua thay đổi ngoài phạm vi vì nó nhỏ.** Một con số trong một file cấu hình đã thay đổi lớp bảo vệ chống brute-force cho mọi lần đăng nhập. Cách nhận ra: so danh sách file thay đổi với yêu cầu, từng dòng một.",
        ]),

        h2("10. Tóm tắt"),
        numbered([
            "Review PR của AI bắt đầu từ yêu cầu, không phải phần mô tả: bất cứ thứ gì trong diff mà yêu cầu không đòi đều cần một lý do, và mọi lời khẳng định trong phần mô tả đều cần bằng chứng.",
            "SQL dựng từ input của người dùng là injection; cách sửa là tham số cho mọi giá trị, escape ký tự đại diện của LIKE, và ánh xạ định danh từ một danh sách cố định. Một khối catch nuốt lỗi che giấu sự cố lẽ ra đã báo cho bạn biết.",
            "CI xanh chỉ chứng minh những gì đã chạy: một mock ảo, một type shim và một bài kiểm thử không có assertion thật giữ nó xanh bất chấp một package bịa ra và một truy vấn hỏng. Hãy chứng minh bản sửa bằng bài kiểm thử gửi input thù địch.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP: SQL Injection - owasp.org/www-community/attacks/SQL_Injection",
            "OWASP Cheat Sheet Series: Query Parameterization và SQL Injection Prevention",
            "Tài liệu PostgreSQL: Pattern Matching (LIKE, ILIKE và mệnh đề ESCAPE)",
            "Tài liệu Python: sqlite3 - How to use placeholders to bind values in SQL queries",
            "Tài liệu Jest: jest.mock(moduleName, factory, options) và mock ảo",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết bình luận review theo mức độ nghiêm trọng và quyết định merge",
            "Viết bản review PR #612 như khi bạn đăng nó: mỗi phát hiện một bình luận, mỗi bình luận có mức độ nghiêm trọng (blocker, major, minor), chữ cái của bằng chứng (A đến E), dòng mà nó nói tới, và thay đổi bạn mong đợi - diễn đạt sao cho agent hoặc tác giả của nó hành động được mà không phải hỏi lại bạn. Kết thúc bằng quyết định merge trong một câu và điều gì phải đúng trước khi bạn phê duyệt. Rồi nhờ một trợ lý AI review cùng diff đó và so sánh: nó bỏ sót những phát hiện nào, và nó có để ý đến mock ảo không?"),
    ],
});
