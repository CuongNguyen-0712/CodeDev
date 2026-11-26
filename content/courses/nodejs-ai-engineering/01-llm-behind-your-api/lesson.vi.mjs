// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách đặt LLM phía sau API của bạn: key trên server, gateway & model giả",
    description:
        "Prototype gợi ý AI đầu tiên gọi model thẳng từ trình duyệt, với API key nằm trong bundle JavaScript, và có người đã dùng key đó cho ứng dụng của riêng họ. Bạn sẽ học vì sao mọi lời gọi model phải nằm trên server của bạn, cách một module gateway duy nhất nắm timeout, việc chọn model, logging và chi phí, cách một model giả đứng sau cùng interface giúp kiểm thử tính năng mà không cần mạng, và một dòng log về một lời gọi model được và không được chứa những gì.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Prototype gợi ý AI được bật cho 5% người học sau flag hints_beta. Ba ngày sau, provider LLM gửi một cảnh báo usage: 41.800 request kể từ thứ Hai, so với khoảng 600 dự kiến. Log request của provider cho thấy những system prompt mà CodeDev chưa bao giờ viết (\"Bạn là một trợ lý công thức nấu ăn thân thiện...\"). Component HintButton của prototype gọi provider trực tiếp từ trình duyệt, và API key nằm trong bundle JavaScript của trang bài học, thứ mà mọi khách truy cập đều tải về, có flag hay không.",
    },

    content: [
        h2("1. Sự cố: một nút gợi ý trả tiền cho ứng dụng của người khác"),
        p("Prototype được dựng trong một buổi chiều để xem người học có thích gợi ý AI không. Nó chạy được, và chính vì thế mà nó nguy hiểm. Cả tính năng nằm trong một client component:"),
        code("tsx", `
"use client";
// components/hints/HintButton.tsx - the prototype that shipped
const LLM_URL = "https://llm-provider.example/v1/chat";        // provider endpoint (placeholder)
const API_KEY = process.env.NEXT_PUBLIC_LLM_API_KEY;           // "so it is not in the source"

export function HintButton({ challenge, code }: { challenge: Challenge; code: string }) {
    async function askForHint() {
        const res = await fetch(LLM_URL, {
            method: "POST",
            headers: { Authorization: \`Bearer \${API_KEY}\`, "Content-Type": "application/json" },
            body: JSON.stringify({
                model: "model-large",
                messages: [
                    { role: "system", content: "You are a programming tutor. Give a short hint, never the solution." },
                    { role: "user", content: \`Challenge: \${challenge.title}\\n\\nMy code:\\n\${code}\` },
                ],
            }),
        });
        setHint((await res.json()).text);
    }
    // ...
}`, "HintButton.tsx"),
        p("Hãy đọc nó từ góc nhìn của một khách truy cập. Mọi thứ component này biết thì trình duyệt cũng biết: URL của provider, tên model, system prompt và key. Flag `hints_beta` chỉ quyết định nút có được **hiển thị** hay không; code, và key bên trong nó, là một phần của bundle trang bài học cho tất cả mọi người."),

        h2("2. Đọc bằng chứng"),
        p("Trang usage của provider (provider nào cũng có một trang; bố cục cụ thể thì khác nhau) kể gần hết câu chuyện:"),
        code("text", `
Requests per day (key "codedev-prototype")
  Mon   190
  Tue   214
  Wed  13,920
  Thu  27,476

Top system prompts, Thu
  27,102  "You are a friendly recipe assistant. Answer in the user's language..."
     374  "You are a programming tutor. Give a short hint, never the solution."`, "provider dashboard"),
        p("Prompt của chính chúng ta chiếm 374 request. Mọi thứ còn lại là sản phẩm của người khác chạy bằng key của CodeDev. Tìm ra key mất một phút trong Chrome: mở một trang bài học, mở DevTools, nhấn **Ctrl+Shift+F** (tìm trong mọi nguồn) và tìm `Bearer` hoặc những ký tự đầu của key. Nó nằm trong một file dưới `/_next/static/chunks/`. Cùng phép kiểm tra đó từ terminal:"),
        code("bash", `
curl -s https://app.codedev.test/learn/c_17 | grep -o '/_next/static/chunks/[^"]*\\.js' | sort -u \\
  | while read f; do curl -s "https://app.codedev.test$f" | grep -l "llm-live-" >/dev/null && echo "key in $f"; done
key in /_next/static/chunks/app/learn/[id]/page-1a2b3c4d.js`, "terminal"),
        p("Vì sao biến môi trường không giúp được gì: trong Next.js, một biến có tên bắt đầu bằng `NEXT_PUBLIC_` được **inline vào JavaScript phía client lúc build**. Tiền tố này tồn tại chính là để một giá trị tới được trình duyệt. Tiền tố `VITE_` của Vite và các quy ước tương tự ở những bundler khác cũng làm vậy."),
        p("Phản ứng đầu tiên là cách nhàm chán mà đúng: thu hồi key trong console của provider (một key đã xóa ngừng hoạt động ở mọi nơi cùng lúc, còn một bundle build lại thì không, vì các chunk cũ vẫn nằm trong cache của trình duyệt và CDN), tạo một key mới chỉ server biết, đặt hạn mức chi tiêu hằng tháng và một cảnh báo usage trong console của provider, và gỡ prototype khỏi bundle."),

        h2("3. Ý tưởng cốt lõi: model là một dependency mà server của bạn gọi"),
        p("Hãy đối xử với một API model như cách bạn đối xử với một cổng thanh toán hay một dịch vụ email: một dependency bên ngoài, tốn tiền, đôi khi chậm, đôi khi lỗi, mà **server** của bạn nói chuyện thay cho một người dùng nó đã xác thực. Trình duyệt chỉ nói chuyện với API của bạn."),
        bullets([
            "**Key là tiền.** Ai có nó cũng có thể tiêu hạn mức của bạn vào bất cứ việc gì. Không thứ gì chạy trong trình duyệt giữ được bí mật, dù có làm rối code hay không.",
            "**Prompt là một phần sản phẩm của bạn.** Trong trình duyệt, nó có thể bị đọc và bị sửa. Trên server, người học gửi các id (`challengeId`, code) và server quyết định model thấy gì.",
            "**Giới hạn cần một danh tính.** Rate limit theo từng người dùng và ngân sách token (bài 3.3) chỉ hoạt động ở nơi bạn biết ai đang hỏi: trên server, sau khi xác thực.",
            "**Câu trả lời cần được kiểm tra.** Validate output (bài 1.3), retry và fallback (chương 2) và các phép kiểm tra lộ lời giải (bài 4.1) chạy trước khi người học thấy bất cứ thứ gì. Không thể tin trình duyệt sẽ chạy chúng.",
        ]),
        h3("Một module gateway nắm mọi lời gọi model"),
        p("Khi các lời gọi đã chuyển về server, câu hỏi tiếp theo là ở đâu trên server. Nếu `HintService`, `ReviewService` và `ExplainErrorService` mỗi cái tự import SDK của provider, bạn có ba timeout, ba định dạng log, ba ý kiến về việc dùng model nào, và không ai trả lời được \"hôm qua chúng ta tiêu bao nhiêu cho gợi ý?\" Thiết kế đơn giản nhất mà vẫn đứng vững là **một module là đoạn code duy nhất được phép gọi model**:"),
        bullets([
            "**Timeout:** mọi lời gọi đều có một cái, đặt theo từng tính năng (một gợi ý có thể chờ vài giây; một bản tóm tắt chạy nền có thể chờ lâu hơn).",
            "**Chọn model:** tính năng yêu cầu một năng lực (`feature: \"hint\"`), cấu hình ánh xạ nó tới một model. Đổi model hoặc provider là một thay đổi cấu hình ở một chỗ.",
            "**Logging:** một dòng có cấu trúc cho mỗi lời gọi, với cùng các field cho mọi tính năng (mục 5).",
            "**Chi phí:** provider trả về usage token cùng mỗi response; gateway đổi nó thành chi phí ước tính bằng một bảng giá trong cấu hình và log theo từng tính năng.",
            "**Key:** đọc từ cấu hình phía server, dùng ở đúng một file.",
        ]),
        p("Mọi thứ còn lại trong khóa học đều cắm vào module này: prompt có phiên bản (bài 1.2), validate (bài 1.3), retry và fallback (bài 2.1-2.2), ngân sách (bài 3.3) và cache (bài 4.2)."),
        h3("Khi nào không nên xây nhiều hơn thế này"),
        bullets([
            "**Không phải một service riêng.** Trong một modular monolith (khóa NestJS trước khóa này), gateway là một module có interface được export. Chỉ tách nó ra khi một deployable khác cần nó và bạn đo được vì sao.",
            "**Không phải một framework đa provider ngay từ ngày đầu.** Một adapter cho provider bạn đang dùng. Interface cho phép có adapter thứ hai về sau; đừng viết nó trước khi bạn cần.",
            "**Không phải một gateway thứ hai.** Nếu công ty bạn đã chạy một LLM proxy cho key, hạn mức và audit log, hãy gọi nó từ module này thay vì gọi provider. Module này vẫn là chỗ duy nhất trong code base của bạn.",
            "**Token ngắn hạn cho client.** Một số provider cung cấp token ngắn hạn, có phạm vi giới hạn cho các use case trên trình duyệt như giọng nói realtime. Ngay cả khi đó, server của bạn vẫn là bên tạo và giới hạn chúng; hãy kiểm tra tài liệu hiện hành của provider. Một gợi ý dạng văn bản không cần đến nó.",
        ]),

        h2("4. Ví dụ chi tiết: gateway trong NestJS"),
        p("Bắt đầu từ interface mà mọi tính năng phụ thuộc vào. Nó không nói gì về bất kỳ provider nào:"),
        code("typescript", `
// src/llm/llm-gateway.ts
export type LlmFeature = "hint" | "review";
export type StopReason = "end" | "max_tokens" | "refused" | "other";

export interface CompletionRequest {
    feature: LlmFeature;
    promptRef: string;                 // "hint-v3@3" - which template produced the prompt (lesson 1.2)
    system: string;
    user: string;
    maxOutputTokens: number;
    userRef: string;                   // internal user id, for logs and budgets - never an email
}

export interface CompletionResult {
    text: string;
    model: string;
    stopReason: StopReason;
    usage: { inputTokens: number; outputTokens: number };
    latencyMs: number;
}

export interface LlmGateway {
    complete(request: CompletionRequest): Promise<CompletionResult>;
}

export const LLM_GATEWAY = Symbol("LLM_GATEWAY");

export class LlmError extends Error {
    constructor(readonly kind: "timeout" | "rate_limited" | "provider_error" | "bad_response") {
        super(\`LLM call failed: \${kind}\`);
    }
}`, "src/llm/llm-gateway.ts"),
        p("Phần cài đặt thật là file duy nhất biết URL, key và định dạng request của provider. Hai hàm adapter là nơi chứa chi tiết của provider; tên field của chúng khác nhau giữa các provider và thay đổi theo thời gian, nên hãy viết chúng theo API reference hiện hành của provider, không theo trí nhớ hay theo bài học này:"),
        code("typescript", `
// src/llm/http-llm.gateway.ts
@Injectable()
export class HttpLlmGateway implements LlmGateway {
    private readonly logger = new Logger("llm");

    constructor(private readonly config: LlmConfig) {}       // url, apiKey, models, timeouts, prices: server-side only

    async complete(req: CompletionRequest): Promise<CompletionResult> {
        const model = this.config.models[req.feature];        // e.g. { hint: "model-small", review: "model-large" }
        const started = Date.now();
        try {
            const res = await fetch(this.config.url, {
                method: "POST",
                headers: { Authorization: \`Bearer \${this.config.apiKey}\`, "Content-Type": "application/json" },
                body: JSON.stringify(toProviderBody(model, req)),          // provider format: see its API reference
                signal: AbortSignal.timeout(this.config.timeoutMs[req.feature]),
            });
            if (res.status === 429) throw new LlmError("rate_limited");
            if (!res.ok) throw new LlmError("provider_error");
            // text, stop reason and usage; throws LlmError("bad_response") when the body has another shape
            const result = { ...fromProviderBody(await res.json(), model), latencyMs: Date.now() - started };
            this.logCall(req, "ok", result);
            return result;
        } catch (error) {
            const failure = error instanceof LlmError ? error
                : new LlmError(error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "provider_error");
            this.logCall(req, failure.kind, null, Date.now() - started);
            throw failure;                                            // features see one error type, never a raw fetch error
        }
    }
    // logCall(req, outcome, result, latencyMs?): one structured line, section 5
}`, "src/llm/http-llm.gateway.ts"),
        p("Module gắn interface với class này và chỉ export token. Các tính năng import `LlmModule` và không bao giờ thấy `HttpLlmGateway`:"),
        code("typescript", `
// src/llm/llm.module.ts
@Module({
    providers: [LlmConfig, { provide: LLM_GATEWAY, useClass: HttpLlmGateway }],
    exports: [LLM_GATEWAY],
})
export class LlmModule {}

// src/hints/hint.service.ts
@Injectable()
export class HintService {
    constructor(@Inject(LLM_GATEWAY) private readonly llm: LlmGateway, private readonly challenges: ChallengeReader) {}

    async requestHint(userRef: string, challengeId: string, code: string): Promise<HintResult> {
        const challenge = await this.challenges.byId(challengeId);      // the server decides what the model sees
        try {
            const result = await this.llm.complete({
                feature: "hint", promptRef: "hint-v3@3", userRef, maxOutputTokens: 300,
                system: HINT_SYSTEM_PROMPT, user: \`Challenge: \${challenge.title}\\n\\nLearner code:\\n\${code}\`,
            });
            return { ok: true, text: result.text };          // lesson 1.3 validates this before it is returned
        } catch (error) {
            if (error instanceof LlmError) return { ok: false, error: "hint_unavailable" };
            throw error;
        }
    }
}`, "src/hints/hint.service.ts"),
        p("Giờ trình duyệt gửi `POST https://api.codedev.test/challenges/c_17/hints` kèm session cookie của người học và code, không gì khác. Controller phía sau được bảo vệ bằng xác thực, nên mọi lời gọi model đều có một `userRef` đã biết."),
        h3("Một model giả đứng sau cùng interface"),
        p("Thành quả của interface nằm ở các bài kiểm thử. Một model giả `implements LlmGateway` phát lại một kịch bản gồm các câu trả lời và lỗi, ghi lại mọi request, và không bao giờ chạm vào mạng:"),
        code("typescript", `
// src/llm/fake-llm.gateway.ts
type Scripted = { text: string; stopReason?: StopReason } | { error: LlmError["kind"] };

export class FakeLlmGateway implements LlmGateway {
    readonly calls: CompletionRequest[] = [];
    constructor(private readonly script: Scripted[]) {}

    async complete(req: CompletionRequest): Promise<CompletionResult> {
        this.calls.push(req);
        const next = this.script.shift();
        if (!next) throw new Error("FakeLlmGateway: no scripted answer left");   // a test bug, not an LLM error
        if ("error" in next) throw new LlmError(next.error);
        return { text: next.text, model: "fake", stopReason: next.stopReason ?? "end",
                 usage: { inputTokens: 0, outputTokens: 0 }, latencyMs: 0 };
    }
}`, "src/llm/fake-llm.gateway.ts"),
        p("Các đoạn text trong kịch bản có thể viết tay hoặc chép từ **fixture đã ghi sẵn**: những response thật được lưu một lần (đã bỏ dữ liệu cá nhân) và phát lại mãi mãi. Bài 4.3 dựng cả một bộ kiểm thử trên nền này; còn lúc này, điểm chính là tính năng gợi ý kiểm thử được ngay từ ngày đầu, và một timeout, một rate limit hay một câu trả lời bị cắt cụt cũng dễ đưa vào kịch bản như một câu trả lời tốt."),

        challenge("chal_quiz_nae_111"),

        h2("5. Log một lời gọi model mà không có dữ liệu cá nhân"),
        p("Bạn sẽ cần log để trả lời ba câu hỏi: một tính năng tốn bao nhiêu, nó chậm đến mức nào, và phiên bản prompt nào tạo ra một câu trả lời tệ. Không câu nào cần code hay tên của người học. Một dòng cho mỗi lời gọi, với một tập field cố định:"),
        code("json", `
{"event":"llm.call","requestId":"req_7f3a91","feature":"hint","promptRef":"hint-v3@3",
 "model":"model-small","outcome":"ok","stopReason":"end","inputTokens":812,"outputTokens":96,
 "latencyMs":1840,"estCost":0.00031,"userRef":"u_1042"}`, "one log line"),
        bullets([
            "**Id, không phải nội dung.** `userRef` là một id nội bộ, không phải email. Prompt và câu trả lời không có trong log này: code của người học thường chứa tên, email hoặc token trong comment và dữ liệu test.",
            "**Một id vẫn trỏ tới một con người.** Hãy coi các log này là dữ liệu cá nhân khi xét quyền truy cập và thời hạn lưu giữ, dù trong đó không có tên.",
            "**Mẫu để debug là một kho riêng, có chủ đích.** Nếu bạn cần prompt thật để điều tra các câu trả lời tệ, hãy giữ một mẫu nhỏ, che dữ liệu trong đó, hạn chế quyền truy cập và xóa nó sau một thời gian ngắn. Đừng bật log toàn văn \"trong một tuần\" ở pipeline log thông thường.",
            "**Chi phí là một ước tính.** Tính nó từ các con số usage provider trả về và một bảng giá trong cấu hình. Giá thay đổi và khác nhau theo model; hãy kiểm tra trang giá hiện hành của provider và so sánh ước tính của bạn với hóa đơn mỗi tháng.",
        ]),
        p("Viết allowlist một lần trong `logCall` và kiểm thử nó: một unit test dựng một dòng log từ một request có code chứa `lan.nguyen@example.com` và khẳng định chuỗi `@` không xuất hiện trong output sẽ bắt được cái ngày ai đó \"tạm thời\" thêm `prompt` vào log."),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Bundle không chứa key.** Trong CI, sau `next build`, tìm trong output phía client giá trị của key lấy từ kho secret: `grep -rF \"$LLM_API_KEY\" .next/static && exit 1`. Thêm một lint rule từ chối các tên `NEXT_PUBLIC_` chứa `KEY`, `SECRET` hoặc `TOKEN`.",
            "**Trình duyệt chỉ nói chuyện với API của bạn.** Trong DevTools, tab **Network**, bấm Nhận gợi ý: bạn thấy một request tới `api.codedev.test` và không có request nào tới domain của provider.",
            "**Chỉ một module gọi model.** `grep -rln \"llm-provider.example\\|@provider/sdk\" src | grep -v \"^src/llm/\"` phải không in ra gì, hoặc cưỡng chế bằng ESLint `no-restricted-imports`.",
            "**Bài kiểm thử không thể ra mạng.** Trong phần thiết lập kiểm thử, thay `globalThis.fetch` bằng một hàm throw `\"network disabled in tests\"`. Một bài kiểm thử quên dùng model giả sẽ thất bại ầm ĩ thay vì tiêu tiền.",
            "**Log không có nội dung.** Bài kiểm thử `@` ở trên, cộng với việc xem một ngày các dòng `llm.call` thật: mọi dòng có cùng các field, và `estCost` cộng theo `feature` khớp với trang usage của provider trong phạm vi vài phần trăm.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Tiền tố public trên một secret.** `NEXT_PUBLIC_LLM_API_KEY`, `VITE_OPENAI_KEY`: tiền tố này gửi giá trị tới mọi trình duyệt. Cách nhận ra: tìm key trong các file client đã build, và tìm trong code các tên env public kết thúc bằng `KEY`.",
            "**Một open relay.** `POST /api/llm` nhận `messages` và `model` từ trình duyệt rồi chuyển tiếp chúng bằng key của server. Key được giấu, nhưng ai cũng vẫn dùng được nó cho bất cứ việc gì. Cách nhận ra: một endpoint nhận prompt hoặc tên model từ client; server nên nhận id và tự dựng prompt.",
            "**SDK trong mọi service.** Mỗi tính năng gọi provider trực tiếp, với timeout riêng (hoặc không có). Cách nhận ra: tìm lệnh import SDK hoặc URL của provider bên ngoài `src/llm/`.",
            "**Log prompt và câu trả lời ở mức info.** Nó có vẻ hữu ích cho tới khi log chứa email của người học và các token bị dán vào. Cách nhận ra: tìm `@` hoặc `\"prompt\"` trong một ngày log.",
            "**Một model giả không thể lỗi.** Một model giả luôn trả về câu trả lời tốt, hoặc trả về object đã parse trong khi gateway thật trả về text, khiến mọi bài kiểm thử đều đạt và không dạy được gì về production. Cách nhận ra: model giả không `implements LlmGateway`, hoặc không bài kiểm thử nào đưa một timeout vào kịch bản.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Lời gọi model phải nằm trên server của bạn: trình duyệt gửi id và code tới API của bạn, và chỉ server biết key, dựng prompt và kiểm tra câu trả lời. Một tiền tố env public sẽ đưa key vào bundle.",
            "Một module gateway là đoạn code duy nhất gọi model. Nó nắm timeout, việc chọn model theo từng tính năng, một dòng log có cấu trúc cho mỗi lời gọi và ước tính chi phí, đứng sau một interface mà các tính năng inject.",
            "Một model giả implement cùng interface phát lại các câu trả lời và lỗi theo kịch bản, nên tính năng được kiểm thử mà không cần mạng, và dòng log về một lời gọi mang id, token và thời gian, không bao giờ mang code của người học.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OWASP Top 10 for Large Language Model Applications - owasp.org/www-project-top-10-for-large-language-model-applications/ (sensitive information disclosure, unbounded consumption)",
            "Tài liệu Next.js: Environment Variables (đóng gói biến cho trình duyệt bằng tiền tố NEXT_PUBLIC_)",
            "Tài liệu NestJS: Custom providers (useClass, injection token) và Testing (overrideProvider)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Trong một dự án NestJS của riêng bạn, tạo một LlmModule với interface LlmGateway, một FakeLlmGateway và một HttpLlmGateway cho một provider bạn có quyền truy cập (viết adapter của nó theo API reference hiện hành của provider). Viết một bài kiểm thử service đưa một timeout vào kịch bản và một bài đưa vào một câu trả lời tốt, chạy chúng khi đã tắt fetch, và thêm bước kiểm tra trong CI tìm key trong bundle phía client của bạn."),
    ],
});
