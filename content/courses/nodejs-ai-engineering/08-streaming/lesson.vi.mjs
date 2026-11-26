// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Stream câu trả lời qua SSE & xử lý stream bị đứt",
    description:
        "Gia sư AI stream gợi ý của nó tới trình duyệt, và khi một proxy đóng kết nối giữa chừng, người học bị bỏ lại với nửa câu được lưu như một gợi ý đã hoàn tất, còn các ký tự tiếng Việt thì biến thành dấu hỏi dọc đường. Bạn sẽ học Server-Sent Events được đóng khung thế nào, vì sao một stream phải được parse với một buffer xuyên qua các chunk và một bộ decode UTF-8 kiểu streaming, cách phân biệt một câu trả lời hoàn chỉnh với một câu bị cắt cụt, phải làm gì với một lỗi giữa stream, và khi nào không nên stream.",

    scenario: {
        role: "Lập trình viên backend, gia sư AI của CodeDev",
        problem:
            "Bộ phận hỗ trợ có ba ticket về gia sư AI trong cùng một buổi chiều. Gợi ý của một người học dừng ở \"Để sửa lỗi off-by-one, hãy đổi điều kiện vòng lặp thành\" và lịch sử gợi ý hiển thị nó như một gợi ý bình thường, đã hoàn tất. Hai người học dùng giao diện tiếng Việt thấy những gợi ý kiểu \"G��i ý: hãy ki��m tra\" với các ký tự thay thế nằm giữa từ. Gia sư stream câu trả lời từ AI gateway tới trình duyệt qua Server-Sent Events; code phía trình duyệt đọc response body theo từng chunk và dừng khi reader báo xong.",
    },

    content: [
        h2("1. Sự cố: nửa cái gợi ý, được lưu như một gợi ý trọn vẹn"),
        p("Streaming khiến gia sư có cảm giác nhanh: những từ đầu tiên xuất hiện sau vài trăm mili giây thay vì sau khi cả câu trả lời được viết xong. Code phía trình duyệt đi kèm tính năng này rất ngắn:"),
        code("typescript", `
// web/tutor/stream.ts - the version that shipped
const response = await fetch("/api/tutor/hint", { method: "POST", body: JSON.stringify(request) });
const reader = response.body!.getReader();
let text = "";
while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    const chunk = new TextDecoder().decode(value);            // a new decoder for every chunk
    for (const event of chunk.split("\\n\\n")) {               // assumes a chunk holds whole events
        if (event.startsWith("data: ") && event !== "data: [DONE]") {
            text += JSON.parse(event.slice(6)).delta;
            render(text);
        }
    }
}
await saveHint({ challengeId, text, status: "done" });        // the loop ended, so it must be done`, "stream.ts"),
        p("Nó chạy được trên laptop của mọi lập trình viên, vì một kết nối cục bộ thường giao mỗi event trong một chunk riêng. Nó hỏng trên production theo ba cách khác nhau, và đằng sau mỗi cách là một giả định của code: rằng một chunk chứa một số nguyên event, rằng một chunk chứa một số nguyên ký tự, và rằng stream kết thúc nghĩa là câu trả lời kết thúc."),

        h2("2. Đọc bằng chứng"),
        p("Trước tiên là gợi ý đã lưu. Hàng này ghi `done`, nhưng text dừng giữa câu:"),
        code("sql", `
SELECT id, status, length(text) AS chars, right(text, 40) AS ending, created_at
FROM tutor_hints WHERE id = 'hint_77310';

 id         | status | chars | ending                                   | created_at
------------+--------+-------+------------------------------------------+---------------------
 hint_77310 | done   |    51 | ne, change the loop condition to         | 2026-10-22 15:04:31`, "psql"),
        p("Tiếp theo là edge proxy, cho cùng request đó. Kết nối bị proxy đóng, không phải được gateway kết thúc:"),
        code("text", `
2026-10-22T15:04:31.208Z POST /api/tutor/hint 200 bytes_sent=412 duration=30001ms upstream_status=200 termination=idle_timeout`, "edge proxy log"),
        p("Một `200` đi cùng một kết nối bị đóng là chuyện bình thường với streaming: status line và header được gửi trước từ đầu tiên của câu trả lời, nên status chỉ có thể nói \"stream đã bắt đầu\". Gateway đã ngừng hơn 30 giây trong lúc model chờ trong hàng đợi, idle timeout của proxy đóng kết nối, và `reader.read()` đơn giản trả về `done: true`. Trình duyệt không phân biệt được kiểu kết thúc này với một kết thúc thật, vì nó chưa từng tìm marker mà gateway gửi sau cùng."),
        p("Bạn có thể xem stream thô mà không cần trình duyệt. `curl -N` tắt việc buffer output, nên mỗi event hiện ra ngay khi nó tới:"),
        code("bash", `
curl -N -X POST https://api.codedev.test/tutor/hint \\
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
  -d '{"challengeId":"chal_ts_042","question":"why does my loop fail?"}'

data: {"delta":"To fix the off-by-one, "}

data: {"delta":"change the loop condition to"}

curl: (18) transfer closed with outstanding read data remaining`, "terminal"),
        p("Các ký tự thay thế có một nguyên nhân khác. Trong UTF-8, các chữ cái tiếng Việt như `ợ` và `ể` chiếm ba byte. Khi mạng cắt stream giữa byte thứ nhất và byte thứ hai của `ợ`, một `TextDecoder` mới tinh thấy một ký tự dở dang ở cuối chunk này và một byte mồ côi ở đầu chunk kế tiếp, rồi biến cả hai thành U+FFFD. Cùng kiểu cắt đó, ở một tầng cao hơn, làm hỏng event: một nửa của `data: {\"delta\":\"Gợi` trong một chunk không phải JSON hợp lệ."),

        h2("3. Ý tưởng cốt lõi: stream là một giao thức, không phải một chuỗi"),
        p("Server-Sent Events (SSE) là một định dạng text nhỏ được định nghĩa trong HTML Living Standard và được phục vụ dưới dạng `text/event-stream`. Mọi provider model đều stream thứ gì đó tương tự, nhưng tên event và payload khác nhau theo provider và thay đổi giữa các phiên bản API, nên gateway của CodeDev đọc stream của provider và gửi cho trình duyệt một định dạng ổn định của riêng nó. Các quy tắc mà trình duyệt cần:"),
        bullets([
            "Stream là text UTF-8 gồm các **dòng**. Một dòng là một **field**: `data: ...`, `event: ...`, `id: ...` hoặc `retry: ...`. Giá trị bắt đầu sau dấu hai chấm, bỏ đi một dấu cách đứng đầu. Một dòng bắt đầu bằng `:` là một comment; server gửi chúng làm keep-alive.",
            "Một **dòng trống kết thúc một event**. Mọi dòng `data` của một event được nối với nhau bằng một ký tự xuống dòng. `event:` đặt tên cho event; một event không có tên là một `message`.",
            "Một event chưa nhận được dòng trống của nó thì **chưa xong**. Nếu kết nối kết thúc trước, event đó bị bỏ, không được giao ở dạng làm dở.",
            "Contract riêng của gateway đặt bên trên: mỗi `message` mang `{\"delta\": \"...\"}`, cái cuối cùng là `data: [DONE]`, và một thất bại được gửi dưới dạng `event: error` kèm một thông báo đọc được. **Không có `[DONE]` thì không có câu trả lời hoàn chỉnh.**",
        ]),
        p("Những quy tắc đó dẫn thẳng tới hình dạng của parser: decode các byte bằng **một** decoder cho cả stream (`decoder.decode(chunk, { stream: true })` giữ lại một ký tự dở dang cho lần gọi sau); giữ phần text sau ký tự xuống dòng cuối cùng trong một **buffer** cho chunk kế tiếp; chỉ xử lý các dòng hoàn chỉnh; và quyết định status cuối cùng dựa trên những gì đã tới, không dựa trên việc reader đã xong."),
        callout("info", "Sao không dùng EventSource?",
            "EventSource có sẵn của trình duyệt parse SSE cho bạn, nhưng nó chỉ gửi được request GET không có body, và nó tự động kết nối lại, điều mà với một câu trả lời của LLM nghĩa là hỏi model lần nữa và trả tiền lần nữa. Với một POST mang câu hỏi của người học, gia sư dùng fetch và tự đọc body. Hãy giữ parser trong một module nhỏ có bài kiểm thử riêng, như cái trong bài học này."),
        h3("Ba cách một stream kết thúc"),
        numbered([
            "**Hoàn chỉnh**: event `[DONE]` đã tới. Lưu gợi ý, đánh dấu nó là done.",
            "**Lỗi**: gateway đã gửi `event: error` (provider thất bại, một rate limit, một lần dừng vì an toàn). Giữ phần text đã nhận trên màn hình, hiện thông báo, và đưa ra nút Thử lại.",
            "**Bị cắt cụt**: các byte kết thúc mà không có cái nào trong hai thứ trên. Thứ gì đó giữa gateway và trình duyệt đã đóng kết nối. Hiện phần text dở dang là bị gián đoạn, không bao giờ lưu nó như một gợi ý đã hoàn tất, và đưa ra nút Thử lại. Đừng giả định provider có thể tiếp tục một stream từ chỗ nó dừng: trong khóa học này, một lần thử lại xin lại cả câu trả lời, theo các giới hạn thử lại của bài 2.1.",
        ]),
        h3("Khi nào không nên stream"),
        bullets([
            "**Structured output.** Một object JSON bạn phải validate theo schema (bài 1.3) không thể được validate cho tới khi byte cuối cùng tới. Chỉ stream text mà con người đọc.",
            "**Câu trả lời cần một phép kiểm tra trước khi ai đó thấy nó.** Nếu mọi gợi ý phải qua một phép kiểm tra lộ lời giải (bài 4.1), streaming cho thấy các từ trước khi phép kiểm tra chạy. Hoặc buffer ở phía server rồi nhả ra những câu đã kiểm tra, hoặc đừng stream tính năng đó.",
            "**Câu trả lời ngắn hoặc chạy nền.** Một câu trả lời hai dòng mất chưa đến một giây, hay nhận xét được gửi qua email, không được lợi gì từ streaming mà vẫn trả giá cho độ phức tạp của nó: cấu hình proxy, một parser, ba trạng thái kết thúc.",
        ]),

        challenge("chal_quiz_nae_321"),

        h2("4. Ví dụ chi tiết: phía server"),
        p("Route của gateway gửi cho trình duyệt định dạng ổn định và làm ba việc mà sự cố cho thấy đang thiếu: nó gửi một comment keep-alive trong lúc model im lặng, để idle timeout không kích hoạt; nó luôn kết thúc bằng `[DONE]` hoặc một event `error`; và nó dừng request upstream khi người học rời đi:"),
        code("typescript", `
// api/tutor/hint.ts - the gateway route (framework-neutral)
export async function streamHint(req: Request, session: Session): Promise<Response> {
    const upstream = new AbortController();
    req.signal.addEventListener("abort", () => upstream.abort());     // the learner closed the tab

    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
        async start(controller) {
            const send = (text: string) => controller.enqueue(encoder.encode(text));
            const keepAlive = setInterval(() => send(": keep-alive\\n\\n"), 15_000);
            try {
                for await (const delta of llm.streamText(buildPrompt(req, session), { signal: upstream.signal })) {
                    send(\`data: \${JSON.stringify({ delta })}\\n\\n\`);
                }
                send("data: [DONE]\\n\\n");
            } catch (error) {
                if (!upstream.signal.aborted) send(\`event: error\\ndata: \${publicMessage(error)}\\n\\n\`);
            } finally {
                clearInterval(keepAlive);
                controller.close();
            }
        },
    });
    return new Response(body, {
        headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" },
    });
}`, "hint.ts"),
        bullets([
            "`llm.streamText` là interface trung lập với provider của gateway từ bài 1.1. Trong các bài kiểm thử, nó là một đối tượng giả yield các delta đã ghi sẵn, rồi dừng sớm hoặc throw, nên cả ba trạng thái kết thúc đều được bao phủ mà không cần model thật.",
            "Abort request upstream khi người học rời đi ngăn model viết một câu trả lời không ai đọc. Một stream bị hủy có còn bị tính tiền đầy đủ hay không tùy vào provider; hãy kiểm tra tài liệu của nó và đo bằng các số usage từ bài 3.3.",
            "Chọn khoảng keep-alive dựa trên idle timeout ngắn nhất trên đường đi (load balancer, proxy, CDN). Hãy tra các giá trị đó trong cấu hình của chúng; đừng đoán.",
            "`publicMessage` ánh xạ lỗi nội bộ thành text an toàn để hiển thị. Một stack trace hay một key của provider không bao giờ đi vào stream.",
            "Một số reverse proxy buffer response trước khi gửi tiếp, biến một stream thành một khối đến muộn. Nếu trong panel Network event đầu tiên chỉ tới ở cuối, hãy kiểm tra cấu hình buffer của proxy cho route này.",
        ]),
        h3("Phía trình duyệt"),
        p("Với một parser nhận các byte và trả về một status, code phía trình duyệt trở thành một máy trạng thái nhỏ: render text khi nó dài ra, rồi hành động theo status. Parser là phần đáng được kiểm thử kỹ, và đó là bài tập của bạn. Đây là cách nó được dùng:"),
        code("typescript", `
const result = await readHintStream(response.body!, (textSoFar) => render(textSoFar));

switch (result.status) {
    case "complete":
        await saveHint({ challengeId, text: result.text, status: "done" });
        break;
    case "error":
        showBanner(\`The tutor stopped: \${result.error}\`, { retry: true });
        break;
    case "truncated":
        showBanner("The answer was interrupted.", { retry: true });   // shown, never saved as done
        metrics.increment("tutor.stream.truncated");
        break;
}`, "web/tutor/useHint.ts"),

        h2("5. Đến lượt bạn: ráp lại một stream đã ghi sẵn"),
        p("Bài tập cho bạn các byte của một stream đã ghi sẵn, đã được cắt thành chunk ở đúng những chỗ mạng đã cắt: giữa một event, giữa `\\r` và `\\n`, bên trong một chữ cái tiếng Việt ba byte, từng byte một. Hãy trả về status, text đã nhận và thông báo lỗi, theo các quy tắc SSE ở trên và contract của gateway."),
        challenge("chal_coding_nae_322"),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Phát lại các bản ghi với những nhát cắt thù địch.** Lưu stream thật bằng `curl -N ... > hint.sse`, rồi đưa chúng vào parser với nhát cắt ở mọi byte offset, không chỉ ở ranh giới event. Một parser đạt với mọi vị trí cắt đơn lẻ thì đúng với mọi mạng.",
            "**Tái hiện việc bị cắt cụt trong DevTools.** Trong panel Network, bắt đầu một gợi ý rồi chuyển throttling sang **Offline** giữa một câu trả lời (tab **EventStream** liệt kê event của các kết nối EventSource; với một stream bằng fetch, hãy log từng event đã parse ra console). UI phải hiện \"bị gián đoạn\", và bảng `tutor_hints` không được có hàng `done` mới nào.",
            "**Đếm các trạng thái kết thúc.** Một dashboard với `complete`, `error` và `truncated` theo giờ. Các lần cắt cụt dồn vào một thời lượng (30 s trong sự cố) chỉ vào một idle timeout; các lần cắt cụt sau một lần deploy chỉ vào cấu hình proxy.",
            "**Kiểm tra dữ liệu.** `SELECT count(*) FROM tutor_hints WHERE status = 'done' AND strpos(text, chr(65533)) > 0` tìm ra những gợi ý đã được lưu kèm ký tự thay thế. Con số này phải giữ ở mức không sau khi sửa.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**`new TextDecoder().decode(chunk)` cho từng chunk.** Làm hỏng mọi ký tự bị cắt giữa hai chunk. Cách nhận ra: ký tự U+FFFD trong text đã lưu, phần lớn ở các câu trả lời không phải tiếng Anh.",
            "**`chunk.split(\"\\n\\n\")` cho từng chunk.** Giả định event không bao giờ vắt qua ranh giới chunk. Cách nhận ra: một bài kiểm thử cắt một bản ghi ở giữa một event: delta bị mất hoặc `JSON.parse` throw.",
            "**\"Reader đã xong, vậy câu trả lời đã xong.\"** Chính là sự cố này. Cách nhận ra: tìm đoạn code chạy sau vòng lặp đọc: nó phải kiểm tra marker kết thúc, không chỉ kiểm tra điểm cuối.",
            "**Coi `200 OK` là thành công với một stream.** Status được gửi trước body. Cách nhận ra: công cụ theo dõi lỗi cho thấy không có thất bại nào ở một endpoint mà người dùng báo câu trả lời bị hỏng.",
            "**Cache hoặc lưu câu trả lời dở dang.** Một câu trả lời bị cắt cụt nằm trong cache sẽ lại được phục vụ cho người học kế tiếp hỏi câu đó (bài 4.2). Cách nhận ra: kiểm tra rằng mọi thao tác ghi một câu trả lời đều phụ thuộc vào status `complete`.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "SSE là một giao thức theo dòng: decode các byte bằng một bộ decode UTF-8 kiểu streaming, giữ các dòng dở dang trong một buffer xuyên qua các chunk, và chỉ kết thúc một event ở dòng trống của nó.",
            "Các byte kết thúc không có nghĩa là câu trả lời kết thúc. Chỉ marker kết thúc mới có nghĩa là hoàn chỉnh; một event error nghĩa là dừng có lý do; mọi thứ khác là bị cắt cụt và không bao giờ được lưu hay cache như một câu trả lời đã hoàn tất.",
            "Hãy làm cả phía server vững chắc: comment keep-alive chống idle timeout, một event cuối cùng tường minh, và hủy request upstream khi người học rời đi. Đừng stream output phải được validate hoặc kiểm tra trước khi ai đó đọc nó.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "HTML Living Standard, Server-sent events: định dạng event stream và cách diễn giải nó - html.spec.whatwg.org/multipage/server-sent-events.html",
            "Encoding Standard và MDN Web Docs: TextDecoder.decode() và tùy chọn stream của nó",
            "Tài liệu hiện hành về streaming của provider bạn dùng, để biết tên event, payload và event cuối cùng của nó",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Ghi lại ba stream thật từ bất kỳ tính năng LLM nào bạn với tới được (hoặc từ model giả của bài 1.1): một cái hoàn chỉnh, một cái mà bạn ngắt kết nối, một cái có lỗi. Viết một bài kiểm thử đưa từng cái vào parser của bạn với nhát cắt ở mọi byte offset và kiểm tra status cùng text. Sau đó tìm idle timeout của mọi proxy nằm giữa server của bạn và trình duyệt rồi ghi nó ra cạnh khoảng keep-alive của bạn."),
    ],
});
