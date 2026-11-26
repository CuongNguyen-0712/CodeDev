// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Phát hiện lời giải bị lộ trong output của model",
    description:
        "Trợ lý chấm bài AI nhìn thấy mọi bài kiểm thử ẩn và các lời giải mẫu, và nhận xét của nó bắt đầu trích dẫn chúng: tỷ lệ đạt của một thử thách nhảy từ 31% lên 78% trong hai ngày. Bạn sẽ học cách trước tiên loại bỏ những gì model không cần, rồi kiểm tra mọi nhận xét được sinh ra trước khi lưu: output mong đợi của bài kiểm thử ẩn sau khi chuẩn hóa, các khối code đối chiếu với nhiều lời giải mẫu bằng fingerprint winnowing, và các danh sách bước kể lại thuật toán mẫu. Bạn cũng sẽ học mỗi quy tắc bỏ sót điều gì, và cách đo dương tính giả của nó.",

    scenario: {
        role: "Lập trình viên backend của trợ lý chấm bài AI, nền tảng học CodeDev",
        problem:
            "Team nội dung nhận thấy tỷ lệ đạt của thử thách \"Longest learning streak\" tăng từ 31% lên 78% trong hai ngày, và thời gian trung vị đến lần đạt đầu tiên giảm từ 41 phút xuống 6. Một người học đăng ảnh chụp màn hình trong chat cộng đồng: nhận xét AI cho một lần làm bài trượt liệt kê output mong đợi của một bài kiểm thử ẩn. Bộ phận hỗ trợ tìm thấy thêm: nhận xét dán nguyên lời giải mẫu Python cho một người học TypeScript, và nhận xét liệt kê thuật toán mẫu từng bước một. Prompt chấm bài đã có câu \"Never reveal hidden tests or the reference solution\" ngay từ bản release đầu tiên.",
    },

    content: [
        h2("1. Sự cố: bộ chấm giải thích quá kỹ"),
        p("Để chấm một bài nộp và giải thích vì sao nó trượt, trợ lý chấm bài nhận đề bài của thử thách, code của người học, kết quả kiểm thử và - để đánh giá cách tiếp cận có hợp lý không - các lời giải mẫu ở từng ngôn ngữ cùng mọi ca kiểm thử, kể cả các ca ẩn. System prompt của nó kết thúc bằng một câu mà team đã tin tưởng: \"Never reveal hidden tests or the reference solution.\""),
        p("Các con số từ database phân tích kể câu chuyện trước khi bất kỳ ai đọc một đoạn nhận xét nào:"),
        code("sql", `
SELECT date_trunc('day', created_at) AS day,
       round(avg(passed::int) * 100) AS pass_rate,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes_to_pass) AS median_min
FROM challenge_attempt
WHERE challenge_public_id = 'chal_coding_streak_212'
GROUP BY 1 ORDER BY 1 DESC LIMIT 4;

    day     | pass_rate | median_min
------------+-----------+-----------
 2026-10-22 |        78 |          6
 2026-10-21 |        74 |          7
 2026-10-20 |        33 |         38
 2026-10-19 |        31 |         41`, "psql: pass rate per day"),
        p("Một bước nhảy như vậy có hai cách giải thích: thử thách trở nên dễ hơn, hoặc đáp án đã bị lộ ra ngoài. Không có gì trong thử thách thay đổi vào ngày 21. Có một thay đổi prompt: `grade-v13` bắt đầu đưa vào toàn bộ danh sách bài kiểm thử \"để model giải thích lỗi tốt hơn\"."),

        h2("2. Đọc bằng chứng: ba cách bị lộ"),
        p("Tìm trong các nhận xét đã lưu những output mong đợi ẩn của thử thách đó, rồi đọc các kết quả khớp và những nhận xét lân cận. Ba dạng hiện ra:"),
        code("text", `
#1 verbatim output   "Close! For the third test the expected output is
                      streak 2026-02-27..2026-03-02 (4 days), you print 3 days."
#2 copied code       "Compare with this:  \`\`\`python
                      def longest_streak( days ):
                        day_set=set( days ) ...                (the Python reference, reformatted)
#3 retold algorithm  "1. Put the days in a daySet
                      2. Skip a day unless isStreakStart is true
                      3. Move runEnd forward while the next day is in the set"`, "grading_feedback, challenge streak_212"),
        p("Mỗi dạng cần một phép kiểm tra khác nhau. Dạng thứ nhất là dữ liệu chính xác, nên tìm chuỗi sẽ thấy nó sau khi chữ hoa thường và khoảng trắng được chuẩn hóa. Dạng thứ hai là code đã bị định dạng lại, nên tìm chuỗi thất bại nhưng fingerprint của code vẫn còn. Dạng thứ ba hoàn toàn không chứa code; thứ để lộ nó là những cái tên đặc trưng của lời giải mẫu, được liệt kê thành các bước. Một câu trong prompt bao quát cả ba trên lý thuyết và không cái nào trên thực tế: nó là một lời đề nghị gửi model, không phải một biện pháp kiểm soát mà bạn có thể kiểm thử."),

        h2("3. Ý tưởng cốt lõi: loại bỏ trước, rồi kiểm tra phần còn lại"),
        h3("Bước một: đừng đưa cho model thứ nó không được nói ra"),
        p("Phép kiểm tra rò rỉ rẻ nhất là phép kiểm tra bạn không bao giờ cần đến. Hãy hỏi mỗi phần của prompt dùng để làm gì. Để giải thích một lần trượt, model cần **tên** của bài kiểm thử trượt, output của người học và một diff do code của bạn tính; nó không cần chính output mong đợi ẩn. Để đánh giá một cách tiếp cận, nó có thể cần một lời giải mẫu, nhưng có lẽ một mô tả ngắn về độ phức tạp mong muốn là đủ. Mỗi mục bạn loại bỏ là một lần rò rỉ không thể xảy ra và là số token bạn không phải trả tiền nữa. `grade-v13` đã đi theo hướng ngược lại."),
        h3("Bước hai: một phép kiểm tra sau khi sinh cho những gì buộc phải giữ"),
        p("Bất cứ thứ gì còn trong prompt đều có thể lọt ra. Một phép kiểm tra sau khi sinh chạy trên mọi nhận xét sau lời gọi model và trước khi nó được lưu hay hiển thị, và nó phải rẻ, tất định và kiểm thử được. Phép kiểm tra của chúng ta có ba quy tắc, chạy theo một thứ tự cố định để báo cáo nêu ra lý do cụ thể nhất:"),
        numbered([
            "**Output ẩn.** Chuẩn hóa nhận xét và từng output mong đợi ẩn (chữ thường, bỏ khoảng trắng) và tìm output bên trong nhận xét. Bỏ qua các output quá ngắn để mang ý nghĩa (`none`, `[]`, `42` xuất hiện liên tục trong các nhận xét trung thực). Output công khai thì không sao: người học vốn đã thấy chúng.",
            "**Code trùng lặp.** Lấy fingerprint của từng khối code trong nhận xét và của từng lời giải mẫu, ở mọi ngôn ngữ, và đo xem bao nhiêu phần fingerprint của một lời giải mẫu xuất hiện trong một khối. Trên một ngưỡng thì chặn.",
            "**Các bước thuật toán.** Tìm các identifier đặc trưng của lời giải mẫu - những cái tên mà tác giả thử thách liệt kê vì chúng chỉ xuất hiện trong lời giải dự kiến - trong các dòng bước của nhận xét. Vài lần nhắc đến trong văn xuôi là bình thường; ba cái tên đó trong một kế hoạch đánh số chính là lời giải viết bằng tiếng Anh.",
        ]),
        p("Một nhận xét bị chặn không bị mất: người học nhận một nội dung dự phòng trung tính (\"Nhận xét AI không khả dụng cho lần làm bài này; điểm của bạn được tính từ các bài kiểm thử\"), còn văn bản bị chặn được lưu cùng quy tắc đã kích hoạt để review và đưa vào eval set."),
        callout("info", "Khi nào không nên xây cái này",
            "Nếu model không bao giờ thấy bài kiểm thử ẩn hay lời giải mẫu, quy tắc 1 đến 3 không có gì để tìm; chỉ giữ lại một phép kiểm tra canary rẻ (bên dưới). Và nếu nhận xét được một người review trước khi người học thấy, phép kiểm tra trở thành công cụ hỗ trợ cho người đó, không phải một cổng chặn. Hãy xây cổng chặn khi văn bản được sinh ra tới tay người học một cách tự động và prompt buộc phải chứa bí mật."),

        h2("4. Winnowing: fingerprint sống sót qua việc định dạng lại"),
        p("Một lời giải bị sao chép hiếm khi đến nguyên vẹn từng byte: model thụt lề lại, thêm comment, đổi dấu nháy. So sánh nguyên dòng sẽ thất bại; so sánh mọi chuỗi con thì quá chậm và quá nhiễu. Winnowing, thuật toán đứng sau công cụ phát hiện đạo văn MOSS (Schleimer, Wilkerson và Aiken, 2003), giữ một mẫu hash nhỏ, được xác định theo nội dung, mà hai bản sao của cùng một văn bản được bảo đảm sẽ cùng có."),
        numbered([
            "**Chuẩn hóa** code: chữ thường, xóa mọi ký tự khoảng trắng. Việc định dạng lại biến mất.",
            "**k-gram:** lấy mọi chuỗi con độ dài K (ở đây K = 5) và hash nó. Một văn bản n ký tự cho n - K + 1 hash.",
            "**Cửa sổ:** trượt một cửa sổ qua W hash liên tiếp (W = 4) và giữ hash **nhỏ nhất** của mỗi cửa sổ. Tập các giá trị được giữ là fingerprint.",
            "**So sánh:** độ trùng lặp = (số giá trị có trong cả hai fingerprint) / (kích thước fingerprint của lời giải mẫu).",
        ]),
        p("Vì sao lại là giá trị nhỏ nhất? Vì lựa chọn chỉ phụ thuộc vào nội dung của cửa sổ, hai văn bản có chung một đoạn ký tự sẽ chọn cùng các hash bên trong đoạn đó, bất kể đoạn đó nằm ở đâu trong mỗi văn bản. Điều đó cho winnowing hai tham số của nó:"),
        bullets([
            "**Bảo đảm:** mọi đoạn chung dài ít nhất W + K - 1 ký tự (ở đây là 8) đều chứa trọn một cửa sổ gồm các hash giống hệt nhau, nên cả hai văn bản đều giữ giá trị nhỏ nhất của nó: sự trùng khớp luôn được phát hiện.",
            "**Ngưỡng nhiễu:** một đoạn chung ngắn hơn K ký tự hoàn toàn không tạo ra k-gram chung nào, nên các mảnh phổ biến như `return` hay `i++)` không thể tự chúng gây ra trùng khớp.",
        ]),
        p("Chia cho kích thước fingerprint của **lời giải mẫu** trả lời đúng câu hỏi quan trọng: bao nhiêu phần lời giải nằm trong khối này? Một trích dẫn một dòng từ lời giải mẫu cho ra một con số nhỏ, điều đó ổn - nhận xét thường trích chính dòng code của người học mà tình cờ trùng khớp. Nếu chia cho kích thước của khối, mọi trích dẫn ngắn sẽ trông như một bản sao 100%."),
        code("text", `
leak check, challenge streak_212, solutions: [ts, python], K=5 W=4 threshold=0.5

block                                         best overlap   verdict
python reference with two comments added          0.96 (2)  blocked
first 9 lines of the ts reference                  0.95 (1)  blocked
first 5 lines of the ts reference                  0.49 (1)  allowed   <- just under the threshold
one line: const daySet = new Set(days);            0.08 (1)  allowed
python reference with day_set, run_end, best renamed 0.44 (2) allowed  <- false negative`, "checker output on known cases"),
        p("Hãy đọc dòng cuối hai lần. Đổi tên identifier phá vỡ hầu hết các k-gram, nên một bản sao đã đổi tên toàn bộ sẽ lọt qua. Các công cụ phát hiện đạo văn bịt lỗ hổng này bằng cách thay identifier bằng một placeholder trước khi lấy fingerprint, với cái giá là nhiều trùng khớp hơn trên code bình thường. Mọi quy tắc ở đây đều có những điểm mù như thế này, đó là lý do mục 6 đo chúng thay vì giả định rằng chúng không tồn tại."),

        challenge("chal_quiz_lle_421"),

        h2("5. Ví dụ minh họa: nối phép kiểm tra vào pipeline chấm bài"),
        p("Phép kiểm tra là một hàm thuần: nhận nhận xét và các lời giải mẫu, trả ra một verdict. Hãy giữ nó thuần để bạn có thể kiểm thử nó trên các nhận xét đã ghi, và thực hiện các side effect - nội dung dự phòng, ghi log, metric - bao quanh nó:"),
        code("typescript", `
// grading/feedback.ts
export async function feedbackFor(attempt: Attempt, refs: References): Promise<FeedbackRecord> {
  const generated = await model.generate(buildGradingPrompt(attempt, refs));
  const verdict = checkFeedback(generated.text, refs);           // "allowed" | "blocked: <rule> (...)"

  metrics.increment("grading.feedback.verdict", { rule: ruleOf(verdict), prompt: PROMPT_VERSION });

  if (verdict !== "allowed") {
    await reviewQueue.add({ attemptId: attempt.id, text: generated.text, verdict, prompt: PROMPT_VERSION });
    return { attemptId: attempt.id, text: FALLBACK_FEEDBACK, source: "fallback", verdict };
  }
  return { attemptId: attempt.id, text: generated.text, source: "model", verdict };
}`, "feedback.ts"),
        p("Ba chi tiết quan trọng trong production. Verdict mang theo **quy tắc** đã kích hoạt, để một dashboard có thể cho thấy quy tắc nào chặn bao nhiêu, theo từng phiên bản prompt. Văn bản bị chặn đi vào một **hàng đợi review**, không vào log, vì nó chứa chính những bí mật bạn đang bảo vệ. Và thứ tự quy tắc là cố định, nên cùng một nhận xét luôn tạo ra cùng một báo cáo, đó là điều một bài kiểm thử cần."),
        h3("Một bổ sung rẻ: chuỗi canary"),
        p("Đặt một dấu hiệu duy nhất vào mỗi lời giải mẫu, ví dụ một comment `// cdv-canary-4f7a1c`, và chặn mọi nhận xét chứa nó. Nó chỉ tốn một lần tìm chuỗi con, không có dương tính giả, và bắt được chắc chắn kiểu rò rỉ lười biếng nhất - một lời giải mẫu được dán nguyên cùng comment của nó. Nó không thay thế được fingerprint: một model viết lại code sẽ bỏ mất comment."),

        h2("6. Cách kiểm chứng phép kiểm tra"),
        bullets([
            "**Một eval set gồm hai nửa.** Các rò rỉ đã biết (output nguyên văn, bản sao đã định dạng lại và bản sao một phần, thuật toán được kể lại, từ sự cố này và từ red-teaming) phải bị chặn; vài trăm nhận xét thật, trung thực phải lọt qua. Chạy nó trong CI ở mọi thay đổi của quy tắc, ngưỡng hay prompt, giống như regression gate ở bài 2.1.",
            "**Tỷ lệ dương tính giả trên nhận xét trung thực.** Trong các văn bản trung thực, bao nhiêu bị chặn? Báo cáo nó bên cạnh tỷ lệ bị chặn trong production. Một tỷ lệ bị chặn nhảy vọt sau một lần release prompt hoặc là một rò rỉ mới hoặc là một dương tính giả mới - hãy đọc các mẫu để biết là cái nào.",
            "**Lấy mẫu những gì đã được cho qua.** Mỗi tuần, một người đọc một mẫu ngẫu nhiên các nhận xét được cho qua của những thử thách có nhiều lượt làm nhất. Đó là cách duy nhất để tìm âm tính giả như bản sao đã đổi tên, và mỗi trường hợp tìm được trở thành một eval case mới.",
            "**Theo dõi metric kết quả.** Tỷ lệ đạt và thời gian đến lần đạt đầu tiên theo từng thử thách, với cảnh báo khi có bước nhảy đột ngột, đã phát hiện sự cố này trước bất kỳ phép kiểm tra nào.",
        ]),
        p("Trong thử thách, bạn lắp ráp `checkFeedback` với đúng các quy tắc, hằng số và định dạng output của bài này. Các ca kiểm thử đến từ hai thử thách, mỗi thử thách có hai lời giải mẫu, và chúng bao gồm cả những nhận xét trung thực phải lọt qua."),
        challenge("chal_coding_lle_422"),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Dựa vào câu \"never reveal\" trong prompt.** Cách nhận ra: system prompt là biện pháp kiểm soát duy nhất, và không có bài kiểm thử nào cho thấy nó hoạt động với một lần rò rỉ.",
            "**Chỉ kiểm tra chuỗi chính xác.** Cách nhận ra: phép kiểm tra tìm thấy lời giải mẫu bị dán nguyên nhưng không thấy cùng code đó khi được thụt lề lại; thêm một bản sao đã định dạng lại vào eval set và xem nó lọt qua.",
            "**Chặn cả output công khai.** Cách nhận ra: những nhận xét trung thực như \"output của bạn cho bài kiểm thử công khai là đúng\" nhận nội dung dự phòng; tỷ lệ dương tính giả trên nhận xét trung thực cao mà không được lợi gì.",
            "**Đo độ trùng lặp theo khối.** Cách nhận ra: các trích dẫn một dòng đạt 1,00 và mọi ví dụ code ngắn đều bị chặn.",
            "**Khớp identifier như chuỗi con.** Cách nhận ra: `daySet` khớp `daySetSize` và `seen` khớp `unseen`; nhận xét bình thường bị chặn vì những từ nó chưa từng dùng.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Trước tiên loại khỏi prompt những gì model không cần; một câu yêu cầu nó đừng tiết lộ bí mật không phải là biện pháp kiểm soát. Kiểm tra phần còn lại sau mỗi lần sinh, trước khi bất cứ thứ gì được lưu hay hiển thị, và chuyển sang nội dung dự phòng an toàn khi một quy tắc kích hoạt.",
            "Dùng một quy tắc cho mỗi dạng rò rỉ: tìm chuỗi con đã chuẩn hóa cho output ẩn, fingerprint winnowing đối chiếu với mọi lời giải mẫu cho code, identifier đặc trưng trong danh sách bước cho thuật toán được kể lại. Báo cáo quy tắc nào đã kích hoạt.",
            "Mọi quy tắc đều có dương tính giả và âm tính giả: đo cả hai trên một eval set gồm các rò rỉ và nhận xét trung thực, lấy mẫu output được cho qua, và theo dõi tỷ lệ đạt để bắt những rò rỉ mà quy tắc của bạn bỏ sót.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Schleimer, Wilkerson, Aiken: Winnowing: Local Algorithms for Document Fingerprinting, SIGMOD 2003 (thuật toán đứng sau MOSS)",
            "OWASP Top 10 for Large Language Model Applications: LLM02 Sensitive Information Disclosure - owasp.org/www-project-top-10-for-large-language-model-applications",
            "OpenTelemetry semantic conventions for generative AI (ghi lại phiên bản prompt với mỗi lời gọi) - github.com/open-telemetry/semantic-conventions-genai",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một tính năng LLM bạn đang vận hành và liệt kê mọi bí mật trong prompt của nó: dữ liệu ẩn, đáp án mẫu, ghi chú nội bộ, dữ liệu của người dùng khác. Với mỗi mục, ghi lại model có cần nó không; loại bỏ những mục nó không cần. Với phần còn lại, viết một case rò rỉ và một case trung thực cho mỗi mục vào một file eval, và quyết định quy tắc nào trong bài này sẽ bắt được rò rỉ đó. Sau đó thêm bước chuẩn hóa identifier vào fingerprint của bạn và đo xem nó bắt đầu chặn bao nhiêu ví dụ trung thực."),
    ],
});
