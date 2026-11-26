// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: hai lần cập nhật tiến độ ghi đè lên nhau",
    description:
        "Một trợ lý AI đã viết đường lưu của service tiến độ: đọc tài liệu tiến độ của người học, sửa nó trong bộ nhớ, ghi cả tài liệu trở lại. Các bài kiểm thử của nó chạy từng request một và đều đạt. Khi một laptop và một điện thoại lưu cùng lúc, một lần cập nhật âm thầm xóa mất lần kia. Bạn sẽ học cách nhận ra một race read-modify-write, tái hiện nó một cách tất định, lựa chọn giữa cập nhật nguyên tử, cột version với compare-and-set, row lock và isolation chặt hơn, và review code do AI sinh ra để tìm đúng lỗi này.",

    scenario: {
        role: "Kỹ sư backend kiêm người review code, service tiến độ của CodeDev",
        problem:
            "Hai tuần sau khi service tiến độ mới được đưa lên production, bộ phận hỗ trợ có 63 ticket viết cùng một kiểu: \"Tôi hoàn thành một bài học trên điện thoại trong khi một bài khác đang lưu trên laptop, và một trong hai bài quay về 0%.\" Các truy vấn audit từ bài 4 đều sạch: không có phần trăm nào trên 100, không có phần trăm nào bị hạ trong progress_history. Nhưng event log chứa những cặp event progress.updated có cùng người học, khóa học và version, và chứng chỉ giờ được cấp từ các tài liệu này. Đường lưu được viết cùng một trợ lý AI lập trình, đã được review, và được merge với các bài kiểm thử xanh.",
    },

    content: [
        h2("1. Sự cố: kiểm thử xanh, bài học biến mất"),
        p("Yêu cầu gửi cho trợ lý rất rõ ràng và thậm chí còn nhắc tới rủi ro: \"Hãy viết recordProgress cho service tiến độ của CodeDev. Validate lần cập nhật, giữ phần trăm của mỗi bài học đơn điệu (không bao giờ hạ nó xuống), tính lại phần trăm khóa học, lưu tài liệu tiến độ của người học và publish progress.updated một lần cho mỗi thay đổi thật. Dùng interface ProgressDb bên dưới. Người học thường mở một khóa học trên laptop và điện thoại cùng lúc.\" Đây là thứ nó tạo ra:"),
        code("typescript", `
async function recordProgress(db: ProgressDb, bus: EventBus, courseLessons: string[], req: ProgressRequest): Promise<Result> {
  if (!courseLessons.includes(req.lessonId)) return { status: "rejected", error: "UNKNOWN_LESSON" };
  const percent = req.percent;
  if (typeof percent !== "number" || !Number.isInteger(percent) || percent < 0 || percent > 100) {
    return { status: "rejected", error: "INVALID_PERCENT" };
  }

  const doc = await db.load(req.userId, req.courseId);
  const current = doc.lessons[req.lessonId] ?? 0;
  if (percent <= current) return { status: "unchanged", lessonPercent: current };

  doc.lessons[req.lessonId] = percent;
  doc.coursePercent = coursePercent(doc.lessons, courseLessons);
  doc.version += 1;
  await db.save(req.userId, req.courseId, doc);

  bus.publish({ type: "progress.updated", userId: req.userId, courseId: req.courseId, lessonId: req.lessonId,
                lessonPercent: percent, coursePercent: doc.coursePercent, version: doc.version });
  return { status: "applied", version: doc.version, coursePercent: doc.coursePercent };
}`, "recordProgress, as merged"),
        p("Hãy đọc nó như một người review vào một ngày bận rộn: validate đúng, phép kiểm tra đơn điệu đúng, phần trăm khóa học được suy ra, version tăng lên, một event cho mỗi lần ghi. Mọi quy tắc từ bài 4 đều hiện diện rõ ràng ở đó. Các bài kiểm thử (một request, rồi một request khác) đều đạt. Và đây là bằng chứng từ production:"),
        code("text", `
event log, learner u_an, course ts-101
  10:02:11.019  e_7731  progress.updated  lesson=ts-2 lessonPercent=100 coursePercent=56 version=7   (laptop)
  10:02:11.021  e_7732  progress.updated  lesson=ts-1 lessonPercent=60  coursePercent=36 version=7   (phone)

SELECT version, lessons, course_percent FROM course_progress WHERE user_id = 'u_an' AND course_id = 'ts-101';
  version | lessons                         | course_percent
  7       | {"ts-1": 60, "ts-3": 85}        | 36             <- ts-2 = 100 is gone`, "production evidence"),
        p("Hai event có version 7 chính là dấu vân tay. Version 7 lẽ ra phải có nghĩa là \"thay đổi thứ bảy\"; hai thay đổi khác nhau đều tin rằng mình là thay đổi thứ bảy, điều chỉ có thể xảy ra nếu cả hai đều bắt đầu từ version 6."),

        h2("2. Tái hiện: cố ý làm cho thứ tự đan xen xảy ra"),
        p("Hãy xếp hai request lên một trục thời gian. Mỗi `await` là một điểm mà request kia có thể chạy:"),
        code("text", `
time   laptop (ts-2 = 100)                      phone (ts-1 = 60)
 .004  load -> v6 {ts-1:40, ts-3:85}
 .006                                            load -> v6 {ts-1:40, ts-3:85}
 .019  save v7 {ts-1:40, ts-2:100, ts-3:85}
 .021                                            save v7 {ts-1:60, ts-3:85}      <- built from v6, erases ts-2`, "the lost update"),
        p("Đây là bất thường **lost update** (mất cập nhật): hai chu trình read-modify-write chồng lên nhau, và lần ghi thứ hai dựa trên một lần đọc đã lỗi thời, nên nó âm thầm thay thế lần ghi thứ nhất. Không có gì thất bại, không có gì được ghi log, màn hình của cả hai người học đều báo \"đã lưu\". Kiểm thử tuần tự không bao giờ cho thấy nó, vì trong một bài kiểm thử tuần tự, lần load thứ hai luôn thấy lần save thứ nhất."),
        p("Bạn có thể tái hiện nó trong PostgreSQL bằng hai session `psql`, điều này cũng cho thấy việc bọc mỗi request trong một transaction không giúp gì ở mức isolation mặc định:"),
        code("sql", `
-- session A                                        -- session B
BEGIN;                                              BEGIN;
SELECT version, lessons FROM course_progress
 WHERE user_id = 'u_an' AND course_id = 'ts-101';
                                                    SELECT version, lessons FROM course_progress
                                                     WHERE user_id = 'u_an' AND course_id = 'ts-101';
UPDATE course_progress SET version = 7,
  lessons = '{"ts-1":40,"ts-2":100,"ts-3":85}'
 WHERE user_id = 'u_an' AND course_id = 'ts-101';
                                                    UPDATE course_progress SET version = 7,
                                                      lessons = '{"ts-1":60,"ts-3":85}'
                                                     WHERE user_id = 'u_an' AND course_id = 'ts-101';
                                                    -- blocks until A commits ...
COMMIT;
                                                    -- ... then UPDATE 1: it overwrites A's row
                                                    COMMIT;`, "two psql sessions, READ COMMITTED"),
        p("Trong code, một bài kiểm thử tất định kiểm soát thời điểm mỗi lệnh gọi database hoàn tất, nên thứ tự đan xen xấu xảy ra ở mọi lần chạy thay vì mỗi tuần một lần. Thử thách ở cuối bài học này dùng đúng cách đó: test runner giữ mọi request lại ở `await` của nó trên database và quyết định lệnh gọi nào PostgreSQL thực thi tiếp theo."),

        h2("3. Ý tưởng cốt lõi: bốn cách làm cho read-modify-write an toàn"),
        p("Race tồn tại vì quyết định (\"60 lớn hơn 40, vậy thì ghi\") được đưa ra trên dữ liệu có thể thay đổi trước khi lần ghi tới nơi. Mọi bản sửa đều đóng khoảng hở đó theo một trong bốn cách:"),
        h3("1. Làm read-modify-write bên trong một câu lệnh nguyên tử"),
        p("Chuyển quyết định vào database để việc đọc, so sánh và ghi diễn ra dưới row lock của một câu lệnh duy nhất:"),
        code("sql", `
UPDATE course_progress
   SET lessons = jsonb_set(lessons, ARRAY[$3],
                           to_jsonb(GREATEST(COALESCE((lessons ->> $3)::int, 0), $4))),
       version = version + 1
 WHERE user_id = $1 AND course_id = $2
   AND COALESCE((lessons ->> $3)::int, 0) < $4      -- only when it really goes up
RETURNING version, lessons;                          -- no row back = unchanged`, "per-field atomic update"),
        p("Đây là bản sửa rẻ nhất và không bao giờ thử lại. Cái giá của nó là mọi quy tắc phải diễn đạt được bằng SQL: ở đây phần trăm khóa học vẫn phải được tính lại (một biểu thức khác trên tất cả bài học) và quy tắc hoàn thành cần một subquery trên các lượt vượt qua thử thách. Khi các quy tắc nhiều lên, SQL trở thành nơi logic nghiệp vụ ẩn náu."),
        h3("2. Concurrency lạc quan (optimistic): một cột version và compare-and-set"),
        p("Giữ quyết định trong code (hàm thuần `decide` từ bài 4) và làm cho lần ghi có điều kiện là không có gì thay đổi kể từ lần đọc:"),
        code("sql", `
UPDATE course_progress
   SET lessons = $3, course_percent = $4, version = $5 + 1
 WHERE user_id = $1 AND course_id = $2 AND version = $5;   -- $5 = the version you loaded`, "compare-and-set on the version"),
        p("`UPDATE 1` nghĩa là quyết định của bạn được đưa ra trên tài liệu hiện tại và giờ đã được lưu. `UPDATE 0` nghĩa là có ai đó đã ghi xen vào giữa: hãy load lại và **quyết định lại**, vì tài liệu mới có thể làm thay đổi câu trả lời (bài học có thể đã ở mức phần trăm của bạn, và khi đó kết quả đúng là \"unchanged\", không có lần ghi và không có event). Hãy giới hạn vòng lặp: CodeDev cho phép 3 lần thử, sau đó trả lời `409 CONFLICT` và để client thử lại sau. Cột version cũng cho mỗi thay đổi một con số duy nhất, có thứ tự, đúng thứ mà event cần."),
        h3("3. Lock bi quan (pessimistic): SELECT ... FOR UPDATE"),
        p("Lock hàng trước khi đọc nó, bên trong một transaction. Request thứ hai chờ ở `SELECT` của nó cho tới khi request thứ nhất commit, rồi đọc tài liệu mới. Đơn giản và đúng; rủi ro là giữ lock trong khi làm bất cứ việc gì chậm (một lệnh gọi mạng, một trình chấm bài) trong cùng transaction, điều biến một race thành một hàng đợi các kết nối đang chờ, vấn đề từ bài 3."),
        h3("4. Isolation chặt hơn"),
        p("Ở `REPEATABLE READ` hoặc `SERIALIZABLE`, PostgreSQL phát hiện xung đột và làm transaction thứ hai thất bại với một lỗi serialization (SQLSTATE 40001). Bạn vẫn phải bắt lỗi đó và thử lại cả transaction, nên rốt cuộc nó trông giống phương án 2, với ít quyền kiểm soát hơn về việc câu lệnh nào thất bại."),
        h3("Phương án nào cho CodeDev"),
        p("CodeDev dùng **phương án 2**: các hàng tiến độ mang một cột `version` và mọi lần ghi là một compare-and-set với tối đa 3 lần thử. Mức tranh chấp thấp (một người học, vài thiết bị), nên hiếm khi phải thử lại; không lock nào được giữ qua các await; logic quyết định nằm trong một hàm đã được kiểm thử; và version kiêm luôn version của event. Khi nào không nên dùng: một hàng mà nhiều bên ghi cùng lúc, như một bộ đếm toàn cục số bài nộp, sẽ khiến phần lớn compare-and-set thất bại và phải thử lại; khi đó hãy dùng một phép tăng nguyên tử (phương án 1) hoặc tách dữ liệu thành nhiều hàng hơn. Cùng pattern này xuất hiện ở tầng HTTP dưới dạng ETag và `If-Match` (API Design for Production), và bản thân bất thường này được trình bày trong Data Consistency & Event-Driven Patterns."),
        callout("warning", "Thử lại quyết định, không phải lần ghi",
            "Bản sửa hỏng phổ biến nhất giữ nguyên quyết định đầu tiên và chỉ thử lại lần ghi với version mới. Nó biến \"mất cập nhật\" thành \"giá trị thấp hơn ghi đè lên giá trị cao hơn\": số 40 của điện thoại được so sánh với một số 0 cũ, số 70 của laptop tới nơi ở giữa, và lần thử lại ghi 40 đè lên 70. Mỗi lần thử phải load lại và chạy lại toàn bộ quyết định."),

        challenge("chal_quiz_sdc_221"),

        h2("4. Review code do AI sinh ra để tìm lost update"),
        p("Các trợ lý viết code read-modify-write một cách tự nhiên vì đó là hình dạng của phần lớn ví dụ, và nó trông hoàn chỉnh. Yêu cầu thậm chí đã nhắc tới hai thiết bị; code không xử lý điều đó ở đâu cả, và không ai đòi bài kiểm thử cho thấy điều đó. Hãy review theo danh sách này:"),
        numbered([
            "**Tìm mọi chuỗi load, sửa, save.** Tìm một lần đọc cả bản ghi theo sau bởi một lần ghi cả bản ghi: `load` ... `save`, `findOne` ... `save`, `SELECT` ... `UPDATE ... SET <all columns>`.",
            "**Hỏi điều gì xảy ra nếu một request khác chạy tại mỗi `await` ở giữa.** Nếu lần ghi không kiểm tra rằng input của nó vẫn còn hiện hành, nó có thể ghi đè một thay đổi đồng thời.",
            "**Kiểm tra điều kiện của lần ghi.** Một `WHERE` chỉ có khóa chính, hoặc một `save(doc)` không có version, là một lần ghi đè mù.",
            "**Kiểm tra điều gì xảy ra khi có xung đột.** Quyết định có được chạy lại trên dữ liệu mới không? Số lần thử lại có giới hạn không? Bên gọi nhận được gì khi nó bỏ cuộc?",
            "**Kiểm tra side effect nằm ở đâu.** Event, email và điểm phải xảy ra sau lần ghi đã thành công, một lần; không bao giờ trước lần ghi, và không bao giờ một lần cho mỗi lần thử.",
            "**Đòi bài kiểm thử thứ tự đan xen.** Nếu thay đổi không đi kèm một bài kiểm thử ép hai request chồng lên nhau, hãy viết nó trước khi phê duyệt. Một bộ kiểm thử tuần tự xanh không nói lên điều gì về concurrency.",
        ]),
        p("Giờ hãy sửa code của trợ lý. Code khởi đầu chứa `recordProgress` đã merge, một `ProgressDb` trong bộ nhớ với `load`, `save` và `saveIfVersion`, và một scheduler khởi động mọi request của một bài kiểm thử cùng lúc rồi thực thi các lệnh gọi database của chúng theo một thứ tự đã lên kịch bản. Các ca kiểm thử công khai chạy các request lần lượt từng cái một và đạt trên code của trợ lý, như chính các bài kiểm thử của nó; các ca kiểm thử ẩn cho chúng đan xen nhau, gồm cả một ca trong đó một request thua ba lần liên tiếp."),
        challenge("chal_coding_sdc_222"),

        h2("5. Cách kiểm chứng bản sửa"),
        bullets([
            "**Bài kiểm thử thứ tự đan xen.** Ép lịch chạy ở mục 2 (cả hai load, rồi cả hai ghi) cho các bài học khác nhau và cho cùng một bài học với phần trăm thấp hơn được ghi sau cùng. Cả hai bài học phải còn nguyên; bài thấp hơn phải kết thúc là unchanged và không có event.",
            "**Script psql hai session.** Với câu lệnh compare-and-set, session B nhận `UPDATE 0` thay vì ghi đè.",
            "**Một bất biến trên event:** không có hai event progress.updated nào được dùng chung (userId, courseId, version). Hãy chạy nó trên event log hoặc bảng outbox:",
        ]),
        code("sql", `
SELECT payload ->> 'userId' AS user_id, payload ->> 'courseId' AS course_id, payload ->> 'version' AS version, count(*)
FROM outbox
WHERE topic = 'progress.updated'
GROUP BY 1, 2, 3
HAVING count(*) > 1;            -- must return no rows`, "duplicate versions"),
        bullets([
            "**Metric cho vòng lặp thử lại:** đếm số xung đột compare-and-set và số câu trả lời `CONFLICT` cuối cùng (`progress_cas_conflicts_total`, `progress_conflict_responses_total`). Xung đột nên hiếm và câu trả lời `CONFLICT` còn hiếm hơn; một đợt tăng đột ngột nghĩa là một client mới đang dội liên tục vào một tài liệu, điều đáng tìm ra trước khi nó trở thành một sự cố ngừng dịch vụ.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Tin rằng một transaction sẽ tuần tự hóa read-modify-write.** Cách nhận ra: `BEGIN; SELECT ...; UPDATE ... WHERE id = $1; COMMIT;` ở READ COMMITTED không có `FOR UPDATE` và không có kiểm tra version.",
            "**Thử lại lần ghi mà không quyết định lại.** Cách nhận ra: một vòng lặp load lại chỉ để lấy số version mới, trong khi phép so sánh với phần trăm đã lưu chỉ diễn ra một lần, trước vòng lặp.",
            "**Thử lại không giới hạn.** `while (true)` bao quanh một compare-and-set. Cách nhận ra: không có bộ đếm số lần thử, và không có mã lỗi cho việc bỏ cuộc; dưới tranh chấp, một request có thể quay vòng nhiều giây trong khi vẫn giữ một kết nối HTTP.",
            "**Publish trước khi lần ghi thành công.** Cách nhận ra: `bus.publish` nằm phía trên lần ghi có điều kiện, hoặc bên trong vòng lặp thử lại trước khi kiểm tra kết quả của nó; các event trùng lặp có cùng một version là triệu chứng.",
            "**Chỉ kiểm thử concurrency một cách tuần tự.** Cách nhận ra: không có bài kiểm thử nào trong bộ kiểm thử kiểm soát thứ tự của hai request đang bay (in flight).",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Load một tài liệu, sửa nó trong bộ nhớ rồi ghi nó trở lại sẽ làm mất cập nhật khi hai request chồng lên nhau: lần ghi thứ hai dựa trên một lần đọc đã cũ. Kiểm thử tuần tự không cho thấy điều đó; các version trùng lặp trong event log thì có.",
            "Đóng khoảng hở bằng một câu lệnh nguyên tử, một cột version với compare-and-set (load lại, quyết định lại, tối đa 3 lần thử, rồi CONFLICT), một row lock, hoặc isolation chặt hơn kèm thử lại. CodeDev dùng cột version; chỉ publish event sau lần ghi đã thành công.",
            "Hãy review các đường lưu do AI sinh ra để tìm chuỗi load-sửa-save, lần ghi mù, các lần thử lại bỏ qua quyết định và side effect đặt sai chỗ, và yêu cầu một bài kiểm thử ép thứ tự đan xen xảy ra.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu PostgreSQL, Transaction Isolation - www.postgresql.org/docs/current/transaction-iso.html",
            "Martin Fowler, Patterns of Distributed Systems (Versioned Value) - martinfowler.com/articles/patterns-of-distributed-systems/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Hãy tìm trong một codebase bạn biết một hàm load một bản ghi, sửa nó rồi save nó (ORM `save()` sau `findOne()` là hình dạng thường gặp). Viết một bài kiểm thử chạy hai lệnh gọi với thứ tự đan xen được kiểm soát, ví dụ bằng cách bọc repository để mỗi lệnh gọi chờ một promise mà bạn resolve bằng tay. Nếu nó làm mất một lần cập nhật, hãy sửa bằng phương án ở mục 3 phù hợp với mức tranh chấp, và giữ lại bài kiểm thử."),
    ],
});
