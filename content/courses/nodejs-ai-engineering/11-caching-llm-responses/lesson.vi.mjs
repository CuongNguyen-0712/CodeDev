// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cache response của LLM: khi nào an toàn và khi nào không",
    description:
        "Một cache response đã cắt giảm chi phí của gợi ý AI, rồi phục vụ suốt một ngày những gợi ý do prompt cũ viết và cho một người học thấy một gợi ý gửi cho người khác. Bạn sẽ học khi nào một câu trả lời LLM đã cache vẫn là câu trả lời đúng (cùng phiên bản prompt, cùng model và tham số, cùng input đã chuẩn hóa, một nhiệm vụ tất định, không có dữ liệu cá nhân trong key hay value), prompt caching của provider khác cache response của riêng bạn thế nào, cách thiết kế key, và vì sao một phiên bản trong key là cách invalidate đơn giản nhất.",

    scenario: {
        role: "Lập trình viên backend, tính năng gợi ý AI của CodeDev",
        problem:
            "Sau sự cố hóa đơn, team đặt một cache response 24 giờ trước model gợi ý. Chi phí giảm, nhưng hai ticket đến đúng ngày hint-v5 được deploy: người học vẫn nhận những gợi ý dài có khối code mà v5 đã bỏ, và một người học được chào bằng \"Chào Lan\" dù đó không phải tên cô ấy. Log gợi ý của https://api.codedev.test cho thấy source=cache ở cả hai.",
    },

    content: [
        h2("1. Sự cố: một cache nhớ quá nhiều"),
        p("Chương 2 kết thúc với một hóa đơn tăng vọt. Một trong những việc cần làm tiếp là một cache: nhiều người học mắc kẹt ở cùng một lỗi trong cùng một thử thách, nên cùng một request gợi ý cứ đến hết lần này tới lần khác. Một lập trình viên đã thêm nó trong một buổi chiều:"),
        code("typescript", `
// services/hints/cache.ts (first version)
export async function cachedHint(req: HintRequest, deps: Deps): Promise<string> {
  const key = \`hint:\${req.challengeSlug}:\${sha256(req.learnerCode + "\\n" + req.failingTest)}\`;
  const cached = await deps.cache.get(key);
  if (cached) return cached;

  const hint = await createHint(req, deps);          // renders the current prompt, calls the model
  await deps.cache.set(key, hint, { ttlSeconds: 86_400 });
  return hint;
}`, "cache.ts (first version)"),
        p("Dashboard trông ổn trong một tuần. Rồi team deploy **hint-v5**, một prompt viết gợi ý ngắn hơn và không có khối code, và hai ticket đến trong cùng buổi chiều:"),
        code("text", `
#4127  15:30  "I still get the long hints with code blocks on Top words."
#4131  16:05  "The hint says 'Hi Lan' - my name is Mai."`, "support tickets, 2026-10-20"),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Log gợi ý ghi lại mỗi gợi ý đến từ đâu. Hãy lọc nó theo thử thách trong ticket đầu tiên:"),
        code("text", `
10:00  deploy  hint-v4 -> hint-v5
15:29  user=u_3381  key=hint:top-words:51ab...  source=cache  promptVersion=hint-v4  len=812
15:31  user=u_0907  key=hint:top-words:77d0...  source=model  promptVersion=hint-v5  len=240
16:04  user=u_2210  key=hint:top-words:9c1e...  source=cache  promptVersion=hint-v4  text="Hi Lan, ..."
       (stored at 09:12 for user=u_1042)`, "hint log, challenge top-words"),
        p("Hai lỗi khác nhau, cả hai đều thấy được trong bốn dòng:"),
        bullets([
            "**Câu trả lời cũ.** Năm giờ sau lần deploy, `u_3381` nhận một gợi ý do hint-v4 viết, vì trong key không có gì thay đổi khi prompt thay đổi. Chỉ những người học có code chưa ai gửi trước đó mới tới được v5.",
            "**Câu trả lời của người khác.** `u_2210` và `u_1042` đã gửi cùng một code cho cùng một bài kiểm thử thất bại. Prompt lúc đó mở đầu bằng \"You are a tutor helping {{learnerName}}\", nên câu trả lời được lưu chứa tên của Lan, và cache đã đưa nó cho Mai.",
        ]),
        p("Con số thứ ba đến từ dashboard: tỷ lệ hit là 31% ở các thử thách dễ và 4% ở các thử thách khó, nơi code của người học hiếm khi khớp nhau từng byte. Cái đó không phải bug, nhưng nó quyết định một cache có đáng có hay không."),

        h2("3. Ý tưởng cốt lõi: một câu trả lời đã cache là một lời hứa rằng câu trả lời sẽ vẫn như vậy"),
        p("Một cache trả về một kết quả cũ thay vì tính một kết quả mới. Với một câu truy vấn database, đó là chuyện độ mới. Với một LLM, đó là một khẳng định mạnh hơn: **nếu tôi gọi lại model với request này, một câu trả lời giống câu đã lưu sẽ đúng và chấp nhận được.** Khẳng định đó chỉ đứng vững khi tất cả những điều sau đều đúng:"),
        numbered([
            "**Nhiệm vụ có một kiểu câu trả lời đúng.** Phân loại một request, trích xuất các field, một gợi ý cho đúng code này và đúng bài kiểm thử thất bại này. Hãy chạy những nhiệm vụ như vậy ở temperature 0 để câu trả lời đã cache là câu mà model đằng nào cũng có nhiều khả năng đưa ra nhất. (Temperature 0 làm giảm biến thiên nhưng các provider không hứa output giống hệt nhau; chính cache mới làm cho câu trả lời lặp lại được.) Đừng cache những nhiệm vụ mà sự đa dạng mới là mục đích, hay những câu trả lời phụ thuộc vào thời gian hoặc dữ liệu trực tiếp, chẳng hạn \"thứ hạng của bạn tuần này\".",
            "**Key chứa mọi thứ làm thay đổi câu trả lời.** Phiên bản prompt, model (đúng snapshot, không phải một alias như \"latest\"), các tham số (temperature, số output token tối đa, phiên bản schema của output), phiên bản của mọi dữ liệu tham chiếu trong prompt, và input đã chuẩn hóa.",
            "**Cả key lẫn value đều không chứa dữ liệu cá nhân.** Key sẽ nằm trong log và metric; hãy hash input. Value được hiện cho bất kỳ ai khớp key; nếu câu trả lời có thể chứa một cái tên, một email hay bất cứ điều gì về một người học, nó không thể được dùng chung giữa các người học.",
            "**Chỉ câu trả lời tốt mới được lưu.** Cache output sau bước validate schema và sau bộ lọc lộ lời giải của bài 4.1, không bao giờ cache một lỗi, một timeout hay một gợi ý fallback. Một fallback bị cache biến một sự cố ngừng dịch vụ năm giây thành một ngày gợi ý vô dụng.",
        ]),
        callout("info", "Khi nào hoàn toàn không nên cache",
            "Hãy đo tỷ lệ lặp lại trước: ghi log key mà bạn sẽ dùng trong một tuần mà chưa cache, và đếm xem bao nhiêu request có key đã thấy trước đó trong khoảng TTL. Nếu chỉ là vài phần trăm, một cache thêm một rủi ro về quyền riêng tư, một bài toán invalidate và một kiểu lỗi mới để đổi lấy gần như không tiết kiệm được gì. Prompt rẻ hơn, ngữ cảnh nhỏ hơn và ngân sách token (chương 3) thường tiết kiệm nhiều hơn."),

        h2("4. Prompt caching của provider không phải là cache response"),
        p("Hai thứ khác nhau cùng được gọi là \"caching\", và chúng giải quyết những vấn đề khác nhau. Nhầm lẫn chúng dẫn tới ước tính chi phí sai và giả định sai về thứ người học nhìn thấy."),
        h3("Prompt caching ở phía provider"),
        bullets([
            "Provider giữ dạng đã xử lý của một **prefix của prompt** mà nó vừa thấy. Khi request tiếp theo bắt đầu bằng đúng những token đó, phần ấy không bị xử lý lại.",
            "Model vẫn đọc phần còn lại của input và **sinh ra một câu trả lời mới**. Output token bị tính tiền như thường; input token đã cache được tính ở mức giá thấp hơn, và thời gian đến token đầu tiên giảm xuống.",
            "Nó chỉ hoạt động khi prefix giống hệt nhau, từng token một. Hãy đặt các phần ổn định lên trước (chỉ dẫn hệ thống, ví dụ, text của thử thách) và các phần biến đổi ra sau (code của người học, bài kiểm thử thất bại). Một timestamp hay một request id ở đầu prompt khiến mọi prefix thành duy nhất.",
            "Nó tự động hay cần marker tường minh, độ dài prefix tối thiểu, các mục sống được bao lâu và mức giảm giá đều khác nhau giữa các provider và thay đổi theo thời gian. Hãy đọc tài liệu của provider bạn dùng và kiểm tra các số usage trong response, thứ thường báo riêng số input token đã cache.",
        ]),
        h3("Một cache response trong code của chính bạn"),
        bullets([
            "Bạn lưu câu trả lời cuối cùng và trả nó về cho một key giống hệt. Model **không được gọi**: không input token, không output token, độ trễ của một lần đọc cache.",
            "Bạn chịu trách nhiệm về tính đúng đắn: key, việc invalidate, câu trả lời được phép chứa gì và ai được nhận nó.",
        ]),
        p("Chúng phối hợp tốt với nhau: cache response trả lời các request lặp lại, còn prompt caching làm cho những lời gọi còn lại rẻ hơn vì chúng có chung một prefix dài."),
        code("text", `
                          provider prompt cache          your response cache
model called?             yes, every request             no, on a hit
answer                    new every time                 the stored one
saves                     part of input cost, latency    the whole call
correctness risk          none (same answer quality)     stale or someone else's answer
you design                prompt order (stable first)    key, TTL, invalidation, privacy`, "two kinds of caching"),

        challenge("chal_quiz_nae_421"),

        h2("5. Ví dụ chi tiết: một key nói thật"),
        p("Key đã sửa nêu tên mọi input làm thay đổi câu trả lời. Template của prompt đã có sẵn một phiên bản (bài 1.2), nên cache đọc nó từ template thay vì từ một chuỗi gõ tay mà ai đó quên cập nhật:"),
        code("typescript", `
// services/hints/cacheKey.ts
import { createHash } from "node:crypto";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function hintCacheKey(req: HintRequest, prompt: PromptTemplate, model: ModelConfig): string {
  const input = [
    req.challengeSlug,
    req.challengeRevision,                 // the reference solution and tests the prompt saw
    normalizeCode(req.learnerCode),
    req.failingTest,
  ].join("\\n");
  return [
    "hint",
    prompt.version,                        // hint-v5: a new prompt never reads v4 answers
    model.id,                              // the exact snapshot, e.g. model-a-2026-08
    \`t\${model.temperature}\`,
    \`max\${model.maxOutputTokens}\`,
    sha256(input),                         // no raw code or personal data in the key
  ].join(":");
}

// Conservative: only changes that cannot change the right hint.
function normalizeCode(code: string): string {
  return code.replace(/\\r\\n/g, "\\n").replace(/[ \\t]+$/gm, "").trim();
}`, "cacheKey.ts"),
        p("`normalizeCode` cố ý được giữ nhỏ. Ký tự kết thúc dòng và dấu cách cuối dòng không bao giờ thay đổi điều một gợi ý nên nói. Comment thì có thể: một người học viết `// why does this skip the last word?` là đang hỏi một câu hỏi. Đổi tên biến cũng làm thay đổi gợi ý, vì một gợi ý tốt dùng chính những cái tên của người học. Chỉ chuẩn hóa những gì bạn chứng minh được là không thay đổi câu trả lời đúng, và chấp nhận tỷ lệ hit thấp hơn cho phần còn lại."),
        p("Wrapper của cache chỉ lưu những câu trả lời đã qua mọi phép kiểm tra, và nhận đồng hồ làm tham số để TTL có thể được kiểm thử mà không cần chờ:"),
        code("typescript", `
// services/hints/cachedHint.ts
export async function cachedHint(req: HintRequest, deps: Deps): Promise<HintResponse> {
  const prompt = deps.prompts.get("hint");               // current version, e.g. hint-v5
  const key = hintCacheKey(req, prompt, deps.model);

  const hit = deps.cache.get(key, deps.now());
  if (hit) {
    deps.log.info("hint", { requestId: req.id, source: "cache", promptVersion: prompt.version });
    return hit;
  }

  const response = await createHint(req, deps);          // schema validation + leak filter inside
  if (!response.fallback) {                               // never cache a fallback or an error
    deps.cache.set(key, response, deps.now() + 24 * 3600 * 1000);
  }
  deps.log.info("hint", { requestId: req.id, source: "model", promptVersion: prompt.version });
  return response;
}`, "cachedHint.ts"),
        p("Và bản thân prompt không còn chứa tên của người học. Một gợi ý không cần nó, và không có nó thì mọi câu trả lời được lưu đều an toàn để dùng chung giữa những người học gửi cùng một code. Nếu một tính năng thực sự cần dữ liệu cá nhân trong câu trả lời, hãy gắn key với người dùng (`hint:...:u_1042:...`) hoặc đừng cache nó."),

        h2("6. Invalidate: đổi key, không đổi dữ liệu"),
        p("\"Làm sao xóa các mục cũ khi prompt thay đổi?\" là câu hỏi sai. Với phiên bản prompt, model và revision của thử thách nằm trong key, một thay đổi khiến mọi key cũ không còn với tới được ngay tại thời điểm deploy. Không có gì phải xóa; các mục cũ đơn giản là hết hạn theo TTL của chúng."),
        bullets([
            "**Đổi prompt.** hint-v5 dựng các key bắt đầu bằng `hint:hint-v5:`; không request nào đọc `hint:hint-v4:` nữa.",
            "**Đổi model.** Một snapshot id mới trong config cho ra key mới, nên câu trả lời từ model cũ không bị trộn với model mới trong một phép so sánh A/B.",
            "**Đổi lời giải mẫu.** Một tác giả sửa lời giải mẫu; revision của thử thách tăng lên và các gợi ý cũ chỉ về hướng tiếp cận cũ thôi không được phục vụ nữa.",
            "**Rollback.** Quay từ v5 về v4 sẽ đọc các mục v4 còn sống. Nếu v4 từng bị rollback vì câu trả lời của nó sai, hãy deploy bản sửa dưới dạng một phiên bản mới (v4.1), để các mục sai không bao giờ được đọc lại.",
            "**Một mục xấu ngay lúc này.** Hãy giữ một cần gạt thủ công: một số thế hệ cache toàn cục trong config, là một phần của mọi key, mà người vận hành có thể tăng lên để cả cache không còn với tới được ngay lập tức.",
        ]),

        h2("7. Cách kiểm chứng"),
        bullets([
            "**Một unit test với gateway giả.** Gửi cùng một request hai lần và khẳng định có một lời gọi model; đổi phiên bản prompt và khẳng định có lời gọi thứ hai; cho đối tượng giả trả về một fallback và khẳng định không có gì được lưu. Không model, không mạng.",
            "**Một bài kiểm thử TTL với đồng hồ giả.** Lưu ở t, đọc ở t + 23 h (hit) và ở t + 25 h (miss).",
            "**Tỷ lệ hit và chi phí theo từng thử thách.** Ghi log `source=cache|model` kèm phiên bản prompt. So sánh chi phí trên 1.000 gợi ý trước và sau, theo từng thử thách: cache có thể giúp các thử thách dễ và không làm được gì cho các thử thách khó.",
            "**Một phép kiểm tra dữ liệu cá nhân trên các value đã lưu.** Lấy mẫu các value đã cache và tìm trong đó tên, email và user id từ bảng người dùng của bạn. Bất kỳ kết quả khớp nào cũng nghĩa là value đó không dùng chung được.",
            "**Sau mỗi lần deploy prompt.** Trong giờ tiếp theo, mọi dòng `source=cache` phải mang `promptVersion` mới.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Một key không có phiên bản prompt hoặc model.** Cách nhận ra: sau một lần deploy, các dòng `source=cache` vẫn hiện phiên bản cũ, như trong sự cố.",
            "**Dữ liệu cá nhân trong value.** Key đã được hash, nhưng prompt đưa một cái tên, một email hay lịch sử của một người học vào câu trả lời. Cách nhận ra: tìm trong các value đã cache những cái tên từ bảng người dùng.",
            "**Cache fallback và lỗi.** Cách nhận ra: cùng một gợi ý fallback cứ đến từ cache rất lâu sau khi provider đã hồi phục.",
            "**Mong prompt caching trả về cùng một câu trả lời.** Cách nhận ra: các ước tính chi phí coi request đã cache là miễn phí, trong khi log usage vẫn hiện output token cho mọi lời gọi.",
            "**Chuẩn hóa làm mất ý nghĩa.** Bỏ comment hoặc đổi tên định danh trước khi hash làm tăng tỷ lệ hit và trả về những gợi ý trả lời câu hỏi của người khác hoặc dùng tên biến của người khác. Cách nhận ra: gợi ý nhắc tới những cái tên mà người học chưa từng viết.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Chỉ cache một câu trả lời LLM khi gọi lại sẽ cho một câu trả lời đúng ngang như vậy: một nhiệm vụ tất định ở temperature 0, một key chứa phiên bản prompt, model, các tham số của nó và input đã chuẩn hóa, và không có dữ liệu cá nhân trong key hay value.",
            "Prompt caching của provider dùng lại một prefix ổn định của prompt và vẫn sinh ra một câu trả lời mới; cache response của bạn bỏ qua lời gọi. Với cái thứ nhất, hãy xếp prompt theo thứ tự phần ổn định trước; với cái thứ hai, hãy thiết kế key và quyền riêng tư.",
            "Invalidate bằng cách đổi key: các phiên bản trong key khiến một lần deploy, một lần đổi model hay một lần sửa lời giải mẫu có tác dụng ngay lập tức, và chỉ những câu trả lời đã validate, đã lọc mới được lưu.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu của provider LLM bạn dùng về prompt caching (nó có tự động không, prefix tối thiểu, thời gian sống và giá khác nhau giữa các provider; kiểm tra phiên bản hiện hành)",
            "OWASP Top 10 for Large Language Model Applications: sensitive information disclosure - owasp.org/www-project-top-10-for-large-language-model-applications/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Trước khi thêm một cache response vào một tính năng, hãy ghi log key mà bạn sẽ dùng trong một tuần mà chưa cache, và tính tỷ lệ lặp lại trong khoảng TTL bạn dự định. Sau đó gọi provider của bạn bằng hai request có chung một prefix dài và đọc các số usage trong response: bao nhiêu input token đã được cache, và lời gọi thứ hai tốn bao nhiêu so với lời gọi đầu tiên?"),
    ],
});
