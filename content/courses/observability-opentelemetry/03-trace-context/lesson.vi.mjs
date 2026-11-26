// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "W3C trace context: traceparent từ service này sang service khác",
    description:
        "Một bài nộp hiện ra thành ba trace không liên quan: edge gateway ghi traceparent của nó với id chữ hoa, API từ chối header đó và bắt đầu một trace mới, rồi chuyển tiếp header hỏng tới grading-service, nơi cũng làm y như vậy. Bạn sẽ học định dạng W3C traceparent theo từng field, mỗi chặng giữ gì và thay gì, version, flag và tracestate được xử lý ra sao, khi nào dùng propagator của OpenTelemetry và khi nào bạn phải tự viết code - rồi viết nó, kiểm thử theo các quy tắc của spec.",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev (edge gateway, NestJS API, grading-service, OpenTelemetry)",
        problem:
            "Sau bản sửa về log, team thử lần theo bài nộp s_1204 từ trình duyệt tới lần chạy kiểm thử. Tìm kiếm trace trả về ba trace cho cùng một phút: một span từ edge gateway, một trace POST /submissions từ API không có span cha, và một trace của grading-service cũng bắt đầu từ con số không. Dòng log nào cũng có trace id, nhưng mỗi service có một id khác nhau. Middleware traceparent của gateway được viết tay một tháng trước, còn client của API dành cho grading-service thì sao chép header nhận vào sang lệnh gọi đi của nó.",
    },

    content: [
        h2("1. Sự cố: ba trace cho một request"),
        p("Tìm kiếm trace cho phút của bài nộp `s_1204`, lọc theo route và attribute submission:"),
        code("text", `
trace 4bf92f3577b34da6a3ce929d0e0e4736   edge-gateway     POST /submissions          2,212 ms  (1 span)
trace 9c2e41d0a7b35f6e81d4c0b2a9f3e7d5   codedev-api      POST /submissions          2,190 ms  root, no parent
trace 1d7a33c8e5b04f2690aa7c1e4b2d8f63   grading-service  POST /runs                 1,940 ms  root, no parent`, "trace search"),
        p("Ba root. Mỗi service đều có trace phần việc của mình, nhưng không gì cho backend biết span của API là do span của gateway gây ra, hay lần chạy kiểm thử là một phần của request tới API. Các header bắt được giữa các chặng cho thấy lý do:"),
        code("text", `
edge-gateway -> codedev-api
  traceparent: 00-4BF92F3577B34DA6A3CE929D0E0E4736-00F067AA0BA902B7-01

codedev-api -> grading-service
  traceparent: 00-4BF92F3577B34DA6A3CE929D0E0E4736-00F067AA0BA902B7-01`, "captured headers"),
        p("Hai bug. Middleware của gateway ghi các id bằng `.toUpperCase()` - spec chỉ cho phép hex chữ thường, nên propagator OpenTelemetry của API bỏ qua header và bắt đầu một trace mới. Và client viết tay của API dành cho grading-service làm `headers.traceparent = req.headers.traceparent`: nó chuyển tiếp thứ nó nhận được thay vì ghi header của chính nó. grading-service từ chối cùng header không hợp lệ đó, và ngay cả một bản sao hợp lệ cũng sẽ trỏ tới nhầm span cha."),

        h2("2. Đọc header theo từng field"),
        p("W3C Trace Context (một W3C Recommendation từ năm 2021) định nghĩa hai HTTP header. **`traceparent`** mang vị trí trong trace; **`tracestate`** mang dữ liệu tùy chọn của nhà cung cấp. `traceparent` version `00` gồm bốn field phân tách bằng dấu gạch ngang, tổng cộng 55 ký tự:"),
        code("text", `
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
             ^^ ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^ ^^^^^^^^^^^^^^^^ ^^
             |  trace-id: 16 bytes, 32 hex       parent-id:       trace-flags: 8 bits, 2 hex
             |  the whole request, every hop     8 bytes, 16 hex  bit 0 (0x01) = sampled
             version: 2 hex, "00" today          the CALLER's span`, "anatomy"),
        bullets([
            "**version**: hai chữ số hex chữ thường. `00` là version duy nhất được định nghĩa; `ff` bị cấm.",
            "**trace-id**: 32 ký tự hex chữ thường, giống hệt nhau ở mọi service của request. Toàn số không là không hợp lệ.",
            "**parent-id**: 16 ký tự hex chữ thường, id của span **ở bên gọi** đã thực hiện lệnh gọi này. Toàn số không là không hợp lệ.",
            "**trace-flags**: hai ký tự hex. Chỉ bit thấp nhất được định nghĩa: **sampled**, nghĩa là bên gọi có thể đã ghi lại phần trace của nó. Các bit khác được dành riêng và một service đặt chúng về 0 trên những gì nó gửi. (Trace Context Level 2, vẫn là bản nháp, thêm một flag thứ hai, random, ở 0x02; hãy kiểm tra xem SDK của bạn có đặt nó không.)",
        ]),
        p("\"Hex chữ thường\" không phải là sở thích về phong cách. Spec định nghĩa các field chỉ bằng chữ số hex chữ thường và nói rằng một service phải bỏ qua một `traceparent` có parent-id chứa bất cứ thứ gì khác. Một bên nhận bỏ qua header là làm đúng điều spec yêu cầu: nó **bắt đầu lại trace**, với một trace id mới. Đó là bug đầu tiên của sự cố, và một parser dễ dãi ở một service chỉ che nó đi cho tới service kế tiếp."),
        h3("Một chặng giữ gì và thay gì"),
        p("Khi API nhận một request và gọi grading-service, header gửi đi của nó được dựng từ ba nguồn:"),
        numbered([
            "**trace-id: giữ nguyên.** Cùng giá trị như đã nhận. Đây là thứ đặt mọi span vào một trace.",
            "**parent-id: thay** bằng id của chính span ở API thực hiện lệnh gọi (thường là span của HTTP client). Đây là thứ dựng nên cây: span của grading-service trở thành con của span đó.",
            "**flag sampled: giữ nguyên.** Quyết định đưa ra ở root đi cùng request, nên một trace hoặc được mọi service ghi lại hoặc không service nào ghi. Ép `01` ở mọi nơi làm sampling và khoản tiết kiệm chi phí của nó mất tác dụng; ép `00` khoét lỗ trong trace.",
        ]),
        p("Nếu header nhận vào bị thiếu hoặc không hợp lệ, service bắt đầu một trace mới: một trace id ngẫu nhiên mới, span của chính nó, và quyết định sampling của chính nó. Nó không bao giờ \"sửa\" một header hỏng, và không bao giờ đọc `tracestate` khi không có một `traceparent` hợp lệ."),
        h3("Version và tracestate"),
        p("Spec có tính trước cho một version tương lai. Một service nhận một version nó không biết (`01` tới `fe`) vẫn nên thử: nếu header có ít nhất 55 ký tự, hãy parse trace-id, parent-id và flags ở cùng các vị trí; nếu nó dài hơn, ký tự sau flags phải là một dấu gạch ngang, và phần theo sau không được đọc. Sau đó service ghi **version 00** trên các lệnh gọi của chính nó, version cao nhất nó biết. Ngược lại, một header version `00` có đúng 55 ký tự: bất cứ thứ gì nối thêm đều làm nó không hợp lệ."),
        p("**`tracestate`** là một danh sách các member `key=value` phân tách bằng dấu phẩy, nơi các nhà cung cấp tracing giữ dữ liệu riêng của họ, ví dụ `rojo=00f067aa0ba902b7,congo=t61rcWkgMzE`. Một service không có gì để thêm thì chuyển nó đi tiếp; service nào thêm một mục thì đặt mục đó lên đầu. Spec giới hạn nó ở 32 member và yêu cầu ít nhất 512 ký tự được lan truyền; key là chữ thường, value là ASCII in được không có `,` và `=`. Nếu `tracestate` không parse được, service có thể bỏ cả header. Đây không phải chỗ cho dữ liệu ứng dụng: `baggage` (một W3C header riêng) tồn tại cho việc đó, và bất cứ thứ gì trong cả hai header đều hiển thị với mọi service và proxy trên đường đi."),
        callout("info", "Khi nào không nên tin một traceparent nhận vào",
            "Ở rìa, request đến từ trình duyệt và bất kỳ ai có curl. Chấp nhận traceparent của họ nghĩa là chấp nhận trace id và quyết định sampling của họ: một client có thể ép mọi request được sampling, hoặc dùng lại một trace id cho hàng nghìn request. Nhiều team để edge gateway bắt đầu một trace mới cho traffic công khai (tùy chọn link tới span của client) và chỉ tin traceparent giữa các service của chính mình."),

        challenge("chal_quiz_otl_131"),

        h2("3. Dùng propagator khi có thể"),
        p("Trong một service có OpenTelemetry SDK, bạn hiếm khi chạm vào header. Node SDK đăng ký sẵn propagator W3C Trace Context theo mặc định (cùng với W3C Baggage), và các HTTP instrumentation extract header nhận vào thành context đang hoạt động rồi inject header đúng vào các lệnh gọi đi - kể cả parent-id. Hãy kiểm tra tài liệu OpenTelemetry JS hiện tại để biết mặc định của phiên bản bạn dùng."),
        p("Bạn inject bằng tay khi tầng vận chuyển không được instrument: một message trong hàng đợi, một frame WebSocket, một RPC tự chế. API propagation làm việc trên bất kỳ object nào có key là chuỗi:"),
        code("typescript", `
import { context, propagation, trace } from "@opentelemetry/api";

const tracer = trace.getTracer("codedev-api");

// sending: inside the span that represents the call
await tracer.startActiveSpan("grading.request", async (span) => {
    try {
        const headers: Record<string, string> = { "content-type": "application/json" };
        propagation.inject(context.active(), headers);   // writes traceparent (and tracestate)
        // headers.traceparent === "00-<same trace id>-<this span's id>-<sampled flag>"
        await this.queue.publish("grading", { submissionId, headers });
    } finally {
        span.end();
    }
});

// receiving, in the worker: continue the trace from the carrier
const parent = propagation.extract(context.active(), job.data.headers);
await context.with(parent, () => tracer.startActiveSpan("grading.process", async (span) => { /* ... */ }));`, "propagation.ts"),
        p("Bài 4 đi sâu hơn vào việc giữ context này qua `await`, callback và hàng đợi. Điểm chính ở đây: `inject` ghi id của span đang hoạt động làm parent-id. Sao chép header bạn nhận được - bug thứ hai của API - bỏ qua bước đó."),
        h3("Khi bạn phải tự viết"),
        p("Có những chỗ không có SDK: một edge function với runtime tí hon, một proxy cấu hình bằng ngôn ngữ template, một service legacy trong một stack không có OpenTelemetry, hay middleware gateway của sự cố này. Khi đó bạn tự cài đặt các quy tắc của spec, và các quy tắc này chính xác: vị trí, độ dài, chữ thường, id toàn số không, xử lý version, flags. Middleware đã sửa của gateway ngắn vì nó chỉ tạo header:"),
        code("typescript", `
// edge-gateway/traceparent.middleware.ts - after
import { randomBytes } from "node:crypto";

function randomId(bytes: number): string {
    let id = "";
    do id = randomBytes(bytes).toString("hex");   // lowercase hex already
    while (/^0+$/.test(id));                      // all zeros is invalid: draw again
    return id;
}

// public traffic: always start a new trace at the edge, sampled
export function startTrace(): { traceparent: string; spanId: string } {
    const traceId = randomId(16);
    const spanId = randomId(8);
    return { traceparent: \`00-\${traceId}-\${spanId}-01\`, spanId };
}`, "traceparent.middleware.ts"),
        p("Phía nhận mới là nơi các quy tắc chồng chất. Trong bài tập, bạn lắp nó cho lệnh gọi từ API tới grading-service: parse và validate `traceparent` nhận vào (kể cả các version cao hơn chưa biết), dựng header gửi đi cho một span con với id mới lấy từ một nguồn id tất định được inject vào, giữ bit sampled, và chỉ chuyển `tracestate` đi nguyên vẹn khi nó hợp lệ. Phần mô tả đưa ra các quy tắc chính xác, lấy từ spec và được đơn giản hóa ở những chỗ có ghi chú."),
        challenge("chal_coding_otl_132"),

        h2("4. Cách kiểm chứng propagation"),
        bullets([
            "**Gửi một header đã biết và đọc span.** `curl -H \"traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01\" https://api.codedev.test/health` rồi kiểm tra trong trace backend rằng span của API có trace id đó và parent span id `00f067aa0ba902b7`. Sau đó gửi nó ở dạng chữ hoa và kiểm tra rằng API bắt đầu một trace mới - đó là hành vi đúng.",
            "**Bắt header gửi đi.** Trỏ API tới một echo server cục bộ (hoặc đọc debug exporter của collector) và kiểm tra: cùng trace id, một parent-id bằng id của client span ở API, không bao giờ là parent-id nó đã nhận.",
            "**Viết unit test cho parser viết tay bằng các case của spec**: hợp lệ, chữ hoa, id toàn số không, `ff`, một version tương lai có field thừa, `00` có field thừa, header ngắn, flags `00`, `01`, `03`. Các bài kiểm thử của bài tập là một danh sách có sẵn.",
            "**Đếm root span theo từng service.** Trong backend, số root span của `codedev-api` có `traceparent` trên request phải bằng không. Root xuất hiện ở một service nội bộ nghĩa là có một chặng làm rơi hoặc làm hỏng header.",
        ]),

        h2("5. Lỗi thường gặp"),
        bullets([
            "**Id tự chế sai định dạng.** Chữ hoa, thiếu số không ở đầu, id 128 bit in ra thành UUID có dấu gạch ngang. Cách nhận ra: root ở service nhận ngay sau một chặng bạn tự viết; so sánh header thô với pattern 55 ký tự.",
            "**Chuyển tiếp header đã nhận.** Trace id sống sót, cái cây thì không: bên được gọi treo dưới bên gọi của bên gọi. Cách nhận ra: một client span không có con trong khi span của bên được gọi nằm cạnh nó như một span anh em.",
            "**Ghi đè flag sampled.** Luôn gửi `01` khiến mọi service phía sau ghi lại mọi request; luôn `00` làm rơi span của chúng. Cách nhận ra: khối lượng trace của một service phía sau không theo tỷ lệ sampling của rìa.",
            "**Đọc tracestate khi không có traceparent hợp lệ**, hoặc đặt dữ liệu người dùng vào đó. Cách nhận ra: các mục tracestate chứa email hay user id trong các header bắt được. Hãy dùng attribute của chính span cho dữ liệu ứng dụng, và không đặt gì mang tính cá nhân vào header.",
            "**Parse dễ dãi.** Chấp nhận chữ hoa hoặc field thừa trong một parser viết tay khiến service của bạn nối các trace mà service tuân thủ chuẩn kế tiếp sẽ lại làm đứt. Cách nhận ra: cùng một header được một chặng chấp nhận và chặng sau từ chối.",
        ]),

        h2("6. Tóm tắt"),
        bullets([
            "traceparent là version-traceid-parentid-flags ở dạng hex chữ thường, 55 ký tự cho version 00; một header phạm quy tắc thì bị bỏ qua và trace bắt đầu lại.",
            "Mỗi chặng giữ trace id và bit sampled, thay parent-id bằng id của span của chính nó, và chuyển tiếp tracestate hợp lệ; các version cao hơn chưa biết được parse theo vị trí và được đáp lại bằng version 00.",
            "Hãy để propagator của OpenTelemetry inject và extract ở mọi nơi có SDK chạy, và kiểm thử propagation viết tay theo các quy tắc của spec.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "W3C Trace Context, Recommendation: www.w3.org/TR/trace-context/ (traceparent, tracestate, versioning, các cân nhắc về quyền riêng tư và bảo mật)",
            "OpenTelemetry, Context propagation: opentelemetry.io/docs/concepts/context-propagation/",
            "OpenTelemetry JS API: propagation.inject / propagation.extract (kiểm tra tài liệu hiện tại)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Liệt kê mọi chặng một request đi qua trong một hệ thống của bạn - CDN, gateway, service, hàng đợi, job theo lịch - và đánh dấu nơi traceparent được SDK ghi, được viết tay hoặc bị mất. Gửi một request với traceparent đã biết qua tất cả các chặng đó và đếm số trace nó tạo ra; mục tiêu là một."),
    ],
});
