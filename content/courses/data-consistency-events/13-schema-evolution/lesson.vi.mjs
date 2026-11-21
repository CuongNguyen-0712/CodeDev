// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Thay đổi schema event mà không làm hỏng consumer",
    description:
        "Một pull request đổi tên userId thành learnerId và đổi percent từ thang 0-100 thành phân số 0-1 trong event ProgressRecorded. Consumer của bảng xếp hạng đẩy mọi event mới vào dead-letter queue, còn service chứng chỉ ngừng cấp chứng chỉ mà không có một lỗi nào. Bạn sẽ học vì sao một event là một hợp đồng sống lâu hơn code của nó, thay đổi nào là thay đổi bằng cách thêm vào, tolerant reader và upcaster giữ event cũ và mới trong cùng một đường code ra sao, schema registry kiểm tra được gì và không kiểm tra được gì, vì sao một tên trường không bao giờ được mang ý nghĩa mới, và cách cho một loại event nghỉ hưu.",

    scenario: {
        role: "Kỹ sư backend trong team tiến độ học tập, nền tảng học CodeDev",
        problem:
            "Thứ Ba 11:05, release 2026.10.3 của service tiến độ được triển khai cùng một lần \"dọn dẹp\" event ProgressRecorded: userId được đổi tên thành learnerId cho khớp hướng dẫn đặt tên mới, và percent trở thành phân số từ 0 đến 1 vì vòng tiến độ mới trên mobile muốn vậy. Tới 11:20, dead-letter queue của consumer bảng xếp hạng chứa 3.914 message. Service chứng chỉ không có cảnh báo nào: log của nó sạch, nhưng nó không cấp chứng chỉ nào từ 11:05, trong khi bình thường khoảng 40 chứng chỉ mỗi giờ. Thứ Tư, team dữ liệu replay topic tiến độ từ offset 0 để dựng lại một read model, và code consumer mới họ triển khai cho việc đó crash ngay ở event đầu tiên từ năm 2025.",
    },

    content: [
        h2("1. Sự cố: một lần dọn dẹp làm hỏng hai consumer theo hai cách khác nhau"),
        p("Service tiến độ publish `ProgressRecorded` qua outbox của nó (bài 1.3) mỗi khi một người học hoàn thành một bài. Ba service tiêu thụ nó: bảng xếp hạng, service chứng chỉ và, từ tháng trước, một read model của team dữ liệu. Đây là diff đã được triển khai:"),
        code("typescript", `
 // progress/events.ts
 export interface ProgressRecorded {
   eventId: string;
   enrollmentId: string;
-  userId: string;
+  learnerId: string;          // naming guide: "learner", not "user"
   courseId: string;
-  percent: number;            // 0..100
+  percent: number;            // 0..1, the mobile ring wants a fraction
   occurredAt: string;
 }`, "progress/events.ts (diff of release 2026.10.3)"),
        p("Trình biên dịch TypeScript không phàn nàn gì: producer và các bài kiểm thử của chính nó thống nhất với nhau. Các consumer nằm ở repository khác, được triển khai theo lịch riêng, và đọc byte từ một topic chứ không đọc interface này. Mỗi consumer hỏng theo một kiểu:"),
        bullets([
            "**Bảng xếp hạng** validate mọi event và yêu cầu `userId`. Mọi event mới đều không qua validate và đi vào dead-letter queue. Ồn ào, dễ thấy, chưa mất gì.",
            "**Service chứng chỉ** cấp chứng chỉ khi `percent >= 100`. Một phân số không bao giờ bằng hoặc lớn hơn 100, nên điều kiện đơn giản là không bao giờ đúng. Không lỗi, không DLQ, không một dòng log. Im lặng và tệ hơn nhiều.",
            "**Lần replay hôm thứ Tư** chạy code consumer viết theo hình dạng mới trên các event từ năm 2025. Event cũ có `userId` và phần trăm tới 100, code không lường trước cả hai.",
        ]),

        h2("2. Đọc bằng chứng"),
        code("text", `
leaderboard-consumer  11:05:14  WARN  validation failed, sending to DLQ
  eventId=evt_9f31 type=ProgressRecorded
  issues=[{"path":["userId"],"message":"Required"}]
leaderboard-consumer  11:20:00  INFO  dlq.depth=3914

certificate-service   11:00-12:00  certificates_issued_total  +0   (same hour last week: +41)
certificate-service   logs since 11:05: 0 WARN, 0 ERROR`, "consumer logs and metrics, Tuesday"),
        p("Rồi hãy xem thực sự có gì trong topic. Bảng outbox giữ các payload, nên một truy vấn cho thấy cả hai hình dạng cạnh nhau:"),
        code("sql", `
SELECT event_type,
       payload ? 'userId'      AS has_user_id,
       payload ? 'learnerId'   AS has_learner_id,
       max((payload->>'percent')::numeric) AS max_percent,
       count(*)
FROM outbox
WHERE event_type = 'ProgressRecorded'
  AND created_at > now() - interval '2 days'
GROUP BY 1, 2, 3;

 event_type       | has_user_id | has_learner_id | max_percent | count
------------------+-------------+----------------+-------------+-------
 ProgressRecorded | t           | f              |         100 | 18822
 ProgressRecorded | f           | t              |           1 |  4417`, "psql, Tuesday 12:10"),
        p("Hai hình dạng dưới cùng một tên, và không có gì trong message cho consumer biết nó đang cầm hình dạng nào. Lần đổi tên là một thay đổi phá vỡ về cấu trúc mà trình validate bắt được. Ý nghĩa mới của `percent` là một thay đổi phá vỡ về ngữ nghĩa mà không trình validate nào bắt được: `0.98` và `98` đều là số hợp lệ."),

        h2("3. Vì sao event khó thay đổi hơn API"),
        p("Một thay đổi API HTTP chỉ có một thời điểm phân định: request. Nếu client và server không khớp, request thất bại ngay, và client có thể được sửa rồi thử lại. Một event có ba đặc điểm khiến mọi thay đổi rủi ro hơn:"),
        bullets([
            "**Bên đọc không xác định.** Producer không gọi consumer của nó; nó thậm chí không biết hết các consumer. Read model của team dữ liệu được thêm vào mà không hỏi team tiến độ.",
            "**Triển khai độc lập.** Producer và consumer được triển khai vào những ngày khác nhau. Trong một khoảng thời gian, consumer cũ đọc event mới và consumer mới đọc event cũ. Cả hai chiều đều phải chạy được.",
            "**Trí nhớ dài.** Event nằm trong outbox, trong retention window của broker, trong dead-letter queue, trong kho lưu trữ. Bài 3.2 replay chúng từ một offset. Một event viết năm 2025 vẫn phải đọc được bởi code của năm 2027.",
        ]),
        p("Điều đó cho ra hai loại tương thích, và với event bạn thường cần cả hai:"),
        bullets([
            "**Tương thích ngược (backward compatible)**: code consumer mới đọc được event cũ. Cần cho replay, cho DLQ redrive và cho khoảng thời gian event cũ vẫn còn trong topic.",
            "**Tương thích xuôi (forward compatible)**: code consumer cũ đọc được event mới. Cần vì producer thường triển khai trước và consumer bắt kịp sau.",
        ]),
        callout("info", "Khi nào bạn không cần những thứ này",
            "Nếu một team sở hữu producer và consumer duy nhất, họ triển khai cùng nhau, và topic có retention ngắn không có replay, một thay đổi phối hợp có thể đơn giản hơn việc đánh version. Hãy thành thật về phần \"consumer duy nhất\": ở CodeDev, một consumer thứ ba xuất hiện mà team producer không hề biết. Lớp bảo vệ rẻ, một trường version tường minh và một tolerant reader, vẫn đáng có ngay cả khi đó."),

        h2("4. Các quy tắc của một thay đổi an toàn"),
        h3("Đặt version vào envelope"),
        p("Mỗi event mang một envelope nhỏ không bao giờ đổi hình dạng, và payload bên trong có thể tiến hóa:"),
        code("json", `
{
  "eventId": "evt_9f31",
  "eventType": "ProgressRecorded",
  "eventVersion": 2,
  "occurredAt": "2026-10-20T11:05:14.220Z",
  "aggregateId": "enr_5512",
  "payload": { "enrollmentId": "enr_5512", "learnerId": "u_77", "courseId": "c_dce", "completedLessons": 11, "totalLessons": 15, "percent": 73 }
}`, "event envelope"),
        p("Có số version, consumer biết được nó đang cầm hình dạng nào thay vì đoán dựa trên những trường tình cờ có mặt. Bảng outbox lưu nó trong cột riêng (`event_version`), nên publisher, consumer và câu SQL ở trên đều có thể lọc theo nó."),
        h3("Trong một version, chỉ thay đổi bằng cách thêm vào"),
        bullets([
            "**An toàn**: thêm một trường tùy chọn mà consumer cũ có thể bỏ qua (`completedLessons`), thêm một loại event mới, thêm một giá trị mới vào enum chỉ khi mọi consumer có nhánh mặc định cho giá trị không biết.",
            "**Phá vỡ tương thích**: xóa hoặc đổi tên một trường, đổi kiểu của nó, biến một trường tùy chọn thành bắt buộc, tách một event thành hai, và thay đổi **ý nghĩa** hoặc đơn vị của một trường.",
        ]),
        h3("Không bao giờ dùng lại một tên trường với ý nghĩa mới"),
        p("Đây là quy tắc mà service chứng chỉ đã phải trả giá. Nếu percent phải trở thành phân số, nó nhận một tên mới, chẳng hạn `progressRatio`, và `percent` vẫn mang nghĩa 0-100 chừng nào version đó còn sống. Đưa đơn vị vào tên khi nó không hiển nhiên: `amountMinor` (số nguyên theo đơn vị tiền tệ nhỏ nhất), `durationMs`, `percent`. Tên của một trường đã xóa được cho nghỉ hưu, không tái sử dụng: nếu `score` từng nghĩa là điểm thô và đã bị xóa, một \"điểm có trọng số\" sau này được gọi là `weightedScore`, không bao giờ là `score`, vì một lần replay vẫn sẽ gặp các event `score` cũ."),
        h3("Một thay đổi phá vỡ tương thích là một version mới"),
        p("Khi một thay đổi không thể chỉ thêm vào, hãy publish một version mới và chạy cả hai trong một thời gian. Producer ghi cả hai version trong **cùng một transaction**, thành hai hàng outbox, nên không cái nào tồn tại thiếu cái kia:"),
        code("typescript", `
await db.tx(async (tx) => {
  await tx.query("UPDATE enrollment_progress SET completed_lessons = $1 WHERE id = $2", [done, enrollmentId]);
  // v1 for consumers that have not migrated yet: same field names and meanings as before
  await tx.query(
    "INSERT INTO outbox (id, event_type, event_version, aggregate_id, payload) VALUES ($1, 'ProgressRecorded', 1, $2, $3)",
    [ids.next(), enrollmentId, { enrollmentId, userId: learnerId, courseId, percent }],
  );
  // v2: the new shape; percent is still 0..100, the fraction is a new field
  await tx.query(
    "INSERT INTO outbox (id, event_type, event_version, aggregate_id, payload) VALUES ($1, 'ProgressRecorded', 2, $2, $3)",
    [ids.next(), enrollmentId, { enrollmentId, learnerId, courseId, completedLessons: done, totalLessons: total, percent, progressRatio: done / total }],
  );
});`, "progress/recordProgress.ts"),
        p("Có hai biến thể: mỗi version một topic riêng (`progress.recorded.v1`, `progress.recorded.v2`), cho phép mỗi consumer đăng ký nhận đúng một version, hoặc một topic với version nằm trong envelope, giữ thứ tự theo key giữa các version trong một partition (bài 3.1). Cách nào cũng được; hãy chọn một quy ước cho cả nền tảng và ghi nó lại."),

        h2("5. Tolerant reader và upcaster"),
        p("Consumer cần hai thói quen. Thứ nhất, một **tolerant reader**: validate những gì bạn dùng, bỏ qua những gì bạn không biết. Bảng xếp hạng từ chối event vì một trình validate chặt, nhưng một trình validate còn từ chối cả các trường không biết thì cũng sẽ hỏng với lần thêm `completedLessons` vô hại:"),
        code("typescript", `
import { z } from "zod";

// Too strict: .strict() rejects any field this consumer does not know,
// so even a purely additive producer change sends events to the DLQ.
const ProgressV1Strict = z.object({ enrollmentId: z.string(), userId: z.string(), courseId: z.string(), percent: z.number() }).strict();

// Tolerant: unknown keys are stripped (the default for z.object), required fields stay required.
const ProgressV1 = z.object({
  enrollmentId: z.string(),
  userId: z.string(),
  courseId: z.string(),
  percent: z.number().min(0).max(100),     // note: 0.98 passes this range check too - meaning is not checkable
});`, "leaderboard/schemas.ts"),
        p("Thứ hai, một **upcaster**: mỗi bước version một hàm biến payload cũ thành hình dạng kế tiếp, nối chuỗi cho tới khi đạt version mà handler được viết cho. Handler chỉ bao giờ thấy hình dạng hiện tại, và replay các event năm 2025 đi qua cùng đường code với event hôm nay:"),
        code("typescript", `
const ProgressV2Schema = z.object({
  enrollmentId: z.string(),
  learnerId: z.string(),
  courseId: z.string(),
  percent: z.number().min(0).max(100),
  completedLessons: z.number().int().optional(),
  totalLessons: z.number().int().optional(),
});
type ProgressV2 = z.infer<typeof ProgressV2Schema>;
class UnknownVersionError extends Error {
  constructor(readonly version: number) { super(\`unknown ProgressRecorded version \${version}\`); }
}

const upcasters: Record<number, (payload: any) => any> = {
  1: (v1) => ({ enrollmentId: v1.enrollmentId, learnerId: v1.userId, courseId: v1.courseId, percent: v1.percent }), // v1 -> v2
};
const CURRENT = 2;

export function toCurrent(envelope: { eventVersion: number; payload: unknown }): ProgressV2 {
  if (envelope.eventVersion > CURRENT) {
    // a version from the future: this consumer is older than the producer. Do not guess.
    throw new UnknownVersionError(envelope.eventVersion);
  }
  let payload = envelope.payload;
  for (let v = envelope.eventVersion; v < CURRENT; v++) payload = upcasters[v](payload);
  return ProgressV2Schema.parse(payload);
}`, "certificates/upcast.ts"),
        bullets([
            "**Upcast khi đọc, không viết lại lịch sử.** Event đã lưu giữ nguyên như lúc được ghi. Topic Kafka vốn đã chỉ cho thêm, và các hàng outbox là dấu vết audit của bạn. Viết lại chúng tại chỗ là một lần migration mọi bản sao, ở mọi nơi, việc mà bạn sẽ không bao giờ làm xong.",
            "**Upcaster là hàm thuần.** Không đọc database, không đồng hồ, không ngẫu nhiên: một lần replay phải biến cùng một event cũ thành cùng một hình dạng mới mỗi lần (bài 3.2). Nếu v2 cần dữ liệu mà v1 không có, hãy để trường mới là tùy chọn thay vì bịa ra nó.",
            "**Không đoán version tương lai chưa biết.** Một consumer cũ gặp version 3 nên dừng lại và cảnh báo (hoặc gác message lại), không xử lý nó như version 2.",
        ]),
        callout("warning", "Một event được publish kép là hai event",
            "Trong lúc cả v1 và v2 cùng được publish, một consumer đăng ký nhận cả hai sẽ xử lý mọi thay đổi hai lần. Mỗi consumer đọc đúng một version; inbox (bài 2.2) khử trùng lặp theo eventId, và theo thiết kế hai version có eventId khác nhau. Hãy chuyển một consumer từ v1 sang v2 trong một lần triển khai."),

        challenge("chal_quiz_dce_511"),

        h2("6. Schema registry: hữu ích, và hẹp hơn vẻ ngoài"),
        p("Một schema registry lưu schema của mỗi loại event và version, và kiểm tra mọi schema mới so với các schema cũ trước khi nó được dùng. Confluent Schema Registry (Avro, Protobuf, JSON Schema), AWS Glue Schema Registry và Apicurio Registry là các lựa chọn thông dụng; các chế độ tương thích của chúng (như backward, forward, full, và các biến thể transitive kiểm tra với mọi version trước đó chứ không chỉ version cuối) và cách tích hợp client khác nhau, nên hãy kiểm tra tài liệu của registry bạn đang chạy. Không có registry, cùng ý tưởng đó vẫn vừa trong một repository: giữ JSON Schema của mọi version đã publish trong thư mục `contracts/` và để CI làm thất bại pull request nào sửa một version đã publish thay vì thêm version mới."),
        p("Thứ registry kiểm tra là **cấu trúc**: một trường bị xóa, một kiểu bị đổi, một trường bắt buộc được thêm. Thứ nó không kiểm tra được là **ý nghĩa**. Đổi percent từ 0-100 sang 0-1 vẫn giữ kiểu `number` và qua mọi chế độ tương thích. Đổi một số tiền từ VND sang cent USD cũng qua. Những thay đổi phá vỡ đó được bắt bởi kỷ luật đặt tên (mục 4) và bởi contract test chạy code consumer thật trên event mẫu thật (mục 8)."),

        h2("7. Cho một loại event nghỉ hưu"),
        p("Các version tích tụ dần. Cho một version nghỉ hưu là một dự án nhỏ với thứ tự quan trọng:"),
        numbered([
            "**Thông báo.** Đánh dấu version là deprecated trong hợp đồng (một cờ `deprecated: true` và một ngày sunset trong file schema) và báo cho chủ sở hữu của mọi consumer đã biết.",
            "**Đo xem ai còn đọc nó.** Với mỗi consumer group, theo dõi lần cuối nó tiêu thụ version cũ. Trên Kafka, offset của consumer group trên một topic riêng cho version cho thấy điều đó; với một topic chung, hãy để consumer phát ra một metric gắn label `eventVersion`.",
            "**Ngừng publish** chỉ khi không consumer nào đọc version cũ trong một khoảng thời gian đã thống nhất, và xóa lệnh insert outbox thứ hai trong cùng release.",
            "**Giữ upcaster.** Event cũ vẫn còn trong kho lưu trữ và trong replay. Upcaster từ v1 sang v2 sống chừng nào còn đọc được bất kỳ event v1 nào, mà với một store event-sourced thì nghĩa là mãi mãi.",
        ]),
        p("Xóa version cũ khỏi producer ngay trong ngày version mới được triển khai chính là sự cố của CodeDev, chỉ thêm vài bước."),

        h2("8. Cách kiểm chứng"),
        bullets([
            "**Golden event.** Giữ một file JSON mẫu thật cho mỗi version đã publish (`contracts/ProgressRecorded/v1.example.json`, `v2.example.json`). Mỗi consumer có một bài kiểm thử chạy `toCurrent` và handler của nó trên mọi file. Một consumer mới, hay một job replay, không xử lý được v1 sẽ thất bại trong CI thay vì vào hôm thứ Tư.",
            "**Một quy tắc CI cho thư mục contracts.** File schema của một version đã publish chỉ được thay đổi bằng cách thêm trường tùy chọn; mọi thay đổi khác cần một file version mới. Một script mười dòng so sánh các trường bắt buộc và kiểu là đủ để bắt đầu.",
            "**Metric theo version.** Consumer đếm số event đã xử lý theo `eventType` và `eventVersion`, và đếm `UnknownVersionError` cùng lỗi validate tách riêng khỏi các lỗi khác. Một DLQ tăng ngay sau khi producer triển khai chính là tín hiệu mà bảng xếp hạng đã đưa ra.",
            "**Kiểm tra ở mức nghiệp vụ cho ngữ nghĩa.** Thay đổi phá vỡ ở service chứng chỉ chỉ thấy được qua sự sụt giảm của `certificates_issued_total`. Một truy vấn đối soát (bài 4.2) đếm các lượt đăng ký học đã xong 15 trên 15 bài mà chưa có chứng chỉ sẽ bắt được nó, bất kể nguyên nhân là gì.",
        ]),
        code("sql", `
-- learners who finished every lesson more than an hour ago and still have no certificate
SELECT e.id AS enrollment_id, e.user_id, e.course_id, p.completed_at
FROM enrollment e
JOIN enrollment_progress p ON p.enrollment_id = e.id
LEFT JOIN certificate c ON c.user_id = e.user_id AND c.course_id = e.course_id
WHERE p.completed_lessons = p.total_lessons
  AND p.completed_at < now() - interval '1 hour'
  AND c.id IS NULL;`, "reconciliation: completed without a certificate"),

        h2("9. Lỗi thường gặp"),
        bullets([
            "**Dùng lại một tên trường với ý nghĩa hoặc đơn vị mới.** Cách nhận ra khi review: bất kỳ diff nào đổi comment, đơn vị hoặc khoảng giá trị của một trường event có sẵn mà không đổi tên nó.",
            "**Validate chặt các trường không biết.** `.strict()`, `additionalProperties: false` hoặc một class mapper ném lỗi khi gặp thuộc tính không biết. Cách nhận ra: publish một golden event có thêm một trường trong bài kiểm thử của consumer: nó vẫn phải được xử lý.",
            "**Không có version trong message.** Consumer đoán hình dạng dựa trên những trường đang có (`payload.userId ?? payload.learnerId`). Cách nhận ra: grep các consumer tìm chuỗi `??` trên các trường event; đó là một upcaster không có version.",
            "**Xóa version cũ khi version mới được triển khai.** Cách nhận ra trong diff của producer: lệnh insert outbox v1 và lệnh insert v2 nên cùng tồn tại trong ít nhất một release, với ngày sunset trong hợp đồng.",
            "**Upcaster đọc database hoặc đồng hồ.** Khi đó một lần replay cho kết quả khác với lần chạy gốc. Cách nhận ra: kiểm tra rằng mọi upcaster là một hàm thuần chỉ phụ thuộc vào đầu vào.",
        ]),

        h2("10. Tóm tắt"),
        bullets([
            "Một event là một hợp đồng với những bên đọc không xác định và một trí nhớ dài: code mới phải đọc được event cũ, code cũ phải đọc được event mới, và một lần replay sẽ gặp mọi version bạn từng publish.",
            "Trong một version, chỉ thay đổi bằng cách thêm vào; mọi thay đổi khác là một version mới, được publish song song với version cũ trong cùng transaction outbox, với consumer dùng tolerant reader và upcaster thuần.",
            "Registry và trình validate bắt được thay đổi phá vỡ về cấu trúc; chỉ kỷ luật đặt tên (không bao giờ gán nghĩa mới cho tên cũ), bài kiểm thử golden event và metric nghiệp vụ bắt được thay đổi phá vỡ về ngữ nghĩa.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Transactional outbox pattern - microservices.io/patterns/data/transactional-outbox.html",
            "Tài liệu Confluent: Schema Evolution and Compatibility (Schema Registry) - hãy kiểm tra phiên bản hiện hành",
            "Greg Young, Versioning in an Event Sourced System (về upcasting và weak schema)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một event mà hệ thống của bạn publish. Ghi lại version hiện tại của nó dưới dạng một ví dụ JSON, rồi thiết kế version 2 cho một thay đổi bạn dự kiến (một trường đổi tên hoặc một đơn vị mới): ví dụ v1 và v2, upcaster, và kế hoạch deprecation với ngày sunset. Thêm một bài kiểm thử chạy consumer của bạn trên cả hai file ví dụ."),
    ],
});
