// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "LLM-as-judge: đo độ đồng thuận với con người",
    description:
        "Một LLM judge đồng thuận với mentor trên 91% bài nộp và thay thế các lần kiểm tra ngẫu nhiên của họ - rồi để lọt 17 trên 20 bài nộp lẽ ra phải trượt. Bạn sẽ học vì sao độ đồng thuận thô gây hiểu lầm khi một nhãn chiếm áp đảo, cách tính Cohen's kappa với ma trận nhầm lẫn, độ đồng thuận quan sát được và độ đồng thuận kỳ vọng, vì sao kappa phải được đọc theo từng slice, những khoảng giá trị nào các team coi là đủ tốt, và cách phát hiện thiên lệch vị trí, thiên lệch độ dài và thiên lệch tự ưu tiên bằng các thí nghiệm đảo thứ tự được ghi lại.",

    scenario: {
        role: "Kỹ sư backend của trợ lý chấm bài AI, nền tảng học CodeDev",
        problem:
            "Mỗi tuần mentor kiểm tra ngẫu nhiên 200 bài nộp do AI chấm. Để tiết kiệm thời gian cho họ, team đưa vào một LLM judge gán nhãn pass hoặc fail cho mỗi bài nộp do AI chấm, sau khi một lần chạy hiệu chuẩn cho thấy 91% đồng thuận với mentor. Ba tuần sau, một đợt audit của mentor phát hiện phần lớn các bài nộp mà mentor lẽ ra đánh trượt đã được judge gán nhãn pass. Cũng trong tháng đó, một judge so sánh theo cặp tuyên bố prompt nhận xét mới thắng ở 71% số lần so sánh - với câu trả lời của prompt mới luôn được hiển thị trước.",
    },

    content: [
        h2("1. Sự cố: 91% đồng thuận nhưng bỏ sót phần lớn lỗi"),
        p("Bài 1 và 2 đã cho trợ lý chấm bài một eval set và một runner cho các quy tắc cứng. Có những câu hỏi không quy tắc nào trả lời được, ví dụ: **verdict của AI trên bài nộp này có đúng không?** Mentor trả lời được điều đó, nhưng thời gian của mentor là thứ khan hiếm nhất trên nền tảng. Vì vậy team nhờ một model thứ hai, **judge**, đọc bài nộp, các bài kiểm thử, verdict và nhận xét của bộ chấm AI, rồi gán nhãn verdict đó là `pass` (chấp nhận được) hoặc `fail` (mentor sẽ sửa nó)."),
        p("Trước khi tin nó, họ chạy một lần hiệu chuẩn: 200 bài nộp do AI chấm được cả mentor và judge gán nhãn."),
        code("text", `
calibration run judge-v1, 200 submissions
labels agree: 182 / 200 = 91.0%
decision: replace the weekly mentor spot-check with judge-v1, mentors review only judge "fail"`, "calibration summary"),
        p("Ba tuần sau, một mentor kiểm tra lại một mẫu ngẫu nhiên các bài nộp mà judge đã gán nhãn `pass`. Nhiều verdict sai: output hard-code được chấm là đúng, lời giải Go bị đánh trượt vì lý do của Python. Khi trình bày thành bảng, lần chạy hiệu chuẩn đã cho thấy vấn đề ngay từ đầu:"),
        code("text", `
                       judge: pass   judge: fail   total (human)
human: pass                179             1            180
human: fail                 17             3             20
total (judge)              196             4            200`, "confusion matrix of the calibration run"),
        p("Judge nói `pass` với 196 trên 200 bài nộp. Vì 90% verdict của bộ chấm AI thực sự ổn, một judge lúc nào cũng nói `pass` cũng sẽ đồng thuận 90% số lần. Con số 91% gần như hoàn toàn đến từ phần đa số dễ. Trên 20 bài nộp quan trọng - những bài mentor sẽ đánh trượt - judge chỉ bắt được 3."),

        h2("2. Đọc bằng chứng: độ đồng thuận mà chỉ riêng ngẫu nhiên cũng cho ra"),
        p("Độ đồng thuận thô, còn gọi là độ đồng thuận quan sát được, là tỷ lệ các mục mà cả hai người đánh giá cho cùng một nhãn. Đó là một con số tốt khi các nhãn cân bằng và là một con số gây hiểu lầm khi một nhãn chiếm áp đảo. Cách sửa là hỏi bạn sẽ kỳ vọng bao nhiêu đồng thuận **do ngẫu nhiên**, dựa trên tần suất mỗi người đánh giá dùng mỗi nhãn, và đo phần đồng thuận vượt trên mức đó."),
        p("Từ bảng: con người nói `pass` 180/200 = 0,90 số lần, judge là 196/200 = 0,98. Nếu hai người đánh giá gán nhãn độc lập với các tần suất đó, cả hai sẽ cùng nói `pass` 0,90 x 0,98 = 0,882 số lần và cùng nói `fail` 0,10 x 0,02 = 0,002 số lần. Đó là 88,4% đồng thuận chỉ từ tần suất nhãn. Con số 91% của judge chỉ cao hơn mức đó 2,6 điểm."),

        h2("3. Ý tưởng cốt lõi: Cohen's kappa"),
        p("Cohen's kappa (1960) biến phép so sánh đó thành một con số:"),
        code("text", `
observed  po = (items on the diagonal) / n
expected  pe = sum over categories c of  (row total of c / n) x (column total of c / n)
kappa      k = (po - pe) / (1 - pe)

calibration run:  po = (179 + 3) / 200 = 0.910
                  pe = 0.90 x 0.98 + 0.10 x 0.02 = 0.884
                  k  = (0.910 - 0.884) / (1 - 0.884) = 0.026 / 0.116 = about 0.22`, "kappa, by hand"),
        bullets([
            "**k = 1**: đồng thuận hoàn hảo. **k = 0**: không tốt hơn ngẫu nhiên khi xét tần suất nhãn. **k < 0**: tệ hơn ngẫu nhiên - những người đánh giá bất đồng một cách có hệ thống.",
            "Mẫu số `1 - pe` là khoảng trống cho đồng thuận mà ngẫu nhiên để lại. Kappa là phần của khoảng trống đó mà những người đánh giá thực sự dùng tới.",
            "**Trường hợp không xác định:** nếu mọi nhãn từ cả hai người đánh giá đều thuộc cùng một loại duy nhất, `pe = 1` và công thức chia không cho không. Hãy báo cáo kappa là không xác định (null) kèm lý do đó, không phải 0 hay 1: dữ liệu không nói gì về việc judge có phân biệt được các loại hay không.",
            "**Nhãn bị thiếu:** một mục mà judge không trả về gì (timeout, từ chối, output không parse được) hoặc mentor bỏ qua thì không phải là bất đồng. Hãy loại nó khỏi kappa, đếm riêng, và theo dõi con số đó: một judge thất bại đúng ở các mục khó trông tốt hơn thực tế.",
            "**Nhiều hơn hai loại:** cùng các công thức này áp dụng được cho điểm 1-5 với ma trận 5 x 5. Kappa thường coi bất đồng 4-vs-5 giống như 1-vs-5. Khi muốn các lần suýt khớp được tính là đồng thuận một phần, các team dùng kappa có trọng số (trọng số tuyến tính hoặc bậc hai); bài tập bên dưới dùng loại thường.",
        ]),
        h3("Kappa bao nhiêu là đủ tốt?"),
        p("Không có ngưỡng chung nào, và bạn nên nghi ngờ bất kỳ ai đưa cho bạn một ngưỡng như vậy. Các khoảng được trích dẫn nhiều nhất đến từ Landis và Koch (1977): 0,41-0,60 \"moderate\", 0,61-0,80 \"substantial\", trên 0,80 \"almost perfect\". Chính các tác giả gọi các khoảng này là tùy ý, và các bài tổng quan sau này (McHugh, 2012) lập luận rằng các khoảng đó quá dễ dãi cho nghiên cứu y tế, nơi quyết định ảnh hưởng tới con người, và coi mọi giá trị dưới 0,60 là không đạt. Một cách thực tế để quyết định cho bộ chấm:"),
        bullets([
            "**Đo mentor với mentor trước.** Nếu hai mentor đạt kappa 0,75 trên verdict, đó là mức trần; kỳ vọng judge đạt 0,9 là phi thực tế, và một judge ở mức 0,7 đã gần bằng một mentor.",
            "**Khớp ngưỡng với quyết định.** Nhiều team muốn khoảng 0,6-0,7 trở lên, gần với độ đồng thuận giữa người với người, trước khi để một judge tự mình chặn bất cứ thứ gì, và chấp nhận giá trị thấp hơn cho một xu hướng trên dashboard mà một người đọc.",
            "**Nhìn vào ma trận, không chỉ con số.** Hai judge có cùng kappa có thể sai theo những cách khác nhau. Với bộ chấm, ô \"human fail, judge pass\" là ô đắt giá; hãy báo cáo số lượng của nó cạnh kappa.",
            "**Báo cáo cỡ mẫu.** Kappa từ 40 mục dao động rất nhiều giữa các lần chạy. Hãy hiệu chuẩn trên vài trăm mục và lặp lại khi prompt hoặc model của judge thay đổi.",
        ]),
        h3("Khi nào không nên dùng judge"),
        bullets([
            "**Khi một quy tắc quyết định được.** Khoảng điểm, hình dạng JSON, một cụm từ bị cấm: hãy dùng các assertion từ bài 2. Chúng miễn phí, chính xác và không bao giờ trôi dạt.",
            "**Khi bạn chưa đo nó.** Một judge chưa có lần chạy hiệu chuẩn so với con người là một ý kiến chưa được đo, nói bằng giọng tự tin.",
            "**Làm cổng chặn duy nhất cho một quyết định hệ trọng.** Với bộ chấm, judge có thể định tuyến bài nộp tới mentor (\"review những bài này trước\"), nhưng điểm của người học không nên phụ thuộc vào một nhãn judge chưa được review.",
        ]),

        h2("4. Đọc kappa theo từng slice"),
        p("Kappa tổng thể là trung bình trên những tổng thể rất khác nhau. Bộ hiệu chuẩn của judge đã sửa (`judge-v2`, có rubric và kết quả kiểm thử trong prompt) cho ra:"),
        code("text", `
slice              n     observed   expected   kappa
python/easy       60       0.95       0.81      0.74
typescript/hard   40       0.83       0.52      0.64
go/medium         30       0.80       0.62      0.47
adversarial       30       0.70       0.50      0.40
overall          160       0.85       0.63      0.59`, "judge-v2, kappa per slice"),
        p("Con số tổng 0,59 che giấu một judge hữu ích với Python và gần như vô dụng với bài nộp đối kháng, vốn là slice mà một `pass` sai gây hại nhiều nhất. Hãy quyết định theo slice: judge có thể sàng lọc trước Python và TypeScript, còn bài nộp Go và bài nộp đối kháng vẫn được chuyển cho mentor. Nhớ bài 1: một slice 30 mục cho độ bất định rộng, nên hãy coi kappa theo slice là lý do để xem kỹ hơn, không phải con số chính xác."),

        challenge("chal_quiz_lle_131"),

        h2("5. Các thiên lệch của judge mà bạn đo được"),
        p("Judge là một model, và model có những ưu tiên có hệ thống chẳng liên quan gì đến chất lượng. Ba trong số đó đã được ghi nhận rõ với so sánh theo cặp (Zheng et al., 2023) và cả ba đều xuất hiện ở CodeDev:"),
        bullets([
            "**Thiên lệch vị trí.** Trong câu hỏi \"câu trả lời nào trong hai câu này tốt hơn?\", nhiều judge ưu tiên câu trả lời ở một vị trí nhất định, thường là vị trí đầu. Team so sánh nhận xét từ `grader-v8` và `grader-v9` với `v9` luôn được hiển thị trước, và `v9` thắng 71% số lần.",
            "**Thiên lệch độ dài.** Judge có xu hướng ưu tiên câu trả lời dài hơn, kể cả khi phần dài thêm chẳng thêm được gì. Với nhận xét cho người học thì điều đó ngược đời: mentor ưu tiên nhận xét ngắn và cụ thể.",
            "**Tự ưu tiên.** Judge có xu hướng chấm cao hơn các output từ họ model của chính nó. Nếu bộ chấm và judge là cùng một model, judge đang một phần tự chấm chính mình.",
        ]),
        h3("Thí nghiệm đảo thứ tự"),
        p("Thiên lệch vị trí rất dễ đo: hỏi judge mọi phép so sánh hai lần, một lần theo thứ tự A-rồi-B và một lần B-rồi-A. Một judge nhất quán chọn cùng một câu trả lời cả hai lần. Một lần **lật** - A thắng khi A đứng trước và B thắng khi B đứng trước - nghĩa là vị trí đã quyết định, không phải nội dung."),
        code("typescript", `
// evals/judge/swap.ts - record both orders for every pair (fake judge in tests, real one nightly)
type Winner = "A" | "B" | "tie";
type SwapRecord = { id: string; original: Winner; swapped: Winner; longer: "A" | "B" };

async function recordSwap(pair: { id: string; a: string; b: string }, judge: Judge): Promise<SwapRecord> {
  const first = await judge.compare(pair.a, pair.b);          // returns "first" | "second" | "tie"
  const second = await judge.compare(pair.b, pair.a);
  return {
    id: pair.id,
    original: first === "tie" ? "tie" : first === "first" ? "A" : "B",
    swapped: second === "tie" ? "tie" : second === "first" ? "B" : "A",   // map back to content
    longer: [...pair.a].length >= [...pair.b].length ? "A" : "B",
  };
}`, "swap.ts"),
        p("Chi tiết quan trọng là phép ánh xạ cuối cùng: trong lời gọi đã đảo, \"first\" có nghĩa là câu trả lời B. Hãy ghi người thắng theo **nội dung** (A hoặc B), không bao giờ theo vị trí, nếu không mọi phép so sánh đều trông nhất quán."),
        p("Với thiên lệch độ dài, hãy dựng các cặp chỉ khác nhau về độ dài: lấy một đoạn nhận xét và tạo một bản sao độn thêm với cùng các ý cộng chữ thừa (\"Great effort! It is worth noting that...\"). Một judge không có thiên lệch độ dài thường sẽ coi các cặp này là hòa hoặc chọn bản ngắn hơn. Nếu nó liên tục chọn bản sao độn thêm, độ dài đang mua được điểm."),
        p("Hãy quyết định quy tắc trước khi nhìn vào các con số, và ghi chúng vào báo cáo, ví dụ: **thiên lệch vị trí** khi hơn 20% số cặp bị lật; **thiên lệch độ dài** khi câu trả lời độn thêm thắng hơn một nửa số verdict nhất quán trên các cặp cùng nội dung. Đây là các quy tắc sàng lọc để biết khi nào cần điều tra, không phải kiểm định thống kê; với 20 cặp, thêm hay bớt một hai lần lật là đổi kết luận."),
        h3("Cách giảm thiểu"),
        bullets([
            "**Vị trí:** luôn chạy cả hai thứ tự, và chỉ tính thắng khi cả hai thứ tự đồng ý; coi các lần lật là hòa. Chỉ ngẫu nhiên hóa thứ tự sẽ giấu thiên lệch vào nhiễu thay vì loại bỏ nó.",
            "**Độ dài:** ghi trong rubric rằng độ dài không phải là chất lượng, đưa ra một ngân sách độ dài, và giữ phép kiểm tra cặp độn thêm trong lần chạy hằng đêm để xem rubric có hiệu quả không.",
            "**Tự ưu tiên:** khi có thể, dùng một judge thuộc họ model khác với hệ thống đang được kiểm thử, và trong mọi trường hợp hãy tiếp tục hiệu chuẩn với mentor; độ đồng thuận với con người là phép kiểm tra duy nhất bao quát những thiên lệch bạn chưa nghĩ tới.",
            "**Ghim judge.** Prompt và model của judge được quản lý phiên bản giống như của bộ chấm. Nâng cấp judge nghĩa là phải có một lần chạy hiệu chuẩn mới trước khi so sánh các con số của nó với con số cũ.",
        ]),

        h2("6. Đến lượt bạn: kappa, slice và cờ thiên lệch"),
        p("Viết báo cáo hiệu chuẩn mà team lẽ ra phải có: ma trận nhầm lẫn, độ đồng thuận quan sát được và kỳ vọng, và kappa tổng thể lẫn theo slice, bỏ qua nhãn bị thiếu và báo cáo trường hợp chỉ có một loại là không xác định; sau đó là cờ vị trí và cờ độ dài từ một thí nghiệm đảo thứ tự đã ghi lại. Các quy tắc chính xác nằm trong mô tả thử thách và file starter."),
        challenge("chal_coding_lle_132"),

        h2("7. Cách kiểm chứng một judge trước khi tin nó"),
        bullets([
            "**Bộ hiệu chuẩn có nhãn của con người.** Vài trăm mục từ eval set của bài 1, được mentor gán nhãn theo cùng hướng dẫn, không bao giờ đưa vào prompt của judge làm ví dụ.",
            "**Baseline người với người.** Kappa giữa hai mentor trên cùng các mục. Đó là mục tiêu thực tế và cho bạn biết bao nhiêu phần bất đồng của judge là sự mơ hồ thực sự.",
            "**Báo cáo theo slice kèm ma trận.** Kappa, n, số mục bỏ qua (nhãn bị thiếu) và ô đắt giá, theo từng slice, kèm phiên bản judge và prompt.",
            "**Lần chạy đảo thứ tự và cặp độn thêm.** Được ghi lại hằng đêm; cờ chuyển đỏ khi các quy tắc bạn đã ghi ra bị kích hoạt.",
            "**Hiệu chuẩn lại khi có thay đổi.** Model judge mới, prompt judge mới hoặc traffic dịch chuyển lớn: cần một lần chạy hiệu chuẩn mới trước khi các con số của judge được dùng lại.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Độ đồng thuận thô trên nhãn mất cân bằng.** Cách nhận ra: báo cáo ghi \"91% agreement\" và phân bố nhãn là 90/10; một judge trả lời cố định cũng sẽ đạt gần như bằng.",
            "**Tính nhãn bị thiếu là bất đồng (hoặc lặng lẽ bỏ chúng đi).** Cách nhận ra: n trong báo cáo khác với số mục và không ai giải thích được vì sao, hoặc các lần timeout của judge dồn vào một slice.",
            "**Chỉ một kappa tổng thể.** Cách nhận ra: không có bảng theo slice, và slice mà quyết định nhắm tới (đối kháng, khó) chỉ chiếm một phần nhỏ số mục.",
            "**So sánh theo cặp chỉ một thứ tự.** Cách nhận ra: ứng viên luôn được hiển thị ở cùng một vị trí, và tỷ lệ thắng của nó giảm khi ai đó đảo thứ tự.",
            "**Cùng một model làm judge và làm hệ thống đang được kiểm thử.** Cách nhận ra: config của judge và config của bộ chấm ghi cùng một model, và không có hiệu chuẩn với con người để so sánh.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Độ đồng thuận thô bao gồm phần đồng thuận mà ngẫu nhiên mang lại; Cohen's kappa = (po - pe) / (1 - pe) đo phần vượt trên đó, với nhãn bị thiếu được bỏ qua và trường hợp chỉ có một loại được báo cáo là không xác định.",
            "Đọc kappa theo slice và cạnh ma trận nhầm lẫn cùng baseline người với người; các khoảng như 0,6-0,8 chỉ là quy ước, nên hãy gắn ngưỡng với quyết định mà judge sẽ đưa ra.",
            "Judge có thiên lệch vị trí, độ dài và tự ưu tiên: ghi lại cả hai thứ tự và các cặp độn thêm, viết sẵn quy tắc gắn cờ từ trước, và giữ con người trong vòng lặp cho các nhãn hệ trọng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Cohen, J. (1960). A coefficient of agreement for nominal scales. Educational and Psychological Measurement, 20(1).",
            "Landis, J. R. and Koch, G. G. (1977). The measurement of observer agreement for categorical data. Biometrics, 33(1).",
            "McHugh, M. L. (2012). Interrater reliability: the kappa statistic. Biochemia Medica, 22(3).",
            "Zheng, L. et al. (2023). Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena (thiên lệch vị trí, độ dài và tự đề cao).",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Lấy 50 output của bất kỳ tính năng LLM nào bạn đang làm, tự gán nhãn chúng, nhờ một đồng nghiệp gán nhãn độc lập, và tính kappa giữa hai bạn trước khi tính nó cho bất kỳ judge nào. Sau đó viết ra, mỗi ý một câu, ngưỡng bạn sẽ yêu cầu và quyết định mà judge được phép đưa ra."),
    ],
});
