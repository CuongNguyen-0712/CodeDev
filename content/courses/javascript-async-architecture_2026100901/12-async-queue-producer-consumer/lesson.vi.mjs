// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Producer/consumer với hàng đợi bất đồng bộ có giới hạn",
    description:
        "Thả 800 tấm ảnh vào một cuộc chat khiến bộ tạo thumbnail chạy nhanh hơn bộ upload cho đến khi tab bị kill. Hãy tách producer và consumer bằng một hàng đợi bất đồng bộ có giới hạn: push chờ khi hàng đợi đầy, pull chờ khi hàng đợi rỗng, close xả hết một cách gọn gàng, và consumer đọc nó bằng for await.",

    scenario: {
        role: "Kỹ sư frontend, web client của một ứng dụng chat cho team",
        problem:
            "Thứ Ba, 14:20. Một kỹ thuật viên hiện trường kéo 800 tấm ảnh từ một lần kiểm tra công trường vào một cuộc chat trên iPad. Một Web Worker biến mỗi tấm ảnh thành một bản xem trước đã nén trong khoảng 40 ms, nhưng mỗi lần upload qua kết nối 4G ở công trường mất khoảng 2 giây. Các bản xem trước chất đống trong một mảng - sau một phút tab giữ 1,6 GB blob và Safari tải lại trang, làm mất cả lô. Trên máy tính để bàn thì nó \"chạy được\", trong khi quạt quay rộn lên vì vòng lặp polling 50 ms của consumer.",
    },

    content: [
        h2("1. Sự cố"),
        p("Luồng upload được chia thành hai phần dùng chung một mảng thông thường:"),
        code("javascript", `
const pending = [];

// Producer: fast (about 40 ms per photo in a Web Worker)
async function addPhotos(files) {
    for (const file of files) {
        pending.push({ file, preview: await thumbnails.render(file) });
    }
}

// Consumer: slow (about 2 s per upload on 4G)
async function uploadLoop() {
    while (true) {
        const job = pending.shift();
        if (!job) {
            await sleep(50);                 // poll: is there anything yet?
            continue;
        }
        await upload(job);
    }
}`, "photoUpload.js"),
        p("Chia công việc là ý đúng: render và upload chạy ở tốc độ khác nhau và không nên chặn nhau. Nhưng mảng nằm giữa chúng có ba khiếm khuyết:"),
        bullets([
            "**Không giới hạn**: producer không bao giờ chậm lại. Sau 60 giây có khoảng 1.500 bản xem trước đã render và 30 bản đã upload; bộ nhớ tăng theo phần chênh lệch.",
            "**Polling**: một mảng rỗng được kiểm tra 20 lần mỗi giây mãi mãi, kể cả khi sẽ chẳng bao giờ có gì đến - và mọi phần tử phải chờ tới 50 ms vô ích.",
            "**Không có điểm kết thúc**: consumer không phân biệt được \"chưa có gì\" với \"sẽ không bao giờ có gì nữa\", nên vòng lặp không bao giờ xong và không ai biết khi nào cả lô đã hoàn tất.",
        ]),

        h2("2. Tách rời bằng một buffer có giới hạn"),
        p("Pattern **producer/consumer** đặt một hàng đợi giữa code tạo ra công việc và code thực hiện nó. Nó xuất hiện khắp nơi ở frontend: upload, sự kiện analytics được gom lô để gửi, message từ WebSocket được ghi vào IndexedDB, các chunk được trao cho một Web Worker."),
        bullets([
            "Producer và consumer có thể có **tốc độ khác nhau** mà vẫn chạy đồng thời.",
            "Mỗi bên có thể có **nhiều thực thể**: bộ chọn file, kéo-thả và dán đều sinh dữ liệu; hai slot upload tiêu thụ.",
            "Buffer hấp thụ các **đợt dồn dập**: 30 tấm ảnh thả vào cùng lúc không nhất thiết phải upload cùng lúc.",
        ]),
        p("Buffer chỉ hấp thụ các đợt dồn dập. Nếu producer nhanh hơn **tính trung bình**, buffer nào rồi cũng đầy, và bạn phải quyết định điều gì xảy ra khi đó. Đây là quyết định thiết kế quan trọng nhất của hàng đợi:"),
        numbered([
            "**Chờ (backpressure)**: `push()` trả về một promise ở trạng thái pending cho đến khi có chỗ. Producer tạm dừng. Đúng cho upload, export, mọi trường hợp mà từng phần tử đều quan trọng.",
            "**Bỏ phần tử mới nhất hoặc cũ nhất**: đúng cho telemetry hoặc dữ liệu kiểu \"giá trị mới nhất thắng\" như vị trí con trỏ hay cập nhật tiến trình.",
            "**Lỗi**: reject lần push và để bên gọi quyết định - hữu ích ở ranh giới hệ thống, ví dụ một ô soạn tin chat bảo người dùng gõ chậm lại.",
        ]),
        callout("info", "Không phải bộ giới hạn concurrency",
            "Một worker pool giới hạn số task chạy cùng lúc. Một hàng đợi có giới hạn giới hạn lượng công việc đã xong nhưng chưa được tiêu thụ có thể chất đống giữa hai tầng. Pipeline thực tế thường dùng cả hai: hàng đợi giữa các tầng, pool bên trong một tầng."),

        h2("3. Chờ mà không polling"),
        p("Một hàng đợi bất đồng bộ không bao giờ polling. Khi một thao tác chưa thể hoàn tất, nó trả về một promise và **lưu hàm `resolve` của promise đó** vào một danh sách chờ. Thao tác ngược lại sẽ settle nó sau. Ý tưởng ở dạng nhỏ nhất - một hộp thư cho message của socket với một danh sách chờ:"),
        code("javascript", `
function createMailbox(socket) {
    const backlog = [];
    const waiting = [];                       // resolve functions of pending receive() calls

    socket.addEventListener("message", (event) => {
        const resolve = waiting.shift();
        if (resolve) resolve(event.data);     // someone is waiting: hand it over directly
        else backlog.push(event.data);        // nobody is waiting: keep it
    });

    return {
        receive() {
            if (backlog.length > 0) return Promise.resolve(backlog.shift());
            return new Promise((resolve) => waiting.push(resolve));
        },
    };
}`),
        p("Hộp thư này không giới hạn - socket không thể tạm dừng, nên nó chỉ có thể giữ hoặc bỏ. Một hàng đợi có giới hạn cần **hai** danh sách chờ, mỗi bên một danh sách:"),
        bullets([
            "**Consumer đang chờ** chỉ tồn tại khi buffer rỗng. Một `push()` nên trao phần tử của nó thẳng cho consumer chờ lâu nhất.",
            "**Producer đang chờ** chỉ tồn tại khi buffer đầy. Khi một `pull()` lấy một phần tử và giải phóng một slot, phần tử của producer chờ lâu nhất được chuyển vào buffer và `push()` của nó resolve.",
            "Cả hai danh sách đều FIFO, nên phần tử rời đi theo thứ tự `push()` được gọi và không ai bị bỏ đói.",
        ]),
        flow("queue", {
            alt: "Một producer push img 7, img 8 và img 9 vào một buffer sức chứa 3. Lần push img 10 phải chờ vì buffer đầy. Khi uploader pull img 7, lần push đang chờ chuyển vào buffer và resolve; sau đó uploader làm cạn buffer và lần pull kế tiếp của nó phải chờ.",
            caption: "Mọi lần push và pull phải xử lý ba trạng thái. Producer đang chờ chỉ tồn tại khi buffer đầy, consumer đang chờ chỉ tồn tại khi nó rỗng.",
            poster: "bounded-queue-states",
            text: {
                title: "Một hàng đợi có giới hạn: đầy, chờ, rồi cạn",
                "rows.waiting": "đang chờ",
                "steps.0.caption": "Một producer push img 7, img 8 và img 9 vào một buffer sức chứa 3. Mỗi lần push resolve ngay.",
                "steps.1.caption": "Buffer đầy, nên push(img 10) vẫn ở trạng thái pending. Producer chờ thay vì chất đống việc, và không có gì bị bỏ.",
                "steps.1.effect": "push đang chờ",
                "steps.2.caption": "Uploader pull img 7 và giải phóng một slot. Lần push đang chờ chuyển vào buffer và promise của nó resolve.",
                "steps.2.beats.0.effect": "đang upload img 7",
                "steps.2.beats.1.effect": "push đã resolve",
                "steps.3.caption": "Uploader tiếp tục pull cho đến khi buffer rỗng. Khi đó lần pull kế tiếp chờ lần push kế tiếp.",
                "steps.3.beats.2.effect": "pull chờ, buffer rỗng",
            },
        }),

        h2("4. Ngữ nghĩa của close"),
        p("Không có cách kết thúc, một vòng lặp của consumer không bao giờ xong được. `close()` nghĩa là **\"không có phần tử mới\"** - không phải \"vứt bỏ những gì bạn đang có\". Hãy làm đúng các chi tiết, vì mỗi lỗi hỏng theo một kiểu khác nhau, lặng lẽ:"),
        bullets([
            "Các phần tử đã được nhận vẫn được giao. Consumer chỉ thấy điểm kết thúc, `{ done: true }`, sau khi buffer đã xả hết.",
            "Consumer đang chờ trên một hàng đợi rỗng được đánh thức với `{ done: true }`. Quên điều này khiến vòng `for await` của chúng treo mãi, giữ nguyên mọi thứ chúng đang giữ.",
            "`push()` sau `close()` reject với một lỗi như `QUEUE_CLOSED`. Lặng lẽ bỏ qua nó sẽ che giấu một race trong producer.",
            "Điểm kết thúc của stream là một kết quả bình thường, không phải lỗi: các lần pull đang chờ resolve, chúng không reject. Nếu cần báo lỗi, hãy thêm một hàm `fail(error)` riêng khiến mọi lần pull reject.",
        ]),
        challenge("chal_quiz_js_431"),

        h2("5. Hàng đợi như một async iterator"),
        p("Consumer không nên phải tự viết vòng lặp `pull()`. Nếu hàng đợi cài đặt `[Symbol.asyncIterator]`, một consumer chỉ là một vòng `for await`, tự kết thúc khi hàng đợi đã đóng và xả hết:"),
        code("javascript", `
const queue = createAsyncQueue({ capacity: 8 });

async function addPhotos(files) {
    try {
        for (const file of files) {
            const preview = await thumbnails.render(file);
            await queue.push({ file, preview });   // pauses while 8 previews are waiting
        }
    } finally {
        queue.close();                             // also on error: let the uploaders finish
    }
}

async function uploader(slot) {
    for await (const job of queue) {               // ends after close() and the last item
        await upload(job, { slot });
    }
}

await Promise.all([addPhotos(files), uploader(1), uploader(2)]);
ui.showDone();`, "photoUpload.js"),
        p("Bộ nhớ giờ có một mức trần cứng: tối đa 8 bản xem trước trong buffer cộng một bản đang chờ bên trong một `push()` pending, cộng hai bản đang upload - bất kể thả vào 8 hay 8.000 tấm ảnh. Producer render đúng bằng tốc độ upload xả ra, và khi lần upload cuối cùng xong, `Promise.all` resolve."),
        callout("tip", "Hai consumer, một hàng đợi",
            "Không như một generator object đơn lẻ, hàng đợi trao một iterator mới cho mỗi vòng for await, và tất cả cùng pull từ một buffer. Mỗi job đến đúng một uploader - bên nào xin trước."),
        challenge("chal_coding_js_432", "Xử lý ba trạng thái trong mỗi thao tác: còn chỗ, đầy và rỗng. Một lần push vào hàng đợi rỗng có consumer đang chờ nên trao phần tử trực tiếp; một lần pull giải phóng slot nên cho producer chờ lâu nhất vào."),

        h2("6. Backpressure xuyên qua một Web Worker"),
        p("`postMessage` không có backpressure: một worker có thể post bản xem trước nhanh hơn nhiều so với tốc độ main thread dùng chúng, và mọi message đều được xếp hàng trong bộ nhớ. Hãy mang tín hiệu của hàng đợi qua ranh giới bằng **credit**: worker chỉ render bằng đúng số bản xem trước mà main thread đã xin."),
        code("javascript", `
// main thread
const WINDOW = 4;
worker.onmessage = async ({ data: job }) => {
    await queue.push(job);                       // waits while the queue is full
    worker.postMessage({ type: "credit", count: 1 });
};
worker.postMessage({ type: "start", files, credits: WINDOW });

// thumbnail.worker.js
let credits = 0;
let next = 0;
let files = [];
let rendering = false;

self.onmessage = ({ data }) => {
    if (data.type === "start") {
        files = data.files;
        credits = data.credits;
    } else if (data.type === "credit") {
        credits += data.count;
    }
    pump();
};

async function pump() {
    if (rendering) return;
    rendering = true;
    while (credits > 0 && next < files.length) {
        credits -= 1;
        const file = files[next++];
        self.postMessage({ file, preview: await renderPreview(file) });
    }
    rendering = false;
}`),
        p("Tối đa `WINDOW` bản xem trước đang bay (in flight) giữa worker và hàng đợi, nên giới hạn được giữ từ đầu đến cuối - từ khâu render, qua hàng đợi, đến uploader."),
        callout("warning", "Mỗi chặng không giới hạn đều phá vỡ giới hạn",
            "Một hàng đợi có giới hạn chỉ bảo vệ bộ nhớ nếu mọi tầng phía trước nó cũng chờ. Một postMessage không giới hạn, một push() không được await, hay một event listener push mà không kiểm tra kết quả - mỗi thứ đều tái tạo lại cái mảng ban đầu."),

        h2("7. Checklist"),
        bullets([
            "Đặt một hàng đợi giữa các tầng chạy ở tốc độ khác nhau; không bao giờ dùng chung một mảng thông thường rồi polling nó.",
            "Giới hạn nó, và chủ động chọn điều xảy ra khi nó đầy: chờ, bỏ phần tử mới nhất hoặc cũ nhất, hoặc lỗi.",
            "Chờ bằng các hàm `resolve` được lưu lại - một danh sách FIFO cho producer đang chờ, một cho consumer đang chờ.",
            "Producer phải `await push()`; chính promise pending đó là backpressure.",
            "`close()`: reject các lần push mới, xả hết các phần tử đã nhận, rồi trả lời `{ done: true }` - và đánh thức các consumer đang chờ.",
            "Cung cấp `[Symbol.asyncIterator]` để consumer chỉ là một vòng `for await` tự kết thúc.",
            "Mang backpressure qua các ranh giới không có nó, như `postMessage`, bằng credit.",
        ]),
    ],
});
