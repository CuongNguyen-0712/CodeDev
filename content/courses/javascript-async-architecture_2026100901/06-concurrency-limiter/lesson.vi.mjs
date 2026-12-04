// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Xây bộ giới hạn concurrency (worker pool)",
    description:
        "Promise.all(files.map(upload)) khởi động 2.000 lượt upload cùng lúc: request timeout ngay trong hàng đợi của chính trình duyệt, API trả về 429 và tab hết bộ nhớ. Bạn sẽ học vì sao một bộ giới hạn phải lên lịch task chứ không phải promise, xây một worker pool giữ N task đang chạy, trả kết quả theo thứ tự input, thất bại nhanh hoặc thu thập mọi kết quả, và hỗ trợ hủy.",

    scenario: {
        role: "Kỹ sư frontend, trình soạn tin đăng của một sàn bất động sản",
        problem:
            "Các môi giới chuẩn bị tin đăng bằng cách thả nguyên một buổi chụp ảnh vào trình duyệt - 300 ảnh là bình thường, 2.000 ảnh cũng có. Từ khi trình upload hàng loạt mới ra mắt, các lần thả lớn kết thúc với 1.400 trên 2.000 ảnh bị đánh dấu \"failed\", API presigned URL chặn rate limit IP văn phòng của công ty môi giới trong mười phút, và Chrome hiện \"Aw, Snap! Out of memory\" trên các laptop cũ. Các lần thả nhỏ 20 ảnh chạy hoàn hảo, đó là lý do không ai phát hiện ra khi QA.",
    },

    content: [
        h2("1. Sự cố"),
        p("Trình upload resize từng ảnh ngay trong trình duyệt, xin API một presigned URL, rồi upload blob thẳng lên object storage. Viết thành một hàm async cho mỗi ảnh và gộp lại bằng `Promise.all`, nó trông như code trong sách giáo khoa:"),
        code("javascript", `
async function uploadPhoto(file) {
    const blob = await resizeToJpeg(file, { maxWidth: 2560 });     // ~1.5 MB in memory
    const { url } = await api.post("/photos/presign", { name: file.name });
    const res = await fetch(url, {
        method: "PUT",
        body: blob,
        signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(\`HTTP \${res.status}\`);
    return url.split("?")[0];
}

const urls = await Promise.all(files.map(uploadPhoto));`, "bulkUpload.js"),
        p("Với 20 ảnh, nó xong trong vài giây. Với 2.000 ảnh, mọi bước của mọi lượt upload đều được khởi động trong cùng một khoảnh khắc, và mỗi tầng bên dưới code đẩy ngược lại theo cách riêng của nó. Trước khi đọc chi tiết, hãy dự đoán điều gì thực sự xảy ra:"),
        challenge("chal_quiz_js_231"),

        h2("2. Vì sao \"tất cả cùng lúc\" thì hỏng"),
        p("`Promise.all` không chạy gì cả - nó chỉ chờ. Quyết định khởi động 2.000 thao tác được đưa ra bởi `files.map(uploadPhoto)`, và không gì trong stack được thiết kế để hấp thụ được điều đó:"),
        bullets([
            "**Giới hạn kết nối của trình duyệt.** Qua HTTP/1.1, trình duyệt mở khoảng 6 kết nối cho mỗi origin; các request còn lại chờ trong một hàng đợi nội bộ. Qua HTTP/2, mọi thứ dùng chung một kết nối, và giới hạn stream của server (thường 100-128) quyết định bao nhiêu request chạy cùng lúc.",
            "**Timeout tính cả thời gian xếp hàng.** `AbortSignal.timeout(30_000)` bắt đầu tính khi `fetch` được gọi. Một request chờ 40 giây trong hàng đợi của trình duyệt sẽ lỗi với `TimeoutError` mà chưa bao giờ được gửi đi - phần lớn trong 1.400 lỗi đến từ đây.",
            "**Bộ nhớ bị tiêu ngay từ đầu.** Cả 2.000 bước resize chạy ngay lập tức, nên 2.000 blob khoảng 1,5 MB tồn tại cùng lúc - 3 GB trước khi lượt upload đầu tiên kịp xong.",
            "**Rate limit.** 2.000 lời gọi presign trong một giây vượt giới hạn 100 request mỗi giây cho mỗi IP của API; API trả về 429 và chặn văn phòng trong mười phút.",
            "**Mọi thứ khác cũng phải chờ.** Các lời gọi API của chính trang tin đăng xếp hàng sau 2.000 lượt upload tới cùng origin, nên trình soạn thảo trông như bị treo trong khi upload \"chạy nền\".",
        ]),
        p("Cách sửa không phải làm từng bước nhanh hơn, mà là giới hạn số lượt upload **đang bay** (in flight) tại mọi thời điểm - một bộ giới hạn concurrency, còn gọi là **worker pool**: N slot, một hàng đợi các task đang chờ, và một quy tắc rằng task chỉ bắt đầu khi có slot trống."),
        callout("info", "Giới hạn concurrency khác rate limit",
            "Giới hạn concurrency chặn trần số thao tác chạy cùng lúc; rate limit chặn trần số thao tác bắt đầu mỗi giây. Chúng liên hệ với nhau qua định luật Little: số đang chạy = tốc độ x độ trễ. Với một lời gọi presign 300 ms và giới hạn 100 req/s, có thể có tới 30 lời gọi đang chạy. Một bộ giới hạn 4-6 lượt upload nằm xa dưới mức đó và chừa chỗ cho phần còn lại của ứng dụng trong trình duyệt."),

        h2("3. Task, không phải promise"),
        p("Một promise đại diện cho một thao tác **đã bắt đầu**. Khi bạn đã cầm 2.000 promise trong tay, đã quá muộn để giới hạn bất cứ thứ gì - bạn chỉ có thể chọn chờ những cái nào. Vì vậy một bộ giới hạn phải nhận **task**: các hàm chỉ bắt đầu công việc khi được gọi. Hình dạng nhỏ nhất mà vẫn hữu ích là API kiểu p-limit:"),
        code("javascript", `
function createLimiter(maxInFlight) {
    let active = 0;
    const waiting = [];                         // start functions of queued tasks

    function next() {
        if (active >= maxInFlight || waiting.length === 0) return;
        active += 1;
        waiting.shift()();
    }

    return function limit(task) {
        return new Promise((resolve, reject) => {
            waiting.push(() => {
                new Promise((res) => res(task()))   // a synchronous throw becomes a rejection
                    .then(resolve, reject)
                    .finally(() => {
                        active -= 1;
                        next();                     // a slot is free: start the next task
                    });
            });
            next();
        });
    };
}

const limit = createLimiter(4);
const urls = await Promise.all(files.map((file) => limit(() => uploadPhoto(file))));`, "createLimiter.js"),
        p("Để ý arrow function: `limit(() => uploadPhoto(file))` trao đi một task, còn `limit(uploadPhoto(file))` sẽ khởi động upload ngay lập tức và vô hiệu hóa bộ giới hạn. Và vì một slot được lấp lại ngay khi nó trống, một ảnh chậm không bao giờ giữ chân các ảnh khác - khác với việc chia file thành các batch rồi await từng batch:"),
        image("worker-pool-slots", {
            alt: "Tám task T0 đến T7 với thời lượng từ 1 đến 4 giây chạy theo ba cách. Promise.all khởi động cả tám ở giây 0 và xong ở giây 4. Các batch ba task chờ task chậm nhất của mỗi batch và xong ở giây 9. Một pool với giới hạn 3 lấp lại mỗi slot ngay khi nó trống, không bao giờ có quá ba task đang chạy và xong ở giây 6.",
            caption: "Batch để slot ngồi không trong khi chờ task chậm nhất của nó. Pool giữ mọi slot luôn bận mà vẫn không bao giờ vượt giới hạn.",
        }),
        flow("slots", {
            alt: "Tám task T0 đến T7 chạy trong một pool ba slot suốt 6 giây. T0, T1 và T2 bắt đầu ở giây 0, và mỗi slot nhận task chờ tiếp theo ngay khi nó rảnh. T4 chậm kết thúc ở giây thứ 6 và không bao giờ có quá ba task đang chạy.",
            caption: "Pool lấp lại mỗi slot ngay khi nó rảnh, nên không bao giờ vượt ba task và kết thúc ở giây thứ 6.",
            text: {
                "title": "Một pool ba slot",
                "events.0.label": "xong",
                "steps.0.caption": "Tám task, một pool ba slot. T0, T1 và T2 bắt đầu ở giây 0; T1 kết thúc ở giây thứ 1 và slot của nó nhận T3 ngay.",
                "steps.1.caption": "Mỗi slot được lấp lại ngay khi rảnh: T3 và T5 nối tiếp trên slot 2, T4 bắt đầu trên slot 3 ở giây thứ 2, T6 bắt đầu trên slot 1 ở giây thứ 3.",
                "steps.2.caption": "Không bao giờ quá ba task đang chạy. T4 chậm kết thúc ở giây thứ 6 và mọi thứ xong, trong khi các batch ba task sẽ xong ở giây thứ 9.",
            },
        }),

        h2("4. Kết quả theo thứ tự, và một chính sách lỗi do bạn chọn"),
        p("`createLimiter` cộng với `Promise.all` đã trả kết quả theo thứ tự input và giới hạn concurrency. Điều nó không làm là quyết định chuyện gì xảy ra khi một lượt upload lỗi - và ở đây các mặc định là sai đối với một trình upload hàng loạt:"),
        bullets([
            "`Promise.all` reject ở lỗi đầu tiên, nhưng bộ giới hạn vẫn tiếp tục làm rỗng hàng đợi của nó: **1.999 lượt upload tiếp tục chạy** cho một kết quả mà không ai còn chờ nữa.",
            "Chuyển sang `Promise.allSettled` giữ được mọi kết quả, nhưng không có cách nào dừng sớm khi lỗi có nghĩa là \"phiên đăng nhập đã hết hạn\" và mọi lượt upload sau đó cũng sẽ lỗi.",
        ]),
        p("Một worker pool cho một loạt mục nên làm chính sách trở nên rõ ràng:"),
        numbered([
            "**Thất bại nhanh** (`stopOnError: true`): reject với lỗi đầu tiên **và không khởi động thêm task nào**. Các task đang chạy được để cho chạy xong (hoặc bị abort - mục 5). Phù hợp khi một lỗi làm cả loạt mất hiệu lực: lỗi xác thực, hạn mức lưu trữ đầy, một form được gửi như một khối.",
            "**Thu thập** (`stopOnError: false`): không bao giờ reject; trả về một mục `{ status, value | reason }` cho mỗi item, theo thứ tự input. Phù hợp cho các item độc lập, nơi UI hiện \"1,986 uploaded, 14 failed - retry failed\".",
        ]),
        code("javascript", `
const outcomes = await mapWithConcurrency(files, 4, (file) => uploadPhoto(file), { stopOnError: false });

const failed = files.filter((_, i) => outcomes[i].status === "rejected");
showSummary({ uploaded: files.length - failed.length, failed: failed.length });
retryButton.onclick = () => mapWithConcurrency(failed, 4, (file) => uploadPhoto(file), { stopOnError: false });`, "bulkUpload.js"),
        p("Kết quả theo thứ tự input là thứ khiến lần thử lại đó khả thi: `outcomes[i]` luôn thuộc về `files[i]`, bất kể lượt upload nào xong trước. Giờ hãy tự xây pool."),
        challenge("chal_coding_203", "Giữ một nextIndex, một bộ đếm đang chạy và một mảng kết quả. Một vòng startMore() khởi động task khi running < limit và vẫn còn item - và dừng hẳn khi chế độ thất bại nhanh đã reject. Gọi nó một lần lúc bắt đầu và gọi lại mỗi khi một task settle; lưu mỗi kết quả vào đúng index của nó. Đừng quên danh sách rỗng."),

        h2("5. Hủy và backpressure"),
        p("Một lượt upload hàng loạt 2.000 ảnh mất vài phút. Người dùng sẽ đóng hộp thoại, chuyển trang hoặc mất mạng giữa chừng, và pool phải phản ứng. Hãy truyền một `AbortSignal` cho mọi task, và kiểm tra nó trước khi khởi động task mới:"),
        code("javascript", `
const controller = new AbortController();
cancelButton.addEventListener("click", () => controller.abort());

const outcomes = await mapWithConcurrency(
    files,
    4,
    async (file) => {
        controller.signal.throwIfAborted();                 // queued tasks never start
        return uploadPhoto(file, { signal: controller.signal });  // running ones are aborted
    },
    { stopOnError: false },
);`, "bulkUpload.js"),
        bullets([
            "**Ngừng khởi động, abort những gì đang chạy.** `throwIfAborted()` khiến mọi task còn trong hàng đợi lỗi ngay lập tức với một `AbortError`; truyền cùng signal đó cho `fetch` sẽ hủy các lượt upload đang trên đường truyền. Bên trong `uploadPhoto`, kết hợp nó với timeout cho từng request bằng `AbortSignal.any`, như ở bài 2.1.",
            "**Tách bị hủy khỏi bị lỗi.** Trong bản tóm tắt, các kết quả có reason là `AbortError` là \"đã hủy\", không phải \"thất bại\" - không ai muốn một huy hiệu lỗi màu đỏ vì đã bấm Cancel.",
            "**Báo tiến độ từ task.** Tăng một bộ đếm khi một task settle và cập nhật thanh tiến trình tối đa một lần mỗi frame - ý tưởng throttle ở bài 5.1.",
            "**Phản ứng với 429 bằng cách chậm lại.** Nếu API trả về `429 Too Many Requests`, một giới hạn cố định là quá cao. Hãy tôn trọng `Retry-After`, và thử lại với backoff và jitter (bài 3.3) thay vì nện tiếp vào cùng giới hạn đó.",
        ]),
        callout("tip", "Pool và hàng đợi phối hợp với nhau",
            "Một worker pool giới hạn lượng việc chạy cùng lúc. Khi các item được sinh ra dần theo thời gian thay vì đã biết hết từ đầu - ảnh vẫn đang resize, message đến từ một socket - hãy đặt một hàng đợi bất đồng bộ có giới hạn trước pool (bài 4.3) để bên sinh dữ liệu cũng chậm lại. Dự án cuối khóa (bài 6.3) dùng cùng ý tưởng pool với một lane cho mỗi bản ghi."),

        h2("6. Chọn giới hạn"),
        bullets([
            "**Upload và download tới một origin**: 3-6. Qua HTTP/1.1, hãy ở dưới 6 kết nối của trình duyệt để các request của chính ứng dụng vẫn đi qua được; qua HTTP/2 thêm vài cái nữa cũng được, nhưng body lớn dù sao cũng tranh nhau cùng một băng thông.",
            "**Lời gọi API có rate limit đã biết**: số đang chạy = tốc độ x độ trễ, trừ đi một biên an toàn cho các tab và người dùng khác sau cùng IP.",
            "**Công việc nặng CPU trong Web Worker** (resize, hash, parse): `navigator.hardwareConcurrency - 1` worker, để main thread giữ lại một nhân.",
            "**Các bước tốn kém trước lời gọi mạng**: giới hạn cả task, không chỉ `fetch` - nếu không, 2.000 lần resize vẫn chạy cùng lúc và làm đầy bộ nhớ.",
            "**Đo rồi mới tinh chỉnh**: theo dõi thời lượng task p95 và tỷ lệ lỗi trong khi tăng giới hạn. Khi thời lượng tăng mà thông lượng không tăng, bạn đã vượt qua điểm nghẽn.",
        ]),

        h2("7. Checklist"),
        bullets([
            "Không có `Promise.all(items.map(asyncFn))` trên input mà kích thước do người dùng quyết định - các đợt fan-out lớn đi qua một worker pool.",
            "Bộ giới hạn nhận task (hàm) và tự khởi động chúng; nó không bao giờ nhận promise đã đang chạy.",
            "Một slot trống được lấp lại ngay lập tức; các batch chờ thành viên chậm nhất của chúng không phải là thứ thay thế.",
            "Kết quả trả về theo thứ tự input, để mỗi kết quả có thể khớp với item của nó và các item lỗi có thể được thử lại.",
            "Chính sách lỗi được nêu rõ: thất bại nhanh ngừng khởi động task mới, chế độ thu thập trả về một kết quả cho mỗi item.",
            "Mọi task nhận một `AbortSignal`; việc hủy dừng các task đang xếp hàng và abort các task đang chạy, và được báo là \"đã hủy\", không phải \"thất bại\".",
            "Giới hạn được chọn dựa trên giới hạn kết nối, rate limit và bộ nhớ, và được hạ xuống khi server trả về 429.",
        ]),
    ],
});
