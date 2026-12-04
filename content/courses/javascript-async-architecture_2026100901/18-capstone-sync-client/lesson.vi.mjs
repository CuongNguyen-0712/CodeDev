// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Dự án cuối khóa: sync client offline-first chịu lỗi",
    description:
        "Kỹ thuật viên sửa phiếu công việc dưới tầng hầm và trong đường hầm; ứng dụng phải giữ mọi chỉnh sửa và gửi nó đúng một lần, đúng thứ tự. Thiết kế một outbox lưu bền các mutation, gộp các chỉnh sửa, đồng bộ nhiều bản ghi đồng thời nhưng mỗi bản ghi theo đúng thứ tự, tách lỗi tạm thời khỏi lỗi vĩnh viễn, dựa vào mutation id idempotent - và xây phần lõi của nó.",

    scenario: {
        role: "Trưởng nhóm frontend, ứng dụng web dịch vụ hiện trường (PWA cài đặt được cho kỹ thuật viên điều hòa - HVAC)",
        problem:
            "Chế độ offline v1 đã ra mắt hai tuần trước: các chỉnh sửa đi vào một mảng trong bộ nhớ và được phát lại từng cái một khi trình duyệt bắn \"online\". Danh sách lỗi: chỉnh sửa biến mất khi kỹ thuật viên đóng ứng dụng dưới tầng hầm; bộ phận điều phối thấy công việc nhảy từ \"done\" về lại \"on-site\"; một công việc bị lỗi validation đã chặn toàn bộ việc đồng bộ suốt một buổi chiều; và một khách hàng bị tính tiền linh kiện hai lần sau một lần thử lại. Product owner muốn có chế độ offline v2 trước mùa đông.",
    },

    content: [
        h2("1. Chế độ offline v1, và vì sao từng lỗi xảy ra"),
        p("Đây là v1, đã rút gọn. Từng dòng riêng lẻ đều hợp lý:"),
        code("javascript", `
const queue = [];                                // lives in memory only

export function saveJob(jobId, patch) {
    applyLocally(jobId, patch);                  // optimistic UI
    queue.push({ jobId, patch });
    if (navigator.onLine) replay();
}

async function replay() {
    while (queue.length > 0) {
        const { jobId, patch } = queue[0];
        try {
            await api.patchJob(jobId, patch);    // no id: the server cannot spot a duplicate
            queue.shift();
        } catch {
            await sleep(5000);                   // retry the same item forever
        }
    }
}

window.addEventListener("online", replay);       // a second replay() can start while one runs`, "sync-v1.js"),
        p("Mỗi lỗi trong danh sách ứng với một tính chất còn thiếu:"),
        bullets([
            "**Mất chỉnh sửa** - hàng đợi không được lưu bền. Đóng tab, hệ điều hành kill vì thiếu bộ nhớ hay một bản cập nhật đều xóa nó.",
            "**\"done\" nhảy về \"on-site\"** - hai sự kiện `online` khởi động hai vòng `replay()`. Cả hai gửi chỉnh sửa của cùng một công việc cùng lúc, và server áp dụng chúng theo bất kỳ thứ tự nào chúng đến.",
            "**Một công việc hỏng chặn mọi thứ** - một lỗi 422 bị thử lại mãi mãi ở đầu một hàng đợi duy nhất, nên không gì phía sau nó được gửi đi (head-of-line blocking).",
            "**Bị tính tiền hai lần** - server đã áp dụng một request mà response của nó bị mất, và lần thử lại áp dụng nó thêm lần nữa. Không có id thì một lần thử lại không thể phân biệt với một chỉnh sửa mới.",
        ]),
        p("v2 cần: một outbox lưu bền, thứ tự theo từng bản ghi với concurrency có giới hạn giữa các bản ghi, phân loại lỗi, mutation id idempotent và chỉ một lần flush tại một thời điểm. Bạn đã xây phần lớn các mảnh này trong khóa học; dự án cuối khóa là ghép chúng lại mà không đánh mất các đảm bảo của chúng."),

        h2("2. Outbox: lưu trước, đồng bộ sau"),
        p("Quy tắc của ứng dụng offline-first: chỉnh sửa của người dùng được **commit cục bộ** trước khi bất cứ thứ gì chạm đến mạng. Bản ghi cục bộ và mục outbox được ghi trong cùng một transaction IndexedDB, nên ứng dụng không bao giờ hiện một chỉnh sửa sẽ không được đồng bộ, hay đồng bộ một chỉnh sửa mà nó không hiện."),
        code("javascript", `
import { openDB } from "idb"; // a thin promise wrapper over IndexedDB

const db = await openDB("field-app", 1, {
    upgrade(db) {
        db.createObjectStore("jobs", { keyPath: "id" });
        db.createObjectStore("outbox", { keyPath: "seq", autoIncrement: true });
    },
});

export async function saveJob(job, patch) {
    const mutation = { id: crypto.randomUUID(), recordId: job.id, patch, createdAt: Date.now() };
    const tx = db.transaction(["jobs", "outbox"], "readwrite");
    await Promise.all([
        tx.objectStore("jobs").put({ ...job, ...patch }),   // what the UI shows
        tx.objectStore("outbox").add(mutation),             // what still has to reach the server
        tx.done,                                            // both or neither
    ]);
    return mutation;
}`, "outbox.js"),
        bullets([
            "**Id của mutation được tạo một lần, trên thiết bị, khi chỉnh sửa xảy ra** - không phải khi nó được gửi. Mọi lần thử lại của chỉnh sửa này đều mang cùng id đó.",
            "Key tự tăng của store outbox giữ các mục theo đúng thứ tự kỹ thuật viên đã thực hiện.",
            "Gọi `navigator.storage.persist()` một lần (ví dụ sau khi đăng nhập) để trình duyệt không xóa database khi thiếu dung lượng lưu trữ.",
        ]),

        h3("Gộp các chỉnh sửa"),
        p("Một kỹ thuật viên đổi trạng thái công việc ba lần khi đang dưới lòng đất. Gửi ba request là lãng phí, nhưng gộp chúng chỉ an toàn với một điều kiện: mục được gộp vào **chưa từng được gửi**. Kể từ lúc một mutation được gửi đi - dù có response quay về hay không - id và payload của nó bị đóng băng, và các chỉnh sửa mới cho cùng bản ghi trở thành một mục mới phía sau nó. Mục 5 cho thấy điều gì sai nếu làm khác đi."),
        callout("info", "Gộp cũng là một quyết định sản phẩm",
            "Một phép gộp nông ({ ...old, ...new }) là đúng cho các trường kiểu 'giá trị cuối thắng' như status hay ghi chú. Các thao tác cộng dồn - thêm linh kiện, đính thêm ảnh, tăng bộ đếm - không được gộp thành một giá trị duy nhất; hãy giữ chúng thành các mutation riêng hoặc thành một danh sách."),

        h2("3. Thứ tự theo bản ghi, concurrency giữa các bản ghi"),
        p("Hai chỉnh sửa của cùng một công việc phải đến server theo đúng thứ tự, từng cái một - nếu không \"on-site\" có thể vượt lên trước \"done\". Chỉnh sửa của các công việc khác nhau thì độc lập, nên có thể gửi song song. Điều đó cho sync client hình dạng của nó: **một lane cho mỗi bản ghi**, và một giới hạn chung về số lane chạy cùng lúc (cùng ý tưởng với worker pool ở bài 2.3)."),
        flow("sync", {
            alt: "Các chỉnh sửa từ form công việc được ghi vào một outbox IndexedDB theo thứ tự. Sync client gửi job-17 và job-18 trước vì maxInFlight là 2, rồi job-21 và job-30 ngay khi mỗi slot trống. Jobs API khử trùng lặp theo mutation id và các mutation thành công rời outbox. job-30 nhận lỗi 503 nên ở lại outbox cho lần flush sau.",
            caption: "Một lane cho mỗi bản ghi giữ các chỉnh sửa của một công việc theo đúng thứ tự và maxInFlight giới hạn số lane; thành công rời outbox, lỗi tạm thời ở lại.",
            poster: "sync-client-architecture",
            text: {
                title: "Một lane cho mỗi công việc qua outbox",
                "nodes.form": "Form công việc",
                "links.form-outbox": "ghi",
                "links.outbox-client": "đọc",
                "steps.0.caption": "Các chỉnh sửa được commit cục bộ và ghi vào outbox IndexedDB, theo đúng thứ tự kỹ thuật viên đã làm.",
                "steps.1.caption": "Sync client chạy một lane cho mỗi công việc, tối đa maxInFlight = 2 cùng lúc: job-17 và job-18 được gửi đi, job-21 chờ một slot trống.",
                "steps.1.beats.0.mark": "đang bay",
                "steps.1.beats.1.mark": "đang bay",
                "steps.2.caption": "API khử trùng lặp theo mutation id. job-17 và job-18 thành công và rời outbox; mỗi slot được giải phóng nhận ngay job kế tiếp, nên job-21 và job-30 cùng đang bay và maxInFlight = 2 được giữ.",
                "steps.2.beats.0.effect": "khử trùng lặp theo id",
                "steps.2.beats.1.mark": "đang bay",
                "steps.2.beats.3.mark": "đang bay",
                "steps.3.caption": "job-21 thành công và rời outbox. job-30 nhận lỗi 503, một lỗi tạm thời: nó ở lại outbox cho lần flush sau.",
                "steps.3.beats.2.effect": "503, lane bị giữ",
                "steps.3.beats.2.mark": "giữ cho lần flush sau",
            },
        }),
        p("Hai chi tiết quyết định thành bại:"),
        bullets([
            "**Một lane dừng ở lỗi tạm thời đầu tiên của nó.** Nếu m6 của job-30 nhận lỗi 503, một chỉnh sửa sau đó là m7 của job-30 không được gửi trong cùng lần flush - làm vậy sẽ áp dụng chỉnh sửa sau trước. Các lane khác tiếp tục bình thường.",
            "**Chỉ một lần flush tại một thời điểm.** `online`, `visibilitychange`, một timer và nút \"Sync now\" đều có thể bắn trong cùng một giây. Lời gọi `flush()` thứ hai nhập vào lần flush đang chạy thay vì khởi động một lần song song - ý tưởng single-flight, áp dụng ở phía client.",
        ]),

        h2("4. Phân loại lỗi và xây client"),
        p("Mỗi lời gọi kết thúc theo một trong ba cách, và mỗi cách cần một nơi khác nhau để đi. Phần khó là quyết định lỗi nào đáng để thử thêm lần nữa."),
        challenge("chal_quiz_js_631"),
        p("Việc phân loại nằm ở rìa, trong hàm giao tiếp HTTP, nên sync client chỉ phải đọc một cờ:"),
        code("javascript", `
async function sendMutation({ id, recordId, patch }) {
    const res = await fetch("/api/jobs/" + encodeURIComponent(recordId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Idempotency-Key": id },
        body: JSON.stringify(patch),
        signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return;

    const transient = res.status >= 500 || res.status === 408 || res.status === 429;
    throw Object.assign(new Error(res.status + " " + res.statusText), { retryable: transient });
}`, "sendMutation.js"),
        callout("tip", "Không rõ nghĩa là tạm thời",
            "Một lần fetch thất bại throw TypeError, và AbortSignal.timeout throw TimeoutError - không cái nào có status, và không cái nào mang cờ retryable. Hãy coi mọi lỗi không được đánh dấu rõ là vĩnh viễn là lỗi tạm thời. Cái giá của việc nhầm là một lần thử thừa; cái giá của sai lầm ngược lại là công sức bị mất của một kỹ thuật viên."),
        p("Lỗi vĩnh viễn không bị xóa lặng lẽ. Chúng được **gác lại**: chuyển sang danh sách \"Needs attention\" kèm lỗi, hiện trên công việc, và gửi tới hệ thống theo dõi lỗi. Lỗi tạm thời chờ lần flush tiếp theo, và khoảng chờ giữa các lần flush dùng backoff với jitter từ bài 3.3 - chính sách thử lại nằm ngoài flush, vốn chỉ chạy một lượt."),
        p("Giờ hãy xây phần lõi. Các bài kiểm thử điều khiển client của bạn bằng một `send` giả trên một đồng hồ ảo - kỹ thuật kiểm thử tất định từ bài 6.1 - để bạn thấy chính xác những lời gọi nào đã được thực hiện, theo thứ tự nào và bao nhiêu cái cùng lúc."),
        challenge("chal_coding_js_632", "Theo dõi, cho từng mục, xem nó có đang bay không và đã từng được thử chưa. Sau mỗi lời gọi settle, quét outbox từ đầu và khởi động mọi mục có bản ghi không bận và không bị giữ lại, trong khi số đang bay còn dưới maxInFlight. Resolve khi không còn gì đang bay. Giữ promise của lần flush đang chạy trong một biến và trả nó cho các bên gọi đồng thời."),

        h2("5. Mutation id idempotent trên server"),
        p("Client đảm bảo việc gửi theo kiểu **at-least-once**: một chỉnh sửa được thử lại cho đến khi server xác nhận. Server biến điều đó thành **tác động exactly-once** bằng cách ghi nhớ những mutation id nào nó đã áp dụng. Phép kiểm tra và phép cập nhật phải là một bước nguyên tử, nếu không hai lần thử lại đến cùng lúc đều có thể vượt qua phép kiểm tra:"),
        code("sql", `
WITH first_time AS (
    INSERT INTO processed_mutations (mutation_id, job_id)
    VALUES ($1, $2)
    ON CONFLICT (mutation_id) DO NOTHING
    RETURNING job_id
)
UPDATE jobs
SET status = $3, updated_at = now()
WHERE id = (SELECT job_id FROM first_time);   -- no row when the id was seen before`),
        p("Một bản trùng không chèn gì, không cập nhật gì, và API trả lời `200` như thể nó vừa thành công - mà xét từ phía client thì đúng là vậy. Khóa Node.js High Performance đi sâu vào idempotency key phía server (lưu response, hết hạn key, bản trùng đồng thời); với client, hợp đồng chỉ đơn giản là: cùng chỉnh sửa, cùng id, mãi mãi."),
        p("Hợp đồng đó có một hệ quả rất dễ bị phá vỡ bởi một tối ưu tưởng như vô hại:"),
        challenge("chal_quiz_js_633"),

        h2("6. Kết nối mọi thứ: trigger, hủy và trạng thái"),
        p("Sync client từ thử thách chỉ chạy một lượt. Ứng dụng quyết định **khi nào** chạy nó và **báo gì cho người dùng**:"),
        code("javascript", `
const client = createSyncClient({ send: sendMutation, maxInFlight: 4 });
let retryTimer = null;
let delay = 1_000;

async function sync(reason) {
    clearTimeout(retryTimer);
    if (!navigator.onLine) return setStatus({ kind: "offline", pending: await outboxCount() });

    setStatus({ kind: "syncing", reason });
    const summary = await client.flush();       // concurrent callers share this flush

    for (const { id, error } of summary.failed) await parkMutation(id, error);

    if (summary.pending.length === 0) {
        delay = 1_000;
        return setStatus({ kind: "synced", needsAttention: await parkedCount() });
    }
    const wait = withJitter(delay);             // backoff + jitter from lesson 3.3
    delay = Math.min(delay * 2, 60_000);
    retryTimer = setTimeout(() => sync("retry"), wait);
    setStatus({ kind: "waiting", pending: summary.pending.length, retryInMs: wait });
}

window.addEventListener("online", () => sync("online"));
window.addEventListener("offline", () => setStatus({ kind: "offline" }));
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") sync("visible");
});
syncNowButton.addEventListener("click", () => sync("manual"));`, "syncController.js"),
        bullets([
            "`navigator.onLine === true` chỉ có nghĩa là \"có một giao diện mạng nào đó đang bật\" - một captive portal hay một trạm phát sóng chết vẫn trông như online. Hãy coi nó là gợi ý để thử, không bao giờ là bằng chứng; việc phân loại lỗi lo phần còn lại.",
            "Trạng thái là một máy trạng thái nhỏ (bài 6.2): `offline`, `syncing`, `waiting`, `synced`, cộng một bộ đếm riêng cho các mutation bị gác lại. UI hiện một badge (\"3 edits waiting - retrying in 8 s\") thay vì một spinner nói dối.",
            "Khi đăng xuất, abort các lời gọi đang bay (truyền một `AbortSignal` vào `send`) và chỉ xóa outbox sau khi người dùng xác nhận họ sẽ mất các chỉnh sửa chưa đồng bộ.",
            "Background Sync API của Chromium có thể đánh thức service worker để flush sau khi tab đã đóng. Hãy dùng nó như một trigger bổ sung khi có; thiết kế outbox không phụ thuộc vào nó.",
        ]),
        callout("success", "v2 đã thay đổi gì cho các kỹ thuật viên",
            "Chỉnh sửa sống sót qua việc tải lại và ứng dụng bị kill vì chúng được commit vào IndexedDB trước. Chỉnh sửa của mỗi công việc đến đúng thứ tự, một công việc hỏng chỉ gác lại chỉnh sửa của chính nó, thử lại không còn tính tiền hai lần vì server khử trùng lặp theo mutation id, và badge trạng thái cho kỹ thuật viên biết chính xác còn bao nhiêu chỉnh sửa trên thiết bị."),

        h2("7. Checklist"),
        bullets([
            "Ghi thay đổi cục bộ và mục outbox trong một transaction IndexedDB; yêu cầu lưu trữ bền vững.",
            "Cho mỗi mutation một id do client tạo khi chỉnh sửa được thực hiện; gửi nó dưới dạng `Idempotency-Key` ở mọi lần thử.",
            "Chỉ gộp vào các mục chưa từng được gửi; id và payload của một mutation đã gửi bị đóng băng.",
            "Một lane cho mỗi bản ghi (thứ tự nghiêm ngặt, mỗi lúc một lời gọi), concurrency có giới hạn giữa các bản ghi.",
            "Một lỗi tạm thời giữ lại các chỉnh sửa sau đó của bản ghi của nó; các bản ghi khác tiếp tục đồng bộ.",
            "Phân loại ở rìa HTTP: lỗi được đánh dấu rõ là vĩnh viễn thì bị gác lại và hiển thị, mọi thứ khác được thử lại với backoff và jitter.",
            "Chỉ một lần flush tại một thời điểm: các trigger đồng thời nhập vào lần flush đang chạy.",
            "Server: chèn mutation id và áp dụng thay đổi một cách nguyên tử; bản trùng trả lời thành công mà không có side effect.",
            "Báo trạng thái đồng bộ bằng các state tường minh, gồm số chỉnh sửa còn trên thiết bị và những chỉnh sửa cần chú ý.",
        ]),
    ],
});
