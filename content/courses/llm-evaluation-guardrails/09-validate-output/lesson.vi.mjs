// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Sửa lỗi: điểm số của model được ghi thẳng vào database",
    description:
        "Một prompt chấm bài mới được đưa lên production và sổ điểm của CodeDev đầy những điểm 11, -1 và 9,5, những bài nộp không có điểm nào, và các job chấm bài bị đẩy vào dead-letter vì \"10/10\". Dịch vụ chấm bài ghi thẳng câu trả lời của model vào database. Hãy coi output của model là input không đáng tin: parse nó, validate kiểu, khoảng giá trị và độ dài, từ chối thay vì sửa chữa, chuyển các trường hợp bị từ chối cho con người review, đặt trần cho điểm AI theo các bài kiểm thử tự động, và ghi lại mọi quyết định.",

    scenario: {
        role: "Kỹ sư backend của dịch vụ chấm bài, nền tảng học CodeDev",
        problem:
            "Thứ Ba 2026-11-10, một ngày sau khi prompt chấm bài v15 được đưa lên production. Một giảng viên báo rằng khóa học \"TypeScript Foundations\" hiển thị điểm AI trung bình 104% cho một bài học. Bộ phận hỗ trợ có ticket từ những người học mà trang bài nộp ghi \"Score: -1/10\", và dashboard job cho thấy 312 job chấm bài trong dead-letter queue.",
    },

    content: [
        h2("1. Sự cố"),
        p("Prompt v15 yêu cầu model cho \"một điểm trên thang 10\" thay vì \"một điểm số nguyên từ 0 đến 10\", để nhận xét nghe thân thiện hơn. Model hiểu cách diễn đạt mới theo đúng nghĩa đen. Dịch vụ chấm bài, không thay đổi gì kể từ sự cố của bài 3.1, làm như sau với mọi câu trả lời:"),
        code("typescript", `
// services/grading/aiGrade.ts (unchanged since 2026-09)
const reply = await llm.complete({ model: "grader-large-2026-06", prompt, temperature: 0 });
const out = JSON.parse(reply.text);
await db.query(
  "UPDATE submissions SET ai_score = $1, ai_feedback = $2, status = 'graded' WHERE id = $3",
  [out.score, out.feedback, submission.id],
);`, "aiGrade.ts"),
        h3("Bằng chứng"),
        code("sql", `
SELECT ai_score, count(*) FROM submissions
WHERE graded_at >= '2026-11-09 14:00' AND ai_score IS NOT NULL AND (ai_score NOT BETWEEN 0 AND 10 OR ai_score <> trunc(ai_score))
GROUP BY ai_score ORDER BY ai_score;

 ai_score | count
----------+-------
     -1.0 |    41
      7.5 |    96
      9.5 |   188
     11.0 |    23`, "psql, production read replica"),
        code("text", `
2026-11-09T14:22:31Z grading.job sub_4c1e attempt=5 error: invalid input syntax for type numeric: "10/10" -> dead-letter
2026-11-09T14:22:40Z grading.job sub_4c2a attempt=5 error: invalid input syntax for type numeric: "8/10" -> dead-letter
2026-11-09T14:23:02Z grading.job sub_4c31 status=graded ai_score=NULL (reply: {"feedback":"Clean solution, but ..."})`, "grading worker log"),
        p("Bốn triệu chứng, một nguyên nhân. Các số nằm ngoài khoảng và số thập phân đi thẳng vào database, vì `ai_score` là `numeric(4,1)` và chấp nhận chúng. Những chuỗi như `\"10/10\"` làm câu lệnh thất bại, nên job được thử lại năm lần rồi bị đẩy vào dead-letter, để lại bài nộp chưa được chấm. Một câu trả lời không có `score` ghi `NULL` và đánh dấu bài nộp là đã chấm. Còn các điểm -1 là cách model nói \"tôi không chấm được bài này\" (code không biên dịch được), bị biến thành một điểm số."),
        p("Hãy để ý điều bằng chứng **không** cho thấy: một lỗi nào do code báo ra. Mọi câu trả lời sai hoặc lặng lẽ đi vào database, hoặc làm job crash sau khi đã bị thử lại vô ích - một câu trả lời sai định dạng không trở nên tốt hơn ở lần thử thứ năm. Dịch vụ không có trạng thái nào nằm giữa \"đã chấm\" và \"thất bại\", nên không có chỗ nào để đặt một câu trả lời là JSON hợp lệ nhưng không phải một điểm số đáng tin."),
        h3("Mỗi câu trả lời lẽ ra phải trở thành gì"),
        code("text", `
reply                                                tests   decision
{"score": 8, "feedback": "Clear names, ..."}         7/10    accepted, ai_score = 8
{"score": "10/10", "feedback": "Great work"}         10/10   review: score_not_integer
{"score": 11, "feedback": "Exceeds ..."}             10/10   review: score_out_of_range
{"score": 9.5, "feedback": "Almost ..."}             9/10    review: score_not_integer
{"score": -1, "feedback": "Could not grade: ..."}    0/10    review: score_out_of_range
{"feedback": "Clean solution, but ..."}              6/10    review: score_missing
{"score": 9, "feedback": "Perfect solution."}        3/10    review: above_test_cap`, "the target behaviour, one decision per reply"),
        p("Hàng cuối hoàn toàn không phải vấn đề định dạng: nó là một câu trả lời đúng định dạng nhưng bị phần còn lại của bằng chứng mâu thuẫn. Việc validate output của model bao gồm cả hai: đây có phải một giá trị hợp lệ không, và đây có phải một giá trị mà chúng ta sẵn sàng để model quyết định không?"),

        h2("2. Ý tưởng cốt lõi: output của model là input không đáng tin"),
        p("Bài 3.1 và 3.2 bảo vệ model khỏi input của nó. Bài này bảo vệ phần còn lại của hệ thống khỏi output của model. OWASP liệt kê điều này riêng thành LLM05, Improper Output Handling: output được chuyển tới database, shell, trình duyệt hoặc một dịch vụ khác mà không được validate. Câu trả lời đến từ một hệ thống không tất định giữa các phiên bản, nhạy cảm với cách diễn đạt, và - như bài 3.1 đã cho thấy - có thể bị điều khiển bởi bất kỳ ai viết một phần của prompt. Hãy đối xử với nó y như một request body từ internet."),
        p("Điều đó có nghĩa là bốn quy tắc, và mỗi quy tắc trả lời một phần của sự cố:"),
        numbered([
            "**Parse, rồi validate hình dạng.** Câu trả lời phải là JSON, JSON phải là một object, `score` phải là một số JSON là số nguyên từ 0 đến 10, `feedback` là một chuỗi với giới hạn độ dài hợp lý (ở đây là 10 đến 1000 ký tự sau khi trim). Validate kiểu trước khoảng giá trị: `\"10/10\" > 10` là false trong JavaScript, nên chỉ kiểm tra khoảng giá trị sẽ để chuỗi đó lọt qua.",
            "**Từ chối, đừng sửa chữa.** Không `Number()`, không `parseInt`, không làm tròn, không kẹp giá trị (clamp). Một giá trị đã được sửa trông hợp lệ và xóa mất bằng chứng rằng đã có gì đó sai: `parseInt(\"10/10\")` là 10, kẹp 11 cho ra 10, kẹp -1 cho ra một điểm trượt mà người học không đáng nhận. Một câu trả lời bị từ chối giữ điểm AI trống và đi vào review của con người kèm một lý do.",
            "**Đặt trần cho mức ảnh hưởng của điểm AI.** Quyết định model được phép thay đổi những gì. Ở đây các bài kiểm thử tự động là bằng chứng và AI đánh giá những gì bài kiểm thử không đánh giá được (cách đặt tên, cấu trúc, phần giải thích): một điểm AI cao hơn `testScore + 2` không được chấp nhận mà được gửi đi review với lý do `above_test_cap`. Hãy nêu quy tắc này trong code và trong tài liệu, để người học và giảng viên có thể suy luận về nó. Đây cũng là điều khiến đòn injection ở bài 3.1 trở nên ít giá trị: một model bị lừa chỉ có thể nâng điểm tối đa hai điểm trước khi có người xem xét.",
            "**Ghi lại mọi quyết định.** Một hàng cho mỗi job: được chấp nhận, hoặc chuyển review kèm lý do. Nó trả lời câu hỏi \"vì sao người học này không có điểm AI?\" trong vài giây, nó cho thấy khi nào một thay đổi prompt bắt đầu sinh ra một kiểu câu trả lời sai mới, và nó là audit trail mà giảng viên cần trước khi thay đổi một điểm số.",
        ]),
        callout("info", "Structured output có ích, nhưng không thay thế được validate",
            "Nhiều API model có thể ràng buộc câu trả lời theo một JSON schema. Hãy dùng nó: nó loại bỏ phần lớn lỗi định dạng như \"10/10\" hay văn bản bao quanh JSON. Nhưng một câu trả lời hợp lệ theo schema vẫn có thể là 9 cho một bài nộp trượt hầu hết bài kiểm thử, hoặc mang một điểm 10 do prompt injection, và các nhà cung cấp khác nhau ở chỗ họ cưỡng chế những keyword nào của schema. Hãy giữ phần validate trong code của bạn, nơi bài kiểm thử nhìn thấy được nó."),
        h3("Khi nào không nên"),
        bullets([
            "**Đừng gửi mọi thứ đi review.** Nếu 30% câu trả lời bị từ chối, hàng đợi đó là một team chấm bài thứ hai mà bạn chưa tuyển. Sửa prompt và schema trước và dùng hàng đợi review cho các ngoại lệ; theo dõi kích thước của nó như một metric có người chịu trách nhiệm và có hạn xử lý cho từng mục.",
            "**Đừng validate những gì bạn tính được.** Nếu một tiêu chí kiểm thử được, hãy kiểm thử nó; khi đó con số của model hoàn toàn không cần trần cho phần đó.",
        ]),

        h2("3. Ví dụ minh họa"),
        p("Trong dịch vụ production, bước kiểm tra hình dạng là một schema, và mỗi lỗi schema được ánh xạ tới một mã lý do ổn định. Ở đây dùng zod; mọi thư viện schema có kiểm tra kiểu, số nguyên, khoảng giá trị và độ dài đều hoạt động theo cùng cách:"),
        code("typescript", `
// services/grading/aiReply.ts
import { z } from "zod";

const AiReply = z.object({
  score: z.number().int().min(0).max(10),
  feedback: z.string().trim().min(10).max(1000),
});

export type ReplyDecision =
  | { outcome: "accepted"; score: number; feedback: string }
  | { outcome: "review"; reason: string };

export function decideReply(text: string, testScore: number, maxAboveTests = 2): ReplyDecision {
  let json: unknown;
  try { json = JSON.parse(text); } catch { return { outcome: "review", reason: "invalid_json" }; }
  const parsed = AiReply.safeParse(json);
  // reasonFrom maps the first issue (path + code) to score_missing, score_not_integer, score_out_of_range, ...
  if (!parsed.success) return { outcome: "review", reason: reasonFrom(parsed.error.issues[0]) };
  if (parsed.data.score > testScore + maxAboveTests) return { outcome: "review", reason: "above_test_cap" };
  return { outcome: "accepted", ...parsed.data };
}`, "aiReply.ts"),
        p("Hàm này ra quyết định; nó không đụng tới database. Bên gọi chỉ ghi điểm khi kết quả là `accepted`, ngược lại thì gửi bài nộp đi review, và ghi lại quyết định trong cả hai trường hợp - trong một transaction, để một lần crash không thể để lại một điểm số mà không có quyết định. Giữ phần quyết định thuần cũng giúp việc kiểm thử nó với các câu trả lời đã ghi trở nên rất đơn giản."),
        p("Thêm một ràng buộc trong database làm tuyến phòng thủ cuối cùng, để một đường code trong tương lai quên gọi trình validate sẽ thất bại rõ ràng thay vì làm hỏng sổ điểm:"),
        code("sql", `
ALTER TABLE submissions
  ADD CONSTRAINT submissions_ai_score_valid
  CHECK (ai_score IS NULL OR (ai_score BETWEEN 0 AND 10 AND ai_score = trunc(ai_score)))
  NOT VALID;  -- existing bad rows are repaired first, then: VALIDATE CONSTRAINT`, "migration 20261110_001"),

        challenge("chal_quiz_lle_331"),

        h2("4. Thử thách"),
        p("File thử thách chứa handler chấm bài đúng như khi nó được phát hành và một bảng sổ điểm giả hoạt động như `numeric` của PostgreSQL: số được lưu đúng như được truyền vào, `null` và giá trị bị thiếu trở thành NULL, chuỗi trông giống số được chuyển đổi và mọi thứ khác làm câu lệnh thất bại. Trước tiên hãy bấm Chạy code với code khởi đầu trên bài kiểm thử của sự cố và đọc output: sổ điểm, hàng đợi review, các quyết định và các job đã ném lỗi. Sau đó sửa handler trong trình soạn thảo."),
        challenge("chal_coding_lle_332"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Một bảng các câu trả lời sai đã ghi.** Mọi hình dạng câu trả lời từ sự cố và từ log của bạn - chuỗi, số thập phân, ngoài khoảng, thiếu trường, văn bản bao quanh JSON, JSON trong khối code fence, câu trả lời rỗng, nhận xét quá dài - kèm quyết định mong đợi. Nó chạy trong CI và lớn dần theo mỗi hình dạng mới mà production cho bạn thấy.",
            "**Ràng buộc của database.** Thử ghi `11` qua bất kỳ đường code nào trong một database kiểm thử và mong đợi câu lệnh thất bại.",
            "**Khắc phục thiệt hại, thông qua review.** Tìm các hàng mà sự cố đã ghi (câu truy vấn ở mục 1, cộng thêm `status = 'graded' AND ai_score IS NULL`) và đưa chúng vào hàng đợi chấm lại với handler mới; những câu trả lời vẫn bị từ chối sẽ vào review. Đừng sửa các hàng bằng một `UPDATE ... SET ai_score = LEAST(ai_score, 10)`: đó là kẹp giá trị, chỉ là làm sau khi sự việc đã xảy ra.",
            "**Metric sau lần deploy.** Số quyết định theo lý do mỗi giờ, kích thước và tuổi của hàng đợi review, và tỷ lệ điểm được chấp nhận nằm đúng ở mức trần. Một thay đổi prompt làm hỏng định dạng câu trả lời sẽ hiện ra như một bước nhảy ở một lý do trong vài phút, không phải một email của giảng viên một ngày sau.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Ép kiểu thay vì validate.** `Number(out.score)`, `parseInt`, `Math.round`, `Math.min(10, ...)`. Cách nhận ra: bất kỳ phép tính nào trên giá trị của model trước khi nó được kiểm tra.",
            "**Kiểm tra khoảng giá trị nhưng không kiểm tra kiểu.** `if (score > 10)` là false với `\"10/10\"` và với `undefined`. Cách nhận ra: một trình validate không có `typeof` hay `Number.isInteger`.",
            "**Validate, rồi ghi giá trị thô.** Phép kiểm tra đạt trên một bản sao đã parse trong khi object gốc đi vào database. Cách nhận ra: giá trị được ghi không phải giá trị đã được validate.",
            "**Tin JSON mode hoặc một schema là toàn bộ phần validate.** Định dạng được bảo đảm, ý nghĩa thì không. Cách nhận ra: không có kiểm tra khoảng giá trị, độ dài hay mức trần nào trong code của chính bạn.",
            "**Một hàng đợi review không ai xử lý, và không có bản ghi quyết định.** Cách nhận ra: hàng đợi không có người chịu trách nhiệm và không có metric về tuổi, và câu hỏi \"vì sao điểm này trống?\" cần một lần tìm kiếm log.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Output của model là input không đáng tin (OWASP LLM05): parse nó, kiểm tra kiểu trước khoảng giá trị, và cưỡng chế giới hạn trên mọi trường trước khi bất cứ thứ gì tới database.",
            "Từ chối thay vì sửa chữa: một câu trả lời không hợp lệ để trống điểm, đi vào review của con người kèm một lý do, và một quyết định được ghi lại cho mọi job.",
            "Đặt trần cho những gì model được quyết định - ở đây không bao giờ cao hơn điểm của bài kiểm thử tự động + 2 - để một câu trả lời sai hoặc bị injection ít giá trị và hiện ra trong review.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP Top 10 for LLM Applications 2025: LLM05 Improper Output Handling, LLM01 Prompt Injection - owasp.org/www-project-top-10-for-large-language-model-applications",
            "Tài liệu PostgreSQL: Numeric Types (precision và scale của numeric, NaN) và CHECK constraints - postgresql.org/docs/current/datatype-numeric.html",
        ]),
    ],
});
