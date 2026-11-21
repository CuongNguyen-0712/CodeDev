// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Che dữ liệu cá nhân trước khi nó vào log và trace",
    description:
        "Một bản xuất debug các prompt của trợ lý chấm bài chứa email, số điện thoại, số căn cước công dân và họ tên đầy đủ của người học, và nó đã được chia sẻ trong một ticket hỗ trợ. Bạn sẽ học việc che dữ liệu phải diễn ra ở đâu (ngay trong tiến trình, trước khi bất cứ thứ gì được ghi log), cách tìm các định danh có cấu trúc mà không phá hỏng id khóa học và timestamp, cách khớp tên người học từ danh sách lớp bất kể chữ hoa thường và dấu tiếng Việt, vì sao bí danh nhất quán trong mỗi tài liệu giữ cho log còn hữu ích, và cách chứng minh bộ che dữ liệu hoạt động.",

    scenario: {
        role: "Kỹ sư backend phụ trách log của các tính năng AI, nền tảng học CodeDev",
        problem:
            "Để debug một khiếu nại về điểm, một kỹ sư hỗ trợ đã xuất log prompt của một ngày từ trợ lý chấm bài và đính kèm file vào một ticket trên hệ thống help desk bên ngoài. Một đồng nghiệp nhận ra file chứa toàn văn 3.412 prompt và output: tên người học trong phần đầu prompt, email và số điện thoại mà người học gõ vào tin nhắn khiếu nại, hai số căn cước công dân của một người học đã dán một biểu mẫu được scan vào comment trong code, và output của model chào người học bằng tên. Log prompt đã được ghi đầy đủ từ phiên bản đầu tiên của trợ lý, và cùng nội dung đó được đính kèm vào trace mỗi khi chế độ ghi nội dung được bật để debug.",
    },

    content: [
        h2("1. Sự cố: một bản xuất debug đầy thông tin con người"),
        p("Log prompt được thêm vào ngay ngày đầu tiên của trợ lý chấm bài, khi nó được năm người kiểm thử nội bộ sử dụng, và chưa bao giờ thay đổi. Đây là một dòng của bản xuất (tên và số ở đây là bịa):"),
        code("json", `
{"ts":"2026-10-21T14:02:11.204Z","trace":"4bf92f3577b34da6a3ce929d0e0e4736","sub":"sub-202610211402",
 "prompt":"Grade the submission of Nguyễn Văn An (an.nguyen@gmail.com). Appeal: please call me on 0912 345 678, my CCCD is 079203001234 ...",
 "output":"Hi Nguyen Van An, your query is correct for 4 of 5 tests ..."}`, "prompt-log export, one line"),
        p("Không thứ gì trong dòng này cần thiết để debug một lỗi chấm bài. Rubric, code của bài nộp, verdict, phiên bản prompt và trace id thì cần; người học là ai thì không. Một khi file như thế này tồn tại, nó sẽ bị sao chép: vào ticket, chat, laptop và bản sao lưu, những nơi không có bất kỳ cơ chế kiểm soát truy cập nào của database production."),

        h2("2. Đọc bằng chứng: có bao nhiêu dữ liệu đã lọt ra ngoài?"),
        p("Trước khi sửa phần ghi, hãy đo thiệt hại. Vài phép đếm `grep` trên log đã lưu cho thấy những loại dữ liệu cá nhân nào xuất hiện và tần suất ra sao:"),
        code("bash", `
# emails, Vietnamese mobile numbers, 12-digit runs, per day of logs
grep -oE '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)+' prompts-2026-10-21.jsonl | wc -l     # 2,977
grep -oE '(\\+84|0)([ .]?[0-9]){9}' prompts-2026-10-21.jsonl | wc -l                             # 412
grep -oE '[0-9]{12}' prompts-2026-10-21.jsonl | wc -l                                          # 3,431 (!)`, "terminal"),
        p("Con số cuối quá cao để là số căn cước. Nhìn vào các kết quả khớp, gần như tất cả là các chữ số bên trong submission id như `sub-202610211402` - một ngày giờ - và bên trong id khóa học. Một quy tắc che quá lỏng sẽ xóa sạch chính những id mà kỹ sư cần để tìm lại bài nộp. Vì vậy bằng chứng đưa ra cùng lúc hai yêu cầu: bắt được dữ liệu cá nhân, và để nguyên các định danh và timestamp của nền tảng."),

        h2("3. Ý tưởng cốt lõi: che tại nguồn, giữ nguyên cấu trúc"),
        h3("Ở đâu: trước khi dữ liệu rời khỏi tiến trình"),
        p("Việc che dữ liệu thuộc về code ghi dòng log hoặc đặt attribute cho span, không phải kho log sau đó. Một khi prompt đã tới pipeline log, nó đã bị sao chép vào buffer, agent và có thể cả một dịch vụ bên thứ ba. Che dữ liệu muộn hơn trong một collector là một lớp thứ hai hữu ích (ví dụ bản phân phối contrib của OpenTelemetry Collector có một redaction processor), nhưng nó không thể là lớp duy nhất. Database production giữ bài nộp gốc dưới các quy tắc truy cập riêng của nó; log nhận bản đã che."),
        h3("Cái gì: bốn loại dữ liệu cá nhân, hai loại quy tắc"),
        bullets([
            "**Định danh có cấu trúc** có hình dạng nhận ra được: email, số điện thoại (ở Việt Nam là `+84` hoặc `0` theo sau bởi chín chữ số, thường được nhóm bằng dấu cách hoặc dấu chấm), và số căn cước công dân 12 chữ số. Một pattern tìm được chúng.",
            "**Tên** không có hình dạng. Nhận diện tên đa dụng trên văn bản tự do không đáng tin cậy, nhất là với tên tiếng Việt ngắn. Nhưng nền tảng biết người học và người review của một khóa học là ai, nên nó có thể tìm **những** cái tên đó: tra cứu theo danh sách lớp. Nó sẽ không bắt được một cái tên nó không biết, và giới hạn đó nên được ghi lại.",
        ]),
        p("Một pattern cũng cần nói rõ những gì **không** được chạm vào một kết quả khớp. Một dãy 12 chữ số đứng sau `sub-` hoặc `course_` là một phần của id. Yêu cầu không có chữ cái, chữ số, `_` hay `-` ngay trước hoặc sau kết quả khớp sẽ giữ nguyên các id đó. Cẩn thận với `\\b`: nó là ranh giới giữa ký tự từ (chữ cái, chữ số, `_`) và mọi thứ khác, nên nó coi `-` là ranh giới và che mất các chữ số của `sub-202610211402`."),
        h3("Tên: chữ hoa thường và dấu"),
        p("Người học gõ tên mình theo nhiều cách: `Nguyễn Văn An`, `NGUYEN VAN AN`, `nguyen van an`. Hãy so sánh tên ở dạng đã quy về: phân rã bằng `normalize(\"NFD\")`, thao tác tách một chữ như `ễ` thành `e` cộng các dấu kết hợp, xóa các dấu kết hợp (U+0300 đến U+036F), ánh xạ `đ` thành `d` (nó là một chữ cái riêng, không phải `d` có dấu, nên NFD không tách nó), và chuyển chữ thường. Một phép kiểm tra nguyên từ trên văn bản đã quy về ngăn `Lê An` khớp bên trong `Lê Anh`."),
        code("typescript", `
const fold = (s: string) =>
    s.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

fold("Nguyễn Văn An");      // "nguyen van an"
fold("ĐẶNG THU HÀ");        // "dang thu ha"
fold("Lê Anh").startsWith(fold("Lê An"));   // true - which is why the next character must be checked`, "fold.ts"),
        p("Nếu văn bản ở dạng NFC (ký tự dựng sẵn, là dạng mà trình duyệt và hầu hết API tạo ra), mỗi ký tự quy về đúng một ký tự, nên một vị trí trong văn bản đã quy về cũng là vị trí đó trong văn bản gốc. Điều này cho phép bạn tìm trên văn bản đã quy về và cắt trên văn bản gốc. Văn bản ở dạng NFD sẽ phá vỡ điều này, nên hãy chuẩn hóa input về NFC trước nếu nó có thể đến từ nơi khác."),
        h3("Như thế nào: bí danh nhất quán, đếm theo loại"),
        p("Thay mọi thứ bằng `[REDACTED]` làm log an toàn nhưng vô dụng: bạn không còn thấy được model đã lặp lại email của người học trong output, hay hai khiếu nại đến từ cùng một số điện thoại. Một **bí danh cho mỗi giá trị trong một tài liệu** giữ được cấu trúc đó: email khác biệt đầu tiên thành `[EMAIL_1]`, email thứ hai thành `[EMAIL_2]`, và mọi lần xuất hiện sau đó của email đầu tiên lại là `[EMAIL_1]`. Việc đánh số bắt đầu lại ở mỗi tài liệu, nên các placeholder không thể được nối qua các trace để tạo thành một hồ sơ."),
        p("Đếm số lần thay thế theo từng loại cho bộ che dữ liệu một cơ chế giám sát riêng. Một tính năng có số `EMAIL` tăng vọt từ gần không lên hàng trăm mỗi ngày đã bắt đầu đưa dữ liệu mới vào prompt; một con số rơi về không ở mọi tính năng sau một lần deploy thường có nghĩa là bộ che dữ liệu đã hỏng."),
        callout("warning", "Khi che dữ liệu là công cụ sai",
            "Đừng hash email hay số điện thoại rồi gọi đó là ẩn danh: tập giá trị có thể có đủ nhỏ để một hash không có salt bị đảo ngược bằng cách hash một danh sách ứng viên, và ngay cả hash có key vẫn là một định danh ổn định liên kết các bản ghi. Đừng nhờ model tự xóa dữ liệu cá nhân khỏi prompt của chính nó: việc đó không đáng tin cậy và dữ liệu đã được gửi đi. Và đừng che dữ liệu mà tính năng cần: nếu bộ chấm phải gọi người học bằng tên, hãy chèn tên sau lời gọi model, vào thông điệp cuối cùng, và giữ nó ngoài prompt và log."),

        challenge("chal_quiz_lle_231"),

        h2("4. Ví dụ minh họa: thêm một loại với cùng kỹ thuật"),
        p("Log của API gateway trên CodeDev cũng chứa địa chỉ IP của client, cũng là dữ liệu cá nhân. Bộ che cho chúng cho thấy ba phần mà mọi loại đều cần: một pattern với các ký tự lân cận được nêu rõ, một key định nghĩa \"cùng một giá trị\", và việc đánh số theo thứ tự xuất hiện lần đầu."),
        code("typescript", `
// IPv4 addresses: four numbers 0-255 separated by dots, not part of a longer number or version string
const IPV4 = /(?<![\\d.])(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)(?![\\d.])/g;

function redactIps(text: string): { text: string; count: number } {
    const numbers = new Map<string, number>();          // key -> pseudonym number
    let count = 0;
    const out = text.replace(IPV4, (ip) => {
        const key = ip;                                    // the key defines "the same value" (emails: lowercase)
        if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
        count++;
        return \`[IP_\${numbers.get(key)}]\`;
    });
    return { text: out, count };
}

redactIps("GET /courses from 10.0.0.1, retry from 10.0.0.1, then 172.16.4.20 (client v1.2.3.4.5)");
// { text: "GET /courses from [IP_1], retry from [IP_1], then [IP_2] (client v1.2.3.4.5)", count: 3 }`, "redactIps.ts"),
        p("Chuỗi phiên bản `1.2.3.4.5` được giữ nguyên vì lookahead từ chối một kết quả khớp có dấu chấm hoặc chữ số theo sau. Mọi quy tắc che dữ liệu nên đi kèm một ví dụ phủ định như vậy trong các bài kiểm thử của nó."),
        h3("Thứ tự quan trọng"),
        p("Khi nhiều loại chạy trên cùng một văn bản, hãy chạy chúng theo thứ tự mà một loại chạy trước không thể bị loại chạy sau làm hỏng: email trước (một email có thể chứa chữ số và những từ giống tên), rồi đến số căn cước 12 chữ số, rồi số điện thoại (để mười chữ số đầu của một số căn cước không bao giờ bị nhầm là số điện thoại), rồi đến tên. Mỗi bước làm việc trên văn bản mà bước trước để lại, và các placeholder như `[EMAIL_1]` không chứa gì mà các pattern sau khớp được."),

        h2("5. Viết bộ che dữ liệu"),
        p("Viết hàm mà logger prompt và wrapper tracing từ bài 2.2 gọi trước khi bất cứ thứ gì được ghi: email, số căn cước, số điện thoại Việt Nam và tên trong danh sách lớp, với bí danh nhất quán, số đếm theo loại, và không có dương tính giả trên id và timestamp của nền tảng."),
        challenge("chal_coding_lle_232"),

        h2("6. Cách kiểm chứng một bộ che dữ liệu"),
        bullets([
            "**Fixture dương tính và âm tính.** Với mỗi loại, một file gồm các dòng phải bị che (mọi định dạng số điện thoại, tên viết hoa, tên không dấu) và một file phải trả về nguyên vẹn (id khóa học, submission id, timestamp ISO, epoch tính bằng mili giây, chuỗi phiên bản). Cả hai chạy trong CI.",
            "**Một người học canary.** Tạo một người học thử nghiệm trên staging với tên, email và số điện thoại độc nhất, cho họ nộp bài và khiếu nại, rồi tìm ba giá trị đó trong mọi kho log và kho trace. Bất kỳ kết quả nào tìm thấy cũng là một lần rò rỉ, và việc tìm kiếm này có thể chạy theo lịch.",
            "**Quét mẫu log thật.** Chạy các pattern ở mục 2 trên một ngày log đã che: số email và số điện thoại phải bằng không, và mọi dãy 12 chữ số còn lại phải là một phần của một id.",
            "**Theo dõi các con số đếm.** Xuất số đếm theo loại thành một metric (gắn label theo tính năng) và cảnh báo khi có thay đổi đột ngột theo cả hai chiều.",
            "**Kiểm tra cả output.** Output của model lặp lại những gì có trong prompt; bộ che dữ liệu phải chạy trên cả hai.",
        ]),

        h2("7. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**`\\b` bao quanh pattern chữ số.** Cách nhận ra: submission id như `sub-[NATIONAL_ID]` trong log, và kỹ sư không còn tìm được bài nộp từ một dòng log.",
            "**Che trong kho log thay vì tại nguồn.** Cách nhận ra: văn bản thô vẫn thấy được trong buffer của agent, trong hàng đợi hoặc trong một dịch vụ bên thứ ba trước bước che.",
            "**Khớp tên chính xác.** Cách nhận ra: `Nguyễn Văn An` bị che, còn `NGUYEN VAN AN` trong cùng log thì không. Hãy kiểm thử với dạng đã quy về và dạng viết hoa của mọi tên trong danh sách lớp.",
            "**Một placeholder cho mọi thứ, hoặc bí danh toàn cục.** `[REDACTED]` ở khắp nơi che mất cấu trúc bạn cần để debug; một bí danh giữ nguyên qua mọi tài liệu là một user id dưới một cái tên khác. Cách nhận ra: cùng một `[EMAIL_7]` xuất hiện trong trace của những ngày khác nhau.",
            "**Chỉ che prompt, không che output.** Cách nhận ra: những lời chào như \"Hi Nguyen Van An\" trong trường output của những log mà ngoài ra đều sạch.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Che dữ liệu ngay trong tiến trình, trước khi prompt hoặc output được ghi log hay gắn vào span; chỉ giữ bản gốc ở nơi tính năng cần, dưới các quy tắc truy cập riêng của nó.",
            "Dùng pattern với ký tự lân cận được nêu rõ cho email, số điện thoại và số căn cước, danh sách lớp với việc quy về chữ thường và bỏ dấu cho tên, và fixture âm tính chứng minh id và timestamp được giữ nguyên.",
            "Thay giá trị bằng bí danh nhất quán trong một tài liệu và đặt lại giữa các tài liệu, và đếm số lần thay thế theo loại để giám sát chính bộ che dữ liệu.",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thu thập 50 dòng log thật từ một dự án của bạn (hoặc tự tạo), viết các file fixture dương tính và âm tính ở mục 6, và chạy bộ che dữ liệu của bạn trên chúng trong một bài kiểm thử. Sau đó thêm một loại nữa mà log của bạn chứa - địa chỉ IP, số tài khoản ngân hàng, hoặc mã số sinh viên của một trường đại học đối tác - với key riêng và một ví dụ phủ định."),
    ],
});
