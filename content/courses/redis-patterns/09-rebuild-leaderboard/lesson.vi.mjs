// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Dựng lại bảng xếp hạng từ event log",
    description:
        "Bảng xếp hạng mọi thời đại đã sai lệch so với PostgreSQL, và script dựng lại nó cho người học thấy một bảng xếp hạng trống một nửa suốt 40 giây và cộng hai lần một số lần vượt qua thử thách mới. Bạn sẽ học cách dựng lại một sorted set từ event log vào một key tạm, hoán đổi nó vào bằng RENAME, lấy một watermark và bắt kịp các event đến trong lúc đó, khử trùng lặp theo id của event để việc phát lại không gây hại, và kiểm tra rằng kết quả bằng đúng mọi event được áp dụng một lần.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (bảng xếp hạng)",
        problem:
            "Job đối chiếu hằng đêm báo cáo 214 người học có điểm số trong lb:all khác với PostgreSQL: suốt ba ngày, một bug của consumer đã áp dụng hai lần các event được gửi lại. Một kỹ sư chạy một script dùng một lần để dựng lại bảng vào thứ Năm lúc 10:00. Trong khoảng 40 giây, trang bảng xếp hạng hiện người học đứng đầu với 40 điểm, rồi 2.210, rồi 4.380; bộ phận hỗ trợ nhận được ảnh chụp màn hình. Lần đối chiếu tiếp theo tìm thấy 17 người học lệch đúng một event - tất cả đều đã vượt qua một thử thách trong 40 giây đó.",
    },

    content: [
        h2("1. Sự cố: một bản sửa gây ra sự cố thứ hai"),
        p("Bảng xếp hạng là dữ liệu được suy ra. Bảng `score_events` của PostgreSQL có một dòng cho mỗi lần vượt qua đã được chấm và một dòng hiệu chỉnh với số điểm âm khi một lần vượt qua bị thu hồi; `lb:all` phải bằng tổng các dòng đó theo từng người học. Khi hai bên không khớp, PostgreSQL thắng, và bảng được dựng lại. Đây là script:"),
        code("typescript", `
// scripts/rebuild-leaderboard.ts - the version that ran on Thursday
await redis.del("lb:all");
let lastId = 0;
for (;;) {
    const rows = await pg.query(
        "SELECT id, learner_id, points FROM score_events WHERE id > $1 ORDER BY id LIMIT 1000", [lastId]);
    if (rows.length === 0) break;
    const tx = redis.multi();
    for (const r of rows) tx.zincrby("lb:all", r.points, r.learner_id);
    await tx.exec();
    lastId = rows[rows.length - 1].id;
}`, "rebuild-leaderboard.ts"),
        p("Nó đọc log đúng cách - keyset pagination, sắp theo id - và nó cho ra tổng điểm đúng với mọi người học không làm gì trong 40 giây đó. Có hai chỗ sai, và đó chính là hai điều bài học này nói tới: **reader** có thể thấy bảng trong lúc nó đang được dựng, và **writer** - consumer đang chạy - vẫn tiếp tục ghi vào cùng key đó cùng lúc."),

        h2("2. Đọc bằng chứng"),
        code("text", `
10:00:00.004  script   DEL lb:all
10:00:00.210  script   page 1 (ids 1..1000) applied
10:00:02.118  api      GET /leaderboard?board=all -> u_0815 40, u_1001 30, u_2040 20
10:00:11.733  consumer event 418553 (u_7781 +40) -> ZINCRBY lb:all 40 u_7781
10:00:19.402  api      GET /leaderboard?board=all -> u_0815 2210, u_1001 1650, u_2040 1490
10:00:38.950  script   page 419 (ids 418001..418553) applied     <- includes 418553 again
10:00:40.611  script   done`, "API and script logs"),
        p("Dòng thứ nhất và thứ ba giải thích các ảnh chụp màn hình: sau `DEL`, mọi lần đọc đều thấy một bảng trống hoặc mới dựng lại một phần. `MULTI/EXEC` quanh mỗi trang không giúp được gì, vì nó chỉ làm một trang trở thành atomic; khoảng trống giữa các trang vẫn nhìn thấy được. Dòng thứ tư và thứ chín giải thích 17 người học: event 418553 đến trong lúc script đang chạy. Consumer áp dụng nó vào `lb:all`, rồi script, vốn chưa tới id đó, đọc nó từ bảng và áp dụng thêm lần nữa."),
        p("Bạn có thể tái hiện cả hai trong một bài kiểm thử mà không cần Redis hay PostgreSQL: chạy việc dựng lại trên các bản fake, để database giả commit vài event mới và gọi consumer đang chạy mỗi lần việc dựng lại truy vấn nó, và đọc bảng ở giữa các bước. Đó chính xác là cách thử thách trong bài này kiểm thử việc dựng lại của bạn."),

        h2("3. Ý tưởng cốt lõi: dựng ở chỗ không ai nhìn, hoán đổi, rồi bắt kịp"),
        p("Một lần dựng lại đúng có bốn bước. Mỗi bước sửa một lỗi cụ thể:"),
        numbered([
            "**Lấy một watermark.** `SELECT max(id) FROM score_events` cho ra W. Việc dựng lại sẽ dựng đúng các event có id <= W. Mọi thứ sau W được xử lý ở bước 4, nên bản thân việc dựng có một lượng công việc cố định, hữu hạn.",
            "**Dựng vào một key tạm.** Áp dụng các event 1..W vào `lb:all:rebuild`, từng trang một. Không ai đọc key đó, nên nó mất bao lâu hay trông thế nào ở giữa chừng cũng không quan trọng. Hãy xóa mọi key `:rebuild` mà một lần chạy bị crash trước đó để lại trước khi bắt đầu, nếu không phần còn sót của nó sẽ bị cộng vào bảng mới của bạn.",
            "**Hoán đổi bằng RENAME.** `RENAME lb:all:rebuild lb:all` thay bảng đang dùng bằng một lệnh. Reader thấy bảng cũ hoặc bảng mới, không bao giờ thấy một bảng lẫn lộn.",
            "**Bắt kịp từ watermark.** Consumer đang chạy chưa bao giờ dừng. Các event sau W mà nó áp dụng trước lần hoán đổi đi vào bảng cũ, thứ mà RENAME vừa vứt bỏ; các event nó áp dụng sau lần hoán đổi đi vào bảng mới. Hãy phát lại mọi event có id > W lên bảng mới, và bỏ qua những event đã có ở đó.",
        ]),
        p("Bước 4 là chỗ script hôm thứ Năm cộng hai lần, và nó được giải quyết bằng cùng công cụ như mọi trường hợp trùng lặp khác trong khóa học này: **khử trùng lặp theo id của event**. Giữ, cạnh bảng xếp hạng, tập hợp các id event mà bảng đã chứa. Consumer đang chạy và bước bắt kịp đều đi qua một hàm: nếu id đã có trong set, bỏ qua; nếu chưa, thêm nó vào và cộng điểm. Khi đó, ai tới một event trước, hay event được gửi bao nhiêu lần, đều không quan trọng."),
        callout("info", "Bảng xếp hạng và set khử trùng lặp của nó đi cùng nhau",
            "Tập hợp các id đã áp dụng mô tả một bảng cụ thể, nên nó được dựng lại và hoán đổi cùng với bảng đó: lb:seen:rebuild trở thành lb:seen trong cùng bước mà lb:all:rebuild trở thành lb:all. Nếu hai lệnh RENAME có thể bị một event mới đến chen vào giữa, event đó sẽ được kiểm tra với các id của một bảng và áp dụng vào bảng còn lại - hoặc bị mất, hoặc bị cộng hai lần. Hãy chạy cả hai trong một MULTI/EXEC để không gì chạy xen vào giữa chúng."),

        h3("RENAME làm chính xác những gì"),
        bullets([
            "`RENAME src dst` chuyển giá trị và TTL của `src` sang `dst` và ghi đè lên bất cứ thứ gì `dst` đang giữ. Lệnh này atomic: không lệnh nào chạy giữa \"bảng cũ\" và \"bảng mới\".",
            "Nếu `src` không tồn tại, RENAME thất bại với `ERR no such key`. Dựng lại từ một log rỗng thì không có gì để rename: hãy xóa các key đang dùng thay vào đó.",
            "Ghi đè `dst` sẽ xóa giá trị cũ, và mặc định Redis giải phóng nó một cách đồng bộ. Với một bảng cũ rất lớn, việc đó có thể làm server khựng lại một lúc; với `lazyfree-lazy-server-del yes` trong redis.conf, bộ nhớ được giải phóng trong một thread chạy nền. Hãy đo bằng giám sát `LATENCY` trước khi lo về chuyện này.",
            "Trong Redis Cluster, cả hai key phải nằm trong cùng một hash slot. Hãy đặt tên chúng với một hash tag, `lb:{all}` và `lb:{all}:rebuild`, nếu bạn chạy cluster.",
        ]),

        challenge("chal_quiz_rdp_331"),

        h3("Khi watermark là không đủ"),
        p("Một id bigserial được gán khi dòng được insert, nhưng chỉ nhìn thấy được khi transaction commit. Một transaction chậm có thể giữ id 1839 và commit sau khi bạn đọc `max(id) = 1840`. Event của nó không có trong lần dựng (lúc đó nó vô hình) và cũng không có trong bước bắt kịp (1839 <= 1840). Vì bước bắt kịp có khử trùng lặp, cách sửa rất rẻ: bắt đầu nó trước watermark một chút, ví dụ từ id lớn nhất trừ đi vài nghìn, hoặc từ các id đã commit trong vài phút gần nhất. Phát lại các event đã có trên bảng không làm gì cả. Database giả của thử thách commit theo thứ tự id, nên ở đó bắt đầu từ watermark là đủ; code production nên giữ phần chồng lấn và một bước đối chiếu."),
        callout("info", "Khi nào không nên dựng lại theo cách này",
            "Nếu bảng xếp hạng được phép trễ một phút, thiết kế đúng đơn giản nhất là dựng lại nó theo lịch từ learner_score (một dòng cho mỗi người học, không phát lại event) rồi hoán đổi vào - không có consumer đang chạy, không có set khử trùng lặp. Và việc dựng lại chỉ khả thi vì PostgreSQL giữ mọi event: nếu Redis là bản sao duy nhất của điểm số, sẽ chẳng có gì để dựng lại (bài 2.3)."),

        h2("4. Ví dụ chi tiết: các mảnh ghép trong ioredis"),
        p("Đọc log bằng keyset pagination - `WHERE id > $last ORDER BY id LIMIT n` dùng index primary key cho mọi trang, còn `OFFSET` chậm dần qua từng trang và có thể bỏ sót hoặc lặp dòng khi có dòng mới đến. Gửi các lần ghi của mỗi trang trong một pipeline, vì không ai đọc key tạm:"),
        code("typescript", `
const PAGE = 1000;
let last = 0;
for (;;) {
    const rows = await pg.query(
        "SELECT id, learner_id, points FROM score_events WHERE id > $1 AND id <= $2 ORDER BY id LIMIT $3",
        [last, watermark, PAGE]);
    if (rows.length === 0) break;
    const pipe = redis.pipeline();                   // one round trip per page, not atomic - and it does not need to be
    for (const r of rows) {
        pipe.hset("lb:seen:rebuild", String(r.id), "1");
        pipe.zincrby("lb:all:rebuild", r.points, r.learner_id);
    }
    await pipe.exec();
    last = rows[rows.length - 1].id;
}`, "rebuild.pages.ts"),
        p("Lần hoán đổi là chỗ duy nhất mà tính atomic quan trọng, nên nó là một transaction:"),
        code("typescript", `
await redis.multi()
    .rename("lb:all:rebuild", "lb:all")
    .rename("lb:seen:rebuild", "lb:seen")
    .exec();`, "rebuild.swap.ts"),
        p("Trong consumer đang chạy, \"bỏ qua nếu đã thấy\" và \"áp dụng\" cũng phải đi cùng nhau: `HSET` trả về 1 khi field là mới và 0 khi nó đã tồn tại, nên một lệnh vừa kiểm tra vừa đánh dấu. Trên production, hãy bọc HSET và ZINCRBY trong một Lua script (bài 3.2) để một lần crash không thể đánh dấu một event mà chưa áp dụng nó."),
        p("Giờ ghép bốn bước lại với nhau. Thử thách cho bạn model Redis in-memory và một database giả; runner của nó commit và gửi các event mới đến trước mỗi truy vấn database và ngay trước lần hoán đổi của bạn, đọc bảng ở giữa các bước, và so sánh bảng cuối cùng của bạn với mọi event được áp dụng một lần:"),
        challenge("chal_coding_rdp_332"),

        h2("5. Cách kiểm chứng một lần dựng lại"),
        bullets([
            "**Bằng với log.** Sau một lần dựng lại (và khi stream đã được xử lý hết), `SELECT learner_id, sum(points) FROM score_events GROUP BY learner_id` phải bằng chính xác `ZRANGE lb:all 0 -1 WITHSCORES` - các phần tử, điểm số, và cả các phần tử ở 0. Đây là job đối chiếu từ bài 3.1, chạy theo yêu cầu.",
            "**Idempotent.** Chạy việc dựng lại hai lần liên tiếp. Lần chạy thứ hai phải cho ra cùng một bảng. Nếu không, có thứ gì đó phụ thuộc vào trạng thái còn sót lại.",
            "**Reader.** Trong một bài kiểm thử, đọc bảng ở mọi bước của việc dựng lại. Kích thước và tổng của nó không bao giờ được thấp hơn bảng ban đầu (khi không có hiệu chỉnh nào đến trong lúc đó). Trên production, hãy theo dõi response top 10: điểm số tụt xuống rất nhỏ trong lúc dựng lại chính là sự cố hôm thứ Năm.",
            "**Phần còn sót.** `redis-cli --scan --pattern 'lb:*:rebuild'` phải rỗng sau một lần chạy thành công. Còn sót nghĩa là một lần chạy đã crash; lần chạy tiếp theo phải dọn nó trước.",
            "**Bài kiểm thử xen kẽ.** Một database giả gửi các event mới đến trước mỗi truy vấn, kể cả event trùng lặp và một event ngay trước lần hoán đổi, tìm ra lỗi cộng hai lần và event bị mất một cách tất định. Concurrency thật thì một tháng mới tìm ra một lần.",
        ]),

        h2("6. Lỗi thường gặp và cách nhận ra"),
        bullets([
            "**DEL, rồi phát lại vào key đang dùng.** Reader thấy một bảng mới dựng một nửa. Cách nhận ra: một reader trong bài kiểm thử thấy ít phần tử hơn hoặc tổng điểm thấp hơn so với trước khi dựng lại.",
            "**Không bắt kịp.** Các event được áp dụng trực tiếp vào bảng cũ trong lúc dựng lại biến mất cùng lần hoán đổi. Cách nhận ra: bước đối chiếu sau khi dựng lại tìm thấy những người học thiếu đúng các lần vượt qua họ đạt được trong lúc đó.",
            "**Bắt kịp mà không khử trùng lặp.** Phát lại các id > W bằng ZINCRBY đơn thuần sẽ cộng lại mọi event mà consumer đang chạy đã áp dụng vào bảng mới. Cách nhận ra: những người học lệch đúng một event, tất cả đều hoạt động trong lúc dựng lại.",
            "**Một truy vấn cho cả log, hoặc phân trang bằng OFFSET.** Ổn trên staging, nhưng timeout hoặc bộ nhớ tăng vọt với bảng trên production; OFFSET còn bỏ sót dòng khi có dòng mới đến. Cách nhận ra: query plan, hoặc giới hạn kích thước trang trong bài kiểm thử.",
            "**Key tạm còn sót và log rỗng.** Key `:rebuild` của một lần chạy bị crash bị cộng vào bảng tiếp theo; RENAME một key chưa từng được tạo sẽ thất bại. Cách nhận ra: bài kiểm thử bắt đầu với phần còn sót, và một bài kiểm thử với log rỗng.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Bảng xếp hạng là một bản sao dựng lại được của event log trong PostgreSQL: dựng bảng mới trong một key tạm và hoán đổi nó vào bằng một lệnh RENAME (bảng và set khử trùng lặp cùng nhau, trong MULTI/EXEC), để reader không bao giờ thấy nó khi mới dựng một nửa.",
            "Lấy một watermark, dựng tới đó, và sau lần hoán đổi thì phát lại mọi thứ phía trên nó; khử trùng lặp theo id của event khiến việc phát lại không gây hại, nên chồng lấn là an toàn và không gì consumer đang chạy đã làm bị mất hay bị cộng hai lần.",
            "Kiểm chứng bằng việc so sánh bằng với log, một lần chạy thứ hai, reader được lấy mẫu trong lúc dựng lại, và bài kiểm thử xen kẽ tất định.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tham chiếu lệnh Redis: RENAME (atomic replace, implicit DEL of the destination) and MULTI/EXEC - https://redis.io/docs/latest/develop/interact/transactions/",
            "Tài liệu Redis: Sorted sets - https://redis.io/docs/latest/develop/data-types/sorted-sets/",
            "Tài liệu PostgreSQL: LIMIT and OFFSET (vì sao offset lớn lại chậm) và sequences (nextval không nằm trong transaction)",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết việc dựng lại trên một Redis và PostgreSQL local với 200.000 event được sinh ra, chạy một script insert và gửi event mới mỗi vài mili giây trong lúc nó chạy, và đo hai thứ: RENAME mất bao lâu khi có và không có lazyfree-lazy-server-del, và bước đối chiếu có sạch sau đó không."),
    ],
});
