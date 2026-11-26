// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Service tiến độ: validate & cập nhật đơn điệu",
    description:
        "Một đợt audit dữ liệu tìm thấy những bài học ở mức 140%, những bài học đã hoàn thành mà thử thách của chúng chưa từng được vượt qua, tiến độ lưu dưới sai khóa học, những bài học đã xong quay về 60% và một lần hoàn thành bài học được đếm ba lần trên bảng xếp hạng. Bạn sẽ học những gì service tiến độ phải sở hữu: validate theo một thứ tự cố định tại ranh giới tin cậy, phần trăm bài học đơn điệu, phần trăm khóa học do chính service suy ra, và đúng một event progress.updated cho mỗi thay đổi thật, được viết thành một hàm quyết định thuần mà bạn có thể kiểm thử.",

    scenario: {
        role: "Kỹ sư backend sở hữu service tiến độ của CodeDev",
        problem:
            "Trước khi service chứng chỉ đi vào hoạt động, team dữ liệu đã chạy một đợt audit trên course_progress. Nó tìm thấy 1.204 bài học trên 100%, 380 bài học đã hoàn thành mà các thử thách bắt buộc chưa từng được vượt qua, 92 hàng trong đó một bài học được lưu dưới một khóa học mà nó không thuộc về, và 2.610 bài học có phần trăm từng giảm ở một thời điểm nào đó theo progress_history. Chứng chỉ được cấp từ coursePercent = 100, nên mỗi hàng trong số này có thể trở thành một chứng chỉ không nên tồn tại, hoặc một chứng chỉ bị thiếu. Handler hiện tại lưu bất cứ thứ gì web app gửi lên.",
    },

    content: [
        h2("1. Sự cố: một handler tin tưởng client"),
        p("Truy vấn audit và một mẫu những gì nó tìm thấy:"),
        code("sql", `
SELECT cp.user_id, cp.course_id, l.key AS lesson, l.value::int AS percent
FROM course_progress cp, jsonb_each_text(cp.lessons) l
WHERE l.value::int > 100
   OR NOT EXISTS (SELECT 1 FROM lesson WHERE lesson.id = l.key AND lesson.course_id = cp.course_id);

 user_id | course_id | lesson | percent
---------+-----------+--------+---------
 u_1882  | sql-201   | sql-3  |     140     <- client sent 140 after a rounding bug in the video player
 u_0417  | ts-101    | sql-2  |      80     <- sql-2 belongs to sql-201; a stale tab sent the wrong course
 ...                                          (1,296 rows)`, "audit, part 1"),
        code("text", `
progress_history for u_0093, ts-101 / ts-2
  2026-10-12 19:04:11  60 -> 100   (laptop)
  2026-10-12 19:04:13 100 ->  60   (phone tab opened at 18:50, sent its last known state on reconnect)

event log for u_binh, ts-101 / ts-2 (browser retried a timed-out PATCH twice)
  e_901 progress.updated lessonPercent=100   e_902 progress.updated lessonPercent=100   e_903 ...
  leaderboard: +10 lesson completed (x3)`, "audit, part 2"),
        p("Đây là handler đã sinh ra tất cả những thứ đó. Nó ngắn, và dòng nào cũng tin lời client về một điều gì đó:"),
        code("typescript", `
// progress.controller.ts (current)
@Patch("progress")
async update(@Body() body: { courseId: string; lessonId: string; percent: number; coursePercent: number },
             @User() user: AuthUser) {
  await this.db.query(
    \`UPDATE course_progress
        SET lessons = jsonb_set(lessons, ARRAY[$3], to_jsonb($4::int)), course_percent = $5
      WHERE user_id = $1 AND course_id = $2\`,
    [user.id, body.courseId, body.lessonId, body.percent, body.coursePercent]);
  await this.events.publish("progress.updated", { userId: user.id, ...body });
  return { ok: true };
}`, "the handler"),

        h2("2. Đọc bằng chứng: năm quy tắc bị thiếu"),
        p("Mỗi bất thường là một quy tắc mà service chưa bao giờ cưỡng chế. Hãy nêu tên chúng trước khi viết code, vì bản sửa là một danh sách quy tắc, không phải một miếng vá:"),
        numbered([
            "**Hình dạng:** 140 không phải là một phần trăm. `\"60\"`, `null` hay `99.9` từ một trình phát tính tiến độ bằng số thực dấu phẩy động cũng không phải.",
            "**Tham chiếu:** bài học phải thuộc về khóa học trong request. Hiểu biết của client về việc bài học nằm trong khóa học nào có thể đã cũ hoặc bị giả mạo.",
            "**Phân quyền:** chỉ người học đã đăng ký học mới có tiến độ trong một khóa học (các khóa trả phí phụ thuộc vào điều này).",
            "**Quy tắc nghiệp vụ:** một bài học hoàn thành (100) chỉ khi các thử thách bắt buộc của nó đã được vượt qua. Trình phát video không thể biết điều đó.",
            "**Lịch sử:** phần trăm của một bài học không bao giờ giảm, dù các request đến theo thứ tự nào. Và event mô tả thay đổi: một request không thay đổi gì thì không publish gì.",
        ]),
        p("Và còn một quy tắc ẩn trong chữ ký của handler: `coursePercent` đến từ client. Một giá trị dẫn xuất được nhận từ bên ngoài sẽ lệch dần khỏi các giá trị mà nó được suy ra, và chứng chỉ được cấp từ nó."),

        h2("3. Ý tưởng cốt lõi: service sở hữu tiến độ"),
        h3("Validate tại ranh giới tin cậy, theo một thứ tự cố định"),
        p("Trình duyệt, ứng dụng di động và một request được thử lại từ ba phút trước đều nằm ngoài ranh giới tin cậy. Service tiến độ là bên ghi duy nhất của `course_progress`, nên nó là nơi duy nhất mà các quy tắc có thể đúng với mọi bên gọi. Hãy kiểm tra chúng theo một thứ tự cố định, rẻ nhất và tổng quát nhất trước, và dừng ở lỗi đầu tiên để lỗi mà client thấy là tất định:"),
        code("text", `
order  check                                                  error                    HTTP
1      percent is a JSON integer from 0 to 100                INVALID_PERCENT          400
2      the course exists                                      UNKNOWN_COURSE           404
3      the lesson belongs to that course                      LESSON_NOT_IN_COURSE     422
4      the learner is enrolled in the course                  NOT_ENROLLED             403
5      100 only if every required challenge is passed         CHALLENGES_NOT_PASSED    409`, "validation order"),
        p("Hình dạng trước các lần tra cứu (một request sai định dạng không tốn truy vấn nào), tra cứu trước phân quyền (để một khóa học không tồn tại là 404, không phải một 403 khó hiểu), và quy tắc nghiệp vụ sau cùng, vì nó cần mọi thứ khác đúng rồi mới có ý nghĩa. API Design for Production trình bày error contract mà các mã này đi vào."),
        h3("Đơn điệu: tiến độ không bao giờ đi lùi"),
        p("Một người học có một laptop, một điện thoại và Wi-Fi chập chờn. Request đến muộn, sai thứ tự và nhiều hơn một lần. \"Lần ghi cuối thắng\" (last write wins) để request nào đến sau cùng quyết định, và đó là cách 100 trở thành 60. Quy tắc cho tiến độ đơn giản hơn và không cần đồng hồ: **chỉ lưu phần trăm mới nếu nó cao hơn phần trăm đã lưu; nếu không, request thành công với kết quả unchanged (không đổi)**. Một số 60 đến muộn sau một số 100 không phải là lỗi mà người học nên thấy; nó là tin cũ."),
        p("Khi nào không nên dùng: nếu sản phẩm cần một lần đặt lại thật sự (\"học lại bài này\"), hãy biến nó thành một lệnh tường minh với event riêng (`progress.reset`), được kiểm tra và ghi log, không bao giờ là một con số thấp hơn gửi qua cùng endpoint. Cập nhật đơn điệu cũng là thứ khiến việc thử lại an toàn: gửi cùng số 80 hai lần là vô hại ngay từ cách thiết kế."),
        h3("Giá trị dẫn xuất được tính ra, không bao giờ được nhận vào"),
        p("Phần trăm của khóa học là một hàm của phần trăm các bài học: `floor(sum of the percents of all lessons in the course / number of lessons)`, tính các bài học mà người học chưa bắt đầu là 0. Có hai chi tiết quan trọng. Chia cho **tất cả** bài học của khóa học, không phải cho số bài học đã bắt đầu, nếu không một người học với một bài đã xong trên mười bài sẽ hiện 100%. Và làm tròn **xuống**: với bốn bài học ở mức 100, 100, 100 và 99, trung bình là 99,75, và làm tròn tới số gần nhất sẽ hiện 100% rồi cấp chứng chỉ cho một khóa học chưa hoàn thành."),
        h3("Một event cho mỗi thay đổi thật"),
        p("Các consumer phía sau (bảng xếp hạng, chứng chỉ, thông báo) coi mỗi event là một dữ kiện. Việc khử trùng lặp theo `eventId` ở phía consumer loại bỏ các lần phân phối lại của một event; nó không thể biết rằng ba event khác nhau mô tả cùng một thay đổi. Vì vậy producer publish đúng vào lúc tài liệu đã lưu thay đổi, và đặt vào event những gì consumer cần mà không phải truy vấn thêm: phần trăm của bài học, phần trăm mới của khóa học và **version** của tài liệu, thứ tăng 1 sau mỗi thay đổi và cho phép consumer sắp thứ tự các event và phát hiện khoảng hở (bài 6)."),
        h3("Mô hình dữ liệu"),
        code("sql", `
CREATE TABLE course_progress (
  user_id        text    NOT NULL,
  course_id      text    NOT NULL,
  version        integer NOT NULL DEFAULT 0,            -- +1 per applied change (lesson 5 uses it for concurrency)
  lessons        jsonb   NOT NULL DEFAULT '{}',         -- {"ts-1": 40, "ts-2": 100}
  course_percent integer NOT NULL DEFAULT 0 CHECK (course_percent BETWEEN 0 AND 100),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, course_id)
);`, "one progress document per learner and course"),
        p("Một tài liệu cho mỗi người học và khóa học giữ phần trăm khóa học ngay cạnh các giá trị mà nó được suy ra và cho mỗi thay đổi một số version. Phương án thay thế, một hàng cho mỗi bài học, tránh được xung đột giữa các bài học nhưng cần một truy vấn tổng hợp hoặc một bảng thứ hai cho phần trăm khóa học; bài 5 quay lại đánh đổi đó khi hai thiết bị ghi cùng lúc."),

        challenge("chal_quiz_sdc_211"),

        h2("4. Ví dụ minh họa: một hàm quyết định thuần và lớp vỏ của nó"),
        p("Hãy đặt các quy tắc vào một hàm nhận tài liệu hiện tại và request rồi trả về một quyết định, không có I/O: không database, không đồng hồ, không ngẫu nhiên. Lớp vỏ service nạp những gì quyết định cần, gọi nó và ghi kết quả. Một phần lõi thuần rất dễ kiểm thử với hàng nghìn ca được sinh ra, và nó giữ câu hỏi làm sao ghi an toàn dưới concurrency ở một chỗ (bài 5). Chữ ký chính là contract:"),
        code("typescript", `
// progress/decide.ts - the five checks, the monotonic rule and the course percent from section 3
export type Decision =
  | { kind: "rejected"; error: "INVALID_PERCENT" | "UNKNOWN_COURSE" | "LESSON_NOT_IN_COURSE" | "NOT_ENROLLED" | "CHALLENGES_NOT_PASSED" }
  | { kind: "unchanged"; lessonPercent: number }                     // late, repeated or lower: nothing to write
  | { kind: "applied"; doc: Doc; event: ProgressUpdated };           // the new document and the one event it causes

export function decide(doc: Doc, update: Update, facts: Facts): Decision;`, "progress/decide.ts (signature)"),
        p("Lớp vỏ bao quanh nó ánh xạ từng loại quyết định sang HTTP và sang lưu trữ. Event được tạo bởi chính quyết định đã tạo ra tài liệu, nên hai thứ không bao giờ mâu thuẫn nhau, và nó đi vào outbox trong cùng transaction với lần ghi (bài 3):"),
        code("typescript", `
// progress/progress.service.ts
async update(userId: string, body: UpdateDto): Promise<ProgressResponse> {
  return this.db.transaction(async (tx) => {
    const facts = await this.facts.load(tx, userId, body.courseId);   // course + required challenges, enrollment, passes
    const doc = await this.repo.load(tx, userId, body.courseId);
    const d = decide(doc, { ...body, userId }, facts);

    if (d.kind === "rejected") throw new ProgressError(d.error);        // 400 / 404 / 422 / 403 / 409, section 3
    if (d.kind === "unchanged") return { lessonPercent: d.lessonPercent, changed: false };

    await this.repo.write(tx, userId, body.courseId, d.doc);            // lesson 5: this write must not lose a concurrent one
    await this.outbox.add(tx, "progress.updated", { userId, courseId: body.courseId, ...d.event });
    return { lessonPercent: d.event.lessonPercent, coursePercent: d.event.coursePercent, changed: true };
  });
}`, "progress/progress.service.ts"),
        p("Vì `decide` là hàm thuần, các bất biến của nó có thể được kiểm tra bằng input được sinh ra thay vì một dúm ví dụ. Property test này (Vitest với fast-check) gửi các chuỗi ngẫu nhiên những lần cập nhật hợp lệ cho một người học và kiểm tra những gì phải đúng sau bất kỳ chuỗi nào:"),
        code("typescript", `
import fc from "fast-check";
import { expect, test } from "vitest";

const lessonIds = ["ts-1", "ts-2", "ts-3", "ts-4"];
const facts = { course: { lessons: lessonIds, required: {} }, enrolled: true, passed: new Set<string>() };
const updates = fc.array(fc.record({ lessonId: fc.constantFrom(...lessonIds), percent: fc.integer({ min: 0, max: 100 }) }));

test("stored percent = max sent, one event per increase, version = events", () => {
  fc.assert(fc.property(updates, (list) => {
    let doc = { version: 0, lessons: {} as Record<string, number>, coursePercent: 0 };
    let events = 0;
    const max: Record<string, number> = {};
    for (const u of list) {
      const d = decide(doc, { userId: "u_an", courseId: "ts-101", ...u }, facts);
      if (d.kind === "applied") { doc = d.doc; events++; }
      max[u.lessonId] = Math.max(max[u.lessonId] ?? 0, u.percent);
    }
    for (const id of lessonIds) expect(doc.lessons[id] ?? 0).toBe(max[id] ?? 0);
    expect(doc.version).toBe(events);
    const sum = lessonIds.reduce((s, id) => s + (max[id] ?? 0), 0);
    expect(doc.coursePercent).toBe(Math.floor(sum / lessonIds.length));
  }));
});`, "progress/decide.property.test.ts"),
        p("Hãy chạy nó với một `decide` bị cố tình làm hỏng (thay `<=` bằng `===` trong phép kiểm tra đơn điệu, hoặc chia cho số bài học đã bắt đầu) và fast-check in ra chuỗi ngắn nhất phá vỡ một bất biến, thường chỉ là hai lần cập nhật. Đó là bằng chứng rằng bài kiểm thử đủ mạnh."),
        callout("info", "Khi một câu lệnh SQL là đủ",
            "Nếu bạn chỉ cần \"không bao giờ hạ một bài học xuống\", PostgreSQL làm được điều đó một cách nguyên tử trong một câu lệnh, như bài trắc nghiệm đã cho thấy: `SET percent = GREATEST(percent, $3)` trên một hàng theo từng bài học, với `RETURNING` để xem nó có thay đổi không. Hàm thuần xứng đáng với chỗ của nó khi các quy tắc nhiều lên (đăng ký học, thử thách bắt buộc, phần trăm khóa học dẫn xuất, event): những thứ đó khó diễn đạt và khó kiểm thử trong SQL, còn trong code thì dễ."),
        p("Giờ hãy lắp ráp phần lõi. Thử thách cho bạn catalog, các lượt đăng ký học và các thử thách đã vượt qua dưới dạng dữ liệu, một `ProgressStore` trong bộ nhớ với một tài liệu cho mỗi người học và khóa học, và một `EventBus`. Runner gửi một chuỗi các lần cập nhật, gồm cả những lần không hợp lệ, đến muộn và lặp lại, rồi in ra từng kết quả, mọi event đã publish và các tài liệu cuối cùng."),
        challenge("chal_coding_sdc_212"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Bài kiểm thử theo ví dụ cho từng quy tắc,** một bài cho mỗi mã lỗi và một bài cho mỗi giá trị biên: 0, 100, 101, `\"60\"`, `null`, 99.9; một lần hoàn thành khi mới vượt qua một trong hai thử thách bắt buộc.",
            "**Property test** như ở mục 4, cộng thêm một thuộc tính xáo trộn: cùng những lần cập nhật theo bất kỳ thứ tự nào cho ra một tài liệu cuối cùng giống hệt nhau, vì một giá trị lớn nhất đơn điệu không phụ thuộc vào thứ tự.",
            "**Ràng buộc database làm tuyến phòng thủ thứ hai.** `CHECK (course_percent BETWEEN 0 AND 100)`, và một truy vấn bất biến trong job hằng đêm mà code của service không thể làm giả:",
        ]),
        code("sql", `
-- nightly invariants (each must return 0)
SELECT count(*) FROM progress_history WHERE new_percent < old_percent;                -- never lower
SELECT count(*) FROM course_progress cp, jsonb_each_text(cp.lessons) l
 WHERE l.value::int NOT BETWEEN 0 AND 100;                                           -- valid percents
SELECT count(*) FROM course_progress cp, jsonb_each_text(cp.lessons) l
 JOIN lesson_required_challenge r ON r.lesson_id = l.key
 LEFT JOIN challenge_pass p ON p.user_id = cp.user_id AND p.challenge_id = r.challenge_id
 WHERE l.value::int = 100 AND p.id IS NULL;                                          -- completion needs passes`, "invariant queries"),
        p("Trước tiên hãy chạy các truy vấn bất biến một lần trên dữ liệu cũ: chúng tái hiện đợt audit, điều đó chứng minh chúng lẽ ra đã bắt được nó."),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Chỉ validate ở client.** Web app kẹp giá trị về 100, API lưu 140 từ một phiên bản app cũ hoặc một script. Cách nhận ra: service không có bài kiểm thử nào gửi một phần trăm ngoài khoảng hoặc không phải số nguyên.",
            "**Lần ghi cuối thắng trên tiến độ.** Cách nhận ra: `SET percent = $3` không có phép so sánh, và các hàng progress_history có `new_percent < old_percent`.",
            "**Nhận một giá trị dẫn xuất.** `coursePercent` trong body của request. Cách nhận ra: bất kỳ field nào trong một request ghi mà server có thể tính ra từ dữ liệu nó đã có.",
            "**Lấy trung bình trên các bài học đã bắt đầu, hoặc làm tròn lên.** Một bài học đã xong hiện 100%, hoặc 99,75 hiện 100. Cách nhận ra: một bài kiểm thử có một bài học chưa bắt đầu và một bài có trung bình 99,75.",
            "**Một event cho mỗi request thay vì cho mỗi thay đổi.** Cách nhận ra: số event bằng số request trong log, và các event liên tiếp của một bài học có cùng phần trăm và version.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Service tiến độ là bên ghi duy nhất của tiến độ, nên nó validate mọi lần cập nhật tại ranh giới tin cậy theo một thứ tự cố định: hình dạng, khóa học, bài học trong khóa học, đăng ký học, quy tắc hoàn thành.",
            "Phần trăm bài học là đơn điệu (một giá trị thấp hơn hoặc lặp lại là unchanged, không phải lỗi), và phần trăm khóa học do service suy ra: floor của trung bình trên tất cả bài học của khóa học.",
            "Publish đúng một event progress.updated cho mỗi thay đổi thật, kèm các giá trị mới và version của tài liệu, từ một hàm quyết định thuần dễ kiểm thử bằng bài kiểm thử theo ví dụ và property test, và được chống lưng bởi các bất biến ở database.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Martin Fowler, Patterns of Distributed Systems (Versioned Value) - martinfowler.com/articles/patterns-of-distributed-systems/",
            "Tài liệu PostgreSQL, Conditional Expressions (GREATEST) - www.postgresql.org/docs/current/functions-conditional.html",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một endpoint ghi trong một hệ thống bạn biết và liệt kê mọi field trong body request của nó. Đánh dấu field nào server có thể tự suy ra, field nào cần kiểm tra tham chiếu, field nào cần kiểm tra phân quyền và field nào mang một quy tắc nghiệp vụ, rồi viết truy vấn bất biến tìm ra các hàng vi phạm từng quy tắc. Chạy các truy vấn đó trên dữ liệu production (chỉ đọc) và xem chúng tìm thấy gì."),
    ],
});
