// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tiến độ không bao giờ đi lùi: cập nhật idempotent",
    description:
        "Một event chậm từ hàng đợi offline của ứng dụng di động đưa một bài học từ 80% về lại 40%, và một request được thử lại cấp thêm một chứng chỉ hoàn thành thứ hai. Bạn sẽ học vì sao event tiến độ đến hai lần và không theo thứ tự, cách một quy tắc không bao giờ giảm khiến thứ tự trở nên không quan trọng, vì sao cần eventId cho các side effect, cách xuất bản \"course completed\" đúng một lần, và database phải bảo đảm điều gì khi hai instance API nhận cùng một event.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (ProgressModule)",
        problem:
            "Ticket #5288 từ người học u_2290: \"Hôm qua tôi xem xong video của 'Debug a broken page' trên tàu và ứng dụng hiện 80%. Sáng nay nó hiện 40% và khóa học của tôi từ 98% xuống 94%. Rồi tôi học xong lại lần nữa và nhận hai email chứng chỉ cho Web Application Fundamentals.\" Ứng dụng di động gửi POST /progress/events trong lúc người học xem hoặc đọc một bài học. Khi offline, nó xếp event vào hàng đợi và gửi khi có kết nối trở lại; khi online, nó thử lại request nào mất hơn 2 giây. ProgressService lưu bất cứ phần trăm nào đến sau cùng và cấp chứng chỉ mỗi khi khóa học đạt 100%.",
    },

    content: [
        h2("1. Sự cố: request cuối cùng thắng, kể cả khi nó là cái cũ nhất"),
        p("Đây là endpoint tiến độ như lúc được release. Nó được viết cho ứng dụng web, vốn gửi từng event một và chỉ khi online, và trên web nó chạy tốt:"),
        code("typescript", `
// src/progress/progress.service.ts - the version that shipped
@Injectable()
export class ProgressService {
    constructor(
        private readonly progress: ProgressRepository,
        private readonly certificates: CertificateService,
    ) {}

    async record(userId: string, dto: ProgressEventDto) {
        // INSERT ... ON CONFLICT (user_id, course_id, lesson_id) DO UPDATE SET percent = EXCLUDED.percent
        await this.progress.upsert(userId, dto.courseId, dto.lessonId, dto.percent);
        const coursePercent = await this.progress.coursePercent(userId, dto.courseId);
        if (coursePercent === 100) await this.certificates.issue(userId, dto.courseId);
        return { coursePercent };
    }
}`, "progress.service.ts"),
        p("Có hai giả định ẩn trong tám dòng: event đến theo đúng thứ tự chúng xảy ra, và mỗi event chỉ đến một lần. Ứng dụng di động phá vỡ cả hai. Hàng đợi offline của nó gửi event cũ muộn, nhiều request có thể đang bay (in flight) cùng lúc, và lần thử lại sau timeout của nó gửi một event mà server có thể đã xử lý rồi."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("API log mọi event kèm id mà ứng dụng sinh ra khi event xảy ra. Lọc chúng theo người học và bài học:"),
        code("text", `
received      instance  eventId  lesson  percent  took    note
14:02:01.204  api-2     ev_7e9   whf-10  40       3.71 s  created 13:58 on the train, sent from the offline queue
14:02:02.033  api-1     ev_7f1   whf-10  80       0.29 s  created 14:01
14:02:04.917  api-2     ev_7e9   ...                      -> its UPDATE commits now: percent = 40
09:15:40.481  api-1     ev_802   whf-10  100      2.40 s  client timeout after 2 s
09:15:42.903  api-2     ev_802   whf-10  100      0.31 s  retry of the same event`, "API log, u_2290"),
        p("Hãy đọc ba dòng đầu cùng nhau. `ev_7e9` là event cũ hơn (40%), nhưng request của nó chậm và commit **sau** `ev_7f1` (80%). Upsert làm đúng như tên gọi: lần ghi cuối thắng, và lần ghi cuối lại là giá trị cũ nhất. Rồi sáng hôm sau, `ev_802` đến hai lần với cùng id: request đầu chậm, ứng dụng bỏ cuộc sau 2 giây và gửi lại. Cả hai request đều thấy khóa học ở mức 100% và cả hai đều cấp chứng chỉ:"),
        code("sql", `
SELECT id, user_id, course_id, issued_at FROM certificates
WHERE user_id = 'u_2290' AND course_id = 'web-http-fundamentals';

    id     | user_id | course_id             | issued_at
-----------+---------+-----------------------+----------------------------
 CRT-88213 | u_2290  | web-http-fundamentals | 2026-10-21 09:15:42.871+00
 CRT-88214 | u_2290  | web-http-fundamentals | 2026-10-21 09:15:43.180+00`, "psql"),
        p("Bạn có thể tái hiện cả hai nửa mà không cần điện thoại: gửi song song hai request cho cùng một bài học, phần trăm thấp hơn gửi sau nhưng có thêm độ trễ nhân tạo trong handler, rồi gửi cùng một body event hai lần. Phần đầu cho thấy sự đi lùi, phần sau cho thấy chứng chỉ trùng lặp."),

        h2("3. Ý tưởng cốt lõi: làm cho thứ tự và các lần lặp lại trở nên không quan trọng"),
        p("Bạn không sửa được điều này ở client. Mạng làm rơi response, ứng dụng thử lại, hàng đợi phân phối lại. Mọi hệ thống gửi event qua mạng đều phân phối chúng **ít nhất một lần**, và **không có thứ tự nào được bảo đảm**. Handler vẫn phải cho ra kết quả đúng. Ba quy tắc giúp bạn làm được điều đó:"),
        numbered([
            "**Tiến độ không bao giờ giảm: lưu giá trị lớn nhất.** Nếu giá trị được lưu là `max(stored, incoming)`, thì 40 sau 80 không thay đổi gì, 80 hai lần không thay đổi gì, và mọi thứ tự của cùng các event đều kết thúc ở cùng một trạng thái. Một quy tắc không quan tâm đến thứ tự hay lần lặp lại thì không thể bị chúng phá vỡ. Đây là một quy tắc domain, không phải một mẹo kỹ thuật: người học đã xem 80% một video là đã xem 80%, bất kể sau đó có gì đến.",
            "**Ghi nhớ mọi eventId bạn đã xử lý.** Quy tắc max khiến trạng thái được lưu trở nên idempotent, nhưng không phải mọi thứ khác: đếm \"số bài học xong hôm nay\", cộng EXP, ghi một hàng audit. Một bản ghi các event đã xử lý cho phép bạn trả lời `duplicate` và bỏ qua toàn bộ event. Nó cũng cho client biết lần thử lại của nó đã được nhận ra.",
            "**Kích hoạt side effect theo một lần chuyển trạng thái, không theo một trạng thái.** \"Khóa học đang ở 100%\" đúng với mọi event sau khi hoàn thành, kể cả lần thử lại và event đến muộn. \"Event này đưa khóa học từ dưới 100% lên 100%\" đúng với đúng một event. Chứng chỉ, email và event `course.completed` gắn với lần chuyển trạng thái.",
        ]),
        callout("info", "Khi nào không nên dùng quy tắc không bao giờ giảm",
            "Quy tắc max phù hợp với các giá trị chỉ tăng: tiến độ, điểm cao nhất, vị trí xa nhất trong một video. Nó sai với các giá trị có thể giảm một cách hợp lệ hoặc do người dùng chỉnh sửa: người học đặt lại một khóa học, một ghi chú được viết lại, một thiết lập bị tắt rồi bật. Đừng để một phần trăm thấp hơn lẻn vào như một lần \"đặt lại\": hãy biến việc đặt lại thành một lệnh tường minh riêng. Với các giá trị được chỉnh sửa, thứ tự có ý nghĩa, và bạn cần một số phiên bản hoặc một timestamp mà server so sánh (từ chối hoặc bỏ qua mọi thứ cũ hơn giá trị đang lưu) thay cho max."),
        h3("Những gì eventId không thay thế được"),
        p("Chỉ khử trùng lặp theo eventId không sửa được sự đi lùi: `ev_7e9` và `ev_7f1` là hai event khác nhau, đều hợp lệ, nên cả hai đều qua phép kiểm tra trùng lặp. Và chỉ riêng quy tắc max không chặn được chứng chỉ thứ hai nếu chứng chỉ được kích hoạt theo trạng thái. Bạn cần cả hai quy tắc, và lần chuyển trạng thái."),
        p("Giữ bản ghi các event đã xử lý ở kích thước có giới hạn: ứng dụng thử lại trong tối đa vài ngày, nên giữ id trong, chẳng hạn, 30 ngày là đủ cho mọi lần thử lại. Id thì rẻ, nhưng một bảng không ai dọn sẽ cứ lớn dần."),

        challenge("chal_quiz_nmm_321"),

        h2("4. Ví dụ hoàn chỉnh: mỗi event một transaction"),
        p("Trong PostgreSQL mỗi quy tắc trở thành một câu lệnh, và transaction giữ cho chúng đúng kể cả khi hai instance API nhận cùng một event cùng lúc:"),
        code("sql", `
CREATE TABLE processed_events (
    event_id    text PRIMARY KEY,
    received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE certificates
    ADD CONSTRAINT certificates_user_course_key UNIQUE (user_id, course_id);

-- 1. remember the event; no row back = already processed (or being processed by another instance)
INSERT INTO processed_events (event_id) VALUES ($1)
ON CONFLICT (event_id) DO NOTHING
RETURNING event_id;

-- 2. never decreases: GREATEST keeps the higher value
INSERT INTO lesson_progress (user_id, course_id, lesson_id, percent) VALUES ($2, $3, $4, $5)
ON CONFLICT (user_id, course_id, lesson_id)
DO UPDATE SET percent = GREATEST(lesson_progress.percent, EXCLUDED.percent), updated_at = now();

-- 3. one certificate per learner and course, enforced by the constraint
INSERT INTO certificates (id, user_id, course_id) VALUES ($6, $2, $3)
ON CONFLICT (user_id, course_id) DO NOTHING
RETURNING id;`, "progress.sql"),
        p("Service quyết định; repository chạy các câu lệnh. Để ý service làm gì với các câu trả lời: một bản trùng dừng mọi thứ, và event hoàn thành chỉ được xuất bản khi lệnh chèn chứng chỉ thực sự trả về một hàng, tức là bởi đúng một request:"),
        code("typescript", `
// src/progress/progress.service.ts
async record(userId: string, event: ProgressEventDto): Promise<RecordResult> {
    const lessonIds = await this.courses.lessonIds(event.courseId);          // CourseModule's exported service
    if (!lessonIds?.includes(event.lessonId)) throw new LessonNotInCourseError(event.courseId, event.lessonId);

    const result = await this.tx.run(async (repo) => {
        if (!(await repo.markProcessed(event.eventId))) return { status: "duplicate" as const };

        await repo.raiseLessonPercent(userId, event.courseId, event.lessonId, event.percent);
        const coursePercent = await repo.coursePercent(userId, event.courseId, lessonIds);
        const certificateId = coursePercent === 100 ? await repo.issueCertificateOnce(userId, event.courseId) : null;
        return { status: "recorded" as const, coursePercent, completed: certificateId !== null };
    });

    if (result.status === "recorded" && result.completed) {
        this.events.emit("course.completed", { userId, courseId: event.courseId });   // after COMMIT
    }
    return result;
}`, "progress.service.ts"),
        bullets([
            "**Phép kiểm tra trùng lặp là một INSERT, không phải SELECT.** `SELECT ... WHERE event_id = $1` rồi mới chèn chính là cuộc đua của bài trước: hai instance đều không thấy hàng nào. Với primary key, `INSERT ... ON CONFLICT DO NOTHING` thứ hai chờ transaction đầu rồi không trả về gì.",
            "**Event được phát sau khi commit.** Phát bên trong transaction sẽ thông báo một lần hoàn thành mà một lần rollback có thể hủy. Nếu không chấp nhận được việc mất event sau một lần crash, hãy ghi nó vào một bảng outbox trong cùng transaction và xuất bản từ đó; đó là một chủ đề riêng.",
            "**Quy tắc của database là lưới an toàn, không phải thiết kế.** Ràng buộc chứng chỉ bảo đảm một hàng kể cả khi service có bug; service vẫn chỉ nên thử một lần. Trong bài tập bên dưới không có database, nên chính service phải phát hiện lần chuyển từ dưới 100% lên 100%.",
        ]),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Bài kiểm thử phát lại: thứ tự nào, lặp lại bao nhiêu, kết quả vẫn như nhau.** Lấy một danh sách event, chạy theo thứ tự, rồi đảo ngược, rồi xáo trộn với vài event bị nhân đôi. Phần trăm cuối cùng phải giống hệt nhau, và đúng một `course.completed` được xuất bản. Đây là bài kiểm thử trực tiếp nhất cho \"thứ tự không quan trọng\".",
            "**Mỗi quy tắc một bài kiểm thử.** 40 sau 80 vẫn là 80; cùng eventId hai lần là `duplicate`; một event muộn trên khóa học đã hoàn thành không xuất bản gì; một event không hợp lệ không để lại dấu vết.",
            "**Tìm sự đi lùi trong dữ liệu.** Nếu `lesson_progress` giữ lịch sử (hoặc một audit trigger làm việc đó), một câu truy vấn tìm các hàng có phần trăm thấp hơn giá trị trước đó của cùng bài học phải không trả về gì sau khi sửa.",
            "**Câu truy vấn chứng chỉ từ mục 2,** nhóm theo `(user_id, course_id) HAVING count(*) > 1`, trả về 0 hàng, và việc thêm ràng buộc unique thành công.",
            "**Hai lần phân phối cùng lúc.** Gửi song song cùng một body event tới hai instance API local (`curl ... & curl ... & wait`): một câu trả lời là recorded, câu kia là duplicate, và `processed_events` giữ một hàng.",
        ]),
        code("typescript", `
it("ends in the same state whatever the order and the repeats", () => {
    const events = [ev("e1", 40), ev("e2", 80), ev("e3", 100)];
    for (const order of [events, [...events].reverse(), [events[2], events[0], events[2], events[1], events[0]]]) {
        const { service, progress, bus } = setup();            // fresh in-memory fakes
        order.forEach((e) => service.record(e));
        expect(progress.get("u_2290", COURSE, "whf-10")).toBe(100);
        expect(bus.published).toHaveLength(1);
    }
});`, "progress.service.spec.ts"),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Lần ghi cuối thắng trên một giá trị chỉ tăng.** `SET percent = EXCLUDED.percent` để một event muộn kéo tiến độ lùi lại. Cách nhận ra: một bài kiểm thử gửi 80 rồi 40, hoặc trong dữ liệu là một bài học có phần trăm bị giảm.",
            "**Side effect theo trạng thái.** `if (coursePercent === 100) issue()` kích hoạt với mọi event sau khi hoàn thành. Cách nhận ra: một bài kiểm thử gửi thêm một event, hoặc một lần thử lại, sau khi khóa học đã hoàn thành rồi đếm số chứng chỉ.",
            "**Kiểm tra rồi mới chèn cho eventId.** Một SELECT trước lệnh chèn, hoặc một `Set` trong bộ nhớ của một instance API, để hai instance xử lý cùng một event. Cách nhận ra: gửi cùng một event tới hai instance cùng lúc.",
            "**Quên ghi event cũ vào danh sách đã xử lý.** Nếu chỉ những event được áp dụng mới được ghi nhớ, một event cũ được thử lại sẽ bị coi là mới. Vô hại với phần trăm, sai với mọi thứ được đếm theo event. Cách nhận ra: một bài kiểm thử thử lại một event không thay đổi gì.",
            "**Làm tròn lên phần trăm của khóa học.** `Math.round` biến 99,7% thành 100% và hoàn thành một khóa học khi còn một bài học chưa xong. Cách nhận ra: ba bài học ở mức 100, 100 và 99.",
        ]),

        h2("7. Viết các quy tắc tiến độ"),
        p("Bài tập cho bạn kiểu event, các kho dữ liệu dưới dạng đối tượng giả trong bộ nhớ (một repository tiến độ bài học, một kho event đã xử lý và một event bus) và một runner kiểm thử phát lại các event có bản trùng, event muộn và giá trị không hợp lệ. Viết `record` sao cho tiến độ không bao giờ đi lùi, một eventId đã biết không thay đổi gì và `course.completed` được xuất bản đúng một lần:"),
        code("typescript", `
record(event: ProgressEvent): RecordResult {
    // 1. invalid? (ids, lesson in the course, integer percent 0..100) -> nothing changes
    // 2. eventId already processed? -> duplicate
    // 3. not higher than what is stored? -> stale (remember the eventId anyway)
    // 4. store it; publish course.completed only if this event finished the course
}`),
        challenge("chal_coding_nmm_322"),

        h2("8. Tóm tắt"),
        bullets([
            "Event từ client đến ít nhất một lần và theo thứ tự bất kỳ; hãy làm cho quy tắc không bị ảnh hưởng bởi cả hai. Với tiến độ, điều đó nghĩa là \"không bao giờ giảm\": lưu giá trị lớn nhất, để một event muộn hay lặp lại không thay đổi gì.",
            "Ghi nhớ các eventId đã xử lý cho mọi thứ mà quy tắc max không bao được, và kích hoạt side effect như chứng chỉ và `course.completed` theo lần chuyển lên 100%, không bao giờ theo trạng thái đang ở 100%.",
            "Để database cưỡng chế những gì concurrency có thể phá vỡ: một primary key trên event id được chèn trong cùng transaction, `GREATEST` trong upsert và một ràng buộc unique trên chứng chỉ; xuất bản sau khi commit.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu PostgreSQL: INSERT, mệnh đề ON CONFLICT (sql-insert.html) và GREATEST/LEAST (Conditional Expressions)",
            "Tài liệu NestJS: Events (docs.nestjs.com/techniques/events)",
            "RFC 9110, HTTP Semantics: mục 9.2.2 (Idempotent Methods)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm một lệnh \"đặt lại tiến độ khóa học\" vào ProgressService: một hành động tường minh, không phải một phần trăm thấp hơn, đưa mọi bài học của khóa học về 0 cho một người học. Quyết định điều gì xảy ra với một event được tạo trước lần đặt lại nhưng đến sau nó (gợi ý: so sánh thời điểm tạo event với thời điểm đặt lại), điều gì xảy ra với chứng chỉ, và viết bài kiểm thử phát lại chứng minh điều đó."),
    ],
});
