// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Web Streams: parse dữ liệu ngay khi nhận được",
    description:
        "Bản xem trước của một lần export dữ liệu analytics làm đơ tab với một response 380 MB, và bản viết lại theo kiểu streaming thì lặng lẽ làm mất hàng và làm hỏng tên. Bạn sẽ đọc body của fetch dưới dạng ReadableStream, decode UTF-8 an toàn qua các chunk, xây một TransformStream cho NDJSON, và để backpressure cùng việc hủy giữ cho bộ nhớ không tăng.",

    scenario: {
        role: "Kỹ sư frontend, dashboard analytics sản phẩm",
        problem:
            "Thứ Năm, 16:30. Một khách hàng lớn mở bản xem trước của lần export 2 triệu sự kiện. Dashboard gọi await res.json() trên một response 380 MB: tab đơ một phút rồi crash. Bản viết lại \"streaming\" của sprint trước đã sửa được lỗi crash, nhưng bộ phận hỗ trợ giờ có hai ticket mới: khoảng 0,3% số hàng bị thiếu trong mọi bản xem trước lớn, và trong các bản export từ khu vực Việt Nam, tên khách hàng hiện thành \"Nguy��n\" thay vì \"Nguyễn\". Các bản export nhỏ trông hoàn hảo, nên không ai phát hiện ra ở khâu QA.",
    },

    content: [
        h2("1. Sự cố"),
        p("Phiên bản đầu tiên chờ toàn bộ body rồi parse một lượt. Với 2 triệu hàng, điều đó nghĩa là 380 MB văn bản, rồi một đồ thị object còn lớn hơn nhiều, tất cả trước khi hàng đầu tiên được hiện. Bản viết lại đọc body theo từng chunk - một ý hay, nhưng được cài đặt với hai lỗi kinh điển:"),
        code("javascript", `
const res = await fetch(\`/api/exports/\${exportId}.ndjson\`);
const reader = res.body.getReader();

while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    const text = new TextDecoder().decode(value);   // mistake 1: decodes each chunk in isolation
    for (const line of text.split("\\n")) {         // mistake 2: assumes a chunk ends at a line break
        if (line) {
            try { preview.addRow(JSON.parse(line)); } catch { /* "bad row", skipped */ }
        }
    }
}`, "exportPreview.js"),
        p("Không lỗi nào lộ ra trên một bản export kiểm thử 20 hàng, vốn thường đến trong một chunk duy nhất. Với một bản export lớn, mọi ranh giới chunk là một lần tung đồng xu: nó có thể rơi vào giữa một hàng (hai nửa hỏng, cả hai đều bị `catch` nuốt mất) hoặc vào giữa một ký tự nhiều byte (ký tự thay thế trong tên)."),
        callout("warning", "Mất dữ liệu trong im lặng",
            "Khối catch rỗng đã biến một bug parse thành những hàng bị thiếu mà không ai nhận ra. Một parser streaming phải báo cáo hàng sai định dạng, không nuốt chúng - nếu không, bug bạn vừa đưa vào sẽ vô hình."),

        h2("2. response.body là một ReadableStream"),
        p("`fetch` resolve ngay khi **header** của response về tới. Body được cung cấp dưới dạng một `ReadableStream<Uint8Array>` được lấp đầy dần trong lúc việc tải tiếp tục. Bạn đọc nó qua một reader:"),
        code("javascript", `
const res = await fetch(url);
if (!res.ok) throw new Error(\`HTTP \${res.status}\`);

const reader = res.body.getReader();     // locks the stream to this reader
let received = 0;
try {
    while (true) {
        const { value, done } = await reader.read();
        if (done) break;                 // value is undefined here
        received += value.byteLength;    // value is a Uint8Array chunk
        progress.update(received);
    }
} finally {
    reader.releaseLock();                // unlock, even on error
}`),
        bullets([
            "Một **chunk** là bất cứ thứ gì network stack và các buffer ở giữa giao tới. Kích thước của nó chẳng liên quan gì đến hàng, dòng hay ký tự của bạn.",
            "`getReader()` **lock** stream. Trong lúc bị lock, không gì khác có thể đọc, pipe hay tee nó. Hãy nhả lock trong `finally`, hoặc để một pipe quản lý nó giúp bạn.",
            "`res.json()`, `res.text()` và `res.arrayBuffer()` là các reader tiện lợi, đọc hết cả stream vào bộ nhớ trước. Chúng chỉ ổn với response nhỏ.",
        ]),
        challenge("chal_quiz_js_421"),

        h2("3. Từ byte sang văn bản: TextDecoder ở chế độ streaming"),
        p("UTF-8 dùng 1 đến 4 byte cho mỗi ký tự: `é` là 2 byte, `ễ` và `€` là 3, một emoji là 4. Nếu một chunk kết thúc sau byte đầu tiên của `é`, riêng chunk đó không phải UTF-8 hợp lệ. Một decoder dùng ở **chế độ streaming** giữ lại các byte chưa đủ và hoàn tất ký tự với chunk kế tiếp:"),
        code("javascript", `
const decoder = new TextDecoder("utf-8");

decoder.decode(bytes, { stream: true });  // "more input will follow": keep a trailing partial character
decoder.decode();                         // end of input: flush whatever is left`),
        p("Từ đó có hai quy tắc:"),
        numbered([
            "Tạo **một** decoder cho mỗi stream và dùng lại nó cho mọi chunk - một decoder mới cho mỗi chunk không nhớ gì về chunk trước.",
            "Gọi `decode()` không tham số một lần ở cuối. Nếu việc tải bị cắt ngang giữa một ký tự, lời gọi này tạo ra một `U+FFFD` nhìn thấy được thay vì lặng lẽ bỏ mất byte.",
        ]),
        callout("tip", "Để nền tảng làm việc đó",
            "TextDecoderStream là một TransformStream áp dụng đúng những quy tắc này: res.body.pipeThrough(new TextDecoderStream()) cho ra các chuỗi với mọi ký tự còn nguyên vẹn. Dùng new TextDecoder('utf-8', { fatal: true }) khi byte không hợp lệ phải lỗi rõ ràng thay vì trở thành ký tự thay thế - ví dụ khi import dữ liệu vào database."),
        challenge("chal_fix_js_422", "Một decoder cho cả stream, được báo rằng còn chunk tiếp theo - và được báo khi chúng dừng."),

        h2("4. Từ văn bản sang hàng: một TransformStream cho NDJSON"),
        p("NDJSON (newline-delimited JSON) đặt một giá trị JSON trên mỗi dòng. Đây là định dạng streaming dễ chịu nhất: không như một mảng JSON khổng lồ, mỗi dòng hoàn chỉnh có thể được parse riêng, ngay khi nó về tới. Phần khó là dòng vẫn còn dở khi một chunk kết thúc - nó phải chờ trong buffer cho phần còn lại."),
        p("Giữ logic parse trong một object nhỏ, đồng bộ, không biết gì về stream, rồi chuyển nó thành một `TransformStream`. Object này rất dễ unit test; phần chuyển đổi chỉ ba dòng:"),
        code("javascript", `
function ndjsonStream() {
    const parser = createNdjsonParser();       // { push(text) -> rows[], flush() -> rows[] }
    return new TransformStream({
        transform(chunk, controller) {
            for (const row of parser.push(chunk)) controller.enqueue(row);
        },
        flush(controller) {                     // the source closed: emit a last line without "\\n"
            for (const row of parser.flush()) controller.enqueue(row);
        },
    });
}

const rows = res.body
    .pipeThrough(new TextDecoderStream())       // Uint8Array -> string
    .pipeThrough(ndjsonStream());               // string -> row objects`, "ndjsonStream.js"),
        flow("ndjson", {
            alt: "Một pipeline từ Export API qua TextDecoder và một parser NDJSON đến một preview. Một chunk kết thúc giữa ký tự é và giữa một hàng; decoder và parser giữ các phần chưa đủ, chunk kế tiếp hoàn tất chúng, và một hàng nguyên vẹn đến preview. Một bên tiêu thụ chậm làm cả chuỗi chậm lại, ngược về phía server.",
            caption: "Chunk bị cắt ở bất kỳ đâu. Decoder giữ các byte chưa đủ và parser giữ dòng chưa xong, nên mọi hàng ra đều nguyên vẹn - ngay khi ký tự xuống dòng của nó về tới.",
            poster: "ndjson-stream-pipeline",
            text: {
                title: "Chunk bị cắt ở bất kỳ đâu, hàng ra vẫn nguyên vẹn",
                "links.api-decoder": "byte",
                "links.decoder-parser": "văn bản",
                "links.parser-preview": "hàng",
                "steps.0.caption": "fetch resolve khi headers về tới. Body là một stream các chunk Uint8Array, được lấp đầy trong lúc quá trình tải vẫn tiếp tục.",
                "steps.1.caption": "Một chunk kết thúc giữa một ký tự như é. Decoder giữ các byte chưa đủ cho chunk sau.",
                "steps.1.effect": "giữ nửa ký tự é",
                "steps.2.caption": "Văn bản kết thúc giữa một hàng. Parser chỉ giữ phần văn bản sau ký tự xuống dòng cuối cùng trong buffer.",
                "steps.2.effect": "giữ một dòng dở",
                "steps.3.caption": "Chunk kế tiếp hoàn tất dòng đó, nên hàng ra nguyên vẹn ngay khi ký tự xuống dòng của nó về tới.",
                "steps.3.beats.0.effect": "é đã đủ",
                "steps.3.beats.1.effect": "1 hàng nguyên vẹn",
                "steps.3.beats.2.effect": "đã nhận hàng",
                "steps.4.caption": "Một bên tiêu thụ chậm chỉ đơn giản là đọc ít hơn. Các hàng đợi đầy, pull() không được gọi, và sự chậm lại truyền ngược về phía server.",
                "steps.4.effect": "đọc chậm",
            },
        }),
        p("Một parser đủ chuẩn production còn phải xử lý được những gì file thật chứa:"),
        bullets([
            "Kết thúc dòng **CRLF** từ các bản export tạo trên Windows hoặc bởi một số công cụ chuyển CSV sang NDJSON.",
            "**Dòng trống**, thường là một dòng ở cuối, không được tính là hàng sai định dạng.",
            "**Dòng cuối không có ký tự xuống dòng**: nó chỉ hoàn chỉnh khi stream đóng, và đó là việc của `flush`.",
            "**Hàng sai định dạng**: báo cáo chúng kèm số dòng rồi tiếp tục, để một hàng hỏng không làm hủy cả bản xem trước 2 triệu hàng.",
        ]),
        challenge("chal_coding_js_423", "Chỉ phần văn bản sau ký tự xuống dòng cuối cùng là chưa xong. Đếm mọi dòng vật lý, kể cả dòng trống, để số dòng được báo cáo khớp với file."),

        h2("5. Backpressure: mô hình kéo"),
        p("Mỗi stream giữ một hàng đợi nội bộ nhỏ. **highWaterMark** của nó cho biết nó muốn giữ bao nhiêu; `controller.desiredSize` là chỗ trống còn lại. Một `ReadableStream` chỉ gọi `pull()` của source khi còn chỗ - nên một bên tiêu thụ đọc chậm sẽ tự động làm chậm mọi thứ phía trên, đến tận kết nối TCP và server."),
        code("javascript", `
// A custom source over a paginated event API: pull() is only called when the queue has room.
function eventStream(api) {
    let cursor = null;
    return new ReadableStream({
        async pull(controller) {
            let page;
            do {
                page = await api.events({ cursor });
                cursor = page.nextCursor;
            } while (page.items.length === 0 && cursor !== null);   // enqueue or close before returning

            for (const event of page.items) controller.enqueue(event);
            if (cursor === null) controller.close();
        },
        cancel(reason) {
            api.abortPending(reason);           // the consumer gave up - stop producing
        },
    }, new CountQueuingStrategy({ highWaterMark: 200 }));
}`),
        p("Bên tiêu thụ kiểm soát nhịp độ đơn giản bằng cách không đọc. Render theo lô và nhường một frame giữa các lô giúp UI phản hồi tốt **và** áp dụng backpressure:"),
        code("javascript", `
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const reader = rows.getReader();
let batch = [];

while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    batch.push(value);
    if (batch.length === 500) {
        table.appendRows(batch);
        batch = [];
        await nextFrame();                       // no read() while we wait -> upstream pauses
    }
}
table.appendRows(batch);`),
        callout("error", "enqueue() không chờ",
            "Một source kiểu đẩy gọi controller.enqueue() trong một vòng lặp hoặc từ mỗi message của socket sẽ bỏ qua backpressure: hàng đợi cứ thế lớn dần. Hoặc sinh dữ liệu từ pull(), hoặc kiểm tra controller.desiredSize và tạm dừng source bên dưới khi nó xuống 0 hoặc thấp hơn."),

        h2("6. Hủy một stream"),
        p("Một người dùng đóng bản xem trước sau 300 hàng không nên tiếp tục tải 380 MB ở chế độ nền. Có ba cách để dừng, và tất cả đều lan **ngược lên** qua mọi `pipeThrough`:"),
        bullets([
            "`reader.cancel(reason)` - bỏ các chunk đang trong hàng đợi và bảo source dừng lại. Với body của fetch, việc này abort lần tải.",
            "Một `AbortController` truyền cho `fetch({ signal })` - abort sẽ reject các lần đọc đang chờ với một `AbortError`. `pipeTo(dest, { signal })` cũng nhận một signal.",
            "Rời sớm một vòng `for await (const chunk of stream)` - async iteration hủy stream khi `break` trừ khi bạn yêu cầu `stream.values({ preventCancel: true })`.",
        ]),
        code("javascript", `
const controller = new AbortController();
preview.onClose(() => controller.abort());

try {
    const res = await fetch(url, { signal: controller.signal });
    const rows = res.body.pipeThrough(new TextDecoderStream()).pipeThrough(ndjsonStream());
    for await (const row of rows) {
        if (row.error) preview.reportBadRow(row.line);
        else preview.addRow(row);
    }
} catch (error) {
    if (error.name !== "AbortError") throw error;
}`),
        callout("info", "Hỗ trợ trình duyệt",
            "Async iteration trên một ReadableStream mới hơn getReader(). Hãy kiểm tra nó với ma trận trình duyệt bạn hỗ trợ, hoặc giữ vòng lặp getReader(), vốn chạy ở mọi nơi. Cùng code đó chạy nguyên vẹn trong Node.js 18+, nơi fetch cũng trả về Web Streams."),

        h2("7. Checklist"),
        bullets([
            "Không bao giờ `res.json()` hay `res.text()` một response không giới hạn; hãy đọc `res.body` dưới dạng stream.",
            "Coi ranh giới chunk là ngẫu nhiên: chúng cắt ngang hàng và ký tự nhiều byte.",
            "Decode bằng một `TextDecoder` và `{ stream: true }`, flush bằng một lần `decode()` cuối - hoặc dùng `TextDecoderStream`.",
            "Buffer dòng cuối chưa xong giữa các chunk; phát ra hàng hoàn chỉnh ngay lập tức và dòng cuối cùng trong `flush`.",
            "Báo cáo hàng sai định dạng kèm số dòng thay vì nuốt chúng.",
            "Để nhịp độ của bên tiêu thụ điều khiển bên sinh dữ liệu: sinh trong `pull()`, tôn trọng `desiredSize`, render theo lô.",
            "Nối việc hủy từ đầu đến cuối: `AbortController` trên `fetch`, `reader.cancel()` hoặc rời `for await`, `cancel()` trong source tự viết.",
        ]),
    ],
});
