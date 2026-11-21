// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách đưa AI spec và acceptance test trước khi có dòng code nào",
    description:
        "\"Thêm bookmark cho bài học\" tốn của một agent bốn phút và đưa lên production bookmark trùng lặp, không giới hạn, bookmark cũ nhất đứng đầu và bookmark cho những bài học không tồn tại, kèm sáu bài kiểm thử xanh mô tả đúng y như vậy. Bạn sẽ học vì sao agent lấp mọi khoảng trống trong prompt bằng một phỏng đoán, cách viết một spec ngắn về hành vi (quy tắc, giới hạn, thứ tự, lỗi, tính idempotent), cách biến mỗi quy tắc thành một acceptance test và xem nó thất bại trước khi có code, và cách giao cả hai cho agent để chính các bài kiểm thử, không phải bản tóm tắt của agent, quyết định khi nào xong.",

    scenario: {
        role: "Lập trình viên full-stack, nền tảng học CodeDev",
        problem:
            "Hai tuần sau khi bookmark bài học chạy thật trên https://app.codedev.test, trang chủ chậm với một số người học và bộ phận hỗ trợ nhận ba loại ticket: cùng một bài học hiện nhiều lần, danh sách bắt đầu bằng bookmark cũ nhất, và bookmark mở ra trang \"Lesson not found\". Database cho thấy một người học có 312 bookmark và 1.284 dòng có lesson id là chuỗi \"undefined\". Tính năng do một coding agent dựng từ yêu cầu một dòng \"Add bookmarks to lessons\". Các quy tắc sản phẩm - tối đa 50, không trùng lặp, mới nhất trước, chỉ những bài học có tồn tại - nằm trong một comment trên ticket, thứ agent không bao giờ thấy.",
    },

    content: [
        h2("1. Sự cố: một tính năng dựng từ một câu"),
        p("Yêu cầu ngắn vì tính năng trông có vẻ nhỏ:"),
        code("text", `
> Add bookmarks to lessons. Learners can bookmark a lesson and see their
> bookmarks on the dashboard.`, "the request"),
        p("Agent tạo ra một bảng, một API route, một widget trên trang chủ và một service với sáu bài kiểm thử. Cả sáu đều qua. Đây là phần lõi của service và hai bài kiểm thử của nó:"),
        code("typescript", `
// lib/bookmarks/service.ts (as merged)
export async function addBookmark(userId: string, lessonId: string) {
  await db.insert(lessonBookmarks).values({ userId, lessonId, createdAt: new Date() });
  return { ok: true };
}

export async function listBookmarks(userId: string) {
  return db.select().from(lessonBookmarks).where(eq(lessonBookmarks.userId, userId));
}

// tests/bookmarks.test.ts (written by the agent, after the code)
it("adds a bookmark", async () => {
  expect(await addBookmark("u1", "l1")).toEqual({ ok: true });
});
it("lists bookmarks", async () => {
  await addBookmark("u1", "l1");
  await addBookmark("u1", "l2");
  expect((await listBookmarks("u1")).map((b) => b.lessonId)).toEqual(["l1", "l2"]);
});`, "what the agent wrote"),
        p("Không có gì ở đây là code hỏng. Mỗi dòng làm đúng điều nó nói. Vấn đề là những gì còn thiếu: không giới hạn, không kiểm tra trùng lặp, không thứ tự, không kiểm tra bài học có tồn tại, không trả lời câu \"chuyện gì xảy ra khi bạn xóa một bookmark hai lần\". Agent không quyết định bỏ qua những thứ đó. **Nó chưa bao giờ được cho biết chúng tồn tại**, nên nó lấp mỗi khoảng trống bằng giá trị mặc định hợp lý đơn giản nhất. Và các bài kiểm thử của nó xác nhận các mặc định đó: bài kiểm thử thứ hai khẳng định thứ tự chèn, chính là bug cũ-nhất-trước mà người học đã báo."),

        h2("2. Đọc bằng chứng"),
        p("Mỗi ticket hỗ trợ ứng với một quy tắc bị thiếu. Vài truy vấn trên bảng bookmark làm điều đó cụ thể:"),
        code("sql", `
-- duplicates: the same lesson bookmarked more than once by the same learner
SELECT user_id, lesson_id, count(*) AS copies
FROM learning.lesson_bookmarks
GROUP BY user_id, lesson_id
HAVING count(*) > 1
ORDER BY copies DESC
LIMIT 3;

 user_id   | lesson_id | copies
-----------+-----------+--------
 u_8f21c0  | les_214   |     17
 u_03ad9e  | les_101   |      9
 u_8f21c0  | les_209   |      6

-- no limit
SELECT max(n) FROM (SELECT count(*) AS n FROM learning.lesson_bookmarks GROUP BY user_id) t;
 max
-----
 312

-- lessons that do not exist (a client bug sent the string "undefined")
SELECT count(*) FROM learning.lesson_bookmarks b
WHERE NOT EXISTS (SELECT 1 FROM content.lessons l WHERE l.id = b.lesson_id);
 count
-------
  1284`, "psql"),
        p("Các bản trùng đến từ những lần chạm hai lần trên điện thoại chậm: mỗi lần chạm là một lần insert. 312 bookmark làm truy vấn và việc render trang chủ chậm. 1.284 dòng hỏng đến từ một bug ở client mà API chấp nhận vì không gì kiểm tra lesson id. Ba ticket, ba quy tắc không ai viết ra ở nơi agent có thể đọc."),

        h2("3. Ý chính: quyết định hành vi trước khi ai đó viết code"),
        p("Prompt là một spec dù bạn có định thế hay không. Mọi thứ bạn bỏ ra ngoài, agent quyết định thay bạn: lặng lẽ, nghe hợp lý, và thường bằng lựa chọn đơn giản nhất. Với một đồng nghiệp là người, khoảng trống biến thành câu hỏi trong giờ đầu tiên. Với agent, khoảng trống biến thành code trong phút đầu tiên, và câu hỏi đến sau dưới dạng ticket."),
        p("Hai thói quen lấp các khoảng trống:"),
        bullets([
            "**Một spec ngắn bằng văn bản về hành vi.** Không phải cách dựng, mà là người dùng có thể làm gì, quy tắc là gì, và mỗi lỗi trả về gì. Mười đến hai mươi dòng. Viết nó buộc bạn đưa ra những quyết định mà agent lẽ ra sẽ đoán: giới hạn là bao nhiêu, bản trùng trả về gì, thứ tự nào, input không hợp lệ thì sao.",
            "**Acceptance test viết từ spec, trước khi có code.** Mỗi quy tắc một bài kiểm thử, cộng thêm một bài cho mỗi cặp quy tắc có thể áp lên cùng một input. Bạn xem chúng thất bại với một stub. Rồi chúng trở thành hợp đồng: việc của agent là làm chúng qua mà không sửa chúng, và \"xong\" nghĩa là chúng qua, không phải là agent nói vậy.",
        ]),
        p("Đây là cách phân công rất hợp với agent. Bạn làm phần cần hiểu biết sản phẩm và óc phán đoán: quyết định hành vi. Agent làm phần nó nhanh: viết code cho tới khi một phép kiểm tra chính xác, chạy được, qua. Bài kiểm thử mà agent viết sau code của chính nó thì khác: chúng mô tả code làm gì, nên chỉ có thể xác nhận nó, như bài kiểm thử thứ hai ở mục 1 cho thấy."),
        h3("Một spec ngắn gồm những gì"),
        bullets([
            "**Thao tác**: bên gọi có thể làm gì, với input và output.",
            "**Quy tắc**: giới hạn, tính duy nhất, thứ tự, input nào hợp lệ.",
            "**Một kết quả cho mỗi lỗi**: không phải \"xử lý lỗi\", mà là giá trị hay status chính xác mà mỗi quy tắc bị vi phạm tạo ra.",
            "**Thứ tự ưu tiên**: khi hai quy tắc áp lên cùng một input, quy tắc nào thắng.",
            "**Tính idempotent**: lặp lại một thao tác thì sao (chạm lần hai, một request được thử lại).",
            "**Ngoài phạm vi**: những gì phiên bản này không làm, để agent không tự bịa ra.",
        ]),
        h3("Khi nào không cần viết spec trước"),
        bullets([
            "**Một spike dùng xong bỏ** để tìm hiểu điều gì khả thi. Gắn nhãn đúng như vậy, đừng merge, và viết spec từ những gì bạn học được.",
            "**Thiết kế giao diện**, nơi vòng phản hồi là nhìn vào màn hình. Viết spec cho hành vi phía sau UI, không phải cho từng pixel.",
            "**Một thay đổi rất nhỏ** mà hành vi đã được các bài kiểm thử hiện có ghim chặt. Các bài kiểm thử hiện có chính là spec.",
        ]),
        callout("info", "AI có thể giúp viết spec, không quyết định nó",
            "Hỏi trợ lý \"spec này bỏ sót edge case nào?\" hay \"liệt kê những câu hỏi một kỹ sư cẩn thận sẽ hỏi về tính năng này\" là cách dùng tốt, và nó thường nhanh chóng tìm ra trường hợp chạm hai lần và id không hợp lệ. Câu trả lời là quyết định của bạn và product owner. Hãy viết chúng vào spec; đừng để chúng nằm lại trong lịch sử chat."),

        h2("4. Ví dụ minh họa: spec của bookmark"),
        p("Đây là spec nhóm đã viết cho lần thử thứ hai, lưu trong repository ở `docs/specs/lesson-bookmarks.md` để agent đọc được và người review có thể dẫn link tới:"),
        code("text", `
Lesson bookmarks - spec v2

Operations (in-memory service first; persistence is a later task)
  add(userId, lessonId, at)  -> result
  remove(userId, lessonId)   -> result
  list(userId)               -> lesson ids

Rules for add, checked in this order:
  1. userId and lessonId are non-blank strings, at is a finite number -> "invalid_request"
  2. lessonId exists in the catalog                                   -> "lesson_not_found"
  3. the learner already has this bookmark: nothing changes           -> "already_bookmarked"
  4. the learner already has 50 bookmarks                             -> "limit_reached"
  otherwise the bookmark is saved                                     -> "added"

remove: invalid ids -> "invalid_request"; existed -> "removed";
        otherwise "not_bookmarked" (never an error; removing twice is fine)
list:   newest first by at; equal at: the one added later first
        (at comes from the client and can arrive late from offline sync)

Out of scope: folders, notes on bookmarks, sharing.`, "docs/specs/lesson-bookmarks.md"),
        p("Để ý ba quyết định mà phiên bản đầu đã đoán sai. Bản trùng không phải lỗi, vì chạm hai lần là hành vi bình thường: nó trả về một kết quả riêng và không thay đổi gì. Thứ tự các phép kiểm tra là một phần của spec, vì một người học đã chạm giới hạn mà chạm vào một bài học đã lưu thì không nên bị bảo đi xóa bookmark. Và thời gian là một tham số, `at`, không phải `new Date()` bên trong service, giúp quy tắc thứ tự kiểm thử được."),
        h3("Biến mỗi quy tắc thành tên một bài kiểm thử"),
        p("Trước khi viết thân bài kiểm thử nào, hãy liệt kê chúng. Đây là cách review spec rẻ nhất: nếu bạn không đặt được tên bài kiểm thử cho một câu, câu đó chưa đủ chính xác."),
        code("typescript", `
// tests/bookmarks.test.ts - written before any implementation exists
import { describe, it, expect } from "vitest";
import { BookmarkService } from "../lib/bookmarks/service";

describe("lesson bookmarks", () => {
  it.todo("add then list returns the lesson");
  it.todo("list is newest first by at");
  it.todo("equal at: the bookmark added later comes first");
  it.todo("a late offline sync is placed by its at, not by its arrival");
  it.todo("adding the same lesson twice keeps one bookmark");
  it.todo("an unknown lesson id is rejected");
  it.todo("blank ids, null and a non-number at are invalid requests");
  it.todo("the 51st bookmark is rejected; other learners are not affected");
  it.todo("at the limit, re-adding a saved lesson is a duplicate, not a limit error");
  it.todo("remove twice: removed, then not_bookmarked");
  it.todo("removing an unknown lesson is not an error");
});`, "acceptance tests, step 1: the list"),
        h3("Viết thân bài và xem chúng thất bại"),
        p("Rồi điền thân bài, bắt đầu từ bài đơn giản nhất. Một vài bài:"),
        code("typescript", `
it("add then list returns the lesson", () => {
  const s = new BookmarkService(["les_101", "les_102"]);
  expect(s.add("u_ana", "les_101", 1000)).toBe("added");
  expect(s.list("u_ana")).toEqual(["les_101"]);
});

it("adding the same lesson twice keeps one bookmark", () => {
  const s = new BookmarkService(["les_101"]);
  s.add("u_ana", "les_101", 1000);
  expect(s.add("u_ana", "les_101", 2000)).toBe("already_bookmarked");
  expect(s.list("u_ana")).toEqual(["les_101"]);
});

it("an unknown lesson id is rejected", () => {
  const s = new BookmarkService(["les_101"]);
  expect(s.add("u_ana", "undefined", 1000)).toBe("lesson_not_found");
  expect(s.list("u_ana")).toEqual([]);
});`, "acceptance tests, step 2: bodies"),
        p("Giờ tạo một stub biên dịch được và trả về giá trị sai (`add` luôn trả về \"added\", `list` trả về `[]`) rồi chạy file. Mọi bài kiểm thử phải thất bại, và thất bại ở một assertion, không phải ở lỗi import:"),
        code("bash", `
$ npx vitest run tests/bookmarks.test.ts
 FAIL  tests/bookmarks.test.ts > lesson bookmarks > add then list returns the lesson
AssertionError: expected [] to deeply equal [ 'les_101' ]
 FAIL  tests/bookmarks.test.ts > lesson bookmarks > adding the same lesson twice keeps one bookmark
AssertionError: expected 'added' to be 'already_bookmarked'
 ...
 Tests  11 failed (11)`, "terminal: red before any code"),
        p("Một bài kiểm thử bạn đã thấy thất bại vì một giá trị sai là bài kiểm thử có thể bắt được sai sót. Một bài kiểm thử bạn chỉ từng thấy qua có thể đang qua vì lý do sai: thiếu `await`, một assertion không bao giờ được chạy tới, một giá trị mong đợi chép từ output của code."),

        challenge("chal_quiz_aad_121"),

        h2("5. Giao cho agent"),
        p("Khi spec và các bài kiểm thử đỏ đã được commit, yêu cầu lại trở nên ngắn, nhưng giờ mỗi chữ đều trỏ tới một điều chính xác:"),
        code("text", `
Implement lib/bookmarks/service.ts so that tests/bookmarks.test.ts passes.
The behavior is specified in docs/specs/lesson-bookmarks.md - read it first.

Do not modify tests/bookmarks.test.ts or the spec.
If a rule in the spec is unclear or two rules seem to conflict, stop and ask
instead of choosing.
Keep the service in memory and free of I/O; persistence is a separate task.
Run  npx vitest run tests/bookmarks.test.ts  and show the output.`, "the request, second attempt"),
        p("Hai câu trong yêu cầu đó làm phần lớn công việc. \"Không sửa các bài kiểm thử\" biến bài kiểm thử thành hợp đồng chứ không phải gợi ý. \"Dừng lại và hỏi thay vì tự chọn\" biến các phỏng đoán của agent trở lại thành câu hỏi, đúng thứ bạn muốn ngay từ đầu. Khi agent hỏi, câu trả lời đi vào spec và có một bài kiểm thử, không chỉ là một câu trả lời trong chat."),
        h3("Review kết quả"),
        numbered([
            "`git diff --stat`: chỉ service và không gì khác. File kiểm thử và spec không đổi (`git diff -- tests/ docs/specs/` rỗng).",
            "Tự chạy các bài kiểm thử và đọc output. Mười một bài qua, không bài nào bị bỏ qua.",
            "Tự tay phá một quy tắc - xóa phép kiểm tra trùng lặp, hoặc đổi chỗ hai phép kiểm tra - rồi chạy lại các bài kiểm thử. Ít nhất một bài phải thất bại. Nếu không bài nào thất bại, bộ kiểm thử của bạn có lỗ hổng, và giờ lỗ hổng đó cũng nằm trong spec.",
            "Đọc code để tìm những gì bài kiểm thử không thấy được: I/O ẩn trong service, `Date.now()` được dùng thay cho `at`, danh sách được trả về theo tham chiếu khiến bên gọi có thể thay đổi nó.",
        ]),

        h2("6. Đến lượt bạn: ráp spec"),
        p("Bài tập đưa bạn spec bookmark đầy đủ và một starter có sẵn test runner. Đặt đúng mảnh vào mỗi dòng `[ ]`: một số mảnh cố tình sai, và mỗi mảnh sai phá một quy tắc của spec. Các ca kiểm thử ẩn kiểm tra mọi quy tắc trong spec, kể cả những chỗ hai quy tắc gặp nhau."),
        challenge("chal_coding_aad_122"),

        h2("7. Cách kiểm chứng các bài kiểm thử là một hợp đồng thật"),
        bullets([
            "**Truy vết được.** Mỗi câu của spec ứng với ít nhất một tên bài kiểm thử. Đặt spec cạnh danh sách `it(...)` và đánh dấu từng câu. Một câu không có bài kiểm thử là một quy tắc agent có thể bỏ qua.",
            "**Đỏ trước.** Mọi acceptance test đã được thấy thất bại ở một assertion với một stub, trước khi có phần cài đặt.",
            "**Người cài đặt không sửa.** `git diff` trên file kiểm thử giữa commit thêm bài kiểm thử và commit cuối của agent là rỗng.",
            "**Đột biến thì thất bại.** Xóa một phép kiểm tra, đảo một phép so sánh hay đổi chỗ hai phép kiểm tra trong phần cài đặt làm ít nhất một bài kiểm thử thất bại (bài 2.2 nói sâu về kiểm thử không thể thất bại).",
            "**Tất định.** Thời gian, ngẫu nhiên và I/O là tham số hoặc bản giả. Cùng một bài kiểm thử chạy hai lần cho cùng một kết quả.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Spec của phần cài đặt, không phải của hành vi.** \"Lưu bookmark trong một Map theo key là user\" không nói gì với agent về trùng lặp hay giới hạn. Cách nhận ra: spec nêu tên cấu trúc dữ liệu nhưng không có kết quả cho lỗi.",
            "**Chỉ có bài kiểm thử cho đường suôn sẻ.** Cách nhận ra: không tên bài kiểm thử nào nhắc tới giới hạn, input không hợp lệ, lặp lại hay thứ tự. Đó chính là những trường hợp agent sẽ đoán.",
            "**Quy tắc không có thứ tự ưu tiên.** Hai quy tắc có thể cùng kích hoạt trên một input và spec không nói quy tắc nào thắng. Cách nhận ra: với mỗi cặp quy tắc, hỏi \"một input có thể vi phạm cả hai không?\". Nếu có, spec cần một thứ tự và một bài kiểm thử cho input đó.",
            "**Để agent sửa bài kiểm thử cho qua.** Cách nhận ra: `git diff -- tests/` trên branch của agent không rỗng. Nếu một bài kiểm thử sai, sửa nó là quyết định của bạn, làm trong một commit riêng.",
            "**Bài kiểm thử phụ thuộc vào đồng hồ.** `new Date()` bên trong code được kiểm thử khiến bài kiểm thử thứ tự chập chờn hoặc không thể viết. Cách nhận ra: service tự đọc thời gian thay vì nhận nó vào.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Mỗi khoảng trống trong prompt trở thành một phỏng đoán lặng lẽ trong code: viết một spec ngắn về hành vi trước, với một kết quả cho mỗi lỗi, thứ tự ưu tiên của các quy tắc và điều xảy ra khi lặp lại.",
            "Biến mỗi quy tắc, và mỗi cặp quy tắc có thể gặp nhau, thành một acceptance test, và xem mọi bài kiểm thử thất bại với một stub trước khi có phần cài đặt.",
            "Đưa agent spec và các bài kiểm thử như một hợp đồng nó không được sửa, yêu cầu nó dừng lại thay vì đoán, và tự quyết định \"xong\" bằng cách tự chạy các bài kiểm thử.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Vitest: test.todo, expect và CLI (vitest run <file>) - vitest.dev",
            "Tài liệu Claude Code, common workflows (gồm cả làm việc hướng kiểm thử với agent): code.claude.com/docs/en/common-workflows",
            "Tài liệu GitHub Copilot: docs.github.com/en/copilot",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy một tính năng nhỏ trong backlog của bạn. Viết một spec tối đa hai mươi dòng với sáu phần ở mục 3, rồi một danh sách tên bài kiểm thử it.todo, mỗi quy tắc một bài và mỗi cặp quy tắc có thể gặp nhau một bài. Hỏi một trợ lý AI xem danh sách của bạn bỏ sót trường hợp nào và quyết định từng trường hợp. Điền các bài kiểm thử, xem chúng thất bại với một stub, và chỉ khi đó mới giao spec và các bài kiểm thử cho một coding agent cùng yêu cầu ở mục 5."),
    ],
});
