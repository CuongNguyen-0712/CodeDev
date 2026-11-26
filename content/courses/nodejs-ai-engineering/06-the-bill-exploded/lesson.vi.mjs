// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Hóa đơn tăng vọt: retry không giới hạn & ngữ cảnh không ai đo",
    description:
        "Hai ngày sau release 2026.10.23-1, dashboard của provider cho tính năng gợi ý AI trên CodeDev cho thấy số input token mỗi ngày nhiều hơn khoảng 40 lần, trong khi người học bấm Gợi ý vẫn nhiều như trước. Hãy xử lý sự cố như một kỹ sư trực: đọc dashboard usage, log của hint service, log prompt và diff của release, lập giả thuyết, loại trừ khả năng đổi giá và traffic tăng đột biến, chọn một cách sửa đặt giới hạn cho cả số lời gọi lẫn kích thước của mỗi lời gọi, và chứng minh nó bằng một bài kiểm thử hồi quy đếm số lời gọi và token.",

    scenario: {
        role: "Lập trình viên backend đang trực cho tính năng gợi ý AI trên CodeDev",
        problem:
            "Chủ nhật, 10:20. Team tài chính chuyển tiếp một email tự động từ provider của model: dự án codedev-hints đã dùng hơn 80% ngân sách tháng, vào ngày 25 của tháng. Usage hôm qua bằng khoảng 40 lần một ngày bình thường. Trên nền tảng không có gì trông sai: nút Gợi ý hoạt động, gợi ý vẫn về, không cảnh báo nào kêu. Thay đổi duy nhất của hint service trong tuần này là release 2026.10.23-1, mang theo PR #611 \"hint: give the model the whole repo for better hints; retry until the JSON is valid\".",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là tình huống của cả khóa học: cách phổ biến nhất khiến một tính năng LLM trục trặc trên production không phải là một câu trả lời sai, mà là một tính năng trông vẫn đúng nhưng lặng lẽ tốn gấp nhiều lần mức đáng ra phải tốn. Không kỹ sư trực nào bị gọi, vì tính năng vẫn chạy. Tín hiệu đầu tiên là một email về ngân sách, và đến lúc đó thì tiền đã tiêu rồi."),
        p("Đây là thay đổi được đưa lên production sáng thứ Sáu. Hãy đọc nó theo cách người review đã đọc, như một cải tiến về chất lượng:"),
        code("typescript", `
// hints/hintFor.ts (release 2026.10.23-1)
export async function hintFor(submission: Submission, failure: Failure): Promise<Hint> {
  const context = await repo.readAllFiles(submission.repoId);   // more context, better hints
  const messages = hintMessages(failure, context);
  let reply = await llm.complete(messages);
  let valid = isValidHint(reply);
  const retry = async () => { reply = await llm.complete(messages); valid = isValidHint(reply); };
  while (!valid) await retry();
  return JSON.parse(reply) as Hint;
}`, "hintFor.ts"),
        p("Trước khi thay đổi bất cứ thứ gì, hãy thu thập bằng chứng và chứng minh điều gì đang xảy ra. Khi đang trực, một cách sửa mà bạn không giải thích được chỉ là một phỏng đoán, và bằng chứng cũng cho bạn biết làm sao để biết cách sửa đã có tác dụng."),

        h2("2. Bộ bằng chứng"),
        p("Bốn mảnh bằng chứng được thu thập trong nửa giờ đầu. Bài trắc nghiệm bên dưới gọi chúng theo chữ cái."),
        h3("A. Dashboard usage của provider và metric của chính ứng dụng"),
        code("text", `
provider dashboard, project codedev-hints, per day (UTC)
date    requests  input tokens  output tokens
10-21      3,105     2,151,900        611,400
10-22      2,987     2,069,500        590,200
10-23      3,688    81,904,700      1,281,600     <- release 2026.10.23-1 at 09:00
10-24      3,702    82,377,900      1,296,400
Billing page: "Price list in effect since 2026-07-01. No price changes scheduled."

CodeDev app metrics, POST /hints (Hint button clicks), per day
10-21  3,044    10-22  2,961    10-23  3,018    10-24  2,990`, "provider dashboard + Grafana, Sunday 10:30"),
        h3("B. Log của hint service, một request gợi ý"),
        code("text", `
09:41:02.118 hint req=h_7f3a lesson=lab-cart-api attempt=1  status=200 input_tokens=118412 output_tokens=1024 finish=length validation=invalid_json
09:41:09.870 hint req=h_7f3a lesson=lab-cart-api attempt=2  status=200 input_tokens=118412 output_tokens=1024 finish=length validation=invalid_json
09:41:17.502 hint req=h_7f3a lesson=lab-cart-api attempt=3  status=200 input_tokens=118412 output_tokens=1024 finish=length validation=invalid_json
09:41:25.233 hint req=h_7f3a lesson=lab-cart-api attempt=4  status=200 input_tokens=118412 output_tokens=1024 finish=length validation=invalid_json
09:41:32.004 web  POST /hints req=h_7f3a client closed the connection after 30 s
...
09:44:31.044 hint req=h_7f3a lesson=lab-cart-api attempt=27 status=200 input_tokens=118412 output_tokens=1024 finish=length validation=invalid_json
09:44:38.611 hint req=h_7f3a lesson=lab-cart-api attempt=28 status=429 error=rate_limit_exceeded (tokens per minute)
09:44:38.613 hint req=h_7f3a -> 500 Internal Server Error`, "hint service, Friday, filtered by req=h_7f3a"),
        h3("C. Log prompt của một lời gọi"),
        code("text", `
request h_7f3a attempt=1 model=hint-default max_output_tokens=1024
system  "You are the CodeDev hint assistant..."      310 tokens
user    <file package-lock.json>                 41,200 tokens
user    <file dist/bundle.js>                    38,900 tokens
user    <file README.md>                          1,500 tokens
...     214 more <file ...> messages             35,604 tokens
user    <file tests/cart.test.ts>                   640 tokens
user    Failing test: cart total > applies...       258 tokens
total input: 118,412 tokens
output (stopped at 1024 tokens): {"level": 2, "hint": "Looking at package-lock.json, dist/bundle.js and src/catalog.ts, your cart depends on ...`, "prompt log (sampled 1%), learner code redacted"),
        h3("D. Diff của release"),
        code("text", `
 export async function hintFor(submission: Submission, failure: Failure): Promise<Hint> {
-  const context = await repo.readFiles(submission.repoId, [failure.testFile, ...failure.imports]);
+  const context = await repo.readAllFiles(submission.repoId);   // more context, better hints
   const messages = hintMessages(failure, context);
-  const reply = await llm.complete(messages);
-  return parseHintOrFallback(reply);
+  let reply = await llm.complete(messages);
+  let valid = isValidHint(reply);
+  const retry = async () => { reply = await llm.complete(messages); valid = isValidHint(reply); };
+  while (!valid) await retry();
+  return JSON.parse(reply) as Hint;
 }`, "PR #611 \"hint: give the model the whole repo for better hints; retry until the JSON is valid\""),

        h2("3. Đọc bằng chứng"),
        p("Hãy đọc mỗi mảnh để xem nó **cho thấy** gì, và làm phép tính trước khi hình thành ý kiến. Viết một dòng cho mỗi mảnh:"),
        bullets([
            "**A**: chia số token cho số request. Trước release, khoảng 700 input token mỗi request tới provider; sau đó, khoảng 22.000. Số request tăng khoảng một phần tư. Hóa đơn chủ yếu là do lời gọi **lớn hơn**, cộng thêm một số lời gọi **thừa**. Số lượt bấm Gợi ý trên nền tảng không đổi.",
            "**B**: một lượt bấm Gợi ý thành 27 lời gọi thành công và một lỗi 429, trong ba phút rưỡi. Mọi lời gọi có cùng kích thước input, mọi câu trả lời dừng ở giới hạn output (`finish=length`) và không qua được validate. Người học rời đi sau 30 s; vòng lặp thì không.",
            "**C**: 118.412 token là toàn bộ repository của một bài lab. Hai file mà không gợi ý nào cần tới, lock file và output của build, chiếm khoảng 68% trong đó. Câu trả lời mở đầu bằng việc nói về những file đó và hết output token trước khi JSON được đóng lại.",
            "**D** thay đổi hai thứ cùng lúc: thứ được đưa vào ngữ cảnh (mọi file thay vì bài kiểm thử thất bại và các import của nó) và điều xảy ra sau một câu trả lời không hợp lệ (hỏi lại y nguyên câu hỏi, không giới hạn, thay vì dùng fallback).",
        ]),
        callout("info", "Phần lớn lượt bấm vẫn ổn",
            "Các thử thách một file có repository nhỏ: prompt của chúng vẫn ở mức vài nghìn token và phần lớn câu trả lời hợp lệ ngay ở lời gọi đầu tiên. Thiệt hại đến từ số ít các bài lab có repository thật. Đó là lý do không có gì trông hỏng: gợi ý của người học trung bình vẫn chạy, và các số trung bình trên nền tảng đã che mất phần đuôi đắt đỏ. Hãy luôn nhìn vào những request lớn nhất, đừng chỉ nhìn giá trị trung bình."),

        h2("4. Giả thuyết: một vòng lặp nhân các lời gọi đắt nhất lên"),
        p("Xếp các dữ kiện theo thứ tự, bạn có một chuỗi:"),
        numbered([
            "PR #611 gửi cả repository. Với một bài lab, đó là khoảng 118k input token thay vì khoảng 700.",
            "Với ngần ấy text không liên quan, câu trả lời của model lan man sang lock file và bundle rồi chạm giới hạn output trước khi JSON được đóng lại (C).",
            "Câu trả lời không hợp lệ, nên vòng lặp while gửi lại **y nguyên** các message đó (D). Cùng input, cùng giới hạn, cùng kiểu câu trả lời bị cắt cụt (B).",
            "Mỗi vòng lại trả tiền cho cả repository. Vòng lặp chỉ kết thúc khi rate limit của provider trả về 429, hoặc khi một câu trả lời tình cờ hợp lệ.",
        ]),
        p("Một giả thuyết tốt giải thích được **toàn bộ** bằng chứng: cú nhảy về số token mỗi request và cú nhảy nhỏ hơn về số request (A), các lần thử giống hệt nhau lặp đi lặp lại (B), kích thước và nội dung của prompt (C) và thời điểm của release (D). Giả thuyết này làm được, và nó còn nói rõ vì sao cần cả hai nửa của thay đổi thì mới có thiệt hại: ngữ cảnh lớn khiến câu trả lời không hợp lệ và mỗi lời gọi đắt lên; vòng lặp khiến lời gọi đắt đó xảy ra hàng chục lần."),
        h3("Loại trừ những giả thuyết sai nhưng hấp dẫn"),
        bullets([
            "**\"Provider đã tăng giá.\"** A đếm token, và số token tăng khoảng 40 lần; trang thanh toán nói bảng giá không đổi từ tháng Bảy. Một lần đổi giá sẽ khiến cùng số token đó tốn nhiều tiền hơn, chứ không tạo ra thêm token.",
            "**\"Traffic tăng đột biến: nhiều người học bấm Gợi ý hơn.\"** POST /hints vẫn ở mức khoảng 3.000 mỗi ngày. Số lời gọi model nhiều hơn số lượt bấm nghĩa là các lời gọi thừa đến từ bên trong service.",
            "**\"Model viết JSON kém đi.\"** Gợi ý cho thử thách một file vẫn hợp lệ ở tỷ lệ thường thấy, và các câu trả lời không hợp lệ trong B đều dừng ở `finish=length`: chúng bị cắt cụt, không phải sai định dạng.",
        ]),

        h2("5. Chọn cách sửa"),
        p("Hãy viết ra những gì cách sửa phải bảo đảm, dựa trên bằng chứng và trên mục đích của tính năng, trước khi viết code:"),
        bullets([
            "Một lượt bấm Gợi ý gây ra một số lời gọi model **có giới hạn**, bất kể model trả lời gì.",
            "Mỗi lời gọi có kích thước **có giới hạn**: ngữ cảnh bị giới hạn bởi một ngân sách token, không phải bởi kích thước repository của người học.",
            "Ngữ cảnh vẫn chứa những gì một gợi ý tốt cần: bài kiểm thử thất bại và code mà nó chạy qua.",
            "Một câu trả lời không hợp lệ nhận một lần sửa rẻ, rồi đến fallback; người học luôn có thứ gì đó để đọc.",
        ]),
        p("Giờ hãy thử từng phương án với danh sách này, không chỉ với tiêu chí \"hóa đơn giảm xuống\":"),
        bullets([
            "**Revert release.** Khôi phục ngay mức chi phí cũ. Đây là nước đi đầu tiên đúng đắn nếu cách sửa cần hơn một giờ, và nó mua thêm thời gian: revert, rồi sửa tiếp trên code mới kèm một bài kiểm thử.",
            "**Giới hạn vòng lặp ở 3 lần thử lại, giữ nguyên ngữ cảnh.** Bỏ được vòng lặp vô tận, nhưng mỗi gợi ý của bài lab vẫn tạo bốn lời gọi khoảng 118k token, và prompt y nguyên đó cứ nhận cùng một câu trả lời bị cắt cụt, nên tất cả đều kết thúc ở fallback. Không đạt yêu cầu 2 và 4.",
            "**Giữ cả repository nhưng cắt nó ở mức ngân sách.** Kích thước tốt hơn, nội dung sai: các file đến theo thứ tự trong repository, nên ngân sách bị `package-lock.json` lấp đầy trước khi tới được file kiểm thử. Không đạt yêu cầu 3.",
            "**Nâng giới hạn output để JSON vừa.** Chỉ chữa một triệu chứng: câu trả lời có thể đóng lại được, nhưng mọi lời gọi vẫn mang theo cả repository. Không đạt yêu cầu 2.",
            "**Một trần chi tiêu hoặc một cảnh báo ngân sách ở phía provider.** Cần thiết như một lưới an toàn, không phải một cách sửa: nó biến sự cố tiếp theo thành một lần tính năng ngừng hoạt động thay vì một hóa đơn.",
        ]),
        p("Cách sửa đáp ứng cả bốn yêu cầu: một bộ dựng ngữ cảnh chỉ giữ file của bài kiểm thử thất bại và các file mà nó import, trong một ngân sách token, cùng vòng lặp sửa-rồi-fallback có giới hạn từ bài 2.1. Bạn sẽ thực hiện thay đổi đó trong thử thách bên dưới."),
        challenge("chal_quiz_nae_231"),

        h2("6. Thử thách: sửa hint service trên một model giả"),
        p("File của thử thách chứa hint service đúng như khi nó được đưa lên production trong PR #611 và một model giả. Không gì gọi tới một LLM thật:"),
        bullets([
            "**Repository là dữ liệu.** Mỗi file có một đường dẫn, kích thước tính bằng token (theo cách tokenizer của provider đếm) và các đường dẫn mà nó import. Bài kiểm thử thất bại cho biết tên file kiểm thử của nó.",
            "**Model giả** trả lời bằng các text theo kịch bản và lặp lại text cuối cùng khi hết kịch bản, giống cách cùng một prompt cứ nhận cùng một câu trả lời bị cắt cụt trong B. Giống một trần chi tiêu, nó từ chối mọi lời gọi sau lời gọi thứ 50.",
            "**Test runner** in ra các file trong ngữ cảnh, các lời gọi đã thực hiện, tổng số token đã gửi và kết quả cuối cùng.",
        ]),
        p("Hãy chạy code khởi đầu trước và đọc output của nó cho repository lớn: bạn sẽ thấy sự cố dưới dạng những con số, cùng bằng chứng như A và B. Sau đó thực hiện thay đổi và chạy lại."),
        challenge("chal_coding_nae_232"),

        h2("7. Cách kiểm chứng cách sửa"),
        p("\"Gợi ý trông ổn trên staging\" không phải là kiểm chứng: code đã lên production cũng tạo ra gợi ý cho phần lớn người học. Hãy kiểm chứng từng yêu cầu bằng một thứ biết đếm:"),
        bullets([
            "**Một bài kiểm thử hồi quy đếm số lời gọi và token.** Một repository fixture 300 file, một model giả luôn trả về câu trả lời bị cắt cụt từ C, và các assertion về số lời gọi, số token của lời gọi đầu tiên, tổng số token và kết quả fallback. Nó thất bại trên PR #611, nó thất bại trên một cách sửa chỉ giới hạn vòng lặp, và nó thất bại trên một cách sửa chỉ cắt bớt ngữ cảnh.",
            "**Phát lại h_7f3a trên staging.** Cùng bài nộp và bài kiểm thử thất bại đó giờ tạo ra một ngữ cảnh vài nghìn token và nhiều nhất ba lời gọi.",
            "**Dashboard sau khi deploy.** Số input token mỗi ngày quay về gần 2 triệu, số request tới provider mỗi ngày sát với số POST /hints mỗi ngày (cao hơn vài phần trăm, do các lần sửa), và không request gợi ý nào có nhiều input token hơn mức ngân sách cho phép.",
            "**Một cảnh báo chi phí lẽ ra đã bắt được nó hôm thứ Sáu.** Sự cố đã chạy hai ngày trước khi có ai nhìn vào. Xem phần tự luyện tập bên dưới.",
        ]),
        code("typescript", `
// hintFor.test.ts (Vitest), with the fake model from lesson 4.3
test("a model that never returns valid JSON costs at most 3 small calls", async () => {
  const llm = fakeLlm({ script: [TRUNCATED_ANSWER] });          // repeats the last answer
  const result = await hintFor(labFixture.submission, labFixture.failure, { llm });

  expect(llm.calls).toHaveLength(3);                             // 1 hint + 2 repairs
  expect(llm.calls[0].inputTokens).toBeLessThanOrEqual(8_000 + 600);
  expect(llm.totalInputTokens()).toBeLessThan(10_000);
  expect(result.source).toBe("fallback");
});`, "hintFor.test.ts"),

        h2("8. Lỗi thường gặp trong một sự cố chi phí"),
        bullets([
            "**Nhìn vào tổng mà không nhìn vào tỷ lệ.** \"Hóa đơn gấp 40 lần\" không cho bạn biết nên tìm lời gọi nhiều hơn hay lời gọi lớn hơn. Cách nhận ra: chưa ai chia số token cho số request, hay số request cho số hành động của người dùng.",
            "**Đổ lỗi cho nhà cung cấp hoặc người dùng trước tiên.** Giá và traffic là những phỏng đoán đầu tiên trong mọi sự cố chi phí. Cách nhận ra: nhận định đó không được đối chiếu với số token và metric request của chính ứng dụng.",
            "**Chỉ sửa một nửa.** Một vòng lặp có giới hạn với ngữ cảnh khổng lồ, hay một ngữ cảnh nhỏ với vòng lặp không giới hạn, cả hai đều vẫn không đạt. Cách nhận ra: bài kiểm thử của cách sửa kiểm tra số lời gọi hoặc số token, không phải cả hai.",
            "**Đo ngữ cảnh bằng số file hoặc số ký tự.** Ngân sách tính bằng token vì đó là thứ bị tính tiền và là thứ lấp đầy context window. Cách nhận ra: một giới hạn kiểu \"nhiều nhất 20 file\" mà không có số token.",
            "**Không có cảnh báo về chi phí trên mỗi hành động.** Trần chi tiêu bắt được sự cố vào cuối tháng. Cách nhận ra: không có metric về số token trên mỗi request gợi ý, và không có cảnh báo khi nó thay đổi.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Đọc một sự cố chi phí bằng các tỷ lệ: số token trên mỗi request tới provider, số request tới provider trên mỗi hành động của người dùng. Chúng tách lời gọi lớn hơn khỏi lời gọi nhiều hơn, và loại trừ việc đổi giá cùng traffic tăng đột biến bằng chính bằng chứng bạn đã có.",
            "Retry không giới hạn nhân các lời gọi đắt nhất lên, và một ngữ cảnh không ai đo khiến mọi lời gọi đắt lên và câu trả lời tệ đi. Cách sửa đặt giới hạn cho cả hai: một ngữ cảnh liên quan trong một ngân sách token, và một lần sửa có giới hạn kèm fallback.",
            "Chứng minh nó bằng một bài kiểm thử hồi quy đếm số lời gọi và token trên một model giả, và giữ một cảnh báo chi phí về số token trên mỗi hành động để sự cố tiếp theo bị bắt sau vài giờ, không phải vào cuối tháng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP Top 10 for Large Language Model Applications: unbounded consumption - owasp.org/www-project-top-10-for-large-language-model-applications",
            "JSON Schema: Understanding JSON Schema - json-schema.org/understanding-json-schema",
            "Tài liệu của provider bạn dùng về báo cáo usage, ngân sách và hạn mức chi tiêu, và cách nó đếm token (kiểm tra phiên bản hiện hành)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết ghi chú sự cố và một quy tắc cảnh báo chi phí",
            "Viết ghi chú sự cố như cách bạn sẽ đăng lên kênh sự cố, tối đa mười dòng: chuyện gì đã xảy ra và trong bao lâu, tác động tính bằng token (và bằng tiền, theo bảng giá hiện hành của provider bạn dùng), nguyên nhân gốc trong một câu, vì sao review và giám sát không bắt được nó, cách sửa, cách nó được kiểm chứng, và hai việc cần làm tiếp. Mọi nhận định nên chỉ vào một mảnh bằng chứng, từ A đến D. Sau đó viết một quy tắc cảnh báo chi phí lẽ ra đã kêu hôm thứ Sáu, ví dụ dựa trên số input token mỗi request gợi ý, số lời gọi provider trên mỗi POST /hints, hoặc số input token mỗi giờ so với cùng giờ tuần trước, kèm ngưỡng của nó và người trực nào sẽ được gọi."),
    ],
});
