// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Ngân sách token & chi phí theo từng người dùng",
    description:
        "Gia sư AI có một ngân sách token hằng ngày cho mỗi người học, vậy mà nó vẫn để một tài khoản miễn phí tiêu gấp mười lần giới hạn của mình, chặn một người học gói Premium vào giữa trưa và đặt lại lúc 7 giờ sáng với người học ở Việt Nam. Bạn sẽ học cách ước tính một request trước khi nó chạy, ghi nhận con số mà provider nói request đã thực sự dùng, làm cho việc ghi nhận idempotent, đặt lại ngân sách vào nửa đêm theo giờ địa phương của người học, và báo cáo một ngân sách còn lại không bao giờ xuống dưới không.",

    scenario: {
        role: "Lập trình viên backend, gia sư AI của CodeDev",
        problem:
            "Buổi review chi phí hằng tháng cho thấy 2% người học miễn phí chiếm hơn một nửa usage token của gia sư. Một tài khoản miễn phí, u_5512, có giới hạn hằng ngày là 20.000 token, nhưng bản xuất usage của provider cho thấy nó dùng 214.000 token chỉ trong một ngày, trong khi bảng ngân sách của chính CodeDev nói nó đã dùng 19.500. Cùng tuần đó, một người học gói Premium báo rằng mình nhận thông báo \"đã đạt giới hạn hằng ngày\" lúc 12:10 sau vài câu hỏi, và người học ở Việt Nam báo rằng ngân sách của họ quay lại lúc 7:00 sáng, không phải lúc nửa đêm.",
    },

    content: [
        h2("1. Sự cố: một ngân sách đo nhầm thứ"),
        p("Ngân sách được thêm vào trong cùng sprint với gia sư. Trước mỗi request, gateway ước tính chi phí từ câu hỏi của người học rồi trừ nó đi:"),
        code("typescript", `
// gateway/budget.ts - the version that shipped
const DAILY_TOKENS = { free: 20_000, premium: 200_000 };

export async function consume(userId: string, question: string) {
    const estimate = Math.ceil(question.length / 4);                 // "about 4 characters per token"
    const day = new Date().toISOString().slice(0, 10);               // e.g. "2026-10-26"
    const used = await db.sumUsage(userId, day);
    if (used >= DAILY_TOKENS[await db.planOf(userId)]) throw new BudgetExceeded();
    await db.insertUsage({ userId, day, tokens: estimate });
}`, "budget.ts"),
        p("Mỗi dòng đều có một lý do hợp lý đằng sau, và gộp lại thì chúng sai theo ba cách. Ước tính đếm câu hỏi của người học, nhưng request mà model nhận còn chứa system prompt, code của người học, các lượt trước và kết quả tool (bài 2.3 và 3.1), và câu trả lời có token của riêng nó. Ngày là ngày theo UTC. Và `insertUsage` được gọi qua HTTP client có retry của gateway, thứ lặp lại lời gọi sau một timeout."),

        h2("2. Đọc bằng chứng"),
        p("Hãy đặt bảng ngân sách của CodeDev cạnh bản xuất usage của provider cho cùng tài khoản và cùng ngày. Bản xuất là con số mà hóa đơn dựa vào:"),
        code("sql", `
SELECT b.user_id, b.day, b.tokens AS budget_tokens, p.input_tokens + p.output_tokens AS provider_tokens
FROM (SELECT user_id, day, sum(tokens) AS tokens FROM tutor_usage GROUP BY 1, 2) b
JOIN provider_usage_daily p USING (user_id, day)
WHERE b.user_id = 'u_5512' AND b.day = '2026-10-21';

 user_id | day        | budget_tokens | provider_tokens
---------+------------+---------------+-----------------
 u_5512  | 2026-10-21 |         19500 |          214380`, "psql"),
        p("Ngân sách chỉ thấy một phần mười usage thật, vì nó chưa từng nhìn vào usage thật. Response của provider cho bạn biết mỗi request đã dùng bao nhiêu (phần lớn API báo số input token và output token theo từng response; hãy kiểm tra provider của bạn đặt chúng ở đâu), và gateway đã vứt con số đó đi."),
        p("Ticket của người học gói Premium có hình dạng khác. Bảng usage chứa cùng một request hai lần, cách nhau năm giây:"),
        code("text", `
 request_id | user_id | tokens | recorded_at
------------+---------+--------+---------------------
 req_88f1   | u_3307  |  95000 | 2026-10-21 08:00:20
 req_88f1   | u_3307  |  95000 | 2026-10-21 08:00:25

gateway: POST /internal/usage timeout after 5000ms, retrying (1/2) request=req_88f1`, "tutor_usage + gateway log"),
        p("Lần insert đầu tiên thành công nhưng response của nó chậm; client bị timeout và thử lại, và một hàng thứ hai được ghi. Một request lớn bị tính thành 190.000 trong 200.000 token của người học. Chuyện đặt lại lúc 7:00 là đơn giản nhất trong ba chuyện: `toISOString()` cho ngày theo UTC, và nửa đêm UTC là 07:00 ở Việt Nam (UTC+7)."),

        h2("3. Ý tưởng cốt lõi: ước tính trước, ghi nhận sau"),
        p("Một ngân sách token trả lời hai câu hỏi ở hai thời điểm khác nhau, bằng hai con số khác nhau:"),
        numbered([
            "**Trước lời gọi: request này có được chạy không?** Bạn chưa biết usage thật, nên hãy dùng một **ước tính** về mức nhiều nhất nó có thể tốn: số token của toàn bộ prompt bạn sắp gửi, cộng với số output token tối đa bạn cho phép ở tính năng này. Từ chối request khi ngân sách còn lại không đủ cho ước tính, và cho người học biết khi nào ngân sách được đặt lại.",
            "**Sau lời gọi: nó đã tốn bao nhiêu?** **Ghi nhận** usage mà provider báo cho response này, không phải ước tính. Nếu lời gọi thất bại trước khi model tạo ra thứ gì, ghi nhận 0. Ghi nhận một lần cho mỗi request: dùng request id làm idempotency key, để một lần ghi nhận bị thử lại là một no-op.",
        ]),
        p("Khi đó ngân sách còn lại đơn giản là giới hạn hằng ngày của gói trừ đi những gì đã ghi nhận trong ngày hiện tại của người học, hiển thị là 0 khi usage thực tế vượt quá giới hạn. Ghi nhận con số thật có thể đẩy usage vượt giới hạn: điều đó ổn và đã được lường trước, và lần kiểm tra tiếp theo sẽ chặn người học. Thứ không bao giờ được xảy ra là một số âm hiện trên UI, hay phép tính coi \"còn -6.500 token\" là lý do để cho phép điều gì đó."),
        h3("Đếm token trước lời gọi"),
        bullets([
            "Số token phụ thuộc vào tokenizer của model. Code, tiếng Việt và các text không phải tiếng Anh khác thường tốn nhiều token trên mỗi ký tự hơn văn xuôi tiếng Anh, nên quy tắc \"số ký tự chia 4\" ước tính thấp đúng những request mà nền tảng này gửi nhiều nhất.",
            "Hãy ưu tiên endpoint đếm token của provider hoặc tokenizer mà nó công bố cho model, nếu có; nếu không, dùng một tỷ lệ cố ý bi quan và so sánh nó với usage đã ghi nhận hằng tuần.",
            "Mức trần output bạn gửi kèm request (thường gọi là max tokens hoặc max output tokens; tên gọi khác nhau theo provider) là thứ biến ước tính thành một cận trên. Không có mức trần, câu trả lời không có giá trị tối đa nào biết trước, và chi phí của request cũng vậy.",
        ]),
        h3("Nửa đêm của ai?"),
        p("\"Hằng ngày\" nghĩa là ngày của người học. Hãy lưu múi giờ của người học (hoặc, như trong bài tập, một độ lệch UTC cố định) và tính ngày ngân sách từ thời điểm request trong múi giờ đó. Một độ lệch cố định là chính xác với các nước không có giờ mùa hè (daylight saving time), như Việt Nam; với các múi giờ có giờ mùa hè, hãy tính bằng tên múi giờ IANA (`Intl.DateTimeFormat` với `timeZone`) thay vì một độ lệch đã lưu."),
        h3("Khi nào không nên xây ngân sách theo từng người dùng"),
        bullets([
            "**Khi một giới hạn toàn cục là đủ.** Nếu tổng chi phí của gia sư nhỏ so với những gì tính năng mang về, một rate limit theo phút (bài 2.2) cộng một cảnh báo chi tiêu hằng tháng ở phía provider có thể là tất cả những gì bạn cần. Ngân sách thêm một bảng, một phép kiểm tra trên mọi request và một câu hỏi cho bộ phận hỗ trợ (\"sao tôi bị chặn?\").",
            "**Làm biện pháp chống lạm dụng duy nhất.** Một ngân sách giới hạn số tiền một tài khoản có thể tiêu; nó không ngăn ai đó tạo nhiều tài khoản. Hãy dùng nó cùng giới hạn đăng ký tài khoản và dashboard chi phí.",
            "**Khi đơn vị không phải là người dùng.** Một trường học mua suất cho cả lớp có thể muốn một ngân sách cho lớp đó. Hãy quyết định đơn vị với product owner trước khi viết bảng.",
        ]),

        challenge("chal_quiz_nae_331"),

        h2("4. Ví dụ chi tiết: ngân sách trong Postgres"),
        p("Một hàng cho mỗi request làm cho việc ghi nhận idempotent, giữ lại dấu vết để audit và cho phép bạn so sánh với bản xuất của provider theo từng dòng:"),
        code("sql", `
CREATE TABLE tutor_usage (
    user_id     text        NOT NULL,
    request_id  text        NOT NULL,
    local_day   date        NOT NULL,          -- the learner's date when the usage was recorded
    tokens      integer     NOT NULL CHECK (tokens >= 0),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, request_id)          -- one row per request: a retried record is a no-op
);
CREATE INDEX tutor_usage_day ON tutor_usage (user_id, local_day);

-- record: a second call with the same request id inserts nothing
INSERT INTO tutor_usage (user_id, request_id, local_day, tokens)
VALUES ($1, $2, $3, $4)
ON CONFLICT (user_id, request_id) DO NOTHING;

-- remaining: never below zero
SELECT greatest(0, $limit - coalesce(sum(tokens), 0)) AS remaining
FROM tutor_usage WHERE user_id = $1 AND local_day = $2;`, "migration + queries"),
        p("Gateway bọc lời gọi model bằng hai bước đó. Đồng hồ được inject, nên các bài kiểm thử có thể đứng ở một giây trước nửa đêm của người học:"),
        code("typescript", `
export async function withBudget<T>(ctx: { user: User; requestId: string; now: () => Date }, prompt: Prompt,
                                    call: () => Promise<{ value: T; usage: { inputTokens: number; outputTokens: number } }>) {
    const day = localDay(ctx.now(), ctx.user.utcOffsetMinutes);
    const estimate = countTokens(prompt) + prompt.maxOutputTokens;           // the most this request can cost
    const remaining = await budget.remaining(ctx.user, day);
    if (estimate > remaining) throw new BudgetExceeded({ remaining, resetsAt: nextLocalMidnight(ctx.now(), ctx.user) });

    let used = 0;
    try {
        const result = await call();
        used = result.usage.inputTokens + result.usage.outputTokens;          // what the provider reported
        return result.value;
    } finally {
        // runs on success and on failure; the request id makes a retry of this write harmless
        await budget.record(ctx.user, ctx.requestId, localDay(ctx.now(), ctx.user.utcOffsetMinutes), used);
    }
}

function localDay(instant: Date, utcOffsetMinutes: number): string {
    return new Date(instant.getTime() + utcOffsetMinutes * 60_000).toISOString().slice(0, 10);
}`, "gateway/withBudget.ts"),
        bullets([
            "`localDay` dịch thời điểm đi một khoảng bằng độ lệch rồi đọc ngày theo UTC: 18:30 UTC với +420 phút là 01:30 của ngày hôm sau, tức là ngày của người học. `Date.prototype.getTimezoneOffset()` trả về độ lệch của múi giờ **của server** với dấu ngược lại; nó không có chỗ ở đây.",
            "Một request thất bại sau khi model đã tạo ra token vẫn có thể bị provider tính tiền; hãy kiểm tra provider của bạn xử lý thế nào. Ghi nhận 0 cho mọi thất bại sẽ che mất chi phí đó; khi provider báo usage cho một stream thất bại hoặc bị hủy (bài 3.2), hãy ghi nhận nó.",
            "Hai request được kiểm tra cùng một lúc có thể cùng qua và cộng lại thì vượt giới hạn. Phần vượt bị chặn trên bởi số request mà một người học có thể có đang bay (in flight) nhân với ước tính lớn nhất. Nếu điều đó quan trọng, hãy chỉ cho phép một request gia sư mỗi người học tại một thời điểm, hoặc giữ chỗ phần ước tính lúc kiểm tra rồi thay nó bằng usage thực tế khi bạn ghi nhận.",
            "Chi phí tính bằng tiền là số token nhân với giá hiện hành của provider, thứ thường khác nhau giữa input token và output token và thay đổi theo thời gian. Hãy giữ giá trong cấu hình kèm một ngày, không bao giờ trong code, và báo cáo chi phí theo từng người dùng mỗi ngày từ số token đã ghi nhận.",
        ]),

        h2("5. Đến lượt bạn: ngân sách token cho mỗi người học"),
        p("Bài tập phát lại một ngày (hoặc ba ngày) traffic của gia sư trên một ngân sách với đồng hồ giả: các lần kiểm tra bằng ước tính, các lần ghi nhận usage thực tế gồm cả những lần bị thử lại, và các câu hỏi về ngân sách còn lại, cho người học ở gói miễn phí và gói Premium tại nhiều múi giờ. Hãy trả về một kết quả cho mỗi event."),
        challenge("chal_coding_nae_332"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Đối soát với provider mỗi ngày.** Câu truy vấn ở mục 2, chạy cho mọi người dùng: số token CodeDev đã ghi nhận và bản xuất của provider nên khớp nhau trong một biên độ nhỏ. Một khoảng chênh nghĩa là có một đường code gọi model mà không ghi nhận.",
            "**Đồng hồ giả ở các mép.** Các bài kiểm thử đứng ở 23:59:59 và 00:00:00 giờ địa phương cho các độ lệch như +420, -300 và +330, cộng một bài kiểm thử lúc 16:59:59 UTC cho một người học ở Việt Nam. Một ngân sách đặt lại sai thời điểm sẽ thất bại ở một trong số đó.",
            "**Cố ý thử lại lần ghi nhận.** Trong một bài kiểm thử, gọi `record` hai lần với cùng request id và khẳng định chỉ có một hàng và ngân sách còn lại không đổi. Trên staging, thêm một độ trễ vào endpoint usage để client bị timeout, rồi kiểm tra bảng.",
            "**Theo dõi độ chính xác của ước tính.** Ghi log ước tính và usage thực tế cho mỗi request. Nếu usage thực tế thường cao hơn ước tính thì ước tính không phải là cận trên: hãy kiểm tra mức trần output và cách đếm token cho code và text tiếng Việt.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Tính ngân sách theo ước tính, không bao giờ theo usage thực tế.** 19.500 so với 214.380 của sự cố. Cách nhận ra: không đường code nào đọc các số usage từ response của provider.",
            "**Dùng `used < limit` làm phép kiểm tra.** Một người học còn 1 token có thể bắt đầu một request tốn 15.000. Cách nhận ra: trong log có những request đơn lẻ đưa một người học từ gần như không có gì lên vượt xa giới hạn.",
            "**Ngày của server hoặc ngày theo UTC.** `new Date().toISOString().slice(0, 10)` hoặc `getDate()` trên server. Cách nhận ra: ticket hỗ trợ về ngân sách đặt lại vào những giờ địa phương kỳ lạ, và một bài kiểm thử với đồng hồ giả lúc 17:00 UTC.",
            "**Ghi nhận không idempotent.** Một `INSERT` không có unique key trên request id, đứng sau một client có retry. Cách nhận ra: chạy `SELECT request_id, count(*) FROM tutor_usage GROUP BY 1 HAVING count(*) > 1`.",
            "**Số còn lại âm trên UI.** \"Còn -6.500 token\" làm người học bối rối và làm hỏng các phép so sánh. Cách nhận ra: xem response của API cho một tài khoản có usage thực tế đã vượt giới hạn.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Kiểm tra trước lời gọi bằng một ước tính là cận trên (toàn bộ prompt cộng mức trần output), và từ chối khi ngân sách còn lại không đủ cho nó.",
            "Ghi nhận sau lời gọi bằng usage mà provider báo, một lần cho mỗi request id, để các lần thử lại không thể tính một request hai lần; phần còn lại là giới hạn trừ usage đã ghi nhận, không bao giờ dưới không.",
            "Một ngân sách hằng ngày đặt lại vào nửa đêm theo giờ địa phương của người học: tính ngày từ thời điểm request trong múi giờ của người học, và kiểm thử nó bằng đồng hồ giả ở cả hai phía của nửa đêm.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu hiện hành của provider bạn dùng về đếm token, usage báo theo từng response, giới hạn output và giá (kiểm tra chúng trước khi đặt giới hạn; chúng thay đổi)",
            "Tài liệu PostgreSQL: INSERT ... ON CONFLICT DO NOTHING",
            "MDN Web Docs: Date.prototype.toISOString(), Date.prototype.getTimezoneOffset() và Intl.DateTimeFormat timeZone",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Với một tính năng AI bạn biết, hãy lấy một tuần request và tính, theo từng người dùng và từng ngày, số token đã ghi nhận và chi phí theo giá hôm nay từ bảng giá của provider bạn dùng. Chọn giới hạn hằng ngày cho một gói miễn phí và một gói trả phí từ phân phối đó (ví dụ một bách phân vị mà bạn bảo vệ được), và ghi ra người học thấy gì khi chạm giới hạn và khi nào nó được đặt lại."),
    ],
});
