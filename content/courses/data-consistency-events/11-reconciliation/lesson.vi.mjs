// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, flow, challenge }) => ({
    title: "Đối soát: tìm và sửa sai lệch",
    description:
        "Một người học đã hoàn thành mọi bài học mà không nhận được chứng chỉ; một người khác đã được hoàn tiền mà vẫn giữ cả chứng chỉ lẫn XP trên bảng xếp hạng. Outbox và inbox vẫn hoạt động - sai lệch đến từ một dead-letter queue bị purge và một lỗi của projector. Bạn sẽ học vì sao mọi read model hướng sự kiện rồi cũng sẽ sai lệch, cách một job đối soát so sánh nó với nguồn dữ liệu gốc, vì sao nó phải bỏ qua các thay đổi vẫn đang trên đường đi, vì sao nó tạo ra command thay vì ghi trực tiếp, và cách một mức trần, một thứ tự ưu tiên và một lần dry run giữ cho bộ sửa lỗi không trở thành sự cố tiếp theo.",

    scenario: {
        role: "Lập trình viên backend trong team tiến độ học tập, nền tảng học CodeDev",
        problem:
            "Hai ticket vào thứ Năm. Ticket #9031: \"Tôi đã học xong cả 12 bài của Các pattern Redis hôm thứ Hai, trang khóa học ghi 100%, nhưng không có chứng chỉ.\" Ticket #9040, từ team tài chính: một người học được hoàn tiền hôm thứ Ba vẫn có chứng chỉ Các pattern Redis và vẫn đứng hạng 14 trên bảng xếp hạng tuần với XP từ khóa học đó. Cả hai read model đều được cấp event từ outbox qua các consumer idempotent, và hôm nay cả hai pipeline đều không báo lỗi. Thứ Sáu tuần trước, ai đó đã purge dead-letter queue của consumer chứng chỉ sau một lần deploy hỏng; hôm thứ Ba, projector bảng xếp hạng triển khai một thay đổi bỏ qua các event EnrollmentCancelled.",
    },

    content: [
        h2("1. Sự cố: hai pipeline hoạt động, hai read model sai"),
        p("Chương 1 tới 3 đã làm pipeline trở nên đáng tin cậy: event được ghi trong cùng transaction với thay đổi (bài 1.3), được publish ít nhất một lần (bài 2.1), được áp dụng một lần cho mỗi consumer (bài 2.2), theo thứ tự theo key (bài 3.1). Vậy mà cả hai ticket đều là thật. Phân phối đáng tin cậy bảo vệ bạn khỏi message bị mất và bị nhân đôi; nó không bảo vệ bạn khỏi mọi thứ khác làm thay đổi một read model:"),
        bullets([
            "**Message bị xóa có chủ ý.** DLQ của consumer chứng chỉ chứa 41 event `CourseCompleted` sau một lần deploy hỏng. Ai đó đã purge nó thay vì redrive (bài về dead-letter queue của khóa Background job & messaging giải thích vì sao điều đó làm vậy sẽ mất các công việc đang chờ xử lý). 41 người học đó không bao giờ nhận được chứng chỉ.",
            "**Một lỗi của projector.** Bản release mới của projector bảng xếp hạng bỏ qua `EnrollmentCancelled`. Mọi lần hoàn tiền kể từ thứ Ba đều để XP nguyên chỗ.",
            "**Sửa bằng tay.** Một kỹ sư hỗ trợ chạy tay một lệnh `UPDATE enrollments` để sửa một vấn đề thanh toán. Không có event nào được ghi cho nó.",
            "**Event chưa bao giờ khớp với dữ liệu.** Một migration đã backfill `progress.xp` cho các bài học cũ trực tiếp bằng SQL.",
        ]),
        p("Một read model dựng từ event là một cache có trí nhớ dài. Không có cách so sánh nó với nguồn dữ liệu gốc, mỗi vấn đề trên sẽ tồn tại mãi cho tới khi một người học nhận ra."),

        h2("2. Đọc bằng chứng"),
        p("Nguồn dữ liệu gốc là PostgreSQL: `enrollments` và `progress`. Các read model là `leaderboard` (tổng XP mỗi người học) và `certificates`. Hãy bắt đầu bằng việc đếm những gì không khớp. Với chứng chỉ, một full outer join cho thấy cả hai chiều cùng lúc:"),
        code("sql", `
WITH expected AS (
    SELECT e.user_id, e.course_id
    FROM enrollments e
    JOIN progress p ON p.user_id = e.user_id AND p.course_id = e.course_id
    WHERE e.status = 'active'
      AND p.total_lessons > 0 AND p.completed_lessons >= p.total_lessons
)
SELECT CASE WHEN c.user_id IS NULL THEN 'missing' ELSE 'extra' END AS kind, count(*)
FROM expected x
FULL OUTER JOIN certificates c ON c.user_id = x.user_id AND c.course_id = x.course_id
WHERE x.user_id IS NULL OR c.user_id IS NULL
GROUP BY 1;

  kind   | count
---------+-------
 missing |    43
 extra   |     9`, "psql, Thursday 10:20"),
        p("43 chứng chỉ bị thiếu: 41 message bị purge và 2 người học vừa hoàn thành một bài trong phút vừa qua, có event vẫn đang trên đường đi. 9 chứng chỉ thừa: những người học được hoàn tiền từ thứ Ba. Bảng xếp hạng có cùng dạng vấn đề với một loại thứ ba, giá trị sai:"),
        code("sql", `
WITH expected AS (
    SELECT e.user_id, sum(coalesce(p.xp, 0)) AS xp
    FROM enrollments e
    LEFT JOIN progress p ON p.user_id = e.user_id AND p.course_id = e.course_id
    WHERE e.status = 'active'
    GROUP BY e.user_id
)
SELECT x.user_id, x.xp AS expected_xp, l.xp AS read_model_xp
FROM expected x
FULL OUTER JOIN leaderboard l ON l.user_id = x.user_id
WHERE x.xp IS DISTINCT FROM l.xp
ORDER BY abs(coalesce(x.xp, 0) - coalesce(l.xp, 0)) DESC
LIMIT 5;

 user_id | expected_xp | read_model_xp
---------+-------------+---------------
 u_2207  |         140 |           300     -- refunded on Tuesday: wrong value
 u_0419  |             |           150     -- no active enrollment left: extra
 u_3311  |         225 |           185     -- finished a lesson 20 s ago: in flight
 u_5150  |          60 |                   -- missing`, "psql"),
        p("Để ý `u_3311`. Ở đó không có gì sai: người học vừa hoàn thành một bài 20 giây trước và event `ProgressRecorded` vẫn còn nằm trong outbox. Mọi phép so sánh giữa một nguồn và một read model bất đồng bộ đều thấy loại chênh lệch này, và một bộ sửa lỗi coi nó là sai lệch sẽ đánh nhau với pipeline."),

        h2("3. Ý tưởng cốt lõi: so sánh, lập kế hoạch, rồi sửa từng chút"),
        p("**Đối soát** là một job định kỳ so sánh một read model (hoặc bất kỳ bản sao nào) với nguồn dữ liệu gốc của nó và tạo ra các command làm cho bản sao khớp. Nó là lưới an toàn bên dưới nhất quán cuối cùng (bài 3.3): pipeline làm cho bản sao đúng nhanh chóng trong trường hợp bình thường, còn đối soát làm cho nó cuối cùng cũng đúng trong mọi trường hợp, kể cả những trường hợp không ai lường trước."),
        callout("info", "Khi nào bạn không cần nó",
            "Nếu \"read model\" có thể được tính từ nguồn lúc nó được đọc - một SQL view, hoặc một truy vấn trên replica - thì không có gì để sai lệch. Nếu nó đủ nhỏ để dựng lại hoàn toàn trong vài giây (dựng một bảng mới, rồi hoán đổi nó trong một transaction), một lần dựng lại hằng đêm đơn giản hơn một bộ đối soát. Đối soát xứng đáng có mặt khi read model lớn, nằm ở một store khác, hoặc có side effect (một chứng chỉ còn là một email và một file PDF) mà một lần dựng lại sẽ lặp lại."),
        h3("Quyết định bên nào thắng"),
        p("Đối soát chỉ hoạt động khi một bên được xác định rõ là nguồn dữ liệu gốc. Ở đây đó là các bảng `enrollments` và `progress`: nếu bảng xếp hạng không khớp, bảng xếp hạng sai. Nếu bạn không nói được bên nào thắng - hai service cùng nhận lần ghi cho cùng một trường - thì bạn không có sai lệch, bạn có một vấn đề thiết kế, và không job nào sửa được nó."),
        h3("Ba loại chênh lệch"),
        bullets([
            "**Thiếu**: nguồn nói hàng phải tồn tại còn read model không có (một chứng chỉ chưa bao giờ được cấp, một người học vắng mặt trên bảng xếp hạng).",
            "**Thừa**: read model có một hàng mà nguồn không biện minh được (một chứng chỉ cho một lượt đăng ký học đã bị hủy).",
            "**Giá trị sai**: cả hai đều có hàng, nhưng giá trị khác nhau (XP vẫn tính một khóa học đã được hoàn tiền).",
        ]),
        h3("Bỏ qua những gì vẫn đang trên đường đi"),
        p("Một chênh lệch trên một key có nguồn vừa thay đổi vài giây trước nhiều khả năng là một event chưa được áp dụng. Sửa nó ngay bây giờ là một cuộc đua: nếu projector áp dụng các phần tăng (`xp = xp + 40`) và bộ đối soát ghi giá trị tuyệt đối mà nó đã tính, người học có thể bị tính phần chênh lệch hai lần. Quy tắc thông dụng là một **khoảng ân hạn**: bỏ qua mọi key có nguồn thay đổi chưa tới N giây trước, báo cáo nó là đã hoãn, và xem lại ở lần chạy tiếp theo. N phải dài hơn độ trễ end-to-end bình thường của pipeline (bài 5.2 chỉ cách đo nó) - và dài hơn độ trễ replica nếu bộ đối soát đọc từ một replica, vì một replica cũ trông giống hệt sai lệch."),
        callout("tip", "Một cách thay thế chính xác hơn",
            "Nếu read model lưu, theo từng key, version hoặc offset của event cuối cùng nó đã áp dụng, và nguồn lưu version của thay đổi cuối cùng, bộ đối soát có thể chỉ so sánh các key có version khớp và bỏ qua các key khác. Cách đó loại bỏ phần phỏng đoán trong khoảng ân hạn, đổi lại phải có một cột version ở cả hai bên."),
        h3("Lập kế hoạch, rồi áp dụng từng chút"),
        p("Một bộ đối soát là code ghi hàng loạt vào dữ liệu production, thường vào ban đêm, thường không có người theo dõi. Nó cũng là code có lỗi. Một truy vấn trên một replica rỗng, một phép join sai, một lỗi múi giờ - và \"nguồn\" nói rằng không ai xứng đáng có chứng chỉ. Vì vậy trước hết nó tạo ra **command**, và áp dụng chúng có phanh:"),
        bullets([
            "**Một lần dry run.** Cùng phép so sánh và cùng các command, được ghi vào một báo cáo thay vì được áp dụng. Hãy chạy nó đầu tiên sau mỗi thay đổi của bộ đối soát.",
            "**Một mức trần cho mỗi lần chạy.** Nhiều nhất N lần sửa mỗi lần chạy; phần còn lại chờ lần chạy sau. Khi đó một lỗi chỉ làm hỏng N hàng, không phải tất cả, và một bước nhảy đột ngột ở phần \"vượt mức trần\" tự nó đã là một cảnh báo.",
            "**Một thứ tự ưu tiên cố định.** Khi mức trần cắt danh sách, hãy quyết định trước cái gì đi trước: những chênh lệch người học thấy và chịu thiệt (một chứng chỉ bị thiếu), rồi những chênh lệch sai theo hướng có lợi cho người học (một chứng chỉ thừa), rồi bảng xếp hạng, sai số lớn nhất trước. Thứ tự tất định cũng giúp hai lần chạy so sánh được với nhau.",
            "**Command idempotent, tuyệt đối.** \"Đặt XP của u_2207 thành 140\", không phải \"trừ 160\". Chạy kế hoạch hai lần cho ra cùng một kết quả.",
            "**Đi qua đường thông thường khi có side effect.** Cấp một chứng chỉ bị thiếu qua command của service chứng chỉ, để file PDF và email diễn ra như thường lệ, thay vì insert một hàng.",
        ]),

        flow("compare", {
            "alt": "Hai hàng ô: các hàng nguồn từ enrollments và read model leaderboard. Phép so sánh tìm thấy một giá trị sai (u_2207), một hàng thiếu (u_5150) và một hàng thừa (u_0419), và bỏ qua u_3311 vì event của nó vẫn đang trên đường đi. Các bản sửa đặt u_2207 về 140, thêm u_5150 và xóa u_0419.",
            "caption": "Reconciliation so sánh read model với nguồn, bỏ qua những gì đang trên đường đi và sửa phần còn lại bằng các lệnh tuyệt đối.",
            "text": {
                "title": "Reconcile bảng xếp hạng",
                "steps.0.caption": "Nguồn dữ liệu gốc là PostgreSQL. Read model leaderboard phải có một hàng cho mỗi người học, ở cùng vị trí.",
                "steps.1.caption": "Giá trị sai: u_2207 đã được hoàn tiền hôm thứ Ba, nhưng bảng xếp hạng vẫn hiện 300 XP thay vì 140.",
                "steps.1.mark": "XP 300, đúng là 140",
                "steps.2.caption": "u_3311 vừa hoàn thành một bài học 20 giây trước. Event vẫn đang trên đường đi, nên khoảng ân hạn bỏ qua nó.",
                "steps.2.mark": "trên đường đi: bỏ qua",
                "steps.3.caption": "Thiếu: u_5150 có trong nguồn mà không có trong bảng xếp hạng. Thừa: u_0419 không còn đăng ký đang hoạt động nào.",
                "steps.3.beats.0.mark": "thiếu",
                "steps.3.beats.1.mark": "thừa",
                "steps.4.caption": "Kế hoạch áp dụng các bản sửa tuyệt đối: thêm u_5150, xóa u_0419, đặt u_2207 về 140. Chạy hai lần cho cùng kết quả.",
                "steps.4.beats.2.mark": "đặt về 140"
            }
        }),
        h2("4. Ví dụ minh họa: job đối soát"),
        p("Job đọc cả hai bên theo các khoảng key (keyset pagination trên `user_id`, để nó không bao giờ nạp mọi người học cùng lúc), tính trạng thái mong đợi, và biến các chênh lệch thành command. Phép so sánh cho một batch, bằng TypeScript:"),
        code("typescript", `
type Fix =
    | { op: "certificate.issue" | "certificate.revoke"; userId: string; courseId: string }
    | { op: "leaderboard.upsert"; userId: string; xp: number; was: number | null }
    | { op: "leaderboard.delete"; userId: string; was: number };

function diffLeaderboard(expected: Map<string, number>, actual: Map<string, number>): Fix[] {
    const fixes: Fix[] = [];
    for (const [userId, xp] of expected) {
        const was = actual.get(userId);
        if (was !== xp) fixes.push({ op: "leaderboard.upsert", userId, xp, was: was ?? null });   // missing or wrong
    }
    for (const [userId, was] of actual) {
        if (!expected.has(userId)) fixes.push({ op: "leaderboard.delete", userId, was });     // extra
    }
    return fixes;
}

function inFlight(lastChange: number | undefined, now: number, graceSeconds: number): boolean {
    return lastChange !== undefined && now - lastChange < graceSeconds;
}`, "reconcile/leaderboard.ts"),
        p("Mỗi lần chạy ghi một hàng cho mỗi phát hiện vào một bảng audit, dù có được áp dụng hay không. Bảng đó là báo cáo dry run, là lịch sử những gì job đã thay đổi, và là đầu vào của các metric sai lệch:"),
        code("sql", `
CREATE TABLE reconcile_findings (
    run_id      bigint      NOT NULL,
    model       text        NOT NULL,      -- 'leaderboard' | 'certificates'
    key         text        NOT NULL,      -- 'u_2207' or 'u_2207:redis-patterns'
    kind        text        NOT NULL,      -- missing | extra | wrong_value
    command     jsonb       NOT NULL,
    outcome     text        NOT NULL,      -- applied | planned (dry run) | over_cap | deferred
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- what did last night's run find, by kind and outcome?
SELECT model, kind, outcome, count(*)
FROM reconcile_findings
WHERE run_id = (SELECT max(run_id) FROM reconcile_findings)
GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;`, "migration + report query"),
        p("Áp dụng là phần dễ: mỗi command là một upsert hoặc một lệnh delete có key là người học (và khóa học), được thực thi trong transaction ngắn riêng của nó, nên một lần crash giữa lần chạy để lại một số lần sửa đã được áp dụng và lần chạy tiếp theo chỉ đơn giản là tìm thấy ít chênh lệch hơn."),

        challenge("chal_quiz_dce_421"),

        h2("5. Tự xây: một bộ đối soát có khoảng ân hạn, mức trần và dry run"),
        p("Trong bài tập, nguồn và các read model nằm trong bộ nhớ và clock là một số giây. Bạn viết `reconcile(source, model, opts)`: tính bảng xếp hạng và chứng chỉ mong đợi từ các lượt đăng ký học đang hoạt động, tìm các giá trị thiếu, thừa và sai, hoãn các key vẫn đang trên đường đi, sắp xếp phần còn lại theo thứ tự ưu tiên cố định, giữ `maxFixes` cái đầu tiên, và áp dụng chúng trừ khi đó là một lần dry run:"),
        code("typescript", `
function reconcile(source: Source, model: ReadModel, opts: Options): Report {
    // 1. expected XP per learner and expected certificates, from active enrollments only
    // 2. differences in both directions, for both read models
    // 3. in flight? (any source row of that key changed less than graceSeconds ago)
    // 4. sort by priority, cut at maxFixes, apply unless opts.dryRun
    return { fixes: [], skippedByCap: [], deferred: [] };
}`, "main.ts"),
        p("Các bài kiểm thử ẩn kiểm tra một thay đổi cũ đúng `graceSeconds`, các lượt đăng ký học đã bị hủy, các giá trị bằng nhau trong thứ tự ưu tiên, mức trần bằng 0, các tùy chọn không hợp lệ và vài trăm người học cùng lúc."),
        challenge("chal_coding_dce_422"),

        h2("6. Cách kiểm chứng một bộ đối soát"),
        bullets([
            "**Cố ý gieo sai lệch.** Trong một database kiểm thử, xóa 10 chứng chỉ, thêm 3 chứng chỉ cho các lượt đăng ký học đã bị hủy, đổi 5 giá trị XP và chạm vào 2 hàng \"vừa xong\". Lần dry run phải báo cáo chính xác 18 chênh lệch đó, 2 trong số đó bị hoãn.",
            "**Chạy nó hai lần.** Sau một lần chạy áp dụng không có mức trần, lần chạy thứ hai không được tìm thấy gì mới ngoại trừ các key thay đổi ở giữa hai lần. Nếu nó lại tìm thấy cùng các chênh lệch, các command sửa không được áp dụng (hoặc projector đang hoàn tác chúng).",
            "**Theo dõi sai lệch tìm được mỗi lần chạy, không phải sai lệch còn lại sau đó.** \"0 còn mở sau lần chạy\" là điều một bộ đối soát hoạt động tốt luôn báo cáo. Con số tìm được mỗi lần chạy là sức khỏe của pipeline: nó nên gần bằng 0, và một tỷ lệ khác 0 đều đặn với một pattern (một khóa học, một client, một loại event) chỉ ra một lỗi ở phía trước.",
            "**Cảnh báo theo các phanh.** Command vượt mức trần, số bị hoãn cứ tăng mãi (pipeline bị kẹt), hoặc một lần chạy tìm thấy hơn, chẳng hạn, 1% tổng số hàng khác nhau (có thể chính bộ đối soát sai) - mỗi trường hợp gọi người trực thay vì áp dụng thêm.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Không có khoảng ân hạn.** Bộ đối soát \"sửa\" mọi người học vừa hoàn thành một bài trong vài giây qua và chạy đua với projector. Cách nhận ra: cùng các key xuất hiện là đã được bộ đối soát sửa rồi lại bị projector thay đổi một lúc sau; với projector tăng dần, giá trị cuối cùng bị quá cao.",
            "**Ghi trực tiếp, hàng loạt, không có mức trần hay dry run.** Một phép join sai thu hồi mọi chứng chỉ. Cách nhận ra: job có một lệnh `UPDATE ... FROM` duy nhất hoặc một vòng lặp áp dụng mọi thứ nó tìm thấy, và không có bảng báo cáo.",
            "**So sánh với một replica bị trễ.** Mọi thay đổi gần đây đều trông như sai lệch. Cách nhận ra: các phát hiện dồn vào những key thay đổi trong vài giây trước lần chạy, và tăng lên khi độ trễ replica tăng.",
            "**Command sửa tương đối.** \"Trừ 160 XP\" được áp dụng hai lần, hoặc được áp dụng sau khi projector đã sửa nó. Cách nhận ra: chạy kế hoạch hai lần trong một bài kiểm thử.",
            "**Coi đối soát là bản sửa.** Bộ đối soát âm thầm sửa 200 hàng mỗi giờ trong nhiều tháng trong khi lỗi của projector vẫn còn đó. Cách nhận ra: sai lệch tìm được mỗi lần chạy không bao giờ về 0; hãy nhóm các phát hiện theo loại event hoặc client và sửa nguyên nhân.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Read model hướng sự kiện sai lệch vì những lý do mà phân phối đáng tin cậy không ngăn được: message bị purge, lỗi projector, SQL chạy tay, backfill. Một job đối soát so sánh chúng với một nguồn dữ liệu gốc được xác định rõ và tìm ra hàng thiếu, hàng thừa và giá trị sai.",
            "Bỏ qua các key có nguồn thay đổi trong một khoảng ân hạn dài hơn độ trễ của pipeline, nếu không chúng sẽ chạy đua với projector. Tạo ra command idempotent, tuyệt đối; áp dụng chúng với một lần dry run, một mức trần cho mỗi lần chạy và một thứ tự ưu tiên cố định.",
            "Đo sai lệch tìm được mỗi lần chạy và cảnh báo theo nó: bộ đối soát sửa triệu chứng và chỉ ra lỗi; nó không phải là bản sửa.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu PostgreSQL: FULL OUTER JOIN và IS DISTINCT FROM (Queries, Table Expressions; Comparison Functions and Operators) - https://www.postgresql.org/docs/current/",
            "Chris Richardson, Pattern: CQRS - https://microservices.io/patterns/data/cqrs.html (read model được giữ cập nhật bằng event, và vì sao chúng nhất quán cuối cùng).",
            "Bài 3.3 (nhất quán cuối cùng) và bài 5.2 (giám sát độ trễ, trùng lặp và sai lệch) của khóa học này.",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết báo cáo reconcile_findings cho một tuần chạy giả định và quyết định ngưỡng cảnh báo của bạn: bao nhiêu phát hiện mỗi lần chạy là bình thường, bao nhiêu key bị hoãn nghĩa là pipeline bị kẹt, và ở tỷ lệ hàng nào thì bộ đối soát phải dừng lại và gọi người trực. Sau đó liệt kê những lần sửa nào trên CodeDev phải đi qua một command của service thay vì ghi trực tiếp, và vì sao."),
    ],
});
