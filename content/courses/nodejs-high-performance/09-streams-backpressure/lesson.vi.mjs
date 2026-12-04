// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Stream & backpressure",
    description:
        "Bản export sổ cái cuối tháng nạp một triệu hàng vào bộ nhớ và pod bị OOM-kill. Thay vào đó, bạn sẽ stream các hàng từ một cursor database tới client, hiểu highWaterMark, việc write() trả về false và event 'drain', rồi dùng pipeline() và for await để lỗi và việc ngắt kết nối dọn dẹp mọi thứ.",

    scenario: {
        role: "Lập trình viên backend, nền tảng tài chính của một ví điện tử",
        problem:
            "Chốt sổ cuối tháng, 09:00. Team tài chính bấm \"Export ledger (CSV)\" cho tháng Mười: 1,2 triệu giao dịch. Bộ nhớ của pod export leo từ 180 MB lên 2 GB trong bốn mươi giây và Kubernetes OOM-kill nó - kéo sập luôn các route API khác do cùng pod đó phục vụ. Bản sửa đầu tiên, stream các hàng từ database, vẫn chết, chỉ là chậm hơn, mỗi khi bản export được tải về qua một VPN chậm.",
    },

    content: [
        h2("1. Sự cố"),
        p("Handler export ban đầu được viết cho vài nghìn hàng và chưa bao giờ được xem lại:"),
        code("javascript", `
app.get("/exports/ledger.csv", async (req, res) => {
    const rows = await db.query("SELECT id, wallet_id, amount, created_at FROM ledger WHERE month = $1", [req.query.month]);
    const csv = rows.map(toCsvLine).join("");           // 1.2M rows -> one huge string
    res.type("text/csv").send(HEADER + csv);
});`, "exports.js"),
        p("Mọi thứ được hiện thực hóa cùng một lúc: toàn bộ tập kết quả dưới dạng object JavaScript, rồi cả file CSV thành một chuỗi, rồi tới response body. Đỉnh bộ nhớ gấp vài lần kích thước của bản export, và nó lớn dần theo từng tháng kinh doanh."),
        p("Câu trả lời là xử lý dữ liệu **như một stream**: đọc một trang hàng, biến nó thành các dòng CSV, trao chúng cho socket, và chỉ khi đó mới đọc trang kế tiếp. Khi ấy bộ nhớ phụ thuộc vào kích thước buffer, không phải vào số hàng."),
        callout("info", "Stream là mặc định cho dữ liệu lớn trong Node.js",
            "HTTP request và response, file, socket, zlib, stdio của child process và cursor của phần lớn driver database đều là stream. Nếu một payload có thể lớn hoặc không có giới hạn, hãy thiết kế đường code xoay quanh một stream ngay từ đầu."),

        h2("2. Readable, Writable và highWaterMark"),
        p("Stream của Node.js có bốn loại, và một bản export dùng tất cả:"),
        bullets([
            "**Readable** - một nguồn bạn tiêu thụ: một cursor database, `fs.createReadStream`, một request đi vào.",
            "**Writable** - một đích bạn ghi vào: HTTP response, một file, một lần upload lên S3.",
            "**Transform** - cả hai cùng lúc, thay đổi dữ liệu trên đường đi: định dạng CSV, gzip.",
            "**Duplex** - phía đọc và phía ghi độc lập với nhau, như một TCP socket.",
        ]),
        p("Mọi stream đều có một buffer nội bộ, và `highWaterMark` là mức đầy mà buffer đó được phép đạt tới trước khi stream xin tạm dừng: mặc định 16 KB với byte stream, 16 object với stream ở object mode. Nó là một **ngưỡng, không phải giới hạn cứng** - không có gì ngăn bạn ghi vượt qua nó, và đó chính là vấn đề ở mục kế tiếp."),
        code("javascript", `
import { Readable } from "node:stream";

// An async generator becomes a Readable; each yielded row is one object-mode chunk.
async function* ledgerRows(month) {
    let lastId = 0;
    while (true) {
        const page = await db.query(
            "SELECT id, wallet_id, amount, created_at FROM ledger WHERE month = $1 AND id > $2 ORDER BY id LIMIT 1000",
            [month, lastId]
        );
        if (page.length === 0) return;
        yield* page;
        lastId = page[page.length - 1].id;
    }
}

const source = Readable.from(ledgerRows("2026-10"));   // objectMode, highWaterMark 16 rows`, "ledgerRows.js"),
        p("Keyset pagination (`id > $2 ORDER BY id`) giữ cho mỗi trang luôn rẻ dù bạn đã đi sâu vào bảng tới đâu - khác với `OFFSET`, thứ quét lại mọi thứ nó bỏ qua."),

        h2("3. Backpressure: write() trả về false"),
        p("Một database nằm cùng mạng có thể sinh ra các hàng nhanh hơn nhiều so với tốc độ một chuyên viên phân tích tài chính tải chúng về qua VPN của khách sạn. Khi consumer chậm hơn producer, phải có thứ gì đó nhường: hoặc producer chậm lại, hoặc phần chênh lệch chất đống trong bộ nhớ. **Backpressure** là cơ chế khiến producer chậm lại."),
        p("Với một Writable, đó là một giao thức tí hon dựng trên giá trị trả về của `write()`:"),
        challenge("chal_quiz_nhp_321"),
        p("Trong code, giao thức trông như thế này - phần quan trọng là vòng lặp thật sự **chờ**:"),
        code("javascript", `
import { once } from "node:events";

for (const chunk of chunks) {
    if (!dest.write(chunk)) {
        await once(dest, "drain");    // buffer is full: wait until it has been flushed
    }
}
dest.end();`),
        flow("drain", {
            alt: "Một cursor nhanh ghi các chunk vào buffer của response có 4 ô trong khi một client chậm đọc chúng ra. Buffer đầy, write() trả về false, cursor chờ, client xả buffer, và drain cho phép cursor ghi tiếp.",
            caption: "Client chậm đặt nhịp: buffer đầy sẽ dừng producer cho tới khi drain phát ra.",
            poster: "backpressure-pipeline",
            text: {
                "title": "Backpressure: write() và drain",
                "rows.buffer": "buffer",
                "steps.0.caption": "Một cursor nhanh ghi các chunk vào buffer của response, trong khi một client chậm đọc chúng ra. Buffer được vẽ với 4 ô cho dễ nhìn; mặc định thật là 16 KB (16 object ở object mode).",
                "steps.1.caption": "Chunk kế tiếp làm buffer đầy tới highWaterMark: write() trả về false.",
                "steps.2.caption": "Producer phải dừng và chờ drain. Không có gì được xếp thêm, nên bộ nhớ giữ ở mức vài buffer.",
                "steps.2.hold": "đầy",
                "steps.2.effect": "chờ drain",
                "steps.3.caption": "Client chậm đọc, và buffer được xả từ đầu hàng.",
                "steps.4.caption": "Buffer đã trống, nên drain phát ra và producer ghi tiếp.",
                "steps.4.beats.0.effect": "drain, ghi tiếp",
            },
        }),
        callout("error", "Bỏ qua giá trị trả về là một memory leak có thêm vài bước",
            "Nếu bạn cứ tiếp tục gọi write() sau khi nó đã trả về false, mọi chunk vẫn được chấp nhận và xếp vào hàng đợi. Tiến trình không crash ngay tại chỗ có bug; nó lớn dần chậm rãi cho tới khi container bị OOM-kill - thường chỉ với bản export lớn nhất và client chậm nhất, đó là lý do nó qua được mọi bài kiểm thử trên localhost."),
        p("Đây chính xác là điều mà phiên bản \"streaming\" của bản export trong bối cảnh đã làm. Hãy sửa nó:"),
        challenge("chal_fix_nhp_322", "write() đã chấp nhận chunk rồi khi nó trả về false - đừng ghi nó lần nữa. Biến event 'drain' thành một promise và await nó trước lần write kế tiếp."),

        h2("4. pipeline() và for await"),
        h3("Để pipeline() nối các stage"),
        p("Các vòng lặp write/drain viết tay là ổn với một đích. Với một chuỗi stream, `pipeline()` từ `node:stream/promises` nối chúng lại với backpressure giữa từng cặp - và xử lý phần mà mọi người hay quên: chuyện gì xảy ra khi có gì đó thất bại giữa chừng."),
        code("javascript", `
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";
import { createGzip } from "node:zlib";

app.get("/exports/ledger.csv.gz", async (req, res) => {
    res.type("text/csv").set("Content-Encoding", "gzip");

    const toCsv = new Transform({
        writableObjectMode: true,
        transform(row, _enc, callback) {
            callback(null, \`\${row.id},\${row.wallet_id},\${row.amount},\${row.created_at.toISOString()}\\n\`);
        },
    });

    try {
        await pipeline(Readable.from(ledgerRows(req.query.month)), toCsv, createGzip(), res);
    } catch (err) {
        // Client went away (ERR_STREAM_PREMATURE_CLOSE) or the DB failed: every stream is already destroyed.
        req.log.warn({ err }, "ledger export aborted");
    }
});`, "exports.js"),
        challenge("chal_quiz_nhp_323"),
        callout("warning", "Header được gửi cùng với byte đầu tiên",
            "Một khi việc streaming đã bắt đầu, bạn không còn đổi được status code thành 500. Hãy validate input và mở cursor trước lần write đầu tiên, và với những bản export phải là tất-cả-hoặc-không-gì-cả, hãy ghi vào object storage trước rồi đưa cho người dùng một link tải về."),

        h3("Tiêu thụ stream bằng for await"),
        p("Mọi Readable đều là một async iterable. `for await` kéo từng chunk một, nên một thân vòng lặp chậm chính là backpressure tự nhiên lên nguồn - và việc thoát khỏi vòng lặp hay throw sẽ destroy stream giúp bạn:"),
        code("javascript", `
// Reconcile an uploaded bank statement line by line, without loading the file.
import { createInterface } from "node:readline";

const lines = createInterface({ input: req, crlfDelay: Infinity });
let lineNumber = 0;
for await (const line of lines) {
    lineNumber++;
    if (lineNumber === 1) continue;                // header
    await reconcile(parseStatementLine(line));     // the next line is read only after this resolves
}`),
        p("Một async generator cũng có thể là một stage bên trong `pipeline()`: `pipeline(source, async function* (rows) { for await (const row of rows) yield toCsvLine(row); }, res)` - một Transform không cần boilerplate."),

        h2("5. Chọn kích thước buffer và nhận ra vấn đề"),
        numbered([
            "**Trước hết cứ để mặc định.** 16 KB / 16 object là điểm khởi đầu tốt; chỉ nâng `highWaterMark` (ví dụ lên 64 KB cho việc sao chép file) khi profiling cho thấy thông lượng bị giới hạn bởi quá nhiều lần write nhỏ.",
            "**Gom lô ở nguồn, stream ở rìa.** Lấy 500-5.000 hàng cho mỗi round trip tới database, nhưng phát chúng từng cái một vào stream để backpressure vẫn hoạt động.",
            "**Theo dõi đúng metric.** `res.writableLength` (số byte đang nằm trong buffer lúc này), RSS của tiến trình trong bản export lớn nhất, và mỗi bản export mở trong bao lâu.",
            "**Đặt timeout.** Một client ngừng đọc hoàn toàn sẽ giữ một cursor và một connection mãi mãi; dùng một request timeout hoặc `stream.setTimeout` và để `pipeline()` dọn dẹp.",
        ]),
        callout("tip", "Kiểm thử với một consumer chậm",
            "Bug backpressure không bao giờ lộ ra trên localhost, nơi client đọc nhanh ngang với tốc độ bạn ghi. Trong các bài kiểm thử, dùng một writable giả trả về false rồi drain sau; khi làm thủ công, tải về qua curl --limit-rate 100k và theo dõi bộ nhớ của tiến trình."),

        h2("6. Checklist"),
        bullets([
            "Không bao giờ hiện thực hóa các kết quả lớn hoặc không có giới hạn: đọc bằng một cursor hoặc keyset pagination và stream output.",
            "Tôn trọng `write()`: khi nó trả về false, hãy dừng và chờ `'drain'` trước khi ghi tiếp.",
            "Nối các stage bằng `await pipeline(...)` từ `node:stream/promises`, không phải chuỗi `.pipe()`, để lỗi và việc ngắt kết nối destroy mọi stream.",
            "Tiêu thụ các Readable bằng `for await`, và dùng async generator làm nguồn hoặc transform.",
            "Validate và mở tài nguyên trước byte đầu tiên; sau đó, status code đã cố định.",
            "Kiểm thử các bản export với một consumer chậm và đo RSS trên tập dữ liệu thật lớn nhất.",
        ]),
    ],
});
