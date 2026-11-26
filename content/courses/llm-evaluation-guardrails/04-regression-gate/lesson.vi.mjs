// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Regression gate cho thay đổi prompt",
    description:
        "Prompt v7 của trợ lý chấm bài CodeDev thắng v6 trên năm bài nộp chọn bằng tay và thua trên eval set 500 case, nhưng chỉ có năm bài kia nằm trong pull request. Bạn sẽ học vì sao các thay đổi prompt phải được so sánh trên cùng các case (theo cặp), vì sao một tỷ lệ đạt thiếu n của nó chẳng có mấy ý nghĩa, cách kiểm tra mọi slice cũng như tổng thể, cách một ngưỡng sụt giảm và một sign test đơn giản trả lời hai câu hỏi khác nhau, và cách biến tất cả thành một gate trong CI có thể trả lời pass, review hoặc fail.",

    scenario: {
        role: "Kỹ sư ML phụ trách trợ lý chấm bài AI, nền tảng học CodeDev",
        problem:
            "Thứ Sáu, prompt chấm bài v7 được merge: rubric diễn đạt rõ hơn, nhận xét ngắn hơn. Pull request cho thấy năm bài nộp mà v6 chấm sai và v7 chấm đúng. Đến thứ Hai, số khiếu nại về điểm AI trên https://app.codedev.test tăng từ 2,1% lên 5,8% số bài nộp được chấm, gần như toàn bộ ở các thử thách SQL và JavaScript async. Chạy eval set 500 case trên output đã ghi cho thấy v7 đạt 78,2% so với 82,4% của v6. Không có gì trong CI so sánh hai phiên bản, nên năm ví dụ kia là bằng chứng duy nhất mà mọi người nhìn thấy.",
    },

    content: [
        h2("1. Sự cố: năm ví dụ chống lại năm trăm"),
        p("Trợ lý chấm bài nộp của người học theo rubric của thử thách và trả về một verdict (`pass` hoặc `fail`) kèm nhận xét. Eval set từ bài 1.1 chứa 500 bài nộp thật với verdict được hai người chấm thống nhất, và eval runner từ bài 1.2 kiểm tra từng output đã ghi của model với nó. Đây là cách v7 lên production:"),
        code("text", `
PR #1842  grading-prompt: v7 (clearer rubric wording, shorter feedback)

Tried on 5 submissions that v6 got wrong or nearly wrong:
  sub_88121  py-loops   v6: fail (wrong)   v7: pass (correct)
  sub_88140  py-loops   v6: fail (wrong)   v7: pass (correct)
  sub_88177  py-loops   v6: pass           v7: pass
  sub_88203  py-loops   v6: pass           v7: pass
  sub_88219  py-loops   v6: fail           v7: fail -> pass after rubric fix

v6: 3/5   v7: 5/5   Looks like a clear win.
Approved by 1 reviewer. Merged Fri 17:40.`, "pull request description"),
        p("Mọi khẳng định trong mô tả đó đều đúng. Năm bài nộp do tác giả chọn trong lúc viết prompt, cả năm đều đến từ cùng một slice (Python loops), và hai trong số đó chính là những case mà cách diễn đạt mới được thiết kế để sửa. Bằng chứng này đo mức v7 khớp với các ví dụ nó được tinh chỉnh theo, không phải cách nó chấm một nghìn bài nộp tiếp theo."),
        p("Dashboard khiếu nại hôm thứ Hai kể một câu chuyện khác:"),
        code("text", `
AI grading appeals, share of graded submissions
                 Thu (v6)   Mon (v7)
all challenges     2.1%       5.8%
SQL joins          1.9%      11.4%
JS async           2.4%       9.7%
Python loops       2.6%       1.8%`, "appeals dashboard"),

        h2("2. Tái hiện: cùng 500 case, cả hai prompt"),
        p("Eval runner đã ghi sẵn output của cả hai prompt trên toàn bộ eval set. So sánh chúng từng case một, nhóm theo slice, cho ra bảng này (tỷ lệ là tỷ lệ đạt so với verdict của con người; một lần lật là một case có kết quả thay đổi giữa hai phiên bản):"),
        code("text", `
slice            n     v6      v7     delta   pass->fail  fail->pass
js-async        32   84.4%   68.8%   -15.6        6           1
py-loops       160   85.0%   87.5%    +2.5        3           7
py-recursion    90   82.2%   77.8%    -4.4        7           3
rust-ownership  18   72.2%   61.1%   -11.1        3           1
sql-joins      120   81.7%   70.8%   -10.8       16           3
ts-types        80   80.0%   78.8%    -1.2        4           3
overall        500   82.4%   78.2%    -4.2       39          18`, "eval report v6 -> v7 (recorded outputs)"),
        p("Python loops là slice duy nhất cải thiện, và đó là nơi cả năm ví dụ được lấy ra. SQL joins và JS async, hai slice có nhiều khiếu nại nhất, giảm hơn mười điểm. Chỉ dẫn viết nhận xét ngắn hơn đã khiến model ngừng đọc sau `JOIN` đầu tiên và `await` đầu tiên. Không ví dụ riêng lẻ nào cho thấy được điều đó; một bảng slice cho thấy ngay lập tức."),
        callout("info", "Output đã ghi giúp phép so sánh lặp lại được",
            "Không model nào được gọi khi gate chạy. Eval runner gửi mỗi case tới model một lần cho mỗi phiên bản prompt, lưu output, và chấm output đã lưu. Chạy gate hai lần trên cùng các bản ghi cho ra cùng một báo cáo, đúng như điều bạn muốn trong CI. Chỉ ghi lại khi prompt, model hoặc case thay đổi."),

        h2("3. Ý tưởng cốt lõi: so sánh cùng các case, theo từng slice, với đủ số lượng"),
        h3("Theo cặp, không phải đặt cạnh nhau"),
        p("Tỷ lệ đạt phụ thuộc vào việc bạn đo trên những case nào nhiều không kém vào prompt. Nếu v6 được đo tháng trước trên 480 case và v7 hôm nay trên 500 case (20 case mới và khó hơn), chênh lệch là sự pha trộn của hai thay đổi. Một phép so sánh **theo cặp** chạy cả hai phiên bản trên chính xác cùng các case và so sánh từng case với chính nó. Hai hệ quả hữu ích:"),
        bullets([
            "Các case đạt (hoặc trượt) với cả hai phiên bản triệt tiêu nhau. Chỉ các **lần lật** - từ đạt sang trượt, hoặc trượt sang đạt - mới mang thông tin về thay đổi.",
            "Một case mà lần chạy này có còn lần chạy kia không có (một request bị crash, một case bị lọc) phải được loại ra và đếm, không được lặng lẽ coi là đạt hay trượt. Một gate báo cáo `unpaired: 0` cho bạn biết cả hai lần chạy đã thấy cùng một set.",
        ]),
        h3("Tỷ lệ thiếu n của nó chẳng có mấy ý nghĩa"),
        p("Với n case, một case đơn lẻ làm tỷ lệ đạt dịch chuyển `100 / n` điểm. Với năm ví dụ, một case là 20 điểm. Trong một slice 12 case, nó là 8,3 điểm, nên chỉ một lần lật không may đã vượt ngưỡng 5 điểm. Trong toàn bộ set 500 case, nó là 0,2 điểm. Một ước lượng thô về mức nhiễu là sai số chuẩn của một tỷ lệ, `sqrt(p * (1 - p) / n)`: ở tỷ lệ đạt 80%, nó khoảng 18 điểm với n = 5 và khoảng 1,8 điểm với n = 500."),
        p("Vì vậy gate cần một **cỡ mẫu tối thiểu** cho mỗi nhóm. Dưới mức đó, gate không giả vờ biết: nó báo cáo **không đủ dữ liệu**. Không đủ dữ liệu không phải là đạt - nó là lý do để một người xem xét, và là lý do để thêm case vào slice đó. Giá trị (khóa học này dùng 30) là một chính sách, không phải định luật thống kê: hãy chọn nó dựa trên mức sụt giảm nhỏ nhất bạn cần nhận ra và kích thước các slice của bạn, ghi lại, và giữ nguyên giữa các lần chạy."),
        h3("Tổng thể và slice: hai ngưỡng"),
        p("Một trung bình tổng thể có thể che giấu một slice đã sụp đổ, nhất là khi một slice khác cải thiện (Python loops +2,5 trong khi SQL joins -10,8). Vì vậy gate kiểm tra mức sụt giảm tổng thể với một ngưỡng (ở đây là 2 điểm) và mọi slice có đủ dữ liệu với một ngưỡng lỏng hơn (5 điểm, vì slice nhỏ hơn và nhiễu hơn). Để tránh bất ngờ do làm tròn, hãy so sánh bằng số nguyên: mức sụt giảm vượt ngưỡng khi `100 * (v6Passes - v7Passes) > limit * n`."),
        h3("Mức sụt giảm có thật không? Sign test trên các lần lật"),
        p("Một ngưỡng trả lời câu hỏi \"thay đổi có đủ lớn để đáng quan tâm không?\". Nó không trả lời \"thay đổi có thật không, hay các lần lật có thể chỉ là ngẫu nhiên?\". Phép kiểm định theo cặp đơn giản nhất chỉ nhìn vào các case bị lật. Nếu v6 và v7 tốt như nhau, mỗi lần lật sẽ có khả năng đi theo chiều nào cũng như nhau, giống một đồng xu cân đối. Với `m` lần lật, trong đó `b` lần đi từ đạt sang trượt, câu hỏi là khả năng gặp `b` mặt ngửa trở lên trong `m` lần tung thấp đến mức nào. Đó là **sign test** (với các cặp đạt/trượt nó còn được gọi là kiểm định McNemar chính xác). Với lần chạy 500 case, `m = 57` và `b = 39`; theo giả định đồng xu cân đối, 36 trở lên trong 57 xảy ra dưới 5% số lần, nên mức sụt giảm được coi là có ý nghĩa thống kê."),
        p("Thay vì tính xác suất trong gate, hãy tính sẵn một bảng: với mỗi `m`, giá trị `b` nhỏ nhất được tính là có ý nghĩa ở mức bạn chọn (null khi không có `b` nào đủ hiếm, như trường hợp `m` tới 4 ở mức 5%). Bảng là dữ liệu mà gate đọc, nên quy tắc rõ ràng và review được:"),
        code("typescript", `
// scripts/criticalTable.ts - smallest b with P(X >= b) <= alpha for X ~ Binomial(m, 1/2)
export function criticalPassToFail(maxM: number, alphaPercent = 5): (number | null)[] {
    const table: (number | null)[] = [null];
    for (let m = 1; m <= maxM; m++) {
        let coeff = 1n;                       // C(m, m), then C(m, m-1), ... exact with BigInt
        let tail = 0n;
        let critical: number | null = null;
        for (let b = m; b >= 0; b--) {
            tail += coeff;                    // number of outcomes with b or more pass->fail flips
            if (100n * tail <= BigInt(alphaPercent) * (1n << BigInt(m))) critical = b;
            else break;
            coeff = (coeff * BigInt(b)) / BigInt(m - b + 1);
        }
        table.push(critical);
    }
    return table;
}

console.log(criticalPassToFail(60).slice(40, 46));   // [ 26, 27, 27, 28, 28, 29 ] for m = 40..45`, "criticalTable.ts"),
        p("Hai câu hỏi độc lập với nhau, và gate hỏi cả hai. Một mức sụt 4 điểm trên 8 lần lật có thể hoàn toàn do may rủi; một mức sụt 0,8 điểm với 31 lần lật so với 12 trên một set lớn là một hồi quy nhỏ nhưng có thật mà bạn có thể vẫn quyết định chấp nhận - nhưng bạn là người quyết định, gate không che giấu nó."),
        callout("warning", "Khi gate là công cụ sai",
            "Gate chỉ tốt bằng eval set của nó. Đừng dùng gate trên một set vài chục case và trông đợi nó bắt được hồi quy theo slice; đừng đổi eval set và prompt trong cùng một pull request (phép so sánh không còn theo cặp với baseline cũ); và đừng chạy lại gate cho tới khi nó đạt - với output đã ghi, nó cho cùng một câu trả lời, còn với model chạy thật, thử lại cho tới khi xanh chỉ là chọn mẫu may mắn. Với những thay đổi mà một điểm sai cũng không chấp nhận được (ví dụ một bài thi chứng chỉ), riêng gate là không đủ: hãy thêm bước con người review các lần lật."),

        challenge("chal_quiz_lle_211"),

        h2("4. Ví dụ minh họa: các con số đằng sau báo cáo"),
        p("Eval runner lưu một hàng cho mỗi case và mỗi lần chạy. Ghép cặp là một phép join trên id của case, và mọi cột của báo cáo là một phép đếm trên các hàng đã join. Chạy nó bằng SQL trên bảng kết quả là một cách đối chiếu tốt cho bất kỳ code nào mà gate dùng:"),
        code("sql", `
-- eval_result(run_id, case_id, slice, pass) - one row per case per recorded run
SELECT b.slice,
       count(*)                                        AS n,
       count(*) FILTER (WHERE b.pass)                  AS v6_passes,
       count(*) FILTER (WHERE c.pass)                  AS v7_passes,
       count(*) FILTER (WHERE b.pass AND NOT c.pass)   AS pass_to_fail,
       count(*) FILTER (WHERE NOT b.pass AND c.pass)   AS fail_to_pass
FROM eval_result b
JOIN eval_result c ON c.case_id = b.case_id AND c.run_id = 'grading-v7-2026-10-24'
WHERE b.run_id = 'grading-v6-2026-10-17'
GROUP BY b.slice
ORDER BY b.slice;`, "paired counts per slice"),
        p("Đọc quyết định cho mỗi nhóm theo một thứ tự cố định, cùng thứ tự mà gate dùng:"),
        numbered([
            "**Đủ dữ liệu chưa?** Nếu `n` dưới cỡ mẫu tối thiểu, trạng thái là không đủ dữ liệu và không kiểm tra gì thêm. Rust ownership (18 case) dừng ở đây.",
            "**Sụt giảm quá ngưỡng?** JS async: `100 * (27 - 22) = 500 > 5 * 32 = 160`, hồi quy. Python recursion: `100 * 4 = 400 > 5 * 90 = 450` là sai, nên mức sụt 4,4 điểm nằm trong ngưỡng của slice.",
            "**Chỉ với tổng thể: có ý nghĩa không?** `m = 39 + 18 = 57`, giá trị trong bảng ứng với 57 là 36, và 39 >= 36, nên mức sụt giảm tổng thể cũng có ý nghĩa.",
            "**Quyết định.** Chỉ cần một nhóm bị hồi quy là thay đổi nhận quyết định fail. Nếu không, bất kỳ nhóm nào không đủ dữ liệu sẽ chuyển nó sang review. Chỉ khi mọi nhóm đủ dữ liệu và không nhóm nào hồi quy thì gate mới pass.",
        ]),
        p("Với v7, quyết định là fail, với các lý do: mức sụt giảm tổng thể 4,2 điểm (ngưỡng 2), các lần lật có ý nghĩa (39 so với 18), JS async và SQL joins vượt ngưỡng slice, và Rust ownership không đủ dữ liệu. Mỗi lý do nêu tên một nhóm và một con số mà ai cũng kiểm tra được trong bảng."),
        h3("Nối vào CI"),
        code("yaml", `
# .github/workflows/grading-prompt.yml (excerpt)
- name: Record outputs for the candidate prompt (once per prompt version)
  run: npm run eval:record -- --prompt prompts/grading/v7.md --set evals/grading-500.jsonl
- name: Regression gate v6 -> v7
  run: npm run eval:gate -- --baseline grading-v6 --candidate grading-v7 --config evals/gate.json
  # exits 1 on "fail", 2 on "review" (a required reviewer must approve), 0 on "pass"
- name: Keep the report
  uses: actions/upload-artifact@v4
  with: { name: gate-report, path: eval-reports/gate-v6-v7.json }`, "CI step"),

        h2("5. Viết gate"),
        p("Viết gate mà step CI gọi. Nó nhận cả hai lần chạy và cấu hình, validate input (id case bị trùng, một case có slice thay đổi giữa hai lần chạy), ghép cặp các case, tính thống kê tổng thể và theo slice, áp dụng cỡ mẫu tối thiểu, cả hai ngưỡng sụt giảm và quy tắc sign test, rồi trả về quyết định kèm mọi lý do theo một thứ tự cố định."),
        challenge("chal_coding_lle_212"),

        h2("6. Cách kiểm chứng chính gate"),
        bullets([
            "**Lần chạy A/A.** So sánh v6 với chính nó (cùng các bản ghi dưới hai run id). Báo cáo phải ghi `pass` với mọi delta bằng 0 và không có lần lật nào. Bất kỳ kết quả nào khác là bug trong việc ghép cặp hoặc đếm.",
            "**Một hồi quy cài sẵn.** Sao chép kết quả của v6, lật 8 case đạt của một slice 120 case thành trượt, và chạy gate: slice đó phải bị hồi quy (`100 * 8 = 800 > 5 * 120 = 600`). Lật 6 case thì nó không được bị hồi quy (`600 > 600` là sai). Điều này ghim chặt giá trị biên.",
            "**unpaired phải bằng 0 trong CI.** Một số khác 0 nghĩa là một case bị crash hoặc bị bỏ qua ở một lần chạy. Hãy làm job thất bại vì nó, hoặc ít nhất in nó ra trong comment của PR.",
            "**Đối chiếu với câu SQL ở trên.** Số đếm theo slice từ database và từ báo cáo của gate phải khớp chính xác.",
            "**Giữ báo cáo làm artifact.** Khi ba tháng sau có người hỏi vì sao v8 bị chặn, các lý do và con số nằm trong build, không phải trong một luồng chat.",
        ]),

        h2("7. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**Ví dụ chọn bằng tay làm bằng chứng.** Cách nhận ra: PR trình bày một nhúm case, tất cả từ một khu vực, thường là những case mà thay đổi được viết ra để sửa. Hãy yêu cầu báo cáo của gate.",
            "**So sánh với một con số cũ.** \"v6 đạt 82% tháng trước\" được đo trên một set khác. Cách nhận ra: hai lần chạy có số case khác nhau, hoặc `unpaired` khác 0.",
            "**Chỉ có trung bình tổng thể.** Một slice có thể rơi 10 điểm trong khi tổng thể chỉ dịch chuyển 1. Cách nhận ra: báo cáo không có hàng theo slice, hoặc không ai đọc chúng.",
            "**Slice nhỏ được tính là đạt.** Một slice 12 case không có phép kiểm tra lỗi nào được báo cáo là `ok`. Cách nhận ra: gate không có cỡ mẫu tối thiểu, hoặc quyết định là `pass` trong khi có nhóm quá ít case.",
            "**Chạy lại cho tới khi xanh, hoặc dời ngưỡng sau khi đã có kết quả.** Cách nhận ra: nhiều lần chạy gate trên một PR với các config khác nhau, hoặc một thay đổi config nằm chung PR với thay đổi prompt. Ngưỡng chỉ thay đổi trong PR riêng của nó và được review.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "So sánh các phiên bản prompt trên cùng các case: ghép cặp theo id case, đếm các case không ghép cặp được, và để các lần lật mang tín hiệu.",
            "Kiểm tra tổng thể và mọi slice, mỗi cái với ngưỡng sụt giảm riêng, và báo cáo các nhóm dưới cỡ mẫu tối thiểu là không đủ dữ liệu - không bao giờ là đạt.",
            "Đặt hai câu hỏi: mức sụt giảm có lớn hơn ngưỡng không, và nó có thật không (sign test trên các lần lật với một bảng tính sẵn)? Biến các câu trả lời thành pass, review hoặc fail kèm lý do trong CI.",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy kết quả eval của tính năng LLM của chính bạn (hoặc các lần chạy đã ghi từ bài 1.1 và 1.2), lưu chúng vào một bảng giống eval_result, và chạy câu truy vấn SQL theo cặp cho hai phiên bản prompt. Sau đó thực hiện lần chạy A/A và hồi quy cài sẵn ở mục 6 với gate của bạn, và viết ra trong một đoạn văn bạn đã chọn cỡ mẫu tối thiểu và các ngưỡng nào, và vì sao."),
    ],
});
