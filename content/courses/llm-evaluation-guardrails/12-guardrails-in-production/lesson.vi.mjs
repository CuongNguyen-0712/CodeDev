// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Rào chắn trong production: ngân sách, fallback & review bởi con người",
    description:
        "Một prompt chấm bài được viết lại câu chữ đã làm hỏng định dạng output vào một tối thứ Sáu: vòng lặp thử lại làm số lời gọi model tăng gấp bốn, người học chờ hàng phút để có điểm, và các kết quả sát ngưỡng đạt được công bố mà không ai xem qua. Hãy ghép cả khóa học lại thành các lớp, mỗi lớp giả định lớp trước có thể thất bại: kiểm tra input, validate output, ngân sách và rate limit chống tiêu thụ không giới hạn, fallback, vùng review của con người cho điểm số, nhãn cho người học biết AI đã làm gì, quy trình ứng phó sự cố cho một lần release prompt hỏng, và việc đo dương tính giả của mọi rào chắn.",

    scenario: {
        role: "Tech lead của trợ lý chấm bài AI, nền tảng học CodeDev",
        problem:
            "18:05 thứ Sáu, team release grade-v14, một rubric chấm bài được viết lại câu chữ và đạt điểm tốt hơn trên eval set. Đến 19:30, hóa đơn model của tính năng chấm bài đã gấp bốn lần một ngày bình thường, hàng đợi chấm bài chậm 40 phút, và hộp thư hỗ trợ có những người học hỏi vì sao huy hiệu 'Đạt' xuất hiện trên code trượt hai bài kiểm thử. Không ai nói được bao nhiêu kết quả bị ảnh hưởng, và prompt nằm trong code, nên rollback đồng nghĩa với một lần deploy.",
    },

    content: [
        h2("1. Sự cố: mọi rào chắn đều hoạt động, nhưng riêng lẻ"),
        p("Mỗi phần của trợ lý chấm bài đều có một rào chắn. Bước validate output từ bài 3.3 từ chối JSON sai định dạng. Bộ render từ bài 4.1 an toàn. Phép kiểm tra rò rỉ từ bài 4.2 có chạy. Vậy mà một thay đổi prompt đã tạo ra một đợt tăng vọt chi phí, một hàng đợi chậm và các kết quả sai được công bố trong 85 phút. Các dashboard lúc 19:30:"),
        code("text", `
grading, prompt_version = grade-v14, 18:05-19:30
  submissions graded        4,180
  model calls              17,904    (4.3 per submission, normally 1.02)
  schema validation fails      38%   (normally 1.2%)
  p95 time to score          4m 10s  (normally 9s)
  spend                     4.1x a normal day, still rising
  published 'passed'           612   (AI score >= 70, tests passed: 2 of 5 on 97 of them)`, "Grafana, grading overview"),
        p("Các phần đã làm đúng việc chúng được xây để làm; thứ còn thiếu là hệ thống bao quanh chúng. Bước validate từ chối output sai, và câu trả lời của worker là gọi model lại, thêm tối đa năm lần nữa. Không có gì giới hạn tổng chi tiêu. Không có gì giữ lại một điểm số mâu thuẫn với kết quả kiểm thử. Người học không biết được phần nào trong kết quả của họ đến từ model. Và cách duy nhất để quay lại là một lần deploy."),

        h2("2. Đọc bằng chứng"),
        p("Trace mang theo phiên bản prompt (bài 2.2) biến \"có gì đó không ổn\" thành những con số bạn truy vấn được. Hai câu truy vấn định khung toàn bộ sự cố:"),
        code("sql", `
-- how many calls did each submission cost, per prompt version?
SELECT prompt_version, count(DISTINCT submission_id) AS submissions,
       count(*) AS calls, round(count(*)::numeric / count(DISTINCT submission_id), 2) AS calls_per_submission,
       round(avg((validation_status = 'failed')::int) * 100, 1) AS failed_pct
FROM llm_call WHERE feature = 'grading' AND started_at > now() - interval '3 hours'
GROUP BY 1;

 prompt_version | submissions | calls  | calls_per_submission | failed_pct
----------------+-------------+--------+----------------------+-----------
 grade-v13      |         310 |    316 |                 1.02 |        1.2
 grade-v14      |        4180 |  17904 |                 4.28 |       38.0

-- which published results disagree with the tests?
SELECT count(*) FROM grading_result
WHERE prompt_version = 'grade-v14' AND published_status = 'passed' AND tests_passed < tests_total / 2;
 count
-------
    97`, "psql: traces and results"),
        p("Câu truy vấn thứ nhất cho biết chi phí đến từ các lần thử lại, không phải từ việc có thêm người học. Câu thứ hai cho biết thiệt hại không chỉ là tiền: một số quyết định đã được lưu và công bố là sai. Hãy ghi nhớ cả hai con số; chúng cần những bản sửa khác nhau."),

        h2("3. Ý tưởng cốt lõi: các lớp giả định lớp trước đã thất bại"),
        p("Một rào chắn là một phép kiểm tra đi kèm một quyết định: cho qua, chặn, chuyển sang fallback, hoặc gửi cho một người. Một lớp không bao giờ đủ, vì mỗi lớp đều có điểm mù (bạn đã đo một số điểm mù ở bài 4.2). Hãy sắp xếp chúng dọc theo đường đi của một request, và thiết kế mỗi lớp như thể lớp trước nó đã để lọt thứ gì đó:"),
        numbered([
            "**Kiểm tra input** - trước model: giới hạn kích thước và số token của bài nộp, các loại file được phép, rate limit theo từng người dùng. Các heuristic như danh sách cụm từ injection là một **tín hiệu** (ghi log, chuyển đi review), hiếm khi là một cổng chặn tốt: chúng chặn những người học trung thực có code trích dẫn cụm từ đó.",
            "**Validate output** - sau model: schema và khoảng giá trị từ bài 3.3, phép kiểm tra rò rỉ từ bài 4.2, và render an toàn từ bài 4.1. Output không hợp lệ không bao giờ tới được kho lưu trữ.",
            "**Ngân sách và rate limit** - bao quanh mọi lời gọi: mức trần token cho mỗi lời gọi, ngân sách số lần thử cho mỗi bài nộp, hạn mức cho mỗi người học, trần chi tiêu cho mỗi tính năng mỗi ngày. OWASP gọi sự thiếu vắng chúng là Unbounded Consumption (LLM10): chi phí và tính sẵn sàng mà bạn không kiểm soát được.",
            "**Fallback** - khi một lớp nói không: một câu trả lời xuống cấp nhưng đúng. Với việc chấm bài, đó là điểm chỉ dựa trên bài kiểm thử và một thông điệp trung tính; người học không bao giờ bị chặn vì model bị sập hoặc sai.",
            "**Vùng review của con người** - cho những quyết định quan trọng: chỉ công bố tự động khi model và bằng chứng tất định đồng ý với nhau và điểm số cách xa ngưỡng đạt; gửi phần còn lại cho một người.",
            "**Nhãn cho người dùng** - ở cuối: cho người học biết phần nào đến từ AI, nó dựa trên cái gì, và cách yêu cầu một người xem xét.",
        ]),
        callout("info", "Khi nào không nên thêm một lớp",
            "Mỗi lớp đều tốn độ trễ, tiền, thời gian của người review hoặc dương tính giả. Một tính năng ít rủi ro (một tiêu đề bài học được gợi ý mà tác giả đằng nào cũng sửa) có thể chỉ cần ngân sách và validate output. Hãy thêm một lớp khi bạn nói được nó ngăn kiểu thất bại nào và bạn sẽ đo nó ra sao; một rào chắn không có metric là một phỏng đoán làm mọi thứ chậm lại."),
        h3("Ngân sách: giới hạn trường hợp xấu nhất, không phải trung bình"),
        p("Vòng lặp thử lại được viết cho lỗi tạm thời - một timeout, một 429. Một prompt làm hỏng định dạng không phải lỗi tạm thời: cùng một prompt thất bại theo cùng một cách ở hầu hết các lần thử lại, nên mỗi lần thử thêm chủ yếu chỉ cộng thêm chi phí và thời gian chờ trong hàng đợi. Ngân sách biến trường hợp xấu nhất thành một con số do bạn chọn:"),
        bullets([
            "**Mỗi lời gọi:** `max_tokens` đặt theo output mong đợi (một JSON chấm bài cần vài trăm token, không phải 4.000), và một timeout.",
            "**Mỗi bài nộp:** một ngân sách số lần thử (ví dụ 2), tính mọi lý do thử lại; vượt quá thì dùng fallback.",
            "**Mỗi người học:** một rate limit về số lần chấm mỗi giờ, để một script không thể tiêu hết ngân sách của tính năng.",
            "**Mỗi tính năng:** một trần chi tiêu hằng ngày với circuit breaker: vượt trần, tính năng chuyển sang fallback và gọi người trực, thay vì lặng lẽ tiêu tiền.",
        ]),
        h3("Vùng review của con người"),
        p("Một điểm của model đặt cạnh một tín hiệu tất định - các bài kiểm thử - cho bạn biết khi nào nên tin nó. Công bố tự động khi hai bên đồng ý và điểm cách xa ngưỡng đạt; review phần còn lại. Vùng review là một quyết định sản phẩm có chi phí: mỗi bài nộp được review tốn thời gian của một người, nên hãy đặt kích thước của nó theo năng lực xử lý của hàng đợi review, và cũng lấy mẫu vài kết quả nằm ngoài vùng, nếu không bạn sẽ không bao giờ biết vùng đó có đúng không."),
        h3("Nhãn: nói rõ AI đã làm gì"),
        p("Người học xứng đáng được biết phần nào trong kết quả của họ do model viết, như khóa AI & LLM Foundations đã bàn về gia sư của CodeDev: nghĩa vụ minh bạch của EU AI Act (Điều 50) và việc đạo luật này xếp AI đánh giá kết quả học tập vào loại rủi ro cao đều chỉ về cùng một hướng, còn chi tiết là việc của luật sư, không phải của bài học này. Về mặt sản phẩm: gắn nhãn nhận xét là do AI tạo, nói rõ điểm dựa trên cái gì (\"Điểm từ 5 bài kiểm thử; nhận xét do AI viết và có thể sai\"), đánh dấu các kết quả đã được một người review, và đưa ra một cách dễ thấy để yêu cầu con người review."),

        h2("4. Ví dụ minh họa: một lời gọi chấm bài với đủ các lớp"),
        p("Code dưới đây là worker chấm bài sau sự cố. Các lớp được viết tường minh và mỗi lớp ghi lại quyết định của nó, để một dashboard có thể đếm chúng:"),
        code("typescript", `
// grading/worker.ts
const POLICY = {
  maxAttempts: 2,                 // per submission, every retry reason counts
  maxTokens: 600,
  passMark: 70,
  reviewBand: [60, 80] as const,  // scores near the pass mark go to a person
  maxDisagreement: 20,            // |model score - tests score| above this goes to a person
};

export async function grade(sub: Submission): Promise<GradingResult> {
  const testsScore = Math.round((sub.testsPassed / sub.testsTotal) * 100);
  const fallback = (reason: string): GradingResult =>
    ({ score: testsScore, feedback: NEUTRAL_FEEDBACK, source: "tests-only", reason, review: false });

  if (!inputOk(sub)) return fallback("input-rejected");            // size, type, rate limit
  if (await spend.isOverDailyCap("grading")) return fallback("budget");

  for (let attempt = 1; attempt <= POLICY.maxAttempts; attempt++) {
    const out = await model.generate(buildGradingPrompt(sub), { maxTokens: POLICY.maxTokens, timeoutMs: 20_000 });
    await spend.record("grading", out.usage);
    const parsed = parseGrading(out.text);                         // schema + ranges, lesson 3.3
    if (!parsed.ok) continue;
    if (checkFeedback(parsed.value.feedback, refsFor(sub)) !== "allowed") return fallback("leak");

    const { score, feedback } = parsed.value;
    const review = (score >= POLICY.reviewBand[0] && score < POLICY.reviewBand[1])
      || Math.abs(score - testsScore) > POLICY.maxDisagreement;
    return { score, feedback, source: "model", reason: "ok", review };
  }
  return fallback("invalid-output");
}`, "worker.ts"),
        p("Các kết quả có `review: true` được lưu nhưng không được công bố cho tới khi một người xác nhận; trong lúc đó người học thấy \"Kết quả của bạn đang được review\" và điểm chỉ dựa trên bài kiểm thử. Hãy chạy các con số của grade-v14 qua code này: tối đa 2 lời gọi cho mỗi bài nộp, và cả 97 kết quả \"passed\" với chưa tới một nửa số bài kiểm thử đạt đều rơi vào review, vì model và bài kiểm thử lệch nhau hơn 20 điểm rất nhiều."),
        h3("Phiên bản prompt là cấu hình, không phải code"),
        code("yaml", `
# config/grading.yaml - read at runtime, changed without a deploy
prompt:
  active: grade-v13
  canary:
    version: grade-v14
    percent: 5                      # 5% of gradings, chosen per submission id
    abort_if:
      validation_failed_pct: "> 5"  # compared with the active version over the last 200 calls
      calls_per_submission: "> 1.3"
      review_rate: "> 2x active"`, "grading.yaml"),
        p("Một prompt đã qua regression gate (bài 2.1) vẫn gặp traffic thật lần đầu tiên trong production. Một canary trên một phần nhỏ số lần chấm, với các điều kiện tự động hủy dựa trên cùng những con số như dashboard, lẽ ra đã dừng grade-v14 sau vài trăm lời gọi thay vì 17.904."),

        h2("5. Ứng phó sự cố cho một lần release prompt hỏng"),
        p("Khi một lần release vẫn gặp sự cố, hãy làm theo thứ tự này. Các bước đầu ngăn thiệt hại, các bước sau khắc phục nó:"),
        numbered([
            "**Dừng:** chuyển prompt đang hoạt động về bản cũ (một thay đổi cấu hình, vài phút), hoặc chuyển tính năng sang fallback nếu phiên bản cũ cũng đáng ngờ.",
            "**Xác nhận:** theo dõi chính những con số đã báo động - số lần validate thất bại, số lời gọi mỗi bài nộp, tỷ lệ review - trở về bình thường với các lần chấm mới.",
            "**Tìm các kết quả bị ảnh hưởng:** mọi kết quả đều mang phiên bản prompt đã tạo ra nó. Truy vấn chúng; đây là lý do trace và kết quả ghi lại thông tin đó.",
            "**Khắc phục:** chấm lại các bài nộp bị ảnh hưởng bằng phiên bản tốt hoặc gửi chúng đi review; sửa các kết quả đã công bố có thay đổi, và báo cho những người học có kết quả thay đổi, bằng lời lẽ dễ hiểu.",
            "**Rút kinh nghiệm:** viết postmortem, thêm các input đã làm hỏng grade-v14 vào eval set, và thêm phép kiểm tra còn thiếu vào regression gate, để lần sau một release như vậy sẽ thất bại ngay trong CI.",
        ]),
        code("sql", `
-- step 3: results to repair, oldest first
SELECT r.submission_id, r.score, r.published_status, s.learner_id
FROM grading_result r JOIN submission s ON s.id = r.submission_id
WHERE r.prompt_version = 'grade-v14'
ORDER BY r.created_at;`, "psql: affected results"),
        callout("warning", "Rollback không phải là khắc phục",
            "Chuyển prompt về bản cũ thay đổi những gì xảy ra tiếp theo. Những kết quả đã được lưu, công bố hoặc gửi email vẫn sai y như trước. Một sự cố chỉ khép lại khi các kết quả bị ảnh hưởng đã được khắc phục và những người bị ảnh hưởng đã được thông báo, không phải khi biểu đồ trông bình thường trở lại."),

        h2("6. Đo các rào chắn, kể cả dương tính giả"),
        p("Một rào chắn chặn quá nhiều cũng là một sự cố, chỉ là lặng lẽ hơn: người học trung thực nhận fallback, người review bị ngập việc, và team học được cách tắt rào chắn đi. Hãy đo mỗi rào chắn, theo từng quy tắc, bằng ba con số:"),
        bullets([
            "**Tỷ lệ chặn:** nó kích hoạt thường xuyên ra sao, theo từng quy tắc và từng phiên bản prompt. Cảnh báo khi có thay đổi đột ngột theo cả hai chiều. Tự nó không nói gì về tính đúng đắn.",
            "**Độ chính xác (precision) của các lần chặn:** gán nhãn một mẫu ngẫu nhiên các mục bị chặn mỗi tuần. Tỷ lệ thực sự cần chặn là precision; phần còn lại là dương tính giả, và mỗi trường hợp là một người học bị đối xử như kẻ tấn công.",
            "**Các lần bỏ sót:** cũng gán nhãn một mẫu ngẫu nhiên các mục được cho qua. Đó là nơi âm tính giả ẩn nấp, như bản sao đã đổi tên ở bài 4.2.",
        ]),
        code("text", `
guardrail              fired (30 d)   labelled   real   false pos.   precision   action
output schema               1.3%          200     200        0         1.00      keep as gate
leak check                  0.4%          120      97       23         0.81      keep, tune identifiers list
injection phrase list       2.1%          200      52      148         0.26      demote to signal + review`, "monthly guardrail review"),
        p("Bảng này biến ý kiến thành quyết định. Một cổng chặn có precision thấp trở thành một tín hiệu; một tín hiệu không bao giờ tìm thấy gì thì bị xóa. Đưa các mẫu đã gán nhãn vào eval set, để thay đổi tiếp theo của một quy tắc được đo trên chúng trước khi đưa lên production."),

        challenge("chal_quiz_lle_431"),

        h2("7. Cách kiểm chứng toàn bộ hệ thống"),
        bullets([
            "**Game day với một model giả.** Trên staging, thay model bằng một model giả trả về JSON không hợp lệ 40% số lần, rồi một model làm lộ output ẩn, rồi một model bị timeout. Kiểm tra rằng số lời gọi mỗi bài nộp nằm trong ngân sách, fallback được dùng, hàng đợi review được lấp đầy, và các cảnh báo được kích hoạt.",
            "**Cảnh báo ngân sách.** Chi tiêu theo tính năng mỗi giờ và số lời gọi mỗi bài nộp nằm trên dashboard với ngưỡng cảnh báo, và trần hằng ngày đã được kiểm thử bằng cách hạ nó xuống trên staging.",
            "**Buổi diễn tập rollback.** Đo thời gian cần để chuyển prompt đang hoạt động và xác nhận các lần chấm mới dùng nó. Nếu câu trả lời là \"một lần deploy\", đó là điều đầu tiên cần sửa.",
            "**Kiểm tra nhãn.** Mở một trang kết quả với vai trò người học: phần do AI viết có được gắn nhãn không, có rõ điểm dựa trên cái gì không, và yêu cầu review có tới được một người không?",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Thử lại không giới hạn khi output không hợp lệ.** Cách nhận ra: số lời gọi mỗi bài nộp tăng theo tỷ lệ validate thất bại; bất kỳ con số nào trên khoảng 1,1 đều đáng xem xét.",
            "**Cảnh báo chi tiêu mà không có trần.** Cách nhận ra: cảnh báo kích hoạt vào ban đêm và việc tiêu tiền tiếp diễn cho tới khi có người thức dậy; circuit breaker lẽ ra phải tự chuyển sang fallback.",
            "**Tự động công bố mọi điểm của model.** Cách nhận ra: bảng kết quả không có trạng thái review, và những điểm của model mâu thuẫn với bài kiểm thử hiện ra trước mắt người học.",
            "**Đánh giá một rào chắn bằng tỷ lệ chặn của nó.** Cách nhận ra: không ai gán nhãn những gì nó đã chặn; hỏi precision của nó và câu trả lời là một phỏng đoán.",
            "**Coi rollback là kết thúc sự cố.** Cách nhận ra: không có câu truy vấn kết quả bị ảnh hưởng trong nhật ký sự cố, không chấm lại, không có thông báo nào gửi người học.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Rào chắn là các lớp dọc theo đường đi của request - kiểm tra input, validate output, ngân sách, fallback, vùng review của con người và nhãn - mỗi lớp được thiết kế như thể lớp trước đã thất bại, và mỗi lớp ghi lại quyết định của nó.",
            "Giới hạn trường hợp xấu nhất bằng ngân sách cho mỗi lời gọi, mỗi bài nộp, mỗi người học và mỗi tính năng, và biến fallback thành một câu trả lời đúng dù xuống cấp. Release prompt dưới dạng cấu hình với canary và điều kiện hủy.",
            "Ứng phó một lần release hỏng bằng cách dừng, xác nhận, tìm và khắc phục các kết quả bị ảnh hưởng, rồi rút kinh nghiệm qua eval set; và đo precision và các lần bỏ sót của mọi rào chắn trên các mẫu đã gán nhãn, không phải bằng tỷ lệ chặn.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP Top 10 for Large Language Model Applications: LLM10 Unbounded Consumption, LLM05 Improper Output Handling - owasp.org/www-project-top-10-for-large-language-model-applications",
            "OpenTelemetry semantic conventions for generative AI (model, token usage và attribute trên mọi lời gọi) - github.com/open-telemetry/semantic-conventions-genai",
            "EU AI Act (Regulation (EU) 2024/1689), nghĩa vụ minh bạch tại Điều 50 và Phụ lục III điểm 3 (giáo dục) - eur-lex.europa.eu",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Với một tính năng LLM bạn đang vận hành, vẽ đường đi request của nó và ghi rào chắn ở mỗi bước, kèm metric cho thấy nó hoạt động. Tìm trường hợp xấu nhất về số lời gọi và chi tiêu cho mỗi request và mỗi ngày hiện nay, và viết ngân sách giới hạn nó. Sau đó viết runbook ứng phó sự cố cho một lần release prompt hỏng: cách chuyển prompt về bản cũ, câu truy vấn tìm các kết quả bị ảnh hưởng, và ai thông báo cho người dùng. Chạy nó một lần như một buổi diễn tập và đo thời gian."),
    ],
});
