// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Scale worker: concurrency, rate limit & tính công bằng",
    description:
        "Lần chấm lại hàng loạt của một giảng viên đặt 12.000 job lên trước bài nộp của mọi học viên, và autoscaler dựa trên CPU không hề nhúc nhích. Bạn sẽ học cách định cỡ concurrency của worker bằng định luật Little, vì sao thêm worker không còn giúp được khi một dịch vụ phía sau đã đầy, cách ngăn một tenant làm mọi người khác bị bỏ đói bằng lane, slot dành riêng và giới hạn theo tenant, vì sao độ ưu tiên có thể bỏ đói việc có độ ưu tiên thấp, và vì sao worker thiên về I/O nên scale theo tuổi của hàng đợi thay vì CPU.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev",
        problem:
            "Thứ Ba lúc 14:00, một giảng viên sửa một bài kiểm thử sai trong khóa TypeScript Foundations và bấm \"Regrade all submissions\". Nút này đưa 12.000 job chấm bài vào cùng hàng đợi chấm bài mà các bài nộp mới của học viên dùng. Tới 14:10, một học viên nộp bài phải chờ sau toàn bộ lần chấm lại: job cũ nhất đã 22 phút tuổi, và bộ phận hỗ trợ lại nhận ticket. Các worker chấm bài chạy với concurrency 1 trên 8 replica phía sau một autoscaler dựa trên CPU, và CPU của chúng ở mức 9%, nên autoscaler không thấy lý do gì để thêm worker. Trong kênh xử lý sự cố, có người đề xuất \"đặt replica lên 40 rồi để nó tự rút\".",
    },

    content: [
        h2("1. Sự cố: một job hàng loạt, mọi học viên đều phải chờ"),
        p("Tính năng chấm lại đã được kiểm thử với một khóa học có 40 bài nộp. Nó làm đúng như tên gọi: với mỗi bài nộp của khóa học, nó đưa vào hàng đợi một job chấm bài bình thường."),
        code("typescript", `
// courses/regrade.ts - the version that shipped
export async function regradeCourse(courseId: string, queue: Queue): Promise<number> {
    const submissions = await db.submissions.findMany({ where: { courseId } });
    for (const s of submissions) {
        await queue.add("grade", { submissionId: s.id });   // same queue, same priority as a learner's click
    }
    return submissions.length;
}`, "courses/regrade.ts"),
        p("Một hàng đợi FIFO công bằng với job, không công bằng với con người. 12.000 job chấm lại đến trước, nên mọi học viên bấm Submit sau 14:00 đều là job số 12.001 trở đi. Không có gì bị hỏng: worker đang bận, trình chạy code vẫn trả lời, lần chấm lại vẫn tiến triển. Hệ thống đơn giản là không biết rằng một học viên đang chờ một kết quả quan trọng hơn một giảng viên đang chờ 12.000 kết quả."),
        p("Từ đó nảy ra hai câu hỏi, và bài học này trả lời chúng theo thứ tự: worker thực sự có bao nhiêu năng lực xử lý, và chúng ta chia sẻ nó thế nào để một tenant không thể chiếm hết?"),

        h2("2. Đọc bằng chứng trước khi scale"),
        p("Dashboard của người trực lúc 14:10 (hàng đợi chấm bài và các dependency của nó):"),
        code("text", `
grading workers   replicas 8, concurrency 1 each, CPU 9%, active jobs 8 of 8
grading queue     depth 11,400, oldest age 22 min, completed ~150/min
grading job       processing time p50 3.0 s (code runner call 2.8 s)
code runner       max 16 concurrent executions, then 429 Too Many Requests
postgres          grading pool 20 connections, 8 in use`, "dashboard 14:10"),
        p("Trước khi thay đổi bất cứ thứ gì, hãy tìm xem khâu nào giới hạn thông lượng. Cả 8 slot đều bận, job dành phần lớn thời gian chờ trình chạy code, và trình chạy code có giới hạn cứng của riêng nó. Giới hạn đó là con số mà mọi quyết định scale phải tôn trọng: \"đặt lên 40\" chỉ là phỏng đoán cho tới khi bạn làm phép tính ở mục tiếp theo."),

        h2("3. Định luật Little: cần bao nhiêu job đang xử lý"),
        p("Định luật Little liên hệ ba giá trị trung bình của bất kỳ hệ thống hàng đợi ổn định nào: **số job đang xử lý = thông lượng x thời gian mỗi job** (L = lambda x W). Nó không cần giả định gì về cách job đến, điều đó làm nó trở thành công thức hữu ích nhất để định cỡ worker:"),
        bullets([
            "**Concurrency bạn cần** = tốc độ đến x thời gian xử lý. Chứng chỉ đến với tốc độ 30 mỗi phút (0,5 mỗi giây) và mất 4 s mỗi cái: 0,5 x 4 = trung bình 2 job đang xử lý. Hai slot chạy ở 100%, nên hãy cho 3 hoặc 4 để đón các đợt tăng đột biến.",
            "**Thông lượng bạn đạt được** = số slot / thời gian xử lý. 6 slot với 4 s mỗi job hoàn thành 1,5 job mỗi giây, 90 mỗi phút. Nếu lượt đến vượt quá mức đó trong thời gian dài, hàng đợi tăng không giới hạn cho tới khi lượt đến giảm.",
            "**Thời gian rút hết tồn đọng** = lượng tồn đọng / (năng lực - tốc độ đến). 5.400 chứng chỉ đang chờ với năng lực 90 mỗi phút và 30 đến mỗi phút mất 5.400 / 60 = 90 phút.",
        ]),
        h3("Thêm worker chỉ có ích cho tới khi một dịch vụ phía sau đầy"),
        p("Một worker chờ một hệ thống khác không thể chạy nhanh hơn hệ thống đó. Nếu nhà cung cấp email nhận 10 message mỗi giây, các worker email hoàn thành tối đa 10 mỗi giây, dù có 4 worker hay 400. Vượt quá điểm đó, worker thêm vào chỉ tạo thêm request bị từ chối (429), bị timeout, hoặc xếp hàng bên trong dịch vụ phía sau, và nếu những lỗi đó được thử lại (bài 3), chúng thêm tải đúng lúc dịch vụ phía sau đã bão hòa."),
        p("Vì vậy, cận trên hữu ích cho tổng số slot là: **giới hạn của dịch vụ phía sau / tỷ lệ thời gian job dành trong dịch vụ đó**, trừ đi mọi thứ khác dùng chung dịch vụ đó. Hãy đếm slot trên mọi replica, `replicas x concurrency per replica`, và so sánh tổng đó với từng tài nguyên dùng chung: trình chạy code, pool kết nối database, rate limit của một API bên thứ ba."),
        callout("info", "Khi thời gian xử lý tăng theo concurrency",
            "Định luật Little giả định thời gian mỗi job không đổi. Khi các worker tranh nhau một lock, một hàng database nóng hoặc một CPU dùng chung, thêm worker làm mọi job chậm đi, và quá một điểm nào đó, tổng thông lượng giảm xuống. Nếu thời gian xử lý tăng khi bạn thêm slot trong một bài kiểm thử tải, bạn đã tìm thấy điểm đó: dừng lại ở đó và sửa sự tranh chấp thay vì scale."),

        h2("4. Tính công bằng: lane, slot dành riêng và giới hạn theo tenant"),
        p("Năng lực xử lý là nửa đầu. Nửa sau là ai được dùng nó. Ba công cụ, từ đơn giản nhất tới linh hoạt nhất:"),
        numbered([
            "**Lane riêng cho những cam kết khác nhau.** Bài nộp của học viên (có người đang nhìn vòng xoay chờ) và một lần chấm lại hàng loạt (có người sẽ quay lại xem sau) là những sản phẩm khác nhau. Hãy đặt chúng vào các hàng đợi khác nhau, `grading` và `grading-bulk`, với SLO về tuổi riêng biệt.",
            "**Slot dành riêng.** Cho việc hàng loạt tối đa một phần cố định của số slot, ví dụ 4 trên 16, và chỉ cho nó mượn phần còn lại khi lane tương tác đang trống. Khi đó một học viên chờ nhiều nhất là một job đang chạy hoàn thành, không bao giờ phải chờ cả lần chấm lại.",
            "**Giới hạn theo tenant.** Trong một lane, giới hạn số job của một tenant (một giảng viên, một khóa học, một tổ chức) chạy cùng lúc. Khi đó hai giảng viên chấm lại cùng lúc sẽ chia nhau các slot hàng loạt thay vì người đầu tiên chiếm hết.",
        ]),
        p("Đây là một scheduler kết hợp cả ba. Worker hỏi nó job tiếp theo thay vì lấy trực tiếp từ hàng đợi; nó là TypeScript thuần, nên có thể kiểm thử hành vi của nó mà không cần broker nào:"),
        code("typescript", `
// grading/fairScheduler.ts
export interface Job { id: string; tenant: string; lane: "interactive" | "bulk" }
export interface Limits { slots: number; bulkSlots: number; perTenant: number }

export class FairScheduler {
    private lanes = { interactive: [] as Job[], bulk: [] as Job[] };
    private perTenant = new Map<string, number>();   // tenant -> jobs running
    private running = 0;
    private bulkRunning = 0;

    constructor(private limits: Limits) {}

    enqueue(job: Job): void {
        this.lanes[job.lane].push(job);
    }

    /** The next job to start, or null when no slot may be used now. */
    next(): Job | null {
        if (this.running >= this.limits.slots) return null;
        let job = this.take("interactive");
        const bulkMayRun = this.bulkRunning < this.limits.bulkSlots || this.lanes.interactive.length === 0;
        if (!job && bulkMayRun) job = this.take("bulk");
        if (!job) return null;
        this.running++;
        if (job.lane === "bulk") this.bulkRunning++;
        this.perTenant.set(job.tenant, (this.perTenant.get(job.tenant) ?? 0) + 1);
        return job;
    }

    done(job: Job): void {
        this.running--;
        if (job.lane === "bulk") this.bulkRunning--;
        this.perTenant.set(job.tenant, (this.perTenant.get(job.tenant) ?? 1) - 1);
    }

    // shortcut: a linear scan; with many tenants keep one sub-queue per tenant and round-robin over them
    private take(lane: "interactive" | "bulk"): Job | null {
        const queue = this.lanes[lane];
        const i = queue.findIndex((j) => (this.perTenant.get(j.tenant) ?? 0) < this.limits.perTenant);
        return i === -1 ? null : queue.splice(i, 1)[0];
    }
}`, "grading/fairScheduler.ts"),
        p("Một bài kiểm thử tái hiện sự cố và chứng minh bản sửa chỉ cần vài dòng: đưa vào 12.000 job hàng loạt của một giảng viên, rồi một job tương tác, và kiểm tra rằng job tương tác được trả về ngay ở lần gọi `next()` kế tiếp tìm thấy một slot trống."),
        code("typescript", `
const s = new FairScheduler({ slots: 16, bulkSlots: 4, perTenant: 4 });
for (let i = 0; i < 12_000; i++) s.enqueue({ id: \`r\${i}\`, tenant: "instructor-lan", lane: "bulk" });
const started = [s.next(), s.next(), s.next(), s.next(), s.next()];
console.assert(started.filter(Boolean).length === 4, "one instructor gets at most 4 slots");
s.enqueue({ id: "sub-90001", tenant: "learner-17", lane: "interactive" });
console.assert(s.next()?.id === "sub-90001", "a learner does not wait behind the regrade");`, "fairScheduler.test.ts"),
        h3("Độ ưu tiên, và tình trạng bỏ đói mà chúng gây ra"),
        p("Hầu hết broker cung cấp độ ưu tiên cho job (BullMQ có tùy chọn `priority` trên job, RabbitMQ có priority queue). Độ ưu tiên nghiêm ngặt thì đơn giản, và nó có một cạnh sắc: chừng nào việc ưu tiên cao vẫn tiếp tục đến, việc ưu tiên thấp không bao giờ được chạy. Trong một tuần thi, lane hàng loạt có thể phải chờ nhiều ngày. Nếu bạn dùng độ ưu tiên, hãy thêm một đảm bảo cho lane thấp, như một slot dành riêng hoặc một tuổi tối đa mà sau đó job được nâng hạng, và đặt SLO về tuổi cho mọi lane để tình trạng bỏ đói hiện lên trên dashboard thay vì trong email của một giảng viên."),
        h3("Rate limit là cùng một ý tưởng, đo theo giây"),
        p("Giới hạn concurrency giới hạn số job đang xử lý; rate limit giới hạn số job bắt đầu mỗi giây. Dùng rate limit khi dịch vụ phía sau công bố một giới hạn như vậy (số message mỗi giây của nhà cung cấp email, số request mỗi phút của một API) và giới hạn concurrency khi dịch vụ phía sau giới hạn số việc đồng thời (16 lượt thực thi của trình chạy code, một pool database). Cả hai đều phải **toàn cục trên mọi replica**: giới hạn 10 mỗi giây được cấu hình trong mỗi replica trên 8 replica là giới hạn 80. Tùy chọn `limiter` của worker BullMQ được áp dụng theo hàng đợi trên các worker; hãy xem tài liệu thư viện của bạn để biết limiter của nó có phạm vi nào trước khi dựa vào nó."),

        h2("5. Autoscale theo tuổi của hàng đợi, không theo CPU"),
        p("CPU là tín hiệu scale tốt cho những việc dùng CPU. Một worker chấm bài dành phần lớn thời gian mỗi job để chờ mạng, nên CPU của nó luôn thấp dù đang rảnh hay có 20 phút tồn đọng. Hãy scale theo thứ bạn đã cam kết: tuổi của job chờ lâu nhất (bài 10), hoặc lượng tồn đọng trên mỗi worker, với mức tối đa bị chặn bởi giới hạn của dịch vụ phía sau ở mục 3:"),
        code("typescript", `
// ops/desiredReplicas.ts - called every 30 s by the scaling job
export function desiredReplicas(
    m: { arrivalsPerSec: number; processingSec: number; depth: number; oldestAgeSec: number },
    c: { perReplica: number; min: number; max: number; drainWithinSec: number; ageSloSec: number },
): number {
    const steady = m.arrivalsPerSec * m.processingSec;              // Little's Law: jobs in progress
    const behind = m.oldestAgeSec > c.ageSloSec / 2;                 // act before the SLO is broken
    const drain = behind ? (m.depth * m.processingSec) / c.drainWithinSec : 0;
    const slots = Math.ceil((steady + drain) * 1.2);                 // 20% headroom for bursts
    return Math.min(c.max, Math.max(c.min, Math.ceil(slots / c.perReplica)));
}`, "ops/desiredReplicas.ts"),
        bullets([
            "`max` không phải là một thiết lập chi phí: nó là `floor(downstream limit / perReplica)`. Vượt quá nó, replica thêm vào chỉ tạo ra 429.",
            "Scale xuống từ từ (ví dụ, chỉ sau 10 phút dưới mục tiêu) để một hàng đợi rút theo từng đợt không làm số replica dao động liên tục.",
            "Các autoscaler hướng sự kiện như KEDA có scaler cho SQS, RabbitMQ và các hàng đợi dựa trên Redis, đọc độ dài hàng đợi trên mỗi replica; cấp cho chúng tuổi, hoặc một mục tiêu tồn đọng suy ra từ tuổi, đi theo cùng ý tưởng.",
        ]),

        challenge("chal_quiz_bjm_421"),

        h2("6. Cách kiểm chứng một thay đổi về scale"),
        bullets([
            "**Tìm điểm bão hòa trong bài kiểm thử tải.** Trên staging, thay trình chạy code bằng một bản giả ngủ đúng bằng p50 đã đo và áp dụng cùng giới hạn concurrency. Tăng số slot từng bước và vẽ số job hoàn thành mỗi phút: thông lượng tăng, rồi đi ngang ở giới hạn của dịch vụ phía sau. Điểm gãy của đường cong đó là `max` của bạn.",
            "**Phát lại sự cố.** Đưa vào 12.000 job hàng loạt, rồi nộp bài với tư cách học viên và đo thời gian nhận kết quả. Với lane và slot dành riêng, kết quả phải đến trong khoảng một lần thời gian xử lý cộng thời gian chờ bình thường, không phải sau lần chấm lại.",
            "**Theo dõi dịch vụ phía sau trong khi scale.** Phản hồi 429, thời gian chờ pool kết nối và timeout tăng lên trong khi thông lượng đi ngang nghĩa là bạn đã vượt giới hạn.",
            "**Kiểm tra autoscaler bằng một lượng tồn đọng giả lập.** Tạm dừng worker cho tới khi tuổi lâu nhất vượt nửa SLO, cho chạy lại, và xác nhận số replica tăng lên, dừng ở `max`, và giảm xuống lại sau khi hàng đợi rút hết.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Scale replica vượt quá một dịch vụ phía sau dùng chung.** Cách nhận ra: replica tăng lên, số job hoàn thành mỗi phút thì không, và xuất hiện 429 hoặc timeout của pool.",
            "**Một hàng đợi cho cả việc tương tác lẫn việc hàng loạt.** Cách nhận ra: tuổi lâu nhất của hàng đợi tương tác tăng vọt mỗi khi ai đó bắt đầu một lần import, chấm lại hoặc backfill.",
            "**Giới hạn theo replica cộng dồn lại.** Một rate limit hoặc giới hạn concurrency được cấu hình bên trong mỗi tiến trình worker sẽ nhân lên theo số replica. Cách nhận ra: dịch vụ phía sau thấy gấp N lần giới hạn đã cấu hình sau một lần scale lên.",
            "**Độ ưu tiên nghiêm ngặt mà không có mức sàn.** Cách nhận ra: tuổi lâu nhất của lane ưu tiên thấp chỉ tăng trong các giai đoạn bận rộn và không bao giờ trở về bình thường.",
            "**Autoscale dựa trên CPU cho worker thiên về I/O.** Cách nhận ra: replica ở mức tối thiểu trong lúc tồn đọng, và CPU vẫn thấp trong khi mọi slot đều bận.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Định cỡ worker bằng định luật Little: số slot cần = tốc độ đến x thời gian xử lý, cộng phần dự phòng; thông lượng bị chặn bởi dịch vụ phía sau dùng chung hẹp nhất, đếm trên mọi replica.",
            "Chia sẻ năng lực xử lý có chủ đích: lane riêng cho việc tương tác và việc hàng loạt, slot dành riêng, giới hạn theo tenant, và SLO về tuổi cho mọi lane để tình trạng bỏ đói hiện ra.",
            "Autoscale worker thiên về I/O theo tuổi của hàng đợi hoặc lượng tồn đọng trên mỗi worker, không bao giờ vượt giới hạn của dịch vụ phía sau, và scale xuống từ từ.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu BullMQ: concurrency, rate limiting và job priorities - docs.bullmq.io (hãy kiểm tra phiên bản hiện hành)",
            "Amazon Builders' Library: Timeouts, retries, and backoff with jitter - vì sao thử lại làm tăng tải lên một dependency đang quá tải - aws.amazon.com/builders-library",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Với mỗi hàng đợi bạn vận hành, viết một dòng: tốc độ đến lúc cao điểm, thời gian xử lý p50, số slot, giới hạn của dịch vụ phía sau. Tính concurrency bạn cần và mức tối đa hợp lý theo định luật Little, rồi so sánh chúng với thiết lập replica hiện tại. Sau đó mở rộng FairScheduler với round-robin giữa các tenant hàng loạt và viết một bài kiểm thử trong đó hai giảng viên chấm lại cùng lúc."),
    ],
});
