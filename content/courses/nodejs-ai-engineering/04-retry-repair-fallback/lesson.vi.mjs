// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Retry, sửa & fallback khi output sai schema",
    description:
        "Từ khi phép kiểm tra schema cho gợi ý chạy thật, khoảng 1 trong 20 request gợi ý kết thúc bằng \"Không thể tạo gợi ý\". Bạn sẽ học cách xếp lỗi của LLM vào ba loại - lỗi tạm thời thì thử lại với backoff, lỗi vĩnh viễn thì không bao giờ thử lại, và output sai schema thì sửa bằng một request nhỏ chỉ mang câu trả lời hỏng cùng các lỗi của trình validate - và cách kết thúc mọi đường đi bằng một fallback mà trang bài học render được, đồng thời đếm số lời gọi và token mà mỗi gợi ý tiêu tốn.",

    scenario: {
        role: "Lập trình viên backend của tính năng gợi ý AI trên CodeDev",
        problem:
            "Bài 1.3 đã đặt một phép kiểm tra schema trước gợi ý AI, và trang bài học không còn crash vì thiếu một field. Thay vào đó, khoảng 5% lượt bấm Gợi ý giờ kết thúc bằng \"Không thể tạo gợi ý, vui lòng thử lại\". Ticket hỗ trợ #3127 yêu cầu sửa trước khi lớp tiếp theo bắt đầu. Một pull request đã mở sẵn: nó bọc lời gọi model trong một vòng lặp thử lại mọi lỗi tối đa năm lần. Trước khi nó được merge, bạn được nhờ xem các lỗi đó thực sự là gì và mỗi lần thử lại sẽ tốn bao nhiêu.",
    },

    content: [
        h2("1. Sự cố: một thông báo lỗi cho bốn loại lỗi khác nhau"),
        p("Đây là route gợi ý đang chạy hôm nay. Nó gọi model một lần qua gateway từ bài 1.1, kiểm tra câu trả lời bằng trình validate từ bài 1.3, và biến mọi thứ trục trặc thành cùng một lỗi:"),
        code("typescript", `
// hints/hintRoute.ts (current)
export async function postHint(req: HintRequest): Promise<HintResponse> {
  try {
    const reply = await llm.complete(hintMessages(req));
    const errors = validateHint(reply.text);
    if (errors.length > 0) throw new Error(\`invalid hint: \${errors.join("; ")}\`);
    return { ok: true, hint: JSON.parse(reply.text) };
  } catch (err) {
    log.warn("hint failed", { req: req.id, err: String(err) });
    return { ok: false, message: "Could not generate a hint, please try again" };
  }
}`, "hintRoute.ts"),
        p("Và đây là pull request muốn giải quyết ticket:"),
        code("typescript", `
// PR #598 "hints: retry on failure"
for (let attempt = 1; attempt <= 5; attempt++) {
  try {
    return await tryOnce(req);
  } catch (err) {
    if (attempt === 5) throw err;
  }
}`, "PR #598"),
        p("Vòng lặp trông hợp lý và nó sẽ làm lỗi hiếm đi. Trước khi phê duyệt, hãy hỏi hai câu của mọi lượt review retry: **lỗi này có tự hết được không**, và **thử lại tốn bao nhiêu**? Log đã có sẵn câu trả lời."),

        h2("2. Đọc bằng chứng"),
        p("Một ngày log của hint service, nhóm theo thứ đã trục trặc (12.040 request gợi ý, 591 thất bại):"),
        code("text", `
count  share  what the log says
  347  2.9%   status=200 validation=invalid errors=["not valid JSON"]
                 text starts with "Sure! Here is a hint:" or with \`\`\`json
  132  1.1%   status=200 validation=invalid errors=["level: must be 1, 2 or 3"]
                 level was "2" (a string) or "two"
   41  0.3%   status=200 validation=invalid errors=["not valid JSON"] finish=length
                 lab lessons only; the answer stops in the middle of the hint text
   38  0.3%   status=503 error=overloaded
   33  0.3%   status=429 error=rate_limit_exceeded
    0  0.0%   status=401 (but 214 on Friday 18:00-18:40, after the key rotation)`, "hint service log, Wednesday, grouped"),
        p("Hãy đọc mỗi nhóm để xem nó nói gì về lần thử **tiếp theo**:"),
        bullets([
            "**503 và 429** là provider đang nói \"chưa phải lúc\". Cùng request đó muộn hơn một chút có nhiều khả năng thành công. Những lỗi này đáng thử lại, với một khoảng chờ ở giữa.",
            "**401** hôm thứ Sáu đến từ một key đã được xoay vòng. Cùng request đó với cùng key đó sẽ nhận cùng câu trả lời một giây sau, năm lần liên tiếp. Thử lại chỉ thêm lời gọi và thời gian chờ trước cùng một lỗi.",
            "**JSON không hợp lệ và `level` sai** quay về với status 200: model đã trả lời, câu trả lời có hình dạng sai. Gửi lại y nguyên request có thể cho câu trả lời tốt hơn, hoặc lại đúng lỗi đó, và lần nào cũng trả tiền cho cả prompt, gồm cả code của người học.",
            "**`finish=length`** nghĩa là việc sinh dừng lại vì chạm giới hạn output token, không phải vì model đã xong. Hỏi lại với cùng giới hạn và cùng prompt rất có thể sẽ dừng ở đúng chỗ đó.",
        ]),
        p("Bốn nhóm, ba câu trả lời đúng khác nhau. Một vòng lặp \"thử lại mọi thứ năm lần\" đối xử với tất cả như với lỗi 503."),

        h2("3. Ba công cụ: retry, sửa, fallback"),
        h3("Retry: cùng request đó, muộn hơn, cho lỗi tạm thời"),
        p("Một lần thử lại gửi lại y nguyên request. Nó chỉ có nghĩa khi lỗi nằm ở chuyện bạn hỏi **khi nào**, không phải bạn hỏi **cái gì**: rate limit (429), provider quá tải hoặc tạm thời không khả dụng (502, 503, 504) và timeout (bài 2.2). Giữ một giới hạn nhỏ (2 hoặc 3), chờ lâu hơn trước mỗi lần thử lại (exponential backoff: 500 ms, 1 s, 2 s...) và thêm jitter trên production để một nghìn request gợi ý cùng thất bại không cùng quay lại một lúc."),
        p("Đừng bao giờ thử lại một lỗi nằm ở chính request: 400 (request sai định dạng, hoặc prompt dài hơn context window của model), 401 và 403 (thông tin xác thực hoặc quyền hạn), 404 (tên model không tồn tại). Trả về fallback ngay và cảnh báo: những lỗi này phải do con người sửa."),
        callout("info", "Status code khác nhau giữa các provider",
            "Phần lớn HTTP API của LLM dùng 429 cho rate limit và 5xx cho trục trặc phía provider, và nhiều API thêm mã lỗi riêng trong body (\"overloaded\", \"context_length_exceeded\", v.v.). Tên gọi và mã cụ thể không được chuẩn hóa. Hãy kiểm tra tài liệu tham chiếu lỗi của provider, ánh xạ các lỗi của nó thành tạm thời hoặc vĩnh viễn trong một hàm, và kiểm thử hàm đó."),
        h3("Sửa: một request mới, nhỏ, mang theo các lỗi"),
        p("Khi model đã trả lời nhưng câu trả lời sai schema, bạn biết chính xác cái gì sai: trình validate đã cho bạn biết. Một **request sửa** đưa cho model thông tin đó và không thêm gì nó không cần:"),
        code("typescript", `
const REPAIR_PROMPT =
  'Your previous answer did not match the schema {"level": 1 | 2 | 3, "hint": "<at most 300 characters>"}. ' +
  "Return only the corrected JSON object.";

function repairMessages(previous: string, errors: string[]): Message[] {
  return [
    { role: "system", content: REPAIR_PROMPT },
    { role: "user", content: \`Previous answer:\\n\${previous}\\nErrors:\\n\${errors.map((e) => \`- \${e}\`).join("\\n")}\` },
  ];
}

// repairMessages('{"level": "two", "hint": "Check which branch of your ternary runs."}', ["level: must be 1, 2 or 3"])`, "repair.ts"),
        p("Sao không nối phần sửa vào cuộc hội thoại ban đầu? Vì cuộc hội thoại ban đầu chứa code của người học, thử thách và bài kiểm thử thất bại, và bạn lại trả tiền cho từng token của nó. Model không cần chúng để đổi `\"two\"` thành `2`: text của gợi ý đã được viết rồi. Với một thử thách một file, request đầu tiên là vài nghìn input token; một lần sửa là một hai trăm."),
        p("Khi nào **không** nên sửa:"),
        bullets([
            "**Output bị cắt cụt (`finish=length` hoặc giá trị tương đương của provider bạn dùng).** Câu trả lời không sai định dạng, nó chưa xong. Một lần sửa là yêu cầu model sửa nửa cái gợi ý. Hãy sửa nguyên nhân: prompt nhỏ hơn (bài 2.3) hoặc giới hạn output lớn hơn, và cho tới lúc đó hãy coi nó là output không hợp lệ.",
            "**Model từ chối hoặc một bộ lọc an toàn đã chặn câu trả lời.** Một lần sửa ép model vẫn phải trả lời là nước đi sai. Hãy dùng fallback.",
            "**Quá một hai lần.** Nếu hai lần sửa không cho ra JSON hợp lệ thì lần thứ ba hiếm khi được. Đặt trần cho số lần sửa (1 là mặc định tốt, nhiều nhất là 2) rồi fallback.",
        ]),
        callout("info", "JSON mode và schema mode giúp ích, validate vẫn quyết định",
            "Nhiều provider có JSON mode hoặc output bị ràng buộc theo schema, và một số SDK có thể parse câu trả lời thành một object có kiểu cho bạn. Chúng giảm output không hợp lệ đi rất nhiều, nhưng mỗi mode bảo đảm điều gì thì khác nhau giữa các provider, model và phiên bản, và không mode nào kiểm tra các quy tắc nghiệp vụ của bạn (một gợi ý dài tối đa 300 ký tự, một level người học đã mở khóa). Hãy giữ validateHint() làm cổng chặn, và giữ bước sửa cùng fallback cho những trường hợp vẫn lọt qua."),
        h3("Fallback: một câu trả lời mà trang luôn render được"),
        p("Mọi đường đi không kết thúc bằng một gợi ý hợp lệ phải kết thúc bằng **fallback**, không bao giờ bằng một exception chạm tới trang bài học. CodeDev đã có sẵn một fallback tốt: mỗi thử thách có ba gợi ý tĩnh do tác giả viết (`challenge.challenge_hints`). Dịch vụ gợi ý AI fallback về một gợi ý chung chung cố định, và route có thể thay vào đó gợi ý tĩnh ở level hiện tại của người học."),
        bullets([
            "**Đánh dấu nó.** Trả về `source: \"model\" | \"repair\" | \"fallback\"` để trang gắn nhãn được và để metric của bạn đếm được.",
            "**Đừng tính phí cho nó.** Một fallback không nên tiêu mất một trong các gợi ý AI trong ngày của người học.",
            "**Đừng lặp trên nó.** Fallback là điểm kết thúc của request. Người học có thể bấm Gợi ý lần nữa sau đó; service của bạn không tiếp tục thử ở chế độ nền.",
        ]),

        h2("4. Đếm chi phí của mỗi gợi ý"),
        p("Thử lại và sửa là những lời gọi thêm, và lời gọi thêm là token thêm. Cách duy nhất để biết một gợi ý tốn bao nhiêu là đếm ngay tại nơi nó xảy ra: mọi lời gọi, kể cả những lời gọi thất bại, và usage token của mọi câu trả lời quay về (phần lớn API trả về số input token và output token cùng mỗi response; tên field thì khác nhau)."),
        code("typescript", `
// one line per hint request, written when the request ends
log.info("hint done", {
  req: req.id,
  source: result.source,            // model | repair | fallback
  reason: result.reason,            // null | "error 401" | "invalid output" ...
  calls: result.calls,              // 1 for a clean answer
  inputTokens: result.inputTokens,  // sum over the answers that came back
  outputTokens: result.outputTokens,
});`, "hintRoute.ts"),
        p("Với dòng này bạn trả lời được những câu hỏi quan trọng khi review: một gợi ý trung bình cần bao nhiêu lời gọi, bao nhiêu phần kết thúc ở fallback, và các lần sửa cộng thêm bao nhiêu. Không có nó, sự cố của bài sau sẽ vô hình cho tới khi hóa đơn về."),

        challenge("chal_quiz_nae_211"),

        h2("5. Ghép lại với nhau"),
        p("Hình dạng của hàm gợi ý là một vòng lặp với hai bộ đếm riêng - số lần thử lại cho lỗi tạm thời, số lần sửa cho output không hợp lệ - và fallback ở mọi lối ra khác:"),
        code("typescript", `
async function getHint(req, llm, clock, opts): Promise<HintResult> {
  // messages = hintMessages(req); counters for retries, repairs, calls and tokens
  // loop:
  //   call the model (count the call)
  //   threw a transient error and a retry is left?  -> sleep(backoff) and send the same messages
  //   threw anything else?                          -> fallback "error <status>"
  //   add the answer's usage; validate it
  //   valid?                                        -> return it (source model or repair)
  //   a repair left?                                -> messages = repairMessages(answer, errors)
  //   otherwise                                     -> fallback "invalid output"
}`),
        p("Model giả trong thử thách phát lại một kịch bản - `503`, rồi một câu trả lời bị cắt cụt, rồi JSON hợp lệ - và đồng hồ giả ghi lại mọi lần chờ. Không gì gọi tới một LLM thật, nên mọi bài kiểm thử đều nhanh, miễn phí và cho cùng kết quả ở mọi lần chạy."),
        challenge("chal_coding_nae_212"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Bài kiểm thử với model giả theo kịch bản, mỗi đường đi một bài.** Hợp lệ ngay; không hợp lệ rồi được sửa; không hợp lệ sau lần sửa cuối; 503 rồi hợp lệ; 401; lỗi tạm thời cho tới khi hết lượt thử lại; một lỗi ở request sửa. Khẳng định kết quả, số lời gọi, các message của từng lời gọi và các lần chờ trên đồng hồ giả.",
            "**Khẳng định thứ mà request sửa gửi đi.** Request sửa không được chứa code của người học. Một bài kiểm thử kiểm tra số message và số token của lời gọi thứ 2 sẽ bắt được một lần sửa gửi lại cả cuộc hội thoại.",
            "**Theo dõi tỷ lệ các nguồn trên production.** Sau khi deploy, log `hint done` nên cho thấy phần lớn request là `model`, vài phần trăm là `repair`, một phần nhỏ là `fallback`. Nếu `fallback` tăng, hãy xem các lý do của nó trước khi ai đó nâng giới hạn thử lại.",
            "**Phát lại các nhóm log ở mục 2 trên staging.** 41 request `finish=length` giờ nên kết thúc ở fallback sau các lần sửa của chúng và hiện lên như một lý do riêng, đó là đầu vào của bạn cho bài 2.3.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Thử lại mọi lỗi theo cùng một cách.** Một lỗi 401 được thử lại năm lần là năm lời gọi và vài giây spinner trước cùng một thất bại. Cách nhận ra: điều kiện thử lại là `catch (err)` mà không kiểm tra status.",
            "**Sửa bằng cách gửi lại cả cuộc hội thoại.** Nó chạy được và mỗi lần sửa lại tốn cả prompt. Cách nhận ra: trong log, số input token của lời gọi sửa gần bằng của lời gọi đầu tiên.",
            "**Không giới hạn số lần sửa.** `while (!valid)` biến một câu trả lời hỏng thành một số lượng không giới hạn các lời gọi phải trả tiền. Cách nhận ra: mọi vòng lặp có lối ra chỉ phụ thuộc vào output của model.",
            "**Sửa một câu trả lời bị cắt cụt.** Model bị yêu cầu sửa nửa cái gợi ý và lại bị cắt cụt. Cách nhận ra: các lần sửa thất bại với cùng lý do `finish=length`.",
            "**Một fallback throw, hoặc bị tính vào hạn mức của người học.** Cách nhận ra: đường fallback không có bài kiểm thử, hoặc bộ đếm gợi ý bị tăng trước khi biết kết quả.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Phân loại từng lỗi trước khi hành động: lỗi tạm thời (429, 502, 503, 504, timeout) được thử lại có giới hạn với backoff; lỗi vĩnh viễn (400, 401, 403, 404) nhận fallback ngay kèm một cảnh báo; output sai schema được sửa.",
            "Một lần sửa là một request mới, nhỏ, mang câu trả lời không hợp lệ và các lỗi của trình validate, không phải lại cả cuộc hội thoại, và bạn cho phép nhiều nhất một hoặc hai lần.",
            "Mọi đường đi kết thúc bằng một gợi ý hợp lệ hoặc một fallback có đánh dấu, và mọi request gợi ý ghi lại số lời gọi và token của nó, nên chi phí của các lần thử lại và sửa là một con số bạn theo dõi được.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "JSON Schema: Understanding JSON Schema - json-schema.org/understanding-json-schema",
            "RFC 9110, HTTP Semantics: mục 10.2.3 (Retry-After) và mục 15.6 (Server Error 5xx) - rfc-editor.org/rfc/rfc9110",
            "OWASP Top 10 for Large Language Model Applications: improper output handling và unbounded consumption - owasp.org/www-project-top-10-for-large-language-model-applications",
            "API reference của provider bạn dùng: mã lỗi, lỗi rate limit, các mode structured output và các field usage của một response (kiểm tra phiên bản hiện hành)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm jitter vào backoff của hàm getHint của bạn (một khoảng chờ ngẫu nhiên giữa 0 và giá trị backoff, với một random() được inject để các bài kiểm thử vẫn tất định). Sau đó lấy một ngày log của tính năng LLM của riêng bạn, hoặc tự nghĩ ra hai mươi dòng, và xếp từng lỗi vào tạm thời, vĩnh viễn, output không hợp lệ và output bị cắt cụt, kèm hành động mà mỗi loại nhận."),
    ],
});
